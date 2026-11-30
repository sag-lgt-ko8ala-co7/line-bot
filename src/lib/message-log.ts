import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase";

/** messages.reply_kind（requirements.md 5.4 ※） */
export type ReplyKind = "answered" | "reservation" | "cannot_answer" | "ai_unavailable" | "non_text";

export type MessageLog = {
  lineUserId: string;
  displayName: string | null;
  messageType: string;
  body: string | null;
  botReply: string | null;
  replyKind: ReplyKind;
  receivedAt: Date;
};

/** 回答可否（can_answer）。テキスト以外は判定していないので null */
function toCanAnswer(kind: ReplyKind): boolean | null {
  switch (kind) {
    case "answered":
    case "reservation": // 予約案内は「回答できた」扱い（F1-4）
      return true;
    case "cannot_answer":
    case "ai_unavailable":
      return false;
    case "non_text":
      return null;
  }
}

/**
 * 受信メッセージと bot の返信を記録する（F1-8）。
 * 記録に失敗しても返信はもう済んでいるので、例外は投げずにログに出すだけにする。
 */
export async function saveMessageLog(log: MessageLog): Promise<void> {
  const { error } = await getSupabaseAdmin().from("messages").insert({
    line_user_id: log.lineUserId,
    display_name: log.displayName,
    message_type: log.messageType,
    body: log.body,
    bot_reply: log.botReply,
    can_answer: toCanAnswer(log.replyKind),
    reply_kind: log.replyKind,
    received_at: log.receivedAt.toISOString(),
  });

  if (error) {
    console.error("[message-log] 記録に失敗しました", error.message);
  }
}
