/**
 * QBL-OS can live under a path of another site, e.g.
 * https://www.quebuenlibro.com/qbl-os, set at build time by
 * NEXT_PUBLIC_BASE_PATH (next.config.mjs passes it to Next's `basePath`).
 *
 * Next adds the base to <Link>, the router and its own assets. Everything
 * else that names a file or page of this app by an absolute path (an <img>,
 * a fetch, a CSS url, `window.location`) goes through these helpers.
 */
const normalize = (value: string | undefined) => {
  const trimmed = (value ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
};

export const BASE_PATH = normalize(process.env['NEXT_PUBLIC_BASE_PATH']);

/** '/icon.png' -> '/qbl-os/icon.png'. Full addresses and '//host' are left alone. */
export const withBasePath = (path: string) =>
  BASE_PATH && path.startsWith('/') && !path.startsWith('//') ? `${BASE_PATH}${path}` : path;

/** '/qbl-os/reader/x' -> '/reader/x', the form the router and route checks use. */
export const stripBasePath = (pathname: string) => {
  if (!BASE_PATH) return pathname;
  if (pathname === BASE_PATH) return '/';
  return pathname.startsWith(`${BASE_PATH}/`) ? pathname.slice(BASE_PATH.length) : pathname;
};

/** The current page's path inside the app, without the base. */
export const getAppPathname = () =>
  typeof window === 'undefined' ? '' : stripBasePath(window.location.pathname);

/** This app's own address: origin plus base, e.g. https://www.quebuenlibro.com/qbl-os */
export const getAppOrigin = () =>
  typeof window === 'undefined' ? '' : `${window.location.origin}${BASE_PATH}`;
