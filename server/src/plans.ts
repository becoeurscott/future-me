// What each plan includes in a day. Every message costs an AI call and a voice call, and the yearly
// plan brings in a fraction of the weekly one per month, so it carries one message a day and no extras.
// Plan.swift in the app shows the same numbers: change both together.

export interface Allowance {
  /** Daily messages at the times the person chose. */
  messagesPerDay: number;
  /** "I'm struggling" messages. */
  extrasPerDay: number;
}

const full: Allowance = { messagesPerDay: 3, extrasPerDay: 2 };
const yearly: Allowance = { messagesPerDay: 1, extrasPerDay: 0 };

/** True for the yearly product, as the App Store names it: com.ebenezer.futureme.yearly. */
export const isYearly = (product: string | null | undefined): boolean => Boolean(product?.toLowerCase().includes("yearly"));

/** What someone may have today. Only a yearly plan that is active right now is held to the smaller amount. */
export const allowanceFor = (subscription: { active: boolean; product: string | null }): Allowance =>
  subscription.active && isYearly(subscription.product) ? yearly : full;
