import "server-only";

/**
 * 環境変数をまとめて読むところ。process.env を直接読まず、ここを通す。
 * 値が無いときは、どの変数が足りないか分かるエラーで止める（値そのものはエラーに出さない）。
 * 読むのは関数を呼んだとき。そのため、ビルド時に値が無くてもビルドは失敗しない。
 */
function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `環境変数 ${name} が設定されていません。.env.local（Vercel では Environment Variables）を確認してください。`,
    );
  }
  return value;
}

export function getLineEnv() {
  return {
    channelSecret: required("LINE_CHANNEL_SECRET"),
    channelAccessToken: required("LINE_CHANNEL_ACCESS_TOKEN"),
  };
}

export function getSupabaseEnv() {
  return {
    url: required("NEXT_PUBLIC_SUPABASE_URL"),
    serviceRoleKey: required("SUPABASE_SERVICE_ROLE_KEY"),
  };
}

/** bot の一時停止時間の初期値（F1-9。requirements.md Q4 で 3 時間に決定） */
const DEFAULT_BOT_PAUSE_MINUTES = 180;

/**
 * オーナー通知（F2）と一時停止（F1-9）の設定。
 * 停止時間は管理画面（F3-6）を作るまでの間、環境変数で指定する。
 */
export function getOwnerEnv() {
  const rawPause = process.env.BOT_PAUSE_MINUTES;
  const pauseMinutes = rawPause ? Number(rawPause) : DEFAULT_BOT_PAUSE_MINUTES;
  if (!Number.isInteger(pauseMinutes) || pauseMinutes <= 0) {
    throw new Error("環境変数 BOT_PAUSE_MINUTES は 1 以上の整数（分）で指定してください。");
  }
  return {
    ownerUserId: required("OWNER_LINE_USER_ID"),
    pauseMinutes,
  };
}

/**
 * true のとき、オーナーへの Push を本当には送らず、LINE の「形だけ確かめる API」（validate）を呼ぶ。
 * Push は無料枠の通数を使うので、手元のテストではこれを使う。本番（Vercel）には設定しない。
 */
export function isPushDryRun(): boolean {
  return process.env.LINE_PUSH_DRY_RUN === "true";
}

/** 練習用の Gemini。本番で Claude に差し替えるときは、ここと src/lib/ai.ts を変える */
export function getAiEnv() {
  return {
    apiKey: required("GEMINI_API_KEY"),
    model: required("GEMINI_MODEL"),
  };
}
