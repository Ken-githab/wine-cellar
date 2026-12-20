"use client";

import { useState } from "react";
import { useEvents, useEventDetail, useEventWines } from "@/app/hooks/useEvents";
import { EventWineCard } from "./EventWineCard";
import { EventGroupPhoto } from "./EventGroupPhoto";
import { EventCompare } from "./EventCompare";
import { EventSearch } from "./EventSearch";
import type { EventDetail } from "@/app/types/event";
import type { AppUser } from "@/app/types/auth";
import { formatEventDate } from "@/app/lib/event-date";
import { hasEventNoteContent, personalRanking } from "@/app/lib/event-notes";

interface Props {
  user: AppUser | null;
  onToast: (message: string, type: "success" | "error") => void;
}

const MEDALS = ["🥇", "🥈", "🥉"];

export function EventRanking(props: Pick<EventDetail, "wines" | "myNotes">) {
  const ranking = personalRanking(props);
  if (!ranking.length) return null;
  return (
    <section aria-label="私のランキング" className="rounded-2xl border-2 border-[#E8E2F4] bg-white px-4 py-3">
      <h3 className="text-sm font-bold text-[#4B2E83]">私のランキング</h3>
      <ol className="mt-2 space-y-1.5">
        {ranking.map(({ wine, rank }) => (
          <li key={wine.id} value={rank} className="flex items-baseline gap-2">
            <span aria-hidden="true" className="w-5 shrink-0 self-start text-center text-lg leading-5">
              {MEDALS[rank - 1]}
            </span>
            <span className={`shrink-0 min-w-9 rounded-full px-2 py-0.5 text-center text-xs font-bold tabular-nums ${
              rank === 1 ? "bg-[#FBF3DE] text-[#7A5E10]" : "bg-[#F3EDFF] text-[#634B99]"
            }`}>
              {rank}位
            </span>
            <span className="min-w-0 break-words text-sm font-semibold leading-snug text-[#1E0F38]">
              {wine.name}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function EventView({ user, onToast }: Props) {
  const { events, isLoaded, totalUnsent, refresh, flushAll } = useEvents(user);
  const { wines: allWines, refresh: refreshWines } = useEventWines(user);
  const [openId, setOpenId] = useState<string | null>(null);
  const [listMode, setListMode] = useState<"events" | "search">("events");
  const [mode, setMode] = useState<"record" | "compare">("record");
  const {
    detail, isLoaded: detailLoaded, unsent, wineStatuses, saveNote, savePhotos,
    saveGroupPhoto, flushNotes, renameEvent,
  } = useEventDetail(openId, user?.id);
  const [renaming, setRenaming] = useState<string | null>(null);

  if (!user) {
    return (
      <p className="text-sm text-[#8A7CA8] text-center py-12">
        ワイン会の記録を使うにはログインしてください。
      </p>
    );
  }

  if (openId && detail?.id === openId) {
    const recorded = detail.myNotes.filter((n) => hasEventNoteContent(n)).length;
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              void flushNotes(detail.id).then(() => {
                void refresh();
                void refreshWines();
              });
              setOpenId(null);
              setMode("record");
            }}
            className="text-sm text-[#634B99] font-semibold"
          >
            ← 一覧
          </button>
          {renaming === null ? (
            <>
              <h2 className="text-base font-bold text-[#1E0F38] flex-1 min-w-0 whitespace-pre-line break-words leading-snug">{detail.title}</h2>
              {detail.isOwner && (
                <button
                  type="button"
                  onClick={() => setRenaming(detail.title)}
                  aria-label="ワイン会の名前を変える"
                  className="shrink-0 text-xs text-[#634B99] font-semibold underline"
                >
                  名前を変える
                </button>
              )}
            </>
          ) : (
            <form
              className="flex-1 flex items-start gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                const title = renaming.trim();
                if (!title) return;
                try {
                  await renameEvent(title);
                  await Promise.all([refresh(), refreshWines()]); // 一覧・検索結果にも反映
                  setRenaming(null);
                  onToast("名前を変えました", "success");
                } catch (err) {
                  onToast(err instanceof Error ? err.message : "変更できませんでした", "error");
                }
              }}
            >
              <textarea
                value={renaming}
                onChange={(e) => setRenaming(e.target.value)}
                aria-label="ワイン会の名前（改行できます）"
                rows={2}
                autoFocus
                className="flex-1 min-w-0 bg-white border-2 border-[#8E75B8] rounded-xl px-3 py-2 text-sm text-[#1E0F38] leading-snug resize-none focus:outline-none"
              />
              <div className="shrink-0 flex flex-col gap-1 pt-1">
                <button type="submit" className="text-xs font-bold text-[#634B99]">保存</button>
                <button type="button" onClick={() => setRenaming(null)} className="text-xs text-[#8A7CA8]">やめる</button>
              </div>
            </form>
          )}
        </div>

        <EventGroupPhoto key={detail.id} url={detail.groupPhotoUrl ?? null} onSave={saveGroupPhoto} />
        <EventRanking wines={detail.wines} myNotes={detail.myNotes} />

        <div className="bg-white border-2 border-[#E8E2F4] rounded-2xl px-4 py-2.5 text-xs space-y-1">
          <p className="text-[#8A7CA8]">
            {formatEventDate(detail.eventDate)}{detail.venue && `　${detail.venue}`}
          </p>
          {detail.note && (
            <p className="font-medium text-[#1E0F38] whitespace-pre-line">{detail.note}</p>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 bg-[#F3EDFF] rounded-2xl px-4 py-3">
          <p className="text-xs text-[#4B2E83]">
            記録済み <b className="text-sm">{recorded}</b> / {detail.wines.length}
            <span className="block mt-1 text-[#7A62A4]">
              少量で味わった第一印象の記録です。おすすめの学習には使いません
            </span>
          </p>
          <div className="flex gap-1.5 shrink-0">
            {(["record", "compare"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                aria-pressed={mode === m}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border-2 ${
                  mode === m
                    ? "bg-[#8E75B8] border-[#7A62A4] text-white"
                    : "bg-white border-[#E8E2F4] text-[#8A7CA8]"
                }`}
              >
                {m === "record" ? "記録" : "見比べ"}
              </button>
            ))}
          </div>
        </div>

        {unsent > 0 && (
          <div className="flex items-center justify-between gap-3 bg-amber-50 border-2 border-amber-200 rounded-2xl px-4 py-3">
            <p className="text-xs text-amber-800">
              💾 未送信の評価が{unsent}件（端末に保存済み・消えません）
            </p>
            <button
              type="button"
              onClick={async () => {
                const sent = await flushNotes(detail.id);
                onToast(sent > 0 ? `${sent}件を送信しました` : "まだ通信できません", sent > 0 ? "success" : "error");
              }}
              className="text-xs font-bold underline text-amber-900 shrink-0"
            >
              今すぐ送信
            </button>
          </div>
        )}

        {mode === "compare" ? (
          <EventCompare detail={detail} myEmail={user.email} />
        ) : (
          <div className="space-y-4">
            {detail.wines.map((wine) => (
              <EventWineCard
                key={wine.id}
                wine={wine}
                eventDate={detail.eventDate}
                myNote={detail.myNotes.find((n) => n.eventWineId === wine.id)}
                otherNotes={detail.otherNotes.filter((n) => n.eventWineId === wine.id)}
                showOthers={false}
                saveStatus={wineStatuses[wine.id]}
                onSave={saveNote}
                onSavePhotos={savePhotos}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  if (openId && !detailLoaded) {
    return <p className="text-sm text-[#8A7CA8] text-center py-12">読み込み中…</p>;
  }

  const recordedCount = allWines.filter((w) => hasEventNoteContent(w)).length;

  return (
    <div className="space-y-4">
      {totalUnsent > 0 && (
        <div className="flex items-center justify-between gap-3 bg-amber-50 border-2 border-amber-200 rounded-2xl px-4 py-3">
          <p className="text-xs text-amber-800">
            💾 未送信のワイン会記録が{totalUnsent}件（端末に保存済み・消えません）
          </p>
          <button
            type="button"
            onClick={async () => {
              const { sent } = await flushAll();
              if (sent > 0) await refreshWines();
              onToast(sent > 0 ? `${sent}件を送信しました` : "まだ通信できません", sent > 0 ? "success" : "error");
            }}
            className="text-xs font-bold underline text-amber-900 shrink-0"
          >
            今すぐ送信
          </button>
        </div>
      )}

      {events.length > 0 && (
        <div className="flex rounded-xl bg-[#E8E2F4] p-1">
          {([
            { key: "events" as const, label: `ワイン会 ${events.length}回` },
            { key: "search" as const, label: `飲んだワインを探す ${recordedCount}本` },
          ]).map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setListMode(m.key)}
              aria-pressed={listMode === m.key}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition ${
                listMode === m.key ? "bg-white text-[#1E0F38] shadow-sm" : "text-[#8E75B8]"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}

      {listMode === "search" && events.length > 0 && (
        <EventSearch wines={allWines} onOpenEvent={(id) => { setOpenId(id); setMode("record"); }} />
      )}

      {listMode === "events" && (
      <>
      {!isLoaded && <p className="text-sm text-[#8A7CA8] text-center py-12">読み込み中…</p>}

      {isLoaded && events.length === 0 && (
        <div className="text-center py-12 px-6">
          <p className="text-sm text-[#8A7CA8] leading-relaxed">
            まだワイン会がありません。<br />
            参加するワイン会が決まったら、Claude Codeに
            <br />
            「ワイン会を登録して」と伝えてください。
          </p>
        </div>
      )}

      {events.map((e) => (
        <button
          key={e.id}
          type="button"
          onClick={() => setOpenId(e.id)}
          className="w-full text-left bg-white border-2 border-[#E8E2F4] rounded-3xl p-4 hover:border-[#C9B6EC] transition-colors"
        >
          <p className="text-xs text-[#8A7CA8]">{formatEventDate(e.eventDate)}{e.venue && `　${e.venue}`}</p>
          <h3 className="text-sm font-bold text-[#1E0F38] mt-1 whitespace-pre-line break-words leading-snug">{e.title}</h3>
          <p className="text-xs text-[#8A7CA8] mt-2 whitespace-pre-line">{e.note || `${e.wineCount}種`}</p>
        </button>
      ))}
      </>
      )}
    </div>
  );
}
