import type { Metadata } from "next";
import { ContactLink, Legal, legalHref } from "@/components/Legal";

export const metadata: Metadata = {
  title: "Privacy policy: Troupe",
  description: "What Troupe stores, who can see it and how to delete it.",
};

export default function PrivacyPage() {
  return (
    <Legal title="Privacy policy" updated="December 29, 2026">
      <p>
        Troupe is a free trip planner, run by one person as a personal project. This page says what it stores, who can
        see it and how to delete it. Troupe has no ads and no analytics, and doesn’t sell your information.
      </p>

      <h2>What Troupe gets from Google</h2>
      <p>
        When you sign in with Google, Troupe gets your name, email address, profile photo and an account ID. It uses
        them to sign you in, show your companions who you are and keep your trips on all your devices. It can’t see
        your password, and it doesn’t ask for your Gmail, contacts, calendar or files.
      </p>
      <p>Troupe doesn’t use this information for advertising, or share it except as this page describes.</p>

      <h2>What you add</h2>
      <ul>
        <li>Trips: dates, places, budgets, notes, checklists, links and rankings.</li>
        <li>Flight details and booking references, if you enter them.</li>
        <li>Photos, tickets and screenshots you attach.</li>
        <li>A history of who changed what in each trip.</li>
      </ul>
      <p>
        This information is used only to run Troupe, keep it safe and answer you. It’s used because you ask for the
        service or agree to it, because it’s needed to keep Troupe safe, or because the law requires it.
      </p>
      <p>
        Reading the details from a ticket happens on your device. The ticket itself is only uploaded if you attach it
        to a trip. Please don’t add passports, IDs, card details, passwords or medical records.
      </p>
      <p>
        If you add information about other people, such as a companion’s name, email address or ticket, make sure
        they’re fine with it.
      </p>

      <h2>Who can see it</h2>
      <p>
        Everyone in a trip can see all of it, including each member’s name and email address. Anyone signed in who has
        a trip’s invite link can join it, so share the link with care. The trip’s owner can reset it. Only invite
        people you trust: they can copy or share what they see, and Troupe can’t control that.
      </p>
      <p>
        The person who runs Troupe can access stored information, and does so only to fix problems, keep Troupe safe,
        answer your requests or follow the law. Information may be given to authorities if the law requires it, or if
        it’s needed to protect someone’s safety or rights.
      </p>

      <h2>Where it’s kept</h2>
      <ul>
        <li>Accounts and trips are stored with Google Firebase.</li>
        <li>Photos and tickets are stored with Cloudflare, or with Firebase if that upload fails. The guide’s own photos also load from Cloudflare.</li>
        <li>
          Your browser keeps copies of your trips, photos and settings, so Troupe opens quickly and remembers your
          choices.
        </li>
      </ul>
      <p>These companies may process information in countries other than yours, under their own terms.</p>

      <h2>Security</h2>
      <p>
        Troupe uses encrypted connections, and its storage is set up so that only signed-in members can open a trip.
        No app or online storage is completely secure, so that can’t be guaranteed. If a breach affects your
        information, you and the authorities will be told where the law requires it.
      </p>

      <h2>Other services Troupe uses</h2>
      <p>Your device contacts these services directly, so they can see your IP address and what is listed here:</p>
      <ul>
        <li>GitHub Pages, which hosts the app.</li>
        <li>OpenFreeMap: the parts of the map you look at.</li>
        <li>OpenStreetMap, Photon and Overpass: the places and areas you search for.</li>
        <li>Wikipedia and Wikimedia Commons: the photos you search for.</li>
        <li>YouTube: links to its videos that you add, to get their titles and pictures.</li>
        <li>Instagram, TikTok and Facebook: the reels you look at, to show their covers. They may use cookies. When you add a reel, Troupe’s Cloudflare server asks them for its caption and cover without saying who you are.</li>
        <li>Open-Meteo: roughly where the places in your plan are, to get their weather. It isn’t told your name or your trip.</li>
        <li>ExchangeRate-API: a request for today’s exchange rates.</li>
        <li>
          EmailJS, only when you send an invite email: your name and email address, the other person’s email address,
          and the trip’s name, dates, places and invite link.
        </li>
      </ul>
      <p>Links to other sites, such as Klook, Instagram, Google Maps and Naver Map, follow those sites’ own policies.</p>

      <h2>How long it’s kept, and deleting it</h2>
      <p>Trips and accounts are kept until they’re deleted.</p>
      <ul>
        <li>You can delete a photo or any part of a trip you can edit.</li>
        <li>If you own a trip, you can delete it for everyone.</li>
        <li>You can leave a trip. What you added stays with the group, and its history still shows your name.</li>
        <li>Signing out removes your trips from that browser. To remove everything, clear Troupe’s site data too.</li>
        <li>
          To delete your account and the information Troupe still holds about you, email <ContactLink />. Some photo
          copies can remain after a trip is deleted, so ask for those too.
        </li>
      </ul>
      <p>
        Copies your companions saved can’t be deleted by Troupe. The companies above may keep backups or logs for a
        while, and some information may be kept if the law requires it.
      </p>

      <h2>Your rights</h2>
      <p>
        Depending on where you live, you may have the right to see, correct, move or delete your information, to
        object to or limit how it’s used, to withdraw your agreement, and to complain to your data protection
        authority. To use these rights, email <ContactLink /> from the address you sign in with. You may be asked to
        confirm who you are, and you’ll get an answer within the time the law requires.
      </p>
      <p>
        You can also remove Troupe’s access in your{" "}
        <a href="https://myaccount.google.com/connections">Google Account</a>. That doesn’t delete your trips.
      </p>

      <h2>Children</h2>
      <p>
        Troupe is for people aged 18 and over. If you think a child has an account, email <ContactLink /> so it can be
        deleted.
      </p>

      <h2>Changes and questions</h2>
      <p>
        If this policy changes, the new version and its date will be on this page. For questions, email{" "}
        <ContactLink />. See also the <a href={legalHref("terms/")}>terms of service</a>.
      </p>
    </Legal>
  );
}
