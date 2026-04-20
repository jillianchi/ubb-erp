import { subscribeBillingRefresh } from "@/lib/billing-notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Server-Sent Events stream. Clients connect with EventSource; we push `refresh`
 * when webhooks or our own credit APIs call `notifyBillingRefresh()`.
 */
export async function GET() {
  const encoder = new TextEncoder();
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let unsubscribe: (() => void) | undefined;

  const stream = new ReadableStream({
    start(controller) {
      const send = (payload: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          /* stream closed */
        }
      };

      send({ type: "connected", t: Date.now() });
      heartbeat = setInterval(() => send({ type: "heartbeat", t: Date.now() }), 25_000);
      unsubscribe = subscribeBillingRefresh(() => send({ type: "refresh" }));
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat);
      unsubscribe?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
