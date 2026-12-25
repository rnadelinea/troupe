/** Three jumping dots, for anything that is loading. Give it a label only when no words beside it say so */
export function Dots({ label }: { label?: string }) {
  return (
    <svg className="dots" viewBox="0 8 96 72" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      <circle cx="18" cy="51" r="11" />
      <circle cx="48" cy="51" r="11" />
      <circle cx="78" cy="51" r="11" />
    </svg>
  );
}
