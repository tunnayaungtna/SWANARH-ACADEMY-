import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { BookDeliveryRecord, User } from '../types/classroom';
import { ClassroomDB } from '../services/storage';
import { PackageCheck, Truck, CheckCircle2, Clock, AlertCircle } from 'lucide-react';

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

export function resolveShippedTimestampMs(record: BookDeliveryRecord): number {
  if (typeof record.shippedAtMs === 'number' && Number.isFinite(record.shippedAtMs) && record.shippedAtMs > 0) {
    return record.shippedAtMs;
  }
  if (record.shippedAt) {
    const parsed = Date.parse(record.shippedAt.replace(/\s*MMT$/i, '').trim());
    if (!Number.isNaN(parsed) && parsed > 1_600_000_000_000) {
      return parsed;
    }
  }
  return record.updatedAtMs || record.createdAtMs || 0;
}

export function formatShortShippedDate(record: BookDeliveryRecord): string {
  if (record.shippedAt && record.shippedAt.trim()) {
    return record.shippedAt.trim();
  }
  const ts = resolveShippedTimestampMs(record);
  if (!ts) return '-';
  try {
    return (
      new Date(ts).toLocaleDateString('en-US', {
        timeZone: 'Asia/Yangon',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }) + ' MMT'
    );
  } catch {
    return '-';
  }
}

export const ConfirmBookReceivedDialog: React.FC<{
  record: BookDeliveryRecord;
  isSubmitting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ record, isSubmitting = false, onCancel, onConfirm }) => {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      onClick={onCancel}
      className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-600/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <PackageCheck className="w-5 h-5" />
          </div>
          <div className="space-y-1 min-w-0">
            <h4 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
              စာအုပ်ကို လက်ထဲအမှန်တကယ် ရရှိပြီးပါပြီလား?
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              အတည်ပြုလိုက်ပါက ဆရာ / Admin စာရင်းတွင်{' '}
              <strong className="text-emerald-700 dark:text-emerald-400">
                လက်ခံရရှိပြီး (Received)
              </strong>{' '}
              အဖြစ် ချက်ချင်း မှတ်တမ်းတင်သွားပါမည်။
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1 text-xs">
          <div className="font-bold text-slate-900 dark:text-white">
            {record.courseTitle || record.courseCode || 'သင်တန်းစာအုပ်'}
          </div>
          <div className="text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
            <span>ပို့သည့်နေ့: {formatShortShippedDate(record)}</span>
            {record.batchNumber ? (
              <>
                <span aria-hidden="true">·</span>
                <span>Batch #{record.batchNumber}</span>
              </>
            ) : null}
            {record.shippingNote ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{record.shippingNote}</span>
              </>
            ) : null}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors whitespace-nowrap"
          >
            မရရှိသေးပါ (Cancel)
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm whitespace-nowrap"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>ဟုတ်ကဲ့၊ ရရှိပြီးပါပြီ (Confirm)</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

interface StudentBookDeliveryReminderBannerProps {
  currentUser: User;
  /** Optional: restrict banner to a specific course (when inside BookDeliveryView) */
  courseId?: string;
  /** Increment when data refreshes externally */
  refreshKey?: number;
  /** Show the >3 days overdue polite modal once per session (enable on root dashboard) */
  enableOverdueSessionModal?: boolean;
  onConfirmed?: (record: BookDeliveryRecord) => void;
  onOpenBookDeliveryTab?: (courseId: string) => void;
}

export const StudentBookDeliveryReminderBanner: React.FC<StudentBookDeliveryReminderBannerProps> = ({
  currentUser,
  courseId,
  refreshKey = 0,
  enableOverdueSessionModal = false,
  onConfirmed,
  onOpenBookDeliveryTab,
}) => {
  const [localTick, setLocalTick] = useState(0);
  const [confirmingRecord, setConfirmingRecord] = useState<BookDeliveryRecord | null>(null);
  const [overdueModalRecord, setOverdueModalRecord] = useState<BookDeliveryRecord | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);

  const shippedRecords = useMemo(() => {
    if (currentUser.role !== 'student') return [];
    const all = ClassroomDB.getStudentShippedBookDeliveries(currentUser.id);
    return courseId ? all.filter((r) => r.courseId === courseId) : all;
  }, [currentUser.id, currentUser.role, courseId, refreshKey, localTick]);

  // Trigger polite >3 days login reminder modal ONCE per session when enabled
  useEffect(() => {
    if (!enableOverdueSessionModal || currentUser.role !== 'student' || shippedRecords.length === 0) {
      return;
    }
    const sessionKey = `book_receipt_overdue_modal_shown_${currentUser.id}`;
    try {
      if (sessionStorage.getItem(sessionKey) === '1') return;
    } catch {
      // ignore storage errors
    }

    const nowMs = Date.now();
    const overdue = shippedRecords.find((rec) => {
      const shippedMs = resolveShippedTimestampMs(rec);
      return shippedMs > 0 && nowMs - shippedMs > THREE_DAYS_MS;
    });

    if (overdue) {
      setOverdueModalRecord(overdue);
      try {
        sessionStorage.setItem(sessionKey, '1');
      } catch {
        // ignore
      }
    }
  }, [enableOverdueSessionModal, currentUser.id, currentUser.role, shippedRecords]);

  if (currentUser.role !== 'student' || shippedRecords.length === 0) {
    return null;
  }

  const executeConfirmReceived = (rec: BookDeliveryRecord) => {
    setIsUpdating(true);
    try {
      const updated = ClassroomDB.confirmStudentBookReceived(rec.courseId, currentUser, true);
      setConfirmingRecord(null);
      setOverdueModalRecord(null);
      setLocalTick((t) => t + 1);
      if (updated && onConfirmed) {
        onConfirmed(updated);
      }
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <>
      {/* Persistent, non-dismissible Top Reminder Banner */}
      <div
        role="region"
        aria-label="Book Delivery Receipt Reminder"
        className="mb-5 rounded-2xl border border-indigo-200 dark:border-indigo-800/90 bg-indigo-50/90 dark:bg-indigo-950/60 overflow-hidden shadow-xs"
      >
        <div className="divide-y divide-indigo-200/70 dark:divide-indigo-800/70">
          {shippedRecords.map((rec) => {
            const shippedDateLabel = formatShortShippedDate(rec);
            const shippedMs = resolveShippedTimestampMs(rec);
            const daysSinceShipped =
              shippedMs > 0 ? Math.floor((Date.now() - shippedMs) / (24 * 60 * 60 * 1000)) : 0;

            return (
              <div
                key={rec.id}
                className="px-4 py-3.5 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Truck className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
                      📦 {rec.courseTitle || rec.courseCode || 'သင်တန်း'} စာအုပ် ပို့ဆောင်ထားပါပြီ
                      <span className="font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                        {' '}
                        (ပို့သည့်နေ့: {shippedDateLabel})
                      </span>{' '}
                      — စာအုပ်လက်ခံရရှိပါက &lsquo;ရရှိပြီး&rsquo; ခလုတ်ကို နှိပ်ပေးပါ။
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                      {rec.batchNumber ? <span>Batch #{rec.batchNumber}</span> : null}
                      {rec.batchNumber && rec.shippingNote ? <span aria-hidden="true">·</span> : null}
                      {rec.shippingNote ? <span>ပို့ဆောင်မှုမှတ်ချက်: {rec.shippingNote}</span> : null}
                      {(rec.batchNumber || rec.shippingNote) && daysSinceShipped >= 3 ? (
                        <span aria-hidden="true">·</span>
                      ) : null}
                      {daysSinceShipped >= 3 ? (
                        <span className="text-amber-700 dark:text-amber-400 font-semibold">
                          ပို့ဆောင်ထားသည်မှာ {daysSinceShipped} ရက်ကျော်ရှိပါပြီ
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end md:self-center shrink-0">
                  {onOpenBookDeliveryTab && !courseId && (
                    <button
                      type="button"
                      onClick={() => onOpenBookDeliveryTab(rec.courseId)}
                      className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
                    >
                      အသေးစိတ်ကြည့်ရန်
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmingRecord(rec)}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <PackageCheck className="w-4 h-4 shrink-0" />
                    <span>စာအုပ်ရရှိပြီး (Received)</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick Confirmation Dialog before updating Supabase */}
      {confirmingRecord && (
        <ConfirmBookReceivedDialog
          record={confirmingRecord}
          isSubmitting={isUpdating}
          onCancel={() => setConfirmingRecord(null)}
          onConfirm={() => executeConfirmReceived(confirmingRecord)}
        />
      )}

      {/* Polite >3 Days Login Reminder Modal (Shown Once Per Session) */}
      {overdueModalRecord && !confirmingRecord && typeof document !== 'undefined'
        ? createPortal(
            <div
              onClick={() => setOverdueModalRecord(null)}
              className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm"
            >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                  သင်တန်းစာအုပ် လက်ခံရရှိပြီးပါပြီလား?
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  <strong>{overdueModalRecord.courseTitle || overdueModalRecord.courseCode}</strong>{' '}
                  စာအုပ်ကို ပို့ဆောင်ထားသည်မှာ ၃ ရက်ကျော် ကြာမြင့်နေပြီဖြစ်ပါသည်။ စာအုပ်လက်ဝယ်ရောက်ရှိပြီးပါက
                  အောက်ပါခလုတ်ကို နှိပ်၍ အတည်ပြုပေးပါရန် မေတ္တာရပ်ခံအပ်ပါသည်။
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 text-xs space-y-1 tabular-nums">
              <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-semibold">
                <AlertCircle className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>ပို့သည့်နေ့: {formatShortShippedDate(overdueModalRecord)}</span>
              </div>
              {(overdueModalRecord.batchNumber || overdueModalRecord.shippingNote) && (
                <div className="text-slate-500 dark:text-slate-400 pl-5">
                  {overdueModalRecord.batchNumber ? `Batch #${overdueModalRecord.batchNumber}` : ''}
                  {overdueModalRecord.batchNumber && overdueModalRecord.shippingNote ? ' · ' : ''}
                  {overdueModalRecord.shippingNote || ''}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setOverdueModalRecord(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors whitespace-nowrap"
              >
                မရရှိသေးပါ (Later)
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = overdueModalRecord;
                  setOverdueModalRecord(null);
                  setConfirmingRecord(target);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm whitespace-nowrap"
              >
                <PackageCheck className="w-4 h-4 shrink-0" />
                <span>ရရှိပြီးပါပြီ (Confirm Received)</span>
              </button>
            </div>
          </div>
        </div>,
            document.body
          )
        : null}
    </>
  );
};
