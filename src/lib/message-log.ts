import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase";

/** messages.reply_kind（requirements.md 5.4 ※） */
export type ReplyKind =
  | "answered"
  | "reservation"
  | "cannot_answer"
  | "ai_unavailable"
  | "non_text"
  | "paused";

export type MessageLog = {
  lineUserId: string;
  displayName: string | null;
  messageType: string;
  body: string | null;
  botReply: string | null;
  replyKind: ReplyKind;
  receivedAt: Date;
};

/** 回答可否（can_answer）。判定していないもの（テキスト以外・一時停止中）は null */
function toCanAnswer(kind: ReplyKind): boolean | null {
  switch (kind) {
    case "answered":
    case "reservation": // 予約案内は「回答できた」扱い（F1-4）
      return true;
    case "cannot_answer":
    case "ai_unavailable":
      return false;
    case "non_text":
    case "paused":
      return null;
  }
}

/**
 * 受信メッセージと bot の返信を記録する（F1-8）。記録した行の id を返す（escalations から参照するため）。
 * 記録に失敗しても返信はもう済んでいるので、例外は投げずにログに出し、null を返す。
 */
export async function saveMessageLog(log: MessageLog): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("messages")
    .insert({
      line_user_id: log.lineUserId,
      display_name: log.displayName,
      message_type: log.messageType,
      body: log.body,
      bot_reply: log.botReply,
      can_answer: toCanAnswer(log.replyKind),
      reply_kind: log.replyKind,
      received_at: log.receivedAt.toISOString(),
    })
    .select("id")
    .single();

  if (error) {
    console.error("[message-log] 記録に失敗しました", error.message);
    return null;
  }
  return data.id as string;
}
