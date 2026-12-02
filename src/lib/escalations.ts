import "server-only";

import type { NotifyStatus } from "@/lib/owner-notify";
import { getSupabaseAdmin } from "@/lib/supabase";

/**
 * このお客様への自動返信を一時停止中か（F1-9）。
 * DB が読めないときは「止まっていない」として扱う（bot が黙り続けるより、返事をするほうを選ぶ）。
 */
export async function isPaused(lineUserId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("escalations")
    .select("id")
    .eq("line_user_id", lineUserId)
    .gt("pause_until", new Date().toISOString())
    .limit(1);

  if (error) {
    console.error("[escalations] 一時停止の確認に失敗しました", error.message);
    return false;
  }
  return data.length > 0;
}

/**
 * 答えられなかった質問を記録する（F2-3 の未回答一覧の元）。
 * 一時停止は、通知が成功したとき（テストの dry_run を含む）だけかける。
 * 通知できていないのに bot だけが黙ると、お客様が待たされるため。
 */
export async function saveEscalation(params: {
  messageId: string;
  lineUserId: string;
  notifyStatus: NotifyStatus;
  /** 通知文に書いた停止期限。通知が届いたときだけ記録する */
  pauseUntil: Date;
}): Promise<{ pauseUntil: Date | null }> {
  const now = new Date();
  const notified = params.notifyStatus === "sent" || params.notifyStatus === "dry_run";
  const pauseUntil = notified ? params.pauseUntil : null;

  const { error } = await getSupabaseAdmin()
    .from("escalations")
    .insert({
      message_id: params.messageId,
      line_user_id: params.lineUserId,
      notify_status: params.notifyStatus,
      notified_at: notified ? now.toISOString() : null,
      pause_until: pauseUntil?.toISOString() ?? null,
    });

  if (error) {
    console.error("[escalations] 記録に失敗しました", error.message);
    return { pauseUntil: null };
  }
  return { pauseUntil };
}
