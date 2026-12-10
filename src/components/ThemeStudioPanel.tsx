import { useEffect, useMemo, useRef, useState, type CSSProperties, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  CopyPlus,
  Download,
  Edit3,
  Laptop,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  EDITABLE_THEME_COLOR_KEYS,
  EDITABLE_THEME_COLOR_META,
  LUXURY_THEMES,
  type CustomThemePreset,
  type DeviceThemePreference,
  type EditableThemeColorKey,
  type EditableThemeColors,
  type LuxuryThemeId,
  type ThemeDeviceScope,
} from '../types/system';
import {
  MAX_CUSTOM_THEMES,
  buildCssVariableMap,
  exportThemeStudioJson,
  normalizeHexColor,
  resolveDeviceTheme,
  sanitizeEditableColorsPartial,
  validateAndParseThemeImportJson,
  type ParsedThemeImportBundle,
  type ResolvedDeviceTheme,
} from '../utils/themeCustomization';

export interface ThemeStudioPanelProps {
  desktopPref: DeviceThemePreference;
  mobilePref: DeviceThemePreference;
  customThemes: CustomThemePreset[];
  reducedMotion: boolean;
  onToggleReducedMotion: () => Promise<void> | void;
  onPreviewDesktop: (pref: DeviceThemePreference | null) => void;
  onSaveDevicePreference: (
    scope: ThemeDeviceScope,
    nextPref: DeviceThemePreference,
  ) => Promise<void>;
  onSaveCustomTheme: (
    preset: CustomThemePreset,
    applyToScope?: ThemeDeviceScope,
  ) => Promise<void>;
  onDeleteCustomTheme: (presetId: string) => Promise<void>;
  onResetAllCustomizations: () => Promise<void>;
  onRestoreDefaultTwelveThemes: () => Promise<void>;
  onImportThemeBundle: (bundle: ParsedThemeImportBundle) => Promise<void>;
}

type ConfirmActionKind =
  | { type: 'reset_colors'; scope: ThemeDeviceScope }
  | { type: 'restore_original'; scope: ThemeDeviceScope }
  | { type: 'reset_all_customizations' }
  | { type: 'restore_default_12' }
  | { type: 'delete_custom_theme'; preset: CustomThemePreset };

type PresetFilter = 'all' | 'dark' | 'light' | 'custom';

function clonePref(pref: DeviceThemePreference): DeviceThemePreference {
  return {
    selectedThemeId: pref.selectedThemeId,
    customColors: { ...pref.customColors },
    updatedAt: pref.updatedAt,
  };
}

function prefsAreEqual(a: DeviceThemePreference, b: DeviceThemePreference): boolean {
  if (a.selectedThemeId !== b.selectedThemeId) return false;
  for (const key of EDITABLE_THEME_COLOR_KEYS) {
    const av = a.customColors[key]?.toUpperCase() ?? '';
    const bv = b.customColors[key]?.toUpperCase() ?? '';
    if (av !== bv) return false;
  }
  return true;
}

function DesktopLivePreview({ resolved }: { resolved: ResolvedDeviceTheme }) {
  const vars = useMemo(() => buildCssVariableMap(resolved), [resolved]);
  const previewStyle = useMemo(
    () =>
      ({
        ...(vars as Record<string, string>),
        backgroundImage: vars['--lux-bg-gradient'],
        backgroundColor: vars['--lux-bg'],
        borderColor: vars['--lux-border'],
        color: vars['--lux-text'],
      }) as CSSProperties,
    [vars],
  );

  return (
    <div
      data-testid="desktop-theme-preview"
      className="rounded-xl border overflow-hidden shadow-lg transition-colors duration-200"
      style={previewStyle}
    >
      {/* Window Chrome + Header */}
      <div
        className="px-3.5 py-2 border-b flex items-center justify-between gap-2"
        style={{
          backgroundImage: vars['--lux-topbar-gradient'],
          borderColor: vars['--lux-border'],
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: vars['--lux-danger'] }} />
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: vars['--lux-warning'] }} />
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: vars['--lux-success'] }} />
          </div>
          <span className="text-[11px] font-semibold truncate" style={{ color: vars['--lux-text'] }}>
            Web Console · {resolved.themeName}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className="text-[10px] font-mono px-2 py-0.5 rounded border"
            style={{
              backgroundColor: vars['--lux-surface-elevated'],
              borderColor: vars['--lux-border'],
              color: vars['--lux-primary'],
            }}
          >
            {resolved.isDark ? 'Dark' : 'Light'}
            {resolved.hasColorOverrides ? ' · Custom' : ''}
          </span>
        </div>
      </div>

      {/* Desktop Body: Sidebar + Main Workspace */}
      <div className="flex min-h-[290px]">
        {/* Sidebar Preview */}
        <aside
          className="w-36 sm:w-40 border-r p-2.5 flex flex-col justify-between gap-3 shrink-0"
          style={{
            backgroundImage: vars['--lux-sidebar-gradient'],
            borderColor: vars['--lux-border'],
          }}
        >
          <div className="space-y-1.5">
            <div className="px-2 py-1">
              <p className="text-[11px] font-bold tracking-tight truncate" style={{ color: vars['--lux-text'] }}>
                WhatsApp AI
              </p>
              <p className="text-[9px] truncate" style={{ color: vars['--lux-muted'] }}>
                Desktop Console
              </p>
            </div>
            {[
              { label: 'Dashboard', active: true },
              { label: 'AI Assistant', active: false },
              { label: 'Daily Planner', active: false },
              { label: 'Reminders', active: false },
              { label: 'Theme Studio', active: false },
            ].map((item) => (
              <div
                key={item.label}
                className="px-2 py-1.5 rounded-md text-[10px] font-medium flex items-center justify-between border"
                style={
                  item.active
                    ? {
                        backgroundImage: vars['--lux-nav-active-gradient'],
                        borderColor: vars['--lux-primary'],
                        color: vars['--lux-primary'],
                      }
                    : {
                        borderColor: 'transparent',
                        color: vars['--lux-muted'],
                      }
                }
              >
                <span className="truncate">{item.label}</span>
                {item.active && (
                  <span
                    className="h-1.5 w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: vars['--lux-primary'] }}
                  />
                )}
              </div>
            ))}
          </div>

          <div
            className="rounded-lg border p-2 text-[9px] space-y-0.5"
            style={{
              backgroundColor: vars['--lux-surface-elevated'],
              borderColor: vars['--lux-border'],
            }}
          >
            <p className="font-semibold" style={{ color: vars['--lux-text'] }}>
              Active Accent
            </p>
            <div className="flex items-center gap-1">
              <span
                className="h-2.5 w-2.5 rounded-sm border"
                style={{ backgroundColor: vars['--lux-primary'], borderColor: vars['--lux-border'] }}
              />
              <span className="font-mono" style={{ color: vars['--lux-muted'] }}>
                {resolved.editableColors.accentPrimary}
              </span>
            </div>
          </div>
        </aside>

        {/* Main Workspace Canvas Preview */}
        <div className="flex-1 min-w-0 p-3 space-y-2.5">
          {/* Search Input + Primary / Secondary CTA */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="flex-1 min-w-[120px] h-7 rounded-md border px-2.5 flex items-center text-[10px]"
              style={{
                backgroundColor: vars['--lux-input-bg'],
                borderColor: vars['--lux-border'],
                color: vars['--lux-muted'],
              }}
            >
              Search tasks, drafts, contacts...
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className="h-7 px-2.5 rounded-md text-[10px] font-semibold inline-flex items-center border"
                style={{
                  backgroundImage: vars['--lux-btn-secondary-gradient'],
                  borderColor: vars['--lux-border'],
                  color: vars['--lux-text'],
                }}
              >
                Secondary
              </span>
              <span
                className="h-7 px-2.5 rounded-md text-[10px] font-semibold inline-flex items-center"
                style={{
                  backgroundImage: vars['--lux-btn-gradient'],
                  color: vars['--lux-primary-ink'],
                }}
              >
                Primary CTA
              </span>
            </div>
          </div>

          {/* KPI Cards Grid */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { title: 'Tasks Done', val: '18 / 22', sub: '82% today', accent: vars['--lux-primary'] },
              { title: 'Reminders', val: '4 Active', sub: 'Next 2:30 PM', accent: vars['--lux-secondary'] },
              { title: 'Automations', val: '6 Rules', sub: 'All free-tier', accent: vars['--lux-success'] },
            ].map((kpi) => (
              <div
                key={kpi.title}
                className="rounded-lg border p-2 space-y-0.5"
                style={{
                  backgroundImage: vars['--lux-surface-gradient'],
                  borderColor: vars['--lux-border'],
                }}
              >
                <p className="text-[9px] font-medium truncate" style={{ color: vars['--lux-muted'] }}>
                  {kpi.title}
                </p>
                <p className="text-xs font-bold font-mono truncate" style={{ color: vars['--lux-text'] }}>
                  {kpi.val}
                </p>
                <p className="text-[9px] truncate" style={{ color: kpi.accent }}>
                  {kpi.sub}
                </p>
              </div>
            ))}
          </div>

          {/* Bottom Split: Mini Chart Card + Elevated Modal Table Card */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div
              className="rounded-lg border p-2.5 space-y-2"
              style={{
                backgroundImage: vars['--lux-surface-gradient'],
                borderColor: vars['--lux-border'],
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold" style={{ color: vars['--lux-text'] }}>
                  Weekly Focus Chart
                </span>
                <span className="text-[9px] font-mono" style={{ color: vars['--lux-secondary'] }}>
                  +14%
                </span>
              </div>
              <div className="h-14 flex items-end gap-1.5 pt-1">
                {[38, 65, 52, 86, 70, 94, 62].map((pct, i) => (
                  <div
                    key={i}
                    className="flex-1 rounded-t-sm"
                    style={{
                      height: `${pct}%`,
                      backgroundColor:
                        i % 2 === 0 ? vars['--lux-chart-1'] : vars['--lux-chart-2'],
                    }}
                  />
                ))}
              </div>
            </div>

            <div
              className="rounded-lg border overflow-hidden"
              style={{
                backgroundImage: vars['--lux-elevated-gradient'],
                borderColor: vars['--lux-border'],
              }}
            >
              <div
                className="px-2.5 py-1.5 border-b flex items-center justify-between text-[9px] font-semibold"
                style={{
                  backgroundColor: vars['--lux-table-header'],
                  borderColor: vars['--lux-border'],
                  color: vars['--lux-muted'],
                }}
              >
                <span>Elevated Queue</span>
                <span>Status</span>
              </div>
              <div className="divide-y" style={{ borderColor: vars['--lux-border'] }}>
                {[
                  { name: 'Client follow-up', tag: 'Ready', col: vars['--lux-primary'] },
                  { name: 'Invoice confirmation', tag: 'Queued', col: vars['--lux-secondary'] },
                ].map((row) => (
                  <div
                    key={row.name}
                    className="px-2.5 py-1.5 flex items-center justify-between text-[10px]"
                    style={{ borderColor: vars['--lux-border'] }}
                  >
                    <span className="truncate" style={{ color: vars['--lux-text'] }}>
                      {row.name}
                    </span>
                    <span className="font-mono text-[9px] font-semibold" style={{ color: row.col }}>
                      {row.tag}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MobileLivePreview({ resolved }: { resolved: ResolvedDeviceTheme }) {
  const vars = useMemo(() => buildCssVariableMap(resolved), [resolved]);

  return (
    <div className="flex justify-center">
      <div
        data-testid="mobile-theme-preview"
        className="w-full max-w-[300px] rounded-[2rem] border-[3px] p-2.5 shadow-xl"
        style={{
          backgroundColor: '#0A0B0E',
          borderColor: vars['--lux-border-strong'],
        }}
      >
        {/* Android Screen Canvas */}
        <div
          className="rounded-[1.45rem] border overflow-hidden flex flex-col"
          style={{
            ...(vars as Record<string, string>),
            backgroundImage: vars['--lux-bg-gradient'],
            backgroundColor: vars['--lux-bg'],
            borderColor: vars['--lux-border'],
            color: vars['--lux-text'],
          } as CSSProperties}
        >
          {/* Phone Notch + Status Bar */}
          <div
            className="px-4 pt-2 pb-1.5 flex items-center justify-between text-[9px] font-mono"
            style={{
              backgroundColor: vars['--lux-bg-secondary'],
              color: vars['--lux-muted'],
            }}
          >
            <span>9:41</span>
            <span
              className="h-2.5 w-14 rounded-full"
              style={{ backgroundColor: '#050608' }}
              aria-hidden="true"
            />
            <span>5G · 92%</span>
          </div>

          {/* Mobile App Top Bar */}
          <div
            className="px-3.5 py-2 border-b flex items-center justify-between gap-2"
            style={{
              backgroundImage: vars['--lux-topbar-gradient'],
              borderColor: vars['--lux-border'],
            }}
          >
            <div className="min-w-0">
              <p className="text-[11px] font-bold truncate" style={{ color: vars['--lux-text'] }}>
                Android Companion
              </p>
              <p className="text-[9px] truncate" style={{ color: vars['--lux-primary'] }}>
                {resolved.themeName}
                {resolved.hasColorOverrides ? ' · Custom' : ''}
              </p>
            </div>
            <span
              className="h-6 px-2 rounded-md text-[9px] font-semibold inline-flex items-center border shrink-0"
              style={{
                backgroundColor: vars['--lux-surface-elevated'],
                borderColor: vars['--lux-border'],
                color: vars['--lux-secondary'],
              }}
            >
              Synced
            </span>
          </div>

          {/* Mobile Content Stack */}
          <div className="p-3 space-y-2.5">
            {/* Compact Mobile KPI Cards */}
            <div className="grid grid-cols-2 gap-2">
              <div
                className="rounded-xl border p-2"
                style={{
                  backgroundImage: vars['--lux-surface-gradient'],
                  borderColor: vars['--lux-border'],
                }}
              >
                <p className="text-[9px]" style={{ color: vars['--lux-muted'] }}>
                  Due Today
                </p>
                <p className="text-xs font-bold font-mono" style={{ color: vars['--lux-primary'] }}>
                  3 Tasks
                </p>
              </div>
              <div
                className="rounded-xl border p-2"
                style={{
                  backgroundImage: vars['--lux-surface-gradient'],
                  borderColor: vars['--lux-border'],
                }}
              >
                <p className="text-[9px]" style={{ color: vars['--lux-muted'] }}>
                  Next Alert
                </p>
                <p className="text-xs font-bold font-mono" style={{ color: vars['--lux-secondary'] }}>
                  02:30 PM
                </p>
              </div>
            </div>

            {/* Mobile Task List Card */}
            <div
              className="rounded-xl border p-2.5 space-y-1.5"
              style={{
                backgroundImage: vars['--lux-surface-gradient'],
                borderColor: vars['--lux-border'],
              }}
            >
              <p className="text-[10px] font-semibold" style={{ color: vars['--lux-text'] }}>
                Today&apos;s Tasks
              </p>
              {[
                { label: 'Confirm supplier quote', done: true },
                { label: 'Reply to Sarah on WhatsApp', done: false },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-2 text-[10px]">
                  <span
                    className="h-3.5 w-3.5 rounded flex items-center justify-center border shrink-0"
                    style={{
                      backgroundColor: item.done ? vars['--lux-primary'] : 'transparent',
                      borderColor: item.done ? vars['--lux-primary'] : vars['--lux-border-strong'],
                      color: vars['--lux-primary-ink'],
                    }}
                  >
                    {item.done ? '✓' : ''}
                  </span>
                  <span
                    className={`truncate ${item.done ? 'line-through opacity-70' : ''}`}
                    style={{ color: vars['--lux-text'] }}
                  >
                    {item.label}
                  </span>
                </div>
              ))}
            </div>

            {/* Elevated Reminder Card */}
            <div
              className="rounded-xl border p-2.5 space-y-2"
              style={{
                backgroundImage: vars['--lux-elevated-gradient'],
                borderColor: vars['--lux-primary'],
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Bell className="h-3 w-3 shrink-0" style={{ color: vars['--lux-primary'] }} />
                  <span className="text-[10px] font-semibold truncate" style={{ color: vars['--lux-text'] }}>
                    Call Accountant
                  </span>
                </div>
                <span className="text-[9px] font-mono shrink-0" style={{ color: vars['--lux-secondary'] }}>
                  15m
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <span
                  className="h-6 rounded-md text-[9px] font-medium flex items-center justify-center border"
                  style={{
                    backgroundImage: vars['--lux-btn-secondary-gradient'],
                    borderColor: vars['--lux-border'],
                    color: vars['--lux-text'],
                  }}
                >
                  Snooze
                </span>
                <span
                  className="h-6 rounded-md text-[9px] font-semibold flex items-center justify-center"
                  style={{
                    backgroundImage: vars['--lux-btn-gradient'],
                    color: vars['--lux-primary-ink'],
                  }}
                >
                  Mark Done
                </span>
              </div>
            </div>

            {/* Mobile Quick Input + CTA */}
            <div className="flex items-center gap-1.5">
              <div
                className="flex-1 h-7 rounded-lg border px-2 flex items-center text-[9px]"
                style={{
                  backgroundColor: vars['--lux-input-bg'],
                  borderColor: vars['--lux-border'],
                  color: vars['--lux-muted'],
                }}
              >
                Ask companion AI...
              </div>
              <span
                className="h-7 px-2.5 rounded-lg text-[9px] font-semibold inline-flex items-center"
                style={{
                  backgroundColor: vars['--lux-secondary'],
                  color: vars['--lux-secondary-ink'],
                }}
              >
                Send
              </span>
            </div>
          </div>

          {/* Bottom Mobile Navigation */}
          <div
            className="px-3 py-2 border-t grid grid-cols-4 gap-1 text-center text-[9px] font-medium"
            style={{
              backgroundColor: vars['--lux-bg-secondary'],
              borderColor: vars['--lux-border'],
            }}
          >
            {['Home', 'Tasks', 'Alerts', 'Theme'].map((tab, idx) => (
              <span
                key={tab}
                className="py-1 rounded-md"
                style={
                  idx === 3
                    ? {
                        backgroundColor: vars['--lux-surface-elevated'],
                        color: vars['--lux-primary'],
                      }
                    : { color: vars['--lux-muted'] }
                }
              >
                {tab}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ThemeStudioPanel({
  desktopPref,
  mobilePref,
  customThemes,
  reducedMotion,
  onToggleReducedMotion,
  onPreviewDesktop,
  onSaveDevicePreference,
  onSaveCustomTheme,
  onDeleteCustomTheme,
  onResetAllCustomizations,
  onRestoreDefaultTwelveThemes,
  onImportThemeBundle,
}: ThemeStudioPanelProps) {
  const [activeDeviceTab, setActiveDeviceTab] = useState<ThemeDeviceScope>('desktop');
  const [presetFilter, setPresetFilter] = useState<PresetFilter>('all');

  const [desktopDraft, setDesktopDraft] = useState<DeviceThemePreference>(() => clonePref(desktopPref));
  const [mobileDraft, setMobileDraft] = useState<DeviceThemePreference>(() => clonePref(mobilePref));

  // Raw HEX text input buffers so users can type invalid characters without silent truncation, with clear inline validation
  const [hexDrafts, setHexDrafts] = useState<
    Record<ThemeDeviceScope, Partial<Record<EditableThemeColorKey, string>>>
  >({
    desktop: {},
    mobile: {},
  });
  const [hexErrors, setHexErrors] = useState<
    Record<ThemeDeviceScope, Partial<Record<EditableThemeColorKey, string>>>
  >({
    desktop: {},
    mobile: {},
  });

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Save / Rename / Duplicate inline forms
  const [showSaveCustomForm, setShowSaveCustomForm] = useState(false);
  const [newCustomThemeName, setNewCustomThemeName] = useState('');
  const [renamingPresetId, setRenamingPresetId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Import / Export drawer
  const [showImportExport, setShowImportExport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [parsedImportPreview, setParsedImportPreview] = useState<ParsedThemeImportBundle | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  // In-app destructive action confirmation (replaces browser confirm/alert)
  const [confirmAction, setConfirmAction] = useState<ConfirmActionKind | null>(null);

  // Keep saved props synchronized when parent hydrates/saves externally
  useEffect(() => {
    setDesktopDraft(clonePref(desktopPref));
    setHexDrafts((prev) => ({ ...prev, desktop: {} }));
    setHexErrors((prev) => ({ ...prev, desktop: {} }));
  }, [desktopPref]);

  useEffect(() => {
    setMobileDraft(clonePref(mobilePref));
    setHexDrafts((prev) => ({ ...prev, mobile: {} }));
    setHexErrors((prev) => ({ ...prev, mobile: {} }));
  }, [mobilePref]);

  const savedDesktopResolved = useMemo(
    () => resolveDeviceTheme(desktopPref, customThemes),
    [desktopPref, customThemes],
  );
  const savedMobileResolved = useMemo(
    () => resolveDeviceTheme(mobilePref, customThemes),
    [mobilePref, customThemes],
  );
  const draftDesktopResolved = useMemo(
    () => resolveDeviceTheme(desktopDraft, customThemes),
    [desktopDraft, customThemes],
  );
  const draftMobileResolved = useMemo(
    () => resolveDeviceTheme(mobileDraft, customThemes),
    [mobileDraft, customThemes],
  );

  // Live preview Desktop changes on the actual Web Console canvas ONLY (never Mobile)
  const desktopHasUnsavedChanges = useMemo(
    () => !prefsAreEqual(desktopDraft, desktopPref),
    [desktopDraft, desktopPref],
  );
  const mobileHasUnsavedChanges = useMemo(
    () => !prefsAreEqual(mobileDraft, mobilePref),
    [mobileDraft, mobilePref],
  );

  useEffect(() => {
    if (desktopHasUnsavedChanges) {
      onPreviewDesktop(desktopDraft);
    } else {
      onPreviewDesktop(null);
    }
  }, [desktopDraft, desktopHasUnsavedChanges, onPreviewDesktop]);

  const activeSavedPref = activeDeviceTab === 'desktop' ? desktopPref : mobilePref;
  const activeDraft = activeDeviceTab === 'desktop' ? desktopDraft : mobileDraft;
  const activeResolved =
    activeDeviceTab === 'desktop' ? draftDesktopResolved : draftMobileResolved;
  const activeHasUnsavedChanges =
    activeDeviceTab === 'desktop' ? desktopHasUnsavedChanges : mobileHasUnsavedChanges;
  const activeHexDrafts = hexDrafts[activeDeviceTab];
  const activeHexErrors = hexErrors[activeDeviceTab];
  const activeHasInvalidHex = Object.values(activeHexErrors).some(Boolean);

  const setScopeDraft = (
    scope: ThemeDeviceScope,
    updater: (prev: DeviceThemePreference) => DeviceThemePreference,
  ) => {
    if (scope === 'desktop') {
      setDesktopDraft((prev) => updater(prev));
    } else {
      setMobileDraft((prev) => updater(prev));
    }
  };

  const clearHexDraftErrorsForScope = (scope: ThemeDeviceScope) => {
    setHexDrafts((prev) => ({ ...prev, [scope]: {} }));
    setHexErrors((prev) => ({ ...prev, [scope]: {} }));
  };

  const handleSelectBuiltInOrCustomPreset = (scope: ThemeDeviceScope, presetId: string) => {
    setFeedback(null);
    setErrorMessage(null);
    clearHexDraftErrorsForScope(scope);
    setScopeDraft(scope, () => ({
      selectedThemeId: presetId,
      customColors: {},
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleColorPickerChange = (
    scope: ThemeDeviceScope,
    key: EditableThemeColorKey,
    rawHex: string,
  ) => {
    const normalized = normalizeHexColor(rawHex);
    if (!normalized) return;
    setFeedback(null);
    setErrorMessage(null);
    setHexDrafts((prev) => {
      const nextScope = { ...prev[scope] };
      delete nextScope[key];
      return { ...prev, [scope]: nextScope };
    });
    setHexErrors((prev) => {
      const nextScope = { ...prev[scope] };
      delete nextScope[key];
      return { ...prev, [scope]: nextScope };
    });
    const currentResolved = scope === 'desktop' ? draftDesktopResolved : draftMobileResolved;
    const baseHex = currentResolved.baseEditableColors[key].toUpperCase();
    setScopeDraft(scope, (prev) => {
      const nextColors = { ...prev.customColors };
      if (normalized === baseHex) {
        delete nextColors[key];
      } else {
        nextColors[key] = normalized;
      }
      return {
        ...prev,
        customColors: nextColors,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleHexInputChange = (
    scope: ThemeDeviceScope,
    key: EditableThemeColorKey,
    rawInput: string,
  ) => {
    setFeedback(null);
    setErrorMessage(null);
    setHexDrafts((prev) => ({
      ...prev,
      [scope]: { ...prev[scope], [key]: rawInput },
    }));
    const normalized = normalizeHexColor(rawInput);
    if (!normalized) {
      setHexErrors((prev) => ({
        ...prev,
        [scope]: {
          ...prev[scope],
          [key]: 'Invalid HEX. Enter #RRGGBB (e.g. #D4B46A).',
        },
      }));
      return;
    }

    setHexErrors((prev) => {
      const nextScope = { ...prev[scope] };
      delete nextScope[key];
      return { ...prev, [scope]: nextScope };
    });

    const currentResolved = scope === 'desktop' ? draftDesktopResolved : draftMobileResolved;
    const baseHex = currentResolved.baseEditableColors[key].toUpperCase();
    setScopeDraft(scope, (prev) => {
      const nextColors = { ...prev.customColors };
      if (normalized === baseHex) {
        delete nextColors[key];
      } else {
        nextColors[key] = normalized;
      }
      return {
        ...prev,
        customColors: nextColors,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleResetSingleColor = (scope: ThemeDeviceScope, key: EditableThemeColorKey) => {
    setHexDrafts((prev) => {
      const nextScope = { ...prev[scope] };
      delete nextScope[key];
      return { ...prev, [scope]: nextScope };
    });
    setHexErrors((prev) => {
      const nextScope = { ...prev[scope] };
      delete nextScope[key];
      return { ...prev, [scope]: nextScope };
    });
    setScopeDraft(scope, (prev) => {
      const nextColors = { ...prev.customColors };
      delete nextColors[key];
      return {
        ...prev,
        customColors: nextColors,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleApplyScopeDraft = async (scope: ThemeDeviceScope) => {
    if (Object.values(hexErrors[scope]).some(Boolean)) {
      setErrorMessage('Fix invalid HEX values before saving.');
      return;
    }
    const targetDraft = scope === 'desktop' ? desktopDraft : mobileDraft;
    setBusyAction(`apply:${scope}`);
    setFeedback(null);
    setErrorMessage(null);
    try {
      const cleanPref: DeviceThemePreference = {
        selectedThemeId: targetDraft.selectedThemeId,
        customColors: sanitizeEditableColorsPartial(targetDraft.customColors),
        updatedAt: new Date().toISOString(),
      };
      await onSaveDevicePreference(scope, cleanPref);
      if (scope === 'desktop') {
        onPreviewDesktop(null);
      }
      setFeedback(
        scope === 'desktop'
          ? 'Desktop (Web Console) theme saved independently without altering Mobile.'
          : 'Mobile (Android Companion) theme saved independently without altering Desktop.',
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save theme settings.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDiscardScopeDraft = (scope: ThemeDeviceScope) => {
    clearHexDraftErrorsForScope(scope);
    if (scope === 'desktop') {
      setDesktopDraft(clonePref(desktopPref));
      onPreviewDesktop(null);
    } else {
      setMobileDraft(clonePref(mobilePref));
    }
    setFeedback(null);
    setErrorMessage(null);
  };

  const handleSaveNewCustomTheme = async (applyImmediately: boolean) => {
    const cleanName = newCustomThemeName.trim().slice(0, 60);
    if (!cleanName) {
      setErrorMessage('Please enter a name for the custom theme.');
      return;
    }
    if (customThemes.length >= MAX_CUSTOM_THEMES) {
      setErrorMessage(`Maximum of ${MAX_CUSTOM_THEMES} custom themes reached. Delete an unused preset first.`);
      return;
    }
    if (activeHasInvalidHex) {
      setErrorMessage('Fix invalid HEX colors before saving a custom theme.');
      return;
    }

    setBusyAction('save_custom');
    setFeedback(null);
    setErrorMessage(null);
    try {
      const nowIso = new Date().toISOString();
      const presetId = `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const preset: CustomThemePreset = {
        id: presetId,
        name: cleanName,
        baseThemeId: activeResolved.baseThemeId,
        isDark: activeResolved.isDark,
        colors: { ...activeResolved.editableColors },
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await onSaveCustomTheme(preset, applyImmediately ? activeDeviceTab : undefined);
      setNewCustomThemeName('');
      setShowSaveCustomForm(false);
      setFeedback(
        applyImmediately
          ? `Saved custom theme "${cleanName}" and applied it to ${activeDeviceTab === 'desktop' ? 'Desktop' : 'Mobile'}.`
          : `Saved custom theme "${cleanName}".`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save custom theme.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDuplicateCurrentOrPreset = async (
    sourceName: string,
    sourceBaseThemeId: LuxuryThemeId,
    sourceIsDark: boolean,
    sourceColors: EditableThemeColors,
  ) => {
    if (customThemes.length >= MAX_CUSTOM_THEMES) {
      setErrorMessage(`Maximum of ${MAX_CUSTOM_THEMES} custom themes reached.`);
      return;
    }
    setBusyAction('duplicate_custom');
    setFeedback(null);
    setErrorMessage(null);
    try {
      const nowIso = new Date().toISOString();
      const copyName = `${sourceName.slice(0, 48)} Copy`;
      const preset: CustomThemePreset = {
        id: `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: copyName,
        baseThemeId: sourceBaseThemeId,
        isDark: sourceIsDark,
        colors: { ...sourceColors },
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await onSaveCustomTheme(preset);
      setFeedback(`Duplicated "${sourceName}" as "${copyName}".`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to duplicate theme.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmRename = async (preset: CustomThemePreset) => {
    const clean = renameDraft.trim().slice(0, 60);
    if (!clean) {
      setErrorMessage('Custom theme name cannot be empty.');
      return;
    }
    setBusyAction(`rename:${preset.id}`);
    setErrorMessage(null);
    try {
      await onSaveCustomTheme({
        ...preset,
        name: clean,
        updatedAt: new Date().toISOString(),
      });
      setRenamingPresetId(null);
      setRenameDraft('');
      setFeedback(`Renamed custom theme to "${clean}".`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to rename custom theme.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExecuteConfirmedAction = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setBusyAction('confirm');
    setFeedback(null);
    setErrorMessage(null);
    try {
      if (action.type === 'reset_colors') {
        clearHexDraftErrorsForScope(action.scope);
        const current = action.scope === 'desktop' ? desktopDraft : mobileDraft;
        const resetPref: DeviceThemePreference = {
          selectedThemeId: current.selectedThemeId,
          customColors: {},
          updatedAt: new Date().toISOString(),
        };
        await onSaveDevicePreference(action.scope, resetPref);
        if (action.scope === 'desktop') onPreviewDesktop(null);
        setFeedback(
          `Reset ${action.scope === 'desktop' ? 'Desktop' : 'Mobile'} custom colors to base preset.`,
        );
      } else if (action.type === 'restore_original') {
        clearHexDraftErrorsForScope(action.scope);
        const resolvedForScope =
          action.scope === 'desktop' ? draftDesktopResolved : draftMobileResolved;
        const restoredPref: DeviceThemePreference = {
          selectedThemeId: resolvedForScope.baseThemeId,
          customColors: {},
          updatedAt: new Date().toISOString(),
        };
        await onSaveDevicePreference(action.scope, restoredPref);
        if (action.scope === 'desktop') onPreviewDesktop(null);
        setFeedback(
          `Restored ${action.scope === 'desktop' ? 'Desktop' : 'Mobile'} to original "${resolvedForScope.baseThemeName}".`,
        );
      } else if (action.type === 'reset_all_customizations') {
        clearHexDraftErrorsForScope('desktop');
        clearHexDraftErrorsForScope('mobile');
        await onResetAllCustomizations();
        onPreviewDesktop(null);
        setFeedback('Cleared all Desktop & Mobile color customizations.');
      } else if (action.type === 'restore_default_12') {
        clearHexDraftErrorsForScope('desktop');
        clearHexDraftErrorsForScope('mobile');
        await onRestoreDefaultTwelveThemes();
        onPreviewDesktop(null);
        setFeedback('Restored default 12 Luxury Themes and reset Desktop & Mobile to Luxury Obsidian.');
      } else if (action.type === 'delete_custom_theme') {
        await onDeleteCustomTheme(action.preset.id);
        setFeedback(`Deleted custom theme "${action.preset.name}".`);
      }
      setConfirmAction(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadExportJson = () => {
    const json = exportThemeStudioJson({
      desktop: desktopPref,
      mobile: mobilePref,
      customThemes,
    });
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `whatsapp-personal-ai-themes-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setFeedback('Exported Desktop, Mobile, and Custom Theme presets as JSON.');
  };

  const handleCopyExportJson = () => {
    if (typeof navigator === 'undefined') return;
    const json = exportThemeStudioJson({
      desktop: desktopPref,
      mobile: mobilePref,
      customThemes,
    });
    void navigator.clipboard?.writeText(json).then(() => {
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    });
  };

  const handleValidateImportText = (raw: string) => {
    setImportText(raw);
    if (!raw.trim()) {
      setImportError(null);
      setParsedImportPreview(null);
      return;
    }
    const result = validateAndParseThemeImportJson(raw);
    if (result.ok === false) {
      setImportError(result.error);
      setParsedImportPreview(null);
    } else {
      setImportError(null);
      setParsedImportPreview(result.value);
    }
  };

  const handleImportFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 65_536) {
      setImportError('Selected JSON file exceeds the 64 KB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      handleValidateImportText(content);
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleApplyImportBundle = async () => {
    if (!parsedImportPreview) return;
    setBusyAction('apply_import');
    setFeedback(null);
    setErrorMessage(null);
    try {
      await onImportThemeBundle(parsedImportPreview);
      setImportText('');
      setParsedImportPreview(null);
      setImportError(null);
      setShowImportExport(false);
      setFeedback('Imported theme configuration and synced to Firestore.');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to apply imported theme bundle.');
    } finally {
      setBusyAction(null);
    }
  };

  const filteredBuiltInThemes = useMemo(
    () =>
      LUXURY_THEMES.filter((preset) => {
        if (presetFilter === 'custom') return false;
        if (presetFilter === 'dark') return preset.isDark;
        if (presetFilter === 'light') return !preset.isDark;
        return true;
      }),
    [presetFilter],
  );

  const filteredCustomThemes = useMemo(
    () =>
      customThemes.filter((preset) => {
        if (presetFilter === 'dark') return preset.isDark;
        if (presetFilter === 'light') return !preset.isDark;
        return true;
      }),
    [customThemes, presetFilter],
  );

  return (
    <section aria-label="Theme Studio" className="lux-card p-6 space-y-6">
      {/* Header & Top Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b lux-border pb-5">
        <div className="flex items-start gap-3">
          <Palette className="h-5 w-5 shrink-0 mt-0.5" style={{ color: 'var(--lux-primary)' }} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-semibold lux-text">
                Theme Studio · Independent Desktop &amp; Mobile Customization
              </h2>
              <span
                className="text-[11px] font-mono px-2 py-0.5 rounded-md border lux-border lux-surface-elevated"
                style={{ color: 'var(--lux-primary)' }}
              >
                8-Color Engine · 12 Luxury Themes
              </span>
            </div>
            <p className="text-sm lux-muted mt-1">
              Customize Web Console (Desktop) and Android Companion (Mobile) separately with per-device 8-color controls, custom presets, and JSON backup.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowImportExport((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
              showImportExport
                ? 'lux-nav-active lux-accent border-[var(--lux-primary)]'
                : 'lux-btn-secondary'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import / Export JSON</span>
          </button>

          <button
            type="button"
            onClick={() => void onToggleReducedMotion()}
            className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--lux-primary)' }} />
            <span>Motion: {reducedMotion ? 'Reduced' : 'Refined'}</span>
          </button>
        </div>
      </div>

      {/* Independent Device Summary Strip & Navigation Tabs */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3" role="tablist" aria-label="Device Theme Studio Tabs">
        <button
          type="button"
          role="tab"
          aria-selected={activeDeviceTab === 'desktop'}
          onClick={() => {
            setActiveDeviceTab('desktop');
            setConfirmAction(null);
          }}
          className={`rounded-xl border p-4 text-left transition-all flex items-center justify-between gap-3 ${
            activeDeviceTab === 'desktop'
              ? 'lux-surface-elevated'
              : 'lux-surface lux-card-hover opacity-90'
          }`}
          style={
            activeDeviceTab === 'desktop'
              ? { borderColor: 'var(--lux-primary)' }
              : undefined
          }
        >
          <div className="flex items-start gap-3 min-w-0">
            <div
              className="h-9 w-9 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                backgroundColor: savedDesktopResolved.editableColors.bgSecondary,
                borderColor: savedDesktopResolved.editableColors.borderSubtle,
              }}
            >
              <Laptop className="h-4 w-4" style={{ color: savedDesktopResolved.editableColors.accentPrimary }} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-sm font-semibold lux-text">
                  A. Laptop / Desktop Studio
                </span>
                {activeDeviceTab === 'desktop' && (
                  <span
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--lux-info-soft)',
                      color: 'var(--lux-primary)',
                    }}
                  >
                    Editing
                  </span>
                )}
              </div>
              <p className="text-xs lux-muted truncate mt-0.5">
                Web Console · Active: {savedDesktopResolved.themeName}
                {savedDesktopResolved.hasColorOverrides
                  ? ` (+${savedDesktopResolved.modifiedKeys.length} colors)`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0" aria-hidden="true">
            {EDITABLE_THEME_COLOR_KEYS.slice(0, 6).map((k) => (
              <span
                key={k}
                className="h-3.5 w-2.5 rounded-sm border"
                style={{
                  backgroundColor: draftDesktopResolved.editableColors[k],
                  borderColor: 'var(--lux-border)',
                }}
              />
            ))}
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeDeviceTab === 'mobile'}
          onClick={() => {
            setActiveDeviceTab('mobile');
            setConfirmAction(null);
          }}
          className={`rounded-xl border p-4 text-left transition-all flex items-center justify-between gap-3 ${
            activeDeviceTab === 'mobile'
              ? 'lux-surface-elevated'
              : 'lux-surface lux-card-hover opacity-90'
          }`}
          style={
            activeDeviceTab === 'mobile'
              ? { borderColor: 'var(--lux-primary)' }
              : undefined
          }
        >
          <div className="flex items-start gap-3 min-w-0">
            <div
              className="h-9 w-9 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                backgroundColor: savedMobileResolved.editableColors.bgSecondary,
                borderColor: savedMobileResolved.editableColors.borderSubtle,
              }}
            >
              <Smartphone className="h-4 w-4" style={{ color: savedMobileResolved.editableColors.accentPrimary }} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-sm font-semibold lux-text">
                  B. Mobile / Android Studio
                </span>
                {activeDeviceTab === 'mobile' && (
                  <span
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--lux-info-soft)',
                      color: 'var(--lux-primary)',
                    }}
                  >
                    Editing
                  </span>
                )}
              </div>
              <p className="text-xs lux-muted truncate mt-0.5">
                Android Companion · Active: {savedMobileResolved.themeName}
                {savedMobileResolved.hasColorOverrides
                  ? ` (+${savedMobileResolved.modifiedKeys.length} colors)`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0" aria-hidden="true">
            {EDITABLE_THEME_COLOR_KEYS.slice(0, 6).map((k) => (
              <span
                key={k}
                className="h-3.5 w-2.5 rounded-sm border"
                style={{
                  backgroundColor: draftMobileResolved.editableColors[k],
                  borderColor: 'var(--lux-border)',
                }}
              />
            ))}
          </div>
        </button>
      </div>

      {/* Collapsible Import / Export Theme Presets Panel */}
      {showImportExport && (
        <div className="rounded-xl border lux-border lux-surface-elevated p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold lux-text">
                Import &amp; Export Theme Studio JSON
              </h3>
              <p className="text-xs lux-muted">
                Export Desktop, Mobile, and custom themes together, or import a validated JSON file or snippet.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadExportJson}
                className="lux-btn-primary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download JSON</span>
              </button>
              <button
                type="button"
                onClick={handleCopyExportJson}
                className="lux-btn-secondary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{copiedJson ? 'Copied' : 'Copy JSON'}</span>
              </button>
              <button
                type="button"
                onClick={() => importFileInputRef.current?.click()}
                className="lux-btn-secondary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Load .json File</span>
              </button>
              <input
                ref={importFileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFileChange}
                className="sr-only"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="theme-import-json" className="block text-xs font-medium lux-muted">
              Paste exported Theme Studio JSON to validate and preview before importing:
            </label>
            <textarea
              id="theme-import-json"
              rows={4}
              value={importText}
              onChange={(e) => handleValidateImportText(e.target.value)}
              placeholder='{"desktop": {"selectedThemeId": "luxury_obsidian", "customColors": {}}, "mobile": {"selectedThemeId": "midnight_sapphire", "customColors": {}}, "customThemes": []}'
              className="w-full rounded-lg border lux-border lux-input px-3 py-2 text-xs font-mono"
            />
            {importError && (
              <p role="alert" className="text-xs font-medium" style={{ color: 'var(--lux-danger)' }}>
                {importError}
              </p>
            )}
            {parsedImportPreview && (
              <div
                className="rounded-lg border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 lux-surface"
                style={{ borderColor: 'var(--lux-success)' }}
              >
                <div className="text-xs space-y-0.5">
                  <p className="font-semibold" style={{ color: 'var(--lux-success)' }}>
                    Validated Theme Bundle Ready
                  </p>
                  <p className="lux-muted">
                    Desktop: {parsedImportPreview.desktop ? parsedImportPreview.desktop.selectedThemeId : 'Unchanged'} · Mobile:{' '}
                    {parsedImportPreview.mobile ? parsedImportPreview.mobile.selectedThemeId : 'Unchanged'} · Custom Presets:{' '}
                    {parsedImportPreview.customThemes.length}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleApplyImportBundle()}
                  className="lux-btn-primary inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-semibold shrink-0 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{busyAction === 'apply_import' ? 'Importing...' : 'Apply Imported Bundle'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Feedback / Error / In-App Confirmation Banners */}
      {feedback && (
        <div
          role="status"
          className="rounded-xl border p-3.5 flex items-center justify-between gap-3 lux-surface-elevated"
          style={{ borderColor: 'var(--lux-success)' }}
        >
          <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--lux-success)' }}>
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className="lux-muted hover:text-[var(--lux-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div role="alert" className="rounded-xl lux-alert-danger p-3.5 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {confirmAction && (
        <div
          role="alertdialog"
          aria-label="Confirm theme studio action"
          className="rounded-xl border p-4 lux-surface-elevated flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{ borderColor: 'var(--lux-warning)' }}
        >
          <div className="flex items-start gap-2.5 text-xs">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" style={{ color: 'var(--lux-warning)' }} />
            <div className="space-y-0.5">
              <p className="font-semibold lux-text">
                {confirmAction.type === 'reset_colors' &&
                  `Reset ${confirmAction.scope === 'desktop' ? 'Desktop' : 'Mobile'} custom colors?`}
                {confirmAction.type === 'restore_original' &&
                  `Restore original unmodified theme for ${confirmAction.scope === 'desktop' ? 'Desktop' : 'Mobile'}?`}
                {confirmAction.type === 'reset_all_customizations' &&
                  'Reset all Desktop & Mobile color customizations?'}
                {confirmAction.type === 'restore_default_12' &&
                  'Restore Default 12 Luxury Themes and remove all custom themes?'}
                {confirmAction.type === 'delete_custom_theme' &&
                  `Delete custom theme "${confirmAction.preset.name}"?`}
              </p>
              <p className="lux-muted">
                {confirmAction.type === 'restore_default_12'
                  ? 'This deletes all user-created custom presets from Firestore and resets both Web Console and Android Companion to Luxury Obsidian.'
                  : confirmAction.type === 'reset_all_customizations'
                    ? 'Both Desktop and Mobile revert to unmodified Luxury Obsidian. Your saved custom presets will be preserved.'
                    : confirmAction.type === 'delete_custom_theme'
                      ? 'Any device currently using this custom preset will switch back to its underlying built-in luxury theme.'
                      : 'This clears custom color overrides on the selected device only.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busyAction === 'confirm'}
              onClick={() => void handleExecuteConfirmedAction()}
              className="lux-btn-danger h-8 px-3.5 rounded-lg text-xs font-semibold disabled:opacity-50"
            >
              {busyAction === 'confirm' ? 'Working...' : 'Confirm'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction(null)}
              className="lux-btn-secondary h-8 px-3 rounded-lg text-xs font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Unsaved Draft Bar for Active Device */}
      {activeHasUnsavedChanges && (
        <div
          role="status"
          className="rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 lux-surface-elevated"
          style={{ borderColor: 'var(--lux-primary)' }}
        >
          <div className="text-xs space-y-0.5">
            <p className="font-semibold lux-text">
              {activeDeviceTab === 'desktop'
                ? 'Live Previewing Unsaved Desktop Theme'
                : 'Previewing Unsaved Mobile Companion Theme'}
            </p>
            <p className="lux-muted">
              {activeDeviceTab === 'desktop'
                ? `Saved Web Console theme remains ${savedDesktopResolved.themeName}. Mobile (${savedMobileResolved.themeName}) is untouched.`
                : `Saved Android Companion theme remains ${savedMobileResolved.themeName}. Desktop (${savedDesktopResolved.themeName}) is untouched.`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busyAction !== null || activeHasInvalidHex}
              onClick={() => void handleApplyScopeDraft(activeDeviceTab)}
              className="lux-btn-primary inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-xs font-semibold disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              <span>
                {busyAction === `apply:${activeDeviceTab}`
                  ? 'Saving...'
                  : activeDeviceTab === 'desktop'
                    ? 'Save Desktop Theme'
                    : 'Save Mobile Theme'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleDiscardScopeDraft(activeDeviceTab)}
              className="lux-btn-secondary h-9 px-3.5 rounded-lg text-xs font-medium"
            >
              Discard Draft
            </button>
          </div>
        </div>
      )}

      {/* Main Split Workspace: Left Controls (8-Color Studio) + Right Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: 8-Color Customization + Actions */}
        <div className="xl:col-span-7 space-y-4">
          <div className="rounded-xl border lux-border lux-surface-elevated p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b lux-border pb-3">
              <div>
                <h3 className="font-display text-sm font-semibold lux-text">
                  {activeDeviceTab === 'desktop'
                    ? 'Desktop 8-Color Studio (Web Console Only)'
                    : 'Mobile 8-Color Studio (Android Companion Only)'}
                </h3>
                <p className="text-xs lux-muted mt-0.5">
                  Editing <span className="font-semibold lux-text">{activeResolved.themeName}</span>
                  {activeResolved.hasColorOverrides
                    ? ` · ${activeResolved.modifiedKeys.length} custom override(s)`
                    : ' · Original preset colors'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowSaveCustomForm((v) => !v)}
                  className="lux-btn-secondary inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Save Custom Theme</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void handleDuplicateCurrentOrPreset(
                      activeResolved.themeName,
                      activeResolved.baseThemeId,
                      activeResolved.isDark,
                      activeResolved.editableColors,
                    )
                  }
                  className="lux-btn-secondary inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium disabled:opacity-50"
                >
                  <CopyPlus className="h-3.5 w-3.5" />
                  <span>Duplicate</span>
                </button>
              </div>
            </div>

            {showSaveCustomForm && (
              <div className="rounded-lg border lux-border lux-surface p-3 space-y-2.5">
                <label htmlFor="custom-theme-name-input" className="block text-xs font-medium lux-text">
                  Save current {activeDeviceTab === 'desktop' ? 'Desktop' : 'Mobile'} 8-color palette as Custom Preset
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="custom-theme-name-input"
                    type="text"
                    maxLength={60}
                    value={newCustomThemeName}
                    onChange={(e) => setNewCustomThemeName(e.target.value)}
                    placeholder="e.g. Executive Night Gold"
                    className="flex-1 h-9 rounded-lg border lux-border lux-input px-3 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleSaveNewCustomTheme(true)}
                    className="lux-btn-primary inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold shrink-0 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Save &amp; Apply to {activeDeviceTab === 'desktop' ? 'Desktop' : 'Mobile'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* 8 Color Pickers + Manual HEX Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {EDITABLE_THEME_COLOR_META.map((meta) => {
                const resolvedHex = activeResolved.editableColors[meta.key];
                const baseHex = activeResolved.baseEditableColors[meta.key];
                const isModified = resolvedHex.toUpperCase() !== baseHex.toUpperCase();
                const textValue = activeHexDrafts[meta.key] ?? resolvedHex;
                const fieldError = activeHexErrors[meta.key];

                return (
                  <div
                    key={`${activeDeviceTab}-${meta.key}`}
                    className="rounded-lg border p-3 space-y-2 lux-surface"
                    style={
                      fieldError
                        ? { borderColor: 'var(--lux-danger)' }
                        : isModified
                          ? { borderColor: 'var(--lux-primary)' }
                          : undefined
                    }
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold lux-text truncate">
                            {meta.label}
                          </span>
                          {isModified && (
                            <span
                              className="text-[9px] font-mono px-1.5 py-0.5 rounded"
                              style={{
                                backgroundColor: 'var(--lux-info-soft)',
                                color: 'var(--lux-primary)',
                              }}
                            >
                              Edited
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] lux-muted truncate">{meta.description}</p>
                      </div>

                      {isModified && (
                        <button
                          type="button"
                          title={`Reset ${meta.label} to ${baseHex}`}
                          onClick={() => handleResetSingleColor(activeDeviceTab, meta.key)}
                          className="text-[11px] font-medium lux-accent hover:underline inline-flex items-center gap-1 shrink-0"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Reset</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="relative inline-flex items-center shrink-0 cursor-pointer">
                        <span className="sr-only">Pick {meta.label}</span>
                        <input
                          type="color"
                          aria-label={`${activeDeviceTab} ${meta.label} color picker`}
                          value={resolvedHex}
                          onChange={(e) =>
                            handleColorPickerChange(activeDeviceTab, meta.key, e.target.value)
                          }
                          className="h-8 w-10 rounded-md border lux-border cursor-pointer bg-transparent p-0.5"
                        />
                      </label>

                      <input
                        type="text"
                        aria-label={`${activeDeviceTab} ${meta.label} HEX value`}
                        value={textValue}
                        maxLength={9}
                        onChange={(e) =>
                          handleHexInputChange(activeDeviceTab, meta.key, e.target.value)
                        }
                        placeholder="#000000"
                        className="flex-1 h-8 rounded-md border lux-border lux-input px-2.5 text-xs font-mono uppercase"
                      />

                      <span
                        title={`Base theme color: ${baseHex}`}
                        className="h-6 w-6 rounded-md border shrink-0"
                        style={{
                          backgroundColor: resolvedHex,
                          borderColor: 'var(--lux-border-strong)',
                        }}
                      />
                    </div>

                    {fieldError && (
                      <p className="text-[10px] font-medium" style={{ color: 'var(--lux-danger)' }}>
                        {fieldError}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Active Device Save & Recovery Controls */}
            <div className="pt-2 border-t lux-border flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null || activeHasInvalidHex || !activeHasUnsavedChanges}
                  onClick={() => void handleApplyScopeDraft(activeDeviceTab)}
                  className="lux-btn-primary inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold disabled:opacity-45"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>
                    Apply to {activeDeviceTab === 'desktop' ? 'Desktop' : 'Mobile'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={
                    busyAction !== null ||
                    Object.keys(activeDraft.customColors).length === 0
                  }
                  onClick={() =>
                    setConfirmAction({ type: 'reset_colors', scope: activeDeviceTab })
                  }
                  className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-45"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Colors</span>
                </button>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    setConfirmAction({ type: 'restore_original', scope: activeDeviceTab })
                  }
                  className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-45"
                >
                  <span>Restore Original Theme</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmAction({ type: 'reset_all_customizations' })}
                  className="lux-btn-secondary h-8 px-2.5 rounded-lg text-[11px] font-medium"
                >
                  Reset All Customizations
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmAction({ type: 'restore_default_12' })}
                  className="lux-btn-secondary h-8 px-2.5 rounded-lg text-[11px] font-medium"
                  style={{ color: 'var(--lux-danger)' }}
                >
                  Restore Default 12 Luxury Themes
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Device-Specific Live Preview */}
        <div className="xl:col-span-5 space-y-3">
          <div className="rounded-xl border lux-border lux-surface-elevated p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold lux-text">
                  {activeDeviceTab === 'desktop'
                    ? 'Live Desktop Workspace Preview'
                    : 'Realistic Mobile Companion Preview'}
                </h3>
                <p className="text-xs lux-muted">
                  {activeDeviceTab === 'desktop'
                    ? 'Previewing Web Console sidebar, cards, charts, inputs, buttons, and table.'
                    : 'Previewing Android Companion header, dashboard cards, tasks, reminder panel, and bottom nav.'}
                </p>
              </div>
            </div>

            {activeDeviceTab === 'desktop' ? (
              <DesktopLivePreview resolved={draftDesktopResolved} />
            ) : (
              <MobileLivePreview resolved={draftMobileResolved} />
            )}
          </div>
        </div>
      </div>

      {/* Custom Themes Library + 12 Luxury Themes Grid for Active Device */}
      <div className="space-y-4 pt-2 border-t lux-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold lux-text">
              {activeDeviceTab === 'desktop'
                ? 'Choose Base or Custom Theme for Desktop'
                : 'Choose Base or Custom Theme for Mobile'}
            </h3>
            <p className="text-xs lux-muted">
              Selecting a theme here updates only{' '}
              <span className="font-semibold lux-text">
                {activeDeviceTab === 'desktop' ? 'Laptop / Desktop (Web Console)' : 'Mobile / Android Companion'}
              </span>
              .
            </p>
          </div>

          <div className="inline-flex items-center p-1 rounded-lg border lux-border lux-surface-elevated self-start sm:self-auto">
            {([
              { id: 'all', label: `All (${LUXURY_THEMES.length + customThemes.length})` },
              {
                id: 'dark',
                label: `Dark (${LUXURY_THEMES.filter((t) => t.isDark).length + customThemes.filter((c) => c.isDark).length})`,
              },
              {
                id: 'light',
                label: `Light (${LUXURY_THEMES.filter((t) => !t.isDark).length + customThemes.filter((c) => !c.isDark).length})`,
              },
              { id: 'custom', label: `Custom (${customThemes.length})` },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPresetFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  presetFilter === tab.id
                    ? 'lux-nav-active lux-accent'
                    : 'lux-muted hover:text-[var(--lux-text)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* User Saved Custom Themes */}
        {filteredCustomThemes.length > 0 && (
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider lux-muted">
              Saved Custom Themes ({filteredCustomThemes.length}/{MAX_CUSTOM_THEMES})
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {filteredCustomThemes.map((preset) => {
                const isSelectedInDraft = activeDraft.selectedThemeId === preset.id;
                const isSavedActive = activeSavedPref.selectedThemeId === preset.id;
                const baseName =
                  LUXURY_THEMES.find((t) => t.id === preset.baseThemeId)?.name ?? preset.baseThemeId;

                return (
                  <div
                    key={preset.id}
                    className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-all ${
                      isSelectedInDraft ? 'lux-surface-elevated' : 'lux-surface lux-card-hover'
                    }`}
                    style={isSelectedInDraft ? { borderColor: 'var(--lux-primary)' } : undefined}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectBuiltInOrCustomPreset(activeDeviceTab, preset.id)}
                      className="text-left space-y-2 w-full"
                    >
                      <div
                        className="h-14 rounded-lg border p-2 flex items-center justify-between"
                        style={{
                          background: `linear-gradient(135deg, ${preset.colors.bgPrimary} 0%, ${preset.colors.bgSecondary} 55%, ${preset.colors.surfaceElevated} 100%)`,
                          borderColor: preset.colors.borderSubtle,
                        }}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-4 w-4 rounded-md border"
                            style={{
                              backgroundColor: preset.colors.surfaceCard,
                              borderColor: preset.colors.accentPrimary,
                            }}
                          />
                          <span
                            className="text-[10px] font-semibold"
                            style={{ color: preset.colors.textPrimary }}
                          >
                            {preset.isDark ? 'Dark' : 'Light'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <span
                            className="h-3 w-3 rounded-full"
                            style={{ backgroundColor: preset.colors.accentPrimary }}
                          />
                          <span
                            className="h-3 w-3 rounded-full"
                            style={{ backgroundColor: preset.colors.accentSecondary }}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-semibold lux-text truncate">
                            {preset.name}
                          </span>
                          {isSavedActive && (
                            <span className="text-[10px] font-mono font-semibold" style={{ color: 'var(--lux-success)' }}>
                              Active
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] lux-muted truncate">Base: {baseName}</p>
                      </div>
                    </button>

                    {renamingPresetId === preset.id ? (
                      <div className="flex items-center gap-1.5 pt-1 border-t lux-border">
                        <input
                          type="text"
                          value={renameDraft}
                          maxLength={60}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          aria-label="New custom theme name"
                          className="flex-1 h-7 rounded-md border lux-border lux-input px-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleConfirmRename(preset)}
                          className="lux-btn-primary h-7 px-2 rounded-md text-[11px] font-semibold"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingPresetId(null);
                            setRenameDraft('');
                          }}
                          className="lux-btn-secondary h-7 px-2 rounded-md text-[11px]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-1.5 pt-2 border-t lux-border">
                        <div className="flex items-center gap-0.5">
                          {EDITABLE_THEME_COLOR_KEYS.map((k) => (
                            <span
                              key={k}
                              title={`${k}: ${preset.colors[k]}`}
                              className="h-3 w-3 rounded-sm border"
                              style={{
                                backgroundColor: preset.colors[k],
                                borderColor: preset.isDark
                                  ? 'rgba(255,255,255,0.18)'
                                  : 'rgba(0,0,0,0.18)',
                              }}
                            />
                          ))}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            title="Rename custom theme"
                            onClick={() => {
                              setRenamingPresetId(preset.id);
                              setRenameDraft(preset.name);
                            }}
                            className="lux-btn-secondary h-7 w-7 rounded-md inline-flex items-center justify-center"
                          >
                            <Edit3 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Duplicate custom theme"
                            onClick={() =>
                              void handleDuplicateCurrentOrPreset(
                                preset.name,
                                preset.baseThemeId,
                                preset.isDark,
                                preset.colors,
                              )
                            }
                            className="lux-btn-secondary h-7 w-7 rounded-md inline-flex items-center justify-center"
                          >
                            <CopyPlus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Delete custom theme"
                            onClick={() =>
                              setConfirmAction({ type: 'delete_custom_theme', preset })
                            }
                            className="lux-btn-secondary h-7 w-7 rounded-md inline-flex items-center justify-center"
                            style={{ color: 'var(--lux-danger)' }}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {presetFilter === 'custom' && filteredCustomThemes.length === 0 && (
          <div className="rounded-xl border border-dashed lux-border p-6 text-center text-xs lux-muted">
            No custom themes saved yet. Adjust the 8 colors above and click <strong>Save Custom Theme</strong> to create one.
          </div>
        )}

        {/* 12 Distinct Luxury Themes Grid */}
        {filteredBuiltInThemes.length > 0 && (
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider lux-muted">
              12 Built-In Luxury Themes
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {filteredBuiltInThemes.map((preset) => {
                const isSelectedInDraft = activeDraft.selectedThemeId === preset.id;
                const isSavedActive = activeSavedPref.selectedThemeId === preset.id;
                const p = preset.palette;
                const swatches = [
                  { hex: p.bgPrimary, role: 'Primary Bg' },
                  { hex: p.bgSecondary, role: 'Sidebar / Nav' },
                  { hex: p.surfaceCard, role: 'Card Surface' },
                  { hex: p.surfaceElevated, role: 'Elevated Modal' },
                  { hex: p.accentPrimary, role: 'Primary Accent' },
                  { hex: p.accentSecondary, role: 'Secondary Accent' },
                  { hex: p.borderSubtle, role: 'Subtle Border' },
                  { hex: p.textPrimary, role: 'Primary Text' },
                ];

                return (
                  <div
                    key={preset.id}
                    className={`rounded-xl border p-3 flex flex-col justify-between gap-3 transition-all ${
                      isSelectedInDraft || isSavedActive
                        ? 'lux-surface-elevated'
                        : 'lux-surface lux-card-hover'
                    }`}
                    style={
                      isSelectedInDraft || isSavedActive
                        ? { borderColor: 'var(--lux-primary)' }
                        : undefined
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectBuiltInOrCustomPreset(activeDeviceTab, preset.id)}
                      className="text-left space-y-2.5 w-full focus:outline-none"
                    >
                      <div
                        className="h-20 w-full rounded-lg border p-1.5 flex gap-1.5 overflow-hidden"
                        style={{
                          backgroundImage: preset.gradientPreview,
                          borderColor: p.borderSubtle,
                        }}
                      >
                        <div
                          className="w-7 rounded-md p-1 flex flex-col justify-between border shrink-0"
                          style={{
                            backgroundColor: p.bgSecondary,
                            borderColor: p.borderSubtle,
                          }}
                        >
                          <div className="space-y-1">
                            <span
                              className="block h-1.5 w-full rounded-sm"
                              style={{ backgroundColor: p.accentPrimary }}
                            />
                            <span
                              className="block h-1 w-4/5 rounded-sm opacity-50"
                              style={{ backgroundColor: p.textSecondary }}
                            />
                          </div>
                          <span
                            className="block h-1.5 w-full rounded-sm"
                            style={{ backgroundColor: p.accentSecondary }}
                          />
                        </div>

                        <div className="flex-1 flex flex-col justify-between gap-1.5 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className="h-1.5 w-12 rounded-sm"
                              style={{ backgroundColor: p.textPrimary }}
                            />
                            <span
                              className="text-[9px] font-mono px-1.5 py-0.5 rounded border"
                              style={{
                                backgroundColor: p.surfaceElevated,
                                color: p.accentPrimary,
                                borderColor: p.borderSubtle,
                              }}
                            >
                              {preset.isDark ? 'Dark' : 'Light'}
                            </span>
                          </div>
                          <div
                            className="rounded-md p-1.5 flex items-center justify-between gap-1 border"
                            style={{
                              backgroundColor: p.surfaceCard,
                              borderColor: p.borderSubtle,
                            }}
                          >
                            <span
                              className="h-1.5 w-10 rounded-sm"
                              style={{ backgroundColor: p.textPrimary }}
                            />
                            <span
                              className="h-3 w-5 rounded-sm"
                              style={{ backgroundColor: p.accentPrimary }}
                            />
                          </div>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-semibold lux-text truncate">
                            {preset.name}
                          </span>
                          {isSavedActive && (
                            <span
                              className="text-[10px] font-mono font-semibold shrink-0"
                              style={{ color: 'var(--lux-success)' }}
                            >
                              {activeDeviceTab === 'desktop' ? 'Desktop' : 'Mobile'}
                            </span>
                          )}
                          {!isSavedActive && isSelectedInDraft && (
                            <span
                              className="text-[10px] font-mono font-semibold shrink-0"
                              style={{ color: 'var(--lux-primary)' }}
                            >
                              Draft
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] lux-muted mt-0.5 line-clamp-2">
                          {preset.subtitle}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t lux-border">
                      <div className="flex items-center gap-0.5">
                        {swatches.map((sw) => (
                          <span
                            key={sw.role}
                            title={`${sw.role}: ${sw.hex}`}
                            className="h-3.5 w-3.5 rounded-sm border"
                            style={{
                              backgroundColor: sw.hex,
                              borderColor: preset.isDark
                                ? 'rgba(255,255,255,0.18)'
                                : 'rgba(0,0,0,0.18)',
                            }}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title={`Duplicate ${preset.name}`}
                          onClick={() =>
                            void handleDuplicateCurrentOrPreset(
                              preset.name,
                              preset.id,
                              preset.isDark,
                              {
                                bgPrimary: p.bgPrimary,
                                bgSecondary: p.bgSecondary,
                                surfaceCard: p.surfaceCard,
                                surfaceElevated: p.surfaceElevated,
                                accentPrimary: p.accentPrimary,
                                accentSecondary: p.accentSecondary,
                                borderSubtle: p.borderSubtle,
                                textPrimary: p.textPrimary,
                              },
                            )
                          }
                          className="lux-btn-secondary h-7 w-7 rounded-md inline-flex items-center justify-center"
                        >
                          <CopyPlus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={
                            busyAction !== null ||
                            (isSavedActive && Object.keys(activeSavedPref.customColors).length === 0)
                          }
                          onClick={() =>
                            void onSaveDevicePreference(activeDeviceTab, {
                              selectedThemeId: preset.id,
                              customColors: {},
                              updatedAt: new Date().toISOString(),
                            }).then(() => {
                              if (activeDeviceTab === 'desktop') onPreviewDesktop(null);
                              clearHexDraftErrorsForScope(activeDeviceTab);
                              setFeedback(
                                `Applied "${preset.name}" to ${activeDeviceTab === 'desktop' ? 'Desktop (Web Console)' : 'Mobile (Android Companion)'}.`,
                              );
                            })
                          }
                          className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors ${
                            isSavedActive && Object.keys(activeSavedPref.customColors).length === 0
                              ? 'lux-surface-interactive lux-muted opacity-70 cursor-default'
                              : 'lux-btn-primary'
                          }`}
                        >
                          {isSavedActive && Object.keys(activeSavedPref.customColors).length === 0
                            ? 'Active'
                            : 'Apply'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
