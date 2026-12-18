"use client";

import { useId, useState } from "react";
import { EXAM_SHEETS, emptyExamTasting, normalizeExamTasting, toggleExamAnswer } from "@/app/lib/exam-tasting";
import type { ExamTasting } from "@/app/lib/exam-tasting";
import { normalizeExamReviews, reviewContext } from "@/app/lib/exam-review";
import type { ExamReviews, ReviewWine } from "@/app/lib/exam-review";
import { ExamReviewPanel } from "./ExamReviewPanel";

interface Props {
  value?: ExamTasting;
  wineType?: string;
  onChange?: (value: ExamTasting) => void;
  wine?: ReviewWine;
  reviews?: ExamReviews;
  onReviewsChange?: (value: ExamReviews) => void;
  title?: string;
  emptySubtitle?: string;
  autoSave?: boolean;
}

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#634B99]";

// onChangeのない閲覧画面では回答だけを表示。評価やワインの実情報には触れない。
export function ExamTastingDetails({
  value,
  wineType,
  onChange,
  wine,
  reviews,
  onReviewsChange,
  title = "試験対策テイスティング",
  emptySubtitle = "任意・いつもの評価とは別に記録",
  autoSave = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"answers" | "review">("answers");
  const panelId = useId();
  const data = normalizeExamTasting(value) ?? emptyExamTasting(wineType === "red" ? "red" : "white");
  const [viewSheet, setViewSheet] = useState(data.activeSheet);
  const sheet = onChange ? data.activeSheet : viewSheet;
  const answers = data.sheets[sheet];
  const savedReviews = normalizeExamReviews(reviews);
  const total = Object.values(data.sheets).reduce((sum, selected) => sum + Object.keys(selected).length, 0);

  return (
    <section className="min-w-0 rounded-2xl border border-[#E8E2F4] bg-white p-4 text-[#1E0F38]">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-sm font-semibold">{title}</h4>
          <p className="mt-1 text-xs text-[#634B99]">{total ? `${total}項目を選択済み` : emptySubtitle}</p>
        </div>
        <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}
          className={`min-h-11 shrink-0 rounded-xl bg-[#E8E2F4] px-4 text-sm font-semibold text-[#634B99] ${focus}`}>
          {open ? "閉じる" : "詳細"}<span aria-hidden="true"> {open ? "−" : "＋"}</span>
        </button>
      </div>
      <div id={panelId} hidden={!open}>
        {open && (
          <div className="mt-4 space-y-4">
            <div role="group" aria-label="テイスティング用紙" className="grid grid-cols-2 gap-2">
              {(["white", "red"] as const).map((id) => (
                <button key={id} type="button" aria-pressed={sheet === id}
                  onClick={() => { setViewSheet(id); onChange?.({ ...data, activeSheet: id }); }}
                  className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-semibold ${focus} ${sheet === id ? "border-[#634B99] bg-[#634B99] text-white" : "border-[#E8E2F4] text-[#634B99]"}`}>
                  {id === "white" ? "白ワイン" : "赤ワイン"}
                  <span className="ml-1 text-xs">（{Object.keys(data.sheets[id]).length}）</span>
                </button>
              ))}
            </div>
            {wine && <div role="group" aria-label="解答と比較の切替" className="grid grid-cols-2 gap-2">
              {(["answers", "review"] as const).map((tab) => <button key={tab} type="button" aria-pressed={mode === tab} onClick={() => setMode(tab)}
                className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-semibold ${focus} ${mode === tab ? "border-[#634B99] bg-[#E8E2F4] text-[#634B99]" : "border-[#E8E2F4]"}`}>
                {tab === "answers" ? "自分の解答" : "比較・採点"}
              </button>)}
            </div>}
            {mode === "review" && wine ? <ExamReviewPanel key={sheet} context={reviewContext(wine, sheet, answers)} review={savedReviews?.[sheet]}
              autoSave={autoSave}
              onChange={onReviewsChange ? (review) => onReviewsChange({ ...savedReviews, [sheet]: review }) : undefined} /> : <>
            <p className="text-xs leading-relaxed text-[#634B99]">
              添付の選択用紙に準拠（収穫年も原紙どおり）。試験の選択数制限はありません。
              {onChange ? "未回答のままでも保存できます。選んだ項目をもう一度押すと解除できます。赤・白を切り替えても回答は残ります。" : "選択した回答だけを表示しています。変更は記録の「編集」からできます。"}
            </p>
            {EXAM_SHEETS[sheet].map((section, index) => {
              const count = section.fields.filter((f) => answers[f.id]?.length).length;
              return (
                <details key={`${sheet}-${section.label}`} open={index === 0 || !onChange} className="group rounded-xl border border-[#E8E2F4]">
                  <summary className={`min-h-11 cursor-pointer px-3 py-3 text-sm font-semibold text-[#634B99] ${focus}`}>
                    {section.label}<span className="ml-2 text-xs font-normal">{count}/{section.fields.length}項目</span>
                  </summary>
                  <div className="space-y-5 border-t border-[#E8E2F4] p-3">
                    {section.label === "評価・サービス・推測" && <p className="text-xs leading-relaxed text-[#634B99]">収穫年・生産地・品種は練習用の回答です。ワインの登録情報は変わりません。</p>}
                    {!onChange && count === 0 && <p className="text-sm text-[#634B99]">未回答</p>}
                    {section.fields.map((item) => {
                      const selected = answers[item.id] ?? [];
                      if (!onChange && !selected.length) return null;
                      return (
                        <fieldset key={item.id} className="min-w-0">
                          <legend className="mb-2 text-sm font-semibold">
                            {item.label}{onChange && <span className="ml-2 text-xs font-normal text-[#634B99]">{item.multiple ? "複数選択可" : "1つ選択"}</span>}
                          </legend>
                          {item.hint && <p className="mb-2 text-xs text-[#634B99]">{item.hint}</p>}
                          <div className="flex flex-wrap gap-2">
                            {item.options.map((label, i) => {
                              const number = i + 1;
                              const checked = selected.includes(number);
                              if (!onChange) return checked ? <span key={number} className="rounded-lg bg-[#E8E2F4] px-3 py-2 text-sm text-[#634B99]">{number}. {label}</span> : null;
                              return (
                                <button type="button" key={number} aria-pressed={checked}
                                  onClick={() => onChange(toggleExamAnswer(data, sheet, item.id, number))}
                                  className={`min-h-11 max-w-full rounded-xl border px-3 py-2 text-left text-sm leading-relaxed break-words ${focus} ${checked ? "border-[#634B99] bg-[#634B99] text-white" : "border-[#E8E2F4] bg-[#FAF8FC] text-[#1E0F38] hover:border-[#8E75B8]"}`}>
                                  <span aria-hidden="true">{checked ? "✓ " : ""}</span>{number}. {label}
                                </button>
                              );
                            })}
                          </div>
                        </fieldset>
                      );
                    })}
                  </div>
                </details>
              );
            })}
            </>}
            {onChange && (
              <p className="text-xs text-[#634B99]">
                {autoSave
                  ? "選択すると自動で保存されます（オフラインでも端末に保存され、再起動しても消えません）。"
                  : "回答は画面下の「登録する／更新する」で、記録と一緒に保存されます。"}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
