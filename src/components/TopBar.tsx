import { LogOut, Menu, Palette, PauseCircle, PlayCircle, RefreshCw, Sparkles } from 'lucide-react';
import { NAVIGATION_ITEMS } from '../data/navigation';
import { LUXURY_THEMES, type LuxuryThemeId, type NavSectionId } from '../types/system';

interface TopBarProps {
  activeSection: NavSectionId;
  onOpenMobileMenu: () => void;
  theme: LuxuryThemeId;
  onSelectTheme: (theme: LuxuryThemeId) => void;
  desktopCustomActive?: boolean;
  onOpenThemeSettings?: () => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  emergencyPause: boolean;
  onToggleEmergencyPause: () => void;
  pauseUpdating: boolean;
  onRefreshStatus: () => void;
  isRefreshing: boolean;
  userEmail: string | null;
  onSignOut: () => void;
}

export function TopBar({
  activeSection,
  onOpenMobileMenu,
  theme,
  onSelectTheme,
  desktopCustomActive = false,
  onOpenThemeSettings,
  reducedMotion,
  onToggleReducedMotion,
  emergencyPause,
  onToggleEmergencyPause,
  pauseUpdating,
  onRefreshStatus,
  isRefreshing,
  userEmail,
  onSignOut,
}: TopBarProps) {
  const currentNav = NAVIGATION_ITEMS.find((item) => item.id === activeSection);
  const darkThemes = LUXURY_THEMES.filter((t) => t.isDark);
  const lightThemes = LUXURY_THEMES.filter((t) => !t.isDark);

  return (
    <header className="sticky top-0 z-30 h-16 lux-topbar border-b lux-border px-4 sm:px-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg border lux-border lux-text hover:bg-[var(--lux-surface-interactive)] shrink-0"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="hidden sm:inline lux-muted whitespace-nowrap">
            Workspace
          </span>
          <span className="hidden sm:inline lux-muted opacity-50" aria-hidden="true">
            /
          </span>
          <h1 className="font-display font-semibold lux-text truncate">
            {currentNav?.label ?? 'Dashboard'}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        {userEmail && (
          <span className="hidden xl:inline text-xs font-mono-tabular lux-muted max-w-[180px] truncate">
            {userEmail}
          </span>
        )}

        <div className="hidden sm:flex items-center gap-1.5 h-10 px-2.5 rounded-lg border lux-border lux-surface-elevated">
          <Palette className="h-3.5 w-3.5 lux-accent shrink-0" />
          <select
            aria-label="Select desktop luxury theme"
            value={theme}
            onChange={(e) => onSelectTheme(e.target.value as LuxuryThemeId)}
            className="bg-transparent text-xs font-medium lux-text focus:outline-none cursor-pointer pr-1"
          >
            <optgroup
              label="Dark Gradient Themes"
              style={{ backgroundColor: 'var(--lux-surface)', color: 'var(--lux-text)' }}
            >
              {darkThemes.map((t) => (
                <option
                  key={t.id}
                  value={t.id}
                  style={{
                    backgroundColor: 'var(--lux-surface)',
                    color: 'var(--lux-text)',
                  }}
                >
                  {t.name}
                </option>
              ))}
            </optgroup>
            <optgroup
              label="Light Gradient Themes"
              style={{ backgroundColor: 'var(--lux-surface)', color: 'var(--lux-text)' }}
            >
              {lightThemes.map((t) => (
                <option
                  key={t.id}
                  value={t.id}
                  style={{
                    backgroundColor: 'var(--lux-surface)',
                    color: 'var(--lux-text)',
                  }}
                >
                  {t.name}
                </option>
              ))}
            </optgroup>
          </select>
          {desktopCustomActive && (
            <span
              title="Desktop custom colors active"
              className="text-[10px] font-mono px-1.5 py-0.5 rounded"
              style={{
                backgroundColor: 'var(--lux-info-soft)',
                color: 'var(--lux-primary)',
              }}
            >
              Custom
            </span>
          )}
          {onOpenThemeSettings && (
            <button
              type="button"
              onClick={onOpenThemeSettings}
              title="Open Desktop & Mobile Theme Studio"
              className="ml-1 pl-2 border-l lux-border text-[11px] font-medium lux-accent hover:underline whitespace-nowrap"
            >
              Studio
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleReducedMotion}
          aria-label={reducedMotion ? 'Enable subtle animations' : 'Enable reduced motion'}
          title={reducedMotion ? 'Reduced motion active (click to enable subtle motion)' : 'Enable reduced motion'}
          className={`hidden md:inline-flex h-10 px-2.5 items-center gap-1.5 rounded-lg border lux-border text-xs font-medium transition-colors whitespace-nowrap ${
            reducedMotion
              ? 'lux-nav-active lux-accent'
              : 'lux-surface-elevated lux-muted hover:text-[var(--lux-text)]'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>{reducedMotion ? 'Reduced Motion' : 'Luxury Motion'}</span>
        </button>

        <button
          type="button"
          onClick={onRefreshStatus}
          disabled={isRefreshing}
          aria-label="Refresh system status"
          title="Refresh system status"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border lux-border lux-surface-elevated lux-text hover:bg-[var(--lux-surface-interactive)] transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
        </button>

        <button
          type="button"
          onClick={onSignOut}
          aria-label="Sign out"
          title="Sign out"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border lux-border lux-surface-elevated lux-text hover:bg-[var(--lux-surface-interactive)] transition-colors"
        >
          <LogOut className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onToggleEmergencyPause}
          disabled={pauseUpdating}
          className={`inline-flex items-center gap-2 h-10 px-4 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lux-primary)] disabled:opacity-60 ${
            emergencyPause ? 'lux-btn-success' : 'lux-btn-danger'
          }`}
        >
          {emergencyPause ? (
            <>
              <PlayCircle className="h-4 w-4 shrink-0" />
              <span>Resume System</span>
            </>
          ) : (
            <>
              <PauseCircle className="h-4 w-4 shrink-0" />
              <span>Emergency Pause</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
