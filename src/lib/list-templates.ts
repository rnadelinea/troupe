export interface ListTemplate {
  key: string;
  name: string;
  description: string;
  color: string;
  isEssential?: boolean;
}

export const PLACE_LIST_TEMPLATES: ListTemplate[] = [
  {
    key: "restaurants",
    name: "Restaurants",
    description: "Must-try restaurants, local eats & dinner spots",
    color: "#e11d48",
    isEssential: true,
  },
  {
    key: "activities",
    name: "Activities",
    description: "Klook tickets, theme parks, tours & experiences",
    color: "#ea580c",
    isEssential: true,
  },
  {
    key: "sights",
    name: "Sights & Landmarks",
    description: "Temples, viewpoints, museums & photo spots",
    color: "#0f766e",
    isEssential: true,
  },
  {
    key: "shopping",
    name: "Shopping",
    description: "Malls, thrift stores, souvenirs & tax-free runs",
    color: "#7c3aed",
    isEssential: true,
  },
  {
    key: "cafes",
    name: "Cafes & Coffee",
    description: "Specialty coffee, bakeries & dessert stops",
    color: "#b45309",
  },
  {
    key: "hotels",
    name: "Hotels & Stays",
    description: "Accommodations, check-in pins & luggage storage",
    color: "#2563eb",
  },
  {
    key: "transit",
    name: "Transit Hubs",
    description: "Airports, train stations & bus terminals",
    color: "#0284c7",
  },
  {
    key: "nightlife",
    name: "Nightlife & Bars",
    description: "Izakayas, rooftop bars & evening hangouts",
    color: "#9333ea",
  },
];
