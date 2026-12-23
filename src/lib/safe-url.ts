/** The link if it opens a web page. Links in a shared trip or an imported file can hold anything,
 * and one starting with javascript: would run as this app. */
export function safeUrl(raw: string | null | undefined): string | undefined {
  try {
    const url = new URL((raw ?? "").trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}
