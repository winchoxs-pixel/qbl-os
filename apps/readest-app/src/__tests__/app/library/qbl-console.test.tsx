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
vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig: {}, appService: { exportBook } }),
}));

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
    fireEvent.click(screen.getByRole('button', { name: /^003/ }));
    const dialog = screen.getByRole('dialog', { name: 'Download or send' });
    fireEvent.click(within(dialog).getByRole('button', { name: '[↓] Download to this computer' }));
    await vi.waitFor(() => expect(exportBook).toHaveBeenCalledWith(books[1]));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('sends to Kindle through Amazon: downloads the book and opens Send to Kindle', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    render(<QblConsole {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: '[↑] Send to Kindle' }));
    const dialog = screen.getByRole('dialog', { name: 'Download or send' });
    fireEvent.click(within(dialog).getByRole('button', { name: '[↑] Send to Kindle' }));
    await vi.waitFor(() => expect(exportBook).toHaveBeenCalledWith(books[1]));
    expect(open).toHaveBeenCalledWith(
      'https://www.amazon.com/sendtokindle',
      '_blank',
      'noopener,noreferrer',
    );
    open.mockRestore();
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
});
