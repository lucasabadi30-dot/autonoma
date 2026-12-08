-- updated_at trigger on every table that has the column, and RLS on every
-- table (§6: "RLS activado en todas; sólo el rol de servicio escribe").
-- With RLS on and no policies, only the table owner and roles with BYPASSRLS
-- (Supabase service_role) can read or write. Owner read policies for the
-- dashboard are added in Etapa 11 together with the owner auth model.
create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare t record;
begin
  for t in
    select c.table_name
    from information_schema.columns c
    join information_schema.tables tb
      on tb.table_schema = c.table_schema and tb.table_name = c.table_name
    where c.table_schema = 'public' and c.column_name = 'updated_at'
      and tb.table_type = 'BASE TABLE'
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function set_updated_at()',
      t.table_name || '_set_updated_at', t.table_name);
  end loop;

  for t in
    select tablename as table_name from pg_tables
    where schemaname = 'public' and tablename <> 'schema_migrations'
  loop
    execute format('alter table public.%I enable row level security', t.table_name);
  end loop;
end;
$$;
