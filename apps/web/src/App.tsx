import { useEffect, useState } from 'react';
import { Icon } from '@askproject/ui';
import { t } from './i18n';
import { useAppStore } from './lib/store';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { AIDrawer } from './components/AIDrawer';
import { PersonEditorModal } from './components/PersonEditorModal';
import { PersonDetailModal } from './components/PersonDetailModal';
import { ProjectEditorModal } from './components/ProjectEditorModal';
import { ProjectDetailModal } from './components/ProjectDetailModal';
import { DraftModal } from './components/DraftModal';
import { ConflictModal } from './components/ConflictModal';
import { UnlockModal } from './components/UnlockModal';
import { CommandPalette } from './components/CommandPalette';
import { Toasts } from './components/Toasts';
import { PeoplePage } from './pages/PeoplePage';
import { ProjectsPage } from './pages/ProjectsPage';
import { MaterialsPage } from './pages/MaterialsPage';
import { SettingsPage } from './pages/settings/SettingsPage';

function Splash() {
  return (
    <div className="splash">
      <span className="brand-mark brand-mark-lg">
        <Icon name="sparkles" size={26} strokeWidth={2} />
      </span>
      <div className="splash-title">
        {t('app.name')} <span className="faint">{t('app.nameEn')}</span>
      </div>
      <span className="spinner" />
    </div>
  );
}

export function App() {
  const ready = useAppStore((s) => s.ready);
  const page = useAppStore((s) => s.page);
  const drawerOpen = useAppStore((s) => s.drawerOpen);
  const init = useAppStore((s) => s.init);
  const [mobileNav, setMobileNav] = useState(false);

  useEffect(() => {
    void init();
  }, [init]);

  if (!ready) return <Splash />;

  return (
    <div className={`app-shell ${drawerOpen ? 'drawer-open' : ''}`}>
      <Sidebar mobileOpen={mobileNav} onClose={() => setMobileNav(false)} />
      <div className="app-main">
        <Topbar onOpenMobileNav={() => setMobileNav(true)} />
        <main className="app-content">
          {page === 'people' ? <PeoplePage /> : null}
          {page === 'projects' ? <ProjectsPage /> : null}
          {page === 'materials' ? <MaterialsPage /> : null}
          {page === 'settings' ? <SettingsPage /> : null}
        </main>
      </div>

      <AIDrawer />
      <PersonEditorModal />
      <PersonDetailModal />
      <ProjectEditorModal />
      <ProjectDetailModal />
      <DraftModal />
      <ConflictModal />
      <UnlockModal />
      <CommandPalette />
      <Toasts />
    </div>
  );
}