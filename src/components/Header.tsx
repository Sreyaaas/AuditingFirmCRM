import React, { useEffect, useState } from 'react';
import { Search, Plus, Moon, Sun, Check, ChevronDown, Menu, LogOut, KeyRound, Download, RefreshCw } from 'lucide-react';
import { UserProfile } from '../types/crm';
import { LIGHT_THEMES, DARK_THEMES } from '../types/themes';
import { Avatar, Badge, Button, IconButton, Kbd, cn } from './ui';
import { Toggle } from './EmployeeManagement';
import { usePwa } from '../hooks/usePwa';
import { PwaInstallModal } from './PwaInstallModal';

interface HeaderProps {
  activeTab: string;
  onOpenCommandPalette: () => void;
  currentUser: UserProfile;
  onLogout?: () => void;
  onChangePassword?: () => void;
  canChangePassword?: boolean;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  activeTheme?: string;
  onSelectTheme?: (theme: string) => void;
  colourAccents?: boolean;
  onToggleColourAccents?: (on: boolean) => void;
  onRefreshData?: () => Promise<void> | void;
  onOpenNewTask: () => void;
  onToggleMobileSidebar?: () => void;
}

const TAB_TITLES: Record<string, string> = {
  dashboard: 'Overview',
  'gst-tracker': 'Deadlines',
  monthly: 'Monthly Compliance',
  quarterly: 'Quarterly Compliance',
  itr: 'Annual Compliance',
  assignments: 'Other Assignments',
  invoices: 'Invoices',
  clients: 'Clients',
  'master-data': 'Master Data',
  debtors: 'Debtors',
  passwords: 'Password Manager',
  dsc: 'DSC Tracker',
  staff: 'Calls & Tickets',
  employees: 'Team',
  activity: 'Audit Trail',
  settings: 'Settings',
};

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onOpenCommandPalette,
  currentUser,
  onLogout,
  onChangePassword,
  canChangePassword = true,
  theme,
  onToggleTheme,
  activeTheme = 'navy-light',
  onSelectTheme,
  colourAccents = true,
  onToggleColourAccents,
  onRefreshData,
  onOpenNewTask,
  onToggleMobileSidebar,
}) => {
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const { isInstallable, isInstalled, isOnline, isIOS, promptInstall } = usePwa();
  const title = TAB_TITLES[activeTab] || 'Overview';

  useEffect(() => {
    if (!isUserMenuOpen && !isThemeMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsUserMenuOpen(false);
        setIsThemeMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isUserMenuOpen, isThemeMenuOpen]);

  return (
    <header className="h-16 px-4 sm:px-6 flex items-center gap-4 border-b border-line bg-canvas shrink-0 z-20">
      {/* Left — breadcrumb */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        {onToggleMobileSidebar && (
          <IconButton icon={Menu} label="Toggle navigation menu" onClick={onToggleMobileSidebar} className="lg:hidden -ml-1.5" />
        )}
        <nav className="flex items-center gap-1.5 min-w-0 text-sm">
          <span className="hidden sm:inline text-fg-subtle truncate">Shameer &amp; Associates</span>
          <span className="hidden sm:inline text-fg-faint">/</span>
          <h1 className="font-medium text-fg truncate">{title}</h1>
          {!isOnline && (
            <Badge tone="warning" className="ml-1.5">Offline</Badge>
          )}
        </nav>
      </div>

      {/* Right — h-8 controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {!isInstalled && (
          <Button
            variant="secondary"
            size="sm"
            icon={Download}
            onClick={async () => {
              if (isInstallable) {
                await promptInstall();
              } else {
                setIsInstallModalOpen(true);
              }
            }}
            className="hidden xl:inline-flex h-8 text-xs font-medium"
            title="Install CRM as native desktop/mobile app"
          >
            Install App
          </Button>
        )}
        <button
          onClick={onOpenCommandPalette}
          className="hidden md:flex w-64 lg:w-72 h-8 pl-2.5 pr-1.5 rounded-md bg-surface border border-line hover:border-line-strong items-center justify-between text-sm text-fg-faint transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="truncate">Search clients, filings…</span>
          </span>
          <Kbd>Ctrl K</Kbd>
        </button>
        <IconButton icon={Search} label="Search" onClick={onOpenCommandPalette} className="md:hidden" />

        {onRefreshData && (
          <IconButton
            icon={RefreshCw}
            label="Sync latest data"
            onClick={() => {
              onRefreshData();
            }}
          />
        )}

        {/* Light / Dark Theme Toggle (Firm Signature / Midnight Zinc) */}
        <IconButton
          icon={activeTheme.endsWith('-dark') ? Sun : Moon}
          label={activeTheme.endsWith('-dark') ? 'Switch to Firm Signature (Light)' : 'Switch to Midnight Zinc (Dark)'}
          onClick={() => {
            const isDark = activeTheme.endsWith('-dark');
            onSelectTheme?.(isDark ? 'navy-light' : 'zinc-dark');
            if (!colourAccents) onToggleColourAccents?.(true);
          }}
        />

        <div className="relative">
          <button
            onClick={() => setIsUserMenuOpen((v) => !v)}
            className={cn(
              'h-8 flex items-center gap-2 pl-1 pr-2 rounded-md text-sm font-medium text-fg hover:bg-hover transition-colors',
              isUserMenuOpen && 'bg-hover'
            )}
          >
            <Avatar initials={initialsOf(currentUser.name)} seed={currentUser.name} size="sm" />
            <span className="hidden sm:inline truncate max-w-[120px]">{currentUser.name}</span>
            <ChevronDown className="w-3.5 h-3.5 text-fg-subtle" strokeWidth={1.75} />
          </button>

          {isUserMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setIsUserMenuOpen(false)} />
              <div className="absolute right-0 mt-1.5 w-64 bg-surface rounded-lg shadow-pop z-50 p-1 animate-pop-in" onClick={(e) => e.stopPropagation()}>
                <div className="px-2.5 py-2.5 flex items-center gap-2.5">
                  <Avatar initials={initialsOf(currentUser.name)} seed={currentUser.name} size="md" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-fg truncate">{currentUser.name}</div>
                    <div className="text-xs text-fg-subtle truncate">{currentUser.email}</div>
                  </div>
                </div>
                <div className="h-px bg-line my-1" />
                {canChangePassword && (
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onChangePassword?.();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 h-8 rounded-md text-sm text-fg-muted hover:text-fg hover:bg-hover transition-colors"
                  >
                    <KeyRound className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Change password
                  </button>
                )}
                {!isInstalled && (
                  <button
                    onClick={async () => {
                      setIsUserMenuOpen(false);
                      if (isInstallable) {
                        await promptInstall();
                      } else {
                        setIsInstallModalOpen(true);
                      }
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 h-8 rounded-md text-sm text-fg-muted hover:text-fg hover:bg-hover transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 text-accent" strokeWidth={1.75} />
                    Install CRM app
                  </button>
                )}
                <button
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    onLogout?.();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 h-8 rounded-md text-sm text-fg-muted hover:text-danger hover:bg-hover transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Sign out
                </button>
              </div>
            </>
          )}
        </div>

        {!(activeTab === 'monthly' || activeTab === 'quarterly' || activeTab === 'itr') && (
          <Button variant="primary" icon={Plus} onClick={onOpenNewTask} className="ml-1">
            <span className="hidden sm:inline">New Task</span>
          </Button>
        )}
      </div>

      <PwaInstallModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
        isIOS={isIOS}
        canNativeInstall={isInstallable}
        onNativeInstall={promptInstall}
      />
    </header>
  );
};
