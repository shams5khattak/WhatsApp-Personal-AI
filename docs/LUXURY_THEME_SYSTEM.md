# WhatsApp Personal AI — 12-Theme Coordinated 8-Color Luxury System

## 1. Design Philosophy: Zero Single-Color Monoculture
Every theme in **WhatsApp Personal AI** is engineered as a complete **8+ color multi-layer design system** rather than a single background tint repeated across panels. Across both the **Web Console** (`src/index.css`, `src/types/system.ts`) and the **Native Android Companion** (`android/app/src/main/java/com/whatsapppersonalai/companion/core/theme/AppTheme.kt`), each theme separates color roles cleanly:

| Token / Role | Purpose | Visual Hierarchy |
| --- | --- | --- |
| `--lux-bg` / `bgPrimary` | Main app canvas & scroll viewport | Deepest dark backdrop or soft matte daylight canvas |
| `--lux-bg-secondary` / `bgSecondary` | Navigation sidebar rail & top bar chrome | Distinct tonal separation from main workspace canvas |
| `--lux-surface` / `surfaceCard` | Content cards, KPI panels, message bubbles | Elevated card plane with crisp `--lux-border` outline |
| `--lux-surface-elevated` / `surfaceElevated` | Modals, dialogs, dropdowns, assistant reply layers | Highest interactive surface depth + `--lux-shadow-modal` |
| `--lux-input-bg` / `inputBg` | Form inputs, search fields, textareas, selects | Recessed field surface for unmistakable affordance |
| `--lux-primary` & `--lux-primary-ink` | Primary CTAs, active nav highlights, KPI icons | Brand signature accent calibrated for >4.5:1 button contrast |
| `--lux-secondary` & `--lux-secondary-ink` | Secondary buttons, badges, complementary highlights | Secondary metallic/jewel complement avoiding flat monotony |
| `--lux-info`, `--lux-success`, `--lux-warning`, `--lux-danger` | Semantic status alerts, charts, badges, error/success CTAs | Paired with `-soft` translucent alert backgrounds and WCAG AA `-btn` solid ink pairs (`--lux-danger-btn`, `--lux-success-btn`) |
| `--lux-table-header` / `--lux-table-hover` | Data table headers and hover rows | Prevents tables from bleeding into card backgrounds |

---

## 2. The 12 Coordinated Luxury Themes

| # | ID (`storageKey`) | Mode | Primary Canvas | Nav / Sidebar | Card Surface | Elevated Modal | Input BG | Primary Accent | Secondary Accent | Info / Tertiary |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `luxury_obsidian` — **Luxury Obsidian** | Dark | `#08090C` | `#111319` | `#171A23` | `#202431` | `#0D1016` | `#D4B46A` | `#9C7A4C` | `#88A6CC` |
| 2 | `midnight_sapphire` — **Midnight Sapphire** | Dark | `#060B18` | `#0B142A` | `#111D3B` | `#182952` | `#091124` | `#60C5FA` | `#2EC4D6` | `#3B6FE0` |
| 3 | `graphite_platinum` — **Graphite Platinum** | Dark | `#0E1014` | `#161920` | `#1E222B` | `#272C37` | `#12141A` | `#E4E7EC` | `#9AA3B2` | `#7CA4D4` |
| 4 | `champagne_gold` — **Champagne Gold** | Dark | `#120D08` | `#1B140D` | `#241B12` | `#302418` | `#17110B` | `#E7C87D` | `#BA8B4E` | `#C8A87A` |
| 5 | `premium_light_ivory` — **Premium Light Ivory** | Light | `#F5F1E8` | `#EAE3D4` | `#FFFFFF` | `#FAF7F0` | `#FFFFFF` | `#8A6528` | `#6E5E4F` | `#2B6CB0` |
| 6 | `royal_amethyst` — **Royal Amethyst** | Dark | `#0D0814` | `#150E22` | `#1E1532` | `#291D43` | `#120C1E` | `#C792FA` | `#8B5CF6` | `#E2CCFC` |
| 7 | `emerald_aurora` — **Emerald Aurora** | Dark | `#05110E` | `#0A1C17` | `#102822` | `#16362E` | `#081814` | `#3AD69C` | `#D4BA82` | `#2EC4B6` |
| 8 | `arctic_glacier` — **Arctic Glacier** | Light | `#E9F1F8` | `#DCE7F2` | `#FFFFFF` | `#F3F8FD` | `#FFFFFF` | `#1D5E91` | `#0E7C86` | `#3B82A6` |
| 9 | `crimson_velvet` — **Crimson Velvet** | Dark | `#120A0D` | `#1D0E14` | `#28131B` | `#351A24` | `#170C10` | `#E6B098` | `#D94662` | `#D493A3` |
| 10 | `oceanic_teal` — **Oceanic Teal** | Dark | `#05131B` | `#091E29` | `#0F2A38` | `#153848` | `#071923` | `#38D6C4` | `#5EC7A4` | `#45B8E0` |
| 11 | `cyber_neon` — **Cyber Neon** | Dark | `#07080F` | `#0F1220` | `#151B2E` | `#1D253E` | `#0B0E1A` | `#22D3EE` | `#D946B8` | `#3B82F6` |
| 12 | `sunset_titanium` — **Sunset Titanium** | Dark | `#120F11` | `#1B1618` | `#251D1C` | `#322623` | `#171213` | `#F2AE49` | `#E67648` | `#D98D62` |

---

## 3. Accessibility, Contrast & Reduced Motion Safeguards
- **WCAG AA Button Contrast**: Luminous alert accents (`--lux-danger`, `--lux-success`) are reserved for icons, text on dark cards, charts, and soft alert borders, while solid confirmation/destructive buttons use calibrated high-contrast pairs (`--lux-danger-btn` / `--lux-danger-ink` and `--lux-success-btn` / `--lux-success-ink`).
- **Light Mode Parity (`premium_light_ivory`, `arctic_glacier`)**: High-contrast dark ink (`#1B1916`, `#0F1E33`), matte stone/ice navigation rails, crisp `#FFFFFF` card elevation, and subtle shadows prevent washed-out white-on-white surfaces.
- **Smooth Transitions & Reduced Motion**: Web uses `220ms` color/border/background transitions across `[data-theme]` switches, and both Web (`[data-reduced-motion="true"]` + `@media (prefers-reduced-motion: reduce)`) and Android (`LocalLuxuryTokens.current.reducedMotion`) disable animations cleanly when requested.

---

## 4. Cross-Platform Implementation Map
- **Web Console**:
  - `src/types/system.ts` — Canonical `LUXURY_THEMES` registry with 8+ color hexes (`LuxuryThemePalette`) and `paletteNames`.
  - `src/index.css` — `[data-theme="..."]` CSS custom properties, distinct gradients (`--lux-bg-gradient`, `--lux-sidebar-gradient`, `--lux-topbar-gradient`, `--lux-surface-gradient`, `--lux-elevated-gradient`, `--lux-btn-gradient`), and semantic utility classes (`.lux-sidebar`, `.lux-topbar`, `.lux-card`, `.lux-modal`, `.lux-input`, `.lux-table-head`, `.lux-table-row`, `.lux-btn-primary|secondary|success|danger`, `.lux-alert-info|success|warning|danger`).
  - `src/components/ThemeStudioPanel.tsx` & `src/utils/themeCustomization.ts` — **Upgraded Theme Studio** with tabbed **Laptop / Desktop Studio** and **Mobile / Android Studio** sections, independent 8-color customization (color picker + validated `#RRGGBB` input + per-color reset), live Desktop & Smartphone previews, Save/Rename/Duplicate/Delete Custom Presets, Reset/Restore controls with in-app confirmations, and validated JSON Import/Export (`exportThemeStudioJson`, `validateAndParseThemeImportJson`).
  - `src/components/SectionViews.tsx` (`SecurityPanel`) & `src/App.tsx` — Hosts `<ThemeStudioPanel />`, applies strictly `desktop` preferences to `document.documentElement` (never `mobile`), and migrates legacy single-theme preferences cleanly.
  - All views (`Sidebar.tsx`, `TopBar.tsx`, `DashboardView.tsx`, `AuthGate.tsx`, `ErrorBoundary.tsx`, `ContactMemoryView.tsx`, `AiAssistantView.tsx`, `TasksPlannerView.tsx`, `RemindersView.tsx`, `AutomationsView.tsx`, `CommunicationIntelligenceView.tsx`) use unified `lux-*` tokens with zero stray hardcoded Tailwind `neutral-*`/`emerald-*`/`amber-*`/`red-*` classes.
- **Android Companion**:
  - `android/app/src/main/java/com/whatsapppersonalai/companion/core/theme/AppTheme.kt` — Mirrors all 12 `LuxuryThemePaletteSpec` palettes 1:1, adds `MobileColorOverrides`, `CustomMobileThemePreset`, strict `#RRGGBB` HEX parsing (`normalizeHexString`, `parseHexColorOrNull`), and `resolveMobileThemeSpec`.
  - `core/security/SecureStorage.kt`, `core/network/BackendModels.kt`, `core/network/BackendApiClient.kt`, `feature/MainViewModel.kt`, `MainActivity.kt`, `feature/ThemeAndVoiceSettingsScreen.kt` — Independent **Mobile / Android Theme Studio** consuming only `themePreferences.mobile` + `customThemes` (ignoring `desktop`), with a 8-color live HEX customizer, compact phone component preview, timestamp-safe offline-first sync (`PUT /api/preferences/theme`), and all feature screens (`DashboardScreen.kt`, `PlannerAndAutomationScreen.kt`, `CommunicationIntelligenceScreen.kt`, `AssistantAndVoiceScreen.kt`, `AuthScreen.kt`, `PairingAndDeviceScreen.kt`).

---

## 5. Separate Device Architecture & Sync Safety
- **Zero Cross-Device Leakage**: Editing Laptop/Desktop themes updates `themePreferences.desktop` and `--lux-*` DOM variables on Web Console only; editing Mobile/Android themes updates `themePreferences.mobile` and Android Companion `MaterialTheme` + `LocalLuxuryTokens` only.
- **Persistence & Security**: Both `/api/preferences/theme` (`server.ts`) and `firestore.rules` enforce authenticated ownership (`ownerId == request.auth.uid`), valid `#RRGGBB` 8-color maps, prototype-pollution key stripping, custom preset limits (`MAX_CUSTOM_THEMES = 24`), and safe fallback to `luxury_obsidian`.
