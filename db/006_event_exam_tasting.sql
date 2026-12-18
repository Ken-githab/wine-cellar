-- ワイン会の評価(tasting_event_notes)にも試験対策テイスティング(外観・香り・味わい等)と参考解答を保存できるようにする。
-- 既存の記録は null のまま安全に保持される。
ALTER TABLE tasting_event_notes
  ADD COLUMN IF NOT EXISTS exam_tasting jsonb,
  ADD COLUMN IF NOT EXISTS exam_reviews jsonb;
