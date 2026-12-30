// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import QblConsole from '@/app/library/components/qbl/QblConsole';
import type { Book } from '@/types/book';
import { useLibraryStore } from '@/store/libraryStore';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string, options?: Record<string, string | number>) => {
    if (!options) return key;
    return key.replace(/{{(\w+)}}/g, (_match, name) => String(options[name] ?? ''));
  },
}));

// Covers come from Readest's BookCover, which reads the library store.
vi.mock('@/components/BookCover', () => ({
  default: ({ book }: { book: Book }) => <span data-testid='cover' data-hash={book.hash} />,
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

const setScopedThemeMode = vi.fn();
vi.mock('@/store/themeStore', () => ({
  useThemeStore: () => ({
    getScopedTheme: () => ({ themeMode: 'auto', themeColor: 'qbl-claro' }),
    setScopedThemeMode,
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
// From four books on, the library shows its search and filters.
const shelf = [...books, book('d', 'Delta', null, 0)];

const props = (list: Book[] = books) => ({
  books: list,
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
  const titles = () =>
    within(screen.getByRole('list', { name: 'Your books' }))
      .getAllByRole('listitem')
      .map((item) => item.querySelector('.qbl-row-title')?.textContent);

  it('lists the books, newest first, with their progress', () => {
    render(<QblConsole {...props()} />);
    expect(titles()).toEqual(['Beta', 'Gamma', 'Alpha']);
    const first = within(screen.getByRole('list', { name: 'Your books' })).getAllByRole(
      'listitem',
    )[0]!;
    expect(first.textContent).toContain('50%');
  });

  it('shows the books as a shelf of covers, or as a list', () => {
    render(<QblConsole {...props()} />);
    const shelf = screen.getByRole('list', { name: 'Your books' });
    expect(shelf.className).toContain('qbl-shelf');
    expect(within(shelf).getAllByTestId('cover')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.getByRole('list', { name: 'Your books' }).className).toContain('qbl-books');
    expect(localStorage.getItem('qblLibraryView')).toBe('list');
    expect(titles()).toEqual(['Beta', 'Gamma', 'Alpha']);
  });

  it('shows the QBL-OS icon in the header, with no logotype', () => {
    render(<QblConsole {...props()} />);
    expect(screen.getByRole('img', { name: 'QBL-OS' }).getAttribute('src')).toContain(
      'qbl-icon.svg',
    );
    expect(screen.queryByRole('button', { name: /^00\d/ })).toBeNull();
  });

  it('shows an empty library as one place to add a book, with no filters', () => {
    const p = props([]);
    render(<QblConsole {...p} />);
    expect(screen.getByText('Your library is empty')).toBeTruthy();
    expect(screen.queryByLabelText('Search books')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Add book' }));
    expect(p.onImport).toHaveBeenCalled();
  });

  it('keeps the search and filters out until there are four books', () => {
    render(<QblConsole {...props()} />);
    expect(screen.queryByLabelText('Search books')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Finished 1' })).toBeNull();
  });

  it('filters by reading status and search', () => {
    render(<QblConsole {...props(shelf)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Finished 1' }));
    expect(titles()).toEqual(['Gamma']);
    fireEvent.click(screen.getByRole('button', { name: 'All 4' }));
    fireEvent.change(screen.getByLabelText('Search books'), { target: { value: 'alp' } });
    expect(titles()).toEqual(['Alpha']);
  });

  it('opens the book being read from the keep reading card', () => {
    const p = props();
    render(<QblConsole {...p} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue where you left off' }));
    expect(p.onOpenBook).toHaveBeenCalledWith(books[1]);
  });

  it('opens the picked book in pages or in continuous scroll', async () => {
    const p = props();
    render(<QblConsole {...p} />);
    fireEvent.click(screen.getByRole('button', { name: /^Gamma/ }));
    const panel = screen.getByRole('complementary', { name: 'Book details' });
    expect(panel.className).toContain('qbl-open');
    fireEvent.click(within(panel).getByRole('button', { name: 'Read in continuous scroll' }));
    await vi.waitFor(() => expect(p.onOpenBook).toHaveBeenCalledWith(books[2]));
    expect(saveSysSettings).toHaveBeenCalledWith({}, 'globalViewSettings', { scrolled: true });
  });

  it('downloads the book from the send dialog', async () => {
    mailStatus(false);
    render(<QblConsole {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send to a reader' }));
    const dialog = screen.getByRole('dialog', { name: 'Download or send' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Download to this computer' }));
    await vi.waitFor(() => expect(exportBook).toHaveBeenCalledWith(books[1]));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it("without mail set up, sends to Kindle through Amazon's page", async () => {
    mailStatus(false);
    const open = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    render(<QblConsole {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send to a reader' }));
    const dialog = screen.getByRole('dialog', { name: 'Download or send' });
    fireEvent.click(
      await within(dialog).findByRole('button', { name: 'Download and open Send to Kindle' }),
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
    fireEvent.click(screen.getByRole('button', { name: 'Send to a reader' }));
    const dialog = screen.getByRole('dialog', { name: 'Download or send' });
    const input = await within(dialog).findByLabelText('Your Kindle address');
    const send = within(dialog).getByRole('button', { name: 'Send to my Kindle' });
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
    fireEvent.click(screen.getByRole('button', { name: 'Send to a reader' }));
    const dialog = screen.getByRole('dialog', { name: 'Download or send' });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Kobo' }));
    expect(within(dialog).getByText(/Kobo does not take books by mail/)).toBeTruthy();
    expect(within(dialog).queryByLabelText('Your Kindle address')).toBeNull();
  });

  it('deletes the chosen book only after it is confirmed', async () => {
    const onDeleteBooks = vi.fn(async () => undefined);
    render(<QblConsole {...props()} onDeleteBooks={onDeleteBooks} />);
    fireEvent.click(screen.getByRole('button', { name: /^Gamma/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete this book' }));
    const dialog = screen.getByRole('alertdialog', {
      name: 'Delete «{{title}}»?'.replace('{{title}}', 'Gamma'),
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onDeleteBooks).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete this book' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );
    await vi.waitFor(() => expect(onDeleteBooks).toHaveBeenCalledWith([books[2]]));
  });

  it('downloads or deletes several chosen books', async () => {
    const onDeleteBooks = vi.fn(async () => undefined);
    render(<QblConsole {...props(shelf)} onDeleteBooks={onDeleteBooks} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose several' }));
    fireEvent.click(screen.getByLabelText('Choose Alpha'));
    fireEvent.click(screen.getByLabelText('Choose Beta'));
    const bar = screen.getByRole('region', { name: 'Chosen books' });
    fireEvent.click(within(bar).getByRole('button', { name: 'Download' }));
    await vi.waitFor(() => expect(exportBook).toHaveBeenCalledTimes(2));
    fireEvent.click(within(bar).getByRole('button', { name: 'Delete' }));
    expect(
      screen.getByRole('alertdialog', {
        name: 'Delete {{count}} books?'.replace('{{count}}', '2'),
      }),
    ).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );
    await vi.waitFor(() => expect(onDeleteBooks).toHaveBeenCalledWith([shelf[0], shelf[1]]));
  });

  it('sets day, night or automatic for the screens and for reading, and the warm light', () => {
    const account = { email: 'lector@example.com', onSignIn: vi.fn(), onSignOut: vi.fn() };
    render(<QblConsole {...props()} account={account} />);
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Your account: lector@example.com' })[0]!,
    );
    const sheet = screen.getByRole('dialog', { name: 'Your account' });
    expect(within(sheet).getByText('lector@example.com')).toBeTruthy();
    fireEvent.click(
      within(within(sheet).getByRole('group', { name: 'Screens' })).getByRole('button', {
        name: 'Night',
      }),
    );
    expect(setScopedThemeMode).toHaveBeenCalledWith('library', 'dark');
    fireEvent.click(
      within(within(sheet).getByRole('group', { name: 'For reading: warm ink' })).getByRole(
        'button',
        { name: 'Day' },
      ),
    );
    expect(setScopedThemeMode).toHaveBeenCalledWith('reader', 'light');
    fireEvent.change(within(sheet).getByLabelText('Warm light'), { target: { value: '70' } });
    expect(localStorage.getItem('qblWarmth')).toBe('70');
    expect(document.documentElement.style.getPropertyValue('--qbl-warmth')).toBe('0.224');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Sign out' }));
    expect(account.onSignOut).toHaveBeenCalled();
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
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Free account' }));
    expect(onSignIn).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect(onSignIn).toHaveBeenCalledTimes(2);
    expect(share).not.toHaveBeenCalled();

    rerender(<QblConsole {...props()} account={{ ...account, email: 'lector@example.com' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    await vi.waitFor(() => expect(share).toHaveBeenCalled());
    expect(share.mock.calls[0]![0]).toMatchObject({ title: 'QBL-OS' });
  });

  it('shows no account button while QBL-OS has no accounts', () => {
    render(<QblConsole {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.queryByRole('button', { name: 'Free account' })).toBeNull();
  });
  it('adds a book from the Qué buen libro site, and only from there', async () => {
    useLibraryStore.setState({ libraryLoaded: true });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(new Blob(['epub'])));
    const onImportFile = vi.fn(async () => true);
    render(
      <QblConsole
        {...props()}
        onImportFile={onImportFile}
        addFrom='/libros/la-metamorfosis.epub'
      />,
    );
    // Up to 4 s for the translations to load first.
    await vi.waitFor(() => expect(onImportFile).toHaveBeenCalledTimes(1), { timeout: 6000 });
    const file = (onImportFile.mock.calls[0] as unknown as [File])[0];
    expect(file.name).toBe('la-metamorfosis.epub');
    expect(fetchSpy.mock.calls.map((call) => String(call[0]))).toContain(
      `${window.location.origin}/libros/la-metamorfosis.epub`,
    );
    cleanup();

    const other = vi.fn(async () => true);
    render(<QblConsole {...props()} onImportFile={other} addFrom='https://example.com/x.epub' />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(other).not.toHaveBeenCalled();
    useLibraryStore.setState({ libraryLoaded: false });
  });
});
