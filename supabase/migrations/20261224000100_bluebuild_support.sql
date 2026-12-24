-- Bluebuild: messages from the support form at /support, read by admins at /admin.

create table if not exists public.bluebuild_support_messages (
  id uuid primary key,
  category text not null check (category in ('help', 'coin', 'bug', 'privacy', 'copyright', 'safety', 'security', 'other')),
  message text not null check (char_length(message) between 10 and 4000),
  contact text not null default '' check (char_length(contact) <= 200),
  link text not null default '' check (char_length(link) <= 300),
  owner_user_id text,
  sender_hash text not null,
  status text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now()
);

create index if not exists ix_bluebuild_support_status on public.bluebuild_support_messages (status, created_at desc);
create index if not exists ix_bluebuild_support_sender on public.bluebuild_support_messages (sender_hash, created_at desc);

-- Only the backend (service role) touches this table.
alter table public.bluebuild_support_messages enable row level security;
revoke all on public.bluebuild_support_messages from anon, authenticated;
grant select, insert, update, delete on public.bluebuild_support_messages to service_role;
