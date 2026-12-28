/** Triggers a browser file download and revokes the object URL after a delay long enough for mobile Safari. */
export function downloadBlob(blob: Blob, filename: string, revokeDelayMs = 60_000): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), revokeDelayMs);
}
