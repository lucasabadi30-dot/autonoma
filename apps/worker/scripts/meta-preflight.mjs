#!/usr/bin/env node
// Read-only check that the system user token can run the Etapa 9 launch: the ad account is
// active, and the Page and pixel from defaults.yaml are visible. Prints no token or secret.
import { loadConfig } from '@autonoma/config';
import { MetaClient, MetaError } from '@autonoma/integration-meta';

const token = process.env.META_SYSTEM_USER_TOKEN;
const acc = process.env.META_AD_ACCOUNT_ID;
if (!token || !acc) throw new Error('META_SYSTEM_USER_TOKEN / META_AD_ACCOUNT_ID not set');
const seller = loadConfig().defaults.seller;
const meta = new MetaClient({ token, adAccountId: acc, appSecret: process.env.META_APP_SECRET });
const checks = [
  ['account', meta.account, 'name,account_status,currency,disable_reason,amount_spent,spend_cap'],
  ['page', seller.meta_page_id, 'name,is_published'],
  ['pixel', seller.meta_pixel_id, 'name,last_fired_time'],
  ['campaigns', `${meta.account}/campaigns`, 'name,status,effective_status'],
];
let failed = 0;
for (const [label, path, fields] of checks) {
  try {
    const r = await meta.call('GET', path, { fields, limit: 10 });
    process.stdout.write(`[meta] ${label} ok ${JSON.stringify(r).slice(0, 400)}\n`);
  } catch (e) {
    failed++;
    const m = e instanceof MetaError ? `${e.kind} code=${e.code} ${e.message}` : String(e);
    process.stdout.write(`[meta] ${label} FAILED ${m.slice(0, 300)}\n`);
  }
}
process.stdout.write(`[meta] app secret proof: ${process.env.META_APP_SECRET ? 'on' : 'off'}\n`);
process.exit(failed ? 1 : 0);
