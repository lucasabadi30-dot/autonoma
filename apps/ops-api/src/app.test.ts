import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';

describe('ops-api /health', () => {
  it('returns ok without a database configured', async () => {
    const res = await createApp().request('/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ status: 'ok', service: 'ops-api', checks: { db: 'skipped' } });
    expect(res.headers.get('x-correlation-id')).toBeTruthy();
  });

  it('returns 503 when the database check fails', async () => {
    const res = await createApp({ checkDb: async () => false }).request('/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: 'degraded', checks: { db: 'fail' } });
  });

  it('treats a throwing database check as a failure', async () => {
    const res = await createApp({ checkDb: () => Promise.reject(new Error('boom')) }).request(
      '/health',
    );
    expect(res.status).toBe(503);
  });

  it('echoes an incoming correlation id', async () => {
    const res = await createApp().request('/health', { headers: { 'x-correlation-id': 'abc' } });
    expect(res.headers.get('x-correlation-id')).toBe('abc');
  });
});
