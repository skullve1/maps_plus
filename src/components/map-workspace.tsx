"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Howl, Howler } from "howler";
import Image from "next/image";
import {
  ArrowDownToLine, AudioLines, Check, ChevronDown, ChevronRight, CircleHelp,
  Compass, Disc3, Globe, Layers, FolderPlus, Headphones, ImagePlus, Map as MapIcon,
  MapPin, Menu, Music2, Pause, Pencil, Play, Plus, Search, Settings2, Share2,
  SlidersHorizontal, Star, Trash2, Volume2, VolumeX, X, Moon, Sun
} from "lucide-react";
import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { AlbumView } from "@/components/album-view";
import { MemoryMap } from "@/components/memory-map";
import { createClient } from "@/lib/supabase/client";
import { demoCollections, demoPins, upgradeDemoPins } from "@/lib/demo";
import { downloadPins } from "@/lib/export";
import { useUIStore } from "@/store/ui";
import type { HudStyle, PinStyle } from "@/store/ui";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { formatTime, getEmbed, mediaKind } from "@/lib/media";
import { collectionInputSchema, maxAlbumItems, pinInputSchema } from "@/lib/validation";
import type { AlbumItem, Collection, MemoryPin, PinInput } from "@/types/database";

type Point = { lat: number; lng: number };
type SearchResult = Point & { label: string; placeName: string };
type Dataset = { pins: MemoryPin[]; publicPins?: MemoryPin[]; collections: Collection[] };
type Draft = PinInput;
type EditorState = { draft: Draft; id: string | null; initial: string };
type SortOrder = "date-desc" | "date-asc" | "added";
type ToastState = { message: string; error: boolean; action?: { label: string; run: () => void } };
type FieldErrors = Partial<Record<"title" | "memory_date" | "form", string>>;
type SaveVariables = { input: Draft; id: string | null; quiet?: boolean };

const fieldMessages: Record<string, string> = {
  title: "Give this memory a title.",
  memory_date: "That date doesn't look right. Pick a day from the calendar.",
  image_external_url: "The cover photo link doesn't look right. Remove it and add the photo again.",
  audio_url: "The first song's link doesn't look right. Remove it and add the song again.",
  album: "One of the album links isn't a full web link. Remove it or paste it again."
};

function isWebLink(value: string) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Formats a YYYY-MM-DD memory date for display. Parsed as UTC so it never shifts a day. */
function formatMemoryDate(value: string | null | undefined, style: "long" | "short" = "long") {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  // Fixed English locale to match the rest of the interface (and render the same on server and client).
  return date.toLocaleDateString("en-US", style === "long"
    ? { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }
    : { year: "numeric", month: "short", timeZone: "UTC" });
}

/** A readable name for a song link: the service, or the file name without extensions and underscores. */
function songLabel(url: string | null | undefined) {
  const kind = mediaKind(url);
  if (kind.startsWith("youtube:")) return "YouTube video";
  if (kind.startsWith("spotify:")) return `Spotify ${kind.slice(8).split("/")[0]}`;
  if (!url) return "Song";
  try {
    const parsed = new URL(url);
    const file = decodeURIComponent(parsed.pathname.split("/").filter(Boolean).at(-1) ?? "");
    const name = file.replace(/(\.[a-z0-9]{2,4})+$/i, "").replace(/[_-]+/g, " ").trim();
    return name || parsed.hostname;
  } catch {
    return "Song";
  }
}

/** Sort key: the memory's own date, else the day it was saved. */
const memoryDay = (pin: MemoryPin) => pin.memory_date ?? pin.created_at.slice(0, 10);

function pinToInput(pin: MemoryPin, point: Point = pin): Draft {
  // Same image rule as beginEdit: a pin with only image_url (like the demo pins) keeps it as an external link.
  return {
    ...pin,
    memory_date: pin.memory_date ?? null,
    lat: point.lat,
    lng: point.lng,
    image_external_url: pin.image_external_url ?? (pin.image_path ? null : pin.image_url),
    audio_url: pin.audio_path ? null : pin.audio_url
  };
}

const initialDraft = (point: Point, placeName: string | null = null): Draft => ({
  title: placeName?.split(",")[0] ?? "",
  description: "",
  place_name: placeName,
  memory_date: null,
  lat: point.lat,
  lng: point.lng,
  color: "#d8795b",
  collection_id: null,
  image_path: null,
  image_external_url: null,
  audio_path: null,
  audio_url: null,
  album: [],
  is_public: false
});
const palette = [
  { name: "Terracotta", value: "#d8795b" },
  { name: "Marigold", value: "#e5a94d" },
  { name: "Sage", value: "#829071" },
  { name: "Slate blue", value: "#536f82" },
  { name: "Lilac", value: "#9b7896" },
  { name: "Rose", value: "#ce6d7c" },
  { name: "Teal", value: "#4d8792" },
  { name: "Charcoal", value: "#434b45" }
];
// accent/hover fill solid buttons (white text); tint and text are light-dark() pairs for icons on surfaces.
const hudPalettes: Record<HudStyle, { label: string; accent: string; hover: string; tint: string; text: string }> = {
  sage: { label: "Sage", accent: "#53664e", hover: "#42533e", tint: "light-dark(#eef1e9, #283126)", text: "light-dark(#53664e, #a8bd9f)" },
  ocean: { label: "Ocean", accent: "#3d6678", hover: "#315463", tint: "light-dark(#e9f1f3, #1f2e36)", text: "light-dark(#3d6678, #8dbbd0)" },
  berry: { label: "Berry", accent: "#81576f", hover: "#69465b", tint: "light-dark(#f3edf1, #33252e)", text: "light-dark(#81576f, #d7a7c3)" }
};
const storeKey = "map-of-memories-demo-v1";
const emptyPins: MemoryPin[] = [];
const emptyCollections: Collection[] = [];
const cloudEnabled = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

function compressPhoto(file: File, maxSize = 1600, quality = 0.84): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      const ratio = Math.min(1, maxSize / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * ratio);
      canvas.height = Math.round(image.height * ratio);
      const context = canvas.getContext("2d");
      if (!context) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Your browser could not process this photo."));
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(objectUrl);
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not compress this photo.")), "image/jpeg", quality);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not read this photo."));
    };
    image.src = objectUrl;
  });
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  return data as T;
}

export function MapWorkspace() {
  const queryClient = useQueryClient();
  const supabase = useMemo(() => createClient(), []);
  const query = useQuery<Dataset>({
    queryKey: ["memories"],
    queryFn: () => requestJson<Dataset>("/api/pins"),
    enabled: cloudEnabled
  });
  const demoQuery = useQuery<Dataset>({
    queryKey: ["memories"],
    queryFn: async () => ({ pins: demoPins, collections: demoCollections }),
    enabled: !cloudEnabled,
    initialData: !cloudEnabled ? { pins: demoPins, collections: demoCollections } : undefined
  });
  const dataset = cloudEnabled ? query.data : demoQuery.data;
  const pins = dataset?.pins ?? emptyPins;
  const publicPins = dataset?.publicPins ?? emptyPins;
  const showPublicPins = useUIStore((state) => state.showPublicPins);
  const setShowPublicPins = useUIStore((state) => state.setShowPublicPins);
  const collections = dataset?.collections ?? emptyCollections;
  const selectedPinId = useUIStore((state) => state.selectedPinId);
  const setSelectedPinId = useUIStore((state) => state.setSelectedPinId);
  const mapTheme = useUIStore((state) => state.mapTheme);
  const setMapTheme = useUIStore((state) => state.setMapTheme);
  const pinStyle = useUIStore((state) => state.pinStyle);
  const setPinStyle = useUIStore((state) => state.setPinStyle);
  const hudStyle = useUIStore((state) => state.hudStyle);
  const setHudStyle = useUIStore((state) => state.setHudStyle);
  const autoplay = useUIStore((state) => state.autoplay);
  const setAutoplay = useUIStore((state) => state.setAutoplay);
  const volume = useUIStore((state) => state.volume);
  const setVolume = useUIStore((state) => state.setVolume);
  const muted = useUIStore((state) => state.muted);
  const setMuted = useUIStore((state) => state.setMuted);
  const [search, setSearch] = useState("");
  const [suggestions, setSuggestions] = useState<SearchResult[]>([]);
  const [searchError, setSearchError] = useState("");
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [searching, setSearching] = useState(false);
  const [enterPending, setEnterPending] = useState(false);
  const [searchPoint, setSearchPoint] = useState<(Point & { nonce: number }) | null>(null);
  const [satellite, setSatellite] = useState(false);
  const [lightbox, setLightbox] = useState(false);
  const [activeCollection, setActiveCollection] = useState<string>("all");
  const [hiddenCollections, setHiddenCollections] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [uploading, setUploading] = useState<"photos" | "song" | null>(null);
  const [songLink, setSongLink] = useState("");
  const [songLinkError, setSongLinkError] = useState("");
  const [photoLink, setPhotoLink] = useState("");
  const [photoLinkError, setPhotoLinkError] = useState("");
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [placeLookup, setPlaceLookup] = useState(false);
  const [placeChip, setPlaceChip] = useState<(Point & { placeName: string }) | null>(null);
  const [sortOrder, setSortOrder] = useState<SortOrder>("date-desc");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [duration, setDuration] = useState(0);
  const [needsSound, setNeedsSound] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [placingPin, setPlacingPin] = useState(false);
  const [publicLink, setPublicLink] = useState("");
  const [demoHydrated, setDemoHydrated] = useState(false);
  const [systemDark, setSystemDark] = useState(false);
  const selectedSearchResult = useRef(false);
  const photoFilesRef = useRef<HTMLInputElement>(null);
  const songFileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const playerRef = useRef<Howl | null>(null);
  const playheadTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const editorRef = useRef<HTMLFormElement>(null);
  const lightboxRef = useRef<HTMLDivElement>(null);
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  const selectedPin = pins.find((pin) => pin.id === selectedPinId)
    ?? (showPublicPins ? publicPins.find((pin) => pin.id === selectedPinId) : undefined)
    ?? null;
  const isOwnPin = selectedPin?.is_own !== false;

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setLightbox(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox]);

  useEffect(() => setLightbox(false), [selectedPinId]);

  // Escape peels back one layer at a time. The editor handles its own Escape (with a discard check).
  useEffect(() => {
    if (lightbox || editor) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (sidebarOpen) setSidebarOpen(false);
      else if (placingPin) setPlacingPin(false);
      else if (placeChip) setPlaceChip(null);
      else if (selectedPinId) setSelectedPinId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox, editor, sidebarOpen, placingPin, placeChip, selectedPinId, setSelectedPinId]);

  useEffect(() => {
    if (!showPublicPins && selectedPinId && !pins.some((pin) => pin.id === selectedPinId)) setSelectedPinId(null);
  }, [showPublicPins, selectedPinId, pins, setSelectedPinId]);

  const editorOpen = editor !== null;
  useFocusTrap(editorRef, editorOpen);

  // Escape in the editor: first asks before discarding changes, and a second Escape keeps editing.
  const editorDirty = editor ? JSON.stringify(editor.draft) !== editor.initial : false;
  useEffect(() => {
    if (!editorOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      if (confirmDiscard) setConfirmDiscard(false);
      else if (editorDirty) setConfirmDiscard(true);
      else {
        setEditor(null);
        setImagePreview(null);
        setFieldErrors({});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editorOpen, editorDirty, confirmDiscard]);
  useFocusTrap(lightboxRef, lightbox && Boolean(selectedPin?.image_url));

  // Move focus into the details panel when a memory opens, so keyboard and screen reader users land on it.
  const openedPinId = selectedPin?.id;
  useEffect(() => {
    if (!openedPinId) return;
    const frame = requestAnimationFrame(() => detailHeadingRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [openedPinId]);
  const effectiveDark = mapTheme === "dark" || (mapTheme === "system" && systemDark);

  // Drive the whole UI's color tokens (globals.css light-dark()) from the same theme as the map.
  // The inline script in layout.tsx sets the same value before first paint. Read the OS setting live
  // here (not from systemDark state, which starts false) so this never briefly writes the wrong theme.
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      root.dataset.theme = mapTheme === "dark" || (mapTheme === "system" && media.matches) ? "dark" : "light";
    };
    apply();
    media.addEventListener("change", apply);
    return () => {
      media.removeEventListener("change", apply);
      delete root.dataset.theme;
    };
  }, [mapTheme]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const showToast = useCallback((message: string, error = false, action?: ToastState["action"]) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, error, action });
    toastTimer.current = setTimeout(() => setToast(null), action ? 7000 : 3600);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  useEffect(() => {
    if (cloudEnabled) return;
    const saved = localStorage.getItem(storeKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as Dataset;
        if (Array.isArray(parsed.pins) && Array.isArray(parsed.collections)) {
          queryClient.setQueryData(["memories"], { ...parsed, pins: upgradeDemoPins(parsed.pins) });
        }
      } catch (error) {
        console.error("Could not read local demo memories", error);
        // This is a browser-only hydration path after the first client render.
        showToast("Local memories could not be loaded.", true);
      }
    }
    // This flag prevents the demo defaults from overwriting saved browser data.
    setDemoHydrated(true);
  }, [queryClient, showToast]);

  useEffect(() => {
    if (!cloudEnabled && demoHydrated && dataset) {
      try {
        localStorage.setItem(storeKey, JSON.stringify(dataset));
      } catch (error) {
        console.error("Could not save local demo memories", error);
        // Surface quota errors from the browser storage write.
        showToast("Browser storage is full. Export your memories for backup.", true);
      }
    }
  }, [dataset, demoHydrated, showToast]);

  useEffect(() => {
    if (selectedSearchResult.current) {
      selectedSearchResult.current = false;
      setSearching(false);
      return;
    }
    if (search.trim().length < 2) {
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        setSearchError("");
        const response = await fetch(`/api/search?q=${encodeURIComponent(search.trim())}`, {
          signal: controller.signal
        });
        const data = await response.json().catch(() => ({}));
        if (response.status === 429) throw new Error("That's a lot of searches in a short time. Wait a few seconds, then try again.");
        if (!response.ok) throw new Error("Place search isn't responding right now.");
        setSuggestions(data.results ?? []);
        setSearching(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Place search failed", error);
        setSearchError(error instanceof Error && error.message !== "Failed to fetch" ? error.message : "Couldn't reach place search. Check your connection.");
        setSuggestions([]);
        setSearching(false);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, searchAttempt]);

  // Enter pressed while results were still loading: pick the first result once they arrive.
  useEffect(() => {
    if (!enterPending || searching) return;
    setEnterPending(false);
    if (suggestions[0]) chooseSearchResult(suggestions[0]);
  }, [enterPending, searching, suggestions]);

  useEffect(() => {
    const listener = (event: Event) => showToast((event as CustomEvent<string>).detail, true);
    window.addEventListener("memory-toast", listener);
    return () => window.removeEventListener("memory-toast", listener);
  }, [showToast]);

  const visiblePins = useMemo(() => pins.filter((pin) => {
    const collectionVisible = activeCollection === "all" || pin.collection_id === activeCollection;
    const notHidden = !pin.collection_id || !hiddenCollections.has(pin.collection_id);
    const matchesSearch = `${pin.title} ${pin.place_name ?? ""}`.toLowerCase().includes(filter.toLowerCase());
    return collectionVisible && notHidden && matchesSearch;
  }).sort((a, b) => sortOrder === "added"
    ? b.created_at.localeCompare(a.created_at)
    : sortOrder === "date-asc"
      ? memoryDay(a).localeCompare(memoryDay(b))
      : memoryDay(b).localeCompare(memoryDay(a))), [pins, activeCollection, hiddenCollections, filter, sortOrder]);

  // The person's own memories that match the top search box, shown above place results.
  const memoryMatches = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (term.length < 2) return [];
    return pins.filter((pin) => `${pin.title} ${pin.place_name ?? ""} ${pin.description}`.toLowerCase().includes(term)).slice(0, 4);
  }, [pins, search]);

  const mapPins = useMemo(
    () => showPublicPins && publicPins.length ? [...visiblePins, ...publicPins] : visiblePins,
    [visiblePins, publicPins, showPublicPins]
  );

  const setDataset = useCallback((next: Dataset | ((current: Dataset) => Dataset)) => {
    queryClient.setQueryData<Dataset>(["memories"], (previous) => {
      const current = previous ?? { pins: demoPins, collections: demoCollections };
      return typeof next === "function" ? next(current) : next;
    });
  }, [queryClient]);

  const focusPin = useCallback((pin: MemoryPin) => {
    setSelectedPinId(pin.id);
    setSidebarOpen(false);
    setSearch("");
    setSuggestions([]);
  }, [setSelectedPinId]);

  const addAtPoint = useCallback((point: Point, placeName: string | null = null) => {
    setPlacingPin(false);
    setSelectedPinId(null);
    setImagePreview(null);
    const draft = initialDraft(point, placeName);
    setPlaceChip(null);
    resetEditorExtras();
    setEditor({ draft, id: null, initial: JSON.stringify(draft) });
  }, [setSelectedPinId]);

  /** Clears the editor's side state (confirmations, errors, half-typed links) for a fresh open. */
  function resetEditorExtras() {
    setConfirmDiscard(false);
    setFieldErrors({});
    setShowMoreDetails(false);
    setSongLink("");
    setSongLinkError("");
    setPhotoLink("");
    setPhotoLinkError("");
  }

  /** Names a clicked spot (Where and Title) unless the person already typed something there. */
  async function prefillPlace(point: Point) {
    setPlaceLookup(true);
    try {
      const response = await fetch(`/api/search?lat=${point.lat}&lng=${point.lng}`);
      if (!response.ok) return;
      const data = (await response.json()) as { place: { name: string; placeName: string } | null };
      const place = data.place;
      if (!place) return;
      setEditor((current) => {
        if (!current || current.id !== null || current.draft.lat !== point.lat || current.draft.lng !== point.lng) return current;
        const clean = JSON.stringify(current.draft) === current.initial;
        const draft = { ...current.draft, title: current.draft.title || place.name, place_name: current.draft.place_name ?? place.placeName };
        // Keep an untouched draft "clean" so closing it doesn't ask about changes the person never made.
        return { ...current, draft, initial: clean ? JSON.stringify(draft) : current.initial };
      });
    } catch (error) {
      console.error("Could not name this spot", error);
    } finally {
      setPlaceLookup(false);
    }
  }

  function clearFieldError(field: keyof FieldErrors) {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function openEditor(draft: Draft, id: string | null) {
    resetEditorExtras();
    setEditor({ draft, id, initial: JSON.stringify(draft) });
  }

  function closeEditor() {
    setEditor(null);
    setImagePreview(null);
    setConfirmDiscard(false);
    setFieldErrors({});
  }

  /** Close the editor, but ask first if the draft has changes that would be lost. */
  function requestCloseEditor() {
    if (editor && JSON.stringify(editor.draft) !== editor.initial) setConfirmDiscard(true);
    else closeEditor();
  }

  const saveMutation = useMutation({
    mutationFn: async ({ input, id }: SaveVariables) => {
      if (!cloudEnabled) {
        const now = new Date().toISOString();
        const pin: MemoryPin = {
          ...input,
          id: id ?? crypto.randomUUID(),
          image_url: input.image_external_url ?? null,
          created_at: id ? pins.find((item) => item.id === id)?.created_at ?? now : now,
          updated_at: now
        };
        return { pin, local: true };
      }
      const data = await requestJson<{ pin: MemoryPin }>(id ? `/api/pins/${id}` : "/api/pins", {
        method: id ? "PATCH" : "POST",
        body: JSON.stringify(input)
      });
      return { ...data, local: false };
    },
    onMutate: async ({ input, id }) => {
      if (!id) return undefined;
      await queryClient.cancelQueries({ queryKey: ["memories"] });
      const previous = queryClient.getQueryData<Dataset>(["memories"]);
      if (previous) {
        setDataset((current) => ({
          ...current,
          pins: current.pins.map((pin) => pin.id === id
            ? { ...pin, ...input, image_url: input.image_external_url ?? pin.image_url }
            : pin)
        }));
      }
      return { previous };
    },
    onSuccess: ({ pin }, variables) => {
      setDataset((current) => ({
        ...current,
        pins: variables.id
          ? current.pins.map((item) => item.id === pin.id ? pin : item)
          : [pin, ...current.pins]
      }));
      setSelectedPinId(pin.id);
      if (variables.quiet) return;
      closeEditor();
      showToast(variables.id ? "Memory updated" : "Memory saved");
    },
    onError: (error, variables, context) => {
      if (context?.previous) setDataset(context.previous);
      // Editor saves show the error next to the Save button; background saves (drag, undo) use a toast.
      if (variables.quiet) showToast(error.message, true);
      else setFieldErrors({ form: error.message });
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!cloudEnabled) return { id };
      await requestJson(`/api/pins/${id}`, { method: "DELETE" });
      return { id };
    },
    onSuccess: ({ id }) => {
      setDataset((current) => ({ ...current, pins: current.pins.filter((pin) => pin.id !== id) }));
      setConfirmDeleteId(null);
      setSelectedPinId(null);
      showToast("Memory deleted");
    },
    onError: (error) => showToast(error.message, true)
  });

  const collectionMutation = useMutation({
    mutationFn: async (name: string) => {
      const parsed = collectionInputSchema.safeParse({ name, color: "#687d61" });
      if (!parsed.success) throw new Error("Collection names must be 1–60 characters.");
      if (!cloudEnabled) {
        return { collection: { id: crypto.randomUUID(), ...parsed.data, is_public: false, share_token: null, created_at: new Date().toISOString() } };
      }
      return requestJson<{ collection: Collection }>("/api/collections", { method: "POST", body: JSON.stringify(parsed.data) });
    },
    onSuccess: ({ collection }) => {
      setDataset((current) => ({ ...current, collections: [...current.collections, collection] }));
      setActiveCollection(collection.id);
      showToast("Collection created");
    },
    onError: (error) => showToast(error.message, true)
  });

  useEffect(() => {
    const previous = playerRef.current;
    if (previous) {
      const oldVolume = previous.volume();
      previous.fade(oldVolume, 0, 700);
      window.setTimeout(() => {
        if (playerRef.current !== previous) previous.unload();
      }, 750);
      playerRef.current = null;
    }
    if (playheadTimer.current) clearInterval(playheadTimer.current);
    // Reset player UI when replacing the externally managed Howler instance.
    setIsPlaying(false);
    setPlayhead(0);
    setDuration(0);
    setNeedsSound(false);
    const mediaUrl = selectedPin?.audio_url;
    if (!mediaUrl || mediaKind(mediaUrl) !== "audio") return;

    const next = new Howl({
      src: [mediaUrl],
      html5: true,
      volume: muted ? 0 : 0,
      onload: () => {
        if (playerRef.current !== next) return;
        setDuration(next.duration());
        if (!autoplay) return;
        next.fade(0, muted ? 0 : volume, 1000);
        next.play();
      },
      onplay: () => {
        if (playerRef.current !== next) return;
        setIsPlaying(true);
        setNeedsSound(false);
        playheadTimer.current = setInterval(() => {
          const position = next.seek();
          if (typeof position === "number") setPlayhead(position);
        }, 500);
      },
      onplayerror: () => {
        setNeedsSound(true);
        setIsPlaying(false);
      },
      onend: () => setIsPlaying(false),
      onloaderror: (_id, error) => {
        console.error("Audio could not be loaded", error);
        showToast("This audio could not be played. Check the link or file type.", true);
      }
    });
    playerRef.current = next;
    next.load();
    return () => {
      if (playheadTimer.current) clearInterval(playheadTimer.current);
    };
  // The player is intentionally replaced whenever its focused pin changes.
  }, [selectedPin?.id, selectedPin?.audio_url, autoplay]);

  useEffect(() => {
    playerRef.current?.volume(muted ? 0 : volume);
  }, [volume, muted]);

  async function enableSound() {
    try {
      await Howler.ctx?.resume();
      const sound = playerRef.current;
      if (sound) {
        sound.volume(0);
        sound.play();
        sound.fade(0, muted ? 0 : volume, 900);
      }
      setNeedsSound(false);
    } catch (error) {
      console.error("Could not enable audio", error);
      showToast("Sound is still blocked by the browser. Try the play button.", true);
    }
  }

  /** Fly to a searched place and offer to pin a memory there, without opening the editor. */
  function chooseSearchResult(result: SearchResult) {
    selectedSearchResult.current = search !== result.label;
    setSearch(result.label);
    setSuggestions([]);
    setSearchPoint({ lat: result.lat, lng: result.lng, nonce: Date.now() });
    setSelectedPinId(null);
    setPlaceChip({ lat: result.lat, lng: result.lng, placeName: result.placeName });
  }

  /** Enter in the search box: open the first matching memory, else go to the first place. */
  function chooseFirstSearchItem() {
    if (memoryMatches[0]) focusPin(memoryMatches[0]);
    else if (suggestions[0]) chooseSearchResult(suggestions[0]);
  }

  const readAsDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read this photo."));
    reader.readAsDataURL(blob);
  });

  async function uploadToStorage(kind: "image" | "audio", file: Blob, name: string) {
    const body = new FormData();
    body.append("kind", kind);
    body.append("file", file, name);
    const response = await fetch("/api/upload", { method: "POST", body });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error ?? "Upload failed.");
    return data as { path: string; signedUrl: string };
  }

  function appendAlbum(items: AlbumItem[]) {
    setEditor((current) => current
      ? { ...current, draft: { ...current.draft, album: [...(current.draft.album ?? []), ...items].slice(0, maxAlbumItems) } }
      : current);
  }

  function updateAlbumItem(id: string, change: Partial<AlbumItem> | null) {
    setEditor((current) => current
      ? {
        ...current,
        draft: {
          ...current.draft,
          album: (current.draft.album ?? []).flatMap((item) => item.id !== id ? [item] : change ? [{ ...item, ...change }] : [])
        }
      }
      : current);
  }

  // Photos: the cover is the pin's image_* fields; every other photo lives in the album.
  function applyCover(item: Pick<AlbumItem, "path" | "url">) {
    setEditor((current) => current
      ? {
        ...current,
        draft: item.path
          ? { ...current.draft, image_path: item.path, image_external_url: null }
          : { ...current.draft, image_path: null, image_external_url: item.url }
      }
      : current);
    setImagePreview(item.url);
  }

  /** Swap a photo into the cover. The old cover moves into the album, so no photo is lost (or deleted from storage on save). */
  function makeCover(item: AlbumItem) {
    if (!editor) return;
    const { image_path, image_external_url } = editor.draft;
    const oldCover: AlbumItem | null = image_path || image_external_url
      ? { id: crypto.randomUUID(), kind: "image", title: "", path: image_path, url: (image_path ? imagePreview : image_external_url) ?? null }
      : null;
    setEditor({
      ...editor,
      draft: {
        ...editor.draft,
        ...(item.path ? { image_path: item.path, image_external_url: null } : { image_path: null, image_external_url: item.url }),
        album: [...(oldCover ? [oldCover] : []), ...(editor.draft.album ?? []).filter((entry) => entry.id !== item.id)]
      }
    });
    setImagePreview(item.url);
  }

  /** Remove the cover; the next photo in the album (if any) becomes the cover. */
  function removeCover() {
    if (!editor) return;
    const next = (editor.draft.album ?? []).find((item) => item.kind === "image");
    setEditor({
      ...editor,
      draft: {
        ...editor.draft,
        ...(next
          ? next.path ? { image_path: next.path, image_external_url: null } : { image_path: null, image_external_url: next.url }
          : { image_path: null, image_external_url: null }),
        album: (editor.draft.album ?? []).filter((item) => item.id !== next?.id)
      }
    });
    setImagePreview(next?.url ?? null);
  }

  async function addPhotoFiles(files: File[]) {
    const hasCover = Boolean(editor?.draft.image_path || editor?.draft.image_external_url);
    const room = maxAlbumItems - (editor?.draft.album?.length ?? 0) + (hasCover ? 0 : 1);
    if (room <= 0) throw new Error(`A memory holds up to ${maxAlbumItems} photos and songs.`);
    setUploading("photos");
    try {
      const added: AlbumItem[] = [];
      for (const file of files.slice(0, room)) {
        const title = file.name.replace(/\.[^.]+$/, "").slice(0, 80);
        if (cloudEnabled) {
          const data = await uploadToStorage("image", await compressPhoto(file), file.name);
          added.push({ id: crypto.randomUUID(), kind: "image", title, path: data.path, url: data.signedUrl });
        } else {
          added.push({ id: crypto.randomUUID(), kind: "image", title, path: null, url: await readAsDataUrl(await compressPhoto(file, 1200, 0.74)) });
        }
      }
      const [first, ...rest] = added;
      if (!hasCover && first) {
        applyCover(first);
        appendAlbum(rest);
      } else {
        appendAlbum(added);
      }
      if (files.length > room) showToast(`Only ${room} more photo${room === 1 ? "" : "s"} fit in this memory.`, true);
    } finally {
      setUploading(null);
    }
  }

  function addPhotoLink() {
    const link = photoLink.trim();
    if (!link) return;
    if (!isWebLink(link)) {
      setPhotoLinkError("Paste a full photo link that starts with https://.");
      return;
    }
    if (!editor) return;
    if (!editor.draft.image_path && !editor.draft.image_external_url) applyCover({ path: null, url: link });
    else if ((editor.draft.album?.length ?? 0) >= maxAlbumItems) {
      setPhotoLinkError(`A memory holds up to ${maxAlbumItems} photos and songs.`);
      return;
    } else appendAlbum([{ id: crypto.randomUUID(), kind: "image", title: "", path: null, url: link }]);
    setPhotoLink("");
    setPhotoLinkError("");
  }

  // Songs: the first song is the pin's audio_* fields (it plays when the memory opens); more songs live in the album.
  async function addSongFile(file: File) {
    if (!cloudEnabled) throw new Error("Uploading song files needs an account. Paste a song link instead.");
    if (!editor) return;
    const title = file.name.replace(/\.[^.]+$/, "").slice(0, 80);
    const isFirst = !editor.draft.audio_path && !editor.draft.audio_url;
    if (!isFirst && (editor.draft.album?.length ?? 0) >= maxAlbumItems) throw new Error(`A memory holds up to ${maxAlbumItems} photos and songs.`);
    setUploading("song");
    try {
      const data = await uploadToStorage("audio", file, file.name);
      if (isFirst) setEditor((current) => current ? { ...current, draft: { ...current.draft, audio_path: data.path, audio_url: null } } : current);
      else appendAlbum([{ id: crypto.randomUUID(), kind: "audio", title, path: data.path, url: data.signedUrl }]);
      showToast("Song uploaded");
    } finally {
      setUploading(null);
    }
  }

  function addSongLink() {
    const link = songLink.trim();
    if (!link || !editor) return;
    if (mediaKind(link) === "none") {
      setSongLinkError("Paste a link to an audio file, a YouTube video or a Spotify track.");
      return;
    }
    if (!editor.draft.audio_path && !editor.draft.audio_url) {
      setEditor({ ...editor, draft: { ...editor.draft, audio_url: link, audio_path: null } });
    } else if ((editor.draft.album?.length ?? 0) >= maxAlbumItems) {
      setSongLinkError(`A memory holds up to ${maxAlbumItems} photos and songs.`);
      return;
    } else {
      appendAlbum([{ id: crypto.randomUUID(), kind: "audio", title: "", path: null, url: link }]);
    }
    setSongLink("");
    setSongLinkError("");
  }

  /** Remove the first song; the next song in the album (if any) moves up to play first. */
  function removeFirstSong() {
    if (!editor) return;
    const next = (editor.draft.album ?? []).find((item) => item.kind === "audio");
    setEditor({
      ...editor,
      draft: {
        ...editor.draft,
        audio_path: next?.path ?? null,
        audio_url: next && !next.path ? next.url : null,
        album: (editor.draft.album ?? []).filter((item) => item.id !== next?.id)
      }
    });
  }

  function handleMediaFiles(kind: "photos" | "song", event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    const task = kind === "photos" ? addPhotoFiles(files) : addSongFile(files[0]);
    void task.catch((error: unknown) => {
      setUploading(null);
      showToast(error instanceof Error ? error.message : "Upload failed.", true);
    });
  }

  function beginEdit(pin: MemoryPin) {
    setImagePreview(pin.image_url);
    openEditor({
        title: pin.title,
        description: pin.description,
        place_name: pin.place_name,
        memory_date: pin.memory_date ?? null,
        lat: pin.lat,
        lng: pin.lng,
        color: pin.color,
        collection_id: pin.collection_id,
        image_path: pin.image_path,
        image_external_url: pin.image_external_url ?? (pin.image_path ? null : pin.image_url),
        audio_path: pin.audio_path,
        audio_url: pin.audio_path ? null : pin.audio_url,
        album: pin.album ?? [],
        is_public: pin.is_public ?? false
    }, pin.id);
  }

  function submitEditor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const localPhoto = !cloudEnabled && editor.draft.image_external_url?.startsWith("data:image/")
      ? editor.draft.image_external_url
      : null;
    const parsed = pinInputSchema.safeParse({
      ...editor.draft,
      image_external_url: localPhoto ? null : editor.draft.image_external_url
    });
    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "");
        if ((field === "title" || field === "memory_date") && !errors[field]) errors[field] = fieldMessages[field];
        else if (!errors.form) errors.form = fieldMessages[field] ?? "Something in this memory needs a fix before it can be saved.";
      }
      setFieldErrors(errors);
      const firstField = (["title", "memory_date"] as const).find((field) => errors[field]);
      if (firstField) editorRef.current?.querySelector<HTMLElement>(`[name="${firstField}"]`)?.focus();
      return;
    }
    setFieldErrors({});
    saveMutation.mutate({
      input: { ...parsed.data, ...(localPhoto ? { image_external_url: localPhoto } : {}) },
      id: editor.id
    });
  }

  function movePin(pin: MemoryPin, point: Point) {
    const from = { lat: pin.lat, lng: pin.lng };
    saveMutation.mutate({ id: pin.id, input: pinToInput(pin, point), quiet: true }, {
      onSuccess: ({ pin: moved }) => showToast(`Moved “${moved.title}”`, false, {
        label: "Undo",
        run: () => {
          setToast(null);
          saveMutation.mutate({ id: moved.id, input: pinToInput(moved, from), quiet: true }, {
            onSuccess: () => showToast("Moved back")
          });
        }
      })
    });
  }

  async function createCollection() {
    const name = window.prompt("Name your collection");
    if (name?.trim()) collectionMutation.mutate(name.trim());
  }

  async function toggleCollectionShare(collection: Collection) {
    if (!cloudEnabled) {
      showToast("Sharing requires a connected Supabase account.", true);
      return;
    }
    if (collection.is_public && collection.share_token) {
      const link = `${location.origin}/share/${collection.share_token}`;
      setPublicLink(link);
      try {
        await navigator.clipboard.writeText(link);
        showToast("Share link copied");
      } catch (error) {
        console.error("Clipboard copy failed", error);
        showToast("The share link is shown in your collection list.");
      }
      return;
    }
    try {
      const result = await requestJson<{ collection: Collection }>(`/api/collections/${collection.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_public: true })
      });
      setDataset((current) => ({ ...current, collections: current.collections.map((item) => item.id === collection.id ? result.collection : item) }));
      const link = `${location.origin}/share/${result.collection.share_token}`;
      setPublicLink(result.collection.is_public ? link : "");
      try {
        await navigator.clipboard.writeText(link);
        showToast("Share link copied");
      } catch (error) {
        console.error("Clipboard copy failed", error);
        showToast("Collection is public. Copy the link shown in your collection list.");
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not update sharing.", true);
    }
  }

  async function makeCollectionPrivate(collection: Collection) {
    try {
      const result = await requestJson<{ collection: Collection }>(`/api/collections/${collection.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_public: false })
      });
      setDataset((current) => ({
        ...current,
        collections: current.collections.map((item) => item.id === collection.id ? result.collection : item)
      }));
      setPublicLink("");
      showToast("Collection is private");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not make the collection private.", true);
    }
  }

  function exportData() {
    downloadPins(pins);
    showToast("Backup downloaded");
  }

  async function importData(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error("Backup files must be smaller than 25 MB.");
      const payload = JSON.parse(await file.text()) as { format?: string; pins?: unknown[] };
      if (payload.format !== "map-of-memories" || !Array.isArray(payload.pins)) throw new Error("This file is not a Map of Memories backup.");
      const valid = payload.pins.flatMap((value) => {
        const externalImage = value && typeof value === "object" && "image_external_url" in value
          ? value.image_external_url
          : null;
        const isLocalImage = !cloudEnabled
          && typeof externalImage === "string"
          && externalImage.length <= 10_000_000
          && /^data:image\/(?:jpeg|png|webp|gif);base64,/.test(externalImage);
        const input = isLocalImage && value && typeof value === "object"
          ? { ...value, image_external_url: null }
          : value;
        const parsed = pinInputSchema.safeParse(input);
        return parsed.success
          ? [{ data: parsed.data, localImageData: isLocalImage && typeof externalImage === "string" ? externalImage : null }]
          : [];
      });
      if (!valid.length) throw new Error("No valid memories were found in that backup.");
      if (cloudEnabled) {
        if (!supabase) throw new Error("Supabase is not configured.");
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError || !authData.user) throw new Error("Sign in to import memories.");
        for (const result of valid) {
          const draft = result.data;
          const ownedPath = (path: string | null) => path?.startsWith(`${authData.user.id}/`) ? path : null;
          const normalized: Draft = {
            ...draft,
            image_path: ownedPath(draft.image_path),
            audio_path: ownedPath(draft.audio_path),
            image_external_url: draft.image_external_url ?? null,
            is_public: false,
            album: draft.album.flatMap((item) => item.path
              ? ownedPath(item.path) ? [{ ...item, url: null }] : []
              : item.url && !item.url.startsWith("data:") ? [item] : [])
          };
          const saved = await requestJson<{ pin: MemoryPin }>("/api/pins", { method: "POST", body: JSON.stringify(normalized) });
          setDataset((current) => ({ ...current, pins: [saved.pin, ...current.pins] }));
        }
      } else {
        const imported = valid.map((result) => ({
          ...result.data,
          image_path: null,
          audio_path: null,
          image_external_url: result.localImageData ?? result.data.image_external_url,
          id: crypto.randomUUID(),
          image_url: result.data.image_external_url ?? null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        } satisfies MemoryPin));
        setDataset((current) => ({ ...current, pins: [...imported, ...current.pins] }));
      }
      showToast(`Imported ${valid.length} memories`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not import that backup.", true);
    }
  }

  function playPause() {
    const player = playerRef.current;
    const url = selectedPin?.audio_url;
    if (!player && url && mediaKind(url) === "audio") {
      setNeedsSound(true);
      return;
    }
    if (!player) return;
    if (player.playing()) {
      player.pause();
      setIsPlaying(false);
    } else {
      player.volume(0);
      player.play();
      player.fade(0, muted ? 0 : volume, 700);
      setIsPlaying(true);
    }
  }

  const signedOut = cloudEnabled && query.error instanceof Error && query.error.message.includes("Authentication");

  return (
    <main
      className="relative h-[100dvh] min-h-[520px] overflow-hidden bg-canvas text-fg"
      style={{
        "--hud-accent": hudPalettes[hudStyle].accent,
        "--hud-accent-hover": hudPalettes[hudStyle].hover,
        "--hud-tint": hudPalettes[hudStyle].tint,
        "--hud-text": hudPalettes[hudStyle].text
      } as React.CSSProperties}
    >
      <h1 className="sr-only">Map of Memories</h1>
      <div className="absolute inset-0">
        <MemoryMap
          pins={mapPins}
          themePreference={mapTheme}
          pinStyle={pinStyle}
          selectedPinId={selectedPinId}
          placingPin={placingPin}
          onFocus={focusPin}
          onMapPlace={(point) => {
            setPlacingPin(false);
            addAtPoint(point);
            void prefillPlace(point);
          }}
          onMovePin={movePin}
          satellite={satellite}
          searchPoint={searchPoint}
        />
      </div>

      <header className={`pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-3 transition-[padding] duration-300 sm:p-5 ${sidebarOpen ? "z-[35] md:pl-[390px]" : "z-20"}`}>
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl bg-raised/95 px-3 py-2.5 shadow-card backdrop-blur sm:px-4 md:hidden">
          <span className="hud-tint grid h-9 w-9 place-items-center rounded-xl"><MapPin size={20} fill="currentColor" /></span>
          <span className="hidden sm:block"><span className="block font-serif text-base font-semibold leading-5">memory map</span><span className="text-xs uppercase tracking-[.16em] text-fg-muted">keep a place close</span></span>
          <button className="ml-1 grid h-11 w-11 place-items-center rounded-xl text-fg-soft hover:bg-sunken md:hidden" aria-label="Open memory list" onClick={() => setSidebarOpen(true)}><Menu size={20} /></button>
        </div>

        <div className={`pointer-events-auto absolute left-3 top-[76px] w-[calc(100%-24px)] sm:max-md:top-[76px] sm:max-md:w-[calc(100%-24px)] md:left-[calc(50%+84px)] md:top-5 md:w-[min(460px,calc(100vw-530px))] md:-translate-x-1/2 transition-[margin] duration-300 ${sidebarOpen ? "md:ml-[185px]" : ""}`}>
          <div className="relative">
            <div className="flex items-center gap-2 rounded-2xl bg-raised px-4 py-0.5 shadow-card ring-1 ring-black/[.03]">
              <Search size={18} className="shrink-0 text-fg-muted" />
              <input ref={searchRef} value={search} onChange={(event) => { setSearch(event.target.value); setEnterPending(false); }} onKeyDown={(event) => { if (event.key === "Escape") { if (suggestions.length > 0) event.preventDefault(); setSuggestions([]); setEnterPending(false); } if (event.key === "Enter") { if (memoryMatches.length || !searching) chooseFirstSearchItem(); else setEnterPending(true); } }} placeholder="Search your memories or a place" aria-label="Search your memories or a place" className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none" />
              {search && <button onClick={() => { setSearch(""); setSuggestions([]); setEnterPending(false); setPlaceChip(null); }} aria-label="Clear search" className="touch-target text-fg-muted"><X size={16} /></button>}
            </div>
            {search.trim().length >= 2 && !placeChip && (memoryMatches.length > 0 || suggestions.length > 0 || searchError || searching) && (
              <div className="absolute left-0 right-0 top-[calc(100%+8px)] max-h-[min(70dvh,520px)] overflow-y-auto rounded-2xl bg-raised p-1.5 shadow-card">
                {memoryMatches.length > 0 && <div role="group" aria-labelledby="search-memories-label">
                  <p id="search-memories-label" className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-[.16em] text-fg-muted">Your memories</p>
                  {memoryMatches.map((pin) => (
                    <button key={pin.id} type="button" onClick={() => focusPin(pin)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-hover">
                      <span className="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg" style={{ background: `${pin.color}24`, color: pin.color }}>
                        {pin.image_url ? <Image className="object-cover" src={pin.image_url} alt="" fill sizes="36px" unoptimized /> : <MapPin size={16} fill="currentColor" />}
                      </span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-fg">{pin.title}</span><span className="block truncate text-xs text-fg-muted">{[formatMemoryDate(pin.memory_date, "short"), pin.place_name].filter(Boolean).join(" · ") || "Open this memory"}</span></span>
                    </button>
                  ))}
                </div>}
                {(suggestions.length > 0 || searching || searchError) && memoryMatches.length > 0 && <p className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-[.16em] text-fg-muted">Places</p>}
                {searchError && <div className="px-3 py-2" role="alert"><p className="text-sm text-danger">{searchError}</p><p className="mt-1 text-xs text-fg-muted">You can still drop a memory by hand with Add a memory.</p><button type="button" onClick={() => setSearchAttempt((value) => value + 1)} className="touch-target mt-2 text-sm font-semibold text-brand-fg underline">Try again</button></div>}
                {searching && <p className="px-3 py-2 text-sm text-fg-muted" role="status">Searching…</p>}
                {suggestions.map((result, index) => (
                  <button key={`${result.label}-${index}`} type="button" onClick={() => chooseSearchResult(result)} className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-hover">
                    <Compass className="mt-0.5 shrink-0 text-brand-fg" size={17} /><span className="text-sm">{result.label}<span className="mt-0.5 block text-xs text-fg-muted">Show on the map</span></span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="pointer-events-auto flex gap-2">
          <button
            onClick={() => setMapTheme(effectiveDark ? "light" : "dark")}
            aria-label={`Switch to ${effectiveDark ? "light" : "dark"} theme`}
            title={`Switch to ${effectiveDark ? "light" : "dark"} theme`}
            className="hud-text grid h-11 w-11 place-items-center rounded-2xl bg-raised shadow-card transition hover:-translate-y-0.5"
          >
            {effectiveDark ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          {publicPins.length > 0 && <button onClick={() => setShowPublicPins(!showPublicPins)} aria-pressed={showPublicPins} aria-label="Show public memories from others" title={showPublicPins ? "Hide public memories from others" : "Show public memories from others"} className={`relative grid h-11 w-11 place-items-center rounded-2xl shadow-card transition hover:-translate-y-0.5 ${showPublicPins ? "hud-accent text-white" : "hud-text bg-raised"}`}><Globe size={19} />{showPublicPins && publicPins.length > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-accent px-1 text-center text-xs font-bold leading-5 text-white">{publicPins.length}</span>}</button>}
          <button onClick={() => setSatellite((value) => !value)} aria-pressed={satellite} aria-label="Toggle satellite view" title={satellite ? "Switch to street map" : "Switch to satellite"} className={`grid h-11 w-11 place-items-center rounded-2xl shadow-card transition hover:-translate-y-0.5 ${satellite ? "hud-accent text-white" : "hud-text bg-raised"}`}><Layers size={19} /></button>
          <button
            onClick={() => { setSidebarOpen(true); setShowSettings(true); }}
            aria-label="Open settings"
            title="Settings"
            className="hud-text grid h-11 w-11 place-items-center rounded-2xl bg-raised shadow-card transition hover:-translate-y-0.5"
          ><Settings2 size={19} /></button>
          <button onClick={() => setSidebarOpen(true)} aria-label="Browse memories" title="Browse memories" className="hud-text hidden h-11 items-center gap-2 rounded-2xl bg-raised px-4 text-sm font-medium shadow-card transition hover:-translate-y-0.5 sm:flex"><MapIcon size={17} /><span>{pins.length}</span></button>
        </div>
      </header>

      {placeChip && !placingPin && (
        <div role="region" aria-label="Searched place" className="absolute bottom-24 left-1/2 z-10 flex w-[min(440px,calc(100vw-24px))] -translate-x-1/2 items-center gap-3 rounded-2xl bg-raised p-2 pl-4 shadow-card sm:bottom-[104px]">
          <MapPin size={18} className="shrink-0 text-brand-fg" />
          <span className="min-w-0 flex-1 truncate text-sm text-fg">{placeChip.placeName}</span>
          <button type="button" onClick={() => addAtPoint({ lat: placeChip.lat, lng: placeChip.lng }, placeChip.placeName)} className="hud-accent min-h-11 shrink-0 rounded-xl px-4 text-sm font-semibold text-white">Pin a memory here</button>
          <button type="button" aria-label="Dismiss this place" onClick={() => setPlaceChip(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-fg-muted hover:bg-sunken"><X size={18} /></button>
        </div>
      )}

      <button
        type="button"
        onClick={() => setPlacingPin((value) => !value)}
        aria-pressed={placingPin}
        aria-label={placingPin ? "Cancel placing a memory" : "Add a memory"}
        title={placingPin ? "Cancel pin placement" : "Add a memory"}
        className={`hud-accent absolute bottom-7 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold text-white shadow-card transition hover:-translate-y-1 sm:bottom-8 ${placingPin ? "ring-4 ring-white/70" : ""}`}
      >
        {placingPin ? <><MapPin size={18} /> Click map to place a pin</> : <><Plus size={18} /> Add a memory</>}
      </button>

      {cloudEnabled && !signedOut && query.isLoading && (
        <div className="absolute left-1/2 top-24 z-20 -translate-x-1/2 rounded-full bg-raised px-4 py-2 text-sm text-brand-fg shadow-card">Loading your memories…</div>
      )}
      {signedOut && (
        <div className="absolute left-1/2 top-24 z-20 flex -translate-x-1/2 items-center gap-4 rounded-2xl bg-raised px-5 py-3 shadow-card">
          <span className="text-sm text-brand-fg">Sign in to open your personal map.</span>
          <a className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white" href="/sign-in">Sign in</a>
        </div>
      )}
      {!cloudEnabled && <div className="absolute right-4 top-[76px] z-10 hidden rounded-full bg-raised/90 px-3 py-1.5 text-xs text-fg-muted shadow-sm sm:block">Local demo · saved in this browser</div>}

      <AnimatePresence>
        {sidebarOpen && (
          <>
            <motion.button aria-label="Close memory list" className="fixed inset-0 z-30 bg-black/30" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSidebarOpen(false)} />
            <motion.aside initial={{ x: -390 }} animate={{ x: 0 }} exit={{ x: -390 }} transition={{ type: "spring", damping: 28, stiffness: 260 }} className="fixed inset-y-0 left-0 z-40 flex w-[min(370px,92vw)] flex-col bg-surface shadow-card">
              <div className="flex items-center justify-between border-b border-line px-5 py-5">
                <div><p className="text-xs uppercase tracking-[.16em] text-fg-muted">Your memories</p><h2 className="mt-1 font-serif text-2xl">Saved places <span className="font-sans text-sm text-fg-muted">{pins.length}</span></h2></div>
                <button onClick={() => setSidebarOpen(false)} aria-label="Close sidebar" className="grid h-11 w-11 place-items-center rounded-xl text-fg-muted hover:bg-sunken"><X size={20} /></button>
              </div>
              <div className="space-y-4 px-4 pt-4">
                <div className="flex items-center gap-2 rounded-xl border border-line bg-raised px-3 py-2.5"><Search size={16} className="text-fg-muted" /><input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filter memories" aria-label="Filter memories" className="min-w-0 flex-1 bg-transparent text-base outline-none" /><SlidersHorizontal size={15} className="text-fg-faint" /></div>
                <div className="flex items-center justify-between gap-2">
                  <select aria-label="Sort memories" value={sortOrder} onChange={(event) => setSortOrder(event.target.value as SortOrder)} className="min-w-0 flex-1 rounded-xl border border-line bg-raised px-3 py-2.5 text-base text-fg-soft">
                    <option value="date-desc">Newest memories</option>
                    <option value="date-asc">Oldest memories</option>
                    <option value="added">Recently added</option>
                  </select>
                  <select aria-label="Filter by collection" value={activeCollection} onChange={(event) => setActiveCollection(event.target.value)} className="min-w-0 flex-1 rounded-xl border border-line bg-raised px-3 py-2.5 text-base text-fg-soft">
                    <option value="all">All collections</option>{collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.name}</option>)}
                  </select>
                  <button onClick={createCollection} title="Create collection" aria-label="Create collection" className="hud-tint grid h-11 w-11 shrink-0 place-items-center rounded-xl"><FolderPlus size={18} /></button>
                </div>
                {collections.length > 0 && <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  {collections.map((collection) => <button key={collection.id} onClick={() => setHiddenCollections((current) => { const next = new Set(current); if (next.has(collection.id)) next.delete(collection.id); else next.add(collection.id); return next; })} aria-pressed={!hiddenCollections.has(collection.id)} className={`touch-target shrink-0 rounded-full border px-3 py-1.5 text-xs ${hiddenCollections.has(collection.id) ? "border-line text-fg-muted line-through" : "border-line bg-raised text-fg-soft"}`}><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: collection.color }} />{collection.name}</button>)}
                </div>}
              </div>
              <div className="no-scrollbar flex-1 space-y-1 overflow-y-auto px-3 py-3">
                {visiblePins.length === 0 ? (
                  <div className="px-5 py-14 text-center"><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-sunken text-brand-fg"><Compass /></span><p className="mt-4 font-serif text-lg">A little room for a memory</p><p className="mt-1 text-sm text-fg-muted">Click on the map to save a place.</p></div>
                ) : visiblePins.map((pin) => (
                  <button key={pin.id} onClick={() => focusPin(pin)} className={`flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition hover:bg-raised ${selectedPinId === pin.id ? "bg-raised shadow-sm ring-1 ring-line" : ""}`}>
                    <span className="relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl" style={{ background: `${pin.color}24`, color: pin.color }}>
                      {pin.image_url ? <Image className="object-cover" src={pin.image_url} alt="" fill sizes="48px" unoptimized /> : <MapPin size={20} fill="currentColor" />}
                    </span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-fg">{pin.title}</span><span className="mt-1 block truncate text-xs text-fg-muted">{[formatMemoryDate(pin.memory_date, "short"), pin.place_name].filter(Boolean).join(" · ") || "No place name yet"}</span></span>
                    {pin.audio_url && <Music2 size={15} className="shrink-0 text-fg-muted" />}
                    <ChevronRight size={16} className="shrink-0 text-fg-faint" />
                  </button>
                ))}
              </div>
              <div className="space-y-3 border-t border-line p-4">
                {collections.map((collection) => <div key={`share-${collection.id}`} className="flex items-center gap-2 text-xs">
                  <button onClick={() => void toggleCollectionShare(collection)} className="touch-target flex min-w-0 items-center gap-2 text-left text-fg-muted hover:text-brand-fg"><Share2 size={14} />{collection.is_public ? "Copy link" : "Share"} · {collection.name}</button>
                  <span className="ml-auto text-fg-muted">{collection.is_public ? "Public" : "Private"}</span>
                  {collection.is_public && <button onClick={() => void makeCollectionPrivate(collection)} className="touch-target text-danger hover:underline">Make private</button>}
                </div>)}
                {publicLink && <div className="flex items-center gap-2 rounded-xl bg-sunken p-2"><input aria-label="Public collection link" readOnly value={publicLink} className="min-w-0 flex-1 bg-transparent text-xs text-fg-soft" /><button onClick={() => void navigator.clipboard.writeText(publicLink).then(() => showToast("Share link copied")).catch((error: unknown) => { console.error("Clipboard copy failed", error); showToast("Select and copy the link.", true); })} className="touch-target shrink-0 text-xs font-semibold text-brand-fg">Copy</button></div>}
                <div className="flex gap-2">
                  <button onClick={exportData} className="flex flex-1 items-center justify-center gap-2 min-h-11 rounded-xl border border-line bg-raised py-2.5 text-xs font-medium text-fg-soft hover:bg-hover"><ArrowDownToLine size={15} />Export JSON</button>
                  <label className="flex flex-1 cursor-pointer items-center justify-center gap-2 min-h-11 rounded-xl border border-line bg-raised py-2.5 text-xs font-medium text-fg-soft hover:bg-hover"><Plus size={15} />Import JSON<input type="file" accept="application/json,.json" className="sr-only" onChange={(event) => void importData(event)} /></label>
                </div>
                <div className="flex items-center justify-between pt-1 text-xs text-fg-muted">
                  <button className="hud-text touch-target flex items-center gap-1.5" aria-expanded={showSettings} onClick={() => setShowSettings((value) => !value)}><Settings2 size={14} /> Settings <ChevronDown size={13} /></button>
                  {cloudEnabled ? <button onClick={() => void supabase?.auth.signOut().then(() => location.reload())} className="touch-target hover:text-brand-fg">Sign out</button> : <Link href="/sign-in" className="touch-target hover:text-brand-fg">Connect account</Link>}
                </div>
                {showSettings && (
                  <div className="space-y-3 rounded-xl bg-sunken p-3">
                    <fieldset>
                      <legend className="text-xs font-semibold text-fg-soft">Pin shape</legend>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        {([
                          ["teardrop", "Classic"],
                          ["square", "Rounded square"]
                        ] as const satisfies readonly [PinStyle, string][]).map(([style, label]) => (
                          <button key={style} type="button" aria-pressed={pinStyle === style} onClick={() => setPinStyle(style)} className={`flex min-h-11 items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs ${pinStyle === style ? "border-line-strong bg-raised font-semibold text-fg-soft" : "border-transparent bg-raised/60 text-fg-muted"}`}>
                            <span className={`h-5 w-5 shrink-0 border-[3px] border-white bg-brand shadow-sm ${style === "square" ? "rounded-md" : "rounded-full rounded-bl-sm rotate-[-45deg]"}`} />
                            {label}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                    <fieldset>
                      <legend className="text-xs font-semibold text-fg-soft">HUD colors</legend>
                      <div className="mt-2 grid grid-cols-3 gap-2">
                        {(Object.entries(hudPalettes) as [HudStyle, (typeof hudPalettes)[HudStyle]][]).map(([style, colors]) => (
                          <button key={style} type="button" aria-pressed={hudStyle === style} onClick={() => setHudStyle(style)} className={`flex min-h-11 items-center gap-1.5 rounded-lg border px-2 py-2 text-xs ${hudStyle === style ? "border-line-strong bg-raised font-semibold text-fg-soft" : "border-transparent bg-raised/60 text-fg-muted"}`}>
                            <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: colors.accent }} />
                            {colors.label}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                    <label className="flex min-h-11 items-center justify-between rounded-lg bg-raised/70 px-2.5 py-2 text-xs text-fg-soft">Auto-play when focusing a memory<input type="checkbox" checked={autoplay} onChange={(event) => setAutoplay(event.target.checked)} className="accent-brand-fg" /></label>
                  </div>
                )}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {lightbox && selectedPin?.image_url && (
          <motion.div key="lightbox" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .18 }} onClick={() => setLightbox(false)} ref={lightboxRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Photo for ${selectedPin.title}`} className="fixed inset-0 z-50 grid cursor-zoom-out place-items-center bg-black/80 p-4 md:p-10">
            <button type="button" aria-label="Close photo" onClick={() => setLightbox(false)} className="absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-full bg-raised/90 text-fg-soft"><X size={18} /></button>
            <motion.img initial={{ scale: .92 }} animate={{ scale: 1 }} exit={{ scale: .95 }} src={selectedPin.image_url} alt={`Photo for ${selectedPin.title}`} className="max-h-full max-w-full rounded-2xl object-contain shadow-2xl" />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {selectedPin && (
          <motion.aside key={selectedPin.id} aria-labelledby="memory-detail-title" initial={{ opacity: 0, y: 14, x: 12 }} animate={{ opacity: 1, y: 0, x: 0 }} exit={{ opacity: 0, y: 12 }} transition={{ duration: .24 }} className="fixed inset-x-0 bottom-0 z-20 max-h-[55dvh] overflow-y-auto rounded-t-[28px] bg-surface shadow-[0_-16px_52px_rgba(28,36,30,.18)] md:bottom-auto md:left-auto md:right-5 md:top-[84px] md:max-h-[calc(100dvh-104px)] md:w-[370px] md:rounded-[26px] md:shadow-card">
            <div className="relative">
              <div className="absolute right-3 top-3 z-10 flex gap-1.5">
                {isOwnPin && <button aria-label="Edit memory" onClick={() => beginEdit(selectedPin)} className="grid h-11 w-11 place-items-center rounded-full bg-raised/90 text-fg-soft shadow-sm hover:bg-raised"><Pencil size={16} /></button>}
                <button aria-label="Close memory details" onClick={() => setSelectedPinId(null)} className="grid h-11 w-11 place-items-center rounded-full bg-raised/90 text-fg-soft shadow-sm hover:bg-raised"><X size={17} /></button>
              </div>
              <div className="bg-sunken">
                {selectedPin.image_url
                  ? <button type="button" aria-label="Enlarge photo" onClick={() => setLightbox(true)} className="block w-full cursor-zoom-in"><img src={selectedPin.image_url} alt={`Photo for ${selectedPin.title}`} className="block h-auto max-h-[28dvh] w-full object-cover md:max-h-[50dvh]" /></button>
                  : <div className="grid h-48 place-items-center bg-gradient-to-br from-sunken to-sunken-warm text-fg-muted md:h-56"><MapPin size={36} /></div>}
              </div>
            </div>
            <div className="px-5 pb-7 pt-5 md:px-6">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-fg-muted"><span className="h-2 w-2 rounded-full" style={{ background: selectedPin.color }} />{isOwnPin ? collections.find((c) => c.id === selectedPin.collection_id)?.name ?? "A saved moment" : "Public memory"}{isOwnPin && selectedPin.is_public && <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-sunken px-2 py-0.5 tracking-normal text-brand-fg"><Globe size={10} />Public</span>}</div>
              <h2 id="memory-detail-title" ref={detailHeadingRef} tabIndex={-1} className="mt-2 rounded-md font-serif text-[26px] leading-tight text-fg outline-none">{selectedPin.title}</h2>
              {(selectedPin.memory_date || selectedPin.place_name) && <p className="mt-1.5 text-sm text-fg-muted">
                {selectedPin.memory_date && <time dateTime={selectedPin.memory_date}>{formatMemoryDate(selectedPin.memory_date)}</time>}
                {selectedPin.memory_date && selectedPin.place_name && " · "}
                {selectedPin.place_name}
              </p>}
              {selectedPin.description && <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-fg-soft">{selectedPin.description}</p>}
              <div className="mt-3 text-xs text-fg-muted">{selectedPin.lat.toFixed(5)}°, {selectedPin.lng.toFixed(5)}°</div>

              {selectedPin.audio_url && mediaKind(selectedPin.audio_url) !== "none" && (
                <div className="mt-5 overflow-hidden rounded-2xl bg-sunken">
                  {getEmbed(selectedPin.audio_url, autoplay) ? (
                    <iframe title="Attached music" src={getEmbed(selectedPin.audio_url, autoplay)!} allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy" className="h-[152px] w-full border-0" />
                  ) : (
                    <div className="p-4">
                      <div className="flex items-center gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-raised text-brand-fg"><Disc3 size={19} className={isPlaying ? "animate-spin" : ""} /></span>
                        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-fg-soft">A song for this place</p><p className="text-xs text-fg-muted">Soundtrack</p></div>
                        <button aria-label={isPlaying ? "Pause music" : "Play music"} onClick={playPause} className="grid h-11 w-11 place-items-center rounded-full bg-brand text-white hover:bg-brand-hover">{isPlaying ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}</button>
                      </div>
                      <div className="mt-4 flex items-center gap-2 text-xs text-fg-muted"><span>{formatTime(playhead)}</span><input aria-label="Seek music" type="range" min={0} max={Math.max(duration, 1)} value={playhead} onChange={(event) => { const value = Number(event.target.value); setPlayhead(value); playerRef.current?.seek(value); }} className="h-1 flex-1 accent-brand-fg" /><span>{formatTime(duration)}</span></div>
                      <div className="mt-3 flex items-center gap-2">
                        <button aria-label={muted ? "Unmute" : "Mute"} onClick={() => setMuted(!muted)} className="touch-target text-fg-soft">{muted ? <VolumeX size={17} /> : <Volume2 size={17} />}</button>
                        <input aria-label="Volume" type="range" min={0} max={1} step={.01} value={muted ? 0 : volume} onChange={(event) => { setVolume(Number(event.target.value)); setMuted(false); }} className="h-1 w-24 accent-brand-fg" />
                        <span className="ml-auto flex items-center gap-1 text-xs text-fg-muted"><Headphones size={13} />{autoplay ? "Auto-play on focus" : "Tap play to listen"}</span>
                      </div>
                      {needsSound && <button onClick={() => void enableSound()} className="mt-3 w-full rounded-xl bg-brand px-3 py-2 text-xs font-semibold text-white">Enable sound</button>}
                    </div>
                  )}
                </div>
              )}
              {!selectedPin.audio_url && isOwnPin && <div className="mt-5 flex items-center gap-3 rounded-2xl border border-dashed border-line px-4 py-3 text-xs text-fg-muted"><AudioLines size={18} />No song attached yet<button onClick={() => beginEdit(selectedPin)} className="touch-target ml-auto text-brand-fg underline">Add one</button></div>}
              {selectedPin.album && selectedPin.album.length > 0 && <AlbumView key={selectedPin.id} album={selectedPin.album} pinTitle={selectedPin.title} onTrackPlay={() => { playerRef.current?.pause(); setIsPlaying(false); }} />}
              {isOwnPin && (
                <div className="mt-8 border-t border-line pt-4">
                  {confirmDeleteId === selectedPin.id ? (
                    <div role="alertdialog" aria-labelledby="delete-title" aria-describedby="delete-body" className="rounded-2xl bg-sunken p-4">
                      <p id="delete-title" className="text-sm font-semibold text-fg">Delete “{selectedPin.title}”?</p>
                      <p id="delete-body" className="mt-1 text-xs leading-5 text-fg-muted">Its note, photos and songs are removed too. This can&apos;t be undone.</p>
                      <div className="mt-3 flex gap-2">
                        <button type="button" autoFocus onClick={() => setConfirmDeleteId(null)} className="min-h-11 flex-1 rounded-xl border border-line bg-raised px-3 text-sm font-medium text-fg-soft">Keep it</button>
                        <button type="button" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(selectedPin.id)} className="min-h-11 flex-1 rounded-xl bg-danger-solid px-3 text-sm font-semibold text-white disabled:opacity-60">{deleteMutation.isPending ? "Deleting…" : "Delete memory"}</button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setConfirmDeleteId(selectedPin.id)} className="flex min-h-11 items-center gap-2 text-sm text-danger hover:underline"><Trash2 size={15} />Delete this memory</button>
                  )}
                </div>
              )}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editor && (
          <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.form ref={editorRef} onSubmit={submitEditor} role="dialog" aria-modal="true" aria-labelledby="memory-editor-title" tabIndex={-1} initial={{ y: 32, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }} className="flex max-h-[94dvh] w-full max-w-[510px] flex-col overflow-hidden rounded-t-[28px] bg-surface shadow-card sm:rounded-[28px] md:max-w-[880px]">
              <div className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-7 sm:pt-6">
                <div><p className="text-xs font-semibold uppercase tracking-[.16em] text-fg-muted">{editor.id ? "Edit a memory" : "Pin a moment"}</p><h2 id="memory-editor-title" className="mt-1 font-serif text-2xl">{editor.id ? "Update this place" : "What should you remember?"}</h2><p className="mt-1 text-xs text-fg-muted">{editor.draft.lat.toFixed(4)}, {editor.draft.lng.toFixed(4)}</p></div>
                <button type="button" aria-label="Close editor" onClick={requestCloseEditor} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-fg-muted hover:bg-sunken"><X size={20} /></button>
              </div>
              <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-4 sm:px-7 md:grid md:grid-cols-2 md:items-start md:gap-x-8">
              <div className="mt-4">
              <label className="mt-0 block text-xs font-semibold text-fg-soft">Title *
                <input data-autofocus name="title" required maxLength={80} value={editor.draft.title} aria-invalid={Boolean(fieldErrors.title)} aria-describedby={fieldErrors.title ? "title-error" : undefined} onChange={(event) => { setEditor({ ...editor, draft: { ...editor.draft, title: event.target.value } }); clearFieldError("title"); }} placeholder="A moment worth keeping" className={`mt-1.5 w-full rounded-xl border bg-raised px-3.5 py-3 text-base text-fg outline-none focus:border-brand-fg ${fieldErrors.title ? "border-danger" : "border-line"}`} />
              </label>
              {fieldErrors.title && <p id="title-error" className="mt-1.5 text-xs font-medium text-danger">{fieldErrors.title}</p>}
              <div className="mt-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-3">
                <label className="block text-xs font-semibold text-fg-soft">When
                  <input name="memory_date" type="date" max={todayIso()} value={editor.draft.memory_date ?? ""} aria-invalid={Boolean(fieldErrors.memory_date)} aria-describedby={fieldErrors.memory_date ? "date-error" : undefined} onChange={(event) => { setEditor({ ...editor, draft: { ...editor.draft, memory_date: event.target.value || null } }); clearFieldError("memory_date"); }} className={`mt-1.5 w-full rounded-xl border bg-raised px-3 py-3 text-base text-fg outline-none focus:border-brand-fg ${fieldErrors.memory_date ? "border-danger" : "border-line"}`} />
                </label>
                <label className="block text-xs font-semibold text-fg-soft">Where
                  <input maxLength={160} value={editor.draft.place_name ?? ""} onChange={(event) => setEditor({ ...editor, draft: { ...editor.draft, place_name: event.target.value || null } })} placeholder={placeLookup ? "Finding this spot…" : "Neighborhood, city"} className="mt-1.5 w-full rounded-xl border border-line bg-raised px-3.5 py-3 text-base text-fg outline-none focus:border-brand-fg" />
                </label>
              </div>
              {fieldErrors.memory_date && <p id="date-error" className="mt-1.5 text-xs font-medium text-danger">{fieldErrors.memory_date}</p>}
              <label className="mt-3 block text-xs font-semibold text-fg-soft">A little note
                <textarea rows={3} maxLength={500} value={editor.draft.description} onChange={(event) => setEditor({ ...editor, draft: { ...editor.draft, description: event.target.value } })} placeholder="What happened here?" className="mt-1.5 w-full resize-none rounded-xl border border-line bg-raised px-3.5 py-3 text-base text-fg outline-none focus:border-brand-fg" />
              </label>
              <button type="button" aria-expanded={showMoreDetails} aria-controls="editor-more-details" onClick={() => setShowMoreDetails((value) => !value)} className="mt-3 flex min-h-11 w-full items-center gap-2 rounded-xl px-1 text-left text-sm font-semibold text-fg-soft hover:text-fg">
                <ChevronDown size={16} className={`shrink-0 transition-transform ${showMoreDetails ? "rotate-180" : ""}`} />
                More details
                {!showMoreDetails && <span className="ml-1 min-w-0 truncate text-xs font-normal text-fg-muted">
                  <span className="mr-1 inline-block h-2.5 w-2.5 rounded-full align-[-1px]" style={{ background: editor.draft.color }} />
                  {collections.find((collection) => collection.id === editor.draft.collection_id)?.name ?? "No collection"}{cloudEnabled && editor.draft.is_public ? " · Public" : ""}
                </span>}
              </button>
              {showMoreDetails && <div id="editor-more-details" className="pb-1">
              <fieldset className="mt-2">
                <legend className="text-xs font-semibold text-fg-soft">Pin color</legend>
                <div className="mt-1 flex flex-wrap items-center">
                  {palette.map(({ name, value }) => {
                    const chosen = editor.draft.color.toLowerCase() === value;
                    return (
                      <button key={value} type="button" aria-label={name} aria-pressed={chosen} title={name} onClick={() => setEditor({ ...editor, draft: { ...editor.draft, color: value } })} className="grid h-11 w-11 place-items-center rounded-full">
                        <span className="grid h-8 w-8 place-items-center rounded-full border-2" style={{ borderColor: chosen ? value : "transparent" }}>
                          <span className="grid h-6 w-6 place-items-center rounded-full" style={{ background: value }}>{chosen && <Check size={13} className="text-white" />}</span>
                        </span>
                      </button>
                    );
                  })}
                  <label className="ml-auto grid h-11 w-11 cursor-pointer place-items-center" title="Custom color">
                    <span className="sr-only">Custom pin color</span>
                    <input type="color" value={editor.draft.color} onChange={(event) => setEditor({ ...editor, draft: { ...editor.draft, color: event.target.value } })} className="h-8 w-9 cursor-pointer rounded-md border-0 bg-transparent p-0" />
                  </label>
                </div>
              </fieldset>
              <label className="mt-3 block text-xs font-semibold text-fg-soft">Collection
                <select value={editor.draft.collection_id ?? ""} onChange={(event) => setEditor({ ...editor, draft: { ...editor.draft, collection_id: event.target.value || null } })} className="mt-1.5 w-full rounded-xl border border-line bg-raised px-3.5 py-3 text-base outline-none">
                  <option value="">No collection</option>{collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.name}</option>)}
                </select>
              </label>
              {cloudEnabled && (
                <label className="mt-3 flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-raised px-3.5 py-3">
                  <Globe size={17} className="shrink-0 text-brand-fg" />
                  <span className="min-w-0 flex-1 text-xs font-semibold text-fg-soft">Public pin<span className="mt-0.5 block text-xs font-normal text-fg-muted">{editor.draft.is_public ? "Anyone signed in can see this pin, its photos and songs." : "Only you can see this pin."}</span></span>
                  <input type="checkbox" role="switch" checked={editor.draft.is_public} onChange={(event) => setEditor({ ...editor, draft: { ...editor.draft, is_public: event.target.checked } })} className="h-5 w-9 shrink-0 cursor-pointer accent-brand-fg" />
                </label>
              )}
              </div>}
              </div>

              <div className="mt-5 md:mt-4">
              <section aria-labelledby="photos-heading">
                <div className="flex items-baseline justify-between">
                  <h3 id="photos-heading" className="text-xs font-semibold text-fg-soft">Photos</h3>
                  <span className="text-xs text-fg-muted">The first one is the cover</span>
                </div>
                <div className="no-scrollbar mt-1.5 flex gap-2 overflow-x-auto pb-1">
                  <button type="button" disabled={uploading === "photos"} onClick={() => photoFilesRef.current?.click()} className="flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line-strong bg-raised text-xs text-fg-muted enabled:hover:bg-hover disabled:opacity-60">{uploading === "photos" ? "Adding…" : <><ImagePlus size={20} />Add photos</>}</button>
                  {(editor.draft.image_path || editor.draft.image_external_url) && (
                    <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-sunken ring-2 ring-brand-fg">
                      {(imagePreview ?? editor.draft.image_external_url) && <Image src={(imagePreview ?? editor.draft.image_external_url)!} alt="Cover photo" fill sizes="96px" unoptimized className="object-cover" />}
                      <span className="absolute bottom-1 left-1 rounded-md bg-raised/95 px-1.5 py-0.5 text-xs font-semibold text-fg">Cover</span>
                      <button type="button" aria-label="Remove cover photo" onClick={removeCover} className="touch-target absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-raised/95 text-danger"><X size={12} /></button>
                    </div>
                  )}
                  {(editor.draft.album ?? []).filter((item) => item.kind === "image").map((item) => (
                    <div key={item.id} className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-sunken">
                      {item.url && <img src={item.url} alt={item.title || "Photo"} className="h-full w-full object-cover" />}
                      <button type="button" aria-label="Remove photo" onClick={() => updateAlbumItem(item.id, null)} className="touch-target absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-raised/95 text-danger"><X size={12} /></button>
                      <button type="button" onClick={() => makeCover(item)} className="touch-target absolute bottom-1 left-1 flex items-center gap-1 rounded-md bg-raised/95 px-1.5 py-0.5 text-xs font-medium text-fg-soft"><Star size={11} />Make cover</button>
                    </div>
                  ))}
                </div>
                <input ref={photoFilesRef} type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => handleMediaFiles("photos", event)} />
                <div className="mt-2 flex gap-2">
                  <input aria-label="Photo link" type="url" value={photoLink} aria-invalid={Boolean(photoLinkError)} aria-describedby={photoLinkError ? "photo-link-error" : undefined} onChange={(event) => { setPhotoLink(event.target.value); setPhotoLinkError(""); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addPhotoLink(); } }} placeholder="Or paste a photo link" className={`min-w-0 flex-1 rounded-xl border bg-raised px-3 py-2.5 text-base outline-none focus:border-brand-fg ${photoLinkError ? "border-danger" : "border-line"}`} />
                  <button type="button" onClick={addPhotoLink} disabled={!photoLink.trim()} className="min-h-11 shrink-0 rounded-xl border border-line bg-raised px-4 text-sm font-medium text-fg-soft enabled:hover:bg-hover disabled:opacity-50">Add</button>
                </div>
                {photoLinkError && <p id="photo-link-error" className="mt-1.5 text-xs font-medium text-danger">{photoLinkError}</p>}
              </section>

              <section aria-labelledby="songs-heading" className="mt-5">
                <div className="flex items-baseline justify-between">
                  <h3 id="songs-heading" className="text-xs font-semibold text-fg-soft">Songs</h3>
                  <span className="text-xs text-fg-muted">The first one plays when it opens</span>
                </div>
                {(editor.draft.audio_url || editor.draft.audio_path || (editor.draft.album ?? []).some((item) => item.kind === "audio")) ? (
                  <ul className="mt-1.5 space-y-1.5">
                    {(editor.draft.audio_url || editor.draft.audio_path) && (
                      <li className="flex min-h-11 items-center gap-2 rounded-xl bg-sunken px-3 py-1.5">
                        <Music2 size={15} className="shrink-0 text-brand-fg" />
                        <span className="min-w-0 flex-1 truncate text-sm text-fg">{editor.draft.audio_path ? "Uploaded song" : songLabel(editor.draft.audio_url)}</span>
                        <span className="shrink-0 rounded-md bg-raised px-1.5 py-0.5 text-xs font-medium text-fg-muted">Plays first</span>
                        <button type="button" aria-label="Remove first song" onClick={removeFirstSong} className="touch-target shrink-0 text-danger"><X size={15} /></button>
                      </li>
                    )}
                    {(editor.draft.album ?? []).filter((item) => item.kind === "audio").map((item) => (
                      <li key={item.id} className="flex min-h-11 items-center gap-2 rounded-xl bg-sunken px-3 py-1.5">
                        <Music2 size={15} className="shrink-0 text-fg-muted" />
                        <input aria-label="Song title" maxLength={80} value={item.title} placeholder={item.path ? "Uploaded song" : songLabel(item.url)} onChange={(event) => updateAlbumItem(item.id, { title: event.target.value })} className="min-w-0 flex-1 bg-transparent text-base outline-none" />
                        <button type="button" aria-label="Remove song" onClick={() => updateAlbumItem(item.id, null)} className="touch-target shrink-0 text-danger"><X size={15} /></button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-1.5 rounded-xl border border-dashed border-line px-3 py-3 text-sm text-fg-muted">A song can bring a place right back. Add one below.</p>}
                <div className="mt-2 flex gap-2">
                  <input aria-label="Song link" type="url" value={songLink} aria-invalid={Boolean(songLinkError)} aria-describedby={songLinkError ? "song-link-error" : cloudEnabled ? undefined : "demo-song-hint"} onChange={(event) => { setSongLink(event.target.value); setSongLinkError(""); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addSongLink(); } }} placeholder="Paste an audio, YouTube or Spotify link" className={`min-w-0 flex-1 rounded-xl border bg-raised px-3 py-2.5 text-base outline-none focus:border-brand-fg ${songLinkError ? "border-danger" : "border-line"}`} />
                  <button type="button" onClick={addSongLink} disabled={!songLink.trim()} className="min-h-11 shrink-0 rounded-xl border border-line bg-raised px-4 text-sm font-medium text-fg-soft enabled:hover:bg-hover disabled:opacity-50">Add</button>
                </div>
                {songLinkError && <p id="song-link-error" className="mt-1.5 text-xs font-medium text-danger">{songLinkError}</p>}
                {cloudEnabled ? (
                  <>
                    <button type="button" disabled={uploading === "song"} onClick={() => songFileRef.current?.click()} className="mt-2 flex min-h-11 items-center gap-2 rounded-xl px-1 text-sm font-medium text-brand-fg enabled:hover:underline disabled:opacity-60"><Music2 size={15} />{uploading === "song" ? "Uploading…" : "Or upload a song file"}</button>
                    <input ref={songFileRef} type="file" accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/ogg,audio/mp4,audio/aac,audio/flac" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => handleMediaFiles("song", event)} />
                  </>
                ) : (
                  <p className="mt-2 flex items-start gap-1.5 text-xs leading-5 text-fg-muted"><CircleHelp size={14} className="mt-0.5 shrink-0" /><span id="demo-song-hint">In the demo, photos are saved in this browser. Uploading song files needs an account, so paste a song link instead.</span></p>
                )}
              </section>
              </div>
              </div>
              <div className="border-t border-line px-5 py-3.5 sm:px-7">
                {fieldErrors.form && !confirmDiscard && <p role="alert" className="mb-3 text-sm font-medium text-danger">{fieldErrors.form}</p>}
                {confirmDiscard ? (
                  <div role="alertdialog" aria-labelledby="discard-title" aria-describedby="discard-body" className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p id="discard-title" className="text-sm font-semibold text-fg">{editor.id ? "Discard your changes?" : "Discard this memory?"}</p>
                      <p id="discard-body" className="text-xs text-fg-muted">{editor.id ? "The memory stays as it was before you started editing." : "What you've written here won't be saved."}</p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" autoFocus onClick={() => setConfirmDiscard(false)} className="min-h-11 flex-1 rounded-xl border border-line bg-raised px-4 text-sm font-medium text-fg-soft sm:flex-none">Keep editing</button>
                      <button type="button" onClick={closeEditor} className="min-h-11 flex-1 rounded-xl bg-danger-solid px-4 text-sm font-semibold text-white sm:flex-none">Discard</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button type="button" onClick={requestCloseEditor} className="flex-1 rounded-xl border border-line bg-raised py-3 text-sm font-medium text-fg-soft">Cancel</button>
                    <button disabled={saveMutation.isPending || uploading !== null} className="flex flex-[1.4] items-center justify-center gap-2 rounded-xl bg-brand py-3 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:opacity-60">{saveMutation.isPending ? "Saving…" : <><Check size={16} />{editor.id ? "Save changes" : "Save memory"}</>}</button>
                  </div>
                )}
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {needsSound && selectedPin && !selectedPin.audio_url?.includes("youtube") && !selectedPin.audio_url?.includes("spotify") && !editor && (
        <button onClick={() => void enableSound()} className="fixed bottom-24 left-1/2 z-40 -translate-x-1/2 rounded-full bg-inverse px-5 py-3 text-sm font-semibold text-inverse-fg shadow-card md:bottom-10">Tap to enable music</button>
      )}
      {toast && (
        <div role={toast.error ? "alert" : "status"} className={`fixed bottom-20 left-1/2 z-[60] flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3 rounded-xl px-4 py-2 text-sm shadow-card md:bottom-6 ${toast.error ? "bg-danger-solid text-white" : "bg-inverse text-inverse-fg"}`}>
          <span className="py-1">{toast.message}</span>
          {toast.action && <button type="button" onClick={toast.action.run} className="-mr-2 min-h-11 shrink-0 rounded-lg px-3 font-semibold underline underline-offset-2">{toast.action.label}</button>}
        </div>
      )}
      {publicLink && <div className="sr-only" aria-live="polite">Public collection link: {publicLink}</div>}
    </main>
  );
}
