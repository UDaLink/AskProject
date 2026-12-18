import { useMemo, useRef, useState } from 'react';
import { Badge, Button, Modal, SegmentedControl } from '@askproject/ui';
import {
  normalizeNameKey,
  parseCsv,
  parsePeopleImportTable,
  type PeopleImportIssue,
  type PeopleImportMode,
  type PeopleImportRow,
  type PeopleImportTable,
} from '@askproject/core';
import { t, type MessageKey } from '../i18n';
import { useAppStore } from '../lib/store';

const PREVIEW_ROW_LIMIT = 200;

function issueText(issue: PeopleImportIssue): string {
  const key = `people.importIssue.${issue.code}` as MessageKey;
  return t(key, {
    row: issue.row ?? '',
    field: issue.field ?? '',
    value: issue.value ?? '',
  });
}

async function readTableFromFile(file: File): Promise<string[][]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.csv')) {
    return parseCsv(await file.text());
  }
  if (lower.endsWith('.xlsx')) {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const sheetName = wb.SheetNames[0];
    if (!sheetName) return [];
    const sheet = wb.Sheets[sheetName];
    if (!sheet) return [];
    const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }) as unknown[][];
    return raw.map((row) => row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))));
  }
  throw new Error('unsupported');
}

function rowSummary(row: PeopleImportRow): string {
  const parts: string[] = [];
  if (row.input.department) parts.push(row.input.department);
  if (row.input.title) parts.push(row.input.title);
  if (row.input.skills?.length) parts.push(row.input.skills.join('、'));
  if (row.projects.length) parts.push(row.projects.map((p) => (p.role ? `${p.name}:${p.role}` : p.name)).join('; '));
  return parts.join(' · ');
}

export function PeopleImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const data = useAppStore((s) => s.ws.data);
  const importPeople = useAppStore((s) => s.importPeople);
  const downloadPeopleTemplate = useAppStore((s) => s.downloadPeopleTemplate);

  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<PeopleImportTable | null>(null);
  const [mode, setMode] = useState<PeopleImportMode>('skip');
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  const reset = (): void => {
    setFileName('');
    setParsed(null);
    setMode('skip');
    setLoading(false);
    setImporting(false);
    setError('');
  };

  const close = (): void => {
    if (importing) return;
    reset();
    onClose();
  };

  const counts = useMemo(() => {
    const rows = parsed?.rows ?? [];
    let validNew = 0;
    let validExisting = 0;
    let invalid = 0;
    for (const row of rows) {
      if (row.issues.length > 0) invalid++;
      else if (row.existingId) validExisting++;
      else validNew++;
    }
    return { total: rows.length, validNew, validExisting, invalid, valid: validNew + validExisting };
  }, [parsed]);

  const projectsToCreate = useMemo(() => {
    const rows = parsed?.rows ?? [];
    const existing = new Set(data.projects.map((p) => normalizeNameKey(p.name)));
    const out: string[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (row.issues.length > 0) continue;
      for (const ref of row.projects) {
        const key = normalizeNameKey(ref.name);
        if (existing.has(key) || seen.has(key)) continue;
        seen.add(key);
        out.push(ref.name);
      }
    }
    return out;
  }, [parsed, data.projects]);

  const onPickFile = async (file: File): Promise<void> => {
    setLoading(true);
    setError('');
    setParsed(null);
    setFileName(file.name);
    try {
      const table = await readTableFromFile(file);
      const result = parsePeopleImportTable(table, data);
      if (result.missingName) {
        setError(t('people.importMissingName'));
        return;
      }
      if (result.rows.length === 0) {
        setError(t('people.importEmpty'));
        return;
      }
      setParsed(result);
    } catch (err) {
      if (err instanceof Error && err.message === 'unsupported') {
        setError(t('people.importUnsupported'));
      } else {
        setError(t('people.importParseFailed', { message: err instanceof Error ? err.message : String(err) }));
      }
    } finally {
      setLoading(false);
    }
  };

  const onConfirm = async (): Promise<void> => {
    if (!parsed || counts.valid === 0) return;
    setImporting(true);
    try {
      const res = await importPeople(parsed.rows, mode);
      if (res) close();
    } finally {
      setImporting(false);
    }
  };

  const previewRows = parsed ? parsed.rows.slice(0, PREVIEW_ROW_LIMIT) : [];

  return (
    <Modal
      open={open}
      size="xl"
      title={t('people.importTitle')}
      onClose={close}
      footer={
        <>
          <Button onClick={close} disabled={importing}>
            {t('people.importCancel')}
          </Button>
          <Button
            variant="primary"
            icon="upload"
            disabled={!parsed || counts.valid === 0}
            loading={importing}
            onClick={() => void onConfirm()}
          >
            {t('people.importConfirm', { count: counts.valid })}
          </Button>
        </>
      }
    >
      <input
        ref={inputRef}
        type="file"
        hidden
        accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void onPickFile(file);
        }}
      />

      <p className="import-intro">{t('people.importIntro')}</p>
      <p className="import-intro faint">{t('people.importTemplateHint')}</p>

      <div className="import-actions">
        <Button icon="upload" loading={loading} onClick={() => inputRef.current?.click()}>
          {parsed || fileName ? t('people.importRechoose') : t('people.importChoose')}
        </Button>
        <Button icon="download" onClick={downloadPeopleTemplate}>
          {t('people.importTemplate')}
        </Button>
        {fileName ? <span className="import-filename faint">{fileName}</span> : null}
      </div>

      {error ? (
        <div className="import-error">
          <Badge tone="danger">{t('people.importStatusInvalid')}</Badge>
          <span>{error}</span>
        </div>
      ) : null}

      {parsed && counts.valid === 0 ? (
        <div className="import-error">
          <Badge tone="danger">{t('people.importNoValid')}</Badge>
        </div>
      ) : null}

      {parsed ? (
        <>
          <div className="import-summary">
            <div className="import-summary-text">
              {t('people.importSummary', {
                total: counts.total,
                created: counts.validNew,
                duplicates: counts.validExisting,
                invalid: counts.invalid,
              })}
            </div>
            {counts.validExisting > 0 ? (
              <div className="import-mode">
                <span className="field-label">{t('people.importMode')}</span>
                <SegmentedControl
                  ariaLabel={t('people.importMode')}
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'skip', label: t('people.importModeSkip') },
                    { value: 'update', label: t('people.importModeUpdate') },
                  ]}
                />
                <span className="field-hint">
                  {mode === 'skip' ? t('people.importModeSkipDesc') : t('people.importModeUpdateDesc')}
                </span>
              </div>
            ) : null}
            {projectsToCreate.length > 0 ? (
              <div className="import-note import-note-accent">
                {t('people.importProjectsCreate', { names: projectsToCreate.join('、') })}
              </div>
            ) : null}
            {parsed.unknownHeaders.length > 0 ? (
              <div className="import-note faint">
                {t('people.importUnknownHeaders', { names: parsed.unknownHeaders.join('、') })}
              </div>
            ) : null}
          </div>

          <div className="import-preview">
            <table className="import-table">
              <thead>
                <tr>
                  <th className="import-col-row">#</th>
                  <th>{t('people.colName')}</th>
                  <th>{t('people.importColSummary')}</th>
                  <th>{t('people.importColResult')}</th>
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row) => {
                  const invalid = row.issues.length > 0;
                  const status = invalid ? (
                    <Badge tone="danger">{t('people.importStatusInvalid')}</Badge>
                  ) : row.existingId ? (
                    mode === 'skip' ? (
                      <Badge>{t('people.importStatusSkip')}</Badge>
                    ) : (
                      <Badge tone="accent">{t('people.importStatusUpdate')}</Badge>
                    )
                  ) : (
                    <Badge tone="success">{t('people.importStatusNew')}</Badge>
                  );
                  return (
                    <tr key={row.rowNumber} className={invalid ? 'import-row-invalid' : undefined}>
                      <td className="import-col-row">{row.rowNumber}</td>
                      <td className="import-cell-name">{row.name || '—'}</td>
                      <td className="import-cell-summary">
                        <span>{rowSummary(row) || '—'}</span>
                        {invalid ? (
                          <span className="import-issues">{row.issues.map(issueText).join('；')}</span>
                        ) : null}
                      </td>
                      <td className="import-col-status">{status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {parsed.rows.length > PREVIEW_ROW_LIMIT ? (
              <div className="import-limit faint">
                {t('people.importRowsLimited', { shown: PREVIEW_ROW_LIMIT, total: parsed.rows.length })}
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </Modal>
  );
}