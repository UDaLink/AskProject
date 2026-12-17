import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { Button, Icon, IconButton } from '@askproject/ui';
import { t, type MessageKey } from '../i18n';
import { useAppStore } from '../lib/store';
import { formatBytes } from '../lib/format';
import { MarkdownLite } from './MarkdownLite';

interface PendingFile {
  key: string;
  file: File;
}

export function AIDrawer() {
  const open = useAppStore((s) => s.drawerOpen);
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const drawerWidth = useAppStore((s) => s.settings.drawerWidth);
  const setDrawerWidth = useAppStore((s) => s.setDrawerWidth);
  const ai = useAppStore((s) => s.settings.ai);
  const setPage = useAppStore((s) => s.setPage);

  const conversations = useAppStore((s) => s.conversations);
  const activeId = useAppStore((s) => s.activeConversationId);
  const aiBusy = useAppStore((s) => s.aiBusy);
  const streamingText = useAppStore((s) => s.aiStreamingText);
  const toolNames = useAppStore((s) => s.aiToolNames);
  const newConversation = useAppStore((s) => s.newConversation);
  const deleteConversation = useAppStore((s) => s.deleteConversation);
  const setActiveConversation = useAppStore((s) => s.setActiveConversation);
  const sendChat = useAppStore((s) => s.sendChat);
  const stopGeneration = useAppStore((s) => s.stopGeneration);
  const attachments = useAppStore((s) => s.ws.data.attachments);

  const [text, setText] = useState('');
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [liveWidth, setLiveWidth] = useState(drawerWidth);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const aiConfigured = !!(ai.baseUrl.trim() && ai.model.trim());
  const activeConversation = conversations.find((c) => c.id === activeId) ?? null;
  const turns = activeConversation?.turns ?? [];

  const attachmentNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of attachments) map.set(a.id, a.name);
    return map;
  }, [attachments]);

  useEffect(() => {
    document.documentElement.style.setProperty('--ai-drawer-width', `${drawerWidth}px`);
    setLiveWidth(drawerWidth);
  }, [drawerWidth]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [open, turns.length, streamingText, aiBusy, toolNames.length]);

  const autoResize = (): void => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(140, el.scrollHeight)}px`;
  };

  const onPickFiles = (e: ChangeEvent<HTMLInputElement>): void => {
    const list = e.target.files;
    if (!list) return;
    const next: PendingFile[] = [...pendingFiles];
    for (const file of Array.from(list)) {
      if (!next.some((p) => p.file.name === file.name && p.file.size === file.size)) {
        next.push({ key: `${file.name}-${file.size}-${file.lastModified}`, file });
      }
    }
    setPendingFiles(next);
    e.target.value = '';
  };

  const submit = (): void => {
    if (aiBusy) return;
    const content = text.trim();
    if (!content && pendingFiles.length === 0) return;
    const files = pendingFiles.map((p) => p.file);
    setText('');
    setPendingFiles([]);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    void sendChat(content, files.length ? files : undefined);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const onResizeStart = (e: PointerEvent<HTMLDivElement>): void => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startWidth: liveWidth };
    document.body.classList.add('resizing-drawer');
  };

  const onResizeMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (!dragRef.current) return;
    const next = Math.min(720, Math.max(320, dragRef.current.startWidth - (e.clientX - dragRef.current.startX)));
    setLiveWidth(next);
    document.documentElement.style.setProperty('--ai-drawer-width', `${next}px`);
  };

  const onResizeEnd = (e: PointerEvent<HTMLDivElement>): void => {
    if (!dragRef.current) return;
    dragRef.current = null;
    document.body.classList.remove('resizing-drawer');
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // 忽略
    }
    setDrawerWidth(liveWidth);
  };

  const toolLabel = (name: string): string => {
    const key = `ai.tool.${name}` as MessageKey;
    return t(key).startsWith('ai.tool.') ? name : t(key);
  };

  return (
    <>
      {!open ? (
        <button type="button" className="ai-fab" onClick={() => toggleDrawer(true)} aria-label={t('topbar.openAi')}>
          <Icon name="sparkles" size={17} />
          <span>{t('nav.assistant')}</span>
        </button>
      ) : null}

      <aside className={`ai-drawer ${open ? 'ai-drawer-open' : ''}`} aria-label={t('ai.title')} aria-hidden={!open}>
        <div
          className="ai-resize-handle"
          title={t('ai.resize')}
          onPointerDown={onResizeStart}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeEnd}
          onPointerCancel={onResizeEnd}
          role="separator"
          aria-orientation="vertical"
        />

        <header className="ai-header">
          <div className="ai-header-title">
            <span className="ai-header-icon">
              <Icon name="sparkles" size={15} />
            </span>
            <span>{t('ai.title')}</span>
          </div>
          <div className="ai-header-actions">
            <IconButton icon="plus" label={t('ai.newChat')} onClick={newConversation} />
            <IconButton icon="chevron-right" label={t('ai.collapse')} onClick={() => toggleDrawer(false)} />
          </div>
        </header>

        <div className="ai-history-bar">
          <Icon name="history" size={14} />
          <select
            className="select ai-history-select"
            aria-label={t('ai.history')}
            value={activeId ?? ''}
            onChange={(e) => {
              if (e.target.value) setActiveConversation(e.target.value);
            }}
          >
            <option value="" disabled>
              {t('ai.history')}
            </option>
            {conversations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title || t('ai.untitled')}
              </option>
            ))}
          </select>
          <IconButton
            icon="trash"
            label={t('ai.deleteChat')}
            size={15}
            disabled={!activeConversation}
            onClick={() => {
              if (activeConversation && window.confirm(t('ai.deleteChatConfirm'))) deleteConversation(activeConversation.id);
            }}
          />
        </div>

        {!aiConfigured ? (
          <div className="ai-config-banner">
            <Icon name="alert-circle" size={15} />
            <span>{t('ai.needConfig')}</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setPage('settings');
              }}
            >
              {t('ai.needConfigAction')}
            </Button>
          </div>
        ) : null}

        <div className="ai-messages" ref={listRef}>
          {turns.length === 0 && !aiBusy ? (
            <div className="ai-welcome">
              <span className="ai-welcome-icon">
                <Icon name="sparkles" size={24} />
              </span>
              <h3>{t('ai.welcomeTitle')}</h3>
              <p>{t('ai.welcomeDesc')}</p>
              <div className="ai-suggestions">
                {(['ai.suggestion1', 'ai.suggestion2', 'ai.suggestion3'] as const).map((key) => (
                  <button key={key} type="button" className="ai-suggestion" onClick={() => void sendChat(t(key))}>
                    <span>{t(key)}</span>
                    <Icon name="chevron-right" size={14} />
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {turns.map((turn) => (
            <div key={turn.id} className={`chat-row chat-row-${turn.role}`}>
              {turn.role === 'assistant' ? (
                <div className="chat-avatar">
                  <Icon name="sparkles" size={13} />
                </div>
              ) : null}
              <div className={`chat-bubble ${turn.role === 'user' ? 'chat-bubble-user' : 'chat-bubble-assistant'} ${turn.error ? 'chat-bubble-error' : ''}`}>
                {turn.role === 'assistant' && turn.toolNames && turn.toolNames.length > 0 ? (
                  <div className="chat-tools">
                    {turn.toolNames.map((name, i) => (
                      <span key={`${name}-${i}`} className="tag">
                        <Icon name="check" size={11} />
                        {toolLabel(name)}
                      </span>
                    ))}
                  </div>
                ) : null}
                {turn.role === 'assistant' ? (
                  <MarkdownLite text={turn.content} />
                ) : (
                  <div className="chat-user-text">{turn.content}</div>
                )}
                {turn.attachmentIds && turn.attachmentIds.length > 0 ? (
                  <div className="chat-attachments">
                    {turn.attachmentIds.map((id) => (
                      <span key={id} className="tag">
                        <Icon name="paperclip" size={11} />
                        {attachmentNames.get(id) ?? id}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ))}

          {aiBusy ? (
            <div className="chat-row chat-row-assistant">
              <div className="chat-avatar">
                <Icon name="sparkles" size={13} />
              </div>
              <div className="chat-bubble chat-bubble-assistant">
                {toolNames.length > 0 ? (
                  <div className="chat-tools">
                    {toolNames.map((name, i) => (
                      <span key={`${name}-${i}`} className="tag">
                        <Icon name="check" size={11} />
                        {toolLabel(name)}
                      </span>
                    ))}
                  </div>
                ) : null}
                {streamingText ? (
                  <MarkdownLite text={streamingText} />
                ) : (
                  <div className="chat-thinking">
                    <span className="spinner" style={{ width: 13, height: 13 }} />
                    <span>{t('ai.thinking')}</span>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>

        <footer className="ai-composer">
          {pendingFiles.length > 0 ? (
            <div className="ai-file-chips">
              {pendingFiles.map((p) => (
                <span key={p.key} className="ai-file-chip">
                  <Icon name="file" size={13} />
                  <span className="ai-file-name" title={p.file.name}>
                    {p.file.name}
                  </span>
                  <span className="faint">{formatBytes(p.file.size)}</span>
                  <button
                    type="button"
                    aria-label={t('ai.removeFile')}
                    onClick={() => setPendingFiles((list) => list.filter((x) => x.key !== p.key))}
                  >
                    <Icon name="x" size={13} />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <div className="ai-input-box">
            <textarea
              ref={textareaRef}
              className="ai-textarea"
              rows={1}
              value={text}
              placeholder={t('ai.placeholder')}
              onChange={(e) => {
                setText(e.target.value);
                autoResize();
              }}
              onKeyDown={onKeyDown}
            />
            <div className="ai-input-actions">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                accept=".pdf,.docx,.xlsx,.csv,.md,.markdown,.txt,.png,.jpg,.jpeg"
                onChange={onPickFiles}
              />
              <IconButton icon="paperclip" label={t('ai.attach')} size={17} onClick={() => fileInputRef.current?.click()} disabled={aiBusy} />
              {aiBusy ? (
                <button type="button" className="ai-send-btn ai-stop-btn" aria-label={t('ai.stop')} title={t('ai.stop')} onClick={stopGeneration}>
                  <Icon name="stop" size={15} />
                </button>
              ) : (
                <button
                  type="button"
                  className="ai-send-btn"
                  aria-label={t('ai.send')}
                  title={t('ai.send')}
                  disabled={!text.trim() && pendingFiles.length === 0}
                  onClick={submit}
                >
                  <Icon name="send" size={15} />
                </button>
              )}
            </div>
          </div>
          <div className="ai-hint">{t('ai.enterToSend')}</div>
        </footer>
      </aside>
    </>
  );
}