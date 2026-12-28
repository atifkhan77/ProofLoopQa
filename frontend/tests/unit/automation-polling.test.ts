import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pollDelay, startPolling } from '@/components/automation/polling';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('pollDelay', () => {
  it('pollDelay_growingAttempts_backsOffUpToTheLimit', () => {
    expect([0, 1, 2, 10].map(pollDelay)).toEqual([2_000, 3_000, 4_500, 15_000]);
  });
});

describe('startPolling', () => {
  const setup = () => {
    const tab = { hidden: false };
    const poll = vi.fn(async () => undefined);
    return { tab, poll, poller: startPolling({ poll, isHidden: () => tab.hidden }) };
  };

  it('startPolling_visibleTab_pollsWithGrowingDelays', async () => {
    const { poll, poller } = setup();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(2);
    poller.stop();
  });

  it('startPolling_hiddenTab_pausesAndRefreshesWhenVisibleAgain', async () => {
    const { tab, poll, poller } = setup();
    tab.hidden = true;
    poller.visibilityChanged();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(poll).not.toHaveBeenCalled();
    tab.hidden = false;
    poller.visibilityChanged();
    expect(poll).toHaveBeenCalledTimes(1);
    poller.stop();
  });

  it('startPolling_stopped_neverPollsAgain', async () => {
    const { poll, poller } = setup();
    poller.stop();
    poller.visibilityChanged();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(poll).not.toHaveBeenCalled();
  });
});
