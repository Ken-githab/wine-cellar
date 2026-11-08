-- テイスティング記録にアルコール度数(%)を追加する。既存の記録は未入力(null)のまま。
-- 新しい保存処理をデプロイする前に適用する。
alter table wines
  add column if not exists alcohol numeric(4,1)
    constraint wines_alcohol_check check (alcohol is null or (alcohol >= 0 and alcohol <= 100));
