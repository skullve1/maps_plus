import type { Collection, MemoryPin } from "@/types/database";

// Public-domain recordings from Wikimedia Commons (MP3 transcodes, served with CORS).
const satieGymnopedie1 = "https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a6/Satie_Gymnopedie_No_1_performed_by_Michael_Laucke.flac/Satie_Gymnopedie_No_1_performed_by_Michael_Laucke.flac.mp3";
const satieGymnopedie2 = "https://upload.wikimedia.org/wikipedia/commons/transcoded/3/3d/Satie_Gymnopedie_No_2_performed_by_Michael_Laucke.flac/Satie_Gymnopedie_No_2_performed_by_Michael_Laucke.flac.mp3";
const debussyClairDeLune = "https://upload.wikimedia.org/wikipedia/commons/transcoded/b/be/Clair_de_lune_%28Claude_Debussy%29_Suite_bergamasque.ogg/Clair_de_lune_%28Claude_Debussy%29_Suite_bergamasque.ogg.mp3";
const photo = (id: string) => `https://images.unsplash.com/photo-${id}?w=900&auto=format&fit=crop&q=80`;

export const demoCollectionId = "00000000-0000-4000-8000-000000000001";

export const demoCollections: Collection[] = [
  {
    id: demoCollectionId,
    name: "Little moments",
    color: "#687d61",
    is_public: false,
    share_token: null,
    created_at: "2025-01-01T00:00:00.000Z"
  }
];

export const demoPins: MemoryPin[] = [
  {
    id: "demo-pin-1",
    collection_id: demoCollectionId,
    title: "First coffee in Paris",
    description: "A tiny table, warm croissants, and nowhere else to be.",
    place_name: "Le Marais, Paris",
    memory_date: "2024-03-02",
    lat: 48.8584,
    lng: 2.3656,
    color: "#d8795b",
    image_path: null,
    image_url: photo("1501339847302-ac426a4a7cbb"),
    audio_path: null,
    audio_url: satieGymnopedie1,
    album: [
      { id: "demo-1-photo-1", kind: "image", title: "Walking it off along the Seine", path: null, url: photo("1499856871958-5b9627545d1a") },
      { id: "demo-1-photo-2", kind: "image", title: "The tower at dusk", path: null, url: photo("1502602898657-3e91760cbb34") },
      { id: "demo-1-song-1", kind: "audio", title: "Clair de lune", path: null, url: debussyClairDeLune }
    ],
    is_public: false,
    created_at: "2025-03-02T09:00:00.000Z",
    updated_at: "2025-03-02T09:00:00.000Z"
  },
  {
    id: "demo-pin-2",
    collection_id: demoCollectionId,
    title: "The long way home",
    description: "We took the coastal path and watched the sky turn pink.",
    place_name: "Cinque Terre, Italy",
    memory_date: "2023-06-14",
    lat: 44.1358,
    lng: 9.6841,
    color: "#788da0",
    image_path: null,
    image_url: photo("1498307833015-e7b400441eb8"),
    audio_path: null,
    audio_url: debussyClairDeLune,
    album: [
      { id: "demo-2-photo-1", kind: "image", title: "Manarola, from the path", path: null, url: photo("1516483638261-f4dbaf036963") }
    ],
    is_public: false,
    created_at: "2025-06-15T19:30:00.000Z",
    updated_at: "2025-06-15T19:30:00.000Z"
  },
  {
    id: "demo-pin-3",
    collection_id: demoCollectionId,
    title: "A song for the sea",
    description: "Our last evening before everything changed.",
    place_name: "Big Sur, California",
    memory_date: "2022-08-21",
    lat: 36.2704,
    lng: -121.8081,
    color: "#829071",
    image_path: null,
    image_url: photo("1500375592092-40eb2168fd21"),
    audio_path: null,
    audio_url: satieGymnopedie2,
    album: [
      { id: "demo-3-photo-1", kind: "image", title: "On the drive up", path: null, url: photo("1449034446853-66c86144b0ad") }
    ],
    is_public: false,
    created_at: "2025-08-22T18:20:00.000Z",
    updated_at: "2025-08-22T18:20:00.000Z"
  }
];

/**
 * Demo data saved before memory dates existed has no `memory_date` key at all. Fill the newer
 * seed fields (date, song, album) into those older copies of the seed pins, without touching
 * anything the user changed or added.
 */
export function upgradeDemoPins(pins: Array<Omit<MemoryPin, "memory_date"> & { memory_date?: string | null }>): MemoryPin[] {
  return pins.map((pin) => {
    if (pin.memory_date !== undefined) return { ...pin, memory_date: pin.memory_date };
    const seed = demoPins.find((item) => item.id === pin.id);
    if (!seed) return { ...pin, memory_date: null };
    return {
      ...pin,
      memory_date: seed.memory_date,
      audio_url: pin.audio_url ?? (pin.audio_path ? null : seed.audio_url),
      album: pin.album?.length ? pin.album : seed.album
    };
  });
}
