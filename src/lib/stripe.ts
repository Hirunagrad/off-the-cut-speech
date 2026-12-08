import Stripe from "stripe";

// Created on first use so a missing key can't break the build.
let client: Stripe | null = null;

export const isStripeConfigured = () => Boolean(process.env.STRIPE_SECRET_KEY);

export function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error("Stripe is not configured. Set STRIPE_SECRET_KEY.");
  }
  if (!client) {
    client = new Stripe(process.env.STRIPE_SECRET_KEY, {
      // Pinned to the version the webhook was written against.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      apiVersion: "2024-04-10" as any,
    });
  }
  return client;
}
