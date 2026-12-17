import { useMemo, useState } from 'react';
import { Button, Icon, Modal } from '@askproject/ui';
import { diffAppData } from '@askproject/core';
import { t } from '../i18n';
import { useAppStore } from '../lib/store';

export function ConflictModal() {
  const conflict = useAppStore((s) => s.conflict);
  const localData = useAppStore((s) => s.ws.data);
  const resolve = useAppStore((s) => s.resolveSyncConflict);
  const [busy, setBusy] = useState<'local' | 'remote' | null>(null);

  const diff = useMemo(() => (conflict ? diffAppData(localData, conflict.remoteData) : null), [conflict, localData]);
  if (!conflict || !diff) return null;

  const lines: string[] = [];
  if (diff.peopleAdded.length) lines.push(t('settings.sync.diffPeopleAdded', { names: diff.peopleAdded.join('、') }));
  if (diff.peopleRemoved.length) lines.push(t('settings.sync.diffPeopleRemoved', { names: diff.peopleRemoved.join('、') }));
  if (diff.peopleChanged.length) lines.push(t('settings.sync.diffPeopleChanged', { names: diff.peopleChanged.join('、') }));
  if (diff.projectsAdded.length) lines.push(t('settings.sync.diffProjectsAdded', { names: diff.projectsAdded.join('、') }));
  if (diff.projectsRemoved.length) lines.push(t('settings.sync.diffProjectsRemoved', { names: diff.projectsRemoved.join('、') }));
  if (diff.projectsChanged.length) lines.push(t('settings.sync.diffProjectsChanged', { names: diff.projectsChanged.join('、') }));
  if (diff.attachmentsAdded.length || diff.attachmentsRemoved.length) {
    lines.push(t('settings.sync.diffAttachments', { added: diff.attachmentsAdded.length, removed: diff.attachmentsRemoved.length }));
  }

  const choose = async (choice: 'local' | 'remote'): Promise<void> => {
    setBusy(choice);
    try {
      await resolve(choice);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open
      size="md"
      title={t('settings.sync.conflictTitle')}
      onClose={() => useAppStore.setState({ conflict: null })}
      footer={<Button onClick={() => useAppStore.setState({ conflict: null })}>{t('common.cancel')}</Button>}
    >
      <p className="muted" style={{ fontSize: 13 }}>{t('settings.sync.conflictDesc')}</p>

      <div className="conflict-diff">
        <div className="section-title">{t('settings.sync.diffTitle')}</div>
        {lines.length === 0 ? (
          <div className="faint" style={{ fontSize: 13 }}>{t('settings.sync.diffNone')}</div>
        ) : (
          <ul className="conflict-diff-list">
            {lines.map((line, i) => (
              <li key={i}>
                <Icon name="info" size={13} />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="conflict-options">
        <button type="button" className="conflict-option" disabled={busy !== null} onClick={() => void choose('local')}>
          <span className="conflict-option-title">
            <Icon name="upload" size={16} />
            {t('settings.sync.conflictLocal')}
          </span>
          <span className="conflict-option-desc">{t('settings.sync.conflictLocalDesc')}</span>
          {busy === 'local' ? <span className="spinner" /> : null}
        </button>
        <button type="button" className="conflict-option" disabled={busy !== null} onClick={() => void choose('remote')}>
          <span className="conflict-option-title">
            <Icon name="download" size={16} />
            {t('settings.sync.conflictRemote')}
          </span>
          <span className="conflict-option-desc">{t('settings.sync.conflictRemoteDesc')}</span>
          {busy === 'remote' ? <span className="spinner" /> : null}
        </button>
      </div>
    </Modal>
  );
}