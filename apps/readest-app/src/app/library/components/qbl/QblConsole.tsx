'use client';

import { qblStatsOff, qblTrack, setQblStatsOff } from '@/services/qblAnalytics';
import clsx from 'clsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { useThemeStore } from '@/store/themeStore';
import type { ThemeMode } from '@/styles/themes';
import { saveSysSettings } from '@/helpers/settings';
import {
  QBL_APP_NAME,
  QBL_SEND_TO_KINDLE_URL,
  QBL_SOURCE_URL,
  QBL_UPSTREAM_NAME,
  QBL_UPSTREAM_URL,
  qblAppUrl,
  QBL_PRIVACY_URL,
  QBL_TERMS_URL,
} from '@/services/qbl';
import { getQblWarmth, setQblWarmth } from '@/utils/qblWarmth';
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
import BookCover from '@/components/BookCover';
import QblDrive, { QblDriveNotice } from './QblDrive';
import i18n from 'i18next';
import { useLibraryStore } from '@/store/libraryStore';
import { hasValidWebDriveToken } from '@/services/sync/providers/gdrive/auth/webTokenStore';
import { QBL_CATALOG_PARAM, catalogBookUrl, fetchCatalogBook } from '@/services/qblCatalog';

/**
 * QBL-OS library: a simple page over Readest's own library (the same books,
 * progress and notes). It hands every real job back to the library page:
 * importing, opening the reader, the book details dialog and the settings
 * dialog. Day and night come from the theme's light and dark palettes.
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
  /** A book of the Qué buen libro site to add, as the site asks with ?agregar=. */
  addFrom?: string | null;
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

// A book's cover, or Readest's title panel where it has none.
const Cover: React.FC<{ book: Book; small?: boolean }> = ({ book, small }) => (
  <BookCover book={book} mode='grid' coverFit='crop' isPreview={small} />
);

type LibraryView = 'shelf' | 'list';
const LIBRARY_VIEW_KEY = 'qblLibraryView';

// With this few books, a search and filters only take room from the books.
const TOOLS_FROM = 4;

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
        <h2 className='m-0 text-xl font-bold'>{_('Download or send')}</h2>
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
              {_('Download and open Send to Kindle')}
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
          {_('Download to this computer')}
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
        <h2 className='m-0 text-xl font-bold'>{title}</h2>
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
            {_('Delete')}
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
  addFrom,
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
  const { getScopedTheme, setScopedThemeMode } = useThemeStore();
  const [tab, setTab] = useState<Tab>('books');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('recent');
  const [query, setQuery] = useState('');
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [bookSheetOpen, setBookSheetOpen] = useState(false);
  const [view, setView] = useState<LibraryView>(() =>
    typeof window !== 'undefined' && localStorage.getItem(LIBRARY_VIEW_KEY) === 'list'
      ? 'list'
      : 'shelf',
  );
  const [accountOpen, setAccountOpen] = useState(false);
  const [statsOff, setStatsOff] = useState(() => qblStatsOff());
  const [warmth, setWarmth] = useState(getQblWarmth);
  const [saved, setSaved] = useState<SavedPassage[] | null>(null);
  const [sendFor, setSendFor] = useState<Book | null>(null);
  const asideRef = useRef<HTMLElement>(null);

  const library = useMemo(() => books.filter((book) => !book.deletedAt), [books]);
  const counts = useMemo(() => {
    const result = { all: library.length, reading: 0, unread: 0, finished: 0 };
    for (const book of library) result[statusOf(book)]++;
    return result;
  }, [library]);
  const showTools = library.length >= TOOLS_FROM;

  const rows = useMemo(() => {
    const q = showTools ? query.trim().toLowerCase() : '';
    const list = library.filter(
      (book) =>
        (!showTools || filter === 'all' || statusOf(book) === filter) &&
        (!q || `${book.title} ${book.author}`.toLowerCase().includes(q)),
    );
    if (sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === 'author') list.sort((a, b) => a.author.localeCompare(b.author));
    else list.sort((a, b) => b.updatedAt - a.updatedAt);
    return list;
  }, [library, filter, sort, query, showTools]);

  const selected =
    library.find((book) => book.hash === selectedHash) ?? rows[0] ?? library[0] ?? null;
  const lastRead = useMemo(
    () =>
      library
        .filter((book) => statusOf(book) === 'reading')
        .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null,
    [library],
  );

  // Escape closes whichever sheet is open.
  useEffect(() => {
    if (!bookSheetOpen && !accountOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setBookSheetOpen(false);
      setAccountOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bookSheetOpen, accountOpen]);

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

  // Day, night or the device's own setting, for the screens and for reading.
  const screensMode = getScopedTheme('library').themeMode;
  const readingMode = getScopedTheme('reader').themeMode;
  const modes: { key: ThemeMode; label: string }[] = [
    { key: 'light', label: _('Day') },
    { key: 'dark', label: _('Night') },
    { key: 'auto', label: _('Automatic') },
  ];
  const pickMode = (scope: 'library' | 'reader', mode: ThemeMode) => {
    qblTrack('look_changed', { scope, mode });
    setScopedThemeMode(scope, mode);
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
  // of its own in the library, where the font size and the look apply and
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

  // A book from the Qué buen libro site: fetched and added like a dropped
  // file, so with Drive on it also goes to the reader's Drive. The address
  // leaves the bar first, so a reload does not add it again.
  const libraryLoaded = useLibraryStore((s) => s.libraryLoaded);
  const addStarted = useRef(false);
  useEffect(() => {
    if (!addFrom || !onImportFile || !libraryLoaded || addStarted.current) return;
    addStarted.current = true;
    const here = new URL(window.location.href);
    here.searchParams.delete(QBL_CATALOG_PARAM);
    window.history.replaceState(window.history.state, '', here);
    const url = catalogBookUrl(addFrom, window.location.origin);
    void (async () => {
      // A link from the site opens a fresh tab: wait for the Spanish texts, or
      // the first toast comes out in English.
      for (let waited = 0; waited < 4000; waited += 100) {
        // Every language in the chain (es-CL, es, en), not just the first:
        // a regional code gets an empty bundle of its own at once.
        const languages = i18n.isInitialized ? (i18n.languages ?? []) : [];
        if (languages.length && languages.every((l) => i18n.hasResourceBundle(l, 'translation')))
          break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (!url) {
        qblTrack('catalog_book_added', { ok: false, reason: 'link' });
        eventDispatcher.dispatch('toast', {
          type: 'error',
          message: _('This link is not a book from Qué buen libro.'),
        });
        return;
      }
      eventDispatcher.dispatch('toast', { type: 'info', message: _('Adding the book…') });
      try {
        const added = await onImportFile(await fetchCatalogBook(url));
        qblTrack('catalog_book_added', { ok: added });
        if (!added) return;
        const drive = settings?.googleDrive?.enabled;
        eventDispatcher.dispatch('toast', {
          type: 'info',
          message: !drive
            ? _('The book is in your library, in this browser.')
            : hasValidWebDriveToken()
              ? _('The book is in your library and is going to your Drive.')
              : _('The book is in your library. Reconnect Drive to keep it there too.'),
        });
      } catch {
        qblTrack('catalog_book_added', { ok: false, reason: 'download' });
        eventDispatcher.dispatch('toast', {
          type: 'error',
          message: _('The book could not be downloaded. Try again in a moment.'),
        });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addFrom, libraryLoaded]);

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

  const statusText = (book: Book) => {
    const status = statusOf(book);
    if (status === 'finished') return _('finished');
    if (status === 'unread') return _('not started');
    return `${progressOf(book)}%`;
  };

  const pickView = (next: LibraryView) => {
    localStorage.setItem(LIBRARY_VIEW_KEY, next);
    setView(next);
  };

  const togglePicked = (book: Book) => {
    const next = new Set(picked);
    if (next.has(book.hash)) next.delete(book.hash);
    else next.add(book.hash);
    setPicked(next);
  };

  const pickBook = (book: Book) => {
    setSelectedHash(book.hash);
    setBookSheetOpen(true);
  };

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

  const initial = (account?.email ?? '?').trim().charAt(0).toUpperCase();
  const addButton = (className?: string) => (
    <button type='button' className={clsx('qbl-btn qbl-warm', className)} onClick={onImport}>
      + {_('Add book')}
    </button>
  );

  return (
    <div className='qbl-console flex min-h-0 grow flex-col overflow-y-auto'>
      <header className='qbl-top'>
        <img
          src={withBasePath('/qbl-icon.svg')}
          alt={QBL_APP_NAME}
          className='qbl-top-icon'
          width={44}
          height={44}
        />
        <nav aria-label={_('Sections')} className='qbl-tabs'>
          <button
            type='button'
            aria-current={tab === 'books' ? 'page' : undefined}
            className={clsx('qbl-tab', tab === 'books' && 'qbl-on')}
            onClick={() => setTab('books')}
          >
            {_('Library')}
          </button>
          <button
            type='button'
            aria-current={tab === 'saved' ? 'page' : undefined}
            className={clsx('qbl-tab', tab === 'saved' && 'qbl-on')}
            onClick={() => setTab('saved')}
          >
            {_('Saved')}
          </button>
        </nav>
        {library.length > 0 && addButton('qbl-desktop-only min-h-[42px]')}
        {account?.email ? (
          <>
            <button
              type='button'
              className='qbl-avatar qbl-mobile-only'
              aria-label={_('Your account: {{email}}', { email: account.email })}
              aria-expanded={accountOpen}
              onClick={() => setAccountOpen(!accountOpen)}
            >
              {initial}
            </button>
            <button
              type='button'
              className='qbl-account-btn qbl-desktop-only'
              aria-label={_('Your account: {{email}}', { email: account.email })}
              aria-expanded={accountOpen}
              onClick={() => setAccountOpen(!accountOpen)}
            >
              <span className='qbl-avatar' aria-hidden='true'>
                {initial}
              </span>
              {_('Your account')} ▾
            </button>
          </>
        ) : (
          <button
            type='button'
            className='qbl-avatar'
            aria-label={_('Menu')}
            aria-expanded={accountOpen}
            onClick={() => setAccountOpen(!accountOpen)}
          >
            <svg
              aria-hidden='true'
              width='20'
              height='20'
              viewBox='0 0 24 24'
              fill='none'
              stroke='currentColor'
              strokeWidth='2'
              strokeLinecap='round'
            >
              <path d='M4 7h16M4 12h16M4 17h16' />
            </svg>
          </button>
        )}
      </header>

      <main className='qbl-wrap'>
        {tab === 'books' && <QblDriveNotice empty={library.length === 0} />}
        {tab === 'books' && library.length === 0 && (
          <>
            <section aria-label={_('Add your first book')} className='qbl-empty'>
              <svg
                aria-hidden='true'
                width='56'
                height='56'
                viewBox='0 0 24 24'
                fill='none'
                stroke='currentColor'
                strokeWidth='1.6'
                strokeLinecap='round'
                strokeLinejoin='round'
                className='text-primary'
              >
                <path d='M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z' />
                <path d='M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5' />
                <path d='M12 7v7M8.5 10.5h7' />
              </svg>
              <h1 className='qbl-h1'>{_('Your library is empty')}</h1>
              <p className='qbl-muted m-0 leading-relaxed'>
                {_(
                  'Add a book from your phone or computer, or drop it here. It stays in this browser.',
                )}
              </p>
              {addButton('min-h-12 px-6 text-base')}
              <span className='qbl-muted text-xs'>{_('EPUB, PDF, MOBI, CBZ or TXT')}</span>
            </section>
            <section aria-label={_('How it works')} className='qbl-how'>
              <div>
                <span>1</span>
                <span>{_('Add')}</span>
              </div>
              <div>
                <span>2</span>
                <span>{_('Read')}</span>
              </div>
              <div>
                <span>3</span>
                <span>{_('Send')}</span>
              </div>
            </section>
          </>
        )}

        {tab === 'books' && library.length > 0 && (
          <>
            {lastRead && (
              <section aria-label={_('Keep reading')} className='qbl-continue flex-wrap'>
                <div aria-hidden='true' className='qbl-mini-cover'>
                  <Cover book={lastRead} small />
                </div>
                <div className='flex min-w-0 flex-1 flex-col gap-1'>
                  <span className='qbl-kicker'>{_('Keep reading')}</span>
                  <span className='font-semibold leading-snug'>{lastRead.title}</span>
                  <span className='qbl-muted text-sm'>{lastRead.author}</span>
                  <div className='flex items-center gap-2.5'>
                    <div className='qbl-progress'>
                      <div style={{ width: `${progressOf(lastRead)}%` }} />
                    </div>
                    <span className='qbl-pct'>{progressOf(lastRead)}%</span>
                  </div>
                </div>
                <button
                  type='button'
                  className='qbl-btn qbl-primary w-full sm:w-auto'
                  onClick={() => onOpenBook(lastRead)}
                >
                  {_('Continue where you left off')}
                </button>
              </section>
            )}

            <div className='flex items-center justify-between gap-3'>
              <h1 className='qbl-h1'>
                {_('Your books')} <span className='qbl-count'>· {library.length}</span>
              </h1>
              <div className='flex items-center gap-2'>
                <div role='group' aria-label={_('View')} className='qbl-view-toggle'>
                  <button
                    type='button'
                    aria-label={_('Shelf')}
                    title={_('Shelf')}
                    aria-pressed={view === 'shelf'}
                    className={clsx(view === 'shelf' && 'qbl-on')}
                    onClick={() => pickView('shelf')}
                  >
                    <svg
                      aria-hidden='true'
                      width='18'
                      height='18'
                      viewBox='0 0 24 24'
                      fill='none'
                      stroke='currentColor'
                      strokeWidth='2'
                      strokeLinejoin='round'
                    >
                      <rect x='4' y='4' width='6.5' height='9' rx='1' />
                      <rect x='13.5' y='4' width='6.5' height='9' rx='1' />
                      <path d='M3 18h18M3 21h18' />
                    </svg>
                  </button>
                  <button
                    type='button'
                    aria-label={_('List')}
                    title={_('List')}
                    aria-pressed={view === 'list'}
                    className={clsx(view === 'list' && 'qbl-on')}
                    onClick={() => pickView('list')}
                  >
                    <svg
                      aria-hidden='true'
                      width='18'
                      height='18'
                      viewBox='0 0 24 24'
                      fill='none'
                      stroke='currentColor'
                      strokeWidth='2'
                      strokeLinecap='round'
                    >
                      <path d='M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01' />
                    </svg>
                  </button>
                </div>
                {addButton('qbl-mobile-only min-h-10 px-4 text-sm')}
              </div>
            </div>

            {showTools && (
              <div className='qbl-tools'>
                <label className='qbl-search'>
                  <svg
                    aria-hidden='true'
                    width='18'
                    height='18'
                    viewBox='0 0 24 24'
                    fill='none'
                    stroke='currentColor'
                    strokeWidth='2'
                    strokeLinecap='round'
                    className='text-neutral-content'
                  >
                    <circle cx='11' cy='11' r='7' />
                    <path d='M20 20l-3.5-3.5' />
                  </svg>
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={_('Search title or author')}
                    aria-label={_('Search books')}
                  />
                </label>
                <div role='group' aria-label={_('Show')} className='qbl-chips'>
                  {filters.map(({ key, label }) => (
                    <button
                      key={key}
                      type='button'
                      aria-pressed={filter === key}
                      onClick={() => setFilter(key)}
                      className={clsx('qbl-chip', filter === key && 'qbl-on')}
                    >
                      {label} {counts[key]}
                    </button>
                  ))}
                  <select
                    className='qbl-select'
                    aria-label={_('Sort')}
                    value={sort}
                    onChange={(event) => setSort(event.target.value as Sort)}
                  >
                    {sorts.map(({ key, label }) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                  {onDeleteBooks && (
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
              </div>
            )}
            {picking && (
              <div className='qbl-pickbar' role='region' aria-label={_('Chosen books')}>
                <span className='font-semibold'>
                  {_('{{count}} chosen', { count: picked.size })}
                </span>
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
                  className='qbl-btn min-h-9'
                  disabled={picked.size === 0}
                  onClick={async () => {
                    for (const book of library.filter((b) => picked.has(b.hash))) {
                      await downloadBook(book);
                    }
                  }}
                >
                  {_('Download')}
                </button>
                <button
                  type='button'
                  className='qbl-btn qbl-danger min-h-9'
                  disabled={picked.size === 0}
                  onClick={() => setToDelete(library.filter((b) => picked.has(b.hash)))}
                >
                  {_('Delete')}
                </button>
              </div>
            )}

            <div className='qbl-layout'>
              <div className='qbl-list-area'>
                {view === 'shelf' ? (
                  <ul aria-label={_('Your books')} className='qbl-shelf'>
                    {rows.map((book) => (
                      <li
                        key={book.hash}
                        className={clsx(selected?.hash === book.hash && 'qbl-on')}
                      >
                        {picking && (
                          <input
                            type='checkbox'
                            className='qbl-check'
                            aria-label={_('Choose {{title}}', { title: book.title })}
                            checked={picked.has(book.hash)}
                            onChange={() => togglePicked(book)}
                          />
                        )}
                        <button
                          type='button'
                          className='qbl-shelf-item'
                          aria-pressed={selected?.hash === book.hash}
                          onClick={() => pickBook(book)}
                          onDoubleClick={() => onOpenBook(book)}
                        >
                          <span aria-hidden='true' className='qbl-shelf-cover'>
                            <Cover book={book} />
                            {statusOf(book) === 'reading' && (
                              <span className='qbl-shelf-progress'>
                                <span style={{ width: `${progressOf(book)}%` }} />
                              </span>
                            )}
                          </span>
                          <span className='qbl-row-title qbl-shelf-title'>{book.title}</span>
                          <span className='qbl-shelf-meta qbl-muted'>
                            {[book.author, statusText(book)].filter(Boolean).join(' · ')}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <ul aria-label={_('Your books')} className='qbl-books'>
                    {rows.map((book) => (
                      <li
                        key={book.hash}
                        className={clsx(selected?.hash === book.hash && 'qbl-on')}
                      >
                        {picking && (
                          <input
                            type='checkbox'
                            className='qbl-check'
                            aria-label={_('Choose {{title}}', { title: book.title })}
                            checked={picked.has(book.hash)}
                            onChange={() => togglePicked(book)}
                          />
                        )}
                        <button
                          type='button'
                          className='qbl-row'
                          aria-pressed={selected?.hash === book.hash}
                          onClick={() => pickBook(book)}
                          onDoubleClick={() => onOpenBook(book)}
                        >
                          <span aria-hidden='true' className='qbl-row-cover'>
                            <Cover book={book} small />
                          </span>
                          <span className='min-w-0'>
                            <span className='qbl-row-title'>{book.title}</span>
                            <span className='qbl-row-meta qbl-muted'>
                              {[book.author, book.format, statusText(book)]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </span>
                          <span className='qbl-col qbl-muted truncate'>{book.author}</span>
                          <span className='qbl-col qbl-muted'>{book.format}</span>
                          <span className='qbl-col qbl-col-progress'>
                            <span className='qbl-progress'>
                              <span
                                className='block h-full'
                                style={{ width: `${progressOf(book)}%` }}
                              />
                            </span>
                            <span className='qbl-pct min-w-9 text-end'>{progressOf(book)}%</span>
                          </span>
                          <span aria-hidden='true' className='qbl-chevron'>
                            ›
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {rows.length === 0 && (
                  <p className='qbl-muted p-6'>{_('Nothing matches «{{query}}».', { query })}</p>
                )}
              </div>

              {selected && (
                <>
                  {bookSheetOpen && (
                    <div
                      className='qbl-sheet-backdrop qbl-for-book'
                      role='presentation'
                      onClick={() => setBookSheetOpen(false)}
                    />
                  )}
                  <aside
                    ref={asideRef}
                    aria-label={_('Book details')}
                    className={clsx('qbl-aside', bookSheetOpen && 'qbl-open')}
                  >
                    <div className='qbl-sheet-handle qbl-mobile-only' aria-hidden='true' />
                    <div className='flex gap-3.5'>
                      <div aria-hidden='true' className='qbl-cover'>
                        <Cover book={selected} />
                      </div>
                      <div className='flex min-w-0 flex-1 flex-col gap-1'>
                        <h2 className='m-0 text-lg font-bold leading-snug'>{selected.title}</h2>
                        <span className='qbl-muted text-sm'>{selected.author}</span>
                        <span className='qbl-muted text-[13px]'>
                          {selected.format} · {statusText(selected)}
                        </span>
                        <span className='qbl-muted text-[13px]'>
                          {_('Added')} {formatDate(selected.createdAt)}
                        </span>
                      </div>
                      <button
                        type='button'
                        className='qbl-sheet-close qbl-mobile-only'
                        aria-label={_('Close')}
                        onClick={() => setBookSheetOpen(false)}
                      >
                        ×
                      </button>
                    </div>
                    <button
                      type='button'
                      className='qbl-btn qbl-primary'
                      onClick={() => readAs(selected, false)}
                    >
                      {statusOf(selected) === 'reading' ? _('Continue reading') : _('Read')}
                    </button>
                    <button
                      type='button'
                      className='qbl-btn qbl-quiet'
                      onClick={() => readAs(selected, true)}
                    >
                      {_('Read in continuous scroll')}
                    </button>
                    {selected.format === 'PDF' && onImportFile && (
                      <>
                        <button
                          type='button'
                          className='qbl-btn'
                          disabled={!!textBusy}
                          onClick={() => readAsText(selected)}
                        >
                          {textBusy === selected.hash
                            ? _('Converting to EPUB…')
                            : _('Convert to EPUB')}
                        </button>
                        <p className='qbl-muted m-0 text-xs'>
                          {_(
                            'Makes an EPUB with the text of the PDF: the letters fit the screen, and you choose their size. Images and the page layout are left out.',
                          )}
                        </p>
                      </>
                    )}
                    <div className='grid grid-cols-2 gap-2'>
                      <button
                        type='button'
                        className='qbl-btn'
                        onClick={() => downloadBook(selected)}
                      >
                        {_('Download')}
                      </button>
                      <button
                        type='button'
                        className='qbl-btn'
                        onClick={() => setSendFor(selected)}
                      >
                        {_('Send to a reader')}
                      </button>
                    </div>
                    <div className='border-base-300 flex flex-wrap gap-1 border-t pt-2'>
                      <button
                        type='button'
                        className='qbl-btn qbl-quiet'
                        onClick={() => shareBook(selected)}
                      >
                        {_('Share')}
                      </button>
                      <button
                        type='button'
                        className='qbl-btn qbl-quiet'
                        onClick={() => onShowDetails(selected)}
                      >
                        {_('Details')}
                      </button>
                      {onDeleteBooks && (
                        <button
                          type='button'
                          className='qbl-btn qbl-quiet qbl-danger-text'
                          onClick={() => setToDelete([selected])}
                        >
                          {_('Delete this book')}
                        </button>
                      )}
                    </div>
                  </aside>
                </>
              )}
            </div>
          </>
        )}

        {tab === 'saved' && (
          <div className='qbl-layout'>
            <section
              aria-label={_('Keep reading')}
              className='qbl-box flex flex-[1_1_300px] flex-col gap-2.5 p-4'
            >
              <h2 className='m-0 text-lg font-bold'>{_('Keep reading')}</h2>
              {library.filter((book) => statusOf(book) === 'reading').length === 0 && (
                <p className='qbl-muted m-0 text-sm'>{_('The books you start show up here.')}</p>
              )}
              {library
                .filter((book) => statusOf(book) === 'reading')
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .slice(0, 6)
                .map((book) => (
                  <div
                    key={book.hash}
                    className='bg-base-100 flex flex-col gap-2 rounded-2xl p-3 text-sm'
                  >
                    <div className='font-semibold'>{book.title}</div>
                    <div className='qbl-muted text-xs'>{book.author}</div>
                    <div className='qbl-progress'>
                      <div style={{ width: `${progressOf(book)}%` }} />
                    </div>
                    <button
                      type='button'
                      className='qbl-btn qbl-primary self-start'
                      onClick={() => onOpenBook(book)}
                    >
                      {_('Continue · {{pct}}%', { pct: progressOf(book) })}
                    </button>
                  </div>
                ))}
            </section>
            <section
              aria-label={_('Saved passages')}
              className='qbl-box flex flex-[2_1_420px] flex-col gap-2.5 p-4'
            >
              <h2 className='m-0 text-lg font-bold'>
                {_('Saved passages')}
                {saved ? ` · ${saved.length}` : ''}
              </h2>
              {saved === null && <p className='qbl-muted m-0 text-sm'>…</p>}
              {saved?.length === 0 && (
                <p className='qbl-muted m-0 text-sm'>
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
                  <span className='qbl-muted mt-1.5 block text-xs'>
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
            setBookSheetOpen(false);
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

      {accountOpen && (
        <>
          <div
            className='qbl-sheet-backdrop qbl-for-account'
            role='presentation'
            onClick={() => setAccountOpen(false)}
          />
          <section role='dialog' aria-label={_('Your account')} className='qbl-sheet'>
            <div className='qbl-sheet-handle qbl-mobile-only' aria-hidden='true' />
            <div className='flex items-center gap-3'>
              {account?.email && (
                <span className='qbl-avatar' aria-hidden='true'>
                  {initial}
                </span>
              )}
              <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
                {account?.email ? (
                  <>
                    <span className='truncate font-semibold'>{account.email}</span>
                    <span className='qbl-muted text-[13px]'>
                      {_('Free account · your progress syncs')}
                    </span>
                  </>
                ) : (
                  <span className='font-semibold'>{QBL_APP_NAME}</span>
                )}
              </div>
              <button
                type='button'
                className='qbl-sheet-close'
                aria-label={_('Close')}
                onClick={() => setAccountOpen(false)}
              >
                ×
              </button>
            </div>

            <span className='qbl-kicker'>{_('Screens')}</span>
            <div role='group' aria-label={_('Screens')} className='qbl-seg'>
              {modes.map(({ key, label }) => (
                <button
                  key={key}
                  type='button'
                  aria-pressed={screensMode === key}
                  className={clsx(screensMode === key && 'qbl-on')}
                  onClick={() => pickMode('library', key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className='qbl-kicker'>{_('For reading: warm ink')}</span>
            <div role='group' aria-label={_('For reading: warm ink')} className='qbl-seg'>
              {modes.map(({ key, label }) => (
                <button
                  key={key}
                  type='button'
                  aria-pressed={readingMode === key}
                  className={clsx(readingMode === key && 'qbl-on')}
                  onClick={() => pickMode('reader', key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className='flex items-center gap-3 text-sm'>
              <span className='w-24'>{_('Warm light')}</span>
              <input
                type='range'
                min={0}
                max={100}
                value={warmth}
                className='qbl-range'
                aria-label={_('Warm light')}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setQblWarmth(value);
                  setWarmth(value);
                }}
              />
            </label>

            <QblDrive />

            <nav aria-label={_('More options')} className='border-base-300 flex flex-col border-t'>
              <button
                type='button'
                className='qbl-menu-link'
                onClick={() => {
                  setAccountOpen(false);
                  onOpenSettings();
                }}
              >
                {_('Reading settings')}
                <span aria-hidden='true'>›</span>
              </button>
              <button type='button' className='qbl-menu-link' onClick={onClassicView}>
                {_('Classic view')}
                <span aria-hidden='true'>›</span>
              </button>
              <button
                type='button'
                className='qbl-menu-link'
                onClick={() => {
                  setAccountOpen(false);
                  onShowAbout?.();
                }}
              >
                {_('About QBL-OS')}
                <span aria-hidden='true'>›</span>
              </button>
            </nav>
            {account &&
              (account.email ? (
                <button type='button' className='qbl-btn' onClick={account.onSignOut}>
                  {_('Sign out')}
                </button>
              ) : (
                <button type='button' className='qbl-btn qbl-warm' onClick={account.onSignIn}>
                  {_('Free account')}
                </button>
              ))}
          </section>
        </>
      )}

      {/* About and credits. Readest's license (AGPL-3.0) asks for its notice
          and for the source of this version to stay one click away. */}
      <section className='qbl-credits mt-auto' aria-label={_('About and credits')}>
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
          <a href={QBL_PRIVACY_URL}>{_('Privacy')}</a>
          {' · '}
          <a href={QBL_TERMS_URL}>{_('Terms')}</a>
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
