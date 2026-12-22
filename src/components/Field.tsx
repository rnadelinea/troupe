/** A label above its input, sized so phones don't zoom in on it. */
export function Field({
  label,
  className = "",
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`block min-w-0 text-sm font-semibold text-muted ${className}`}>
      {label}
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

export const FIELD =
  "w-full rounded-lg border border-transparent bg-wash px-3 py-2.5 text-base font-normal text-ink outline-none focus:border-accent";
