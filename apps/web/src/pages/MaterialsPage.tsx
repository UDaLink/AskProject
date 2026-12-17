import { useRef, useState, type DragEvent } from 'react';
import { Badge, Button, ConfirmDialog, EmptyState, Icon, IconButton, Spinner } from '@askproject/ui';
import type { AttachmentMeta } from '@askproject/core';
import { t } from '../i18n';
import { useAppStore } from '../lib/store';
import { MAX_FILE_MB, getExtension } from '../lib/parse';
import { formatBytes, formatDateTime } from '../lib/format';

export function MaterialsPage() {
  const data = useAppStore((s) => s.ws.data);
  const addFiles = useAppStore((s) => s.addFiles);
  const deleteAttachment = useAppStore((s) => s.deleteAttachment);
  const extractMaterial = useAppStore((s) => s.extractMaterial);
  const extractingIds = useAppStore((s) => s.extractingIds);

  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AttachmentMeta | null>(null);

  const handleFiles = async (files: File[]): Promise<void> => {
    if (!files.length) return;
    setUploading(true);
    try {
      await addFiles(files);
    } finally {
      setUploading(false);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    void handleFiles(files);
  };

  const attachments = [...data.attachments].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-desc">{t('materials.subtitle')}</p>
        </div>
        <div className="page-head-actions">
          <Button variant="primary" icon="upload" loading={uploading} onClick={() => inputRef.current?.click()}>
            {uploading ? t('materials.uploading') : t('materials.upload')}
          </Button>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        accept=".pdf,.docx,.xlsx,.csv,.md,.markdown,.txt,.png,.jpg,.jpeg"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          void handleFiles(files);
        }}
      />

      <div
        className={`dropzone card ${dragOver ? 'dropzone-active' : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
        }}
      >
        <span className="dropzone-icon">
          <Icon name="file-plus" size={24} />
        </span>
        <div className="dropzone-title">{t('materials.dropHint')}</div>
        <div className="dropzone-hint">{t('materials.supported', { max: MAX_FILE_MB })}</div>
      </div>

      {attachments.length === 0 ? (
        <div className="card">
          <EmptyState icon="file" title={t('materials.empty')} description={t('materials.emptyDesc')} />
        </div>
      ) : (
        <div className="card materials-list">
          <div className="materials-list-head">
            <span className="section-title">{t('materials.count', { count: attachments.length })}</span>
          </div>
          {attachments.map((meta) => {
            const ext = getExtension(meta.name) || 'file';
            const extracting = extractingIds.includes(meta.id);
            return (
              <div key={meta.id} className="material-row">
                <span className="material-ext">{ext.slice(0, 4).toUpperCase()}</span>
                <div className="material-info">
                  <div className="material-name" title={meta.name}>
                    {meta.name}
                  </div>
                  <div className="material-meta">
                    <span>{formatBytes(meta.size)}</span>
                    <span>·</span>
                    <span>{formatDateTime(meta.uploadedAt)}</span>
                    <span>·</span>
                    {meta.parsed ? (
                      <Badge tone="success">{t('materials.parsed')}</Badge>
                    ) : (
                      <Badge>{t('materials.unparsed')}</Badge>
                    )}
                  </div>
                </div>
                <div className="material-actions">
                  <Button
                    size="sm"
                    variant="primary"
                    icon={extracting ? undefined : 'sparkles'}
                    disabled={extracting}
                    onClick={() => void extractMaterial(meta.id)}
                  >
                    {extracting ? (
                      <>
                        <Spinner /> {t('materials.parsing')}
                      </>
                    ) : (
                      t('materials.parse')
                    )}
                  </Button>
                  <IconButton icon="trash" label={t('common.delete')} size={16} onClick={() => setDeleteTarget(meta)} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title={t('materials.deleteTitle')}
        description={deleteTarget ? t('materials.deleteDesc', { name: deleteTarget.name }) : ''}
        confirmText={t('common.delete')}
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) void deleteAttachment(target.id);
        }}
      />
    </div>
  );
}