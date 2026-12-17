import { useState } from 'react';
import { Button, Field, Icon, IconButton } from '@askproject/ui';
import { t } from '../../i18n';
import { AI_PRESETS, type AISettings } from '../../lib/settings';
import { useAppStore } from '../../lib/store';

export function AiSection() {
  const saved = useAppStore((s) => s.settings.ai);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const testAi = useAppStore((s) => s.testAi);
  const pushToast = useAppStore((s) => s.pushToast);

  const [form, setForm] = useState<AISettings>({ ...saved });
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const patch = (p: Partial<AISettings>): void => {
    setForm((f) => ({ ...f, ...p }));
    setResult(null);
  };

  const onPresetChange = (id: string): void => {
    const preset = AI_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    patch({ preset: id, baseUrl: preset.baseUrl, model: preset.model });
  };

  const onSave = (): void => {
    if (!form.baseUrl.trim() || !form.model.trim()) {
      pushToast(t('settings.ai.needUrl'), 'error');
      return;
    }
    updateSettings({ ai: { ...form, baseUrl: form.baseUrl.trim(), apiKey: form.apiKey.trim(), model: form.model.trim() } });
    pushToast(t('settings.ai.saved'));
  };

  const onTest = async (): Promise<void> => {
    if (!form.baseUrl.trim() || !form.model.trim()) {
      pushToast(t('settings.ai.needUrl'), 'error');
      return;
    }
    setTesting(true);
    setResult(null);
    try {
      const res = await testAi(form);
      setResult(res);
      if (res.ok) pushToast(t('settings.ai.testOk', { reply: res.message }));
      else pushToast(t('settings.ai.testFail', { message: res.message }), 'error');
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className="card card-pad settings-section" id="ai">
      <div className="settings-section-head">
        <div>
          <h2 className="settings-section-title">
            <Icon name="sparkles" size={17} />
            {t('settings.ai.title')}
          </h2>
          <p className="settings-section-desc">{t('settings.ai.desc')}</p>
        </div>
      </div>

      <div className="settings-grid">
        <Field label={t('settings.ai.preset')}>
          <select className="select" value={form.preset} onChange={(e) => onPresetChange(e.target.value)}>
            {AI_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            {!AI_PRESETS.some((p) => p.id === form.preset) ? <option value={form.preset}>{form.preset}</option> : null}
          </select>
        </Field>
        <Field label={t('settings.ai.model')}>
          <input
            className="input"
            value={form.model}
            placeholder={t('settings.ai.modelPlaceholder')}
            onChange={(e) => patch({ model: e.target.value, preset: form.preset === 'custom' ? 'custom' : form.preset })}
          />
        </Field>
        <Field label={t('settings.ai.baseUrl')} hint={t('settings.ai.baseUrlHint')} className="settings-span-2">
          <input
            className="input"
            value={form.baseUrl}
            placeholder={t('settings.ai.baseUrlPlaceholder')}
            onChange={(e) => patch({ baseUrl: e.target.value })}
          />
        </Field>
        <Field label={t('settings.ai.apiKey')} hint={t('settings.ai.apiKeyHint')} className="settings-span-2">
          <div className="input-with-action">
            <input
              className="input"
              type={showKey ? 'text' : 'password'}
              autoComplete="off"
              value={form.apiKey}
              placeholder={t('settings.ai.keyPlaceholder')}
              onChange={(e) => patch({ apiKey: e.target.value })}
            />
            <IconButton
              icon={showKey ? 'eye-off' : 'eye'}
              label={showKey ? t('settings.ai.hideKey') : t('settings.ai.showKey')}
              onClick={() => setShowKey((v) => !v)}
            />
          </div>
        </Field>
      </div>

      {result ? (
        <div className={`settings-test-result ${result.ok ? 'settings-test-ok' : 'settings-test-fail'}`}>
          <Icon name={result.ok ? 'check' : 'alert-circle'} size={14} />
          <span>{result.ok ? t('settings.ai.testOk', { reply: result.message }) : t('settings.ai.testFail', { message: result.message })}</span>
        </div>
      ) : null}

      <div className="settings-actions">
        <Button onClick={() => void onTest()} loading={testing} icon="refresh">
          {testing ? t('settings.ai.testing') : t('settings.ai.test')}
        </Button>
        <Button variant="primary" onClick={onSave}>
          {t('settings.ai.save')}
        </Button>
      </div>
    </section>
  );
}