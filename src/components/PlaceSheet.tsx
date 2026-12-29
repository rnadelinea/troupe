"use client";

import { useRef, useState } from "react";
import { Check, ChevronRight, Info } from "lucide-react";
import type { DriverCardTarget } from "@/components/DriverCard";
import { CalendarCheck, CalendarPlus, MapPin } from "@/components/icons";
import { GuideLinks } from "@/components/GuideLinks";
import { ImageAttachmentsPanel } from "@/components/ImageAttachmentsPanel";
import { KlookMark } from "@/components/KlookMark";
import { KlookOptions } from "@/components/KlookOptions";
import { canLoad, usePhoto, useTripMedia } from "./TripMedia";
import { More } from "@/components/More";
import { ModalSheet } from "@/components/ModalSheet";
import { SaveButton } from "@/components/PlaceCard";
import { PlacePhoto } from "@/components/PlacePhoto";
import { ScheduleDayButton } from "@/components/ScheduleDayButton";
import { useCanEdit } from "@/lib/can-edit";
import { convertToPhp, formatCurrency, formatHome, getBudgetPhpPerPerson } from "@/lib/currency";
import { buildSinglePlaceMapsUrl } from "@/lib/google-maps";
import type { PhotoChange } from "@/lib/edits/attachments";
import { findGuide, guidePhotoUrls, inGuideSeason, weeklyClosure } from "@/lib/guide";
import { usePlaceDetails } from "@/lib/place-details";
import { placeFacts } from "@/lib/place-facts";
import { placeHours } from "@/lib/place-hours";
import { klookEntry, klookOptions } from "@/lib/place-klook";
import { checkedPhoto } from "@/lib/place-photos";
import { formatDayShortDate } from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type CurrencyCode,
  type ExchangeRatesState,
  type SavedPlace,
  type Trip,
  type TripDay,
} from "@/types/trip";

interface PlaceSheetProps {
  trip: Trip;
  /** Null closes the sheet */
  place: SavedPlace | null;
  saved: boolean;
  /** Set when opened from the plan, where the day is already chosen */
  day: TripDay | null;
  firebaseUid: string | null;
  currentUserId: string;
  rates: ExchangeRatesState;
  onClose: () => void;
  onToggleSave: (place: SavedPlace) => void;
  onAddToDay: (place: SavedPlace, dayId: string) => void;
  onRemoveStop: (itemId: string) => void;
  onOpenStop: (itemId: string) => void;
  onToggleList: (placeId: string, listId: string) => void;
  onUpdateAttachments: (placeId: string, edit: PhotoChange) => number;
  onWatchReel: (code: string) => void;
  onShowDriver?: (target: DriverCardTarget) => void;
}

export function PlaceSheet(props: PlaceSheetProps) {
  const { trip, saved, day, onClose, onToggleSave, onAddToDay, onRemoveStop, onOpenStop } = props;
  const canEdit = useCanEdit();
  // Keeps the last place on screen while the sheet slides away
  const [shown, setShown] = useState(props.place);
  if (props.place && props.place !== shown) setShown(props.place);
  const place = props.place ?? shown;
  if (!place) return null;

  const location = getEffectiveField(place.location);
  const stops = trip.items.filter((i) => i.savedPlaceId === place.id);
  const stopHere = day ? stops.find((s) => s.dayId === day.id) : undefined;

  return (
    <ModalSheet
      open={Boolean(props.place)}
      onClose={onClose}
      title={place.name}
      photoCover
      actions={
        <SaveButton place={place} saved={saved} onToggle={() => onToggleSave(place)} />
      }
      footer={
        <>
          <a
            href={buildSinglePlaceMapsUrl(place.name, location)}
            target="_blank"
            rel="noreferrer"
            className="secondary"
          >
            <MapPin aria-hidden="true" />
            Google Maps
          </a>
          {!day ? (
            canEdit && (
              <ScheduleDayButton
                days={trip.days}
                scheduledDayIds={stops.map((s) => s.dayId)}
                fullWidth
                onSelectDay={(dayId) => onAddToDay(place, dayId)}
                onRemoveDay={(dayId) => {
                  const stop = stops.find((s) => s.dayId === dayId);
                  if (stop) onRemoveStop(stop.id);
                }}
              />
            )
          ) : stopHere ? (
            <button
              type="button"
              className="primary flex-1"
              onClick={() => {
                onClose();
                onOpenStop(stopHere.id);
              }}
            >
              <CalendarCheck aria-hidden="true" />
              Planned {formatDayShortDate(day.date)}
            </button>
          ) : canEdit ? (
            <button
              type="button"
              className="primary flex-1"
              onClick={() => {
                onAddToDay(place, day.id);
                onClose();
              }}
            >
              <CalendarPlus aria-hidden="true" />
              Add to {formatDayShortDate(day.date)}
            </button>
          ) : null}
        </>
      }
    >
      <PlaceBody key={place.id} {...props} place={place} />
    </ModalSheet>
  );
}

function PlaceBody({
  trip,
  place,
  saved,
  firebaseUid,
  currentUserId,
  rates,
  onToggleList,
  onUpdateAttachments,
  onWatchReel,
  onShowDriver,
}: PlaceSheetProps & { place: SavedPlace }) {
  const canEdit = useCanEdit();
  const guide = findGuide({ guideId: place.guideId, name: place.name });
  const inSeason = inGuideSeason(trip);
  const location = getEffectiveField(place.location);
  // Some addresses are only the name again
  const where = location?.address && !location.address.toLowerCase().startsWith(place.name.toLowerCase())
    ? location.address
    : location?.city;
  const budget = getEffectiveField(place.budget);
  const shutThen = trip.days.some((d) => guide?.closed?.includes(d.date));
  const alert = inSeason || shutThen || guide?.closedMonths ? guide?.alert : undefined;
  const lists = trip.placeLists ?? [];
  const visibleLists = canEdit ? lists : lists.filter((list) => place.listIds?.includes(list.id));
  const story = guide?.summary ?? place.notes;
  const price =
    budget && budget.amount > 0
      ? `${place.budget.isOverridden ? "" : "About "}${formatCurrency(budget.amount, budget.currency)} (${formatHome(
          getBudgetPhpPerPerson(budget, Math.max(1, trip.members.length), rates.toPhp),
          rates
        )} per person)`
      : undefined;
  // Confirmed on the place's official site. The guide's own entry was researched for the trip, so it goes first.
  usePlaceDetails(location?.city);
  const official = guide?.hours ? null : placeFacts(place.name, location?.city, trip.days.map((d) => d.date));
  const amounts = official?.prices.map((p) => p.amount) ?? [];
  // Many ticket types read better as a range
  const range = amounts.length > 2 && Math.min(...amounts) < Math.max(...amounts)
    ? [Math.min(...amounts), Math.max(...amounts)].map((n) => formatCurrency(n, official!.prices[0].currency as CurrencyCode)).join("–")
    : undefined;
  const ticket = range ?? official?.prices
    .map((p) => {
      const amount = p.amount ? formatCurrency(p.amount, p.currency as CurrencyCode) : "Free";
      return p.covers && p.covers !== "Adult" ? `${amount} (${p.covers})` : amount;
    })
    .join(", ");
  const bookable = klookOptions([place.name], place.klookUrl);
  // Without an official price, a ticket on sale says more than our estimate. An amount someone typed in stays
  const entry = place.budget.isOverridden ? undefined : klookEntry(bookable);
  const onKlook = entry?.usd && `From ${formatHome(convertToPhp(entry.usd, "USD", rates.toPhp), rates)} on Klook`;
  const facts = [
    ["When", inSeason ? guide?.datesLabel : undefined],
    ["Price", guide?.cost ?? (ticket || onKlook || price)],
    // An event's hours are for its own dates
    ["Hours", (guide?.dates && !inSeason ? undefined : guide?.hours) ?? official?.hours ?? placeHours(place.name, location?.city)],
    ["Last entry", official?.lastEntry],
    ["Closed", weeklyClosure(guide) ?? weeklyClosure({ closedDays: official?.closedDays })],
    ["Good to know", official?.tip],
  ].filter(([, value]) => value);

  return (
    <div className="winter">
      <Gallery trip={trip} place={place} />
      <div className="description">
        <h2>{place.name}</h2>
        {where && <p className="tagline">{where}</p>}
        {story && <p className="story">{story}</p>}
        {alert && (
          <p className="alert-note">
            <Info aria-hidden="true" />
            {alert}
          </p>
        )}
        {onShowDriver && location && (location.address?.trim() || (location.lat && location.lng)) && (
          <div className="slip">
            <button
              type="button"
              className="sheet-row"
              onClick={() =>
                onShowDriver({
                  name: place.name,
                  location,
                  editTarget: saved ? { kind: "place", id: place.id } : undefined,
                })
              }
            >
              <span className="flex-1 text-left">Show driver</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            </button>
          </div>
        )}
        {facts.length > 0 && (
          <dl className="facts slip">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {official?.source && official.checked && (
          <p className="fact-source">
            <a href={official.source} target="_blank" rel="noreferrer">Official site</a>, checked {formatDayShortDate(official.checked)}
          </p>
        )}
        {bookable.length > 0 && (
          <section className="klook-book">
            <h3>
              <KlookMark label="" /> On Klook
            </h3>
            <div className="slip">
              <KlookOptions options={bookable} rates={rates} />
            </div>
          </section>
        )}
        {(guide?.access || guide?.bullets) && (
          <More label="Tips">
            {guide.access && <p className="access">{guide.access}</p>}
            {guide.bullets && (
              <ul className="tips">
                {guide.bullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            )}
          </More>
        )}
        <GuideLinks guide={guide} onWatchReel={onWatchReel} />
        {saved && visibleLists.length > 0 && (
          <More label="Lists">
            <ul className="list-choices">
              {visibleLists.map((list) => {
                const chosen = Boolean(place.listIds?.includes(list.id));
                return (
                  <li key={list.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={chosen}
                      disabled={!canEdit}
                      onClick={() => onToggleList(place.id, list.id)}
                    >
                      <i style={{ backgroundColor: list.color }} aria-hidden="true" />
                      <span>{list.name}</span>
                      {chosen && <Check aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </More>
        )}
        {saved && (canEdit || Boolean(place.attachments?.length)) && (
          <More label="Photos">
            <ImageAttachmentsPanel
              key={place.id}
              tripId={trip.id}
              firebaseUid={firebaseUid}
              currentUserId={currentUserId}
              attachments={place.attachments ?? []}
              searchQuery={place.name}
              searchCity={location?.city}
              enableWebSearch
              onChange={(edit) => onUpdateAttachments(place.id, edit)}
            />
          </More>
        )}
      </div>
    </div>
  );
}

function DownloadedPhoto({ path }: { path: string }) {
  const src = usePhoto(path);
  return src ? <img src={src} alt="" decoding="async" /> : <span />;
}

function Gallery({ trip, place }: { trip: Trip; place: SavedPlace }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const { paths } = useTripMedia();
  const own = place.attachments?.[0];
  usePlaceDetails();
  const checked = checkedPhoto(place.name, getEffectiveField(place.location)?.city);
  const credit = own ? null : checked;
  // The guide's own photos are small, so they only stand in where there's no sharp one
  const guidePhotos = checked?.url ? [] : guidePhotoUrls(findGuide({ guideId: place.guideId, name: place.name })).filter(path => paths.has(path) || canLoad());
  const lead = (
    <span key="lead" className="performs">
      <PlacePhoto
        tripId={trip.id}
        name={place.name}
        city={getEffectiveField(place.location)?.city}
        category={place.category}
        guideId={place.guideId}
        attachment={own}
      />
    </span>
  );
  const frames = [
    ...(own || guidePhotos.length === 0 ? [lead] : []),
    ...guidePhotos.map((url) => (
      <DownloadedPhoto key={url} path={url} />
    )),
  ];

  return (
    <div className="gallery expanded">
      <div
        ref={trackRef}
        className="photo-track no-scrollbar"
        role="group"
        aria-label={`${place.name} photos`}
        tabIndex={frames.length > 1 ? 0 : undefined}
        onScroll={(e) => {
          const { scrollLeft, clientWidth } = e.currentTarget;
          setIndex(Math.round(scrollLeft / clientWidth));
        }}
      >
        {frames}
      </div>
      {credit?.page && credit.url && (paths.has(credit.url) || canLoad()) && (
        <a className="photo-credit" href={credit.page} target="_blank" rel="noreferrer">
          {credit.license ? `${credit.author}, ${credit.license}` : `From ${credit.author}`}
        </a>
      )}
      {frames.length > 1 && (
        <div className="pips" role="group" aria-label="Choose a photo">
          {frames.map((frame, i) => (
            <button
              key={frame.key}
              type="button"
              aria-pressed={i === index}
              aria-label={`Photo ${i + 1} of ${frames.length}`}
              onClick={() => {
                const track = trackRef.current;
                track?.scrollTo({ left: track.clientWidth * i, behavior: "smooth" });
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
