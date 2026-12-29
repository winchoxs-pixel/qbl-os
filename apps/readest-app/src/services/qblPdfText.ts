import type { Book } from '@/types/book';
import type { AppService } from '@/types/system';
import type { EpubChapter } from '@/services/send/conversion/types';
import { withBasePath } from '@/utils/basePath';

// "Read as text" for a PDF: its text, without the page layout, as an EPUB that
// the reader shows like any book (font size, margins, skin colors). A PDF made
// of scanned images has no text to take.

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  height: number;
  hasEOL?: boolean;
}

export interface PdfTextPage {
  items: PdfTextItem[];
}

export interface PdfTextOutlineEntry {
  title: string;
  pageIndex: number;
}

interface Line {
  text: string;
  y: number;
  height: number;
}

const SENTENCE_END = /[.!?»”"…:)\]]$/;
/** Marks a paragraph that is a title, set larger than the text around it. */
export const HEADING = '\u0001';

const toLines = (items: PdfTextItem[]) => {
  const lines: Line[] = [];
  let current: Line | null = null;
  for (const item of items) {
    const sameLine =
      current && Math.abs(item.y - current.y) < Math.max(2, (item.height || current.height) * 0.5);
    if (!current || !sameLine) {
      if (current && current.text.trim()) lines.push(current);
      current = { text: item.str, y: item.y, height: item.height };
    } else {
      const glue = current.text.endsWith(' ') || item.str.startsWith(' ') ? '' : ' ';
      current.text += item.str && current.text ? glue + item.str : item.str;
    }
    if (item.hasEOL) {
      if (current.text.trim()) lines.push(current);
      current = null;
    }
  }
  if (current && current.text.trim()) lines.push(current);
  return lines
    .map((line) => ({ ...line, text: line.text.replace(/\s+/g, ' ').trim() }))
    .filter((line) => line.text && !/^\d{1,4}$/.test(line.text));
};

const median = (values: number[]) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
};

const joinLine = (paragraph: string, line: string) => {
  if (!paragraph) return line;
  // A word split across lines with a hyphen: "imagi-" + "nación".
  if (/[A-Za-zÀ-ÿ]-$/.test(paragraph) && /^[a-zà-ÿ]/.test(line)) {
    return paragraph.slice(0, -1) + line;
  }
  return `${paragraph} ${line}`;
};

// A running header or footer: the same words at the top or the bottom of many
// pages, its page number aside ("Drácula · 12", "Capítulo III  45").
const signature = (text: string) =>
  text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
const EDGE_LINES = 2;

const edgeCount = (length: number) => (length > EDGE_LINES * 2 + 1 ? EDGE_LINES : 1);
const isEdge = (i: number, length: number) =>
  i < edgeCount(length) || i >= length - edgeCount(length);
const edges = <T>(lines: T[]) => lines.filter((_, i) => isEdge(i, lines.length));

/** Header and footer lines that repeat on many pages. */
export const runningLines = (pages: PdfTextPage[]): Set<string> => {
  const counts = new Map<string, number>();
  for (const page of pages) {
    const seen = new Set(edges(toLines(page.items)).map((line) => signature(line.text)));
    for (const key of seen) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const needed = Math.max(3, Math.ceil(pages.length * 0.6));
  return new Set([...counts].filter(([, count]) => count >= needed).map(([key]) => key));
};

/** The paragraphs of each page, from the positioned text items pdf.js gives. */
export const pageParagraphs = (page: PdfTextPage, running: Set<string> = new Set()): string[] => {
  const all = toLines(page.items);
  const lines = all.filter(
    (line, i) => !(isEdge(i, all.length) && running.has(signature(line.text))),
  );
  const gaps = lines.slice(1).map((line, i) => Math.abs(lines[i]!.y - line.y));
  const usual = median(gaps.filter((gap) => gap > 0));
  const bodyHeight = median(lines.map((line) => line.height).filter((height) => height > 0));
  const isHeading = (line: Line) =>
    lines.length >= 3 && bodyHeight > 0 && line.height > bodyHeight * 1.3 && line.text.length < 120;
  const paragraphs: string[] = [];
  let paragraph = '';
  lines.forEach((line, i) => {
    if (isHeading(line)) {
      if (paragraph) paragraphs.push(paragraph);
      paragraph = '';
      const previous = paragraphs[paragraphs.length - 1];
      // A title set on two lines stays one title.
      if (previous?.startsWith(HEADING) && i > 0 && isHeading(lines[i - 1]!)) {
        paragraphs[paragraphs.length - 1] = `${previous} ${line.text}`;
      } else {
        paragraphs.push(HEADING + line.text);
      }
      return;
    }
    const gap = i === 0 ? 0 : Math.abs(lines[i - 1]!.y - line.y);
    const breaks =
      i > 0 &&
      ((usual > 0 && gap > usual * 1.45) || (SENTENCE_END.test(paragraph) && gap > usual * 1.15));
    if (breaks && paragraph) {
      paragraphs.push(paragraph);
      paragraph = '';
    }
    paragraph = joinLine(paragraph, line.text);
  });
  if (paragraph) paragraphs.push(paragraph);
  return paragraphs;
};

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const PAGES_PER_PART = 10;

/** Chapters from the pages: by the PDF's own outline, or every ten pages. */
export const pdfTextChapters = (
  pages: PdfTextPage[],
  outline: PdfTextOutlineEntry[],
  partTitle: (from: number, to: number) => string,
): EpubChapter[] => {
  const starts = outline
    .filter((entry) => entry.pageIndex >= 0 && entry.pageIndex < pages.length)
    .sort((a, b) => a.pageIndex - b.pageIndex)
    .filter((entry, i, all) => i === 0 || entry.pageIndex > all[i - 1]!.pageIndex);
  const ranges =
    starts.length > 1
      ? [
          ...(starts[0]!.pageIndex > 0
            ? [{ title: partTitle(1, starts[0]!.pageIndex), from: 0, to: starts[0]!.pageIndex }]
            : []),
          ...starts.map((entry, i) => ({
            title: entry.title,
            from: entry.pageIndex,
            to: starts[i + 1]?.pageIndex ?? pages.length,
          })),
        ]
      : Array.from({ length: Math.ceil(pages.length / PAGES_PER_PART) }, (_, i) => ({
          title: partTitle(
            i * PAGES_PER_PART + 1,
            Math.min((i + 1) * PAGES_PER_PART, pages.length),
          ),
          from: i * PAGES_PER_PART,
          to: Math.min((i + 1) * PAGES_PER_PART, pages.length),
        }));

  const running = runningLines(pages);
  const chapters: EpubChapter[] = [];
  let carry = '';
  for (const range of ranges) {
    const paragraphs: string[] = [];
    for (let p = range.from; p < range.to; p++) {
      const found = pageParagraphs(pages[p]!, running);
      if (found.length === 0) continue;
      // A sentence that runs over the page break stays one paragraph.
      if (carry && !found[0]!.startsWith(HEADING)) found[0] = joinLine(carry, found[0]!);
      else if (carry) paragraphs.push(carry);
      carry = '';
      const last = found[found.length - 1]!;
      if (p < range.to - 1 && !last.startsWith(HEADING) && !SENTENCE_END.test(last)) {
        carry = found.pop()!;
      }
      paragraphs.push(...found);
    }
    if (carry) {
      paragraphs.push(carry);
      carry = '';
    }
    if (paragraphs.length === 0) continue;
    chapters.push({
      title: range.title,
      html:
        `<h2>${escapeHtml(range.title)}</h2>\n` +
        paragraphs
          .map((text) =>
            text.startsWith(HEADING)
              ? `<h3>${escapeHtml(text.slice(1))}</h3>`
              : `<p>${escapeHtml(text)}</p>`,
          )
          .join('\n'),
    });
  }
  return chapters;
};

export class QblPdfTextError extends Error {
  constructor(readonly code: 'no-text' | 'not-pdf') {
    super(code);
  }
}

type PdfJs = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (options: Record<string, unknown>) => {
    promise: Promise<PdfDocument>;
    destroy?: () => Promise<void>;
  };
};
type PdfDocument = {
  numPages: number;
  getPage: (n: number) => Promise<{
    getTextContent: () => Promise<{
      items: { str?: string; transform?: number[]; height?: number; hasEOL?: boolean }[];
    }>;
    cleanup?: () => void;
  }>;
  getOutline: () => Promise<{ title: string; dest: unknown }[] | null>;
  getDestination: (name: string) => Promise<unknown[] | null>;
  getPageIndex: (ref: unknown) => Promise<number>;
  destroy?: () => Promise<void>;
};

const loadPdfJs = async (): Promise<PdfJs> => {
  await import('@pdfjs/pdf.min.mjs');
  // The same worker the reader uses: on older Safari (iPhone) the plain
  // pdf.js 6 worker fails without a polyfill and every page comes back
  // empty, so the text could not be taken out of any PDF there.
  const { installReadableStreamIterator } = await import('@/utils/polyfill');
  installReadableStreamIterator();
  const { configurePDFWorker } = await import('@/libs/document');
  await configurePDFWorker();
  const pdfjs = (globalThis as unknown as { pdfjsLib: PdfJs }).pdfjsLib;
  const src = pdfjs.GlobalWorkerOptions.workerSrc;
  if (!src || src === './pdf.worker.mjs') {
    pdfjs.GlobalWorkerOptions.workerSrc = withBasePath('/vendor/pdfjs/pdf.worker.min.mjs');
  }
  return pdfjs;
};

const outlineEntries = async (pdf: PdfDocument): Promise<PdfTextOutlineEntry[]> => {
  try {
    const outline = (await pdf.getOutline()) ?? [];
    const entries: PdfTextOutlineEntry[] = [];
    for (const item of outline) {
      const dest = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest;
      if (!Array.isArray(dest) || !dest[0]) continue;
      entries.push({ title: item.title.trim(), pageIndex: await pdf.getPageIndex(dest[0]) });
    }
    return entries;
  } catch {
    return [];
  }
};

/** Builds the text-only EPUB of a PDF in the library. */
export const pdfToTextEpub = async (
  appService: Pick<AppService, 'openBookFile'>,
  book: Book,
  labels: { suffix: string; part: (from: number, to: number) => string },
  onProgress?: (done: number, total: number) => void,
): Promise<File> => {
  if (book.format !== 'PDF') throw new QblPdfTextError('not-pdf');
  const { file } = await appService.openBookFile(book);
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: withBasePath('/vendor/pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: withBasePath('/vendor/pdfjs/standard_fonts/'),
    isEvalSupported: false,
  });
  const pdf = await task.promise;
  try {
    const pages: PdfTextPage[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      pages.push({
        items: content.items
          .filter((item) => typeof item.str === 'string')
          .map((item) => ({
            str: item.str!,
            x: item.transform?.[4] ?? 0,
            y: item.transform?.[5] ?? 0,
            height: item.height ?? 0,
            hasEOL: item.hasEOL,
          })),
      });
      page.cleanup?.();
      onProgress?.(n, pdf.numPages);
    }
    const chapters = pdfTextChapters(pages, await outlineEntries(pdf), labels.part);
    const letters = chapters.reduce((sum, chapter) => sum + chapter.html.length, 0);
    if (chapters.length === 0 || letters < Math.max(400, pdf.numPages * 40)) {
      throw new QblPdfTextError('no-text');
    }
    const { buildEpub } = await import('@/services/send/conversion/buildEpub');
    const title = `${book.title} ${labels.suffix}`;
    const blob = await buildEpub(chapters, {
      title,
      author: book.author,
      language: book.primaryLanguage || 'es',
      identifier: `qbl-text-${book.hash}`,
    });
    const safe = title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'libro';
    return new File([blob], `${safe}.epub`, { type: 'application/epub+zip' });
  } finally {
    // pdf.js 6 closes a document through its loading task; a failure to
    // close must not lose the book that was just made.
    (task.destroy ?? pdf.destroy)?.call(task.destroy ? task : pdf)?.catch?.(() => {});
  }
};
