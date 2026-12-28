// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextApiRequest, NextApiResponse } from 'next';

const awsFetch = vi.hoisted(() => vi.fn());
vi.mock('aws4fetch', () => ({
  AwsClient: class {
    fetch = awsFetch;
  },
}));

import handler from '@/pages/api/qbl/send';

const request = (method: string, headers: Record<string, string> = {}, body = 'book') =>
  ({
    method,
    headers,
    socket: { remoteAddress: `10.0.0.${Math.floor(Math.random() * 250)}` },
    async *[Symbol.asyncIterator]() {
      yield new TextEncoder().encode(body);
    },
  }) as unknown as NextApiRequest;

const response = () => {
  const res = { statusCode: 0, body: undefined as unknown, setHeader: vi.fn() };
  const api = res as unknown as NextApiResponse & typeof res;
  api.status = vi.fn((code: number) => {
    res.statusCode = code;
    return api;
  }) as never;
  api.json = vi.fn((value: unknown) => {
    res.body = value;
  }) as never;
  return api;
};

const kindleHeaders = {
  'content-type': 'application/epub+zip',
  'x-qbl-to': encodeURIComponent('lector@kindle.com'),
  'x-qbl-filename': encodeURIComponent('Drácula.epub'),
  'x-qbl-title': encodeURIComponent('Drácula'),
};

describe('/api/qbl/send', () => {
  beforeEach(() => awsFetch.mockReset());
  afterEach(() => vi.unstubAllEnvs());

  it('sends nothing until mail is set up', async () => {
    const status = response();
    await handler(request('GET'), status);
    expect(status.body).toEqual({ enabled: false, from: null });
    const res = response();
    await handler(request('POST', kindleHeaders), res);
    expect(res.statusCode).toBe(503);
    expect(awsFetch).not.toHaveBeenCalled();
  });

  describe('when set up', () => {
    beforeEach(() => {
      vi.stubEnv('QBL_SES_REGION', 'us-east-1');
      vi.stubEnv('QBL_SES_ACCESS_KEY_ID', 'id');
      vi.stubEnv('QBL_SES_SECRET_ACCESS_KEY', 'secret');
      vi.stubEnv('QBL_MAIL_FROM', 'libros@example.com');
    });

    it('mails the book through SES', async () => {
      awsFetch.mockResolvedValue(new Response('{}'));
      const res = response();
      await handler(request('POST', kindleHeaders), res);
      expect(res.statusCode).toBe(200);
      const [url, init] = awsFetch.mock.calls[0]!;
      expect(url).toBe('https://email.us-east-1.amazonaws.com/v2/email/outbound-emails');
      const payload = JSON.parse(init.body);
      expect(payload.Destination).toEqual({ ToAddresses: ['lector@kindle.com'] });
      expect(payload.FromEmailAddress).toBe('libros@example.com');
      expect(atob(payload.Content.Raw.Data)).toContain('To: lector@kindle.com');
    });

    it('refuses an address that is no e-reader inbox', async () => {
      const res = response();
      await handler(
        request('POST', { ...kindleHeaders, 'x-qbl-to': encodeURIComponent('a@gmail.com') }),
        res,
      );
      expect(res.statusCode).toBe(400);
      expect(awsFetch).not.toHaveBeenCalled();
    });

    it('refuses a file that is not a book format', async () => {
      const res = response();
      await handler(
        request('POST', { ...kindleHeaders, 'x-qbl-filename': encodeURIComponent('virus.exe') }),
        res,
      );
      expect(res.statusCode).toBe(400);
    });

    it('limits sends from one place', async () => {
      awsFetch.mockResolvedValue(new Response('{}'));
      const codes: number[] = [];
      for (let i = 0; i < 8; i++) {
        const req = request('POST', kindleHeaders);
        (req.socket as { remoteAddress: string }).remoteAddress = '10.9.9.9';
        const res = response();
        await handler(req, res);
        codes.push(res.statusCode);
      }
      expect(codes.filter((code) => code === 200)).toHaveLength(6);
      expect(codes.slice(-2)).toEqual([429, 429]);
    });
  });
});
