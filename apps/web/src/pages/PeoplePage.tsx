import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, ConfirmDialog, EmptyState, Icon, IconButton } from '@askproject/ui';
import { collectFacets, filterPeople, getProjectName, statusLabel, type Person } from '@askproject/core';
import { t } from '../i18n';
import { useAppStore } from '../lib/store';
import { Avatar } from '../components/Avatar';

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

  const [deleteTarget, setDeleteTarget] = useState<Person | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(480);

  const filtered = useMemo(
    () => filterPeople(data.people, { keyword, department, status, projectId: project }),
    [data.people, keyword, department, status, project],
  );
  const facets = useMemo(() => collectFacets(data.people), [data.people]);
  const hasFilter = !!(keyword.trim() || status || department || project);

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
  }, [keyword, status, department, project]);

  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 4);
  const end = Math.min(filtered.length, start + Math.ceil(viewportH / ROW_HEIGHT) + 8);
  const visible = filtered.slice(start, end);

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-desc">
            {hasFilter ? t('people.filteredCount', { count: filtered.length, total: data.people.length }) : t('people.count', { count: data.people.length })}
          </p>
        </div>
        <div className="page-head-actions">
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
                return (
                  <div
                    key={person.id}
                    className="people-row"
                    role="row"
                    tabIndex={0}
                    style={{ transform: `translateY(${rowIndex * ROW_HEIGHT}px)`, height: ROW_HEIGHT }}
                    onClick={() => openDetail(person.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') openDetail(person.id);
                    }}
                  >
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
          if (target) void deletePerson(target.id);
        }}
      />
    </div>
  );
}