-- 初期テーブル：faqs / menu_items / messages
-- 仕様：docs/requirements.md 5.4
-- shop_info / escalations / push_counts は使う段階で別のマイグレーションとして追加する。

-- =========================================================
-- updated_at を自動で更新する共通関数
-- =========================================================
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

comment on function public.set_updated_at() is '行の更新時に updated_at を現在時刻にするトリガー関数';

-- =========================================================
-- faqs：よくある質問（F3-4）
-- =========================================================
create table public.faqs (
  id           uuid primary key default gen_random_uuid(),
  question     text not null check (length(trim(question)) > 0),
  answer       text not null check (length(trim(answer)) > 0),
  is_published boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table  public.faqs is 'よくある質問。bot が回答の根拠にする。キャンペーンもここで管理する';
comment on column public.faqs.id is '主キー';
comment on column public.faqs.question is '質問文';
comment on column public.faqs.answer is '回答文';
comment on column public.faqs.is_published is '公開フラグ。false の項目は bot の回答に使わない';
comment on column public.faqs.sort_order is '管理画面での並び順（小さい順）';
comment on column public.faqs.created_at is '作成日時';
comment on column public.faqs.updated_at is '更新日時（トリガーで自動更新）';

-- bot は「公開中のものを並び順で」取得する
create index faqs_published_sort_idx on public.faqs (is_published, sort_order);

create trigger faqs_set_updated_at
  before update on public.faqs
  for each row execute function public.set_updated_at();

-- =========================================================
-- menu_items：メニュー・料金（F3-3）
-- =========================================================
create table public.menu_items (
  id               uuid primary key default gen_random_uuid(),
  category         text not null check (length(trim(category)) > 0),
  name             text not null check (length(trim(name)) > 0),
  price            integer not null check (price >= 0),
  duration_minutes integer check (duration_minutes is null or duration_minutes > 0),
  note             text,
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

comment on table  public.menu_items is 'メニューと料金。bot が料金の質問に答える根拠にする';
comment on column public.menu_items.id is '主キー';
comment on column public.menu_items.category is 'カテゴリ（カット / カラー / パーマ など）';
comment on column public.menu_items.name is 'メニュー名';
comment on column public.menu_items.price is '料金（税込・円）';
comment on column public.menu_items.duration_minutes is '所要時間の目安（分）。未設定は null';
comment on column public.menu_items.note is '備考';
comment on column public.menu_items.sort_order is '管理画面・bot での並び順（小さい順）';
comment on column public.menu_items.created_at is '作成日時';
comment on column public.menu_items.updated_at is '更新日時（トリガーで自動更新）';

create index menu_items_sort_idx on public.menu_items (sort_order);

create trigger menu_items_set_updated_at
  before update on public.menu_items
  for each row execute function public.set_updated_at();

-- =========================================================
-- messages：受信メッセージと bot の回答の記録（F1-8）
-- =========================================================
create table public.messages (
  id            uuid primary key default gen_random_uuid(),
  line_user_id  text not null,
  display_name  text,
  message_type  text not null,
  body          text,
  bot_reply     text,
  can_answer    boolean,
  received_at   timestamptz not null,
  created_at    timestamptz not null default now()
);

comment on table  public.messages is 'お客様からの受信メッセージと bot の回答。保存から6か月で削除する（requirements.md 4章）';
comment on column public.messages.id is '主キー';
comment on column public.messages.line_user_id is 'LINE のユーザーID';
comment on column public.messages.display_name is 'LINE の表示名（取得できない場合は null）';
comment on column public.messages.message_type is 'LINE のメッセージ種別（text / sticker / image など）';
comment on column public.messages.body is 'メッセージ本文。テキスト以外は null';
comment on column public.messages.bot_reply is 'bot が返した文面。返信しなかった場合は null';
comment on column public.messages.can_answer is 'bot が回答できたか。判定していない場合は null';
comment on column public.messages.received_at is 'LINE がメッセージを受け取った日時（Webhook の timestamp）';
comment on column public.messages.created_at is 'DB に記録した日時';

-- お客様ごとの履歴（一時停止の判定など）
create index messages_user_received_idx on public.messages (line_user_id, received_at desc);
-- 6か月より古い履歴の削除、新しい順の一覧
create index messages_received_idx on public.messages (received_at);

-- =========================================================
-- RLS（行レベルセキュリティ）
-- 3テーブルとも有効化し、ポリシーはまだ作らない。
-- → anon / authenticated キーからは読み書きできない（全拒否）。
--   サーバー（Webhook）は service_role キーで接続するので RLS の影響を受けない。
-- 管理画面（F3）を作る段階で、オーナーだけが読み書きできるポリシーを追加する。
-- 今「ログインしていれば誰でも可」のポリシーを入れると、Supabase の初期設定では
-- 誰でもユーザー登録できてしまい、お客様のメッセージが読まれる恐れがあるため。
-- =========================================================
alter table public.faqs       enable row level security;
alter table public.menu_items enable row level security;
alter table public.messages   enable row level security;
