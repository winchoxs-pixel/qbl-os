import { afterEach, describe, expect, it } from 'vitest';
import { installReadableStreamIterator } from '@/utils/polyfill';

// iOS 18 WebKit has no async iterator on ReadableStream, and pdf.js 6 reads a
// page's text with `for await` over one.
describe('installReadableStreamIterator', () => {
  const proto = ReadableStream.prototype as unknown as Record<PropertyKey, unknown>;
  const original = Object.getOwnPropertyDescriptor(proto, Symbol.asyncIterator);
  afterEach(() => {
    if (original) Object.defineProperty(proto, Symbol.asyncIterator, original);
  });

  it('lets `for await` read a stream where the browser cannot', async () => {
    delete proto[Symbol.asyncIterator];
    expect(typeof proto[Symbol.asyncIterator]).not.toBe('function');
    installReadableStreamIterator();
    const stream = new ReadableStream<number>({
      start(controller) {
        [1, 2, 3].forEach((n) => controller.enqueue(n));
        controller.close();
      },
    });
    const seen: number[] = [];
    for await (const n of stream as unknown as AsyncIterable<number>) seen.push(n);
    expect(seen).toEqual([1, 2, 3]);
    // The lock is released, so the stream can be read again.
    expect(stream.locked).toBe(false);
  });
});
