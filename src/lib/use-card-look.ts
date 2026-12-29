import { plainArt, type PlaceArt } from "@/lib/plain-art";
import { usePlaceArt } from "@/lib/use-place-art";
import { cardTint, type CardArt, type CardTint } from "@/lib/wallet";

/** A card's drawing, and the colours that go with it */
export function useCardLook(): (art: CardArt) => { art: PlaceArt; tint: CardTint } {
  const placeArt = usePlaceArt();
  return ({ names, plain }) => {
    let art: PlaceArt | null = null;
    for (const name of names) art ??= placeArt(name);
    art ??= plainArt(plain);
    return { art, tint: cardTint(art.sky) };
  };
}
