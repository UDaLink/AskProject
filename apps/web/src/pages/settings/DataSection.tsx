import { useMemo, useRef, useState } from 'react';
import { Button, ConfirmDialog, Icon } from '@askproject/ui';
import type { HistorySnapshot } from '@askproject/core';
import { t } from '../../i18n';
import { useAppStore } from '../../lib/store';
import { formatDateTime } from '../../lib/format';

export function DataSection() {
  const snapshots = useAppStore((s) => s.ws.snapshots);
  const exportBackup = useAppStore((s) => s.exportBackup);
  const importBackup = useAppStore((s) => s.importBackup);
  const restoreSnapshot = useAppStore((s) => s.restoreSnapshot);
  const clearAllData = useAppStore((s) => s.clearAllData);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importTarget, setImportTarget] = useState<File | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<HistorySnapshot | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const ordered = useMemo(() => [...snapshots].reverse(), [snapshots]);

  return (
    <>
      <section className="card card-pad settings-section" id="data">
        <div className="settings-section-head">
          <div>
            <h2 className="settings-section-title">
              <Icon name="history" size={17} />
              {t('settings.data.title')}
            </h2>
            <p className="settings-section-desc">{t('settings.data.desc')}</p>
          </div>
        </div>

        <div className="settings-actions">
          <Button icon="download" onClick={exportBackup}>
            {t('settings.data.export')}
          </Button>
          <Button icon="upload" onClick={() => fileInputRef.current?.click()}>
            {t('settings.data.import')}
          </Button>
          <Button variant="danger" icon="trash" onClick={() => setConfirmClear(true)}>
            {t('settings.data.clearAll')}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            hidden
            accept="application/json,.json"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              e.target.value = '';
              if (file) setImportTarget(file);
            }}
          />
        </div>

        <div className="history-block">
          <div className="section-title">{t('settings.data.history')}</div>
          {ordered.length === 0 ? (
            <div className="faint" style={{ fontSize: 13, marginTop: 8 }}>{t('settings.data.historyEmpty')}</div>
          ) : (
            <div className="history-list">
              {ordered.map((snap) => (
                <div key={snap.id} className="history-row">
                  <div className="history-info">
                    <div className="history-label">{snap.label}</div>
                    <div className="history-meta faint">
                      <span>{formatDateTime(snap.createdAt)}</span>
                      <span>·</span>
                      <span>
                        {t('settings.data.historyItems', {
                          people: snap.data.people.length,
                          projects: snap.data.projects.length,
                          attachments: snap.data.attachments.length,
                        })}
                      </span>
                    </div>
                  </div>
                  <Button size="sm" icon="rotate" onClick={() => setRestoreTarget(snap)}>
                    {t('settings.data.restore')}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={!!importTarget}
        title={t('settings.data.import')}
        description={t('settings.data.importDesc')}
        confirmText={t('common.confirm')}
        onCancel={() => setImportTarget(null)}
        onConfirm={() => {
          const file = importTarget;
          setImportTarget(null);
          if (file) void importBackup(file);
        }}
      />

      <ConfirmDialog
        open={!!restoreTarget}
        title={t('settings.data.restoreTitle')}
        description={restoreTarget ? t('settings.data.restoreDesc', { label: restoreTarget.label }) : ''}
        confirmText={t('settings.data.restore')}
        onCancel={() => setRestoreTarget(null)}
        onConfirm={() => {
          const snap = restoreTarget;
          setRestoreTarget(null);
          if (snap) void restoreSnapshot(snap.id);
        }}
      />

      <ConfirmDialog
        open={confirmClear}
        title={t('settings.data.clearAll')}
        description={t('settings.data.clearAllDesc')}
        confirmText={t('common.confirm')}
        danger
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          setConfirmClear(false);
          void clearAllData();
        }}
      />
    </>
  );
}