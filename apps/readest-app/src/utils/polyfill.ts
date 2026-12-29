// A groupBy polyfill for foliate-js
Object.groupBy ??= (iterable, callbackfn) => {
  const obj = Object.create(null);
  let i = 0;
  for (const value of iterable) {
    const key = callbackfn(value, i++);
    if (key in obj) {
      obj[key].push(value);
    } else {
      obj[key] = [value];
    }
  }
  return obj;
};

Map.groupBy ??= (iterable, callbackfn) => {
  const map = new Map();
  let i = 0;
  for (const value of iterable) {
    const key = callbackfn(value, i++),
      list = map.get(key);
    if (list) {
      list.push(value);
    } else {
      map.set(key, [value]);
    }
  }
  return map;
};

// pdf.js 6 reads a page's text with `for await` over a ReadableStream, which
// WebKit before Safari 26 cannot iterate (every browser on an iPhone with
// iOS 18). Without this, taking the text out of a PDF fails there with a
// TypeError.
export const installReadableStreamIterator = () => {
  if (typeof ReadableStream === 'undefined') return;
  const proto = ReadableStream.prototype as ReadableStream & {
    [Symbol.asyncIterator]?: unknown;
    values?: unknown;
  };
  if (typeof proto[Symbol.asyncIterator] === 'function') return;
  async function* values<T>(this: ReadableStream<T>) {
    const reader = this.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        yield value;
      }
    } finally {
      reader.releaseLock();
    }
  }
  Object.defineProperty(proto, Symbol.asyncIterator, {
    configurable: true,
    writable: true,
    value: values,
  });
  if (typeof proto.values !== 'function') {
    Object.defineProperty(proto, 'values', { configurable: true, writable: true, value: values });
  }
};
installReadableStreamIterator();
