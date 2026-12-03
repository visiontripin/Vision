# VISION — Hybrid Design System

**Direction:** Hybrid / All  
**Status:** Concept + interactive visual prototype  
**Prototype:** `/vision-hybrid-prototype.html` (served from `apps/web/public`)

## Product idea

**Feel the Frequency.** VISION should feel like an independent music culture platform, not a generic streaming dashboard. The hybrid art direction combines:
- editorial typography and spacious, magazine-like composition;
- immersive, cinematic artwork with restrained atmospheric gradients;
- a precise product UI: clear navigation, useful metadata, compact controls;
- motion that communicates state and rhythm rather than decorating every pixel.

The existing dark foundation and VISION orange remain recognizable. Violet is a secondary discovery accent; mint is reserved for positive analytics and success states.

## Design tokens

| Token | Value | Use |
|---|---|---|
| Background | `#09090C` | Main canvas |
| Sidebar | `#0D0D11` | Navigation surface |
| Surface | `#111116` | Cards and player |
| Surface raised | `#17171E` | Menus and elevated panels |
| Border | `rgba(255,255,255,.075)` | Quiet separation |
| Primary text | `#F4F2F7` | Headings and key content |
| Secondary text | `#92919D` | Metadata and helper copy |
| VISION orange | `#FF6338` | Primary actions, active state, play |
| Discovery violet | `#9B83FF` | Editorial tags and discovery accents |
| Success mint | `#78DFBD` | Positive metrics and confirmations |

### Typography
- **Manrope 600–800:** display headlines, section headings, brand.
- **DM Sans 400–700:** interface, body copy, track metadata.
- **DM Mono 400–500:** labels, timestamps, technical metadata.
- Use tight display tracking, generous line-height in body copy, and tabular numerals for time and metrics.

### Shape, spacing, depth
- Main content max width: 1500px.
- Desktop sidebar: 236px; persistent player: 82px.
- Card radius: 14–18px; hero radius: 22–24px; pills: fully rounded.
- Prefer subtle 1px borders and layered backgrounds over heavy shadows.
- Spacing rhythm: 4 / 8 / 12 / 16 / 24 / 32 / 40 / 48px.

## Information architecture

| Area | Primary purpose | Key states |
|---|---|---|
| Discover | Curated entry point and new music | Featured editorial, mood mixes, empty/error |
| My Wave | Personalized radio and mood controls | On air, paused, tuning, loading |
| My Music | Personal library | All, albums, tracks, artists, sorting |
| Liked | Saved tracks | Populated, empty, loading |
| Playlists | Collections and listening stories | Owned, followed, public, create |
| Artist | Creator identity and releases | Verified, follow, release list |
| Stats | Creator performance | Period filter, metrics, chart, no data |
| Shares | Share links and access settings | Create, copied, expired, revoked |
| Settings | Personal preferences | Appearance, playback, privacy, account |

## Core reusable components

1. **AppShell** — sidebar, responsive navigation, page outlet, persistent player.
2. **SidebarNav / MobileNav** — grouped destinations, active state, keyboard focus.
3. **SearchCommand** — global search, shortcut hint, recent searches and results.
4. **EditorialHero** — feature art, eyebrow, headline, supporting copy, primary action.
5. **MixCard / ReleaseCard** — artwork, title, creator, category, hover play action.
6. **TrackRow** — cover, title, artist, duration, like and overflow actions.
7. **Waveform / ProgressBar** — seek affordance, elapsed/remaining time, hover preview.
8. **MiniPlayer / NowPlaying** — current track, playback controls, volume, queue.
9. **MetricCard / ActivityChart** — creator analytics and accessible chart summary.
10. **Dialog / Toast / Skeleton / EmptyState** — consistent feedback and loading states.

## Motion language

- Page change: 220–320ms opacity + 8px vertical shift.
- Artwork hover: 450–650ms gentle scale (1.03–1.06).
- Buttons: 160–220ms color, elevation and 1–2px lift.
- Player state: 180–240ms control transition; waveform may respond subtly to playback.
- Loading: low-contrast shimmer or waveform pulse; never flashing.
- Respect `prefers-reduced-motion`; preserve state changes without movement.
- Avoid animating large layout dimensions and avoid motion that blocks playback controls.

## Responsive behavior

- Desktop (>= 1100px): persistent sidebar, multi-column editorial layout, full player.
- Tablet (720–1099px): narrower sidebar, reduced card columns, player controls simplified.
- Mobile (< 720px): bottom navigation, compact persistent player, single-column feature blocks, 2-column artwork grids, touch targets >= 44px.
- Respect safe areas and prevent the player/navigation from covering scroll content.

## Accessibility and interaction requirements

- All controls have accessible names and visible focus states.
- Use semantic buttons/links; do not make decorative artwork the only way to activate playback.
- Maintain WCAG AA contrast for normal text and controls.
- Keyboard: logical tab order, Escape closes overlays, Space toggles playback only when focus is not in an editable control.
- Reduced-motion preference is supported.
- Charts provide a text summary and do not rely on color alone.
- Loading, empty, error, offline and disabled states must be designed, not left to browser defaults.

## Prototype scope

The HTML preview is intentionally isolated at `apps/web/public/vision-hybrid-prototype.html`. It demonstrates the visual language, desktop/mobile navigation, page switching, track selection, a simulated player, filters, settings toggles, and creator surfaces. Its sample content and playback are illustrative; it does not connect to the product API or stream real audio.

## Product implementation sequence

1. Extract tokens and typography into the existing styling layer without changing current feature behavior.
2. Refine AppShell, navigation, global search and persistent player.
3. Build Discover and My Wave using existing track and playlist data.
4. Apply shared cards and TrackRow to Library, Liked and Playlists.
5. Apply creator visual language to Artist, Stats and Shares.
6. Finish Settings, dialogs, upload/queue overlays and all responsive states.
7. Validate keyboard, reduced motion, contrast, offline, loading and error behavior.

## Acceptance checklist

- [ ] Existing routing, playback, queue, upload and authentication behavior remains intact.
- [ ] All product pages use the same token and component language.
- [ ] Desktop, tablet and mobile layouts are intentional and usable.
- [ ] Player remains accessible and does not obscure page content.
- [ ] Every page has loading, empty and error states where relevant.
- [ ] Reduced motion, keyboard navigation and visible focus are verified.
- [ ] No fabricated analytics or track data is shown in production UI.
- [ ] Build and existing tests pass after implementation.
