import { z } from 'zod';
import { newId } from '@autonoma/shared';
import { ToolInputError, type ToolContext, type ToolDef, type ToolOutcome } from './types.js';

const IdempotencyKey = z.string().min(8).max(200);

function err(
  tool: string,
  code: Extract<ToolOutcome, { ok: false }>['error']['code'],
  status: number,
  message: string,
  reason?: string,
): ToolOutcome {
  return { ok: false, tool, error: { code, status, message, ...(reason ? { reason } : {}) } };
}

async function killSwitchEngaged(ctx: ToolContext): Promise<boolean> {
  const rows = await ctx.sql<{ engaged: boolean }[]>`select engaged from kill_switch where id = 1`;
  // Fail closed: a missing row counts as engaged.
  return rows[0]?.engaged ?? true;
}

interface AuditRow {
  id: string;
  status: string;
  output: unknown;
}

/**
 * Single entry point for every Ops API tool (§7.1, ADR-0005):
 * scope → input validation → idempotency claim → kill switch → handler → audit.
 */
export async function dispatch(
  tools: ReadonlyMap<string, ToolDef>,
  ctx: ToolContext,
  name: string,
  rawArgs: unknown,
): Promise<ToolOutcome> {
  const started = Date.now();
  const actor = `agent:${ctx.caller.agent}`;
  const tool = tools.get(name);
  if (!tool) return err(name, 'not_found', 404, `Unknown tool ${name}`);

  if (!ctx.caller.scopes.includes(name)) {
    await audit(ctx, {
      actor,
      action: name,
      input: null,
      status: 'forbidden',
      error: 'scope',
      started,
    });
    return err(name, 'forbidden', 403, `Agent ${ctx.caller.agent} is not allowed to call ${name}`);
  }

  const args = (rawArgs ?? {}) as Record<string, unknown>;
  let idempotencyKey: string | null = null;
  if (tool.effect !== 'read') {
    const k = IdempotencyKey.safeParse(args.idempotency_key);
    if (!k.success) {
      return err(
        name,
        'invalid_input',
        400,
        'idempotency_key is required (8–200 chars) for tools with effects',
      );
    }
    idempotencyKey = k.data;
  }
  const rest: Record<string, unknown> = { ...args };
  delete rest.idempotency_key;
  const parsed = tool.input.safeParse(rest);
  if (!parsed.success) {
    const msg = parsed.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    await audit(ctx, {
      actor,
      action: name,
      input: rest,
      status: 'invalid_input',
      error: msg,
      started,
    });
    return err(name, 'invalid_input', 400, msg);
  }

  // Idempotency claim via audit_log (action, idempotency_key) unique index.
  let auditId: string | null = null;
  if (idempotencyKey) {
    const claimed = await ctx.sql<{ id: string }[]>`
      insert into audit_log (id, actor, action, input, status, idempotency_key, correlation_id)
      values (${newId()}, ${actor}, ${name}, ${ctx.sql.json(rest as never)}, 'pending', ${idempotencyKey}, ${ctx.correlationId})
      on conflict (action, idempotency_key) where idempotency_key is not null do nothing
      returning id`;
    if (claimed[0]) {
      auditId = claimed[0].id;
    } else {
      const [prev] = await ctx.sql<AuditRow[]>`
        select id, status, output from audit_log
        where action = ${name} and idempotency_key = ${idempotencyKey}`;
      if (prev?.status === 'ok') {
        const out = prev.output as Omit<Extract<ToolOutcome, { ok: true }>, 'replayed'>;
        return { ...out, replayed: true };
      }
      if (prev?.status === 'pending') {
        return err(
          name,
          'in_progress',
          409,
          'A call with this idempotency_key is still in progress',
        );
      }
      // Previous attempt failed or was denied: retry under the same row.
      const reclaimed = await ctx.sql<{ id: string }[]>`
        update audit_log set status = 'pending', error = null, correlation_id = ${ctx.correlationId}
        where action = ${name} and idempotency_key = ${idempotencyKey} and status <> 'pending' and status <> 'ok'
        returning id`;
      if (!reclaimed[0])
        return err(
          name,
          'in_progress',
          409,
          'A call with this idempotency_key is still in progress',
        );
      auditId = reclaimed[0].id;
    }
  }

  if (tool.effect === 'external' && (await killSwitchEngaged(ctx))) {
    const outcome = err(
      name,
      'denied',
      423,
      'Kill switch engaged: external actions are blocked',
      'kill_switch',
    );
    await finish(ctx, auditId, {
      actor,
      action: name,
      input: rest,
      status: 'denied',
      error: 'kill_switch',
      started,
      output: outcome,
      idempotencyKey,
    });
    return outcome;
  }

  try {
    const res = await tool.handler(ctx, parsed.data);
    const outcome: ToolOutcome = {
      ok: true,
      tool: name,
      verified: res.verified,
      verification: res.verification,
      replayed: false,
      data: res.data,
    };
    await finish(ctx, auditId, {
      actor,
      action: name,
      input: rest,
      status: 'ok',
      started,
      output: outcome,
      idempotencyKey,
    });
    return outcome;
  } catch (e) {
    if (e instanceof ToolInputError) {
      await finish(ctx, auditId, {
        actor,
        action: name,
        input: rest,
        status: 'invalid_input',
        error: e.message,
        started,
        idempotencyKey,
      });
      return err(name, 'invalid_input', 400, e.message);
    }
    const message = e instanceof Error ? e.message : String(e);
    ctx.log.error({ err: e, tool: name, correlationId: ctx.correlationId }, 'tool failed');
    await finish(ctx, auditId, {
      actor,
      action: name,
      input: rest,
      status: 'error',
      error: message,
      started,
      idempotencyKey,
    });
    return err(name, 'internal_error', 500, 'Tool failed; see audit_log with this correlation id');
  }
}

interface AuditArgs {
  actor: string;
  action: string;
  input: unknown;
  status: string;
  error?: string;
  output?: unknown;
  started: number;
  idempotencyKey?: string | null;
}

async function audit(ctx: ToolContext, a: AuditArgs): Promise<void> {
  await ctx.sql`
    insert into audit_log (id, actor, action, target_type, input, output, status, error, idempotency_key, correlation_id, duration_ms)
    values (${newId()}, ${a.actor}, ${a.action}, 'tool', ${a.input === null ? null : ctx.sql.json(a.input as never)},
            ${a.output === undefined ? null : ctx.sql.json(a.output as never)}, ${a.status}, ${a.error ?? null},
            ${a.idempotencyKey ?? null}, ${ctx.correlationId}, ${Date.now() - a.started})`;
}

async function finish(ctx: ToolContext, auditId: string | null, a: AuditArgs): Promise<void> {
  if (!auditId) return audit(ctx, a);
  await ctx.sql`
    update audit_log set status = ${a.status}, error = ${a.error ?? null},
      output = ${a.output === undefined ? null : ctx.sql.json(a.output as never)},
      duration_ms = ${Date.now() - a.started}, target_type = 'tool'
    where id = ${auditId}`;
}
