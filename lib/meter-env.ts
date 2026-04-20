import { ROAD_SEGMENTS, type RoadSegmentKey } from "@/lib/erp-config";

/** Env key used by setup + APIs (same as legacy metered prices demo). */
export function meterIdEnvName(key: RoadSegmentKey): string {
  return `NEXT_PUBLIC_STRIPE_METER_ID_${key.toUpperCase()}`;
}

export function meterIdsFromEnv(): Array<{ key: RoadSegmentKey; meterId: string }> {
  const out: Array<{ key: RoadSegmentKey; meterId: string }> = [];
  for (const seg of ROAD_SEGMENTS) {
    const v = process.env[meterIdEnvName(seg.key)];
    if (v) out.push({ key: seg.key, meterId: v });
  }
  return out;
}
