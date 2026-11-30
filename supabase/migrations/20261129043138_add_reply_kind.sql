-- messages に「応答の種類」を追加する（requirements.md 5.4 ※）
-- can_answer（回答できたか）だけでは「予約案内を返した」「AI が使えなかった」を区別できないため。

alter table public.messages
  add column reply_kind text
    check (reply_kind in ('answered', 'reservation', 'cannot_answer', 'ai_unavailable', 'non_text'));

comment on column public.messages.reply_kind is
  '応答の種類：answered（FAQ で回答）/ reservation（予約案内文）/ cannot_answer（回答できない）/ ai_unavailable（AI の回数上限・時間切れ・エラー）/ non_text（テキスト以外）。返信していない場合は null';

-- 未回答の一覧や件数の確認で「種類ごと・新しい順」に絞り込むため
create index messages_reply_kind_received_idx on public.messages (reply_kind, received_at desc);
