import { Icon, SegmentedControl } from '@askproject/ui';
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
        <div className="settings-row">
          <span className="field-label">{t('settings.appearance.theme')}</span>
          <SegmentedControl
            ariaLabel={t('settings.appearance.theme')}
            value={theme}
            onChange={(value) => updateSettings({ theme: value })}
            options={THEMES.map((item) => ({ value: item.value, label: t(item.key), icon: item.icon }))}
          />
        </div>
        <div className="settings-grid">
          <div className="field">
            <span className="field-label">{t('settings.appearance.language')}</span>
            <SegmentedControl
              ariaLabel={t('settings.appearance.language')}
              value="zh-CN"
              onChange={() => {}}
              options={[{ value: 'zh-CN', label: t('settings.appearance.languageZh') }]}
            />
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