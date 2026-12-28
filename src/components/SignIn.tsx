"use client";

import { useEffect, useState } from "react";
import { Dots } from "@/components/Dots";
import { legalHref } from "@/components/Legal";
import { Welcome } from "@/components/Welcome";
import {
  formatAuthError,
  signInWithGoogle,
  toAuthSummary,
  type FirebaseAuthSummary,
} from "@/lib/firebase";
import { copyTextToClipboard } from "@/lib/invite";

function GoogleIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

/** Google refuses to sign anyone in inside another app's own browser, where links from a chat open */
const inOtherApp = () =>
  /FBAN|FBAV|FB_IAB|Instagram|Messenger|\bLine\/|MicroMessenger|TikTok|musical_ly|Snapchat|; wv\)/i.test(navigator.userAgent);

/** Stands in front of the whole app until there's a Google account */
export function SignIn({ invited, onSignedIn }: {
  /** They followed an invite link */
  invited: boolean;
  onSignedIn: (user: FirebaseAuthSummary, linked: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Read after the first paint: the page is built without a browser
  const [stuck, setStuck] = useState(false);
  useEffect(() => setStuck(inOtherApp()), []);

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      const { user, linked } = await signInWithGoogle();
      onSignedIn(toAuthSummary(user), linked);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Welcome>
      {invited && <p className="text-sm text-muted">Sign in to open your invite</p>}
      {stuck && (
        <>
          <p className="text-sm">Google sign-in doesn’t work inside this app. Open the link in Safari or Chrome.</p>
          <button
            type="button"
            className="primary w-full"
            onClick={() => void copyTextToClipboard(location.href).then((ok) => {
              if (ok) {
                setError(null);
                setCopied(true);
              } else {
                setError("Couldn’t copy. Use this app’s menu to open the page in your browser.");
              }
            })}
          >
            {copied ? "Link copied" : "Copy link"}
          </button>
        </>
      )}
      <button type="button" className="secondary w-full" disabled={busy} onClick={() => void signIn()}>
        {busy ? <Dots /> : <GoogleIcon />}
        <span>Continue with Google</span>
      </button>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <p className="legal-links">
        By continuing, you agree to the <a href={legalHref("terms/")}>terms</a> and{" "}
        <a href={legalHref("privacy/")}>privacy policy</a>.
      </p>
    </Welcome>
  );
}
