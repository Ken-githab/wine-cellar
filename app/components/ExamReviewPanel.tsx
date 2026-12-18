"use client";

import { useId, useState } from "react";
import { EXAM_SHEETS } from "@/app/lib/exam-tasting";
import type { ExamField } from "@/app/lib/exam-tasting";
import { buildReviewPrompt, compareField, emptyReview, parseReview, sameContext, scoreReview, validateReview } from "@/app/lib/exam-review";
import type { ExamReview, ReferenceField, ReviewContext } from "@/app/lib/exam-review";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#634B99]";
const button = `min-h-11 rounded-xl border border-[#D4C8E8] px-3 py-2 text-sm font-semibold text-[#634B99] ${focus}`;
const input = `w-full min-w-0 rounded-xl border border-[#D4C8E8] bg-white p-3 text-sm text-[#1E0F38] ${focus}`;
const basisLabels = { confirmed: "確認情報", estimated: "推定", pending: "保留" };

function Terms({ field, choices, tone, prefix }: { field: ExamField; choices: number[]; tone: "match" | "extra" | "missing" | "neutral"; prefix?: string }) {
  const colors = { match: "bg-green-50 text-green-800", extra: "bg-orange-50 text-orange-900", missing: "bg-blue-50 text-blue-900", neutral: "bg-[#F3EFF9] text-[#634B99]" };
  return choices.map((n) => <span key={n} className={`block rounded-lg px-2 py-1.5 text-xs leading-relaxed break-words ${colors[tone]}`}>
    {prefix && <span className="font-semibold">{prefix} </span>}{n}. {field.options[n - 1]}
  </span>);
}

export function ExamReviewComparison({ review }: { review: ExamReview }) {
  const score = scoreReview(review);
  const [differencesOnly, setDifferencesOnly] = useState(false);
  return <div className="space-y-4">
    <div className="rounded-xl bg-[#F3EFF9] p-4">
      <p className="text-sm font-semibold">練習スコア（参考解答との一致度）</p>
      <p className="mt-1 text-3xl font-bold">{score.score === null ? "採点保留" : <>{score.score}<span className="text-sm font-normal"> / 100点</span></>}</p>
      <p className="mt-2 text-xs leading-relaxed text-[#634B99]">採点対象 {score.assessed}/{score.total}項目・うち推定 {score.estimated}項目。公式試験の点数ではありません。</p>
      <details className="mt-2 text-xs text-[#634B99]">
        <summary className={`min-h-11 cursor-pointer py-3 ${focus}`}>採点方法・注意点</summary>
        <p className="leading-relaxed">各項目は「一致した選択肢数 ÷ 自分と参考解答の選択肢の合計種類数」。許容別解がある場合は最も近い組合せを使い、採点対象の項目を同じ重みで平均します。選び過ぎ・選び漏れは部分点、未回答は0点、保留は対象外です。AIは実物を試飲しておらず、推定を含む学習用の比較です。</p>
      </details>
    </div>
    {review.summary && <div className="rounded-xl border border-[#E8E2F4] p-3 text-sm whitespace-pre-wrap break-words"><p className="mb-1 font-semibold">学習のポイント</p>{review.summary}</div>}
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" checked={differencesOnly} onChange={(e) => setDifferencesOnly(e.target.checked)} className="size-5 accent-[#634B99]" />差のある項目・保留だけ表示
    </label>
    {EXAM_SHEETS[review.context.sheet].map((section) => {
      const fields = section.fields.filter((f) => !differencesOnly || compareField(review.context.answers[f.id] ?? [], review.fields[f.id]).score !== 1);
      if (!fields.length) return null;
      return <section key={section.label} className="space-y-3">
        <h5 className="text-sm font-bold text-[#634B99]">{section.label}</h5>
        {fields.map((field) => {
          const own = review.context.answers[field.id] ?? [];
          const ref = review.fields[field.id];
          const result = compareField(own, ref);
          const pending = result.score === null;
          const label = pending ? "保留・採点対象外" : !own.length ? "未回答" : result.score === 1 ? (result.alternative ? "許容別解と一致" : "一致") : "差あり";
          return <div key={field.id} className="overflow-hidden rounded-xl border border-[#E8E2F4]">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FAF8FC] px-3 py-2">
              <h6 className="text-sm font-semibold">{field.label}</h6>
              <span className={`rounded px-2 py-1 text-xs font-semibold ${pending ? "bg-gray-100 text-gray-700" : result.score === 1 ? "bg-green-50 text-green-800" : "bg-orange-50 text-orange-900"}`}>{label}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 p-3">
              <p className="text-xs font-bold">自分の解答</p>
              <p className="text-xs font-bold">参考解答<span className="block font-normal text-[#634B99]">{basisLabels[ref.basis]}{result.alternative ? "・比較には許容別解を使用" : ""}</span></p>
              <div className="min-w-0 space-y-1.5">
                {!own.length ? <p className="text-xs text-[#634B99]">未回答</p> : pending ? <Terms field={field} choices={own} tone="neutral" /> : <>
                  <Terms field={field} choices={result.matched} tone="match" prefix="✓ 一致" />
                  <Terms field={field} choices={result.extra} tone="extra" prefix="△ 選び違い" />
                </>}
              </div>
              <div className="min-w-0 space-y-1.5">
                {pending ? <p className="text-xs text-[#634B99]">判断できる情報なし</p> : <>
                  <Terms field={field} choices={result.matched} tone="match" prefix="✓ 一致" />
                  <Terms field={field} choices={result.missing} tone="missing" prefix="＋ 選び漏れ" />
                </>}
              </div>
            </div>
            {!!ref.alternatives.length && <details className="border-t border-[#E8E2F4] px-3 text-xs">
              <summary className={`min-h-11 cursor-pointer py-3 ${focus}`}>参考解答・許容別解の全候補</summary>
              {[ref.expected, ...ref.alternatives].map((choices, i) => <p key={i} className="mb-2 leading-relaxed break-words">{i === 0 ? "参考解答" : `許容別解${i}`}：{choices.map((n) => `${n}. ${field.options[n - 1]}`).join("／")}</p>)}
            </details>}
            {ref.reason && <p className="border-t border-[#E8E2F4] px-3 py-3 text-xs leading-relaxed whitespace-pre-wrap break-words"><span className="font-semibold">根拠・振り返り：</span>{ref.reason}</p>}
          </div>;
        })}
      </section>;
    })}
    {differencesOnly && score.assessed === score.total && score.score === 100 && <p className="text-sm">すべての項目が参考解答または許容別解と一致しています。</p>}
  </div>;
}

function ReferenceEditor({ value, onChange }: { value: ExamReview; onChange: (value: ExamReview) => void }) {
  const id = useId();
  const setField = (key: string, ref: ReferenceField) => onChange({ ...value, source: "manual", fields: { ...value.fields, [key]: ref } });
  return <div className="space-y-3">
    <p className="text-xs leading-relaxed text-[#634B99]">項目を開き、参考解答を選んでください。未入力は保留です。自分の解答は変わりません。</p>
    {EXAM_SHEETS[value.context.sheet].map((section) => <div key={section.label} className="space-y-2">
      <h5 className="text-sm font-semibold">{section.label}</h5>
      {section.fields.map((field) => {
        const ref = value.fields[field.id];
        return <details key={field.id} className="rounded-xl border border-[#E8E2F4] p-3">
          <summary className={`min-h-11 cursor-pointer py-2 text-sm ${focus}`}>{field.label} <span className="text-xs text-[#634B99]">{basisLabels[ref.basis]}・{ref.expected.length}個</span></summary>
          <div className="space-y-3">
            <p className="text-xs text-[#634B99]">自分の解答：{(value.context.answers[field.id] ?? []).map((n) => `${n}. ${field.options[n - 1]}`).join("／") || "未回答"}</p>
            <label className="block text-xs">参考解答の根拠
              <select value={ref.basis} className={`${input} mt-1 min-h-11`} onChange={(e) => {
                const basis = e.target.value as ReferenceField["basis"];
                setField(field.id, { ...ref, basis, ...(basis === "pending" ? { expected: [], alternatives: [] } : {}) });
              }}>
                <option value="pending">保留（採点しない）</option><option value="estimated">推定（香味など）</option><option value="confirmed">確認情報（根拠のある事実）</option>
              </select>
            </label>
            <p className="text-xs text-[#634B99]">参考解答：{field.multiple ? "複数選択可" : "1つ選択"}。選ぶと「推定」として採点対象になります。</p>
            <div role="group" aria-label={`${field.label}の参考解答`} className="flex flex-wrap gap-2">
              {field.options.map((label, index) => {
                const n = index + 1;
                const checked = ref.expected.includes(n);
                return <button type="button" key={n} aria-pressed={checked} className={`${button} max-w-full text-left break-words ${checked ? "bg-[#634B99] text-white" : "bg-white"}`} onClick={() => {
                  const expected = checked ? ref.expected.filter((v) => v !== n) : field.multiple ? [...ref.expected, n].sort((a, b) => a - b) : [n];
                  setField(field.id, { ...ref, expected, basis: expected.length ? (ref.basis === "pending" ? "estimated" : ref.basis) : "pending", alternatives: expected.length ? ref.alternatives : [] });
                }}>{checked ? "✓ " : ""}{n}. {label}</button>;
              })}
            </div>
            {ref.alternatives.map((choices, i) => <div key={i} className="text-xs leading-relaxed">
              <p>許容別解{i + 1}：{choices.map((n) => `${n}. ${field.options[n - 1]}`).join("／")}</p>
              <button type="button" className={button} onClick={() => setField(field.id, { ...ref, alternatives: ref.alternatives.filter((_, j) => j !== i) })}>この別解を外す</button>
            </div>)}
            <label className="block text-xs">根拠・振り返り<textarea maxLength={1000} rows={2} className={`${input} mt-1`} value={ref.reason} onChange={(e) => setField(field.id, { ...ref, reason: e.target.value })} /></label>
          </div>
        </details>;
      })}
    </div>)}
    <label htmlFor={`${id}-summary`} className="block text-sm">学習のポイント</label>
    <textarea id={`${id}-summary`} maxLength={4000} rows={3} className={input} value={value.summary} onChange={(e) => onChange({ ...value, source: "manual", summary: e.target.value })} />
  </div>;
}

export function ExamReviewPanel({ context, review, onChange, autoSave = false }: { context: ReviewContext; review?: ExamReview; onChange?: (review: ExamReview) => void; autoSave?: boolean }) {
  const [mode, setMode] = useState<"view" | "import" | "edit">("view");
  const [raw, setRaw] = useState("");
  const [draft, setDraft] = useState<ExamReview>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [prompt, setPrompt] = useState("");
  const id = useId();
  const changed = review && !sameContext(review.context, context);
  const hasAnswers = Object.keys(context.answers).length > 0;
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : "内容を確認してください。");
  async function copyPrompt() {
    const text = buildReviewPrompt(context);
    setPrompt(text); setError(""); setNotice("");
    try { await navigator.clipboard.writeText(text); setNotice("相談文をコピーしました。ChatGPTに貼り付け、写真は別途添付してください。"); }
    catch { setNotice("自動コピーできませんでした。下の相談文を長押しなどでコピーしてください。"); }
  }
  function apply() {
    if (!draft || !onChange) return;
    try {
      const validated = validateReview(draft);
      // 取込のプレビュー中に解答を変更した場合も誤った紐付けを防ぐ。
      if (mode === "import" && !sameContext(validated.context, context)) throw new Error("プレビュー後に解答が変わりました。相談文からやり直してください。");
      onChange(validated); setMode("view"); setDraft(undefined); setRaw(""); setError("");
      setNotice(autoSave ? "比較に反映し、自動保存しました。" : "比較に反映しました。画面下の「登録する／更新する」で記録を保存してください。");
    } catch (e) { fail(e); }
  }
  return <div className="min-w-0 space-y-4">
    <p className="text-xs leading-relaxed text-[#634B99]">「正答」は学習用の参考解答として扱います。元の解答とは別に保存し、公式の正答・採点とは区別します。</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={!hasAnswers} onClick={copyPrompt} className={`${button} disabled:opacity-50`}>ChatGPTへの相談文をコピー</button>
      {onChange && <>
        <button type="button" disabled={!hasAnswers} className={`${button} disabled:opacity-50`} onClick={() => { setMode("import"); setDraft(undefined); setRaw(""); setError(""); setNotice(""); }}>結果を取り込む</button>
        <button type="button" disabled={!hasAnswers && !review} className={`${button} disabled:opacity-50`} onClick={() => { setMode("edit"); setDraft(review ?? emptyReview(context)); setError(""); setNotice(""); }}>{review ? "参考解答を編集" : "参考解答を手入力"}</button>
      </>}
    </div>
    {!hasAnswers && <p className="text-sm text-[#634B99]">先に「自分の解答」で項目を選んでください。</p>}
    {notice && <p role="status" className="text-sm leading-relaxed text-[#634B99]">{notice}</p>}
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {prompt && <details open className="rounded-xl border border-[#E8E2F4] p-3">
      <summary className={`min-h-11 cursor-pointer py-2 text-sm ${focus}`}>コピーした相談文・使い方</summary>
      <ol className="mb-3 list-inside list-decimal space-y-2 text-xs leading-relaxed text-[#634B99]">
        <li><a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer" className="underline">ChatGPTを開く</a> → 相談文を貼り付ける。</li>
        <li>ワインの写真を別途添付し、会話する。自動送信やAPI利用はありません。</li>
        <li>「アプリ取込用にまとめて」と依頼し、返ってきたJSONを「結果を取り込む」に貼り付ける。</li>
      </ol>
      <label htmlFor={`${id}-prompt`} className="text-xs">相談文（ワイン情報と自分の解答を含みます）</label>
      <textarea id={`${id}-prompt`} readOnly value={prompt} rows={5} className={`${input} mt-1`} onFocus={(e) => e.target.select()} />
    </details>}
    {mode === "import" && <div className="space-y-3 rounded-xl border border-[#E8E2F4] p-3">
      <label htmlFor={`${id}-import`} className="text-sm font-semibold">ChatGPTの取込用JSON</label>
      <textarea id={`${id}-import`} rows={6} maxLength={100_000} value={raw} className={input} onChange={(e) => { setRaw(e.target.value); setDraft(undefined); setError(""); }} />
      <button type="button" className={button} onClick={() => { try { setDraft(parseReview(raw, context)); setError(""); } catch (e) { setDraft(undefined); fail(e); } }}>内容を確認</button>
      {draft && <><p className="text-sm font-semibold">取込プレビュー（まだ反映していません）</p><ExamReviewComparison review={draft} /></>}
    </div>}
    {mode === "edit" && draft && <>
      {!sameContext(draft.context, context) && <p className="rounded-xl bg-orange-50 p-3 text-sm text-orange-900">保存済みの「自分の解答」を基準に編集しています。最新の解答で採点し直す場合は、キャンセル後に「現在の解答で比較し直す」を使ってください。</p>}
      <ReferenceEditor value={draft} onChange={setDraft} />
    </>}
    {mode !== "view" && <><p className="text-xs text-[#634B99]">{autoSave ? "用紙やタブを切り替える前に「反映」を押してください（反映すると自動で保存されます）。" : "用紙やタブを切り替える前に「反映」を押してください。最後に記録全体の「登録する／更新する」で保存します。"}</p><div className="flex flex-wrap gap-2">
      <button type="button" disabled={!draft} className={`${button} bg-[#634B99] text-white disabled:opacity-50`} onClick={apply}>{review ? "参考解答を置き換えて反映" : "この参考解答を反映"}</button>
      <button type="button" className={button} onClick={() => { setMode("view"); setDraft(undefined); setError(""); }}>キャンセル</button>
    </div></>}
    {mode === "view" && (review ? <>
      <p className="text-xs text-[#634B99]">出典：{review.source === "chatgpt" ? "ChatGPTの提案" : "手入力・手動編集"} ／ 比較用に保存した自分の解答を表示しています。</p>
      {changed && <div className="space-y-2 rounded-xl bg-orange-50 p-3 text-sm text-orange-900">
        <p>相談時からワイン情報または自分の解答が変わっています。以下は変更前の比較です。</p>
        {onChange && hasAnswers && <button type="button" className={button} onClick={() => { setDraft({ ...review, context }); setMode("edit"); setError(""); setNotice("参考解答も現在のワインに合うか確認してから反映してください。"); }}>現在の解答で比較し直す</button>}
      </div>}
      <ExamReviewComparison review={review} />
    </> : <p className="rounded-xl bg-[#FAF8FC] p-4 text-sm leading-relaxed text-[#634B99]">参考解答はまだありません。ChatGPTの結果を取り込むか、手入力すると、自分の解答との差と練習スコアが表示されます。{!onChange && "入力は記録の「編集」からできます。"}</p>)}
  </div>;
}
