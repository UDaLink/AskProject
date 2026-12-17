import { useEffect, useMemo, useState } from 'react';
import { Button, Field, Icon, Modal } from '@askproject/ui';
import { t } from '../i18n';
import { useAppStore } from '../lib/store';
import { Avatar } from './Avatar';

const PROJECT_STATUSES = ['planning', 'active', 'done', 'archived'] as const;

export function ProjectEditorModal() {
  const editor = useAppStore((s) => s.projectEditor);
  const close = useAppStore((s) => s.closeProjectEditor);
  const saveProject = useAppStore((s) => s.saveProject);
  const data = useAppStore((s) => s.ws.data);

  const project = useMemo(
    () => (editor?.projectId ? data.projects.find((p) => p.id === editor.projectId) : undefined),
    [editor?.projectId, data.projects],
  );

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('active');
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [memberQuery, setMemberQuery] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editor) return;
    setError('');
    setSaving(false);
    setMemberQuery('');
    if (project) {
      setName(project.name);
      setDescription(project.description);
      setStatus(project.status || 'active');
      setMemberIds([...project.memberIds]);
    } else {
      setName('');
      setDescription('');
      setStatus('active');
      setMemberIds([]);
    }
  }, [editor, project]);

  if (!editor) return null;

  const filteredPeople = data.people.filter((p) => {
    const q = memberQuery.trim().toLowerCase();
    if (!q) return true;
    return `${p.name} ${p.department ?? ''} ${p.title ?? ''}`.toLowerCase().includes(q);
  });

  const toggleMember = (id: string): void => {
    setMemberIds((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  };

  const onSave = async (): Promise<void> => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t('projects.nameRequired'));
      return;
    }
    setSaving(true);
    try {
      await saveProject({ name: trimmed, description: description.trim(), status, memberIds }, editor.projectId);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      size="lg"
      title={project ? t('projects.edit') : t('projects.new')}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={saving} onClick={() => void onSave()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="field-row">
        <Field label={`${t('projects.fieldName')} *`} error={error || undefined}>
          <input
            className="input"
            autoFocus
            value={name}
            placeholder={t('projects.namePlaceholder')}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError('');
            }}
          />
        </Field>
        <Field label={t('projects.fieldStatus')}>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`projects.status.${s}` as 'projects.status.planning')}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field label={t('projects.fieldDescription')}>
        <textarea className="textarea" value={description} placeholder={t('projects.descriptionPlaceholder')} onChange={(e) => setDescription(e.target.value)} />
      </Field>

      <Field label={`${t('projects.fieldMembers')}（${t('projects.membersSelected', { count: memberIds.length })}）`}>
        <div className="member-picker">
          <div className="member-picker-search">
            <Icon name="search" size={14} />
            <input
              className="input"
              value={memberQuery}
              placeholder={t('projects.searchMembers')}
              onChange={(e) => setMemberQuery(e.target.value)}
            />
          </div>
          <div className="member-picker-list">
            {data.people.length === 0 ? (
              <div className="field-hint" style={{ padding: 12 }}>{t('projects.noPeopleHint')}</div>
            ) : filteredPeople.length === 0 ? (
              <div className="field-hint" style={{ padding: 12 }}>{t('people.emptyFiltered')}</div>
            ) : (
              filteredPeople.map((p) => (
                <label key={p.id} className={`member-row ${memberIds.includes(p.id) ? 'member-row-active' : ''}`}>
                  <input type="checkbox" checked={memberIds.includes(p.id)} onChange={() => toggleMember(p.id)} />
                  <Avatar name={p.name} size={26} />
                  <span className="member-name">{p.name}</span>
                  <span className="member-sub">{[p.department, p.title].filter(Boolean).join(' · ')}</span>
                </label>
              ))
            )}
          </div>
        </div>
      </Field>
    </Modal>
  );
}