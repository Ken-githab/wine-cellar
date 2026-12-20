-- ワイン会の集合写真は参加者ごとに1枚。各ワインの写真や評価には含めない。
ALTER TABLE tasting_event_members
  ADD COLUMN IF NOT EXISTS group_photo_url text;
