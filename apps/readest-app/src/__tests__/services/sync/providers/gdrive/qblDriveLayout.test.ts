// @vitest-environment node
import { describe, expect, test } from 'vitest';
import type { FileEntry, FileSyncProvider } from '@/services/sync/file/provider';
import type { DriveExtras, DriveItem } from '@/services/sync/providers/gdrive/GoogleDriveProvider';
import { createQblDriveLayout } from '@/services/sync/providers/gdrive/qblDriveLayout';

/** A small in-memory Drive: id-addressed items, looked up by name per folder. */
interface Node {
  id: string;
  name: string;
  parent: string;
  isDirectory: boolean;
  body?: string;
  props?: Record<string, string>;
}

const makeDrive = () => {
  const nodes = new Map<string, Node>();
  let seq = 0;
  const cache = new Map<string, string>();
  const tags = new Map<string, Record<string, string>>();
  const add = (name: string, parent: string, isDirectory: boolean, body?: string) => {
    const id = `id${++seq}`;
    nodes.set(id, { id, name, parent, isDirectory, body });
    return id;
  };
  const children = (parent: string) => [...nodes.values()].filter((n) => n.parent === parent);
  const child = (parent: string, name: string) =>
    children(parent)
      .filter((n) => n.name === name)
      .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  const segs = (p: string) => p.split('/').filter(Boolean);
  const folder = (path: string, create: boolean): string | null => {
    let id = 'root';
    for (const s of segs(path)) {
      const c = child(id, s);
      if (c) id = c.id;
      else if (create) id = add(s, id, true);
      else return null;
    }
    return id;
  };
  const resolve = (path: string): Node | undefined => {
    const cached = cache.get(path);
    if (cached && nodes.has(cached)) return nodes.get(cached);
    const parts = segs(path);
    const name = parts.pop()!;
    const parent = folder(`/${parts.join('/')}`, false);
    return parent ? child(parent, name) : undefined;
  };
  const item = (n: Node): DriveItem => ({
    id: n.id,
    name: n.name,
    isDirectory: n.isDirectory,
    size: n.body?.length,
    appProperties: n.props,
  });

  const raw: FileSyncProvider = {
    rootPath: '/',
    readText: async (p) => resolve(p)?.body ?? null,
    readBinary: async () => null,
    head: async (p) => {
      const n = resolve(p);
      return n ? { size: n.body?.length } : null;
    },
    list: async (p) => {
      const id = folder(p, false);
      if (!id) return [];
      return children(id).map(
        (n): FileEntry => ({ name: n.name, path: `${p}/${n.name}`, isDirectory: n.isDirectory }),
      );
    },
    writeText: async (p, body) => {
      const existing = resolve(p);
      if (existing) {
        existing.body = body;
        return;
      }
      const parts = segs(p);
      const name = parts.pop()!;
      const id = add(name, folder(`/${parts.join('/')}`, true)!, false, body);
      const t = tags.get(p);
      if (t) nodes.get(id)!.props = t;
      tags.delete(p);
    },
    writeBinary: async () => {},
    ensureDir: async (paths) => {
      for (const p of paths) folder(p, true);
    },
    deleteDir: async (p) => {
      const n = resolve(p);
      if (n) nodes.delete(n.id);
    },
  };
  const extras: DriveExtras = {
    folderId: async (p, create) => folder(p, create),
    listChildren: async (id) => children(id).map(item),
    findByHash: async (id, hash) => {
      const n = children(id).find((c) => c.props?.['qblHash'] === hash);
      return n ? item(n) : null;
    },
    updateItem: async (id, patch) => {
      const n = nodes.get(id)!;
      if (patch.name !== undefined) n.name = patch.name;
      if (patch.appProperties) n.props = patch.appProperties;
      if (patch.move) n.parent = patch.move.to;
    },
    deleteItem: async (id) => {
      nodes.delete(id);
    },
    tagOnCreate: (p, props) => tags.set(p, props),
    primeId: (p, id) => cache.set(p, id),
    forgetPaths: () => cache.clear(),
  };
  const tree = (): string[] => {
    const out: string[] = [];
    const walk = (parent: string, prefix: string) => {
      for (const n of children(parent).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        out.push(`${prefix}/${n.name}${n.isDirectory ? '/' : ''}`);
        if (n.isDirectory) walk(n.id, `${prefix}/${n.name}`);
      }
    };
    walk('root', '');
    return out;
  };
  return { raw, extras, add, folder, tree };
};

const HASH = 'a'.repeat(32);
const OTHER = 'b'.repeat(32);
const names: Record<string, string> = {
  [HASH]: 'La metamorfosis — Franz Kafka',
  [OTHER]: 'La metamorfosis — Franz Kafka',
};
const layoutOf = (d: ReturnType<typeof makeDrive>) =>
  createQblDriveLayout(d.raw, d.extras, {
    baseName: 'Qué buen libro',
    booksName: 'Libros',
    dataName: 'Datos',
    bookName: (hash) => names[hash] ?? null,
  });
const BOOKS = '/Qué buen libro/Libros';

describe('QBL-OS Drive layout', () => {
  test('book files go side by side in Libros; the rest goes to the data folder', async () => {
    const d = makeDrive();
    const p = layoutOf(d);
    await p.ensureDir(['/Qué buen libro', BOOKS, `${BOOKS}/${HASH}`]);
    await p.writeText(`${BOOKS}/${HASH}/La metamorfosis.pdf`, 'PDF');
    await p.writeText(`${BOOKS}/${HASH}/config.json`, '{"p":1}');
    await p.writeText('/Qué buen libro/library.json', '{"books":[]}');

    expect(d.tree()).toEqual([
      '/Qué buen libro/',
      '/Qué buen libro/Datos/',
      '/Qué buen libro/Datos/library.json',
      '/Qué buen libro/Datos/libros/',
      `/Qué buen libro/Datos/libros/${HASH}/`,
      `/Qué buen libro/Datos/libros/${HASH}/config.json`,
      '/Qué buen libro/Libros/',
      '/Qué buen libro/Libros/La metamorfosis — Franz Kafka.pdf',
    ]);
    // The engine still sees its own layout.
    expect((await p.list(BOOKS)).map((e) => e.name)).toEqual([HASH]);
    const inBook = await p.list(`${BOOKS}/${HASH}`);
    expect(inBook.map((e) => e.name).sort()).toEqual([
      'La metamorfosis — Franz Kafka.pdf',
      'config.json',
    ]);
    expect(await p.readText(`${BOOKS}/${HASH}/La metamorfosis — Franz Kafka.pdf`)).toBe('PDF');
    expect(await p.readText(`${BOOKS}/${HASH}/config.json`)).toBe('{"p":1}');
    expect(await p.readText('/Qué buen libro/library.json')).toBe('{"books":[]}');
  });

  test('two books with the same title never share a file name', async () => {
    const d = makeDrive();
    const p = layoutOf(d);
    await p.writeText(`${BOOKS}/${HASH}/a.pdf`, 'ONE');
    await p.writeText(`${BOOKS}/${OTHER}/b.pdf`, 'TWO');
    expect(d.tree().filter((l) => l.startsWith(`${BOOKS}/`) && !l.endsWith('/'))).toEqual([
      `${BOOKS}/La metamorfosis — Franz Kafka (2).pdf`,
      `${BOOKS}/La metamorfosis — Franz Kafka.pdf`,
    ]);
    expect(await p.readText(`${BOOKS}/${OTHER}/x.pdf`)).toBe('TWO');
    expect(await p.readText(`${BOOKS}/${HASH}/x.pdf`)).toBe('ONE');
  });

  test('overwriting a book keeps its one file', async () => {
    const d = makeDrive();
    const p = layoutOf(d);
    await p.writeText(`${BOOKS}/${HASH}/a.pdf`, 'ONE');
    await p.writeText(`${BOOKS}/${HASH}/a.pdf`, 'ONE AGAIN');
    expect(d.tree().filter((l) => l.startsWith(`${BOOKS}/`) && !l.endsWith('/'))).toHaveLength(1);
    expect(await p.readText(`${BOOKS}/${HASH}/a.pdf`)).toBe('ONE AGAIN');
  });

  test('moves the earlier layout into place: a folder per book and library.json on top', async () => {
    const d = makeDrive();
    const base = d.folder('/Qué buen libro', true)!;
    d.add('library.json', base, false, '{"books":["x"]}');
    const old = d.folder(`/Qué buen libro/books/${HASH}`, true)!;
    d.add('config.json', old, false, '{"p":2}');
    d.add('La metamorfosis.pdf', old, false, 'PDF');

    const p = layoutOf(d);
    expect((await p.list(BOOKS)).map((e) => e.name)).toEqual([HASH]);
    expect(d.tree()).toEqual([
      '/Qué buen libro/',
      '/Qué buen libro/Datos/',
      '/Qué buen libro/Datos/library.json',
      '/Qué buen libro/Datos/libros/',
      `/Qué buen libro/Datos/libros/${HASH}/`,
      `/Qué buen libro/Datos/libros/${HASH}/config.json`,
      '/Qué buen libro/Libros/',
      '/Qué buen libro/Libros/La metamorfosis — Franz Kafka.pdf',
    ]);
    expect(await p.readText(`${BOOKS}/${HASH}/config.json`)).toBe('{"p":2}');
    expect(await p.readText('/Qué buen libro/library.json')).toBe('{"books":["x"]}');
    expect(await p.readText(`${BOOKS}/${HASH}/whatever.pdf`)).toBe('PDF');
  });

  test('deleting a book removes its file and its data', async () => {
    const d = makeDrive();
    const p = layoutOf(d);
    await p.writeText(`${BOOKS}/${HASH}/a.pdf`, 'ONE');
    await p.writeText(`${BOOKS}/${HASH}/config.json`, '{}');
    await p.deleteDir(`${BOOKS}/${HASH}`);
    expect(await p.list(BOOKS)).toEqual([]);
    expect(d.tree().some((l) => l.includes('.pdf') || l.includes('config.json'))).toBe(false);
  });
});
