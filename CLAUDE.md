# CLAUDE.md

Guidance for Claude Code when working in this repository.

## What this is

**Map of Memories**: a full-screen map where signed-in users pin places with photos, albums and music, group them in collections, and share collections read-only via revocable token links. Next.js 16 App Router + React 19, MapLibre (via `react-map-gl`), Supabase (Auth, Postgres/PostGIS, Storage), TanStack Query, Zustand, Howler, Tailwind v4, Zod 4.

## Commands

```
npm install        # postinstall copies maplibre-gl-worker.mjs into public/
npm run dev        # http://localhost:3000
npm run typecheck  # tsc --noEmit
npm run lint       # eslint (flat config, typescript-eslint)
npm run format     # prettier --write .
npm run build
```

There is no test suite. Before calling work done, run `npm run typecheck` and `npm run lint`. Both must have 0 errors. Lint has known `react-hooks` warnings (set-state-in-effect and similar) in existing components: don't add new ones. When you refactor `map-workspace.tsx`, fix them and tighten those rules to `"error"` in `eslint.config.mjs`.

Deleting or editing a pin also deletes storage files the user no longer references (`removeUnreferencedMedia` in `src/lib/api.ts`). Keep that in mind when you add new media fields.

## Two runtime modes

- **Cloud mode**: `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are set. `/` redirects signed-out users to `/sign-in`, and data goes through `/api/*`.
- **Demo mode**: those vars are unset. `createClient()` (server and browser) returns `null`, the workspace uses `src/lib/demo.ts` seed pins, and state lives in `localStorage` (`map-of-memories-demo-v1`).

Every new feature must handle both modes. Always null-check `createClient()`. In client code, `cloudEnabled` in `map-workspace.tsx` is the switch.

## Layout

- `src/app/page.tsx`: auth gate, then renders `<MapWorkspace />`.
- `src/app/api/*`: route handlers. `pins`, `pins/[id]`, `collections`, `collections/[id]` (visibility and share token), `upload` (multipart to Storage), `search` (Photon geocoder proxy), `share/[token]` (public read).
- `src/app/share/[token]`: read-only shared map (`components/shared-map.tsx`).
- `src/proxy.ts`: Next 16 "proxy" (the old middleware). It refreshes the Supabase session cookie.
- `src/components/map-workspace.tsx`: about 1,200 lines. Holds almost all of the client UI and logic (queries, mutations, uploads, search, sidebar, editor sheet, audio). `memory-map.tsx` renders the map and markers. `album-view.tsx` renders albums.
- `src/lib/api.ts`: server helpers. `requireUser()`, `albumProblem()`, `storableAlbum()`, `signedPinMedia()`.
- `src/lib/validation.ts`: Zod schemas shared by client and server (`pinInputSchema`, `collectionInputSchema`, `geocodeQuerySchema`).
- `src/types/database.ts`: hand-written DB types. Keep them in sync with the migrations by hand.
- `src/store/ui.ts`: Zustand UI and player prefs, persisted to localStorage.
- `supabase/migrations/`: the schema, RLS and storage policies. They are the source of truth for security.

## Conventions and invariants

- **Route handler shape**: `const auth = await requireUser(); if ("error" in auth) return auth.error;`, then `schema.safeParse(await request.json().catch(() => null))`. Return `{ error: "<user-facing sentence>" }` with the right status. Log details with `console.error` and never leak raw Supabase errors to the client.
- **Media ownership**: storage paths are `{userId}/{uuid}.{ext}` in the private buckets `memory-images` and `memory-audio`. Any `image_path`, `audio_path` or album `path` from a client must start with `${user.id}/` (see the pins routes and `albumProblem`).
- **Never store signed URLs**: they are generated per read (1 hour) by `signedPinMedia`. Persist only `*_path`. `storableAlbum()` strips `url` from uploaded album items.
- **RLS is the real access control.** The handlers add `.eq("user_id", …)` as defense in depth. When you change visibility rules, add a new timestamped migration (`YYYYMMDDHHMMSS_name.sql`) and update both the `pins` and `storage.objects` policies. Never edit applied migrations.
- **Public visibility has two levels**: a pin's `is_public` and a collection's `is_public` + `share_token`. A shared-link reader sees a pin only when both are public.
- Public pins of other users go out without `user_id` and are marked `is_own: false`. Don't expose owner identity.
- The rate limiters in `search` and `upload` are per-process, in-memory `Map`s. They are a baseline only.
- The service-role key is server-only and currently unused. Never import it into client code or any `NEXT_PUBLIC_*` var.
- Use the path alias `@/*` → `src/*`. Prettier config is in `.prettierrc.json`.
- When you change the DB schema, also update `src/types/database.ts`, `src/lib/validation.ts`, the demo data in `src/lib/demo.ts` (if the shape changed) and the JSON export in `src/lib/export.ts`.

## Environment

See `.env.example` and the README table. `NEXT_PUBLIC_*` values are inlined at build time (the Dockerfile takes them as build args).
