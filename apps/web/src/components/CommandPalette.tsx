import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from '@askproject/ui';
import { t } from '../i18n';
import { useAppStore } from '../lib/store';

interface Command {
  id: string;
  group: 'pages' | 'actions' | 'people';
  label: string;
  sub?: string;
  icon: IconName;
  keywords: string;
  run: () => void;
}

export function CommandPalette() {
  const open = useAppStore((s) => s.paletteOpen);
  const setOpen = useAppStore((s) => s.setPaletteOpen);
  const setPage = useAppStore((s) => s.setPage);
  const openPersonEditor = useAppStore((s) => s.openPersonEditor);
  const openPersonDetail = useAppStore((s) => s.openPersonDetail);
  const openProjectEditor = useAppStore((s) => s.openProjectEditor);
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const drawerOpen = useAppStore((s) => s.drawerOpen);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const syncNow = useAppStore((s) => s.syncNow);
  const people = useAppStore((s) => s.ws.data.people);

  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!useAppStore.getState().paletteOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const commands = useMemo<Command[]>(() => {
    const close = () => setOpen(false);
    const pages: Command[] = [
      { id: 'go-people', group: 'pages', label: t('palette.goPeople'), icon: 'users', keywords: 'people 人员 人员管理', run: () => setPage('people') },
      { id: 'go-projects', group: 'pages', label: t('palette.goProjects'), icon: 'folder', keywords: 'projects 项目 项目管理', run: () => setPage('projects') },
      { id: 'go-materials', group: 'pages', label: t('palette.goMaterials'), icon: 'file', keywords: 'materials 资料 资料管理', run: () => setPage('materials') },
      { id: 'go-settings', group: 'pages', label: t('palette.goSettings'), icon: 'settings', keywords: 'settings 设置 系统设置', run: () => setPage('settings') },
    ];
    const actions: Command[] = [
      {
        id: 'new-person',
        group: 'actions',
        label: t('palette.newPerson'),
        icon: 'user-plus',
        keywords: 'new person 新建 人员',
        run: () => {
          setPage('people');
          openPersonEditor();
        },
      },
      {
        id: 'new-project',
        group: 'actions',
        label: t('palette.newProject'),
        icon: 'folder',
        keywords: 'new project 新建 项目',
        run: () => {
          setPage('projects');
          openProjectEditor();
        },
      },
      { id: 'upload-material', group: 'actions', label: t('palette.uploadMaterial'), icon: 'upload', keywords: 'upload 上传 资料 资料管理', run: () => setPage('materials') },
      { id: 'toggle-ai', group: 'actions', label: t('palette.openAi'), icon: 'sparkles', keywords: 'ai 助手', run: () => toggleDrawer(!drawerOpen) },
      { id: 'toggle-theme', group: 'actions', label: t('palette.toggleTheme'), icon: 'moon', keywords: 'theme 主题 深色 浅色', run: toggleTheme },
      { id: 'sync-now', group: 'actions', label: t('palette.syncNow'), icon: 'refresh', keywords: 'sync 同步 webdav', run: () => void syncNow() },
    ];
    const peopleCmds: Command[] = people.map((p) => ({
      id: `person-${p.id}`,
      group: 'people',
      label: p.name,
      sub: [p.department, p.title].filter(Boolean).join(' · '),
      icon: 'users',
      keywords: [p.name, p.department, p.title, p.phone, p.email, ...p.skills].filter(Boolean).join(' '),
      run: () => {
        setPage('people');
        openPersonDetail(p.id);
      },
    }));
    return [...pages, ...actions, ...peopleCmds].map((c) => ({ ...c, run: () => { c.run(); close(); } }));
  }, [people, setPage, openPersonEditor, openPersonDetail, openProjectEditor, toggleDrawer, drawerOpen, toggleTheme, syncNow, setOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands.filter((c) => c.group !== 'people').slice(0, 10);
    return commands.filter((c) => `${c.label} ${c.sub ?? ''} ${c.keywords}`.toLowerCase().includes(q)).slice(0, 30);
  }, [commands, query]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  const groups: Array<{ key: Command['group']; label: string }> = [
    { key: 'pages', label: t('palette.pages') },
    { key: 'actions', label: t('palette.actions') },
    { key: 'people', label: t('palette.people') },
  ];

  return (
    <div className="palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={t('palette.placeholder')}>
        <div className="palette-input-row">
          <Icon name="search" size={17} />
          <input
            ref={inputRef}
            className="palette-input"
            value={query}
            placeholder={t('palette.placeholder')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(filtered.length - 1, a + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                filtered[active]?.run();
              }
            }}
          />
        </div>
        <div className="palette-list">
          {filtered.length === 0 ? (
            <div className="palette-empty">{t('palette.empty')}</div>
          ) : (
            groups.map((g) => {
              const items = filtered.filter((c) => c.group === g.key);
              if (!items.length) return null;
              return (
                <div key={g.key} className="palette-group">
                  <div className="palette-group-label">{g.label}</div>
                  {items.map((cmd) => {
                    const index = filtered.indexOf(cmd);
                    return (
                      <button
                        key={cmd.id}
                        type="button"
                        className={`palette-item ${index === active ? 'palette-item-active' : ''}`}
                        onMouseEnter={() => setActive(index)}
                        onClick={() => cmd.run()}
                      >
                        <Icon name={cmd.icon} size={16} />
                        <span className="palette-item-label">{cmd.label}</span>
                        {cmd.sub ? <span className="palette-item-sub">{cmd.sub}</span> : null}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
        <div className="palette-footer">{t('palette.hint')}</div>
      </div>
    </div>
  );
}