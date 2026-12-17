import { Icon } from '@askproject/ui';
import { t } from '../../i18n';
import { useAppStore } from '../../lib/store';
import { AiSection } from './AiSection';
import { SyncSection } from './SyncSection';
import { FieldsSection } from './FieldsSection';
import { DataSection } from './DataSection';

const THEMES: Array<{ value: 'light' | 'dark' | 'system'; key: 'settings.appearance.themeLight' | 'settings.appearance.themeDark' | 'settings.appearance.themeSystem'; icon: string }> = [
  { value: 'light', key: 'settings.appearance.themeLight', icon: 'sun' },
  { value: 'dark', key: 'settings.appearance.themeDark', icon: 'moon' },
  { value: 'system', key: 'settings.appearance.themeSystem', icon: 'monitor' },
];

export function SettingsPage() {
  const theme = useAppStore((s) => s.settings.theme);
  const updateSettings = useAppStore((s) => s.updateSettings);

  return (
    <div className="page settings-page">
      <p className="page-desc">{t('settings.subtitle')}</p>

      <AiSection />
      <SyncSection />
      <FieldsSection />
      <DataSection />

      <section className="card card-pad settings-section" id="appearance">
        <div className="settings-section-head">
          <div>
            <h2 className="settings-section-title">
              <Icon name="sun" size={17} />
              {t('settings.appearance.title')}
            </h2>
          </div>
        </div>
        <div className="theme-options" role="radiogroup" aria-label={t('settings.appearance.theme')}>
          {THEMES.map((item) => (
            <button
              key={item.value}
              type="button"
              role="radio"
              aria-checked={theme === item.value}
              className={`theme-option ${theme === item.value ? 'theme-option-active' : ''}`}
              onClick={() => updateSettings({ theme: item.value })}
            >
              <Icon name={item.icon} size={18} />
              <span>{t(item.key)}</span>
            </button>
          ))}
        </div>
        <div className="settings-grid" style={{ marginTop: 14 }}>
          <div className="field">
            <span className="field-label">{t('settings.appearance.language')}</span>
            <div className="input" aria-disabled="true" style={{ display: 'flex', alignItems: 'center' }}>
              {t('settings.appearance.languageZh')}
            </div>
            <span className="field-hint">{t('settings.appearance.languageNote')}</span>
          </div>
        </div>
      </section>

      <section className="card card-pad settings-section" id="about">
        <div className="settings-section-head">
          <div>
            <h2 className="settings-section-title">
              <Icon name="info" size={17} />
              {t('settings.about.title')}
            </h2>
          </div>
        </div>
        <p className="settings-section-desc">{t('settings.about.desc')}</p>
        <div className="about-grid">
          <div>
            <span className="field-label">{t('app.name')}</span>
            <div>{t('app.nameEn')} v0.1.0</div>
          </div>
          <div>
            <span className="field-label">{t('settings.about.license')}</span>
            <div>{t('settings.about.licenseValue')}</div>
          </div>
        </div>
      </section>
    </div>
  );
}