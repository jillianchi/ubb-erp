import { NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe-server";

export const runtime = "nodejs";

function creditGrantId(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_STRIPE_CREDIT_GRANT_ID ||
    process.env.STRIPE_CREDIT_GRANT_ID ||
    undefined
  );
}

export async function GET(req: Request) {
  const customerId = new URL(req.url).searchParams.get("customerId");

  if (!customerId) {
    return NextResponse.json({ error: "customerId is required" }, { status: 400 });
  }

  try {
    const stripe = getStripe();

    const grantId = creditGrantId();
    const summary = await stripe.billing.creditBalanceSummaries.retrieve({
      customer: customerId,
      filter: grantId
        ? { type: "credit_grant", credit_grant: grantId }
        : {
            type: "applicability_scope",
            applicability_scope: { price_type: "metered" },
          },
    });

    let cents = 0;
    for (const b of summary.balances) {
      const v = b.available_balance?.monetary?.value;
      if (typeof v === "number") cents += v;
    }

    return NextResponse.json({
      balance: cents / 100,
      currency: "sgd" as const,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
