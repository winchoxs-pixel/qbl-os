import React from 'react';
import { useRouter } from 'next/navigation';
import { useEnv } from '@/context/EnvContext';
import { useReaderStore } from '@/store/readerStore';
import { useBookData } from '@/store/bookDataStore';
import { useTranslation } from '@/hooks/useTranslation';
import { saveViewSettings } from '@/helpers/settings';
import { MAX_ZOOM_LEVEL, MIN_ZOOM_LEVEL, ZOOM_STEP } from '@/services/constants';
import { Insets } from '@/types/misc';

// For PDFs and other fixed pages, whose letters the font size doesn't reach:
// zoom buttons in view, beside the pinch, and for a PDF the way to read its
// text as a book. Shown with the reader's toolbars.
const QblPageZoom: React.FC<{ bookKey: string; gridInsets: Insets }> = ({
  bookKey,
  gridInsets,
}) => {
  const _ = useTranslation();
  const router = useRouter();
  const { envConfig } = useEnv();
  const { getView, getViewSettings } = useReaderStore();
  const bookData = useBookData(bookKey);
  const viewSettings = getViewSettings(bookKey);
  const zoomLevel = Math.round(viewSettings?.zoomLevel ?? 100);

  const setZoom = (level: number) => {
    const next = Math.min(Math.max(level, MIN_ZOOM_LEVEL), MAX_ZOOM_LEVEL);
    saveViewSettings(envConfig, bookKey, 'zoomLevel', next, true, true);
    getView(bookKey)?.renderer.setAttribute('scale-factor', next);
  };

  const book = bookData?.book;
  return (
    <div
      className='qbl-page-zoom'
      style={{ bottom: `${gridInsets.bottom + 72}px` }}
      role='group'
      aria-label={_('Page size')}
    >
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
      {book?.format === 'PDF' && (
        <button
          type='button'
          className='qbl-page-zoom-text'
          onClick={() => router.push(`/library?texto=${encodeURIComponent(book.hash)}`)}
        >
          Aa {_('Read as text')}
        </button>
      )}
    </div>
  );
};

export default QblPageZoom;
