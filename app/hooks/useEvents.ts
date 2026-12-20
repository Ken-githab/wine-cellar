"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { AppUser } from "@/app/types/auth";
import type { TastingEvent, EventDetail, EventNote, EventNoteInput, EventWineHit } from "@/app/types/event";
import { saveDraft, loadDraft, clearDraft, listDraftKeys } from "@/app/lib/offline-store";
import {
  acknowledgeQueuedNote,
  applyEventPhotos,
  applyNoteToEventDetail,
  mergeEventNotesWithQueue,
  normalizeQueuedNotes,
  sharedEventMemo,
  upsertQueuedNote,
  type QueuedEventNote,
} from "@/app/lib/event-notes";

// fetch の keepalive は 64KB 制限があるため、余裕を持って 60KB 未満のときだけ有効にする
const KEEPALIVE_MAX_BYTES = 60_000;
// 画面全体で同じワインの PUT を同時重複させないためのロック集合（キー: `${eventId}:${eventWineId}`）
const activeNoteSends = new Set<string>();
const sendKey = (eventId: string, eventWineId: string) => `${eventId}:${eventWineId}`;

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: { ...(options?.body ? { "content-type": "application/json" } : {}), ...options?.headers },
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error ?? "通信に失敗しました。");
  return json as T;
}

const listKey = (userId: string) => `event-list:${userId}`;
const winesKey = (userId: string) => `event-wines:${userId}`;
const detailKey = (eventId: string, userId?: string) =>
  userId ? `event-detail:${userId}:${eventId}` : `event-detail:${eventId}`;
const noteQueueKey = (eventId: string, userId?: string) =>
  userId ? `event-notes:${userId}:${eventId}` : `event-notes:${eventId}`;
const legacyNoteQueueKey = (eventId: string) => `event-notes:${eventId}`;

function readQueue(eventId: string, userId?: string): QueuedEventNote[] {
  const scoped = normalizeQueuedNotes(loadDraft<unknown>(noteQueueKey(eventId, userId))?.data);
  if (!userId) return scoped;
  const legacy = normalizeQueuedNotes(loadDraft<unknown>(legacyNoteQueueKey(eventId))?.data);
  if (!legacy.length) return scoped;
  // 所有者を特定できない旧キューに個人順位があれば、別の人に移さず旧キーに残す。
  if (legacy.some(({ memo }) => sharedEventMemo(memo) !== memo)) return scoped;
  // 旧キーに未送信が残っていたらユーザー別キーへ安全に統合する
  const byWine = new Map<string, QueuedEventNote>();
  for (const item of legacy) byWine.set(item.eventWineId, item);
  for (const item of scoped) byWine.set(item.eventWineId, item);
  const merged = [...byWine.values()];
  saveDraft(noteQueueKey(eventId, userId), merged);
  clearDraft(legacyNoteQueueKey(eventId));
  return merged;
}

function writeQueue(eventId: string, queue: QueuedEventNote[], userId?: string): void {
  const key = noteQueueKey(eventId, userId);
  if (queue.length === 0) {
    clearDraft(key);
  } else {
    saveDraft(key, queue);
  }
}

export function readCachedDetail(eventId: string, userId?: string): EventDetail | null {
  if (!userId) return null;
  const cached = loadDraft<EventDetail>(detailKey(eventId, userId))?.data;
  if (!cached || cached.id !== eventId) return null;
  // APIで順位を伏せる前のキャッシュでも、見比べには相手の順位を出さない。
  return {
    ...cached,
    otherNotes: cached.otherNotes.map((note) => ({ ...note, memo: sharedEventMemo(note.memo) })),
    myNotes: mergeEventNotesWithQueue(cached.myNotes, readQueue(eventId, userId)),
  };
}

async function putEventNote(eventId: string, entry: QueuedEventNote, preferKeepalive = false): Promise<void> {
  const body = JSON.stringify({
    eventWineId: entry.eventWineId,
    rating: entry.rating,
    detailed: entry.detailed,
    memo: entry.memo,
    ...(entry.examTasting ? { examTasting: entry.examTasting } : {}),
    ...(entry.examReviews ? { examReviews: entry.examReviews } : {}),
  });
  const keepalive = preferKeepalive && new TextEncoder().encode(body).length < KEEPALIVE_MAX_BYTES;
  await api(`/api/events/${encodeURIComponent(eventId)}`, {
    method: "PUT",
    body,
    ...(keepalive ? { keepalive: true } : {}),
  });
}

/** 端末に残っている全ワイン会の未送信キューを走査してサーバーへ送る */
export async function flushAllEventNoteQueues(userId: string, preferKeepalive = false): Promise<{ sent: number; remaining: number }> {
  const scopedPrefix = `event-notes:${userId}:`;
  const eventIds = new Set<string>();
  for (const key of listDraftKeys(scopedPrefix)) {
    const id = key.slice(scopedPrefix.length);
    if (id) eventIds.add(id);
  }
  for (const key of listDraftKeys("event-notes:")) {
    const rest = key.slice("event-notes:".length);
    if (rest && !rest.includes(":")) eventIds.add(rest);
  }

  let sent = 0;
  let remaining = 0;
  for (const eventId of eventIds) {
    const queue = readQueue(eventId, userId);
    for (const item of queue) {
      const lock = sendKey(eventId, item.eventWineId);
      if (activeNoteSends.has(lock)) continue;
      activeNoteSends.add(lock);
      try {
        await putEventNote(eventId, item, preferKeepalive);
        const latest = readQueue(eventId, userId);
        const acked = acknowledgeQueuedNote(latest, item.eventWineId, item.revision);
        writeQueue(eventId, acked, userId);
        sent += 1;
      } catch {
        // 通信不可ならキューに残したまま次へ
      } finally {
        activeNoteSends.delete(lock);
      }
    }
    remaining += readQueue(eventId, userId).length;
  }
  return { sent, remaining };
}

export function countAllUnsentEventNotes(userId: string): number {
  const scopedPrefix = `event-notes:${userId}:`;
  const eventIds = new Set<string>();
  for (const key of listDraftKeys(scopedPrefix)) {
    const id = key.slice(scopedPrefix.length);
    if (id) eventIds.add(id);
  }
  for (const key of listDraftKeys("event-notes:")) {
    const rest = key.slice("event-notes:".length);
    if (rest && !rest.includes(":")) eventIds.add(rest);
  }
  let total = 0;
  for (const eventId of eventIds) {
    total += readQueue(eventId, userId).length;
  }
  return total;
}

export function useEvents(user: AppUser | null) {
  const [events, setEvents] = useState<TastingEvent[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [totalUnsent, setTotalUnsent] = useState(0);

  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      const { events: next } = await api<{ events: TastingEvent[] }>("/api/events");
      setEvents(next);
      saveDraft(listKey(user.id), next);
    } catch {
      const cached =
        loadDraft<TastingEvent[]>(listKey(user.id))?.data ??
        loadDraft<TastingEvent[]>("event-list")?.data ??
        [];
      setEvents(cached);
    } finally {
      setTotalUnsent(countAllUnsentEventNotes(user.id));
    }
  }, [user]);

  const flushAll = useCallback(async () => {
    if (!user) return { sent: 0, remaining: 0 };
    const result = await flushAllEventNoteQueues(user.id);
    setTotalUnsent(result.remaining);
    return result;
  }, [user]);

  useEffect(() => {
    if (!user) {
      queueMicrotask(() => {
        setEvents([]);
        setTotalUnsent(0);
        setIsLoaded(true);
      });
      return;
    }
    (async () => {
      await flushAll();
      await refresh();
      setIsLoaded(true);
    })();
  }, [user, refresh, flushAll]);

  useEffect(() => {
    if (!user) return;
    const onOnline = () => void flushAll();
    const onVisible = () => {
      if (document.visibilityState === "visible") void flushAll();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user, flushAll]);

  const createEvent = useCallback(
    async (payload: unknown): Promise<{ id: string; notFound: string[] }> => {
      const result = await api<{ id: string; notFound: string[] }>("/api/events", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const { events: next } = await api<{ events: TastingEvent[] }>("/api/events");
      setEvents(next);
      return result;
    },
    []
  );

  return { events, isLoaded, totalUnsent, refresh, flushAll, createEvent };
}

/** 全ワイン会のワインを横断して持つ(検索用)。圏外でも直近の内容を見られるよう控えておく */
export function useEventWines(user: AppUser | null) {
  const [wines, setWines] = useState<EventWineHit[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      const { wines: next, viewerId } = await api<{ wines: EventWineHit[]; viewerId: string }>("/api/events/wines");
      if (viewerId !== user.id) return;
      setWines(next);
      saveDraft(winesKey(user.id), next);
    } catch {
      const cached = loadDraft<EventWineHit[]>(winesKey(user.id))?.data ?? [];
      setWines(cached);
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      queueMicrotask(() => {
        setWines([]);
        setIsLoaded(true);
      });
      return;
    }
    (async () => {
      await refresh();
      setIsLoaded(true);
    })();
  }, [user, refresh]);

  return { wines, isLoaded, refresh };
}

export type WineSaveStatus = "saved" | "saving" | "unsent";

/** 1つのワイン会の中身と、自分の評価の確実な保存（Write-Ahead Queue＋直列送信）を扱う */
export function useEventDetail(eventId: string | null, userId?: string) {
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [unsent, setUnsent] = useState(0);
  const [wineStatuses, setWineStatuses] = useState<Record<string, WineSaveStatus>>({});
  const [photosReadyFor, setPhotosReadyFor] = useState<string | null>(null);

  // ワインごとの送信デバウンスタイマーと送信中フラグ（追い越し防止）
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const inFlightRef = useRef<Set<string>>(new Set());

  const syncQueueState = useCallback(
    (id: string) => {
      const queue = readQueue(id, userId);
      setUnsent(queue.length);
      setWineStatuses((prev) => {
        const next: Record<string, WineSaveStatus> = {};
        const queuedIds = new Set(queue.map((q) => q.eventWineId));
        for (const [wineId, status] of Object.entries(prev)) {
          if (queuedIds.has(wineId)) {
            next[wineId] = inFlightRef.current.has(wineId) ? "saving" : "unsent";
          } else if (status === "saved") {
            next[wineId] = "saved";
          }
        }
        for (const wineId of queuedIds) {
          if (!next[wineId]) {
            next[wineId] = inFlightRef.current.has(wineId) ? "saving" : "unsent";
          }
        }
        return next;
      });
      return queue;
    },
    [userId]
  );

  // 1本ぶんの未送信キューを直列でサーバーへ送り切る
  const drainWineNote = useCallback(
    async (id: string, eventWineId: string, preferKeepalive = false): Promise<boolean> => {
      const lock = sendKey(id, eventWineId);
      if (inFlightRef.current.has(eventWineId) || activeNoteSends.has(lock)) return false;
      inFlightRef.current.add(eventWineId);
      activeNoteSends.add(lock);
      let sentAny = false;
      try {
        while (true) {
          const entry = readQueue(id, userId).find((q) => q.eventWineId === eventWineId);
          if (!entry) break;
          setWineStatuses((prev) => ({ ...prev, [eventWineId]: "saving" }));
          try {
            await putEventNote(id, entry, preferKeepalive);
            const latest = readQueue(id, userId);
            const nextQueue = acknowledgeQueuedNote(latest, eventWineId, entry.revision);
            writeQueue(id, nextQueue, userId);
            setUnsent(nextQueue.length);
            sentAny = true;
            // 送信中に新しい変更が積まれていれば続けて送る
            if (!nextQueue.some((q) => q.eventWineId === eventWineId)) {
              setWineStatuses((prev) => ({ ...prev, [eventWineId]: "saved" }));
              break;
            }
          } catch {
            setWineStatuses((prev) => ({ ...prev, [eventWineId]: "unsent" }));
            break;
          }
        }
      } finally {
        inFlightRef.current.delete(eventWineId);
        activeNoteSends.delete(lock);
        setUnsent(readQueue(id, userId).length);
      }
      return sentAny;
    },
    [userId]
  );

  // 未送信の評価をすべてサーバーへ送る。失敗したぶんだけ残すので記録は消えない
  const flushNotes = useCallback(
    async (id: string, options?: { keepalive?: boolean }) => {
      // 待機中の送信タイマーはすべて即座に解除してまとめて送る
      for (const timer of timersRef.current.values()) clearTimeout(timer);
      timersRef.current.clear();

      const queue = readQueue(id, userId);
      let sent = 0;
      for (const item of queue) {
        const ok = await drainWineNote(id, item.eventWineId, options?.keepalive ?? false);
        if (ok) sent += 1;
      }
      syncQueueState(id);
      return sent;
    },
    [drainWineNote, syncQueueState, userId]
  );

  useEffect(() => {
    let cancelled = false;
    // アカウントとワイン会の両方が一致するキャッシュだけを復元する。
    queueMicrotask(() => {
      if (cancelled) return;
      const cached = eventId ? readCachedDetail(eventId, userId) : null;
      setDetail(cached);
      setPhotosReadyFor(null);
      setIsLoaded(!eventId || !!cached);
      if (eventId) {
        syncQueueState(eventId);
      } else {
        setUnsent(0);
        setWineStatuses({});
      }
    });
    if (!eventId) return () => { cancelled = true; };

    (async () => {
      await flushNotes(eventId);
      try {
        const { event, viewerId } = await api<{ event: EventDetail; viewerId: string }>(`/api/events/${encodeURIComponent(eventId)}`);
        if (cancelled || viewerId !== userId) return;
        // まだ送りきれていないローカル変更があれば、サーバーの古い値で消さずに優先マージする
        const remainingQueue = readQueue(eventId, userId);
        const merged: EventDetail = {
          ...event,
          myNotes: mergeEventNotesWithQueue(event.myNotes, remainingQueue),
        };
        setDetail(merged);
        setPhotosReadyFor(eventId);
        saveDraft(detailKey(eventId, userId), merged);
      } catch {
        if (cancelled) return;
        const fallback = readCachedDetail(eventId, userId);
        if (fallback) setDetail(fallback);
      } finally {
        if (!cancelled) {
          syncQueueState(eventId);
          setIsLoaded(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      // 画面遷移・イベント切替時に未送信タイマーがあれば即座にフラッシュする
      void flushNotes(eventId, { keepalive: true });
    };
  }, [eventId, userId, flushNotes, syncQueueState]);

  // オンライン復帰・バックグラウンド移行・アプリ終了時に未送信を即座にフラッシュ
  useEffect(() => {
    if (!eventId) return;
    const onOnline = () => void flushNotes(eventId);
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        void flushNotes(eventId, { keepalive: true });
      } else {
        void flushNotes(eventId);
      }
    };
    const onPageHide = () => {
      void flushNotes(eventId, { keepalive: true });
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [eventId, flushNotes]);

  /**
   * 評価を保存する。
   * 1) まず同期的に端末の未送信キュー＆キャッシュへ書き込む（この瞬間にアプリが落ちても消えない）
   * 2) 続けてサーバーへ直列送信し、送信したリビジョンが最新と一致した場合だけキューから外す
   */
  const saveNote = useCallback(
    (note: EventNoteInput, options?: { immediate?: boolean }) => {
      if (!eventId) return;
      const nowIso = new Date().toISOString();
      const { queue, entry } = upsertQueuedNote(readQueue(eventId, userId), note, nowIso);
      writeQueue(eventId, queue, userId);
      setUnsent(queue.length);
      setWineStatuses((prev) => ({ ...prev, [entry.eventWineId]: "saving" }));

      const nextNote: EventNote = {
        eventWineId: entry.eventWineId,
        rating: entry.rating,
        detailed: entry.detailed,
        memo: entry.memo,
        ...(entry.examTasting ? { examTasting: entry.examTasting } : {}),
        ...(entry.examReviews ? { examReviews: entry.examReviews } : {}),
        updatedAt: entry.updatedAt,
      };
      setDetail((prev) => {
        if (!prev) return prev;
        const updated = applyNoteToEventDetail(prev, nextNote);
        saveDraft(detailKey(eventId, userId), updated);
        return updated;
      });

      const existingTimer = timersRef.current.get(entry.eventWineId);
      if (existingTimer) clearTimeout(existingTimer);

      const delay = options?.immediate ? 0 : 350;
      if (delay === 0) {
        timersRef.current.delete(entry.eventWineId);
        void drainWineNote(eventId, entry.eventWineId);
      } else {
        const timer = setTimeout(() => {
          timersRef.current.delete(entry.eventWineId);
          void drainWineNote(eventId, entry.eventWineId);
        }, delay);
        timersRef.current.set(entry.eventWineId, timer);
      }
    },
    [eventId, userId, drainWineNote]
  );

  const savePhotos = useCallback(async (eventWineId: string, previous: string[], photos: string[]) => {
    if (!eventId || !userId) throw new Error("ワイン会を開き直してください。");
    const saved = await api<{ photos: string[]; updatedAt: string }>(
      `/api/events/${encodeURIComponent(eventId)}/photos`,
      {
        method: "PUT",
        body: JSON.stringify({ eventWineId, previous, photos, viewerId: userId }),
        keepalive: true,
      }
    );
    // アップロード中に編集したメモや、別のワイン会の画面を上書きしない。
    setDetail((prev) => {
      if (prev?.id !== eventId) return prev;
      const next = applyEventPhotos(prev, eventWineId, saved.photos, saved.updatedAt);
      saveDraft(detailKey(eventId, userId), next);
      return next;
    });
  }, [eventId, userId]);

  const saveGroupPhoto = useCallback(async (previous: string | null, groupPhotoUrl: string | null) => {
    if (!eventId || !userId) throw new Error("ワイン会を開き直してください。");
    const saved = await api<{ groupPhotoUrl: string | null }>(
      `/api/events/${encodeURIComponent(eventId)}/photos`,
      {
        method: "PATCH",
        body: JSON.stringify({ previous, groupPhotoUrl, viewerId: userId }),
        keepalive: true,
      }
    );
    setDetail((prev) => {
      if (prev?.id !== eventId) return prev;
      const next = { ...prev, groupPhotoUrl: saved.groupPhotoUrl };
      saveDraft(detailKey(eventId, userId), next);
      return next;
    });
  }, [eventId, userId]);

  /** ワイン会の名前を変える(主催者のみ)。画面と控えも即座に合わせる */
  const renameEvent = useCallback(
    async (title: string) => {
      if (!eventId) return;
      await api(`/api/events/${encodeURIComponent(eventId)}`, {
        method: "PATCH",
        body: JSON.stringify({ title }),
      });
      setDetail((prev) => {
        if (!prev) return prev;
        const next = { ...prev, title };
        saveDraft(detailKey(eventId, userId), next);
        return next;
      });
    },
    [eventId, userId]
  );

  const photosReady = eventId && photosReadyFor === eventId;
  return {
    detail, isLoaded, unsent, wineStatuses, saveNote, flushNotes, renameEvent,
    savePhotos: photosReady ? savePhotos : undefined,
    saveGroupPhoto: photosReady ? saveGroupPhoto : undefined,
  };
}
