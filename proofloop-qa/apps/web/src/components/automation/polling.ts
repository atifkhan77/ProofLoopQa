const FIRST_DELAY_MS = 2_000;
const MAX_DELAY_MS = 15_000;
const FACTOR = 1.5;

/** Delay before poll number `attempt` (0-based): 2 s, 3 s, 4.5 s, ... up to 15 s. */
export const pollDelay = (attempt: number): number => Math.min(FIRST_DELAY_MS * FACTOR ** attempt, MAX_DELAY_MS);

interface PollerOptions {
  /** One refresh. Must not throw. */
  poll: () => Promise<unknown>;
  isHidden: () => boolean;
}

export interface Poller {
  /** Call when the tab becomes hidden or visible. */
  visibilityChanged: () => void;
  stop: () => void;
}

/**
 * Polls with growing delays until stopped. Nothing is scheduled while the tab is hidden; becoming
 * visible refreshes at once and starts over with short delays.
 */
export function startPolling({ poll, isHidden }: PollerOptions): Poller {
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isPolling = false;
  let isStopped = false;

  const schedule = () => {
    clearTimeout(timer);
    if (!isStopped && !isHidden()) timer = setTimeout(() => void tick(), pollDelay(attempt++));
  };
  const tick = async () => {
    if (isPolling) return;
    isPolling = true;
    await poll();
    isPolling = false;
    schedule();
  };

  schedule();
  return {
    visibilityChanged: () => {
      clearTimeout(timer);
      if (isStopped || isHidden()) return;
      attempt = 0;
      void tick();
    },
    stop: () => {
      isStopped = true;
      clearTimeout(timer);
    },
  };
}
