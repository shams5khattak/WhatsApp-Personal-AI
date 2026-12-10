import {
  Activity,
  Bell,
  Bot,
  CalendarDays,
  Cpu,
  History,
  LayoutDashboard,
  Link2,
  MessageSquare,
  Mic,
  PhoneMissed,
  ShieldCheck,
  Smartphone,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { NAV_GROUPS, NAVIGATION_ITEMS } from '../data/navigation';
import type { NavSectionId } from '../types/system';

interface SidebarProps {
  activeSection: NavSectionId;
  onSelectSection: (section: NavSectionId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  emergencyPause: boolean;
}

const SECTION_ICONS: Record<NavSectionId, ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  'ai-assistant': Bot,
  'whatsapp-connection': Link2,
  conversations: MessageSquare,
  contacts: UserCheck,
  'unknown-contacts': UserPlus,
  'ai-memory': Cpu,
  'daily-planner': CalendarDays,
  reminders: Bell,
  'missed-calls': PhoneMissed,
  automation: Activity,
  'voice-settings': Mic,
  'android-device': Smartphone,
  security: ShieldCheck,
  'activity-history': History,
};

export function Sidebar({
  activeSection,
  onSelectSection,
  mobileOpen,
  onCloseMobile,
  emergencyPause,
}: SidebarProps) {
  const handleSelect = (id: NavSectionId) => {
    onSelectSection(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col lux-sidebar border-r lux-border">
      <div className="flex h-16 items-center justify-between px-5 border-b lux-border shrink-0">
        <button
          type="button"
          onClick={() => handleSelect('dashboard')}
          className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lux-primary)] rounded-md"
        >
          <span className="block font-display text-base font-bold tracking-tight lux-text whitespace-nowrap">
            WhatsApp Personal AI
          </span>
          <span className="block text-xs lux-muted whitespace-nowrap">
            Phase 7 · Communication Intelligence
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg lux-muted hover:bg-[var(--lux-surface-interactive)] hover:text-[var(--lux-text)]"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav
        aria-label="Primary workspace navigation"
        className="flex-1 overflow-y-auto px-3 py-4 space-y-6"
      >
        {NAV_GROUPS.map((group) => {
          const items = NAVIGATION_ITEMS.filter((item) => item.group === group);
          return (
            <div key={group}>
              <p className="px-3 mb-2 text-xs font-medium lux-muted">
                {group}
              </p>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = SECTION_ICONS[item.id];
                  const isActive = activeSection === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleSelect(item.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lux-primary)] ${
                          isActive
                            ? 'lux-nav-active font-semibold lux-accent border'
                            : 'lux-muted hover:bg-[var(--lux-surface)] hover:text-[var(--lux-text)]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive ? 'lux-accent' : 'lux-muted'
                            }`}
                          />
                          <span className="truncate whitespace-nowrap">{item.label}</span>
                        </span>
                        {item.phase > 7 && (
                          <span className="text-[11px] font-mono-tabular lux-muted opacity-70 shrink-0">
                            P{item.phase}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="p-4 border-t lux-border shrink-0">
        <div className="text-xs lux-muted space-y-1">
          <div className="flex items-center justify-between">
            <span>Safety State</span>
            <span
              className="font-medium"
              style={{
                color: emergencyPause ? 'var(--lux-danger)' : 'var(--lux-success)',
              }}
            >
              {emergencyPause ? 'Paused' : 'Standby'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Cost Policy</span>
            <span className="font-medium lux-text">
              Zero-Cost Free Tier
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[264px] shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 lux-backdrop"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
