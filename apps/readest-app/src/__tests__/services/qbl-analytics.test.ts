import { beforeEach, describe, expect, it, vi } from 'vitest';

const posthog = vi.hoisted(() => ({
  init: vi.fn(),
  register: vi.fn(),
  capture: vi.fn(),
  opt_out_capturing: vi.fn(),
  opt_in_capturing: vi.fn(),
  __loaded: false,
}));
vi.mock('posthog-js', () => ({ default: posthog }));

describe('QBL-OS statistics', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    localStorage.clear();
    vi.stubEnv('NODE_ENV', 'production');
  });

  it('starts without cookies and sends events with the qbl_ prefix', async () => {
    const { startQblAnalytics, qblTrack } = await import('@/services/qblAnalytics');
    startQblAnalytics();
    expect(posthog.init).toHaveBeenCalledWith(
      expect.stringMatching(/^phc_/),
      expect.objectContaining({ persistence: 'localStorage', autocapture: false }),
    );
    qblTrack('book_added', { format: 'EPUB' });
    expect(posthog.capture).toHaveBeenCalledWith('qbl_book_added', { format: 'EPUB' });
  });

  it('sends nothing once the reader switches statistics off', async () => {
    const { startQblAnalytics, qblTrack, setQblStatsOff } = await import('@/services/qblAnalytics');
    startQblAnalytics();
    setQblStatsOff(true);
    qblTrack('book_shared');
    expect(posthog.capture).not.toHaveBeenCalled();
    expect(posthog.opt_out_capturing).toHaveBeenCalled();
  });

  it('does not start where statistics were switched off before', async () => {
    localStorage.setItem('qbl-stats-off', '1');
    const { startQblAnalytics } = await import('@/services/qblAnalytics');
    startQblAnalytics();
    expect(posthog.init).not.toHaveBeenCalled();
  });
});
