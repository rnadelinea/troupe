"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  Bookmark,
  Check,
  Download,
  ExternalLink,
  LayoutGrid,
  Map as MapIcon,
  Navigation,
  Palette,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import { PlaceCard } from "@/components/PlaceCard";
import { PlacesMapView } from "@/components/PlacesMapView";
import { FilterBar, IconButton, SectionHeader } from "@/components/Shell";
import { formatPhp, getBudgetPhpPerPerson } from "@/lib/currency";
import {
  buildKmlForPlaces,
  buildMultiStopMapsUrl,
  downloadKmlFile,
} from "@/lib/google-maps";
import { PLACE_LIST_TEMPLATES, type ListTemplate } from "@/lib/list-templates";
import { formatDayShortDate } from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type ExchangeRatesState,
  type PlaceList,
  type SavedPlace,
  type Trip,
} from "@/types/trip";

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
  rates: ExchangeRatesState;
  onOpenAddPlace: (
    initialMode?: "places" | "klook" | "custom",
    defaultListId?: string | null
  ) => void;
  tools: ReactNode;
  onOpenPlace: (place: SavedPlace) => void;
  onExplore: () => void;
  onSchedulePlace: (place: SavedPlace, dayId: string) => void;
  onRemovePlace: (place: SavedPlace) => void;
  onCreateList: (name: string, description: string, color: string) => void;
  onCreateListsBatch: (
    lists: Array<{ name: string; description: string; color: string }>
  ) => void;
  onUpdateList: (list: PlaceList) => void;
  onDeleteList: (list: PlaceList) => void;
}

export function SavedTab({
  trip,
  rates,
  onOpenAddPlace,
  tools,
  onOpenPlace,
  onExplore,
  onSchedulePlace,
  onRemovePlace,
  onCreateList,
  onCreateListsBatch,
  onUpdateList,
  onDeleteList,
}: SavedTabProps) {
  const [selectedListFilter, setSelectedListFilter] = useState<string>("all");
  const [filterText, setFilterText] = useState("");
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
  const [lastKmlLabel, setLastKmlLabel] = useState("");

  // Reset trip-scoped filters whenever the user switches trips
  useEffect(() => {
    setSelectedListFilter("all");
    setFilterText("");
    setStatusFilter("all");
  }, [trip.id]);

  const placeLists = trip.placeLists ?? [];
  const travelerCount = Math.max(1, trip.members.length);

  const scheduledDaysByPlaceId = new Map<string, string[]>();
  for (const item of trip.items) {
    if (!item.savedPlaceId) continue;
    const day = trip.days.find((d) => d.id === item.dayId);
    if (!day) continue;
    const ids = scheduledDaysByPlaceId.get(item.savedPlaceId) ?? [];
    if (!ids.includes(day.id)) ids.push(day.id);
    scheduledDaysByPlaceId.set(item.savedPlaceId, ids);
  }

  const activeList = placeLists.find((l) => l.id === selectedListFilter) ?? null;

  const filtered = trip.savedPlaces.filter((place) => {
    if (selectedListFilter === "unlisted") {
      if (place.listIds && place.listIds.length > 0) return false;
    } else if (selectedListFilter !== "all") {
      if (!place.listIds?.includes(selectedListFilter)) return false;
    }

    const isSched = scheduledDaysByPlaceId.has(place.id);
    if (statusFilter === "unscheduled" && isSched) return false;
    if (statusFilter === "scheduled" && !isSched) return false;

    if (!filterText.trim()) return true;
    const effLoc = getEffectiveField(place.location);
    const hay = `${place.name} ${effLoc?.city ?? ""} ${effLoc?.address ?? ""} ${place.category}`.toLowerCase();
    return hay.includes(filterText.trim().toLowerCase());
  });

  const multiStopMapsUrl = buildMultiStopMapsUrl(filtered);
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
      ratesToPhp: rates.toPhp,
    });
    downloadKmlFile(label, kml);
    setLastKmlLabel(label);
    setKmlGuideOpen(true);
  }

  return (
    <section className="guide" aria-label="Saved">
      <SectionHeader
        title="Saved"
        tools={
          <>
            <IconButton
              icon={Plus}
              label="Add a place"
              onClick={() => onOpenAddPlace("places", activeList?.id ?? null)}
            />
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
        >
          <button type="button" onClick={openCreateList}>
            New list
          </button>
        </FilterBar>
      </SectionHeader>

      <div className="winter">
        {trip.savedPlaces.length > 0 && (
          <div className="saved-tools">
            <label className="field-search">
              <Search aria-hidden="true" />
              <input
                type="search"
                value={filterText}
                placeholder="Find a place or city"
                aria-label="Filter saved places"
                onChange={(e) => setFilterText(e.target.value)}
              />
            </label>
            <IconButton
              icon={viewMode === "map" ? LayoutGrid : MapIcon}
              label={viewMode === "map" ? "Show as cards" : "Show on a map"}
              onClick={() => setViewMode(viewMode === "map" ? "cards" : "map")}
            />
          </div>
        )}
        {activeList && (
          <div className="list-line">
            <i
              className="list-dot"
              style={{ backgroundColor: activeList.color }}
              aria-hidden="true"
            />
            <span className="ml-1">{activeList.description || activeList.name}</span>
            <IconButton
              icon={Pencil}
              label={`Edit ${activeList.name}`}
              className="map-link"
              onClick={() => openEditList(activeList)}
            />
          </div>
        )}
        {trip.savedPlaces.length > 0 && (
          <div className="result-tools">
            <select
              aria-label="Planned or not"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            >
              <option value="all">Planned or not</option>
              <option value="unscheduled">Not planned yet</option>
              <option value="scheduled">Planned</option>
            </select>
            <span>
              {filtered.length} {filtered.length === 1 ? "place" : "places"}
            </span>
          </div>
        )}
      </div>

      {viewMode === "map" && filtered.length > 0 && (
        <div className="pt-1">
          <PlacesMapView
            places={filtered}
            placeLists={placeLists}
            activeListColor={activeList?.color}
            days={trip.days}
            scheduledDaysByPlaceId={scheduledDaysByPlaceId}
            travelerCount={travelerCount}
            rates={rates}
            onSchedulePlace={onSchedulePlace}
          />
        </div>
      )}

      <div className="winter">
        {viewMode === "cards" && filtered.length > 0 && (
          <div className="guide-results layout-grid">
            {filtered.map((place) => {
              const city = getEffectiveField(place.location)?.city;
              const price = getBudgetPhpPerPerson(
                getEffectiveField(place.budget),
                travelerCount,
                rates.toPhp
              );
              const dates = trip.days
                .filter((d) => scheduledDaysByPlaceId.get(place.id)?.includes(d.id))
                .map((d) => formatDayShortDate(d.date));
              return (
                <PlaceCard
                  key={place.id}
                  tripId={trip.id}
                  place={place}
                  saved
                  meta={[city, dates.join(", "), price > 0 ? formatPhp(price) : ""]
                    .filter(Boolean)
                    .join(" · ")}
                  onOpen={() => onOpenPlace(place)}
                  onToggleSave={() => onRemovePlace(place)}
                />
              );
            })}
          </div>
        )}

        {filtered.length === 0 && (
          <div className="blank">
            <Bookmark aria-hidden="true" />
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

        {filtered.length > 0 && (
          <div className="result-more">
            <div>
              {multiStopMapsUrl && (
                <a href={multiStopMapsUrl} target="_blank" rel="noreferrer" className="secondary">
                  <Navigation aria-hidden="true" />
                  {filtered.length > 10 ? "Open the first 10 in Google Maps" : "Open in Google Maps"}
                </a>
              )}
              <button type="button" className="secondary" onClick={handleExportKml}>
                <Download aria-hidden="true" />
                Export for My Maps
              </button>
            </div>
          </div>
        )}
      </div>

      {/* CREATE / EDIT LIST MODAL */}
      <ModalSheet
        open={listModalOpen}
        onClose={() => setListModalOpen(false)}
        title={editingList ? `Edit "${editingList.name}"` : "Create Location List"}
        subtitle="Pick a ready-made category template or create your own custom list"
      >
        <div className="space-y-4">
          {/* Quick Category Templates (only when creating a new list) */}
          {!editingList && (
            <section className="rounded-2xl border border-line bg-wash p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-muted">
                  Quick Category Templates
                </h2>
                {missingEssentials.length > 0 && (
                  <button
                    type="button"
                    onClick={handleAddMissingEssentials}
                    className="rounded-lg bg-accent px-2.5 py-1 text-xs font-bold text-on-accent hover:bg-ink"
                  >
                    + Add {missingEssentials.length} Essentials
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {PLACE_LIST_TEMPLATES.map((tpl) => {
                  const alreadyExists = existingListNamesLower.has(
                    tpl.name.toLowerCase()
                  );
                  return (
                    <button
                      key={tpl.key}
                      type="button"
                      disabled={alreadyExists}
                      onClick={() => handleQuickAddTemplate(tpl)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition ${
                        alreadyExists
                          ? "border-line bg-wash text-hint cursor-not-allowed"
                          : "border-line bg-surface text-ink hover:border-accent hover:bg-selected"
                      }`}
                    >
                      <span
                        style={{ backgroundColor: tpl.color }}
                        className={`h-2.5 w-2.5 rounded-full ${
                          alreadyExists ? "opacity-40" : ""
                        }`}
                        aria-hidden="true"
                      />
                      <span>{tpl.name}</span>
                      {alreadyExists ? (
                        <Check className="h-3 w-3 text-accent" aria-hidden="true" />
                      ) : (
                        <Plus className="h-3 w-3 text-hint" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <form onSubmit={handleListSubmit} className="space-y-4">
            {!editingList && (
              <p className="text-xs font-bold text-muted">
                Or Create Custom List
              </p>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                List Name
              </label>
              <input
                type="text"
                required
                value={listName}
                onChange={(e) => setListName(e.target.value)}
                placeholder="e.g., Rainy Day Backups or Ginza Thrift"
                className="w-full rounded-xl border border-line bg-wash px-3 py-2.5 text-sm outline-none focus:border-accent focus:bg-surface"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Short Description (optional)
              </label>
              <input
                type="text"
                value={listDesc}
                onChange={(e) => setListDesc(e.target.value)}
                placeholder="e.g., Tax-free thrift shops & bookstores"
                className="w-full rounded-xl border border-line bg-wash px-3 py-2.5 text-sm outline-none focus:border-accent focus:bg-surface"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="troupe-pin-color-picker"
                  className="text-xs font-semibold text-ink"
                >
                  Pin Color
                </label>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
                  <span
                    style={{ backgroundColor: listColor }}
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white"
                    aria-hidden="true"
                  >
                    1
                  </span>
                  <code className="">{listColor}</code>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {LIST_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setListColor(hex)}
                    aria-label={`Choose preset color ${hex}`}
                    style={{ backgroundColor: hex }}
                    className={`flex h-8 w-8 items-center justify-center rounded-full text-white transition ${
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
                  className={`relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition ${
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

            <div className="flex items-center gap-2 pt-1">
              {editingList && (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteList(editingList);
                    setSelectedListFilter("all");
                    setListModalOpen(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2.5 text-xs font-semibold text-danger hover:bg-danger/10"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              )}
              <button
                type="submit"
                className="flex-1 rounded-xl bg-accent py-2.5 text-sm font-semibold text-on-accent hover:bg-ink"
              >
                {editingList ? "Save List" : "Create Custom List"}
              </button>
            </div>
          </form>
        </div>
      </ModalSheet>

      {/* KML EXPORTED -> GOOGLE MY MAPS 3-STEP GUIDE MODAL */}
      <ModalSheet
        open={kmlGuideOpen}
        onClose={() => setKmlGuideOpen(false)}
        title="KML Exported for Google Maps"
        subtitle={`${lastKmlLabel} · 100% free via Google My Maps`}
      >
        <div className="space-y-3.5 text-xs text-ink">
          <p className="rounded-xl bg-selected p-3 font-medium text-accent">
            Your <strong>.kml</strong> file has been downloaded with all pins,
            notes, Klook links, and PHP estimates grouped by list.
          </p>

          <ol className="space-y-2.5 pl-1">
            <li className="flex items-start gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-on-accent">
                1
              </span>
              <span>
                Open{" "}
                <a
                  href="https://www.google.com/mymaps"
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold text-accent underline"
                >
                  Google My Maps
                </a>{" "}
                and click <strong>Create a new map</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-on-accent">
                2
              </span>
              <span>
                Click <strong>Import</strong> in the left layer panel and upload
                the downloaded <code>.kml</code> file.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-on-accent">
                3
              </span>
              <span>
                On your phone, open the regular <strong>Google Maps app</strong>{" "}
                → tap <strong>You</strong> (Saved) → <strong>Maps</strong> to
                overlay all your Troupe pins live!
              </span>
            </li>
          </ol>

          <a
            href="https://www.google.com/mymaps"
            target="_blank"
            rel="noreferrer"
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-accent py-2.5 text-xs font-bold text-on-accent hover:bg-ink"
          >
            <span>Open Google My Maps</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </ModalSheet>

    </section>
  );
}
