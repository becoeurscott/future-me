// What each plan includes in a day. Every message costs an AI call and a voice call, and the yearly
// and monthly plans bring in far less per month than the weekly one, so they carry one message a day and no extras.
// Plan in the app's Models.swift shows the same numbers: change both together.

export interface Allowance {
  /** Daily messages at the times the person chose. */
  messagesPerDay: number;
  /** "I'm struggling" messages. */
  extrasPerDay: number;
}

const full: Allowance = { messagesPerDay: 3, extrasPerDay: 2 };
const oneADay: Allowance = { messagesPerDay: 1, extrasPerDay: 0 };

/** True for the yearly and monthly products, as the App Store names them: com.ebenezer.futureme.yearly and .monthly. */
export const isOneADay = (product: string | null | undefined): boolean => /yearly|monthly/i.test(product ?? "");

/** What someone may have today. Only a yearly or monthly plan that is active right now is held to the smaller amount. */
export const allowanceFor = (subscription: { active: boolean; product: string | null }): Allowance =>
  subscription.active && isOneADay(subscription.product) ? oneADay : full;
