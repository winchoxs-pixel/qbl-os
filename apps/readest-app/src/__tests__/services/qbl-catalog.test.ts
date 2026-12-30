import { describe, expect, it } from 'vitest';
import { catalogBookUrl } from '@/services/qblCatalog';

const SITE = 'https://www.quebuenlibro.com';

describe('QBL-OS catalog links', () => {
  it('takes an EPUB under /libros/ on the site, by path or full address', () => {
    expect(catalogBookUrl('/libros/la-metamorfosis.epub', SITE)?.href).toBe(
      `${SITE}/libros/la-metamorfosis.epub`,
    );
    expect(
      catalogBookUrl(`${SITE}/libros/dracula.epub?x=1#y`, 'https://qbl-os.vercel.app')?.href,
    ).toBe(`${SITE}/libros/dracula.epub`);
  });

  it('takes the site previews', () => {
    const preview = 'https://quebuenlibro-web-git-portada-estante-winchoxs-5656.vercel.app';
    expect(catalogBookUrl(`${preview}/libros/a.epub`, SITE)?.origin).toBe(preview);
  });

  it('refuses other sites, other paths and other files', () => {
    expect(catalogBookUrl('https://example.com/libros/a.epub', SITE)).toBeNull();
    expect(catalogBookUrl('http://www.quebuenlibro.com/libros/a.epub', SITE)).toBeNull();
    expect(catalogBookUrl(`${SITE}/otros/a.epub`, SITE)).toBeNull();
    expect(catalogBookUrl(`${SITE}/libros/a.pdf`, SITE)).toBeNull();
    expect(catalogBookUrl(`${SITE}/libros/sub/a.epub`, SITE)).toBeNull();
    expect(catalogBookUrl(`${SITE}/libros/../qbl-os/a.epub`, SITE)).toBeNull();
    expect(catalogBookUrl('https://user:pw@www.quebuenlibro.com/libros/a.epub', SITE)).toBeNull();
    expect(catalogBookUrl('https://quebuenlibro-web.evil.com/libros/a.epub', SITE)).toBeNull();
    expect(catalogBookUrl('javascript:alert(1)', SITE)).toBeNull();
    expect(catalogBookUrl('', SITE)).toBeNull();
    expect(catalogBookUrl(null, SITE)).toBeNull();
  });
});
