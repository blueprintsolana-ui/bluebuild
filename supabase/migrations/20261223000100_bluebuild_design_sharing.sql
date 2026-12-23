-- Bluebuild: the owner's "public or private?" choice for each finished design,
-- and whether they'd like a public design to be considered for funding.
-- New designs start private. Existing designs are not changed.

create table if not exists public.bluebuild_design_sharing (
  project_id text primary key,
  owner_user_id text not null,
  visibility text not null check (visibility in ('public', 'private')),
  consider_funding boolean not null default false,
  decided_at timestamptz not null default now(),
  check (visibility = 'public' or not consider_funding)
);

create index if not exists ix_bluebuild_design_sharing_funding
  on public.bluebuild_design_sharing (decided_at desc) where consider_funding;

-- Only the backend (service role) touches this table.
alter table public.bluebuild_design_sharing enable row level security;
revoke all on public.bluebuild_design_sharing from anon, authenticated;
grant select, insert, update, delete on public.bluebuild_design_sharing to service_role;

alter table public.projects alter column visibility set default 'private';
alter table public.generated_projects alter column visibility set default 'private';
