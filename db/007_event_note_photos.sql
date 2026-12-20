-- 写真は共有の銘柄情報とは別に、ワインと参加者の組ごとに保存する。
ALTER TABLE tasting_event_notes
  ADD COLUMN IF NOT EXISTS photos jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(photos) = 'array' AND jsonb_array_length(photos) <= 5);
