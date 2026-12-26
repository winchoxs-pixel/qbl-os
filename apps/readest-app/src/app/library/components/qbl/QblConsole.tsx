'use client';

import clsx from 'clsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { useThemeStore } from '@/store/themeStore';
import { saveSysSettings } from '@/helpers/settings';
import { QBL_PHOSPHOR_THEMES, qblThemes } from '@/styles/themes';
import { QBL_APP_NAME, QBL_SEND_TO_KINDLE_URL } from '@/services/qbl';
import { getQblCrtEffects, setQblCrtEffects } from '@/utils/qblCrt';
import { eventDispatcher } from '@/utils/event';
import { Book, BookNote } from '@/types/book';

/**
 * QBL-OS console: the library as a retro terminal, from the QBL-OS design.
 * It shows Readest's own library (the same books, progress and notes) and
 * hands every real job back to the library page: importing, opening the
 * reader, the book details dialog and the settings dialog.
 */

type Tab = 'books' | 'saved';
type Filter = 'all' | 'reading' | 'unread' | 'finished';
type Sort = 'recent' | 'title' | 'author';

interface QblConsoleProps {
  books: Book[];
  onImport: () => void;
  onOpenBook: (book: Book, cfi?: string) => void;
  onShowDetails: (book: Book) => void;
  onOpenSettings: () => void;
  onClassicView: () => void;
}

const progressOf = (book: Book) => {
  const [current, total] = book.progress ?? [0, 0];
  if (book.readingStatus === 'finished') return 100;
  return total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
};

const statusOf = (book: Book): Exclude<Filter, 'all'> => {
  const pct = progressOf(book);
  if (book.readingStatus === 'finished' || pct >= 100) return 'finished';
  if (book.readingStatus === 'reading' || pct > 0) return 'reading';
  return 'unread';
};

// A retro glyph like [►]; the light skin draws it as a small badge.
const Ico = ({ children }: { children: React.ReactNode }) => (
  <span className='qbl-ico'>{children}</span>
);

const formatDate = (ms?: number) =>
  ms ? new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '—';

interface SavedPassage {
  book: Book;
  note: BookNote;
}

interface SendDialogProps {
  book: Book;
  onDownload: () => void;
  onKindle: () => void;
  onClose: () => void;
}

const SendDialog: React.FC<SendDialogProps> = ({ book, onDownload, onKindle, onClose }) => {
  const _ = useTranslation();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className='qbl-dialog-backdrop' onClick={onClose} role='presentation'>
      <div
        role='dialog'
        aria-modal='true'
        aria-label={_('Download or send')}
        className='qbl-box qbl-dialog'
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className='qbl-head m-0 text-3xl font-normal'>{_('Download or send')}</h2>
        <p className='m-0 text-sm font-semibold'>{book.title}</p>
        <button type='button' className='qbl-btn qbl-primary' onClick={onDownload}>
          <Ico>[↓]</Ico> {_('Download to this computer')}
        </button>
        <button type='button' className='qbl-btn' onClick={onKindle}>
          <Ico>[↑]</Ico> {_('Send to Kindle')}
        </button>
        <p className='text-neutral-content m-0 text-xs'>
          {_(
            "Send to Kindle downloads the book and opens Amazon's Send to Kindle page: drop the file there and it reaches your Kindle.",
          )}
        </p>
        <button type='button' className='qbl-chip self-end' onClick={onClose}>
          {_('Close')}
        </button>
      </div>
    </div>
  );
};

const QblConsole: React.FC<QblConsoleProps> = ({
  books,
  onImport,
  onOpenBook,
  onShowDetails,
  onOpenSettings,
  onClassicView,
}) => {
  const _ = useTranslation();
  const { envConfig, appService } = useEnv();
  const { settings } = useSettingsStore();
  const { getScopedTheme, setScopedThemeColor } = useThemeStore();
  const [tab, setTab] = useState<Tab>('books');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('recent');
  const [query, setQuery] = useState('');
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [crtEffects, setCrtEffects] = useState(getQblCrtEffects);
  const [saved, setSaved] = useState<SavedPassage[] | null>(null);
  const [sendFor, setSendFor] = useState<Book | null>(null);
  const sortRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  const library = useMemo(() => books.filter((book) => !book.deletedAt), [books]);
  const counts = useMemo(() => {
    const result = { all: library.length, reading: 0, unread: 0, finished: 0 };
    for (const book of library) result[statusOf(book)]++;
    return result;
  }, [library]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = library.filter(
      (book) =>
        (filter === 'all' || statusOf(book) === filter) &&
        (!q || `${book.title} ${book.author}`.toLowerCase().includes(q)),
    );
    if (sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === 'author') list.sort((a, b) => a.author.localeCompare(b.author));
    else list.sort((a, b) => b.updatedAt - a.updatedAt);
    return list;
  }, [library, filter, sort, query]);

  const selected =
    library.find((book) => book.hash === selectedHash) ?? rows[0] ?? library[0] ?? null;
  const lastRead = useMemo(
    () =>
      library
        .filter((book) => statusOf(book) === 'reading')
        .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null,
    [library],
  );

  // Saved passages are the highlights and excerpts kept in each book's notes.
  useEffect(() => {
    if (tab !== 'saved' || !appService) return;
    let cancelled = false;
    const load = async () => {
      const recent = [...library].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 40);
      const found: SavedPassage[] = [];
      for (const book of recent) {
        try {
          const config = await appService.loadBookConfig(book, settings);
          for (const note of config.booknotes ?? []) {
            if (note.deletedAt || !note.text) continue;
            if (note.type === 'annotation' || note.type === 'excerpt') found.push({ book, note });
          }
        } catch {
          // A book without notes or with an unreadable config shows none.
        }
      }
      found.sort((a, b) => (b.note.updatedAt ?? 0) - (a.note.updatedAt ?? 0));
      if (!cancelled) setSaved(found.slice(0, 60));
    };
    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, appService, library]);

  const currentSkin = getScopedTheme('library').themeColor;
  const pickSkin = (name: string) => {
    setScopedThemeColor('reader', name);
    setScopedThemeColor('library', name);
  };

  const readAs = async (book: Book, scrolled: boolean) => {
    const viewSettings = settings.globalViewSettings;
    if (viewSettings.scrolled !== scrolled) {
      await saveSysSettings(envConfig, 'globalViewSettings', { ...viewSettings, scrolled });
    }
    onOpenBook(book);
  };

  const downloadBook = async (book: Book) => {
    const ok = await appService?.exportBook(book).catch(() => false);
    eventDispatcher.dispatch('toast', {
      type: ok ? 'info' : 'error',
      message: ok ? _('The book is in your downloads.') : _('The book file could not be saved.'),
    });
    return !!ok;
  };

  // Today Kindle gets the book through Amazon's own Send to Kindle page: the
  // file is downloaded and that page opens beside it. When QBL-OS has its own
  // mail service, this is where it sends the file to the reader's Kindle
  // address instead.
  const sendToKindle = async (book: Book) => {
    const kindlePage = window.open(QBL_SEND_TO_KINDLE_URL, '_blank', 'noopener,noreferrer');
    await downloadBook(book);
    if (!kindlePage) {
      eventDispatcher.dispatch('toast', {
        type: 'info',
        message: _('Open {{url}} and drop the book there.', {
          url: QBL_SEND_TO_KINDLE_URL.replace('https://', ''),
        }),
      });
    }
    setSendFor(null);
  };

  const openReaderTab = () => {
    if (lastRead) onOpenBook(lastRead);
    else
      eventDispatcher.dispatch('toast', {
        type: 'info',
        message: _('Pick a book in the library to start reading.'),
      });
  };

  const statusLabel = (status: Exclude<Filter, 'all'>) =>
    status === 'finished' ? _('FINISHED') : status === 'reading' ? _('READING') : _('UNREAD');

  const tabs = [
    { key: 'books', num: '1', label: _('BOOKS'), onClick: () => setTab('books') },
    { key: 'reader', num: '2', label: _('READER'), onClick: openReaderTab },
    { key: 'saved', num: '3', label: _('SAVED'), onClick: () => setTab('saved') },
    { key: 'settings', num: '4', label: _('SETTINGS'), onClick: onOpenSettings },
  ];

  const steps = [
    {
      num: '001',
      icon: '(+)',
      label: _('Add'),
      note: _('Drag a book here or pick one · EPUB, PDF, MOBI, CBZ, TXT…'),
      onClick: onImport,
    },
    {
      num: '002',
      icon: '(►)',
      label: _('Read'),
      note: selected ? selected.title : _('pick a book'),
      onClick: () => selected && onOpenBook(selected),
      disabled: !selected,
    },
    {
      num: '003',
      icon: '(↓)',
      label: _('Download or send'),
      note: _('to your computer or your Kindle'),
      onClick: () => selected && setSendFor(selected),
      disabled: !selected,
    },
  ];

  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: _('All') },
    { key: 'reading', label: _('Reading') },
    { key: 'unread', label: _('Unread') },
    { key: 'finished', label: _('Finished') },
  ];

  const sorts: { key: Sort; label: string }[] = [
    { key: 'recent', label: _('Recent') },
    { key: 'title', label: _('Title') },
    { key: 'author', label: _('Author') },
  ];

  return (
    <div className='qbl-console flex min-h-0 grow flex-col overflow-y-auto'>
      <header className='flex flex-wrap items-center gap-x-7 gap-y-3 px-4 pt-4 sm:px-7'>
        <div className='flex items-baseline gap-3'>
          <h1 className='qbl-head text-5xl leading-none tracking-wider'>{QBL_APP_NAME}</h1>
          <div className='text-neutral-content text-xs leading-snug'>
            Qué buen libro
            <br />
            {_('Library')}
          </div>
        </div>
        <nav aria-label={_('Sections')} className='flex flex-1 flex-wrap gap-1.5'>
          {tabs.map(({ key, num, label, onClick }) => (
            <button
              key={key}
              type='button'
              onClick={onClick}
              aria-current={tab === key ? 'page' : undefined}
              className={clsx('qbl-tab qbl-head', tab === key && 'qbl-on')}
            >
              <span className='qbl-ico'>[{num}]</span> <span className='qbl-word'>{label}</span>
            </button>
          ))}
        </nav>
      </header>
      <div className='border-base-content mx-4 mt-3 border-t-2 sm:mx-7' />

      <main className='flex flex-col gap-4 px-4 py-4 sm:px-7'>
        <div role='group' aria-label={_('Steps')} className='qbl-steps'>
          {steps.map((step) => (
            <button
              key={step.num}
              type='button'
              onClick={step.onClick}
              disabled={step.disabled}
              className='qbl-step'
            >
              <span className='qbl-head qbl-num text-5xl leading-[.9]'>{step.num}</span>
              <span className='font-semibold'>
                <Ico>{step.icon}</Ico> {step.label}
              </span>
              <span className='line-clamp-2 text-xs opacity-80'>{step.note}</span>
            </button>
          ))}
        </div>

        {tab === 'books' && (
          <>
            <div ref={sortRef} className='flex flex-wrap items-center gap-2'>
              <span className='qbl-label me-1'>{_('FILTER')}</span>
              {filters.map(({ key, label }) => (
                <button
                  key={key}
                  type='button'
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                  className={clsx('qbl-chip', filter === key && 'qbl-on')}
                >
                  {label} ({counts[key]})
                </button>
              ))}
              <label className='qbl-search'>
                <span className='text-neutral-content'>&gt;</span>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={_('search title or author_')}
                  aria-label={_('Search books')}
                />
              </label>
              <span className='qbl-label ms-1'>{_('ORDER')}</span>
              {sorts.map(({ key, label }) => (
                <button
                  key={key}
                  type='button'
                  aria-pressed={sort === key}
                  onClick={() => setSort(key)}
                  className={clsx('qbl-chip', sort === key && 'qbl-on')}
                >
                  {label}
                </button>
              ))}
            </div>

            {library.length === 0 ? (
              <div className='qbl-box flex flex-col items-start gap-3 p-6'>
                <div className='qbl-head text-3xl'>{_('Your library is empty')}</div>
                <p className='text-neutral-content m-0 text-sm leading-relaxed'>
                  {_(
                    'Add a book from your computer or drop it on this window. It stays in this browser.',
                  )}
                </p>
                <button type='button' className='qbl-btn qbl-primary' onClick={onImport}>
                  <Ico>[+]</Ico> {_('Add books')}
                </button>
              </div>
            ) : (
              <div className='flex flex-wrap items-start gap-5'>
                <div ref={tableRef} className='qbl-box min-w-0 flex-[999_1_560px] overflow-x-auto'>
                  <table className='qbl-table'>
                    <thead>
                      <tr>
                        <th scope='col' className='text-neutral-content w-8 font-normal'>
                          #
                        </th>
                        <th scope='col'>{_('Title')}</th>
                        <th scope='col' className='hidden sm:table-cell'>
                          {_('Author')}
                        </th>
                        <th scope='col' className='hidden md:table-cell'>
                          {_('Format')}
                        </th>
                        <th scope='col' className='hidden md:table-cell'>
                          {_('Status')}
                        </th>
                        <th scope='col' className='w-32'>
                          {_('Progress')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((book, index) => {
                        const pct = progressOf(book);
                        const isSelected = selected?.hash === book.hash;
                        return (
                          <tr key={book.hash} className={clsx(isSelected && 'qbl-on')}>
                            <td className='qbl-num opacity-80'>{index + 1}</td>
                            <th scope='row'>
                              <button
                                type='button'
                                className='qbl-link'
                                aria-pressed={isSelected}
                                onClick={() => setSelectedHash(book.hash)}
                                onDoubleClick={() => onOpenBook(book)}
                              >
                                {book.title}
                              </button>
                            </th>
                            <td className='hidden sm:table-cell'>{book.author}</td>
                            <td className='hidden md:table-cell'>{book.format}</td>
                            <td className='hidden md:table-cell'>
                              <span className='qbl-badge'>{statusLabel(statusOf(book))}</span>
                            </td>
                            <td>
                              <div className='flex items-center gap-2'>
                                <div className='qbl-bar'>
                                  <div style={{ width: `${pct}%` }} />
                                </div>
                                <span className='qbl-num min-w-9 text-end text-xs'>{pct}%</span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {rows.length === 0 && (
                    <div className='text-neutral-content p-6'>
                      {_('Nothing matches «{{query}}».', { query })}
                    </div>
                  )}
                </div>

                {selected && (
                  <aside
                    aria-label={_('Book details')}
                    className='qbl-box flex w-full flex-[1_1_320px] flex-col gap-3.5 p-4 md:max-w-[420px]'
                  >
                    <div className='qbl-cover'>
                      <div className='text-neutral-content text-[11px] tracking-[3px]'>
                        QUÉ BUEN LIBRO
                      </div>
                      <div className='qbl-head break-words text-4xl leading-none'>
                        {selected.title}
                      </div>
                      <div className='text-sm'>{selected.author}</div>
                    </div>
                    <dl className='m-0 grid grid-cols-[96px_1fr] gap-x-2.5 gap-y-1.5 text-sm'>
                      <dt className='text-neutral-content'>{_('Status')}</dt>
                      <dd className='m-0'>
                        {statusLabel(statusOf(selected))} ·{' '}
                        <span className='qbl-num'>{progressOf(selected)}%</span>
                      </dd>
                      <dt className='text-neutral-content'>{_('Format')}</dt>
                      <dd className='m-0'>{selected.format}</dd>
                      <dt className='text-neutral-content'>{_('Added')}</dt>
                      <dd className='m-0'>{formatDate(selected.createdAt)}</dd>
                      <dt className='text-neutral-content'>{_('Last read')}</dt>
                      <dd className='m-0'>
                        {statusOf(selected) === 'unread' ? '—' : formatDate(selected.updatedAt)}
                      </dd>
                    </dl>
                    <div className='flex flex-col gap-2'>
                      <button
                        type='button'
                        className='qbl-btn qbl-primary'
                        onClick={() => readAs(selected, false)}
                      >
                        <Ico>[►]</Ico> {_('Read in pages')}
                      </button>
                      <button
                        type='button'
                        className='qbl-btn'
                        onClick={() => readAs(selected, true)}
                      >
                        <Ico>[≋]</Ico> {_('Read in continuous scroll')}
                      </button>
                      <div className='flex gap-2'>
                        <button
                          type='button'
                          className='qbl-btn flex-1'
                          onClick={() => downloadBook(selected)}
                        >
                          <Ico>[↓]</Ico> {_('Download')}
                        </button>
                        <button
                          type='button'
                          className='qbl-btn flex-1'
                          onClick={() => setSendFor(selected)}
                        >
                          <Ico>[↑]</Ico> {_('Send to Kindle')}
                        </button>
                      </div>
                      <button
                        type='button'
                        className='qbl-btn qbl-quiet'
                        onClick={() => onShowDetails(selected)}
                      >
                        <Ico>[i]</Ico> {_('Details')}
                      </button>
                    </div>
                  </aside>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'saved' && (
          <div className='flex flex-wrap items-start gap-5'>
            <section
              aria-label={_('Keep reading')}
              className='qbl-box flex flex-[1_1_300px] flex-col gap-2.5 p-4'
            >
              <h2 className='qbl-head m-0 text-3xl font-normal'>{_('KEEP READING')}</h2>
              {library.filter((book) => statusOf(book) === 'reading').length === 0 && (
                <p className='text-neutral-content m-0 text-sm'>
                  {_('The books you start show up here.')}
                </p>
              )}
              {library
                .filter((book) => statusOf(book) === 'reading')
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .slice(0, 6)
                .map((book) => (
                  <div
                    key={book.hash}
                    className='border-base-300 flex flex-col gap-2 border p-3 text-sm'
                  >
                    <div className='font-semibold'>{book.title}</div>
                    <div className='text-neutral-content text-xs'>{book.author}</div>
                    <div className='qbl-bar'>
                      <div style={{ width: `${progressOf(book)}%` }} />
                    </div>
                    <button
                      type='button'
                      className='qbl-btn qbl-primary self-start'
                      onClick={() => onOpenBook(book)}
                    >
                      <Ico>[►]</Ico> {_('Continue · {{pct}}%', { pct: progressOf(book) })}
                    </button>
                  </div>
                ))}
            </section>
            <section
              aria-label={_('Saved passages')}
              className='qbl-box flex flex-[2_1_420px] flex-col gap-2.5 p-4'
            >
              <h2 className='qbl-head m-0 text-3xl font-normal'>
                {_('SAVED PASSAGES')}
                {saved ? ` · ${saved.length}` : ''}
              </h2>
              {saved === null && <p className='text-neutral-content m-0 text-sm'>…</p>}
              {saved?.length === 0 && (
                <p className='text-neutral-content m-0 text-sm'>
                  {_('Highlight a passage while you read and it is kept here.')}
                </p>
              )}
              {saved?.map(({ book, note }) => (
                <button
                  key={`${book.hash}-${note.id}`}
                  type='button'
                  className='qbl-passage'
                  onClick={() => onOpenBook(book, note.cfi)}
                >
                  <span className='qbl-quote'>«{note.text}»</span>
                  <span className='text-neutral-content mt-1.5 block text-xs'>
                    {book.title}
                    {note.note ? ` · ${note.note}` : ''}
                  </span>
                </button>
              ))}
            </section>
          </div>
        )}
      </main>

      {sendFor && (
        <SendDialog
          book={sendFor}
          onDownload={async () => {
            if (await downloadBook(sendFor)) setSendFor(null);
          }}
          onKindle={() => sendToKindle(sendFor)}
          onClose={() => setSendFor(null)}
        />
      )}

      <footer className='qbl-statusbar'>
        <span>
          <span className='text-neutral-content'>{_('BOOKS')}</span>{' '}
          <span className='qbl-num'>{library.length}</span>
        </span>
        <span className='min-w-0 truncate'>
          <span className='text-neutral-content'>{_('READING')}</span> {lastRead?.title ?? '—'}
        </span>
        <span className='ms-auto flex items-center gap-2'>
          <span className='text-neutral-content'>{_('SKIN')}</span>
          {qblThemes.map((theme) => (
            <button
              key={theme.name}
              type='button'
              title={_(theme.label)}
              aria-label={_(theme.label)}
              aria-pressed={currentSkin === theme.name}
              onClick={() => pickSkin(theme.name)}
              className={clsx('qbl-swatch', currentSkin === theme.name && 'qbl-on')}
              style={{
                backgroundColor: theme.colors.dark['base-100'],
                color: theme.colors.dark['base-content'],
              }}
            >
              <span style={{ backgroundColor: theme.colors.dark['base-content'] }} />
            </button>
          ))}
          <button type='button' className='qbl-chip' onClick={onClassicView}>
            {_('Classic view')}
          </button>
          {QBL_PHOSPHOR_THEMES.includes(currentSkin) && (
            <button
              type='button'
              aria-pressed={crtEffects}
              className={clsx('qbl-chip', crtEffects && 'qbl-on')}
              onClick={() => {
                setQblCrtEffects(!crtEffects);
                setCrtEffects(!crtEffects);
              }}
            >
              {_('CRT')}
            </button>
          )}
        </span>
      </footer>
    </div>
  );
};

export default QblConsole;
