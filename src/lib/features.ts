// Paid challenges (Stripe) are switched off unless this is set to "true".
// While off, practice is free and unlimited, and every "pick a challenge"
// link goes to the practice room instead of the pricing page.
export const PAYMENTS_ENABLED = process.env.NEXT_PUBLIC_PAYMENTS_ENABLED === "true";

// Where the main call-to-action buttons send people.
export const START_HREF = PAYMENTS_ENABLED ? "/pricing" : "/practice";
