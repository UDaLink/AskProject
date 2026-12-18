import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, ConfirmDialog, EmptyState, Field, Icon, IconButton, Modal, SegmentedControl } from '@askproject/ui';
import { collectFacets, filterPeople, getProjectName, statusLabel, type Person } from '@askproject/core';
import { t } from '../i18n';
import { useAppStore } from '../lib/store';
import { Avatar } from '../components/Avatar';
import { PeopleImportModal } from '../components/PeopleImportModal';

const ROW_HEIGHT = 58;

export function PeoplePage() {
  const data = useAppStore((s) => s.ws.data);
  const keyword = useAppStore((s) => s.peopleKeyword);
  const status = useAppStore((s) => s.peopleStatus);
  const department = useAppStore((s) => s.peopleDepartment);
  const project = useAppStore((s) => s.peopleProject);
  const setFilter = useAppStore((s) => s.setPeopleFilter);
  const clearFilters = useAppStore((s) => s.clearPeopleFilters);
  const openEditor = useAppStore((s) => s.openPersonEditor);
  const openDetail = useAppStore((s) => s.openPersonDetail);
  const deletePerson = useAppStore((s) => s.deletePerson);
  const bulkUpdatePeople = useAppStore((s) => s.bulkUpdatePeople);
  const bulkDeletePeople = useAppStore((s) => s.bulkDeletePeople);
  const exportPeopleCsv = useAppStore((s) => s.exportPeopleCsv);

  const [deleteTarget, setDeleteTarget] = useState<Person | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [bulkStatusOpen, setBulkStatusOpen] = useState(false);
  const [bulkStatusValue, setBulkStatusValue] = useState('active');
  const [bulkDeptOpen, setBulkDeptOpen] = useState(false);
  const [bulkDeptValue, setBulkDeptValue] = useState('');
  const [bulkDeptError, setBulkDeptError] = useState('');
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(480);

  const filtered = useMemo(
    () => filterPeople(data.people, { keyword, department, status, projectId: project }),
    [data.people, keyword, department, status, project],
  );
  const facets = useMemo(() => collectFacets(data.people), [data.people]);
  const hasFilter = !!(keyword.trim() || status || department || project);

  const selectedSet = useMemo(() => {
    const existing = new Set(data.people.map((p) => p.id));
    return new Set(selectedIds.filter((id) => existing.has(id)));
  }, [selectedIds, data.people]);
  const selectedCount = selectedSet.size;
  const allSelected = filtered.length > 0 && filtered.every((p) => selectedSet.has(p.id));
  const someSelected = filtered.some((p) => selectedSet.has(p.id));

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected && !allSelected;
  }, [someSelected, allSelected]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = (): void => setViewportH(el.clientHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setScrollTop(0);
    setSelectedIds([]);
  }, [keyword, status, department, project]);

  const toggleAll = (): void => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((p) => p.id));
    }
  };

  const toggleRow = (id: string): void => {
    setSelectedIds((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  };

  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 4);
  const end = Math.min(filtered.length, start + Math.ceil(viewportH / ROW_HEIGHT) + 8);
  const visible = filtered.slice(start, end);

  const onConfirmBulkStatus = async (): Promise<void> => {
    const ids = [...selectedSet];
    setBulkBusy(true);
    try {
      const changed = await bulkUpdatePeople(ids, { status: bulkStatusValue });
      setBulkStatusOpen(false);
      if (changed > 0) setSelectedIds([]);
    } finally {
      setBulkBusy(false);
    }
  };

  const onConfirmBulkDept = async (): Promise<void> => {
    const value = bulkDeptValue.trim();
    if (!value) {
      setBulkDeptError(t('people.bulkDepartmentRequired'));
      return;
    }
    const ids = [...selectedSet];
    setBulkBusy(true);
    try {
      const changed = await bulkUpdatePeople(ids, { department: value });
      setBulkDeptOpen(false);
      if (changed > 0) setSelectedIds([]);
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-desc">
            {hasFilter ? t('people.filteredCount', { count: filtered.length, total: data.people.length }) : t('people.count', { count: data.people.length })}
          </p>
        </div>
        <div className="page-head-actions">
          <Button icon="upload" onClick={() => setImportOpen(true)}>
            {t('people.import')}
          </Button>
          <Button icon="download" disabled={filtered.length === 0} onClick={() => exportPeopleCsv(filtered)}>
            {t('people.exportCsv')}
          </Button>
          <Button variant="primary" icon="user-plus" onClick={() => openEditor()}>
            {t('people.new')}
          </Button>
        </div>
      </div>

      <div className="toolbar card">
        <div className="toolbar-search">
          <Icon name="search" size={15} />
          <input
            className="toolbar-input"
            value={keyword}
            placeholder={t('people.searchPlaceholder')}
            onChange={(e) => setFilter({ peopleKeyword: e.target.value })}
            aria-label={t('common.search')}
          />
        </div>
        <div className="toolbar-filters">
          <select
            className="select toolbar-select"
            aria-label={t('people.filterStatus')}
            value={status}
            onChange={(e) => setFilter({ peopleStatus: e.target.value })}
          >
            <option value="">{t('people.filterStatusPlaceholder')}</option>
            <option value="active">{t('status.active')}</option>
            <option value="leave">{t('status.leave')}</option>
            <option value="inactive">{t('status.inactive')}</option>
          </select>
          <select
            className="select toolbar-select"
            aria-label={t('people.filterDepartment')}
            value={department}
            onChange={(e) => setFilter({ peopleDepartment: e.target.value })}
          >
            <option value="">{t('people.filterDepartmentPlaceholder')}</option>
            {facets.departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            className="select toolbar-select"
            aria-label={t('people.filterProject')}
            value={project}
            onChange={(e) => setFilter({ peopleProject: e.target.value })}
          >
            <option value="">{t('people.filterProjectPlaceholder')}</option>
            {data.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {hasFilter ? (
            <Button variant="ghost" size="sm" icon="x" onClick={clearFilters}>
              {t('people.clearFilters')}
            </Button>
          ) : null}
        </div>
      </div>

      {selectedCount > 0 ? (
        <div className="bulk-bar card">
          <span className="bulk-count">{t('people.selectedCount', { count: selectedCount })}</span>
          <div className="bulk-actions">
            <Button
              size="sm"
              icon="check"
              onClick={() => {
                setBulkStatusValue('active');
                setBulkStatusOpen(true);
              }}
            >
              {t('people.bulkStatus')}
            </Button>
            <Button
              size="sm"
              icon="edit"
              onClick={() => {
                setBulkDeptValue('');
                setBulkDeptError('');
                setBulkDeptOpen(true);
              }}
            >
              {t('people.bulkDepartment')}
            </Button>
            <Button size="sm" variant="danger" icon="trash" onClick={() => setBulkDeleteOpen(true)}>
              {t('people.bulkDelete')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedIds([])}>
              {t('people.clearSelection')}
            </Button>
          </div>
        </div>
      ) : null}

      {data.people.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="users"
            title={t('people.empty')}
            description={t('people.emptyDesc')}
            action={
              <Button variant="primary" icon="user-plus" onClick={() => openEditor()}>
                {t('people.new')}
              </Button>
            }
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="search"
            title={t('people.emptyFiltered')}
            description={t('people.emptyFilteredDesc')}
            action={<Button onClick={clearFilters}>{t('people.clearFilters')}</Button>}
          />
        </div>
      ) : (
        <div className="people-table card">
          <div className="people-head">
            <span className="col-select">
              <input
                ref={selectAllRef}
                type="checkbox"
                aria-label={t('people.selectAll')}
                title={t('people.selectAll')}
                checked={allSelected}
                onChange={toggleAll}
              />
            </span>
            <span>{t('people.colName')}</span>
            <span className="col-dept">{t('people.colDepartment')}</span>
            <span className="col-title">{t('people.colTitle')}</span>
            <span className="col-skills">{t('people.colSkills')}</span>
            <span className="col-projects">{t('people.colProjects')}</span>
            <span>{t('people.colStatus')}</span>
            <span className="col-actions">{t('common.actions')}</span>
          </div>
          <div
            className="people-scroll"
            ref={scrollRef}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            role="rowgroup"
          >
            <div className="people-spacer" style={{ height: filtered.length * ROW_HEIGHT }}>
              {visible.map((person, i) => {
                const rowIndex = start + i;
                const projects = person.projectRoles.map((r) => getProjectName(data, r.projectId));
                const tone = person.status === 'active' ? 'success' : person.status === 'leave' ? 'warning' : 'default';
                const checked = selectedSet.has(person.id);
                return (
                  <div
                    key={person.id}
                    className={`people-row ${checked ? 'people-row-selected' : ''}`}
                    role="row"
                    tabIndex={0}
                    style={{ transform: `translateY(${rowIndex * ROW_HEIGHT}px)`, height: ROW_HEIGHT }}
                    onClick={() => openDetail(person.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !(e.target instanceof HTMLInputElement)) openDetail(person.id);
                    }}
                  >
                    <span className="col-select" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={t('people.selectRow', { name: person.name })}
                        checked={checked}
                        onChange={() => toggleRow(person.id)}
                      />
                    </span>
                    <span className="cell-name">
                      <Avatar name={person.name} size={32} />
                      <span className="cell-name-text">
                        <span className="cell-name-main">{person.name}</span>
                        <span className="cell-name-sub">{person.email || person.phone || ''}</span>
                      </span>
                    </span>
                    <span className="col-dept cell-ellipsis">{person.department || '—'}</span>
                    <span className="col-title cell-ellipsis">
                      {[person.title, person.role].filter(Boolean).join(' · ') || '—'}
                    </span>
                    <span className="col-skills cell-tags">
                      {person.skills.length ? (
                        <>
                          {person.skills.slice(0, 2).map((s) => (
                            <span key={s} className="tag">
                              {s}
                            </span>
                          ))}
                          {person.skills.length > 2 ? <span className="tag tag-more">+{person.skills.length - 2}</span> : null}
                        </>
                      ) : (
                        <span className="faint">—</span>
                      )}
                    </span>
                    <span className="col-projects cell-ellipsis">
                      {projects.length ? `${projects[0]}${projects.length > 1 ? ` +${projects.length - 1}` : ''}` : '—'}
                    </span>
                    <span>
                      <Badge tone={tone}>{statusLabel(person.status)}</Badge>
                    </span>
                    <span className="col-actions" onClick={(e) => e.stopPropagation()}>
                      <IconButton
                        icon="edit"
                        label={t('common.edit')}
                        size={16}
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditor(person.id);
                        }}
                      />
                      <IconButton
                        icon="trash"
                        label={t('common.delete')}
                        size={16}
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(person);
                        }}
                      />
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title={t('people.deleteTitle')}
        description={deleteTarget ? t('people.deleteDesc', { name: deleteTarget.name }) : ''}
        confirmText={t('common.delete')}
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) {
            setSelectedIds((list) => list.filter((id) => id !== target.id));
            void deletePerson(target.id);
          }
        }}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        title={t('people.bulkDeleteTitle')}
        description={t('people.bulkDeleteDesc', { count: selectedCount })}
        confirmText={t('common.delete')}
        danger
        onCancel={() => setBulkDeleteOpen(false)}
        onConfirm={() => {
          const ids = [...selectedSet];
          setBulkDeleteOpen(false);
          void bulkDeletePeople(ids).then((removed) => {
            if (removed > 0) setSelectedIds([]);
          });
        }}
      />

      <Modal
        open={bulkStatusOpen}
        size="sm"
        title={t('people.bulkStatusTitle')}
        onClose={() => setBulkStatusOpen(false)}
        footer={
          <>
            <Button onClick={() => setBulkStatusOpen(false)}>{t('common.cancel')}</Button>
            <Button variant="primary" loading={bulkBusy} onClick={() => void onConfirmBulkStatus()}>
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        <p className="bulk-dialog-desc">{t('people.bulkStatusDesc', { count: selectedCount })}</p>
        <SegmentedControl
          ariaLabel={t('people.bulkStatusTitle')}
          value={bulkStatusValue}
          onChange={setBulkStatusValue}
          options={[
            { value: 'active', label: t('status.active') },
            { value: 'leave', label: t('status.leave') },
            { value: 'inactive', label: t('status.inactive') },
          ]}
        />
      </Modal>

      <Modal
        open={bulkDeptOpen}
        size="sm"
        title={t('people.bulkDepartmentTitle')}
        onClose={() => setBulkDeptOpen(false)}
        footer={
          <>
            <Button onClick={() => setBulkDeptOpen(false)}>{t('common.cancel')}</Button>
            <Button variant="primary" loading={bulkBusy} onClick={() => void onConfirmBulkDept()}>
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        <p className="bulk-dialog-desc">{t('people.bulkDepartmentDesc', { count: selectedCount })}</p>
        <Field error={bulkDeptError || undefined}>
          <input
            className="input"
            autoFocus
            list="people-dept-options"
            value={bulkDeptValue}
            placeholder={t('people.bulkDepartmentPlaceholder')}
            onChange={(e) => {
              setBulkDeptValue(e.target.value);
              if (bulkDeptError) setBulkDeptError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void onConfirmBulkDept();
            }}
          />
          <datalist id="people-dept-options">
            {facets.departments.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </Field>
      </Modal>

      <PeopleImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}