import { getAppOrigin } from '@/utils/basePath';
/**
 * QBL-OS: the free library and reader of Qué buen libro, built on Readest.
 *
 * Readest is AGPL-3.0, so QBL-OS keeps Readest's license and copyright notices
 * and shows a link to its own source code wherever the app names itself.
 */
export const QBL_APP_NAME = 'QBL-OS';
export const QBL_SOURCE_URL = 'https://github.com/winchoxs-pixel/qbl-os';
export const QBL_UPSTREAM_NAME = 'Readest';
export const QBL_UPSTREAM_URL = 'https://github.com/readest/readest';

// The privacy policy and terms of use live on the Qué buen libro site, so the
// app and the site share one copy (and Google's consent screen links there).
export const QBL_PRIVACY_URL = 'https://www.quebuenlibro.com/privacidad';
export const QBL_TERMS_URL = 'https://www.quebuenlibro.com/terminos';

/**
 * QBL-OS accounts: free, with Google or an email link, in QBL-OS's own
 * Supabase project. They come on only when a build sets
 * NEXT_PUBLIC_QBL_ENABLE_ACCOUNTS=true together with that project's address in
 * NEXT_PUBLIC_SUPABASE_URL, so the app never signs anyone in to Readest's own
 * service. Books and progress stay in the browser either way.
 */
export const isQblAccountsEnabled = () => {
  if (process.env['NEXT_PUBLIC_QBL_ENABLE_ACCOUNTS'] !== 'true') return false;
  const url = process.env['NEXT_PUBLIC_SUPABASE_URL'] ?? '';
  return /^https:\/\//.test(url) && !/readest/i.test(url) && !url.includes('vbsyxfusjjqdxkjqlysc');
};

/** The address people get when someone shares QBL-OS or a book from it. */
export const qblAppUrl = () =>
  process.env['NEXT_PUBLIC_QBL_APP_URL'] ||
  (typeof window !== 'undefined' ? getAppOrigin() : 'https://www.quebuenlibro.com/qbl-os');

// Amazon's page for sending a file to a Kindle from the browser.
export const QBL_SEND_TO_KINDLE_URL = 'https://www.amazon.com/sendtokindle';
