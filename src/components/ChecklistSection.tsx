"use client";

import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Check, ChevronDown, CheckSquare, Square } from "lucide-react";
import { Pencil } from "@/components/icons";
import { calm, ease, useGlide } from "@/lib/motion";
import { useCanEdit } from "@/lib/can-edit";
import { useDraftField } from "@/lib/use-draft";
import type { ItemChecklistEntry, TripMember } from "@/types/trip";

export function isChecklistEntryComplete(entry: ItemChecklistEntry): boolean {
  const assignees = entry.assigneeIds ?? [];
  if (assignees.length === 0) return entry.done;
  const checked = new Set(entry.checkedByIds ?? []);
  return assignees.every((id) => checked.has(id));
}

interface ChecklistSectionProps {
  items: ItemChecklistEntry[];
  members: TripMember[];
  currentUserId: string;
  placeholder?: string;
  onChange: (nextItems: ItemChecklistEntry[]) => void;
  /** For a form that saves the list: gives the items with whatever is typed but not added yet */
  withTypedRef?: RefObject<(() => ItemChecklistEntry[]) | null>;
  onDraftChange?: (pending: boolean) => void;
}

export function ChecklistSection({
  items,
  members,
  currentUserId,
  placeholder = "Add an item",
  onChange,
  withTypedRef,
  onDraftChange,
}: ChecklistSectionProps) {
  const canEdit = useCanEdit();
  const listRef = useRef<HTMLDivElement>(null);
  useGlide(listRef);
  const [newText, setNewText] = useState("");
  // null means Everyone, dynamically including members who join later
  const [newAssigneeIds, setNewAssigneeIds] = useState<string[] | null>(null);
  const [editingAssigneesId, setEditingAssigneesId] = useState<string | null>(
    null
  );
  const editing = items.find((entry) => entry.id === editingAssigneesId);
  const [text, setText, renamed, resetText] = useDraftField(editing?.id, editing?.text ?? "");
  const pending = Boolean(newText.trim() || (renamed && text.trim()));
  useLayoutEffect(() => {
    onDraftChange?.(pending);
  }, [pending, onDraftChange]);

  const [openId, setOpenId] = useState<string | null>(null);
  const firstName = (id: string) =>
    members.find((m) => m.id === id)?.name.split(" ")[0] ?? "";

  /** "Everyone", "Alex, Maya" or "Alex +3", then how many are done */
  function whoLine(assignees: string[], checked: Set<string>): string {
    const who =
      assignees.length === members.length
        ? "Everyone"
        : assignees.length > 2
          ? `${firstName(assignees[0])} +${assignees.length - 1}`
          : assignees.map(firstName).join(", ");
    const done = assignees.filter((id) => checked.has(id)).length;
    return `${who} · ${done}/${assignees.length} done`;
  }

  const allMemberIds = members.map((m) => m.id);
  const resolvedNewAssigneeIds =
    newAssigneeIds === null
      ? allMemberIds
      : newAssigneeIds.filter((id) => allMemberIds.includes(id));
  const isAllSelectedForNew =
    newAssigneeIds === null ||
    (allMemberIds.length > 0 &&
      allMemberIds.every((id) => newAssigneeIds.includes(id)));

  /** Only the item just tapped answers, not every done one on opening. `times` makes each tap a new one */
  const [tapped, setTapped] = useState<{ id: string; times: number } | null>(null);
  const allDone = items.length > 1 && items.every(isChecklistEntryComplete);
  const wasAllDone = useRef(allDone);
  // The last tick sends a small ripple down the list
  useEffect(() => {
    const finished = allDone && !wasAllDone.current && tapped;
    wasAllDone.current = allDone;
    if (!finished || calm()) return;
    listRef.current?.querySelectorAll("[role='checkbox'] > svg").forEach((tick, i) => {
      tick.animate(
        [{ transform: "none" }, { transform: "translateY(-4px) scale(1.18)", offset: 0.4 }, { transform: "none" }],
        { duration: 240, delay: 120 + Math.min(i, 6) * 25, easing: ease }
      );
    });
  }, [allDone, tapped]);

  function toggleNewAssignee(memberId: string) {
    setNewAssigneeIds((prev) => {
      const current = prev ?? allMemberIds;
      const next = current.includes(memberId)
        ? current.filter((id) => id !== memberId)
        : [...current, memberId];
      return allMemberIds.length > 0 && allMemberIds.every((id) => next.includes(id))
        ? null
        : next;
    });
  }

  /** A pasted list becomes one item per line. */
  function entriesFrom(text: string) {
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*(?:[-*•–☐□✓]|\d{1,2}[.)]|\[[ x]?\])\s+/i, "").trim())
      .filter(Boolean);
    return lines.map((line): ItemChecklistEntry => ({
      id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      text: line,
      done: false,
      assigneeIds: resolvedNewAssigneeIds,
      checkedByIds: [],
      addedBy: currentUserId,
    }));
  }

  function addLines(text: string) {
    const entries = entriesFrom(text);
    if (entries.length === 0) return;
    onChange([...items, ...entries]);
    setNewText("");
  }
  function withRename() {
    if (!editing || !renamed || !text.trim()) return items;
    return items.map((it) => it.id === editing.id ? { ...it, text: text.trim() } : it);
  }
  useImperativeHandle(withTypedRef, () => () => [...withRename(), ...entriesFrom(newText)]);

  function handleToggleMainCheckbox(entry: ItemChecklistEntry) {
    const assignees = entry.assigneeIds ?? [];
    if (assignees.length === 0) {
      onChange(
        items.map((it) => (it.id === entry.id ? { ...it, done: !it.done } : it))
      );
      return;
    }

    // If current user is assigned, toggle their own completion; otherwise toggle all assignees
    const checkedSet = new Set(entry.checkedByIds ?? []);
    if (assignees.includes(currentUserId)) {
      if (checkedSet.has(currentUserId)) {
        checkedSet.delete(currentUserId);
      } else {
        checkedSet.add(currentUserId);
      }
    } else {
      const allChecked = assignees.every((id) => checkedSet.has(id));
      if (allChecked) {
        checkedSet.clear();
      } else {
        for (const id of assignees) checkedSet.add(id);
      }
    }

    const nextChecked = Array.from(checkedSet);
    const nextDone = assignees.every((id) => checkedSet.has(id));
    onChange(
      items.map((it) =>
        it.id === entry.id
          ? { ...it, checkedByIds: nextChecked, done: nextDone }
          : it
      )
    );
  }

  function handleToggleMemberChecked(entry: ItemChecklistEntry, memberId: string) {
    const assignees = entry.assigneeIds ?? [];
    const checkedSet = new Set(entry.checkedByIds ?? []);
    if (checkedSet.has(memberId)) {
      checkedSet.delete(memberId);
    } else {
      checkedSet.add(memberId);
    }
    const nextChecked = Array.from(checkedSet);
    const nextDone =
      assignees.length > 0 && assignees.every((id) => checkedSet.has(id));

    onChange(
      items.map((it) =>
        it.id === entry.id
          ? { ...it, checkedByIds: nextChecked, done: nextDone }
          : it
      )
    );
  }

  function handleToggleEntryAssignee(entry: ItemChecklistEntry, memberId: string) {
    const current = entry.assigneeIds ?? [];
    const nextAssignees = current.includes(memberId)
      ? current.filter((id) => id !== memberId)
      : [...current, memberId];
    const nextChecked = (entry.checkedByIds ?? []).filter((id) =>
      nextAssignees.includes(id)
    );
    const nextDone =
      nextAssignees.length > 0
        ? nextAssignees.every((id) => nextChecked.includes(id))
        : entry.done;

    onChange(
      items.map((it) =>
        it.id === entry.id
          ? {
              ...it,
              assigneeIds: nextAssignees,
              checkedByIds: nextChecked,
              done: nextDone,
            }
          : it
      )
    );
  }

  function handleAssignAllToEntry(entry: ItemChecklistEntry) {
    const nextAssignees = [...allMemberIds];
    const nextChecked = (entry.checkedByIds ?? []).filter((id) =>
      nextAssignees.includes(id)
    );
    const nextDone =
      nextAssignees.length > 0 &&
      nextAssignees.every((id) => nextChecked.includes(id));

    onChange(
      items.map((it) =>
        it.id === entry.id
          ? {
              ...it,
              assigneeIds: nextAssignees,
              checkedByIds: nextChecked,
              done: nextDone,
            }
          : it
      )
    );
  }

  return (
    <div className="space-y-2">
      {/* Existing Checklist Items */}
      <div ref={listRef}>
        {items.map((entry) => {
          const assignees = (entry.assigneeIds ?? []).filter((id) =>
            allMemberIds.includes(id)
          );
          const checkedSet = new Set(entry.checkedByIds ?? []);
          const fullyDone = isChecklistEntryComplete(entry);
          const isEditingAssignees = canEdit && editingAssigneesId === entry.id;
          const taps = tapped?.id === entry.id ? tapped.times : 0;

          return (
            <div
              key={entry.id}
              className="py-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                <button
                  type="button"
                  role="checkbox"
                  disabled={!canEdit}
                  aria-checked={fullyDone || (assignees.some((id) => checkedSet.has(id)) ? "mixed" : false)}
                  onClick={() => {
                    setTapped((last) => ({ id: entry.id, times: (last?.times ?? 0) + 1 }));
                    handleToggleMainCheckbox(entry);
                  }}
                  className="flex w-full items-start gap-2 text-left text-sm leading-5 min-w-0"
                >
                  {fullyDone ? (
                    <CheckSquare
                      key={taps}
                      className={`mt-0.5 h-4 w-4 shrink-0 text-accent ${taps ? "fit" : ""}`}
                      aria-hidden="true"
                    />
                  ) : (
                    <Square
                      key={taps}
                      className={`mt-0.5 h-4 w-4 shrink-0 text-hint ${taps ? "fit" : ""}`}
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={`check-text min-w-0 break-words ${fullyDone ? "text-hint" : "text-ink"}`}
                    data-done={fullyDone ? "" : undefined}
                  >
                    {entry.text}
                  </span>
                </button>
                {/* One person is done when the item is, so there is nothing to open */}
                {!isEditingAssignees && assignees.length === 1 && (
                  <p className="ml-6 mt-0.5 text-sm text-muted">{firstName(assignees[0])}</p>
                )}
                {!isEditingAssignees && assignees.length > 1 && (
                  <button
                    type="button"
                    aria-expanded={openId === entry.id}
                    onClick={() => setOpenId((id) => (id === entry.id ? null : entry.id))}
                    className="ml-6 flex min-h-8 items-center gap-1 text-sm text-muted hover:text-ink"
                  >
                    <span key={taps} className={taps ? "swap" : undefined}>
                      {whoLine(assignees, checkedSet)}
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        openId === entry.id ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                )}
                </div>

                {canEdit && <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setEditingAssigneesId((prev) =>
                        prev === entry.id ? null : entry.id
                      )
                    }
                    aria-label={`Edit ${entry.text}`}
                    aria-expanded={isEditingAssignees}
                    title="Edit"
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-lg transition ${
                      isEditingAssignees
                        ? "bg-accent text-on-accent"
                        : "text-hint hover:bg-selected hover:text-ink"
                    }`}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>}
              </div>

              {/* Per-Assignee Check-Off Chips */}
              {openId === entry.id && !isEditingAssignees && assignees.length > 1 && (
                <div className="unfold flex flex-wrap items-center gap-1.5 pl-6">
                  {assignees.map((uid) => {
                    const member = members.find((m) => m.id === uid);
                    if (!member) return null;
                    const memberDone = checkedSet.has(uid);
                    return (
                      <button
                        key={uid}
                        type="button"
                        disabled={!canEdit}
                        aria-pressed={memberDone}
                        onClick={() => handleToggleMemberChecked(entry, uid)}
                        title={
                          !canEdit ? member.name : memberDone
                            ? `${member.name} checked this off — tap to undo`
                            : `Mark done for ${member.name}`
                        }
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-sm font-medium transition ${
                          memberDone
                            ? "border-accent bg-accent text-on-accent"
                            : "border-line bg-surface text-muted hover:border-accent"
                        }`}
                      >
                        <span
                          style={{
                            backgroundColor: memberDone
                              ? "rgba(255,255,255,0.22)"
                              : member.color,
                          }}
                          className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full text-[8px] font-bold text-white"
                        >
                          {memberDone ? (
                            <Check className="h-2.5 w-2.5" aria-hidden="true" />
                          ) : (
                            member.initials.slice(0, 1)
                          )}
                        </span>
                        <span>{firstName(uid)}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Inline Assignee Editor */}
              {isEditingAssignees && (
                <div className="unfold ml-6 mt-2 space-y-2">
                  <input
                    type="text"
                    aria-label="Item"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onBlur={() => {
                      const next = withRename();
                      if (next !== items) onChange(next);
                      resetText();
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                      e.preventDefault();
                      e.currentTarget.blur();
                      setEditingAssigneesId(null);
                    }}
                    className="w-full rounded-lg border border-line bg-wash px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                  />
                  <div className="flex items-center justify-between text-sm font-medium text-muted">
                    <span>Assigned to</span>
                    <button
                      type="button"
                      onClick={() => handleAssignAllToEntry(entry)}
                      className="text-accent hover:underline"
                    >
                      Everyone
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {members.map((m) => {
                      const assigned = assignees.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleToggleEntryAssignee(entry, m.id)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-sm font-medium transition ${
                            assigned
                              ? "border-accent bg-accent text-on-accent"
                              : "border-line bg-wash text-muted hover:border-edge"
                          }`}
                        >
                          <span
                            style={{ backgroundColor: m.color }}
                            className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full text-[8px] font-bold text-white"
                          >
                            {m.initials.slice(0, 1)}
                          </span>
                          <span>{m.name.split(" ")[0]}</span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => onChange(items.filter((it) => it.id !== entry.id))}
                    className="min-h-9 text-sm font-medium text-danger"
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add New Checklist Item + Quick Assignees Picker */}
      {canEdit && <div className="space-y-2">
        <div className="flex gap-1.5">
          <input
            type="text"
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                addLines(newText);
              }
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              if (!/\S\s*\n\s*\S/.test(pasted)) return;
              e.preventDefault();
              const { selectionStart, selectionEnd } = e.currentTarget;
              addLines(newText.slice(0, selectionStart ?? 0) + pasted + newText.slice(selectionEnd ?? newText.length));
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            className="min-h-10 min-w-0 flex-1 rounded-lg bg-wash px-3 text-sm"
          />
          {newText.trim() && (
            <button
              type="button"
              onClick={() => addLines(newText)}
              className="px-2 text-sm font-medium text-accent"
            >
              Add
            </button>
          )}
        </div>

        {/* Assign To Picker for the new item */}
        {newText.trim() && (
        <div role="group" aria-label="Assign to" className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={isAllSelectedForNew}
            onClick={() =>
              setNewAssigneeIds(isAllSelectedForNew ? [] : null)
            }
            className={`rounded-md px-2 py-0.5 text-sm font-medium transition ${
              isAllSelectedForNew
                ? "bg-accent text-on-accent"
                : "bg-surface border border-line text-muted hover:border-accent"
            }`}
          >
            Everyone
          </button>
          {!isAllSelectedForNew && members.map((m) => {
            const selected = resolvedNewAssigneeIds.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleNewAssignee(m.id)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-sm font-medium transition ${
                  selected
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-surface text-muted hover:border-edge"
                }`}
              >
                <span
                  style={{ backgroundColor: m.color }}
                  className="inline-flex h-3 w-3 items-center justify-center rounded-full text-[7px] font-bold text-white"
                >
                  {m.initials.slice(0, 1)}
                </span>
                <span>{m.name.split(" ")[0]}</span>
              </button>
            );
          })}
        </div>
        )}
      </div>}
    </div>
  );
}
