import type { AppService } from '@/types/system';
import type { Book } from '@/types/book';
import { QBL_MAIL_MAX_BYTES, isQblMailRecipient } from '@/utils/qblMail';
import { withBasePath } from '@/utils/basePath';

// The e-readers QBL-OS knows how to reach. Kindle and PocketBook take books
// by mail; Kobo and the rest get the file to download.
export type QblReader = 'kindle' | 'pocketbook' | 'kobo' | 'other';

const ADDRESSES_KEY = 'qblReaderAddresses';

/** The e-reader addresses saved in this browser, by reader. */
export const getReaderAddresses = (): Partial<Record<QblReader, string>> => {
  try {
    return JSON.parse(localStorage.getItem(ADDRESSES_KEY) ?? '{}');
  } catch {
    return {};
  }
};

export const saveReaderAddress = (reader: QblReader, address: string) => {
  const addresses = { ...getReaderAddresses(), [reader]: address.trim() };
  localStorage.setItem(ADDRESSES_KEY, JSON.stringify(addresses));
};

export const forgetReaderAddress = (reader: QblReader) => {
  const addresses = getReaderAddresses();
  delete addresses[reader];
  localStorage.setItem(ADDRESSES_KEY, JSON.stringify(addresses));
};

export const readerAddressFits = (reader: QblReader, address: string) => {
  if (!isQblMailRecipient(address)) return false;
  const domain = address.trim().split('@')[1]!.toLowerCase();
  return reader === 'pocketbook' ? domain === 'pbsync.com' : domain !== 'pbsync.com';
};

export interface QblMailStatus {
  enabled: boolean;
  from: string | null;
}

/** Whether this deployment can send mail, and from which address. */
export const getQblMailStatus = async (): Promise<QblMailStatus> => {
  try {
    const response = await fetch(withBasePath('/api/qbl/send'));
    if (!response.ok) return { enabled: false, from: null };
    return (await response.json()) as QblMailStatus;
  } catch {
    return { enabled: false, from: null };
  }
};

export type QblSendResult =
  | 'sent'
  | 'too-large'
  | 'format'
  | 'recipient'
  | 'too-many'
  | 'not-configured'
  | 'failed';

/** Sends the book's file to an e-reader address through /api/qbl/send. */
export const sendBookByMail = async (
  appService: Pick<AppService, 'openBookFile'>,
  book: Book,
  to: string,
): Promise<QblSendResult> => {
  const { file, filename, mimeType } = await appService.openBookFile(book);
  if (file.size > QBL_MAIL_MAX_BYTES) return 'too-large';
  try {
    const response = await fetch(withBasePath('/api/qbl/send'), {
      method: 'POST',
      headers: {
        'content-type': mimeType,
        'x-qbl-to': encodeURIComponent(to.trim()),
        'x-qbl-filename': encodeURIComponent(filename),
        'x-qbl-title': encodeURIComponent(book.title),
      },
      body: file,
    });
    if (response.ok) return 'sent';
    const { error } = (await response.json().catch(() => ({}))) as { error?: string };
    if (
      error === 'too-large' ||
      error === 'format' ||
      error === 'recipient' ||
      error === 'too-many' ||
      error === 'not-configured'
    ) {
      return error;
    }
    return 'failed';
  } catch {
    return 'failed';
  }
};
