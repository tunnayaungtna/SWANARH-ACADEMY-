import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, RotateCcw, Save, Trash2, ArrowLeft, Sparkles } from 'lucide-react';

export type DraftKind = 'exam_new' | 'form_new' | 'edit';

export function getDraftStorageKey(
  courseId: string,
  kind: DraftKind,
  editId?: string
): string {
  if (kind === 'exam_new') return `draft_exam_new_${courseId}`;
  if (kind === 'form_new') return `draft_form_new_${courseId}`;
  return `draft_edit_${courseId}_${editId || 'unknown'}`;
}

export interface StoredDraftEnvelope<T> {
  savedAt: string;
  data: T;
}

export function readDraft<T>(key: string): StoredDraftEnvelope<T> | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !('data' in parsed)) return null;
    return parsed as StoredDraftEnvelope<T>;
  } catch {
    return null;
  }
}

export function writeDraft<T>(key: string, data: T): void {
  try {
    const payload: StoredDraftEnvelope<T> = {
      savedAt: new Date().toISOString(),
      data,
    };
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors safely
  }
}

export function removeDraft(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage access errors safely
  }
}

interface DraftRestoredBannerProps {
  savedAt?: string;
  onClearDraft: () => void;
}

export const DraftRestoredBanner: React.FC<DraftRestoredBannerProps> = ({
  savedAt,
  onClearDraft,
}) => {
  const formattedTime = React.useMemo(() => {
    if (!savedAt) return '';
    try {
      return new Date(savedAt).toLocaleString('en-GB', {
        timeZone: 'Asia/Yangon',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return '';
    }
  }, [savedAt]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs">
      <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-semibold min-w-0">
        <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
        <span className="leading-snug">
          ယခင်မပြီးသေးသော Draft ကို ပြန်ဖွင့်ပေးထားပါသည်
          {formattedTime ? (
            <span className="ml-1.5 font-normal text-amber-700/80 dark:text-amber-300/80 tabular-nums">
              ({formattedTime})
            </span>
          ) : null}
        </span>
      </div>
      <button
        type="button"
        onClick={onClearDraft}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 border border-amber-300 dark:border-amber-700/80 text-amber-800 dark:text-amber-200 font-bold text-[11px] transition-colors shrink-0 cursor-pointer"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span>အသစ်မှပြန်စမည် (Clear Draft)</span>
      </button>
    </div>
  );
};

interface UnsavedChangesConfirmModalProps {
  open: boolean;
  onKeepEditing: () => void;
  onDiscardAndClose: () => void;
  onSaveDraftAndClose: () => void;
}

export const UnsavedChangesConfirmModal: React.FC<UnsavedChangesConfirmModalProps> = ({
  open,
  onKeepEditing,
  onDiscardAndClose,
  onSaveDraftAndClose,
}) => {
  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 z-[85] bg-slate-950/65 backdrop-blur-[2px]"
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-[90] w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5"
      >
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/70 border border-amber-200/80 dark:border-amber-800/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1.5 min-w-0">
            <h4 className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
              သိမ်းမထားရသေးသော ပြင်ဆင်ချက်များ ရှိနေပါသည်
            </h4>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              သိမ်းမထားရသေးသော အချက်အလက်များ ရှိနေပါသည် — Draft အဖြစ်သိမ်းပြီး ထွက်မည်လား?
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            onClick={onKeepEditing}
            className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ဆက်ရေးမည် (Keep Editing)</span>
          </button>

          <button
            type="button"
            onClick={onSaveDraftAndClose}
            className="w-full py-2.5 px-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-sm font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Draft သိမ်းထားမည် (Close &amp; Keep Draft)</span>
          </button>

          <button
            type="button"
            onClick={onDiscardAndClose}
            className="w-full py-2.5 px-4 rounded-xl bg-white dark:bg-slate-800/80 hover:bg-rose-50 dark:hover:bg-rose-950/50 border border-slate-200 dark:border-slate-700 hover:border-rose-300 dark:hover:border-rose-800 text-rose-600 dark:text-rose-400 text-sm font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>Draft ဖျက်ပြီး ထွက်မည် (Discard)</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
