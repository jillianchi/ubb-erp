import { NextResponse } from "next/server";
import { notifyBillingRefresh } from "@/lib/billing-notify";
import { getStripe } from "@/lib/stripe-server";

export const runtime = "nodejs";

const MIN_SGD = 0.5;
const MAX_SGD = 500;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      customerId?: string;
      amountSgd?: number;
    };
    const { customerId, amountSgd } = body;

    if (!customerId) {
      return NextResponse.json({ error: "customerId is required" }, { status: 400 });
    }
    if (amountSgd == null || Number.isNaN(amountSgd)) {
      return NextResponse.json({ error: "amountSgd is required" }, { status: 400 });
    }

    if (amountSgd < MIN_SGD || amountSgd > MAX_SGD) {
      return NextResponse.json(
        { error: `amountSgd must be between ${MIN_SGD} and ${MAX_SGD}` },
        { status: 400 },
      );
    }

    const cents = Math.round(amountSgd * 100);
    if (cents < 1) {
      return NextResponse.json({ error: "Amount too small" }, { status: 400 });
    }

    const stripe = getStripe();

    const grant = await stripe.billing.creditGrants.create({
      customer: customerId,
      name: `ERP demo top-up (${amountSgd} SGD)`,
      category: "paid",
      amount: {
        type: "monetary",
        monetary: { currency: "sgd", value: cents },
      },
      applicability_config: {
        scope: { price_type: "metered" },
      },
    });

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
      grant_id: grant.id,
      balance: balanceCents / 100,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
