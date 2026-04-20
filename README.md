# ERP 2.0 × Stripe Advanced UBB

Workshop demo: Singapore-style **Electronic Road Pricing (ERP) 2.0** implemented with **Stripe advanced usage-based billing** — **pricing plans** (v2), **rate cards**, **metered items**, **billing cadence**, **billing intent** subscribe flow, **v2 meter events**, and **invoice preview** scoped to a **billing cadence**. Credits come from **UI top-ups** only (no automatic recurring grant).

## Prerequisites

- Node.js 18+
- Stripe **secret** + **publishable** keys for an account that has **pricing plans / advanced UBB private preview** enabled (Stripe recommends a **sandbox** for `/v2` pricing-plan flows; see [Pricing plans](https://docs.stripe.com/billing/subscriptions/usage-based/pricing-plans)).

## 1. Environment variables

Create `.env.local` in the project root:

```bash
STRIPE_SECRET_KEY=sk_test_...   # or sandbox secret from your preview environment
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...
# Optional — for Stripe webhooks (e.g. stripe listen → /api/webhooks/stripe)
# STRIPE_WEBHOOK_SECRET=whsec_...
```

After `npm run setup`, append the printed lines, especially:

- `NEXT_PUBLIC_STRIPE_CUSTOMER_ID`
- `NEXT_PUBLIC_STRIPE_BILLING_CADENCE_ID`
- `NEXT_PUBLIC_STRIPE_METER_ID_*` (four meters)
- `NEXT_PUBLIC_STRIPE_PRICING_PLAN_ID` (optional reference)
- `STRIPE_UBB_PREVIEW_API_VERSION` (defaults to **`2026-03-25.preview`** — pricing-plan preview APIs require a **`.preview`** Stripe-Version; without it Stripe may return “The API method cannot be found” with a hint to set that header)

Restart `npm run dev` after changing any `NEXT_PUBLIC_*` variable.

### Preview API versions

The app sends **`Stripe-Version`** from `STRIPE_UBB_PREVIEW_API_VERSION` (default **`2026-03-25.preview`**) on v2 billing calls used for pricing plans and **`stripe.v2.billing.meterEvents`**. That **`.preview`** suffix is what Stripe expects for this preview surface; the SDK’s default `2026-03-25.dahlia` alone is not enough for those routes.

**Invoice preview / draft invoices** use **`STRIPE_INVOICE_PREVIEW_API_VERSION`** (default **`2026-03-25.preview`**). The `billing_cadence` parameter is only accepted with a **`.preview`** Stripe-Version; older doc examples used `2025-12-15.clover`, but that can yield “unknown parameter: billing_cadence” on current APIs.

### Credit balance and top-ups

- **Top-ups** in the UI call `POST /api/credit-topup`, which creates a **paid** v1 **credit grant** scoped to **`price_type: metered`** (same pattern as Stripe’s “top-ups” story for credit burndown).
- **Credit balance** uses `billing.credit_balance_summaries` with **`applicability_scope: { price_type: "metered" }`** unless you set **`NEXT_PUBLIC_STRIPE_CREDIT_GRANT_ID`** to pin the summary to one grant.

### Webhooks and live UI (optional)

Stripe **does not push to the browser**. This app uses **Server-Sent Events** (`GET /api/billing-events`): the UI reconnects and receives a `refresh` when:

- **`POST /api/webhooks/stripe`** handles **`billing.credit_grant.created`** / **`billing.credit_grant.updated`** (e.g. changes from the **Dashboard**), after you set **`STRIPE_WEBHOOK_SECRET`** and register the endpoint; for local development use the [Stripe CLI](https://docs.stripe.com/stripe-cli) to forward events, for example:  
  `stripe listen --forward-to localhost:3000/api/webhooks/stripe`  
  (the CLI prints a **webhook signing secret** — put that value in **`STRIPE_WEBHOOK_SECRET`** for local testing).
- **`POST /api/credit-topup`** and **`POST /api/credits-void-all`** call the same notifier so **this app’s** OBU actions refresh other open tabs without waiting for Stripe to round-trip.

If you **only** add or void credits **in this UI**, you do **not** need webhooks or **`STRIPE_WEBHOOK_SECRET`** — polling plus SSE from those API routes is enough. Webhooks add value when grants change **outside** the app (Stripe Dashboard, API scripts, another service).

**Caveats:** In-memory broadcast works with **`next dev`** or a **single long-running Node** server. **Serverless** deployments with many instances need a shared channel (Redis, etc.) so webhooks and SSE share state. **Meter usage** (driving) still relies on **polling** and **refresh-after-drive** — there is no per-tick webhook that mirrors Dashboard “upcoming invoice” aggregation, and Stripe may still aggregate meter data with a short delay.

## 2. Run the setup script

```bash
npm run setup
```

Loads **`.env`** then **`.env.local`** (same idea as Next.js).

It creates:

1. **Pricing plan** (SGD, exclusive tax) and activates **`live_version`**.
2. **Rate card** (monthly servicing) with **four v2 metered items** and **fixed rates** (¢ SGD per km) matching `lib/erp-config.ts`.
3. **Four v1 billing meters** — one **unique** `event_name` per segment. If a meter with that name already exists (e.g. from an earlier run), **`npm run setup` reuses it** instead of failing.
4. **Customer** “John Tan”, **billing profile**, **collection settings** (`send_invoice`), **cadence**, **billing intent** (subscribe → reserve → commit without PaymentIntent).

## 3. Start the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## 4. UI overview

| Area | Purpose |
| --- | --- |
| **Vehicle dashboard** | Plates, driver, map animation, road segment selector, start/stop. |
| **Live usage meter** | Session km, estimates, event log. **OBU “trip balance”** = Start credit − session (demo); **Stripe** line = live API. **Billing**: this session vs full **cadence** period. OBU **top-up** / **void**. |
| **Billing summary** | **Invoice preview** for the **billing cadence** plus **meter summaries** for line math; **Generate invoice** creates a **cadence-scoped** draft invoice and finalizes it. |

## 5. Stripe mapping

| Concept | Stripe |
| --- | --- |
| Road usage | **v2** `POST /v2/billing/meter_events` (SDK: `stripe.v2.billing.meterEvents.create`) |
| Segment rates | **Pricing plan** → **rate card** → **metered item** + **rate** |
| Credits / burndown | **Credit grants** from **+S$1** top-ups in the UI (`price_type: metered`) |
| Who bills whom | **Billing profile** + **cadence** + **pricing plan subscription** (via **billing intent**) |
| Statement | **`invoices.create_preview`** with **`billing_cadence`**, finalize via **`/v1/invoices`** |

## API routes (server-side only)

| Route | Role |
| --- | --- |
| `POST /api/drive` | Sends a **v2** meter event; returns `charge_estimate` (SGD). |
| `GET /api/balance` | **Credit balance summary** (`price_type: metered` or optional grant filter). |
| `GET /api/invoice-preview` | **`create_preview`** with **`billing_cadence`** + meter-derived line breakdown. |
| `POST /api/credit-topup` | Paid **credit grant** top-up (`price_type: metered`). |
| `POST /api/credits-void-all` | Voids non-voided **credit grants** for the customer. |
| `POST /api/webhooks/stripe` | Stripe **webhooks** (optional); verifies **`STRIPE_WEBHOOK_SECRET`**, notifies SSE clients on credit-grant events. |
| `GET /api/billing-events` | **Server-Sent Events** stream; sends **`refresh`** when grants change. |
| `POST /api/finalize-invoice` | Creates a **cadence** invoice draft (`send_invoice`), then finalizes. |

The **secret key** is only used in these routes and in `scripts/setup.ts`, never in the browser.
