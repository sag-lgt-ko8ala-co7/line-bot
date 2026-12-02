// Supabase に service_role キーで接続でき、マイグレーションが適用済みかを確かめるスクリプト。
// 使い方：node --env-file=.env.local scripts/check-db.mjs
// 表示するのは件数と OK/NG だけ（中身やキーは表示しない）。
//
// 注意：件数だけを聞く方法（select の head: true）は、テーブルが無くてもエラーにならない。
// そのため「テーブル・列があるか」は、列を指定して 0 行だけ取り出す方法で確かめる。
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が読めません。--env-file=.env.local を付けて実行してください。");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

let ok = true;

/** テーブルと列があるかを確かめる（0 行だけ取り出す。無ければ 404 エラーになる） */
async function checkColumns(label, table, columns) {
  const { error } = await supabase.from(table).select(columns).limit(0);
  if (error) {
    ok = false;
    console.error(`NG ${label}：${error.message}`);
  } else {
    console.log(`OK ${label}`);
  }
}

async function count(table, filter) {
  let query = supabase.from(table).select("*", { count: "exact", head: true });
  if (filter) query = filter(query);
  const { count: n } = await query;
  return n;
}

// 1つ目のマイグレーション
await checkColumns("faqs", "faqs", "id, question, answer, is_published, sort_order");
await checkColumns("menu_items", "menu_items", "id, category, name, price");
// 2つ目のマイグレーション
await checkColumns("messages（reply_kind 列あり）", "messages", "id, line_user_id, body, bot_reply, can_answer, reply_kind");
// 3つ目のマイグレーション
await checkColumns("escalations", "escalations", "id, message_id, line_user_id, notify_status, notified_at, pause_until, resolved_at");
await checkColumns("push_counts", "push_counts", "year_month, sent_count, limit_notified_at");

// Push 数の関数を service_role で呼べるか。存在しない年月を指定するので、どの行も変わらない
const release = await supabase.rpc("release_push", { p_year_month: "1900-01" });
if (release.error) {
  ok = false;
  console.error(`NG Push 数の関数（release_push）：${release.error.message}`);
} else {
  console.log("OK Push 数の関数（release_push）を呼べる");
}

if (ok) {
  const published = await count("faqs", (q) => q.eq("is_published", true));
  const all = await count("faqs");
  console.log(`   faqs：公開中 ${published} 件 / 全部で ${all} 件`);
  console.log(`   escalations：${await count("escalations")} 件 / push_counts：${await count("push_counts")} 件`);
} else {
  console.error("   キーが service_role（sb_secret_... か eyJ...）になっているか、マイグレーションを実行したか確認してください。");
  process.exitCode = 1;
}
