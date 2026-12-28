import React, { useEffect, useRef, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useReaderStore } from '@/store/readerStore';
import { useSidebarStore } from '@/store/sidebarStore';
import { useTranslation } from '@/hooks/useTranslation';
import { Insets } from '@/types/misc';
import { withBasePath } from '@/utils/basePath';

const HINT_KEY = 'qblMenuHintSeen';
const NARROW = 768;

// QBL-OS: on a phone the reader's toolbars only come up on a tap, which
// nobody guesses. While they are hidden, this small bar stays at the top:
// back to the library, the index, and Menu, which brings the toolbars up.
// It steps aside while reading down and comes back on the way up.
const QblReaderPeek: React.FC<{
  bookKey: string;
  gridInsets: Insets;
  onGoToLibrary: () => void;
}> = ({ bookKey, gridInsets, onGoToLibrary }) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { getView, getViewSettings, setHoveredBookKey } = useReaderStore();
  const hoveredBookKey = useReaderStore((s) => s.hoveredBookKey);
  const sideBarBookKey = useSidebarStore((s) => s.sideBarBookKey);
  const isSideBarVisible = useSidebarStore((s) => s.isSideBarVisible);
  const setSideBarBookKey = useSidebarStore((s) => s.setSideBarBookKey);
  const toggleSideBar = useSidebarStore((s) => s.toggleSideBar);

  const [narrow, setNarrow] = useState(false);
  const [away, setAway] = useState(false);
  const [hint, setHint] = useState(false);
  const lastFraction = useRef<number | null>(null);

  useEffect(() => {
    const check = () => setNarrow(!!appService?.isMobile || window.innerWidth < NARROW);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [appService]);

  useEffect(() => {
    if (!narrow) return;
    try {
      if (localStorage.getItem(HINT_KEY)) return;
    } catch {
      return;
    }
    setHint(true);
    const timer = setTimeout(() => closeHint(), 8000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [narrow]);

  // Down the book: out of the way. Back up: in view again.
  // The book's view comes a moment after this bar; wait for it.
  const [hasView, setHasView] = useState(false);
  useEffect(() => {
    if (hasView || !narrow) return;
    const timer = setInterval(() => {
      if (getView(bookKey)) setHasView(true);
    }, 300);
    return () => clearInterval(timer);
  }, [bookKey, getView, hasView, narrow]);

  useEffect(() => {
    const view = getView(bookKey);
    if (!view || !narrow) return;
    const onRelocate = (event: Event) => {
      const fraction = (event as CustomEvent).detail?.fraction;
      if (typeof fraction !== 'number') return;
      const last = lastFraction.current;
      lastFraction.current = fraction;
      if (last === null || Math.abs(fraction - last) < 0.0005) return;
      // In pages the bar stays put: a page turn is not a scroll.
      if (!getViewSettings(bookKey)?.scrolled) return setAway(false);
      setAway(fraction > last && fraction > 0.002);
    };
    view.addEventListener('relocate', onRelocate);
    return () => view.removeEventListener('relocate', onRelocate);
  }, [bookKey, getView, getViewSettings, narrow, hasView]);

  const closeHint = () => {
    setHint(false);
    try {
      localStorage.setItem(HINT_KEY, '1');
    } catch {
      // A browser that keeps nothing shows the hint again; no harm.
    }
  };

  const openMenu = () => {
    closeHint();
    setAway(false);
    setHoveredBookKey(bookKey);
  };

  const openIndex = () => {
    closeHint();
    if (sideBarBookKey !== bookKey) setSideBarBookKey(bookKey);
    if (!isSideBarVisible) toggleSideBar();
  };

  if (!narrow || hoveredBookKey === bookKey || (isSideBarVisible && sideBarBookKey === bookKey)) {
    return null;
  }

  return (
    <>
      <div
        className={`qbl-peek${away && !hint ? ' qbl-peek-away' : ''}`}
        style={{ top: `${gridInsets.top + 8}px` }}
        role='toolbar'
        aria-label={_('Reader')}
        onPointerEnter={() => setAway(false)}
      >
        <button
          type='button'
          title={_('Go to Library')}
          aria-label={_('Go to Library')}
          onClick={onGoToLibrary}
        >
          <img src={withBasePath('/qbl-icon.svg')} alt='' className='h-6 w-6 rounded-[5px]' />
        </button>
        <button type='button' onClick={openIndex}>
          {_('Contents')}
        </button>
        <button type='button' className='qbl-peek-menu' onClick={openMenu}>
          ☰ {_('Menu')}
        </button>
      </div>
      {hint && (
        <div className='qbl-peek-hint' style={{ top: `${gridInsets.top + 60}px` }} role='status'>
          <span>{_('Tap the text or Menu to see the options: font, index, pages or scroll.')}</span>
          <button type='button' onClick={closeHint}>
            {_('Got it')}
          </button>
        </div>
      )}
    </>
  );
};

export default QblReaderPeek;
