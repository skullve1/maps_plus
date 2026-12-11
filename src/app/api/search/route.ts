import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { geocodeQuerySchema, reverseGeocodeQuerySchema } from "@/lib/validation";

export const revalidate = 60;
const recentRequests = new Map<string, { count: number; startedAt: number }>();

/**
 * Signed-in users are limited per account. Otherwise (demo mode, or no session)
 * fall back to the client IP: `x-real-ip`, else the right-most `x-forwarded-for`
 * hop, which the nearest proxy appends and the client cannot forge. The
 * left-most hop is client-supplied and trivially spoofed.
 */
async function rateLimitKey(request: Request) {
  const supabase = await createClient();
  if (supabase) {
    const {
      data: { user }
    } = await supabase.auth.getUser();
    if (user) return `user:${user.id}`;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return `ip:${realIp}`;
  const hops = request.headers.get("x-forwarded-for")?.split(",").map((hop) => hop.trim()).filter(Boolean);
  return `ip:${hops?.at(-1) ?? "unknown"}`;
}

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, string | undefined>;
};

function featureLabel(properties: Record<string, string | undefined>) {
  return [
    properties.name,
    properties.street,
    properties.city ?? properties.town ?? properties.village,
    properties.state,
    properties.country
  ]
    .filter(Boolean)
    .filter((value, index, values) => values.indexOf(value) === index)
    .join(", ");
}

/** Returns a 429 response when this caller has made too many geocoder requests this minute. */
async function rateLimited(request: Request) {
  const limitKey = await rateLimitKey(request);
  const now = Date.now();
  const windowState = recentRequests.get(limitKey);
  if (windowState && now - windowState.startedAt < 60_000 && windowState.count >= 40) {
    return true;
  }
  recentRequests.set(
    limitKey,
    windowState && now - windowState.startedAt < 60_000
      ? { ...windowState, count: windowState.count + 1 }
      : { count: 1, startedAt: now }
  );
  if (recentRequests.size > 5000) {
    for (const [key, state] of recentRequests) {
      if (now - state.startedAt > 60_000) recentRequests.delete(key);
    }
  }
  return false;
}

/** `?lat=&lng=` names the place at a point (used to prefill a new memory); `?q=` searches places. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  if (params.has("lat") || params.has("lng")) return reverse(request, params);

  const parsed = geocodeQuerySchema.safeParse({ q: params.get("q") });
  if (!parsed.success) return NextResponse.json({ results: [] });
  if (await rateLimited(request)) {
    return NextResponse.json({ error: "Search limit reached. Try again shortly." }, { status: 429 });
  }

  try {
    const url = new URL("https://photon.komoot.io/api/");
    url.searchParams.set("q", parsed.data.q);
    url.searchParams.set("limit", "6");
    const response = await fetch(url, {
      headers: { "User-Agent": "MapOfMemories/1.0" },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(6000)
    });
    if (!response.ok) {
      console.error("Geocoder returned a non-success response", response.status);
      return NextResponse.json({ error: "Place search is temporarily unavailable." }, { status: 502 });
    }
    const body = (await response.json()) as { features?: PhotonFeature[] };
    const results = (body.features ?? []).flatMap((feature) => {
      const coordinates = feature.geometry?.coordinates;
      if (!coordinates || coordinates.length < 2) return [];
      const label = featureLabel(feature.properties ?? {});
      return label
        ? [{ label, lat: coordinates[1], lng: coordinates[0], placeName: label }]
        : [];
    });
    const unique = results.filter((result, index) => results.findIndex((other) => other.label === result.label) === index);
    return NextResponse.json({ results: unique });
  } catch (error) {
    console.error("Place search failed", error);
    return NextResponse.json({ error: "Place search is temporarily unavailable." }, { status: 502 });
  }
}

async function reverse(request: Request, params: URLSearchParams) {
  const parsed = reverseGeocodeQuerySchema.safeParse({ lat: params.get("lat") ?? undefined, lng: params.get("lng") ?? undefined });
  if (!parsed.success || !params.get("lat") || !params.get("lng")) {
    return NextResponse.json({ error: "Choose a point on the map." }, { status: 400 });
  }
  if (await rateLimited(request)) {
    return NextResponse.json({ error: "Search limit reached. Try again shortly." }, { status: 429 });
  }
  try {
    const url = new URL("https://photon.komoot.io/reverse");
    url.searchParams.set("lat", String(parsed.data.lat));
    url.searchParams.set("lon", String(parsed.data.lng));
    url.searchParams.set("limit", "1");
    const response = await fetch(url, {
      headers: { "User-Agent": "MapOfMemories/1.0" },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(6000)
    });
    if (!response.ok) {
      console.error("Reverse geocoder returned a non-success response", response.status);
      return NextResponse.json({ error: "Place names are temporarily unavailable." }, { status: 502 });
    }
    const body = (await response.json()) as { features?: PhotonFeature[] };
    const properties = body.features?.[0]?.properties;
    if (!properties) return NextResponse.json({ place: null });
    const label = featureLabel(properties);
    // A short, human title: the place's own name, else its street, else its town.
    const name = properties.name ?? properties.street ?? properties.city ?? properties.town ?? properties.village ?? null;
    return NextResponse.json({ place: label ? { name: name ?? label.split(",")[0], placeName: label } : null });
  } catch (error) {
    console.error("Reverse geocoding failed", error);
    return NextResponse.json({ error: "Place names are temporarily unavailable." }, { status: 502 });
  }
}
