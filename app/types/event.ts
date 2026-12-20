import type { ExamTasting } from "@/app/lib/exam-tasting";
import type { ExamReviews } from "@/app/lib/exam-review";

export interface EventWineGuide {
  headline?: string; // 一言での位置づけ
  body?: string; // 解説
  exam?: string[]; // 試験ポイント
  pairNote?: string; // 比較軸(隣のワインとの対比)
}

export interface EventWine {
  id: string;
  position: number;
  name: string;
  producer: string;
  vintage: string;
  country: string;
  region: string;
  grapeVariety: string;
  wineType: string;
  price: string;
  url: string;
  photoUrl: string;
  guide: EventWineGuide;
}

/** 保存対象の評価ペイロード */
export interface EventNoteInput {
  eventWineId: string;
  rating: number | null;
  detailed: Record<string, number>;
  memo: string;
  examTasting?: ExamTasting;
  examReviews?: ExamReviews;
}

/** その場の評価。参加者ごとに独立して保存される */
export interface EventNote extends EventNoteInput {
  // 写真は評価と別に保存する。未送信の評価に古い写真を含めない。
  photos?: string[];
  updatedAt: string;
}

/** 他の参加者の評価(見比べ用。読み取り専用) */
export interface EventNoteByMember extends EventNoteInput {
  email: string;
}

export interface TastingEvent {
  id: string;
  title: string;
  eventDate: string;
  venue: string;
  note: string;
  isOwner: boolean;
  memberEmails: string[];
  wineCount: number;
}

export interface EventDetail extends TastingEvent {
  groupPhotoUrl: string | null;
  wines: EventWine[];
  myNotes: EventNote[];
  otherNotes: EventNoteByMember[];
}

export const EVENT_AXES = [
  { key: "sweetness", label: "甘み" },
  { key: "acidity", label: "酸味" },
  { key: "tannin", label: "タンニン" },
  { key: "alcohol", label: "アルコール" },
  { key: "body", label: "ボディ" },
  { key: "flavor", label: "風味" },
  { key: "finish", label: "後味" },
] as const;

/** 全ワイン会を横断した検索結果の1件(自分の評価つき) */
export interface EventWineHit extends EventWine {
  photos?: string[];
  eventId: string;
  eventTitle: string;
  eventDate: string;
  venue: string;
  rating: number | null;
  detailed: Record<string, number>;
  memo: string;
  examTasting?: ExamTasting;
  examReviews?: ExamReviews;
}
