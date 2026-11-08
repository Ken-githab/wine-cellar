// 実データ・DBには接続しない。node --test scripts/test-wine-sort.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../app/lib/wine-sort.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = { exports: {} };
runInThisContext(`(function(exports){${compiled}\n})`)(mod.exports);
const { compareTastingDateDesc } = mod.exports;
const wine = (id, date, createdAt = "2026-09-28T00:00:00Z") => ({ id, tastingNote: { date }, createdAt });
const ids = (items) => [...items].sort(compareTastingDateDesc).map((w) => w.id);

test("登録日ではなく飲んだ日の新しい順（年・月またぎを含む）", () => {
  const items = [wine("old", "2025-12-31"), wine("latest", "2026-09-28", "2026-09-01T00:00:00Z"), wine("middle", "2026-01-01")];
  assert.deepEqual(ids(items), ["latest", "middle", "old"]);
  assert.deepEqual(items.map((w) => w.id), ["old", "latest", "middle"]);
});
test("同じ飲用日は登録が新しい順", () => {
  assert.deepEqual(ids([wine("early", "2026-09-27", "2026-09-27T01:00:00Z"), wine("late", "2026-09-27", "2026-09-27T02:00:00Z")]), ["late", "early"]);
});
test("未入力・不正な日付は最後、欠損同士は登録が新しい順", () => {
  for (const date of ["", undefined, null, "invalid", "2026-02-30", "2026-13-01", "2026-9-1"]) {
    assert.deepEqual(ids([wine("blank", date), wine("dated", "2024-02-29", "2024-03-01T00:00:00Z")]), ["dated", "blank"]);
  }
  assert.deepEqual(ids([wine("early", "", "2026-01-01"), wine("late", "", "2026-02-01")]), ["late", "early"]);
});
test("記録用プルダウンに接続し、デフォルトの登録順は維持", () => {
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /<option value="tastingDate">飲んだ日順<\/option>/);
  assert.match(page, /if \(sortKey === "tastingDate"\) return compareTastingDateDesc\(a, b\)/);
  assert.match(page, /useState<SortKey>\("createdAt"\)/);
});
