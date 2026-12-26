import type { Metadata, Viewport } from "next";
import { SHARE_VERSION } from "@/lib/invite";
import { SEASON_SCRIPT } from "@/lib/season";
import { THEME_KEY } from "@/lib/theme";
import { InstallProvider } from "@/components/InstallApp";
import "./globals.css";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH?.replace(/\/+$/, "") || "";

const DESCRIPTION = "Plan each day, save places and see the budget, together on everyone’s phone.";

/** Chat apps show this card under a shared link, and need its full address */
const SHARE_IMAGE = {
  url: `https://rnadelinea.github.io/troupe/share.png?v=${SHARE_VERSION}`,
  width: 1200,
  height: 630,
  alt: "Troupe: plan trips together",
};

export const metadata: Metadata = {
  title: "Troupe: plan trips together",
  description:
    DESCRIPTION,
  openGraph: { title: "Troupe: plan trips together", description: DESCRIPTION, siteName: "Troupe", type: "website", images: [SHARE_IMAGE] },
  twitter: { card: "summary_large_image", images: [SHARE_IMAGE] },
  // Proves to Google Search Console who owns the site. Sign-in branding needs it to stay
  verification: { google: "5VSU6X0LgyqoJ0vExMd_lqhjAn4eds_FRfWERsjtPuU" },
  manifest: `${basePath}/manifest.webmanifest`,
  applicationName: "Troupe",
  appleWebApp: { capable: true, title: "Troupe", statusBarStyle: "default" },
  icons: {
    icon: `${basePath}/troupe.svg`,
    apple: { url: `${basePath}/troupe-180.png`, sizes: "180x180", type: "image/png" },
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#243a5e",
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
        <script dangerouslySetInnerHTML={{ __html: `${THEME_SCRIPT};${SEASON_SCRIPT}` }} />
      </head>
      <body>
        <InstallProvider>{children}</InstallProvider>
      </body>
    </html>
  );
}
