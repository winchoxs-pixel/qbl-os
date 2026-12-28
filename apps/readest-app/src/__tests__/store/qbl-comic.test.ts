import { beforeEach, describe, expect, it } from 'vitest';
import type { BookDoc } from '@/libs/document';
import type { ViewSettings } from '@/types/book';
import {
  comicPageSettings,
  detectComic,
  isQblComic,
  useQblComicStore,
} from '@/store/qblComicStore';

const pdf = (textPerPage: (i: number) => string, pages = 20) =>
  ({
    sections: Array.from({ length: pages }, (_, i) => ({
      createDocument: async () =>
        new DOMParser().parseFromString(
          `<div class="textLayer">${textPerPage(i)}</div>`,
          'text/html',
        ),
    })),
  }) as unknown as BookDoc;

describe('QBL-OS comic mode', () => {
  beforeEach(() => useQblComicStore.setState({ detected: {} }));

  it('takes a CBZ for a comic and an EPUB for a book', async () => {
    expect(await detectComic('CBZ', {} as BookDoc)).toBe(true);
    expect(await detectComic('EPUB', {} as BookDoc)).toBe(false);
  });

  it('tells a PDF of pictures from a PDF of text', async () => {
    expect(
      await detectComic(
        'PDF',
        pdf(() => ''),
      ),
    ).toBe(true);
    expect(
      await detectComic(
        'PDF',
        pdf(() => 'Una línea de texto. '.repeat(20)),
      ),
    ).toBe(false);
  });

  it("lets the reader's choice win over what the book looked like", () => {
    useQblComicStore.getState().setDetected('k', true);
    expect(isQblComic('k', {})).toBe(true);
    expect(isQblComic('k', { qblComic: false })).toBe(false);
    expect(isQblComic('other', { qblComic: true })).toBe(true);
    expect(isQblComic('other', {})).toBe(false);
  });

  it('keeps the skin tint off a comic page', () => {
    const vs = { applyThemeToPDF: true, overrideColor: true, invertImgColorInDark: true };
    expect(comicPageSettings(vs as ViewSettings)).toMatchObject({
      applyThemeToPDF: false,
      overrideColor: false,
      invertImgColorInDark: false,
    });
  });
});
