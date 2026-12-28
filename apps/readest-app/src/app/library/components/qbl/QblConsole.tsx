'use client';

import { qblStatsOff, qblTrack, setQblStatsOff } from '@/services/qblAnalytics';
import clsx from 'clsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { useThemeStore } from '@/store/themeStore';
import { saveSysSettings } from '@/helpers/settings';
import { QBL_PHOSPHOR_THEMES, qblThemes } from '@/styles/themes';
import {
  QBL_APP_NAME,
  QBL_SEND_TO_KINDLE_URL,
  QBL_SOURCE_URL,
  QBL_UPSTREAM_NAME,
  QBL_UPSTREAM_URL,
  qblAppUrl,
} from '@/services/qbl';
import QblLogo from './QblLogo';
import { getQblCrtEffects, setQblCrtEffects } from '@/utils/qblCrt';
import { eventDispatcher } from '@/utils/event';
import { Book, BookNote } from '@/types/book';
import type { AppService } from '@/types/system';
import {
  QblMailStatus,
  QblReader,
  QblSendResult,
  getQblMailStatus,
  getReaderAddresses,
  readerAddressFits,
  saveReaderAddress,
  sendBookByMail,
} from '@/services/qblSend';
import { withBasePath } from '@/utils/basePath';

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
  /** Adds a file to the library, as a drop or the file picker would. */
  onImportFile?: (file: File) => Promise<boolean>;
  /** The hash of a PDF to open as text, as the reader asks with ?texto=. */
  textFor?: string | null;
  /** Removes books from this browser, with their progress and notes. */
  onDeleteBooks?: (books: Book[]) => Promise<void>;
  onShowAbout?: () => void;
  /** QBL-OS accounts; leave out while the app has none. */
  account?: QblAccount;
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

const READERS: { key: QblReader; label: string }[] = [
  { key: 'kindle', label: 'Kindle' },
  { key: 'pocketbook', label: 'PocketBook' },
  { key: 'kobo', label: 'Kobo' },
  { key: 'other', label: '' },
];
const LAST_READER_KEY = 'qblLastReader';

export interface QblAccount {
  email: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
}

interface SendDialogProps {
  book: Book;
  appService: Pick<AppService, 'openBookFile'> | null;
  onDownload: () => void;
  onClose: () => void;
  // QBL-OS accounts: false when the reader still has to sign in to send.
  canSend?: () => boolean;
}

const SendDialog: React.FC<SendDialogProps> = ({
  book,
  appService,
  onDownload,
  onClose,
  canSend,
}) => {
  const _ = useTranslation();
  const [reader, setReader] = useState<QblReader>(
    () => (localStorage.getItem(LAST_READER_KEY) as QblReader | null) ?? 'kindle',
  );
  const [mail, setMail] = useState<QblMailStatus | null>(null);
  const [address, setAddress] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<QblSendResult | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    void getQblMailStatus().then((status) => !cancelled && setMail(status));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(LAST_READER_KEY, reader);
    setAddress(getReaderAddresses()[reader] ?? '');
    setResult(null);
  }, [reader]);

  const byMail = reader === 'kindle' || reader === 'pocketbook';
  const canMail = byMail && !!mail?.enabled;
  const addressOk = readerAddressFits(reader, address);
  const from = mail?.from ?? '';

  const send = async () => {
    if (!appService || !addressOk) return;
    if (canSend && !canSend()) return;
    setSending(true);
    setResult(null);
    saveReaderAddress(reader, address);
    const result = await sendBookByMail(appService, book, address).catch(() => 'failed' as const);
    qblTrack('book_sent', { reader, format: book.format, result });
    setResult(result);
    setSending(false);
  };

  const openKindlePage = () => {
    window.open(QBL_SEND_TO_KINDLE_URL, '_blank', 'noopener,noreferrer');
    onDownload();
  };

  const resultText: Record<QblSendResult, string> = {
    sent: _('Sent. It shows up on your reader in a few minutes.'),
    'too-large': _('This book is over 4 MB, too big to send by mail. Download it instead.'),
    format: _('This format cannot be sent by mail. Download it instead.'),
    recipient: _('That address is not a Kindle or PocketBook address.'),
    'too-many': _('Too many sends in a short time. Try again in an hour.'),
    'not-configured': _('Sending by mail is not set up yet. Download the book instead.'),
    failed: _('The book could not be sent. Try again, or download it.'),
  };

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

        <div role='radiogroup' aria-label={_('Your reader')} className='flex flex-wrap gap-2'>
          {READERS.map(({ key, label }) => (
            <button
              key={key}
              type='button'
              role='radio'
              aria-checked={reader === key}
              className={clsx('qbl-chip', reader === key && 'qbl-on')}
              onClick={() => setReader(key)}
            >
              {label || _('Other or phone')}
            </button>
          ))}
        </div>

        {canMail && (
          <>
            <label className='flex flex-col gap-1 text-sm'>
              <span className='font-semibold'>
                {reader === 'kindle' ? _('Your Kindle address') : _('Your PocketBook address')}
              </span>
              <input
                type='email'
                className='qbl-search'
                autoComplete='off'
                placeholder={reader === 'kindle' ? 'nombre@kindle.com' : 'nombre@pbsync.com'}
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              />
            </label>
            <p className='text-neutral-content m-0 text-xs'>
              {reader === 'kindle'
                ? _(
                    'First, add {{from}} to your approved senders on Amazon: Content and Devices, Preferences, Personal Document Settings.',
                    { from },
                  )
                : _('The first time, PocketBook may ask you to approve {{from}} as a sender.', {
                    from,
                  })}
            </p>
            <button
              type='button'
              className='qbl-btn qbl-primary'
              disabled={!addressOk || sending}
              onClick={send}
            >
              <Ico>[↑]</Ico>{' '}
              {sending
                ? _('Sending…')
                : reader === 'kindle'
                  ? _('Send to my Kindle')
                  : _('Send to my PocketBook')}
            </button>
            {result && (
              <p role='status' className='m-0 text-sm font-semibold'>
                {resultText[result]}
              </p>
            )}
            <p className='text-neutral-content m-0 text-xs'>
              {_('Your address is kept only in this browser.')}
            </p>
          </>
        )}

        {reader === 'kindle' && mail && !mail.enabled && (
          <>
            <p className='m-0 text-sm'>
              {_(
                "Download the book and drop it on Amazon's Send to Kindle page, which opens beside it.",
              )}
            </p>
            <button type='button' className='qbl-btn qbl-primary' onClick={openKindlePage}>
              <Ico>[↑]</Ico> {_('Download and open Send to Kindle')}
            </button>
          </>
        )}
        {reader === 'pocketbook' && mail && !mail.enabled && (
          <p className='m-0 text-sm'>
            {_('Download the book and mail it from your own mail to your @pbsync.com address.')}
          </p>
        )}
        {reader === 'kobo' && (
          <p className='m-0 text-sm'>
            {_(
              'Kobo does not take books by mail. Download the EPUB and copy it to the Kobo with a USB cable, or put it in your Dropbox or Google Drive and open it from the Kobo, on models that have them.',
            )}
          </p>
        )}
        {reader === 'other' && (
          <p className='m-0 text-sm'>
            {_('Boox, Apple Books, phones and most readers open the downloaded EPUB.')}
          </p>
        )}

        <button
          type='button'
          className={clsx(
            'qbl-btn',
            (!byMail || (mail && !mail.enabled && reader !== 'kindle')) && 'qbl-primary',
          )}
          onClick={onDownload}
        >
          <Ico>[↓]</Ico> {_('Download to this computer')}
        </button>
        <button type='button' className='qbl-chip self-end' onClick={onClose}>
          {_('Close')}
        </button>
      </div>
    </div>
  );
};

interface DeleteDialogProps {
  books: Book[];
  onConfirm: () => void;
  onClose: () => void;
}

const DeleteDialog: React.FC<DeleteDialogProps> = ({ books, onConfirm, onClose }) => {
  const _ = useTranslation();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const title =
    books.length === 1
      ? _('Delete «{{title}}»?', { title: books[0]!.title })
      : _('Delete {{count}} books?', { count: books.length });
  return (
    <div className='qbl-dialog-backdrop' onClick={onClose} role='presentation'>
      <div
        role='alertdialog'
        aria-modal='true'
        aria-label={title}
        className='qbl-box qbl-dialog'
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className='qbl-head m-0 text-2xl font-normal'>{title}</h2>
        <p className='m-0 text-sm'>
          {_(
            'They leave this browser with their reading progress and notes. This cannot be undone; the original files on your computer stay as they are.',
          )}
        </p>
        <div className='flex justify-end gap-2'>
          <button type='button' className='qbl-btn' onClick={onClose}>
            {_('Cancel')}
          </button>
          <button type='button' className='qbl-btn qbl-danger' onClick={onConfirm}>
            <Ico>[×]</Ico> {_('Delete')}
          </button>
        </div>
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
  onImportFile,
  textFor,
  onDeleteBooks,
  onShowAbout,
  account,
}) => {
  const _ = useTranslation();
  const { envConfig, appService } = useEnv();
  const [textBusy, setTextBusy] = useState<string | null>(null);
  const [openWhenAdded, setOpenWhenAdded] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [toDelete, setToDelete] = useState<Book[] | null>(null);
  const { settings } = useSettingsStore();
  const { getScopedTheme, setScopedThemeColor } = useThemeStore();
  const [tab, setTab] = useState<Tab>('books');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('recent');
  const [query, setQuery] = useState('');
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [statsOff, setStatsOff] = useState(() => qblStatsOff());
  const [crtEffects, setCrtEffects] = useState(getQblCrtEffects);
  const [saved, setSaved] = useState<SavedPassage[] | null>(null);
  const [sendFor, setSendFor] = useState<Book | null>(null);
  const sortRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);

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
    qblTrack('skin_changed', { skin: name });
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
    qblTrack('book_downloaded', { format: book.format, ok: !!ok });
    eventDispatcher.dispatch('toast', {
      type: ok ? 'info' : 'error',
      message: ok ? _('The book is in your downloads.') : _('The book file could not be saved.'),
    });
    return !!ok;
  };

  const textTitle = (book: Book) => `${book.title} ${_('(EPUB)')}`;

  // A PDF turned into an EPUB: its text, without the page layout, as a book
  // of its own in the library, where the font size and the skin apply and
  // from where it can be read, downloaded or sent.
  const readAsText = async (book: Book) => {
    if (!appService || !onImportFile || textBusy) return;
    const existing = library.find((other) => other.title === textTitle(book));
    if (existing) return setSelectedHash(existing.hash);
    setTextBusy(book.hash);
    eventDispatcher.dispatch('toast', {
      type: 'info',
      message: _('Taking the text out of the PDF…'),
    });
    try {
      const { pdfToTextEpub } = await import('@/services/qblPdfText');
      const file = await pdfToTextEpub(appService, book, {
        suffix: _('(EPUB)'),
        part: (from, to) => _('Pages {{from}}–{{to}}', { from, to }),
      });
      setOpenWhenAdded(textTitle(book));
      await onImportFile(file);
      qblTrack('pdf_converted', { ok: true });
    } catch (error) {
      qblTrack('pdf_converted', {
        ok: false,
        reason: (error as { code?: string }).code ?? 'error',
        // Only the kind of error (TypeError, InvalidPDFException…), to tell
        // apart where it fails; never the file or its text.
        error: (error as { name?: string }).name ?? 'unknown',
      });
      eventDispatcher.dispatch('toast', {
        type: 'error',
        message:
          (error as { code?: string }).code === 'no-text'
            ? _('This PDF has no text to take out: its pages are images, as in a scan.')
            : _('The text could not be taken out of this PDF.'),
      });
    } finally {
      setTextBusy(null);
    }
  };

  useEffect(() => {
    if (!openWhenAdded) return;
    const added = library.find((book) => book.title === openWhenAdded);
    if (!added) return;
    setOpenWhenAdded(null);
    setSelectedHash(added.hash);
    eventDispatcher.dispatch('toast', {
      type: 'info',
      message: _('The EPUB is in your library: read it, download it or send it.'),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, openWhenAdded]);

  useEffect(() => {
    if (!textFor) return;
    const pdf = library.find((book) => book.hash === textFor && book.format === 'PDF');
    if (pdf) void readAsText(pdf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textFor, library.length]);

  const openReaderTab = () => {
    if (lastRead) onOpenBook(lastRead);
    else
      eventDispatcher.dispatch('toast', {
        type: 'info',
        message: _('Pick a book in the library to start reading.'),
      });
  };

  // Reading needs no account; sending to a reader and sharing ask for one.
  const signedIn = () => {
    if (!account || account.email) return true;
    eventDispatcher.dispatch('toast', {
      type: 'info',
      message: _('Create your free account to send and share books.'),
    });
    qblTrack('account_signin_asked');
    account.onSignIn();
    return false;
  };

  // Sharing a book shares QBL-OS: the link to the app, with the book named.
  const shareBook = async (book: Book) => {
    if (!signedIn()) return;
    const url = qblAppUrl();
    const text = _('I am reading “{{title}}” in QBL-OS, the free library of Qué buen libro.', {
      title: book.title,
    });
    try {
      if (navigator.share) {
        await navigator.share({ title: QBL_APP_NAME, text, url });
        qblTrack('book_shared', { how: 'share' });
        return;
      }
      await navigator.clipboard.writeText(`${text} ${url}`);
      qblTrack('book_shared', { how: 'copy' });
      eventDispatcher.dispatch('toast', {
        type: 'info',
        message: _('The QBL-OS link is copied: paste it wherever you like.'),
      });
    } catch {
      // Closing the share sheet is not an error.
    }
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
      note: _('to your computer, Kindle or other reader'),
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
        <h1 className='m-0 leading-none'>
          <QblLogo title={QBL_APP_NAME} className='h-11 w-auto sm:h-12' />
        </h1>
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
        {account && (
          <div className='flex items-center gap-2 text-sm'>
            {account.email ? (
              <>
                <span className='text-neutral-content max-w-[14rem] truncate'>{account.email}</span>
                <button type='button' className='qbl-chip' onClick={account.onSignOut}>
                  {_('Sign out')}
                </button>
              </>
            ) : (
              <button type='button' className='qbl-chip qbl-on' onClick={account.onSignIn}>
                {_('Free account')}
              </button>
            )}
          </div>
        )}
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
              {onDeleteBooks && library.length > 0 && (
                <button
                  type='button'
                  aria-pressed={picking}
                  onClick={() => {
                    setPicking(!picking);
                    setPicked(new Set());
                  }}
                  className={clsx('qbl-chip', picking && 'qbl-on')}
                >
                  {picking ? _('Done choosing') : _('Choose several')}
                </button>
              )}
            </div>
            {picking && (
              <div className='qbl-pickbar' role='region' aria-label={_('Chosen books')}>
                <span className='qbl-num'>{_('{{count}} chosen', { count: picked.size })}</span>
                <button
                  type='button'
                  className='qbl-chip'
                  onClick={() =>
                    setPicked(
                      picked.size === rows.length ? new Set() : new Set(rows.map((b) => b.hash)),
                    )
                  }
                >
                  {picked.size === rows.length ? _('Choose none') : _('Choose all')}
                </button>
                <button
                  type='button'
                  className='qbl-btn'
                  disabled={picked.size === 0}
                  onClick={async () => {
                    for (const book of library.filter((b) => picked.has(b.hash))) {
                      await downloadBook(book);
                    }
                  }}
                >
                  <Ico>[↓]</Ico> {_('Download')}
                </button>
                <button
                  type='button'
                  className='qbl-btn qbl-danger'
                  disabled={picked.size === 0}
                  onClick={() => setToDelete(library.filter((b) => picked.has(b.hash)))}
                >
                  <Ico>[×]</Ico> {_('Delete')}
                </button>
              </div>
            )}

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
                        {picking && (
                          <th scope='col' className='w-8'>
                            <span className='sr-only'>{_('Choose')}</span>
                          </th>
                        )}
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
                            {picking && (
                              <td>
                                <input
                                  type='checkbox'
                                  className='qbl-check'
                                  aria-label={_('Choose {{title}}', { title: book.title })}
                                  checked={picked.has(book.hash)}
                                  onChange={() => {
                                    const next = new Set(picked);
                                    if (next.has(book.hash)) next.delete(book.hash);
                                    else next.add(book.hash);
                                    setPicked(next);
                                  }}
                                />
                              </td>
                            )}
                            <td className='qbl-num opacity-80'>{index + 1}</td>
                            <th scope='row'>
                              <button
                                type='button'
                                className='qbl-link'
                                aria-pressed={isSelected}
                                onClick={() => {
                                  setSelectedHash(book.hash);
                                  // On a phone the book's panel sits above the list.
                                  if (window.innerWidth < 768) {
                                    asideRef.current?.scrollIntoView({
                                      behavior: 'smooth',
                                      block: 'start',
                                    });
                                  }
                                }}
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
                    ref={asideRef}
                    aria-label={_('Book details')}
                    className='qbl-box order-first flex w-full flex-[1_1_320px] flex-col gap-3.5 p-4 md:order-none md:max-w-[420px]'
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
                      {selected.format === 'PDF' && onImportFile && (
                        <>
                          <button
                            type='button'
                            className='qbl-btn'
                            disabled={!!textBusy}
                            onClick={() => readAsText(selected)}
                          >
                            <Ico>[Aa]</Ico>{' '}
                            {textBusy === selected.hash
                              ? _('Converting to EPUB…')
                              : _('Convert to EPUB')}
                          </button>
                          <p className='text-neutral-content m-0 text-xs'>
                            {_(
                              'Makes an EPUB with the text of the PDF: the letters fit the screen, and you choose their size and the skin. Images and the page layout are left out.',
                            )}
                          </p>
                        </>
                      )}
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
                          <Ico>[↑]</Ico> {_('Send to a reader')}
                        </button>
                      </div>
                      <button
                        type='button'
                        className='qbl-btn qbl-quiet'
                        onClick={() => shareBook(selected)}
                      >
                        <Ico>[↗]</Ico> {_('Share')}
                      </button>
                      <button
                        type='button'
                        className='qbl-btn qbl-quiet'
                        onClick={() => onShowDetails(selected)}
                      >
                        <Ico>[i]</Ico> {_('Details')}
                      </button>
                      {onDeleteBooks && (
                        <button
                          type='button'
                          className='qbl-btn qbl-quiet qbl-danger-text'
                          onClick={() => setToDelete([selected])}
                        >
                          <Ico>[×]</Ico> {_('Delete this book')}
                        </button>
                      )}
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

      {toDelete && onDeleteBooks && (
        <DeleteDialog
          books={toDelete}
          onConfirm={async () => {
            const books = toDelete;
            setToDelete(null);
            await onDeleteBooks(books);
            setPicked(new Set());
            setPicking(false);
          }}
          onClose={() => setToDelete(null)}
        />
      )}

      {sendFor && (
        <SendDialog
          book={sendFor}
          appService={appService}
          onDownload={async () => {
            if (await downloadBook(sendFor)) setSendFor(null);
          }}
          onClose={() => setSendFor(null)}
          canSend={signedIn}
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

      {/* About and credits. Readest's license (AGPL-3.0) asks for its notice
          and for the source of this version to stay one click away. */}
      <section className='qbl-credits' aria-label={_('About and credits')}>
        <p>
          {_('{{app}} is free software based on {{upstream}}.', {
            app: QBL_APP_NAME,
            upstream: QBL_UPSTREAM_NAME,
          })}{' '}
          <a href={QBL_UPSTREAM_URL} target='_blank' rel='noopener noreferrer'>
            {QBL_UPSTREAM_NAME}
          </a>{' '}
          © Bilingify LLC.{' '}
          <a
            href='https://www.gnu.org/licenses/agpl-3.0.html'
            target='_blank'
            rel='noopener noreferrer'
          >
            {_('License AGPL-3.0')}
          </a>
          {' · '}
          <a href={QBL_SOURCE_URL} target='_blank' rel='noopener noreferrer'>
            {_('Source code')}
          </a>
          {' · '}
          <button type='button' onClick={onShowAbout}>
            {_('About')}
          </button>
          {' · '}
          <a href={withBasePath('/privacidad')}>{_('Privacy')}</a>
          {' · '}
          <button
            type='button'
            aria-pressed={!statsOff}
            onClick={() => {
              setQblStatsOff(!statsOff);
              setStatsOff(!statsOff);
            }}
          >
            {statsOff ? _('Anonymous statistics: off') : _('Anonymous statistics: on')}
          </button>
        </p>
      </section>
    </div>
  );
};

export default QblConsole;
