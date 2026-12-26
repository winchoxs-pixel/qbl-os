import type { NextApiRequest, NextApiResponse } from 'next';
import { AwsClient } from 'aws4fetch';
import {
  QBL_MAIL_EXTENSIONS,
  QBL_MAIL_MAX_BYTES,
  buildQblMail,
  isQblMailRecipient,
  qblMailExtension,
} from '@/utils/qblMail';

// Sends a book to an e-reader's mail address (Kindle, PocketBook) through
// Amazon SES. The book passes through in memory and is never stored.
//
// GET  → { enabled, from }: whether mail is set up on this deployment.
// POST → the book's bytes as the body, with headers
//        X-QBL-To (the e-reader address), X-QBL-Filename and X-QBL-Title
//        (both URI-encoded).
//
// Set up on Vercel with QBL_SES_REGION, QBL_SES_ACCESS_KEY_ID,
// QBL_SES_SECRET_ACCESS_KEY and QBL_MAIL_FROM. Without them nothing is sent.

export const config = { api: { bodyParser: false } };

const SENDS_PER_HOUR = 6;
const HOUR = 60 * 60 * 1000;
// Best effort: each function instance keeps its own count.
const sends = new Map<string, { count: number; until: number }>();

const mailConfig = () => {
  const region = process.env['QBL_SES_REGION'];
  const accessKeyId = process.env['QBL_SES_ACCESS_KEY_ID'];
  const secretAccessKey = process.env['QBL_SES_SECRET_ACCESS_KEY'];
  const from = process.env['QBL_MAIL_FROM'];
  if (!region || !accessKeyId || !secretAccessKey || !from) return null;
  return { region, accessKeyId, secretAccessKey, from };
};

const clientKey = (req: NextApiRequest) => {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '')
    .split(',')[0]
    ?.trim();
  return forwarded || req.socket.remoteAddress || 'unknown';
};

const allow = (key: string, now = Date.now()) => {
  const entry = sends.get(key);
  if (!entry || entry.until < now) {
    sends.set(key, { count: 1, until: now + HOUR });
    return true;
  }
  if (entry.count >= SENDS_PER_HOUR) return false;
  entry.count++;
  return true;
};

const readBody = async (req: NextApiRequest, limit: number) => {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes =
      typeof chunk === 'string' ? new TextEncoder().encode(chunk) : (chunk as Uint8Array);
    size += bytes.length;
    if (size > limit) return null;
    chunks.push(bytes);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
};

const header = (req: NextApiRequest, name: string) => {
  try {
    return decodeURIComponent(String(req.headers[name] ?? '')).trim();
  } catch {
    return '';
  }
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const mail = mailConfig();

  if (req.method === 'GET') {
    return res.status(200).json({ enabled: !!mail, from: mail?.from ?? null });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method' });
  }
  if (!mail) return res.status(503).json({ error: 'not-configured' });

  const to = header(req, 'x-qbl-to');
  const filename = header(req, 'x-qbl-filename').slice(0, 180);
  const title = header(req, 'x-qbl-title').slice(0, 200) || filename;
  if (!isQblMailRecipient(to)) return res.status(400).json({ error: 'recipient' });
  if (!filename || !QBL_MAIL_EXTENSIONS.includes(qblMailExtension(filename))) {
    return res.status(400).json({ error: 'format' });
  }
  if (!allow(clientKey(req))) return res.status(429).json({ error: 'too-many' });

  const content = await readBody(req, QBL_MAIL_MAX_BYTES);
  if (!content) return res.status(413).json({ error: 'too-large' });
  if (content.length === 0) return res.status(400).json({ error: 'empty' });

  const raw = buildQblMail({
    from: mail.from,
    to,
    subject: title,
    text: `${title}\n\nEnviado desde QBL-OS · Qué buen libro.`,
    filename,
    mimeType: /^[\w.+-]+\/[\w.+-]+$/.test(String(req.headers['content-type']))
      ? String(req.headers['content-type'])
      : 'application/octet-stream',
    content,
  });

  const aws = new AwsClient({
    accessKeyId: mail.accessKeyId,
    secretAccessKey: mail.secretAccessKey,
    region: mail.region,
    service: 'ses',
  });
  const response = await aws.fetch(
    `https://email.${mail.region}.amazonaws.com/v2/email/outbound-emails`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        FromEmailAddress: mail.from,
        Destination: { ToAddresses: [to] },
        // The message is plain ASCII: headers, and base64 for the text and the book.
        Content: { Raw: { Data: btoa(raw) } },
      }),
    },
  );
  if (!response.ok) {
    console.error('QBL mail: SES answered', response.status, await response.text());
    return res.status(502).json({ error: 'mail-service' });
  }
  return res.status(200).json({ ok: true });
}
