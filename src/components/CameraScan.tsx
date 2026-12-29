"use client";

import { useEffect, useRef, useState } from "react";
import { scanPassCodesFromImageData, type ScannedPassCode } from "@/lib/scan";

interface CameraScanProps {
  active: boolean;
  onDetected: (codes: ScannedPassCode[]) => void;
  onFallbackPhoto: () => void;
}

/** Rear-camera barcode viewfinder, reading ~5 frames/sec and stopping on hide or close. */
export function CameraScan({ active, onDetected, onFallbackPhoto }: CameraScanProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const runRef = useRef(0);
  const [denied, setDenied] = useState(false);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  useEffect(() => {
    if (!active) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    const stop = () => {
      runRef.current++;
      if (timer) clearTimeout(timer);
      timer = null;
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    const start = async () => {
      if (document.visibilityState !== "visible") return;
      stop();
      const myRun = runRef.current;
      try {
        const nextStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        // Drop stream immediately if closed, restarted, or hidden during the prompt
        if (runRef.current !== myRun || document.visibilityState !== "visible") {
          nextStream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = nextStream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }
        setDenied(false);

        const tick = async () => {
          if (runRef.current !== myRun || !stream) return;
          const v = videoRef.current;
          if (v && ctx && v.readyState >= 2 && v.videoWidth > 0) {
            const side = Math.min(v.videoWidth, v.videoHeight);
            const sx = Math.floor((v.videoWidth - side) / 2);
            const sy = Math.floor((v.videoHeight - side) / 2);
            const target = Math.min(side, 720);
            canvas.width = target;
            canvas.height = target;
            ctx.drawImage(v, sx, sy, side, side, 0, 0, target, target);
            const image = ctx.getImageData(0, 0, target, target);
            const found = await scanPassCodesFromImageData(image).catch(() => []);
            if (runRef.current === myRun && found.length > 0) {
              stop();
              onDetectedRef.current(found);
              return;
            }
          }
          if (runRef.current === myRun) timer = setTimeout(() => void tick(), 200);
        };
        timer = setTimeout(() => void tick(), 250);
      } catch {
        if (runRef.current === myRun) setDenied(true);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState !== "visible") stop();
      else void start();
    };

    void start();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }, [active]);

  if (denied) {
    return (
      <div className="space-y-3 py-4 text-center">
        <p className="text-sm text-muted">
          Troupe can’t use the camera. Choose a photo instead.
        </p>
        <button type="button" className="secondary" onClick={onFallbackPhoto}>
          Choose photo or PDF
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="camera-frame">
        <video ref={videoRef} playsInline muted />
        <div className="camera-reticle" aria-hidden="true" />
      </div>
      <p className="text-center text-sm text-muted">Point at the code</p>
    </div>
  );
}
