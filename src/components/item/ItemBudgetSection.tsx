"use client";

import { ExternalLink, RefreshCw } from "lucide-react";
import { Dots } from "@/components/Dots";
import { Field } from "@/components/Field";
import { KlookMark } from "@/components/KlookMark";
import { More } from "@/components/More";
import { Offer } from "@/components/Offer";
import { FilterBar } from "@/components/Shell";
import {
  convertToPhp,
  formatCurrency,
  formatHome,
  SUPPORTED_CURRENCIES,
} from "@/lib/currency";
import { safeUrl } from "@/lib/safe-url";
import type {
  BudgetValue,
  CurrencyCode,
  ExchangeRatesState,
  KlookPackageOption,
} from "@/types/trip";

export interface FreshBudgetOffer {
  budget: BudgetValue;
  sourceUrl?: string;
  sourceLabel: string;
}

interface ItemBudgetSectionProps {
  hasKlookContext: boolean;
  klookPackages?: KlookPackageOption[];
  selectedPackageId?: string;
  canEdit: boolean;
  removed: boolean;
  parsedAmount: number;
  amount: string;
  onAmountChange: (value: string) => void;
  currency: CurrencyCode;
  onCurrencyChange: (value: CurrencyCode) => void;
  unit: BudgetValue["unit"];
  onUnitChange: (value: BudgetValue["unit"]) => void;
  klookUrl: string;
  onKlookUrlChange: (value: string) => void;
  showOptionalKlookInput: boolean;
  onShowOptionalKlookInput: () => void;
  phpPerPax: number;
  phpGroupTotal: number;
  travelerCount: number;
  rates: ExchangeRatesState;
  budgetRefetching: boolean;
  foundNone: "price" | "address" | null;
  freshBudgetOffer: FreshBudgetOffer | null;
  onSelectPackage: (pkg: KlookPackageOption) => void;
  onFetchFromKlook: () => void;
  onApplyFreshBudget: () => void;
  onDismissFreshBudget: () => void;
}

export function ItemBudgetSection({
  hasKlookContext,
  klookPackages,
  selectedPackageId,
  canEdit,
  removed,
  parsedAmount,
  amount,
  onAmountChange,
  currency,
  onCurrencyChange,
  unit,
  onUnitChange,
  klookUrl,
  onKlookUrlChange,
  showOptionalKlookInput,
  onShowOptionalKlookInput,
  phpPerPax,
  phpGroupTotal,
  travelerCount,
  rates,
  budgetRefetching,
  foundNone,
  freshBudgetOffer,
  onSelectPackage,
  onFetchFromKlook,
  onApplyFreshBudget,
  onDismissFreshBudget,
}: ItemBudgetSectionProps) {
  return (
    <More
      label="Budget"
      value={parsedAmount > 0 ? `${formatHome(phpPerPax, rates)} per person` : undefined}
    >
      <div className="space-y-1.5">
        {/* Klook Packages (only when Klook applies & packages exist) */}
        {hasKlookContext && klookPackages && klookPackages.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-accent">Packages</span>
              {safeUrl(klookUrl) && (
                <a
                  href={safeUrl(klookUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                >
                  <KlookMark label="Open on Klook" />
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>

            <div className="space-y-2">
              {klookPackages.map((pkg) => {
                const isSelected = selectedPackageId === pkg.id;
                const pkgPhp = convertToPhp(pkg.price, pkg.currency, rates.toPhp);
                return (
                  <button
                    key={pkg.id}
                    type="button"
                    disabled={!canEdit || removed}
                    aria-pressed={isSelected}
                    onClick={() => onSelectPackage(pkg)}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition ${
                      isSelected ? "bg-selected" : "bg-wash"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink">{pkg.name}</p>
                      {pkg.description && (
                        <p className="mt-0.5 text-sm text-muted">{pkg.description}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-sm font-medium text-accent">
                        {formatCurrency(pkg.price, pkg.currency)}
                      </p>
                      <p className="text-sm font-medium text-muted">
                        {formatHome(pkgPhp, rates)} per person
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Fresh Klook Comparison Banner */}
        {freshBudgetOffer && (
          <Offer onUse={onApplyFreshBudget} onKeep={onDismissFreshBudget}>
            {freshBudgetOffer.sourceLabel}:{" "}
            <span className="tabular-nums">
              {formatCurrency(
                freshBudgetOffer.budget.amount,
                freshBudgetOffer.budget.currency
              )}
            </span>{" "}
            (≈{" "}
            {formatHome(
              convertToPhp(
                freshBudgetOffer.budget.amount,
                freshBudgetOffer.budget.currency,
                rates.toPhp
              ),
              rates
            )}
            )
          </Offer>
        )}

        <div className="space-y-1.5">
          <div className="slip">
            <div className="slip-row slip-money">
              <Field label="Amount">
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder="0"
                  value={amount}
                  onChange={(e) => onAmountChange(e.target.value)}
                  className="tabular-nums"
                />
              </Field>
              <Field label="Currency">
                <select
                  value={currency}
                  onChange={(e) => onCurrencyChange(e.target.value as CurrencyCode)}
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <FilterBar
              label="Price is"
              options={[
                { id: "per_person", label: "Per person" },
                { id: "group_total", label: "Whole group" },
              ]}
              value={unit}
              onChange={onUnitChange}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted tabular-nums">
              <strong className="text-ink">{formatHome(phpGroupTotal, rates)}</strong>{" "}
              for {travelerCount} {travelerCount === 1 ? "traveler" : "travelers"}
            </p>

            <div className="flex flex-wrap items-center gap-1.5">
              {hasKlookContext && (
                <button
                  type="button"
                  onClick={onFetchFromKlook}
                  disabled={budgetRefetching || removed}
                  className="text-action"
                >
                  {budgetRefetching ? (
                    <Dots />
                  ) : (
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span role="status">
                    {foundNone === "price" ? "No price found" : "Compare estimate"}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Klook URL field: shown cleanly for Klook items, or opt-in toggle for restaurants/sights */}
        {hasKlookContext || showOptionalKlookInput ? (
          <div className="flex items-center gap-1.5">
            <input
              type="url"
              value={klookUrl}
              onChange={(e) => onKlookUrlChange(e.target.value)}
              placeholder="Klook link"
              className="sheet-field flex-1"
            />
            {safeUrl(klookUrl) && (
              <a
                href={safeUrl(klookUrl)}
                target="_blank"
                rel="noreferrer"
                aria-label="Open on Klook"
                className="icon-button"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={onShowOptionalKlookInput}
            className="text-action"
          >
            <KlookMark label="" /> Add a Klook link
          </button>
        )}
      </div>
    </More>
  );
}
