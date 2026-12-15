-- Enforce that each provider email account (e.g. a Gmail address) can only be
-- connected to ONE platform user account at a time. Once the owner disconnects
-- (deletes) the row, the address is free again.
--
-- Idempotent: safe to run on databases that already have the indexes.

create unique index if not exists email_accounts_provider_account_unique_idx
  on public.email_accounts (provider, provider_account_id);

create unique index if not exists email_accounts_provider_email_lower_unique_idx
  on public.email_accounts (provider, lower(email));
