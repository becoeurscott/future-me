import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";

// A stand-in for ElevenLabs: nothing here reaches the real service, and the key is made up.
process.env.DEV_LOGIN = "1";
process.env.ELEVENLABS_API_KEY = "test-key";
process.env.ELEVENLABS_MODEL = "eleven_v4";
delete process.env.ELEVENLABS_VOICE_ID;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;

const { buildApp } = await import("../src/app.ts");
const { openDatabase } = await import("../src/db.ts");
const { perform } = await import("../src/performance.ts");
const { fallbackScript, sampleLine } = await import("../src/scripts.ts");
const { profileSchema, situations } = await import("../src/types.ts");
const { currentVoiceId, isReadyVoice, readyVoices, standardVoiceId } = await import("../src/voices.ts");

const caleb = "AaOhDHYJ1XLZk74lXhdE";
const talia = "OZ0L6eISlOejga3XjDFt";
const retiredSarah = "EXAVITQu4vr4xnSDxMaL";

let db: Awaited<ReturnType<typeof openDatabase>>;
let app: FastifyInstance;
const spoken: { voiceId: string; body: { text: string; model_id: string; voice_settings: Record<string, unknown> } }[] = [];
let refusal: string | null = null;
const eldrin = "6WwXjDDEMyNmFG95zycZ";
/** Set while a test plays an ElevenLabs account that does not have the library voices yet. */
let account: { copies: { voice_id: string; name: string }[]; added: string[]; refuseAdding: boolean } | null = null;
const realFetch = globalThis.fetch;

before(async () => {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (account) {
      if (url.pathname === "/v2/voices") return Response.json({ voices: account.copies });
      if (url.pathname === "/v1/shared-voices") return Response.json({ voices: [{ voice_id: "someoneElse", public_owner_id: "wrong" }, { voice_id: eldrin, public_owner_id: "owner1" }] });
      if (url.pathname.startsWith("/v1/voices/add/")) {
        account.added.push(url.pathname);
        if (account.refuseAdding) return Response.json({ detail: { code: "missing_permissions", message: "The API key is missing the permission voices_write." } }, { status: 401 });
        const copy = { voice_id: "eldrinCopy", name: JSON.parse(String(init?.body)).new_name };
        account.copies.push(copy);
        return Response.json({ voice_id: copy.voice_id });
      }
      if (url.pathname.endsWith(`/${eldrin}`)) return Response.json({ detail: { code: "voice_not_found", message: "Voice not found." } }, { status: 404 });
    }
    assert.equal(url.pathname.startsWith("/v1/text-to-speech/"), true, `unexpected call to ${url.pathname}`);
    spoken.push({ voiceId: url.pathname.split("/").at(-1)!, body: JSON.parse(String(init?.body)) });
    if (refusal) return Response.json({ detail: { message: refusal } }, { status: 403 });
    return new Response("audio", { status: 200 });
  }) as typeof fetch;
  db = await openDatabase(undefined);
  app = await buildApp(db, { now: () => new Date("2026-12-25T15:00:00Z") });
});
after(async () => {
  globalThis.fetch = realFetch;
  await app.close();
});

let people = 0;
async function signIn() {
  const { token } = (await app.inject({ method: "POST", url: "/auth/dev", payload: { deviceId: `voice-${++people}` } })).json() as { token: string };
  return (method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
}
const profile = (voiceId?: string, voiceName?: string) => ({ firstName: "Sam", timeZone: "UTC", speaker: { kind: "futureMe", name: "", personality: "", voiceId, voiceName } });

/** The words alone: no cues, no "...", so only what the person reads is compared. */
const words = (text: string) => text.replace(/\[[^\]]*\]/g, " ").replace(/[^\p{L}\p{N}'’]+/gu, " ").trim();

test("the picker offers the ten chosen voices, Caleb first", async () => {
  const call = await signIn();
  const body = (await call("GET", "/voices")).json();
  assert.equal(body.configured, true);
  assert.equal(body.voices.length, 10);
  assert.equal(new Set(body.voices.map((voice: { id: string }) => voice.id)).size, 10);
  assert.equal(body.voices[0].name, "Caleb");
});

test("a retired voice is swapped for its replacement, never refused", async () => {
  const call = await signIn();
  const saved = await call("PUT", "/profile", profile(retiredSarah, "Sarah"));
  assert.equal(saved.statusCode, 200);
  const stored = (await call("GET", "/profile")).json().profile.speaker;
  assert.deepEqual([stored.voiceId, stored.voiceName], [talia, "Talia"]);
  assert.equal((await call("GET", `/voices/${retiredSarah}/sample`)).statusCode, 200);
  assert.equal(spoken.at(-1)?.voiceId, talia);
});

test("a profile saved with a retired voice before the change still speaks", async () => {
  const call = await signIn();
  await call("PUT", "/profile", profile(caleb, "Caleb"));
  await db.query("update profiles set data = jsonb_set(data, '{speaker,voiceId}', $1::jsonb) where data->'speaker'->>'voiceId' = $2", [JSON.stringify(retiredSarah), caleb]);
  const message = (await call("POST", "/messages/first")).json();
  const id = message.id ?? message.message.id;
  assert.equal((await call("GET", `/messages/${id}/audio`)).statusCode, 200);
  assert.equal(spoken.at(-1)?.voiceId, talia);
});

test("every retired voice maps to one of the ten, and strangers are still refused", async () => {
  const retired = ["CwhRBWXzGAHq8TQ4Fs17", retiredSarah, "FGY2WhTYpPnrIDTdsKH5", "IKne3meq5aSn9XLyUdCD", "JBFqnCBsd6RMkjVDRZzb", "N2lVS1w4EtoT3dr4eOWO", "SAz9YHcvj6GT2YYXdXww", "SOYHLrjzK2X1ezoPC6cr", "TX3LPaxmHKxFdv7VOQHJ", "Xb7hH8MSUJpSbSDYk0k2", "XrExE9yKIg1WjnnlVkGX", "bIHbv24MWmeRgasZH58o", "cgSgspJ2msm6clMCkdW9", "cjVigY5qzO86Huf0OWal", "iP95p4xoKVk53GoZ742B", "nPczCjzI2devNBz1zQrb", "onwK4e9ZLuTAKqWW03F9", "pFZP5JQG7iQjIQuC4Bku", "pqHfZKP75CvOlQylNhV4"];
  for (const id of retired) assert.ok(isReadyVoice(currentVoiceId(id)), id);
  for (const voice of readyVoices) assert.equal(currentVoiceId(voice.id), voice.id);
  const call = await signIn();
  assert.equal((await call("PUT", "/profile", profile("someoneElsesClone"))).statusCode, 422);
  await call("PUT", "/profile", profile());
  assert.equal((await call("GET", "/voices/constructor/sample")).statusCode, 404);
});

test("with no voice chosen, Caleb speaks, starting slowly, and the script stays clean", async () => {
  const call = await signIn();
  await call("PUT", "/profile", profile());
  const reply = (await call("POST", "/messages/first")).json();
  const message = reply.message ?? reply;
  assert.equal((await call("GET", `/messages/${message.id}/audio`)).statusCode, 200);
  const sent = spoken.at(-1)!;
  assert.equal(sent.voiceId, caleb);
  assert.equal(sent.body.model_id, "eleven_v4");
  assert.equal("speed" in sent.body.voice_settings, false, "v4 has no speed setting");
  assert.match(sent.body.text, /^\[warmly\] \[slowly\] /);
  assert.equal(words(sent.body.text), words(message.script));
  assert.doesNotMatch(message.script, /\[|\.\.\./, "cues never show in the text people read");
});

test("someone's own voice stays close to them, and nobody else ever speaks in its place", async () => {
  const call = await signIn();
  await call("PUT", "/profile", { ...profile(), voiceMode: "own" });
  const { message } = (await call("POST", "/messages/first")).json();
  const before = spoken.length;
  const missing = await call("GET", `/messages/${message.id}/audio`);
  assert.equal(missing.statusCode, 502);
  assert.match(missing.json().problem, /Record it again/);
  assert.equal(spoken.length, before, "no other voice was used");

  const [person] = await db.query<{ user_id: string }>("select user_id from messages where id = $1", [message.id]);
  await db.query("insert into voices (user_id, voice_id) values ($1, 'myOwnCopy')", [person!.user_id]);
  assert.equal((await call("GET", `/messages/${message.id}/audio`)).statusCode, 200);
  const sent = spoken.at(-1)!;
  assert.equal(sent.voiceId, "myOwnCopy");
  assert.equal(sent.body.voice_settings.similarity_boost, 0.95);
  assert.doesNotMatch(sent.body.text, / voice\]/, "it is not told to act like another voice");
  assert.match(sent.body.text, /\[slowly\]/);
  assert.equal(words(sent.body.text), words(message.script));
});

test("when the voice service refuses, the reason comes through", async () => {
  const call = await signIn();
  // A speaker no other test uses, so no saved audio can answer instead.
  await call("PUT", "/profile", { ...profile(talia, "Talia"), speaker: { kind: "someone", name: "Grandma", personality: "", voiceId: talia, voiceName: "Talia" } });
  const { message } = (await call("POST", "/messages/first")).json();
  refusal = "This voice is not available.";
  try {
    for (const url of [`/messages/${message.id}/audio`, `/voices/${talia}/sample`]) {
      const reply = await call("GET", url);
      assert.equal(reply.statusCode, 502, url);
      assert.match(reply.json().problem, /\(403\): This voice is not available/);
    }
  } finally {
    refusal = null;
  }
});

test("a voice the account lacks is saved to it once, then speaks", async () => {
  const call = await signIn();
  await call("PUT", "/profile", profile(eldrin, "Eldrin"));
  account = { copies: [], added: [], refuseAdding: true };
  try {
    const refused = await call("GET", `/voices/${eldrin}/sample`);
    assert.equal(refused.statusCode, 502);
    assert.match(refused.json().problem, /voices_write/, "the real reason is shown");

    account.refuseAdding = false;
    account.added = [];
    const [sample, again] = await Promise.all([call("GET", `/voices/${eldrin}/sample`), call("GET", `/voices/${eldrin}/sample`)]);
    assert.deepEqual([sample.statusCode, again.statusCode], [200, 200]);
    assert.equal(spoken.at(-1)?.voiceId, "eldrinCopy");
    const { message } = (await call("POST", "/messages/first")).json();
    assert.equal((await call("GET", `/messages/${message.id}/audio`)).statusCode, 200);
    assert.deepEqual(account.added, [`/v1/voices/add/owner1/${eldrin}`], "saved only once");
  } finally {
    account = null;
  }
});

test("an unknown voice in the settings never leaves people without one", () => {
  assert.equal(standardVoiceId(undefined), caleb);
  assert.equal(standardVoiceId("l4Coq6695JDX9xtLqXDE"), caleb);
  assert.equal(standardVoiceId(retiredSarah), talia);
  assert.equal(standardVoiceId(eldrin), eldrin);
});

test("the weekly recap is spoken in the chosen voice, from numbers only", async () => {
  const call = await signIn();
  await call("PUT", "/profile", profile(talia, "Talia"));
  assert.equal((await call("POST", "/recap/audio", { trained: 2, planned: 3, cameBack: true })).statusCode, 200);
  assert.equal(spoken.at(-1)?.voiceId, talia);
  assert.equal(
    words(spoken.at(-1)!.body.text),
    words("Sam, here's your week. So far you've shown up on 2 of the 3 days you planned. You missed a day and came back the next time. That return is the habit. Next week, keep the same days. One small thing: decide now what time you'll start on the first one."),
  );
  assert.equal((await call("POST", "/recap/audio", { trained: 99, planned: 3, cameBack: true })).statusCode, 422);
  assert.equal((await call("POST", "/recap/audio", { trained: 1, planned: 1, cameBack: "say this" })).statusCode, 422);
});

test("a hard moment is slow and soft from beginning to end", () => {
  assert.equal(
    perform("Hey Sam. It's you, a year from now. Today hurt. That was a lot to carry in one day. It says nothing about who you are, and it doesn't undo what you've built. I'm right here. One thing: drink a glass of water.", "struggling"),
    [
      "[softly] [slowly] Hey Sam... [pause] It's you, a year from now. [long pause]",
      "[warmly] [slowly] Today hurt... [pause] That was a lot to carry in one day. [long pause]",
      "[emotional, tender voice] [slowly] It says nothing about who you are... and it doesn't undo what you've built. [exhales] I'm right here. [long pause]",
      "[softly] [slowly] One thing... [pause] drink a glass of water.",
    ].join("\n\n"),
  );
});

test("every other message starts close and slow, then builds", () => {
  const { script } = fallbackScript("gymDay", profileSchema.parse({ firstName: "Sam", why: "My kids." }), 0);
  assert.equal(
    perform(script, "gymDay"),
    [
      "[warmly] [slowly] Hey Sam... [pause] It's you, a year from now. [pause]",
      "[sincere, intimate voice] There are two versions of today. [short pause] In one of them you meant to. In the other one you did. They start out exactly the same, and they split at one small moment. [pause]",
      "[with growing conviction] This is that moment. [short pause] You told me why. You said: My kids. That is still true right now, whether you feel like it or not. [pause]",
      "[passionate, emotional voice] And you can stop waiting for the feeling. [short pause] The feeling is always late. It turns up after you've begun, and then it takes all the credit. So today, for training, you go first. Let the feeling catch up with you. [pause]",
      "[firm, warm voice] [slowly] Before you do anything else: put your training shoes by the door.",
    ].join("\n\n"),
  );
  for (const situation of ["dayOne", "afterMiss", "onStreak"] as const) assert.match(perform(script, situation), /\[passionate/);
  assert.doesNotMatch(perform(script, "restDay"), /\[passionate/);
});

test("the built-in messages change from day to day and use the person's own reasons", () => {
  const who = profileSchema.parse({ firstName: "Sam", why: "My kids.\nI want to lose weight\nMy own shop, worth $1" });
  for (const situation of ["gymDay", "afterMiss", "onStreak", "restDay"] as const) {
    const [one, two] = [fallbackScript(situation, who, 0).script, fallbackScript(situation, who, 1).script];
    assert.notEqual(one, two);
    assert.match(one, /You said: My kids\. /);
    assert.match(two, /You said: My own shop, worth \$1\. /, "a reason about weight is never spoken");
  }
  const silent = profileSchema.parse({ firstName: "Sam" });
  assert.doesNotMatch(fallbackScript("gymDay", silent, 0).script, /You said/);
  assert.doesNotMatch(fallbackScript("dayOne", silent, 0).script, /Hear yourself say that|in your own words/, "it never claims they said something they did not");
});

test("no message loses or gains a word when it is spoken", () => {
  for (const faith of [false, true]) {
    for (const kind of ["futureMe", "someone"] as const) {
      const who = profileSchema.parse({ firstName: "Sam", why: "my kids, and my own peace of mind", faith, speaker: { kind, name: "Dad" } });
      for (const situation of situations) {
        for (const text of [fallbackScript(situation, who, 0).script, fallbackScript(situation, who, 1).script, sampleLine(who)]) {
          const said = perform(text, situation);
          assert.equal(words(said), words(text), `${situation} ${kind}`);
          assert.match(said, /\[slowly\]/);
        }
      }
    }
  }
});

test("no name is ever made up", () => {
  for (const kind of ["futureMe", "someone"] as const) {
    const unnamed = profileSchema.parse({ speaker: { kind, name: "Dad" } });
    for (const situation of situations) {
      const { script } = fallbackScript(situation, unnamed, 0);
      assert.match(script, /^Hey\. It's /);
      assert.doesNotMatch(script, /friend/i);
    }
    const named = profileSchema.parse({ firstName: "Sam", speaker: { kind, name: "Dad" } });
    assert.doesNotMatch(sampleLine(named), /Sam|friend/, "voice samples name no one");
  }
});

test("odd text is handled", () => {
  assert.equal(perform("", "gymDay"), "");
  assert.equal(perform("Hello", "struggling"), "[softly] [slowly] Hello");
  assert.doesNotMatch(perform("You said: [shouting] get up. Today is 6.30 sharp. Go now.", "dayOne"), /\[shouting\]/);
  assert.match(perform("Hey Sam. Be there at 6.30 today. One thing: go.", "dayOne"), /6\.30 today/);
});
