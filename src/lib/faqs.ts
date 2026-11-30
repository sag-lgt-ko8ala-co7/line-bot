import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase";

export type Faq = {
  question: string;
  answer: string;
};

/**
 * bot の回答に使う FAQ（公開中のものだけ、並び順どおり）。
 * 保存した直後から回答に反映されるよう、キャッシュせず毎回取得する（F3-7）。
 */
export async function getPublishedFaqs(): Promise<Faq[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("faqs")
    .select("question, answer")
    .eq("is_published", true)
    .order("sort_order", { ascending: true });

  if (error) {
    throw new Error(`FAQ の取得に失敗しました: ${error.message}`);
  }
  return data;
}
