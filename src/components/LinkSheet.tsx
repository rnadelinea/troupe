"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Field, FIELD } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import { IconButton } from "@/components/Shell";
import type { SharedLink, SharedLinkTag } from "@/types/trip";

/** Adds a link, or edits the one it is given. */
export function LinkSheet({
  open,
  link,
  onClose,
  onSave,
  onRemove,
}: {
  open: boolean;
  link: SharedLink | null;
  onClose: () => void;
  onSave: (draft: { url: string; title: string; tag: SharedLinkTag; note: string }) => void;
  onRemove: (link: SharedLink) => void;
}) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [tag, setTag] = useState<SharedLinkTag>("reel");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!open) return;
    setUrl(link?.url ?? "");
    setTitle(link?.title ?? "");
    setTag(link?.tag ?? "reel");
    setNote(link?.note ?? "");
  }, [open, link]);

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={link ? "Edit link" : "Add a link"}
      footer={
        <>
          {link && (
            <IconButton
              icon={Trash2}
              label="Remove link"
              onClick={() => {
                onRemove(link);
                onClose();
              }}
            />
          )}
          <button type="submit" form="link-form" className="primary flex-1">
            Save
          </button>
        </>
      }
    >
      <form
        id="link-form"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!url.trim()) return;
          onSave({ url: url.trim(), title: title.trim(), tag, note: note.trim() });
          onClose();
        }}
      >
        <Field label="Link">
          <input type="text" inputMode="url" required className={FIELD} value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <Field label="Title">
          <input type="text" className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Kind">
          <select className={FIELD} value={tag} onChange={(e) => setTag(e.target.value as SharedLinkTag)}>
            <option value="reel">Reel</option>
            <option value="food">Food</option>
            <option value="guide">Guide</option>
            <option value="booking">Booking</option>
            <option value="other">Other</option>
          </select>
        </Field>
        <Field label="Note">
          <input type="text" className={FIELD} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </form>
    </ModalSheet>
  );
}
