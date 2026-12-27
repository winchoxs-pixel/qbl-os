import { describe, expect, it } from 'vitest';
import { qblNamePostProcessor, replaceReadest } from '@/i18n/qblName';

const process = (value: string, key: string) =>
  (qblNamePostProcessor as unknown as { process: (v: string, k: string[]) => string }).process(
    value,
    [key],
  );

describe('QBL-OS name in the app', () => {
  it('calls the app QBL-OS', () => {
    expect(replaceReadest('Inicia sesión en Readest')).toBe('Inicia sesión en QBL-OS');
    expect(replaceReadest('Readest Cloud, Readest.')).toBe('QBL-OS Cloud, QBL-OS.');
  });

  it('keeps Readest in the credits', () => {
    expect(
      process(
        'QBL-OS es software libre basado en Readest.',
        '{{app}} is free software based on {{upstream}}.',
      ),
    ).toBe('QBL-OS es software libre basado en Readest.');
    expect(process('Acerca de Readest', 'About Readest')).toBe('Acerca de QBL-OS');
  });
});
