import { describe, expect, it, vi } from 'vitest';
import { heartbeat } from './heartbeat.js';

describe('worker heartbeat', () => {
  const now = new Date('2026-12-08T12:03:00Z');

  it('reports without pinging when no URL is configured', async () => {
    const fetchImpl = vi.fn();
    const r = await heartbeat(now, {}, fetchImpl as unknown as typeof fetch);
    expect(r).toEqual({
      service: 'worker',
      at: '2026-12-08T12:03:00.000Z',
      commit: 'dev',
      pinged: false,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('pings the uptime URL and fails loudly on a non-2xx answer', async () => {
    const ok = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }));
    expect(
      (await heartbeat(now, { WORKER_HEARTBEAT_URL: 'https://example.test/x' }, ok)).pinged,
    ).toBe(true);
    const bad = vi.fn().mockResolvedValue(new Response('no', { status: 500 }));
    await expect(
      heartbeat(now, { WORKER_HEARTBEAT_URL: 'https://example.test/x' }, bad),
    ).rejects.toThrow(/HTTP 500/);
  });
});
