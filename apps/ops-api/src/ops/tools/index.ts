import type { ToolDef } from '../types.js';
import { alertRaise } from './alert-raise.js';
import { brandGet, brandPropose, brandSubmitResult } from './brand-tools.js';
import { ceoSubmitResult } from './ceo-submit-result.js';
import { decisionLog } from './decision-log.js';
import { echoSubmitResult } from './echo-submit-result.js';
import { humanTaskCreate } from './human-task-create.js';
import { memorySearch } from './memory-search.js';
import { opportunitySubmitResult } from './opportunity-submit-result.js';
import { opportunityUpsert } from './opportunity-upsert.js';
import { researchAdIntel } from './research-ad-intel.js';
import { researchGetTrends } from './research-get-trends.js';
import { researchListFindings } from './research-list-findings.js';
import { researchMarketplaceAr } from './research-marketplace-ar.js';
import { researchSaveFindings } from './research-save-findings.js';
import { researchStartRun } from './research-start-run.js';
import { researchSubmitResult } from './research-submit-result.js';
import { productComplianceReport } from './product-compliance-report.js';
import { productReviseOffer } from './product-revise-offer.js';
import { productFactReport } from './product-fact-report.js';
import { productGetBrief } from './product-get-brief.js';
import { productSetOutline } from './product-set-outline.js';
import {
  complianceSubmitResult,
  contentWriterSubmitResult,
  factCheckerSubmitResult,
  productArchitectSubmitResult,
} from './product-submit-results.js';
import { productWriteSection } from './product-write-section.js';

export const ALL_TOOLS: readonly ToolDef[] = [
  brandGet,
  brandPropose,
  brandSubmitResult,
  memorySearch,
  decisionLog,
  alertRaise,
  humanTaskCreate,
  echoSubmitResult,
  ceoSubmitResult,
  researchStartRun,
  researchSaveFindings,
  researchListFindings,
  researchGetTrends,
  researchAdIntel,
  researchMarketplaceAr,
  researchSubmitResult,
  opportunityUpsert,
  opportunitySubmitResult,
  productGetBrief,
  productSetOutline,
  productWriteSection,
  productFactReport,
  productComplianceReport,
  productReviseOffer,
  productArchitectSubmitResult,
  contentWriterSubmitResult,
  factCheckerSubmitResult,
  complianceSubmitResult,
] as unknown as readonly ToolDef[];

export function toolMap(tools: readonly ToolDef[] = ALL_TOOLS): ReadonlyMap<string, ToolDef> {
  const map = new Map<string, ToolDef>();
  for (const t of tools) {
    if (map.has(t.name)) throw new Error(`Duplicate tool ${t.name}`);
    map.set(t.name, t);
  }
  return map;
}
