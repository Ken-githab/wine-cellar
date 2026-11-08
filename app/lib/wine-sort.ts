import type { Wine } from "@/app/types/wine";

// フォームの日付はYYYY-MM-DD。未入力・不正な取り込み値は最後に並べる。
function tastingDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
}

export function compareTastingDateDesc(a: Wine, b: Wine): number {
  return tastingDate(b.tastingNote?.date).localeCompare(tastingDate(a.tastingNote?.date))
    || b.createdAt.localeCompare(a.createdAt);
}
