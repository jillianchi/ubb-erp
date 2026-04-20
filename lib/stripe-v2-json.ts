import type Stripe from "stripe";
import { STRIPE_UBB_PREVIEW } from "@/lib/stripe-ubb-config";

export async function stripeV2Post<T>(
  stripe: Stripe,
  path: string,
  body: Record<string, unknown>,
): Promise<T> {
  return stripe.rawRequest("POST", path, body, {
    apiVersion: STRIPE_UBB_PREVIEW,
  }) as Promise<T>;
}

export async function stripeV2Get<T>(
  stripe: Stripe,
  path: string,
): Promise<T> {
  return stripe.rawRequest("GET", path, undefined, {
    apiVersion: STRIPE_UBB_PREVIEW,
  }) as Promise<T>;
}
