/** Where the guide's photos are: the storage Worker in cloudflare/. Set to nothing, they come from this site */
const CLOUD = (process.env.NEXT_PUBLIC_PHOTOS_URL ?? "https://troupe-storage.troupe-07d.workers.dev").replace(/\/+$/, "");
const base = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");

/** `path` is a key of data/photos.json, such as "places/kyoto-gion.webp" */
export const photoUrl = (path: string) => (CLOUD ? `${CLOUD}/v1/photos/${path}` : `${base}/${path}`);
