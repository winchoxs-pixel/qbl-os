import { describe, expect, it } from 'vitest';
import { bareTocNumber, headingAfter, nameBareTocItems } from '@/services/nav/qblNames';
import type { BookDoc, TOCItem } from '@/libs/document';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('QBL-OS chapter names', () => {
  it('spots chapters listed only by number', () => {
    expect(bareTocNumber('1.')).toBe('1');
    expect(bareTocNumber(' IV ')).toBe('IV');
    expect(bareTocNumber('Chapter 2')).toBeNull();
    expect(bareTocNumber('1. The Horror')).toBeNull();
  });

  it('finds the title under the number', () => {
    const doc = parse('<h2>I.</h2><h3>The Old Farm</h3><p>Text</p>');
    expect(headingAfter(doc)).toBe('The Old Farm');
    expect(headingAfter(parse('<h2>II. The Hill</h2>'))).toBe('The Hill');
    expect(headingAfter(parse('<h2>III</h2><p>Only text</p>'))).toBeNull();
  });

  it('names chapters, but not with a title every chapter repeats', async () => {
    const pages: Record<string, string> = {
      a: '<h1>Dunwich</h1><h2>1.</h2><h3>Arrival</h3>',
      b: '<h1>Dunwich</h1><h2>2.</h2>',
      c: '<h1>Dunwich</h1><h2>3.</h2>',
    };
    const toc: TOCItem[] = ['a', 'b', 'c'].map(
      (id, i) => ({ id: i, label: `${i + 1}.`, href: id }) as TOCItem,
    );
    const bookDoc = {
      sections: Object.keys(pages).map((id) => ({
        id,
        createDocument: async () => parse(pages[id]!),
      })),
      splitTOCHref: (href: string) => [href, undefined],
    } as unknown as BookDoc;
    await nameBareTocItems(bookDoc, toc);
    expect(toc.map((t) => t.label)).toEqual(['1. Arrival', '2.', '3.']);
  });
});
