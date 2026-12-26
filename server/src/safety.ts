const phrases = [
  "kill myself", "suicide", "suicidal", "self-harm", "self harm", "hurt myself", "harm myself",
  "end my life", "want to die", "wanted to die", "not eating", "stop eating", "stopped eating", "starve",
  "starving myself", "purge", "purging", "make myself sick", "don't deserve to eat",
];

/**
 * True when the text mentions self-harm or not eating. The app then shows support resources
 * instead of a motivation message, and the text is never passed to the writer.
 */
export function needsSupport(text: string): boolean {
  const lowered = text.toLowerCase().replaceAll("’", "'");
  return phrases.some((phrase) => lowered.includes(phrase));
}

export const supportResources = [
  { name: "988 Suicide & Crisis Lifeline (US)", contact: "Call or text 988" },
  { name: "Emergency services (EU)", contact: "Call 112" },
  { name: "Find a helpline in your country", contact: "https://findahelpline.com" },
];
