// Day arithmetic in the user's own time zone. A day is the text "YYYY-MM-DD".

export function localDay(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Minutes after local midnight. */
export function localMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return value("hour") * 60 + value("minute");
}

export function addDays(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/** Monday = 1 … Sunday = 7, matching the app. */
export function weekdayIndex(day: string): number {
  return ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

export function validTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** When each message of the day arrives, as minutes after midnight. Mirrors the app. */
export function messageMinutes(hour: number, minute: number, perDay: number): number[] {
  const first = hour * 60 + minute;
  const gaps = perDay >= 3 ? [0, 300, 600] : perDay === 2 ? [0, 480] : [0];
  const times: number[] = [];
  for (const gap of gaps) {
    const time = Math.min(first + gap, 23 * 60);
    if (!times.includes(time)) times.push(time);
  }
  return times;
}

/**
 * Days in a row with a message heard. A missed day sets it back to zero unless it was restored.
 * Today does not break it until the day is over.
 */
export function streak(heard: Set<string>, restored: Set<string>, today: string): number {
  let total = 0;
  for (let offset = 0; offset < 400; offset++) {
    const day = addDays(today, -offset);
    if (heard.has(day)) total += 1;
    else if (offset === 0 || restored.has(day)) continue;
    else break;
  }
  return total;
}

/** The streak a recent missed day broke, while it can still be restored (one or two missed days). */
export function lostStreak(heard: Set<string>, restored: Set<string>, today: string): { days: string[]; length: number } | null {
  const missed: string[] = [];
  let offset = 1;
  while (offset <= 3 && !heard.has(addDays(today, -offset))) {
    const day = addDays(today, -offset);
    if (!restored.has(day)) missed.push(day);
    offset += 1;
  }
  if (missed.length === 0 || missed.length > 2 || !heard.has(addDays(today, -offset))) return null;
  let length = 0;
  for (; offset < 400; offset++) {
    const day = addDays(today, -offset);
    if (heard.has(day)) length += 1;
    else if (!restored.has(day)) break;
  }
  return { days: missed, length };
}

/** Trained days in a row. Planned rest days and an unlogged today do not break it. */
export function trainingStreak(trained: Set<string>, trainingDays: number[], today: string): number {
  let total = 0;
  for (let offset = 0; offset < 400; offset++) {
    const day = addDays(today, -offset);
    if (trained.has(day)) total += 1;
    else if (offset === 0 || !trainingDays.includes(weekdayIndex(day))) continue;
    else break;
  }
  return total;
}
