/**
 * bot が送る定型文。AI に書かせず、決まった文面をそのまま送るもの。
 * 前半はお客様への返信、後半はオーナーへの通知。
 */

// =========================================================
// お客様への返信
// =========================================================

/** お店の電話番号（予約案内文と、答えられないときの文で同じものを使う） */
const SHOP_PHONE = "03-1234-5678";

/** 予約・空き状況の質問への案内文（requirements.md F1-4。決定済みの文面なので変えない） */
export const RESERVATION_GUIDE = `ご予約はお電話またはこのLINEで受け付けています。
LINEの場合は、ご希望の日時とメニューをお送りください。
スタッフが確認して、ご予約できるかお返事します。
お電話：${SHOP_PHONE}`;

/**
 * FAQ に無い質問への返信（F1-5）。オーナーに通知し、オーナーがチャットで返事をする。
 * 通知に失敗した・月の上限で送れなかった場合も、チャットは ON なのでお客様のメッセージは
 * LINE公式アカウントのアプリに残り、オーナーが確認できる。そのため返事を約束してよい。
 */
export const CANNOT_ANSWER_REPLY = `確認してお返事しますので、少々お待ちください。お急ぎの場合はお電話（${SHOP_PHONE}）でお問い合わせください。`;

/**
 * AI が使えないとき（無料枠の回数上限・時間切れ・エラー）の返信。bot が黙らないようにするため。
 * この場合はオーナーに通知しない（上限に当たっている間に Push が続けて飛び、月 200 通の枠を使い切るのを防ぐため）。
 * 誰も返事をしないので、返事は約束せず、送り直してもらう文にしている。
 */
export const AI_UNAVAILABLE_REPLY =
  "ただいま自動応答が混み合っています。お手数ですが、少し時間をおいてからもう一度お送りください。";

/** テキスト以外（スタンプ・画像など）への返信（F1-7） */
export const NON_TEXT_REPLY = "申し訳ありません、テキストでお送りください。";

// =========================================================
// オーナーへの通知（Push）
// =========================================================

/** 通知に載せる質問の最大文字数。長い質問はアプリのチャットで全文を見てもらう */
const NOTICE_QUESTION_MAX_CHARS = 100;

/**
 * 答えられなかった質問の通知文（F2-1：表示名・質問内容・受信時刻）。
 * 通知はオーナーのスマホのロック画面にも出るので、LINE のユーザーIDは載せない。
 */
export function buildEscalationNotice(params: {
  displayName: string | null;
  question: string;
  receivedAt: Date;
  /** このお客様への自動返信を止める期限（F1-9） */
  pauseUntil: Date;
}): string {
  const name = params.displayName ? `${params.displayName} さん` : "（お名前を取得できませんでした）";
  const time = formatJst(params.receivedAt, { withDate: true });
  // 停止が日付をまたぐとき（夜の質問など）だけ日付も付ける
  const pauseUntil = formatJst(params.pauseUntil, {
    withDate: jstDateKey(params.pauseUntil) !== jstDateKey(params.receivedAt),
  });

  // 絵文字などで文字が途中で切れないよう、1 文字ずつに分けてから数える
  const chars = Array.from(params.question.trim());
  const question =
    chars.length > NOTICE_QUESTION_MAX_CHARS
      ? `${chars.slice(0, NOTICE_QUESTION_MAX_CHARS).join("")}…（続きはチャットで）`
      : chars.join("");

  return `【未回答の質問】
お客様：${name}
受信：${time}
質問：${question}

LINE公式アカウントのアプリのチャットから返信してください。
このお客様への自動返信は ${pauseUntil} まで止めています。`;
}

/** 月の通知数が上限に達したときのお知らせ（F2-5。月に 1 回だけ送る） */
export const PUSH_LIMIT_NOTICE = `【お知らせ】今月の通知の上限に達しました。
LINEの無料の送信数を超えないよう、今月はこれ以降、未回答の質問をお知らせしません。
LINE公式アカウントのアプリのチャットで、お客様からのメッセージを確認してください。
来月1日から通知を再開します。`;

/** 日本時間で「12/1 14:05」または「14:05」の形にする */
function formatJst(date: Date, options: { withDate: boolean }): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    ...(options.withDate ? { month: "numeric", day: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** 日本時間の日付（同じ日かどうかを比べるため） */
function jstDateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(date);
}
