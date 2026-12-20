// 本番DBには接続しない。node --test scripts/test-event-notes.mjs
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
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
      fileName: path,
    }).outputText;
    const mod = { exports: {} };
    cache.set(path, mod.exports);
    const localRequire = (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (!name.startsWith("@/") && !name.startsWith(".")) return require(name);
      const base = name.startsWith("@/") ? resolve(root, name.slice(2)) : resolve(dirname(path), name);
      return load([base, `${base}.ts`, `${base}.tsx`].find((p) => existsSync(p)));
    };
    runInThisContext(`(function(require,module,exports){${output}\n})`, { filename: path })(
      localRequire,
      mod,
      mod.exports
    );
    return mod.exports;
  }
  return (file) => load(resolve(root, file));
}

const load = loader();
const {
  normalizeEventNoteInput,
  hasEventNoteContent,
  upsertQueuedNote,
  acknowledgeQueuedNote,
  mergeEventNotesWithQueue,
  normalizeQueuedNotes,
} = load("app/lib/event-notes.ts");
const { emptyExamTasting, toggleExamAnswer } = load("app/lib/exam-tasting.ts");
const { EventWineCard } = load("app/components/EventWineCard.tsx");
const photoUrl = (user, name) => `https://store.public.blob.vercel-storage.com/photos/${user}/${name}.jpg`;

const redExam = toggleExamAnswer(
  toggleExamAnswer(emptyExamTasting("red"), "red", "fruit", 4), // カシス
  "red",
  "tannin",
  6 // シルキーな
);

test("ワイン会の記録に外観・香り・味わいチェック（examTasting）が正規化・保持される", () => {
  const normalized = normalizeEventNoteInput({
    eventWineId: "ew-eno1998-1",
    rating: "4.5",
    detailed: { acidity: 4, tannin: 4 },
    memo: "杉とカシス",
    examTasting: JSON.stringify(redExam),
  });
  assert.equal(normalized.rating, 4.5);
  assert.deepEqual(normalized.detailed, { acidity: 4, tannin: 4 });
  assert.equal(normalized.memo, "杉とカシス");
  assert.deepEqual(normalized.examTasting?.sheets.red.fruit, [4]);
  assert.deepEqual(normalized.examTasting?.sheets.red.tannin, [6]);
});

test("星やメモが空でも味・香りチェックだけあれば記録済みと判定される", () => {
  assert.equal(hasEventNoteContent({ rating: null, detailed: {}, memo: "" }), false);
  assert.equal(hasEventNoteContent({ rating: null, detailed: { acidity: 0 }, memo: "" }), false);
  assert.equal(hasEventNoteContent({ rating: null, detailed: { acidity: 3 }, memo: "" }), true);
  assert.equal(hasEventNoteContent({ rating: null, detailed: {}, memo: "", examTasting: redExam }), true);
});

test("Write-Ahead Queue: 送信中に新しい編集が入っても、古い送信成功で最新編集が消されない", () => {
  const step1 = upsertQueuedNote([], {
    eventWineId: "ew-eno1998-1",
    rating: 4,
    detailed: {},
    memo: "あ",
  }, "2026-12-20T10:00:00.000Z");
  assert.equal(step1.entry.revision, 1);

  // rev=1 送信中にユーザーがさらに編集 → rev=2 が積まれる
  const step2 = upsertQueuedNote(step1.queue, {
    eventWineId: "ew-eno1998-1",
    rating: 4.5,
    detailed: { tannin: 4 },
    memo: "あいう",
    examTasting: redExam,
  }, "2026-12-20T10:00:01.000Z");
  assert.equal(step2.entry.revision, 2);
  assert.equal(step2.queue.length, 1);

  // rev=1 の古いレスポンスが後から成功しても、rev=2 はキューから消えない！
  const afterOldAck = acknowledgeQueuedNote(step2.queue, "ew-eno1998-1", 1);
  assert.equal(afterOldAck.length, 1);
  assert.equal(afterOldAck[0].memo, "あいう");
  assert.equal(afterOldAck[0].revision, 2);

  // rev=2 が成功して初めてキューから消える
  const afterLatestAck = acknowledgeQueuedNote(afterOldAck, "ew-eno1998-1", 2);
  assert.equal(afterLatestAck.length, 0);
});

test("再起動時のサーバー取得で未送信ローカル記録が古いサーバー値に上書きされない", () => {
  const serverNotes = [
    {
      eventWineId: "ew-eno1998-1",
      rating: 4,
      detailed: {},
      memo: "古いメモ",
      updatedAt: "2026-12-20T10:00:00.000Z",
    },
    {
      eventWineId: "ew-eno1998-2",
      rating: 4.5,
      detailed: {},
      memo: "サーバー保存済み",
      updatedAt: "2026-12-20T10:01:00.000Z",
    },
  ];
  const { queue } = upsertQueuedNote([], {
    eventWineId: "ew-eno1998-1",
    rating: 5,
    detailed: { finish: 5 },
    memo: "再起動直前の最新メモ",
    examTasting: redExam,
  }, "2026-12-20T10:05:00.000Z");

  const merged = mergeEventNotesWithQueue(serverNotes, queue);
  const w1 = merged.find((n) => n.eventWineId === "ew-eno1998-1");
  const w2 = merged.find((n) => n.eventWineId === "ew-eno1998-2");
  assert.equal(w1.rating, 5);
  assert.equal(w1.memo, "再起動直前の最新メモ");
  assert.deepEqual(w1.examTasting?.sheets.red.fruit, [4]);
  assert.equal(w2.memo, "サーバー保存済み");
});

test("旧フォーマット（revision なし）の未送信キューも安全に復元できる", () => {
  const restored = normalizeQueuedNotes([
    { eventWineId: "ew-old-1", rating: 3.5, detailed: { body: 4 }, memo: "旧キュー" },
  ]);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].revision, 1);
  assert.equal(restored[0].memo, "旧キュー");
});

test("EventWineCard に外観・香り・味わいチェックと保存状態バッジが描画される", () => {
  const html = renderToStaticMarkup(
    React.createElement(EventWineCard, {
      wine: {
        id: "ew-eno1998-1",
        position: 1,
        name: "シャトー・ラフィット・ロスチャイルド 1998",
        producer: "シャトー・ラフィット・ロスチャイルド",
        vintage: "1998",
        country: "フランス",
        region: "ボルドー／ポイヤック",
        grapeVariety: "カベルネ・ソーヴィニヨン\nメルロ",
        wineType: "red",
        price: "¥330,000",
        url: "",
        photoUrl: "",
        guide: { headline: "見出し", body: "解説", exam: ["ポイント"] },
      },
      eventDate: "2026-12-20",
      myNote: {
        eventWineId: "ew-eno1998-1",
        rating: 5,
        detailed: {},
        memo: "",
        examTasting: redExam,
        updatedAt: "2026-12-20T10:00:00.000Z",
      },
      otherNotes: [],
      showOthers: false,
      saveStatus: "unsent",
      onSave: () => {},
    })
  );
  assert.match(html, /外観・香り・味わいチェック/);
  assert.match(html, /2項目を選択済み/);
  assert.match(html, /端末保存済み/);
  assert.match(html, /aria-label="甘みの評価"/);
  assert.doesNotMatch(html, /type="range"/);
});

test("ワイン会のカードと検索で銘柄を省略せず、産地・品種・価格を別々に折り返せる", () => {
  const { EventSearch } = load("app/components/EventSearch.tsx");
  const wine = {
    id: "mouton", position: 1, producer: "シャトー・ムートン・ロスチャイルド",
    name: "シャトー・ムートン・ロスチャイルド 1998", region: "ボルドー／ポイヤック",
    grapeVariety: "カベルネ・ソーヴィニヨン\nメルロ", price: "¥264,000",
    eventId: "a", eventTitle: "試飲会", eventDate: "2026-12-20", rating: 4,
  };
  const card = React.createElement(EventWineCard, { wine, otherNotes: [], onSave: () => {} });
  const search = React.createElement(EventSearch, { wines: [wine], onOpenEvent: () => {} });
  for (const view of [card, search]) {
    const html = renderToStaticMarkup(view);
    assert.match(html, /<h3[^>]*wine-label[^>]*>シャトー・ムートン・ロスチャイルド 1998<\/h3>/);
    for (const item of [wine.region, "カベルネ・ソーヴィニヨン", wine.price]) {
      assert.ok(html.includes(`>${item}</span>`));
    }
    assert.doesNotMatch(html, /メルロ| ／ /);
  }
});

const { EventRanking } = load("app/components/EventView.tsx");
const { sharedEventMemo } = load("app/lib/event-notes.ts");
const renderRanking = (detail) => renderToStaticMarkup(React.createElement(EventRanking, detail));

test("アカウントごとに本人の好み順で表示し、相手の順位や星・試飲順は使わない", () => {
  const wines = ["ラフィット", "ムートン", "オー・ブリオン", "ラトゥール", "マルゴー"]
    .map((name, index) => ({ name, id: String(index) }));
  const notes = (ranks, prefix) => ranks.map((rank, index) => ({
    eventWineId: wines[index].id, rating: 4, memo: prefix + "好み" + rank + "位 ／ 試飲①",
  }));
  const first = notes([4, 1, 2, 5, 3], "");
  const second = notes([3, 1, 4, 5, 2], "13℃\n");
  const ranking = (myNotes, otherNotes) => renderRanking({ wines, myNotes, otherNotes }).replace(/<[^>]+>/g, "");
  assert.equal(ranking(first, second), "私のランキング🥇1位ムートン🥈2位オー・ブリオン🥉3位マルゴー4位ラフィット5位ラトゥール");
  assert.equal(ranking(second, first), "私のランキング🥇1位ムートン🥈2位マルゴー🥉3位ラフィット4位オー・ブリオン5位ラトゥール");
  assert.equal(ranking([{ eventWineId: "0", memo: "試飲①。これが一番？", rating: 5 }], first), "");
  assert.equal(ranking([{ eventWineId: "2", memo: "好み３位" }], first), "私のランキング🥉3位オー・ブリオン");
});

test("相手のメモは順位だけを伏せ、試飲順や度数、感想はそのまま残す", () => {
  assert.equal(sharedEventMemo("13℃\n好み2位 ／ 試飲④\nスミレ"), "13℃\n試飲④\nスミレ");
  assert.equal(sharedEventMemo("好み １ 位 / 試飲① ／ 予想はマルゴー"), "試飲① ／ 予想はマルゴー");
  assert.equal(sharedEventMemo("好み1位\n香りが好み"), "香りが好み");
  assert.equal(sharedEventMemo("好み3位"), "");
});

test("同じ端末でアカウントを切り替えても本人のキャッシュと未送信順位だけを使う", () => {
  const note = (memo) => ({ eventWineId: "a", memo });
  const cached = (mine, other, id) => ({
    id: "event", groupPhotoUrl: photoUrl(id, "group"),
    myNotes: [{ ...note(mine), photos: [photoUrl(id, "front")] }], otherNotes: [note(other)],
  });
  const drafts = {
    "event-detail:one:event": cached("好み1位", "好み2位 ／ 試飲②", "one"),
    "event-detail:two:event": cached("好み2位", "好み1位 ／ 試飲②", "two"),
    "event-notes:two:event": [note("好み3位")],
    "event-detail:event": cached("好み4位", "好み1位", "legacy"),
  };
  const { readCachedDetail } = loader({
    "@/app/lib/offline-store": { loadDraft: (key) => ({ data: drafts[key] }) },
  })("app/hooks/useEvents.ts");
  for (const [id, memo] of [["one", "好み1位"], ["two", "好み3位"], ["one", "好み1位"]]) {
    const detail = readCachedDetail("event", id);
    assert.equal(detail.groupPhotoUrl, photoUrl(id, "group"));
    assert.equal(detail.myNotes[0].memo, memo);
    assert.deepEqual(detail.myNotes[0].photos, [photoUrl(id, "front")]);
    assert.equal(detail.otherNotes[0].memo, "試飲②");
  }
  assert.equal(readCachedDetail("event", "three"), null);
  assert.equal(readCachedDetail("event"), null);
});

test("ワイン会詳細APIでは自分の順位・写真だけを返し、相手の星と感想は見比べられる", async () => {
  const notes = [
    { event_wine_id: "a", user_id: "one", email: "one@example.com", memo: "好み1位 ／ 試飲②", rating: 4 },
    { event_wine_id: "a", user_id: "two", email: "two@example.com", memo: "13℃\n好み2位 ／ 試飲②\nバラ", rating: 3.5 },
  ];
  for (const n of notes) n.photos = [photoUrl(n.user_id, "front")];
  const mockSql = async (parts, ...values) => {
    const query = parts.join("?");
    if (query.includes("from tasting_event_notes")) {
      const mine = query.includes("n.user_id =");
      return notes.filter((n) => (n.user_id === values.at(-1)) === mine);
    }
    if (query.includes("select * from tasting_event_wines")) return [{ id: "a" }, { id: "b" }];
    if (query.includes("viewer.group_photo_url")) {
      assert.match(query, /viewer.event_id = e.id and viewer.user_id = \?/);
      return [{ id: "tasting", owner_user_id: "one", group_photo_url: values[0] === "one" ? photoUrl("one", "group") : null }];
    }
    return [{ id: "tasting", owner_user_id: "one" }];
  };
  const { GET } = loader({
    "@/app/lib/api-auth": { getRequestUser: (req) => req.user },
    "@/app/lib/db": { getSql: () => mockSql },
  })("app/api/events/[id]/route.ts");
  for (const [mine, other, expected] of [[0, 1, "13℃\n試飲②\nバラ"], [1, 0, "試飲②"]]) {
    const response = await GET({ user: { id: notes[mine].user_id } }, { params: Promise.resolve({ id: "tasting" }) });
    const { event, viewerId } = await response.json();
    assert.equal(viewerId, notes[mine].user_id);
    assert.equal(event.groupPhotoUrl, mine === 0 ? photoUrl("one", "group") : null);
    assert.deepEqual(event.myNotes[0].photos, notes[mine].photos);
    assert.equal("photos" in event.otherNotes[0], false);
    assert.equal(event.myNotes[0].memo, notes[mine].memo);
    assert.equal(event.otherNotes[0].memo, expected);
    assert.equal(event.otherNotes[0].rating, notes[other].rating);
  }
});

test("写真だけでも記録済み。写真更新と未送信の評価・メモの復元が互いに上書きしない", () => {
  const { applyEventPhotos, applyNoteToEventDetail } = load("app/lib/event-notes.ts");
  const empty = { myNotes: [], otherNotes: [] };
  const photos = [photoUrl("one", "front"), photoUrl("one", "back")];
  const first = applyEventPhotos(empty, "a", photos, "now");
  assert.ok(hasEventNoteContent(first.myNotes[0]));
  const edit = { ...normalizeEventNoteInput({ eventWineId: "a", memo: "好み1位", rating: 4, examTasting: redExam }), updatedAt: "later" };
  const edited = applyNoteToEventDetail(first, edit);
  assert.deepEqual(edited.myNotes[0], { ...edit, photos });
  const reordered = applyEventPhotos(edited, "a", [...photos].reverse(), "new");
  assert.deepEqual(reordered.myNotes[0], { ...edit, photos: [...photos].reverse(), updatedAt: "new" });
  const { queue } = upsertQueuedNote([], { ...edit, memo: "新しいメモ", photos: [] });
  assert.equal("photos" in queue[0], false);
  const [merged] = mergeEventNotesWithQueue(reordered.myNotes, queue);
  assert.deepEqual(merged.photos, [...photos].reverse());
  assert.equal(merged.memo, "新しいメモ");
  assert.equal(hasEventNoteContent(applyEventPhotos(first, "a", [], "later").myNotes[0]), false);
});

test("ワイン会の写真は自分のものだけを1枚幅で表示し、複数枚ならページを切り替えられる", () => {
  const draw = (count) => renderToStaticMarkup(React.createElement(EventWineCard, {
    wine: { id: "a", name: "赤", position: 1, region: "", grapeVariety: "", wineType: "red" },
    myNote: { photos: Array.from({ length: count }, (_, i) => photoUrl("one", i)) },
    otherNotes: [{ photos: [photoUrl("two", "other")], email: "two@example.com" }],
    onSavePhotos: async () => {}, onSave: () => {}, showOthers: true,
  }));
  assert.match(draw(0), /写真を追加（0\/5枚）/);
  const single = draw(1);
  assert.match(single, /写真1を拡大/);
  assert.doesNotMatch(single, /写真1を表示|写真を追加|差し替え|長押しで並べ替え/);
  const html = draw(5);
  assert.match(html, /snap-x snap-mandatory overflow-x-auto/);
  assert.equal((html.match(/snap-start snap-always/g) ?? []).length, 5);
  assert.equal((html.match(/を拡大/g) ?? []).length, 5);
  assert.equal((html.match(/写真[1-5]を表示/g) ?? []).length, 5);
  assert.equal((html.match(/aria-current="true"/g) ?? []).length, 1);
  assert.doesNotMatch(html, /写真を追加|差し替え|削除|長押しで並べ替え|photos\/two/);
});

test("記録とセラーの写真編集は従来どおり。5枚で追加ボタンを隠す", () => {
  const { PhotoUpload } = load("app/components/PhotoUpload.tsx");
  const draw = (count) => renderToStaticMarkup(React.createElement(PhotoUpload, {
    photos: Array.from({ length: count }, (_, i) => photoUrl("one", i)), onChange: () => {},
  }));
  assert.match(draw(4), /写真を追加（4\/5枚）/);
  const html = draw(5);
  assert.match(html, /差し替え/);
  assert.match(html, /削除/);
  assert.doesNotMatch(html, /写真を追加|snap-x/);
});

test("写真APIは他人のURL、アカウント不一致、重複、6枚以上を拒否し、競合時には削除しない", async () => {
  const cleaned = [];
  let writes = 0;
  let conflict = false;
  const sql = async (parts, ...values) => {
    writes++;
    assert.match(parts.join("?"), /tasting_event_members/);
    assert.match(parts.join("?"), /where tasting_event_notes.photos =/);
    return conflict ? [] : [{ photos: JSON.parse(values[1]), updated_at: "now" }];
  };
  const { PUT } = loader({
    "@/app/lib/api-auth": { getRequestUser: () => ({ id: "one" }) },
    "@/app/lib/db": { getSql: () => sql },
    "@/app/lib/photo-cleanup": { deletePhotosIfUnreferenced: async (_, urls) => cleaned.push(...urls) },
  })("app/api/events/[id]/photos/route.ts");
  const put = (photos, previous = [], viewerId = "one") => PUT(
    { json: async () => ({ eventWineId: "a", photos, previous, viewerId }) },
    { params: Promise.resolve({ id: "tasting" }) }
  );
  const five = Array.from({ length: 5 }, (_, i) => photoUrl("one", i));
  assert.equal((await put([], [], "two")).status, 403);
  for (const bad of [[photoUrl("two", "a")], ["https://example.com/x.jpg"], [five[1], five[1]], [...five, photoUrl("one", 5)]]) {
    assert.equal((await put(bad)).status, 400);
  }
  assert.equal(writes, 0);
  assert.deepEqual((await (await put(five)).json()).photos, five);
  assert.equal((await put(five.slice(1), five)).status, 200);
  assert.deepEqual(cleaned, [five[0]]);
  conflict = true;
  assert.equal((await put([], five)).status, 409);
  assert.deepEqual(cleaned, [five[0]]);
});

test("集合写真は文字のない横長の写真として表示し、全体表示と編集操作は拡大画面にまとめる", () => {
  const { EventGroupPhoto } = load("app/components/EventGroupPhoto.tsx");
  const render = (url, editable = true) => renderToStaticMarkup(
    React.createElement(EventGroupPhoto, { url, onSave: editable ? async () => {} : undefined })
  );
  const empty = render(null);
  assert.match(empty, /aria-label="ワインの集合写真を追加"/);
  assert.equal(empty.replace(/<[^>]+>/g, "").trim(), "");
  assert.doesNotMatch(empty, /multiple|差し替え|削除/);
  const photo = photoUrl("one", "group");
  const saved = render(photo);
  const [banner, preview] = saved.split("<dialog");
  assert.ok(banner.includes(photo));
  assert.match(banner, /集合写真を拡大/);
  assert.match(banner, /object-cover/);
  assert.equal(banner.replace(/<[^>]+>/g, "").trim(), "");
  assert.ok(preview.includes(photo));
  assert.match(preview, /object-contain/);
  assert.match(preview, /差し替え/);
  assert.match(preview, /削除/);
  assert.doesNotMatch(saved, /集合写真を追加|multiple/);
  assert.doesNotMatch(render(photo, false), /type="file"|差し替え|削除/);
});

test("集合写真の変更は本人の参加行だけ。競合やアカウント切替では以前の画像を削除しない", async () => {
  const stored = new Map([["one", null], ["two", null]]);
  const deleted = [];
  const sql = async (parts, next, eventId, userId, previous) => {
    const query = parts.join("?");
    assert.match(query, /update tasting_event_members/);
    assert.match(query, /event_id = \? and user_id = \?/);
    assert.match(query, /group_photo_url is not distinct from/);
    if (eventId !== "event" || stored.get(userId) !== previous) return [];
    stored.set(userId, next);
    return [{ group_photo_url: next }];
  };
  const { PATCH } = loader({
    "@/app/lib/api-auth": { getRequestUser: (req) => req.user, unauthorized: () => new Response(null, { status: 401 }) },
    "@/app/lib/db": { getSql: () => sql },
    "@/app/lib/photo-cleanup": { deletePhotosIfUnreferenced: async (_, urls) => deleted.push(...urls) },
  })("app/api/events/[id]/photos/route.ts");
  const save = (userId, previous, groupPhotoUrl, viewerId = userId) => PATCH(
    { user: userId ? { id: userId } : null, json: async () => ({ previous, groupPhotoUrl, viewerId }) },
    { params: Promise.resolve({ id: "event" }) }
  );
  const first = photoUrl("one", "first");
  const second = photoUrl("one", "second");
  const other = photoUrl("two", "other");
  assert.equal((await save(null, null, first)).status, 401);
  assert.equal((await save("one", null, other)).status, 400);
  assert.equal((await save("one", null, [first, second])).status, 400);
  assert.equal((await save("one", null, first, "two")).status, 403);
  assert.equal((await save("one", null, first)).status, 200);
  assert.equal(stored.get("two"), null);
  assert.equal((await save("two", null, other)).status, 200);
  assert.equal((await save("one", null, second)).status, 409);
  assert.deepEqual(deleted, []);
  assert.equal((await save("one", first, second)).status, 200);
  assert.equal((await save("one", first, null)).status, 409);
  assert.equal(stored.get("one"), second);
  assert.equal((await save("one", second, null)).status, 200);
  assert.equal(stored.get("one"), null);
  assert.equal(stored.get("two"), other);
  assert.deepEqual(deleted, [first, second]);
});
