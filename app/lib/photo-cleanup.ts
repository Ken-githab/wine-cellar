import { del } from "@vercel/blob";

type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;

export function isBlobUrl(url: string): boolean {
  try {
    return new URL(url).hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}

// 行の更新・削除が終わった後に呼ぶこと。
// 「飲む→記録」でセラーの写真URLがテイスティング記録に転記されるため、
// どの行からも参照されなくなったBlobだけを削除する。
export async function deletePhotosIfUnreferenced(sql: Sql, candidates: unknown) {
  const urls = (Array.isArray(candidates) ? candidates : [])
    .filter((p): p is string => typeof p === "string" && isBlobUrl(p));
  if (urls.length === 0) return;

  // ワイン会を丸ごと削除した場合も、全候補の参照先を1回の問い合わせで確認する。
  const rows = await sql`
    select distinct candidate.url
      from jsonb_array_elements_text(${JSON.stringify(urls)}::jsonb) candidate(url)
     where not exists (select 1 from wines where photos @> jsonb_build_array(candidate.url))
       and not exists (select 1 from cellar_wines where photos @> jsonb_build_array(candidate.url))
       and not exists (select 1 from tasting_event_notes where photos @> jsonb_build_array(candidate.url))
       and not exists (select 1 from tasting_event_members where group_photo_url = candidate.url)
       and not exists (select 1 from tasting_event_wines where photo_url = candidate.url)
  ` as Array<{ url: string }>;
  const orphans = rows.map(({ url }) => url);
  if (orphans.length === 0) return;

  try {
    await del(orphans);
  } catch {
    // Blob削除の失敗でリクエスト全体を落とさない（孤児Blobが残るだけ）
  }
}
