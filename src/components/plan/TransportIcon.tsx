import { Car, Footprints, Plane, TrainFront } from "lucide-react";
import type { TransportMode } from "@/types/trip";

const ICONS: Partial<Record<TransportMode, typeof Car>> = {
  walk: Footprints,
  drive: Car,
  flight: Plane,
};

export function TransportIcon({ mode }: { mode: TransportMode }) {
  const Icon = ICONS[mode] ?? TrainFront;
  return <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}
