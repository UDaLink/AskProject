import { useMemo, useState } from 'react';
import { Badge, Button, ConfirmDialog, Icon, Modal } from '@askproject/ui';
import { statusLabel, type CustomFieldValue } from '@askproject/core';
import { t } from '../i18n';
import { useAppStore } from '../lib/store';
import { formatDateTime } from '../lib/format';
import { Avatar } from './Avatar';

function formatCustom(value: CustomFieldValue | undefined): string {
  if (value === undefined || value === null || value === '') return '—';
  if (Array.isArray(value)) return value.join('、') || '—';
  return String(value);
}

export function PersonDetailModal() {
  const personId = useAppStore((s) => s.personDetailId);
  const closeDetail = useAppStore((s) => s.closePersonDetail);
  const openEditor = useAppStore((s) => s.openPersonEditor);
  const deletePerson = useAppStore((s) => s.deletePerson);
  const data = useAppStore((s) => s.ws.data);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const person = useMemo(() => data.people.find((p) => p.id === personId), [data.people, personId]);

  if (!personId) return null;
  if (!person) {
    return (
      <Modal open title={t('people.detail')} onClose={closeDetail} size="md">
        <div className="muted">{t('common.none')}</div>
      </Modal>
    );
  }

  const statusTone = person.status === 'active' ? 'success' : person.status === 'leave' ? 'warning' : 'default';
  const projectNames = person.projectRoles.map((r) => {
    const project = data.projects.find((p) => p.id === r.projectId);
    return { name: project?.name ?? r.projectId, role: r.role };
  });
  const attachments = data.attachments.filter((a) => person.attachmentIds.includes(a.id));
  const customEntries = data.customFields.map((def) => ({ label: def.label, value: formatCustom(person.custom[def.id]) }));

  return (
    <>
      <Modal
        open
        size="lg"
        title={t('people.detail')}
        onClose={closeDetail}
        footer={
          <>
            <Button variant="danger" icon="trash" onClick={() => setConfirmDelete(true)}>
              {t('common.delete')}
            </Button>
            <div style={{ flex: 1 }} />
            <Button onClick={closeDetail}>{t('common.close')}</Button>
            <Button variant="primary" icon="edit" onClick={() => openEditor(person.id)}>
              {t('common.edit')}
            </Button>
          </>
        }
      >
        <div className="detail-hero">
          <Avatar name={person.name} size={52} />
          <div className="detail-hero-text">
            <div className="detail-name-row">
              <h3 className="detail-name">{person.name}</h3>
              <Badge tone={statusTone}>{statusLabel(person.status)}</Badge>
            </div>
            <div className="detail-sub">
              {[person.department, person.title, person.role].filter(Boolean).join(' · ') || '—'}
            </div>
          </div>
        </div>

        <div className="detail-grid">
          <div className="detail-item">
            <span className="detail-label">{t('people.fieldPhone')}</span>
            <span>{person.phone || '—'}</span>
          </div>
          <div className="detail-item">
            <span className="detail-label">{t('people.fieldEmail')}</span>
            <span>{person.email || '—'}</span>
          </div>
          <div className="detail-item">
            <span className="detail-label">{t('people.fieldDepartment')}</span>
            <span>{person.department || '—'}</span>
          </div>
          <div className="detail-item">
            <span className="detail-label">{t('people.fieldTitle')}</span>
            <span>{person.title || '—'}</span>
          </div>
          <div className="detail-item">
            <span className="detail-label">{t('people.fieldRole')}</span>
            <span>{person.role || '—'}</span>
          </div>
          <div className="detail-item">
            <span className="detail-label">{t('people.fieldSkills')}</span>
            <span className="tag-wrap">
              {person.skills.length ? person.skills.map((s) => <span key={s} className="tag">{s}</span>) : '—'}
            </span>
          </div>
        </div>

        <div className="detail-block">
          <span className="detail-label">{t('people.fieldProjects')}</span>
          {projectNames.length ? (
            <div className="tag-wrap" style={{ marginTop: 6 }}>
              {projectNames.map((p, i) => (
                <span key={i} className="tag">
                  {p.name}
                  {p.role ? `（${p.role}）` : ''}
                </span>
              ))}
            </div>
          ) : (
            <div className="muted" style={{ marginTop: 4 }}>—</div>
          )}
        </div>

        <div className="detail-block">
          <span className="detail-label">{t('people.fieldNotes')}</span>
          <div className="detail-notes">{person.notes || '—'}</div>
        </div>

        {customEntries.length > 0 ? (
          <div className="detail-block">
            <span className="detail-label">{t('people.customSection')}</span>
            <div className="detail-grid" style={{ marginTop: 6 }}>
              {customEntries.map((c) => (
                <div key={c.label} className="detail-item">
                  <span className="detail-label">{c.label}</span>
                  <span>{c.value}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="detail-block">
          <span className="detail-label">{t('people.attachments')}</span>
          {attachments.length ? (
            <div className="tag-wrap" style={{ marginTop: 6 }}>
              {attachments.map((a) => (
                <span key={a.id} className="tag">
                  <Icon name="paperclip" size={11} />
                  {a.name}
                </span>
              ))}
            </div>
          ) : (
            <div className="muted" style={{ marginTop: 4 }}>{t('people.noAttachments')}</div>
          )}
        </div>

        <div className="detail-meta">
          <span className="faint">{formatDateTime(person.updatedAt)}</span>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title={t('people.deleteTitle')}
        description={t('people.deleteDesc', { name: person.name })}
        confirmText={t('common.delete')}
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          void deletePerson(person.id);
        }}
      />
    </>
  );
}