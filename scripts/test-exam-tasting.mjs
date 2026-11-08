// 本番DB・認証・写真には接続しない。node --test scripts/test-exam-tasting.mjs
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInThisContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
function loader(mocks = {}) {
  const cache = new Map();
  function load(path) {
    if (cache.has(path)) return cache.get(path);
    const output = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, fileName: path,
    }).outputText;
    const mod = { exports: {} };
    cache.set(path, mod.exports);
    const localRequire = (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (!name.startsWith("@/") && !name.startsWith(".")) return require(name);
      const base = name.startsWith("@/") ? resolve(root, name.slice(2)) : resolve(dirname(path), name);
      return load([base, `${base}.ts`, `${base}.tsx`].find((p) => existsSync(p)));
    };
    runInThisContext(`(function(require,module,exports){${output}\n})`, { filename: path })(localRequire, mod, mod.exports);
    return mod.exports;
  }
  return (file) => load(resolve(root, file));
}
const load = loader();
const { EXAM_SHEETS, emptyExamTasting, normalizeExamTasting, toggleExamAnswer, hasExamAnswers } = load("app/lib/exam-tasting.ts");
const { wineFromRow } = load("app/lib/wine-mappers.ts");
const { reviewContext, emptyReview, validateReview, normalizeExamReviews, parseReview, compareField, scoreReview, buildReviewPrompt, sameContext } = load("app/lib/exam-review.ts");
let sample = toggleExamAnswer(emptyExamTasting("white"), "white", "fruit", 1);
sample = toggleExamAnswer(sample, "white", "fruit", 26);
sample = toggleExamAnswer(sample, "red", "grape", 7);
const reviewWine = { name: "テストワイン", producer: "テスト生産者", vintage: "2023", country: "フランス", region: "ブルゴーニュ", grapeVariety: "ピノ・ノワール", date: "2026-09-28" };
const context = reviewContext(reviewWine, "red", sample.sheets.red);
const reference = emptyReview(context);
reference.fields.grape = { basis: "confirmed", expected: [7], alternatives: [[13]], reason: "テスト根拠" };
reference.summary = "比較テスト";
const examReviews = { red: reference };

test("用紙ごとの23項目・選択肢数・固定収穫年を保持", () => {
  for (const sheet of ["white", "red"]) {
    const fields = EXAM_SHEETS[sheet].flatMap((s) => s.fields);
    assert.equal(fields.length, 23);
    assert.equal(new Set(fields.map((f) => f.id)).size, 23);
    assert.deepEqual(fields.map((f) => f.options.length), sheet === "white"
      ? [3,3,9,5,4,10,12,26,24,9,5,5,7,5,10,5,4,6,5,5,5,10,10]
      : [4,3,11,6,4,9,9,28,19,9,5,5,8,7,9,5,4,5,5,5,5,10,13]);
    assert.equal(fields.find((f) => f.id === "vintage").options[0], sheet === "white" ? "2020" : "2019");
  }
});
test("赤のガメイは13番として保存・復元でき、既存品種の番号は変わらない", () => {
  const grape = EXAM_SHEETS.red.flatMap((s) => s.fields).find((f) => f.id === "grape");
  assert.deepEqual(grape.options.slice(0, 12), ["カベルネ・ソーヴィニヨン", "グルナッシュ", "サンジョヴェーゼ", "シラー/シラーズ", "テンプラニーリョ", "ネッビオーロ", "ピノ・ノワール", "マスカット・ベーリーA", "カルメネール", "メルロ", "ジンファンデル", "マルベック"]);
  assert.equal(grape.options[12], "ガメイ");
  const selected = toggleExamAnswer(sample, "red", "grape", 13);
  const restored = wineFromRow({ tasting_note: JSON.stringify({ examTasting: selected }) });
  assert.deepEqual(restored.tastingNote.examTasting.sheets.red.grape, [13]);
  assert.deepEqual(restored.tastingNote.examTasting.sheets.white, sample.sheets.white);
  assert.equal(toggleExamAnswer(selected, "red", "grape", 13).sheets.red.grape, undefined);
  assert.equal(EXAM_SHEETS.white.flatMap((s) => s.fields).find((f) => f.id === "grape").options.includes("ガメイ"), false);
});
test("複数選択・単一の置換・解除・赤白の独立性", () => {
  assert.deepEqual(sample.sheets.white.fruit, [1, 26]);
  const changed = toggleExamAnswer(sample, "red", "grape", 12);
  assert.deepEqual(changed.sheets.red.grape, [12]);
  assert.deepEqual(changed.sheets.white, sample.sheets.white);
  assert.deepEqual(sample.sheets.red.grape, [7]); // immutable
  const cleared = toggleExamAnswer(changed, "red", "grape", 12);
  assert.equal(cleared.sheets.red.grape, undefined);
  assert.equal(toggleExamAnswer(sample, "red", "missing", 1), sample);
  assert.equal(toggleExamAnswer(sample, "white", "fruit", 27), sample);
});
test("旧記録・空回答・壊れたデータを安全に読み込む", () => {
  for (const value of [undefined, null, [], "bad", { version: 2 }]) assert.equal(normalizeExamTasting(value), undefined);
  assert.equal(hasExamAnswers(emptyExamTasting("white")), false);
  assert.equal(wineFromRow({ tasting_note: {} }).tastingNote.examTasting, undefined);
  const dirty = { ...sample, sheets: { white: { fruit: [26, 1, 1, 99, -1, "2", 1.5], vintage: [2, 3], extra: [1] } } };
  assert.deepEqual(normalizeExamTasting(dirty).sheets.white, { fruit: [1, 26], vintage: [2] });
});
test("JSONB文字列・オブジェクトどちらも既存評価と練習回答が復元される", () => {
  const note = { rating: 4, memo: "残すメモ", date: "2026-09-21", detailedRatings: { acidity: 3 }, examTasting: sample, examReviews };
  for (const tasting_note of [note, JSON.stringify(note)]) {
    const restored = wineFromRow({ country: "実際の国", vintage: "2023", grape_variety: "実際の品種", tasting_note });
    assert.deepEqual(restored.tastingNote.examTasting, sample);
    assert.deepEqual(restored.tastingNote.examReviews, examReviews);
    assert.equal(restored.tastingNote.rating, 4);
    assert.equal(restored.tastingNote.memo, note.memo);
    assert.equal(restored.tastingNote.detailedRatings.acidity, 3);
    assert.equal(restored.country, "実際の国");
    assert.equal(restored.grapeVariety, "実際の品種");
  }
});

test("入力途中の下書き・オフライン送信キューも詳細回答を保持", () => {
  const previousWindow = globalThis.window;
  const previousStorage = globalThis.localStorage;
  const memory = new Map();
  globalThis.window = {};
  globalThis.localStorage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: (key) => memory.delete(key) };
  try {
    const store = load("app/lib/offline-store.ts");
    const data = { tastingNote: { rating: 4, examTasting: sample, examReviews } };
    store.saveDraft("test", data);
    assert.deepEqual(store.loadDraft("test").data, data);
    store.enqueue({ kind: "wine", op: "create", payload: data, label: "テスト" });
    assert.deepEqual(store.loadOutbox()[0].payload, data);
    store.clearDraft("test");
    assert.equal(store.loadDraft("test"), null);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});

for (const method of ["POST", "PUT", "GET"]) {
  test(`${method}: 個人別の既存APIが詳細回答を往復し、実情報を変えない`, async () => {
    const queries = [];
    const data = { name: "テスト", country: "日本", vintage: "2024", grapeVariety: "甲州", tastingNote: { rating: 4, examTasting: sample, examReviews } };
    const sql = async (parts, ...values) => {
      queries.push({ parts, values });
      return [{ id: "test", country: data.country, vintage: data.vintage, grape_variety: data.grapeVariety,
        tasting_note: method === "GET" ? data.tastingNote : JSON.parse(values.find((v) => typeof v === "string" && v.includes('"examTasting"')) ?? "{}") }];
    };
    sql.transaction = async (fn) => Promise.all(fn(sql));
    const api = loader({
      "@/app/lib/api-auth": { getRequestUser: () => ({ id: "test-user" }), unauthorized: () => Response.json({}, { status: 401 }) },
      "@/app/lib/db": { getSql: () => sql },
      "@/app/lib/photo-cleanup": { deletePhotosIfUnreferenced: async () => {} },
    })(method === "PUT" ? "app/api/wines/[id]/route.ts" : "app/api/wines/route.ts");
    const response = await api[method]({ json: async () => data }, { params: Promise.resolve({ id: "test" }) });
    assert.equal(response.status, 200);
    const body = await response.json();
    const restored = method === "GET" ? body.wines[0] : body.wine;
    assert.deepEqual(restored.tastingNote.examTasting, sample);
    assert.deepEqual(restored.tastingNote.examReviews, examReviews);
    assert.equal(restored.country, "日本");
    assert.equal(restored.vintage, "2024");
    assert.equal(restored.grapeVariety, "甲州");
    assert.ok(queries.every((q) => q.values.includes("test-user")));
  });
}

test("旧記録の編集にも詳細ボタンがあり、簡易評価は変わらない", () => {
  const ui = loader({
    "./PhotoUpload": { PhotoUpload: () => null },
    "@/app/lib/offline-store": { loadDraft: () => null, saveDraft: () => {}, clearDraft: () => {} },
  });
  const { WineForm } = ui("app/components/WineForm.tsx");
  for (const initial of [undefined, wineFromRow({ name: "旧記録", tasting_note: { rating: 4 } })]) {
    const html = renderToStaticMarkup(React.createElement(WineForm, { initial, onSubmit() {}, onCancel() {} }));
    assert.match(html, /試験対策テイスティング/);
    assert.match(html, /aria-expanded="false"/);
    assert.match(html, /総合評価/);
    assert.match(html, /詳細評価/);
    assert.match(html, /メモ/);
  }
});

test("簡易評価なし・試験回答だけの記録も閲覧できる", () => {
  const { WineDetailModal } = loader({ "./WineForm": { COUNTRIES: [] } })("app/components/WineDetailModal.tsx");
  const wine = wineFromRow({ name: "練習のみ", tasting_note: { examTasting: sample } });
  const html = renderToStaticMarkup(React.createElement(WineDetailModal, { wine, onEdit() {}, onDelete() {}, onClose() {} }));
  assert.match(html, /試験対策テイスティング/);
  assert.match(html, /2項目を選択済み/);
});

test("参考解答のスナップショットは後から自分の解答を変更しても不変", () => {
  const changed = toggleExamAnswer(sample, "red", "grape", 13);
  assert.deepEqual(reference.context.answers.grape, [7]);
  assert.equal(sameContext(context, reviewContext(reviewWine, "red", changed.sheets.red)), false);
  assert.equal(scoreReview(reference).score, 100);
  const restored = wineFromRow({ tasting_note: { examTasting: changed, examReviews } });
  assert.deepEqual(restored.tastingNote.examTasting.sheets.red.grape, [13]);
  assert.deepEqual(restored.tastingNote.examReviews.red.context.answers.grape, [7]);
});
test("固定採点：一致、選び過ぎ、選び漏れ、別解、未回答、保留", () => {
  const ref = { basis: "estimated", expected: [1, 2], alternatives: [[1, 3]], reason: "推定" };
  assert.equal(compareField([1,2], ref).score, 1);
  assert.equal(compareField([1], ref).score, 0.5);
  assert.equal(compareField([1,2,4], ref).score, 2/3);
  const alternative = compareField([1,3], ref);
  assert.equal(alternative.score, 1);
  assert.equal(alternative.alternative, true);
  assert.equal(compareField([], ref).score, 0);
  assert.equal(compareField([1], { ...ref, basis: "pending", expected: [], alternatives: [] }).score, null);
  assert.deepEqual(compareField([1,4], ref).extra, [4]);
  assert.deepEqual(compareField([1,4], ref).missing, [2]);
  const allPending = emptyReview(context);
  assert.deepEqual(scoreReview(allPending), { score: null, assessed: 0, total: 23, estimated: 0 });
  assert.deepEqual(scoreReview(reference), { score: 100, assessed: 1, total: 23, estimated: 0 });
  const two = structuredClone(reference);
  two.fields.fruit = { basis: "estimated", expected: [1], alternatives: [], reason: "情報" };
  assert.equal(scoreReview(two).score, 50); // 未回答も分母に入れる
  assert.equal(scoreReview(two).estimated, 1);
});
test("取込はJSONとフェンス付きJSONを検証し、別銘柄・赤白・解答違いを拒否", () => {
  for (const text of [JSON.stringify(reference), `\`\`\`json\n${JSON.stringify(reference)}\n\`\`\``]) {
    assert.deepEqual(parseReview(text, context), { ...reference, source: "chatgpt" });
  }
  for (const wrong of [reviewContext({ ...reviewWine, name: "別ワイン" }, "red", context.answers), reviewContext(reviewWine, "white", context.answers), reviewContext(reviewWine, "red", { grape: [13] })]) {
    assert.throws(() => parseReview(JSON.stringify(reference), wrong), /異なります/);
  }
  assert.throws(() => parseReview("broken", context), /JSON/);
  assert.throws(() => parseReview("x".repeat(100001), context), /長すぎ/);
});
test("不正な参考解答を黙って切り詰めたり高得点に変えない", () => {
  const mutate = (fn) => { const data = structuredClone(reference); fn(data); return data; };
  for (const data of [
    mutate((d) => { d.version = 2; }),
    mutate((d) => { d.fields.grape.expected = [99]; }),
    mutate((d) => { d.fields.grape.expected = [7, 13]; }),
    mutate((d) => { d.fields.grape.expected = []; }),
    mutate((d) => { d.fields.grape.expected = ["7"]; }),
    mutate((d) => { d.fields.grape.basis = "pending"; }),
    mutate((d) => { d.fields.grape.alternatives = [[99]]; }),
    mutate((d) => { d.fields.grape.alternatives = Array(6).fill([7]); }),
    mutate((d) => { d.fields.grape.reason = "x".repeat(1001); }),
    mutate((d) => { d.fields.fruit.expected = [1,1]; d.fields.fruit.basis = "estimated"; }),
    mutate((d) => { delete d.fields.clarity; }),
    mutate((d) => { d.fields.unknown = d.fields.grape; }),
    mutate((d) => { d.context.answers.grape = [14]; }),
    mutate((d) => { d.context.answers.unknown = [1]; }),
  ]) assert.throws(() => validateReview(data));
  assert.equal(normalizeExamReviews({ red: { version: 2 } }), undefined);
  assert.equal(normalizeExamReviews({ white: reference }), undefined);
  const restored = wineFromRow({ tasting_note: { examTasting: sample, examReviews: { red: { version: 2 } } } });
  assert.deepEqual(restored.tastingNote.examTasting, sample);
});
test("相談文は全選択肢・自分の解答・取込契約・推定の制約を含む", () => {
  const prompt = buildReviewPrompt(context);
  assert.match(prompt, /13\. ガメイ/);
  assert.match(prompt, /実物を試飲していません/);
  assert.match(prompt, /選択肢にない年・品種/);
  assert.match(prompt, /写真は別途添付/);
  const template = JSON.parse(prompt.slice(prompt.indexOf('{\n  "version"')));
  assert.deepEqual(template.context, context);
  assert.equal(Object.keys(template.fields).length, 23);
  assert.equal(validateReview(template).source, "chatgpt");
});
test("比較UIに自分・参考・根拠・推定・公式でない注記を表示しHTMLを実行しない", () => {
  const { ExamReviewComparison } = load("app/components/ExamReviewPanel.tsx");
  const unsafe = { ...reference, summary: "<script>alert(1)</script>" };
  const html = renderToStaticMarkup(React.createElement(ExamReviewComparison, { review: unsafe }));
  for (const text of ["自分の解答", "参考解答", "根拠・振り返り", "練習スコア", "公式試験の点数ではありません", "許容別解", "保留・採点対象外"]) assert.ok(html.includes(text));
  assert.ok(!html.includes("<script>"));
  const { WineDetailModal } = loader({ "./WineForm": { COUNTRIES: [] } })("app/components/WineDetailModal.tsx");
  const wine = wineFromRow({ name: "参考解答のみ", tasting_note: { examReviews } });
  assert.match(renderToStaticMarkup(React.createElement(WineDetailModal, { wine, onEdit() {}, onDelete() {}, onClose() {} })), /試験対策テイスティング/);
});
