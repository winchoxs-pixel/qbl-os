import translatableLngs from '../../i18n-langs.json';

// 'en' is the source language and not listed in the translatable set.
const SUPPORTED_LNGS = ['en', ...translatableLngs];

const FALLBACKS: Record<string, string[]> = {
  'zh-HK': ['zh-TW', 'en'],
  'pt-BR': ['pt', 'en'],
  kk: ['ru', 'en'],
  ky: ['ru', 'en'],
  tk: ['ru', 'en'],
  ug: ['ru', 'en'],
  tt: ['ru', 'en'],
};

// A regional code we hold no strings for (es-CL, es-VE, es-419, fr-CA) reads
// its base language first, so a Spanish browser in Chile gets Spanish and not
// English (which the browser would then machine-translate over the app).
export const fallbackFor = (code?: string): string[] => {
  if (!code) return ['en'];
  const explicit = FALLBACKS[code];
  if (explicit) return explicit;
  const base = code.split('-')[0]!;
  if (base !== code && base !== 'en' && SUPPORTED_LNGS.includes(base)) return [base, 'en'];
  return ['en'];
};
