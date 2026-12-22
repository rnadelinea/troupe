import { ChevronDown } from "lucide-react";

/** A section that opens on tap, with what's inside summed up beside its name. */
export function More({
  label,
  value,
  children,
}: {
  label: string;
  value?: string;
  children: React.ReactNode;
}) {
  return (
    <details className="more">
      <summary>
        {label}
        {value && <span>{value}</span>}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="more-body">{children}</div>
    </details>
  );
}
