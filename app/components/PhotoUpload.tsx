"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "./Modal";

const MAX_PHOTOS = 5;
const MAX_DIMENSION = 1200;
const JPEG_QUALITY = 0.75;
const LONG_PRESS_MS = 500;
const DRAG_THRESHOLD = 8; // px — この距離を超えたら長押しキャンセル

async function compressImage(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("画像の変換に失敗しました"))),
        "image/jpeg",
        JPEG_QUALITY
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("画像を読み込めませんでした"));
    };
    img.src = url;
  });
}

export async function uploadPhoto(file: File): Promise<string> {
  const compressed = await compressImage(file);
  const response = await fetch("/api/photos", {
    method: "POST",
    headers: { "content-type": "image/jpeg" },
    body: compressed,
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || typeof json.url !== "string" || !json.url) {
    throw new Error(json.error ?? "写真のアップロードに失敗しました");
  }
  return json.url;
}

interface PhotoUploadProps {
  photos: string[];
  onChange: (photos: string[]) => void | Promise<void>;
  readOnly?: boolean;
  previewTitle?: string;
}

// ワイン会では横スクロールと縦のページ移動をブラウザに任せ、長押し操作は編集画面に限定する。
function PhotoCarousel({ photos, onPreview }: { photos: string[]; onPreview: (index: number) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const active = Math.min(current, photos.length - 1);

  return (
    <>
      <div
        ref={track}
        className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={({ currentTarget }) => {
          const { scrollLeft, clientWidth } = currentTarget;
          if (!clientWidth) return;
          // 指を動かしている途中に枠の高さが変わらないよう、ページの端で切り替える。
          const page = Math.round(scrollLeft / clientWidth);
          if (Math.abs(scrollLeft - page * clientWidth) <= 3) setCurrent(Math.max(0, page));
        }}
      >
        {/* 並べ替え後も同じページを表示し、先頭への移動をすぐ反映するため位置をキーにする。 */}
        {photos.map((src, i) => (
          <button
            key={i}
            type="button"
            aria-label={`写真${i + 1}を拡大（全${photos.length}枚）`}
            className="relative w-full min-w-0 shrink-0 snap-start snap-always cursor-zoom-in select-none focus-visible:-outline-offset-4"
            onClick={() => onPreview(i)}
          >
            {/* 表示中の写真だけで高さを決め、隣の縦写真による上下の余白を防ぐ。 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" loading="lazy" draggable={false}
              className={i === active
                ? "w-full aspect-[auto_3/4] max-h-[62svh] object-contain"
                : "absolute inset-0 size-full object-contain"} />
          </button>
        ))}
      </div>
      {photos.length > 1 && (
        <div className="flex justify-center">
          {photos.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`写真${i + 1}を表示`}
              aria-current={i === active}
              className="grid size-11 place-items-center rounded-full text-(--c-light) aria-[current=true]:text-(--c-main)"
              onClick={() => {
                const el = track.current;
                if (el) el.scrollTo({ left: el.clientWidth * i });
              }}
            >
              <span className="size-2 rounded-full bg-current" />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function PhotoUpload({ photos, onChange, readOnly = false, previewTitle }: PhotoUploadProps) {
  const addInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceIndexRef = useRef<number>(-1);

  const [uploadingCount, setUploadingCount] = useState(0);
  const [replacingIndex, setReplacingIndex] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = uploadingCount > 0 || replacingIndex !== null || saving;

  const changePhotos = async (next: string[]) => {
    setUploadError(null);
    try {
      const result = onChange(next);
      if (result) {
        setSaving(true);
        await result;
      }
      if (!next.length) setPreview(null);
    } catch (err) {
      setUploadError(err instanceof Error && !(err instanceof TypeError)
        ? err.message : "写真を保存できませんでした。通信状況を確認してください。");
    } finally {
      setSaving(false);
    }
  };

  // Drag state
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; w: number; h: number; src: string } | null>(null);

  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cellRefs = useRef<(HTMLDivElement | null)[]>([]);
  const dragActiveRef = useRef(false);
  const capturedPointerId = useRef<number | null>(null);
  const captureElementRef = useRef<HTMLDivElement | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

  // ---- Add photos ----
  const handleFiles = async (files: FileList | null) => {
    if (!files || busy || readOnly) return;
    const remaining = MAX_PHOTOS - photos.length;
    const toProcess = Array.from(files).slice(0, remaining);
    if (toProcess.length === 0) return;
    setUploadError(null);
    setUploadingCount(toProcess.length);
    try {
      const urls = await Promise.all(toProcess.map(uploadPhoto));
      await changePhotos([...photos, ...urls]);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "写真のアップロードに失敗しました");
    } finally {
      setUploadingCount(0);
    }
  };

  // ---- Replace photo ----
  const handleReplace = async (files: FileList | null) => {
    if (!files || files.length === 0 || busy || readOnly) return;
    const idx = replaceIndexRef.current;
    if (idx < 0) return;
    setUploadError(null);
    setReplacingIndex(idx);
    try {
      const url = await uploadPhoto(files[0]);
      const updated = [...photos];
      updated[idx] = url;
      await changePhotos(updated);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "写真のアップロードに失敗しました");
    } finally {
      setReplacingIndex(null);
    }
  };

  const startReplace = (idx: number) => {
    replaceIndexRef.current = idx;
    replaceInputRef.current!.value = "";
    replaceInputRef.current!.click();
  };

  // ---- Remove photo ----
  const remove = (idx: number) => {
    void changePhotos(photos.filter((_, i) => i !== idx));
  };

  // ---- Drag helpers ----
  const getDropIndexFromPoint = (x: number, y: number): number | null => {
    for (let i = 0; i < cellRefs.current.length; i++) {
      const el = cellRefs.current[i];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return i;
    }
    return null;
  };

  const cancelLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const endDrag = () => {
    dragActiveRef.current = false;
    capturedPointerId.current = null;
    captureElementRef.current = null;
    pointerStartRef.current = null;
    setDragIndex(null);
    setDropIndex(null);
    setGhost(null);
  };

  const handlePointerDown = (idx: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (dragActiveRef.current || busy || readOnly) return;
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const pointerId = e.pointerId;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };

    longPressTimer.current = setTimeout(() => {
      navigator.vibrate?.(50);
      dragActiveRef.current = true;
      capturedPointerId.current = pointerId;
      captureElementRef.current = el;
      el.setPointerCapture(pointerId);
      setDragIndex(idx);
      setDropIndex(idx);
      setGhost({
        x: e.clientX - rect.width / 2,
        y: e.clientY - rect.height / 2,
        w: rect.width,
        h: rect.height,
        src: photos[idx],
      });
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragActiveRef.current) {
      // 長押し待機中 — 一定距離動いたらキャンセル
      if (pointerStartRef.current) {
        const dx = e.clientX - pointerStartRef.current.x;
        const dy = e.clientY - pointerStartRef.current.y;
        if (Math.sqrt(dx * dx + dy * dy) > DRAG_THRESHOLD) {
          cancelLongPress();
        }
      }
      return;
    }
    if (e.pointerId !== capturedPointerId.current) return;
    e.preventDefault();

    setGhost((prev) =>
      prev ? { ...prev, x: e.clientX - prev.w / 2, y: e.clientY - prev.h / 2 } : prev
    );

    const hit = getDropIndexFromPoint(e.clientX, e.clientY);
    if (hit !== null) setDropIndex(hit);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    cancelLongPress();
    if (!dragActiveRef.current || e.pointerId !== capturedPointerId.current) return;

    if (dragIndex !== null && dropIndex !== null && dragIndex !== dropIndex) {
      const updated = [...photos];
      const [moved] = updated.splice(dragIndex, 1);
      updated.splice(dropIndex, 0, moved);
      void changePhotos(updated);
    }
    endDrag();
  };

  const handlePointerCancel = () => {
    cancelLongPress();
    endDrag();
  };

  const editor = (
    <div>
      <div className={`grid gap-2 ${previewTitle ? "grid-cols-3 min-[400px]:grid-cols-5" : "grid-cols-5"}`} aria-busy={busy}>
        {photos.map((src, i) => {
          const isSource = dragIndex === i;
          const isTarget = dropIndex === i && dragIndex !== null && dragIndex !== i;
          return (
            <div
              key={i}
              ref={(el) => { cellRefs.current[i] = el; }}
              className={[
                "relative aspect-square rounded-lg overflow-hidden border touch-none select-none",
                isSource ? "opacity-30 border-rose-400" : "border-gray-200",
                isTarget ? "ring-2 ring-rose-500 ring-offset-1" : "",
              ].join(" ")}
              onPointerDown={(e) => handlePointerDown(i, e)}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              onContextMenu={(e) => e.preventDefault()}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={`写真${i + 1}`} className="w-full h-full object-cover pointer-events-none" loading="lazy" />
              {previewTitle && (
                <button type="button" aria-label={`写真${i + 1}を拡大`}
                  className="absolute inset-0 w-full h-full focus-visible:ring-2 focus-visible:ring-inset"
                  onClick={() => setPreview(i)} />
              )}

              {/* 差し替え中スピナー */}
              {replacingIndex === i && (
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                  <div className="w-5 h-5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                </div>
              )}

              {/* 操作ボタン — 常時表示（タッチデバイス対応） */}
              {!readOnly && dragIndex === null && !busy && (
                <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-0.5"
                  onPointerDown={(event) => event.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => startReplace(i)}
                    className="pointer-events-auto w-6 h-6 rounded-full bg-black/50 text-white flex items-center justify-center"
                    aria-label="差し替え"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(i)}
                    className="pointer-events-auto w-6 h-6 rounded-full bg-black/50 text-white text-sm font-bold flex items-center justify-center leading-none"
                    aria-label="削除"
                  >
                    ×
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {/* アップロード中のプレースホルダー */}
        {Array.from({ length: uploadingCount }).map((_, i) => (
          <div key={`uploading-${i}`}
            className="aspect-square rounded-lg border border-gray-200 bg-gray-50 flex items-center justify-center">
            <div className="w-5 h-5 border-2 border-[#E8E2F4] border-t-[#634B99] rounded-full animate-spin" />
          </div>
        ))}
        {!readOnly && photos.length + uploadingCount < MAX_PHOTOS && (
          <button
            type="button"
            aria-label={`写真を追加（${photos.length}/${MAX_PHOTOS}枚）`}
            disabled={busy}
            onClick={() => addInputRef.current?.click()}
            className="aspect-square rounded-lg border-2 border-dashed border-gray-300 flex flex-col items-center justify-center gap-1 text-gray-400 hover:border-gray-400 hover:text-gray-500 transition disabled:opacity-50"
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <span className="text-xs">{photos.length}/{MAX_PHOTOS}</span>
          </button>
        )}
      </div>

      {previewTitle && !readOnly && photos.length > 1 && (
        <p className="mt-2 text-center text-xs text-(--c-main)">長押しで並べ替え</p>
      )}
    </div>
  );

  const gallery = !!previewTitle && photos.length > 0;
  const enlarged = gallery && preview !== null ? photos[Math.min(preview, photos.length - 1)] : null;
  const status = (
    <>
      {saving && <p role="status" className="mt-1 text-xs text-[#634B99]">写真を保存中…</p>}
      {uploadError && <p role="alert" className="mt-2 text-xs text-red-600">{uploadError}</p>}
    </>
  );

  return (
    <div>
      {gallery ? <PhotoCarousel photos={photos} onPreview={setPreview} /> : editor}
      {!enlarged && status}
      {enlarged && previewTitle && createPortal(
        <Modal title={previewTitle} onClose={() => setPreview(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={enlarged} alt={previewTitle} className="mx-auto max-h-[65svh] object-contain" />
          {!readOnly && <div className="mt-4">{editor}</div>}
          {status}
        </Modal>,
        document.body
      )}

      {/* Drag ghost — Portal で body 直下に描画 */}
      {ghost && typeof document !== "undefined" && createPortal(
        <div
          style={{
            position: "fixed",
            left: ghost.x,
            top: ghost.y,
            width: ghost.w,
            height: ghost.h,
            pointerEvents: "none",
            zIndex: 9999,
            borderRadius: "0.5rem",
            overflow: "hidden",
            boxShadow: "0 12px 32px rgba(0,0,0,0.35)",
            transform: "scale(1.08)",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ghost.src} alt="dragging" className="w-full h-full object-cover" />
        </div>,
        document.body
      )}

      <input
        ref={addInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
        onClick={(e) => { (e.target as HTMLInputElement).value = ""; }}
      />
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => handleReplace(e.target.files)}
      />
    </div>
  );
}
