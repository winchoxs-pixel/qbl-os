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

/**
 * Readest accounts and Readest Cloud stay out of QBL-OS until a build sets
 * NEXT_PUBLIC_QBL_ENABLE_ACCOUNTS=true. Books and progress stay in the browser.
 */
export const isQblAccountsEnabled = () => process.env['NEXT_PUBLIC_QBL_ENABLE_ACCOUNTS'] === 'true';

// Amazon's page for sending a file to a Kindle from the browser.
export const QBL_SEND_TO_KINDLE_URL = 'https://www.amazon.com/sendtokindle';
