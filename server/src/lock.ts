import { z } from "zod";
import type { DB } from "./db.ts";
import { catalogue } from "./questions.ts";

// Two things the admin dashboard decides for the app: whether it may run, and the names of the
// setup screens the app reports reaching.

/** What the dashboard can set. A pause stops every build; a minimum build stops only older ones. */
export const lockSchema = z.object({
  paused: z.boolean().default(false),
  pausedMessage: z.string().trim().max(240).default(""),
  /** Builds with a lower number are asked to update. 0 lets every build in. */
  minimumBuild: z.number().int().min(0).max(1_000_000).default(0),
  updateMessage: z.string().trim().max(240).default(""),
  /** Where "Update" takes people: the App Store page. Empty hides the button. */
  updateUrl: z.string().trim().max(300).refine((value) => value === "" || /^https:\/\/\S+$/.test(value), "Must start with https://").default(""),
});
export type Lock = z.infer<typeof lockSchema>;

export async function loadLock(db: DB): Promise<Lock> {
  const rows = await db.query<{ value: unknown }>("select value from settings where key = 'lock'");
  const saved = lockSchema.safeParse(rows[0]?.value ?? {});
  return saved.success ? saved.data : lockSchema.parse({});
}

export async function saveLock(db: DB, lock: Lock): Promise<void> {
  await db.query("insert into settings (key, value) values ('lock', $1::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()", [JSON.stringify(lock)]);
}

/** What one build of the app is told. A build that sends no number is never asked to update. */
export function appStatus(lock: Lock, build: number | null) {
  if (lock.paused) {
    return { locked: true, reason: "paused" as const, message: lock.pausedMessage || "We're making some changes. Please come back a little later.", updateUrl: null };
  }
  if (build !== null && build < lock.minimumBuild) {
    return { locked: true, reason: "update" as const, message: lock.updateMessage || "This version of Morrow me is no longer supported. Update to keep hearing your messages.", updateUrl: lock.updateUrl || null };
  }
  return { locked: false, reason: null, message: "", updateUrl: null };
}

// The setup screens in the order the app shows them. The app reports a screen's key when it opens.

const builtIn: Record<string, string> = {
  welcome: "Welcome", goal: "Choose a goal", account: "Sign in with Apple", speaker: "Who speaks", describe: "Describe who speaks",
  schedule: "Days and times", summary: "Review the answers", consent: "Agree to a voice copy", talk: "Record their voice", voice: "Choose a voice",
  building: "Writing the first message", firstMessage: "Hear the first message", notifications: "Allow alerts",
};

export interface SetupStep {
  key: string;
  label: string;
  /** Not everyone sees it: it depends on earlier answers. */
  some: boolean;
}

export const setupSteps: SetupStep[] = [
  { key: "welcome", label: builtIn.welcome!, some: false },
  ...catalogue.questions.filter((question) => !question.later).flatMap((question): SetupStep[] => {
    if (question.kind !== "screen") return [{ key: `question:${question.id}`, label: question.title || question.label, some: question.showIf.length > 0 || Boolean(question.onlyIfFirst) }];
    const screen = { key: question.id, label: builtIn[question.id] ?? question.id, some: false };
    return question.id === "speaker" ? [screen, { key: "describe", label: builtIn.describe!, some: true }] : [screen];
  }),
  { key: "consent", label: builtIn.consent!, some: true },
  { key: "talk", label: builtIn.talk!, some: true },
  { key: "voice", label: builtIn.voice!, some: true },
  { key: "building", label: builtIn.building!, some: false },
  { key: "firstMessage", label: builtIn.firstMessage!, some: false },
  { key: "notifications", label: builtIn.notifications!, some: false },
];

const stepKeys = new Set(setupSteps.map((step) => step.key));
/** A step the app may report. Anything else is refused, so nothing typed by a person can arrive this way. */
export const knownStep = (key: string): boolean => stepKeys.has(key);
