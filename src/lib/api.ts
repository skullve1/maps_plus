import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { AlbumItem } from "@/types/database";

export async function requireUser() {
  const supabase = await createClient();
  if (!supabase) {
    return {
      error: NextResponse.json(
        { error: "Cloud features require Supabase configuration." },
        { status: 503 }
      )
    } as const;
  }
  const {
    data: { user },
    error
  } = await supabase.auth.getUser();
  if (error || !user) {
    return {
      error: NextResponse.json({ error: "Authentication required." }, { status: 401 })
    } as const;
  }
  return { supabase, user } as const;
}

type SupabaseClient = NonNullable<Awaited<ReturnType<typeof createClient>>>;

export function albumProblem(album: AlbumItem[] | undefined, userId: string) {
  for (const item of album ?? []) {
    if (item.path && !item.path.startsWith(`${userId}/`)) return "Media must belong to your account.";
    if (!item.path && !item.url) return "Every album item needs a file or link.";
    if (!item.path && item.url?.startsWith("data:")) return "Album photos must be uploaded.";
  }
  return null;
}

export function storableAlbum(album: AlbumItem[]) {
  return album.map((item) => ({ ...item, url: item.path ? null : item.url }));
}

type MediaRefs = { image_path?: string | null; audio_path?: string | null; album?: unknown };

const imageExtensions = /\.(?:jpe?g|png|webp|gif)$/i;

/** Storage paths owned by `userId` that a pin references, grouped by bucket. */
export function pinMediaPaths(pin: MediaRefs, userId: string) {
  const images = new Set<string>();
  const audio = new Set<string>();
  const owned = (path: string | null | undefined): path is string => Boolean(path?.startsWith(`${userId}/`));
  if (owned(pin.image_path)) images.add(pin.image_path);
  if (owned(pin.audio_path)) audio.add(pin.audio_path);
  if (Array.isArray(pin.album)) {
    for (const item of pin.album as AlbumItem[]) {
      if (!owned(item?.path)) continue;
      // Album items record their kind; fall back to the extension for safety.
      const isImage = item.kind ? item.kind === "image" : imageExtensions.test(item.path);
      (isImage ? images : audio).add(item.path);
    }
  }
  return { images, audio };
}

/**
 * Deletes the given candidate files unless another of the user's pins still
 * references them (JSON import can restore the same path onto several pins).
 * Failures are logged, not thrown: the pin change has already succeeded.
 */
export async function removeUnreferencedMedia(
  supabase: SupabaseClient,
  userId: string,
  candidates: { images: Set<string>; audio: Set<string> }
) {
  if (candidates.images.size === 0 && candidates.audio.size === 0) return;
  const { data: remaining, error } = await supabase
    .from("pins")
    .select("image_path, audio_path, album")
    .eq("user_id", userId);
  if (error) {
    console.error("Could not check remaining media references", error);
    return;
  }
  for (const pin of remaining ?? []) {
    const { images, audio } = pinMediaPaths(pin, userId);
    images.forEach((path) => candidates.images.delete(path));
    audio.forEach((path) => candidates.audio.delete(path));
  }
  const removals: Array<[string, string[]]> = [
    ["memory-images", [...candidates.images]],
    ["memory-audio", [...candidates.audio]]
  ];
  await Promise.all(
    removals
      .filter(([, paths]) => paths.length > 0)
      .map(async ([bucket, paths]) => {
        const { error: removeError } = await supabase.storage.from(bucket).remove(paths);
        if (removeError) console.error(`Could not remove media from ${bucket}`, removeError);
      })
  );
}

/** Paths referenced by `before` but not by `after`. */
export function droppedMediaPaths(before: MediaRefs, after: MediaRefs, userId: string) {
  const previous = pinMediaPaths(before, userId);
  const next = pinMediaPaths(after, userId);
  next.images.forEach((path) => previous.images.delete(path));
  next.audio.forEach((path) => previous.audio.delete(path));
  return previous;
}

async function signedAlbum(supabase: SupabaseClient, album: unknown): Promise<AlbumItem[]> {
  if (!Array.isArray(album)) return [];
  return Promise.all(
    (album as AlbumItem[]).map(async (item) => {
      if (!item.path) return item;
      const { data } = await supabase.storage
        .from(item.kind === "image" ? "memory-images" : "memory-audio")
        .createSignedUrl(item.path, 60 * 60);
      return { ...item, url: data?.signedUrl ?? null };
    })
  );
}

export async function signedPinMedia<T extends { image_path?: string | null; audio_path?: string | null; album?: unknown }>(
  supabase: SupabaseClient,
  pins: T[]
) {
  return Promise.all(
    pins.map(async (pin) => {
      const [image, audio, album] = await Promise.all([
        pin.image_path
          ? supabase.storage.from("memory-images").createSignedUrl(pin.image_path, 60 * 60)
          : Promise.resolve({ data: null }),
        pin.audio_path
          ? supabase.storage.from("memory-audio").createSignedUrl(pin.audio_path, 60 * 60)
          : Promise.resolve({ data: null }),
        signedAlbum(supabase, pin.album)
      ]);
      return {
        ...pin,
        album,
        image_url: image.data?.signedUrl ?? ("image_external_url" in pin ? pin.image_external_url : null) ?? null,
        ...(pin.audio_path ? { audio_url: audio.data?.signedUrl ?? null } : {})
      };
    })
  );
}
