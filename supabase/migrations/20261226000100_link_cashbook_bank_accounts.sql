-- Existing cash and bank rows stay independent until a user chooses a link.
begin;

do $$
declare bank_id_type text;
begin
  select format_type(atttypid, atttypmod) into strict bank_id_type
    from pg_attribute
    where attrelid = 'public.bank_accounts'::regclass and attname = 'id' and not attisdropped;
  execute format('alter table public.cash_accounts add column if not exists bank_account_id %s references public.bank_accounts(id) on delete restrict', bank_id_type);
end $$;

create unique index if not exists cash_accounts_bank_account_unique
  on public.cash_accounts (bank_account_id) where bank_account_id is not null and is_deleted is not true;

-- A bank link owns identity fields. A dated Cashbook opening is an explicit exception.
create or replace function public.apply_cashbook_bank_link()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  bank public.bank_accounts%rowtype;
  has_history boolean;
begin
  if tg_op = 'UPDATE' then
    if old.bank_account_id is not null and
       (new.bank_account_id is distinct from old.bank_account_id or new.account_code is distinct from old.account_code
       or new.is_deleted is distinct from old.is_deleted) then
      raise exception 'Linked account identity cannot be changed or deleted. Use Archive.';
    end if;
    if old.account_type = 'BANK' and new.account_type is distinct from old.account_type then
      raise exception 'Bank accounts cannot be converted to cash.';
    end if;
    if (old.is_active and not new.is_active) or
       new.bank_account_id is distinct from old.bank_account_id or
       (old.bank_account_id is not null and (new.opening_balance_date is distinct from old.opening_balance_date
         or new.opening_balance is distinct from old.opening_balance)) then
      select exists(select 1 from public.cash_transactions where account_id = old.id)
        or exists(select 1 from public.cash_transfers where from_account_id = old.id or to_account_id = old.id)
        into has_history;
      if has_history then
        raise exception 'This account has transaction history. Keep its existing identity and status.';
      end if;
      if old.is_active and not new.is_active and coalesce(old.opening_balance,0) <> 0 then
        raise exception 'Only accounts with zero balance can be archived.';
      end if;
      if new.bank_account_id is distinct from old.bank_account_id and
         (old.account_type <> 'BANK' or old.currency is distinct from new.currency or coalesce(old.opening_balance,0) <> 0) then
        raise exception 'Link only an unused bank account with the same currency and zero opening balance.';
      end if;
    end if;
  end if;
  if new.bank_account_id is null then
    if new.account_type = 'BANK' and (tg_op = 'INSERT' or old.account_type <> 'BANK') then
      raise exception 'Choose an account from Bank Accounts.';
    end if;
    return new;
  end if;
  select * into bank from public.bank_accounts where id = new.bank_account_id for update;
  if not found or not coalesce(bank.is_active,false) then
    raise exception 'Choose an active account from Bank Accounts.';
  end if;
  if new.account_type <> 'BANK' or new.currency is distinct from bank.currency then
    raise exception 'Cashbook and Bank Accounts must use the same currency.';
  end if;
  if tg_op = 'UPDATE' and old.bank_account_id is null and nullif(btrim(old.account_no),'') is not null
     and regexp_replace(old.account_no,'[[:space:]-]','','g') is distinct from
         regexp_replace(bank.account_no_masked,'[[:space:]-]','','g') then
    raise exception 'Account numbers differ. Check the bank account before linking.';
  end if;
  new.account_name := bank.account_name;
  new.bank_name := bank.bank_name;
  new.account_no := bank.account_no_masked;
  new.account_holder_name := bank.account_holder_name;
  new.swift_code := bank.swift_code;
  if new.opening_balance_date is null then
    new.opening_balance := coalesce(bank.opening_balance,0);
  end if;
  return new;
end $$;

create or replace function public.sync_linked_cashbook_accounts()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if not exists(select 1 from public.cash_accounts where bank_account_id = new.id and is_deleted is not true) then
    return new;
  end if;
  if new.currency is distinct from old.currency or not coalesce(new.is_active,false) then
    raise exception 'Bank account is linked to Cashbook. Keep its currency and active status.';
  end if;
  if new.opening_balance is distinct from old.opening_balance and exists(
    select 1 from public.cash_accounts c join public.cash_transactions t on t.account_id = c.id
    where c.bank_account_id = new.id and c.opening_balance_date is null
  ) then
    raise exception 'Cashbook already has transactions. Use a dated adjustment for balance corrections.';
  end if;
  -- Re-read the bank fields under the same transaction using the cash account trigger.
  update public.cash_accounts set updated_at = now()
    where bank_account_id = new.id and is_deleted is not true;
  return new;
end $$;

create or replace function public.check_cashbook_account_active()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  perform 1 from public.cash_accounts where id = new.account_id and is_active and is_deleted is not true for update;
  if not found then raise exception 'Cashbook account is inactive.'; end if;
  return new;
end $$;

do $$
begin
  if not exists(select 1 from pg_trigger where tgrelid = 'public.cash_accounts'::regclass and tgname = 'apply_cashbook_bank_link') then
    create trigger apply_cashbook_bank_link before insert or update on public.cash_accounts
      for each row execute function public.apply_cashbook_bank_link();
  end if;
  if not exists(select 1 from pg_trigger where tgrelid = 'public.bank_accounts'::regclass and tgname = 'sync_linked_cashbook_accounts') then
    create trigger sync_linked_cashbook_accounts
      after update of currency,is_active,account_name,bank_name,account_no_masked,account_holder_name,swift_code,opening_balance
      on public.bank_accounts for each row execute function public.sync_linked_cashbook_accounts();
  end if;
  if not exists(select 1 from pg_trigger where tgrelid = 'public.cash_transactions'::regclass and tgname = 'check_cashbook_account_active') then
    create trigger check_cashbook_account_active before insert or update of account_id on public.cash_transactions
      for each row execute function public.check_cashbook_account_active();
  end if;
end $$;
commit;
