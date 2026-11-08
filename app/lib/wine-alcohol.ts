// フォームから届いたアルコール度数(%)を DB 用の数値に揃える。
// "13.5" / "13,5" / "13.5%" を受け付け、空・不正値・範囲外(0〜100)は null。
export function parseAlcohol(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 && value <= 100 ? Math.round(value * 10) / 10 : null;
  if (typeof value !== "string") return null;
  const s = value.trim().replace(/[%％]$/, "").replace(",", ".").trim();
  if (!s || !/^\d+(\.\d+)?$/.test(s)) return null;
  return parseAlcohol(Number(s));
}
