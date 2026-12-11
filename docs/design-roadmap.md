# Design roadmap

Source: the first Impeccable critique of the main map workspace (`src/components/map-workspace.tsx`). It was run on 2026-12-10 in local demo mode, on desktop and mobile, in light and dark, and combined a design review with Impeccable's automated detector.

**Baseline score: 18/40 (Poor).** That is 0 blocking (P0), 8 major (P1), 23 minor (P2) and 11 polish (P3) findings, 42 in total.

**Decisions made after the critique:**
- **Order:** fix the broken basics first.
- **Tone:** warmer and keepsake-like, leaning into a personal scrapbook feel.
- **Scope:** all findings, worked through in the passes below.

Re-run `/impeccable critique src/components/map-workspace.tsx` after each pass and record the new score here.

## Plan (run in order)

- [x] **1. `/impeccable audit`: broken basics.** F1, F24, F25, F41, F42, F6, F35, F27, F38
  - Move the global `font: inherit` reset into `@layer base`.
  - Darken the muted and faint text tokens.
  - Set a minimum text size of 12px, and 16px for inputs.
  - Color the dark-mode MapLibre attribution links.
  - Make the editor a proper dialog with focus trap and restore, and move focus to the details panel when a pin opens.
  - Give the color swatches names, make touch targets at least 44px, and add an `h1`.
  - *Landed 2026-12-11.* New tokens: `fg-muted` is 4.6:1 or better on every surface in both themes, and `brand-fg` was darkened in light mode for the same reason. `fg-faint` is now for decoration only. Small controls use the `.touch-target` class in `globals.css` to grow their hit area. Dialogs use `src/hooks/use-focus-trap.ts` (mark the first field with `data-autofocus`, not `autoFocus`).
- [x] **2. `/impeccable harden`: protect people's work.** F4, F8, F9, F32, F31, F11, F23
  - Add a check before discarding a draft, or autosave it.
  - Add undo after dragging a pin.
  - Use a named delete confirmation or a soft delete.
  - Clear the toast timers.
  - Show errors inline, and give the search error an actionable message.
  - Disable the upload buttons in demo mode.
  - Set the theme before first paint with an inline head script.
  - *Landed 2026-12-11.* Closing a changed draft (X, Cancel or Escape) asks first; an untouched draft closes right away. Dragging a pin shows a toast with Undo. Delete moved to the bottom of the details panel, with a confirmation that names the memory. Toasts clear their previous timer and can carry one action. Editor errors show next to the field (or above Save for server errors), and the search error has a Try again button. In demo mode the song upload buttons are disabled with a hint to paste a link. Also fixed two older bugs: a malformed link made `pinInputSchema.safeParse` throw instead of returning an error (`src/lib/validation.ts`), and moving a demo pin dropped its photo.
- [x] **3. `/impeccable shape`: make it feel like memories.** F5, F10, F14, F15, F16, F2, F3, F21, F33
  - Add a memory date, shown in the card and the list and sortable.
  - Give the demo pins a song and an album.
  - Reverse-geocode a map click to prefill the place.
  - Replace the media inputs with one Photos strip and one Songs list.
  - Use progressive disclosure in the editor.
  - Make "search to pin" optional, and show "Your memories" in search.
  - Turn public pins off by default.
  - Make autoplay opt-in.
  - *Landed 2026-12-11.* New optional `memory_date` column (migration `20261211120000_pin_memory_date.sql`, **not yet applied to the cloud database**), shown in the card, the list and search, with a Newest / Oldest / Recently added sort. Demo pins have public-domain songs (Satie, Debussy, from Wikimedia Commons) and albums, and older saved demo data is upgraded in place. A map click names the spot through `/api/search?lat=&lng=` (Photon reverse). The editor has When and Where side by side, one Photos strip (first is the cover, "Make cover" swaps without losing the old one) and one Songs list (first plays when it opens); color, collection and public sit behind "More details". Search results fly to the place and offer "Pin a memory here"; "Your memories" matches show above places. Strangers' public pins are now off by default (UI store version 1 turns them off once for existing users), and the globe button hides when there are none. F33 was reversed by decision: songs keep playing on focus by default, and Settings still has the switch to turn that off.
  - Known gap: the first song has no title field, so it shows its file name. The shared-map page doesn't show the date yet.
- [ ] **4. `/impeccable typeset`: keepsake typography.** F37, F13
  - Load a deliberate serif and sans pair via `next/font`.
  - Remove the coordinates clutter.
- [ ] **5. `/impeccable layout`: fix the chrome.** F7, F17, F18, F20, F26, F28, F29, F30, F36
  - Stop the HUD from overlapping the search when the sidebar is open.
  - Use one collection filter.
  - Remove the dead filter icon.
  - Label the HUD.
  - Show the memory count on mobile.
  - Give the bottom sheet a handle and swipe gesture.
  - Use pixel-distance clustering.
  - Offset the map controls next to the panel.
  - Move settings into a popover.
- [ ] **6. `/impeccable clarify`: plain-language copy.** F12, F19, F40, F39, F34, F22
  - Rename "Download a backup" and "Button color", and stop showing "Supabase" to users.
  - Write separate empty and no-results states.
  - Add a touch-aware placement hint.
  - Clarify the sharing row.
  - Use an inline "new collection" field.
  - Offer a Light / Dark / Auto theme, with the sign-in page following it.
- [ ] **7. `/impeccable onboard`: first-run guidance.** Builds on F10, F19 and F40.
- [ ] **8. `/impeccable polish`: final pass.**

## All findings

| ID | P | Where | What | Fix |
|---|---|---|---|---|
| F1 | P1 | `globals.css` global reset | An unlayered `font: inherit` on button, input, textarea and select overrides the Tailwind type utilities | Move it into `@layer base`, or delete it |
| F2 | P1 | Search results | Picking a result always opens the new-memory editor | Fly to the place and offer a "Pin a memory here" chip |
| F3 | P1 | Top search | The user's own memories can't be found from the main search | Add a "Your memories" group above the places |
| F4 | P1 | Editor Cancel and X | A filled draft is discarded without asking | Add a dirty check, or autosave the draft |
| F5 | P1 | Data model, editor, card, list | Memories have no date | Add an optional date that is shown and sortable |
| F6 | P1 | Editor overlay, detail panel | No dialog semantics, no focus trap, focus never moves | Add `role=dialog`, `aria-modal`, a focus trap and focus restore |
| F7 | P1 | Header with sidebar open, about 1024px wide | The HUD overlaps the search, and the HUD sits above the scrim | Put the search in the layout flow, and the header under the scrim |
| F8 | P2 | Dragging a pin | The drag saves instantly with no undo | Add an undo toast, or an explicit Move action |
| F9 | P2 | Card Edit and Delete buttons | Delete sits next to Edit, uses a bare `confirm()`, and has no undo | Separate the buttons; use a named confirmation or a soft delete |
| F10 | P1 | `lib/demo.ts` | No demo pin has a song | Add a playable song and an album |
| F11 | P2 | Editor uploads in demo mode | The upload buttons fail in demo mode | Disable them and show an inline hint to use a link |
| F12 | P2 | Sidebar and editor copy | Jargon: JSON, HUD colors, Supabase, MP3/WAV, Unsorted | Use plain-language labels |
| F13 | P2 | Coordinates in the card and editor | Coordinates add noise and fail contrast | Remove them, or move them into a "Copy location" action |
| F14 | P2 | Placing a pin by map click | The title and place name start empty | Reverse-geocode the point to prefill them |
| F15 | P2 | Editor media column | Four overlapping media inputs | One Photos strip and one Songs list |
| F16 | P2 | Editor | About 20 controls are visible at once | Show the core fields first and put the rest behind "More details" |
| F17 | P2 | Sidebar collection controls | The select means "show only" while the chips mean "hide" | One chip row with clear states |
| F18 | P2 | Filter field | The sliders icon is decorative but looks clickable | Remove it, or wire it up |
| F19 | P2 | Sidebar empty state | The instruction is wrong, and the same text shows for no results | Separate the empty and no-results states |
| F20 | P2 | HUD | Icon-only buttons; the globe's meaning can't be guessed | Add labels, or a single Map view menu |
| F21 | P2 | Globe toggle | Strangers' memories are on by default | Turn it off by default, and hide it when there is no data |
| F22 | P2 | Theme toggle and sign-in page | The System option is lost, sign-in ignores the app theme, and red is hardcoded | Light / Dark / Auto, a shared theme bootstrap, and color tokens |
| F23 | P2 | Theme effect | The wrong theme flashes on first paint | Set `data-theme` from an inline head script |
| F24 | P2 | Text tokens | `fg-muted` is 3.7:1 and `fg-faint` 2.4:1 on text (detector-confirmed) | Darken muted, and keep faint for decoration only |
| F25 | P2 | `text-[10px]` and `text-[11px]` | Tiny text throughout | 12px minimum, 16px for inputs |
| F26 | P2 | Mobile header | No memory count, and the demo storage notice is hidden | Put the count on the list button, and show the notice |
| F27 | P2 | Mobile controls | Touch targets are 14 to 36px | Make hit areas at least 44px |
| F28 | P2 | Mobile bottom sheet | Covers Add, has no handle or swipe, and its actions are out of thumb reach | Add a handle and swipe, and move the actions to the bottom |
| F29 | P2 | `memory-map.tsx` clustering | Grid buckets let nearby pins overlap | Use pixel-distance clustering |
| F30 | P2 | Desktop detail panel | Covers the demo chip and the map controls | Offset the controls while the panel is open |
| F31 | P3 | Validation and search errors | Errors show only as toasts, with no next step | Inline errors, and an actionable search error |
| F32 | P3 | `showToast` | Timers are never cleared, so toasts get cut short | Clear the previous timer |
| F33 | P3 | Autoplay default | Songs fade in automatically | Default to tap-to-play, or ask once |
| F34 | P3 | Creating a collection | Uses `window.prompt` | Add an inline name field |
| F35 | P3 | Color swatches | Their labels read out hex codes | Use named colors with `aria-pressed` |
| F36 | P3 | Settings | Settings sit inside the memory drawer and have two entry points | Move them into a settings popover |
| F37 | P3 | Fonts | Inter is declared but never loaded (detector: overused-font) | Load a deliberate pair via `next/font` |
| F38 | P3 | Desktop header | No product title or `h1` | Add a wordmark, or an sr-only `h1` |
| F39 | P3 | Sharing footer (cloud only) | The share row reads as a status, and the link is 10px | A clear switch, a copy button, and 12px or larger text |
| F40 | P3 | Placement mode | The only cue is the button label, which says "click" even on touch | A "Tap where it happened" banner with Cancel |
| F41 | P2 | MapLibre attribution, dark theme | Attribution links are black on dark, 1.4:1 (detector overlay) | Give the links a color token |
| F42 | P3 | MapLibre scale and attribution | 10px library text | Optional CSS override |

## Score history

| Date | Pass | Score |
|---|---|---|
| 2026-12-10 | Baseline | 18/40 |
