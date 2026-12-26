import { z } from "zod";
import file from "./onboarding.json" with { type: "json" };
import { needsSupport } from "./safety.ts";

// What the app asks during setup, in order, and when each question appears.
//
// onboarding.json is the only place to add, change, reorder or remove a question. The app ships
// with a copy and fetches the newest one from GET /onboarding, so a change here needs no app update.

const condition = z.object({ question: z.string(), any: z.array(z.string()).min(1) });

const questionSchema = z.object({
  id: z.string().min(1).max(40),
  /** "screen" is a built-in screen of the app: goal, account, speaker, schedule or summary. */
  kind: z.enum(["choice", "text", "screen"]),
  /** What the answer is about. The writer and the summary both use it. */
  label: z.string().default(""),
  title: z.string().default(""),
  detail: z.string().optional(),
  placeholder: z.string().optional(),
  note: z.string().optional(),
  options: z.array(z.object({ id: z.string().min(1).max(40), title: z.string(), detail: z.string().optional(), icon: z.string().optional() })).default([]),
  /** How many options can be picked. */
  max: z.number().int().min(1).default(1),
  /** Lets the person type an answer of their own. */
  other: z.boolean().default(false),
  otherPlaceholder: z.string().optional(),
  optional: z.boolean().default(false),
  /** Every condition must hold. "other" matches a typed answer. */
  showIf: z.array(condition).default([]),
  /** Only when this option was picked first: the longer branch is for what matters most. */
  onlyIfFirst: z.object({ question: z.string(), choice: z.string() }).optional(),
  /** The AI may ask up to two questions back about this answer. */
  followUp: z.boolean().default(false),
  /** A text answer given as a list, most important first: lines shown, lines needed, lines allowed, and the hint in each. Kept as one line per item. */
  list: z.object({ show: z.number().int().min(1), need: z.number().int().min(1), max: z.number().int().min(1).max(5), hints: z.array(z.string()) }).optional(),
  /** Not asked in setup, only offered in Settings. */
  later: z.boolean().default(false),
});

const goalSchema = z.object({
  id: z.string(),
  title: z.string(),
  icon: z.string(),
  for: z.array(z.string()),
  /** Completes "You've decided to ...". Never mentions weight or results. */
  phrase: z.string(),
  /** Completes "one of your days for ...". */
  activity: z.string(),
  /** Completes "One thing for today: ...". */
  step: z.string(),
  /** Only these goals may be spoken of as training. */
  sport: z.boolean().default(false),
});

export const catalogue = z.object({ version: z.number(), questions: z.array(questionSchema), goals: z.array(goalSchema) }).parse(file);
/** The file as written, for the app. */
export const catalogueFile = file;

export type Question = z.infer<typeof questionSchema>;
export type Goal = z.infer<typeof goalSchema>;

const byId = new Map(catalogue.questions.map((question) => [question.id, question]));
export const findQuestion = (id: string): Question | undefined => byId.get(id);
export const findGoal = (id: string): Goal | undefined => catalogue.goals.find((goal) => goal.id === id);

export interface Answer {
  choices: string[];
  text: string;
}

/** Keeps answers to questions we ask, and only the options they offer. */
export function knownAnswers(answers: Record<string, Answer>): Record<string, Answer> {
  const kept: Record<string, Answer> = {};
  for (const [id, answer] of Object.entries(answers)) {
    const question = byId.get(id);
    if (!question || question.kind === "screen") continue;
    const choices = answer.choices.filter((choice) => question.options.some((option) => option.id === choice)).slice(0, question.max);
    const text = question.kind === "text" || question.other ? answer.text : "";
    if (choices.length > 0 || text) kept[id] = { choices, text };
  }
  return kept;
}

/** The items of a list answer, most important first. */
export const answerLines = (text: string): string[] => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

/** An answer in the words the person saw. A list is numbered, so its order is kept. */
export function answerText(question: Question, answer: Answer): string {
  const lines = question.list ? answerLines(answer.text) : [];
  if (lines.length > 1) return lines.map((line, index) => `${index + 1}. ${line}`).join("; ");
  const picked = answer.choices.flatMap((choice) => question.options.find((option) => option.id === choice)?.title ?? []);
  return [...picked, answer.text].filter(Boolean).join("; ");
}

/** Earlier answers for the follow-up question. What someone said about their faith stays out: the AI does not need it there. */
export function answersWithoutFaith(answered: Record<string, Answer>): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [id, answer] of Object.entries(answered).slice(0, 60)) {
    const question = findQuestion(id);
    if (!question || id.startsWith("faith") || needsSupport(answer.text)) continue;
    const text = answerText(question, { ...answer, choices: answer.choices.filter((choice) => choice !== "faith") });
    if (text) kept[question.title] = text;
  }
  return kept;
}
