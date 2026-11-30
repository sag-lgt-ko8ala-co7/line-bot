// Supabase に service_role キーで接続できるかを確かめるスクリプト。
// 使い方：node --env-file=.env.local scripts/check-db.mjs
// 表示するのは件数だけ（FAQ の中身やキーは表示しない）。
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が読めません。--env-file=.env.local を付けて実行してください。");
  process.exitCode = 1;
} else {
  const supabase = createClient(url, key, { auth: { persistSession: false } });

  const published = await supabase.from("faqs").select("*", { count: "exact", head: true }).eq("is_published", true);
  const all = await supabase.from("faqs").select("*", { count: "exact", head: true });
  // reply_kind 列があるか（2つ目のマイグレーションが適用済みか）
  const replyKind = await supabase.from("messages").select("reply_kind", { head: true });

  const error = published.error ?? all.error ?? replyKind.error;
  if (error) {
    console.error("NG 接続またはテーブルの確認に失敗しました:", error.message);
    console.error("   キーが service_role（sb_secret_... か eyJ...）になっているか確認してください。");
    process.exitCode = 1;
  } else {
    console.log(`OK faqs：公開中 ${published.count} 件 / 全部で ${all.count} 件`);
    console.log("OK messages.reply_kind 列あり");
  }
}
