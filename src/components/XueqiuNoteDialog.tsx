import { useEffect, useId, useRef, useState } from "react";
import { useI18n } from "../services/i18n/useI18n";
import { StorageService } from "../services/storage/StorageService";
import { normalizeXueqiuPostUrl, xueqiuNoteTag } from "../services/information/xueqiuLinks";

const storage = new StorageService();

export function XueqiuNoteDialog({ stockCardId, onClose, onSaved }: {
  stockCardId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { language } = useI18n();
  const zh = language === "zh-CN";
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function save() {
    if (saving) return;
    const href = normalizeXueqiuPostUrl(url);
    if (!href) {
      setError(zh ? "请输入雪球帖子的完整链接。" : "Enter a full Xueqiu post link.");
      return;
    }
    const now = new Date().toISOString();
    setSaving(true);
    setError("");
    try {
      await storage.saveStockReviewNote({
        id: `review-note-${crypto.randomUUID()}`,
        stockCardId,
        content: note.trim() ? `${href}\n${note.trim()}` : href,
        tags: [xueqiuNoteTag],
        occurredAt: now,
        createdAt: now,
        updatedAt: now
      });
    } catch {
      setError(zh ? "保存失败，请重试。" : "Could not save the note. Try again.");
      setSaving(false);
      return;
    }
    onSaved();
  }

  return (
    <dialog ref={dialog} className="dialog xueqiu-note-dialog" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        <h2 id={titleId}>{zh ? "保存雪球线索" : "Save a Xueqiu link"}</h2>
        <label className="form-row">
          <span>{zh ? "雪球帖子链接" : "Xueqiu post link"}</span>
          <input autoFocus type="url" required maxLength={2048} value={url} disabled={saving}
            onChange={event => { setUrl(event.target.value); setError(""); }} />
        </label>
        <label className="form-row">
          <span>{zh ? "个人备注（可选）" : "Personal note (optional)"}</span>
          <textarea rows={4} maxLength={3800} value={note} disabled={saving} onChange={event => setNote(event.target.value)} />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="popover-actions">
          <button type="button" className="ghost-btn" disabled={saving} onClick={onClose}>{zh ? "取消" : "Cancel"}</button>
          <button type="submit" className="solid-btn" disabled={saving}>{zh ? "保存到复盘" : "Save to stock review"}</button>
        </div>
      </form>
    </dialog>
  );
}
