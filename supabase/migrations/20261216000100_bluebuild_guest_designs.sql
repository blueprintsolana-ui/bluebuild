-- Bluebuild: designs made without signing in ("guest" designs).
--
-- Guest designs are owned by "guest_<32 hex>" (a hash of a random browser token).
-- 1. They always stay private, so they never show up in Community.
-- 2. bluebuild_claim_guest moves everything a guest owns to the account they sign
--    in with, so they can share it or launch its coin. Only the backend calls it.
-- No new tables, so there is no new RLS to set up.

create or replace function public.bluebuild_keep_guest_designs_private()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.owner_user_id like 'guest\_%' then
    new.visibility := 'private';
  end if;
  return new;
end;
$$;

drop trigger if exists bluebuild_keep_guest_designs_private on public.projects;
create trigger bluebuild_keep_guest_designs_private
  before insert or update on public.projects
  for each row execute function public.bluebuild_keep_guest_designs_private();

drop trigger if exists bluebuild_keep_guest_designs_private on public.generated_projects;
create trigger bluebuild_keep_guest_designs_private
  before insert or update on public.generated_projects
  for each row execute function public.bluebuild_keep_guest_designs_private();

create or replace function public.bluebuild_claim_guest(p_guest text, p_owner text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  target text;
  json_column record;
  assignments text;
  changed integer;
  moved integer := 0;
begin
  if p_guest is null or p_guest !~ '^guest_[0-9a-f]{32}$' then
    raise exception 'invalid guest id';
  end if;
  if p_owner is null or p_owner !~ '^[A-Za-z0-9_:.-]{1,128}$' or p_owner like 'guest\_%' then
    raise exception 'invalid owner id';
  end if;

  foreach target in array array[
    'projects', 'generated_projects', 'project_chats', 'design_briefs', 'project_workflows',
    'project_workflow_transitions', 'project_builds', 'worker_execution_plans', 'project_revisions',
    'project_validation_reports'
  ] loop
    if to_regclass('public.' || target) is null then
      continue;
    end if;
    -- Saved records also carry the owner inside their JSON; the guest id is unique, so swap it everywhere.
    assignments := 'owner_user_id = $2';
    for json_column in
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = target and data_type = 'jsonb'
    loop
      assignments := assignments || format(
        ', %1$I = replace(%1$I::text, %2$L, %3$L)::jsonb',
        json_column.column_name, '"' || p_guest || '"', '"' || p_owner || '"'
      );
    end loop;
    execute format('update public.%I set %s where owner_user_id = $1', target, assignments) using p_guest, p_owner;
    get diagnostics changed = row_count;
    if target = 'projects' then
      moved := changed;
    end if;
  end loop;
  return moved;
end;
$$;

revoke all on function public.bluebuild_claim_guest(text, text) from public, anon, authenticated;
grant execute on function public.bluebuild_claim_guest(text, text) to service_role;
revoke all on function public.bluebuild_keep_guest_designs_private() from public, anon, authenticated;
