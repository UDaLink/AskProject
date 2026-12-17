import { Button, Icon, IconButton } from '@askproject/ui';
import { t, type MessageKey } from '../i18n';
import { useAppStore, type Page } from '../lib/store';

const PAGE_TITLES: Record<Page, MessageKey> = {
  people: 'nav.people',
  projects: 'nav.projects',
  materials: 'nav.materials',
  settings: 'nav.settings',
};

export function Topbar({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const page = useAppStore((s) => s.page);
  const setPage = useAppStore((s) => s.setPage);
  const setPaletteOpen = useAppStore((s) => s.setPaletteOpen);
  const syncState = useAppStore((s) => s.syncState);
  const syncMessage = useAppStore((s) => s.syncMessage);
  const webdavEnabled = useAppStore((s) => s.settings.webdav.enabled && !!s.settings.webdav.baseUrl.trim());
  const syncNow = useAppStore((s) => s.syncNow);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const drawerOpen = useAppStore((s) => s.drawerOpen);

  const syncLabel = syncState === 'syncing' ? t('sync.status.syncing') : syncState === 'error' ? t('sync.status.error') : syncMessage === 'locked' ? t('settings.sync.protected') : webdavEnabled ? t('sync.status.idle') : t('sync.status.disabled');
  const syncIcon = !webdavEnabled ? 'cloud-off' : syncState === 'syncing' ? 'refresh' : syncState === 'error' ? 'alert-circle' : 'cloud';

  return (
    <header className="topbar">
      <div className="topbar-left">
        <IconButton icon="menu" label="菜单" className="topbar-menu" onClick={onOpenMobileNav} />
        <h1 className="topbar-title">{t(PAGE_TITLES[page])}</h1>
      </div>

      <div className="topbar-right">
        <button type="button" className="topbar-search" onClick={() => setPaletteOpen(true)}>
          <Icon name="search" size={15} />
          <span>{t('topbar.search')}</span>
          <kbd>⌘K</kbd>
        </button>

        <button
          type="button"
          className={`sync-chip sync-chip-${!webdavEnabled ? 'off' : syncState}`}
          title={syncLabel}
          onClick={() => {
            if (!webdavEnabled) setPage('settings');
            else void syncNow();
          }}
        >
          <Icon name={syncIcon} size={15} className={syncState === 'syncing' ? 'spin' : undefined} />
          <span className="sync-chip-text">{syncLabel}</span>
        </button>

        <IconButton icon="sun" label={t('topbar.toggleTheme')} className="theme-icon-light" onClick={toggleTheme} />
        <IconButton icon="moon" label={t('topbar.toggleTheme')} className="theme-icon-dark" onClick={toggleTheme} />

        <Button variant="primary" icon="sparkles" onClick={() => toggleDrawer(!drawerOpen)} aria-pressed={drawerOpen}>
          <span className="ai-btn-label">{t('nav.assistant')}</span>
        </Button>
      </div>
    </header>
  );
}