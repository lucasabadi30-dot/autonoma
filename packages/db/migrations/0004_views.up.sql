-- §6.8 Materialized views. Etapa 1 defines the column contract only ("vistas
-- vacías"); the real definitions (formulas §16.1, with numeric tests) replace
-- these in Etapa 11. Refreshed every 15 min by a worker job.
create materialized view v_product_pnl as
select
  null::uuid        as product_id,
  null::date        as day,
  null::bigint      as gross_cents,
  null::bigint      as mp_fee_cents,
  null::bigint      as variable_tax_cents,
  null::bigint      as refunds_cents,
  null::bigint      as chargebacks_cents,
  null::bigint      as ad_spend_cents,
  null::bigint      as ai_cost_cents,
  null::bigint      as contribution_margin_cents,
  null::numeric     as roas,
  null::bigint      as cpa_cents,
  null::bigint      as breakeven_cpa_cents,
  'ARS'::text       as currency
where false;
create unique index v_product_pnl_uq on v_product_pnl (product_id, day);

create materialized view v_campaign_health as
select
  null::text        as level,          -- campaign|adset|ad
  null::uuid        as entity_id,
  null::int         as window_days,    -- 1|3|7
  null::bigint      as spend_cents,
  null::bigint      as impressions,
  null::numeric     as link_ctr,
  null::bigint      as cpm_cents,
  null::bigint      as cpc_cents,
  null::numeric     as frequency,
  null::int         as purchases,
  null::bigint      as cpa_cents,
  null::numeric     as roas
where false;
create unique index v_campaign_health_uq on v_campaign_health (level, entity_id, window_days);

create materialized view v_cash_overview as
select
  null::date        as month,
  null::bigint      as spend_mtd_cents,
  null::bigint      as monthly_cap_cents,
  null::bigint      as projected_eom_spend_cents,
  null::bigint      as billed_cents,
  null::bigint      as collected_cents,
  null::bigint      as released_cents,
  'ARS'::text       as currency
where false;
create unique index v_cash_overview_uq on v_cash_overview (month);

create materialized view v_funnel as
select
  null::uuid        as page_id,
  null::uuid        as product_id,
  null::date        as day,
  null::bigint      as sessions,
  null::bigint      as view_content,
  null::bigint      as initiate_checkout,
  null::bigint      as purchases
where false;
create unique index v_funnel_uq on v_funnel (page_id, day);

-- Materialized views cannot carry RLS: keep them away from Supabase's public
-- API roles. The dashboard reads them server-side.
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on v_product_pnl, v_campaign_health, v_cash_overview, v_funnel from %I', r);
    end if;
  end loop;
end;
$$;
