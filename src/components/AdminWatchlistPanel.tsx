import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Course, User } from '../types/classroom';
import {
  StudentWatchlistEntry,
  WatchlistReason,
  toMyanmarNumerals,
} from '../utils/studentWatchlist';
import { StudentReportCardModal } from './StudentReportCardModal';
import {
  HorizontalScrollTabs,
  ResponsiveActionRow,
  ResponsiveTableContainer,
} from './ui/ResponsivePrimitives';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileText,
  Search,
} from 'lucide-react';

interface AdminWatchlistPanelProps {
  currentUser: User;
  courses: Course[];
  entries: StudentWatchlistEntry[];
  onEditStudent: (student: User) => void;
}

type FilterKey = 'all' | WatchlistReason;

function escapeCsvCell(val: string | number | undefined): string {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function getInitials(name: string): string {
  const cleaned = (name || '').trim();
  if (!cleaned) return 'S';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = Array.from(parts[0])[0] || '';
    const second = Array.from(parts[parts.length - 1])[0] || '';
    return `${first}${second}`.toUpperCase();
  }
  return Array.from(cleaned).slice(0, 2).join('').toUpperCase();
}

export const AdminWatchlistPanel: React.FC<AdminWatchlistPanelProps> = ({
  currentUser,
  courses,
  entries,
  onEditStudent,
}) => {
  const isStaff = currentUser.role === 'admin' || currentUser.role === 'co_admin';

  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
  const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [reportTarget, setReportTarget] = useState<{
    course: Course;
    student: User;
  } | null>(null);

  const courseScopedEntries = useMemo(() => {
    if (selectedCourseId === 'all') return entries;
    return entries.filter((entry) => entry.course.id === selectedCourseId);
  }, [entries, selectedCourseId]);

  const counts = useMemo(() => {
    let lowAttendance = 0;
    let missedExam = 0;
    let inactive7d = 0;
    for (const entry of courseScopedEntries) {
      if (entry.reasons.includes('low_attendance')) lowAttendance += 1;
      if (entry.reasons.includes('missed_latest_exam')) missedExam += 1;
      if (entry.reasons.includes('inactive_7d')) inactive7d += 1;
    }
    return {
      all: courseScopedEntries.length,
      low_attendance: lowAttendance,
      missed_latest_exam: missedExam,
      inactive_7d: inactive7d,
    };
  }, [courseScopedEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().replace(/^@+/, '').toLowerCase();
    return courseScopedEntries.filter((entry) => {
      if (activeFilter !== 'all' && !entry.reasons.includes(activeFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        entry.student.name.toLowerCase().includes(q) ||
        entry.student.username.toLowerCase().includes(q) ||
        entry.course.code.toLowerCase().includes(q) ||
        entry.course.title.toLowerCase().includes(q)
      );
    });
  }, [courseScopedEntries, activeFilter, searchQuery]);

  const handleToggleMetricFilter = (reason: WatchlistReason) => {
    setActiveFilter((prev) => (prev === reason ? 'all' : reason));
  };

  const handleExportCsv = () => {
    if (!isStaff || filteredEntries.length === 0) return;

    const headers = [
      'Student Name',
      'Username',
      'Course Code',
      'Course Title',
      'Attendance (%)',
      'Attended / Total',
      'Missed Latest Exam',
      'Inactivity',
      'Watchlist Items',
    ];

    const rows = filteredEntries.map((entry) => {
      const reasonLabels: string[] = [];
      if (entry.reasons.includes('low_attendance')) reasonLabels.push('တက်ရောက်မှု < 80%');
      if (entry.reasons.includes('missed_latest_exam')) reasonLabels.push('စာမေးပွဲကျန်');
      if (entry.reasons.includes('inactive_7d')) reasonLabels.push('၇ ရက်+ မဝင်သူ');

      const inactivityLabel = entry.reasons.includes('inactive_7d')
        ? entry.hasNeverLoggedIn
          ? 'Login မဝင်ရသေး'
          : `${entry.inactiveDays ?? 7} days`
        : '-';

      return [
        escapeCsvCell(entry.student.name),
        escapeCsvCell(`@${entry.student.username}`),
        escapeCsvCell(entry.course.code),
        escapeCsvCell(entry.course.title),
        escapeCsvCell(entry.totalSessions > 0 ? `${entry.attendanceRate}%` : '-'),
        escapeCsvCell(
          entry.totalSessions > 0 ? `${entry.attendedCount}/${entry.totalSessions}` : '-'
        ),
        escapeCsvCell(entry.missedExam?.title || '-'),
        escapeCsvCell(inactivityLabel),
        escapeCsvCell(reasonLabels.join(' / ')),
      ].join(',');
    });

    const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const today = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `SwanArh_Watchlist_${today}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  if (!isStaff) return null;

  const summaryMetrics: Array<{
    key: WatchlistReason;
    label: string;
    value: number;
    accentText: string;
    activeBorder: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'low_attendance',
      label: 'တက်ရောက်မှု < 80%',
      value: counts.low_attendance,
      accentText: 'text-rose-600 dark:text-rose-400',
      activeBorder:
        'border-rose-300 dark:border-rose-700/80 ring-1 ring-rose-200/80 dark:ring-rose-900/60',
      icon: <CalendarClock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />,
    },
    {
      key: 'missed_latest_exam',
      label: 'စာမေးပွဲ ကျန်ရှိ',
      value: counts.missed_latest_exam,
      accentText: 'text-amber-700 dark:text-amber-400',
      activeBorder:
        'border-amber-300 dark:border-amber-700/80 ring-1 ring-amber-200/80 dark:ring-amber-900/60',
      icon: <BookOpen className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />,
    },
    {
      key: 'inactive_7d',
      label: '၇ ရက်အထက် မဝင်သူ',
      value: counts.inactive_7d,
      accentText: 'text-slate-800 dark:text-slate-200',
      activeBorder:
        'border-slate-400 dark:border-slate-600 ring-1 ring-slate-200 dark:ring-slate-700/80',
      icon: <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />,
    },
  ];

  const filterTabs: Array<{ key: FilterKey; label: string; count: number }> = [
    { key: 'all', label: 'အားလုံး', count: counts.all },
    { key: 'low_attendance', label: 'တက်ရောက်မှု < 80%', count: counts.low_attendance },
    { key: 'missed_latest_exam', label: 'စာမေးပွဲကျန်', count: counts.missed_latest_exam },
    { key: 'inactive_7d', label: '၇ ရက်+ မဝင်သူ', count: counts.inactive_7d },
  ];

  const formatInactiveLabel = (entry: StudentWatchlistEntry): string | null => {
    if (!entry.reasons.includes('inactive_7d')) return null;
    if (entry.hasNeverLoggedIn) return 'Login မဝင်ရသေး';
    return `${toMyanmarNumerals(entry.inactiveDays ?? 7)} ရက်`;
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Minimalist Executive Summary Strip */}
      <div className="grid grid-cols-3 gap-2.5 min-w-0">
        {summaryMetrics.map((metric) => {
          const isSelected = activeFilter === metric.key;
          return (
            <button
              key={metric.key}
              type="button"
              onClick={() => handleToggleMetricFilter(metric.key)}
              className={`text-left px-3 py-2.5 sm:px-4 sm:py-3 rounded-2xl bg-white dark:bg-slate-900/80 border transition-all cursor-pointer min-w-0 ${
                isSelected
                  ? metric.activeBorder
                  : 'border-slate-200/85 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  {metric.label}
                </span>
                <span className="hidden sm:inline-flex">{metric.icon}</span>
              </div>
              <div
                className={`mt-1.5 text-lg sm:text-2xl font-bold font-mono tabular-nums tracking-tight ${
                  metric.value > 0 ? metric.accentText : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {metric.value}
              </div>
            </button>
          );
        })}
      </div>

      {entries.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/60 px-6 py-12 text-center space-y-2">
          <div className="w-10 h-10 mx-auto rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-center text-slate-500 dark:text-slate-400">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            လက်ရှိတွင် စောင့်ကြည့်ရန် ကျောင်းသား မရှိပါ။
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            အတန်းတက်ရောက်မှု၊ စာမေးပွဲဖြေဆိုမှုနှင့် ဝင်ရောက်လေ့လာမှု အခြေအနေများ ပုံမှန်ဖြစ်နေပါသည်။
          </p>
        </div>
      ) : (
        <>
          {/* Refined Filter Toolbar */}
          <div className="rounded-2xl bg-white dark:bg-slate-900/75 border border-slate-200/85 dark:border-slate-800 p-3 sm:p-3.5 space-y-3 min-w-0">
            <ResponsiveActionRow mode="stack" align="between" className="gap-2.5">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 min-w-0">
                <select
                  aria-label="အတန်းရွေးချယ်ရန်"
                  value={selectedCourseId}
                  onChange={(e) => setSelectedCourseId(e.target.value)}
                  className="h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/35 sm:max-w-[240px] cursor-pointer"
                >
                  <option value="all">အတန်းအားလုံး ({entries.length})</option>
                  {courses.map((course) => {
                    const courseCount = entries.filter(
                      (item) => item.course.id === course.id
                    ).length;
                    return (
                      <option key={course.id} value={course.id}>
                        {course.code} — {course.title} ({courseCount})
                      </option>
                    );
                  })}
                </select>

                <div className="relative flex-1 min-w-0 sm:max-w-xs">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="အမည် သို့မဟုတ် username ရှာရန်..."
                    className="w-full h-9 pl-8.5 pr-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/35"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filteredEntries.length === 0}
                className="h-9 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>CSV</span>
              </button>
            </ResponsiveActionRow>

            {/* Segmented Filter Pills */}
            <HorizontalScrollTabs className="pb-0.5">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-800/85 border border-slate-200/70 dark:border-slate-700/70">
                {filterTabs.map((tab) => {
                  const isActive = activeFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveFilter(tab.key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                        isActive
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          isActive
                            ? 'text-slate-700 dark:text-slate-300'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </HorizontalScrollTabs>
          </div>

          {filteredEntries.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 rounded-2xl">
              ရွေးချယ်ထားသော စစ်ထုတ်မှုနှင့် ကိုက်ညီသော ကျောင်းသား မရှိပါ။
            </div>
          ) : (
            <>
              {/* Mobile View (< md): Tactile Cards with Delicate Left Accent Hairline */}
              <div className="md:hidden space-y-2.5 min-w-0">
                {filteredEntries.map((entry) => {
                  const isHigh = entry.severity === 'high';
                  const barPct = Math.min(100, Math.max(0, entry.attendanceRate));
                  const inactiveLabel = formatInactiveLabel(entry);

                  return (
                    <div
                      key={entry.key}
                      className={`rounded-2xl bg-white dark:bg-slate-900/85 border border-slate-200/85 dark:border-slate-800 border-l-2 p-3.5 space-y-3 min-w-0 ${
                        isHigh
                          ? 'border-l-rose-400/90 dark:border-l-rose-500/80'
                          : 'border-l-amber-400/90 dark:border-l-amber-500/80'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5 min-w-0">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center shrink-0">
                            {getInitials(entry.student.name)}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                              {entry.student.name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap mt-0.5">
                              <span className="font-mono truncate">@{entry.student.username}</span>
                              <span aria-hidden="true">·</span>
                              <span className="px-1.5 py-0.25 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px] font-semibold">
                                {entry.course.code}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Thin Attendance Progress Bar */}
                      {entry.totalSessions > 0 && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                            <span>တက်ရောက်မှု</span>
                            <span className="font-mono font-medium">
                              {entry.attendanceRate}% · {entry.attendedCount}/{entry.totalSessions}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                entry.attendanceRate < 80
                                  ? isHigh
                                    ? 'bg-rose-400 dark:bg-rose-400/90'
                                    : 'bg-amber-400 dark:bg-amber-400/90'
                                  : 'bg-slate-400/70 dark:bg-slate-500/70'
                              }`}
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Missing Exam Pill & Inactivity Info */}
                      {(entry.missedExam || inactiveLabel) && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {entry.missedExam && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50/90 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60 max-w-full">
                              <span className="truncate">စာမေးပွဲကျန်: {entry.missedExam.title}</span>
                            </span>
                          )}
                          {inactiveLabel && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80">
                              <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{inactiveLabel}</span>
                            </span>
                          )}
                        </div>
                      )}

                      {/* Direct Unified Actions */}
                      <ResponsiveActionRow mode="wrap" align="end" className="gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                        <button
                          type="button"
                          onClick={() =>
                            setReportTarget({ course: entry.course, student: entry.student })
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/90 border border-slate-200/90 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <FileText className="w-3.5 h-3.5 shrink-0" />
                          <span>မှတ်တမ်း</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditStudent(entry.student)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5 shrink-0" />
                          <span>ပြင်ဆင်ရန်</span>
                        </button>
                      </ResponsiveActionRow>
                    </div>
                  );
                })}
              </div>

              {/* Desktop & Tablet View (md+): Calm Editorial Table inside ResponsiveTableContainer */}
              <div className="hidden md:block min-w-0">
                <ResponsiveTableContainer className="bg-white dark:bg-slate-900/80 border-slate-200/85 dark:border-slate-800">
                  <table className="w-full text-left border-collapse min-w-[740px]">
                    <thead>
                      <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/75 dark:bg-slate-900/90">
                        <th className="py-2.5 px-4">ကျောင်းသား</th>
                        <th className="py-2.5 px-3">အတန်း</th>
                        <th className="py-2.5 px-3 w-44">တက်ရောက်မှု</th>
                        <th className="py-2.5 px-3">စာမေးပွဲ / ဝင်ရောက်မှု</th>
                        <th className="py-2.5 px-4 text-right">လုပ်ဆောင်ချက်</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/65 dark:divide-slate-800/80 text-xs">
                      {filteredEntries.map((entry) => {
                        const isHigh = entry.severity === 'high';
                        const barPct = Math.min(100, Math.max(0, entry.attendanceRate));
                        const inactiveLabel = formatInactiveLabel(entry);

                        return (
                          <tr
                            key={entry.key}
                            className="bg-white dark:bg-slate-900/60 hover:bg-slate-50/80 dark:hover:bg-slate-800/45 transition-colors"
                          >
                            {/* Student with Left Accent Hairline */}
                            <td
                              className={`py-3 px-4 align-middle border-l-2 ${
                                isHigh
                                  ? 'border-l-rose-400/90 dark:border-l-rose-500/80'
                                  : 'border-l-amber-400/90 dark:border-l-amber-500/80'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center justify-center shrink-0">
                                  {getInitials(entry.student.name)}
                                </div>
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[190px]">
                                    {entry.student.name}
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[190px]">
                                    @{entry.student.username}
                                  </div>
                                </div>
                              </div>
                            </td>

                            {/* Course Pill */}
                            <td className="py-3 px-3 align-middle whitespace-nowrap">
                              <span
                                title={entry.course.title}
                                className="inline-block px-2 py-0.5 rounded-md bg-slate-100/90 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono text-[11px] font-medium border border-slate-200/75 dark:border-slate-700/75"
                              >
                                {entry.course.code}
                              </span>
                            </td>

                            {/* Thin Attendance Bar */}
                            <td className="py-3 px-3 align-middle">
                              {entry.totalSessions > 0 ? (
                                <div className="space-y-1 max-w-[155px]">
                                  <div className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
                                    {entry.attendanceRate}% · {entry.attendedCount}/
                                    {entry.totalSessions}
                                  </div>
                                  <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${
                                        entry.attendanceRate < 80
                                          ? isHigh
                                            ? 'bg-rose-400 dark:bg-rose-400/90'
                                            : 'bg-amber-400 dark:bg-amber-400/90'
                                          : 'bg-slate-400/70 dark:bg-slate-500/70'
                                      }`}
                                      style={{ width: `${barPct}%` }}
                                    />
                                  </div>
                                </div>
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500">—</span>
                              )}
                            </td>

                            {/* Missing Exam & Inactive Status */}
                            <td className="py-3 px-3 align-middle">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {entry.missedExam && (
                                  <span
                                    title={entry.missedExam.title}
                                    className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50/90 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60 text-[11px] max-w-[220px]"
                                  >
                                    <span className="truncate">{entry.missedExam.title}</span>
                                  </span>
                                )}
                                {inactiveLabel && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80 text-[11px] whitespace-nowrap">
                                    <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                    <span>{inactiveLabel}</span>
                                  </span>
                                )}
                                {!entry.missedExam && !inactiveLabel && (
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                    တက်ရောက်မှု 80% အောက်
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Direct Unified Actions */}
                            <td className="py-3 px-4 align-middle text-right whitespace-nowrap">
                              <ResponsiveActionRow mode="wrap" align="end" className="gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReportTarget({
                                      course: entry.course,
                                      student: entry.student,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/90 border border-slate-200/90 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                                >
                                  <FileText className="w-3.5 h-3.5 shrink-0" />
                                  <span>မှတ်တမ်း</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onEditStudent(entry.student)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5 shrink-0" />
                                  <span>ပြင်ဆင်ရန်</span>
                                </button>
                              </ResponsiveActionRow>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </ResponsiveTableContainer>
              </div>
            </>
          )}
        </>
      )}

      {/* Student Report Card Modal layered cleanly via Portal above Manage Users */}
      {reportTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="relative z-[65]">
            <StudentReportCardModal
              course={reportTarget.course}
              student={reportTarget.student}
              currentUser={currentUser}
              onClose={() => setReportTarget(null)}
            />
          </div>,
          document.body
        )}
    </div>
  );
};
