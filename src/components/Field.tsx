/** One row of a group: its label on the left, its control on the right. */
export function Field({
  label,
  aside,
  className = "",
  children,
}: {
  label: string;
  /** Something short beside the label, e.g. when a stop ends */
  aside?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`cell ${className}`}>
      <span className="cell-label">
        {label}
        {aside}
      </span>
      {children}
    </label>
  );
}

export const FIELD = "sheet-field w-full";
