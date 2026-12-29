// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string, options?: Record<string, string | number>) => {
    if (!options) return key;
    return key.replace(/{{(\w+)}}/g, (_match, name) => String(options[name] ?? ''));
  },
}));

vi.mock('@/context/EnvContext', () => ({ useEnv: () => ({ envConfig: {} }) }));

let driveSettings: Record<string, unknown> | undefined;
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (selector: (s: unknown) => unknown) =>
    selector({ settings: { googleDrive: driveSettings } }),
}));

let syncState = { byKind: {}, lastErrorByKind: {} } as Record<string, unknown>;
vi.mock('@/store/fileSyncStore', () => ({
  useFileSyncStore: (selector: (s: unknown) => unknown) => selector(syncState),
}));

vi.mock('@/store/libraryStore', () => ({
  useLibraryStore: (selector: (s: unknown) => unknown) => selector({ libraryLoaded: true }),
}));

const runGoogleDriveConnect = vi.fn(async () => ({ accountLabel: null }));
const runGoogleDriveDisconnect = vi.fn(async () => undefined);
vi.mock('@/services/sync/providers/gdrive/googleDriveConnect', () => ({
  runGoogleDriveConnect: () => runGoogleDriveConnect(),
  runGoogleDriveDisconnect: () => runGoogleDriveDisconnect(),
}));

let tokenOk = true;
vi.mock('@/services/sync/providers/gdrive/auth/webTokenStore', () => ({
  hasValidWebDriveToken: () => tokenOk,
}));

const persistCloudProviderEnabled = vi.fn(async () => undefined);
vi.mock('@/services/sync/cloudSyncActivation', () => ({
  persistCloudProviderEnabled: (...args: unknown[]) => persistCloudProviderEnabled(...(args as [])),
}));

const runFileLibrarySyncPass = vi.fn(async () => null);
vi.mock('@/services/sync/file/runLibrarySync', () => ({
  runFileLibrarySyncPass: () => runFileLibrarySyncPass(),
}));

vi.mock('@/services/sync/file/layout', () => ({ SYNC_BASE_DIR: 'Qué buen libro' }));

const { default: QblDrive } = await import('@/app/library/components/qbl/QblDrive');

describe('QblDrive', () => {
  beforeEach(() => {
    driveSettings = undefined;
    syncState = { byKind: {}, lastErrorByKind: {} };
    tokenOk = true;
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('offers to connect when Drive is off', () => {
    render(<QblDrive />);
    fireEvent.click(screen.getByRole('button', { name: 'Connect Google Drive' }));
    expect(runGoogleDriveConnect).toHaveBeenCalledTimes(1);
  });

  it('shows the account, the folder and Sync now when connected', () => {
    driveSettings = { enabled: true, accountLabel: 'lector@example.com', lastSyncedAt: 0 };
    render(<QblDrive />);
    expect(screen.getByText('Connected as lector@example.com')).toBeTruthy();
    expect(screen.getByText(/"Qué buen libro" folder/)).toBeTruthy();
    expect(screen.getByText('Not synced yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(runFileLibrarySyncPass).toHaveBeenCalledTimes(1);
  });

  it('asks to reconnect once the short Google session ends', () => {
    driveSettings = { enabled: true, accountLabel: 'lector@example.com' };
    tokenOk = false;
    render(<QblDrive />);
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }));
    expect(runGoogleDriveConnect).toHaveBeenCalledTimes(1);
  });

  it('disconnects and turns Drive off, leaving the books in Drive', async () => {
    driveSettings = { enabled: true, accountLabel: 'lector@example.com' };
    render(<QblDrive />);
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(persistCloudProviderEnabled).toHaveBeenCalledTimes(1));
    expect(runGoogleDriveDisconnect).toHaveBeenCalledTimes(1);
    expect(persistCloudProviderEnabled.mock.calls[0]?.slice(1, 3)).toEqual(['gdrive', false]);
  });
});

describe('QblDriveNotice', () => {
  beforeEach(() => {
    driveSettings = undefined;
    syncState = { byKind: {}, lastErrorByKind: {} };
    tokenOk = true;
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('offers Drive in an empty library on a new device', async () => {
    const { QblDriveNotice } = await import('@/app/library/components/qbl/QblDrive');
    render(<QblDriveNotice empty />);
    expect(screen.getByText('Are your books in Google Drive?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Connect Google Drive' }));
    expect(runGoogleDriveConnect).toHaveBeenCalledTimes(1);
  });

  it('asks to reconnect when the Drive session ended', async () => {
    const { QblDriveNotice } = await import('@/app/library/components/qbl/QblDrive');
    driveSettings = { enabled: true };
    tokenOk = false;
    render(<QblDriveNotice empty={false} />);
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeTruthy();
  });

  it('says nothing when the library has books and Drive is fine', async () => {
    const { QblDriveNotice } = await import('@/app/library/components/qbl/QblDrive');
    render(<QblDriveNotice empty={false} />);
    expect(screen.queryByTestId('qbl-drive-notice')).toBeNull();
  });
});

describe('QblDriveBar', () => {
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it('counts the books as they come', async () => {
    const { QblDriveBar } = await import('@/app/library/components/qbl/QblDrive');
    syncState = {
      byKind: { gdrive: { isSyncing: true, done: 1, total: 5, progressDetail: 'Drácula' } },
      lastErrorByKind: {},
    };
    render(<QblDriveBar />);
    expect(screen.getByText('Syncing your books with Google Drive: 2 of 5')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('40');
    expect(screen.getByText('Drácula')).toBeTruthy();
  });

  it('shows a moving bar before the count is known', async () => {
    const { QblDriveBar } = await import('@/app/library/components/qbl/QblDrive');
    syncState = { byKind: { gdrive: { isSyncing: true } }, lastErrorByKind: {} };
    render(<QblDriveBar />);
    expect(screen.getByText('Looking for your books in Google Drive…')).toBeTruthy();
  });

  it('right after connecting, the library shows the bar and syncs at once', async () => {
    const { QblDriveNotice, JUST_CONNECTED_KEY } = await import(
      '@/app/library/components/qbl/QblDrive'
    );
    sessionStorage.setItem(JUST_CONNECTED_KEY, String(Date.now()));
    driveSettings = { enabled: true };
    tokenOk = true;
    syncState = { byKind: {}, lastErrorByKind: {} };
    render(<QblDriveNotice empty />);
    expect(screen.getByText('Looking for your books in Google Drive…')).toBeTruthy();
    expect(runFileLibrarySyncPass).toHaveBeenCalledTimes(1);
  });
});

describe('Drive testing note', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('shows the note by the button while the Google app is in testing', async () => {
    vi.stubEnv('NEXT_PUBLIC_QBL_DRIVE_TESTING', 'true');
    vi.resetModules();
    const { default: Drive } = await import('@/app/library/components/qbl/QblDrive');
    driveSettings = undefined;
    render(<Drive />);
    expect(screen.getByTestId('qbl-drive-testing')).toBeTruthy();
  });

  it('shows no note without the flag', async () => {
    vi.resetModules();
    const { default: Drive } = await import('@/app/library/components/qbl/QblDrive');
    driveSettings = undefined;
    render(<Drive />);
    expect(screen.queryByTestId('qbl-drive-testing')).toBeNull();
  });
});
