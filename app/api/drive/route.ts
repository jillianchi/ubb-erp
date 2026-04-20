import { NextResponse } from "next/server";
import { chargeForKm, ROAD_SEGMENTS, type RoadSegmentKey } from "@/lib/erp-config";
import { STRIPE_UBB_PREVIEW } from "@/lib/stripe-ubb-config";
import { getStripe } from "@/lib/stripe-server";

export const runtime = "nodejs";

function resolveSegment(
  roadType: string,
  timeOfDay: string,
): { key: RoadSegmentKey; eventName: string } | null {
  const rt = roadType.toLowerCase();
  const td = timeOfDay.toLowerCase().replace("-", "_");
  const seg = ROAD_SEGMENTS.find(
    (s) => s.roadType === rt && s.timeOfDay === td,
  );
  if (!seg) return null;
  return { key: seg.key, eventName: seg.stripeEventName };
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      customerId?: string;
      roadType?: string;
      timeOfDay?: string;
      km?: number;
    };

    const { customerId, roadType, timeOfDay, km } = body;
    if (!customerId || !roadType || !timeOfDay || km == null) {
      return NextResponse.json(
        { error: "customerId, roadType, timeOfDay, and km are required" },
        { status: 400 },
      );
    }

    const resolved = resolveSegment(roadType, timeOfDay);
    if (!resolved) {
      return NextResponse.json(
        {
          error:
            "Unknown roadType/timeOfDay combination. Use roadType cbd|expressway and timeOfDay peak|off_peak",
        },
        { status: 400 },
      );
    }

    const stripe = getStripe();
    const charge_estimate = chargeForKm(resolved.key, km);

    await stripe.v2.billing.meterEvents.create(
      {
        event_name: resolved.eventName,
        identifier: crypto.randomUUID(),
        payload: {
          value: String(km),
          stripe_customer_id: customerId,
          road_type: String(roadType),
          time_of_day: String(timeOfDay),
        },
      },
      { apiVersion: STRIPE_UBB_PREVIEW },
    );

    return NextResponse.json({ success: true, charge_estimate });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
