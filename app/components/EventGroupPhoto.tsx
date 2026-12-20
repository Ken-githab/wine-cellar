"use client";

import { useRef, useState } from "react";
import { uploadPhoto } from "./PhotoUpload";

interface Props {
  url: string | null;
  onSave?: (previous: string | null, next: string | null) => Promise<void>;
}

export function EventGroupPhoto({ url, onSave }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (file: File | null) => {
    if (!onSave || busy) return;
    if (!file && !window.confirm("このワイン会の集合写真を削除しますか？")) return;
    setBusy(true);
    setError("");
    try {
      const next = file ? await uploadPhoto(file) : null;
      await onSave(url, next);
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError)
        ? err.message : "集合写真を保存できませんでした。通信状況を確認してください。");
    } finally {
      setBusy(false);
    }
  };

  if (!url && !onSave) return null;
  return (
    <section aria-label="ワインの集合写真" aria-busy={busy}>
      {onSave && (
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void save(file);
          }}
        />
      )}
      {url ? (
        <div className="overflow-hidden rounded-2xl border-2 border-[#E8E2F4] bg-white">
          <button
            type="button"
            aria-label="ワインの集合写真を拡大"
            onClick={() => preview.current?.showModal()}
            className="block w-full cursor-zoom-in bg-[#FAF8FC] focus-visible:outline-offset-[-3px]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="ワインの集合写真" className="mx-auto max-h-[42svh] w-full object-contain" />
          </button>
          {onSave && (
            <div className="flex items-center px-3 text-xs font-semibold">
              <span className="mr-auto text-[#4B2E83]">ワインの集合写真</span>
              <button type="button" disabled={busy} onClick={() => input.current?.click()}
                className="min-h-11 px-2 text-[#634B99] disabled:opacity-50">差し替え</button>
              <button type="button" disabled={busy} onClick={() => void save(null)}
                className="min-h-11 min-w-11 text-[#8E2A44] disabled:opacity-50">削除</button>
            </div>
          )}
          <dialog ref={preview} aria-label="ワインの集合写真" className="m-auto max-w-[96vw] rounded-2xl bg-black backdrop:bg-black/80">
            <button type="button" aria-label="閉じる" onClick={() => preview.current?.close()} className="block cursor-zoom-out">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="ワインの集合写真" className="max-h-[90svh] max-w-[96vw] object-contain" />
              <span aria-hidden="true" className="absolute right-2 top-2 grid size-11 place-items-center rounded-full bg-black/60 text-2xl text-white">×</span>
            </button>
          </dialog>
        </div>
      ) : (
        <button type="button" disabled={busy} onClick={() => input.current?.click()}
          className="min-h-11 w-full rounded-2xl border-2 border-dashed border-[#C9B6EC] bg-white px-3 py-3 text-sm font-semibold text-[#634B99] disabled:opacity-50">
          <span aria-hidden="true">📷　</span>ワインの集合写真を追加
        </button>
      )}
      {busy && <p role="status" className="mt-1 text-xs text-[#634B99]">集合写真を保存中…</p>}
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
    </section>
  );
}
