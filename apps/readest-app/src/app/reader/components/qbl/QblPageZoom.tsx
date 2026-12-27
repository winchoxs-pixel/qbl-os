import React from 'react';
import { qblTrack } from '@/services/qblAnalytics';
import { useRouter } from 'next/navigation';
import { useEnv } from '@/context/EnvContext';
import { useReaderStore } from '@/store/readerStore';
import { useBookData } from '@/store/bookDataStore';
import { useTranslation } from '@/hooks/useTranslation';
import { saveViewSettings } from '@/helpers/settings';
import { MAX_ZOOM_LEVEL, MIN_ZOOM_LEVEL, ZOOM_STEP } from '@/services/constants';
import { Insets } from '@/types/misc';
import { eventDispatcher } from '@/utils/event';
import { getStyles } from '@/utils/style';
import { getCurrentRendererLayout } from '@/hooks/useDuoPose';
import { applyPageTurnAttributes } from '@/app/reader/hooks/useCapturedTurn';
import { isQblComic, useQblComicStore } from '@/store/qblComicStore';

// Shown with the reader's toolbars: Download for every book, and for PDFs
// and other fixed pages, whose letters the font size doesn't reach, zoom
// buttons beside the pinch and, for a PDF, the way to read its text as a book.
const QblPageZoom: React.FC<{ bookKey: string; gridInsets: Insets }> = ({
  bookKey,
  gridInsets,
}) => {
  const _ = useTranslation();
  const router = useRouter();
  const { envConfig, appService } = useEnv();
  const { getView, getViewSettings, setViewSettings } = useReaderStore();
  const bookData = useBookData(bookKey);
  const viewSettings = getViewSettings(bookKey);
  const zoomLevel = Math.round(viewSettings?.zoomLevel ?? 100);

  const setZoom = (level: number) => {
    const next = Math.min(Math.max(level, MIN_ZOOM_LEVEL), MAX_ZOOM_LEVEL);
    saveViewSettings(envConfig, bookKey, 'zoomLevel', next, true, true);
    getView(bookKey)?.renderer.setAttribute('scale-factor', next);
  };

  const book = bookData?.book;
  const isFixed = !!bookData?.isFixedLayout;

  // Pages or one long scroll, as on a Kindle. The choice holds for every book.
  const setScrolled = async (scrolled: boolean) => {
    const settings = getViewSettings(bookKey);
    if (!settings || settings.scrolled === scrolled) return;
    await saveViewSettings(envConfig, bookKey, 'scrolled', scrolled, false, false);
    qblTrack('reading_mode_changed', { mode: scrolled ? 'scroll' : 'pages' });
    const view = getView(bookKey);
    if (!view) return;
    view.renderer.setAttribute('flow', scrolled ? 'scrolled' : 'paginated');
    view.renderer.setAttribute(
      'max-inline-size',
      `${getCurrentRendererLayout(settings).maxInlineSize}px`,
    );
    view.renderer.setStyles?.(getStyles(settings));
    applyPageTurnAttributes(view, settings, isFixed);
    setViewSettings(bookKey, settings);
  };
  const scrolled = !!viewSettings?.scrolled;

  // Comic mode: on by itself for books of pictures, switchable by hand.
  useQblComicStore((s) => s.detected[bookKey]);
  const comic = isFixed && isQblComic(bookKey, viewSettings);
  const toggleComic = () => {
    saveViewSettings(envConfig, bookKey, 'qblComic', !comic, true, true);
    qblTrack('comic_mode_changed', { on: !comic });
  };

  const download = async () => {
    if (!book) return;
    const ok = await appService?.exportBook(book).catch(() => false);
    eventDispatcher.dispatch('toast', {
      type: ok ? 'info' : 'error',
      message: ok ? _('The book is in your downloads.') : _('The book file could not be saved.'),
    });
  };

  return (
    <div
      className='qbl-page-zoom'
      style={{ bottom: `${gridInsets.bottom + 72}px` }}
      role='group'
      aria-label={_('Book actions')}
    >
      <button
        type='button'
        className='qbl-page-zoom-download'
        aria-label={_('Download')}
        title={_('Download')}
        onClick={download}
      >
        ↓
      </button>
      {!isFixed && (
        <div className='qbl-page-mode' role='radiogroup' aria-label={_('How to read')}>
          <button
            type='button'
            role='radio'
            aria-checked={!scrolled}
            className={scrolled ? '' : 'qbl-on'}
            onClick={() => setScrolled(false)}
          >
            {_('Pages')}
          </button>
          <button
            type='button'
            role='radio'
            aria-checked={scrolled}
            className={scrolled ? 'qbl-on' : ''}
            onClick={() => setScrolled(true)}
          >
            {_('Scroll')}
          </button>
        </div>
      )}
      {isFixed && (
        <>
          <button
            type='button'
            aria-label={_('Zoom Out')}
            title={_('Zoom Out')}
            onClick={() => setZoom(zoomLevel - ZOOM_STEP * 2)}
          >
            −
          </button>
          <button
            type='button'
            className='qbl-num'
            aria-label={_('Fit the page')}
            title={_('Fit the page')}
            onClick={() => setZoom(100)}
          >
            {zoomLevel}%
          </button>
          <button
            type='button'
            aria-label={_('Zoom In')}
            title={_('Zoom In')}
            onClick={() => setZoom(zoomLevel + ZOOM_STEP * 2)}
          >
            +
          </button>
          <button
            type='button'
            aria-pressed={comic}
            className={comic ? 'qbl-on' : ''}
            title={_('Comic mode: the pages keep their colours and fit the screen')}
            onClick={toggleComic}
          >
            {_('Comic')}
          </button>
        </>
      )}
      {book?.format === 'PDF' && !comic && (
        <button
          type='button'
          className='qbl-page-zoom-text'
          onClick={() => router.push(`/library?texto=${encodeURIComponent(book.hash)}`)}
        >
          Aa {_('Convert to EPUB')}
        </button>
      )}
    </div>
  );
};

export default QblPageZoom;
