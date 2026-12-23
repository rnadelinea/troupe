import hoursJson from "../../data/place-hours.json";
import { normalizeDestinationToken } from "@/lib/city-catalog";

const key = (name: string, city: string) =>
  `${normalizeDestinationToken(name)}|${normalizeDestinationToken(city)}`;
const HOURS = new Map(Object.values(hoursJson).map((p) => [key(p.name, p.city), p.hours]));

/** Confirmed opening hours of a catalog place that has no guide entry */
export const placeHours = (name: string, city = "") => HOURS.get(key(name, city));
