import { createHash } from "node:crypto";
import { config } from "./config.ts";
import { perform } from "./performance.ts";
import type { Situation } from "./types.ts";
import { isReadyVoice, readyVoices } from "./voices.ts";

// Everything the server asks of ElevenLabs. The key stays here and never reaches the phone.

const host = "https://api.elevenlabs.io";

export class VoiceError extends Error {
  readonly status: number;
  /** ElevenLabs' own name for the problem, such as "voice_not_found". */
  readonly code: string;

  constructor(status: number, message: string, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const voiceConfigured = () => Boolean(config.voice.apiKey);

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
    let code = "";
    try {
      const body = (await response.json()) as { detail?: unknown };
      const detail = body.detail;
      if (typeof detail === "string") reason = detail;
      else if (Array.isArray(detail)) reason = String((detail[0] as { msg?: string })?.msg ?? "");
      else if (detail && typeof detail === "object") {
        const known = detail as { message?: string; code?: string; status?: string };
        reason = known.message ?? "";
        code = known.code ?? known.status ?? "";
      }
    } catch {
      // The error body was not JSON. The status alone is reported.
    }
    throw new VoiceError(response.status === 401 ? 502 : response.status, `The voice service returned an error (${response.status})${reason ? `: ${reason}` : "."}`, code);
  }
  return response;
}

/** What is sent to be spoken. Models that take cues get the slow, heartfelt delivery written in. */
export function spokenText(text: string, situation: Situation, voiceId: string): string {
  if (!takesTags()) return text;
  const cued = perform(text, situation);
  // Someone's own voice keeps its own character: slow and warm, but never told to act like another voice.
  return isReadyVoice(voiceId) ? cued : cued.replace(/\[[^\]]* voice\]/g, "[warmly]");
}

/** How closely the result follows the recording. A person's own voice has to sound like them before anything else. */
const likeness = (voiceId: string) => (isReadyVoice(voiceId) ? 0.75 : 0.95);

/** The cache key for a piece of speech: same voice, model, words and delivery give the same audio. */
export function speechKey(text: string, situation: Situation, voiceId: string): string {
  return createHash("sha256").update(`${voiceId}|${config.voice.model}|${isReadyVoice(voiceId) ? "" : `${likeness(voiceId)}|`}${spokenText(text, situation, voiceId)}`).digest("hex");
}

/** Ready voices saved to the ElevenLabs account, by their public ID. The account's copy may have its own ID. */
const saved = new Map<string, Promise<string>>();

/**
 * Saves one of the ready voices to the ElevenLabs account. They live in ElevenLabs' public library,
 * and a key may be told "not found" until its account has the voice. Uses no custom voice slot.
 */
function saveToAccount(voiceId: string, name: string): Promise<string> {
  const running = saved.get(voiceId);
  if (running) return running;
  const label = `Morrow me ${name}`;
  const work = (async () => {
    // Saved before the last restart: use that copy.
    const mine = (await (await call(`/v2/voices?page_size=100&search=${encodeURIComponent(label)}`, { method: "GET" })).json()) as { voices?: { voice_id?: string; name?: string }[] };
    const copy = mine.voices?.find((voice) => voice.name === label)?.voice_id;
    if (copy) return copy;
    const library = (await (await call(`/v1/shared-voices?page_size=100&search=${encodeURIComponent(name)}`, { method: "GET" })).json()) as { voices?: { voice_id?: string; public_owner_id?: string }[] };
    const owner = library.voices?.find((voice) => voice.voice_id === voiceId)?.public_owner_id;
    if (!owner) throw new VoiceError(404, `${name} was not found in the ElevenLabs voice library.`, "voice_not_found");
    const added = (await (
      await call(`/v1/voices/add/${encodeURIComponent(owner)}/${encodeURIComponent(voiceId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new_name: label }),
      })
    ).json()) as { voice_id?: string };
    return added.voice_id || voiceId;
  })();
  saved.set(voiceId, work);
  // A failure is not remembered, so the next request tries again.
  work.catch(() => saved.delete(voiceId));
  return work;
}

export async function speak(text: string, situation: Situation, voiceId: string): Promise<Buffer> {
  const ready = readyVoices.find((voice) => voice.id === voiceId);
  if (!ready) return synthesize(text, situation, voiceId);
  const known = saved.get(voiceId);
  if (known) return synthesize(text, situation, await known);
  try {
    return await synthesize(text, situation, voiceId);
  } catch (error) {
    if (!(error instanceof VoiceError) || !(error.status === 404 || error.code === "voice_access_denied")) throw error;
    return synthesize(text, situation, await saveToAccount(voiceId, ready.name));
  }
}

async function synthesize(text: string, situation: Situation, voiceId: string): Promise<Buffer> {
  // v3 and v4 have no speed setting: their pace comes from the cues. Older models are slowed here.
  const settings: Record<string, unknown> = takesTags()
    ? { stability: 0.5, similarity_boost: likeness(voiceId) }
    : { stability: 0.4, similarity_boost: likeness(voiceId), style: 0.35, use_speaker_boost: true, speed: 0.88 };
  const response = await call(`/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: spokenText(text, situation, voiceId), model_id: config.voice.model, voice_settings: settings }),
  });
  return Buffer.from(await response.arrayBuffer());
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
