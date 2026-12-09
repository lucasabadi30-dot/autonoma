#!/usr/bin/env node
// Creates/updates the storefront and dashboard Vercel projects, sets their
// env vars and deploys them to production (the whole Vercel scope is staging
// for now; ADR-0008). Idempotent. Needs VERCEL_TOKEN. Run from the repo root.
import { spawnSync } from 'node:child_process';
import { appendFileSync, rmSync } from 'node:fs';

const TOKEN = process.env.VERCEL_TOKEN;
const API = 'https://api.vercel.com';
const BIN = process.env.VERCEL_BIN ?? 'vercel';
const APPS = [
  {
    name: 'autonoma-storefront',
    pkg: '@autonoma/storefront',
    dir: 'apps/storefront',
    dsn: 'SENTRY_DSN_STOREFRONT',
  },
  {
    name: 'autonoma-dashboard',
    pkg: '@autonoma/dashboard',
    dir: 'apps/dashboard',
    dsn: 'SENTRY_DSN_DASHBOARD',
  },
];

function log(msg) {
  process.stdout.write(`[vercel] ${msg}\n`);
}

async function api(method, path, body, { allow404 = false } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (allow404 && res.status === 404) return null;
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}

function cli(args, { input, quiet = false } = {}) {
  const r = spawnSync(BIN, [...args, '--token', TOKEN, '--non-interactive'], {
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  if (r.status !== 0) {
    const detail = quiet ? '(output hidden)' : `${r.stderr}\n${r.stdout}`.trim().slice(-2000);
    throw new Error(`vercel ${args[0]} exited ${r.status}: ${detail}`);
  }
  return r.stdout;
}

async function waitHealthy(url) {
  const deadline = Date.now() + 3 * 60_000;
  let last = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(15_000) });
      last = `${res.status} ${(await res.text()).slice(0, 200)}`;
      if (res.ok) return last;
    } catch (err) {
      last = String(err);
    }
    await new Promise((r) => setTimeout(r, 10_000));
  }
  throw new Error(`${url}/api/health not healthy: ${last}`);
}

async function main() {
  if (!TOKEN) throw new Error('VERCEL_TOKEN is not set');
  const summary = ['### Vercel', ''];
  for (const app of APPS) {
    const settings = {
      framework: 'nextjs',
      rootDirectory: app.dir,
      installCommand: 'corepack enable && pnpm install --frozen-lockfile',
      buildCommand: `cd ../.. && pnpm turbo run build --filter=${app.pkg}...`,
    };
    let project = await api('GET', `/v9/projects/${app.name}`, null, { allow404: true });
    if (!project) {
      log(`creating project ${app.name}`);
      project = await api('POST', '/v11/projects', { name: app.name, ...settings });
    } else {
      await api('PATCH', `/v9/projects/${project.id}`, settings);
    }

    const env = { APP_ENV: 'staging' };
    const dsn = process.env[app.dsn];
    if (dsn) Object.assign(env, { SENTRY_DSN: dsn, NEXT_PUBLIC_SENTRY_DSN: dsn });
    // POST /v10/projects/{id}/env?upsert=true (values here are not secrets: DSNs are public keys).
    await api(
      'POST',
      `/v10/projects/${project.id}/env?upsert=true`,
      Object.entries(env).map(([key, value]) => ({
        key,
        value,
        type: 'encrypted',
        target: ['production', 'preview'],
      })),
    );
    log(`${app.name}: settings and ${Object.keys(env).length} env vars ok`);

    // Deploy from the repo root; Vercel builds inside rootDirectory.
    rmSync('.vercel', { recursive: true, force: true });
    cli(['link', '--yes', '--project', app.name]);
    const out = cli(['deploy', '--prod', '--yes']);
    rmSync('.vercel', { recursive: true, force: true });
    const deployment = out.trim().split('\n').pop();
    log(`${app.name}: deployed ${deployment}`);

    const domains = await api('GET', `/v9/projects/${project.id}/domains`);
    const host = (domains?.domains ?? []).map((d) => d.name).find((n) => n.endsWith('.vercel.app'));
    const url = host ? `https://${host}` : deployment;
    const health = await waitHealthy(url);
    log(`${app.name}: ${url} health ${health}`);
    summary.push(`- ${app.name}: ${url} → \`${health}\``);
  }
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
}

main().catch((err) => {
  process.stderr.write(`[vercel] ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
