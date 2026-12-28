"use client";

import type { RefObject } from "react";
import { CheckOutFields } from "@/components/CheckOutFields";
import { Field } from "@/components/Field";
import { FilterBar } from "@/components/Shell";
import { TypePicker } from "@/components/TypePicker";
import { SUPPORTED_CURRENCIES } from "@/lib/currency";
import { formatDuration } from "@/lib/travel";
import type { CurrencyCode, PlaceCategory, TripDay } from "@/types/trip";

const DURATIONS = [45, 60, 90, 120, 180];

interface CustomPlaceFormProps {
  formRef: RefObject<HTMLFormElement | null>;
  activeCity: string;
  customName: string;
  onNameChange: (name: string) => void;
  customCategory: PlaceCategory;
  onCategoryChange: (cat: PlaceCategory) => void;
  customCity: string;
  onCityChange: (city: string) => void;
  customAddress: string;
  onAddressChange: (address: string) => void;
  customAmount: string;
  onAmountChange: (amount: string) => void;
  customCurrency: CurrencyCode;
  onCurrencyChange: (currency: CurrencyCode) => void;
  customUnit: "per_person" | "group_total";
  onUnitChange: (unit: "per_person" | "group_total") => void;
  isStay: boolean;
  tripDays: TripDay[];
  checkIn: number;
  checkInTime: string;
  onCheckInTimeChange: (time: string) => void;
  customNights: number;
  onNightsChange: (nights: number) => void;
  checkOutTime: string;
  onCheckOutTimeChange: (time: string) => void;
  customDuration: number;
  onDurationChange: (duration: number) => void;
  customNotes: string;
  onNotesChange: (notes: string) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function CustomPlaceForm({
  formRef,
  activeCity,
  customName,
  onNameChange,
  customCategory,
  onCategoryChange,
  customCity,
  onCityChange,
  customAddress,
  onAddressChange,
  customAmount,
  onAmountChange,
  customCurrency,
  onCurrencyChange,
  customUnit,
  onUnitChange,
  isStay,
  tripDays,
  checkIn,
  checkInTime,
  onCheckInTimeChange,
  customNights,
  onNightsChange,
  checkOutTime,
  onCheckOutTimeChange,
  customDuration,
  onDurationChange,
  customNotes,
  onNotesChange,
  onSubmit,
}: CustomPlaceFormProps) {
  return (
    <form ref={formRef} onSubmit={onSubmit} className="slip">
      <Field label="Name">
        <input
          type="text"
          required
          value={customName}
          onChange={(e) => onNameChange(e.target.value)}
          className="sheet-field w-full"
        />
      </Field>

      <TypePicker value={customCategory} onChange={onCategoryChange} />
      <div className="slip-row">
        <Field label="City">
          <input
            type="text"
            value={customCity}
            onChange={(e) => onCityChange(e.target.value)}
            placeholder={activeCity || "City"}
            className="sheet-field w-full"
          />
        </Field>
      </div>

      <Field label="Address">
        <input
          type="text"
          value={customAddress}
          onChange={(e) => onAddressChange(e.target.value)}
          className="sheet-field w-full"
        />
      </Field>

      <div className="slip-row slip-money">
        <Field label="Cost">
          <input
            type="number"
            min="0"
            step="any"
            value={customAmount}
            onChange={(e) => onAmountChange(e.target.value)}
            placeholder="0"
            className="sheet-field w-full tabular-nums"
          />
        </Field>
        <Field label="Currency">
          <select
            value={customCurrency}
            onChange={(e) => onCurrencyChange(e.target.value as CurrencyCode)}
            className="sheet-field w-full"
          >
            {SUPPORTED_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Price is">
          <select
            value={customUnit}
            onChange={(e) => onUnitChange(e.target.value as "per_person" | "group_total")}
            className="sheet-field w-full"
          >
            <option value="per_person">Per person</option>
            <option value="group_total">Whole group</option>
          </select>
        </Field>
      </div>

      {isStay && (
        <Field label="Check-in time">
          <input
            type="time"
            value={checkInTime}
            onChange={(e) => onCheckInTimeChange(e.target.value)}
          />
        </Field>
      )}
      {isStay ? (
        checkIn < tripDays.length - 1 && (
          <CheckOutFields
            days={tripDays}
            checkIn={checkIn}
            nights={customNights}
            time={checkOutTime}
            onNights={onNightsChange}
            onTime={onCheckOutTimeChange}
          />
        )
      ) : (
        <div className="cell-stack" role="group" aria-labelledby="custom-length">
          <span id="custom-length" className="cell-label">
            Duration
          </span>
          <FilterBar
            label="Duration"
            options={[...new Set([...DURATIONS, customDuration])]
              .sort((a, b) => a - b)
              .map((m) => ({ id: `${m}`, label: formatDuration(m) }))}
            value={`${customDuration}`}
            onChange={(m) => onDurationChange(Number(m))}
          />
        </div>
      )}

      <Field label="Notes">
        <textarea
          rows={2}
          value={customNotes}
          onChange={(e) => onNotesChange(e.target.value)}
          className="sheet-field w-full"
        />
      </Field>
    </form>
  );
}
