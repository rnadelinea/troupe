"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  History,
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
  Users,
} from "lucide-react";
import {
  buildGmailComposeUrl,
  buildInviteMessage,
  buildInviteUrl,
  buildMailtoUrl,
  copyTextToClipboard,
  ensureInviteUrlInMessage,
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
    role: Exclude<MemberRole, "owner">,
    method: "emailjs" | "mail_app" | "gmail"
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
  const [inviteMessageDraft, setInviteMessageDraft] = useState("");
  const [inviteMessageEdited, setInviteMessageEdited] = useState(false);

  const [emailTo, setEmailTo] = useState("");
  const [emailToError, setEmailToError] = useState<string | null>(null);
  const [inviteRole, setInviteRole] =
    useState<Exclude<MemberRole, "owner">>("editor");
  const [emailMessageDraft, setEmailMessageDraft] = useState("");
  const [emailMessageEdited, setEmailMessageEdited] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<{
    kind: "success" | "error";
    text: string;
    fallback?: {
      mailtoUrl: string;
      gmailUrl: string;
      email: string;
      role: Exclude<MemberRole, "owner">;
    };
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

  useEffect(() => {
    if (!inviteMessageEdited) {
      setInviteMessageDraft(defaultInviteMsg.body);
    }
  }, [defaultInviteMsg.body, inviteMessageEdited]);

  useEffect(() => {
    if (!emailMessageEdited) {
      setEmailMessageDraft(defaultInviteMsg.shareText);
    }
  }, [defaultInviteMsg.shareText, emailMessageEdited]);

  // Reset customized drafts when switching trips
  useEffect(() => {
    setInviteMessageEdited(false);
    setEmailMessageEdited(false);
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
    const fullText = ensureInviteUrlInMessage(inviteMessageDraft, finalUrl);
    const ok = await copyTextToClipboard(fullText);
    reportCopyResult(ok);
  }

  async function handleNativeShare() {
    if (typeof navigator === "undefined" || !navigator.share) return;
    const code = onBeforeCopyInvite ? onBeforeCopyInvite() : trip.inviteCode;
    const finalUrl = buildInviteUrl(code);
    const textWithoutJoinUrl = inviteMessageDraft
      .replace(/https?:\/\/[^\s]*\?[^\s]*\bjoin=[^\s]+/gi, "")
      .trim();
    try {
      await navigator.share({
        title: defaultInviteMsg.subject,
        text: textWithoutJoinUrl || defaultInviteMsg.shareText,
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
    const fullBody = ensureInviteUrlInMessage(
      emailMessageDraft,
      finalInviteUrl
    );
    const mailtoUrl = buildMailtoUrl(
      trimmedEmail,
      defaultInviteMsg.subject,
      fullBody
    );
    const gmailUrl = buildGmailComposeUrl(
      trimmedEmail,
      defaultInviteMsg.subject,
      fullBody
    );
    return {
      trimmedEmail,
      code,
      finalInviteUrl,
      fullBody,
      mailtoUrl,
      gmailUrl,
    };
  }

  async function handleEmailInviteSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (sendingEmail) return;
    setEmailFeedback(null);

    const payload = prepareEmailInvitePayload();
    if (!payload) return;

    if (!emailJsEnabled) {
      window.location.href = payload.mailtoUrl;
      onLogEmailInvite(payload.trimmedEmail, inviteRole, "mail_app");
      setEmailFeedback({
        kind: "success",
        text: `Opened email draft for ${payload.trimmedEmail} with your invite link.`,
        fallback: {
          mailtoUrl: payload.mailtoUrl,
          gmailUrl: payload.gmailUrl,
          email: payload.trimmedEmail,
          role: inviteRole,
        },
      });
      return;
    }

    setSendingEmail(true);
    try {
      const result = await sendInviteEmailViaEmailJs({
        toEmail: payload.trimmedEmail,
        inviterName: currentUser?.name || "Trip Owner",
        inviterEmail: currentUser?.email || "",
        tripTitle: trip.title,
        tripDates: formatTripDateRange(trip.startDate, trip.endDate),
        inviteUrl: payload.finalInviteUrl,
        inviteCode: payload.code,
        role: inviteRole,
        subject: defaultInviteMsg.subject,
        message: payload.fullBody,
      });

      if (result.ok) {
        onLogEmailInvite(payload.trimmedEmail, inviteRole, "emailjs");
        setEmailTo("");
        setEmailFeedback({
          kind: "success",
          text: `Invite email sent to ${payload.trimmedEmail}!`,
        });
      } else {
        setEmailFeedback({
          kind: "error",
          text: `Couldn't send automatically (${result.error}). You can open it in your email app or Gmail below.`,
          fallback: {
            mailtoUrl: payload.mailtoUrl,
            gmailUrl: payload.gmailUrl,
            email: payload.trimmedEmail,
            role: inviteRole,
          },
        });
      }
    } finally {
      setSendingEmail(false);
    }
  }

  function handleOpenMailFallback(method: "mail_app" | "gmail") {
    setEmailFeedback(null);
    const payload = prepareEmailInvitePayload();
    if (!payload) return;

    if (method === "gmail") {
      window.open(payload.gmailUrl, "_blank", "noopener,noreferrer");
      onLogEmailInvite(payload.trimmedEmail, inviteRole, "gmail");
      setEmailFeedback({
        kind: "success",
        text: `Opened Gmail compose for ${payload.trimmedEmail} with your invite link.`,
      });
    } else {
      window.location.href = payload.mailtoUrl;
      onLogEmailInvite(payload.trimmedEmail, inviteRole, "mail_app");
      setEmailFeedback({
        kind: "success",
        text: `Opened email draft for ${payload.trimmedEmail} with your invite link.`,
      });
    }
  }

  const filteredLogs = trip.activityLog.filter((ev) =>
    filterMember === "all" ? true : ev.actorId === filterMember
  );

  const linkMessageId = `${idPrefix}-link-message`;
  const emailToId = `${idPrefix}-email-to`;
  const emailToErrId = `${idPrefix}-email-to-error`;
  const emailMsgId = `${idPrefix}-email-message`;

  return (
    <div className="space-y-4 pb-24 lg:grid lg:grid-cols-[23rem_1fr] lg:items-start lg:gap-5 lg:space-y-0 lg:pb-8">
      {/* COMPANIONS & DEVICE IDENTITY CARD */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900">
              Trip Companions ({trip.members.length})
            </h2>
          </div>
          {isOwner && (
            <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-800">
              Code: {trip.inviteCode}
            </span>
          )}
        </div>

        {/* Locked Device Identity Banner */}
        {currentUser && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 p-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span
                style={{ backgroundColor: currentUser.color }}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
              >
                {currentUser.initials}
              </span>
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-teal-800">
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>This device</span>
                </p>
                <p className="truncate text-xs font-extrabold text-slate-900">
                  {currentUser.name}
                </p>
                {currentUserHasEmail ? (
                  <p className="truncate text-[10px] text-teal-800/80">
                    {currentUser.email}
                  </p>
                ) : (
                  <span className="mt-0.5 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">
                    <AlertCircle className="h-2.5 w-2.5" aria-hidden="true" />
                    Email required
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenIdentityModal}
              className="shrink-0 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-teal-800 hover:bg-teal-50"
            >
              Edit Profile
            </button>
          </div>
        )}

        {/* OWNER-ONLY INVITE PANEL */}
        {isOwner ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800">
                Invite Companions
              </p>
              <span className="rounded-full bg-teal-700/10 px-2 py-0.5 text-[10px] font-bold text-teal-800">
                Owner only
              </span>
            </div>

            {/* 2-tab switcher */}
            <div
              role="tablist"
              aria-label="Invitation method"
              className="grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inviteTab === "link"}
                onClick={() => setInviteTab("link")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] font-bold transition ${
                  inviteTab === "link"
                    ? "bg-white text-teal-800 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Invite Link</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inviteTab === "email"}
                onClick={() => setInviteTab("email")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] font-bold transition ${
                  inviteTab === "email"
                    ? "bg-white text-teal-800 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Invite via Email</span>
              </button>
            </div>

            {inviteTab === "link" ? (
              <div className="space-y-2.5">
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label
                      htmlFor={linkMessageId}
                      className="text-[11px] font-semibold text-slate-700"
                    >
                      Invite message (sent with link)
                    </label>
                    {inviteMessageEdited && (
                      <button
                        type="button"
                        onClick={() => {
                          setInviteMessageEdited(false);
                          setInviteMessageDraft(defaultInviteMsg.body);
                        }}
                        className="text-[10px] font-bold text-teal-700 hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <textarea
                    id={linkMessageId}
                    name="inviteLinkMessage"
                    rows={5}
                    value={inviteMessageDraft}
                    onChange={(e) => {
                      setInviteMessageEdited(true);
                      setInviteMessageDraft(e.target.value);
                    }}
                    className="troupe-input w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] leading-relaxed text-slate-700 outline-none"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <button
                      type="button"
                      onClick={() => void handleCopyMessageAndLink()}
                      className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-white transition ${
                        copiedState === "fail"
                          ? "bg-rose-600 hover:bg-rose-700"
                          : "bg-teal-700 hover:bg-teal-800"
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
                            : "Copy Message & Link"}
                      </span>
                    </button>
                    <span
                      role="status"
                      aria-live="polite"
                      className={`pointer-events-none block pt-1 text-center text-[10px] font-semibold transition-opacity ${
                        copyStatus ? "opacity-100" : "opacity-0"
                      } ${
                        copiedState === "fail"
                          ? "text-rose-700"
                          : "text-teal-700"
                      }`}
                    >
                      {copyStatus}
                    </span>
                  </div>

                  {canWebShare && (
                    <button
                      type="button"
                      onClick={() => void handleNativeShare()}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                    >
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Share…</span>
                    </button>
                  )}
                </div>

                <p className="text-[10px] leading-relaxed text-slate-500">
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
                    className="mb-1 block text-[11px] font-semibold text-slate-700"
                  >
                    Recipient Email{" "}
                    <span className="text-rose-600" aria-hidden="true">*</span>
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
                    className="troupe-input w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none"
                  />
                  {emailToError && (
                    <p
                      id={emailToErrId}
                      className="mt-1 flex items-center gap-1 text-[10px] font-medium text-rose-700"
                    >
                      <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{emailToError}</span>
                    </p>
                  )}
                </div>

                <fieldset className="space-y-1">
                  <legend className="text-[11px] font-semibold text-slate-700">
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
                          className={`flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-[11px] transition ${
                            active
                              ? "border-teal-600 bg-teal-50/70 text-teal-900"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <input
                            type="radio"
                            name={`${idPrefix}-invite-role`}
                            value={opt.value}
                            checked={active}
                            onChange={() => setInviteRole(opt.value)}
                            className="h-3.5 w-3.5 accent-teal-700"
                          />
                          <div className="min-w-0">
                            <span className="block font-bold leading-tight">
                              {opt.label}
                            </span>
                            <span className="block text-[9px] text-slate-500">
                              {opt.hint}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label
                      htmlFor={emailMsgId}
                      className="text-[11px] font-semibold text-slate-700"
                    >
                      Personal message
                    </label>
                    {emailMessageEdited && (
                      <button
                        type="button"
                        onClick={() => {
                          setEmailMessageEdited(false);
                          setEmailMessageDraft(defaultInviteMsg.shareText);
                        }}
                        className="text-[10px] font-bold text-teal-700 hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <textarea
                    id={emailMsgId}
                    name="inviteEmailMessage"
                    rows={3}
                    value={emailMessageDraft}
                    onChange={(e) => {
                      setEmailMessageEdited(true);
                      setEmailMessageDraft(e.target.value);
                    }}
                    className="troupe-input w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] leading-relaxed text-slate-700 outline-none"
                  />
                  <p className="mt-1 text-[10px] text-slate-500">
                    The personalized invite link is automatically included in
                    the email.
                  </p>
                </div>

                {emailJsEnabled ? (
                  <>
                    <button
                      type="submit"
                      disabled={sendingEmail}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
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
                    <div className="flex items-center justify-center gap-3 text-[10px] font-semibold text-slate-500">
                      <button
                        type="button"
                        onClick={() => handleOpenMailFallback("mail_app")}
                        className="hover:text-teal-700 hover:underline"
                      >
                        Open in Email App
                      </button>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => handleOpenMailFallback("gmail")}
                        className="inline-flex items-center gap-0.5 hover:text-teal-700 hover:underline"
                      >
                        <span>Gmail</span>
                        <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-700 py-2 text-xs font-bold text-white hover:bg-teal-800"
                      >
                        <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Send via Email App</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenMailFallback("gmail")}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <span>Gmail</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>

                    <details className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] text-slate-600">
                      <summary className="cursor-pointer font-semibold text-slate-700">
                        Want 1-click in-app email sending?
                      </summary>
                      <p className="mt-1.5 leading-relaxed text-slate-500">
                        Configure EmailJS by setting these build environment
                        variables (or GitHub repo Variables):{" "}
                        <code className="rounded bg-slate-100 px-1 py-0.5">
                          NEXT_PUBLIC_EMAILJS_SERVICE_ID
                        </code>
                        ,{" "}
                        <code className="rounded bg-slate-100 px-1 py-0.5">
                          NEXT_PUBLIC_EMAILJS_TEMPLATE_ID
                        </code>
                        , and{" "}
                        <code className="rounded bg-slate-100 px-1 py-0.5">
                          NEXT_PUBLIC_EMAILJS_PUBLIC_KEY
                        </code>
                        .
                      </p>
                    </details>
                  </div>
                )}

                {emailFeedback && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`rounded-xl border p-2.5 text-[11px] ${
                      emailFeedback.kind === "success"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                        : "border-rose-200 bg-rose-50 text-rose-900"
                    }`}
                  >
                    <p className="font-semibold">{emailFeedback.text}</p>
                    {emailFeedback.fallback && (
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        <a
                          href={emailFeedback.fallback.mailtoUrl}
                          onClick={() => {
                            if (emailFeedback.fallback) {
                              onLogEmailInvite(
                                emailFeedback.fallback.email,
                                emailFeedback.fallback.role,
                                "mail_app"
                              );
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-slate-800 border border-slate-200 hover:bg-slate-50"
                        >
                          <Mail className="h-3 w-3" aria-hidden="true" />
                          <span>Open Email App</span>
                        </a>
                        <a
                          href={emailFeedback.fallback.gmailUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            if (emailFeedback.fallback) {
                              onLogEmailInvite(
                                emailFeedback.fallback.email,
                                emailFeedback.fallback.role,
                                "gmail"
                              );
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-slate-800 border border-slate-200 hover:bg-slate-50"
                        >
                          <span>Open Gmail</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </form>
            )}
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
            <Lock
              className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
              aria-hidden="true"
            />
            <div>
              <p className="font-bold text-slate-700">Inviting companions</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                Only the trip owner can send invite links or email invitations
                for this trip.
              </p>
            </div>
          </div>
        )}

        {/* Read-Only Member List */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-slate-500">
            Members in this trip
          </p>
          {trip.members.map((member) => {
            const isCurrent = member.id === currentUserId;
            return (
              <div
                key={member.id}
                className={`flex items-center justify-between gap-2.5 rounded-xl border p-2.5 ${
                  isCurrent
                    ? "border-teal-300 bg-teal-50/40"
                    : "border-slate-200/80 bg-white"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    style={{ backgroundColor: member.color }}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                  >
                    {member.initials}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-900">
                      {member.name}
                      {isCurrent && (
                        <span className="ml-1.5 rounded bg-teal-700 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          You
                        </span>
                      )}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {member.email || "Email not set"}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold capitalize text-slate-600">
                  {member.role}
                </span>
              </div>
            );
          })}
        </div>

        {/* Trip Membership & Owner Controls */}
        {currentUser && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
              Trip Controls
            </p>
            <div className="flex flex-wrap gap-2">
              {(!isOwner || trip.members.length > 1) && (
                <button
                  type="button"
                  onClick={() => onRequestLeaveTrip(trip)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-bold text-amber-900 transition hover:bg-amber-100"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Leave Trip</span>
                </button>
              )}

              {isOwner && (
                <button
                  type="button"
                  onClick={() => onRequestDeleteTrip(trip)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete Trip</span>
                </button>
              )}
            </div>
            {!isOwner && (
              <p className="text-[10px] text-slate-400">
                Only the trip owner can permanently delete this trip.
              </p>
            )}
          </div>
        )}
      </section>

      {/* ACTIVITY LOG / CHANGE HISTORY */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900">
              Activity Log &amp; History
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {canUndo && (
              <button
                type="button"
                onClick={onUndo}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Undo Last</span>
              </button>
            )}
            <select
              aria-label="Filter activity by companion"
              value={filterMember}
              onChange={(e) => setFilterMember(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:bg-white"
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

        <ol className="divide-y divide-slate-100">
          {filteredLogs.map((ev) => {
            const actor = trip.members.find((m) => m.id === ev.actorId);
            const day = ev.dayId
              ? trip.days.find((d) => d.id === ev.dayId)
              : undefined;

            return (
              <li key={ev.id} className="flex items-start gap-3 py-3">
                <span
                  style={{ backgroundColor: actor?.color ?? "#64748b" }}
                  className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                >
                  {actor?.initials ?? "??"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-900">
                    <strong className="font-bold">
                      {actor?.name ?? "Companion"}
                    </strong>{" "}
                    <span className="text-slate-700">{ev.summary}</span>
                  </p>
                  {ev.detail && (
                    <p className="mt-1 rounded-lg bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 tabular-nums">
                      {ev.detail}
                    </p>
                  )}
                  <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-400">
                    <span>{formatRelativeTime(ev.createdAt)}</span>
                    {day && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-500">
                        Day {day.dayNumber} · {day.city}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
          {filteredLogs.length === 0 && (
            <li className="py-8 text-center text-xs text-slate-400">
              No activity recorded for this filter yet.
            </li>
          )}
        </ol>
      </section>
    </div>
  );
}
