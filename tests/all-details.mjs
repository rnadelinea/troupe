// Loads every city's details, as the app does for the cities of a trip. Import it for photos, facts or bookings in a test.
import { addPlaceDetails } from "@/lib/place-details";
import { placeDetails } from "../scripts/place-details.mjs";

for (const city of placeDetails()) addPlaceDetails(city);
