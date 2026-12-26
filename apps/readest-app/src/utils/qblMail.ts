// Mail that QBL-OS sends to an e-reader's own address (Send to Kindle,
// Send-to-PocketBook). Shared by the browser and the /api/qbl/send function.

// Only e-reader inboxes: the function is no general mail relay, and these
// inboxes take mail only from senders their owner approved.
export const QBL_MAIL_DOMAINS = ['kindle.com', 'free.kindle.com', 'kindle.cn', 'pbsync.com'];

// Vercel takes request bodies up to 4.5 MB, so a book up to 4 MB goes by mail.
export const QBL_MAIL_MAX_BYTES = 4 * 1024 * 1024;

// What Kindle's and PocketBook's mail import accept.
export const QBL_MAIL_EXTENSIONS = [
  'epub',
  'pdf',
  'txt',
  'doc',
  'docx',
  'rtf',
  'htm',
  'html',
  'fb2',
  'mobi',
  'djvu',
];

export const isQblMailRecipient = (address: string) => {
  const match = /^[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+)$/.exec(address.trim());
  return !!match && QBL_MAIL_DOMAINS.includes(match[1]!.toLowerCase());
};

export const qblMailExtension = (filename: string) =>
  (filename.split('.').pop() ?? '').toLowerCase();

const base64 = (bytes: Uint8Array) => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

const utf8Base64 = (text: string) => base64(new TextEncoder().encode(text));

const wrap = (text: string, width = 76) =>
  text.match(new RegExp(`.{1,${width}}`, 'g'))?.join('\r\n') ?? '';

// RFC 2047 for a header with any non-ASCII character.
const encodeHeader = (text: string) =>
  // eslint-disable-next-line no-control-regex
  /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${utf8Base64(text)}?=`;

const asciiFilename = (filename: string) =>
  filename
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/["\\]/g, '')
    .trim() || 'libro';

export interface QblMail {
  from: string;
  to: string;
  subject: string;
  text: string;
  filename: string;
  mimeType: string;
  content: Uint8Array;
  boundary?: string;
}

/** A multipart/mixed message with one text part and the book attached. */
export const buildQblMail = ({
  from,
  to,
  subject,
  text,
  filename,
  mimeType,
  content,
  boundary = `qbl-${Math.random().toString(36).slice(2)}`,
}: QblMail) =>
  [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodeHeader(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap(utf8Base64(text)),
    '',
    `--${boundary}`,
    `Content-Type: ${mimeType}; name="${asciiFilename(filename)}"`,
    `Content-Disposition: attachment; filename="${asciiFilename(filename)}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'Content-Transfer-Encoding: base64',
    '',
    wrap(base64(content)),
    '',
    `--${boundary}--`,
    '',
  ].join('\r\n');
