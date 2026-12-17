import { Icon, type IconName } from '@askproject/ui';
import { t } from '../i18n';
import { useAppStore, type Page } from '../lib/store';

const NAV: Array<{ page: Page; icon: IconName; key: 'nav.people' | 'nav.projects' | 'nav.materials' | 'nav.settings' }> = [
  { page: 'people', icon: 'users', key: 'nav.people' },
  { page: 'projects', icon: 'folder', key: 'nav.projects' },
  { page: 'materials', icon: 'file', key: 'nav.materials' },
  { page: 'settings', icon: 'settings', key: 'nav.settings' },
];

export function Sidebar({ mobileOpen, onClose }: { mobileOpen: boolean; onClose: () => void }) {
  const page = useAppStore((s) => s.page);
  const setPage = useAppStore((s) => s.setPage);
  const peopleCount = useAppStore((s) => s.ws.data.people.length);
  const projectCount = useAppStore((s) => s.ws.data.projects.length);
  const materialCount = useAppStore((s) => s.ws.data.attachments.length);

  const counts: Partial<Record<Page, number>> = {
    people: peopleCount,
    projects: projectCount,
    materials: materialCount,
  };

  return (
    <>
      {mobileOpen ? <div className="sidebar-backdrop" onClick={onClose} /> : null}
      <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`} aria-label={t('nav.people')}>
        <div className="sidebar-brand">
          <span className="brand-mark">
            <Icon name="sparkles" size={18} strokeWidth={2.1} />
          </span>
          <span className="brand-text">
            <span className="brand-name">{t('app.name')}</span>
            <span className="brand-sub">{t('app.nameEn')}</span>
          </span>
        </div>

        <div className="sidebar-section-label">{t('nav.section')}</div>

        <nav className="sidebar-nav" aria-label={t('nav.people')}>
          {NAV.map((item) => (
            <button
              key={item.page}
              type="button"
              className={`nav-item ${page === item.page ? 'nav-item-active' : ''}`}
              aria-current={page === item.page ? 'page' : undefined}
              onClick={() => {
                setPage(item.page);
                onClose();
              }}
            >
              <Icon name={item.icon} size={17} />
              <span className="nav-label">{t(item.key)}</span>
              {counts[item.page] !== undefined && counts[item.page]! > 0 ? (
                <span className="nav-count">{counts[item.page]}</span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-tagline">{t('app.tagline')}</div>
          <div className="sidebar-version">v0.1.0 · Apache-2.0</div>
        </div>
      </aside>
    </>
  );
}