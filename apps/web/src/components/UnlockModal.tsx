import { useEffect, useState } from 'react';
import { Button, Field, Modal } from '@askproject/ui';
import { t } from '../i18n';
import { useAppStore } from '../lib/store';

export function UnlockModal() {
  const request = useAppStore((s) => s.unlockRequest);
  const submitUnlock = useAppStore((s) => s.submitUnlock);
  const cancelUnlock = useAppStore((s) => s.cancelUnlock);

  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (request) {
      setPassphrase('');
      setError('');
      setBusy(false);
    }
  }, [request]);

  if (!request) return null;

  const onSubmit = async (): Promise<void> => {
    if (!passphrase) {
      setError(t('settings.encryption.tooShort'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const ok = await submitUnlock(passphrase);
      if (!ok) setError(t('settings.encryption.wrong'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      size="sm"
      title={t('settings.encryption.unlockTitle')}
      onClose={cancelUnlock}
      footer={
        <>
          <Button onClick={cancelUnlock}>{t('common.cancel')}</Button>
          <Button variant="primary" icon="lock" loading={busy} onClick={() => void onSubmit()}>
            {t('settings.encryption.unlock')}
          </Button>
        </>
      }
    >
      <p className="muted" style={{ fontSize: 13 }}>
        {request.newDevice ? t('settings.encryption.unlockDescNew') : t('settings.encryption.unlockDesc')}
      </p>
      <Field label={t('settings.encryption.passphrase')} error={error || undefined}>
        <input
          className="input"
          type="password"
          autoFocus
          value={passphrase}
          onChange={(e) => {
            setPassphrase(e.target.value);
            if (error) setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void onSubmit();
          }}
        />
      </Field>
    </Modal>
  );
}