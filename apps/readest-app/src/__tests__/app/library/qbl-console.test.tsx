// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import QblConsole from '@/app/library/components/qbl/QblConsole';
import type { Book } from '@/types/book';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string, options?: Record<string, string | number>) => {
    if (!options) return key;
    return key.replace(/{{(\w+)}}/g, (_match, name) => String(options[name] ?? ''));
  },
}));

const exportBook = vi.fn(async () => true);
const openBookFile = vi.fn(async () => ({
  file: new Blob(['book'], { type: 'application/epub+zip' }),
  filename: 'Beta.epub',
  mimeType: 'application/epub+zip',
}));
vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig: {}, appService: { exportBook, openBookFile } }),
}));

const mailStatus = (enabled: boolean) =>
  vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (_url, init) =>
      init?.method === 'POST'
        ? new Response(JSON.stringify({ ok: true }))
        : new Response(JSON.stringify({ enabled, from: enabled ? 'libros@example.com' : null })),
    );

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({ settings: { globalViewSettings: { scrolled: false } } }),
}));

const setScopedThemeColor = vi.fn();
vi.mock('@/store/themeStore', () => ({
  useThemeStore: () => ({
    getScopedTheme: () => ({ themeMode: 'auto', themeColor: 'qbl-verde' }),
    setScopedThemeColor,
  }),
}));

const saveSysSettings = vi.fn(async () => undefined);
vi.mock('@/helpers/settings', () => ({
  saveSysSettings: (...args: unknown[]) => saveSysSettings(...(args as [])),
}));

const book = (hash: string, title: string, progress: [number, number] | null, at: number) =>
  ({
    hash,
    title,
    author: `Author ${hash}`,
    format: 'EPUB',
    createdAt: at,
    updatedAt: at,
    progress,
  }) as Book;

const books = [
  book('a', 'Alpha', null, 1),
  book('b', 'Beta', [5, 10], 3),
  book('c', 'Gamma', [10, 10], 2),
];

const props = () => ({
  books,
  onImport: vi.fn(),
  onOpenBook: vi.fn(),
  onShowDetails: vi.fn(),
  onOpenSettings: vi.fn(),
  onClassicView: vi.fn(),
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('QblConsole', () => {
  it('lists the books, newest first, with their progress', () => {
    render(<QblConsole {...props()} />);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getByRole('rowheader').textContent)).toEqual([
      'Beta',
      'Gamma',
      'Alpha',
    ]);
    expect(within(rows[0]!).getByText('50%')).toBeTruthy();
  });

  it('shows the QBL-OS logo as the page title', () => {
    render(<QblConsole {...props()} />);
    expect(
      screen.getByRole('heading', { level: 1 }).querySelector('svg')?.getAttribute('aria-label'),
    ).toBe('QBL-OS');
  });

  it('filters by reading status and search', () => {
    render(<QblConsole {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Finished (1)' }));
    expect(screen.getAllByRole('row')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'All (3)' }));
    fireEvent.change(screen.getByLabelText('Search books'), { target: { value: 'alp' } });
    expect(screen.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(['Alpha']);
  });

  it('opens the picked book in pages or in continuous scroll', async () => {
    const p = props();
    render(<QblConsole {...p} />);
    fireEvent.click(screen.getByRole('button', { name: 'Gamma' }));
    fireEvent.click(screen.getByRole('button', { name: '[≋] Read in continuous scroll' }));
    await vi.waitFor(() => expect(p.onOpenBook).toHaveBeenCalledWith(books[2]));
    expect(saveSysSettings).toHaveBeenCalledWith({}, 'globalViewSettings', { scrolled: true });
  });

  it('runs the three steps: add, read, download or send', async () => {
    const p = props();
    render(<QblConsole {...p} />);
    expect(screen.getAllByRole('button', { name: /^00\d/ })).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: /^001/ }));
    expect(p.onImport).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^002/ }));
    expect(p.onOpenBook).toHaveBeenCalledWith(books[1]);
    mailStatus(false);
    fireEvent.click(screen.getByRole('button', { name: /^003/ }));
    const dialog = screen.getByRole('dialog', { name: 'Download or send' });
    fireEvent.click(within(dialog).getByRole('button', { name: '[↓] Download to this computer' }));
    await vi.waitFor(() => expect(exportBook).toHaveBeenCalledWith(books[1]));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it("without mail set up, sends to Kindle through Amazon's page", async () => {
    mailStatus(false);
    const open = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    render(<QblConsole {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: '[↑] Send to a reader' }));
    const dialog = screen.getByRole('dialog', { name: 'Download or send' });
    fireEvent.click(
      await within(dialog).findByRole('button', { name: '[↑] Download and open Send to Kindle' }),
    );
    await vi.waitFor(() => expect(exportBook).toHaveBeenCalledWith(books[1]));
    expect(open).toHaveBeenCalledWith(
      'https://www.amazon.com/sendtokindle',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('with mail set up, mails the book to the Kindle address and keeps it in this browser', async () => {
    const fetch = mailStatus(true);
    render(<QblConsole {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: '[↑] Send to a reader' }));
    const dialog = screen.getByRole('dialog', { name: 'Download or send' });
    const input = await within(dialog).findByLabelText('Your Kindle address');
    const send = within(dialog).getByRole('button', { name: '[↑] Send to my Kindle' });
    fireEvent.change(input, { target: { value: 'someone@gmail.com' } });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'lector_1@kindle.com' } });
    fireEvent.click(send);
    await within(dialog).findByText('Sent. It shows up on your reader in a few minutes.');
    const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect((post[1]!.headers as Record<string, string>)['x-qbl-to']).toBe(
      encodeURIComponent('lector_1@kindle.com'),
    );
    expect(JSON.parse(localStorage.getItem('qblReaderAddresses')!)).toEqual({
      kindle: 'lector_1@kindle.com',
    });
  });

  it('tells Kobo readers to download, since Kobo takes no mail', async () => {
    mailStatus(true);
    render(<QblConsole {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: /^003/ }));
    const dialog = screen.getByRole('dialog', { name: 'Download or send' });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Kobo' }));
    expect(within(dialog).getByText(/Kobo does not take books by mail/)).toBeTruthy();
    expect(within(dialog).queryByLabelText('Your Kindle address')).toBeNull();
  });

  it('deletes the chosen book only after it is confirmed', async () => {
    const onDeleteBooks = vi.fn(async () => undefined);
    render(<QblConsole {...props()} onDeleteBooks={onDeleteBooks} />);
    fireEvent.click(screen.getByRole('button', { name: 'Gamma' }));
    fireEvent.click(screen.getByRole('button', { name: '[×] Delete this book' }));
    const dialog = screen.getByRole('alertdialog', {
      name: 'Delete «{{title}}»?'.replace('{{title}}', 'Gamma'),
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onDeleteBooks).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '[×] Delete this book' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: '[×] Delete' }),
    );
    await vi.waitFor(() => expect(onDeleteBooks).toHaveBeenCalledWith([books[2]]));
  });

  it('downloads or deletes several chosen books', async () => {
    const onDeleteBooks = vi.fn(async () => undefined);
    render(<QblConsole {...props()} onDeleteBooks={onDeleteBooks} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose several' }));
    fireEvent.click(screen.getByLabelText('Choose Alpha'));
    fireEvent.click(screen.getByLabelText('Choose Beta'));
    const bar = screen.getByRole('region', { name: 'Chosen books' });
    fireEvent.click(within(bar).getByRole('button', { name: '[↓] Download' }));
    await vi.waitFor(() => expect(exportBook).toHaveBeenCalledTimes(2));
    fireEvent.click(within(bar).getByRole('button', { name: '[×] Delete' }));
    expect(
      screen.getByRole('alertdialog', {
        name: 'Delete {{count}} books?'.replace('{{count}}', '2'),
      }),
    ).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: '[×] Delete' }),
    );
    await vi.waitFor(() => expect(onDeleteBooks).toHaveBeenCalledWith([books[0], books[1]]));
  });

  it('opens the last book being read from the reader tab', () => {
    const p = props();
    render(<QblConsole {...p} />);
    fireEvent.click(screen.getByRole('button', { name: '[2] READER' }));
    expect(p.onOpenBook).toHaveBeenCalledWith(books[1]);
  });

  it('switches skins for the library and the reader', () => {
    render(<QblConsole {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Amber Phosphor' }));
    expect(setScopedThemeColor).toHaveBeenCalledWith('reader', 'qbl-ambar');
    expect(setScopedThemeColor).toHaveBeenCalledWith('library', 'qbl-ambar');
  });

  it("credits Readest under its license, with this version's source code", () => {
    const onShowAbout = vi.fn();
    render(<QblConsole {...props()} onShowAbout={onShowAbout} />);
    const credits = screen.getByRole('region', { name: 'About and credits' });
    expect(within(credits).getByRole('link', { name: 'Readest' }).getAttribute('href')).toBe(
      'https://github.com/readest/readest',
    );
    expect(within(credits).getByRole('link', { name: 'Source code' }).getAttribute('href')).toBe(
      'https://github.com/winchoxs-pixel/qbl-os',
    );
    expect(credits.textContent).toContain('Bilingify LLC');
    fireEvent.click(within(credits).getByRole('button', { name: 'About' }));
    expect(onShowAbout).toHaveBeenCalled();
  });

  it('asks for the free account before sharing, and then shares the QBL-OS link', async () => {
    const onSignIn = vi.fn();
    const account = { email: null as string | null, onSignIn, onSignOut: vi.fn() };
    const share = vi.fn(async (_data: ShareData) => {});
    Object.assign(navigator, { share });
    const { rerender } = render(<QblConsole {...props()} account={account} />);
    fireEvent.click(screen.getByRole('button', { name: 'Free account' }));
    expect(onSignIn).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Share/ }));
    expect(onSignIn).toHaveBeenCalledTimes(2);
    expect(share).not.toHaveBeenCalled();

    rerender(<QblConsole {...props()} account={{ ...account, email: 'lector@example.com' }} />);
    fireEvent.click(screen.getByRole('button', { name: /Share/ }));
    await vi.waitFor(() => expect(share).toHaveBeenCalled());
    expect(share.mock.calls[0]![0]).toMatchObject({ title: 'QBL-OS' });
  });

  it('shows no account button while QBL-OS has no accounts', () => {
    render(<QblConsole {...props()} />);
    expect(screen.queryByRole('button', { name: 'Free account' })).toBeNull();
  });
});
