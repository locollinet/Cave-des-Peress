import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type FeedbackType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  type: FeedbackType;
  title?: string;
  message: string;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: 'danger' | 'warning' | 'primary';
}

interface FeedbackContextValue {
  notify: (message: string, type?: FeedbackType, title?: string) => void;
  confirmAction: (options: ConfirmOptions) => Promise<boolean>;
}

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

const NOOP_FEEDBACK: FeedbackContextValue = {
  notify: (message) => {
    console.info('[Feedback]', message);
  },
  confirmAction: async (options) => {
    return typeof window !== 'undefined' ? window.confirm(options.message) : false;
  },
};

export const useFeedback = (): FeedbackContextValue => {
  return useContext(FeedbackContext) || NOOP_FEEDBACK;
};

export const FeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<{
    options: ConfirmOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, type: FeedbackType = 'info', title?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-4), { id, type, title, message }]);
      const timeout = type === 'error' ? 7000 : 4500;
      setTimeout(() => {
        dismissToast(id);
      }, timeout);
    },
    [dismissToast]
  );

  const confirmAction = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ options, resolve });
    });
  }, []);

  const handleConfirmClose = useCallback(
    (accepted: boolean) => {
      if (!confirmState) return;
      const { resolve } = confirmState;
      setConfirmState(null);
      resolve(accepted);
    },
    [confirmState]
  );

  useEffect(() => {
    if (!confirmState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleConfirmClose(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmState, handleConfirmClose]);

  const getToastStyles = (type: FeedbackType) => {
    switch (type) {
      case 'success':
        return {
          wrap: 'bg-white border-emerald-200 text-slate-800',
          bar: 'bg-emerald-500',
          icon: <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />,
        };
      case 'error':
        return {
          wrap: 'bg-white border-red-200 text-slate-800',
          bar: 'bg-red-600',
          icon: <XCircle size={18} className="text-red-600 shrink-0 mt-0.5" />,
        };
      case 'warning':
        return {
          wrap: 'bg-white border-amber-200 text-slate-800',
          bar: 'bg-amber-500',
          icon: <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />,
        };
      default:
        return {
          wrap: 'bg-white border-slate-200 text-slate-800',
          bar: 'bg-[#722f37]',
          icon: <Info size={18} className="text-[#722f37] shrink-0 mt-0.5" />,
        };
    }
  };

  return (
    <FeedbackContext.Provider value={{ notify, confirmAction }}>
      {children}

      {/* Pile de notifications toast non-bloquantes */}
      {toasts.length > 0 && (
        <div
          className="fixed top-4 right-4 z-[130] flex flex-col gap-2.5 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
          aria-live="polite"
        >
          {toasts.map((toast) => {
            const style = getToastStyles(toast.type);
            return (
              <div
                key={toast.id}
                role="status"
                className={`pointer-events-auto relative overflow-hidden rounded-xl border shadow-lg px-4 py-3 flex items-start gap-3 transition-all ${style.wrap}`}
              >
                <span className={`absolute left-0 top-0 bottom-0 w-1 ${style.bar}`} />
                {style.icon}
                <div className="flex-1 min-w-0">
                  {toast.title && <p className="text-xs font-bold text-slate-900 mb-0.5">{toast.title}</p>}
                  <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-line">{toast.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Fermer la notification"
                  className="text-slate-400 hover:text-slate-700 p-0.5 rounded transition-colors shrink-0"
                >
                  <X size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Boîte de dialogue de confirmation harmonisée thème Caviste */}
      {confirmState && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
          onClick={() => handleConfirmClose(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-[#f8f7f4] border-b border-slate-200 flex items-start gap-3">
              <div
                className={`p-2 rounded-xl shrink-0 ${
                  confirmState.options.tone === 'danger'
                    ? 'bg-red-100 text-red-700'
                    : confirmState.options.tone === 'warning'
                      ? 'bg-amber-100 text-amber-700'
                      : 'bg-[#722f37]/10 text-[#722f37]'
                }`}
              >
                <AlertTriangle size={20} />
              </div>
              <div className="flex-1">
                <h3 className="font-serif text-lg font-bold text-slate-900 leading-snug">
                  {confirmState.options.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => handleConfirmClose(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg transition-colors"
                aria-label="Fermer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="px-6 py-5">
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                {confirmState.options.message}
              </p>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => handleConfirmClose(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
              >
                {confirmState.options.cancelText || 'Annuler'}
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => handleConfirmClose(true)}
                className={`px-4 py-2 text-sm font-semibold text-white rounded-lg shadow-sm transition-colors ${
                  confirmState.options.tone === 'danger'
                    ? 'bg-red-600 hover:bg-red-700'
                    : confirmState.options.tone === 'warning'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-[#722f37] hover:bg-[#5b252c]'
                }`}
              >
                {confirmState.options.confirmText || 'Confirmer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </FeedbackContext.Provider>
  );
};
