import { NextRequest, NextResponse } from "next/server";
import { getRequestUser, unauthorized } from "@/app/lib/api-auth";
import { getSql } from "@/app/lib/db";
import { toIsoDate } from "@/app/lib/event-date";
import { normalizeEventNoteInput, sharedEventMemo } from "@/app/lib/event-notes";
import { deletePhotosIfUnreferenced } from "@/app/lib/photo-cleanup";

async function canAccess(sql: ReturnType<typeof getSql>, eventId: string, userId: string) {
  const rows = (await sql`
    select 1 from tasting_events e
    where e.id = ${eventId}
      and (e.owner_user_id = ${userId}
           or exists (select 1 from tasting_event_members m
                       where m.event_id = e.id and m.user_id = ${userId}))
  `) as unknown[];
  return rows.length > 0;
}

/** ワイン会の中身。自分の評価と、他の参加者の評価(見比べ用)を返す */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = getRequestUser(request);
  if (!user) return unauthorized();
  const { id } = await context.params;

  const sql = getSql();
  if (!(await canAccess(sql, id, user.id))) {
    return NextResponse.json({ error: "このワイン会は表示できません。" }, { status: 404 });
  }

  const events = (await sql`
    select e.*, viewer.group_photo_url,
      (select coalesce(array_agg(u.email), '{}')
         from tasting_event_members m join app_users u on u.id = m.user_id
        where m.event_id = e.id) as member_emails
    from tasting_events e
    left join tasting_event_members viewer on viewer.event_id = e.id and viewer.user_id = ${user.id}
    where e.id = ${id}
  `) as Array<Record<string, unknown>>;
  const event = events[0];

  const wines = (await sql`
    select * from tasting_event_wines where event_id = ${id} order by position
  `) as Array<Record<string, unknown>>;

  const myNotes = (await sql`
    select n.* from tasting_event_notes n
      join tasting_event_wines w on w.id = n.event_wine_id
     where w.event_id = ${id} and n.user_id = ${user.id}
  `) as Array<Record<string, unknown>>;

  const otherNotes = (await sql`
    select n.event_wine_id, n.rating, n.detailed, n.memo, n.exam_tasting, n.exam_reviews, u.email
      from tasting_event_notes n
      join tasting_event_wines w on w.id = n.event_wine_id
      join app_users u on u.id = n.user_id
     where w.event_id = ${id} and n.user_id <> ${user.id}
  `) as Array<Record<string, unknown>>;

  return NextResponse.json({
    viewerId: user.id,
    event: {
      id: event.id as string,
      groupPhotoUrl: event.group_photo_url ?? null,
      title: event.title as string,
      eventDate: toIsoDate(event.event_date),
      venue: (event.venue as string) ?? "",
      note: (event.note as string) ?? "",
      isOwner: event.owner_user_id === user.id,
      memberEmails: (event.member_emails as string[]) ?? [],
      wineCount: wines.length,
      wines: wines.map((w) => ({
        id: w.id as string,
        position: Number(w.position),
        name: w.name as string,
        producer: (w.producer as string) ?? "",
        vintage: (w.vintage as string) ?? "",
        country: (w.country as string) ?? "",
        region: (w.region as string) ?? "",
        grapeVariety: (w.grape_variety as string) ?? "",
        wineType: (w.wine_type as string) ?? "",
        price: (w.price as string) ?? "",
        url: (w.url as string) ?? "",
        photoUrl: (w.photo_url as string) ?? "",
        guide: (w.guide as Record<string, unknown>) ?? {},
      })),
      myNotes: myNotes.map((n) => ({
        photos: n.photos ?? [],
        ...normalizeEventNoteInput({
          eventWineId: n.event_wine_id as string,
          rating: n.rating,
          detailed: n.detailed,
          memo: n.memo,
          examTasting: n.exam_tasting,
          examReviews: n.exam_reviews,
        }),
        updatedAt: String(n.updated_at),
      })),
      otherNotes: otherNotes.map((n) => ({
        ...normalizeEventNoteInput({
          eventWineId: n.event_wine_id as string,
          rating: n.rating,
          detailed: n.detailed,
          memo: sharedEventMemo(String(n.memo ?? "")),
          examTasting: n.exam_tasting,
          examReviews: n.exam_reviews,
        }),
        email: n.email as string,
      })),
    },
  });
}

/** 自分の評価を保存する。他の参加者の記録には触れない */
export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = getRequestUser(request);
  if (!user) return unauthorized();
  const { id } = await context.params;

  const sql = getSql();
  if (!(await canAccess(sql, id, user.id))) {
    return NextResponse.json({ error: "このワイン会は編集できません。" }, { status: 404 });
  }

  const data = await request.json();
  const eventWineId: string = data.eventWineId;
  // 他のイベントのワインIDを渡されても書き込めないようにする
  const owned = (await sql`
    select 1 from tasting_event_wines where id = ${eventWineId} and event_id = ${id}
  `) as unknown[];
  if (!owned.length) {
    return NextResponse.json({ error: "対象のワインが見つかりません。" }, { status: 400 });
  }

  const normalized = normalizeEventNoteInput({
    eventWineId,
    rating: data.rating,
    detailed: data.detailed,
    memo: data.memo,
    examTasting: data.examTasting,
    examReviews: data.examReviews,
  });

  await sql`
    insert into tasting_event_notes (
      event_wine_id, user_id, rating, detailed, memo, exam_tasting, exam_reviews, updated_at
    )
    values (
      ${eventWineId},
      ${user.id},
      ${normalized.rating},
      ${JSON.stringify(normalized.detailed)},
      ${normalized.memo},
      ${normalized.examTasting ? JSON.stringify(normalized.examTasting) : null},
      ${normalized.examReviews ? JSON.stringify(normalized.examReviews) : null},
      now()
    )
    on conflict (event_wine_id, user_id) do update
      set rating = excluded.rating,
          detailed = excluded.detailed,
          memo = excluded.memo,
          exam_tasting = excluded.exam_tasting,
          exam_reviews = excluded.exam_reviews,
          updated_at = now()
  `;
  return NextResponse.json({ ok: true });
}

/** ワイン会の名前などを書き換える。主催者のみ */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = getRequestUser(request);
  if (!user) return unauthorized();
  const { id } = await context.params;

  const data = await request.json();
  // 改行は残す(2行の名前を許容)。ただし連続した空行と前後の空白は整える
  const title = String(data.title ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 200);
  if (!title) {
    return NextResponse.json({ error: "名前を入力してください。" }, { status: 400 });
  }

  const sql = getSql();
  const rows = (await sql`
    update tasting_events
       set title = ${title},
           venue = coalesce(${data.venue ?? null}, venue)
     where id = ${id} and owner_user_id = ${user.id}
    returning id
  `) as unknown[];

  if (!rows.length) {
    return NextResponse.json({ error: "主催者のみ変更できます。" }, { status: 403 });
  }
  return NextResponse.json({ ok: true });
}

/** 主催者のみ削除できる */
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = getRequestUser(request);
  if (!user) return unauthorized();
  const { id } = await context.params;

  const sql = getSql();
  const rows = (await sql`
    delete from tasting_events e where e.id = ${id} and e.owner_user_id = ${user.id}
    returning array(
      select distinct p.url from tasting_event_wines w
      join tasting_event_notes n on n.event_wine_id = w.id
      cross join lateral jsonb_array_elements_text(n.photos) p(url)
      where w.event_id = e.id
      union
      select m.group_photo_url from tasting_event_members m
      where m.event_id = e.id and m.group_photo_url is not null
    ) as photos
  `) as Array<{ photos: string[] }>;
  if (!rows.length) {
    return NextResponse.json({ error: "主催者のみ削除できます。" }, { status: 403 });
  }
  await deletePhotosIfUnreferenced(sql, rows[0].photos).catch(() => {
    console.warn("ワイン会の写真の削除確認に失敗しました");
  });
  return NextResponse.json({ ok: true });
}
