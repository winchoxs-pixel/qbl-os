import { describe, expect, it } from 'vitest';

import { pageParagraphs, pdfTextChapters, type PdfTextPage } from '@/services/qblPdfText';

// Lines 14 units apart, a paragraph break as a wider gap.
const page = (...lines: (string | null)[]): PdfTextPage => {
  let y = 800;
  const items = [];
  for (const line of lines) {
    if (line === null) {
      y -= 14;
      continue;
    }
    items.push({ str: line, x: 72, y, height: 10, hasEOL: true });
    y -= 14;
  }
  return { items };
};

describe('pageParagraphs', () => {
  it('joins the lines of a paragraph and splits at a wider gap', () => {
    const paragraphs = pageParagraphs(
      page('Era una noche oscura', 'y tormentosa.', null, 'El conde llegó', 'tarde.'),
    );
    expect(paragraphs).toEqual(['Era una noche oscura y tormentosa.', 'El conde llegó tarde.']);
  });

  it('mends a word split with a hyphen and drops a page number', () => {
    expect(pageParagraphs(page('Una imagi-', 'nación viva.', '12'))).toEqual([
      'Una imaginación viva.',
    ]);
  });

  it('joins the pieces of one line', () => {
    const items = [
      { str: 'Hola', x: 72, y: 700, height: 10 },
      { str: 'mundo.', x: 110, y: 700, height: 10, hasEOL: true },
    ];
    expect(pageParagraphs({ items })).toEqual(['Hola mundo.']);
  });
});

describe('pdfTextChapters', () => {
  const part = (from: number, to: number) => `Páginas ${from}–${to}`;

  it('keeps a sentence that runs over the page break in one paragraph', () => {
    const chapters = pdfTextChapters(
      [page('Empieza una frase que'), page('sigue en la otra página.')],
      [],
      part,
    );
    expect(chapters).toHaveLength(1);
    expect(chapters[0]!.html).toContain('<p>Empieza una frase que sigue en la otra página.</p>');
  });

  it('follows the PDF outline when it has one', () => {
    const pages = [page('Prólogo.'), page('Uno.'), page('Dos.')];
    const chapters = pdfTextChapters(
      pages,
      [
        { title: 'Capítulo 1', pageIndex: 1 },
        { title: 'Capítulo 2', pageIndex: 2 },
      ],
      part,
    );
    expect(chapters.map((c) => c.title)).toEqual(['Páginas 1–1', 'Capítulo 1', 'Capítulo 2']);
  });

  it('escapes the text', () => {
    const [chapter] = pdfTextChapters([page('a < b & c.')], [], part);
    expect(chapter!.html).toContain('<p>a &lt; b &amp; c.</p>');
  });

  it('leaves out a header and a footer that repeat on every page', () => {
    const pages = [1, 2, 3, 4].map((n) =>
      page('DRÁCULA', null, `Texto de la página ${n}.`, null, `Bram Stoker · ${n}`),
    );
    const [chapter] = pdfTextChapters(pages, [], part);
    expect(chapter!.html).not.toContain('DRÁCULA');
    expect(chapter!.html).not.toContain('Bram Stoker');
    expect(chapter!.html).toContain('<p>Texto de la página 3.</p>');
  });

  it('keeps a title set larger than the text as a heading', () => {
    const items = [
      { str: 'Capítulo 1', x: 72, y: 760, height: 18, hasEOL: true },
      { str: 'Primera línea del texto', x: 72, y: 730, height: 10, hasEOL: true },
      { str: 'y la segunda.', x: 72, y: 716, height: 10, hasEOL: true },
    ];
    const [chapter] = pdfTextChapters([{ items }], [], part);
    expect(chapter!.html).toContain('<h3>Capítulo 1</h3>');
    expect(chapter!.html).toContain('<p>Primera línea del texto y la segunda.</p>');
  });

  it('gives nothing for pages without text', () => {
    expect(pdfTextChapters([{ items: [] }, { items: [] }], [], part)).toEqual([]);
  });
});

describe('pdfToTextEpub', () => {
  it('makes the EPUB with pdf.js 6, whose documents close through their loading task', async () => {
    const { vi } = await import('vitest');
    vi.doMock('@pdfjs/pdf.min.mjs', () => ({}));
    const configurePDFWorker = vi.fn(async () => {});
    vi.doMock('@/libs/document', () => ({ configurePDFWorker }));
    const line = 'Una línea de texto corrido para probar que el libro sale bien. ';
    const page = (n: number) => ({
      getTextContent: async () => ({
        items: Array.from({ length: 20 }, (_, i) => ({
          str: `${line}${n}.${i}`,
          transform: [1, 0, 0, 1, 72, 700 - i * 14],
          height: 11,
          hasEOL: true,
        })),
      }),
    });
    const destroy = vi.fn(async () => {});
    const doc = {
      numPages: 3,
      getPage: async (n: number) => page(n),
      getOutline: async () => null,
    };
    (globalThis as unknown as { pdfjsLib: unknown }).pdfjsLib = {
      GlobalWorkerOptions: { workerSrc: 'x' },
      getDocument: () => ({ promise: Promise.resolve(doc), destroy }),
    };
    vi.doMock('@/services/send/conversion/buildEpub', () => ({
      buildEpub: async () => new Blob(['epub']),
    }));
    const { pdfToTextEpub } = await import('@/services/qblPdfText');
    const file = await pdfToTextEpub(
      { openBookFile: async () => ({ file: new Blob(['%PDF']), filename: 'a', mimeType: 'b' }) },
      { format: 'PDF', title: 'Borrador', hash: 'h' } as never,
      { suffix: '(texto)', part: (a, b) => `${a}-${b}` },
    );
    expect(file.name).toBe('Borrador (texto).epub');
    expect(destroy).toHaveBeenCalled();
    // The worker is set up as for the reader, with the Safari polyfill.
    expect(configurePDFWorker).toHaveBeenCalled();
  });
});
