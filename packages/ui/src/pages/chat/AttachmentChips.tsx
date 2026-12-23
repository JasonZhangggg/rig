import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { attachWords, shortName, type Attachment } from "@rig/core";
import { useModal } from "../../components/modal";
import { pictureUrl } from "./attach";

const FileIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d="M4 1.75h5l3 3v9.5H4z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    <path d="M9 1.75v3h3M6 8h4M6 10.5h4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
  </svg>
);

/**
 * The pictures and files on a question, as chips: a thumbnail or a file mark, the name, and what it is with its size.
 * In the message box each has a Remove; over a sent question they stay as a record of what Rig read. A picture opens
 * full size when it's pressed.
 */
export function AttachmentChips({ files, onRemove, label = "Attached" }: { files: Attachment[]; onRemove?: (i: number) => void; label?: string }) {
  const [open, setOpen] = useState<Attachment | null>(null);
  if (!files.length) return null;
  const what = (a: Attachment, name: string) => (
    <>
      {a.kind === "image"
        ? <img className="attach-thumb" src={pictureUrl(a)} alt="" width={36} height={36} />
        : <span className="attach-thumb is-file"><FileIcon /></span>}
      <span className="attach-text"><b>{name}</b><span>{attachWords(a)}</span></span>
    </>
  );
  return (
    <>
    <ul className="attach-chips" aria-label={label}>
      {files.map((a, i) => {
        const name = shortName(a.name);
        return (
          <li key={`${i}:${a.name}`} className="attach-chip" title={a.name}>
            {a.kind === "image" ? <button type="button" className="attach-open" aria-label={`Open ${name}`} onClick={() => setOpen(a)}>{what(a, name)}</button> : what(a, name)}
            {onRemove && (
              <button type="button" className="attach-x" aria-label={`Remove ${name}`} onClick={() => onRemove(i)}>
                <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
              </button>
            )}
          </li>
        );
      })}
    </ul>
    {open && <Picture a={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** One picture, as big as the window lets it be. A press anywhere or Escape closes it. */
function Picture({ a, onClose }: { a: Attachment; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useModal(box, true);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); onClose(); } };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [onClose]);
  return createPortal(
    <div className="scrim picture-view" ref={box} role="dialog" aria-modal="true" aria-label={shortName(a.name)} onClick={onClose}>
      <img src={pictureUrl(a)} alt={shortName(a.name)} />
      <button type="button" className="btn sm" autoFocus onClick={onClose}>Close</button>
    </div>,
    document.body,
  );
}
