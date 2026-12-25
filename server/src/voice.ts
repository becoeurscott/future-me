import { createHash } from "node:crypto";
import { config } from "./config.ts";
import type { Situation } from "./types.ts";

// Everything the server asks of ElevenLabs. The key stays here and never reaches the phone.

const host = "https://api.elevenlabs.io";

export class VoiceError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const voiceConfigured = () => Boolean(config.voice.apiKey);

/** How a message for this moment should sound: a delivery tag and a speaking speed. */
const delivery: Record<Situation, { tag: string; speed: number }> = {
  dayOne: { tag: "[happy]", speed: 1.0 },
  gymDay: { tag: "[excited]", speed: 1.03 },
  onStreak: { tag: "[happy]", speed: 1.02 },
  afterMiss: { tag: "[reassuring]", speed: 0.97 },
  restDay: { tag: "[thoughtful]", speed: 0.96 },
  struggling: { tag: "[sympathetic]", speed: 0.94 },
};

/** The v3 and v4 models act on square-bracket tags. Older models would read the tag aloud. */
const takesTags = () => /^eleven_v[34]/.test(config.voice.model);

async function call(path: string, init: RequestInit): Promise<Response> {
  if (!config.voice.apiKey) throw new VoiceError(501, "The voice service is not configured.");
  let response: Response;
  try {
    response = await fetch(host + path, {
      ...init,
      headers: { "xi-api-key": config.voice.apiKey, ...init.headers },
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new VoiceError(502, "The voice service could not be reached.");
  }
  if (!response.ok) {
    let reason = "";
    try {
      const body = (await response.json()) as { detail?: unknown };
      const detail = body.detail;
      if (typeof detail === "string") reason = detail;
      else if (Array.isArray(detail)) reason = String((detail[0] as { msg?: string })?.msg ?? "");
      else if (detail && typeof detail === "object") reason = String((detail as { message?: string }).message ?? "");
    } catch {
      // The error body was not JSON. The status alone is reported.
    }
    throw new VoiceError(response.status === 401 ? 502 : response.status, `The voice service returned an error (${response.status})${reason ? `: ${reason}` : "."}`);
  }
  return response;
}

/** The cache key for a piece of speech: same voice, model and words give the same audio. */
export function speechKey(text: string, situation: Situation, voiceId: string): string {
  const { tag, speed } = delivery[situation];
  return createHash("sha256").update(`${voiceId}|${config.voice.model}|${speed}|${takesTags() ? tag : ""}|${text}`).digest("hex");
}

export async function speak(text: string, situation: Situation, voiceId: string): Promise<Buffer> {
  const { tag, speed } = delivery[situation];
  const settings: Record<string, unknown> = { similarity_boost: 0.75, speed };
  if (takesTags()) {
    settings.stability = 0.5;
  } else {
    // No tags on these models: a lower stability and some style give the voice more feeling.
    Object.assign(settings, { stability: 0.4, style: 0.35, use_speaker_boost: true });
  }
  const response = await call(`/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: takesTags() ? `${tag} ${text}` : text, model_id: config.voice.model, voice_settings: settings }),
  });
  return Buffer.from(await response.arrayBuffer());
}

export interface VoiceOption {
  id: string;
  name: string;
  detail: string;
}

/** The ready-made voices on the account, for the picker. */
export async function listVoices(): Promise<VoiceOption[]> {
  const response = await call("/v2/voices?voice_type=default&page_size=100", { method: "GET" });
  const body = (await response.json()) as { voices?: { voice_id?: string; name?: string; labels?: Record<string, string> }[] };
  return (body.voices ?? []).flatMap((voice) => {
    if (!voice.voice_id || !voice.name) return [];
    const labels = voice.labels ?? {};
    const parts = [labels.gender, labels.age, labels.accent, labels.description ?? labels.descriptive]
      .filter((part): part is string => Boolean(part))
      .map((part) => part.replaceAll("_", " "));
    return [{ id: voice.voice_id, name: voice.name, detail: parts.join(" · ") || "ElevenLabs voice" }];
  });
}

function audioForm(fields: Record<string, string>, fileField: string, recording: Buffer): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  form.set(fileField, new Blob([new Uint8Array(recording)], { type: "audio/mp4" }), "recording.m4a");
  return form;
}

/** Makes a copy of the user's voice from their own live recording and returns its ID. */
export async function cloneVoice(recording: Buffer, name: string): Promise<string> {
  const response = await call("/v1/voices/add", { method: "POST", body: audioForm({ name }, "files", recording) });
  const body = (await response.json()) as { voice_id?: string };
  if (!body.voice_id) throw new VoiceError(502, "The voice service returned no voice.");
  return body.voice_id;
}

/** Writes down what was said in a recording. */
export async function transcribe(recording: Buffer): Promise<string> {
  const response = await call("/v1/speech-to-text", { method: "POST", body: audioForm({ model_id: "scribe_v2" }, "file", recording) });
  const body = (await response.json()) as { text?: string };
  return (body.text ?? "").trim();
}

export async function removeVoice(voiceId: string): Promise<void> {
  await call(`/v1/voices/${encodeURIComponent(voiceId)}`, { method: "DELETE" });
}
