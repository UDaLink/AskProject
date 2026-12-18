import { useState } from 'react';
import { Badge, Button, ConfirmDialog, Field, Icon, IconButton, Spinner, Switch } from '@askproject/ui';
import { t } from '../../i18n';
import { useAppStore } from '../../lib/store';
import { formatDateTime } from '../../lib/format';
import type { WebDavSettings } from '../../lib/settings';

export function SyncSection() {
  const savedWebdav = useAppStore((s) => s.settings.webdav);
  const savedEncryption = useAppStore((s) => s.settings.encryption);
  const lastSyncedRevision = useAppStore((s) => s.settings.lastSyncedRevision);
  const lastSyncedAt = useAppStore((s) => s.settings.lastSyncedAt);
  const vaultKey = useAppStore((s) => s.vaultKey);
  const syncState = useAppStore((s) => s.syncState);
  const syncMessage = useAppStore((s) => s.syncMessage);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const pushToast = useAppStore((s) => s.pushToast);
  const testWebDav = useAppStore((s) => s.testWebDav);
  const syncNow = useAppStore((s) => s.syncNow);
  const enableEncryption = useAppStore((s) => s.enableEncryption);
  const disableEncryption = useAppStore((s) => s.disableEncryption);

  const [form, setForm] = useState<WebDavSettings>({ ...savedWebdav });
  const [showPassword, setShowPassword] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [passphrase, setPassphrase] = useState('');
  const [passphraseConfirm, setPassphraseConfirm] = useState('');
  const [encError, setEncError] = useState('');
  const [encBusy, setEncBusy] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);

  const patch = (p: Partial<WebDavSettings>): void => {
    setForm((f) => ({ ...f, ...p }));
    setTestResult(null);
  };

  const onSave = (): void => {
    updateSettings({
      webdav: {
        enabled: form.enabled,
        baseUrl: form.baseUrl.trim(),
        username: form.username.trim(),
        password: form.password,
        relayUrl: form.relayUrl.trim(),
        autoSync: form.autoSync,
      },
    });
    pushToast(t('settings.sync.saved'));
  };

  const onTest = async (): Promise<void> => {
    if (!form.baseUrl.trim()) {
      pushToast(t('settings.sync.needConfig'), 'error');
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testWebDav(form);
      setTestResult(res);
      if (res.ok) pushToast(t('settings.sync.testOk'));
      else pushToast(t('settings.sync.testFail', { message: res.message }), 'error');
    } finally {
      setTesting(false);
    }
  };

  const onEnableEncryption = async (): Promise<void> => {
    if (passphrase.length < 4) {
      setEncError(t('settings.encryption.tooShort'));
      return;
    }
    if (passphrase !== passphraseConfirm) {
      setEncError(t('settings.encryption.mismatch'));
      return;
    }
    setEncError('');
    setEncBusy(true);
    try {
      await enableEncryption(passphrase);
      setPassphrase('');
      setPassphraseConfirm('');
    } catch (err) {
      setEncError(err instanceof Error ? err.message : String(err));
    } finally {
      setEncBusy(false);
    }
  };

  const openUnlock = (): void => {
    useAppStore.setState({
      unlockRequest: { salt: savedEncryption.salt, verifier: savedEncryption.verifier, newDevice: false },
      pendingSyncAfterUnlock: false,
    });
  };

  return (
    <>
      <section className="card card-pad settings-section" id="sync">
        <div className="settings-section-head">
          <div>
            <h2 className="settings-section-title">
              <Icon name="cloud" size={17} />
              {t('settings.sync.title')}
            </h2>
            <p className="settings-section-desc">{t('settings.sync.desc')}</p>
          </div>
          <Badge tone={savedWebdav.enabled && savedWebdav.baseUrl ? 'success' : 'default'}>
            {savedWebdav.enabled && savedWebdav.baseUrl ? t('settings.sync.configured') : t('settings.sync.notConfigured')}
          </Badge>
        </div>

        <Switch checked={form.enabled} onChange={(checked) => patch({ enabled: checked })} label={t('settings.sync.enable')} />

        <div className="sync-auto-block">
          <Switch checked={form.autoSync} onChange={(checked) => patch({ autoSync: checked })} label={t('settings.sync.autoSync')} />
          <p className="field-hint">{t('settings.sync.autoSyncHint')}</p>
        </div>

        <div className="settings-grid">
          <Field label={t('settings.sync.baseUrl')} hint={t('settings.sync.baseUrlHint')} className="settings-span-2">
            <input
              className="input"
              value={form.baseUrl}
              placeholder={t('settings.sync.baseUrlPlaceholder')}
              onChange={(e) => patch({ baseUrl: e.target.value })}
            />
          </Field>
          <Field label={t('settings.sync.username')}>
            <input className="input" value={form.username} autoComplete="off" onChange={(e) => patch({ username: e.target.value })} />
          </Field>
          <Field label={t('settings.sync.password')}>
            <div className="input-with-action">
              <input
                className="input"
                type={showPassword ? 'text' : 'password'}
                autoComplete="off"
                value={form.password}
                onChange={(e) => patch({ password: e.target.value })}
              />
              <IconButton
                icon={showPassword ? 'eye-off' : 'eye'}
                label={showPassword ? t('settings.ai.hideKey') : t('settings.ai.showKey')}
                onClick={() => setShowPassword((v) => !v)}
              />
            </div>
          </Field>
          <Field label={t('settings.sync.relay')} hint={t('settings.sync.relayHint')} className="settings-span-2">
            <input
              className="input"
              value={form.relayUrl}
              placeholder={t('settings.sync.relayPlaceholder')}
              onChange={(e) => patch({ relayUrl: e.target.value })}
            />
          </Field>
        </div>

        {testResult ? (
          <div className={`settings-test-result ${testResult.ok ? 'settings-test-ok' : 'settings-test-fail'}`}>
            <Icon name={testResult.ok ? 'check' : 'alert-circle'} size={14} />
            <span>{testResult.ok ? t('settings.sync.testOk') : t('settings.sync.testFail', { message: testResult.message })}</span>
          </div>
        ) : null}

        <div className="settings-actions">
          <Button onClick={() => void onTest()} loading={testing} icon="refresh">
            {testing ? t('settings.sync.testing') : t('settings.sync.test')}
          </Button>
          <Button onClick={onSave}>{t('settings.sync.save')}</Button>
          <Button
            variant="primary"
            icon={syncState === 'syncing' ? undefined : 'cloud'}
            disabled={syncState === 'syncing'}
            onClick={() => void syncNow()}
          >
            {syncState === 'syncing' ? (
              <>
                <Spinner /> {t('settings.sync.syncing')}
              </>
            ) : (
              t('settings.sync.syncNow')
            )}
          </Button>
        </div>

        <div className="sync-status-line">
          <span className="faint">
            {lastSyncedRevision > 0 && lastSyncedAt
              ? t('settings.sync.lastSynced', { time: formatDateTime(lastSyncedAt) })
              : t('settings.sync.neverSynced')}
          </span>
          {syncMessage && syncMessage !== 'locked' ? <span className="faint">· {syncMessage}</span> : null}
          {syncMessage === 'locked' ? <span className="faint">· {t('settings.sync.protected')}</span> : null}
        </div>

        <hr className="divider" />

        <div className="settings-subsection">
          <div className="settings-subsection-head">
            <h3 className="settings-subsection-title">
              <Icon name="lock" size={15} />
              {t('settings.encryption.title')}
            </h3>
            {savedEncryption.enabled ? (
              vaultKey ? (
                <Badge tone="success">{t('settings.encryption.activeStatus')}</Badge>
              ) : (
                <Badge tone="warning">{t('settings.encryption.locked')}</Badge>
              )
            ) : (
              <Badge>{t('settings.encryption.offStatus')}</Badge>
            )}
          </div>
          <p className="settings-section-desc">{t('settings.encryption.desc')}</p>

          {savedEncryption.enabled ? (
            <div className="settings-actions">
              {!vaultKey ? (
                <Button variant="primary" icon="unlock" onClick={openUnlock}>
                  {t('settings.encryption.unlock')}
                </Button>
              ) : null}
              <Button variant="danger" icon="lock" onClick={() => setConfirmDisable(true)}>
                {t('settings.encryption.turnOff')}
              </Button>
            </div>
          ) : (
            <>
              <div className="settings-grid">
                <Field label={t('settings.encryption.passphrase')}>
                  <input
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    value={passphrase}
                    placeholder={t('settings.encryption.passphrasePlaceholder')}
                    onChange={(e) => {
                      setPassphrase(e.target.value);
                      if (encError) setEncError('');
                    }}
                  />
                </Field>
                <Field label={t('settings.encryption.confirm')} error={encError || undefined}>
                  <input
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    value={passphraseConfirm}
                    onChange={(e) => {
                      setPassphraseConfirm(e.target.value);
                      if (encError) setEncError('');
                    }}
                  />
                </Field>
              </div>
              <div className="settings-actions">
                <Button variant="primary" icon="lock" loading={encBusy} onClick={() => void onEnableEncryption()}>
                  {t('settings.encryption.setup')}
                </Button>
              </div>
            </>
          )}
          <p className="field-hint">{t('settings.encryption.changePassphraseHint')}</p>
        </div>
      </section>

      <ConfirmDialog
        open={confirmDisable}
        title={t('settings.encryption.turnOff')}
        description={t('settings.encryption.turnOffConfirm')}
        confirmText={t('common.confirm')}
        danger
        onCancel={() => setConfirmDisable(false)}
        onConfirm={() => {
          setConfirmDisable(false);
          disableEncryption();
        }}
      />
    </>
  );
}