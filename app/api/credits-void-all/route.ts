import { NextResponse } from "next/server";
import { notifyBillingRefresh } from "@/lib/billing-notify";
import { getStripe } from "@/lib/stripe-server";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { customerId?: string };
    const { customerId } = body;

    if (!customerId) {
      return NextResponse.json({ error: "customerId is required" }, { status: 400 });
    }

    const stripe = getStripe();
    let starting_after: string | undefined;
    let voided = 0;
    const errors: string[] = [];

    for (;;) {
      const page = await stripe.billing.creditGrants.list({
        customer: customerId,
        limit: 100,
        ...(starting_after ? { starting_after } : {}),
      });

      for (const g of page.data) {
        if (g.voided_at != null) continue;
        try {
          await stripe.billing.creditGrants.voidGrant(g.id);
          voided++;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          errors.push(`${g.id}: ${msg}`);
        }
      }

      if (!page.has_more) break;
      const last = page.data[page.data.length - 1];
      if (!last) break;
      starting_after = last.id;
    }

    const summary = await stripe.billing.creditBalanceSummaries.retrieve({
      customer: customerId,
      filter: {
        type: "applicability_scope",
        applicability_scope: { price_type: "metered" },
      },
    });

    let balanceCents = 0;
    for (const b of summary.balances) {
      const v = b.available_balance?.monetary?.value;
      if (typeof v === "number") balanceCents += v;
    }

    notifyBillingRefresh();

    return NextResponse.json({
      success: true,
      voided,
      errors,
      balance: balanceCents / 100,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
