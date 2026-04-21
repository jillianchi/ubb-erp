import { ErpDemoClient } from "./erp-demo-client";

export const dynamic = "force-dynamic";

export default function Page() {
  const customerId = process.env.NEXT_PUBLIC_STRIPE_CUSTOMER_ID ?? "";
  const cadenceId = process.env.NEXT_PUBLIC_STRIPE_BILLING_CADENCE_ID ?? "";
  return (
    <ErpDemoClient key={`${customerId}-${cadenceId}`} customerId={customerId} cadenceId={cadenceId} />
  );
}
