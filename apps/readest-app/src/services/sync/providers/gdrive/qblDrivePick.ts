/**
 * QBL-OS: "Add from my Drive". A reader picks books that are already in their
 * Google Drive (for example files they dragged straight into the
 * "Qué buen libro/Libros" folder) and the app adds them to their library.
 *
 * Why this is needed: the app asks Google only for `drive.file`, so it sees
 * only the files it made itself or the files the reader picks for it. A file
 * dropped into Drive by hand stays invisible until the reader picks it in
 * Google's own file picker; picking it grants the app access to that file.
 *
 * Why a separate page: the library is cross-origin isolated (COOP same-origin
 * and COEP, see middleware.ts), and under COEP the browser refuses Google's
 * picker frame. So the library leaves for a small static page without those
 * headers (public/qbl-drive-picker.html), which shows the picker and comes
 * back here with the ids of the files the reader chose. Both pages share this
 * tab's sessionStorage, where the Drive token already lives.
 *
 * After the pick, every file is downloaded with the same token and imported
 * like any other book. A file that sits in the Libros folder is tagged with the
 * book's hash first, so the sync treats it as that book's file in Drive and
 * does not upload a second copy. Files elsewhere in Drive are left as they are;
 * the sync then keeps a copy in Libros, like any other book. Nothing is moved,
 * renamed or deleted in the reader's Drive.
 */
import { SUPPORTED_BOOK_EXTS } from '@/services/constants';
import { SYNC_BASE_DIR, SYNC_BOOKS_DIR } from '@/services/sync/file/layout';
import { partialMD5 } from '@/utils/md5';
import { withBasePath } from '@/utils/basePath';
import { loadWebDriveToken } from './auth/webTokenStore';
import {
  BOOK_HASH_PROPERTY,
  FILES_ENDPOINT,
  FOLDER_MIME,
  listQuery,
  mediaDownloadUrl,
  propertyChildQuery,
} from './driveRest';

/** The static page that shows Google's picker (served under the base path). */
export const PICKER_PAGE = '/qbl-drive-picker.html';
/** sessionStorage: what the picker page needs. Written here, read there. */
export const PICKER_CONFIG_KEY = 'qbl_drive_picker_config';
/** sessionStorage: what the reader picked. Written there, read here. */
export const PICKED_KEY = 'qbl_drive_picked';

/** How long a pick stays good: past this, the library ignores it. */
const PICKED_MAX_AGE_MS = 10 * 60 * 1000;

/** Formats the import keeps byte for byte, so the hash of the file is the book's. */
const HASH_STABLE_EXTS = new Set(['epub', 'pdf', 'mobi', 'azw', 'azw3', 'fb2', 'cbz']);

/** Google's own documents (Docs, Sheets…) have no file to download. */
const GOOGLE_NATIVE_PREFIX = 'application/vnd.google-apps.';

export interface PickerConfig {
  appId: string;
  developerKey: string | null;
  booksFolderId: string | null;
  booksFolderName: string;
  returnPath: string;
  lang: string;
  createdAt: number;
}

export interface PickedDoc {
  id: string;
  name: string;
  mimeType?: string;
}

interface PickedPayload {
  docs: PickedDoc[];
  at: number;
}

interface DriveFileMeta {
  id: string;
  name: string;
  mimeType?: string;
  size?: string;
  parents?: string[];
  appProperties?: Record<string, string>;
}

const extOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

/** The Cloud project number, which the picker needs as its app id. */
export const getPickerAppId = (): string | null => {
  const explicit = process.env['NEXT_PUBLIC_GOOGLE_PICKER_APP_ID'];
  if (explicit) return explicit;
  // A Google OAuth client id starts with the project number.
  // (Read here rather than through buildGoogleDriveProvider, which would fall
  // back to Readest's own client and pull the whole sync engine into the page.)
  const clientId = process.env['NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID'];
  const match = clientId ? /^(\d+)-/.exec(clientId) : null;
  return match ? match[1]! : null;
};

/** Optional browser key for the picker; the picker works with the token alone. */
const getPickerDeveloperKey = (): string | null =>
  process.env['NEXT_PUBLIC_GOOGLE_PICKER_API_KEY'] || null;

const accessToken = (): string | null => {
  const token = loadWebDriveToken();
  return token && Date.now() < token.expiresAt ? token.accessToken : null;
};

const driveGet = async (url: string, token: string): Promise<Response> => {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Drive ${res.status}`);
  return res;
};

const listFiles = async (query: string, token: string): Promise<DriveFileMeta[]> => {
  const url = new URL(FILES_ENDPOINT);
  url.searchParams.set('q', query);
  url.searchParams.set('fields', 'files(id,name,mimeType,parents,appProperties)');
  url.searchParams.set('pageSize', '100');
  const res = await driveGet(url.toString(), token);
  const data = (await res.json()) as { files?: DriveFileMeta[] };
  return data.files ?? [];
};

/** The id of "Qué buen libro/Libros", when the app has made it. */
export const findBooksFolderId = async (token: string): Promise<string | null> => {
  const folder = async (name: string, parent: string) =>
    (await listFiles(listQuery(name, parent), token)).find((f) => f.mimeType === FOLDER_MIME)?.id ??
    null;
  const baseId = await folder(SYNC_BASE_DIR, 'root');
  return baseId ? folder(SYNC_BOOKS_DIR, baseId) : null;
};

/**
 * Leave for the picker page. Needs a live Drive token; the caller shows
 * "Reconnect" otherwise. Resolves only if it could not leave.
 */
export const openDrivePicker = async (returnPath: string, lang: string): Promise<void> => {
  const token = accessToken();
  if (!token) throw new Error('Drive session expired');
  const appId = getPickerAppId();
  if (!appId) throw new Error('Google Drive is not configured for the web build');
  const booksFolderId = await findBooksFolderId(token).catch(() => null);
  const config: PickerConfig = {
    appId,
    developerKey: getPickerDeveloperKey(),
    booksFolderId,
    booksFolderName: SYNC_BOOKS_DIR,
    returnPath: withBasePath(returnPath),
    lang,
    createdAt: Date.now(),
  };
  window.sessionStorage.setItem(PICKER_CONFIG_KEY, JSON.stringify(config));
  window.sessionStorage.removeItem(PICKED_KEY);
  window.location.assign(withBasePath(PICKER_PAGE));
};

/** Read and clear what the reader picked (once). */
export const consumePickedDocs = (now: number = Date.now()): PickedDoc[] => {
  const raw = window.sessionStorage.getItem(PICKED_KEY);
  window.sessionStorage.removeItem(PICKED_KEY);
  if (!raw) return [];
  try {
    const payload = JSON.parse(raw) as PickedPayload;
    if (!Array.isArray(payload.docs) || now - Number(payload.at) > PICKED_MAX_AGE_MS) return [];
    return payload.docs.filter(
      (d) => typeof d?.id === 'string' && /^[\w-]+$/.test(d.id) && typeof d.name === 'string',
    );
  } catch {
    return [];
  }
};

export interface FetchedPick {
  file: File;
  meta: DriveFileMeta;
}

export interface PickFetchResult {
  fetched: FetchedPick[];
  /** Names that could not be brought, with why. */
  failed: { name: string; reason: 'google-doc' | 'folder' | 'download' }[];
}

/** Download the picked files with the reader's Drive token. */
export const fetchPickedFiles = async (
  docs: PickedDoc[],
  onProgress?: (done: number, total: number, name: string) => void,
): Promise<PickFetchResult> => {
  const token = accessToken();
  if (!token) throw new Error('Drive session expired');
  const result: PickFetchResult = { fetched: [], failed: [] };
  for (const [i, doc] of docs.entries()) {
    onProgress?.(i, docs.length, doc.name);
    try {
      const metaUrl = `${FILES_ENDPOINT}/${doc.id}?fields=id,name,mimeType,size,parents,appProperties`;
      const meta = (await (await driveGet(metaUrl, token)).json()) as DriveFileMeta;
      if (meta.mimeType === FOLDER_MIME) {
        result.failed.push({ name: meta.name, reason: 'folder' });
        continue;
      }
      if (meta.mimeType?.startsWith(GOOGLE_NATIVE_PREFIX)) {
        result.failed.push({ name: meta.name, reason: 'google-doc' });
        continue;
      }
      const blob = await (await driveGet(mediaDownloadUrl(doc.id), token)).blob();
      const file = new File([blob], meta.name, {
        type: meta.mimeType || blob.type || 'application/octet-stream',
      });
      result.fetched.push({ file, meta });
    } catch (e) {
      console.warn('[qbl-drive] could not bring a picked file', e);
      result.failed.push({ name: doc.name, reason: 'download' });
    }
  }
  onProgress?.(docs.length, docs.length, '');
  return result;
};

/** Whether the app imports this file under its own name and bytes. */
export const isSupportedBookName = (name: string): boolean =>
  (SUPPORTED_BOOK_EXTS as readonly string[]).includes(extOf(name));

/**
 * A picked file in the Libros folder becomes that book's file in Drive: it gets
 * the book's hash as a private app property, so the sync finds it and uploads
 * no copy. Only formats imported byte for byte qualify (a converted book gets a
 * new hash). A book that already has its file in Libros keeps it.
 */
export const adoptPickedFilesInBooksFolder = async (picks: FetchedPick[]): Promise<number> => {
  const token = accessToken();
  if (!token || picks.length === 0) return 0;
  const booksId = await findBooksFolderId(token).catch(() => null);
  if (!booksId) return 0;
  let adopted = 0;
  const seen = new Set<string>();
  for (const { file, meta } of picks) {
    try {
      if (!meta.parents?.includes(booksId)) continue;
      if (meta.appProperties?.[BOOK_HASH_PROPERTY]) continue;
      if (!HASH_STABLE_EXTS.has(extOf(meta.name))) continue;
      const hash = await partialMD5(file);
      if (seen.has(hash)) continue;
      seen.add(hash);
      const existing = await listFiles(
        propertyChildQuery(BOOK_HASH_PROPERTY, hash, booksId),
        token,
      );
      if (existing.length > 0) continue;
      const res = await fetch(`${FILES_ENDPOINT}/${meta.id}?fields=id`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ appProperties: { [BOOK_HASH_PROPERTY]: hash } }),
      });
      if (res.ok) adopted++;
    } catch (e) {
      console.warn('[qbl-drive] could not tag a picked file', e);
    }
  }
  return adopted;
};
