"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, MapPin } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { AlbumView } from "@/components/album-view";
import { MemoryMap } from "@/components/memory-map";
import type { Collection, MemoryPin } from "@/types/database";

type SharedData = { collection: Pick<Collection, "id" | "name" | "color">; pins: MemoryPin[] };

export function SharedMap({ token }: { token: string }) {
  const [selected, setSelected] = useState<MemoryPin | null>(null);
  const query = useQuery({
    queryKey: ["shared-map", token],
    queryFn: async () => {
      const response = await fetch(`/api/share/${encodeURIComponent(token)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not load this map.");
      return data as SharedData;
    }
  });
  return (
    <main className="relative h-[100dvh] min-h-[480px] overflow-hidden bg-canvas">
      {query.data && (
        <MemoryMap
          pins={query.data.pins}
          themePreference="system"
          pinStyle="teardrop"
          selectedPinId={selected?.id ?? null}
          placingPin={false}
          canMovePins={false}
          onFocus={setSelected}
          onMapPlace={() => {}}
          onMovePin={() => {}}
          searchPoint={null}
        />
      )}
      <header className="absolute left-4 top-4 z-20 rounded-2xl bg-raised/95 p-4 shadow-card sm:left-6 sm:top-6">
        <Link href="/" className="touch-target mb-3 flex items-center gap-1.5 text-xs text-brand-fg"><ArrowLeft size={14} />Map of Memories</Link>
        <p className="text-xs uppercase tracking-[.16em] text-fg-muted">A collection, shared with you</p>
        <h1 className="mt-1 font-serif text-xl text-fg">{query.data?.collection.name ?? "Shared map"}</h1>
        <p className="mt-1 text-xs text-fg-muted">{query.data ? `${query.data.pins.length} saved places` : query.isLoading ? "Loading memories…" : ""}</p>
      </header>
      {selected && (
        <aside className="absolute inset-x-0 bottom-0 z-20 max-h-[65vh] overflow-y-auto rounded-t-[26px] bg-surface shadow-card md:inset-y-6 md:left-auto md:right-6 md:w-[350px] md:rounded-[24px]">
          {selected.image_url
            ? <div className="relative h-44"><Image src={selected.image_url} alt={`Photo for ${selected.title}`} fill sizes="350px" unoptimized className="object-cover" /></div>
            : <div className="grid h-32 place-items-center bg-sunken text-brand-fg"><MapPin /></div>}
          <div className="p-5"><button className="touch-target float-right text-fg-muted" onClick={() => setSelected(null)} aria-label="Close memory">×</button><h2 className="font-serif text-2xl">{selected.title}</h2>{selected.place_name && <p className="mt-1 text-xs text-fg-muted">{selected.place_name}</p>}<p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-fg-soft">{selected.description}</p>{selected.audio_url && <audio controls src={selected.audio_url} className="mt-4 w-full" />}{selected.album && selected.album.length > 0 && <AlbumView key={selected.id} album={selected.album} pinTitle={selected.title} />}</div>
        </aside>
      )}
      {query.error && <div role="alert" className="absolute left-1/2 top-1/2 z-30 -translate-x-1/2 rounded-2xl bg-raised p-6 text-center text-sm text-danger shadow-card">{query.error.message}</div>}
    </main>
  );
}
