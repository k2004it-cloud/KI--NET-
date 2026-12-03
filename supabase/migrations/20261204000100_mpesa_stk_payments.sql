alter table public.transactions
  add column if not exists callback_token text;

create unique index if not exists transactions_callback_token_uidx
  on public.transactions (callback_token)
  where callback_token is not null;
