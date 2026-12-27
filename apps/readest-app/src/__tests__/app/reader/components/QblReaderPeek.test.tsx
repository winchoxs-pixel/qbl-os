import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/context/EnvContext', () => ({ useEnv: () => ({ appService: { isMobile: true } }) }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));

const view = new EventTarget();
let scrolled = true;
vi.mock('@/store/readerStore', async () => {
  const { create } = await import('zustand');
  const store = create<{ hoveredBookKey: string | null }>(() => ({ hoveredBookKey: null }));
  const api = {
    getView: () => view,
    getViewSettings: () => ({ scrolled }),
    setHoveredBookKey: (key: string | null) => store.setState({ hoveredBookKey: key }),
  };
  const useReaderStore = (selector?: (s: { hoveredBookKey: string | null }) => unknown) =>
    selector ? selector(store.getState()) : api;
  useReaderStore.setState = store.setState;
  return { useReaderStore };
});
const sidebar = {
  sideBarBookKey: null,
  isSideBarVisible: false,
  toggleSideBar: vi.fn(),
  setSideBarBookKey: vi.fn(),
};
vi.mock('@/store/sidebarStore', () => ({
  useSidebarStore: (selector: (s: typeof sidebar) => unknown) => selector(sidebar),
}));

import QblReaderPeek from '@/app/reader/components/qbl/QblReaderPeek';
import { useReaderStore } from '@/store/readerStore';

const insets = { top: 0, right: 0, bottom: 0, left: 0 };
const relocate = (fraction: number) =>
  act(() => {
    view.dispatchEvent(new CustomEvent('relocate', { detail: { fraction } }));
  });

describe('QblReaderPeek', () => {
  beforeEach(() => {
    localStorage.clear();
    scrolled = true;
    (useReaderStore as unknown as { setState: (s: object) => void }).setState({
      hoveredBookKey: null,
    });
  });
  afterEach(cleanup);

  it('keeps a way to the menu, the index and the library on a phone', () => {
    const onGoToLibrary = vi.fn();
    render(<QblReaderPeek bookKey='b' gridInsets={insets} onGoToLibrary={onGoToLibrary} />);
    fireEvent.click(screen.getByRole('button', { name: 'Go to Library' }));
    expect(onGoToLibrary).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Contents' }));
    expect(sidebar.toggleSideBar).toHaveBeenCalled();
  });

  it('tells first-time readers once where the options are', () => {
    const { unmount } = render(
      <QblReaderPeek bookKey='b' gridInsets={insets} onGoToLibrary={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('status')).toBeNull();
    unmount();
    render(<QblReaderPeek bookKey='b' gridInsets={insets} onGoToLibrary={vi.fn()} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('steps aside while scrolling down and comes back on the way up', () => {
    localStorage.setItem('qblMenuHintSeen', '1');
    render(<QblReaderPeek bookKey='b' gridInsets={insets} onGoToLibrary={vi.fn()} />);
    const bar = screen.getByRole('toolbar');
    relocate(0.1);
    relocate(0.2);
    expect(bar.className).toContain('qbl-peek-away');
    relocate(0.15);
    expect(bar.className).not.toContain('qbl-peek-away');
  });

  it('gives way to the toolbars when Menu opens them', () => {
    localStorage.setItem('qblMenuHintSeen', '1');
    const { rerender } = render(
      <QblReaderPeek bookKey='b' gridInsets={insets} onGoToLibrary={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Menu/ }));
    rerender(<QblReaderPeek bookKey='b' gridInsets={insets} onGoToLibrary={vi.fn()} />);
    expect(screen.queryByRole('toolbar')).toBeNull();
  });
});
