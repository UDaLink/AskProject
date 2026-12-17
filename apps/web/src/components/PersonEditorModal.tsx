import { useEffect, useMemo, useState } from 'react';
import { Button, Field, IconButton, Modal } from '@askproject/ui';
import { cleanSkills, type CustomFieldValue, type PersonInput } from '@askproject/core';
import { t } from '../i18n';
import { useAppStore } from '../lib/store';

interface FormState {
  name: string;
  phone: string;
  email: string;
  department: string;
  title: string;
  role: string;
  skills: string;
  status: string;
  notes: string;
  assignments: Array<{ projectId: string; role: string }>;
  custom: Record<string, string | string[]>;
}

const EMPTY_FORM: FormState = {
  name: '',
  phone: '',
  email: '',
  department: '',
  title: '',
  role: '',
  skills: '',
  status: 'active',
  notes: '',
  assignments: [],
  custom: {},
};

export function PersonEditorModal() {
  const editor = useAppStore((s) => s.personEditor);
  const close = useAppStore((s) => s.closePersonEditor);
  const savePerson = useAppStore((s) => s.savePerson);
  const data = useAppStore((s) => s.ws.data);

  const person = useMemo(
    () => (editor?.personId ? data.people.find((p) => p.id === editor.personId) : undefined),
    [editor?.personId, data.people],
  );

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editor) return;
    setError('');
    setSaving(false);
    if (person) {
      const custom: Record<string, string | string[]> = {};
      for (const def of data.customFields) {
        const v = person.custom[def.id];
        if (def.type === 'multiselect') custom[def.id] = Array.isArray(v) ? v.map(String) : [];
        else if (v === undefined || v === null) custom[def.id] = '';
        else custom[def.id] = String(v);
      }
      setForm({
        name: person.name,
        phone: person.phone ?? '',
        email: person.email ?? '',
        department: person.department ?? '',
        title: person.title ?? '',
        role: person.role ?? '',
        skills: person.skills.join(', '),
        status: person.status || 'active',
        notes: person.notes ?? '',
        assignments: person.projectRoles.map((r) => ({ projectId: r.projectId, role: r.role ?? '' })),
        custom,
      });
    } else {
      const custom: Record<string, string | string[]> = {};
      for (const def of data.customFields) custom[def.id] = def.type === 'multiselect' ? [] : '';
      setForm({ ...EMPTY_FORM, assignments: [], custom });
    }
  }, [editor, person, data.customFields]);

  if (!editor) return null;

  const departments = [...new Set(data.people.map((p) => p.department).filter((d): d is string => !!d?.trim()))];
  const availableProjects = data.projects;

  const patch = (p: Partial<FormState>): void => setForm((f) => ({ ...f, ...p }));

  const setCustom = (id: string, value: string | string[]): void => {
    setForm((f) => ({ ...f, custom: { ...f.custom, [id]: value } }));
  };

  const toggleMulti = (id: string, option: string): void => {
    const cur = form.custom[id];
    const list = Array.isArray(cur) ? cur : [];
    setCustom(id, list.includes(option) ? list.filter((x) => x !== option) : [...list, option]);
  };

  const onSave = async (): Promise<void> => {
    const name = form.name.trim();
    if (!name) {
      setError(t('people.nameRequired'));
      return;
    }
    const custom: Record<string, CustomFieldValue> = {};
    for (const def of data.customFields) {
      const raw = form.custom[def.id];
      if (def.type === 'multiselect') {
        const arr = Array.isArray(raw) ? raw.filter(Boolean) : [];
        if (arr.length) custom[def.id] = arr;
      } else if (def.type === 'number') {
        const str = String(raw ?? '').trim();
        if (str) {
          const n = Number(str);
          if (!Number.isNaN(n)) custom[def.id] = n;
        }
      } else {
        const str = String(raw ?? '').trim();
        if (str) custom[def.id] = str;
      }
    }
    const input: PersonInput = {
      name,
      phone: form.phone.trim() || undefined,
      email: form.email.trim() || undefined,
      department: form.department.trim() || undefined,
      title: form.title.trim() || undefined,
      role: form.role.trim() || undefined,
      skills: cleanSkills(form.skills),
      status: form.status,
      notes: form.notes.trim() || undefined,
      projectRoles: form.assignments
        .filter((a) => a.projectId)
        .map((a) => ({ projectId: a.projectId, ...(a.role.trim() ? { role: a.role.trim() } : {}) })),
      custom,
    };
    setSaving(true);
    try {
      await savePerson(input, editor.personId);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      size="lg"
      title={person ? t('people.edit') : t('people.new')}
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
      <div className="section-title">{t('people.basicSection')}</div>
      <div className="field-row">
        <Field label={`${t('people.fieldName')} *`} error={error || undefined}>
          <input
            className="input"
            value={form.name}
            autoFocus
            placeholder={t('people.namePlaceholder')}
            onChange={(e) => {
              patch({ name: e.target.value });
              if (error) setError('');
            }}
          />
        </Field>
        <Field label={t('people.fieldStatus')}>
          <select className="select" value={form.status} onChange={(e) => patch({ status: e.target.value })}>
            <option value="active">{t('status.active')}</option>
            <option value="leave">{t('status.leave')}</option>
            <option value="inactive">{t('status.inactive')}</option>
          </select>
        </Field>
      </div>

      <div className="field-row">
        <Field label={t('people.fieldPhone')}>
          <input className="input" value={form.phone} placeholder={t('people.fieldPhonePlaceholder')} onChange={(e) => patch({ phone: e.target.value })} />
        </Field>
        <Field label={t('people.fieldEmail')}>
          <input className="input" type="email" value={form.email} placeholder={t('people.fieldEmailPlaceholder')} onChange={(e) => patch({ email: e.target.value })} />
        </Field>
      </div>

      <div className="section-title">{t('people.workSection')}</div>
      <div className="field-row">
        <Field label={t('people.fieldDepartment')}>
          <input
            className="input"
            list="departments-datalist"
            value={form.department}
            placeholder={t('people.fieldDepartmentPlaceholder')}
            onChange={(e) => patch({ department: e.target.value })}
          />
          <datalist id="departments-datalist">
            {departments.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </Field>
        <Field label={t('people.fieldTitle')}>
          <input className="input" value={form.title} placeholder={t('people.fieldTitlePlaceholder')} onChange={(e) => patch({ title: e.target.value })} />
        </Field>
      </div>

      <div className="field-row">
        <Field label={t('people.fieldRole')}>
          <input className="input" value={form.role} placeholder={t('people.fieldRolePlaceholder')} onChange={(e) => patch({ role: e.target.value })} />
        </Field>
        <Field label={t('people.fieldSkills')} hint={t('people.fieldSkillsHint')}>
          <input className="input" value={form.skills} placeholder="React, TypeScript" onChange={(e) => patch({ skills: e.target.value })} />
        </Field>
      </div>

      <Field label={t('people.fieldProjects')}>
        <div className="assignment-list">
          {form.assignments.map((a, index) => (
            <div key={index} className="assignment-row">
              <select
                className="select"
                value={a.projectId}
                onChange={(e) => {
                  const next = [...form.assignments];
                  next[index] = { ...next[index], projectId: e.target.value };
                  patch({ assignments: next });
                }}
              >
                <option value="">—</option>
                {availableProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                {a.projectId && !availableProjects.some((p) => p.id === a.projectId) ? (
                  <option value={a.projectId}>{a.projectId}</option>
                ) : null}
              </select>
              <input
                className="input"
                value={a.role}
                placeholder={t('people.projectRolePlaceholder')}
                onChange={(e) => {
                  const next = [...form.assignments];
                  next[index] = { ...next[index], role: e.target.value };
                  patch({ assignments: next });
                }}
              />
              <IconButton
                icon="trash"
                label={t('people.assignmentRemove')}
                onClick={() => patch({ assignments: form.assignments.filter((_, i) => i !== index) })}
              />
            </div>
          ))}
          {availableProjects.length === 0 ? (
            <div className="field-hint">{t('people.noProjectsHint')}</div>
          ) : (
            <Button
              size="sm"
              icon="plus"
              onClick={() => patch({ assignments: [...form.assignments, { projectId: availableProjects[0].id, role: '' }] })}
            >
              {t('people.addProject')}
            </Button>
          )}
        </div>
      </Field>

      <Field label={t('people.fieldNotes')}>
        <textarea className="textarea" value={form.notes} placeholder={t('people.fieldNotesPlaceholder')} onChange={(e) => patch({ notes: e.target.value })} />
      </Field>

      {data.customFields.length > 0 ? (
        <>
          <div className="section-title">{t('people.customSection')}</div>
          <div className="field-row">
            {data.customFields.map((def) => {
              const raw = form.custom[def.id];
              if (def.type === 'select') {
                const current = String(raw ?? '');
                return (
                  <Field key={def.id} label={def.label}>
                    <select className="select" value={current} onChange={(e) => setCustom(def.id, e.target.value)}>
                      <option value="">—</option>
                      {def.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                      {current && !def.options.includes(current) ? <option value={current}>{current}</option> : null}
                    </select>
                  </Field>
                );
              }
              if (def.type === 'multiselect') {
                const list = Array.isArray(raw) ? raw : [];
                return (
                  <Field key={def.id} label={def.label}>
                    <div className="chip-options">
                      {def.options.length === 0 ? <span className="field-hint">—</span> : null}
                      {def.options.map((opt) => (
                        <label key={opt} className={`chip-option ${list.includes(opt) ? 'chip-option-active' : ''}`}>
                          <input type="checkbox" checked={list.includes(opt)} onChange={() => toggleMulti(def.id, opt)} />
                          {opt}
                        </label>
                      ))}
                    </div>
                  </Field>
                );
              }
              return (
                <Field key={def.id} label={def.label}>
                  <input
                    className="input"
                    type={def.type === 'number' ? 'number' : def.type === 'date' ? 'date' : 'text'}
                    value={String(raw ?? '')}
                    onChange={(e) => setCustom(def.id, e.target.value)}
                  />
                </Field>
              );
            })}
          </div>
        </>
      ) : null}
    </Modal>
  );
}