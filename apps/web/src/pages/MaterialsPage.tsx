import { useMemo, useRef, useState, type DragEvent } from 'react';
import { Badge, Button, ConfirmDialog, EmptyState, Icon, IconButton, Spinner } from '@askproject/ui';
import type { AttachmentMeta } from '@askproject/core';
import { t, type MessageKey } from '../i18n';
import { useAppStore } from '../lib/store';
import { MAX_FILE_MB, getExtension } from '../lib/parse';
import { formatBytes, formatDateTime } from '../lib/format';
import { MaterialPreviewModal, canPreviewFile } from '../components/MaterialPreviewModal';

type TypeFilter = 'all' | 'pdf' | 'word' | 'excel' | 'csv' | 'text' | 'image' | 'other';
type StatusFilter = 'all' | 'parsed' | 'unparsed';
type MaterialSort = 'newest' | 'oldest' | 'largest' | 'smallest';

const TYPE_FILTERS: TypeFilter[] = ['all', 'pdf', 'word', 'excel', 'csv', 'text', 'image', 'other'];

const TYPE_LABEL_KEYS: Record<Exclude<TypeFilter, 'all'>, MessageKey> = {
  pdf: 'materials.type.pdf',
  word: 'materials.type.word',
  excel: 'materials.type.excel',
  csv: 'materials.type.csv',
  text: 'materials.type.text',
  image: 'materials.type.image',
  other: 'materials.type.other',
};

function materialType(name: string): Exclude<TypeFilter, 'all'> {
  const ext = getExtension(name);
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'word';
  if (ext === 'xlsx') return 'excel';
  if (ext === 'csv') return 'csv';
  if (ext === 'md' || ext === 'markdown' || ext === 'txt') return 'text';
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg') return 'image';
  return 'other';
}

export function MaterialsPage() {
  const data = useAppStore((s) => s.ws.data);
  const addFiles = useAppStore((s) => s.addFiles);
  const deleteAttachment = useAppStore((s) => s.deleteAttachment);
  const downloadAttachment = useAppStore((s) => s.downloadAttachment);
  const extractMaterial = useAppStore((s) => s.extractMaterial);
  const extractingIds = useAppStore((s) => s.extractingIds);

  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AttachmentMeta | null>(null);
  const [previewTarget, setPreviewTarget] = useState<AttachmentMeta | null>(null);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [sort, setSort] = useState<MaterialSort>('newest');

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

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const list = data.attachments.filter((meta) => {
      if (q && !meta.name.toLowerCase().includes(q)) return false;
      if (statusFilter === 'parsed' && !meta.parsed) return false;
      if (statusFilter === 'unparsed' && meta.parsed) return false;
      if (typeFilter !== 'all' && materialType(meta.name) !== typeFilter) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sort === 'oldest') return a.uploadedAt.localeCompare(b.uploadedAt);
      if (sort === 'largest') return b.size - a.size;
      if (sort === 'smallest') return a.size - b.size;
      return b.uploadedAt.localeCompare(a.uploadedAt);
    });
  }, [data.attachments, keyword, statusFilter, typeFilter, sort]);

  const hasFilter = !!(keyword.trim() || statusFilter !== 'all' || typeFilter !== 'all');
  const clearFilters = (): void => {
    setKeyword('');
    setStatusFilter('all');
    setTypeFilter('all');
  };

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

      {data.attachments.length > 0 ? (
        <div className="toolbar card">
          <div className="toolbar-search">
            <Icon name="search" size={15} />
            <input
              className="toolbar-input"
              value={keyword}
              placeholder={t('materials.searchPlaceholder')}
              onChange={(e) => setKeyword(e.target.value)}
              aria-label={t('common.search')}
            />
          </div>
          <div className="toolbar-filters">
            <select
              className="select toolbar-select"
              aria-label={t('materials.statusFilter')}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            >
              <option value="all">{t('materials.filterStatusAll')}</option>
              <option value="parsed">{t('materials.parsed')}</option>
              <option value="unparsed">{t('materials.unparsed')}</option>
            </select>
            <select
              className="select toolbar-select"
              aria-label={t('materials.typeFilter')}
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
            >
              <option value="all">{t('materials.filterTypeAll')}</option>
              {TYPE_FILTERS.filter((x): x is Exclude<TypeFilter, 'all'> => x !== 'all').map((type) => (
                <option key={type} value={type}>
                  {t(TYPE_LABEL_KEYS[type])}
                </option>
              ))}
            </select>
            <select
              className="select toolbar-select"
              aria-label={t('projects.sortLabel')}
              value={sort}
              onChange={(e) => setSort(e.target.value as MaterialSort)}
            >
              <option value="newest">{t('materials.sortNewest')}</option>
              <option value="oldest">{t('materials.sortOldest')}</option>
              <option value="largest">{t('materials.sortLargest')}</option>
              <option value="smallest">{t('materials.sortSmallest')}</option>
            </select>
            {hasFilter ? (
              <Button variant="ghost" size="sm" icon="x" onClick={clearFilters}>
                {t('materials.clearFilters')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {data.attachments.length === 0 ? (
        <div className="card">
          <EmptyState icon="file" title={t('materials.empty')} description={t('materials.emptyDesc')} />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="search"
            title={t('materials.emptyFiltered')}
            description={t('materials.emptyFilteredDesc')}
            action={<Button onClick={clearFilters}>{t('materials.clearFilters')}</Button>}
          />
        </div>
      ) : (
        <div className="card materials-list">
          <div className="materials-list-head">
            <span className="section-title">
              {hasFilter
                ? t('materials.filteredCount', { count: filtered.length, total: data.attachments.length })
                : t('materials.count', { count: filtered.length })}
            </span>
          </div>
          {filtered.map((meta) => {
            const ext = getExtension(meta.name) || 'file';
            const extracting = extractingIds.includes(meta.id);
            const previewable = canPreviewFile(meta.name);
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
                  {previewable ? (
                    <IconButton
                      icon="eye"
                      label={t('materials.preview')}
                      size={16}
                      onClick={() => setPreviewTarget(meta)}
                    />
                  ) : null}
                  <IconButton
                    icon="download"
                    label={t('materials.download')}
                    size={16}
                    onClick={() => void downloadAttachment(meta.id)}
                  />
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

      <MaterialPreviewModal meta={previewTarget} onClose={() => setPreviewTarget(null)} />
    </div>
  );
}