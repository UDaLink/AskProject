import { useMemo, useState } from 'react';
import { Badge, Button, ConfirmDialog, EmptyState, Icon, IconButton } from '@askproject/ui';
import type { Project } from '@askproject/core';
import { t, type MessageKey } from '../i18n';
import { useAppStore } from '../lib/store';
import { AvatarStack } from '../components/Avatar';
import { formatDateTime } from '../lib/format';

const STATUS_TONE: Record<string, 'default' | 'accent' | 'success' | 'warning'> = {
  planning: 'default',
  active: 'accent',
  done: 'success',
  archived: 'warning',
};

export function ProjectsPage() {
  const data = useAppStore((s) => s.ws.data);
  const openEditor = useAppStore((s) => s.openProjectEditor);
  const deleteProject = useAppStore((s) => s.deleteProject);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);

  const memberNamesByProject = useMemo(() => {
    const nameById = new Map(data.people.map((p) => [p.id, p.name]));
    const map = new Map<string, string[]>();
    for (const project of data.projects) {
      map.set(
        project.id,
        project.memberIds.map((id) => nameById.get(id)).filter((n): n is string => !!n),
      );
    }
    return map;
  }, [data.projects, data.people]);

  const statusLabelOf = (status: string): string => {
    const key = `projects.status.${status}` as MessageKey;
    const text = t(key);
    return text.startsWith('projects.status.') ? status : text;
  };

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-desc">{t('projects.count', { count: data.projects.length })}</p>
        </div>
        <div className="page-head-actions">
          <Button variant="primary" icon="plus" onClick={() => openEditor()}>
            {t('projects.new')}
          </Button>
        </div>
      </div>

      {data.projects.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="folder"
            title={t('projects.empty')}
            description={t('projects.emptyDesc')}
            action={
              <Button variant="primary" icon="plus" onClick={() => openEditor()}>
                {t('projects.new')}
              </Button>
            }
          />
        </div>
      ) : (
        <div className="project-grid">
          {data.projects.map((project) => {
            const names = memberNamesByProject.get(project.id) ?? [];
            return (
              <article key={project.id} className="card project-card" onClick={() => openEditor(project.id)}>
                <div className="project-card-head">
                  <h3 className="project-card-name">{project.name}</h3>
                  <Badge tone={STATUS_TONE[project.status] ?? 'default'}>{statusLabelOf(project.status)}</Badge>
                </div>
                <p className="project-card-desc">{project.description || '—'}</p>
                <div className="project-card-foot">
                  {names.length ? (
                    <span className="project-members">
                      <AvatarStack names={names} />
                      <span className="faint">{t('projects.memberCount', { count: names.length })}</span>
                    </span>
                  ) : (
                    <span className="faint">{t('projects.noMembers')}</span>
                  )}
                  <span className="project-card-actions" onClick={(e) => e.stopPropagation()}>
                    <IconButton
                      icon="edit"
                      label={t('common.edit')}
                      size={16}
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditor(project.id);
                      }}
                    />
                    <IconButton
                      icon="trash"
                      label={t('common.delete')}
                      size={16}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTarget(project);
                      }}
                    />
                  </span>
                </div>
                <div className="project-card-meta">
                  <Icon name="clock" size={12} />
                  <span>{formatDateTime(project.updatedAt)}</span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title={t('projects.deleteTitle')}
        description={deleteTarget ? t('projects.deleteDesc', { name: deleteTarget.name }) : ''}
        confirmText={t('common.delete')}
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) void deleteProject(target.id);
        }}
      />
    </div>
  );
}