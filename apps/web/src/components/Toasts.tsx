import { Icon } from '@askproject/ui';
import { useAppStore } from '../lib/store';

export function Toasts() {
  const toasts = useAppStore((s) => s.toasts);
  const removeToast = useAppStore((s) => s.removeToast);
  if (!toasts.length) return null;
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.tone === 'error' ? 'toast-error' : ''}`} onClick={() => removeToast(toast.id)}>
          <Icon name={toast.tone === 'error' ? 'alert-circle' : 'check'} size={15} />
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}