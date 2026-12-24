import type { ReactNode } from "react";

/** The address Google's sign-in screen gives too (firebase.json) */
const CONTACT = "rnadelinea09@gmail.com";

/** The app is served from a folder, and these pages work without it running */
export const legalHref = (page: "" | "privacy/" | "terms/") => `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/${page}`;

export const ContactLink = () => <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;

/** Privacy and terms: plain pages anyone can read without signing in */
export function Legal({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="legal">
      <a href={legalHref("")}>Open Troupe</a>
      <h1>{title}</h1>
      <p className="legal-date">Last updated {updated}</p>
      {children}
    </main>
  );
}
