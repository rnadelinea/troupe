// Looks up reels for the storage Worker, which has already checked who's asking. It's a Worker of its own so it
// can run near Tokyo: asked from Singapore, Facebook wants people to sign in first. It has no public address.
import { allowedLink, lookUpReel } from "./reel";

export default {
  async fetch(request): Promise<Response> {
    const link = allowedLink(new URL(request.url).searchParams.get("url") ?? "");
    return Response.json(link && (await lookUpReel(link, AbortSignal.timeout(6000)).catch(() => null)));
  },
} satisfies ExportedHandler;
