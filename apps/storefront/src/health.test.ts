import { describe, expect, it } from 'vitest';
import { health } from './health';

describe('storefront health', () => {
  it('reports the Vercel commit and environment', () => {
    expect(health({ VERCEL_GIT_COMMIT_SHA: 'abc123', VERCEL_ENV: 'preview' })).toEqual({
      status: 'ok',
      service: 'storefront',
      commit: 'abc123',
      env: 'preview',
    });
  });

  it('falls back to local defaults', () => {
    expect(health({})).toMatchObject({ commit: 'dev', env: 'local' });
  });
});
