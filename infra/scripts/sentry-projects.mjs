#!/usr/bin/env node
// Ensures the four Sentry projects exist and exports their public DSNs to
// GITHUB_ENV (SENTRY_DSN_<NAME>). Idempotent. Needs SENTRY_AUTH_TOKEN
// (org:read, project:read, project:write) and SENTRY_ORG. DSNs are public
// client keys, not secrets.
import { appendFileSync } from 'node:fs';

const API = (process.env.SENTRY_API_URL ?? 'https://sentry.io/api/0').replace(/\/$/, '');
const ORG = process.env.SENTRY_ORG;
const TOKEN = process.env.SENTRY_AUTH_TOKEN;
const PREFIX = process.env.SENTRY_PROJECT_PREFIX ?? 'autonoma-staging';
const PROJECTS = [
  { key: 'STOREFRONT', name: 'storefront', platform: 'javascript-nextjs' },
  { key: 'DASHBOARD', name: 'dashboard', platform: 'javascript-nextjs' },
  { key: 'OPS_API', name: 'ops-api', platform: 'node' },
  { key: 'WORKER', name: 'worker', platform: 'node' },
];

async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function main() {
  if (!ORG || !TOKEN) throw new Error('SENTRY_ORG and SENTRY_AUTH_TOKEN are required');
  const existing = await api('GET', `/organizations/${ORG}/projects/?per_page=100`);
  const teams = await api('GET', `/organizations/${ORG}/teams/`);
  const team = teams?.[0]?.slug;
  const lines = [];
  for (const p of PROJECTS) {
    const slug = `${PREFIX}-${p.name}`;
    let project = existing.find((e) => e.slug === slug);
    if (!project) {
      if (!team) throw new Error('the organization has no team to own new projects');
      try {
        project = await api('POST', `/teams/${ORG}/${team}/projects/`, {
          name: slug,
          slug,
          platform: p.platform,
        });
      } catch (err) {
        if (!String(err).includes('platform')) throw err;
        project = await api('POST', `/teams/${ORG}/${team}/projects/`, { name: slug, slug });
      }
      process.stdout.write(`[sentry] created ${slug}\n`);
    }
    const keys = await api('GET', `/projects/${ORG}/${project.slug}/keys/`);
    const dsn = keys?.find((k) => k.isActive !== false)?.dsn?.public;
    if (!dsn) throw new Error(`no active client key for ${slug}`);
    if (process.env.GITHUB_ENV)
      appendFileSync(process.env.GITHUB_ENV, `SENTRY_DSN_${p.key}=${dsn}\n`);
    lines.push(`- ${slug}: ok`);
    process.stdout.write(`[sentry] ${slug}: dsn ready\n`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Sentry (${ORG})\n\n${lines.join('\n')}\n`);
  }
}

main().catch((err) => {
  process.stderr.write(`[sentry] ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
