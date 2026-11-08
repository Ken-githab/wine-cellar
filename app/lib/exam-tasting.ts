// 原紙の番号を保持。追加は末尾のみとし、既存番号の変更時は新しいversionを作る。
export type ExamSheet = "white" | "red";
export type ExamAnswers = Record<string, number[]>;
export interface ExamTasting {
  version: 1;
  activeSheet: ExamSheet;
  sheets: Record<ExamSheet, ExamAnswers>;
}
export interface ExamField {
  id: string;
  label: string;
  multiple: boolean;
  options: string[];
  hint?: string;
}
export interface ExamSection { label: string; fields: ExamField[] }
const field = (id: string, label: string, choices: string, multiple = false, hint?: string): ExamField =>
  ({ id, label, options: choices.split("|"), multiple, hint });
const attack = field("attack", "アタック", "軽い|やや軽い|やや強い|強い|インパクトのある");
const sweetness = field("sweetness", "甘み", "ドライ|ソフトな|まろやかな|豊かな|残糖がある", false, "アルコールのボリューム感も含む");
const alcohol = field("alcohol", "アルコール", "10.9%以下|11.0-11.9%|12.0-12.9%|13.0-13.9%|14.0%以上");
const finish = field("finish", "余韻", "短い|やや短い|やや長い|長い");
const glass = field("glass", "グラス", "小ぶり|中庸|大ぶり|バルーン型|チューリップ型");
const country = field("country", "生産地", "アメリカ|アルゼンチン|イタリア|オーストラリア|スペイン|チリ|ドイツ|日本|ニュージーランド|フランス");

export const EXAM_SHEETS: Record<ExamSheet, ExamSection[]> = {
  white: [
    { label: "外観", fields: [
      field("clarity", "清澄度", "澄んだ|やや濁った|濁った"),
      field("brightness", "輝き", "輝きのある|ややくすんだ|モヤがかかった"),
      field("color", "色調", "シルバーがかった|グリーンがかった|レモンイエロー|イエロー|黄金色がかった|黄金色|トパーズ|オレンジ（グリ）を帯びた|アンバー", true),
      field("intensity", "濃淡", "無色に近い|淡い|やや濃い|濃い|非常に濃い"),
      field("viscosity", "粘性", "さらっとした|適度な|やや強い|ねっとりした"),
      field("appearance", "外観の印象", "若々しい|軽快な|成熟度が高い|濃縮感がある|やや発展した|熟成のニュアンスが見える|熟成した|酸化が進んだ|気泡が見える|発泡性", true),
    ] },
    { label: "香り", fields: [
      field("nose", "第一印象", "閉じている|控えめ|開いている|フレッシュな|ミネラリー|豊かな|熟度の高い|華やかな|濃縮感がある|セイボリーな|複雑な|力強い", true),
      field("fruit", "特徴：果実・花・植物", "柑橘類|青リンゴ|リンゴ|洋梨|花梨|白桃|アプリコット|パイナップル|マスカット|パッションフルーツ|バナナ|マンゴー|ライチ|スイカズラ|アカシア|白バラ|キンモクセイ|柑橘類の花|菩提樹|ミント|アニス|ヴェルヴェーヌ|ハーブ|タイム|ヘーゼル・ナッツ|フレッシュ・アーモンド", true),
      field("spice", "特徴：香辛料・芳香・化学物質", "石灰|火打石|貝殻|鉱物|海の香り|パン・ドゥ・ミ|トースト|ジンジャーブレッド|煙・燻製|ヴァニラ|シナモン|白胡椒|コリアンダーシード|丁子|香木|蜂蜜|花の蜜|乳製品|硫黄|麝香|ペトロール（ケロセン）|ワックス|蜜蝋|フェノール", true),
      field("aroma", "香りの印象", "若々しい|嫌気的な|熟成感が現れている|酸化熟成の段階にある|成熟度が高い|第１アロマが強い|第２アロマが強い|ニュートラル|木樽からのニュアンス", true),
    ] },
    { label: "味わい", fields: [attack, sweetness,
      field("acidity", "酸味", "爽やかな|軽やかな|直線的|堅固な|なめらかな|はつらつとした|力強い"),
      field("bitterness", "苦味", "控えめ|穏やかな|コク（深み）を与える|旨味をともなった|強い（突出した）"),
      field("balance", "バランス", "スリムな|スムーズな|コンパクトな|ドライな|まろやかな|ねっとりした|ジューシーな|豊潤な|厚みのある|抑制された", true),
      alcohol, finish,
    ] },
    { label: "評価・サービス・推測", fields: [
      field("evaluation", "評価", "シンプル、フレッシュ感を楽しむ|成熟度が高く、豊かな|濃縮し、力強い|エレガントで、ミネラリー|滑らかで、バランスが良い|ポテンシャルの高い", true),
      field("temperature", "適正温度", "8度未満|8-10度|11-14度|15-18度|19度以上"), glass,
      field("vintage", "収穫年", "2020|2021|2022|2023|2024"), country,
      field("grape", "主なブドウ品種", "アリゴテ|ゲヴュルツトラミネール|甲州|シャルドネ|グリューナー・ヴェルトリーナー|ソーヴィニヨン・ブラン|ピノ・グリ/ピノ・グリージョ|トロンテス|ミュスカデ|リースリング"),
    ] },
  ],
  red: [
    { label: "外観", fields: [
      field("clarity", "清澄度", "澄んだ|深みのある|やや濁った|濁った"),
      field("brightness", "輝き", "輝きのある|艶のある|モヤがかかった"),
      field("color", "色調", "紫がかった|オレンジがかった|黒みを帯びた|縁が明るい|ガーネット|ルビー|ダークチェリーレッド|ラズベリーレッド|トパーズ|マホガニー|レンガ", true),
      field("intensity", "濃淡", "淡い|明るい|やや明るい|やや濃い|濃い|非常に濃い"),
      field("viscosity", "粘性", "さらっとした|やや軽い|やや強い|強い"),
      field("appearance", "外観の印象", "若々しい|若い状態を抜けた|軽快な|成熟度が高い|濃縮感が強い|やや熟成した|熟成した|酸化熟成のニュアンス|酸化が進んだ", true),
    ] },
    { label: "香り", fields: [
      field("nose", "第一印象", "閉じている|控えめ|開いている|ミネラリー|強い|華やかな|濃縮感がある|深みのある|複雑な", true),
      field("fruit", "特徴：果実・花・植物", "イチゴ|ラズベリー|ブルーベリー|カシス|ブラックベリー|ブラックチェリー|干しプラム|乾燥イチジク|バラ|スミレ|牡丹|ゼラニウム|ピーマン|メントール|シダ|ローリエ|杉|針葉樹|ドライハーブ|タバコ|紅茶|キノコ|ユーカリ|スーボワ|トリュフ|土|トマト|黒オリーヴ", true),
      field("spice", "特徴：香辛料・芳香・化学物質", "黒胡椒|丁子|シナモン|ナツメグ|甘草|ヴァニラ|トースト|生肉|乾いた肉|なめし皮|動物的なニュアンス|鉄分|グリエ|煙・燻製|樹脂|コーヒー|チョコレート|ヨード|ランシオ", true),
      field("aroma", "香りの印象", "若々しい|嫌気的な|熟成感が現れている|酸化熟成の段階にある|酸化した|第１アロマが強い|第２アロマが強い|ニュートラル|木樽からのニュアンス", true),
    ] },
    { label: "味わい", fields: [attack, sweetness,
      field("acidity", "酸味", "爽やかな|軽やかな|直線的|堅固な|なめらかな|生き生きとした|しなやかな|強い"),
      field("tannin", "タンニン分", "収斂性のある|力強い|緻密|サラサラとした|ヴィロードのような|シルキーな|溶け込んだ"),
      field("balance", "バランス", "スマートな|骨格のしっかりした|堅固な|痩せた、渇いた|豊満な|ジューシーな|力強い|流れるような|ふくよかな", true),
      alcohol, finish,
    ] },
    { label: "評価・サービス・推測", fields: [
      field("evaluation", "評価", "シンプル、フレッシュ感を楽しむ|成熟度が高く、豊かな|濃縮し、力強い|エレガントで、余韻の長い|複雑性があり、引き締まった", true),
      field("temperature", "適正温度", "10度未満|10-13度|14-16度|17-20度|21度以上"), glass,
      field("vintage", "収穫年", "2019|2020|2021|2022|2023"), country,
      field("grape", "主なブドウ品種", "カベルネ・ソーヴィニヨン|グルナッシュ|サンジョヴェーゼ|シラー/シラーズ|テンプラニーリョ|ネッビオーロ|ピノ・ノワール|マスカット・ベーリーA|カルメネール|メルロ|ジンファンデル|マルベック|ガメイ", false, "13. ガメイは練習用の追加項目です（原紙にはありません）。"),
    ] },
  ],
};

export function emptyExamTasting(activeSheet: ExamSheet): ExamTasting {
  return { version: 1, activeSheet, sheets: { white: {}, red: {} } };
}
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function normalizeExamTasting(value: unknown): ExamTasting | undefined {
  if (!isObject(value) || value.version !== 1 || (value.activeSheet !== "white" && value.activeSheet !== "red")) return undefined;
  const result = emptyExamTasting(value.activeSheet);
  if (!isObject(value.sheets)) return result;
  for (const sheet of ["white", "red"] as const) {
    const source = value.sheets[sheet];
    if (!isObject(source)) continue;
    for (const item of EXAM_SHEETS[sheet].flatMap((section) => section.fields)) {
      const selected = source[item.id];
      if (!Array.isArray(selected)) continue;
      const valid = [...new Set(selected.filter((n): n is number =>
        typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= item.options.length))].sort((a, b) => a - b);
      if (valid.length) result.sheets[sheet][item.id] = item.multiple ? valid : valid.slice(0, 1);
    }
  }
  return result;
}

export function toggleExamAnswer(value: ExamTasting, sheet: ExamSheet, fieldId: string, number: number): ExamTasting {
  const item = EXAM_SHEETS[sheet].flatMap((section) => section.fields).find((f) => f.id === fieldId);
  if (!item || !Number.isInteger(number) || number < 1 || number > item.options.length) return value;
  const selected = value.sheets[sheet][fieldId] ?? [];
  const next = selected.includes(number) ? selected.filter((n) => n !== number)
    : item.multiple ? [...selected, number].sort((a, b) => a - b) : [number];
  const answers = { ...value.sheets[sheet] };
  if (next.length) answers[fieldId] = next;
  else delete answers[fieldId];
  return { ...value, activeSheet: sheet, sheets: { ...value.sheets, [sheet]: answers } };
}

export function hasExamAnswers(value: ExamTasting | undefined): boolean {
  return !!value && Object.values(value.sheets).some((answers) => Object.values(answers).some((choices) => choices.length > 0));
}
