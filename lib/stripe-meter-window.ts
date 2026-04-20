/** Stripe meter event summaries require Unix timestamps aligned to minute boundaries. */

export function meterWindowStart(periodStartUnix: number): number {
  return Math.floor(periodStartUnix / 60) * 60;
}

/** Exclusive end for listEventSummaries; advance to next minute boundary after `now`. */
export function meterWindowEnd(nowUnix: number): number {
  return Math.ceil(nowUnix / 60) * 60;
}
