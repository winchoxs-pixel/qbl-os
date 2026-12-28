import { describe, expect, it } from 'vitest';

import { fallbackFor } from '@/i18n/fallback';

describe('fallbackFor', () => {
  it('reads Spanish for every Spanish-speaking region', () => {
    for (const code of ['es-CL', 'es-VE', 'es-419', 'es-MX', 'es-AR']) {
      expect(fallbackFor(code)).toEqual(['es', 'en']);
    }
  });

  it('keeps the explicit fallbacks', () => {
    expect(fallbackFor('zh-HK')).toEqual(['zh-TW', 'en']);
    expect(fallbackFor('pt-BR')).toEqual(['pt', 'en']);
    expect(fallbackFor('kk')).toEqual(['ru', 'en']);
  });

  it('falls back to English otherwise', () => {
    expect(fallbackFor('en-GB')).toEqual(['en']);
    expect(fallbackFor('xx-YY')).toEqual(['en']);
    expect(fallbackFor(undefined)).toEqual(['en']);
  });
});
