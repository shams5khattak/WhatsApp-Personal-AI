import {
  EDITABLE_THEME_COLOR_KEYS,
  LUXURY_THEMES,
  normalizeThemeId,
  type CustomThemePreset,
  type DeviceThemePreference,
  type EditableThemeColorKey,
  type EditableThemeColors,
  type LuxuryThemeId,
  type LuxuryThemeMeta,
  type LuxuryThemePalette,
  type WorkspaceThemePreferences,
} from '../types/system';

const STRICT_HEX_REGEX = /^#[0-9A-Fa-f]{6}$/;
const BARE_HEX_REGEX = /^[0-9A-Fa-f]{6}$/;
const VALID_PRESET_ID_REGEX = /^[a-zA-Z0-9_\-]{1,80}$/;

export const MAX_CUSTOM_THEMES = 24;

export const LOCAL_STORAGE_DESKTOP_THEME_KEY = 'wpa-theme-desktop';
export const LOCAL_STORAGE_MOBILE_THEME_KEY = 'wpa-theme-mobile';
export const LOCAL_STORAGE_CUSTOM_THEMES_KEY = 'wpa-custom-themes';
export const LOCAL_STORAGE_LEGACY_THEME_KEY = 'wpa-theme';

export function isStrictHexColor(value: unknown): value is string {
  return typeof value === 'string' && STRICT_HEX_REGEX.test(value.trim());
}

/**
 * Accepts `#RRGGBB` or `RRGGBB` (6 hex chars) and returns canonical uppercase `#RRGGBB`,
 * or `null` if invalid. Rejects 3-digit shorthand / alpha / garbage so strict 6-digit HEX
 * validation remains unambiguous.
 */
export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (STRICT_HEX_REGEX.test(trimmed)) {
    return `#${trimmed.slice(1).toUpperCase()}`;
  }
  if (BARE_HEX_REGEX.test(trimmed)) {
    return `#${trimmed.toUpperCase()}`;
  }
  return null;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHexColor(hex) ?? '#08090C';
  return {
    r: parseInt(clean.slice(1, 3), 16),
    g: parseInt(clean.slice(3, 5), 16),
    b: parseInt(clean.slice(5, 7), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) =>
    Math.min(255, Math.max(0, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.min(1, Math.max(0, weightB));
  return rgbToHex(
    a.r + (b.r - a.r) * w,
    a.g + (b.g - a.g) * w,
    a.b + (b.b - a.b) * w,
  );
}

export function hexWithAlpha(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  const clamped = Math.min(1, Math.max(0, alpha));
  return `rgba(${r}, ${g}, ${b}, ${Number(clamped.toFixed(2))})`;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function isHexColorDark(hex: string): boolean {
  return relativeLuminance(hex) < 0.42;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function pickContrastInk(bgHex: string): string {
  const darkInk = '#0B0905';
  const lightInk = '#FFFFFF';
  return contrastRatio(bgHex, darkInk) >= contrastRatio(bgHex, lightInk)
    ? darkInk
    : lightInk;
}

export function findBuiltInThemeMeta(themeId: string | null | undefined): LuxuryThemeMeta | null {
  if (typeof themeId !== 'string') return null;
  if (themeId === 'light') {
    return LUXURY_THEMES.find((t) => t.id === 'premium_light_ivory') ?? null;
  }
  if (themeId === 'dark') {
    return LUXURY_THEMES.find((t) => t.id === 'luxury_obsidian') ?? null;
  }
  return LUXURY_THEMES.find((t) => t.id === themeId) ?? null;
}

export function extractEditableColors(palette: LuxuryThemePalette): EditableThemeColors {
  return {
    bgPrimary: palette.bgPrimary,
    bgSecondary: palette.bgSecondary,
    surfaceCard: palette.surfaceCard,
    surfaceElevated: palette.surfaceElevated,
    accentPrimary: palette.accentPrimary,
    accentSecondary: palette.accentSecondary,
    borderSubtle: palette.borderSubtle,
    textPrimary: palette.textPrimary,
  };
}

export function sanitizeEditableColorsPartial(
  raw: unknown,
): Partial<EditableThemeColors> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const out: Partial<EditableThemeColors> = {};
  for (const key of EDITABLE_THEME_COLOR_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    const normalized = normalizeHexColor(obj[key]);
    if (normalized) {
      out[key] = normalized;
    }
  }
  return out;
}

export function sanitizeEditableColorsFull(
  raw: unknown,
  fallbackBaseId: LuxuryThemeId = 'luxury_obsidian',
): EditableThemeColors {
  const baseMeta =
    findBuiltInThemeMeta(fallbackBaseId) ?? LUXURY_THEMES[0];
  const base = extractEditableColors(baseMeta.palette);
  const partial = sanitizeEditableColorsPartial(raw);
  return {
    ...base,
    ...partial,
  };
}

export function sanitizeCustomThemePreset(
  raw: unknown,
  verifiedOwnerId?: string,
): CustomThemePreset | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const rawId = typeof r.id === 'string' ? r.id.trim() : '';
  if (!rawId || !VALID_PRESET_ID_REGEX.test(rawId) || findBuiltInThemeMeta(rawId)) {
    return null;
  }
  const rawName = typeof r.name === 'string' ? r.name.trim() : '';
  if (!rawName) return null;
  const safeName = rawName.slice(0, 60);
  const baseThemeId = normalizeThemeId(
    typeof r.baseThemeId === 'string' ? r.baseThemeId : 'luxury_obsidian',
  );
  const baseMeta = findBuiltInThemeMeta(baseThemeId) ?? LUXURY_THEMES[0];
  const baseColors = extractEditableColors(baseMeta.palette);
  const rawColors =
    r.colors && typeof r.colors === 'object' && !Array.isArray(r.colors)
      ? (r.colors as Record<string, unknown>)
      : {};

  const colors: EditableThemeColors = { ...baseColors };
  for (const key of EDITABLE_THEME_COLOR_KEYS) {
    const hex = normalizeHexColor(rawColors[key]);
    if (hex) {
      colors[key] = hex;
    }
  }

  const nowIso = new Date().toISOString();
  return {
    id: rawId,
    ...(verifiedOwnerId ? { ownerId: verifiedOwnerId } : {}),
    name: safeName,
    baseThemeId,
    isDark: isHexColorDark(colors.bgPrimary),
    colors,
    createdAt: typeof r.createdAt === 'string' && r.createdAt.trim() ? r.createdAt.slice(0, 40) : nowIso,
    updatedAt: typeof r.updatedAt === 'string' && r.updatedAt.trim() ? r.updatedAt.slice(0, 40) : nowIso,
  };
}

export function sanitizeDeviceThemePreference(
  raw: unknown,
  customThemes: CustomThemePreset[],
  fallbackThemeId: LuxuryThemeId = 'luxury_obsidian',
): DeviceThemePreference {
  const safeFallback = normalizeThemeId(fallbackThemeId);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      selectedThemeId: safeFallback,
      customColors: {},
      updatedAt: null,
    };
  }
  const r = raw as Record<string, unknown>;
  const rawSelected =
    typeof r.selectedThemeId === 'string' ? r.selectedThemeId.trim() : '';
  const builtIn = findBuiltInThemeMeta(rawSelected);
  const customMatch = customThemes.find((t) => t.id === rawSelected);
  const selectedThemeId = builtIn
    ? builtIn.id
    : customMatch
      ? customMatch.id
      : safeFallback;

  const customColors = sanitizeEditableColorsPartial(r.customColors);
  const updatedAt =
    typeof r.updatedAt === 'string' && r.updatedAt.trim()
      ? r.updatedAt.trim().slice(0, 40)
      : null;

  return {
    selectedThemeId,
    customColors,
    updatedAt,
  };
}

export interface ResolvedDeviceTheme {
  selectedThemeId: string;
  baseThemeId: LuxuryThemeId;
  themeName: string;
  baseThemeName: string;
  isCustomPreset: boolean;
  hasColorOverrides: boolean;
  modifiedKeys: EditableThemeColorKey[];
  isDark: boolean;
  editableColors: EditableThemeColors;
  baseEditableColors: EditableThemeColors;
  fullPalette: LuxuryThemePalette;
  gradientPreview: string;
}

export function resolveDeviceTheme(
  pref: DeviceThemePreference,
  customThemes: CustomThemePreset[],
): ResolvedDeviceTheme {
  const customPreset = customThemes.find((t) => t.id === pref.selectedThemeId) ?? null;
  const builtInMeta =
    findBuiltInThemeMeta(pref.selectedThemeId) ??
    findBuiltInThemeMeta(customPreset?.baseThemeId) ??
    LUXURY_THEMES[0];

  const baseEditableColors = customPreset
    ? { ...customPreset.colors }
    : extractEditableColors(builtInMeta.palette);

  const mergedEditable: EditableThemeColors = {
    ...baseEditableColors,
    ...sanitizeEditableColorsPartial(pref.customColors),
  };

  const modifiedKeys = EDITABLE_THEME_COLOR_KEYS.filter(
    (key) =>
      mergedEditable[key].toUpperCase() !== baseEditableColors[key].toUpperCase(),
  );
  const hasColorOverrides = modifiedKeys.length > 0;
  const isDark = isHexColorDark(mergedEditable.bgPrimary);

  const textSecondary = hasColorOverrides || customPreset
    ? mixHex(mergedEditable.textPrimary, mergedEditable.bgPrimary, 0.36)
    : builtInMeta.palette.textSecondary;

  const inputBg = hasColorOverrides || customPreset
    ? isDark
      ? mixHex(mergedEditable.bgPrimary, mergedEditable.surfaceCard, 0.38)
      : mixHex(mergedEditable.surfaceCard, '#FFFFFF', 0.6)
    : builtInMeta.palette.inputBg;

  const fullPalette: LuxuryThemePalette = {
    ...builtInMeta.palette,
    ...mergedEditable,
    textSecondary,
    inputBg,
    success: isDark ? '#38B889' : '#157A56',
    warning: isDark ? '#DFAC54' : '#A9610B',
    danger: isDark ? '#DF6C74' : '#B92B2B',
    info: mergedEditable.accentSecondary,
  };

  const gradientPreview = `linear-gradient(135deg, ${mergedEditable.bgPrimary} 0%, ${mergedEditable.bgSecondary} 52%, ${mergedEditable.surfaceElevated} 100%)`;

  return {
    selectedThemeId: customPreset ? customPreset.id : builtInMeta.id,
    baseThemeId: builtInMeta.id,
    themeName: customPreset ? customPreset.name : builtInMeta.name,
    baseThemeName: builtInMeta.name,
    isCustomPreset: Boolean(customPreset),
    hasColorOverrides,
    modifiedKeys,
    isDark,
    editableColors: mergedEditable,
    baseEditableColors,
    fullPalette,
    gradientPreview,
  };
}

export const DYNAMIC_LUXURY_CSS_VARS = [
  '--lux-bg',
  '--lux-bg-secondary',
  '--lux-surface',
  '--lux-surface-elevated',
  '--lux-surface-interactive',
  '--lux-input-bg',
  '--lux-primary',
  '--lux-primary-ink',
  '--lux-secondary',
  '--lux-secondary-ink',
  '--lux-tertiary',
  '--lux-info',
  '--lux-info-ink',
  '--lux-border',
  '--lux-border-strong',
  '--lux-text',
  '--lux-muted',
  '--lux-success',
  '--lux-success-btn',
  '--lux-success-ink',
  '--lux-warning',
  '--lux-danger',
  '--lux-danger-btn',
  '--lux-danger-ink',
  '--lux-info-soft',
  '--lux-success-soft',
  '--lux-warning-soft',
  '--lux-danger-soft',
  '--lux-table-header',
  '--lux-table-hover',
  '--lux-chart-1',
  '--lux-chart-2',
  '--lux-chart-3',
  '--lux-bg-gradient',
  '--lux-sidebar-gradient',
  '--lux-topbar-gradient',
  '--lux-surface-gradient',
  '--lux-elevated-gradient',
  '--lux-btn-gradient',
  '--lux-btn-secondary-gradient',
  '--lux-nav-active-gradient',
  '--lux-shadow-card',
  '--lux-shadow-modal',
  '--lux-glow',
] as const;

export function buildCssVariableMap(
  resolved: ResolvedDeviceTheme,
): Record<(typeof DYNAMIC_LUXURY_CSS_VARS)[number], string> {
  const p = resolved.fullPalette;
  const isDark = resolved.isDark;
  const surfaceInteractive = isDark
    ? mixHex(p.surfaceElevated, p.textPrimary, 0.08)
    : mixHex(p.surfaceElevated, p.borderSubtle, 0.25);
  const borderStrong = isDark
    ? mixHex(p.borderSubtle, p.textPrimary, 0.2)
    : mixHex(p.borderSubtle, p.textPrimary, 0.22);
  const tableHeader = mixHex(p.bgSecondary, p.surfaceCard, 0.45);
  const tableHover = mixHex(p.surfaceCard, p.surfaceElevated, 0.6);
  const primaryGradientEnd = mixHex(p.accentPrimary, p.accentSecondary, 0.35);

  return {
    '--lux-bg': p.bgPrimary,
    '--lux-bg-secondary': p.bgSecondary,
    '--lux-surface': p.surfaceCard,
    '--lux-surface-elevated': p.surfaceElevated,
    '--lux-surface-interactive': surfaceInteractive,
    '--lux-input-bg': p.inputBg,
    '--lux-primary': p.accentPrimary,
    '--lux-primary-ink': pickContrastInk(p.accentPrimary),
    '--lux-secondary': p.accentSecondary,
    '--lux-secondary-ink': pickContrastInk(p.accentSecondary),
    '--lux-tertiary': p.info,
    '--lux-info': p.info,
    '--lux-info-ink': pickContrastInk(p.info),
    '--lux-border': p.borderSubtle,
    '--lux-border-strong': borderStrong,
    '--lux-text': p.textPrimary,
    '--lux-muted': p.textSecondary,
    '--lux-success': p.success,
    '--lux-success-btn': isDark ? '#1B7A58' : '#157A56',
    '--lux-success-ink': '#FFFFFF',
    '--lux-warning': p.warning,
    '--lux-danger': p.danger,
    '--lux-danger-btn': isDark ? '#B83542' : '#B92B2B',
    '--lux-danger-ink': '#FFFFFF',
    '--lux-info-soft': hexWithAlpha(p.accentSecondary, 0.14),
    '--lux-success-soft': hexWithAlpha(p.success, 0.13),
    '--lux-warning-soft': hexWithAlpha(p.warning, 0.14),
    '--lux-danger-soft': hexWithAlpha(p.danger, 0.14),
    '--lux-table-header': tableHeader,
    '--lux-table-hover': tableHover,
    '--lux-chart-1': p.accentPrimary,
    '--lux-chart-2': p.accentSecondary,
    '--lux-chart-3': mixHex(p.accentPrimary, p.textPrimary, 0.3),
    '--lux-bg-gradient': `radial-gradient(circle at 14% 0%, ${hexWithAlpha(p.accentPrimary, isDark ? 0.1 : 0.08)}, transparent 45%), linear-gradient(160deg, ${p.bgPrimary} 0%, ${mixHex(p.bgPrimary, p.bgSecondary, 0.55)} 55%, ${p.bgSecondary} 100%)`,
    '--lux-sidebar-gradient': `linear-gradient(180deg, ${p.bgSecondary} 0%, ${p.bgPrimary} 100%)`,
    '--lux-topbar-gradient': `linear-gradient(90deg, ${hexWithAlpha(p.bgSecondary, 0.96)} 0%, ${hexWithAlpha(p.surfaceCard, 0.96)} 100%)`,
    '--lux-surface-gradient': `linear-gradient(155deg, ${p.surfaceCard} 0%, ${mixHex(p.surfaceCard, p.bgPrimary, 0.18)} 100%)`,
    '--lux-elevated-gradient': `linear-gradient(155deg, ${p.surfaceElevated} 0%, ${p.surfaceCard} 100%)`,
    '--lux-btn-gradient': `linear-gradient(135deg, ${p.accentPrimary} 0%, ${primaryGradientEnd} 100%)`,
    '--lux-btn-secondary-gradient': `linear-gradient(135deg, ${p.surfaceElevated} 0%, ${p.surfaceCard} 100%)`,
    '--lux-nav-active-gradient': `linear-gradient(90deg, ${hexWithAlpha(p.accentPrimary, 0.18)} 0%, ${hexWithAlpha(p.accentSecondary, 0.05)} 100%)`,
    '--lux-shadow-card': isDark
      ? '0 10px 28px -18px rgba(0, 0, 0, 0.85)'
      : '0 10px 24px -18px rgba(27, 25, 22, 0.14)',
    '--lux-shadow-modal': isDark
      ? '0 24px 48px -16px rgba(0, 0, 0, 0.9)'
      : '0 24px 48px -16px rgba(27, 25, 22, 0.2)',
    '--lux-glow': `0 10px 26px -12px ${hexWithAlpha(p.accentPrimary, 0.34)}`,
  };
}

export function applyDesktopThemeToDocument(resolved: ResolvedDeviceTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved.baseThemeId);
  if (resolved.isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.style.colorScheme = resolved.isDark ? 'dark' : 'light';

  if (!resolved.isCustomPreset && !resolved.hasColorOverrides) {
    for (const cssVar of DYNAMIC_LUXURY_CSS_VARS) {
      root.style.removeProperty(cssVar);
    }
    return;
  }

  const vars = buildCssVariableMap(resolved);
  for (const [cssVar, val] of Object.entries(vars)) {
    root.style.setProperty(cssVar, val);
  }
}

export function exportThemeStudioJson(params: {
  desktop: DeviceThemePreference;
  mobile: DeviceThemePreference;
  customThemes: CustomThemePreset[];
}): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      app: 'WhatsApp Personal AI',
      exportedAt: new Date().toISOString(),
      desktop: params.desktop,
      mobile: params.mobile,
      customThemes: params.customThemes,
    },
    null,
    2,
  );
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripUnsafeKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripUnsafeKeysDeep);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      out[k] = stripUnsafeKeysDeep(v);
    }
    return out;
  }
  return value;
}

export interface ParsedThemeImportBundle {
  desktop?: DeviceThemePreference;
  mobile?: DeviceThemePreference;
  customThemes: CustomThemePreset[];
}

export function validateAndParseThemeImportJson(
  rawJsonText: string,
  verifiedOwnerId?: string,
): { ok: true; value: ParsedThemeImportBundle } | { ok: false; error: string } {
  const trimmed = typeof rawJsonText === 'string' ? rawJsonText.trim() : '';
  if (!trimmed) {
    return { ok: false, error: 'Theme JSON input cannot be empty.' };
  }
  if (trimmed.length > 65_536) {
    return { ok: false, error: 'Theme JSON exceeds the 64 KB safety limit.' };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax. Please check braces and quotes.' };
  }

  const safeObj = stripUnsafeKeysDeep(parsedRaw);
  if (!safeObj || typeof safeObj !== 'object' || Array.isArray(safeObj)) {
    return { ok: false, error: 'Theme import must be a JSON object.' };
  }

  const obj = safeObj as Record<string, unknown>;
  const customThemes: CustomThemePreset[] = [];
  const rawPresets = Array.isArray(obj.customThemes)
    ? obj.customThemes
    : obj.preset && typeof obj.preset === 'object'
      ? [obj.preset]
      : typeof obj.name === 'string' && obj.colors && typeof obj.colors === 'object'
        ? [obj]
        : [];

  if (rawPresets.length > MAX_CUSTOM_THEMES) {
    return {
      ok: false,
      error: `Import contains too many custom themes (${rawPresets.length}). Maximum is ${MAX_CUSTOM_THEMES}.`,
    };
  }

  for (const item of rawPresets) {
    const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : null;
    if (!record) {
      return { ok: false, error: 'Each custom theme entry must be a JSON object.' };
    }
    const rawColors =
      record.colors && typeof record.colors === 'object' && !Array.isArray(record.colors)
        ? (record.colors as Record<string, unknown>)
        : null;
    if (!rawColors) {
      return { ok: false, error: 'Custom theme entry is missing a valid "colors" map.' };
    }
    for (const key of EDITABLE_THEME_COLOR_KEYS) {
      if (!normalizeHexColor(rawColors[key])) {
        return {
          ok: false,
          error: `Custom theme "${String(record.name || 'Unnamed')}" has invalid HEX value for "${key}".`,
        };
      }
    }
    const normalizedId =
      typeof record.id === 'string' && VALID_PRESET_ID_REGEX.test(record.id.trim()) && !findBuiltInThemeMeta(record.id.trim())
        ? record.id.trim()
        : `custom_${Date.now().toString(36)}_${customThemes.length}`;
    const preset = sanitizeCustomThemePreset(
      { ...record, id: normalizedId },
      verifiedOwnerId,
    );
    if (!preset) {
      return { ok: false, error: 'Custom theme entry has an invalid name or ID.' };
    }
    customThemes.push(preset);
  }

  const validateOverrideObject = (rawPref: unknown, label: string): string | null => {
    if (rawPref === undefined) return null;
    if (!rawPref || typeof rawPref !== 'object' || Array.isArray(rawPref)) {
      return `"${label}" configuration must be a JSON object.`;
    }
    const r = rawPref as Record<string, unknown>;
    if (r.customColors !== undefined) {
      if (!r.customColors || typeof r.customColors !== 'object' || Array.isArray(r.customColors)) {
        return `"${label}.customColors" must be a key-value color map.`;
      }
      for (const [k, v] of Object.entries(r.customColors as Record<string, unknown>)) {
        if (!(EDITABLE_THEME_COLOR_KEYS as ReadonlyArray<string>).includes(k)) {
          return `Unsupported color role "${k}" in "${label}.customColors".`;
        }
        if (!normalizeHexColor(v)) {
          return `Invalid HEX color "${String(v)}" for "${label}.customColors.${k}".`;
        }
      }
    }
    return null;
  };

  const desktopErr = validateOverrideObject(obj.desktop, 'desktop');
  if (desktopErr) return { ok: false, error: desktopErr };
  const mobileErr = validateOverrideObject(obj.mobile, 'mobile');
  if (mobileErr) return { ok: false, error: mobileErr };

  const desktop = obj.desktop
    ? sanitizeDeviceThemePreference(obj.desktop, customThemes, 'luxury_obsidian')
    : undefined;
  const mobile = obj.mobile
    ? sanitizeDeviceThemePreference(obj.mobile, customThemes, 'luxury_obsidian')
    : undefined;

  if (!desktop && !mobile && customThemes.length === 0) {
    return {
      ok: false,
      error: 'No valid desktop, mobile, or custom theme configuration was found in the JSON.',
    };
  }

  return {
    ok: true,
    value: {
      ...(desktop ? { desktop } : {}),
      ...(mobile ? { mobile } : {}),
      customThemes,
    },
  };
}

export function loadLocalThemeWorkspaceState(): WorkspaceThemePreferences {
  if (typeof window === 'undefined') {
    const def: DeviceThemePreference = {
      selectedThemeId: 'luxury_obsidian',
      customColors: {},
      updatedAt: null,
    };
    return {
      desktop: def,
      mobile: { ...def },
      customThemes: [],
      migratedFromLegacyTheme: false,
    };
  }

  const legacyRaw = window.localStorage.getItem(LOCAL_STORAGE_LEGACY_THEME_KEY);
  const legacyTheme = normalizeThemeId(legacyRaw);

  let customThemes: CustomThemePreset[] = [];
  try {
    const rawCustom = window.localStorage.getItem(LOCAL_STORAGE_CUSTOM_THEMES_KEY);
    if (rawCustom) {
      const arr = JSON.parse(rawCustom);
      if (Array.isArray(arr)) {
        customThemes = arr
          .map((item) => sanitizeCustomThemePreset(item))
          .filter((item): item is CustomThemePreset => Boolean(item))
          .slice(0, MAX_CUSTOM_THEMES);
      }
    }
  } catch {
    customThemes = [];
  }

  const parseDeviceSlot = (key: string, fallback: LuxuryThemeId): DeviceThemePreference => {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) {
        return { selectedThemeId: fallback, customColors: {}, updatedAt: null };
      }
      return sanitizeDeviceThemePreference(JSON.parse(raw), customThemes, fallback);
    } catch {
      return { selectedThemeId: fallback, customColors: {}, updatedAt: null };
    }
  };

  return {
    desktop: parseDeviceSlot(LOCAL_STORAGE_DESKTOP_THEME_KEY, legacyTheme),
    mobile: parseDeviceSlot(LOCAL_STORAGE_MOBILE_THEME_KEY, legacyTheme),
    customThemes,
    migratedFromLegacyTheme: Boolean(
      window.localStorage.getItem(LOCAL_STORAGE_DESKTOP_THEME_KEY),
    ),
  };
}

export function saveLocalThemeWorkspaceState(prefs: {
  desktop?: DeviceThemePreference;
  mobile?: DeviceThemePreference;
  customThemes?: CustomThemePreset[];
}): void {
  if (typeof window === 'undefined') return;
  if (prefs.desktop) {
    window.localStorage.setItem(
      LOCAL_STORAGE_DESKTOP_THEME_KEY,
      JSON.stringify(prefs.desktop),
    );
    const builtInFallback = findBuiltInThemeMeta(prefs.desktop.selectedThemeId)?.id;
    if (builtInFallback) {
      window.localStorage.setItem(LOCAL_STORAGE_LEGACY_THEME_KEY, builtInFallback);
    }
  }
  if (prefs.mobile) {
    window.localStorage.setItem(
      LOCAL_STORAGE_MOBILE_THEME_KEY,
      JSON.stringify(prefs.mobile),
    );
  }
  if (prefs.customThemes) {
    window.localStorage.setItem(
      LOCAL_STORAGE_CUSTOM_THEMES_KEY,
      JSON.stringify(prefs.customThemes.slice(0, MAX_CUSTOM_THEMES)),
    );
  }
}
