-- =====================================================================
-- Khata opening balance (19 Dec 2026): customers who already owed money before the khata
-- was started. The old amount is entered once on the customer ("Old balance", as on a date)
-- and becomes the first line of their account: every bill's "Previous balance" includes it.
--  * parties.opening_balance: + = customer owes Mehfeez, − = advance paid earlier
--  * Balance = opening balance + bills − payments − returns
-- Rollback: restore party_balances from 20261219000001; drop the two columns.
-- =====================================================================

alter table public.parties add column if not exists opening_balance numeric(12, 2) not null default 0;
alter table public.parties add column if not exists opening_date date;
alter table public.parties drop constraint if exists parties_opening_balance_check;
alter table public.parties add constraint parties_opening_balance_check check (opening_balance between -100000000 and 100000000);

create or replace view public.party_balances with (security_invoker = true) as
select p.id as party_id,
       coalesce(b.billed, 0)::numeric(14, 2) as billed,
       coalesce(y.paid, 0)::numeric(14, 2) as paid,
       (p.opening_balance + coalesce(b.billed, 0) - coalesce(y.paid, 0) - coalesce(r.returned, 0))::numeric(14, 2) as balance,
       greatest(b.last_bill, y.last_payment, r.last_return, case when p.opening_balance <> 0 then p.opening_date end) as last_activity,
       coalesce(r.returned, 0)::numeric(14, 2) as returned,
       p.opening_balance::numeric(14, 2) as opening
from public.parties p
left join (select party_id, sum(total) billed, max(bill_date) last_bill from public.credit_bills where status = 'issued' group by party_id) b on b.party_id = p.id
left join (select party_id, sum(amount) paid, max(pay_date) last_payment from public.party_payments where status = 'received' group by party_id) y on y.party_id = p.id
left join (select party_id, sum(total) returned, max(return_date) last_return from public.credit_returns where status = 'received' group by party_id) r on r.party_id = p.id;
revoke all on public.party_balances from anon;
grant select on public.party_balances to authenticated;
