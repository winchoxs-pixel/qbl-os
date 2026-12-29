import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { invoke } from '@tauri-apps/api/core';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { checkForAppUpdates } from '@/helpers/updater';
import { CHECK_UPDATE_TIMEOUT_MS, UPDATE_ERROR_DISPLAY_MS } from '@/services/constants';
import { isTauriAppPlatform } from '@/services/environment';
import { parseWebViewInfo } from '@/utils/ua';
import { getAppVersion } from '@/utils/version';
import { writeTextToClipboard } from '@/utils/clipboard';
import { eventDispatcher } from '@/utils/event';
import {
  QBL_APP_NAME,
  QBL_PRIVACY_URL,
  QBL_SOURCE_URL,
  QBL_TERMS_URL,
  QBL_UPSTREAM_NAME,
  QBL_UPSTREAM_URL,
} from '@/services/qbl';
import Dialog from './Dialog';
import Link from './Link';
import { withBasePath } from '@/utils/basePath';

export const setAboutDialogVisible = (visible: boolean) => {
  const dialog = document.getElementById('about_window');
  if (dialog) {
    const event = new CustomEvent('setDialogVisibility', {
      detail: { visible },
    });
    dialog.dispatchEvent(event);
  }
};

type UpdateStatus = 'checking' | 'updating' | 'updated' | 'error';

export const AboutWindow = () => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { settings } = useSettingsStore();
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [browserInfo, setBrowserInfo] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  // Closing the dialog abandons a running check: only the latest check may
  // change the status.
  const checkIdRef = useRef(0);

  useEffect(() => {
    setBrowserInfo(parseWebViewInfo(appService));

    // The User-Agent is reduced to a stub on Windows WebView2, so ask the
    // Rust side for the runtime's real version and upgrade the label when it
    // answers. The component mounts with the library/reader pages, so this
    // fires on page mount rather than when the dialog opens; the UA-derived
    // label is on screen meanwhile, so nothing blocks on it.
    let cancelled = false;
    if (isTauriAppPlatform()) {
      invoke<{ engine: string; version: string } | null>('get_webview_version')
        .then((info) => {
          if (info && !cancelled) setBrowserInfo(`${info.engine} ${info.version}`);
        })
        .catch((error) => {
          if (!cancelled) {
            console.warn('[AboutWindow] get_webview_version failed:', error);
          }
        });
    }

    const handleCustomEvent = (event: CustomEvent) => {
      setIsOpen(event.detail.visible);
    };

    const el = document.getElementById('about_window');
    if (el) {
      el.addEventListener('setDialogVisibility', handleCustomEvent as EventListener);
    }

    return () => {
      cancelled = true;
      if (el) {
        el.removeEventListener('setDialogVisibility', handleCustomEvent as EventListener);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCheckUpdate = async () => {
    const checkId = ++checkIdRef.current;
    setUpdateStatus('checking');
    // The manifest requests have no read timeout, so bound the wait here.
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const hasUpdate = await Promise.race([
        checkForAppUpdates(_, false, settings.updateChannel),
        new Promise<never>((_resolve, reject) => {
          deadline = setTimeout(
            () => reject(new Error('Update check timed out')),
            CHECK_UPDATE_TIMEOUT_MS,
          );
        }),
      ]);
      if (checkId !== checkIdRef.current) return;
      if (hasUpdate) {
        handleClose();
      } else {
        setUpdateStatus('updated');
      }
    } catch (error) {
      if (checkId !== checkIdRef.current) return;
      console.info('Error checking for updates:', error);
      setUpdateStatus('error');
    } finally {
      clearTimeout(deadline);
    }
  };

  // The status line holds one line: show the error, then bring the button
  // back so the check can be retried without reopening the dialog.
  useEffect(() => {
    if (updateStatus !== 'error') return;
    const timer = setTimeout(() => setUpdateStatus(null), UPDATE_ERROR_DISPLAY_MS);
    return () => clearTimeout(timer);
  }, [updateStatus]);

  const handleClose = () => {
    checkIdRef.current++;
    setIsOpen(false);
    setUpdateStatus(null);
  };

  const versionInfo = `${_('Version {{version}}', { version: getAppVersion() })} (${browserInfo})`;

  // Mobile users can't select the version string to paste it into a bug
  // report (#5285), so tapping the label copies it. The label itself stays
  // localized; the copied string is locale-neutral and names the app first.
  const handleCopyVersion = async () => {
    const copied = await writeTextToClipboard(
      `${QBL_APP_NAME} ${getAppVersion()} (${browserInfo})`,
    );
    if (!copied) return;
    eventDispatcher.dispatch('toast', {
      type: 'info',
      message: _('Copied to clipboard'),
      className: 'whitespace-nowrap',
      timeout: 2000,
    });
  };

  return (
    <Dialog
      id='about_window'
      isOpen={isOpen}
      title={_('About QBL-OS')}
      onClose={handleClose}
      boxClassName='sm:w-[480px]! sm:max-w-(--breakpoint-sm)! sm:h-auto'
    >
      {isOpen && (
        <div className='about-content flex flex-col items-center justify-center gap-4 pb-10 sm:pb-0'>
          <div className='flex flex-1 flex-col items-center justify-end gap-2 px-8 py-2'>
            <div className='mb-2 mt-6'>
              <Image
                src={withBasePath('/icon.png')}
                alt='App Logo'
                className='h-20 w-20'
                width={64}
                height={64}
              />
            </div>
            <div className='flex select-text flex-col items-center'>
              <h2 className='mb-2 text-2xl font-bold'>{QBL_APP_NAME}</h2>
              <button
                type='button'
                title={_('Copy')}
                className='text-neutral-content text-center text-sm'
                onClick={handleCopyVersion}
              >
                {versionInfo}
              </button>
            </div>
            <div className='my-1 h-5'>
              {/* Readest's release notes and web updates are not QBL-OS's: only an
                  installed app with its own updater offers the check. */}
              {!updateStatus && appService?.hasUpdater && (
                <button
                  className='btn btn-sm btn-primary cursor-pointer p-1 text-xs'
                  onClick={handleCheckUpdate}
                >
                  {_('Check Update')}
                </button>
              )}
              {updateStatus === 'updated' && (
                <p className='text-neutral-content mt-2 text-xs'>
                  {_('Already the latest version')}
                </p>
              )}
              {updateStatus === 'checking' && (
                <p className='text-neutral-content mt-2 text-xs'>{_('Checking for updates...')}</p>
              )}
              {updateStatus === 'error' && (
                <p className='text-error mt-2 text-xs'>{_('Error checking for updates')}</p>
              )}
            </div>
          </div>

          <hr aria-hidden='true' className='border-base-300 my-12 w-full sm:my-4' />

          <div
            className='flex flex-1 flex-col items-center justify-start gap-2 px-4 text-center'
            dir='ltr'
          >
            <p className='text-neutral-content text-sm'>
              {_('{{app}} is free software based on {{upstream}}.', {
                app: QBL_APP_NAME,
                upstream: QBL_UPSTREAM_NAME,
              })}
            </p>
            <p className='text-neutral-content text-xs'>
              <Link href={QBL_UPSTREAM_URL} className='text-blue-500 underline'>
                {QBL_UPSTREAM_NAME}
              </Link>{' '}
              © {new Date().getFullYear()} Bilingify LLC. All rights reserved.
            </p>

            <p className='text-neutral-content text-xs'>
              This software is licensed under the{' '}
              <Link
                href='https://www.gnu.org/licenses/agpl-3.0.html'
                className='text-blue-500 underline'
              >
                GNU Affero General Public License v3.0
              </Link>
              . You are free to use, modify, and distribute this software under the terms of the
              AGPL v3 license. Please see the license for more details.
            </p>
            <p className='text-neutral-content text-xs'>
              {_('Source code')}:{' '}
              <Link href={QBL_SOURCE_URL} className='text-blue-500 underline'>
                {QBL_SOURCE_URL.replace('https://', '')}
              </Link>
            </p>
            <p className='text-neutral-content text-xs'>
              <Link href={QBL_PRIVACY_URL} className='text-blue-500 underline'>
                {_('Privacy')}
              </Link>
              {' · '}
              <Link href={QBL_TERMS_URL} className='text-blue-500 underline'>
                {_('Terms')}
              </Link>
            </p>
          </div>
        </div>
      )}
    </Dialog>
  );
};
