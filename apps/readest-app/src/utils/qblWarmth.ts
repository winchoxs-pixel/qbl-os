/**
 * Warm light for QBL-OS's warm-ink reading pages: a yellow tint laid over the
 * page, like a reader's night light, that takes the blue out of the screen.
 * The amount, 0 (neutral) to 100 (warmest), stays in this browser.
 * globals.css draws it from the `--qbl-warmth` property on <html>.
 */
const QBL_WARMTH_KEY = 'qblWarmth';
export const QBL_DEFAULT_WARMTH = 40;
// The strongest tint, at 100: enough to turn the page amber, never orange.
const QBL_MAX_TINT = 0.32;

export const getQblWarmth = (): number => {
  if (typeof window === 'undefined') return QBL_DEFAULT_WARMTH;
  const stored = Number(localStorage.getItem(QBL_WARMTH_KEY));
  return localStorage.getItem(QBL_WARMTH_KEY) !== null && Number.isFinite(stored)
    ? Math.min(100, Math.max(0, stored))
    : QBL_DEFAULT_WARMTH;
};

export const applyQblWarmth = (warmth: number) => {
  document.documentElement.style.setProperty(
    '--qbl-warmth',
    ((Math.min(100, Math.max(0, warmth)) / 100) * QBL_MAX_TINT).toFixed(3),
  );
};

export const setQblWarmth = (warmth: number) => {
  localStorage.setItem(QBL_WARMTH_KEY, String(Math.round(warmth)));
  applyQblWarmth(warmth);
};
