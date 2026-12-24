import type { Metadata } from "next";
import { INVITE_COUNTRIES, SHARE_VERSION } from "@/lib/invite";
import type { SceneTheme } from "@/lib/theme";

type Props = { params: Promise<{ country: SceneTheme }> };

const home = `${process.env.NEXT_PUBLIC_BASE_PATH?.replace(/\/+$/, "") || ""}/`;

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(INVITE_COUNTRIES).map((country) => ({ country }));

/** Chat apps pick a link's card by its address, without running the app. So each country has a page with its own */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { country } = await params;
  const title = `You’re invited: ${INVITE_COUNTRIES[country]}`;
  const description = "See the plan and join the trip on Troupe.";
  const images = [{ url: `https://rnadelinea.github.io/troupe/share/${country}.png?v=${SHARE_VERSION}`, width: 1200, height: 630, alt: title }];
  return {
    title,
    description,
    openGraph: { title, description, siteName: "Troupe", type: "website", images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

/** Goes straight on to the app, with the invite code */
export default function InvitePage() {
  return (
    <main className="no-trips winter">
      <script dangerouslySetInnerHTML={{ __html: `location.replace(${JSON.stringify(home)}+location.search+location.hash)` }} />
      <h1>Opening the trip…</h1>
      <a className="primary w-full" href={home}>
        Open Troupe
      </a>
    </main>
  );
}
