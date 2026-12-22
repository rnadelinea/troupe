"use client";

import { useRef, useState } from "react";
import { CalendarCheck, CalendarPlus, Check, ChevronDown, Info, MapPin } from "lucide-react";
import { ImageAttachmentsPanel } from "@/components/ImageAttachmentsPanel";
import { ModalSheet } from "@/components/ModalSheet";
import { SaveButton } from "@/components/PlaceCard";
import { PlacePhoto } from "@/components/PlacePhoto";
import { ScheduleDayButton } from "@/components/ScheduleDayButton";
import { formatCurrency, formatPhp, getBudgetPhpPerPerson } from "@/lib/currency";
import { buildSinglePlaceMapsUrl } from "@/lib/google-maps";
import { findGuide, guidePhotoUrls, inGuideSeason } from "@/lib/guide";
import { formatDayShortDate } from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type ExchangeRatesState,
  type ImageAttachment,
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
  onOpenStop: (itemId: string) => void;
  onToggleList: (placeId: string, listId: string) => void;
  onUpdateAttachments: (
    placeId: string,
    attachments: ImageAttachment[],
    addedLabel?: string
  ) => void;
  onWatchReel: (code: string) => void;
}

export function PlaceSheet(props: PlaceSheetProps) {
  const { trip, saved, day, onClose, onToggleSave, onAddToDay, onOpenStop } = props;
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
      title={location?.city || "Place"}
      flush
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
            Maps
          </a>
          {!day ? (
            <ScheduleDayButton
              days={trip.days}
              scheduledDayIds={stops.map((s) => s.dayId)}
              fullWidth
              onSelectDay={(dayId) => onAddToDay(place, dayId)}
            />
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
          ) : (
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
          )}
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
}: PlaceSheetProps & { place: SavedPlace }) {
  const guide = findGuide({ guideId: place.guideId, name: place.name });
  const inSeason = inGuideSeason(trip);
  const location = getEffectiveField(place.location);
  const budget = getEffectiveField(place.budget);
  const alert = inSeason || guide?.closedMonths ? guide?.alert : undefined;
  const lists = trip.placeLists ?? [];
  const addedBy = trip.members.find((m) => m.id === place.addedBy)?.name;
  const story = guide?.summary ?? place.notes;
  const price =
    budget && budget.amount > 0
      ? `${formatCurrency(budget.amount, budget.currency)} (${formatPhp(
          getBudgetPhpPerPerson(budget, Math.max(1, trip.members.length), rates.toPhp)
        )} per person)`
      : undefined;
  const facts = [
    ["When", inSeason ? guide?.datesLabel : undefined],
    ["Price", guide?.cost ?? price],
    ["Hours", guide?.hours],
  ].filter(([, value]) => value);
  const reel = guide?.reels?.[0];
  const hasLinks = Boolean(reel || guide?.links.length || place.klookUrl);

  return (
    <div className="winter">
      <Gallery trip={trip} place={place} />
      <div className="description">
        <h2>{place.name}</h2>
        {location?.address && <p className="tagline">{location.address}</p>}
        {story && <p className="story">{story}</p>}
        {alert && (
          <p className="alert-note">
            <Info aria-hidden="true" />
            {alert}
          </p>
        )}
        {facts.length > 0 && (
          <dl className="facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {(guide?.access || guide?.bullets) && (
          <More label="Tips and getting there">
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
        {hasLinks && (
          <nav className="resources" aria-label="Related links">
            {reel && (
              <button type="button" className="resource" onClick={() => onWatchReel(reel)}>
                Watch reel
              </button>
            )}
            {place.klookUrl && (
              <a href={place.klookUrl} target="_blank" rel="noreferrer">
                Book on Klook
              </a>
            )}
            {guide?.links.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noreferrer">
                {l.label}
              </a>
            ))}
          </nav>
        )}
        {saved && lists.length > 0 && (
          <More label="Lists">
            <ul className="list-choices">
              {lists.map((list) => {
                const chosen = Boolean(place.listIds?.includes(list.id));
                return (
                  <li key={list.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={chosen}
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
        {saved && (
          <More label="Your photos">
            <ImageAttachmentsPanel
              tripId={trip.id}
              firebaseUid={firebaseUid}
              currentUserId={currentUserId}
              attachments={place.attachments ?? []}
              searchCity={location?.city}
              enableWebSearch
              onChange={(next, addedLabel) =>
                onUpdateAttachments(place.id, next, addedLabel)
              }
            />
          </More>
        )}
        {saved && addedBy && <p className="tagline">Saved by {addedBy}</p>}
      </div>
    </div>
  );
}

function More({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="more">
      <summary>
        {label}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="more-body">{children}</div>
    </details>
  );
}

function Gallery({ trip, place }: { trip: Trip; place: SavedPlace }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const guidePhotos = guidePhotoUrls(findGuide({ guideId: place.guideId, name: place.name }));
  const own = place.attachments?.[0];
  const lead = (
    <span key="lead">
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
      // eslint-disable-next-line @next/next/no-img-element
      <img key={url} src={url} alt="" decoding="async" />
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
