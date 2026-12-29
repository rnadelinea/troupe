import type { ComponentType, ReactNode, SVGProps } from "react";
import { RIDE_ART, type RideMode } from "@/lib/ride";

/*
 * The app's own pictograms: solid shapes in the text colour, on a 24 grid.
 * Details are real holes (evenodd), so whatever is behind shows through them.
 * Plain marks such as a tick, a cross or a chevron still come from lucide.
 */
type IconProps = SVGProps<SVGSVGElement>;
export type Icon = ComponentType<IconProps>;

function icon(name: string, shapes: ReactNode): Icon {
  const Drawn = (props: IconProps) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {shapes}
    </svg>
  );
  Drawn.displayName = name;
  return Drawn;
}

const Solid = ({ d }: { d: string }) => <path fill="currentColor" fillRule="evenodd" d={d} />;
/** Solid, with its corners softened */
const Rounded = ({ d }: { d: string }) => (
  <path fill="currentColor" fillRule="evenodd" stroke="currentColor" strokeWidth={1.2} d={d} />
);
const Line = ({ d, width = 1.9 }: { d: string; width?: number }) => (
  <path stroke="currentColor" strokeWidth={width} d={d} />
);
/** Shared with the exports, which draw them on a canvas */
const Ride = ({ mode }: { mode: RideMode }) => {
  const { solid, turn } = RIDE_ART[mode];
  return <g transform={turn ? `rotate(${turn} 12 12)` : undefined}><Solid d={solid} /></g>;
};

const RIBBON =
  "M8.3 3h7.4a2.5 2.5 0 0 1 2.5 2.5v14.3c0 .9-1 1.3-1.7.7L12 16.5l-4.5 4c-.7.6-1.7.2-1.7-.7V5.5A2.5 2.5 0 0 1 8.3 3z";

export const CalendarDays = icon(
  "CalendarDays",
  <>
    <Solid d="M7.2 4h9.6A4.2 4.2 0 0 1 21 8.2v.4H3v-.4A4.2 4.2 0 0 1 7.2 4zM3 10.3h18v6.5a4.2 4.2 0 0 1-4.2 4.2H7.2A4.2 4.2 0 0 1 3 16.8zM8 12.55a1.15 1.15 0 1 1 0 2.3 1.15 1.15 0 0 1 0-2.3zM12 12.55a1.15 1.15 0 1 1 0 2.3 1.15 1.15 0 0 1 0-2.3zM16 12.55a1.15 1.15 0 1 1 0 2.3 1.15 1.15 0 0 1 0-2.3zM8 16.15a1.15 1.15 0 1 1 0 2.3 1.15 1.15 0 0 1 0-2.3zM12 16.15a1.15 1.15 0 1 1 0 2.3 1.15 1.15 0 0 1 0-2.3zM16 16.15a1.15 1.15 0 1 1 0 2.3 1.15 1.15 0 0 1 0-2.3z" />
    <Line d="M7.8 2.9v2M16.2 2.9v2" />
  </>
);
export const CalendarPlus = icon(
  "CalendarPlus",
  <>
    <Solid d="M7.2 4h9.6A4.2 4.2 0 0 1 21 8.2v.4H3v-.4A4.2 4.2 0 0 1 7.2 4zM3 10.3h18v6.5a4.2 4.2 0 0 1-4.2 4.2H7.2A4.2 4.2 0 0 1 3 16.8zM11.05 12.7a0.95 0.95 0 0 1 1.9 0v1.95h1.95a0.95 0.95 0 0 1 0 1.9h-1.95v1.95a0.95 0.95 0 0 1-1.9 0v-1.95h-1.95a0.95 0.95 0 0 1 0-1.9h1.95z" />
    <Line d="M7.8 2.9v2M16.2 2.9v2" />
  </>
);
export const CalendarCheck = icon(
  "CalendarCheck",
  <>
    <Solid d="M7.2 4h9.6A4.2 4.2 0 0 1 21 8.2v.4H3v-.4A4.2 4.2 0 0 1 7.2 4zM3 10.3h18v6.5a4.2 4.2 0 0 1-4.2 4.2H7.2A4.2 4.2 0 0 1 3 16.8zM9.47 15.03L11.07 16.63L14.6 12.76A.95 .95 0 0 1 16 14.04L11.8 18.64A.95 .95 0 0 1 10.43 18.67L8.13 16.37A.95 .95 0 0 1 9.47 15.03z" />
    <Line d="M7.8 2.9v2M16.2 2.9v2" />
  </>
);
export const Compass = icon(
  "Compass",
  <Solid d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zM16.6 7.4l-2.9 6.3-6.3 2.9 2.9-6.3zM12 10.8a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4z" />
);
/** A play mark, for Reels */
export const Clapperboard = icon(
  "Clapperboard",
  <Solid d="M8 2.5h8a5.5 5.5 0 0 1 5.5 5.5v8a5.5 5.5 0 0 1-5.5 5.5h-8a5.5 5.5 0 0 1-5.5-5.5v-8a5.5 5.5 0 0 1 5.5-5.5zM10 9.3c0-.7.7-1.1 1.3-.8l4.3 2.7c.6.4.6 1.2 0 1.6l-4.3 2.7c-.6.3-1.3-.1-1.3-.8z" />
);
/** Three 8.5u finder squares with real holes and three 3.5u modules, spanning 2.5–21.5 */
export const QrCode = icon(
  "QrCode",
  <Solid d="M4.6 2.5h4.3a2.1 2.1 0 0 1 2.1 2.1v4.3a2.1 2.1 0 0 1-2.1 2.1H4.6A2.1 2.1 0 0 1 2.5 8.9V4.6a2.1 2.1 0 0 1 2.1-2.1zm.7 1.9a.9.9 0 0 0-.9.9v2.9a.9.9 0 0 0 .9.9h2.9a.9.9 0 0 0 .9-.9V5.3a.9.9 0 0 0-.9-.9zm.35 1.25h2.2v2.2h-2.2zM15.1 2.5h4.3a2.1 2.1 0 0 1 2.1 2.1v4.3a2.1 2.1 0 0 1-2.1 2.1h-4.3A2.1 2.1 0 0 1 13 8.9V4.6a2.1 2.1 0 0 1 2.1-2.1zm.7 1.9a.9.9 0 0 0-.9.9v2.9a.9.9 0 0 0 .9.9h2.9a.9.9 0 0 0 .9-.9V5.3a.9.9 0 0 0-.9-.9zm.35 1.25h2.2v2.2h-2.2zM4.6 13h4.3a2.1 2.1 0 0 1 2.1 2.1v4.3a2.1 2.1 0 0 1-2.1 2.1H4.6a2.1 2.1 0 0 1-2.1-2.1v-4.3A2.1 2.1 0 0 1 4.6 13zm.7 1.9a.9.9 0 0 0-.9.9v2.9a.9.9 0 0 0 .9.9h2.9a.9.9 0 0 0 .9-.9v-2.9a.9.9 0 0 0-.9-.9zm.35 1.25h2.2v2.2h-2.2zM13.8 13h1.9a.8.8 0 0 1 .8.8v1.9a.8.8 0 0 1-.8.8h-1.9a.8.8 0 0 1-.8-.8v-1.9a.8.8 0 0 1 .8-.8zM18.8 13h1.9a.8.8 0 0 1 .8.8v1.9a.8.8 0 0 1-.8.8h-1.9a.8.8 0 0 1-.8-.8v-1.9a.8.8 0 0 1 .8-.8zM18.8 18h1.9a.8.8 0 0 1 .8.8v1.9a.8.8 0 0 1-.8.8h-1.9a.8.8 0 0 1-.8-.8v-1.9a.8.8 0 0 1 .8-.8z" />
);
/** Filled in by its `fill` once a place is saved */
export const Bookmark = icon("Bookmark", <path stroke="currentColor" strokeWidth={2.2} d={RIBBON} />);
export const Ribbon = icon("Ribbon", <Rounded d={RIBBON} />);
export const Luggage = icon(
  "Luggage",
  <>
    <Solid d="M8.3 6.5h7.4V21H8.3zM6.7 6.5V21h-.9A3.8 3.8 0 0 1 2 17.2v-6.9a3.8 3.8 0 0 1 3.8-3.8zM17.3 6.5V21h.9a3.8 3.8 0 0 0 3.8-3.8v-6.9a3.8 3.8 0 0 0-3.8-3.8z" />
    <Line d="M8.6 7V5.6a2.1 2.1 0 0 1 2.1-2.1h2.6a2.1 2.1 0 0 1 2.1 2.1V7" />
  </>
);
export const Plane = icon("Plane", <Ride mode="fly" />);
export const TrainFront = icon("TrainFront", <Ride mode="rail" />);
export const Footprints = icon("Footprints", <Ride mode="walk" />);
export const Car = icon("Car", <Ride mode="car" />);
export const Bus = icon("Bus", <Ride mode="bus" />);
export const Ferry = icon("Ferry", <Ride mode="ferry" />);
export const BedDouble = icon(
  "BedDouble",
  <Solid d="M6 4h12a2.5 2.5 0 0 1 2.5 2.5V11h-17V6.5A2.5 2.5 0 0 1 6 4zM7 7.5a1 1 0 0 0-1 1V11h5V8.5a1 1 0 0 0-1-1zM14 7.5a1 1 0 0 0-1 1V11h5V8.5a1 1 0 0 0-1-1zM4 12.4h16a2.2 2.2 0 0 1 2.2 2.2V20h-2.6v-2H4.4v2H1.8v-5.4A2.2 2.2 0 0 1 4 12.4z" />
);
export const Heart = icon(
  "Heart",
  <Rounded d="M12 20.5C6.3 16.6 3 13.3 3 9.1A4.8 4.8 0 0 1 12 6.7a4.8 4.8 0 0 1 9 2.4c0 4.2-3.3 7.5-9 11.4z" />
);
export const MapPin = icon(
  "MapPin",
  <Solid d="M12 2.5a7.3 7.3 0 0 1 7.3 7.3c0 4.8-4.3 8.7-7.3 11.7-3-3-7.3-6.9-7.3-11.7A7.3 7.3 0 0 1 12 2.5zM12 7.1a2.7 2.7 0 1 1 0 5.4 2.7 2.7 0 0 1 0-5.4z" />
);
/** A folded map */
export const MapFold = icon(
  "MapFold",
  <Rounded d="M9 4.2L4 6.3a1.5 1.5 0 0 0-.9 1.4v11c0 .8.8 1.3 1.5 1L9 17.8l6 2.2 5-2.1a1.5 1.5 0 0 0 .9-1.4v-11c0-.8-.8-1.3-1.5-1L15 6.4zM10.3 7.3v7.4a1.3 1.3 0 0 1-2.6 0V7.3a1.3 1.3 0 0 1 2.6 0zM16.3 9.3v7.4a1.3 1.3 0 0 1-2.6 0V9.3a1.3 1.3 0 0 1 2.6 0z" />
);
export const Pin = icon(
  "Pin",
  <>
    <Solid d="M8 2h8v2.2l-1.3 1V10l3.5 3v2.3H5.8V13l3.5-3V5.2L8 4.2z" />
    <Line d="M12 15v6" width={2} />
  </>
);
export const Lock = icon(
  "Lock",
  <>
    <Solid d="M6.8 10h10.4a2.3 2.3 0 0 1 2.3 2.3v6.4a2.3 2.3 0 0 1-2.3 2.3H6.8a2.3 2.3 0 0 1-2.3-2.3v-6.4A2.3 2.3 0 0 1 6.8 10z" />
    <Line d="M8 10.5V7.2a4 4 0 0 1 8 0v3.3" width={2.4} />
  </>
);
export const Search = icon(
  "Search",
  <Line d="M10.4 3.7a6.7 6.7 0 1 1 0 13.4 6.7 6.7 0 0 1 0-13.4zM15.5 15.5l4.9 4.9" width={2.6} />
);
export const SlidersHorizontal = icon(
  "SlidersHorizontal",
  <Solid d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zM6.8 8.05L17.2 8.05A.95 .95 0 0 1 17.2 9.95L6.8 9.95A.95 .95 0 0 1 6.8 8.05zM8.7 11.45L15.3 11.45A.95 .95 0 0 1 15.3 13.35L8.7 13.35A.95 .95 0 0 1 8.7 11.45zM10.6 14.85L13.4 14.85A.95 .95 0 0 1 13.4 16.75L10.6 16.75A.95 .95 0 0 1 10.6 14.85z" />
);
export const Download = icon(
  "Download",
  <Solid d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zM11.05 7.2a.95.95 0 0 1 1.9 0v7.1l2.38-2.37a.95.95 0 0 1 1.34 1.34l-4 4a.95.95 0 0 1-1.34 0l-4-4a.95.95 0 0 1 1.34-1.34l2.38 2.37z" />
);
export const Clock = icon(
  "Clock",
  <Solid d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zM12.95 6.5L12.95 11.45L16.08 13.28A.95 .95 0 0 1 15.12 14.92L11.52 12.82A.95 .95 0 0 1 11.05 12L11.05 6.5A.95 .95 0 0 1 12.95 6.5z" />
);
export const Timer = icon(
  "Timer",
  <>
    <Solid d="M12 5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM13 9.7L13 13.8A1 1 0 0 1 11 13.8L11 9.7A1 1 0 0 1 13 9.7z" />
    <Line d="M9.8 2.6h4.4" width={2.4} />
  </>
);
export const ListTree = icon(
  "ListTree",
  <>
    <Solid d="M4.6 4.6a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2zM4.6 10.4a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2zM4.6 16.2a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2z" />
    <Line d="M9.4 6.2h10.8M9.4 12h10.8M9.4 17.8h10.8" width={2.6} />
  </>
);
export const Columns3 = icon(
  "Columns3",
  <Solid d="M4 4h1.7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-1.7a2 2 0 0 1-2-2v-12a2 2 0 0 1 2-2zM11.15 4h1.7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-1.7a2 2 0 0 1-2-2v-12a2 2 0 0 1 2-2zM18.3 4h1.7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-1.7a2 2 0 0 1-2-2v-12a2 2 0 0 1 2-2z" />
);
export const Trash2 = icon(
  "Trash2",
  <>
    <Solid d="M5.5 8.4h13l-.8 10.2a2.6 2.6 0 0 1-2.6 2.4H8.9a2.6 2.6 0 0 1-2.6-2.4zM10.85 11.67L11.05 17.47A.85 .85 0 0 1 9.35 17.53L9.15 11.73A.85 .85 0 0 1 10.85 11.67zM14.85 11.73L14.65 17.53A.85 .85 0 0 1 12.95 17.47L13.15 11.67A.85 .85 0 0 1 14.85 11.73z" />
    <Line d="M4.4 5.7h15.2" width={2.4} />
    <Line d="M9.2 5.2c0-3.2 5.6-3.2 5.6 0" />
  </>
);
export const Pencil = icon(
  "Pencil",
  <>
    <Solid d="M7 4h6.5l-6 6-1.3 7.8 7.8-1.3 6-6V17a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z" />
    <Solid d="M9.3 14.7l.8-3.4 8-8a1.85 1.85 0 0 1 2.6 2.6l-8 8z" />
  </>
);
export const ImagePlus = icon(
  "ImagePlus",
  <>
    <Solid d="M7 4.5h5.5v3.2a3 3 0 0 0 3 3h4V17a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8.5a4 4 0 0 1 4-4zM5.33 16.78L8.33 12.88A.85 .85 0 0 1 9.62 12.82L11.76 15.12L12.74 14.26A.85 .85 0 0 1 13.86 14.26L16.86 16.86A.85 .85 0 0 1 15.74 18.14L13.3 16.03L12.26 16.94A.85 .85 0 0 1 11.08 16.88L9.06 14.71L6.67 17.82A.85 .85 0 0 1 5.33 16.78z" />
    <Line d="M18.8 2.2v6M15.8 5.2h6" width={2.2} />
  </>
);
