import React, { useState } from 'react';
import { CalendarCheck, Clock, Video, X } from 'lucide-react';
import {
  AUTO_ATTENDANCE_DURATION_PRESETS,
  addMinutesToUtcIso,
  getDefaultMmtStartInputs,
  hasZoomUrl,
  mmtDateTimeToUtcIso,
  utcIsoToMmtParts,
} from '../utils/attendanceSchedule';

interface AutoAttendanceSchedulePanelProps {
  enabled: boolean;
  onToggle: (nextEnabled: boolean) => void;
  startDateMmt: string; // YYYY-MM-DD (MMT)
  onChangeStartDateMmt: (nextDate: string) => void;
  startTimeMmt: string; // HH:mm (MMT)
  onChangeStartTimeMmt: (nextTime: string) => void;
  durationMinutes: number;
  onChangeDurationMinutes: (nextMinutes: number) => void;
  postTextForZoomDetection: string;
  isEditingLinkedSession?: boolean;
}

export const AutoAttendanceSchedulePanel: React.FC<AutoAttendanceSchedulePanelProps> = ({
  enabled,
  onToggle,
  startDateMmt,
  onChangeStartDateMmt,
  startTimeMmt,
  onChangeStartTimeMmt,
  durationMinutes,
  onChangeDurationMinutes,
  postTextForZoomDetection,
  isEditingLinkedSession = false,
}) => {
  const [helperDismissed, setHelperDismissed] = useState(false);

  const zoomDetected = hasZoomUrl(postTextForZoomDetection);
  const showSmartZoomPrompt = !enabled && zoomDetected && !helperDismissed;

  const opensAtIso = enabled ? mmtDateTimeToUtcIso(startDateMmt, startTimeMmt) : null;
  const closesAtIso = opensAtIso ? addMinutesToUtcIso(opensAtIso, durationMinutes) : null;
  const opensMmt = opensAtIso ? utcIsoToMmtParts(opensAtIso) : null;
  const closesMmt = closesAtIso ? utcIsoToMmtParts(closesAtIso) : null;

  const handleEnable = () => {
    if (!startDateMmt || !startTimeMmt) {
      const defaults = getDefaultMmtStartInputs();
      if (!startDateMmt) onChangeStartDateMmt(defaults.date);
      if (!startTimeMmt) onChangeStartTimeMmt(defaults.time);
    }
    onToggle(true);
  };

  return (
    <div className="space-y-2.5">
      {/* Subtle 1-click Smart Helper when a zoom.us link is pasted while Auto-Attendance is OFF */}
      {showSmartZoomPrompt && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/30 animate-fade-in">
          <div className="flex items-center gap-2 min-w-0">
            <Video className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="text-xs font-medium text-emerald-900 dark:text-emerald-200 leading-snug">
              Zoom Link တွေ့ရှိပါသည် — အတန်းစချိန်အတိုင်း Auto-Open Attendance ဖွင့်ထားမလား?
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
            <button
              type="button"
              onClick={handleEnable}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Auto-Attendance ဖွင့်မည်
            </button>
            <button
              type="button"
              onClick={() => setHelperDismissed(true)}
              className="p-1 text-emerald-700/60 hover:text-emerald-900 dark:text-emerald-400/70 dark:hover:text-emerald-200 rounded-md transition-colors cursor-pointer"
              title="Dismiss suggestion"
              aria-label="Dismiss Zoom Auto-Attendance suggestion"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Optional Auto-Attendance Card */}
      <div
        className={`rounded-xl border transition-colors ${
          enabled
            ? 'border-emerald-300/90 dark:border-emerald-800/80 bg-emerald-50/40 dark:bg-emerald-950/20'
            : 'border-slate-200/90 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/35'
        } p-3.5 space-y-3`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div
              className={`mt-0.5 p-1.5 rounded-lg shrink-0 ${
                enabled
                  ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-200/70 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
              }`}
            >
              <CalendarCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-snug">
                Auto-Open Attendance (Zoom / Class Schedule)
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {enabled
                  ? isEditingLinkedSession
                    ? 'သတ်မှတ်ချိန်ပြင်ဆင်ပါက ချိတ်ဆက်ထားသော Attendance Session ကို တိုက်ရိုက် Update လုပ်ပေးပါမည်။'
                    : 'Myanmar Time (MMT · UTC+06:30) အတိုင်း အလိုအလျောက် ဖွင့်ပြီး သတ်မှတ်ချိန်ပြည့်လျှင် ပိတ်ပေးပါမည်။'
                  : 'ပုံမှန် Post / ကြေညာချက်များအတွက် OFF ထားနိုင်ပါသည်။ Zoom / အတန်းချိန် Post အတွက်သာ ON ပြုလုပ်ပါ။'}
              </p>
            </div>
          </div>

          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => {
                if (e.target.checked) {
                  handleEnable();
                } else {
                  onToggle(false);
                }
              }}
              className="sr-only peer"
              aria-label="Auto-Open Attendance (Zoom / Class Schedule)"
            />
            <div className="w-10 h-5.5 bg-slate-300 dark:bg-slate-700 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600" />
          </label>
        </div>

        {/* Scheduling Controls — Visible ONLY when Toggle is ON */}
        {enabled && (
          <div className="pt-3 border-t border-emerald-200/70 dark:border-emerald-900/60 space-y-3 animate-fade-in">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              {/* Meeting Start Date & Time strictly labeled MMT */}
              <div className="sm:col-span-7 space-y-1.5">
                <label className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Meeting Start Time</span>
                  </span>
                  <span className="font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Myanmar Time (MMT · UTC+06:30)
                  </span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={startDateMmt}
                    onChange={(e) => onChangeStartDateMmt(e.target.value)}
                    required={enabled}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                  />
                  <input
                    type="time"
                    value={startTimeMmt}
                    onChange={(e) => onChangeStartTimeMmt(e.target.value)}
                    required={enabled}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>
              </div>

              {/* Auto-Close Duration Quick Presets */}
              <div className="sm:col-span-5 space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  Auto-Close Duration
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {AUTO_ATTENDANCE_DURATION_PRESETS.map((preset) => {
                    const isSelected = durationMinutes === preset.minutes;
                    return (
                      <button
                        key={preset.minutes}
                        type="button"
                        onClick={() => onChangeDurationMinutes(preset.minutes)}
                        className={`py-2 px-1.5 rounded-xl text-xs font-semibold tabular-nums border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400 dark:hover:border-emerald-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Live MMT Window Preview */}
            {opensMmt && closesMmt && (
              <div className="px-3 py-2 rounded-lg bg-white/90 dark:bg-slate-900/75 border border-emerald-200/80 dark:border-emerald-900/60 text-[11px] text-slate-700 dark:text-slate-200 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                  Attendance ဖွင့်ချိန်:
                </span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {opensMmt.fullMmt}
                </span>
                <span className="text-slate-400">→</span>
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  အလိုအလျောက် ပိတ်ချိန်:
                </span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {closesMmt.fullMmt}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
