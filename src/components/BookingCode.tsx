import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

/** A booking code that copies itself */
export function BookingCode({ value }: { value: string }) {
  const code = useRef<HTMLSpanElement>(null);
  const [status, setStatus] = useState<"copied" | "manual" | null>(null);
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(null), status === "manual" ? 4500 : 1800);
    return () => clearTimeout(timer);
  }, [status]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      const selection = window.getSelection();
      if (selection && code.current) selection.selectAllChildren(code.current);
      setStatus("manual");
    }
  }
  return (
    <button
      type="button"
      className="booking-ref"
      title="Copy booking code"
      onClick={() => void copy()}
    >
      <small className={status === "manual" ? undefined : "sr-only"} role="status">
        {status === "manual" ? "Copy manually" : status === "copied" ? "Copied" : "Copy booking code"}
      </small>
      <b>
        <span ref={code}>{value}</span>
        {status === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </b>
    </button>
  );
}
