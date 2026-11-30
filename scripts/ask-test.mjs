// ローカルで「質問 → AI の判定 → 記録」を確かめるスクリプト。
// 使い方（pnpm dev を起動した状態で）：
//   node --env-file=.env.local scripts/ask-test.mjs "駐車場はありますか"
//   node --env-file=.env.local scripts/ask-test.mjs --sticker      ← スタンプを送ったことにする
//
// LINE と同じ形の署名付きメッセージを手元のサーバーに送り、messages テーブルに記録された結果を表示する。
// 返信トークンは偽物なので、LINE への返信はサーバーのログで「返信に失敗しました」になる（想定どおり）。
// 記録はテスト用のユーザーID（TEST_USER_ID）で残る。消すときは SQL Editor で：
//   delete from public.messages where line_user_id = 'Utest-local-script';
import { createHmac, randomUUID } from "node:crypto";

import { createClient } from "@supabase/supabase-js";

const URL = "http://localhost:3000/api/webhook";
const TEST_USER_ID = "Utest-local-script";

const { LINE_CHANNEL_SECRET, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!LINE_CHANNEL_SECRET || !NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("環境変数が読めません。--env-file=.env.local を付けて実行してください。");
  process.exit(1);
}

const arg = process.argv[2];
if (!arg) {
  console.error('質問を指定してください。例：node --env-file=.env.local scripts/ask-test.mjs "駐車場はありますか"');
  process.exit(1);
}
const message =
  arg === "--sticker"
    ? { id: "test", type: "sticker", packageId: "1", stickerId: "1", stickerResourceType: "STATIC" }
    : { id: "test", type: "text", text: arg, quoteToken: "test" };

const timestamp = Date.now();
const body = JSON.stringify({
  destination: "Utest",
  events: [
    {
      type: "message",
      mode: "active",
      timestamp,
      source: { type: "user", userId: TEST_USER_ID },
      webhookEventId: randomUUID(),
      deliveryContext: { isRedelivery: false },
      replyToken: "test-reply-token",
      message,
    },
  ],
});
const signature = createHmac("sha256", LINE_CHANNEL_SECRET).update(body).digest("base64");

const started = Date.now();
const res = await fetch(URL, {
  method: "POST",
  headers: { "content-type": "application/json", "x-line-signature": signature },
  body,
});
const elapsed = Date.now() - started;
if (res.status !== 200) {
  console.error(`NG サーバーが ${res.status} を返しました`);
  process.exitCode = 1;
} else {
  // サーバーは記録まで終えてから 200 を返すので、この時点で行ができている
  const supabase = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
  const { data, error } = await supabase
    .from("messages")
    .select("reply_kind, can_answer, bot_reply")
    .eq("line_user_id", TEST_USER_ID)
    .eq("received_at", new Date(timestamp).toISOString())
    .maybeSingle();

  if (error || !data) {
    console.error("NG 記録が見つかりません", error?.message ?? "");
    process.exitCode = 1;
  } else {
    console.log(`質問      : ${arg}`);
    console.log(`reply_kind: ${data.reply_kind}（can_answer=${data.can_answer}）  処理時間 ${elapsed}ms`);
    console.log(`返信文    : ${data.bot_reply}`);
  }
}
