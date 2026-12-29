import type { Metadata } from "next";
import { ContactLink, Legal, legalHref } from "@/components/Legal";

export const metadata: Metadata = {
  title: "Terms of service: Troupe",
  description: "The terms for using Troupe.",
};

export default function TermsPage() {
  return (
    <Legal title="Terms of service" updated="December 24, 2026">
      <p>
        Troupe is a free trip planner, run by one person as a personal project. “Troupe” below means the app and the
        person who runs it. By using Troupe, you agree to these terms and have read the{" "}
        <a href={legalHref("privacy/")}>privacy policy</a>. If you don’t agree, please don’t use it.
      </p>

      <h2>Who can use it</h2>
      <p>
        You must be at least 18 years old. You sign in with your own Google account, and you’re responsible for keeping
        it secure and for what is done with it in Troupe.
      </p>

      <h2>Troupe is only a planning tool</h2>
      <p>
        Troupe isn’t a travel agent, airline, tour operator or seller. It doesn’t take payments or make bookings, and
        nothing in it is professional, legal, medical, financial or safety advice.
      </p>
      <p>
        Prices, opening hours, closures, maps, routes, travel times, last trains, exchange rates, flight details,
        alerts and suggestions can be wrong, missing or out of date. Details read from a ticket can be wrong too.
        Always confirm them with the airline, venue, seller or official source before you pay or travel.
      </p>
      <p>
        You’re responsible for your own travel decisions, including visas, health, insurance, weather, road and snow
        conditions, and your safety. Don’t rely on Troupe in an emergency. Contact local emergency services.
      </p>

      <h2>Your group</h2>
      <p>
        You choose who joins your trips, so only invite people you trust. Editor and viewer roles help a group stay
        organized, but they aren’t a security guarantee. Troupe isn’t responsible for what companions do, or for
        disagreements about plans, costs or money.
      </p>

      <h2>What you add</h2>
      <p>
        Your trips, notes and photos stay yours, and you’re responsible for them. You allow Troupe to store, copy,
        resize and show them to the people in your trips, only to run the app. Add only what you have the right to
        share. Get people’s permission before you add their information or email them an invite.
      </p>
      <p>
        Please don’t upload passports, IDs, card details, passwords or medical records.
      </p>

      <h2>What isn’t allowed</h2>
      <ul>
        <li>Breaking the law, or adding anything illegal, harmful, hateful or sexually explicit.</li>
        <li>Harassing or impersonating anyone, or sending unwanted invites.</li>
        <li>Adding content that infringes someone’s copyright, privacy or other rights.</li>
        <li>Getting into other people’s trips or accounts, or getting around security or usage limits.</li>
        <li>Overloading, disrupting or automatically collecting data from Troupe.</li>
      </ul>
      <p>Content may be removed, and access limited or ended, if these terms are broken or the law requires it.</p>

      <h2>Reporting a problem</h2>
      <p>
        If something in Troupe infringes your rights or shouldn’t be there, email <ContactLink /> with what it is,
        where it is and why. It will be reviewed and removed where appropriate.
      </p>

      <h2>Other companies</h2>
      <p>
        Troupe uses and links to services run by others, such as Google, Cloudflare, OpenStreetMap, Klook, YouTube and
        Instagram. Their own terms apply, and Troupe isn’t responsible for them. Names and logos belong to their
        owners. Showing them doesn’t mean those companies sponsor or endorse Troupe.
      </p>
      <p>
        Transit times and fares in Seoul and Busan are worked out from open data by Seoul Metro, the Seoul Metropolitan
        Government and Busan Transportation Corporation. In Japan, subway times are estimated from train counts and
        distances by <a href="https://gtfs-gis.jp/railway_honsu/">Akira Nishizawa</a> and timetables by the{" "}
        <a href="https://data.city.kyoto.lg.jp/dataset/00692/">City of Kyoto</a> and the{" "}
        <a href="https://odcs.bodik.jp/231002">City of Nagoya</a>. Bus times and fares come from the City of Nagoya, and
        from Nohi Bus and Takayama City through the <a href="https://gtfs-data.jp/">GTFS Data Repository</a>. All of it is
        adapted under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Walks to stations are worked out from map data ©
        OpenStreetMap contributors.
      </p>

      <h2>No guarantees</h2>
      <p>
        Troupe is provided “as is” and “as available”, without warranties of any kind, whether express or implied,
        including that it is accurate, reliable, secure, fit for a particular purpose or free of errors. It may
        change, stop working or shut down at any time, and information may be lost. Keep your own copies of tickets,
        bookings and anything else you need.
      </p>

      <h2>Limits on responsibility</h2>
      <p>
        As far as the law allows, the person who runs Troupe isn’t liable for any loss or harm that comes from using
        Troupe, not being able to use it or relying on what it shows. This includes missed flights or trains, wrong
        prices, cancelled bookings, extra costs, lost data, injury, and any indirect or consequential loss.
      </p>
      <p>
        As far as the law allows, if someone makes a claim against the person who runs Troupe because of what you
        added or because you broke these terms, you agree to cover the reasonable costs of that claim.
      </p>
      <p>
        Nothing in these terms removes rights or responsibilities that the law doesn’t allow to be removed, including
        your rights as a consumer.
      </p>

      <h2>Disagreements</h2>
      <p>
        If you have a problem with Troupe, please email first, so there’s a chance to fix it. These terms follow the
        law of the place where the person who runs Troupe lives, unless the law where you live requires otherwise.
      </p>

      <h2>Ending and changes</h2>
      <p>
        You can stop using Troupe at any time. If these terms change, the new version and its date will be on this
        page, and it applies to your use of Troupe from then on. If one part of these terms can’t be enforced, the
        rest still applies. The parts about responsibility and disagreements continue after you stop using Troupe.
      </p>
      <p>
        Questions: <ContactLink />
      </p>
    </Legal>
  );
}
