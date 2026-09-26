import React from 'react';
import { AlertCircle, X, CheckCircle2 } from 'lucide-react';

export interface ToastMessage {
  id: string;
  type: 'error' | 'success' | 'info';
  message: string;
}

interface ToastProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-24 right-4 left-4 max-w-[358px] mx-auto z-50 flex flex-col gap-2 pointer-events-none">
      {toasts.map(toast => (
        <div
          key={toast.id}
          className={`pointer-events-auto flex items-center justify-between gap-2.5 p-3 rounded-[4px] border-[1.5px] shadow-xl transition-all animate-in fade-in slide-in-from-bottom-2 ${
            toast.type === 'error'
              ? 'bg-[#1a1a2e] text-red-200 border-red-500/60 shadow-red-950/40'
              : toast.type === 'success'
              ? 'bg-[#1a1a2e] text-emerald-200 border-[#1F6131] shadow-emerald-950/40'
              : 'bg-[#1a1a2e] text-white border-[#47106B] shadow-black/60'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {toast.type === 'error' && <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />}
            {toast.type === 'success' && <CheckCircle2 className="w-4 h-4 text-[#1F6131] shrink-0" />}
            <span className="text-[11.5px] font-sans font-medium leading-tight truncate">{toast.message}</span>
          </div>
          <button
            onClick={() => onDismiss(toast.id)}
            className="p-1 hover:bg-white/10 rounded-[3px] transition-colors text-[#A8A8B8] hover:text-white"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}
    </div>
  );
};
