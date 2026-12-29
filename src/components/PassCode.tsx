"use client";

import { useMemo } from "react";
import { buildPassCodeModel, isPdf417Thin } from "@/lib/pass-code";
import type { SavedPassCode } from "@/types/trip";

interface PassCodeProps {
  code: Pick<SavedPassCode, "label" | "format" | "modules" | "width" | "height">;
  subtitle?: string;
}

/** Stylized ticket card drawing a saved QR/Aztec/PDF417/DataMatrix synchronously via React SVG. */
export function PassCode({ code, subtitle }: PassCodeProps) {
  const { format, modules, width, height } = code;
  const model = useMemo(
    () => buildPassCodeModel({ format, modules, width, height }),
    [format, modules, width, height]
  );
  const thin = isPdf417Thin({ format, width });
  const kindLabel = format === "QRCode" ? "QR code" : "Barcode";

  return (
    <article className="code-ticket" data-format={format} aria-label={code.label}>
      <div className="code-ticket-strip" aria-hidden="true" />
      <header className="code-ticket-head">
        <h3 className="code-ticket-title">{code.label}</h3>
        {subtitle && <p className="code-ticket-sub">{subtitle}</p>}
      </header>
      <div className="code-ticket-cut" aria-hidden="true">
        <span className="code-ticket-notch left" />
        <span className="code-ticket-notch right" />
      </div>
      <div className="code-ticket-body">
        <div
          className="code-pad"
          data-format={format}
          role="img"
          aria-label={`${kindLabel} for ${code.label}`}
        >
          {model ? (
            <svg
              viewBox={`0 0 ${model.vbW} ${model.vbH}`}
              shapeRendering={model.stylizedQr ? "geometricPrecision" : "crispEdges"}
            >
              <rect width={model.vbW} height={model.vbH} fill="var(--code-paper, #fff)" />
              {model.finderRings.map((d, i) => (
                <path key={`r-${i}`} fill="var(--code-ink, #1b2230)" fillRule="evenodd" d={d} />
              ))}
              {model.finderCenters.map((c, i) => (
                <rect
                  key={`c-${i}`}
                  x={c.x}
                  y={c.y}
                  width={3}
                  height={3}
                  rx={0.9}
                  fill="var(--code-ink, #1b2230)"
                />
              ))}
              {model.rects.map((r, i) => (
                <rect
                  key={i}
                  x={r.x}
                  y={r.y}
                  width={r.w}
                  height={r.h}
                  rx={r.rx}
                  fill="var(--code-ink, #1b2230)"
                />
              ))}
            </svg>
          ) : (
            <p className="code-hint">This code couldn’t be drawn.</p>
          )}
        </div>
        {thin && <p className="code-hint">Turn your phone sideways</p>}
      </div>
    </article>
  );
}
