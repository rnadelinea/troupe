"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Clapperboard,
  Download,
  ExternalLink,
  FolderPlus,
  LayoutGrid,
  Map as MapIcon,
  MapPin,
  Navigation,
  Palette,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Tag,
  Ticket,
  Trash2,
} from "lucide-react";
import { CoverPhotoBanner } from "@/components/CoverPhotoBanner";
import { GuideCard } from "@/components/GuideCard";
import { ModalSheet } from "@/components/ModalSheet";
import { PlacesMapView } from "@/components/PlacesMapView";
import { ScheduleDayButton } from "@/components/ScheduleDayButton";
import { SuggestPlacesModal } from "@/components/SuggestPlacesModal";
import {
  formatCurrency,
  formatPhp,
  getBudgetPhpPerPerson,
} from "@/lib/currency";
import {
  buildKmlForPlaces,
  buildMultiStopMapsUrl,
  buildSinglePlaceMapsUrl,
  downloadKmlFile,
} from "@/lib/google-maps";
import { findGuide, guidePhotoUrl, inGuideSeason } from "@/lib/guide";
import { PLACE_LIST_TEMPLATES, type ListTemplate } from "@/lib/list-templates";
import { CATEGORY_STYLE } from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type ExchangeRatesState,
  type ImageAttachment,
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

interface PlacesTabProps {
  trip: Trip;
  tripCities: string[];
  firebaseUid: string | null;
  currentUserId: string;
  rates: ExchangeRatesState;
  onOpenAddPlace: (
    initialMode?: "places" | "klook" | "custom",
    defaultListId?: string | null
  ) => void;
  onSavePlace: (place: SavedPlace, scheduleDayId?: string | null) => void;
  onSavePlacesBatch: (places: SavedPlace[]) => void;
  onSchedulePlace: (place: SavedPlace, dayId: string) => void;
  onRemovePlace: (place: SavedPlace) => void;
  onUpdatePlaceAttachments: (
    placeId: string,
    attachments: ImageAttachment[],
    addedLabel?: string
  ) => void;
  onCreateList: (name: string, description: string, color: string) => void;
  onCreateListsBatch: (
    lists: Array<{ name: string; description: string; color: string }>
  ) => void;
  onUpdateList: (list: PlaceList) => void;
  onDeleteList: (list: PlaceList) => void;
  onTogglePlaceList: (placeId: string, listId: string) => void;
  onOpenReels: (url?: string) => void;
}

export function PlacesTab({
  trip,
  tripCities,
  firebaseUid,
  currentUserId,
  rates,
  onOpenAddPlace,
  onSavePlace,
  onSavePlacesBatch,
  onSchedulePlace,
  onRemovePlace,
  onUpdatePlaceAttachments,
  onCreateList,
  onCreateListsBatch,
  onUpdateList,
  onDeleteList,
  onTogglePlaceList,
  onOpenReels,
}: PlacesTabProps) {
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

  // Assign-lists picker modal for a specific place
  const [assignPlaceId, setAssignPlaceId] = useState<string | null>(null);

  // KML / Google My Maps guide modal
  const [kmlGuideOpen, setKmlGuideOpen] = useState(false);
  const [lastKmlLabel, setLastKmlLabel] = useState("");
  const [suggestModalOpen, setSuggestModalOpen] = useState(false);

  // Reset trip-scoped filters whenever the user switches trips
  useEffect(() => {
    setSelectedListFilter("all");
    setFilterText("");
    setStatusFilter("all");
    setAssignPlaceId(null);
    setSuggestModalOpen(false);
  }, [trip.id]);

  const placeLists = trip.placeLists ?? [];
  const travelerCount = Math.max(1, trip.members.length);

  const scheduledDaysByPlaceId = new Map<string, string[]>();
  const scheduledDayNumsByPlaceId = new Map<string, number[]>();
  for (const item of trip.items) {
    if (!item.savedPlaceId) continue;
    const day = trip.days.find((d) => d.id === item.dayId);
    if (!day) continue;
    const ids = scheduledDaysByPlaceId.get(item.savedPlaceId) ?? [];
    if (!ids.includes(day.id)) ids.push(day.id);
    scheduledDaysByPlaceId.set(item.savedPlaceId, ids);

    const nums = scheduledDayNumsByPlaceId.get(item.savedPlaceId) ?? [];
    if (!nums.includes(day.dayNumber)) nums.push(day.dayNumber);
    nums.sort((a, b) => a - b);
    scheduledDayNumsByPlaceId.set(item.savedPlaceId, nums);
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
  const assignPlace = assignPlaceId
    ? trip.savedPlaces.find((p) => p.id === assignPlaceId) ?? null
    : null;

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
    <div className="space-y-3.5 pb-24 lg:pb-8">
      {/* CUSTOM LISTS PILL BAR */}
      <div className="day-strip-scroller items-center gap-2 pb-1" role="tablist" aria-label="Saved location lists">
        <button
          type="button"
          role="tab"
          aria-selected={selectedListFilter === "all"}
          onClick={() => setSelectedListFilter("all")}
          className={`day-strip-item inline-flex items-center gap-1.5 rounded-2xl border px-3.5 py-2 text-xs font-bold transition ${
            selectedListFilter === "all"
              ? "border-teal-700 bg-teal-700 text-white shadow-xs"
              : "border-slate-200 bg-white text-slate-700 hover:border-teal-300"
          }`}
        >
          <span>All Places</span>
          <span
            className={`rounded-full px-1.5 py-0.2 text-[10px] ${
              selectedListFilter === "all"
                ? "bg-teal-800 text-teal-100"
                : "bg-slate-100 text-slate-500"
            }`}
          >
            {trip.savedPlaces.length}
          </span>
        </button>

        {placeLists.map((list) => {
          const count = trip.savedPlaces.filter((p) =>
            p.listIds?.includes(list.id)
          ).length;
          const active = selectedListFilter === list.id;
          return (
            <button
              key={list.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedListFilter(list.id)}
              className={`day-strip-item inline-flex items-center gap-1.5 rounded-2xl border px-3.5 py-2 text-xs font-bold transition ${
                active
                  ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
              }`}
            >
              <span
                style={{ backgroundColor: list.color }}
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                aria-hidden="true"
              />
              <span>{list.name}</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                  active
                    ? "bg-white/20 text-white"
                    : "bg-slate-100 text-slate-500"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={openCreateList}
          className="day-strip-item inline-flex items-center gap-1 rounded-2xl border border-dashed border-teal-400 bg-teal-50/60 px-3.5 py-2 text-xs font-bold text-teal-800 hover:bg-teal-100"
        >
          <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>New List</span>
        </button>
      </div>

      {/* ACTIVE LIST / GOOGLE MAPS + KML + VIEW CONTROLS CARD */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {activeList && (
                <span
                  style={{ backgroundColor: activeList.color }}
                  className="h-3 w-3 shrink-0 rounded-full"
                  aria-hidden="true"
                />
              )}
              <h2 className="text-base font-bold text-slate-900">
                {activeList ? activeList.name : "All Saved Locations"}
              </h2>
              {activeList && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditList(activeList)}
                    aria-label={`Edit ${activeList.name} list`}
                    title="Edit list"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-teal-400 hover:text-teal-700"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteList(activeList);
                      setSelectedListFilter("all");
                    }}
                    aria-label={`Delete ${activeList.name} list`}
                    title="Delete list (places stay in All Places)"
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                </div>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {activeList?.description
                ? activeList.description
                : "Organize places into custom lists, browse on OpenStreetMap, or open in Google Maps ($0)."}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSuggestModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-bold text-teal-800 shadow-2xs hover:bg-teal-100"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Suggest Places</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenReels()}
              className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-bold text-teal-800 shadow-2xs hover:bg-teal-100"
            >
              <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reels</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenAddPlace("klook", activeList?.id ?? null)}
              className="inline-flex items-center gap-1 rounded-xl bg-[#ff5b00] px-3 py-2 text-xs font-bold text-white shadow-2xs hover:bg-[#e55200]"
            >
              <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Klook</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenAddPlace("places", activeList?.id ?? null)}
              className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-2 text-xs font-bold text-white shadow-2xs hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Place</span>
            </button>
          </div>
        </div>

        {/* $0 Google Maps Multi-Stop + KML Export + Cards/OSM Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-100 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {multiStopMapsUrl ? (
              <a
                href={multiStopMapsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-100"
              >
                <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Open {Math.min(filtered.length, 10)} in Google Maps
                </span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            ) : (
              <span className="text-xs text-slate-400">
                Add places to open in Google Maps
              </span>
            )}

            {filtered.length > 0 && (
              <button
                type="button"
                onClick={handleExportKml}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                <Download className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                <span>Export .KML (My Maps)</span>
              </button>
            )}
          </div>

          {/* Cards vs OpenStreetMap Toggle */}
          <div
            role="tablist"
            aria-label="Places view mode"
            className="inline-flex rounded-xl bg-slate-100 p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "cards"}
              onClick={() => setViewMode("cards")}
              className={`troupe-tab inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                viewMode === "cards"
                  ? "bg-white text-teal-800 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              <span>List</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "map"}
              onClick={() => setViewMode("map")}
              className={`troupe-tab inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                viewMode === "map"
                  ? "bg-white text-teal-800 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Map (OSM)</span>
            </button>
          </div>
        </div>

        {/* Search + Status */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[11rem]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter places by name or city..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none focus:border-teal-600 focus:bg-white"
            />
          </div>

          <div className="flex rounded-xl bg-slate-100 p-0.5 text-xs">
            {(
              [
                { id: "all", label: "All" },
                { id: "unscheduled", label: "Unscheduled" },
                { id: "scheduled", label: "Scheduled" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                  statusFilter === opt.id
                    ? "bg-white text-teal-800 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* OPENSTREETMAP INTERACTIVE MAP VIEW */}
      {viewMode === "map" && (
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
      )}

      {/* CARDS LIST VIEW */}
      {viewMode === "cards" && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((place) => {
            const effLoc = getEffectiveField(place.location);
            const effBudget = getEffectiveField(place.budget);
            const phpPerPax = getBudgetPhpPerPerson(
              effBudget,
              travelerCount,
              rates.toPhp
            );
            const cat = CATEGORY_STYLE[place.category];
            const scheduledDayNums = scheduledDayNumsByPlaceId.get(place.id) ?? [];
            const scheduledDayIds = scheduledDaysByPlaceId.get(place.id) ?? [];
            const addedByName =
              trip.members.find((m) => m.id === place.addedBy)?.name ??
              "Companion";
            const assignedLists = placeLists.filter((l) =>
              place.listIds?.includes(l.id)
            );
            const guide = findGuide(place);
            const singleMapsUrl = buildSinglePlaceMapsUrl(place.name, effLoc);

            return (
              <article
                key={place.id}
                className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs"
              >
                <div>
                  <CoverPhotoBanner
                    tripId={trip.id}
                    firebaseUid={firebaseUid}
                    currentUserId={currentUserId}
                    attachments={place.attachments ?? []}
                    searchQuery={place.name}
                    searchCity={effLoc?.city}
                    guidePhotoUrl={guidePhotoUrl(guide)}
                    heightClass="h-36"
                    roundedClass="rounded-t-2xl"
                    onChange={(next, addedLabel) =>
                      onUpdatePlaceAttachments(place.id, next, addedLabel)
                    }
                    topLeftSlot={
                      <>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold shadow-2xs backdrop-blur-xs ${cat.badge}`}
                        >
                          {cat.label}
                        </span>
                        {place.klookUrl && (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-white/90 px-2 py-0.5 text-[10px] font-bold text-[#ff5b00] shadow-2xs backdrop-blur-xs">
                            <Ticket className="h-3 w-3" aria-hidden="true" />
                            Klook
                          </span>
                        )}
                        {scheduledDayNums.length > 0 && (
                          <span className="rounded-md bg-teal-700/90 px-2 py-0.5 text-[10px] font-bold text-white shadow-2xs backdrop-blur-xs">
                            Day {scheduledDayNums.join(", ")}
                          </span>
                        )}
                      </>
                    }
                    topRightSlot={
                      <button
                        type="button"
                        onClick={() => onRemovePlace(place)}
                        aria-label={`Remove ${place.name} from saved places`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-950/55 text-white backdrop-blur-xs hover:bg-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    }
                  />

                  <div className="px-4 pt-3">
                    <h3 className="text-sm font-bold text-slate-900">
                      {place.name}
                    </h3>
                    {effLoc && (
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                        <MapPin
                          className="h-3.5 w-3.5 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {effLoc.city} · {effLoc.address}
                        </span>
                      </p>
                    )}

                    {/* Custom List Membership Chips */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {assignedLists.map((list) => (
                        <button
                          key={list.id}
                          type="button"
                          onClick={() => setAssignPlaceId(place.id)}
                          className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:border-slate-300"
                        >
                          <span
                            style={{ backgroundColor: list.color }}
                            className="h-2 w-2 rounded-full"
                            aria-hidden="true"
                          />
                          <span>{list.name}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setAssignPlaceId(place.id)}
                        className="inline-flex items-center gap-1 rounded-full border border-dashed border-slate-300 px-2 py-0.5 text-[10px] font-semibold text-slate-500 hover:border-teal-500 hover:text-teal-700"
                      >
                        <Tag className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>{assignedLists.length > 0 ? "Edit lists" : "+ List"}</span>
                      </button>
                    </div>

                    {place.notes && (
                      <p className="mt-2 rounded-xl bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600 line-clamp-2">
                        {place.notes}
                      </p>
                    )}

                    {guide && (
                      <details className="mt-2">
                        <summary className="py-1 text-xs font-bold text-teal-800">
                          Hours, access and links
                        </summary>
                        <div className="pt-1.5">
                          <GuideCard
                            guide={guide}
                            inSeason={inGuideSeason(trip)}
                            onWatchReel={(code) =>
                              onOpenReels(`https://www.instagram.com/p/${code}/`)
                            }
                          />
                        </div>
                      </details>
                    )}
                  </div>
                </div>

                <div className="mt-3.5 flex items-end justify-between gap-2 border-t border-slate-100 px-4 pb-4 pt-3">
                  <div className="tabular-nums">
                    {effBudget && effBudget.amount > 0 ? (
                      <>
                        <p className="text-sm font-extrabold text-slate-900">
                          {formatCurrency(effBudget.amount, effBudget.currency)}
                        </p>
                        <p className="text-[11px] font-semibold text-teal-700">
                          ≈ {formatPhp(phpPerPax)}/pax
                        </p>
                      </>
                    ) : (
                      <p className="text-xs font-medium text-slate-400">
                        Free / TBD
                      </p>
                    )}
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      Added by {addedByName}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <a
                      href={singleMapsUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open ${place.name} in Google Maps`}
                      title="Open in Google Maps"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:border-teal-400 hover:text-teal-700"
                    >
                      <MapPin className="h-4 w-4" aria-hidden="true" />
                    </a>
                    {place.klookUrl && (
                      <a
                        href={place.klookUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${place.name} on Klook`}
                        title="Open on Klook"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:border-orange-300 hover:text-[#ff5b00]"
                      >
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      </a>
                    )}
                    <ScheduleDayButton
                      days={trip.days}
                      scheduledDayIds={scheduledDayIds}
                      onSelectDay={(dayId) => onSchedulePlace(place, dayId)}
                      ariaLabel={`Add ${place.name} to a day`}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {filtered.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-10 text-center px-4">
          <p className="text-sm font-semibold text-slate-700">
            {activeList
              ? `No locations in "${activeList.name}" yet`
              : "No saved places match your filter"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Search places, paste a Klook link, or assign existing saved spots to this list.
          </p>
          <button
            type="button"
            onClick={() => onOpenAddPlace("places", activeList?.id ?? null)}
            className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-800"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Location to {activeList ? activeList.name : "Pool"}</span>
          </button>
        </div>
      )}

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
            <section className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  Quick Category Templates
                </h2>
                {missingEssentials.length > 0 && (
                  <button
                    type="button"
                    onClick={handleAddMissingEssentials}
                    className="rounded-lg bg-teal-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-teal-800"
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
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                        alreadyExists
                          ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                          : "border-slate-200 bg-white text-slate-800 hover:border-teal-500 hover:bg-teal-50/60"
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
                        <Check className="h-3 w-3 text-teal-600" aria-hidden="true" />
                      ) : (
                        <Plus className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <form onSubmit={handleListSubmit} className="space-y-4">
            {!editingList && (
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Or Create Custom List
              </p>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                List Name
              </label>
              <input
                type="text"
                required
                value={listName}
                onChange={(e) => setListName(e.target.value)}
                placeholder="e.g., Rainy Day Backups or Ginza Thrift"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Short Description (optional)
              </label>
              <input
                type="text"
                value={listDesc}
                onChange={(e) => setListDesc(e.target.value)}
                placeholder="e.g., Tax-free thrift shops & bookstores"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="troupe-pin-color-picker"
                  className="text-xs font-semibold text-slate-700"
                >
                  Pin Color
                </label>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                  <span
                    style={{ backgroundColor: listColor }}
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full border-2 border-white text-[9px] font-extrabold text-white shadow-xs"
                    aria-hidden="true"
                  >
                    1
                  </span>
                  <code className="uppercase">{listColor}</code>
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
                        ? "ring-2 ring-offset-2 ring-slate-900 scale-105"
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
                  className={`relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition ${
                    !LIST_COLORS.some(
                      (c) => c.toLowerCase() === listColor.toLowerCase()
                    )
                      ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                      : "border-slate-300 bg-white text-slate-700 hover:border-teal-500 hover:bg-slate-50"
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
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              )}
              <button
                type="submit"
                className="flex-1 rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
              >
                {editingList ? "Save List" : "Create Custom List"}
              </button>
            </div>
          </form>
        </div>
      </ModalSheet>

      {/* ASSIGN PLACE TO LISTS MODAL */}
      <ModalSheet
        open={Boolean(assignPlace)}
        onClose={() => setAssignPlaceId(null)}
        title="Assign to Lists"
        subtitle={assignPlace?.name}
      >
        {assignPlace && (
          <div className="space-y-2.5">
            {placeLists.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                No custom lists yet. Create one first!
              </p>
            ) : (
              placeLists.map((list) => {
                const checked = Boolean(assignPlace.listIds?.includes(list.id));
                return (
                  <button
                    key={list.id}
                    type="button"
                    onClick={() => onTogglePlaceList(assignPlace.id, list.id)}
                    className={`flex w-full items-center justify-between rounded-xl border p-3 text-left transition ${
                      checked
                        ? "border-teal-600 bg-teal-50/70"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        style={{ backgroundColor: list.color }}
                        className="h-3 w-3 rounded-full shrink-0"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          {list.name}
                        </p>
                        {list.description && (
                          <p className="text-[11px] text-slate-500">
                            {list.description}
                          </p>
                        )}
                      </div>
                    </div>
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-md border ${
                        checked
                          ? "border-teal-700 bg-teal-700 text-white"
                          : "border-slate-300 bg-white"
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                    </span>
                  </button>
                );
              })
            )}
            <button
              type="button"
              onClick={() => {
                setAssignPlaceId(null);
                openCreateList();
              }}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-teal-400 bg-teal-50/50 py-2.5 text-xs font-bold text-teal-800 hover:bg-teal-100"
            >
              <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>+ Create Another List</span>
            </button>
          </div>
        )}
      </ModalSheet>

      {/* KML EXPORTED -> GOOGLE MY MAPS 3-STEP GUIDE MODAL */}
      <ModalSheet
        open={kmlGuideOpen}
        onClose={() => setKmlGuideOpen(false)}
        title="KML Exported for Google Maps"
        subtitle={`${lastKmlLabel} · 100% free via Google My Maps`}
      >
        <div className="space-y-3.5 text-xs text-slate-700">
          <p className="rounded-xl bg-teal-50 p-3 font-medium text-teal-900">
            Your <strong>.kml</strong> file has been downloaded with all pins,
            notes, Klook links, and PHP estimates grouped by list.
          </p>

          <ol className="space-y-2.5 pl-1">
            <li className="flex items-start gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[11px] font-bold text-white">
                1
              </span>
              <span>
                Open{" "}
                <a
                  href="https://www.google.com/mymaps"
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold text-teal-700 underline"
                >
                  Google My Maps
                </a>{" "}
                and click <strong>Create a new map</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[11px] font-bold text-white">
                2
              </span>
              <span>
                Click <strong>Import</strong> in the left layer panel and upload
                the downloaded <code>.kml</code> file.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[11px] font-bold text-white">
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
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 py-2.5 text-xs font-bold text-white hover:bg-teal-800"
          >
            <span>Open Google My Maps</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </ModalSheet>

      <SuggestPlacesModal
        open={suggestModalOpen}
        onClose={() => setSuggestModalOpen(false)}
        trip={trip}
        tripCities={tripCities}
        currentUserId={currentUserId}
        rates={rates}
        onSavePlace={onSavePlace}
        onSavePlacesBatch={onSavePlacesBatch}
      />
    </div>
  );
}
