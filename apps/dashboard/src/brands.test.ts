import { describe, expect, it } from 'vitest';
import {
  miniMarkdown,
  renderBrandsPage,
  sameOrigin,
  validateSubmission,
  type TaskField,
} from './brands';

const fields: TaskField[] = [
  {
    key: 'meta_page_id',
    label: 'ID de la Página',
    pattern: '^[0-9]{5,25}$',
    hint: 'sólo números',
    required: true,
  },
  {
    key: 'instagram_user_id',
    label: 'ID de Instagram',
    pattern: '^[0-9]{5,25}$',
    hint: 'sólo números',
    required: false,
  },
];
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe('brands view', () => {
  it('accepts only same-origin posts', () => {
    expect(sameOrigin('https://panel.example.test', 'https://panel.example.test/marcas')).toBe(
      true,
    );
    expect(sameOrigin('https://evil.example', 'https://panel.example.test/marcas')).toBe(false);
    expect(sameOrigin(null, 'https://panel.example.test/marcas')).toBe(false);
    expect(sameOrigin('null', 'https://panel.example.test/marcas')).toBe(false);
  });

  it('validates the task fields and ignores anything else', () => {
    expect(validateSubmission(fields, form({}))).toEqual({
      ok: false,
      error: 'Falta «ID de la Página».',
    });
    expect(validateSubmission(fields, form({ meta_page_id: '12ab' })).ok).toBe(false);
    expect(
      validateSubmission(
        fields,
        form({ meta_page_id: ' 1234567890 ', meta_pixel_id: '999999', status: 'x' }),
      ),
    ).toEqual({ ok: true, values: { meta_page_id: '1234567890' } });
    const bad = [{ ...fields[0]!, key: 'status' as never }];
    expect(validateSubmission(bad, form({ status: '12345' })).ok).toBe(false);
  });

  it('escapes brand data and task instructions', () => {
    expect(miniMarkdown('**Hola** `x` <b>')).toBe('<strong>Hola</strong> <code>x</code> &lt;b&gt;');
    const page = renderBrandsPage(
      [
        {
          id: '0190a0a0-0000-7000-8000-000000000001',
          slug: 'cuentas-claras',
          name: '<img src=x onerror=alert(1)>',
          status: 'pending_owner_assets',
          subdomain: 'cuentas-claras',
          niche: 'Finanzas',
          products: 1,
          identity: {
            tagline: 'Ordená',
            palette: { primary: '#1f4e5f', evil: 'red;background:url(x)' },
          },
          meta_page_id: null,
          meta_pixel_id: null,
          instagram_user_id: null,
          has_kit: true,
        },
      ],
      [
        {
          id: '0190a0a0-0000-7000-8000-000000000002',
          brand_id: '0190a0a0-0000-7000-8000-000000000001',
          kind: 'brand_facebook_page',
          title: 'Crear la Página',
          instructions_md: '1. <script>x</script> **Páginas**',
          status: 'open',
          fields,
          values: null,
        },
      ],
      'dumoshop.com',
    );
    expect(page).not.toContain('<img');
    expect(page).not.toContain('<script>');
    expect(page).not.toContain('url(x)');
    expect(page).toContain('cuentas-claras.dumoshop.com');
    expect(page).toContain('href="/marcas/kit?brand=0190a0a0-0000-7000-8000-000000000001"');
    expect(page).toContain('name="meta_page_id"');
    expect(page).toContain('<strong>Páginas</strong>');
  });
});
