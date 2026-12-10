#!/usr/bin/env node
// Provisions and deploys the ops-api on Railway, idempotently (ADR-0008).
// Runs in GitHub Actions with RAILWAY_API_TOKEN (account token). Never prints
// variable values: secrets go to the CLI through stdin.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';

const PROJECT = process.env.RAILWAY_PROJECT_NAME ?? 'autonoma-staging';
const SERVICE = 'ops-api';
const ENVIRONMENT = 'production'; // Railway's default; the whole project is staging.
const PORT = '8080';
const BIN = process.env.RAILWAY_BIN ?? 'railway';

function log(msg) {
  process.stdout.write(`[railway] ${msg}\n`);
}

/** Runs the CLI. `quiet` hides its output (commands that may echo values). */
function rw(args, { input, quiet = false, allowFail = false } = {}) {
  const r = spawnSync(BIN, args, {
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, CI: 'true' },
  });
  if (r.status !== 0 && !allowFail) {
    const detail = quiet ? '(output hidden)' : `${r.stderr}\n${r.stdout}`.trim().slice(0, 2000);
    throw new Error(`railway ${args.slice(0, 2).join(' ')} exited ${r.status}: ${detail}`);
  }
  return { ok: r.status === 0, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

function json(args, opts) {
  const { stdout } = rw([...args, '--json'], opts);
  const text = stdout.trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    // Some commands print a line before the JSON document.
    const start = text.search(/[[{]/);
    return start >= 0 ? JSON.parse(text.slice(start)) : null;
  }
}

/** Depth-first search for objects that have the given name and an id. */
function findNamed(node, name, out = []) {
  if (Array.isArray(node)) node.forEach((n) => findNamed(n, name, out));
  else if (node && typeof node === 'object') {
    if (node.name === name && typeof node.id === 'string') out.push(node);
    Object.values(node).forEach((v) => findNamed(v, name, out));
  }
  return out;
}

function findStrings(node, re, out = []) {
  if (typeof node === 'string') {
    if (re.test(node)) out.push(node);
  } else if (Array.isArray(node)) node.forEach((n) => findStrings(n, re, out));
  else if (node && typeof node === 'object')
    Object.values(node).forEach((v) => findStrings(v, re, out));
  return out;
}

function exportEnv(name, value, { mask = false } = {}) {
  if (mask) process.stdout.write(`::add-mask::${value}\n`);
  if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `${name}=${value}\n`);
}

async function waitHealthy(url) {
  const deadline = Date.now() + 6 * 60_000;
  let last = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(15_000) });
      last = `${res.status} ${(await res.text()).slice(0, 300)}`;
      if (res.ok) return last;
    } catch (err) {
      last = String(err);
    }
    await new Promise((r) => setTimeout(r, 10_000));
  }
  throw new Error(`ops-api /health did not turn healthy: ${last}`);
}

async function main() {
  if (!process.env.RAILWAY_API_TOKEN) throw new Error('RAILWAY_API_TOKEN is not set');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

  // 1. Project.
  let project = findNamed(json(['list']), PROJECT)[0];
  if (!project) {
    log(`creating project ${PROJECT}`);
    const ws = process.env.RAILWAY_WORKSPACE ? ['--workspace', process.env.RAILWAY_WORKSPACE] : [];
    const created = json(['init', '--name', PROJECT, ...ws]);
    project = findNamed(created, PROJECT)[0] ?? { id: created?.id ?? created?.projectId };
    if (!project?.id)
      throw new Error(`could not read the new project id: ${JSON.stringify(created)}`);
  }
  log(`project ${PROJECT} = ${project.id}`);
  rw(['link', '--project', project.id, '--environment', ENVIRONMENT, '--json']);

  // 2. Service.
  if (!findNamed(json(['service', 'list']), SERVICE)[0]) {
    log(`creating service ${SERVICE}`);
    rw(['add', '--service', SERVICE, '--json']);
  }
  rw([
    'link',
    '--project',
    project.id,
    '--environment',
    ENVIRONMENT,
    '--service',
    SERVICE,
    '--json',
  ]);

  // 3. Variables (values never printed).
  const current = json(['variable', 'list', '--service', SERVICE], { quiet: true }) ?? {};
  const has = (k) =>
    typeof current === 'object' && current !== null && k in current && current[k] !== '';
  const salt = has('OPS_API_TOKEN_SALT')
    ? current.OPS_API_TOKEN_SALT
    : randomBytes(48).toString('base64url');
  const desired = {
    APP_ENV: 'staging',
    LOG_LEVEL: 'info',
    PORT,
    RAILWAY_DOCKERFILE_PATH: 'infra/docker/ops-api.Dockerfile',
    DATABASE_URL: process.env.DATABASE_URL,
    OPS_API_TOKEN_SALT: salt,
    TRIGGER_SECRET_KEY: process.env.TRIGGER_SECRET_KEY,
    SENTRY_DSN: process.env.SENTRY_DSN_OPS_API,
    ANTHROPIC_WEBHOOK_SIGNING_KEY: process.env.ANTHROPIC_WEBHOOK_SIGNING_KEY,
    // Brand kits (Supabase Storage; the URL is derived from DATABASE_URL) and the house domain.
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    HOUSE_DOMAIN: process.env.HOUSE_DOMAIN,
    // ADR-0012: download page reads Shopify orders.
    SHOPIFY_CLIENT_ID: process.env.SHOPIFY_CLIENT_ID,
    SHOPIFY_CLIENT_SECRET: process.env.SHOPIFY_CLIENT_SECRET,
    // ADR-0013: botón de arrepentimiento emails (consumer confirmation + owner heads-up).
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    OWNER_EMAIL: process.env.OWNER_EMAIL,
  };
  let changed = 0;
  for (const [key, value] of Object.entries(desired)) {
    if (!value || (has(key) && current[key] === value)) continue;
    rw(['variable', 'set', key, '--stdin', '--service', SERVICE, '--skip-deploys'], {
      input: value,
      quiet: true,
    });
    changed += 1;
  }
  log(`variables set or updated: ${changed}`);
  exportEnv('OPS_API_TOKEN_SALT', salt, { mask: true });

  // 4. Public domain.
  let domain = findStrings(
    json(['domain', 'list', '--service', SERVICE], { allowFail: true }),
    /\.up\.railway\.app$/,
  )[0];
  if (!domain) {
    log('generating a railway domain');
    domain = findStrings(
      json(['domain', '--service', SERVICE, '--port', PORT]),
      /\.up\.railway\.app$/,
    )[0];
  }
  if (!domain) throw new Error('could not read the service domain');
  const url = `https://${domain.replace(/^https?:\/\//, '')}`;
  log(`ops-api url ${url}`);
  exportEnv('OPS_API_URL', url);

  // 5. Deploy the repo (Dockerfile from RAILWAY_DOCKERFILE_PATH) and wait for health.
  if (process.env.RAILWAY_SKIP_DEPLOY !== '1') {
    log('deploying (railway up)');
    const up = spawnSync(BIN, ['up', '--service', SERVICE, '--ci'], {
      stdio: 'inherit',
      env: process.env,
    });
    if (up.status !== 0) throw new Error(`railway up exited ${up.status}`);
  }
  const health = await waitHealthy(url);
  log(`health ${health}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### ops-api (Railway)\n\n- URL: ${url}\n- /health: \`${health}\`\n`,
    );
  }
}

main().catch((err) => {
  process.stderr.write(`[railway] ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
