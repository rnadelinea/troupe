"use client";

import { memo, useMemo, useDeferredValue, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ExternalLink, Palette, Plus } from "lucide-react";
import { Search, SlidersHorizontal } from "@/components/icons";
import { Field } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import { PlaceCard } from "@/components/PlaceCard";
import { TierMap } from "@/components/TierMap";
import { PlacesToCome } from "@/components/Postcards";
import { FilterBar, IconButton, SectionHeader } from "@/components/Shell";
import {
  buildKmlForPlaces,
  buildMultiStopMapsUrl,
  downloadKmlFile,
} from "@/lib/google-maps";
import { resolveCityMeta } from "@/lib/city-catalog";
import { useCanEdit } from "@/lib/can-edit";
import { useGlide } from "@/lib/motion";
import { PLACE_LIST_TEMPLATES, type ListTemplate } from "@/lib/list-templates";
import { formatDayShortDate } from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type ExchangeRatesState,
  type PlaceList,
  type Rank,
  type SavedPlace,
  type Trip,
} from "@/types/trip";

/** With fewer places than this, looking is quicker than searching */
const SEARCH_FROM = 12;

const LIST_COLORS = [
  "#0f766e", // teal
  "#e11d48", // rose
  "#ea580c", // orange
  "#7c3aed", // violet
  "#2563eb", // blue
  "#b45309", // amber
  "#0284c7", // sky
  "#059669", // emerald
];

interface SavedTabProps {
  trip: Trip;
  currentUserId: string;
  rates: ExchangeRatesState;
  onOpenAddPlace: (
    initialMode?: "places" | "klook" | "custom",
    defaultListId?: string | null
  ) => void;
  tools: ReactNode;
  onOpenPlace: (place: SavedPlace) => void;
  onExplore: () => void;
  onRank: (place: string, rank?: Rank) => void;
  onRemovePlace: (place: SavedPlace) => void;
  onCreateList: (name: string, description: string, color: string) => void;
  onCreateListsBatch: (
    lists: Array<{ name: string; description: string; color: string }>
  ) => void;
  onUpdateList: (list: PlaceList) => void;
  onDeleteList: (list: PlaceList) => void;
}

export const SavedTab = memo(function SavedTab({
  trip,
  currentUserId,
  rates,
  onOpenAddPlace,
  tools,
  onOpenPlace,
  onExplore,
  onRank,
  onRemovePlace,
  onCreateList,
  onCreateListsBatch,
  onUpdateList,
  onDeleteList,
}: SavedTabProps) {
  const canEdit = useCanEdit();
  const [selectedListFilter, setSelectedListFilter] = useState<string>("all");
  const [filterText, setFilterText] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [statusFilter, setStatusFilter] = useState<
    "all" | "unscheduled" | "scheduled"
  >("all");
  const [viewMode, setViewMode] = useState<"cards" | "map">("cards");

  // Create / Edit List modal state
  const [listModalOpen, setListModalOpen] = useState(false);
  const [editingList, setEditingList] = useState<PlaceList | null>(null);
  const [listName, setListName] = useState("");
  const [listDesc, setListDesc] = useState("");
  const [listColor, setListColor] = useState(LIST_COLORS[0]);

  // KML / Google My Maps guide modal
  const [kmlGuideOpen, setKmlGuideOpen] = useState(false);

  // Reset trip-scoped filters whenever the user switches trips
  useEffect(() => {
    setSelectedListFilter("all");
    setFilterText("");
    setStatusFilter("all");
  }, [trip.id]);

  const placeLists = useMemo(() => trip.placeLists ?? [], [trip.placeLists]);
  const travelerCount = Math.max(1, trip.members.length);

  const scheduledDaysByPlaceId = useMemo(() => {
    const byPlace = new Map<string, string[]>();
    const valid = new Set(trip.days.map(day => day.id));
    for (const item of trip.items) {
      if (!item.savedPlaceId || !valid.has(item.dayId)) continue;
      const ids = byPlace.get(item.savedPlaceId) ?? [];
      if (!ids.includes(item.dayId)) ids.push(item.dayId);
      byPlace.set(item.savedPlaceId, ids);
    }
    return byPlace;
  }, [trip.days, trip.items]);

  const activeList = placeLists.find((l) => l.id === selectedListFilter) ?? null;
  const query = useDeferredValue(filterText.trim().toLowerCase());
  const searchable = useMemo(() => trip.savedPlaces.map(place => {
    const loc = getEffectiveField(place.location);
    const text = [place.name, loc?.city, loc?.address, place.category].join(" ").toLowerCase();
    return { place, text };
  }), [trip.savedPlaces]);
  const filtered = useMemo(() => searchable.filter(({ place, text }) => {
    if (selectedListFilter !== "all" && !place.listIds?.includes(selectedListFilter)) return false;
    const scheduled = scheduledDaysByPlaceId.has(place.id);
    if (statusFilter === "unscheduled" && scheduled) return false;
    if (statusFilter === "scheduled" && !scheduled) return false;
    return text.includes(query);
  }).map(entry => entry.place), [searchable, selectedListFilter, scheduledDaysByPlaceId, statusFilter, query]);

  const pins = useMemo(() => filtered.flatMap((place) => {
    const loc = getEffectiveField(place.location);
    if (!loc?.lat || !loc.lng) return [];
    // Places typed in by hand only know their city, which isn't where they are
    const center = resolveCityMeta(loc.city);
    if (center?.lat === loc.lat && center.lng === loc.lng) return [];
    return [{ place, name: place.name, city: loc.city, lat: loc.lat, lng: loc.lng }];
  }), [filtered]);

  const multiStopMapsUrl = useMemo(() => buildMultiStopMapsUrl(filtered), [filtered]);
  const cards = useMemo(() => viewMode === "cards" && filtered.map(place => {
    const ids = scheduledDaysByPlaceId.get(place.id);
    const dates = ids && trip.days.filter(day => ids.includes(day.id)).map(day => formatDayShortDate(day.date));
    return (
      <PlaceCard key={place.id} tripId={trip.id} place={place} saved look="shop"
        meta={dates?.join(", ") || getEffectiveField(place.location)?.city}
        onOpen={onOpenPlace} onToggleSave={onRemovePlace} />
    );
  }), [filtered, viewMode, trip.days, trip.id, scheduledDaysByPlaceId, onOpenPlace, onRemovePlace]);

  function openCreateList() {
    setEditingList(null);
    setListName("");
    setListDesc("");
    setListColor(LIST_COLORS[placeLists.length % LIST_COLORS.length]);
    setListModalOpen(true);
  }

  function openEditList(list: PlaceList) {
    setEditingList(list);
    setListName(list.name);
    setListDesc(list.description ?? "");
    setListColor(list.color);
    setListModalOpen(true);
  }

  const resultsRef = useRef<HTMLDivElement>(null);
  useGlide(resultsRef, activeList?.id, { fade: true });

  const existingListNamesLower = new Set(
    placeLists.map((l) => l.name.trim().toLowerCase())
  );
  const missingEssentials = PLACE_LIST_TEMPLATES.filter(
    (t) => t.isEssential && !existingListNamesLower.has(t.name.toLowerCase())
  );

  function handleQuickAddTemplate(tpl: ListTemplate) {
    if (existingListNamesLower.has(tpl.name.toLowerCase())) return;
    onCreateList(tpl.name, tpl.description, tpl.color);
    setListModalOpen(false);
  }

  function handleAddMissingEssentials() {
    if (missingEssentials.length === 0) return;
    onCreateListsBatch(
      missingEssentials.map((t) => ({
        name: t.name,
        description: t.description,
        color: t.color,
      }))
    );
    setListModalOpen(false);
  }

  function handleListSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!listName.trim()) return;
    if (editingList) {
      onUpdateList({
        ...editingList,
        name: listName.trim(),
        description: listDesc.trim() || undefined,
        color: listColor,
      });
    } else {
      onCreateList(listName.trim(), listDesc.trim(), listColor);
    }
    setListModalOpen(false);
  }

  function handleExportKml() {
    const label = activeList
      ? `${trip.title} - ${activeList.name}`
      : `${trip.title} - All Saved Places`;
    const kml = buildKmlForPlaces({
      documentName: label,
      lists: activeList ? [activeList] : placeLists,
      places: filtered,
      travelerCount,
      rates,
    });
    downloadKmlFile(label, kml);
    setKmlGuideOpen(true);
  }

  return (
    <section className="guide" aria-label="Saved">
      <SectionHeader
        title="Saved"
        tools={
          <>
            {canEdit && (
              <IconButton
                icon={Plus}
                label="Add a place"
                onClick={() => onOpenAddPlace("places", activeList?.id ?? null)}
              />
            )}
            <span className={statusFilter !== "all" ? "is-filtering" : undefined}>
              <IconButton
                icon={SlidersHorizontal}
                label={statusFilter !== "all" ? "View and filters, some on" : "View and filters"}
                onClick={() => setChoosing(true)}
              />
            </span>
            {tools}
          </>
        }
      >
        <FilterBar
          label="Lists"
          options={[
            { id: "all", label: "All" },
            ...placeLists.map((l) => ({ id: l.id, label: l.name })),
          ]}
          value={activeList?.id ?? "all"}
          onChange={setSelectedListFilter}
        />
      </SectionHeader>

      {trip.savedPlaces.length > SEARCH_FROM && (
        <div className="winter saved-tools">
          <label className="field-search">
            <Search aria-hidden="true" />
            <input
              type="search"
              value={filterText}
              placeholder="Search"
              aria-label="Search saved places"
              onChange={(e) => setFilterText(e.target.value)}
            />
          </label>
        </div>
      )}

      <div className="winter">
        {viewMode === "cards" && filtered.length > 0 && (
          <div ref={resultsRef} className="guide-results layout-grid">
            {cards}
          </div>
        )}
        {viewMode === "map" && pins.length > 0 && (
          <TierMap
            key={trip.id}
            trip={trip}
            userId={currentUserId}
            onRank={onRank}
            results={pins}
            toPlace={(pin) => pin.place}
            isSaved={() => true}
            onOpen={onOpenPlace}
            onSave={onRemovePlace}
          />
        )}
        {viewMode === "map" && filtered.length > 0 && pins.length === 0 && (
          <p className="blank">None of these places has a location yet</p>
        )}

        {filtered.length === 0 && (
          <div className="blank">
            <PlacesToCome />
            <h2>
              {trip.savedPlaces.length === 0
                ? "Nothing saved yet"
                : filterText.trim()
                  ? "No matches"
                  : "Nothing here yet"}
            </h2>
            <button type="button" className="secondary" onClick={onExplore}>
              Browse places
            </button>
          </div>
        )}

      </div>

      <ModalSheet
        open={choosing}
        onClose={() => setChoosing(false)}
        title="View"
        cover={
          <FilterBar
            label="View"
            options={[
              { id: "cards", label: "Cards" },
              { id: "map", label: "Map" },
            ]}
            value={viewMode}
            onChange={setViewMode}
          />
        }
      >
        <div className="space-y-3">
          <div className="slip">
            <Field label="Show">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              >
                <option value="all">All places</option>
                <option value="unscheduled">Not in the plan</option>
                <option value="scheduled">In the plan</option>
              </select>
            </Field>
          </div>
          {(canEdit || multiStopMapsUrl || filtered.length > 0) && (
            <div className="slip">
              {canEdit && activeList && (
                <button
                  type="button"
                  className="sheet-row"
                  onClick={() => {
                    setChoosing(false);
                    openEditList(activeList);
                  }}
                >
                  Edit {activeList.name}
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  className="sheet-row"
                  onClick={() => {
                    setChoosing(false);
                    openCreateList();
                  }}
                >
                  New list
                </button>
              )}
              {multiStopMapsUrl && (
                <a href={multiStopMapsUrl} target="_blank" rel="noreferrer" className="sheet-row">
                  {filtered.length > 10 ? "Open the first 10 in Google Maps" : "Open in Google Maps"}
                </a>
              )}
              {filtered.length > 0 && (
                <button
                  type="button"
                  className="sheet-row"
                  onClick={() => {
                    setChoosing(false);
                    handleExportKml();
                  }}
                >
                  Export
                </button>
              )}
            </div>
          )}
        </div>
      </ModalSheet>

      {/* CREATE / EDIT LIST MODAL */}
      <ModalSheet
        open={listModalOpen}
        onClose={() => setListModalOpen(false)}
        title={editingList ? "Edit list" : "New list"}
        done={
          <button type="submit" form="saved-list" className="sheet-done">
            {editingList ? "Save" : "Create"}
          </button>
        }
      >
        <div className="space-y-3">
          {/* Quick Category Templates (only when creating a new list) */}
          {!editingList && (
            <section className="space-y-1">
              <ul className="slip slip-pairs">
                {PLACE_LIST_TEMPLATES.map((tpl) => {
                  const added = existingListNamesLower.has(tpl.name.toLowerCase());
                  return (
                    <li key={tpl.key}>
                      <button
                        type="button"
                        disabled={added}
                        onClick={() => handleQuickAddTemplate(tpl)}
                        className="slip-line w-full text-left disabled:text-muted"
                      >
                        <span
                          style={{ backgroundColor: tpl.color }}
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 text-sm leading-snug">{tpl.name}</span>
                        {added ? (
                          <Check className="h-4 w-4 shrink-0" aria-label="Added" />
                        ) : (
                          <Plus className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {missingEssentials.length > 1 && (
                <button
                  type="button"
                  onClick={handleAddMissingEssentials}
                  className="text-action"
                >
                  Add all
                </button>
              )}
            </section>
          )}

          <form id="saved-list" onSubmit={handleListSubmit} className="slip">
            <Field label="Name">
              <input
                type="text"
                required
                value={listName}
                onChange={(e) => setListName(e.target.value)}
                className="sheet-field w-full"
              />
            </Field>

            <Field label="Description">
              <input
                type="text"
                value={listDesc}
                onChange={(e) => setListDesc(e.target.value)}
                placeholder="Optional"
                className="sheet-field w-full"
              />
            </Field>

            <div className="cell-stack">
                <label
                  htmlFor="troupe-pin-color-picker"
                  className="cell-label"
                >
                  Color
                </label>

              <div className="flex flex-wrap items-center gap-2 pb-2 pt-1">
                {LIST_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setListColor(hex)}
                    aria-label={`Choose preset color ${hex}`}
                    style={{ backgroundColor: hex }}
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-white transition ${
                      listColor.toLowerCase() === hex.toLowerCase()
                        ? "ring-2 ring-offset-2 ring-accent scale-105"
                        : "opacity-85 hover:opacity-100"
                    }`}
                  >
                    {listColor.toLowerCase() === hex.toLowerCase() && (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                ))}

                {/* Custom Color Picker */}
                <label
                  htmlFor="troupe-pin-color-picker"
                  className={`relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium transition ${
                    !LIST_COLORS.some(
                      (c) => c.toLowerCase() === listColor.toLowerCase()
                    )
                      ? "border-accent bg-accent text-on-accent"
                      : "border-edge bg-surface text-ink hover:border-accent hover:bg-wash"
                  }`}
                >
                  <Palette className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Custom</span>
                  <input
                    id="troupe-pin-color-picker"
                    type="color"
                    value={listColor}
                    onChange={(e) => setListColor(e.target.value)}
                    aria-label="Pick custom pin color"
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </label>
              </div>
            </div>
          </form>
          {editingList && (
            <div className="slip">
              <button
                type="button"
                className="sheet-row sheet-remove"
                onClick={() => {
                  onDeleteList(editingList);
                  setSelectedListFilter("all");
                  setListModalOpen(false);
                }}
              >
                Delete list
              </button>
            </div>
          )}
        </div>
      </ModalSheet>

      {/* KML EXPORTED -> GOOGLE MY MAPS 3-STEP GUIDE MODAL */}
      <ModalSheet
        open={kmlGuideOpen}
        onClose={() => setKmlGuideOpen(false)}
        title="Open in My Maps"
        footer={
          <a
            href="https://www.google.com/mymaps"
            target="_blank"
            rel="noreferrer"
            className="primary flex-1"
          >
            <span>Google My Maps</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        }
      >
        <div className="text-sm text-ink">
          <ol className="slip">
            <li className="flex items-baseline gap-3 py-2.5">
              <span className="font-medium tabular-nums text-accent">
                1
              </span>
              <span>
                Open{" "}
                <a
                  href="https://www.google.com/mymaps"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-accent underline"
                >
                  Google My Maps
                </a>{" "}
                and choose <strong>Create a new map</strong>.
              </span>
            </li>
            <li className="flex items-baseline gap-3 py-2.5">
              <span className="font-medium tabular-nums text-accent">
                2
              </span>
              <span>
                Choose <strong>Import</strong> and pick the downloaded file.
              </span>
            </li>
            <li className="flex items-baseline gap-3 py-2.5">
              <span className="font-medium tabular-nums text-accent">
                3
              </span>
              <span>
                On your phone, open Google Maps, then <strong>You</strong> and{" "}
                <strong>Maps</strong>.
              </span>
            </li>
          </ol>

        </div>
      </ModalSheet>

    </section>
  );
});
