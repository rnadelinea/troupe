"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Download } from "@/components/icons";
import { ActivityTab } from "@/components/ActivityTab";
import { DetailsTab } from "@/components/DetailsTab";
import { OverviewTab } from "@/components/OverviewTab";
import { FilterBar, IconButton, SectionHeader } from "@/components/Shell";
import { TripDownloadRow } from "@/components/TripMedia";
import { isFirebaseConfigured } from "@/lib/firebase";
import { canShare } from "@/lib/sync/room";
import { tripRoute } from "@/lib/trip-route";
import type {
  CurrencyCode,
  ExchangeRatesState,
  ItineraryItem,
  Trip,
} from "@/types/trip";

export type TripSection = "details" | "budget" | "group";

const TRIP_SECTIONS: Array<{ id: TripSection; label: string }> = [
  { id: "details", label: "Details" },
  { id: "budget", label: "Budget" },
  { id: "group", label: "Group" },
];

type DetailsProps = React.ComponentProps<typeof DetailsTab>;
type ActivityProps = React.ComponentProps<typeof ActivityTab>;

interface TripTabProps {
  trip: Trip;
  section: TripSection;
  onChangeSection: (section: TripSection) => void;
  tripSwitcherOpen: boolean;
  onSwitchTrip: () => void;
  onOpenExport: () => void;
  tools: ReactNode;
  firebaseUid: string | null;
  currentUserId: string;
  isOwner: boolean;
  rates: ExchangeRatesState;
  refreshingRates: boolean;
  canUndo: boolean;
  online?: string[];
  onRefreshRates: () => void;
  onChangeCurrency: (next: CurrencyCode) => void;
  onSelectItem: (item: ItineraryItem) => void;
  onOpenFlight: (flightId: string) => void;
  onAddFlight: DetailsProps["onAddFlight"];
  onUpdateFlight: DetailsProps["onUpdateFlight"];
  onReadPass: DetailsProps["onReadPass"];
  onRemoveFlight: DetailsProps["onRemoveFlight"];
  onUpdateFlightAttachments: DetailsProps["onUpdateFlightAttachments"];
  onUpdateBookingScreenshots: DetailsProps["onUpdateBookingScreenshots"];
  onStayBooked: DetailsProps["onStayBooked"];
  onUpdateGeneralNotes: DetailsProps["onUpdateGeneralNotes"];
  onUpdateChecklist: DetailsProps["onUpdateChecklist"];
  onLogEmailInvite: ActivityProps["onLogEmailInvite"];
  onUndo: ActivityProps["onUndo"];
  onBeforeCopyInvite: ActivityProps["onBeforeCopyInvite"];
  onChangeRole: ActivityProps["onChangeRole"];
  onMakeOwner: ActivityProps["onMakeOwner"];
  onRemoveMember: ActivityProps["onRemove"];
  onResetInvite: ActivityProps["onResetInvite"];
  onLeave?: ActivityProps["onLeave"];
  onOpenPasses: () => void;
}

export function TripTab({
  trip,
  section,
  onChangeSection,
  tripSwitcherOpen,
  onSwitchTrip,
  onOpenExport,
  tools,
  firebaseUid,
  currentUserId,
  isOwner,
  rates,
  refreshingRates,
  canUndo,
  online,
  onRefreshRates,
  onChangeCurrency,
  onSelectItem,
  onOpenFlight,
  onAddFlight,
  onUpdateFlight,
  onReadPass,
  onRemoveFlight,
  onUpdateFlightAttachments,
  onUpdateBookingScreenshots,
  onStayBooked,
  onUpdateGeneralNotes,
  onUpdateChecklist,
  onLogEmailInvite,
  onUndo,
  onBeforeCopyInvite,
  onChangeRole,
  onMakeOwner,
  onRemoveMember,
  onResetInvite,
  onLeave,
  onOpenPasses,
}: TripTabProps) {
  const [shareable, setShareable] = useState(false);

  useEffect(() => {
    if (section === "group") void canShare().then(setShareable);
  }, [section]);

  return (
    <section className="guide" aria-label="Trip">
      <SectionHeader
        title={
          <button
            type="button"
            aria-haspopup="dialog"
            title="Switch or create a trip"
            onClick={onSwitchTrip}
          >
            <i className="min-w-0 truncate not-italic">{trip.title}</i>
            <ChevronDown
              className="trip-chevron"
              data-open={tripSwitcherOpen ? "" : undefined}
              aria-hidden="true"
            />
          </button>
        }
        tools={
          <>
            <IconButton icon={Download} label="Export or share" onClick={onOpenExport} />
            {tools}
          </>
        }
      >
        {tripRoute(trip) && <p className="trip-route">{tripRoute(trip)}</p>}
        <FilterBar
          label="Trip sections"
          options={TRIP_SECTIONS}
          value={section}
          onChange={(id) => {
            onChangeSection(id);
            window.scrollTo(0, 0);
          }}
        />
      </SectionHeader>
      <div className="trip-body">
        {section === "details" && (
          <>
            <div className="slip mb-5">
              <TripDownloadRow />
              <button type="button" className="sheet-row" onClick={onOpenPasses}>
                <span className="flex-1 text-left">Passes</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              </button>
            </div>
            <DetailsTab
              key={trip.id}
              trip={trip}
              firebaseUid={firebaseUid}
              currentUserId={currentUserId}
              onAddFlight={onAddFlight}
              onUpdateFlight={onUpdateFlight}
              onReadPass={onReadPass}
              onRemoveFlight={onRemoveFlight}
              onUpdateFlightAttachments={onUpdateFlightAttachments}
              onUpdateBookingScreenshots={onUpdateBookingScreenshots}
              onStayBooked={onStayBooked}
              onUpdateGeneralNotes={onUpdateGeneralNotes}
              onUpdateChecklist={onUpdateChecklist}
            />
          </>
        )}
        {section === "budget" && (
          <OverviewTab
            trip={trip}
            rates={rates}
            refreshingRates={refreshingRates}
            onRefreshRates={onRefreshRates}
            onChangeCurrency={onChangeCurrency}
            onSelectItem={onSelectItem}
            onOpenFlight={onOpenFlight}
          />
        )}
        {section === "group" && (
          <ActivityTab
            trip={trip}
            currentUserId={currentUserId}
            isOwner={isOwner}
            canUndo={canUndo}
            onLogEmailInvite={onLogEmailInvite}
            onUndo={onUndo}
            onBeforeCopyInvite={onBeforeCopyInvite}
            canShare={isFirebaseConfigured() || shareable}
            online={online}
            accounts={isFirebaseConfigured()}
            onChangeRole={onChangeRole}
            onMakeOwner={onMakeOwner}
            onRemove={onRemoveMember}
            onResetInvite={onResetInvite}
            onLeave={onLeave}
          />
        )}
      </div>
    </section>
  );
}
