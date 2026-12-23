import type { ComponentType, ReactNode, SVGProps } from "react";
import { RIDE_ART, type RideMode } from "@/lib/ride";

/*
 * The app's own pictograms: solid shapes in two tones of the text colour, on a 24 grid.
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
const Soft = ({ d }: { d: string }) => <path fill="currentColor" opacity={0.38} d={d} />;
/** Shared with the exports, which draw them on a canvas */
const Ride = ({ mode }: { mode: RideMode }) => {
  const { soft, solid, turn } = RIDE_ART[mode];
  return <g transform={turn ? `rotate(${turn} 12 12)` : undefined}><Soft d={soft} /><Solid d={solid} /></g>;
};
const Line = ({ d }: { d: string }) => <path stroke="currentColor" strokeWidth={2.4} d={d} />;

const calendar = (
  <>
    <Soft d="M3 10h18v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z" />
    <Solid d="M6.5 2.8a1.2 1.2 0 0 1 2.4 0V4h6.2V2.8a1.2 1.2 0 0 1 2.4 0V4H18a3 3 0 0 1 3 3v2.5H3V7a3 3 0 0 1 3-3h.5z" />
  </>
);
const RIBBON = "M18 21l-6-4-6 4V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z";

export const CalendarDays = icon("CalendarDays", <>{calendar}<Solid d="M13.5 13.5h4v4h-4z" /></>);
export const CalendarPlus = icon("CalendarPlus", <>{calendar}<Line d="M12 12.5v6M9 15.5h6" /></>);
export const CalendarCheck = icon("CalendarCheck", <>{calendar}<Line d="M8.8 15.5l2.3 2.3 4.2-4.4" /></>);

export const Compass = icon(
  "Compass",
  <>
    <Soft d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20z" />
    <Solid d="M17.6 6.4l-3.5 7.7-7.7 3.5 3.5-7.7zM12 10.7a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z" />
  </>
);
export const Clapperboard = icon(
  "Clapperboard",
  <>
    <Soft d="M3 11h18v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5z" />
    <Solid d="M2.6 6.9L19 2.5a1 1 0 0 1 1.2.7l.6 2.3L3.8 10a.6.6 0 0 1-.8-.4l-.7-1.5a1 1 0 0 1 .3-1.2zM10 13v6l5.2-3z" />
  </>
);
/** Filled in by its `fill` once a place is saved */
export const Bookmark = icon("Bookmark", <path stroke="currentColor" strokeWidth={2.2} d={RIBBON} />);
export const Ribbon = icon(
  "Ribbon",
  <>
    <Soft d="M5 10h14v11.5l-7-4.4-7 4.4z" />
    <Solid d="M8 2.5h8a3 3 0 0 1 3 3v4H5v-4a3 3 0 0 1 3-3z" />
  </>
);
export const Luggage = icon(
  "Luggage",
  <>
    <Soft d="M6 7h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3z" />
    <Solid d="M8 7V5a3 3 0 0 1 3-3h2a3 3 0 0 1 3 3v2h1.4v14.5h-3V7h-.8V5a.6.6 0 0 0-.6-.6h-2a.6.6 0 0 0-.6.6v2h-.8v14.5h-3V7z" />
  </>
);
export const Passport = icon(
  "Passport",
  <>
    <Soft d="M7 2h10a2.5 2.5 0 0 1 2.5 2.5v15A2.5 2.5 0 0 1 17 22H7a2.5 2.5 0 0 1-2.5-2.5v-15A2.5 2.5 0 0 1 7 2z" />
    <Solid d="M12 5.6a4.2 4.2 0 1 1 0 8.4 4.2 4.2 0 0 1 0-8.4zM8.6 16.6h6.8a1.1 1.1 0 0 1 0 2.2H8.6a1.1 1.1 0 0 1 0-2.2z" />
  </>
);
export const Plane = icon("Plane", <Ride mode="fly" />);
export const TrainFront = icon("TrainFront", <Ride mode="rail" />);
export const Footprints = icon("Footprints", <Ride mode="walk" />);
export const Car = icon("Car", <Ride mode="car" />);
export const Bus = icon("Bus", <Ride mode="bus" />);
export const Ferry = icon("Ferry", <Ride mode="ferry" />);
export const Ticket = icon(
  "Ticket",
  <>
    <Solid d="M4 5.500h10v13H4a2 2 0 0 1-2-2v-2a2.500 2.500 0 0 0 0-5v-2a2 2 0 0 1 2-2z" />
    <Soft d="M15.500 5.500H20a2 2 0 0 1 2 2v2a2.500 2.500 0 0 0 0 5v2a2 2 0 0 1-2 2h-4.500z" />
  </>
);
/** A bowl of noodles */
export const Utensils = icon(
  "Utensils",
  <>
    <Soft d="M4.500 11a7.500 5.500 0 0 1 15 0z" />
    <Solid d="M2 12.200h20a10 10 0 0 1-5.500 7.900v1.400h-9v-1.400A10 10 0 0 1 2 12.200z" />
    <path stroke="currentColor" strokeWidth={1.700} d="M12.500 10L17 2M15.500 10l5-7" />
  </>
);
/** A temple */
export const Landmark = icon(
  "Landmark",
  <>
    <Soft d="M7.500 11.500h9V18h-9z" />
    <Solid d="M9 3h6c1 2.800 3.600 4.800 7.500 5.200v2.300h-3.700V18H21v3H3v-3h2.200v-7.500H1.500V8.200C5.400 7.800 8 5.800 9 3zM7.600 10.500V18h2.200v-3a2.200 2.200 0 0 1 4.400 0v3h2.200v-7.500z" />
  </>
);
export const BedDouble = icon(
  "BedDouble",
  <>
    <Soft d="M6 4h12a2.500 2.500 0 0 1 2.500 2.500V11h-17V6.500A2.500 2.500 0 0 1 6 4z" />
    <Solid d="M7 7.500h3a1 1 0 0 1 1 1V11H6V8.500a1 1 0 0 1 1-1zM14 7.500h3a1 1 0 0 1 1 1V11h-5V8.500a1 1 0 0 1 1-1zM4 12h16a2.200 2.200 0 0 1 2.200 2.200V20h-2.600v-2H4.400v2H1.800v-5.800A2.200 2.200 0 0 1 4 12z" />
  </>
);
export const Heart = icon(
  "Heart",
  <Solid d="M12 20.700C6.500 16.900 3 13.500 3 9.300A4.900 4.900 0 0 1 12 6.700a4.900 4.900 0 0 1 9 2.600c0 4.200-3.500 7.600-9 11.400z" />
);
export const MapPin = icon(
  "MapPin",
  <>
    <Soft d="M12 2a7.800 7.800 0 0 1 7.800 7.800c0 5.200-5.200 9.700-7.800 12.400-2.600-2.700-7.800-7.200-7.800-12.400A7.800 7.800 0 0 1 12 2z" />
    <Solid d="M12 6.300a3.400 3.400 0 1 1 0 6.800 3.400 3.400 0 0 1 0-6.800z" />
  </>
);
export const Pin = icon(
  "Pin",
  <>
    <Solid d="M8 2h8v2.200l-1.300 1V10l3.500 3v2.300H5.800V13l3.500-3V5.200L8 4.200z" />
    <Soft d="M11 16h2v6h-2z" />
  </>
);
export const Search = icon(
  "Search",
  <>
    <Soft d="M10.500 3a7.500 7.500 0 1 1 0 15 7.500 7.500 0 0 1 0-15z" />
    <Line d="M10.500 3.700a6.800 6.800 0 1 1 0 13.600 6.800 6.800 0 0 1 0-13.600zM15.600 15.600l5 5" />
  </>
);
export const SlidersHorizontal = icon(
  "SlidersHorizontal",
  <>
    <Soft d="M3 6h18v2.600H3zM3 15.400h18V18H3z" />
    <Solid d="M8.500 4a3.300 3.300 0 1 1 0 6.600 3.300 3.300 0 0 1 0-6.600zM15.500 13.400a3.300 3.300 0 1 1 0 6.600 3.300 3.300 0 0 1 0-6.600z" />
  </>
);
export const Download = icon(
  "Download",
  <>
    <Soft d="M3 14h3.200v3.800h11.600V14H21v4.500a2.500 2.500 0 0 1-2.500 2.500h-13A2.500 2.500 0 0 1 3 18.500z" />
    <Solid d="M10.500 2.500h3v7h3.700L12 15.500 6.800 9.500h3.700z" />
  </>
);
export const Clock = icon(
  "Clock",
  <>
    <Soft d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20z" />
    <Line d="M12 6.500V12l3.800 2.300" />
  </>
);
export const Timer = icon(
  "Timer",
  <>
    <Soft d="M12 5a8.500 8.500 0 1 1 0 17 8.500 8.500 0 0 1 0-17z" />
    <Solid d="M9 1.500h6V4H9z" />
    <Line d="M12 9v4.800" />
  </>
);
export const ListTree = icon(
  "ListTree",
  <>
    <Solid d="M5 3.800a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400zM5 9.800a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400zM5 15.800a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400z" />
    <Soft d="M9.500 4.600H21v2.800H9.500zM9.500 10.600H21v2.800H9.500zM9.500 16.600H21v2.800H9.500z" />
  </>
);
export const Columns3 = icon(
  "Columns3",
  <>
    <Solid d="M3 5h5v14H3zM16 5h5v14h-5z" />
    <Soft d="M9.500 5h5v14h-5z" />
  </>
);
export const Trash2 = icon(
  "Trash2",
  <>
    <Soft d="M5 8.500h14l-1 11.200a2.500 2.500 0 0 1-2.500 2.300h-7A2.500 2.500 0 0 1 6 19.700z" />
    <Solid d="M9 2h6l1 2h4.500v3h-17V4H8z" />
  </>
);
export const Pencil = icon(
  "Pencil",
  <>
    <Soft d="M13 6l5 5-9 9-6 1 1-6z" />
    <Solid d="M14.300 4.700l2-2a2.400 2.400 0 0 1 3.400 0l1.600 1.600a2.400 2.400 0 0 1 0 3.400l-2 2zM3.700 16.700l3.600 3.600L3 21z" />
  </>
);
export const ImagePlus = icon(
  "ImagePlus",
  <>
    <Soft d="M5.500 4H13v7h8v7.500a2.500 2.500 0 0 1-2.500 2.500h-13A2.500 2.500 0 0 1 3 18.500v-12A2.500 2.500 0 0 1 5.500 4z" />
    <Solid d="M5 18.500l4.500-6 3 3.700 2-2.200 4 4.500z" />
    <Line d="M18.500 2.500v6M15.500 5.500h6" />
  </>
);
