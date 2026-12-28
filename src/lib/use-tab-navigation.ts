"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { isMainTab, placeOfTab, type MainTab } from "@/components/Shell";
import { turnPage } from "@/lib/motion";

export function tabFromUrl(): MainTab {
  const hash = window.location.hash.slice(1);
  return isMainTab(hash) ? hash : "plan";
}

/** URL-hash tab routing, Back-button sheet closing, and per-tab scroll memory. */
export function useTabNavigation() {
  const [activeTab, setActiveTab] = useState<MainTab>("plan");
  /** The tab just tapped. The bar goes there at once, and the page follows */
  const [tapped, setTapped] = useState<MainTab | null>(null);
  /** The side the page comes in from. On the page itself, since the whole app would have to follow a change on the root */
  const [turned, setTurned] = useState({ tab: activeTab, way: 0 });
  if (turned.tab !== activeTab) {
    setTurned({ tab: activeTab, way: Math.sign(placeOfTab(activeTab) - placeOfTab(turned.tab)) });
  }
  const [visited, setVisited] = useState<Set<MainTab>>(new Set(["plan"]));
  const scrollRef = useRef<Partial<Record<MainTab, number>>>({});
  const shownTabRef = useRef(activeTab);
  shownTabRef.current = activeTab;

  // Each section has its own address, so Back and reload keep your place
  const showTab = useCallback((tab: MainTab) => {
    scrollRef.current[tabFromUrl()] = window.scrollY;
    const turns = tab !== tabFromUrl();
    if (turns) {
      const url = new URL(window.location.href);
      url.hash = tab === "plan" ? "" : tab;
      window.history.pushState({}, "", url);
    }
    // Where the address is by then, in case Back came in between
    const change = () => {
      setActiveTab(tabFromUrl());
      setTapped(null);
    };
    if (!turns) return change();
    setTapped(tab);
    turnPage(change);
  }, []);

  useEffect(() => {
    const follow = () => {
      setActiveTab(tabFromUrl());
      setTapped(null);
    };
    // Back closes an open sheet and leaves the tab behind it alone
    const back = () => {
      const selector = "dialog[open]:not([data-closing])";
      const sheet = document.activeElement?.closest(selector) ?? [...document.querySelectorAll(selector)].at(-1);
      if (!sheet) return follow();
      const url = new URL(window.location.href);
      url.hash = shownTabRef.current === "plan" ? "" : shownTabRef.current;
      window.history.pushState({}, "", url);
      sheet.dispatchEvent(new Event("cancel", { cancelable: true }));
    };
    follow();
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  useLayoutEffect(() => {
    setVisited((prev) => (prev.has(activeTab) ? prev : new Set(prev).add(activeTab)));
    window.scrollTo({ top: scrollRef.current[activeTab] ?? 0, behavior: "instant" });
  }, [activeTab]);

  return { activeTab, tapped, turned, visited, scrollRef, showTab };
}
