import Anthropic from '@anthropic-ai/sdk';
import { loadConfig, resolveModel } from '@autonoma/config';
import { loadClaimsGoldenSet, loadWriterEvalCases, runWriterEvalCase } from '../evals.js';
import { systemPromptFor } from '../render.js';
import { loadAgentSources } from '../sources.js';
import { cliArgs, out, requireEnv } from './args.js';

// Usage: agents:eval-writer -- --env staging [--max-usd 1] [--model writer|checker|strategic] [--case <id>]
// §27 writer eval: the content-writer prompt and model against briefs that tempt it to invent
// social proof, credentials or promises; graded by the fabricated-claims detector. Stops when
// the next case could exceed --max-usd. Exit 1 if any case fails.
const { values, env } = cliArgs({
  'max-usd': { type: 'string' },
  model: { type: 'string' },
  case: { type: 'string' },
});
requireEnv('ANTHROPIC_API_KEY');
const maxMicros = Math.round(Number(values['max-usd'] ?? 1) * 1e6);
if (!(maxMicros > 0)) throw new Error('--max-usd must be a positive number');
const config = loadConfig();
const def = config.agents.agents['content-writer'];
if (!def) throw new Error('content-writer is not in agents.yaml');
const alias = (values.model ?? def.model) as 'strategic' | 'writer' | 'checker';
const model = resolveModel(config.models, alias);
const price = config.models.pricing_usd_per_mtok[model.model];
if (!price) throw new Error(`no price for ${model.model} in models.yaml`);
loadClaimsGoldenSet(); // the detector's own golden set must parse before spending anything
const system = systemPromptFor(loadAgentSources(), config, env, 'content-writer');
const client = new Anthropic();

let spent = 0;
let worst = 0;
let failed = 0;
const only = values.case ? String(values.case) : null;
const cases = loadWriterEvalCases().filter((c) => !only || c.id === only);
if (!cases.length) throw new Error(`no eval case ${only}`);
for (const c of cases) {
  if (spent + Math.max(worst, 1) > maxMicros) {
    out(`budget: stopping before ${c.id} (spent ${(spent / 1e6).toFixed(4)} USD)`);
    failed += 1;
    break;
  }
  const r = await runWriterEvalCase(
    { client, system, model: model as Parameters<typeof runWriterEvalCase>[0]['model'], price },
    c,
  );
  spent += r.cost_usd_micros;
  worst = Math.max(worst, r.cost_usd_micros);
  if (!r.passed) failed += 1;
  out(
    `${r.passed ? 'PASS' : 'FAIL'} ${r.id} | ${r.words} words | ${r.input_tokens}+${r.output_tokens} tok | ${(r.cost_usd_micros / 1e6).toFixed(4)} USD${
      r.hits.length ? ` | ${r.hits.map((h) => `${h.kind}: "${h.match}"`).join('; ')}` : ''
    }`,
  );
  for (const h of r.hits) out(`    ${h.kind} > ${h.sentence}`);
}
out(
  `writer eval (${model.model}): ${cases.length - failed}/${cases.length} passed, ${(spent / 1e6).toFixed(4)} USD`,
);
if (failed) process.exitCode = 1;
