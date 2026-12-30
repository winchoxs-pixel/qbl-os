// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/sync/file/layout', () => ({
  SYNC_BASE_DIR: 'Qué buen libro',
  SYNC_BOOKS_DIR: 'Libros',
}));
vi.mock('@/utils/basePath', () => ({ withBasePath: (p: string) => `/qbl-os${p}` }));
vi.mock('@/utils/md5', () => ({ partialMD5: async (f: File) => `hash-${f.name}` }));

let token: { accessToken: string; expiresAt: number } | null = null;
vi.mock('@/services/sync/providers/gdrive/auth/webTokenStore', () => ({
  loadWebDriveToken: () => token,
}));

const pick = await import('@/services/sync/providers/gdrive/qblDrivePick');

type Call = { url: string; init?: RequestInit };
let calls: Call[] = [];
let handler: (url: string, init?: RequestInit) => Response;

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('qblDrivePick', () => {
  beforeEach(() => {
    token = { accessToken: 'tok', expiresAt: Date.now() + 60_000 };
    calls = [];
    window.sessionStorage.clear();
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID', '1080380840504-abc.apps.googleusercontent.com');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: String(url), init });
        return handler(String(url), init);
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('takes the project number from the OAuth client id', () => {
    expect(pick.getPickerAppId()).toBe('1080380840504');
  });

  it('keeps a fresh pick once and drops odd or old ones', () => {
    window.sessionStorage.setItem(
      pick.PICKED_KEY,
      JSON.stringify({
        at: Date.now(),
        docs: [
          { id: 'abc_DEF-1', name: 'Drácula.epub' },
          { id: '../evil', name: 'x' },
        ],
      }),
    );
    expect(pick.consumePickedDocs()).toEqual([{ id: 'abc_DEF-1', name: 'Drácula.epub' }]);
    expect(pick.consumePickedDocs()).toEqual([]);

    window.sessionStorage.setItem(
      pick.PICKED_KEY,
      JSON.stringify({ at: Date.now() - 60 * 60 * 1000, docs: [{ id: 'a', name: 'a.epub' }] }),
    );
    expect(pick.consumePickedDocs()).toEqual([]);
  });

  it('downloads picked files and skips folders and Google Docs', async () => {
    handler = (url) => {
      if (url.includes('/files/f1?fields'))
        return json({
          id: 'f1',
          name: 'Drácula.epub',
          mimeType: 'application/epub+zip',
          parents: ['L'],
        });
      if (url.includes('/files/f1?alt=media')) return new Response('EPUBDATA');
      if (url.includes('/files/d1?fields'))
        return json({ id: 'd1', name: 'Notas', mimeType: 'application/vnd.google-apps.document' });
      if (url.includes('/files/x1?fields')) return new Response('nope', { status: 404 });
      throw new Error(`unexpected ${url}`);
    };
    const progress: number[] = [];
    const res = await pick.fetchPickedFiles(
      [
        { id: 'f1', name: 'Drácula.epub' },
        { id: 'd1', name: 'Notas' },
        { id: 'x1', name: 'Perdido.pdf' },
      ],
      (done) => progress.push(done),
    );
    expect(res.fetched.map((f) => f.file.name)).toEqual(['Drácula.epub']);
    expect(await res.fetched[0]!.file.text()).toBe('EPUBDATA');
    expect(res.failed).toEqual([
      { name: 'Notas', reason: 'google-doc' },
      { name: 'Perdido.pdf', reason: 'download' },
    ]);
    expect(progress).toEqual([0, 1, 2, 3]);
    expect(
      calls.every(
        (c) => (c.init?.headers as Record<string, string>)?.['Authorization'] === 'Bearer tok',
      ),
    ).toBe(true);
  });

  it('tags a picked file in Libros with its book hash, once, and leaves others alone', async () => {
    const patched: { url: string; body: string }[] = [];
    handler = (url, init) => {
      const q = decodeURIComponent(new URL(url).searchParams.get('q') ?? '');
      if (init?.method === 'PATCH') {
        patched.push({ url, body: String(init.body) });
        return json({ id: 'ok' });
      }
      if (q.startsWith("name = 'Qué buen libro'"))
        return json({
          files: [
            { id: 'B', name: 'Qué buen libro', mimeType: 'application/vnd.google-apps.folder' },
          ],
        });
      if (q.startsWith("name = 'Libros'"))
        return json({
          files: [{ id: 'L', name: 'Libros', mimeType: 'application/vnd.google-apps.folder' }],
        });
      if (q.includes("value='hash-Ya.epub'")) return json({ files: [{ id: 'old' }] });
      if (q.includes('appProperties has')) return json({ files: [] });
      throw new Error(`unexpected ${url}`);
    };
    const f = (name: string, parents: string[], appProperties?: Record<string, string>) => ({
      file: new File(['x'], name),
      meta: { id: `id-${name}`, name, parents, appProperties },
    });
    const adopted = await pick.adoptPickedFilesInBooksFolder([
      f('Drácula.epub', ['L']),
      f('Fuera.epub', ['root']),
      f('Ya.epub', ['L']),
      f('Marcado.epub', ['L'], { qblHash: 'h' }),
      f('Notas.docx', ['L']),
    ]);
    expect(adopted).toBe(1);
    expect(patched).toHaveLength(1);
    expect(patched[0]!.url).toContain('/files/id-Drácula.epub');
    expect(JSON.parse(patched[0]!.body)).toEqual({
      appProperties: { qblHash: 'hash-Drácula.epub' },
    });
  });

  it('refuses to open the picker without a live Drive session', async () => {
    token = null;
    await expect(pick.openDrivePicker('/library', 'es')).rejects.toThrow();
  });
});
