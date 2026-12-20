import { hasExamAnswers, normalizeExamTasting } from "@/app/lib/exam-tasting";
import { normalizeExamReviews } from "@/app/lib/exam-review";
import type { EventDetail, EventNote, EventNoteInput } from "@/app/types/event";

export interface QueuedEventNote extends EventNoteInput {
  revision: number;
  updatedAt: string;
}

// 「好み2位 ／ 試飲④」の順位は個人用。度数などが先に書かれているメモにも対応する。
const preferenceMarker = /好み\s*([0-9０-９]+)\s*位[ \t\u3000]*(?:[／/][ \t\u3000]*|\r?\n)?/g;

export function sharedEventMemo(memo: string): string {
  return memo.replace(preferenceMarker, "");
}

export function personalRanking({ wines, myNotes }: Pick<EventDetail, "wines" | "myNotes">) {
  const ranks = new Map<string, number>();
  for (const note of myNotes) {
    const match = note.memo.matchAll(preferenceMarker).next().value;
    if (!match) continue;
    const rank = Number(match[1].normalize("NFKC"));
    if (rank >= 1 && rank <= wines.length) ranks.set(note.eventWineId, rank);
  }
  return wines.flatMap((wine) => {
    const rank = ranks.get(wine.id);
    return rank === undefined ? [] : [{ wine, rank }];
  }).sort((a, b) => a.rank - b.rank);
}

export function parseJsonValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

export function normalizeDetailed(value: unknown): Record<string, number> {
  const parsed = parseJsonValue(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const result: Record<string, number> = {};
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    const num = Number(v);
    if (Number.isFinite(num)) result[k] = num;
  }
  return result;
}

export function normalizeEventNoteInput(raw: {
  eventWineId: string;
  rating?: unknown;
  detailed?: unknown;
  memo?: unknown;
  examTasting?: unknown;
  examReviews?: unknown;
}): EventNoteInput {
  const rating =
    raw.rating === null || raw.rating === undefined || raw.rating === ""
      ? null
      : Number.isFinite(Number(raw.rating))
        ? Number(raw.rating)
        : null;
  const examTasting = normalizeExamTasting(parseJsonValue(raw.examTasting));
  const examReviews = normalizeExamReviews(parseJsonValue(raw.examReviews));
  return {
    eventWineId: raw.eventWineId,
    rating,
    detailed: normalizeDetailed(raw.detailed),
    memo: typeof raw.memo === "string" ? raw.memo : "",
    ...(examTasting && hasExamAnswers(examTasting) ? { examTasting } : {}),
    ...(examReviews ? { examReviews } : {}),
  };
}

export function hasEventNoteContent(note: Partial<EventNote> | undefined): boolean {
  if (!note) return false;
  if (note.photos?.length) return true;
  if (note.rating !== null && note.rating !== undefined) return true;
  if (typeof note.memo === "string" && note.memo.length > 0) return true;
  if (note.detailed && Object.values(note.detailed).some((v) => typeof v === "number" && v > 0)) return true;
  if (hasExamAnswers(note.examTasting)) return true;
  if (note.examReviews && Object.keys(note.examReviews).length > 0) return true;
  return false;
}

/** 送信前にローカルキューへ積む（Write-Ahead）。同一ワインはリビジョンを進めて上書きする */
export function upsertQueuedNote(
  queue: QueuedEventNote[],
  note: EventNoteInput,
  nowIso: string = new Date().toISOString()
): { queue: QueuedEventNote[]; entry: QueuedEventNote } {
  const normalized = normalizeEventNoteInput(note);
  const existing = queue.find((item) => item.eventWineId === normalized.eventWineId);
  const revision = (existing?.revision ?? 0) + 1;
  const entry: QueuedEventNote = {
    ...normalized,
    revision,
    updatedAt: nowIso,
  };
  const nextQueue = [...queue.filter((item) => item.eventWineId !== normalized.eventWineId), entry];
  return { queue: nextQueue, entry };
}

/** 送信成功時に、送信したリビジョンと一致する場合だけキューから外す（送信中の新しい編集は消さない） */
export function acknowledgeQueuedNote(
  queue: QueuedEventNote[],
  eventWineId: string,
  sentRevision: number
): QueuedEventNote[] {
  return queue.filter((item) => !(item.eventWineId === eventWineId && item.revision === sentRevision));
}

/** サーバー取得結果に未送信のローカル記録を優先マージする（未送信が古いサーバー値で消えないように） */
export function mergeEventNotesWithQueue(serverNotes: EventNote[], queue: QueuedEventNote[]): EventNote[] {
  if (!queue.length) return serverNotes;
  const byWine = new Map<string, EventNote>();
  for (const note of serverNotes) {
    byWine.set(note.eventWineId, note);
  }
  for (const queued of queue) {
    const normalized = normalizeEventNoteInput(queued);
    byWine.set(queued.eventWineId, {
      photos: byWine.get(queued.eventWineId)?.photos,
      ...normalized,
      updatedAt: queued.updatedAt || new Date().toISOString(),
    });
  }
  return [...byWine.values()];
}

export function applyNoteToEventDetail(detail: EventDetail, note: EventNote): EventDetail {
  const photos = detail.myNotes.find((n) => n.eventWineId === note.eventWineId)?.photos;
  const others = detail.myNotes.filter((n) => n.eventWineId !== note.eventWineId);
  return { ...detail, myNotes: [...others, { photos, ...note }] };
}

export function applyEventPhotos(detail: EventDetail, eventWineId: string, photos: string[], updatedAt: string): EventDetail {
  const current = detail.myNotes.find((n) => n.eventWineId === eventWineId);
  return applyNoteToEventDetail(detail, {
    ...(current ?? normalizeEventNoteInput({ eventWineId })),
    photos,
    updatedAt,
  });
}

/** 旧フォーマット（revision なし）の未送信キューも安全に読み込む */
export function normalizeQueuedNotes(raw: unknown): QueuedEventNote[] {
  if (!Array.isArray(raw)) return [];
  const byWine = new Map<string, QueuedEventNote>();
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.eventWineId !== "string" || !record.eventWineId) continue;
    const normalized = normalizeEventNoteInput({
      eventWineId: record.eventWineId,
      rating: record.rating,
      detailed: record.detailed,
      memo: record.memo,
      examTasting: record.examTasting,
      examReviews: record.examReviews,
    });
    const rev = typeof record.revision === "number" && Number.isInteger(record.revision) && record.revision > 0
      ? record.revision
      : 1;
    const updatedAt = typeof record.updatedAt === "string" && record.updatedAt ? record.updatedAt : new Date().toISOString();
    byWine.set(normalized.eventWineId, { ...normalized, revision: rev, updatedAt });
  }
  return [...byWine.values()];
}
