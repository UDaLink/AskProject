import { useState } from 'react';
import { Badge, Button, ConfirmDialog, Field, Icon, IconButton, Modal } from '@askproject/ui';
import type { CustomFieldDef, CustomFieldType } from '@askproject/core';
import { t, type MessageKey } from '../../i18n';
import { useAppStore } from '../../lib/store';

const FIELD_TYPES: CustomFieldType[] = ['text', 'number', 'date', 'select', 'multiselect'];

interface FieldForm {
  id?: string;
  label: string;
  type: CustomFieldType;
  options: string;
}

const EMPTY_FORM: FieldForm = { label: '', type: 'text', options: '' };

export function FieldsSection() {
  const fields = useAppStore((s) => s.ws.data.customFields);
  const saveCustomField = useAppStore((s) => s.saveCustomField);
  const deleteCustomField = useAppStore((s) => s.deleteCustomField);

  const [editor, setEditor] = useState<FieldForm | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CustomFieldDef | null>(null);

  const typeLabel = (type: CustomFieldType): string => t(`settings.fields.type.${type}` as MessageKey);

  const openCreate = (): void => {
    setError('');
    setEditor({ ...EMPTY_FORM });
  };

  const openEdit = (def: CustomFieldDef): void => {
    setError('');
    setEditor({ id: def.id, label: def.label, type: def.type, options: def.options.join(', ') });
  };

  const onSave = async (): Promise<void> => {
    if (!editor) return;
    const label = editor.label.trim();
    if (!label) {
      setError(t('settings.fields.labelRequired'));
      return;
    }
    if (fields.some((f) => f.id !== editor.id && f.label.trim().toLowerCase() === label.toLowerCase())) {
      setError(t('settings.fields.labelDuplicate'));
      return;
    }
    const options = editor.options
      .split(/[,，、\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    setSaving(true);
    try {
      await saveCustomField({ id: editor.id, label, type: editor.type, options });
      setEditor(null);
    } finally {
      setSaving(false);
    }
  };

  const needsOptions = editor?.type === 'select' || editor?.type === 'multiselect';

  return (
    <>
      <section className="card card-pad settings-section" id="fields">
        <div className="settings-section-head">
          <div>
            <h2 className="settings-section-title">
              <Icon name="table" size={17} />
              {t('settings.fields.title')}
            </h2>
            <p className="settings-section-desc">{t('settings.fields.desc')}</p>
          </div>
          <Button icon="plus" onClick={openCreate}>
            {t('settings.fields.add')}
          </Button>
        </div>

        {fields.length === 0 ? (
          <div className="faint" style={{ fontSize: 13 }}>{t('settings.fields.empty')}</div>
        ) : (
          <div className="fields-list">
            {fields.map((def) => (
              <div key={def.id} className="field-item">
                <div className="field-item-main">
                  <span className="field-item-label">{def.label}</span>
                  <Badge>{typeLabel(def.type)}</Badge>
                  {def.options.length > 0 ? (
                    <span className="tag-wrap">
                      {def.options.map((opt) => (
                        <span key={opt} className="tag">
                          {opt}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </div>
                <div className="field-item-actions">
                  <IconButton icon="edit" label={t('common.edit')} size={16} onClick={() => openEdit(def)} />
                  <IconButton icon="trash" label={t('common.delete')} size={16} onClick={() => setDeleteTarget(def)} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {editor ? (
        <Modal
          open
          size="sm"
          title={editor.id ? t('settings.fields.edit') : t('settings.fields.add')}
          onClose={() => setEditor(null)}
          footer={
            <>
              <Button onClick={() => setEditor(null)}>{t('common.cancel')}</Button>
              <Button variant="primary" loading={saving} onClick={() => void onSave()}>
                {t('common.save')}
              </Button>
            </>
          }
        >
          <Field label={t('settings.fields.label')} error={error || undefined}>
            <input
              className="input"
              autoFocus
              value={editor.label}
              placeholder={t('settings.fields.labelPlaceholder')}
              onChange={(e) => {
                setEditor({ ...editor, label: e.target.value });
                if (error) setError('');
              }}
            />
          </Field>
          <Field label={t('settings.fields.type')}>
            <select
              className="select"
              value={editor.type}
              onChange={(e) => setEditor({ ...editor, type: e.target.value as CustomFieldType })}
            >
              {FIELD_TYPES.map((type) => (
                <option key={type} value={type}>
                  {typeLabel(type)}
                </option>
              ))}
            </select>
          </Field>
          {needsOptions ? (
            <Field label={t('settings.fields.options')} hint={t('settings.fields.optionsHint')}>
              <input
                className="input"
                value={editor.options}
                placeholder={t('settings.fields.optionsPlaceholder')}
                onChange={(e) => setEditor({ ...editor, options: e.target.value })}
              />
            </Field>
          ) : null}
        </Modal>
      ) : null}

      <ConfirmDialog
        open={!!deleteTarget}
        title={t('settings.fields.deleteTitle')}
        description={deleteTarget ? t('settings.fields.deleteDesc', { label: deleteTarget.label }) : ''}
        confirmText={t('common.delete')}
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) void deleteCustomField(target.id);
        }}
      />
    </>
  );
}