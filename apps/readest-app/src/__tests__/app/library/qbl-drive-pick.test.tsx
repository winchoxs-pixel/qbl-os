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
vi.mock('@/store/fileSyncStore', () => ({
  useFileSyncStore: (selector: (s: unknown) => unknown) =>
    selector({ byKind: {}, lastErrorByKind: {} }),
}));
vi.mock('@/store/libraryStore', () => ({
  useLibraryStore: (selector: (s: unknown) => unknown) => selector({ libraryLoaded: true }),
}));
vi.mock('@/services/sync/providers/gdrive/googleDriveConnect', () => ({
  runGoogleDriveConnect: vi.fn(),
  runGoogleDriveDisconnect: vi.fn(),
}));
vi.mock('@/services/sync/providers/gdrive/auth/webTokenStore', () => ({
  hasValidWebDriveToken: () => true,
}));
vi.mock('@/services/sync/cloudSyncActivation', () => ({ persistCloudProviderEnabled: vi.fn() }));
const runFileLibrarySyncPass = vi.fn(async () => null);
vi.mock('@/services/sync/file/runLibrarySync', () => ({
  runFileLibrarySyncPass: () => runFileLibrarySyncPass(),
}));
vi.mock('@/services/sync/file/layout', () => ({ SYNC_BASE_DIR: 'Qué buen libro' }));
vi.mock('@/utils/basePath', () => ({ getAppPathname: () => '/library' }));

const dispatched: { event: string; detail: unknown }[] = [];
vi.mock('@/utils/event', () => ({
  eventDispatcher: {
    dispatch: async (event: string, detail: unknown) => {
      dispatched.push({ event, detail });
    },
  },
}));

const openDrivePicker = vi.fn(async () => undefined);
let picked: { id: string; name: string }[] = [];
const adopt = vi.fn(async () => 0);
vi.mock('@/services/sync/providers/gdrive/qblDrivePick', () => ({
  openDrivePicker: (...a: unknown[]) => openDrivePicker(...(a as [])),
  consumePickedDocs: () => {
    const docs = picked;
    picked = [];
    return docs;
  },
  fetchPickedFiles: async () => ({
    fetched: [
      { file: new File(['a'], 'Drácula.epub'), meta: { id: 'f1', name: 'Drácula.epub' } },
      { file: new File(['b'], 'foto.jpg'), meta: { id: 'f2', name: 'foto.jpg' } },
    ],
    failed: [{ name: 'Notas', reason: 'google-doc' }],
  }),
  adoptPickedFilesInBooksFolder: (...a: unknown[]) => adopt(...(a as [])),
  isSupportedBookName: (n: string) => n.endsWith('.epub'),
}));

const {
  default: QblDrive,
  QblDriveNotice,
  QblDrivePickImport,
} = await import('@/app/library/components/qbl/QblDrive');

describe('Add from my Drive', () => {
  beforeEach(() => {
    driveSettings = { enabled: true, accountLabel: 'lector@example.com' };
    dispatched.length = 0;
    window.localStorage.clear();
    window.history.replaceState(null, '', '/library');
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('stays hidden until this browser turns it on with ?probar_drive=1', () => {
    render(<QblDrive />);
    expect(screen.queryByRole('button', { name: 'Add from my Drive' })).toBeNull();
    cleanup();
    window.history.replaceState(null, '', '/library?probar_drive=1');
    render(<QblDrive />);
    fireEvent.click(screen.getByRole('button', { name: 'Add from my Drive' }));
    expect(openDrivePicker).toHaveBeenCalledWith('/library', expect.any(String));
  });

  it('offers it in an empty library once Drive is connected', () => {
    window.localStorage.setItem('qbl_drive_picker_on', '1');
    render(<QblDriveNotice empty />);
    expect(screen.getByText('Do you already have books in your Google Drive?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add from my Drive' })).toBeTruthy();
  });

  it('brings the picked files in as books and says what it left out', async () => {
    picked = [
      { id: 'f1', name: 'Drácula.epub' },
      { id: 'f2', name: 'foto.jpg' },
      { id: 'd1', name: 'Notas' },
    ];
    render(<QblDrivePickImport />);
    await waitFor(() => expect(runFileLibrarySyncPass).toHaveBeenCalled());
    const imported = dispatched.find((d) => d.event === 'import-book-files')!.detail as {
      files: { name: string }[];
      skipped: string[];
    };
    expect(imported.files.map((f) => f.name)).toEqual(['Drácula.epub']);
    expect(imported.skipped).toEqual(['foto.jpg']);
    expect(adopt).toHaveBeenCalledTimes(1);
    const toast = dispatched.find((d) => d.event === 'toast')!.detail as { message: string };
    expect(toast.message).toContain('Notas');
  });

  it('remembers ?probar_drive=1 even before Drive is connected', () => {
    driveSettings = undefined;
    window.history.replaceState(null, '', '/library?probar_drive=1');
    render(<QblDrivePickImport />);
    expect(window.localStorage.getItem('qbl_drive_picker_on')).toBe('1');
  });

  it('does nothing when nothing was picked', async () => {
    picked = [];
    render(<QblDrivePickImport />);
    await new Promise((r) => setTimeout(r, 10));
    expect(dispatched).toHaveLength(0);
  });
});
