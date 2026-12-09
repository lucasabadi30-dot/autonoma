import type { ToolDef } from '../types.js';
import { alertRaise } from './alert-raise.js';
import { ceoSubmitResult } from './ceo-submit-result.js';
import { decisionLog } from './decision-log.js';
import { echoSubmitResult } from './echo-submit-result.js';
import { humanTaskCreate } from './human-task-create.js';
import { memorySearch } from './memory-search.js';

export const ALL_TOOLS: readonly ToolDef[] = [
  memorySearch,
  decisionLog,
  alertRaise,
  humanTaskCreate,
  echoSubmitResult,
  ceoSubmitResult,
] as unknown as readonly ToolDef[];

export function toolMap(tools: readonly ToolDef[] = ALL_TOOLS): ReadonlyMap<string, ToolDef> {
  const map = new Map<string, ToolDef>();
  for (const t of tools) {
    if (map.has(t.name)) throw new Error(`Duplicate tool ${t.name}`);
    map.set(t.name, t);
  }
  return map;
}
