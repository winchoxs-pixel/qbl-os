// @vitest-environment node
import { describe, expect, test, vi } from 'vitest';
import {
  createGoogleDriveProvider,
  type DriveAuth,
  type FetchFn,
} from '@/services/sync/providers/gdrive/GoogleDriveProvider';

/**
 * QBL-OS: book folders in Drive show "Title — Author"; the sync layer still
 * addresses them as `<books>/<hash>` through a private appProperty.
 */
const auth: DriveAuth = { getAccessToken: async () => 'TOKEN' };
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const FOLDER = 'application/vnd.google-apps.folder';
const folder = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  mimeType: FOLDER,
  ...extra,
});

const HASH = '0123456789abcdef0123456789abcdef';
const makeDrive = () => {
  const fetchMock = vi.fn();
  const provider = createGoogleDriveProvider(auth, fetchMock as unknown as FetchFn, {
    sleep: async () => {},
    booksDirPath: '/Qué buen libro/Libros',
    bookFolderName: (hash) => (hash === HASH ? 'La metamorfosis — Franz Kafka' : null),
  });
  const call = (n: number) => ({
    url: fetchMock.mock.calls[n]?.[0] as string,
    init: fetchMock.mock.calls[n]?.[1] as RequestInit | undefined,
  });
  const q = (n: number) => new URL(call(n).url).searchParams.get('q') ?? '';
  return { provider, fetchMock, call, q };
};

describe('GoogleDriveProvider — readable book folders', () => {
  test('creates a book folder named for the book and tagged with its hash', async () => {
    const h = makeDrive();
    h.fetchMock
      .mockResolvedValueOnce(json({ files: [folder('BASE')] })) // Qué buen libro
      .mockResolvedValueOnce(json({ files: [folder('LIBROS')] })) // Libros
      .mockResolvedValueOnce(json({ files: [] })) // book folder missing
      .mockResolvedValueOnce(json({ id: 'BOOK' })) // create folder
      .mockResolvedValueOnce(json({ files: [folder('BOOK')] })) // winner re-query
      .mockResolvedValueOnce(json({ files: [] })) // config.json missing
      .mockResolvedValueOnce(json({ id: 'CFG' })); // multipart create
    await h.provider.writeText(`/Qué buen libro/Libros/${HASH}/config.json`, '{}');

    expect(h.q(2)).toContain(`appProperties has { key='qblHash' and value='${HASH}' }`);
    expect(h.q(2)).toContain(`name = '${HASH}'`);
    expect(JSON.parse(String(h.call(3).init?.body))).toEqual({
      name: 'La metamorfosis — Franz Kafka',
      mimeType: FOLDER,
      parents: ['LIBROS'],
      appProperties: { qblHash: HASH },
    });
    // Folders outside the books folder keep their plain name lookup.
    expect(h.q(0)).toContain("name = 'Qué buen libro'");
  });

  test('lists book folders by hash and gives an old hash-named folder its title', async () => {
    const h = makeDrive();
    h.fetchMock
      .mockResolvedValueOnce(json({ files: [folder('BASE')] }))
      .mockResolvedValueOnce(json({ files: [folder('LIBROS')] }))
      .mockResolvedValueOnce(
        json({
          files: [
            folder('OLD', { name: HASH }),
            folder('NEW', {
              name: 'Drácula — Bram Stoker',
              appProperties: { qblHash: 'f'.repeat(32) },
            }),
          ],
        }),
      )
      .mockResolvedValueOnce(json({ id: 'OLD' })); // rename PATCH
    const entries = await h.provider.list('/Qué buen libro/Libros');

    expect(entries.map((e) => e.name)).toEqual([HASH, 'f'.repeat(32)]);
    expect(entries[1]?.path).toBe(`/Qué buen libro/Libros/${'f'.repeat(32)}`);
    expect(h.call(3).init?.method).toBe('PATCH');
    expect(h.call(3).url).toContain('/files/OLD');
    expect(JSON.parse(String(h.call(3).init?.body))).toEqual({
      name: 'La metamorfosis — Franz Kafka',
      appProperties: { qblHash: HASH },
    });
    // The unknown book (no title on this device) is left as it is.
    expect(h.fetchMock).toHaveBeenCalledTimes(4);
  });

  test('a failed rename does not break the listing', async () => {
    const h = makeDrive();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    h.fetchMock
      .mockResolvedValueOnce(json({ files: [folder('BASE')] }))
      .mockResolvedValueOnce(json({ files: [folder('LIBROS')] }))
      .mockResolvedValueOnce(json({ files: [folder('OLD', { name: HASH })] }))
      .mockResolvedValueOnce(json({ error: { code: 400 } }, 400));
    const entries = await h.provider.list('/Qué buen libro/Libros');
    expect(entries.map((e) => e.name)).toEqual([HASH]);
    warn.mockRestore();
  });

  test('renames an old "books" folder to "Libros" in place', async () => {
    const h = makeDrive();
    h.fetchMock
      .mockResolvedValueOnce(json({ files: [folder('BASE')] })) // Qué buen libro
      .mockResolvedValueOnce(json({ files: [] })) // Libros missing
      .mockResolvedValueOnce(json({ files: [folder('OLDBOOKS')] })) // books found
      .mockResolvedValueOnce(json({ id: 'OLDBOOKS' })) // rename PATCH
      .mockResolvedValueOnce(json({ files: [] })); // children
    await h.provider.list('/Qué buen libro/Libros');
    expect(h.q(2)).toContain("name = 'books'");
    expect(h.call(3).init?.method).toBe('PATCH');
    expect(JSON.parse(String(h.call(3).init?.body))).toEqual({ name: 'Libros' });
    expect(h.q(4)).toContain("'OLDBOOKS' in parents");
  });
});
