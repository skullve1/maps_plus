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

## Styling and theme

- **Colors**: use only the semantic tokens in `src/app/globals.css`, such as `bg-surface`, `bg-raised`, `bg-sunken`, `text-fg`, `text-fg-muted`, `border-line`, `bg-brand`, `text-brand-fg` and `text-danger`. Never use raw hex classes like `text-[#53664e]`. Each token is `light-dark(light, dark)`.
- **Theme switching**: the workspace sets `<html data-theme="light|dark">` from the theme toggle. Other pages follow the OS setting.
- **Pin colors**: the pin palette and the Sage, Ocean and Berry HUD palettes live in `map-workspace.tsx`. They are data, so they stay as hex values.

## Design roadmap and Impeccable

- **The plan**: the design plan and every open finding (F1–F42) are in `docs/design-roadmap.md`. Work through the passes in order. Tick each box as it lands, and add the new critique score to the score history.
- **Installing Impeccable**: the design skill is installed per machine, not committed. Install it with `npx impeccable install --providers=claude --project --no-hooks -y`, which writes to `.claude/skills/impeccable` and `.claude/agents/impeccable-*`. Both paths are gitignored. Reload Claude Code afterwards so `/impeccable` appears.
- **Critiques**: run critiques in demo mode, because the cloud app needs a sign-in. Start the `demo` launch config (port 3001, Supabase env blanked). Only one `next dev` can run per folder, so stop the `dev` server first.
- **Snapshots**: Impeccable keeps its snapshots in `.impeccable/critique/`, which is gitignored local state. Copy anything worth keeping into the roadmap.

## Dev servers

`.claude/launch.json` defines two configs:
- `dev`: `npm run dev` on port 3000, cloud mode.
- `demo`: port 3001, demo mode.

## Environment

See `.env.example` and the README table. `NEXT_PUBLIC_*` values are inlined at build time (the Dockerfile takes them as build args).

**Never commit secrets.** `.env*` files are gitignored, except `.env.example`, which holds placeholders only. Also keep these out of the repo:
- the service-role key
- Supabase access tokens
- `.claude/settings.local.json`
- anything under `~/.impeccable`

Before committing, scan staged files for keys and tokens.
