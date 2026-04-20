/**
 * Advanced UBB pricing-plan /v2 billing routes are preview-gated. Stripe returns
 * "The API method cannot be found (Hint: ... you must explicitly specify a .preview Stripe-Version ...)"
 * unless requests use a Stripe-Version whose suffix is `.preview` (e.g. `2026-03-25.preview`).
 * Override with STRIPE_UBB_PREVIEW_API_VERSION if Stripe gives you a different preview string.
 */
export const STRIPE_UBB_PREVIEW =
  process.env.STRIPE_UBB_PREVIEW_API_VERSION ?? "2026-03-25.preview";

/**
 * `billing_cadence` on `/v1/invoices/create_preview` (and cadence invoice create) is preview-gated:
 * Stripe returns "unknown parameter: billing_cadence" unless Stripe-Version uses a `.preview` suffix
 * (e.g. `2026-03-25.preview`). `2025-12-15.clover` / `dahlia` alone are not enough.
 */
export const STRIPE_INVOICE_PREVIEW_API_VERSION =
  process.env.STRIPE_INVOICE_PREVIEW_API_VERSION ?? "2026-03-25.preview";
