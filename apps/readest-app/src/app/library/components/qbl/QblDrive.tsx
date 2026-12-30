'use client';

import React, { useEffect, useRef, useState } from 'react';
import i18n from 'i18next';

import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { useFileSyncStore } from '@/store/fileSyncStore';
import { useLibraryStore } from '@/store/libraryStore';
import { eventDispatcher } from '@/utils/event';
import {
  runGoogleDriveConnect,
  runGoogleDriveDisconnect,
} from '@/services/sync/providers/gdrive/googleDriveConnect';
import { hasValidWebDriveToken } from '@/services/sync/providers/gdrive/auth/webTokenStore';
import { persistCloudProviderEnabled } from '@/services/sync/cloudSyncActivation';
import { runFileLibrarySyncPass } from '@/services/sync/file/runLibrarySync';
import { SYNC_BASE_DIR } from '@/services/sync/file/layout';
import {
  adoptPickedFilesInBooksFolder,
  consumePickedDocs,
  fetchPickedFiles,
  isSupportedBookName,
  openDrivePicker,
} from '@/services/sync/providers/gdrive/qblDrivePick';
import { getAppPathname } from '@/utils/basePath';

/**
 * Google Drive in the QBL-OS account sheet. Each reader connects their own
 * Drive: the app keeps their books, covers and progress in a folder of theirs
 * (scope drive.file, so it sees only what it made). The browser talks to
 * Google directly; no server of ours sees a book or a token.
 *
 * Underneath is Readest's own Drive sync (the full-page sign-in, the
 * /gdrive-callback route, the library sync pass), so this is only the switch.
 *
 * On the web Google hands out an access token for about an hour and no
 * refresh token, so after a while (or in a new tab) the reader taps
 * "Reconnect"; the books in Drive stay where they are.
 */
const QblDrive: React.FC = () => {
  const _ = useTranslation();
  const { envConfig } = useEnv();
  const drive = useSettingsStore((s) => s.settings?.googleDrive);
  const syncing = useFileSyncStore((s) => s.byKind.gdrive?.isSyncing ?? false);
  const lastError = useFileSyncStore((s) => s.lastErrorByKind.gdrive ?? null);
  const [busy, setBusy] = useState(false);

  const enabled = !!drive?.enabled;
  const tokenOk = enabled && hasValidWebDriveToken();

  const connect = async () => {
    if (busy) return;
    setBusy(true);
    try {
      // Leaves the page for Google's sign-in; the answer comes back to
      // /gdrive-callback, which turns Drive on and returns here.
      await runGoogleDriveConnect();
    } catch (e) {
      console.warn('[qbl-drive] connect failed', e);
      eventDispatcher.dispatch('toast', { type: 'error', message: _('Failed to connect') });
      setBusy(false);
    }
  };

  const syncNow = () => {
    void runFileLibrarySyncPass(envConfig, _);
  };

  const disconnect = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await runGoogleDriveDisconnect();
      await persistCloudProviderEnabled(envConfig, 'gdrive', false, (s) => ({
        ...s,
        googleDrive: { ...s.googleDrive, accountLabel: undefined },
      }));
      eventDispatcher.dispatch('toast', {
        type: 'info',
        message: _('Google Drive disconnected. Your books stay in your Drive.'),
      });
    } catch (e) {
      console.warn('[qbl-drive] disconnect failed', e);
      eventDispatcher.dispatch('toast', { type: 'error', message: _('Failed to disconnect') });
    } finally {
      setBusy(false);
    }
  };

  const lastSynced =
    drive?.lastSyncedAt && drive.lastSyncedAt > 0
      ? new Date(drive.lastSyncedAt).toLocaleString(undefined, {
          dateStyle: 'short',
          timeStyle: 'short',
        })
      : null;

  return (
    <div className='qbl-drive flex flex-col gap-2' data-testid='qbl-drive'>
      <span className='qbl-kicker'>{_('Google Drive')}</span>
      {!enabled && (
        <>
          <p className='qbl-muted m-0 text-[13px]'>
            {_(
              'Keep your books in your own Google Drive and open them on any device. Only you can see them.',
            )}
          </p>
          <button
            type='button'
            className='qbl-btn qbl-primary'
            disabled={busy}
            onClick={() => void connect()}
          >
            {busy ? _('Opening Google…') : _('Connect Google Drive')}
          </button>
          <TestingNote />
        </>
      )}
      {enabled && (
        <>
          <p className='m-0 text-sm'>
            {drive?.accountLabel
              ? _('Connected as {{account}}', { account: drive.accountLabel })
              : _('Connected')}
          </p>
          <p className='qbl-muted m-0 text-[13px]'>
            {_('Your books are saved in the "{{folder}}" folder of your Drive.', {
              folder: SYNC_BASE_DIR,
            })}
          </p>
          {tokenOk && syncing && <QblDriveBar />}
          {tokenOk && !syncing && (
            <p className='qbl-muted m-0 text-[13px]' aria-live='polite'>
              {lastError
                ? _('The last sync failed. Try again.')
                : lastSynced
                  ? _('Last synced: {{when}}', { when: lastSynced })
                  : _('Not synced yet.')}
            </p>
          )}
          {!tokenOk && (
            <p className='m-0 text-[13px]' role='status'>
              {_(
                'Google asks you to sign in again from time to time. Reconnect to save and bring your books.',
              )}
            </p>
          )}
          {tokenOk && <AddFromDrive withHint />}
          <div className='flex flex-wrap gap-2'>
            {tokenOk ? (
              <button
                type='button'
                className='qbl-btn'
                disabled={syncing || busy}
                onClick={syncNow}
              >
                {_('Sync now')}
              </button>
            ) : (
              <button
                type='button'
                className='qbl-btn qbl-primary'
                disabled={busy}
                onClick={() => void connect()}
              >
                {busy ? _('Opening Google…') : _('Reconnect')}
              </button>
            )}
            <button
              type='button'
              className='qbl-btn qbl-quiet qbl-danger-text'
              disabled={busy}
              onClick={() => void disconnect()}
            >
              {_('Disconnect')}
            </button>
          </div>
        </>
      )}
    </div>
  );
};

/**
 * While the Google app is in Testing, only listed accounts can connect; others
 * get Google's "access blocked" page. NEXT_PUBLIC_QBL_DRIVE_TESTING=true shows
 * a short note by the button. Remove that line from .env.web once the Google
 * app is published.
 */
const DRIVE_IN_TESTING = process.env['NEXT_PUBLIC_QBL_DRIVE_TESTING'] === 'true';

const TestingNote: React.FC = () => {
  const _ = useTranslation();
  if (!DRIVE_IN_TESTING) return null;
  return (
    <span className='qbl-muted text-xs' data-testid='qbl-drive-testing'>
      {_('Google Drive is in testing: for now only invited accounts can connect.')}
    </span>
  );
};

/** Set by the sign-in return page: the reader just connected Drive here. */
export const JUST_CONNECTED_KEY = 'qbl_drive_just_connected';
/** How long the "looking for your books" line may wait for a first sync. */
const JUST_CONNECTED_MS = 60_000;

/**
 * True from the moment the reader comes back from Google until the first sync
 * after it ends, so a new device shows that it is working before anything
 * arrives. It also starts that sync at once instead of after the usual pause.
 */
const useJustConnected = (): boolean => {
  const _ = useTranslation();
  const { envConfig } = useEnv();
  const syncing = useFileSyncStore((s) => s.byKind.gdrive?.isSyncing ?? false);
  const libraryLoaded = useLibraryStore((s) => s.libraryLoaded);
  const [active, setActive] = useState(() => {
    if (typeof window === 'undefined') return false;
    const at = Number(window.sessionStorage.getItem(JUST_CONNECTED_KEY) ?? 0);
    return at > 0 && Date.now() - at < JUST_CONNECTED_MS;
  });
  const started = useRef(false);
  const sawSync = useRef(false);

  useEffect(() => {
    if (!active) return;
    if (syncing) sawSync.current = true;
    if (sawSync.current && !syncing) {
      window.sessionStorage.removeItem(JUST_CONNECTED_KEY);
      setActive(false);
    }
  }, [active, syncing]);

  useEffect(() => {
    if (!active || started.current || !libraryLoaded) return;
    started.current = true;
    void runFileLibrarySyncPass(envConfig, _);
  }, [active, libraryLoaded, envConfig, _]);

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => {
      window.sessionStorage.removeItem(JUST_CONNECTED_KEY);
      setActive(false);
    }, JUST_CONNECTED_MS);
    return () => clearTimeout(timer);
  }, [active]);

  return active;
};

/**
 * The sync bar: "Bringing your books: 2 of 5" with a filling bar, or a moving
 * bar while Drive is still being read and the count isn't known yet.
 */
export const QblDriveBar: React.FC = () => {
  const _ = useTranslation();
  const progress = useFileSyncStore((s) => s.byKind.gdrive);
  const done = progress?.done ?? null;
  const total = progress?.total ?? null;
  const counted = total !== null && total > 0 && done !== null;
  const pct = counted ? Math.min(100, Math.round(((done + 1) / total) * 100)) : 0;
  const label = counted
    ? _('Syncing your books with Google Drive: {{n}} of {{total}}', {
        n: Math.min(done + 1, total),
        total,
      })
    : _('Looking for your books in Google Drive…');

  return (
    <div className='flex w-full flex-col gap-1.5' role='status' aria-live='polite'>
      <span className='text-[13px]'>{label}</span>
      {progress?.progressDetail && (
        <span className='qbl-muted truncate text-xs'>{progress.progressDetail}</span>
      )}
      <div
        className='qbl-progress qbl-drive-bar'
        role='progressbar'
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={counted ? pct : undefined}
      >
        <div
          className={counted ? undefined : 'qbl-drive-bar-moving'}
          style={counted ? { width: `${pct}%` } : undefined}
        />
      </div>
    </div>
  );
};

/**
 * A line in the library itself, so a reader on a new device finds their books:
 * an empty library offers to bring them from Drive, and a library whose Drive
 * session ended offers to reconnect. Says nothing when all is well.
 */
export const QblDriveNotice: React.FC<{ empty: boolean }> = ({ empty }) => {
  const _ = useTranslation();
  const drive = useSettingsStore((s) => s.settings?.googleDrive);
  const syncing = useFileSyncStore((s) => s.byKind.gdrive?.isSyncing ?? false);
  const [busy, setBusy] = useState(false);
  const enabled = !!drive?.enabled;
  const tokenOk = enabled && hasValidWebDriveToken();
  const justConnected = useJustConnected();

  const connect = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await runGoogleDriveConnect();
    } catch (e) {
      console.warn('[qbl-drive] connect failed', e);
      eventDispatcher.dispatch('toast', { type: 'error', message: _('Failed to connect') });
      setBusy(false);
    }
  };

  // While books come and go, the bar says so; nothing else is shown.
  if (tokenOk && (syncing || justConnected)) {
    return (
      <div className='qbl-drive-notice' data-testid='qbl-drive-notice'>
        <QblDriveBar />
      </div>
    );
  }

  if (enabled && tokenOk && empty && isDrivePickerOn()) {
    return (
      <div className='qbl-drive-notice' role='status' data-testid='qbl-drive-notice'>
        <span>{_('Do you already have books in your Google Drive?')}</span>
        <AddFromDrive primary />
      </div>
    );
  }

  let text: string | null = null;
  let action: string | null = null;
  if (!enabled && empty) {
    text = _('Are your books in Google Drive?');
    action = _('Connect Google Drive');
  } else if (enabled && !tokenOk) {
    text = empty
      ? _('Reconnect Google Drive to bring your books to this device.')
      : _('Google asks you to sign in again. Reconnect to keep your books in sync.');
    action = _('Reconnect');
  }
  if (!text) return null;

  return (
    <div className='qbl-drive-notice' role='status' data-testid='qbl-drive-notice'>
      <span className='flex flex-col gap-0.5'>
        <span>{text}</span>
        {!enabled && <TestingNote />}
      </span>
      {action && (
        <button
          type='button'
          className='qbl-btn qbl-primary'
          disabled={busy}
          onClick={() => void connect()}
        >
          {busy ? _('Opening Google…') : action}
        </button>
      )}
    </div>
  );
};

/**
 * "Add from my Drive" is on for everyone with NEXT_PUBLIC_QBL_DRIVE_PICKER=true
 * (.env.web). Before that, one browser can try it: open the library with
 * ?probar_drive=1 (and ?probar_drive=0 to hide it again).
 */
const DRIVE_PICKER_FLAG_KEY = 'qbl_drive_picker_on';
const isDrivePickerOn = (): boolean => {
  if (process.env['NEXT_PUBLIC_QBL_DRIVE_PICKER'] === 'true') return true;
  if (typeof window === 'undefined') return false;
  try {
    const param = new URLSearchParams(window.location.search).get('probar_drive');
    if (param === '1') window.localStorage.setItem(DRIVE_PICKER_FLAG_KEY, '1');
    if (param === '0') window.localStorage.removeItem(DRIVE_PICKER_FLAG_KEY);
    return window.localStorage.getItem(DRIVE_PICKER_FLAG_KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * Opens Google's picker so the reader chooses books already in their Drive,
 * such as files dragged straight into the Libros folder, which the app can't
 * see until they are picked (drive.file). Needs a live Drive session.
 */
export const AddFromDrive: React.FC<{ primary?: boolean; withHint?: boolean }> = ({
  primary,
  withHint,
}) => {
  const _ = useTranslation();
  const [busy, setBusy] = useState(false);
  const [on, setOn] = useState(false);
  useEffect(() => setOn(isDrivePickerOn()), []);
  if (!on) return null;

  const open = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const search = window.location.search.replace(/([?&])probar_drive=[01]&?/, '$1');
      await openDrivePicker(
        getAppPathname() + (search === '?' ? '' : search),
        i18n.language || 'es',
      );
    } catch (e) {
      console.warn('[qbl-drive] could not open the picker', e);
      eventDispatcher.dispatch('toast', {
        type: 'error',
        message: _('Could not open your Google Drive. Try again.'),
      });
      setBusy(false);
    }
  };

  return (
    <div className='flex flex-col gap-1' data-testid='qbl-drive-add'>
      {withHint && (
        <p className='qbl-muted m-0 text-[13px]'>
          {_(
            'Did you put books straight into your Drive? Choose them here to add them to your library.',
          )}
        </p>
      )}
      <button
        type='button'
        className={primary ? 'qbl-btn qbl-primary' : 'qbl-btn'}
        disabled={busy}
        onClick={() => void open()}
      >
        {busy ? _('Opening Google…') : _('Add from my Drive')}
      </button>
    </div>
  );
};

/**
 * Back from the picker: brings the chosen files from Drive and imports them
 * like any other book, with a bar while they download. Renders nothing the
 * rest of the time.
 */
export const QblDrivePickImport: React.FC = () => {
  const _ = useTranslation();
  const { envConfig } = useEnv();
  const libraryLoaded = useLibraryStore((s) => s.libraryLoaded);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const started = useRef(false);

  // Remember ?probar_drive=1 even before Drive is connected (this component is
  // always on the library page; the button itself shows only once connected).
  useEffect(() => {
    isDrivePickerOn();
  }, []);

  useEffect(() => {
    if (started.current || !libraryLoaded) return;
    started.current = true;
    const docs = consumePickedDocs();
    if (docs.length === 0) return;
    void (async () => {
      setProgress({ done: 0, total: docs.length });
      try {
        const { fetched, failed } = await fetchPickedFiles(docs, (done, total) =>
          setProgress({ done, total }),
        );
        const books = fetched.filter((f) => isSupportedBookName(f.file.name));
        const skipped = fetched
          .filter((f) => !isSupportedBookName(f.file.name))
          .map((f) => f.file.name);
        // Files already in Libros become those books' files in Drive, so the
        // sync doesn't upload a second copy of them.
        await adoptPickedFilesInBooksFolder(books);
        setProgress(null);
        if (books.length > 0 || skipped.length > 0) {
          await eventDispatcher.dispatch('import-book-files', {
            files: books.map(({ file }) => ({ file, name: file.name })),
            groupId: '',
            skipped,
          });
        }
        if (failed.length > 0) {
          const names = failed.map((f) => f.name).join(', ');
          const googleDocs = failed.every((f) => f.reason === 'google-doc');
          eventDispatcher.dispatch('toast', {
            type: 'warning',
            timeout: 8000,
            message: googleDocs
              ? _('Google Docs files are not books and were not added: {{names}}', { names })
              : _('Could not bring from your Drive: {{names}}', { names }),
          });
        }
        if (books.length > 0) void runFileLibrarySyncPass(envConfig, _);
      } catch (e) {
        console.warn('[qbl-drive] could not bring the picked books', e);
        setProgress(null);
        eventDispatcher.dispatch('toast', {
          type: 'error',
          message: _('Your Google Drive session ended. Reconnect and choose the books again.'),
        });
      }
    })();
  }, [libraryLoaded, envConfig, _]);

  if (!progress) return null;
  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  const label = _('Bringing your books from Google Drive: {{n}} of {{total}}', {
    n: Math.min(progress.done + 1, progress.total),
    total: progress.total,
  });
  return (
    <div className='qbl-drive-notice' data-testid='qbl-drive-pick-import'>
      <div className='flex w-full flex-col gap-1.5' role='status' aria-live='polite'>
        <span className='text-[13px]'>{label}</span>
        <div
          className='qbl-progress qbl-drive-bar'
          role='progressbar'
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div style={{ width: `${Math.max(pct, 4)}%` }} />
        </div>
      </div>
    </div>
  );
};

export default QblDrive;
