"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RotateCcw,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  buildEmailInviteMessage,
  buildInviteMessage,
  buildInviteUrl,
  copyTextToClipboard,
  formatTripDateRange,
  isEmailJsConfigured,
  isValidEmail,
  sendInviteEmailViaEmailJs,
} from "@/lib/invite";
import { formatRelativeTime } from "@/lib/trip-helpers";
import type { MemberRole, Trip } from "@/types/trip";

type InviteTab = "link" | "email";

interface ActivityTabProps {
  trip: Trip;
  currentUserId: string;
  isOwner: boolean;
  canUndo: boolean;
  onOpenIdentityModal: () => void;
  onLogEmailInvite: (
    email: string,
    role: Exclude<MemberRole, "owner">
  ) => void;
  onUndo: () => void;
  onRequestLeaveTrip: (trip: Trip) => void;
  onRequestDeleteTrip: (trip: Trip) => void;
  onBeforeCopyInvite?: () => string;
}

export function ActivityTab({
  trip,
  currentUserId,
  isOwner,
  canUndo,
  onOpenIdentityModal,
  onLogEmailInvite,
  onUndo,
  onRequestLeaveTrip,
  onRequestDeleteTrip,
  onBeforeCopyInvite,
}: ActivityTabProps) {
  const idPrefix = useId();
  const emailInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCopyMsgRef = useRef<string>("");

  const [inviteTab, setInviteTab] = useState<InviteTab>("link");

  const [emailTo, setEmailTo] = useState("");
  const [emailToError, setEmailToError] = useState<string | null>(null);
  const [inviteRole, setInviteRole] =
    useState<Exclude<MemberRole, "owner">>("editor");
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const [copyStatus, setCopyStatus] = useState<string>("");
  const [copiedState, setCopiedState] = useState<"idle" | "ok" | "fail">(
    "idle"
  );
  const [canWebShare, setCanWebShare] = useState(false);
  const [filterMember, setFilterMember] = useState<string>("all");

  const emailJsEnabled = isEmailJsConfigured();

  const currentUser =
    trip.members.find((m) => m.id === currentUserId) ?? trip.members[0];
  const currentUserHasEmail = Boolean(
    currentUser?.email && isValidEmail(currentUser.email)
  );
  const canInvite = isOwner || currentUser?.role === "editor";

  useEffect(() => {
    setCanWebShare(
      typeof navigator !== "undefined" && typeof navigator.share === "function"
    );
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const defaultInviteUrl = useMemo(
    () => buildInviteUrl(trip.inviteCode),
    [trip.inviteCode]
  );

  const defaultInviteMsg = useMemo(
    () =>
      buildInviteMessage({
        tripTitle: trip.title,
        tripSubtitle: trip.subtitle,
        startDate: trip.startDate,
        endDate: trip.endDate,
        inviterName: currentUser?.name || "A friend",
        inviteUrl: defaultInviteUrl,
      }),
    [
      trip.title,
      trip.subtitle,
      trip.startDate,
      trip.endDate,
      currentUser?.name,
      defaultInviteUrl,
    ]
  );

  const defaultEmailMsgPreview = useMemo(
    () =>
      buildEmailInviteMessage({
        tripTitle: trip.title,
        tripSubtitle: trip.subtitle,
        startDate: trip.startDate,
        endDate: trip.endDate,
        inviterName: currentUser?.name || "A companion",
        role: inviteRole,
        inviteUrl: defaultInviteUrl,
      }),
    [
      trip.title,
      trip.subtitle,
      trip.startDate,
      trip.endDate,
      currentUser?.name,
      inviteRole,
      defaultInviteUrl,
    ]
  );

  // Clear email state when switching trips
  useEffect(() => {
    setEmailFeedback(null);
    setEmailToError(null);
  }, [trip.id]);

  function reportCopyResult(ok: boolean) {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setCopiedState(ok ? "ok" : "fail");
    let msg = ok ? "Copied message & link!" : "Copy failed";
    if (msg === lastCopyMsgRef.current) msg += "\u00A0";
    lastCopyMsgRef.current = msg;
    setCopyStatus("");
    requestAnimationFrame(() => setCopyStatus(msg));
    copyTimerRef.current = setTimeout(() => {
      setCopiedState("idle");
      setCopyStatus("");
    }, 2400);
  }

  async function handleCopyMessageAndLink() {
    const code = onBeforeCopyInvite ? onBeforeCopyInvite() : trip.inviteCode;
    const finalUrl = buildInviteUrl(code);
    const fixedMessage = buildInviteMessage({
      tripTitle: trip.title,
      tripSubtitle: trip.subtitle,
      startDate: trip.startDate,
      endDate: trip.endDate,
      inviterName: currentUser?.name || "A companion",
      inviteUrl: finalUrl,
    });
    const ok = await copyTextToClipboard(fixedMessage.body);
    reportCopyResult(ok);
  }

  async function handleNativeShare() {
    if (typeof navigator === "undefined" || !navigator.share) return;
    const code = onBeforeCopyInvite ? onBeforeCopyInvite() : trip.inviteCode;
    const finalUrl = buildInviteUrl(code);
    const fixedMessage = buildInviteMessage({
      tripTitle: trip.title,
      tripSubtitle: trip.subtitle,
      startDate: trip.startDate,
      endDate: trip.endDate,
      inviterName: currentUser?.name || "A companion",
      inviteUrl: finalUrl,
    });
    try {
      await navigator.share({
        title: fixedMessage.subject,
        text: fixedMessage.shareText,
        url: finalUrl,
      });
    } catch (err) {
      // Ignore user cancellation
      if (err instanceof Error && err.name === "AbortError") return;
    }
  }

  function validateRecipientEmail(val: string): string | null {
    const trimmed = val.trim();
    if (!trimmed) return "Please enter the companion's email address.";
    if (!isValidEmail(trimmed)) {
      return "Enter an email address in the format friend@example.com.";
    }
    return null;
  }

  function prepareEmailInvitePayload() {
    const err = validateRecipientEmail(emailTo);
    setEmailToError(err);
    if (err) {
      emailInputRef.current?.focus();
      return null;
    }
    const trimmedEmail = emailTo.trim();
    const code = onBeforeCopyInvite ? onBeforeCopyInvite() : trip.inviteCode;
    const finalInviteUrl = buildInviteUrl(code, {
      email: trimmedEmail,
      role: inviteRole,
    });
    const emailMsg = buildEmailInviteMessage({
      tripTitle: trip.title,
      tripSubtitle: trip.subtitle,
      startDate: trip.startDate,
      endDate: trip.endDate,
      inviterName: currentUser?.name || "A companion",
      role: inviteRole,
      inviteUrl: finalInviteUrl,
    });
    return {
      trimmedEmail,
      code,
      finalInviteUrl,
      subject: emailMsg.subject,
      fullBody: emailMsg.body,
    };
  }

  async function handleEmailInviteSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (sendingEmail || !emailJsEnabled) return;
    setEmailFeedback(null);

    const payload = prepareEmailInvitePayload();
    if (!payload) return;

    setSendingEmail(true);
    try {
      const result = await sendInviteEmailViaEmailJs({
        toEmail: payload.trimmedEmail,
        inviterName: currentUser?.name || "A companion",
        inviterEmail: currentUser?.email || "",
        tripTitle: trip.title,
        tripDates: formatTripDateRange(trip.startDate, trip.endDate),
        inviteUrl: payload.finalInviteUrl,
        inviteCode: payload.code,
        role: inviteRole,
        subject: payload.subject,
        message: payload.fullBody,
      });

      if (result.ok) {
        onLogEmailInvite(payload.trimmedEmail, inviteRole);
        setEmailTo("");
        setEmailFeedback({
          kind: "success",
          text: `Invite email sent to ${payload.trimmedEmail}!`,
        });
      } else {
        setEmailFeedback({
          kind: "error",
          text: `Couldn't send invite email: ${result.error}`,
        });
      }
    } finally {
      setSendingEmail(false);
    }
  }

  const filteredLogs = trip.activityLog.filter((ev) =>
    filterMember === "all" ? true : ev.actorId === filterMember
  );

  const emailToId = `${idPrefix}-email-to`;
  const emailToErrId = `${idPrefix}-email-to-error`;

  return (
    <div className="space-y-10 pb-6 lg:grid lg:grid-cols-[23rem_1fr] lg:items-start lg:gap-5 lg:space-y-0">
      {/* COMPANIONS & DEVICE IDENTITY CARD */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold tracking-tight text-ink">
              Companions ({trip.members.length})
            </h2>
          </div>
          {canInvite && (
            <span className="rounded-md bg-selected px-2 py-0.5 text-xs font-bold text-accent">
              Code: {trip.inviteCode}
            </span>
          )}
        </div>

        {/* Locked Device Identity Banner */}
        {currentUser && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-selected p-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span
                style={{ backgroundColor: currentUser.color }}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
              >
                {currentUser.initials}
              </span>
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-xs font-bold text-accent">
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>This device</span>
                </p>
                <p className="truncate text-xs font-bold text-ink">
                  {currentUser.name}
                </p>
                {currentUserHasEmail ? (
                  <p className="truncate text-xs text-accent">
                    {currentUser.email}
                  </p>
                ) : (
                  <span className="mt-0.5 inline-flex items-center gap-1 rounded bg-warning-fill px-1.5 py-0.5 text-xs font-bold text-warning">
                    <AlertCircle className="h-2.5 w-2.5" aria-hidden="true" />
                    Email required
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenIdentityModal}
              className="shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-bold text-accent hover:bg-selected"
            >
              Edit profile
            </button>
          </div>
        )}

        {/* INVITE COMPANIONS PANEL (Owner & Editor only) */}
        {canInvite ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-ink">
              Invite companions
            </p>
          </div>

            {/* 2-tab switcher */}
            <div
              role="tablist"
              aria-label="Invitation method"
              className="grid grid-cols-2 gap-1 rounded-lg bg-wash p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inviteTab === "link"}
                onClick={() => setInviteTab("link")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-bold transition ${
                  inviteTab === "link"
                    ? "bg-surface text-accent"
                    : "text-muted hover:text-ink"
                }`}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Invite link</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inviteTab === "email"}
                onClick={() => setInviteTab("email")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-bold transition ${
                  inviteTab === "email"
                    ? "bg-surface text-accent"
                    : "text-muted hover:text-ink"
                }`}
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Email</span>
              </button>
            </div>

            {inviteTab === "link" ? (
              <div className="space-y-2.5">
                <div>
                  <p className="mb-1 text-xs font-semibold text-ink">
                    Invite message preview
                  </p>
                  <div className="whitespace-pre-line break-words rounded-lg bg-wash px-3 py-2.5 text-xs leading-relaxed text-ink">
                    {defaultInviteMsg.body}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <button
                      type="button"
                      onClick={() => void handleCopyMessageAndLink()}
                      className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-white transition ${
                        copiedState === "fail"
                          ? "bg-danger hover:bg-danger"
                          : "bg-accent hover:bg-ink"
                      }`}
                    >
                      {copiedState === "ok" ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {copiedState === "ok"
                          ? "Copied!"
                          : copiedState === "fail"
                            ? "Copy failed"
                            : "Copy message and link"}
                      </span>
                    </button>
                    <span
                      role="status"
                      aria-live="polite"
                      className={`pointer-events-none block pt-1 text-center text-xs font-semibold transition-opacity ${
                        copyStatus ? "opacity-100" : "opacity-0"
                      } ${
                        copiedState === "fail"
                          ? "text-danger"
                          : "text-accent"
                      }`}
                    >
                      {copyStatus}
                    </span>
                  </div>

                  {canWebShare && (
                    <button
                      type="button"
                      onClick={() => void handleNativeShare()}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-xl border border-line bg-surface px-3 py-2 text-xs font-bold text-ink hover:bg-wash"
                    >
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Share…</span>
                    </button>
                  )}
                </div>

                <p className="text-xs leading-relaxed text-muted">
                  Companions open the link and enter their own name and email to
                  join.
                </p>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleEmailInviteSubmit(e)}
                className="space-y-2.5"
              >
                <div>
                  <label
                    htmlFor={emailToId}
                    className="mb-1 block text-xs font-semibold text-ink"
                  >
                    Recipient Email{" "}
                    <span className="text-danger" aria-hidden="true">*</span>
                  </label>
                  <input
                    ref={emailInputRef}
                    id={emailToId}
                    name="recipientEmail"
                    type="email"
                    required
                    autoComplete="email"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={emailToError ? "true" : "false"}
                    aria-describedby={emailToError ? emailToErrId : undefined}
                    value={emailTo}
                    onChange={(e) => {
                      setEmailTo(e.target.value);
                      if (emailToError) setEmailToError(null);
                      if (emailFeedback) setEmailFeedback(null);
                    }}
                    onBlur={() => {
                      if (emailTo.trim().length > 0) {
                        setEmailToError(validateRecipientEmail(emailTo));
                      }
                    }}
                    placeholder="friend@example.com"
                    className="troupe-input w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs outline-none"
                  />
                  {emailToError && (
                    <p
                      id={emailToErrId}
                      className="mt-1 flex items-center gap-1 text-xs font-medium text-danger"
                    >
                      <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{emailToError}</span>
                    </p>
                  )}
                </div>

                <fieldset className="space-y-1">
                  <legend className="text-xs font-semibold text-ink">
                    Access role
                  </legend>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        {
                          value: "editor",
                          label: "Editor",
                          hint: "Can edit itinerary",
                        },
                        {
                          value: "viewer",
                          label: "Viewer",
                          hint: "Read-only view",
                        },
                      ] as const
                    ).map((opt) => {
                      const active = inviteRole === opt.value;
                      return (
                        <label
                          key={opt.value}
                          className={`flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-xs transition ${
                            active
                              ? "border-accent bg-selected text-accent"
                              : "border-line bg-surface text-ink hover:bg-wash"
                          }`}
                        >
                          <input
                            type="radio"
                            name={`${idPrefix}-invite-role`}
                            value={opt.value}
                            checked={active}
                            onChange={() => setInviteRole(opt.value)}
                            className="h-3.5 w-3.5 accent-accent"
                          />
                          <div className="min-w-0">
                            <span className="block font-bold leading-tight">
                              {opt.label}
                            </span>
                            <span className="block text-xs text-muted">
                              {opt.hint}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                <div>
                  <p className="mb-1 text-xs font-semibold text-ink">
                    Email message preview
                  </p>
                  <div className="whitespace-pre-line break-words rounded-lg bg-wash px-3 py-2.5 text-xs leading-relaxed text-ink">
                    {defaultEmailMsgPreview.body}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={sendingEmail || !emailJsEnabled}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-accent py-2 text-xs font-bold text-on-accent hover:bg-ink disabled:opacity-60"
                >
                  {sendingEmail ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                      <span>Sending invite email…</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Send Invite Email</span>
                    </>
                  )}
                </button>

                {!emailJsEnabled && (
                  <p className="text-xs text-warning">
                    Direct email sending is not configured in this environment.
                  </p>
                )}

                {emailFeedback && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`rounded-xl border p-2.5 text-xs font-semibold ${
                      emailFeedback.kind === "success"
                        ? "border-line bg-wash text-accent"
                        : "border-danger/30 bg-danger/10 text-danger"
                    }`}
                  >
                    {emailFeedback.text}
                  </div>
                )}
              </form>
            )}
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-xl border border-line bg-wash p-3 text-xs text-muted">
            <Lock
              className="mt-0.5 h-4 w-4 shrink-0 text-hint"
              aria-hidden="true"
            />
            <div>
              <p className="font-bold text-ink">Inviting companions</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">
                Only trip owners and editors can send invite links or email
                invitations.
              </p>
            </div>
          </div>
        )}

        {/* Read-Only Member List */}
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-muted">
            Members in this trip
          </p>
          {trip.members.map((member) => {
            const isCurrent = member.id === currentUserId;
            return (
              <div
                key={member.id}
                className="flex items-center justify-between gap-2.5 py-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    style={{ backgroundColor: member.color }}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                  >
                    {member.initials}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-ink">
                      {member.name}
                      {isCurrent && (
                        <span className="ml-1.5 rounded bg-accent px-1.5 py-0.5 text-xs font-bold text-on-accent">
                          You
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {member.email || "Email not set"}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-md bg-wash px-2 py-0.5 text-xs font-semibold capitalize text-muted">
                  {member.role}
                </span>
              </div>
            );
          })}
        </div>

        {/* Trip Membership & Owner Controls */}
        {currentUser && (
          <div className="space-y-2 border-t border-line pt-3">
            <p className="text-xs font-bold text-hint">
              This trip
            </p>
            <div className="flex flex-wrap gap-2">
              {(!isOwner || trip.members.length > 1) && (
                <button
                  type="button"
                  onClick={() => onRequestLeaveTrip(trip)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-warning/25 bg-warning-fill px-3 py-2 text-xs font-bold text-warning transition hover:bg-warning-fill"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Leave trip</span>
                </button>
              )}

              {isOwner && (
                <button
                  type="button"
                  onClick={() => onRequestDeleteTrip(trip)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs font-bold text-danger transition hover:bg-danger/10"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete trip</span>
                </button>
              )}
            </div>
            {!isOwner && (
              <p className="text-xs text-hint">
                Only the trip owner can permanently delete this trip.
              </p>
            )}
          </div>
        )}
      </section>

      {/* ACTIVITY LOG / CHANGE HISTORY */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold tracking-tight text-ink">
              History
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {canUndo && (
              <button
                type="button"
                onClick={onUndo}
                className="inline-flex items-center gap-1 rounded-xl border border-line bg-wash px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-selected"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Undo Last</span>
              </button>
            )}
            <select
              aria-label="Filter activity by companion"
              value={filterMember}
              onChange={(e) => setFilterMember(e.target.value)}
              className="rounded-xl border border-line bg-wash px-2.5 py-1.5 text-xs font-semibold text-ink outline-none focus:bg-surface"
            >
              <option value="all">All members</option>
              {trip.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <ol className="divide-y divide-line">
          {filteredLogs.map((ev) => {
            const actor = trip.members.find((m) => m.id === ev.actorId);
            const day = ev.dayId
              ? trip.days.find((d) => d.id === ev.dayId)
              : undefined;

            return (
              <li key={ev.id} className="flex items-start gap-3 py-3">
                <span
                  style={{ backgroundColor: actor?.color ?? "#64748b" }}
                  className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                >
                  {actor?.initials ?? "??"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-ink">
                    <strong className="font-bold">
                      {actor?.name ?? "Companion"}
                    </strong>{" "}
                    <span className="text-ink">{ev.summary}</span>
                  </p>
                  {ev.detail && (
                    <p className="mt-1 rounded-lg bg-wash px-2 py-1 text-xs font-medium text-muted tabular-nums">
                      {ev.detail}
                    </p>
                  )}
                  <div className="mt-1 flex items-center gap-2 text-xs text-hint">
                    <span>{formatRelativeTime(ev.createdAt)}</span>
                    {day && (
                      <span className="rounded bg-wash px-1.5 py-0.5 font-semibold text-muted">
                        Day {day.dayNumber} · {day.city}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
          {filteredLogs.length === 0 && (
            <li className="py-8 text-center text-xs text-hint">
              No activity recorded for this filter yet.
            </li>
          )}
        </ol>
      </section>
    </div>
  );
}
