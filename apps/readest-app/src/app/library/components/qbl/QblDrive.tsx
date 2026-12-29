'use client';

import React, { useState } from 'react';

import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { useFileSyncStore } from '@/store/fileSyncStore';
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
  const progressLabel = useFileSyncStore((s) => s.byKind.gdrive?.progressLabel ?? null);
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
          {tokenOk ? (
            <p className='qbl-muted m-0 text-[13px]' aria-live='polite'>
              {syncing
                ? (progressLabel ?? _('Syncing…'))
                : lastError
                  ? _('The last sync failed. Try again.')
                  : lastSynced
                    ? _('Last synced: {{when}}', { when: lastSynced })
                    : _('Not synced yet.')}
            </p>
          ) : (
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
  } else if (enabled && empty && syncing) {
    text = _('Bringing your books from Google Drive…');
  }
  if (!text) return null;

  return (
    <div className='qbl-drive-notice' role='status' data-testid='qbl-drive-notice'>
      <span>{text}</span>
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
