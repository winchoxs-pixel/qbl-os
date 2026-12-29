'use client';

import React, { useEffect, useRef, useState } from 'react';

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

export default QblDrive;
