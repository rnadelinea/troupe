/**
 * What was last copied. Throws when the browser or the person doesn't allow it.
 * An iPhone app may copy a link as a link only, which readText() gives as nothing.
 */
export async function copiedText(): Promise<string> {
  const { clipboard } = navigator;
  if (!clipboard?.read) return clipboard.readText();
  for (const item of await clipboard.read()) {
    for (const type of ["text/plain", "text/uri-list"]) {
      if (!item.types.includes(type)) continue;
      const text = (await (await item.getType(type)).text()).trim();
      if (text) return text;
    }
  }
  return "";
}
