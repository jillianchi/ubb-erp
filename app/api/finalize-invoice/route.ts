import { NextResponse } from "next/server";
import { STRIPE_INVOICE_PREVIEW_API_VERSION } from "@/lib/stripe-ubb-config";
import { getStripe } from "@/lib/stripe-server";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      customerId?: string;
      cadenceId?: string;
    };
    const { customerId, cadenceId } = body;
    if (!customerId || !cadenceId) {
      return NextResponse.json(
        { error: "customerId and cadenceId are required" },
        { status: 400 },
      );
    }

    const stripe = getStripe();

    const draft = (await stripe.rawRequest(
      "POST",
      "/v1/invoices",
      {
        customer: customerId,
        billing_cadence: cadenceId,
        collection_method: "send_invoice",
        days_until_due: 30,
        auto_advance: false,
      },
      { apiVersion: STRIPE_INVOICE_PREVIEW_API_VERSION },
    )) as { id: string };

    const finalized = await stripe.invoices.finalizeInvoice(draft.id);

    const invoiceDashboardUrl = `https://dashboard.stripe.com/test/invoices/${finalized.id}`;
    const invoice_url =
      finalized.hosted_invoice_url ??
      finalized.invoice_pdf ??
      invoiceDashboardUrl;

    const cadenceDashboardUrl = `https://dashboard.stripe.com/test/customers/${customerId}`;

    return NextResponse.json({
      invoice_id: finalized.id,
      invoice_url,
      /** This specific invoice (mid-cycle / manual bill). */
      invoice_dashboard_url: invoiceDashboardUrl,
      /** Customer record in Dashboard (cadence billing is under customer / Workbench in preview). */
      cadence_dashboard_url: cadenceDashboardUrl,
      /** @deprecated use invoice_dashboard_url */
      dashboard_url: invoiceDashboardUrl,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
