import { describe, expect, it } from 'vitest';

import { buildQblMail, isQblMailRecipient } from '@/utils/qblMail';

describe('isQblMailRecipient', () => {
  it('takes only e-reader inboxes', () => {
    expect(isQblMailRecipient('lector_1@kindle.com')).toBe(true);
    expect(isQblMailRecipient('Lector@Kindle.com')).toBe(true);
    expect(isQblMailRecipient('lector@pbsync.com')).toBe(true);
    expect(isQblMailRecipient('lector@gmail.com')).toBe(false);
    expect(isQblMailRecipient('a@kindle.com.evil.net')).toBe(false);
    expect(isQblMailRecipient('a@kindle.com, b@gmail.com')).toBe(false);
  });
});

describe('buildQblMail', () => {
  const mail = buildQblMail({
    from: 'libros@example.com',
    to: 'lector@kindle.com',
    subject: 'Drácula\r\nBcc: someone@example.com',
    text: 'Hola',
    filename: 'Drácula.epub',
    mimeType: 'application/epub+zip',
    content: new Uint8Array([1, 2, 3]),
    boundary: 'b1',
  });

  it('keeps a subject with line breaks in one encoded header', () => {
    expect(mail).not.toMatch(/^Bcc:/m);
    expect(mail).toMatch(/^Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/m);
  });

  it('attaches the book with its name', () => {
    expect(mail).toContain(
      `Content-Disposition: attachment; filename="Dracula.epub"; filename*=UTF-8''${encodeURIComponent('Drácula.epub')}`,
    );
    expect(mail).toContain('AQID');
    expect(mail.endsWith('--b1--\r\n')).toBe(true);
  });

  it('is plain ASCII', () => {
    // eslint-disable-next-line no-control-regex
    expect(/^[\x00-\x7f]*$/.test(mail)).toBe(true);
  });
});
