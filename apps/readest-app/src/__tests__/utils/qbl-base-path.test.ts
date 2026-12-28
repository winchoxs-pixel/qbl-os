import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async (base: string | undefined) => {
  vi.resetModules();
  if (base === undefined) vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '');
  else vi.stubEnv('NEXT_PUBLIC_BASE_PATH', base);
  return import('@/utils/basePath');
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('QBL-OS base path', () => {
  it('leaves paths alone without a base', async () => {
    const m = await load(undefined);
    expect(m.BASE_PATH).toBe('');
    expect(m.withBasePath('/icon.png')).toBe('/icon.png');
    expect(m.stripBasePath('/reader/abc')).toBe('/reader/abc');
  });

  it('adds and removes /qbl-os', async () => {
    const m = await load('/qbl-os/');
    expect(m.BASE_PATH).toBe('/qbl-os');
    expect(m.withBasePath('/icon.png')).toBe('/qbl-os/icon.png');
    expect(m.withBasePath('https://example.com/a')).toBe('https://example.com/a');
    expect(m.withBasePath('//cdn.example.com/a')).toBe('//cdn.example.com/a');
    expect(m.stripBasePath('/qbl-os')).toBe('/');
    expect(m.stripBasePath('/qbl-os/reader/abc')).toBe('/reader/abc');
    expect(m.stripBasePath('/qbl-osx/library')).toBe('/qbl-osx/library');
  });

  it('accepts a base written without its leading slash', async () => {
    const m = await load('qbl-os');
    expect(m.withBasePath('/library')).toBe('/qbl-os/library');
  });
});
