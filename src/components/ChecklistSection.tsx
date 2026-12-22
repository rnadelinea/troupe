"use client";

import { useState } from "react";
import { Check, ChevronDown, CheckSquare, Plus, Square, Pencil, X } from "lucide-react";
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
}

export function ChecklistSection({
  items,
  members,
  currentUserId,
  placeholder = "Add an item",
  onChange,
}: ChecklistSectionProps) {
  const [newText, setNewText] = useState("");
  const [newAssigneeIds, setNewAssigneeIds] = useState<string[]>(() =>
    members.map((m) => m.id)
  );
  const [editingAssigneesId, setEditingAssigneesId] = useState<string | null>(
    null
  );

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
  const isAllSelectedForNew =
    allMemberIds.length > 0 &&
    allMemberIds.every((id) => newAssigneeIds.includes(id));

  function toggleNewAssignee(memberId: string) {
    setNewAssigneeIds((prev) =>
      prev.includes(memberId)
        ? prev.filter((id) => id !== memberId)
        : [...prev, memberId]
    );
  }

  function handleAdd() {
    const trimmed = newText.trim();
    if (!trimmed) return;
    const validAssignees = newAssigneeIds.filter((id) =>
      allMemberIds.includes(id)
    );
    const entry: ItemChecklistEntry = {
      id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      text: trimmed,
      done: false,
      assigneeIds: validAssignees,
      checkedByIds: [],
      addedBy: currentUserId,
    };
    onChange([...items, entry]);
    setNewText("");
  }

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
      <div className="divide-y divide-line">
        {items.map((entry) => {
          const assignees = (entry.assigneeIds ?? []).filter((id) =>
            allMemberIds.includes(id)
          );
          const checkedSet = new Set(entry.checkedByIds ?? []);
          const fullyDone = isChecklistEntryComplete(entry);
          const isEditingAssignees = editingAssigneesId === entry.id;

          return (
            <div
              key={entry.id}
              className="py-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => handleToggleMainCheckbox(entry)}
                  className="flex w-full items-start gap-2 text-left text-xs min-w-0"
                >
                  {fullyDone ? (
                    <CheckSquare
                      className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                      aria-hidden="true"
                    />
                  ) : (
                    <Square
                      className="mt-0.5 h-4 w-4 shrink-0 text-hint"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={
                      fullyDone
                        ? "line-through text-hint"
                        : "font-semibold text-ink"
                    }
                  >
                    {entry.text}
                  </span>
                </button>
                {/* One person is done when the item is, so there is nothing to open */}
                {!isEditingAssignees && assignees.length === 1 && (
                  <p className="ml-6 mt-0.5 text-xs text-muted">{firstName(assignees[0])}</p>
                )}
                {!isEditingAssignees && assignees.length > 1 && (
                  <button
                    type="button"
                    aria-expanded={openId === entry.id}
                    onClick={() => setOpenId((id) => (id === entry.id ? null : entry.id))}
                    className="ml-6 flex min-h-8 items-center gap-1 text-xs text-muted hover:text-ink"
                  >
                    {whoLine(assignees, checkedSet)}
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        openId === entry.id ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setEditingAssigneesId((prev) =>
                        prev === entry.id ? null : entry.id
                      )
                    }
                    aria-label={`Edit ${entry.text}`}
                    title="Edit"
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-lg transition ${
                      isEditingAssignees
                        ? "bg-accent text-on-accent"
                        : "text-hint hover:bg-selected hover:text-ink"
                    }`}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onChange(items.filter((it) => it.id !== entry.id))
                    }
                    aria-label={`Remove ${entry.text}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-hint hover:bg-danger/10 hover:text-danger"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Per-Assignee Check-Off Chips */}
              {openId === entry.id && !isEditingAssignees && assignees.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5 pl-6">
                  {assignees.map((uid) => {
                    const member = members.find((m) => m.id === uid);
                    if (!member) return null;
                    const memberDone = checkedSet.has(uid);
                    return (
                      <button
                        key={uid}
                        type="button"
                        onClick={() => handleToggleMemberChecked(entry, uid)}
                        title={
                          memberDone
                            ? `${member.name} checked this off — tap to undo`
                            : `Mark done for ${member.name}`
                        }
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-bold transition ${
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
                <div className="ml-6 mt-2 space-y-2">
                  <input
                    type="text"
                    aria-label="Item"
                    defaultValue={entry.text}
                    onBlur={(e) => {
                      const text = e.target.value.trim();
                      if (text && text !== entry.text)
                        onChange(items.map((it) => (it.id === entry.id ? { ...it, text } : it)));
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      e.currentTarget.blur();
                      setEditingAssigneesId(null);
                    }}
                    className="w-full rounded-lg border border-line bg-wash px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                  />
                  <div className="flex items-center justify-between text-xs font-bold text-muted">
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
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold transition ${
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
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add New Checklist Item + Quick Assignees Picker */}
      <div className="space-y-2">
        <div className="flex gap-1.5">
          <input
            type="text"
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAdd();
              }
            }}
            placeholder={placeholder}
            className="flex-1 rounded-xl border border-line bg-wash px-3 py-2 text-xs outline-none focus:border-accent focus:bg-surface"
          />
          <button
            type="button"
            onClick={handleAdd}
            className="inline-flex items-center gap-1 rounded-xl bg-accent px-3 py-2 text-xs font-bold text-on-accent hover:bg-accent"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        {/* Assign To Picker for the new item */}
        {newText.trim() && (
        <div role="group" aria-label="Assign to" className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setNewAssigneeIds(isAllSelectedForNew ? [] : [...allMemberIds])
            }
            className={`rounded-md px-2 py-0.5 text-xs font-bold transition ${
              isAllSelectedForNew
                ? "bg-accent text-on-accent"
                : "bg-surface border border-line text-muted hover:border-accent"
            }`}
          >
            Everyone
          </button>
          {!isAllSelectedForNew && members.map((m) => {
            const selected = newAssigneeIds.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => toggleNewAssignee(m.id)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold transition ${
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
      </div>
    </div>
  );
}
