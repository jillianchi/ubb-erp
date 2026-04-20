/** Road / time segments for ERP demo — rates are SGD per km (Stripe prices use cents). */

export type RoadType = "cbd" | "expressway";
export type TimeOfDay = "peak" | "off_peak";

export type RoadSegmentKey =
  | "cbd_peak"
  | "cbd_off_peak"
  | "expressway_peak"
  | "expressway_off_peak";

export type RoadSegment = {
  key: RoadSegmentKey;
  label: string;
  /** Stripe meter `event_name` (must be unique per meter in the account). */
  stripeEventName: string;
  roadType: RoadType;
  timeOfDay: TimeOfDay;
  /** SGD per km */
  ratePerKm: number;
};

export const ROAD_SEGMENTS: RoadSegment[] = [
  {
    key: "cbd_peak",
    label: "CBD (Peak)",
    /** Distinct from other segments — Stripe allows only one active meter per `event_name` per account. */
    stripeEventName: "road_usage_cbd_peak",
    roadType: "cbd",
    timeOfDay: "peak",
    ratePerKm: 0.5,
  },
  {
    key: "cbd_off_peak",
    label: "CBD (Off-Peak)",
    stripeEventName: "road_usage_cbd_off_peak",
    roadType: "cbd",
    timeOfDay: "off_peak",
    /** 0.30 SGD/km → 0.5 km ticks bill exactly S$0.15 (avoids 0.25×0.5 rounding drift vs Stripe). */
    ratePerKm: 0.3,
  },
  {
    key: "expressway_peak",
    label: "Expressway (Peak)",
    stripeEventName: "road_usage_expressway_peak",
    roadType: "expressway",
    timeOfDay: "peak",
    ratePerKm: 0.2,
  },
  {
    key: "expressway_off_peak",
    label: "Expressway (Off-Peak)",
    stripeEventName: "road_usage_expressway_off_peak",
    roadType: "expressway",
    timeOfDay: "off_peak",
    ratePerKm: 0.1,
  },
];

export function segmentByKey(key: RoadSegmentKey): RoadSegment {
  const s = ROAD_SEGMENTS.find((r) => r.key === key);
  if (!s) throw new Error(`Unknown road segment: ${key}`);
  return s;
}

export function chargeForKm(key: RoadSegmentKey, km: number): number {
  const s = segmentByKey(key);
  return Math.round(km * s.ratePerKm * 100) / 100;
}
