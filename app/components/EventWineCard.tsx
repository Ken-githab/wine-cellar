"use client";

import { DETAILED_RATING_LABELS, type DetailedRatings } from "@/app/types/wine";
import type { EventWine, EventNote, EventNoteByMember, EventNoteInput } from "@/app/types/event";
import type { WineSaveStatus } from "@/app/hooks/useEvents";
import { hasEventNoteContent } from "@/app/lib/event-notes";
import { ExamTastingDetails } from "./ExamTastingDetails";
import { PhotoUpload } from "./PhotoUpload";

const RATINGS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const DETAIL_KEYS = Object.keys(DETAILED_RATING_LABELS) as (keyof DetailedRatings)[];

interface Props {
  wine: EventWine;
  eventDate: string;
  myNote: EventNote | undefined;
  otherNotes: EventNoteByMember[];
  showOthers: boolean;
  saveStatus?: WineSaveStatus;
  onSave: (note: EventNoteInput, options?: { immediate?: boolean }) => void;
  onSavePhotos?: (eventWineId: string, previous: string[], photos: string[]) => Promise<void>;
}

export function EventWineCard({ wine, eventDate, myNote, otherNotes, showOthers, saveStatus, onSave, onSavePhotos }: Props) {
  const photos = myNote?.photos ?? [];
  const rating = myNote?.rating ?? null;
  const detailed = myNote?.detailed ?? {};
  const memo = myNote?.memo ?? "";
  const examTasting = myNote?.examTasting;
  const examReviews = myNote?.examReviews;

  const commit = (patch: Partial<EventNoteInput>, immediate: boolean) => {
    onSave(
      {
        eventWineId: wine.id,
        rating: patch.rating !== undefined ? patch.rating : rating,
        detailed: patch.detailed !== undefined ? patch.detailed : detailed,
        memo: patch.memo !== undefined ? patch.memo : memo,
        examTasting: patch.examTasting !== undefined ? patch.examTasting : examTasting,
        examReviews: patch.examReviews !== undefined ? patch.examReviews : examReviews,
      },
      { immediate }
    );
  };

  const guide = wine.guide ?? {};
  const exam = Array.isArray(guide.exam) ? guide.exam : [];
  const recorded = hasEventNoteContent(myNote);

  return (
    <article className="bg-white border-2 border-[#E8E2F4] rounded-3xl overflow-hidden">
      <header className="flex items-start gap-3 p-4">
        <span className="shrink-0 w-9 h-9 rounded-full bg-[#F3EDFF] text-[#634B99] font-bold flex items-center justify-center">
          {wine.position}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-[#1E0F38] leading-snug">
            {wine.producer && !wine.name.startsWith(wine.producer) ? `${wine.producer} / ` : ""}
            {wine.name}
          </h3>
          <p className="text-xs text-[#8A7CA8] mt-1">
            {[wine.region, wine.grapeVariety.split("\n")[0], wine.price].filter(Boolean).join(" ／ ")}
          </p>
        </div>
        {saveStatus === "unsent" ? (
          <span className="shrink-0 text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 text-[11px] font-bold">
            端末保存済み
          </span>
        ) : saveStatus === "saving" ? (
          <span className="shrink-0 text-[#634B99] text-xs font-semibold">保存中…</span>
        ) : recorded ? (
          <span className="shrink-0 text-[#2E7D54] text-xs font-bold">保存済み</span>
        ) : null}
      </header>

      <div className="px-4 pb-3" role="group" aria-label={`${wine.name}の写真`}>
        <p className="mb-1.5 text-xs font-semibold text-[#634B99]">自分の写真（最大5枚）</p>
        <PhotoUpload
          photos={photos}
          onChange={(next) => onSavePhotos?.(wine.id, photos, next)}
          readOnly={!onSavePhotos}
          previewTitle={wine.name}
        />
        {onSavePhotos && photos.length > 0 && (
          <p className="mt-1 text-xs text-[#634B99]">タップで拡大{photos.length > 1 && "・長押しで並べ替え"}</p>
        )}
        {!onSavePhotos && (
          <p className="mt-1 text-xs text-[#634B99]">写真の編集にはオンラインでワイン会を開いてください。</p>
        )}
      </div>

      {(guide.headline || guide.body) && (
        <div className="px-4 pb-3">
          {guide.headline && <p className="text-xs font-bold text-[#8E2A44] mb-1">{guide.headline}</p>}
          {guide.body && <p className="text-xs text-[#4A3D63] leading-relaxed">{guide.body}</p>}
        </div>
      )}

      {exam.length > 0 && (
        <details className="mx-4 mb-3 bg-[#F7F4FF] rounded-2xl px-4 py-3">
          <summary className="text-xs font-bold text-[#634B99] cursor-pointer">🎓 試験ポイント</summary>
          <ul className="mt-2 space-y-1.5">
            {exam.map((line, i) => (
              <li key={i} className="text-xs text-[#4A3D63] leading-relaxed">・{line}</li>
            ))}
          </ul>
        </details>
      )}

      <div className="border-t-2 border-[#F0EBFA] p-4 space-y-3">
        <p className="text-xs font-semibold text-[#634B99]">📝 あなたの評価</p>

        <div className="flex flex-wrap gap-1.5">
          {RATINGS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => commit({ rating: rating === r ? null : r }, true)}
              aria-pressed={rating === r}
              className={`px-3 py-2 rounded-xl text-xs font-bold border-2 transition-colors ${
                rating === r
                  ? "bg-[#D9B968] border-[#B79A45] text-[#3A2B00]"
                  : "bg-white border-[#E8E2F4] text-[#8A7CA8]"
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <div>
          <p className="text-xs font-semibold text-[#634B99] mb-1.5">詳細評価</p>
          <div className="bg-[#FAF8FC] rounded-3xl px-3 py-3.5 sm:p-4 space-y-3.5">
            {DETAIL_KEYS.map((key) => {
              const { label, low, high } = DETAILED_RATING_LABELS[key];
              const value = detailed[key] ?? 0;
              return (
                <div key={key} className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm text-[#634B99] font-medium w-[62px] sm:w-[70px] shrink-0 whitespace-nowrap">
                    {label}
                  </span>
                  <div className="flex items-center gap-1.5 flex-1 min-w-0">
                    <span className="text-[11px] sm:text-xs text-[#CABFE3] w-9 text-right shrink-0 whitespace-nowrap">
                      {low}
                    </span>
                    <div
                      role="group"
                      aria-label={`${label}の評価`}
                      className="flex gap-1 flex-1 justify-center"
                    >
                      {[1, 2, 3, 4, 5].map((v) => (
                        <button
                          key={v}
                          type="button"
                          aria-label={`${label} ${v}`}
                          aria-pressed={value === v}
                          onClick={() =>
                            commit({ detailed: { ...detailed, [key]: value === v ? 0 : v } }, true)
                          }
                          className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full border-2 transition active:scale-95 ${
                            v <= value
                              ? "bg-[#8E75B8] border-[#8E75B8]"
                              : "bg-white border-[#E8E2F4] hover:border-[#8E75B8]"
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-[11px] sm:text-xs text-[#CABFE3] w-7 shrink-0 whitespace-nowrap">
                      {high}
                    </span>
                  </div>
                  <span className="text-xs text-[#8E75B8] font-semibold w-4 text-center shrink-0 tabular-nums">
                    {value > 0 ? value : ""}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <ExamTastingDetails
          value={examTasting}
          wineType={wine.wineType}
          wine={{
            name: wine.name,
            producer: wine.producer,
            vintage: wine.vintage,
            country: wine.country,
            region: wine.region,
            grapeVariety: wine.grapeVariety,
            date: eventDate,
          }}
          reviews={examReviews}
          onChange={(next) => commit({ examTasting: next }, true)}
          onReviewsChange={(next) => commit({ examReviews: next }, true)}
          title="外観・香り・味わいチェック"
          emptySubtitle="テイスティングしながら味や香りをチェック（自動保存）"
          autoSave
        />

        <textarea
          value={memo}
          onChange={(e) => commit({ memo: e.target.value }, false)}
          rows={2}
          placeholder="香り・印象をひとこと"
          className="w-full bg-white border-2 border-[#E8E2F4] rounded-2xl px-4 py-3 text-sm text-[#1E0F38] placeholder:text-[#CABFE3] focus:outline-none focus:border-[#8E75B8] resize-none"
        />
      </div>

      {showOthers && otherNotes.length > 0 && (
        <div className="border-t-2 border-[#F0EBFA] bg-[#FBF9FF] p-4 space-y-2">
          <p className="text-xs font-semibold text-[#634B99]">👥 みんなの評価</p>
          {otherNotes.map((n) => (
            <div key={n.email} className="text-xs text-[#4A3D63]">
              <span className="font-bold">{n.email.split("@")[0]}</span>
              <span className="ml-2 text-[#B79A45] font-bold">
                {n.rating === null ? "—" : `★${n.rating}`}
              </span>
              {n.memo && <p className="mt-0.5 text-[#6E5F6B]">「{n.memo}」</p>}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
