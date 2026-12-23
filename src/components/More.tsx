import { ChevronDown } from "lucide-react";

/** A section that opens on tap, with what's inside summed up beside its name. */
export function More({
  label,
  value,
  hideValueWhenOpen = false,
  children,
}: {
  label: string;
  value?: string;
  hideValueWhenOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className={hideValueWhenOpen ? "more group/summary" : "more"}>
      <summary>
        {label}
        {value && <span className={hideValueWhenOpen ? "group-open/summary:hidden" : undefined}>{value}</span>}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="more-body">{children}</div>
    </details>
  );
}
