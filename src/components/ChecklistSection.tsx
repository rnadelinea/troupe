"use client";

import { useState } from "react";
import { Check, CheckSquare, Plus, Square, Users, X } from "lucide-react";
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
  placeholder = "Add checklist item...",
  onChange,
}: ChecklistSectionProps) {
  const [newText, setNewText] = useState("");
  const [newAssigneeIds, setNewAssigneeIds] = useState<string[]>(() =>
    members.map((m) => m.id)
  );
  const [editingAssigneesId, setEditingAssigneesId] = useState<string | null>(
    null
  );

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
      <div className="space-y-2">
        {items.map((entry) => {
          const assignees = (entry.assigneeIds ?? []).filter((id) =>
            allMemberIds.includes(id)
          );
          const checkedSet = new Set(entry.checkedByIds ?? []);
          const checkedCount = assignees.filter((id) =>
            checkedSet.has(id)
          ).length;
          const fullyDone = isChecklistEntryComplete(entry);
          const isEditingAssignees = editingAssigneesId === entry.id;

          return (
            <div
              key={entry.id}
              className={`rounded-xl border p-2.5 space-y-2 transition ${
                fullyDone
                  ? "border-teal-200/80 bg-teal-50/35"
                  : "border-slate-200/80 bg-slate-50/70"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleMainCheckbox(entry)}
                  className="flex flex-1 items-start gap-2 text-left text-xs min-w-0"
                >
                  {fullyDone ? (
                    <CheckSquare
                      className="mt-0.5 h-4 w-4 shrink-0 text-teal-700"
                      aria-hidden="true"
                    />
                  ) : (
                    <Square
                      className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={
                      fullyDone
                        ? "line-through text-slate-400"
                        : "font-semibold text-slate-800"
                    }
                  >
                    {entry.text}
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  {assignees.length > 0 && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                        fullyDone
                          ? "bg-teal-100 text-teal-800"
                          : "bg-white text-slate-600 border border-slate-200"
                      }`}
                    >
                      {checkedCount}/{assignees.length}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setEditingAssigneesId((prev) =>
                        prev === entry.id ? null : entry.id
                      )
                    }
                    aria-label={`Assign people to ${entry.text}`}
                    title="Assign companions"
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-lg transition ${
                      isEditingAssignees
                        ? "bg-teal-700 text-white"
                        : "text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onChange(items.filter((it) => it.id !== entry.id))
                    }
                    aria-label={`Remove ${entry.text}`}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Per-Assignee Check-Off Chips */}
              {assignees.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pl-6">
                  {assignees.map((uid) => {
                    const member = members.find((m) => m.id === uid);
                    if (!member) return null;
                    const memberDone = checkedSet.has(uid);
                    const firstName = member.name.split(" ")[0];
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
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold transition ${
                          memberDone
                            ? "border-teal-600 bg-teal-700 text-white"
                            : "border-slate-200 bg-white text-slate-600 hover:border-teal-400"
                        }`}
                      >
                        <span
                          style={{
                            backgroundColor: memberDone
                              ? "rgba(255,255,255,0.22)"
                              : member.color,
                          }}
                          className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full text-[8px] font-extrabold text-white"
                        >
                          {memberDone ? (
                            <Check className="h-2.5 w-2.5" aria-hidden="true" />
                          ) : (
                            member.initials.slice(0, 1)
                          )}
                        </span>
                        <span>{firstName}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Inline Assignee Editor */}
              {isEditingAssignees && (
                <div className="ml-6 rounded-xl border border-slate-200 bg-white p-2 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    <span>Assigned companions</span>
                    <button
                      type="button"
                      onClick={() => handleAssignAllToEntry(entry)}
                      className="text-teal-700 hover:underline"
                    >
                      Assign Everyone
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
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-semibold transition ${
                            assigned
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300"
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
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-2.5 space-y-2">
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
            className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-teal-600"
          />
          <button
            type="button"
            onClick={handleAdd}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        {/* Assign To Picker for the new item */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
            Assign:
          </span>
          <button
            type="button"
            onClick={() =>
              setNewAssigneeIds(isAllSelectedForNew ? [] : [...allMemberIds])
            }
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
              isAllSelectedForNew
                ? "bg-teal-700 text-white"
                : "bg-white border border-slate-200 text-slate-600 hover:border-teal-400"
            }`}
          >
            Everyone
          </button>
          {members.map((m) => {
            const selected = newAssigneeIds.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => toggleNewAssignee(m.id)}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                  selected
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"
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
      </div>
    </div>
  );
}
