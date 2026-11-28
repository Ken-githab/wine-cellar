# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev      # 開発サーバー起動 (http://localhost:3000)
npm run build    # プロダクションビルド
npm run lint     # ESLint チェック
```

## Architecture

Next.js 16 App Router + Tailwind CSS v4 のシングルページアプリ。データは Neon Postgres（`DATABASE_URL`）に保存し、写真は Vercel Blob（ストア: wine-cellar-photos）にアップロードして DB には URL だけを持つ。localStorage はオフライン用キャッシュ。

注意: `DATABASE_URL` / `AUTH_SECRET` / `ALLOWED_LOGIN_EMAILS` は Vercel 上で Sensitive 設定のため読み戻し不可。`vercel env pull` は `.env.local` を上書きしてこれらを空にするので実行しないこと（ローカルの `.env.local` が唯一のコピー）。

### ディレクトリ構成

```
app/
  types/wine.ts       # Wine, TastingNote, WineFormData の型定義
  hooks/useWines.ts   # localStorage CRUD ロジック（addWine / updateWine / deleteWine）
  components/
    WineForm.tsx      # ワイン追加・編集フォーム
    WineCard.tsx      # ワイン一覧カード
    StarRating.tsx    # 星評価 UI（readonly / interactive 両対応）
    Modal.tsx         # モーダルラッパー（ESC キー・背景クリックで閉じる）
  page.tsx            # メインページ（状態管理・検索・ソート）
  layout.tsx          # HTML ルート・メタデータ
```

### データフロー

- `useWines` フックが `wines` 配列と CRUD 関数を公開
- `page.tsx` が唯一のステート保持コンポーネント（追加・編集モーダルの開閉、検索・ソート状態）
- フォームはモーダル内に表示し、送信後にモーダルを閉じる

### 主な型

```ts
interface Wine {
  id: string;
  name: string;
  producer: string;
  vintage: number | "";
  region: string;
  grapeVariety: string;
  useCoravin: boolean;
  tastingNote: { rating: number; memo: string; date: string };
  createdAt: string;
  updatedAt: string;
}
```

### セッション

- `app/lib/session.ts` の自前HMACトークン（`wine_session` Cookie、httpOnly）
- 有効期限は**1年**（`MAX_AGE_SECONDS`）。2026-11-28に30日から変更
- `middleware.ts` がアクセスのたびにトークンを発行し直すので、**使い続けているかぎり期限は切れない**（ローリングセッション）
  - トークンに `exp` を埋めているため、Cookieの期限だけでなくトークン自体を作り直す必要がある
  - `createHmac` を使うので `runtime: "nodejs"`
  - `/api/auth/*` は matcher から除外。除外しないと logout のCookie削除を打ち消してしまう
