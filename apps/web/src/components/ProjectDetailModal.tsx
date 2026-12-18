import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, ConfirmDialog, Icon, Modal } from '@askproject/ui';
import { t, type MessageKey } from '../i18n';
import { useAppStore } from '../lib/store';
import { Avatar } from './Avatar';
import { formatDateTime } from '../lib/format';

const STATUS_TONE: Record<string, 'default' | 'accent' | 'success' | 'warning'> = {
  planning: 'default',
  active: 'accent',
  done: 'success',
  archived: 'warning',
};

export function ProjectDetailModal() {
  const projectId = useAppStore((s) => s.projectDetailId);
  const data = useAppStore((s) => s.ws.data);
  const close = useAppStore((s) => s.closeProjectDetail);
  const openEditor = useAppStore((s) => s.openProjectEditor);
  const openPersonDetail = useAppStore((s) => s.openPersonDetail);
  const deleteProject = useAppStore((s) => s.deleteProject);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!projectId) setConfirmDelete(false);
  }, [projectId]);

  const project = useMemo(
    () => (projectId ? data.projects.find((p) => p.id === projectId) : undefined),
    [projectId, data.projects],
  );
  const members = useMemo(() => {
    if (!project) return [];
    const byId = new Map(data.people.map((p) => [p.id, p]));
    return project.memberIds
      .map((id) => byId.get(id))
      .filter((p): p is NonNullable<typeof p> => !!p);
  }, [project, data.people]);

  if (!projectId || !project) return null;

  const statusKey = `projects.status.${project.status}` as MessageKey;
  const statusText = t(statusKey);
  const statusLabel = statusText.startsWith('projects.status.') ? project.status : statusText;

  return (
    <>
      <Modal
        open
        size="lg"
        title={t('projects.detail')}
        onClose={close}
        footer={
          <>
            <Button variant="danger" icon="trash" onClick={() => setConfirmDelete(true)}>
              {t('common.delete')}
            </Button>
            <span style={{ flex: 1 }} />
            <Button onClick={close}>{t('common.close')}</Button>
            <Button variant="primary" icon="edit" onClick={() => openEditor(project.id)}>
              {t('common.edit')}
            </Button>
          </>
        }
      >
        <div className="project-detail-hero">
          <span className="project-detail-icon">
            <Icon name="folder" size={22} />
          </span>
          <div className="project-detail-title-wrap">
            <h3 className="project-detail-name">{project.name}</h3>
            <Badge tone={STATUS_TONE[project.status] ?? 'default'}>{statusLabel}</Badge>
          </div>
        </div>

        <p className="project-detail-desc">{project.description || '—'}</p>

        <div className="detail-grid project-detail-grid">
          <div className="detail-item">
            <span className="detail-label">{t('projects.detailCreatedAt')}</span>
            <span className="detail-value">{formatDateTime(project.createdAt)}</span>
          </div>
          <div className="detail-item">
            <span className="detail-label">{t('projects.detailUpdatedAt')}</span>
            <span className="detail-value">{formatDateTime(project.updatedAt)}</span>
          </div>
          <div className="detail-item">
            <span className="detail-label">{t('projects.detailMemberCount')}</span>
            <span className="detail-value">{members.length}</span>
          </div>
        </div>

        <div className="project-detail-members">
          <div className="section-title">
            {t('projects.detailMembers')}（{members.length}）
          </div>
          {members.length === 0 ? (
            <div className="faint project-detail-empty">{t('projects.detailNoMembers')}</div>
          ) : (
            <div className="project-member-list">
              {members.map((person) => {
                const role = person.projectRoles.find((r) => r.projectId === project.id)?.role;
                return (
                  <button
                    key={person.id}
                    type="button"
                    className="project-member-row"
                    title={t('projects.detailViewPerson')}
                    onClick={() => {
                      close();
                      openPersonDetail(person.id);
                    }}
                  >
                    <Avatar name={person.name} size={30} />
                    <span className="project-member-main">
                      <span className="project-member-name">{person.name}</span>
                      <span className="project-member-sub">
                        {[person.department, person.title].filter(Boolean).join(' · ') || '—'}
                      </span>
                    </span>
                    <Badge tone={role ? 'accent' : 'default'}>{role || t('projects.detailRoleUnset')}</Badge>
                    <Icon name="chevron-right" size={15} />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title={t('projects.deleteTitle')}
        description={t('projects.deleteDesc', { name: project.name })}
        confirmText={t('common.delete')}
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          void deleteProject(project.id);
        }}
      />
    </>
  );
}