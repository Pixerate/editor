import React, { useState } from 'react';
import { insertSticker, type StickerInsertHost, type StickerProvider } from '@pixerate/editor/stickers';
import { StickerLibraryPicker } from './StickerLibraryPicker';

export interface StickerInsertPanelProps {
  provider: StickerProvider;
  /** Where stickers go: `createVectorStickerHost`, `createImageStickerHost`, `createCanvasStickerHost` or your own. */
  host: StickerInsertHost;
  /** Called with what was inserted (its id, ref, size and licence). */
  onInserted?: (result: Awaited<ReturnType<typeof insertSticker>>) => void;
  className?: string;
}

/**
 * Pick a sticker to insert it into an editor (one undo step), centred in the document at its
 * natural size, with an optional tint for tintable stickers: the panel counterpart of
 * `insert_sticker`.
 */
export const StickerInsertPanel: React.FC<StickerInsertPanelProps> = ({ provider, host, onInserted, className }) => {
  const [tint, setTint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className={`flex flex-col gap-1.5 text-xs ${className ?? ''}`} data-testid="sticker-insert">
      <StickerLibraryPicker
        provider={provider}
        label="Insert sticker"
        onPick={(it) => {
          setBusy(true);
          setError(null);
          insertSticker(provider, host, { ref: it.ref, ...(tint && it.tintable ? { color: tint } : {}) })
            .then((r) => onInserted?.(r))
            .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
            .finally(() => setBusy(false));
        }}
      />
      <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-foreground">
        <input type="checkbox" aria-label="Tint stickers" checked={tint !== null} onChange={(e) => setTint(e.target.checked ? '#2563eb' : null)} className="rounded border-input text-primary focus:ring-primary" /> Tint
        {tint !== null && <input type="color" aria-label="Sticker tint" value={tint} onChange={(e) => setTint(e.target.value)} className="h-5 w-6 cursor-pointer rounded border border-border bg-transparent p-0" />}
        {busy && <span className="text-xs text-muted-foreground">Inserting…</span>}
      </label>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
};
