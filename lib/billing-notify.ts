/**
 * In-memory pub/sub for billing UI refreshes (Server-Sent Events).
 * Works for `next dev` and single-node production. Serverless multi-instance
 * deployments need Redis/pub-sub — webhook and SSE handlers must share state.
 */

type Listener = () => void;

const listeners = new Set<Listener>();

export function subscribeBillingRefresh(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyBillingRefresh(): void {
  for (const l of listeners) {
    try {
      l();
    } catch {
      /* ignore */
    }
  }
}
