"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { chargeForKm, type RoadSegmentKey } from "@/lib/erp-config";

/** Stripe brand purple */
const ACCENT = "#635BFF";

const ROAD_OPTIONS: {
  key: RoadSegmentKey;
  label: string;
  roadType: string;
  timeOfDay: string;
}[] = [
  { key: "cbd_peak", label: "CBD (Peak)", roadType: "cbd", timeOfDay: "peak" },
  {
    key: "cbd_off_peak",
    label: "CBD (Off-Peak)",
    roadType: "cbd",
    timeOfDay: "off_peak",
  },
  {
    key: "expressway_peak",
    label: "Expressway (Peak)",
    roadType: "expressway",
    timeOfDay: "peak",
  },
  {
    key: "expressway_off_peak",
    label: "Expressway (Off-Peak)",
    roadType: "expressway",
    timeOfDay: "off_peak",
  },
];

type LogEntry = { id: string; text: string };

type InvoicePreview = {
  line_items: {
    description: string;
    amount: number;
    quantity: number | null;
    unit_amount: number | null;
  }[];
  total: number;
  credits_applied: number;
  amount_due: number;
};

function fingerprintInvoicePreview(inv: InvoicePreview): string {
  return JSON.stringify({
    total: inv.total,
    credits: inv.credits_applied,
    due: inv.amount_due,
    lines: inv.line_items.map((li) => [li.description, li.amount]),
  });
}

export function ErpDemoClient({ customerId, cadenceId }: { customerId: string; cadenceId: string }) {
  const [roadKey, setRoadKey] = useState<RoadSegmentKey>("cbd_peak");
  const road = ROAD_OPTIONS.find((r) => r.key === roadKey)!;

  const [driving, setDriving] = useState(false);
  const [sessionKm, setSessionKm] = useState(0);
  const [sessionCharge, setSessionCharge] = useState(0);
  const [balance, setBalance] = useState<number | null>(null);
  const [invoice, setInvoice] = useState<InvoicePreview | null>(null);
  const [invoicePreviewError, setInvoicePreviewError] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [topUpBusy, setTopUpBusy] = useState(false);
  const [topUpError, setTopUpError] = useState<string | null>(null);
  const [voidBusy, setVoidBusy] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);
  const [lastCadencePreviewAt, setLastCadencePreviewAt] = useState<number | null>(null);
  /** Bumps when Stripe returns different cadence numbers than the last successful preview. */
  const [cadencePreviewRevision, setCadencePreviewRevision] = useState(0);
  const [cadenceTotalsJustUpdated, setCadenceTotalsJustUpdated] = useState(false);
  /** After Stop, show cadence as updating until Stripe returns a different preview than at stop (see ref). */
  const [cadencePreviewUpdatingAfterStop, setCadencePreviewUpdatingAfterStop] = useState(false);
  const cadencePreviewUpdatingAfterStopRef = useRef(false);
  /** Fingerprint of last successful preview when user pressed Stop; amber until API returns something else. */
  const cadenceFingerprintAtStopRef = useRef<string | null>(null);
  const invoicePreviewFingerprintRef = useRef<string | null>(null);

  const driveTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** Staggered refetches after each meter tick — Stripe may aggregate usage/credits a moment later. */
  const driveSyncTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  /** Credit balance snapshot when you pressed Start — used for instant OBU estimate (same trip math as the log). */
  const creditAtDriveStartRef = useRef<number | null>(null);

  const pushLog = useCallback((text: string) => {
    setLogs((prev) => [{ id: crypto.randomUUID(), text }, ...prev].slice(0, 40));
  }, []);

  const fetchBalance = useCallback(async () => {
    if (!customerId) return;
    try {
      const qs = new URLSearchParams({ customerId });
      const res = await fetch(`/api/balance?${qs}`, { cache: "no-store" });
      const data = await res.json();
      if (res.ok) setBalance(data.balance);
    } catch {
      /* ignore */
    }
  }, [customerId]);

  const fetchInvoice = useCallback(async () => {
    if (!customerId || !cadenceId) return;
    try {
      const qs = new URLSearchParams({ customerId, cadenceId });
      const res = await fetch(`/api/invoice-preview?${qs}`, { cache: "no-store" });
      const data = (await res.json()) as { error?: string } & Partial<InvoicePreview>;
      if (res.ok) {
        const inv = data as InvoicePreview;
        setInvoice(inv);
        setInvoicePreviewError(null);
        setLastCadencePreviewAt(Date.now());
        const fp = fingerprintInvoicePreview(inv);
        const prev = invoicePreviewFingerprintRef.current;
        if (prev === null) {
          invoicePreviewFingerprintRef.current = fp;
          setCadencePreviewRevision(1);
        } else if (prev !== fp) {
          invoicePreviewFingerprintRef.current = fp;
          setCadencePreviewRevision((n) => n + 1);
          setCadenceTotalsJustUpdated(true);
        }
        if (cadencePreviewUpdatingAfterStopRef.current) {
          const snap = cadenceFingerprintAtStopRef.current;
          if (snap === null || fp !== snap) {
            setCadencePreviewUpdatingAfterStop(false);
            cadenceFingerprintAtStopRef.current = null;
          }
        }
      } else {
        setInvoicePreviewError(
          typeof data.error === "string" ? data.error : "Could not load invoice preview",
        );
      }
    } catch {
      setInvoicePreviewError("Network error loading preview");
    }
  }, [customerId, cadenceId]);

  useEffect(() => {
    if (!cadenceTotalsJustUpdated) return;
    const t = window.setTimeout(() => setCadenceTotalsJustUpdated(false), 10_000);
    return () => window.clearTimeout(t);
  }, [cadenceTotalsJustUpdated]);

  useEffect(() => {
    cadencePreviewUpdatingAfterStopRef.current = cadencePreviewUpdatingAfterStop;
  }, [cadencePreviewUpdatingAfterStop]);

  /** Push refreshes when credit grants change (SSE). Webhooks + our credit APIs call `notifyBillingRefresh`. */
  useEffect(() => {
    if (!customerId) return;
    const es = new EventSource("/api/billing-events");
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data as string) as { type?: string };
        if (data.type === "refresh") {
          void fetchBalance();
          void fetchInvoice();
        }
      } catch {
        /* ignore */
      }
    };
    return () => es.close();
  }, [customerId, fetchBalance, fetchInvoice]);

  /** Polling fallback: faster while driving (meter sync), slower when idle. */
  useEffect(() => {
    const periodMs = driving ? 3_000 : 25_000;
    const tick = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      void fetchBalance();
      void fetchInvoice();
    };
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, periodMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [driving, fetchBalance, fetchInvoice]);

  useEffect(() => {
    return () => {
      for (const t of driveSyncTimersRef.current) clearTimeout(t);
      driveSyncTimersRef.current = [];
    };
  }, []);

  const fireDrive = useCallback(async () => {
    if (!customerId) return;
    const km = 0.5;
    const res = await fetch("/api/drive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId,
        roadType: road.roadType,
        timeOfDay: road.timeOfDay,
        km,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushLog(`Error: ${data.error ?? res.statusText}`);
      return;
    }
    const est = data.charge_estimate as number;
    setSessionKm((k) => k + km);
    setSessionCharge((c) => Math.round((c + est) * 100) / 100);
    pushLog(`${km} km on ${road.label} — S$${est.toFixed(2)} estimated`);

    for (const t of driveSyncTimersRef.current) clearTimeout(t);
    driveSyncTimersRef.current = [];
    const syncBilling = () => {
      void fetchBalance();
      void fetchInvoice();
    };
    syncBilling();
    driveSyncTimersRef.current.push(
      setTimeout(syncBilling, 700),
      setTimeout(syncBilling, 2000),
    );
  }, [customerId, road, pushLog, fetchBalance, fetchInvoice]);

  useEffect(() => {
    if (!driving) {
      if (driveTimer.current) {
        clearInterval(driveTimer.current);
        driveTimer.current = null;
      }
      return;
    }
    const first = setTimeout(() => void fireDrive(), 0);
    driveTimer.current = setInterval(() => void fireDrive(), 3000);
    return () => {
      clearTimeout(first);
      if (driveTimer.current) clearInterval(driveTimer.current);
    };
  }, [driving, fireDrive]);

  const toggleDrive = () => {
    if (!customerId) return;
    setDriving((prev) => {
      const next = !prev;
      if (next) {
        creditAtDriveStartRef.current = typeof balance === "number" ? balance : null;
        setSessionKm(0);
        setSessionCharge(0);
        setCadencePreviewUpdatingAfterStop(false);
        cadenceFingerprintAtStopRef.current = null;
      } else {
        for (const t of driveSyncTimersRef.current) clearTimeout(t);
        driveSyncTimersRef.current = [];
        if (sessionKm > 0 || sessionCharge > 0) {
          cadenceFingerprintAtStopRef.current = invoicePreviewFingerprintRef.current;
          setCadencePreviewUpdatingAfterStop(true);
          const syncBilling = () => {
            void fetchBalance();
            void fetchInvoice();
          };
          syncBilling();
          driveSyncTimersRef.current.push(
            setTimeout(syncBilling, 700),
            setTimeout(syncBilling, 2000),
          );
        }
      }
      return next;
    });
  };

  const onTopUp = async (amount: number) => {
    if (!customerId) return;
    setTopUpBusy(true);
    setTopUpError(null);
    try {
      const res = await fetch("/api/credit-topup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId, amountSgd: amount }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTopUpError(data.error ?? "Top-up failed");
        return;
      }
      setVoidError(null);
      setBalance(data.balance as number);
      void fetchInvoice();
    } finally {
      setTopUpBusy(false);
    }
  };

  const onVoidAllCredits = async () => {
    if (!customerId) return;
    if (
      !window.confirm(
        "Void all credit grants for this demo customer? Remaining stored value goes to zero. This cannot be undone.",
      )
    ) {
      return;
    }
    setVoidBusy(true);
    setVoidError(null);
    try {
      const res = await fetch("/api/credits-void-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId }),
      });
      const data = (await res.json()) as {
        error?: string;
        balance?: number;
        voided?: number;
        errors?: string[];
      };
      if (!res.ok) {
        setVoidError(data.error ?? "Could not void credits");
        return;
      }
      if (typeof data.balance === "number") setBalance(data.balance);
      void fetchInvoice();
      const n = data.voided ?? 0;
      if (Array.isArray(data.errors) && data.errors.length > 0) {
        setVoidError(
          `${data.errors.length} grant(s) could not be voided (see event log for IDs).`,
        );
      }
      const partial =
        Array.isArray(data.errors) && data.errors.length > 0
          ? ` Some grants could not be voided (${data.errors.length}).`
          : "";
      pushLog(`Delete credits: voided ${n} Stripe credit grant(s).${partial}`);
      if (n > 1) {
        pushLog(
          "Each +S$1 top-up and each recurring credit line is a separate grant record.",
        );
      }
      if (Array.isArray(data.errors) && data.errors[0]) {
        pushLog(`Stripe: ${data.errors[0]}`);
      }
    } finally {
      setVoidBusy(false);
    }
  };

  const mapPath =
    "M 40 180 C 20 120 60 60 120 50 C 200 35 260 55 300 90 C 340 130 360 200 330 250 C 300 300 220 310 150 295 C 80 280 45 230 40 180 Z";
  const routePath =
    "M 70 200 Q 120 100 200 120 Q 280 140 300 220 Q 260 280 160 270 Q 90 260 70 200";

  const creditBaseline = creditAtDriveStartRef.current;
  const showEstimatedObu = sessionCharge > 0 && creditBaseline !== null;
  const tripBalanceDemo =
    showEstimatedObu && creditBaseline !== null
      ? Math.round(((creditBaseline as number) - sessionCharge) * 100) / 100
      : null;
  const tripBalanceDeficit = tripBalanceDemo !== null && tripBalanceDemo < 0;

  /** Amber follows the same state as fetchInvoice — not invoice-vs-snap in render (that hid amber one frame before green). */
  const showCadenceUpdating =
    cadencePreviewUpdatingAfterStop && !cadenceTotalsJustUpdated;

  return (
    <div className="flex h-dvh max-h-dvh flex-col overflow-hidden bg-zinc-100 text-zinc-900 antialiased">
      <main className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 gap-2 px-2 pb-1.5 pt-2 lg:flex-row lg:gap-3 lg:px-3">
        {/* Vehicle — map uses flex-1 to fill column height */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-zinc-200/90 bg-white p-3 shadow-sm lg:p-4">
          <div className="shrink-0">
            <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Vehicle dashboard
            </h2>
            <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-2xl font-semibold tracking-tight text-zinc-900">SGA6789A</p>
                <p className="text-sm text-zinc-600">Gary Tan</p>
              </div>
              <div
                className="rounded-md border border-violet-200/80 bg-violet-50/80 px-2.5 py-1 text-xs font-medium text-violet-900"
                style={{ borderLeftColor: ACCENT, borderLeftWidth: 3 }}
              >
                Class 3A · GNSS tagged
              </div>
            </div>

            <div className="mt-3 rounded-xl border border-zinc-200 bg-gradient-to-b from-zinc-50 to-white p-3 shadow-inner">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-zinc-500">
                    ERP 2.0 · On-Board Unit (OBU)
                  </p>
                 
                </div>
                <span
                  className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.5)]"
                  title="Link OK (simulated)"
                  aria-hidden
                />
              </div>
              <div
                className={`mt-2 rounded-lg border bg-white px-3 py-2.5 ${
                  tripBalanceDeficit ? "border-red-200/90" : "border-emerald-200/80"
                }`}
              >
                {showEstimatedObu && tripBalanceDemo !== null && creditBaseline !== null ? (
                  <>
                    <p
                      className={`text-[11px] uppercase tracking-wider ${
                        tripBalanceDeficit ? "text-red-800" : "text-emerald-700"
                      }`}
                    >
                      Estimated Balance
                    </p>
                    <p
                      className={`mt-1 font-mono text-3xl font-semibold tabular-nums tracking-tight ${
                        tripBalanceDeficit ? "text-red-600" : "text-emerald-700"
                      }`}
                    >
                      {tripBalanceDeficit
                        ? `−S$${Math.abs(tripBalanceDemo).toFixed(2)}`
                        : `S$${tripBalanceDemo.toFixed(2)}`}
                    </p>
                    <p className="mt-1.5 text-xs tabular-nums text-zinc-600">
                      S${(creditBaseline as number).toFixed(2)} at Start − S${sessionCharge.toFixed(2)} this trip
                    </p>
                    <div className="mt-2 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-2">
                      <p className="text-[11px] uppercase tracking-wider text-zinc-500">Actual Balance</p>
                      <p
                        className="mt-0.5 font-mono text-base tabular-nums text-zinc-900"
                        title="Live API — same idea as Dashboard, not required to match the trip line above"
                      >
                        {balance == null ? "—" : `S$${balance.toFixed(2)}`}
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-[11px] uppercase tracking-wider text-emerald-800">Credit</p>
                    <p className="mt-1 font-mono text-3xl font-semibold tabular-nums tracking-tight text-emerald-700">
                      {balance == null ? "— — —" : `S$${balance.toFixed(2)}`}
                    </p>
                  </>
                )}
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={topUpBusy || voidBusy || !customerId}
                  onClick={() => void onTopUp(1)}
                  className="flex-1 rounded-lg py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-40"
                  style={{ backgroundColor: ACCENT }}
                >
                  {topUpBusy ? "…" : "+ S$1"}
                </button>
                <button
                  type="button"
                  disabled={voidBusy || topUpBusy || !customerId}
                  onClick={() => void onVoidAllCredits()}
                  className="flex-1 rounded-lg border border-violet-300 bg-violet-50/90 py-2.5 text-sm font-medium text-violet-900 transition hover:bg-violet-100 disabled:opacity-40"
                >
                  {voidBusy ? "…" : "Delete credits"}
                </button>
              </div>
              {topUpError ? <p className="mt-1.5 text-xs text-red-600">{topUpError}</p> : null}
              {voidError ? <p className="mt-1.5 text-xs text-red-600">{voidError}</p> : null}
            </div>
          </div>

          <div className="relative mt-3 min-h-0 w-full flex-1 overflow-hidden rounded-xl border border-zinc-200 bg-gradient-to-b from-zinc-50 to-zinc-100/80">
            <svg className="h-full w-full min-h-[160px]" viewBox="0 0 400 320" preserveAspectRatio="xMidYMid meet" aria-hidden>
              <defs>
                <linearGradient id="sg" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fafafa" />
                  <stop offset="100%" stopColor="#e4e4e7" />
                </linearGradient>
              </defs>
              <rect width="400" height="320" fill="url(#sg)" />
              <path
                d={mapPath}
                fill="none"
                stroke="rgba(99,91,255,0.45)"
                strokeWidth="2"
              />
              <path
                d={routePath}
                fill="none"
                stroke="rgba(24,24,27,0.14)"
                strokeWidth="3"
                strokeDasharray="6 8"
              />
              <g key={driving ? "go" : "stop"}>
                {driving ? (
                  <>
                    <circle r="6" fill={ACCENT}>
                      <animateMotion
                        dur="9s"
                        repeatCount="indefinite"
                        path={routePath}
                        rotate="auto"
                      />
                    </circle>
                    <circle r="11" fill="none" stroke={ACCENT} strokeOpacity="0.4">
                      <animateMotion
                        dur="9s"
                        repeatCount="indefinite"
                        path={routePath}
                        rotate="auto"
                      />
                    </circle>
                  </>
                ) : (
                  <>
                    <circle cx="70" cy="200" r="6" fill={ACCENT} opacity="0.65" />
                    <circle cx="70" cy="200" r="11" fill="none" stroke={ACCENT} strokeOpacity="0.35" />
                  </>
                )}
              </g>
              <text x="200" y="305" textAnchor="middle" className="fill-zinc-500 text-[11px]">
                Singapore (schematic) · live simulation
              </text>
            </svg>
          </div>

          <div className="mt-3 shrink-0">
            <label className="block text-xs font-medium uppercase tracking-wider text-zinc-600">
              Current road segment
            </label>
            <select
              className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2.5 text-sm text-zinc-900 outline-none focus:border-[#635BFF]/55 focus:ring-2 focus:ring-[#635BFF]/25"
              value={roadKey}
              onChange={(e) => setRoadKey(e.target.value as RoadSegmentKey)}
              disabled={driving}
            >
              {ROAD_OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label} — S$
                  {chargeForKm(o.key, 1).toFixed(2)}/km
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={toggleDrive}
              className="mt-3 w-full rounded-lg py-3 text-base font-semibold tracking-wide text-white shadow-md transition hover:brightness-105 active:scale-[0.99]"
              style={{ backgroundColor: ACCENT }}
            >
              {driving ? "Stop" : "Start driving"}
            </button>
          </div>
        </section>

        {/* Usage */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-zinc-200/90 bg-white p-3 shadow-sm lg:p-4">
          <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">
            Live usage meter
          </h2>
          <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-zinc-600">
            Session stats for this drive (since Start). Each 0.5 km tick uses the road segment selected at that moment.
          </p>
          <dl className="mt-3 grid shrink-0 grid-cols-2 gap-3">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50/80 p-3">
              <dt className="text-[11px] uppercase tracking-wide text-zinc-500">Session distance</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums text-zinc-900">
                {sessionKm.toFixed(1)} <span className="text-base font-normal text-zinc-500">km</span>
              </dd>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50/80 p-3">
              <dt className="text-[11px] uppercase tracking-wide text-zinc-500">Session estimate</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums text-zinc-900">S${sessionCharge.toFixed(2)}</dd>
            </div>
          </dl>

          <h3 className="mt-3 shrink-0 text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Event log
          </h3>
          <ul className="mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50/90 p-3 font-mono text-xs leading-snug text-zinc-800 overscroll-contain">
            {logs.length === 0 ? (
              <li className="text-zinc-400">No meter events yet.</li>
            ) : (
              logs.map((l) => (
                <li key={l.id} className="border-b border-zinc-200/80 pb-2 last:border-0 last:pb-0">
                  {l.text}
                </li>
              ))
            )}
          </ul>
        </section>

        {/* Billing */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-zinc-200/90 bg-white p-3 shadow-sm lg:p-4">
          <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">
            Billing summary
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">
            <span className="font-medium text-zinc-900">Session</span> = this drive only.{" "}
            <span className="font-medium text-zinc-900">Cadence</span> = full billing period.
          </p>
          {cadenceId ? (
            <a
              href="https://dashboard.stripe.com/test/pricing-plans"
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-block text-xs text-violet-700 underline decoration-violet-300 underline-offset-2 hover:text-violet-900"
            >
              Pricing plans (Stripe Dashboard)
            </a>
          ) : null}

          <div
            className={`mt-2 flex min-h-0 flex-1 flex-col overflow-y-auto rounded-xl border bg-zinc-50/80 p-3 transition-[box-shadow,ring-color,border-color] duration-500 overscroll-contain ${
              cadenceTotalsJustUpdated
                ? "border-emerald-300 ring-2 ring-emerald-400/40 shadow-[0_0_20px_rgba(52,211,153,0.2)]"
                : showCadenceUpdating
                  ? "border-amber-300 ring-2 ring-amber-400/35 shadow-[0_0_18px_rgba(245,158,11,0.18)]"
                  : "border-zinc-200"
            }`}
          >
            {invoice ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Cadence preview (Stripe)
                    </p>
                    {cadencePreviewRevision > 0 ? (
                      <p className="mt-1 text-xs text-zinc-600">
                        Revision{" "}
                        <span className="font-mono tabular-nums text-zinc-800">{cadencePreviewRevision}</span>
                        {lastCadencePreviewAt ? (
                          <span className="ml-1.5 font-mono tabular-nums text-zinc-500">
                            · {new Date(lastCadencePreviewAt).toLocaleTimeString()}
                          </span>
                        ) : null}
                      </p>
                    ) : null}
                  </div>
                  {cadenceTotalsJustUpdated ? (
                    <span
                      className="shrink-0 rounded-md bg-emerald-100 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-emerald-800 motion-safe:animate-pulse"
                      role="status"
                    >
                      Updated
                    </span>
                  ) : showCadenceUpdating ? (
                    <span
                      className="shrink-0 rounded-md bg-amber-100 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-amber-900 motion-safe:animate-pulse"
                      role="status"
                    >
                      Updating
                    </span>
                  ) : null}
                </div>
                <ul className="mt-3 space-y-2 text-sm">
                  {invoice.line_items.map((li, i) => (
                    <li
                      key={`${li.description}-${i}`}
                      className="flex justify-between gap-2 border-b border-zinc-200/90 pb-2 last:border-0"
                    >
                      <span className="text-zinc-800">{li.description}</span>
                      <span className="shrink-0 tabular-nums text-zinc-900">S${li.amount.toFixed(2)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex justify-between border-t border-zinc-200 pt-3 text-sm">
                  <span className="text-zinc-600">Credits applied</span>
                  <span className="tabular-nums font-medium text-emerald-700">
                    −S${invoice.credits_applied.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-zinc-600">Subtotal (metered)</span>
                  <span className="tabular-nums text-zinc-900">S${invoice.total.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-base font-semibold">
                  <span className="text-zinc-900">Balance due</span>
                  <span className="tabular-nums text-zinc-900">S${invoice.amount_due.toFixed(2)}</span>
                </div>
              </>
            ) : invoicePreviewError ? (
              <p className="text-sm text-red-600">{invoicePreviewError}</p>
            ) : (
              <p className="text-sm text-zinc-500">
                {customerId && cadenceId ? "Loading preview…" : "Set customer and billing cadence IDs from setup."}
              </p>
            )}
          </div>

          <div className="mt-auto flex shrink-0 items-center justify-between border-t border-zinc-100 pt-3">
            <p className="text-[10px] uppercase tracking-widest text-zinc-400">Powered by Stripe Billing</p>
            <svg width="48" height="20" viewBox="0 0 60 25" aria-label="Stripe" className="opacity-40">
              <text
                x="0"
                y="18"
                fill="#71717a"
                className="text-[15px] font-semibold"
                fontFamily="system-ui, sans-serif"
              >
                stripe
              </text>
            </svg>
          </div>
        </section>
      </main>

      <footer className="shrink-0 border-t border-zinc-200/90 bg-white px-4 py-3.5">
        <div className="mx-auto flex max-w-[1600px] flex-col items-center justify-center gap-1 sm:flex-row sm:gap-2">
          <p className="text-sm font-semibold tabular-nums" style={{ color: ACCENT }}>
            ERP 2.0 × Stripe UBB
          </p>
          <span className="hidden text-zinc-300 sm:inline" aria-hidden>
            ·
          </span>
          <p className="text-xs text-zinc-500">Sandbox · SGD</p>
        </div>
      </footer>
    </div>
  );
}
