import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, IconButton, Modal, Spinner } from '@askproject/ui';
import { parseCsv, type AttachmentMeta } from '@askproject/core';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { t } from '../i18n';
import { getWorkspaceInstance, useAppStore } from '../lib/store';
import { getExtension } from '../lib/parse';
import { MarkdownLite } from './MarkdownLite';

const PREVIEWABLE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'pdf', 'txt', 'md', 'markdown', 'csv']);
const TEXT_PREVIEW_LIMIT = 200_000;
const CSV_DISPLAY_LIMIT = 300;

export function canPreviewFile(name: string): boolean {
  return PREVIEWABLE_EXTENSIONS.has(getExtension(name));
}

type PreviewState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'image'; url: string }
  | { status: 'text'; text: string; truncated: boolean }
  | { status: 'markdown'; text: string; truncated: boolean }
  | { status: 'csv'; rows: string[][]; truncated: boolean }
  | { status: 'pdf'; blob: Blob };

function PdfPreview({ blob }: { blob: Blob }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;
    setLoading(true);
    setError('');
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        const buffer = await blob.arrayBuffer();
        const task = pdfjs.getDocument({ data: new Uint8Array(buffer) });
        loadedDoc = await task.promise;
        if (cancelled) {
          void loadedDoc.destroy();
          return;
        }
        setDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        setPageNum(1);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      if (loadedDoc) void loadedDoc.destroy();
    };
  }, [blob]);

  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    let cancelRender: (() => void) | null = null;
    setRendering(true);
    setError('');
    (async () => {
      try {
        const page = await doc.getPage(pageNum);
        if (cancelled) return;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        const outputScale = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: 1.2 * zoom });
        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const task = page.render({
          canvasContext: ctx,
          viewport,
          ...(outputScale !== 1 ? { transform: [outputScale, 0, 0, outputScale, 0, 0] } : {}),
        });
        cancelRender = () => task.cancel();
        await task.promise;
        if (!cancelled) setRendering(false);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof Error && err.name === 'RenderingCancelledException') return;
        setError(err instanceof Error ? err.message : String(err));
        setRendering(false);
      }
    })();
    return () => {
      cancelled = true;
      cancelRender?.();
    };
  }, [doc, pageNum, zoom]);

  if (loading) {
    return (
      <div className="preview-state">
        <Spinner /> {t('materials.previewLoading')}
      </div>
    );
  }
  if (error && !doc) {
    return <div className="preview-state preview-state-error">{t('materials.previewFailed', { message: error })}</div>;
  }

  return (
    <div className="pdf-preview">
      <div className="pdf-toolbar">
        <div className="pdf-nav">
          <IconButton
            icon="chevron-left"
            label={t('materials.previewPrev')}
            size={15}
            disabled={pageNum <= 1}
            onClick={() => setPageNum((n) => Math.max(1, n - 1))}
          />
          <span className="pdf-page-indicator">{t('materials.previewPage', { page: pageNum, total: numPages })}</span>
          <IconButton
            icon="chevron-right"
            label={t('materials.previewNext')}
            size={15}
            disabled={pageNum >= numPages}
            onClick={() => setPageNum((n) => Math.min(numPages, n + 1))}
          />
        </div>
        <div className="pdf-zoom">
          <Button
            size="sm"
            aria-label={t('materials.previewZoomOut')}
            title={t('materials.previewZoomOut')}
            disabled={zoom <= 0.6}
            onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.2) * 10) / 10))}
          >
            −
          </Button>
          <Button
            size="sm"
            aria-label={t('materials.previewZoomReset')}
            title={t('materials.previewZoomReset')}
            onClick={() => setZoom(1)}
          >
            {Math.round(zoom * 100)}%
          </Button>
          <Button
            size="sm"
            aria-label={t('materials.previewZoomIn')}
            title={t('materials.previewZoomIn')}
            disabled={zoom >= 2.4}
            onClick={() => setZoom((z) => Math.min(2.4, Math.round((z + 0.2) * 10) / 10))}
          >
            +
          </Button>
        </div>
      </div>
      <div className="pdf-canvas-scroll">
        {error ? <div className="preview-state preview-state-error">{t('materials.previewFailed', { message: error })}</div> : null}
        {rendering ? (
          <div className="pdf-rendering">
            <Spinner /> {t('materials.previewPdfLoading')}
          </div>
        ) : null}
        <canvas ref={canvasRef} className="pdf-canvas" />
      </div>
    </div>
  );
}

function CsvPreview({ rows, truncated }: { rows: string[][]; truncated: boolean }) {
  if (rows.length === 0) return <div className="preview-state">{t('materials.previewCsvEmpty')}</div>;
  const shown = rows.slice(0, CSV_DISPLAY_LIMIT);
  const [header, ...body] = shown;
  return (
    <div className="preview-csv-wrap">
      {truncated ? (
        <div className="preview-note">{t('materials.previewTruncated', { chars: TEXT_PREVIEW_LIMIT })}</div>
      ) : null}
      <div className="preview-csv-scroll">
        <table className="preview-csv-table">
          <thead>
            <tr>
              {header.map((cell, i) => (
                <th key={i}>{cell}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, ri) => (
              <tr key={ri}>
                {header.map((_, ci) => (
                  <td key={ci}>{row[ci] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > CSV_DISPLAY_LIMIT ? (
        <div className="preview-note">{t('materials.previewRows', { shown: CSV_DISPLAY_LIMIT, total: rows.length })}</div>
      ) : null}
    </div>
  );
}

export function MaterialPreviewModal({ meta, onClose }: { meta: AttachmentMeta | null; onClose: () => void }) {
  const downloadAttachment = useAppStore((s) => s.downloadAttachment);
  const [state, setState] = useState<PreviewState>({ status: 'loading' });

  useEffect(() => {
    if (!meta) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    setState({ status: 'loading' });
    (async () => {
      try {
        const ws = getWorkspaceInstance();
        if (!ws) throw new Error(t('materials.fileMissing', { name: meta.name }));
        const blob = await ws.getAttachmentBlob(meta.id);
        if (cancelled) return;
        if (!blob) throw new Error(t('materials.fileMissing', { name: meta.name }));
        const ext = getExtension(meta.name);
        if (ext === 'png' || ext === 'jpg' || ext === 'jpeg') {
          objectUrl = URL.createObjectURL(blob);
          setState({ status: 'image', url: objectUrl });
          return;
        }
        if (ext === 'pdf') {
          setState({ status: 'pdf', blob });
          return;
        }
        if (ext === 'csv') {
          const raw = await blob.text();
          if (cancelled) return;
          const truncated = raw.length > TEXT_PREVIEW_LIMIT;
          const rows = parseCsv(truncated ? raw.slice(0, TEXT_PREVIEW_LIMIT) : raw);
          setState({ status: 'csv', rows, truncated });
          return;
        }
        if (ext === 'md' || ext === 'markdown' || ext === 'txt') {
          const raw = await blob.text();
          if (cancelled) return;
          const truncated = raw.length > TEXT_PREVIEW_LIMIT;
          const text = truncated ? raw.slice(0, TEXT_PREVIEW_LIMIT) : raw;
          setState({ status: ext === 'txt' ? 'text' : 'markdown', text, truncated });
          return;
        }
        throw new Error(t('materials.previewUnsupported'));
      } catch (err) {
        if (!cancelled) setState({ status: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [meta]);

  const ext = meta ? getExtension(meta.name).toUpperCase() || 'FILE' : '';
  const truncatedNote = useMemo(() => {
    if (state.status === 'text' || state.status === 'markdown') {
      return state.truncated ? t('materials.previewTruncated', { chars: TEXT_PREVIEW_LIMIT }) : null;
    }
    return null;
  }, [state]);

  if (!meta) return null;

  return (
    <Modal
      open
      size="xl"
      title={meta.name}
      headerExtra={<Badge>{ext}</Badge>}
      onClose={onClose}
      footer={
        <>
          <Button icon="download" onClick={() => void downloadAttachment(meta.id)}>
            {t('materials.download')}
          </Button>
          <span style={{ flex: 1 }} />
          <Button onClick={onClose}>{t('common.close')}</Button>
        </>
      }
    >
      <div className="material-preview">
        {state.status === 'loading' ? (
          <div className="preview-state">
            <Spinner /> {t('materials.previewLoading')}
          </div>
        ) : state.status === 'error' ? (
          <div className="preview-state preview-state-error">{t('materials.previewFailed', { message: state.message })}</div>
        ) : state.status === 'image' ? (
          <div className="preview-image-wrap">
            <img className="preview-image" src={state.url} alt={meta.name} />
          </div>
        ) : state.status === 'pdf' ? (
          <PdfPreview key={meta.id} blob={state.blob} />
        ) : state.status === 'csv' ? (
          <CsvPreview rows={state.rows} truncated={state.truncated} />
        ) : state.status === 'markdown' ? (
          <div className="preview-doc">
            {truncatedNote ? <div className="preview-note">{truncatedNote}</div> : null}
            <MarkdownLite text={state.text} />
          </div>
        ) : (
          <div className="preview-doc">
            {truncatedNote ? <div className="preview-note">{truncatedNote}</div> : null}
            <pre className="preview-pre">{state.text}</pre>
          </div>
        )}
      </div>
    </Modal>
  );
}