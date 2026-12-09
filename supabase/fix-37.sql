-- ============================================================
--  fix-37 — 엠티 가계부 (운영진 전용) (2026-12-09)
--  ------------------------------------------------------------
--  선고은님: 「21명 참가비 4만 원 받았어. 회장님이 관리할 가계부.
--   소비 금액 넣을 때마다 마이너스·설명·영수증 첨부, 초과하면 21명 엔빵해서
--   얼마 더 내야 하는지, 최종 확정 누르면 정산 내역 PDF로 (단톡 공유)」
--  「운영진만 보면 돼」「발자국 앱에 넣어 달라는 거였어」
--
--  · mt_ledgers  — 장부 한 권 (엠티마다 한 줄): 제목 · 인원 · 1인 참가비 · 확정 시각
--  · mt_expenses — 쓴 돈 한 줄: 날짜 · 분류 · 내용 · 금액 · 설명 · 영수증(사진, 작게 줄인 것)
--  · 둘 다 운영진만 읽고 쓴다 (RLS is_admin()). 화면은 아래 rpc 만 부른다
--  · 확정되면 쓰기·고치기·지우기를 서버가 막는다 (확정 풀기는 운영진이)
--  두 번 Run 해도 괜찮다
-- ============================================================

create table if not exists mt_ledgers (
  id           text primary key,
  created_at   timestamptz not null default now(),
  title        text not null,
  people       int  not null check (people between 1 and 500),
  fee          int  not null check (fee between 0 and 10000000),
  finalized_at timestamptz,
  finalized_by uuid references members(id) on delete set null
);

create table if not exists mt_expenses (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz,
  ledger      text not null references mt_ledgers(id) on delete cascade,
  date        date not null default (now() at time zone 'Asia/Seoul')::date,
  cat         text not null default '기타',
  item        text not null check (char_length(btrim(item)) between 1 and 60),
  amount      int  not null check (amount between 1 and 100000000),
  note        text,
  receipt     text,                       -- data:image/jpeg;base64,… (화면이 1280px 로 줄여서 보낸다)
  has_receipt boolean generated always as (receipt is not null and receipt <> '') stored,
  created_by  uuid references members(id) on delete set null
);
create index if not exists mt_expenses_ledger_idx on mt_expenses (ledger, date);

alter table mt_ledgers  enable row level security;
alter table mt_expenses enable row level security;
drop policy if exists "mt ledger admin"  on mt_ledgers;
create policy "mt ledger admin"  on mt_ledgers  for all to authenticated using (is_admin()) with check (is_admin());
drop policy if exists "mt expense admin" on mt_expenses;
create policy "mt expense admin" on mt_expenses for all to authenticated using (is_admin()) with check (is_admin());

insert into mt_ledgers (id, title, people, fee) values ('mt2701', '1월 엠티', 21, 40000)
on conflict (id) do nothing;


-- ── 장부 한 권 + 내역 (영수증 사진 자체는 빼고 has_receipt 만)
create or replace function mt_ledger_get(p_id text default 'mt2701')
returns json
language sql security definer stable
set search_path = public
as $$
  select case when not is_admin() then null else (
    select json_build_object(
      'id', l.id, 'title', l.title, 'people', l.people, 'fee', l.fee,
      'finalized_at', l.finalized_at,
      'finalized_by', (select name from members where id = l.finalized_by),
      'items', coalesce((select json_agg(json_build_object(
                  'id', e.id, 'date', e.date, 'cat', e.cat, 'item', e.item, 'amount', e.amount,
                  'note', e.note, 'has_receipt', e.has_receipt,
                  'by', (select name from members where id = e.created_by))
                order by e.date, e.created_at)
                from mt_expenses e where e.ledger = l.id), '[]'::json))
      from mt_ledgers l where l.id = p_id) end;
$$;
revoke all on function mt_ledger_get(text) from public, anon;
grant execute on function mt_ledger_get(text) to authenticated;

-- ── 쓰기·고치기 (p_id 가 있으면 고치기). p_receipt: null = 그대로, '' = 지우기, data:… = 새 사진
create or replace function mt_expense_save(p_ledger text, p_id uuid, p_date date, p_cat text,
                                           p_item text, p_amount int, p_note text, p_receipt text)
returns json
language plpgsql security definer
set search_path = public
as $fn$
declare fin timestamptz; nid uuid;
begin
  if not is_admin() then return json_build_object('ok', false, 'why', 'notadmin'); end if;
  select finalized_at into fin from mt_ledgers where id = p_ledger;
  if not found then return json_build_object('ok', false, 'why', 'noledger'); end if;
  if fin is not null then return json_build_object('ok', false, 'why', 'final'); end if;
  if btrim(coalesce(p_item, '')) = '' then return json_build_object('ok', false, 'why', 'item'); end if;
  if coalesce(p_amount, 0) <= 0 then return json_build_object('ok', false, 'why', 'amount'); end if;
  if p_receipt is not null and p_receipt <> '' and p_receipt not like 'data:image/%' then
    return json_build_object('ok', false, 'why', 'receipt');
  end if;

  if p_id is null then
    insert into mt_expenses (ledger, date, cat, item, amount, note, receipt, created_by)
    values (p_ledger, coalesce(p_date, (now() at time zone 'Asia/Seoul')::date), coalesce(nullif(btrim(p_cat), ''), '기타'),
            btrim(p_item), p_amount, nullif(btrim(coalesce(p_note, '')), ''), nullif(p_receipt, ''), my_member_id())
    returning id into nid;
  else
    update mt_expenses set
      date = coalesce(p_date, date), cat = coalesce(nullif(btrim(p_cat), ''), cat), item = btrim(p_item),
      amount = p_amount, note = nullif(btrim(coalesce(p_note, '')), ''),
      receipt = case when p_receipt is null then receipt when p_receipt = '' then null else p_receipt end,
      updated_at = now()
     where id = p_id and ledger = p_ledger
    returning id into nid;
    if nid is null then return json_build_object('ok', false, 'why', 'noitem'); end if;
  end if;
  return json_build_object('ok', true, 'id', nid);
end;
$fn$;
revoke all on function mt_expense_save(text, uuid, date, text, text, int, text, text) from public, anon;
grant execute on function mt_expense_save(text, uuid, date, text, text, int, text, text) to authenticated;

create or replace function mt_expense_delete(p_id uuid)
returns json
language plpgsql security definer
set search_path = public
as $fn$
declare fin timestamptz;
begin
  if not is_admin() then return json_build_object('ok', false, 'why', 'notadmin'); end if;
  select l.finalized_at into fin from mt_expenses e join mt_ledgers l on l.id = e.ledger where e.id = p_id;
  if fin is not null then return json_build_object('ok', false, 'why', 'final'); end if;
  delete from mt_expenses where id = p_id;
  return json_build_object('ok', true);
end;
$fn$;
revoke all on function mt_expense_delete(uuid) from public, anon;
grant execute on function mt_expense_delete(uuid) to authenticated;

-- ── 영수증 사진 한 장
create or replace function mt_receipt(p_id uuid)
returns text
language sql security definer stable
set search_path = public
as $$
  select case when not is_admin() then null else (select receipt from mt_expenses where id = p_id) end;
$$;
revoke all on function mt_receipt(uuid) from public, anon;
grant execute on function mt_receipt(uuid) to authenticated;

-- ── 인원·참가비 고치기 (확정 전만) · 확정 / 확정 풀기
create or replace function mt_ledger_set(p_id text, p_people int, p_fee int)
returns json
language plpgsql security definer
set search_path = public
as $fn$
begin
  if not is_admin() then return json_build_object('ok', false, 'why', 'notadmin'); end if;
  update mt_ledgers set people = greatest(1, p_people), fee = greatest(0, p_fee)
   where id = p_id and finalized_at is null;
  if not found then return json_build_object('ok', false, 'why', 'final'); end if;
  return json_build_object('ok', true);
end;
$fn$;
revoke all on function mt_ledger_set(text, int, int) from public, anon;
grant execute on function mt_ledger_set(text, int, int) to authenticated;

create or replace function mt_ledger_finalize(p_id text, p_on boolean)
returns json
language plpgsql security definer
set search_path = public
as $fn$
begin
  if not is_admin() then return json_build_object('ok', false, 'why', 'notadmin'); end if;
  update mt_ledgers set finalized_at = case when p_on then now() end,
                        finalized_by = case when p_on then my_member_id() end
   where id = p_id;
  return json_build_object('ok', true);
end;
$fn$;
revoke all on function mt_ledger_finalize(text, boolean) from public, anon;
grant execute on function mt_ledger_finalize(text, boolean) to authenticated;
