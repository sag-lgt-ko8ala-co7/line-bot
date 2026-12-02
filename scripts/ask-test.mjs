// ローカルで「質問 → AI の判定 → 返信 → 記録 → オーナー通知・一時停止」を確かめるスクリプト。
// 使い方（pnpm dev を起動した状態で）：
//   node --env-file=.env.local scripts/ask-test.mjs "駐車場はありますか"
//   node --env-file=.env.local scripts/ask-test.mjs --sticker      ← スタンプを送ったことにする
//   node --env-file=.env.local scripts/ask-test.mjs --unpause      ← テスト用ユーザーの一時停止を解除する
//   node --env-file=.env.local scripts/ask-test.mjs --cleanup      ← テスト用ユーザーの記録を全部消す
//
// LINE と同じ形の署名付きメッセージを手元のサーバーに送り、messages / escalations に記録された結果を表示する。
// 返信トークンは偽物なので、LINE への返信はサーバーのログで「返信に失敗しました」になる（想定どおり）。
// オーナー通知を本当に送らないよう、サーバーは LINE_PUSH_DRY_RUN=true で起動しておくこと。
// 記録はテスト用のユーザーID（TEST_USER_ID）で残る（--cleanup で消える。escalations も一緒に消える）。
// ※push_counts（月の Push 数）は本番と共通なので、このスクリプトでは消さない。テスト後に手で戻す。
//
// 終わり方は process.exit() ではなく process.exitCode を使う（Windows で fetch の後始末中に落ちることがあるため）。
import { createHmac, randomUUID } from "node:crypto";

import { createClient } from "@supabase/supabase-js";

const URL = "http://localhost:3000/api/webhook";
const TEST_USER_ID = "Utest-local-script";

const { LINE_CHANNEL_SECRET, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;

async function main() {
  if (!LINE_CHANNEL_SECRET || !NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error("環境変数が読めません。--env-file=.env.local を付けて実行してください。");
    return false;
  }
  const supabase = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  const arg = process.argv[2];
  if (!arg) {
    console.error('質問を指定してください。例：node --env-file=.env.local scripts/ask-test.mjs "駐車場はありますか"');
    return false;
  }
  if (arg === "--unpause") return unpause(supabase);
  if (arg === "--cleanup") return cleanup(supabase);
  return ask(supabase, arg);
}

/** テスト用ユーザーの一時停止を、今の時刻で終わらせる */
async function unpause(supabase) {
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("escalations")
    .update({ pause_until: now })
    .eq("line_user_id", TEST_USER_ID)
    .gt("pause_until", now);
  console.log(error ? `NG ${error.message}` : "OK テスト用ユーザーの一時停止を解除しました");
  return !error;
}

/** テスト用ユーザーの messages を消す（escalations は on delete cascade で一緒に消える） */
async function cleanup(supabase) {
  const { error, count } = await supabase
    .from("messages")
    .delete({ count: "exact" })
    .eq("line_user_id", TEST_USER_ID);
  console.log(
    error ? `NG ${error.message}` : `OK テスト用ユーザーの記録を ${count} 件消しました（escalations も一緒に消えます）`,
  );
  return !error;
}

/** 署名付きのテスト用メッセージを送り、記録された結果を表示する */
async function ask(supabase, arg) {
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
    return false;
  }

  // サーバーは記録・通知まで終えてから 200 を返すので、この時点で行ができている
  const { data, error } = await supabase
    .from("messages")
    .select("id, reply_kind, can_answer, bot_reply")
    .eq("line_user_id", TEST_USER_ID)
    .eq("received_at", new Date(timestamp).toISOString())
    .maybeSingle();
  if (error || !data) {
    console.error("NG 記録が見つかりません", error?.message ?? "");
    return false;
  }

  console.log(`質問      : ${arg}`);
  console.log(`reply_kind: ${data.reply_kind}（can_answer=${data.can_answer}）  処理時間 ${elapsed}ms`);
  console.log(`返信文    : ${data.bot_reply ?? "（返信しない）"}`);

  const { data: escalation } = await supabase
    .from("escalations")
    .select("notify_status, pause_until")
    .eq("message_id", data.id)
    .maybeSingle();
  if (escalation) {
    const pause = escalation.pause_until
      ? new Date(escalation.pause_until).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })
      : "なし";
    console.log(`通知      : ${escalation.notify_status}（一時停止の期限：${pause}）`);
  } else {
    console.log("通知      : なし（escalations の行なし）");
  }
  return true;
}

process.exitCode = (await main()) ? 0 : 1;
