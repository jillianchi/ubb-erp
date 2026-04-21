# Stripe UBB demo

**Requires:** Node 18+, Stripe keys, [pricing plans / advanced UBB](https://docs.stripe.com/billing/subscriptions/usage-based/pricing-plans) on the account.

```bash
# .env.local — minimal
STRIPE_SECRET_KEY=sk_test_...
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...
```

```bash
npm install
npm run setup    # prints more env vars — append to .env.local
npm run dev      # restart after changing NEXT_PUBLIC_*
```

Optional: `STRIPE_WEBHOOK_SECRET` for `/api/webhooks/stripe`. Preview API version defaults are in `lib/stripe-ubb-config.ts`.
