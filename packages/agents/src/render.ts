import { agentScopes, resolveModel, type AppConfig } from '@autonoma/config';
import { usdToBudgetCents } from '@autonoma/integration-anthropic';
import { stringify } from 'yaml';
import {
  agentResourceName,
  environmentResourceName,
  opsMcpUrl,
  vaultDisplayName,
  type AutonomaEnv,
  type EnvironmentKind,
} from './names.js';
import type { AgentSources } from './sources.js';

/** MCP server name the agents use for the Ops API (matches the runner's submit extraction). */
export const OPS_SERVER = 'ops';

/**
 * Tools that spend money, publish or move it (§7.2, §11). An agent holding any of these
 * never gets the web-enabled environment (§8.1: no general network for spend tools).
 */
export const SPEND_OR_PUBLISH_TOOLS = new Set([
  'media_generate',
  'meta_upload_creative',
  'meta_launch_test',
  'meta_update',
  'offer_set',
  'page_publish',
  'refund_issue',
]);

export interface RenderInput {
  env: AutonomaEnv;
  /** Base URL of the Ops API for this environment (https). */
  opsApiUrl: string;
  config: Pick<AppConfig, 'agents' | 'models'>;
  sources: AgentSources;
}

const GENERATED =
  '# Generado por @autonoma/agents (pnpm agents:render). No editar: cambiar packages/config o agents/.';

function frontmatter(meta: unknown, body: string): string {
  return `---\n${GENERATED}\n${stringify(meta, { lineWidth: 0 })}---\n\n${body}\n`;
}

function yamlFile(doc: unknown, schema: string): string {
  return `# yaml-language-server: $schema=https://platform.claude.com/schemas/ant/beta/${schema}.json\n${GENERATED}\n${stringify(doc, { lineWidth: 0 })}`;
}

function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (all, k: string) => {
    const v = vars[k];
    if (v === undefined) throw new Error(`unknown placeholder ${all}`);
    return v;
  });
}

/** System prompt of an agent: §8.4 shared contract + its own body, placeholders filled. */
export function systemPromptFor(
  sources: AgentSources,
  config: Pick<AppConfig, 'agents'>,
  env: AutonomaEnv,
  agent: string,
): string {
  const def = config.agents.agents[agent];
  const source = sources.definitions[agent];
  if (!def || !source) throw new Error(`agent ${agent} needs agents.yaml and agents/definitions`);
  return fill(`${sources.policies}\n\n${source.body}`, {
    agent,
    submit_tool: def.submit_tool,
    env,
  });
}

function environmentKind(web: boolean | 'limited'): EnvironmentKind {
  return web === false ? 'cloud-default' : 'cloud-web';
}

/**
 * Render the `ant apply` project of one environment (ADR-0006): one file per agent,
 * environment, vault and scheduled deployment, keyed by path relative to the project root.
 * Pure: the CLI writes the files; tests compare the output.
 */
export function renderAgentProject(input: RenderInput): Map<string, string> {
  const { env, config, sources } = input;
  const mcpUrl = opsMcpUrl(input.opsApiUrl);
  const opsHost = new URL(mcpUrl).hostname;
  const files = new Map<string, string>();
  const kinds = new Set<EnvironmentKind>();

  const names = Object.keys(sources.definitions).sort();
  for (const agent of names) {
    const def = config.agents.agents[agent];
    if (!def) throw new Error(`agents/definitions/${agent}.md has no entry in agents.yaml`);
    const source = sources.definitions[agent]!;
    const scopes = agentScopes(config.agents, agent);
    const kind = environmentKind(def.web);
    if (kind === 'cloud-web') {
      const risky = scopes.filter((t) => SPEND_OR_PUBLISH_TOOLS.has(t));
      if (risky.length > 0)
        throw new Error(`${agent} has web access and spend/publish tools (${risky.join(', ')})`);
    }
    kinds.add(kind);

    const model = resolveModel(config.models, def.model);
    const tools: unknown[] = [
      {
        type: 'mcp_toolset',
        mcp_server_name: OPS_SERVER,
        // MCP toolsets default to always_ask; the Ops API enforces scopes, the governor and
        // the kill switch itself, and an unattended session cannot answer confirmations.
        default_config: { enabled: false, permission_policy: { type: 'always_allow' } },
        configs: scopes.map((name) => ({ name, enabled: true })),
      },
    ];
    if (def.web !== false) {
      tools.push({
        type: 'agent_toolset_20260401',
        default_config: { enabled: false, permission_policy: { type: 'always_allow' } },
        configs: [
          { name: 'web_search', enabled: true },
          ...(def.web === true ? [{ name: 'web_fetch', enabled: true }] : []),
        ],
      });
    }
    const system = systemPromptFor(sources, config, env, agent);
    files.set(
      `agents/${agent}.md`,
      frontmatter(
        {
          name: agentResourceName(env, agent),
          description: source.description,
          model: { id: model.model, ...(model.effort ? { effort: model.effort } : {}) },
          mcp_servers: [{ type: 'url', name: OPS_SERVER, url: mcpUrl }],
          tools,
          metadata: { autonoma_agent: agent, autonoma_env: env },
        },
        system,
      ),
    );
    files.set(
      `vaults/ops-${agent}.yaml`,
      yamlFile(
        {
          display_name: vaultDisplayName(env, agent),
          metadata: { autonoma_agent: agent, autonoma_env: env },
        },
        'vault',
      ),
    );
  }

  for (const kind of [...kinds].sort()) {
    files.set(
      `environments/${kind}.yaml`,
      yamlFile(
        {
          name: environmentResourceName(env, kind),
          description:
            kind === 'cloud-default'
              ? 'Sandbox sin red general: sólo alcanza la Ops API.'
              : 'Sandbox con web_search/web_fetch para agentes sin herramientas de gasto.',
          config: {
            type: 'cloud',
            networking:
              kind === 'cloud-default'
                ? {
                    type: 'limited',
                    allowed_hosts: [opsHost],
                    allow_mcp_servers: false,
                    allow_package_managers: false,
                  }
                : { type: 'unrestricted' },
          },
        },
        'environment',
      ),
    );
  }

  for (const [name, dep] of Object.entries(sources.deployments).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const def = config.agents.agents[dep.agent];
    if (!def || !sources.definitions[dep.agent])
      throw new Error(`deployment ${name} targets ${dep.agent}, which has no definition`);
    const cron = def.triggers
      .flatMap((t) => ('cron' in t ? [t] : []))
      .find((t) => dep.market === undefined || t.market === dep.market);
    if (!cron)
      throw new Error(
        `deployment ${name}: ${dep.agent} has no cron trigger${dep.market ? ` for ${dep.market}` : ''}`,
      );
    files.set(
      `deployments/${name}.md`,
      frontmatter(
        {
          name: `${agentResourceName(env, dep.agent)}-${name}`,
          description: dep.description,
          agent: `../agents/${dep.agent}.md`,
          environment_id: `../environments/${environmentKind(def.web)}.yaml`,
          vault_ids: [`../vaults/ops-${dep.agent}.yaml`],
          budget: {
            type: 'limit',
            max_list_cost: {
              amount: usdToBudgetCents(def.budget_usd_per_session),
              currency: 'USD',
            },
          },
          schedule: { type: 'cron', expression: cron.cron, timezone: config.agents.timezone },
          metadata: {
            autonoma_agent: dep.agent,
            autonoma_trigger: 'deployment',
            ...(dep.market ? { autonoma_market: dep.market } : {}),
          },
        },
        dep.message,
      ),
    );
  }
  return files;
}
