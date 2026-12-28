import { create } from 'zustand';
import { BookDoc } from '@/libs/document';
import { ViewSettings } from '@/types/book';

/**
 * QBL-OS comic mode: for books made of pictures (CBZ, or a PDF of scanned
 * pages with no text) the pages keep their own colours, fit the width on a
 * phone and turn with a tap or a swipe. It comes on by itself and the reader
 * can switch it either way, per book.
 */
interface QblComicState {
  // What the book looked like: made of pictures or not, per book key.
  detected: Record<string, boolean>;
  setDetected: (bookKey: string, isComic: boolean) => void;
}

export const useQblComicStore = create<QblComicState>((set) => ({
  detected: {},
  setDetected: (bookKey, isComic) =>
    set((state) => ({ detected: { ...state.detected, [bookKey]: isComic } })),
}));

// The reader's own choice wins; otherwise what the book looked like.
export const isQblComic = (bookKey: string, viewSettings?: Partial<ViewSettings> | null) => {
  const chosen = viewSettings?.qblComic;
  if (typeof chosen === 'boolean') return chosen;
  return !!useQblComicStore.getState().detected[bookKey];
};

// Page settings for a comic: the skin's tint stays off the pictures.
export const comicPageSettings = (vs: ViewSettings): ViewSettings => ({
  ...vs,
  applyThemeToPDF: false,
  overrideColor: false,
  invertImgColorInDark: false,
});

const TEXT_PER_PAGE = 60;

// A PDF is a comic when the pages looked at hold almost no text.
export const detectComic = async (format: string | undefined, bookDoc: BookDoc) => {
  if (format === 'CBZ') return true;
  if (format !== 'PDF') return false;
  const sections = bookDoc.sections ?? [];
  if (sections.length === 0) return false;
  const picks = Array.from(
    new Set([0.1, 0.35, 0.6, 0.85].map((f) => Math.floor(sections.length * f))),
  );
  let imagePages = 0;
  for (const index of picks) {
    const doc = await sections[index]?.createDocument?.().catch(() => null);
    const text = (doc?.querySelector('.textLayer')?.textContent ?? '').replace(/\s+/g, '');
    if (text.length < TEXT_PER_PAGE) imagePages++;
  }
  return imagePages * 2 > picks.length;
};
