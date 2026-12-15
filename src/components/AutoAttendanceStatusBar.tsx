import React from 'react';
import { AttendanceSession, AttendanceStatus, User } from '../types/classroom';
import { ClassroomDB } from '../services/storage';
import { computeAttendanceLifecycle } from '../utils/attendanceSchedule';
import {
  CheckCircle2,
  Clock,
  Hand,
  Lock,
  Plus,
  RefreshCw,
} from 'lucide-react';

interface AutoAttendanceStatusBarProps {
  session: AttendanceSession;
  currentUser: User;
  isInstructor: boolean;
  nowMs: number;
  enrolledCount?: number;
  onStudentCheckIn?: (sessionId: string, status: AttendanceStatus) => void;
  onCloseNow?: (session: AttendanceSession) => void;
  onExtend30m?: (session: AttendanceSession) => void;
  onOpenAttendanceTab?: () => void;
  compact?: boolean;
}

export const AutoAttendanceStatusBar: React.FC<AutoAttendanceStatusBarProps> = ({
  session,
  currentUser,
  isInstructor,
  nowMs,
  enrolledCount,
  onStudentCheckIn,
  onCloseNow,
  onExtend30m,
  onOpenAttendanceTab,
  compact = false,
}) => {
  const lifecycle = computeAttendanceLifecycle(session, nowMs);
  if (!lifecycle.isAutoManaged) return null;

  const myRecord = !isInstructor
    ? ClassroomDB.getStudentAttendanceRecord(session, currentUser)
    : undefined;
  const syncState = !isInstructor
    ? ClassroomDB.getStudentCheckInSyncState(session.id)
    : undefined;
  const checkedInCount = Object.values(session.records || {}).filter(
    (r) => r && (r.status === 'present' || r.status === 'late' || r.status === 'excused')
  ).length;

  const containerStyle =
    lifecycle.state === 'open'
      ? 'border-emerald-300/90 dark:border-emerald-800/80 bg-emerald-50/75 dark:bg-emerald-950/30'
      : lifecycle.state === 'scheduled'
      ? 'border-amber-200/90 dark:border-amber-800/70 bg-amber-50/65 dark:bg-amber-950/25'
      : 'border-slate-200/90 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/45';

  return (
    <div
      className={`rounded-2xl border ${containerStyle} ${
        compact ? 'px-3 py-2.5' : 'px-3.5 sm:px-4 py-3'
      } flex flex-col sm:flex-row sm:items-center justify-between gap-2.5`}
    >
      {/* Left: Exact Synchronized Live Status Line */}
      <div className="min-w-0 space-y-0.5">
        {lifecycle.state === 'scheduled' && (
          <>
            <div className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5 flex-wrap tabular-nums">
              <span>⏳ {lifecycle.opensAtMmt} တွင် Attendance အလိုအလျောက် ဖွင့်ပါမည်</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              အလိုအလျောက် ပိတ်ချိန်: {lifecycle.closesAtMmt}
              {isInstructor && typeof enrolledCount === 'number' && (
                <span> · တက်ရောက်ပြီး {checkedInCount}/{enrolledCount} ဦး</span>
              )}
            </div>
          </>
        )}

        {lifecycle.state === 'open' && (
          <>
            <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5 flex-wrap tabular-nums">
              <span>
                🟢 Attendance ဖွင့်ထားသည် (ပိတ်ချိန်: {lifecycle.closesAtMmt})
              </span>
              {syncState?.status === 'saving' && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>Saving...</span>
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
              ဖွင့်ချိန်: {lifecycle.opensAtMmt}
              {isInstructor && typeof enrolledCount === 'number' && (
                <span> · တက်ရောက်ပြီး {checkedInCount}/{enrolledCount} ဦး</span>
              )}
            </div>
          </>
        )}

        {lifecycle.state === 'closed' && (
          <>
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 flex-wrap">
              <span>
                {lifecycle.isManuallyClosed
                  ? '🔒 Attendance ပိတ်ထားပါပြီ (Admin မှ ပိတ်သိမ်းပြီး)'
                  : '🔒 Attendance အလိုအလျောက် ပိတ်သွားပါပြီ'}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {lifecycle.opensShortMmt} → {lifecycle.closesShortMmt}
              {isInstructor && typeof enrolledCount === 'number' && (
                <span> · တက်ရောက်ပြီး {checkedInCount}/{enrolledCount} ဦး</span>
              )}
            </div>
          </>
        )}
      </div>

      {/* Right: Role-Appropriate Action Controls */}
      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        {!isInstructor ? (
          <>
            {myRecord ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-100/90 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-200 border border-emerald-300/80 dark:border-emerald-800 text-xs font-bold tabular-nums">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  ✅ တက်ရောက်ပြီး
                  {myRecord.status === 'late'
                    ? ' (Late)'
                    : myRecord.status === 'excused'
                    ? ' (Excused)'
                    : ''}
                  {myRecord.checkedInAt ? ` · ${myRecord.checkedInAt}` : ''}
                </span>
              </span>
            ) : lifecycle.state === 'open' && onStudentCheckIn ? (
              <>
                <button
                  type="button"
                  onClick={() => onStudentCheckIn(session.id, 'present')}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  <Hand className="w-3.5 h-3.5" />
                  <span>Attendance မှတ်မည် (Check In)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStudentCheckIn(session.id, 'late')}
                  className="px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-amber-50 dark:hover:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Late</span>
                </button>
              </>
            ) : null}
          </>
        ) : (
          <>
            {onExtend30m && (
              <button
                type="button"
                onClick={() => onExtend30m(session)}
                className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold transition-colors flex items-center gap-1 cursor-pointer"
                title="အချိန် +30 မိနစ် ထပ်တိုးမည်"
              >
                <Plus className="w-3 h-3" />
                <span>+30m Extend</span>
              </button>
            )}
            {onCloseNow && lifecycle.state !== 'closed' && (
              <button
                type="button"
                onClick={() => onCloseNow(session)}
                className="px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors flex items-center gap-1 cursor-pointer"
                title="ယခုချက်ချင်း Attendance ပိတ်မည်"
              >
                <Lock className="w-3 h-3" />
                <span>Close Now</span>
              </button>
            )}
            {onOpenAttendanceTab && (
              <button
                type="button"
                onClick={onOpenAttendanceTab}
                className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
              >
                Roll Call →
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
};
