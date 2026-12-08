do $$
declare t record;
begin
  for t in
    select event_object_table as table_name, trigger_name
    from information_schema.triggers
    where trigger_schema = 'public' and trigger_name like '%\_set\_updated\_at'
    group by 1, 2
  loop
    execute format('drop trigger if exists %I on public.%I', t.trigger_name, t.table_name);
  end loop;

  for t in
    select tablename as table_name from pg_tables
    where schemaname = 'public' and tablename <> 'schema_migrations'
  loop
    execute format('alter table public.%I disable row level security', t.table_name);
  end loop;
end;
$$;
drop function if exists set_updated_at();
