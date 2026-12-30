/**
 * Books offered on the Qué buen libro site. Its "Add to my library" button
 * opens QBL-OS with ?agregar=<address of the EPUB>, and the library fetches
 * that file and adds it as if it had been dropped in.
 *
 * Only EPUB files under /libros/ on the site itself (or on its Vercel
 * previews, or on the address QBL-OS is served from) are taken, so a link
 * from anywhere else cannot slip an arbitrary file into someone's library.
 */
export const QBL_CATALOG_PARAM = 'agregar';

const CATALOG_HOSTS = ['www.quebuenlibro.com', 'quebuenlibro.com'];
const CATALOG_PREVIEW_HOST = /^quebuenlibro-web-[a-z0-9-]+-winchoxs-5656\.vercel\.app$/;
const CATALOG_PATH = /^\/libros\/[^/]+\.epub$/i;

/** The book's address when `raw` names a book of the site, otherwise null. */
export const catalogBookUrl = (raw: string | null | undefined, origin: string): URL | null => {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw, origin);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  const known =
    url.protocol === 'https:' &&
    (CATALOG_HOSTS.includes(url.hostname) || CATALOG_PREVIEW_HOST.test(url.hostname));
  if (url.origin !== origin && !known) return null;
  if (!CATALOG_PATH.test(url.pathname)) return null;
  url.search = '';
  url.hash = '';
  return url;
};

/** Downloads the book as a File, named after the address. */
export const fetchCatalogBook = async (url: URL): Promise<File> => {
  // Same-origin cookies only: they let a protected Vercel preview of the site
  // hand out its own books; other sites never get them.
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const name = decodeURIComponent(url.pathname.split('/').pop() || 'libro.epub');
  return new File([blob], name, { type: 'application/epub+zip' });
};
