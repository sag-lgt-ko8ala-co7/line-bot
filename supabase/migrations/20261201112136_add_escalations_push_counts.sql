-- オーナー通知（F2）と bot の一時停止（F1-9）のためのテーブル・関数
-- 仕様：docs/requirements.md F1-9 / F2 / 5.4

-- =========================================================
-- messages.reply_kind に paused（一時停止中で返信しなかった）を追加
-- 20261129043138_add_reply_kind.sql で列と一緒に作った check 制約を作り直す
-- =========================================================
alter table public.messages drop constraint messages_reply_kind_check;
alter table public.messages add constraint messages_reply_kind_check
  check (reply_kind in ('answered', 'reservation', 'cannot_answer', 'ai_unavailable', 'non_text', 'paused'));

comment on column public.messages.reply_kind is
  '応答の種類：answered（FAQ で回答）/ reservation（予約案内文）/ cannot_answer（回答できない）/ ai_unavailable（AI の回数上限・時間切れ・エラー）/ non_text（テキスト以外）/ paused（一時停止中のため返信しなかった）';

-- =========================================================
-- escalations：答えられなかった質問と、オーナーへの通知・一時停止の記録
-- =========================================================
create table public.escalations (
  id            uuid primary key default gen_random_uuid(),
  message_id    uuid not null unique references public.messages (id) on delete cascade,
  line_user_id  text not null,
  notify_status text not null check (notify_status in ('sent', 'failed', 'skipped_limit', 'dry_run')),
  notified_at   timestamptz,
  pause_until   timestamptz,
  resolved_at   timestamptz,
  created_at    timestamptz not null default now()
);

comment on table  public.escalations is 'bot が答えられなかった質問（F1-5）。オーナー通知（F2）と bot の一時停止（F1-9）の記録。管理画面の「未回答一覧」の元になる';
comment on column public.escalations.id is '主キー';
comment on column public.escalations.message_id is '答えられなかった受信メッセージ（messages.id）。メッセージを消すと一緒に消える';
comment on column public.escalations.line_user_id is 'お客様の LINE ユーザーID（一時停止中かを調べるため messages から写す）';
comment on column public.escalations.notify_status is '通知の結果：sent（送信済み）/ failed（送信失敗）/ skipped_limit（月の上限のため送らず記録のみ）/ dry_run（テスト用。送らずに形だけ確認）';
comment on column public.escalations.notified_at is 'オーナーに通知した日時。送っていない場合は null';
comment on column public.escalations.pause_until is 'このお客様への自動返信を止める期限。通知が成功したときだけ入る';
comment on column public.escalations.resolved_at is 'オーナーが「対応済み」にした日時（F2-3、管理画面で使う）。未対応は null';
comment on column public.escalations.created_at is '作成日時';

-- 「このお客様は今止まっているか」を調べる
create index escalations_user_pause_idx on public.escalations (line_user_id, pause_until desc);
-- 未回答一覧（未対応を新しい順）
create index escalations_resolved_created_idx on public.escalations (resolved_at, created_at desc);

-- =========================================================
-- push_counts：月ごとの Push 送信数（F2-4 / F2-5）
-- =========================================================
create table public.push_counts (
  year_month        text primary key check (year_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  sent_count        integer not null default 0 check (sent_count >= 0),
  limit_notified_at timestamptz,
  updated_at        timestamptz not null default now()
);

comment on table  public.push_counts is 'オーナーへの Push 送信数（月ごと）。無料枠（月200通）を超えないよう、180通で通知を止める（F2-5）';
comment on column public.push_counts.year_month is '日本時間の年月（YYYY-MM）';
comment on column public.push_counts.sent_count is 'その月に送った Push の数（上限のお知らせも含む）';
comment on column public.push_counts.limit_notified_at is '「上限に達しました」をオーナーに送った日時。月に1回だけ送るため';
comment on column public.push_counts.updated_at is '更新日時';

-- =========================================================
-- Push 数を数える関数
-- 「数を確かめる → 増やす」を別々に行うと、同時に2件来たとき上限を超えることがある。
-- そのため1回の UPDATE で、条件を満たすときだけ増やす。
-- security definer にはせず（呼んだ人の権限で動く）、service_role だけが実行できるようにする。
-- =========================================================

-- 上限未満なら1つ増やして新しい数を返す。上限に達していれば null を返す
create or replace function public.reserve_push(p_year_month text, p_limit integer)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.push_counts (year_month) values (p_year_month)
  on conflict (year_month) do nothing;

  update public.push_counts
     set sent_count = sent_count + 1, updated_at = now()
   where year_month = p_year_month
     and sent_count < p_limit
  returning sent_count into v_count;

  return v_count;
end;
$$;

-- 送信に失敗したとき、増やした分を1つ戻す
create or replace function public.release_push(p_year_month text)
returns void
language sql
set search_path = ''
as $$
  update public.push_counts
     set sent_count = greatest(sent_count - 1, 0), updated_at = now()
   where year_month = p_year_month;
$$;

-- 「上限に達しました」のお知らせを、その月にまだ送っていなければ送る権利を取る。
-- 取れたら true（お知らせ1通分として送信数も1つ増やす）、もう送っていれば false
create or replace function public.claim_limit_notice(p_year_month text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_claimed boolean;
begin
  update public.push_counts
     set limit_notified_at = now(), sent_count = sent_count + 1, updated_at = now()
   where year_month = p_year_month
     and limit_notified_at is null
  returning true into v_claimed;

  return coalesce(v_claimed, false);
end;
$$;

comment on function public.reserve_push(text, integer) is '上限未満なら Push 送信数を1つ増やして新しい数を返す。上限なら null';
comment on function public.release_push(text) is 'Push の送信に失敗したとき、送信数を1つ戻す';
comment on function public.claim_limit_notice(text) is '上限のお知らせを月1回だけ送るための確認。送ってよければ true（送信数も1つ増やす）';

-- Supabase の初期設定では public の関数を anon / authenticated も実行できるため、外す
revoke execute on function public.reserve_push(text, integer)  from public, anon, authenticated;
revoke execute on function public.release_push(text)           from public, anon, authenticated;
revoke execute on function public.claim_limit_notice(text)     from public, anon, authenticated;
grant  execute on function public.reserve_push(text, integer)  to service_role;
grant  execute on function public.release_push(text)           to service_role;
grant  execute on function public.claim_limit_notice(text)     to service_role;

-- =========================================================
-- RLS：今までと同じく有効化・ポリシーなし（サーバーは service_role で読み書きする）
-- =========================================================
alter table public.escalations enable row level security;
alter table public.push_counts enable row level security;
