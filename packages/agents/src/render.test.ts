/* eslint-disable @typescript-eslint/no-explicit-any -- test assertions over parsed YAML */
import { loadConfig } from '@autonoma/config';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { agentResourceName, opsMcpUrl, parseAgentResourceName } from './names.js';
import { renderAgentProject, systemPromptFor } from './render.js';
import { loadAgentSources, splitFrontmatter } from './sources.js';

const config = loadConfig();
const sources = loadAgentSources();
const render = () =>
  renderAgentProject({ env: 'staging', opsApiUrl: 'https://ops.example.test', config, sources });

describe('agent project render (ADR-0006)', () => {
  it('names resources per environment and parses them back', () => {
    expect(agentResourceName('staging', 'smoke')).toBe('autonoma-staging-smoke');
    expect(parseAgentResourceName('autonoma-production-media-buyer')).toEqual({
      env: 'production',
      agent: 'media-buyer',
    });
    expect(parseAgentResourceName('someone-else')).toBeNull();
    expect(opsMcpUrl('https://ops.example.test/')).toBe('https://ops.example.test/mcp');
    expect(() => opsMcpUrl('http://ops.example.test')).toThrow(/https/);
  });

  it('renders smoke and ceo with exactly their scoped Ops tools, auto-approved, and no web', () => {
    const files = render();
    expect([...files.keys()].sort()).toEqual([
      'agents/brand-designer.md',
      'agents/ceo.md',
      'agents/compliance-reviewer.md',
      'agents/content-writer.md',
      'agents/fact-checker.md',
      'agents/market-researcher.md',
      'agents/opportunity-analyst.md',
      'agents/product-architect.md',
      'agents/smoke.md',
      'deployments/research-ar-daily.md',
      'deployments/research-us-daily.md',
      'deployments/smoke-daily.md',
      'environments/cloud-default.yaml',
      'environments/cloud-web.yaml',
      'vaults/ops-brand-designer.yaml',
      'vaults/ops-ceo.yaml',
      'vaults/ops-compliance-reviewer.yaml',
      'vaults/ops-content-writer.yaml',
      'vaults/ops-fact-checker.yaml',
      'vaults/ops-market-researcher.yaml',
      'vaults/ops-opportunity-analyst.yaml',
      'vaults/ops-product-architect.yaml',
      'vaults/ops-smoke.yaml',
    ]);
    const { meta, body } = splitFrontmatter(files.get('agents/smoke.md')!);
    const m = meta as Record<string, any>;
    expect(m.name).toBe('autonoma-staging-smoke');
    expect(m.model).toEqual({ id: config.models.llm.checker!.model });
    expect(m.mcp_servers).toEqual([
      { type: 'url', name: 'ops', url: 'https://ops.example.test/mcp' },
    ]);
    expect(m.tools).toEqual([
      {
        type: 'mcp_toolset',
        mcp_server_name: 'ops',
        default_config: { enabled: false, permission_policy: { type: 'always_allow' } },
        configs: [
          { name: 'memory_search', enabled: true },
          { name: 'echo_submit_result', enabled: true },
        ],
      },
    ]);
    expect(body).toContain('`echo_submit_result`');
    expect(body).not.toMatch(/\{\{\w+\}\}/);
    const ceo = splitFrontmatter(files.get('agents/ceo.md')!).meta as Record<string, any>;
    expect(ceo.model).toEqual({ id: 'claude-opus-5-5', effort: 'high' });
  });

  it('limits the default environment to the Ops API host and wires the deployment by path', () => {
    const files = render();
    const env = parse(files.get('environments/cloud-default.yaml')!);
    expect(env.config.networking).toEqual({
      type: 'limited',
      allowed_hosts: ['ops.example.test'],
      allow_mcp_servers: false,
      allow_package_managers: false,
    });
    const dep = splitFrontmatter(files.get('deployments/smoke-daily.md')!).meta as Record<
      string,
      any
    >;
    expect(dep).toMatchObject({
      agent: '../agents/smoke.md',
      environment_id: '../environments/cloud-default.yaml',
      vault_ids: ['../vaults/ops-smoke.yaml'],
      budget: { type: 'limit', max_list_cost: { amount: '50', currency: 'USD' } },
      schedule: {
        type: 'cron',
        expression: '25 8 * * *',
        timezone: 'America/Argentina/Buenos_Aires',
      },
    });
  });

  it('includes the §8.4 contract in every system prompt and refuses web + spend tools', () => {
    expect(systemPromptFor(sources, config, 'staging', 'ceo')).toContain('Nunca inventes');
    const risky = structuredClone(config);
    risky.agents.agents.ceo!.web = true;
    expect(() =>
      renderAgentProject({ env: 'staging', opsApiUrl: 'https://o.test', config: risky, sources }),
    ).toThrow(/web access and spend\/publish tools/);
  });

  it('renders the research agents with web tools and one daily deployment per market', () => {
    const files = render();
    const researcher = splitFrontmatter(files.get('agents/market-researcher.md')!).meta as Record<
      string,
      any
    >;
    const analyst = splitFrontmatter(files.get('agents/opportunity-analyst.md')!).meta as Record<
      string,
      any
    >;
    const names = (m: Record<string, any>) =>
      m.tools.flatMap((t: any) =>
        t.type === 'mcp_toolset' ? t.configs.map((c: any) => c.name) : [],
      );
    expect(names(researcher)).toContain('research_save_findings');
    expect(names(researcher)).toContain('research_submit_result');
    expect(names(analyst)).toContain('opportunity_upsert');
    expect(names(analyst)).not.toContain('research_save_findings');
    const web = (m: Record<string, any>) =>
      m.tools
        .filter((t: any) => t.type !== 'mcp_toolset')
        .flatMap((t: any) =>
          (t.configs ?? []).filter((c: any) => c.enabled).map((c: any) => c.name),
        );
    expect(web(researcher)).toEqual(['web_search', 'web_fetch']);
    expect(web(analyst)).toEqual(['web_search']);
    const us = splitFrontmatter(files.get('deployments/research-us-daily.md')!).meta as Record<
      string,
      any
    >;
    const ar = splitFrontmatter(files.get('deployments/research-ar-daily.md')!).meta as Record<
      string,
      any
    >;
    expect(us.schedule.expression).toBe('20 3 * * 1,3,5');
    expect(ar.schedule.expression).toBe('20 5 * * 1,3,5');
    expect(ar.metadata).toMatchObject({ autonoma_market: 'AR', autonoma_trigger: 'deployment' });
    expect(us.budget.max_list_cost.amount).toBe('200');
  });
});
