import type { Metadata, Viewport } from "next";
import { THEME_KEY } from "@/lib/theme";
import "./globals.css";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH?.replace(/\/+$/, "") || "";

export const metadata: Metadata = {
  title: "Troupe — Collaborative Trip Planner",
  description:
    "Mobile-first collaborative trip planner with multi-city calendar, Klook activity pricing, live travel times, and PHP budget summary.",
  manifest: `${basePath}/manifest.webmanifest`,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#21365f",
};

const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}")}catch(e){}if(t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Before the first paint, so a dark phone never flashes white */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
