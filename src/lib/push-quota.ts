import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase";

/**
 * 通常の通知を送ってよい月の上限（F2-5）。無料枠は月 200 通。
 * 180 通に達したら通知を止め、「上限に達しました」を 1 回だけ送る（181 通目）。
 * オーナーが OA Manager から一斉配信などをすると、その分も無料枠を使うので余裕を残している。
 */
export const PUSH_LIMIT_PER_MONTH = 180;

/** 日本時間の年月（YYYY-MM）。月の数え方を日本時間にそろえる */
export function currentYearMonthJst(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  return `${year}-${month}`;
}

/**
 * 今月の Push を 1 通分「予約」する。上限未満なら送信数を 1 つ増やして新しい数を返し、上限なら null。
 * 数を確かめて増やす処理は DB の関数（reserve_push）で 1 回の操作として行う（同時に来ても上限を超えないため）。
 */
export async function reservePush(yearMonth: string): Promise<number | null> {
  const { data, error } = await getSupabaseAdmin().rpc("reserve_push", {
    p_year_month: yearMonth,
    p_limit: PUSH_LIMIT_PER_MONTH,
  });
  if (error) throw new Error(`Push 数の予約に失敗しました: ${error.message}`);
  return typeof data === "number" ? data : null;
}

/** 送信に失敗したとき、予約した 1 通分を戻す */
export async function releasePush(yearMonth: string): Promise<void> {
  const { error } = await getSupabaseAdmin().rpc("release_push", { p_year_month: yearMonth });
  if (error) throw new Error(`Push 数の取り消しに失敗しました: ${error.message}`);
}

/**
 * 「上限に達しました」のお知らせを、今月まだ送っていなければ送る権利を取る（送信数も 1 つ増える）。
 * 取れたら true。もう送っていれば false。
 */
export async function claimLimitNotice(yearMonth: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().rpc("claim_limit_notice", {
    p_year_month: yearMonth,
  });
  if (error) throw new Error(`上限のお知らせの確認に失敗しました: ${error.message}`);
  return data === true;
}
