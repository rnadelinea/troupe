"use client";

import { memo, useContext, useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronRight,
  Copy,
  Link2,
  Loader2,
  Lock,
  Mail,
  Send,
  Share2,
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
import { CoverCountry } from "@/components/CoverFlag";
import { MemberSheet, type MemberActions } from "@/components/MemberSheet";
import { ModalSheet } from "@/components/ModalSheet";
import type { MemberRole, Trip, TripMember } from "@/types/trip";

const LOGS = 8;

type InviteTab = "link" | "email";

interface ActivityTabProps extends MemberActions {
  trip: Trip;
  currentUserId: string;
  isOwner: boolean;
  canUndo: boolean;
  onLogEmailInvite: (
    email: string,
    role: Exclude<MemberRole, "owner">
  ) => void;
  onUndo: () => void;
  onBeforeCopyInvite?: () => string;
  canShare: boolean;
  /** Members with this trip open right now */
  online?: string[];
  /** People sign in, so an invite link can be turned off */
  accounts: boolean;
  onResetInvite: () => void;
  /** Left out when the owner is the only one here */
  onLeave?: () => void;
}

export const ActivityTab = memo(function ActivityTab({
  trip,
  currentUserId,
  isOwner,
  canUndo,
  onLogEmailInvite,
  onUndo,
  onBeforeCopyInvite,
  canShare,
  online = [],
  accounts,
  onChangeRole,
  onMakeOwner,
  onRemove,
  onResetInvite,
  onLeave,
}: ActivityTabProps) {
  const idPrefix = useId();
  const country = useContext(CoverCountry);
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
  const [shownLogs, setShownLogs] = useState(LOGS);

  const [managed, setManaged] = useState<TripMember | null>(null);
  const [managing, setManaging] = useState(false);
  const [resetting, setResetting] = useState(false);

  const emailJsEnabled = isEmailJsConfigured();

  const currentUser =
    trip.members.find((m) => m.id === currentUserId) ?? trip.members[0];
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
    const finalUrl = buildInviteUrl(code, { country });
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
    const finalUrl = buildInviteUrl(code, { country });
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
        tripPlaces: trip.subtitle,
        country,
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

  const emailToId = `${idPrefix}-email-to`;
  const emailToErrId = `${idPrefix}-email-to-error`;

  /** Someone no longer here is only named in the history */
  const nameOf = (id: string) =>
    trip.members.find((m) => m.id === id)?.name ??
    trip.activityLog.find((ev) =>
      ev.actionType === "member_removed" ? ev.memberId === id : ev.actionType === "member_left" && ev.actorId === id
    )?.entityTitle ??
    "Someone";

  return (
    <div className="space-y-10 pb-6 lg:grid lg:grid-cols-[23rem_1fr] lg:items-start lg:gap-5 lg:space-y-0">
      {/* COMPANIONS & DEVICE IDENTITY CARD */}
      <section className="space-y-4">
        {/* INVITE COMPANIONS PANEL (Owner & Editor only) */}
        {canInvite ? (
        <div className="space-y-3">
            {/* Only a choice once email is set up */}
            {emailJsEnabled && <div
              role="tablist"
              aria-label="Invitation method"
              className="grid grid-cols-2 gap-1 rounded-lg bg-wash p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inviteTab === "link"}
                onClick={() => setInviteTab("link")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-sm font-medium transition ${
                  inviteTab === "link"
                    ? "bg-surface text-accent"
                    : "text-muted hover:text-ink"
                }`}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Link</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inviteTab === "email"}
                onClick={() => setInviteTab("email")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-sm font-medium transition ${
                  inviteTab === "email"
                    ? "bg-surface text-accent"
                    : "text-muted hover:text-ink"
                }`}
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Email</span>
              </button>
            </div>}

            {inviteTab === "link" ? (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <button
                      type="button"
                      disabled={!canShare}
                      onClick={() => void handleCopyMessageAndLink()}
                      className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition disabled:opacity-40 ${
                        copiedState === "fail"
                          ? "bg-danger text-white"
                          : "bg-accent text-on-accent hover:bg-ink"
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
                            : "Copy invite"}
                      </span>
                    </button>
                    <span
                      role="status"
                      aria-live="polite"
                      className="sr-only"
                    >
                      {copyStatus}
                    </span>
                  </div>

                  {canWebShare && (
                    <button
                      type="button"
                      disabled={!canShare}
                      onClick={() => void handleNativeShare()}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink hover:bg-wash"
                    >
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Share</span>
                    </button>
                  )}
                </div>

                {copiedState === "fail" && (
                  <input
                    readOnly
                    aria-label="Invite link"
                    className="sheet-field w-full"
                    value={buildInviteUrl(trip.syncKey ?? trip.inviteCode, { country })}
                    onFocus={(e) => e.target.select()}
                  />
                )}
                {!canShare && (
                  <p className="text-sm text-muted">Connect to the internet to invite people</p>
                )}
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleEmailInviteSubmit(e)}
                className="space-y-2.5"
              >
                <div>
                  <label
                    htmlFor={emailToId}
                    className="mb-1 block text-sm font-medium text-ink"
                  >
                    Email{" "}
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
                    className="troupe-input w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none"
                  />
                  {emailToError && (
                    <p
                      id={emailToErrId}
                      className="mt-1 flex items-center gap-1 text-sm font-medium text-danger"
                    >
                      <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{emailToError}</span>
                    </p>
                  )}
                </div>

                <fieldset className="space-y-1">
                  <legend className="text-sm font-medium text-ink">
                    Can
                  </legend>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        {
                          value: "editor",
                          label: "Editor",
                          hint: "Plan together",
                        },
                        {
                          value: "viewer",
                          label: "Viewer",
                          hint: "Look only",
                        },
                      ] as const
                    ).map((opt) => {
                      const active = inviteRole === opt.value;
                      return (
                        <label
                          key={opt.value}
                          className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-sm transition ${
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
                            <span className="block font-medium leading-tight">
                              {opt.label}
                            </span>
                            <span className="block text-sm text-muted">
                              {opt.hint}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                <button
                  type="submit"
                  disabled={sendingEmail || !emailJsEnabled}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent py-2 text-sm font-medium text-on-accent hover:bg-ink disabled:opacity-60"
                >
                  {sendingEmail ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                      <span>Sending…</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Send</span>
                    </>
                  )}
                </button>

                {emailFeedback && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`rounded-lg border p-2.5 text-sm font-medium ${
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
          <div className="flex items-start gap-2.5 rounded-lg border border-line bg-wash p-3 text-sm text-muted">
            <Lock
              className="mt-0.5 h-4 w-4 shrink-0 text-hint"
              aria-hidden="true"
            />
            <div>
              <p>You can only view this trip. Owners and editors can change it and invite people</p>
            </div>
          </div>
        )}

        {/* Members. The owner can tap anyone else */}
        <div className="space-y-1.5">
          {trip.members.map((member) => {
            const isCurrent = member.id === currentUserId;
            const manage = isOwner && !isCurrent;
            const Row = manage ? "button" : "div";
            return (
              <Row
                key={member.id}
                {...(manage && {
                  type: "button" as const,
                  "aria-haspopup": "dialog" as const,
                  onClick: () => {
                    setManaged(member);
                    setManaging(true);
                  },
                })}
                className="flex w-full items-center justify-between gap-2.5 py-2 text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    style={{ backgroundColor: member.color }}
                    data-online={online.includes(member.id) ? "" : undefined}
                    className="member-mark inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                  >
                    {member.initials}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">
                      {member.name}
                      {isCurrent && (
                        <span className="font-normal text-muted"> (you)</span>
                      )}
                      {online.includes(member.id) && <span className="sr-only"> (here now)</span>}
                    </p>
                  </div>
                </div>
                <span className="flex shrink-0 items-center gap-1 text-sm capitalize text-muted">
                  {member.role}
                  {manage && <ChevronRight className="h-4 w-4" aria-hidden="true" />}
                </span>
              </Row>
            );
          })}
        </div>

        {((isOwner && accounts) || onLeave) && (
          <div className="flex flex-wrap items-center justify-between gap-x-5">
            {isOwner && accounts && (
              <button type="button" className="min-h-11 text-sm font-medium text-accent" onClick={() => setResetting(true)}>
                Reset invite link
              </button>
            )}
            {onLeave && (
              <button type="button" className="min-h-11 text-sm font-medium text-danger" onClick={onLeave}>
                Leave trip
              </button>
            )}
          </div>
        )}

        <MemberSheet
          trip={trip}
          member={managed}
          open={managing && isOwner}
          accounts={accounts}
          onClose={() => setManaging(false)}
          onChangeRole={onChangeRole}
          onMakeOwner={onMakeOwner}
          onRemove={onRemove}
        />
        <ModalSheet
          open={resetting}
          onClose={() => setResetting(false)}
          title="Reset the invite link?"
          footer={
            <>
              <button type="button" autoFocus onClick={() => setResetting(false)} className="secondary flex-1">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetInvite();
                  setResetting(false);
                }}
                className="primary flex-1"
              >
                Reset
              </button>
            </>
          }
        >
          <p>Links you already sent stop working. Everyone in the trip stays in it.</p>
        </ModalSheet>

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
                className="text-sm font-medium text-accent"
              >
                <span>Undo</span>
              </button>
            )}
          </div>
        </div>

        <ol className="space-y-3">
          {trip.activityLog.slice(0, shownLogs).map((ev) => (
            <li key={ev.id} className="text-sm leading-5">
              <p>
                {nameOf(ev.actorId)}{" "}
                {ev.summary.charAt(0).toLowerCase() + ev.summary.slice(1)}
              </p>
              <p className="text-muted">
                {[formatRelativeTime(ev.createdAt), ev.detail].filter(Boolean).join(", ")}
              </p>
            </li>
          ))}
          {trip.activityLog.length === 0 && <li className="text-muted">No changes yet</li>}
        </ol>
        {trip.activityLog.length > shownLogs && (
          <button
            type="button"
            className="min-h-10 text-sm font-medium text-accent"
            onClick={() => setShownLogs((n) => n + 20)}
          >
            Show more
          </button>
        )}
      </section>
    </div>
  );
});
