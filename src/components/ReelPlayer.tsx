"use client";

import { useEffect, useRef, useState } from "react";
import { Play, Volume2, VolumeX } from "lucide-react";
import { IconButton } from "@/components/Shell";

// Browsers only autoplay without sound. Once turned on, it stays on for the next reels.
let soundOn = false;

function clock(seconds: number): string {
  if (!Number.isFinite(seconds)) return "0:00";
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

/** Plays a video file full screen, with nothing over it but sound and progress. */
export function ReelPlayer({
  src,
  poster,
  title,
  active,
  preloadNext,
  onReady,
  onMissing,
}: {
  src: string;
  poster?: string;
  title: string;
  active: boolean;
  preloadNext: boolean;
  onReady: () => void;
  onMissing: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const seekRef = useRef<HTMLInputElement>(null);
  const [paused, setPaused] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [muted, setMuted] = useState(!soundOn);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!video.getAttribute("src")) video.src = src;
    return () => {
      // iOS holds on to a removed video's decoder until its source is taken away
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !active) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPaused(still);
    setMuted(!soundOn);
    video.muted = !soundOn;

    let current = true;
    async function play() {
      if (!video) return;
      try {
        await video.play();
      } catch (error) {
        if (!current || (error as Error).name === "AbortError") return;
        if (video.muted) return setPaused(true);
        // Sound was refused, so carry on without it
        video.muted = true;
        setMuted(true);
        video.play().catch(() => current && setPaused(true));
      }
    }
    if (!still) void play();

    // A sheet or another tab in front pauses it, and it picks up again after
    let resume = false;
    const cover = () => {
      const covered = document.hidden || Boolean(document.querySelector("dialog[open]"));
      if (covered && !video.paused) {
        resume = true;
        video.pause();
      } else if (!covered && resume) {
        resume = false;
        void play();
      }
    };
    document.addEventListener("visibilitychange", cover);
    const sheets = new MutationObserver(cover);
    sheets.observe(document.body, { subtree: true, attributeFilter: ["open"] });

    return () => {
      current = false;
      document.removeEventListener("visibilitychange", cover);
      sheets.disconnect();
      video.pause();
      // Keep the playhead when a swipe reverses.
    };
  }, [active]);

  function toggle() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      setPaused(false);
      video.play().catch(() => setPaused(true));
    } else {
      setPaused(true);
      video.pause();
    }
  }

  function toggleSound() {
    const video = videoRef.current;
    if (!video) return;
    soundOn = muted;
    video.muted = !soundOn;
    setMuted(!soundOn);
  }

  function showProgress() {
    const video = videoRef.current;
    if (!video || !barRef.current || !seekRef.current) return;
    const share = video.duration > 0 ? video.currentTime / video.duration : 0;
    barRef.current.style.transform = `scaleX(${share})`;
    seekRef.current.value = String(share * 1000);
    seekRef.current.setAttribute(
      "aria-valuetext",
      `${clock(video.currentTime)} of ${clock(video.duration)}`
    );
  }

  return (
    <>
      <video
        ref={videoRef}
        src={src}
        poster={poster}
        loop
        muted
        playsInline
        preload={active ? "auto" : preloadNext ? "metadata" : "none"}
        aria-label={title}
        onPlaying={() => { setWaiting(false); onReady(); }}
        onWaiting={() => setWaiting(true)}
        onTimeUpdate={showProgress}
        onError={onMissing}
      />
      {active && (
        <>
          {waiting && !paused && <span className="reel-loading" aria-hidden="true" />}
          <button
            type="button"
            className="play-surface"
            aria-label={paused ? "Play" : "Pause"}
            data-paused={paused ? "" : undefined}
            onClick={toggle}
          >
            <span>
              <Play fill="currentColor" aria-hidden="true" />
            </span>
          </button>
          <IconButton
            icon={muted ? VolumeX : Volume2}
            label={muted ? "Turn sound on" : "Turn sound off"}
            className="sound-toggle"
            onClick={toggleSound}
          />
          <div className="reel-progress">
            <span>
              <i ref={barRef} />
            </span>
            <input
              ref={seekRef}
              type="range"
              min="0"
              max="1000"
              defaultValue="0"
              aria-label="Seek"
              onInput={(e) => {
                const video = videoRef.current;
                if (video && Number.isFinite(video.duration))
                  video.currentTime = (e.currentTarget.valueAsNumber * video.duration) / 1000;
              }}
            />
          </div>
        </>
      )}
    </>
  );
}
