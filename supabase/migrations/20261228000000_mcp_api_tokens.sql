-- Per-user personal access tokens for the AusbildungsWeg Remote MCP Server (/api/mcp).
--
-- Security design:
--  1. Raw tokens (`aw_mcp_<random>`) are NEVER stored — only their SHA-256 hex digest (`token_hash`)
--     and a short non-secret display prefix (`token_prefix`) are persisted.
--  2. Each token is strictly scoped to a single `user_id` (cascade-deleted on account deletion)
--     and carries explicit permission scopes (`read`, `write`, `send`).
--  3. RLS guarantees browser sessions can only inspect or revoke their own rows; `/api/mcp`
--     resolves tokens server-side via the service role after verifying active account status.

create table if not exists public.user_mcp_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  token_prefix text not null check (char_length(token_prefix) between 8 and 24),
  token_hash text not null unique check (char_length(token_hash) = 64),
  scopes text[] not null default array['read', 'write', 'send']::text[]
    check (
      cardinality(scopes) >= 1
      and scopes <@ array['read', 'write', 'send']::text[]
    ),
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_user_mcp_tokens_user_active
  on public.user_mcp_tokens (user_id, created_at desc)
  where revoked_at is null;

create index if not exists idx_user_mcp_tokens_hash_active
  on public.user_mcp_tokens (token_hash)
  where revoked_at is null;

alter table public.user_mcp_tokens enable row level security;

drop policy if exists "Users can view their own MCP tokens" on public.user_mcp_tokens;
create policy "Users can view their own MCP tokens"
  on public.user_mcp_tokens
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own MCP tokens" on public.user_mcp_tokens;
create policy "Users can insert their own MCP tokens"
  on public.user_mcp_tokens
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own MCP tokens" on public.user_mcp_tokens;
create policy "Users can update their own MCP tokens"
  on public.user_mcp_tokens
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own MCP tokens" on public.user_mcp_tokens;
create policy "Users can delete their own MCP tokens"
  on public.user_mcp_tokens
  for delete
  to authenticated
  using (auth.uid() = user_id);
