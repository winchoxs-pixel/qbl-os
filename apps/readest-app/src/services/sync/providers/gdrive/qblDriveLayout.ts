/**
 * QBL-OS layout for Google Drive: what the reader sees in their Drive.
 *
 *   Qué buen libro/
 *     Libros/
 *       La metamorfosis — Franz Kafka.pdf      ← every book file, side by side
 *       Drácula — Bram Stoker.epub
 *     Datos de QBL-OS (no borrar)/
 *       library.json, fonts.json, fonts/…
 *       libros/<hash>/config.json, cover.png, tts/…   ← progress, notes, covers
 *
 * The sync engine keeps its own layout (`<base>/<books>/<hash>/<file>` plus
 * config.json and cover.png beside it). This wrapper translates those logical
 * paths: a book file lives in `Libros` under a readable name and carries its
 * hash in a private app property; everything else lives in the data folder.
 * Nothing in the engine changes.
 *
 * Folders written by the earlier layout (a folder per book inside `books` or
 * `Libros`, `library.json` at the top) are moved into place once per session,
 * so a reader's existing books keep syncing.
 */
import type { FileEntry, FileHead, FileSyncProvider } from '@/services/sync/file/provider';
import {
  SYNC_BOOK_CONFIG_FILE,
  SYNC_BOOK_COVER_FILE,
  SYNC_BOOK_SPEAKERS_DIR,
  SYNC_BOOK_TRANSLATIONS_DIR,
  SYNC_BOOK_TTS_DIR,
  SYNC_BOOK_XRAY_DIR,
} from '@/services/sync/file/layout';
import { BOOK_HASH_PROPERTY } from './driveRest';
import type { DriveExtras, DriveItem } from './GoogleDriveProvider';

export interface QblDriveLayoutOptions {
  /** The top folder, e.g. `Qué buen libro`. */
  baseName: string;
  /** The folder that holds every book file, e.g. `Libros`. */
  booksName: string;
  /** The folder for the app's own files. */
  dataName: string;
  /** Readable name for a book ("Title — Author"), or null when unknown. */
  bookName: (hash: string) => string | null;
}

/** The engine's sub-folder for per-book data inside the data folder. */
const DATA_BOOKS = 'libros';
/** The upstream name of the books folder, moved into place on migration. */
const LEGACY_BOOKS = 'books';
const BOOK_DATA_FILES = new Set([SYNC_BOOK_CONFIG_FILE, SYNC_BOOK_COVER_FILE]);
const BOOK_KIND_DIRS = new Set([
  SYNC_BOOK_TTS_DIR,
  SYNC_BOOK_XRAY_DIR,
  SYNC_BOOK_TRANSLATIONS_DIR,
  SYNC_BOOK_SPEAKERS_DIR,
]);
const TOP_DATA_NAMES = new Set(['library.json', 'fonts.json', 'fonts']);

type Target =
  | { kind: 'base' }
  | { kind: 'books' }
  | { kind: 'bookDir'; hash: string }
  | { kind: 'bookFile'; hash: string; name: string }
  | { kind: 'data'; path: string }
  | { kind: 'other'; path: string };

const split = (path: string): string[] => path.split('/').filter((s) => s.length > 0);
const join = (...parts: string[]): string => `/${parts.flatMap(split).join('/')}`;

/** A folder name made safe and short. */
export const safeDriveName = (raw: string): string =>
  raw
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
    .trim();

const extOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1) : '';
};
const stemOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
};

export const createQblDriveLayout = (
  raw: FileSyncProvider,
  drive: DriveExtras,
  options: QblDriveLayoutOptions,
): FileSyncProvider => {
  const base = join(options.baseName);
  const books = join(options.baseName, options.booksName);
  const data = join(options.baseName, options.dataName);
  const dataBooks = join(options.baseName, options.dataName, DATA_BOOKS);
  const dataBookDir = (hash: string) => join(dataBooks, hash);

  const classify = (path: string): Target => {
    const segs = split(path);
    if (segs[0] !== options.baseName) return { kind: 'other', path };
    const rest = segs.slice(1);
    if (rest.length === 0) return { kind: 'base' };
    if (rest[0] !== options.booksName) return { kind: 'data', path: join(data, ...rest) };
    if (rest.length === 1) return { kind: 'books' };
    const hash = rest[1]!;
    if (rest.length === 2) return { kind: 'bookDir', hash };
    const leaf = rest[2]!;
    if (rest.length === 3 && !BOOK_DATA_FILES.has(leaf) && !BOOK_KIND_DIRS.has(leaf)) {
      return { kind: 'bookFile', hash, name: leaf };
    }
    return { kind: 'data', path: join(dataBookDir(hash), ...rest.slice(2)) };
  };

  // --- the Libros folder ---------------------------------------------------

  /** Names taken in Libros this session, so two books never share one. */
  let takenNames: Map<string, string> | null = null; // name -> hash ('' unknown)

  const booksFolderId = (create: boolean) => drive.folderId(books, create);

  const loadTakenNames = async (): Promise<Map<string, string>> => {
    if (takenNames) return takenNames;
    const map = new Map<string, string>();
    const id = await booksFolderId(false);
    if (id) {
      for (const item of await drive.listChildren(id)) {
        map.set(item.name, item.appProperties?.[BOOK_HASH_PROPERTY] ?? '');
      }
    }
    takenNames = map;
    return map;
  };

  /** "Title — Author.ext", unique in Libros (" (2)" when another book has it). */
  const fileNameFor = async (hash: string, logicalName: string): Promise<string> => {
    const readable = options.bookName(hash);
    const stem = safeDriveName(readable ?? stemOf(logicalName)) || hash;
    const ext = extOf(logicalName);
    const names = await loadTakenNames();
    for (let n = 1; n < 100; n++) {
      const candidate = `${n === 1 ? stem : `${stem} (${n})`}${ext ? `.${ext}` : ''}`;
      const owner = names.get(candidate);
      if (owner === undefined || owner === hash) {
        names.set(candidate, hash);
        return candidate;
      }
    }
    return `${stem} (${hash.slice(0, 8)})${ext ? `.${ext}` : ''}`;
  };

  const findBookFile = async (hash: string): Promise<DriveItem | null> => {
    const id = await booksFolderId(false);
    if (!id) return null;
    const item = await drive.findByHash(id, hash);
    return item && !item.isDirectory ? item : null;
  };

  /** The physical path of an existing book file, primed with its id. */
  const bookFilePath = async (hash: string): Promise<string | null> => {
    const item = await findBookFile(hash);
    if (!item) return null;
    const path = join(books, item.name);
    drive.primeId(path, item.id);
    return path;
  };

  /** The physical path to write a book file to (tagged when it is new). */
  const bookFileWritePath = async (hash: string, logicalName: string): Promise<string> => {
    const existing = await findBookFile(hash);
    if (existing) {
      const path = join(books, existing.name);
      drive.primeId(path, existing.id);
      return path;
    }
    const path = join(books, await fileNameFor(hash, logicalName));
    drive.tagOnCreate(path, { [BOOK_HASH_PROPERTY]: hash });
    return path;
  };

  // --- migration of the earlier layouts --------------------------------------

  let migration: Promise<void> | null = null;

  const migrateBookFolder = async (folder: DriveItem, parentId: string): Promise<void> => {
    const hash = folder.appProperties?.[BOOK_HASH_PROPERTY] ?? folder.name;
    const booksId = await booksFolderId(true);
    const dataBooksId = await drive.folderId(dataBooks, true);
    if (!booksId || !dataBooksId) return;
    const children = await drive.listChildren(folder.id);
    const file = children.find((c) => !c.isDirectory && !BOOK_DATA_FILES.has(c.name));
    if (file) {
      await drive.updateItem(file.id, {
        name: await fileNameFor(hash, file.name),
        appProperties: { [BOOK_HASH_PROPERTY]: hash },
        move: { from: folder.id, to: booksId },
      });
    }
    // The folder keeps progress, notes and the cover: it moves to the data
    // folder under its hash.
    await drive.updateItem(folder.id, {
      name: hash,
      appProperties: { [BOOK_HASH_PROPERTY]: hash },
      move: { from: parentId, to: dataBooksId },
    });
  };

  const migrate = async (): Promise<void> => {
    try {
      const baseId = await drive.folderId(base, false);
      if (!baseId) return;
      const top = await drive.listChildren(baseId);
      let moved = false;

      // library.json, fonts.json and fonts/ used to sit at the top.
      const loose = top.filter((item) => TOP_DATA_NAMES.has(item.name));
      if (loose.length > 0) {
        const dataId = await drive.folderId(data, true);
        const inData = new Set(dataId ? (await drive.listChildren(dataId)).map((i) => i.name) : []);
        for (const item of loose) {
          if (!dataId || inData.has(item.name)) continue;
          await drive.updateItem(item.id, { move: { from: baseId, to: dataId } });
          moved = true;
        }
      }

      // A folder per book, in `books` (upstream) or `Libros` (first preview).
      for (const holder of top.filter(
        (item) =>
          item.isDirectory && (item.name === LEGACY_BOOKS || item.name === options.booksName),
      )) {
        const folders = (await drive.listChildren(holder.id)).filter((i) => i.isDirectory);
        for (const folder of folders) {
          await migrateBookFolder(folder, holder.id);
          moved = true;
        }
        if (holder.name === LEGACY_BOOKS) {
          if ((await drive.listChildren(holder.id)).length === 0) {
            await drive.deleteItem(holder.id);
          }
        }
      }
      if (moved) {
        drive.forgetPaths();
        takenNames = null;
      }
    } catch (e) {
      console.warn('[gdrive] could not move the earlier Drive layout', e);
      drive.forgetPaths();
      takenNames = null;
    }
  };

  const ready = () => {
    if (!migration) migration = migrate();
    return migration;
  };

  // --- the provider --------------------------------------------------------

  const remap = (entries: FileEntry[], logicalDir: string): FileEntry[] =>
    entries.map((e) => ({ ...e, path: join(logicalDir, e.name) }));

  const read = async <T>(
    path: string,
    fn: (physical: string) => Promise<T | null>,
  ): Promise<T | null> => {
    await ready();
    const t = classify(path);
    switch (t.kind) {
      case 'bookFile': {
        const physical = await bookFilePath(t.hash);
        return physical ? fn(physical) : null;
      }
      case 'data':
      case 'other':
        return fn(t.path);
      default:
        return null;
    }
  };

  const write = async (path: string, fn: (physical: string) => Promise<void>): Promise<void> => {
    await ready();
    const t = classify(path);
    if (t.kind === 'bookFile') return fn(await bookFileWritePath(t.hash, t.name));
    if (t.kind === 'data' || t.kind === 'other') return fn(t.path);
    throw new Error(`Drive: cannot write a folder path ${path}`);
  };

  const physicalDirs = (path: string): string[] => {
    const t = classify(path);
    switch (t.kind) {
      case 'base':
        return [base];
      case 'books':
        return [books, dataBooks];
      case 'bookDir':
        return [dataBookDir(t.hash)];
      case 'bookFile':
        return [];
      default:
        return [t.path];
    }
  };

  const provider: FileSyncProvider = {
    rootPath: raw.rootPath,

    readText: (path) => read(path, (p) => raw.readText(p)),
    readBinary: (path) => read(path, (p) => raw.readBinary(p)),
    head: (path) => read<FileHead>(path, (p) => raw.head(p)),

    async list(path) {
      await ready();
      const t = classify(path);
      switch (t.kind) {
        case 'books': {
          const hashes = new Set<string>();
          for (const entry of await raw.list(dataBooks)) {
            if (entry.isDirectory) hashes.add(entry.name);
          }
          const booksId = await booksFolderId(false);
          if (booksId) {
            for (const item of await drive.listChildren(booksId)) {
              const hash = item.appProperties?.[BOOK_HASH_PROPERTY];
              if (hash && !item.isDirectory) hashes.add(hash);
            }
          }
          return [...hashes].map((hash) => ({
            name: hash,
            path: join(path, hash),
            isDirectory: true,
          }));
        }
        case 'bookDir': {
          const entries = remap(await raw.list(dataBookDir(t.hash)), path);
          const file = await findBookFile(t.hash);
          if (file) {
            entries.push({
              name: file.name,
              path: join(path, file.name),
              isDirectory: false,
              size: file.size,
              lastModified: file.lastModified,
            });
          }
          return entries;
        }
        case 'base': {
          const entries = remap(await raw.list(data), path);
          entries.push({
            name: options.booksName,
            path: join(path, options.booksName),
            isDirectory: true,
          });
          return entries;
        }
        case 'data':
          return remap(await raw.list(t.path), path);
        case 'other':
          return raw.list(t.path);
        default:
          return [];
      }
    },

    writeText: (path, body, contentType) => write(path, (p) => raw.writeText(p, body, contentType)),
    writeBinary: (path, body, contentType) =>
      write(path, (p) => raw.writeBinary(p, body, contentType)),

    async ensureDir(paths) {
      await ready();
      const physical = [...new Set(paths.flatMap(physicalDirs))];
      if (physical.length > 0) await raw.ensureDir(physical);
    },

    async deleteDir(path) {
      await ready();
      const t = classify(path);
      if (t.kind === 'bookDir') {
        const file = await findBookFile(t.hash);
        if (file) await drive.deleteItem(file.id);
        await raw.deleteDir(dataBookDir(t.hash));
        return;
      }
      if (t.kind === 'data' || t.kind === 'other') return raw.deleteDir(t.path);
      if (t.kind === 'books') {
        await raw.deleteDir(books);
        await raw.deleteDir(dataBooks);
        return;
      }
      if (t.kind === 'base') return raw.deleteDir(base);
    },
  };

  if (raw.uploadStream) {
    const upload = raw.uploadStream;
    provider.uploadStream = async (remotePath, localPath) => {
      try {
        await ready();
        const t = classify(remotePath);
        if (t.kind === 'bookFile') {
          return upload(await bookFileWritePath(t.hash, t.name), localPath);
        }
        return t.kind === 'data' || t.kind === 'other' ? upload(t.path, localPath) : false;
      } catch {
        return false;
      }
    };
  }
  if (raw.downloadStream) {
    const download = raw.downloadStream;
    provider.downloadStream = async (remotePath, localPath, onProgress) => {
      try {
        await ready();
        const t = classify(remotePath);
        if (t.kind === 'bookFile') {
          const physical = await bookFilePath(t.hash);
          return physical ? download(physical, localPath, onProgress) : false;
        }
        return t.kind === 'data' || t.kind === 'other'
          ? download(t.path, localPath, onProgress)
          : false;
      } catch {
        return false;
      }
    };
  }

  return provider;
};
