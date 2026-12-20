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
    preview.current?.close();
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
        <div className="-mx-4 min-[512px]:mx-0">
          <button
            type="button"
            aria-label="ワインの集合写真を拡大"
            aria-haspopup="dialog"
            onClick={() => preview.current?.showModal()}
            className="@container block w-full cursor-zoom-in overflow-hidden bg-[#201C19] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white min-[512px]:rounded-2xl"
          >
            {/* 縦写真はボトルが並ぶ下寄りを約7:5で切り出し、横写真は2:1まで元の比率を保つ。 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="ワインの集合写真" fetchPriority="high"
              className="block w-full min-h-[50cqw] max-h-[71.43cqw] object-cover object-[center_72%]" />
          </button>
          <dialog ref={preview} aria-label="ワインの集合写真" className="m-auto max-w-[96vw] rounded-2xl bg-[#181614] text-white backdrop:bg-black/85">
            <button type="button" aria-label="閉じる" onClick={() => preview.current?.close()}
              className="relative block w-full cursor-zoom-out focus-visible:-outline-offset-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="ワインの集合写真" className="mx-auto max-h-[calc(90svh-3rem)] max-w-[96vw] object-contain" />
              <span aria-hidden="true" className="absolute right-2 top-2 grid size-11 place-items-center rounded-full bg-black/60 text-2xl text-white">×</span>
            </button>
            {onSave && (
              <div className="grid grid-cols-2 divide-x divide-white/15 border-t border-white/15 text-sm font-medium">
                <button type="button" disabled={busy} onClick={() => {
                  preview.current?.close();
                  input.current?.click();
                }} className="min-h-12 disabled:opacity-50">差し替え</button>
                <button type="button" disabled={busy} onClick={() => void save(null)}
                  className="min-h-12 text-rose-200 disabled:opacity-50">削除</button>
              </div>
            )}
          </dialog>
        </div>
      ) : (
        <button type="button" disabled={busy} onClick={() => input.current?.click()}
          aria-label="ワインの集合写真を追加"
          className="grid min-h-12 w-full place-items-center rounded-2xl border border-dashed border-[#C9B6EC] bg-white text-[#634B99] disabled:opacity-50">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 6h-1l-1.5-2h-5L6 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2v-7M20 3v6m-3-3h6" />
            <circle cx="11.5" cy="13" r="3.5" />
          </svg>
        </button>
      )}
      {busy && <p role="status" className="mt-1 text-xs text-[#634B99]">集合写真を保存中…</p>}
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
    </section>
  );
}
