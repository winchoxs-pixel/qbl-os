import { BookDoc, TOCItem } from '@/libs/document';
import { runWithConcurrency } from '@/utils/concurrency';

// QBL-OS: some books list their chapters as "1.", "II" and nothing more,
// which leaves the reader guessing. Where the chapter's own page carries a
// title under its number, the index shows "1. The title".

const BARE = /^\s*([0-9]+|[ivxlcdm]+)\s*[.):-]?\s*$/i;

export const bareTocNumber = (label: string | undefined): string | null => {
  if (!label) return null;
  const match = label.match(BARE);
  return match ? match[1]! : null;
};

const clean = (text: string | null | undefined) => (text || '').replace(/\s+/g, ' ').trim();

// The first heading after the chapter's start that says more than a number.
export const headingAfter = (doc: Document, fragmentId?: string): string | null => {
  const start = fragmentId ? doc.getElementById(fragmentId) : null;
  const headings = Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6'));
  const from = start
    ? headings.filter(
        (h) =>
          h === start ||
          start.contains(h) ||
          !!(start.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING),
      )
    : headings;
  const first = from.slice(0, 4);
  // A heading that is only the number: the title, if any, is the next one.
  const numberAt = first.findIndex((h) => bareTocNumber(clean(h.textContent)));
  const candidates = numberAt >= 0 ? from.slice(numberAt + 1, numberAt + 2) : first.slice(0, 3);
  for (const heading of candidates) {
    const text = clean(heading.textContent);
    if (!text || bareTocNumber(text)) continue;
    // "I. The Horror" in one heading: keep what follows the number.
    const rest = text.replace(/^\s*([0-9]+|[ivxlcdm]+)\s*[.):-]\s+/i, '');
    if (rest.length >= 2 && rest.length <= 100) return rest;
    return null;
  }
  return null;
};

export const nameBareTocItems = async (bookDoc: BookDoc, items: TOCItem[]): Promise<void> => {
  const bare: TOCItem[] = [];
  const walk = (list: TOCItem[]) => {
    for (const item of list) {
      if (item.href && bareTocNumber(item.label)) bare.push(item);
      if (item.subitems) walk(item.subitems);
    }
  };
  walk(items);
  if (bare.length === 0 || bare.length > 400) return;

  const sections = new Map((bookDoc.sections ?? []).map((s) => [s.id, s]));
  const outcomes = await runWithConcurrency(bare, 4, async (item) => {
    const [sectionId, fragmentId] = bookDoc.splitTOCHref(item.href!) as [
      string | undefined,
      string | undefined,
    ];
    const section = sectionId ? sections.get(sectionId) : undefined;
    if (!section?.createDocument) return null;
    const doc = await section.createDocument();
    return headingAfter(doc, fragmentId);
  });

  const found = new Map<TOCItem, string>();
  outcomes.forEach((outcome, i) => {
    if ('result' in outcome && outcome.result) found.set(bare[i]!, outcome.result);
  });
  // A title that repeats on many chapters is the book's own title, not theirs.
  const counts = new Map<string, number>();
  for (const name of found.values()) counts.set(name, (counts.get(name) ?? 0) + 1);
  for (const [item, name] of found) {
    if ((counts.get(name) ?? 0) > 1) continue;
    item.label = `${clean(item.label).replace(/[.):-]$/, '')}. ${name}`;
  }
};
