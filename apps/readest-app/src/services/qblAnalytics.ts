import posthog, { type CaptureResult } from 'posthog-js';

/**
 * QBL-OS usage statistics, sent to QBL-OS's own PostHog project: what is used,
 * read, converted, downloaded, sent and shared, so the free app can get
 * better. No cookies (PostHog keeps an anonymous id in this browser's
 * storage), no book titles, no addresses, no text of what people read. Anyone
 * can switch it off at the foot of the library.
 */

// A project key is public by design: it can only send events.
const DEFAULT_KEY = 'phc_u3XEmAaRaayeYRebw2bNoSNVVCQ9TWigkWmobgkz5V3P';
const key = () => process.env['NEXT_PUBLIC_QBL_POSTHOG_KEY'] || DEFAULT_KEY;
const host = () => process.env['NEXT_PUBLIC_QBL_POSTHOG_HOST'] || 'https://us.i.posthog.com';

const OFF_KEY = 'qbl-stats-off';
let started = false;

export const qblStatsOff = () => {
  try {
    return localStorage.getItem(OFF_KEY) === '1';
  } catch {
    return true;
  }
};

// Keep only the page's path in what PostHog adds: what follows can be private.
const cutAddresses = (event: CaptureResult | null) => {
  for (const properties of [event?.properties, event?.$set, event?.$set_once]) {
    for (const [name, value] of Object.entries(properties ?? {})) {
      if (typeof value === 'string' && /^\w+:\/\//.test(value)) {
        properties![name] = value.split(/[?#]/)[0];
      }
    }
  }
  return event;
};

export const startQblAnalytics = () => {
  if (started || typeof window === 'undefined') return;
  if (process.env['NODE_ENV'] !== 'production' || process.env['NEXT_PUBLIC_QBL_STATS'] === 'off') {
    return;
  }
  if (qblStatsOff()) return;
  started = true;
  posthog.init(key(), {
    api_host: host(),
    persistence: 'localStorage',
    person_profiles: 'identified_only',
    autocapture: false,
    capture_pageview: true,
    capture_pageleave: false,
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
    disable_session_recording: true,
    disable_surveys: true,
    before_send: cutAddresses,
  });
  posthog.register({ app: 'qbl-os' });
};

export type QblEvent =
  | 'book_added'
  | 'book_opened'
  | 'pdf_converted'
  | 'catalog_book_added'
  | 'book_downloaded'
  | 'book_sent'
  | 'book_shared'
  | 'look_changed'
  | 'reading_mode_changed'
  | 'comic_mode_changed'
  | 'account_signin_asked';

type Value = string | number | boolean | null | undefined;

export const qblTrack = (event: QblEvent, properties?: Record<string, Value>) => {
  if (!started || qblStatsOff()) return;
  try {
    posthog.capture(`qbl_${event}`, properties);
  } catch {
    // Statistics never get in the reader's way.
  }
};

export const setQblStatsOff = (off: boolean) => {
  try {
    if (off) localStorage.setItem(OFF_KEY, '1');
    else localStorage.removeItem(OFF_KEY);
  } catch {
    // Without storage there is nothing to keep.
  }
  if (off && started) {
    posthog.opt_out_capturing();
    started = false;
  } else if (!off) {
    if (posthog.__loaded) {
      posthog.opt_in_capturing({ captureEventName: false });
      started = true;
    } else {
      startQblAnalytics();
    }
  }
};
