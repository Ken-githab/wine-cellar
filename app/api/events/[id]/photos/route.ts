import { NextRequest, NextResponse } from "next/server";
import { getRequestUser, unauthorized } from "@/app/lib/api-auth";
import { getSql } from "@/app/lib/db";
import { deletePhotosIfUnreferenced } from "@/app/lib/photo-cleanup";

// /api/photos が発行する本人用のURLだけを受け付ける。
function validPhoto(src: unknown, userId: string): src is string {
  if (typeof src !== "string") return false;
  const match = /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/photos\/([^/]+)\/[a-zA-Z0-9_-]+\.jpg$/.exec(src);
  return match?.[1] === userId;
}

function validPhotos(value: unknown, userId: string): value is string[] {
  return Array.isArray(value) && value.length <= 5 && new Set(value).size === value.length &&
    value.every((src) => validPhoto(src, userId));
}

/** ワイン会の集合写真。本人の参加行だけを、画面を開いたときの写真と一致する場合に更新する。 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = getRequestUser(request);
  if (!user) return unauthorized();
  const { id } = await context.params;
  const data = await request.json().catch(() => null);
  if (data?.viewerId !== user.id) {
    return NextResponse.json({ error: "アカウントを確認して開き直してください。" }, { status: 403 });
  }
  const { previous, groupPhotoUrl } = data;
  if ((previous !== null && !validPhoto(previous, user.id)) ||
      (groupPhotoUrl !== null && !validPhoto(groupPhotoUrl, user.id))) {
    return NextResponse.json({ error: "集合写真を確認してください。" }, { status: 400 });
  }

  const sql = getSql();
  const rows = await sql`
    update tasting_event_members set group_photo_url = ${groupPhotoUrl}
     where event_id = ${id} and user_id = ${user.id}
       and group_photo_url is not distinct from ${previous}
    returning group_photo_url
  ` as Array<{ group_photo_url: string | null }>;
  if (!rows.length) {
    return NextResponse.json({ error: "集合写真を保存できませんでした。ワイン会を開き直してください。" }, { status: 409 });
  }
  if (previous && previous !== groupPhotoUrl) {
    await deletePhotosIfUnreferenced(sql, [previous]).catch(() => {
      console.warn("ワイン会の集合写真の削除確認に失敗しました");
    });
  }
  return NextResponse.json({ groupPhotoUrl: rows[0].group_photo_url });
}

/** 写真だけを更新。評価の自動保存が前後しても、互いの変更を上書きしない。 */
export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = getRequestUser(request);
  if (!user) return unauthorized();
  const { id } = await context.params;
  const data = await request.json().catch(() => null);
  if (data?.viewerId !== user.id) {
    return NextResponse.json({ error: "アカウントを確認して開き直してください。" }, { status: 403 });
  }
  const { eventWineId, photos, previous } = data;
  if (typeof eventWineId !== "string" || !validPhotos(photos, user.id) || !validPhotos(previous, user.id)) {
    return NextResponse.json({ error: "写真はご自身が追加した5枚までです。" }, { status: 400 });
  }

  const sql = getSql();
  const expected = JSON.stringify(previous);
  const rows = await sql`
    insert into tasting_event_notes (event_wine_id, user_id, photos)
    select w.id, ${user.id}, ${JSON.stringify(photos)}::jsonb
      from tasting_event_wines w
      join tasting_events e on e.id = w.event_id
      left join tasting_event_notes n on n.event_wine_id = w.id and n.user_id = ${user.id}
     where w.id = ${eventWineId} and e.id = ${id}
       and (e.owner_user_id = ${user.id} or exists (
         select 1 from tasting_event_members m where m.event_id = e.id and m.user_id = ${user.id}
       ))
       and coalesce(n.photos, '[]'::jsonb) = ${expected}::jsonb
    on conflict (event_wine_id, user_id) do update
       set photos = excluded.photos, updated_at = now()
     where tasting_event_notes.photos = ${expected}::jsonb
    returning photos, updated_at
  ` as Array<{ photos: string[]; updated_at: string }>;

  if (!rows.length) {
    return NextResponse.json({ error: "写真を保存できませんでした。ワイン会を開き直して確認してください。" }, { status: 409 });
  }
  const removed = previous.filter((url) => !photos.includes(url));
  await deletePhotosIfUnreferenced(sql, removed).catch(() => {
    console.warn("ワイン会の写真の削除確認に失敗しました");
  });
  return NextResponse.json({ photos: rows[0].photos, updatedAt: rows[0].updated_at });
}
