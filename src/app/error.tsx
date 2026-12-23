"use client";

import { useEffect } from "react";

export default function Broken({ error }: { error: Error }) {
  useEffect(() => console.error(error), [error]);
  return (
    <main className="no-trips winter" role="alert">
      <h1>Something went wrong</h1>
      <p>Your trips are safe on this device. Reloading usually fixes it.</p>
      <button type="button" className="primary w-full" onClick={() => location.reload()}>
        Reload
      </button>
    </main>
  );
}
