import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Icon, Modal } from '@askproject/ui';
import { diffPersonInputs } from '@askproject/core';
import { t, type MessageKey } from '../i18n';
import { useAppStore } from '../lib/store';

export function DraftModal() {
  const draft = useAppStore((s) => s.draft);
  const data = useAppStore((s) => s.ws.data);
  const applyDraftSelected = useAppStore((s) => s.applyDraftSelected);
  const discardDraft = useAppStore((s) => s.discardDraft);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (draft) {
      setSelected(new Set(draft.items.map((it) => it.id)));
      setBusy(false);
    }
  }, [draft?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const diffsByItem = useMemo(() => {
    const map = new Map<string, ReturnType<typeof diffPersonInputs>>();
    if (!draft) return map;
    for (const item of draft.items) map.set(item.id, diffPersonInputs(item.before, item.after, data));
    return map;
  }, [draft, data]);

  if (!draft) return null;

  const allSelected = draft.items.length > 0 && selected.size === draft.items.length;

  const toggle = (id: string): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = (): void => {
    setSelected(allSelected ? new Set() : new Set(draft.items.map((it) => it.id)));
  };

  const warningText = (code: string): string => {
    const key = `draft.warning.${code}` as MessageKey;
    const text = t(key);
    return text.startsWith('draft.warning.') ? code : text;
  };

  const onConfirm = async (): Promise<void> => {
    if (selected.size === 0) return;
    setBusy(true);
    try {
      await applyDraftSelected([...selected]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      size="xl"
      title={t('draft.title')}
      onClose={discardDraft}
      headerExtra={<Badge tone="accent">{t('draft.subtitle', { count: draft.items.length })}</Badge>}
      footer={
        <>
          <Button variant="ghost" onClick={discardDraft} disabled={busy}>
            {t('draft.discard')}
          </Button>
          <div style={{ flex: 1 }} />
          <span className="faint" style={{ fontSize: 12 }}>
            {t('draft.selectHint')}
          </span>
          <Button variant="primary" icon="check" loading={busy} disabled={selected.size === 0} onClick={() => void onConfirm()}>
            {t('draft.confirm', { count: selected.size })}
          </Button>
        </>
      }
    >
      <div className="draft-summary">
        <div className="draft-summary-main">
          <span className="draft-summary-label">{t('draft.summary')}</span>
          <span>{draft.summary}</span>
        </div>
        <div className="draft-summary-meta">
          {draft.attachmentIds.length > 0 ? <span className="tag">{t('draft.sourceFiles', { count: draft.attachmentIds.length })}</span> : null}
          <span className="tag">{t('draft.selected', { selected: selected.size, total: draft.items.length })}</span>
        </div>
      </div>

      {draft.projectsToCreate.length > 0 ? (
        <div className="draft-projects-note">
          <Icon name="folder" size={14} />
          <span>{t('draft.projectsToCreate', { names: draft.projectsToCreate.join('、') })}</span>
        </div>
      ) : null}

      <label className="checkbox draft-select-all">
        <input type="checkbox" checked={allSelected} onChange={toggleAll} />
        <span>{t('draft.selectAll')}</span>
      </label>

      {draft.items.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-title">{t('draft.noChanges')}</div>
        </div>
      ) : (
        <div className="draft-items">
          {draft.items.map((item) => {
            const diffs = diffsByItem.get(item.id) ?? [];
            const checked = selected.has(item.id);
            return (
              <div key={item.id} className={`draft-item ${checked ? '' : 'draft-item-off'}`}>
                <div className="draft-item-head">
                  <label className="checkbox">
                    <input type="checkbox" checked={checked} onChange={() => toggle(item.id)} />
                  </label>
                  <Badge tone={item.kind === 'create' ? 'success' : 'accent'}>
                    {item.kind === 'create' ? t('draft.new') : t('draft.update')}
                  </Badge>
                  <span className="draft-item-name">{item.personName}</span>
                  {item.matchedBy ? (
                    <span className="faint draft-match">
                      {item.matchedBy === 'id' ? t('draft.matchById') : t('draft.matchByName')}
                    </span>
                  ) : null}
                  {item.warnings?.map((code) => (
                    <span key={code} className="badge badge-warning">
                      <Icon name="alert-circle" size={12} />
                      {warningText(code)}
                    </span>
                  ))}
                </div>
                {diffs.length > 0 ? (
                  <div className="draft-diff">
                    {diffs.map((d, i) => (
                      <div key={`${d.field}-${i}`} className="draft-diff-row">
                        <span className="draft-diff-label">{d.label}</span>
                        <span className="draft-diff-from">{d.from || '—'}</span>
                        <Icon name="chevron-right" size={13} />
                        <span className="draft-diff-to">{d.to || '—'}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="field-hint" style={{ paddingLeft: 28 }}>
                    {t('draft.noChanges')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}