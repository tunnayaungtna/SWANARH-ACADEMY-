import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Course, User } from '../types/classroom';
import { AcademyLogo } from './AcademyLogo';
import { ResponsiveTableContainer, ResponsiveActionRow } from './ui/ResponsivePrimitives';
import {
  loadStudentSelfReport,
  getStudentSelfReportSnapshot,
  StudentSelfReportData,
} from '../services/studentReportService';
import { downloadStudentReportCardPdf } from './StudentReportCardModal';
import {
  RefreshCw,
  Printer,
  Download,
  CalendarCheck,
  FileQuestion,
  ClipboardCheck,
  Package,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  Clock,
  ChevronDown,
  ChevronUp,
  ArrowUpRight,
  Sparkles,
  FileBarChart2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

export type ReportJumpTab = 'attendance' | 'quizzes' | 'book_delivery' | 'library';

export interface StudentReportCardViewProps {
  currentUser: User;
  /** Enrolled courses for the logged-in student (strictly filtered to self-enrolled courses). */
  enrolledCourses: Course[];
  /** Currently active course ID to display. */
  selectedCourseId: string;
  /** Optional handler to switch courses (renders Course Selector dropdown when multiple courses exist). */
  onSelectCourseId?: (courseId: string) => void;
  /** Optional handler to jump straight to a course tab (e.g., Exam, Attendance, Book Delivery, Library). */
  onNavigateToCourseTab?: (courseId: string, tab: ReportJumpTab) => void;
  /** Compact spacing when rendered inside the Student Dashboard ResponsiveModal. */
  isModalView?: boolean;
}

export const StudentReportCardView: React.FC<StudentReportCardViewProps> = ({
  currentUser,
  enrolledCourses,
  selectedCourseId,
  onSelectCourseId,
  onNavigateToCourseTab,
  isModalView = false,
}) => {
  // Strict self-only course filter: a student can ONLY ever view courses they are officially enrolled in
  const safeEnrolledCourses = useMemo(
    () =>
      currentUser.role === 'student'
        ? enrolledCourses.filter(
            (c) =>
              Array.isArray(c.enrolledStudentIds) &&
              c.enrolledStudentIds.includes(currentUser.id)
          )
        : [],
    [enrolledCourses, currentUser.id, currentUser.role]
  );

  const activeCourse = useMemo(() => {
    if (safeEnrolledCourses.length === 0) return null;
    return (
      safeEnrolledCourses.find((c) => c.id === selectedCourseId) ||
      safeEnrolledCourses[0]
    );
  }, [safeEnrolledCourses, selectedCourseId]);

  const [report, setReport] = useState<StudentSelfReportData | null>(() =>
    activeCourse ? getStudentSelfReportSnapshot(currentUser, activeCourse) : null
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showAttendanceLog, setShowAttendanceLog] = useState(false);

  const fetchReport = useCallback(
    async (forceRefresh: boolean) => {
      if (!activeCourse || currentUser.role !== 'student') return;
      setErrorMsg(null);
      if (forceRefresh) {
        setIsManualRefreshing(true);
      } else {
        setIsLoading(true);
      }
      try {
        const fresh = await loadStudentSelfReport(currentUser, activeCourse, {
          forceRefresh,
        });
        setReport(fresh);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'မှတ်တမ်းအချက်အလက်များ ဆွဲယူရာတွင် အခက်အခဲရှိနေပါသည်။'
        );
      } finally {
        setIsLoading(false);
        setIsManualRefreshing(false);
      }
    },
    [activeCourse, currentUser]
  );

  useEffect(() => {
    if (!activeCourse) {
      setReport(null);
      return;
    }
    const snap = getStudentSelfReportSnapshot(currentUser, activeCourse);
    if (snap) {
      setReport(snap);
    }
    void fetchReport(false);
  }, [activeCourse?.id, currentUser.id, fetchReport]);

  // Clean A4 Print handler using isolated print portal & @media print stylesheet
  const handlePrintA4 = () => {
    if (!report || typeof window === 'undefined' || typeof document === 'undefined') return;
    document.body.classList.add('printing-student-report');

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      document.body.classList.remove('printing-student-report');
      window.removeEventListener('afterprint', cleanup);
    };

    window.addEventListener('afterprint', cleanup);
    // Allow paint of portal print DOM before opening print dialog
    requestAnimationFrame(() => {
      setTimeout(() => {
        try {
          window.print();
        } finally {
          // Fallback cleanup in case browser does not fire afterprint
          setTimeout(cleanup, 1200);
        }
      }, 60);
    });
  };

  const handleDownloadPdfFallback = async () => {
    if (!report || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      await downloadStudentReportCardPdf(report.sanitizedPerformance, true);
    } catch {
      // Fallback to browser print if canvas PDF fails
      handlePrintA4();
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  // Strict security gate: never render for non-students or non-enrolled courses
  if (currentUser.role !== 'student') {
    return (
      <div className="neu-card rounded-3xl p-6 text-center text-xs text-slate-500 dark:text-slate-400">
        ဤ Student Report Card သည် ကျောင်းသားအကောင့်များအတွက်သာ သီးသန့်ဖြစ်ပါသည်။
      </div>
    );
  }

  if (!activeCourse) {
    return (
      <div className="neu-card rounded-3xl p-8 text-center space-y-2">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 mx-auto flex items-center justify-center">
          <FileBarChart2 className="w-6 h-6" />
        </div>
        <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
          စာရင်းသွင်းထားသော အတန်း မရှိသေးပါ
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
          သင်တက်ရောက်နေသော အတန်းများ ပေါ်လာသည်နှင့် ကိုယ်ပိုင် Report Card ကို ဤနေရာတွင် ကြည့်ရှုနိုင်ပါမည်။
        </p>
      </div>
    );
  }

  const attendancePct = report?.attendanceRate ?? 100;
  const attendanceBenchmarkPct = Math.min(
    100,
    Math.max(10, report?.libraryEligibility.requiredAttendancePct || 80)
  );
  const meetsAttendanceBenchmark = attendancePct >= attendanceBenchmarkPct;

  const bookToneClasses = {
    emerald:
      'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/70',
    sky: 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200/80 dark:border-sky-800/70',
    indigo:
      'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/70',
    amber:
      'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/70',
  }[report?.bookDelivery.tone || 'amber'];

  return (
    <div className={`space-y-4 sm:space-y-5 min-w-0 ${isModalView ? '' : 'pb-4'}`}>
      {/* Multi-Course Selector Bar (shown in Student Dashboard modal when enrolled in >1 courses) */}
      {onSelectCourseId && safeEnrolledCourses.length > 1 && (
        <div className="bg-white/85 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <label
              htmlFor="student-report-course-select"
              className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
            >
              အတန်းရွေးချယ်ရန် (Select Enrolled Course)
            </label>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              သင်တက်ရောက်နေသော အတန်း {safeEnrolledCourses.length} ခုအနက် ကြည့်ရှုလိုသော အတန်းကို ရွေးချယ်ပါ
            </p>
          </div>
          <select
            id="student-report-course-select"
            value={activeCourse.id}
            onChange={(e) => onSelectCourseId(e.target.value)}
            className="neu-input w-full sm:w-auto sm:min-w-[260px] max-w-full px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 cursor-pointer"
          >
            {safeEnrolledCourses.map((c) => (
              <option key={c.id} value={c.id}>
                [{c.code}] {c.title} ({c.batch})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* 1. Identity & Course Banner */}
      <section className="neu-card rounded-3xl p-4 sm:p-5 space-y-4 min-w-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 min-w-0">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <AcademyLogo size="sm" className="w-12 h-12 sm:w-14 sm:h-14 ring-2 ring-indigo-500/20" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                  SwanArh Academy · ကျောင်းသား မှတ်တမ်း
                </span>
                {report?.rollNo && (
                  <>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                      Roll #{report.rollNo}
                    </span>
                  </>
                )}
              </div>

              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight break-words leading-snug">
                {currentUser.name}
              </h2>

              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300 min-w-0">
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  @{currentUser.username}
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                <span className="font-bold text-slate-800 dark:text-slate-100 break-words">
                  {activeCourse.title}
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                <span className="font-mono text-indigo-600 dark:text-indigo-400 font-semibold">
                  {activeCourse.code} ({activeCourse.batch})
                </span>
              </div>
            </div>
          </div>

          <ResponsiveActionRow align="end" className="shrink-0">
            <button
              type="button"
              onClick={() => void fetchReport(true)}
              disabled={isManualRefreshing}
              className="neu-btn inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${
                  isManualRefreshing || isLoading ? 'animate-spin' : ''
                }`}
              />
              <span>{isManualRefreshing ? 'စစ်ဆေးနေသည်...' : 'ပြန်စစ်မည် (Refresh)'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrintA4}
              disabled={!report}
              className="neu-btn-indigo inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold text-white cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span>PDF ထုတ်မည် / Print</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadPdfFallback()}
              disabled={!report || isDownloadingPdf}
              title="A4 PDF ဖိုင် တိုက်ရိုက်ဒေါင်းလုဒ်ဆွဲရန်"
              className="neu-btn inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold text-indigo-700 dark:text-indigo-300 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>{isDownloadingPdf ? 'PDF...' : 'Save PDF'}</span>
            </button>
          </ResponsiveActionRow>
        </div>

        {/* Timestamp & Grade Metadata Strip */}
        <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2 flex-wrap">
            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>
              နောက်ဆုံးအပ်ဒိတ် (MMT):{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                {report?.lastUpdatedMmt || '—'}
              </strong>
            </span>
            {report?.fromCache && (
              <>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                <span className="text-slate-400 dark:text-slate-500">
                  Cached (4 min)
                </span>
              </>
            )}
          </div>

          {report && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-slate-500 dark:text-slate-400">Overall Grade:</span>
              <span className="font-mono font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
                {report.gradeCode} ({report.overallScore}%)
              </span>
            </div>
          )}
        </div>
      </section>

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="break-words">{errorMsg}</span>
        </div>
      )}

      {report && (
        <>
          {/* 2. 4 KPI Summary Cards (2-col on mobile -> 4-col on desktop) */}
          <section
            aria-label="Academic Summary KPIs"
            className="grid grid-cols-2 lg:grid-cols-4 gap-3 min-w-0"
          >
            {/* KPI 1: Attendance */}
            <div className="bg-white/92 dark:bg-slate-900/85 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 min-w-0 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                  တက်ရောက်မှု (Attendance)
                </span>
                <CalendarCheck
                  className={`w-4 h-4 shrink-0 ${
                    meetsAttendanceBenchmark
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-1">
                  <span
                    className={`text-2xl sm:text-3xl font-extrabold font-mono tracking-tight tabular-nums ${
                      meetsAttendanceBenchmark
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {report.attendanceRate}%
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                    {report.attendedCount}/{report.totalSessions}
                  </span>
                </div>

                {/* Progress bar with subtle 80% benchmark marker */}
                <div className="relative w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-visible">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      meetsAttendanceBenchmark
                        ? 'bg-emerald-500 dark:bg-emerald-400'
                        : 'bg-amber-500 dark:bg-amber-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, report.attendanceRate))}%` }}
                  />
                  <span
                    aria-hidden="true"
                    title={`${attendanceBenchmarkPct}% Benchmark`}
                    className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-slate-900/55 dark:bg-white/70 rounded-full"
                    style={{ left: `${attendanceBenchmarkPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                  <span>တက်ရောက် {report.attendedCount} ကြိမ်</span>
                  <span className="font-mono tabular-nums">{attendanceBenchmarkPct}% target</span>
                </div>
              </div>
            </div>

            {/* KPI 2: Exam Average */}
            <div className="bg-white/92 dark:bg-slate-900/85 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 min-w-0 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                  စာမေးပွဲ ရမှတ် (Exam Avg)
                </span>
                <FileQuestion className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              </div>

              <div className="space-y-1">
                <div className="flex items-baseline justify-between gap-1">
                  <span className="text-2xl sm:text-3xl font-extrabold font-mono tracking-tight text-slate-900 dark:text-white tabular-nums">
                    {report.completedExams > 0 ? `${report.examAverageScore}%` : '—'}
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                    {report.completedExams}/{report.totalExams}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  {report.totalExams === 0
                    ? 'စာမေးပွဲ မရှိသေးပါ'
                    : `ဖြေဆိုပြီး ${report.completedExams} ခု · အောင်မြင် ${report.passedExams} ခု`}
                </p>
              </div>
            </div>

            {/* KPI 3: Data Forms & Assignments */}
            <div className="bg-white/92 dark:bg-slate-900/85 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 min-w-0 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                  Form / Assignment
                </span>
                <ClipboardCheck className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
              </div>

              <div className="space-y-1">
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl sm:text-3xl font-extrabold font-mono tracking-tight text-slate-900 dark:text-white tabular-nums">
                    {report.completedFormsAndAssignments}
                  </span>
                  <span className="text-sm font-mono font-bold text-slate-400 dark:text-slate-500 tabular-nums">
                    / {report.totalFormsAndAssignments}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  {report.totalFormsAndAssignments === 0
                    ? 'ဖြည့်ရန် Form မရှိသေးပါ'
                    : report.completedFormsAndAssignments >= report.totalFormsAndAssignments
                    ? 'လိုအပ်ချက်အားလုံး ပြီးစီးပြီး'
                    : `ကျန်ရှိ ${
                        report.totalFormsAndAssignments - report.completedFormsAndAssignments
                      } ခု`}
                </p>
              </div>
            </div>

            {/* KPI 4: Book Delivery */}
            <div className="bg-white/92 dark:bg-slate-900/85 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 min-w-0 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                  စာအုပ်ပို့ဆောင်မှု (Book)
                </span>
                <Package className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              </div>

              <div className="space-y-1.5 min-w-0">
                <div
                  className={`inline-flex items-center max-w-full px-2.5 py-1 rounded-lg border text-xs font-extrabold truncate ${bookToneClasses}`}
                >
                  {report.bookDelivery.statusLabel}
                </div>
                <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="truncate">
                    {report.bookDelivery.receivedAt
                      ? `ရရှိ: ${report.bookDelivery.receivedAt}`
                      : report.bookDelivery.shippedAt
                      ? `ပို့: ${report.bookDelivery.shippedAt}`
                      : 'စာအုပ်ပို့ဆောင်မှု အခြေအနေ'}
                  </span>
                  {onNavigateToCourseTab && report.bookDelivery.status !== 'received' && (
                    <button
                      type="button"
                      onClick={() => onNavigateToCourseTab(activeCourse.id, 'book_delivery')}
                      className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline shrink-0 cursor-pointer"
                    >
                      စစ်ရန် →
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* 3. Library ဖတ်ရှုခွင့် အခြေအနေ (Eligibility Checklist Card) */}
          <section className="neu-card rounded-3xl p-4 sm:p-5 space-y-3.5 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    report.libraryEligibility.allMet
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  <BookOpen className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                    Library ဖတ်ရှုခွင့် အခြေအနေ (Library Eligibility)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    eBook နှင့် စာရှည်မှတ်စုများ ဖတ်ရှုခွင့်အတွက် သင်တန်းသတ်မှတ်ချက် စစ်ဆေးချက်
                  </p>
                </div>
              </div>

              {onNavigateToCourseTab && (
                <button
                  type="button"
                  onClick={() => onNavigateToCourseTab(activeCourse.id, 'library')}
                  className="self-start sm:self-center inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold transition-colors cursor-pointer shrink-0"
                >
                  <span>စာကြည့်တိုက်သို့</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {report.libraryEligibility.allMet ? (
              <div className="rounded-2xl bg-emerald-50/90 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-800/70 p-3.5 sm:p-4 flex items-start sm:items-center gap-3">
                <Sparkles className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-extrabold text-emerald-900 dark:text-emerald-200 leading-relaxed">
                    ✨ စာကြည့်တိုက် eBook နှင့် မှတ်စုများ အပြည့်အဝ ဖတ်ရှုခွင့် ရရှိထားပါသည်
                  </p>
                  <p className="text-[11px] text-emerald-700/90 dark:text-emerald-300/85 mt-0.5">
                    သင်တန်းမှ သတ်မှတ်ထားသော Roll Call, စာမေးပွဲနှင့် Form လိုအပ်ချက်များ အားလုံး ပြည့်မီပါသည်။
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/90 dark:border-amber-800/60 p-3 sm:p-3.5 text-xs text-amber-900 dark:text-amber-200 font-semibold leading-relaxed">
                စာကြည့်တိုက် eBook နှင့် အထူးမှတ်စုများ အပြည့်အဝ ဖွင့်လှစ်ဖတ်ရှုနိုင်ရန် အောက်ပါ လိုအပ်ချက်များကို ပြီးမြောက်အောင် ဆောင်ရွက်ပေးပါ။
              </div>
            )}

            {report.libraryEligibility.requirements.length > 0 && (
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/75 dark:bg-slate-900/60 overflow-hidden">
                {report.libraryEligibility.requirements.map((req) => (
                  <div
                    key={req.id}
                    className="p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {req.met ? (
                        <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4.5 h-4.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5">
                          <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 break-words">
                            {req.label}
                          </span>
                          <span className="font-mono text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                            ({req.currentText})
                          </span>
                        </div>
                        {req.guidanceText && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium leading-relaxed break-words">
                            {req.guidanceText}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${
                          req.met
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {req.met ? '✓ ပြည့်မီပြီး' : '✗ လိုအပ်နေသေးသည်'}
                      </span>

                      {!req.met && req.actionTab && onNavigateToCourseTab && (
                        <button
                          type="button"
                          onClick={() => onNavigateToCourseTab(activeCourse.id, req.actionTab!)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer transition-colors"
                        >
                          {req.actionLabel || 'သွားရန်'} →
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 4. Detailed Progress Breakdowns */}
          {/* 4A. Exams & Quizzes */}
          <section className="neu-card rounded-3xl p-4 sm:p-5 space-y-3.5 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileQuestion className="w-4.5 h-4.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span>စာမေးပွဲ ရမှတ်မှတ်တမ်း (Exams & Quizzes)</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  စုစုပေါင်း {report.totalExams} ခု · ဖြေဆိုပြီး {report.completedExams} ခု · အောင်မြင် {report.passedExams} ခု
                </p>
              </div>
              {onNavigateToCourseTab && (
                <button
                  type="button"
                  onClick={() => onNavigateToCourseTab(activeCourse.id, 'quizzes')}
                  className="self-start sm:self-center text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Exam Room သို့သွားရန်</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {report.examRows.length === 0 ? (
              <div className="p-5 rounded-2xl bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                ဤအတန်းအတွက် စာမေးပွဲ မတင်ရသေးပါ။
              </div>
            ) : (
              <>
                {/* Mobile Stacked Cards (< md) */}
                <div className="md:hidden space-y-2.5">
                  {report.examRows.map((exam) => (
                    <div
                      key={exam.quizId}
                      className="rounded-2xl bg-white/85 dark:bg-slate-900/75 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2 min-w-0"
                    >
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <h4 className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug break-words min-w-0">
                          {exam.title}
                        </h4>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${
                            exam.status === 'passed'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : exam.status === 'failed'
                              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {exam.status === 'passed'
                            ? 'အောင်မြင် (Pass)'
                            : exam.status === 'failed'
                            ? 'မအောင်မြင် (Fail)'
                            : 'မဖြေရသေး'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800">
                        <div className="font-mono font-bold tabular-nums">
                          {exam.percentage !== null ? (
                            <span>
                              {exam.totalQuestions > 0
                                ? `${exam.correctCount} / ${exam.totalQuestions} · `
                                : ''}
                              <strong className="text-slate-900 dark:text-white">
                                {exam.percentage}%
                              </strong>
                            </span>
                          ) : (
                            <span className="text-slate-400">Pass ≥ {exam.passingScore}%</span>
                          )}
                        </div>

                        {exam.status === 'not_attempted' && onNavigateToCourseTab ? (
                          <button
                            type="button"
                            onClick={() => onNavigateToCourseTab(activeCourse.id, 'quizzes')}
                            className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold cursor-pointer"
                          >
                            စာမေးပွဲဖြေရန် →
                          </button>
                        ) : (
                          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {exam.submittedAtMmt || '—'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Tablet & Desktop Table (md:+) */}
                <div className="hidden md:block">
                  <ResponsiveTableContainer>
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 text-slate-500 dark:text-slate-400 font-bold">
                          <th className="py-2.5 px-3.5">စာမေးပွဲ အမည် (Exam Title)</th>
                          <th className="py-2.5 px-3 text-right">ရမှတ် (Score)</th>
                          <th className="py-2.5 px-3 text-center">အခြေအနေ (Status)</th>
                          <th className="py-2.5 px-3.5 text-right">ဖြေဆိုချိန် (MMT)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                        {report.examRows.map((exam) => (
                          <tr
                            key={exam.quizId}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            <td className="py-3 px-3.5 font-bold text-slate-900 dark:text-slate-100">
                              {exam.title}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                              {exam.percentage !== null ? (
                                <>
                                  {exam.totalQuestions > 0 && (
                                    <span className="text-slate-500 dark:text-slate-400 mr-1.5">
                                      {exam.correctCount}/{exam.totalQuestions}
                                    </span>
                                  )}
                                  <span>({exam.percentage}%)</span>
                                </>
                              ) : (
                                <span className="text-slate-400 font-normal">—</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-extrabold ${
                                  exam.status === 'passed'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : exam.status === 'failed'
                                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                }`}
                              >
                                {exam.status === 'passed'
                                  ? 'အောင်မြင် (Pass)'
                                  : exam.status === 'failed'
                                  ? 'မအောင်မြင် (Fail)'
                                  : 'မဖြေရသေး'}
                              </span>
                            </td>
                            <td className="py-3 px-3.5 text-right whitespace-nowrap">
                              {exam.status === 'not_attempted' && onNavigateToCourseTab ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onNavigateToCourseTab(activeCourse.id, 'quizzes')
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer transition-colors"
                                >
                                  Exam ဖြေရန် →
                                </button>
                              ) : (
                                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                  {exam.submittedAtMmt || '—'}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ResponsiveTableContainer>
                </div>
              </>
            )}
          </section>

          {/* 4B. Attendance Log (Summary + Collapsible Session List) */}
          <section className="neu-card rounded-3xl p-4 sm:p-5 space-y-3.5 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <CalendarCheck className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>တက်ရောက်မှု မှတ်တမ်း (Attendance Log)</span>
                </h3>
                <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-xs mt-1 font-mono tabular-nums">
                  <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                    Present: {report.presentCount}
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                  <span className="text-amber-700 dark:text-amber-300 font-bold">
                    Late: {report.lateCount}
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                  <span className="text-sky-700 dark:text-sky-300 font-bold">
                    Excused: {report.excusedCount}
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                  <span className="text-rose-700 dark:text-rose-300 font-bold">
                    Absent: {report.absentCount}
                  </span>
                </div>
              </div>

              {report.attendanceRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAttendanceLog((prev) => !prev)}
                  className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 transition-colors"
                >
                  <span>
                    {showAttendanceLog
                      ? 'မှတ်တမ်း ပိတ်ရန်'
                      : `နေ့စွဲအလိုက် ကြည့်ရန် (${report.attendanceRows.length})`}
                  </span>
                  {showAttendanceLog ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>

            {report.attendanceRows.length === 0 ? (
              <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                Attendance မှတ်တမ်း မရှိသေးပါ။
              </div>
            ) : (
              showAttendanceLog && (
                <div className="divide-y divide-slate-200/70 dark:divide-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 overflow-hidden">
                  {report.attendanceRows.map((row) => (
                    <div
                      key={row.sessionId}
                      className="p-3 sm:px-4 flex items-center justify-between gap-3 min-w-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {row.title}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 flex-wrap tabular-nums">
                          <span>{row.displayDate}</span>
                          {row.checkedInAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Check-in: {row.checkedInAt}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold shrink-0 ${
                          row.status === 'present'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : row.status === 'late'
                            ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                            : row.status === 'excused'
                            ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {row.status === 'present'
                          ? 'Present'
                          : row.status === 'late'
                          ? 'Late'
                          : row.status === 'excused'
                          ? 'Excused'
                          : 'Absent'}
                      </span>
                    </div>
                  ))}
                </div>
              )
            )}
          </section>

          {/* 4C. Assignments & Data Forms */}
          <section className="neu-card rounded-3xl p-4 sm:p-5 space-y-3.5 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <ClipboardCheck className="w-4.5 h-4.5 text-violet-600 dark:text-violet-400 shrink-0" />
                  <span>Assignments နှင့် Data Forms</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  ပြီးစီးပြီး {report.completedFormsAndAssignments} / {report.totalFormsAndAssignments} ခု
                </p>
              </div>
            </div>

            {report.formAndAssignmentRows.length === 0 ? (
              <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                ဤအတန်းအတွက် Data Form သို့မဟုတ် Assignment မရှိသေးပါ။
              </div>
            ) : (
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 overflow-hidden">
                {report.formAndAssignmentRows.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          {item.kind === 'data_form' ? 'Data Form' : 'Assignment'}
                        </span>
                        {item.gradeLabel && (
                          <>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                            <span className="font-mono text-[11px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                              Grade: {item.gradeLabel}
                            </span>
                          </>
                        )}
                      </div>
                      <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 break-words mt-0.5">
                        {item.title}
                      </div>
                      {(item.submittedAtMmt || item.dueDate) && (
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {item.submittedAtMmt
                            ? `ပေးပို့ချိန် (MMT): ${item.submittedAtMmt}`
                            : `Due: ${item.dueDate}`}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${
                          item.status === 'completed'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {item.status === 'completed' ? 'ပြီးစီးပြီး' : 'မဖြည့်ရသေး'}
                      </span>

                      {item.status === 'pending' &&
                        item.kind === 'data_form' &&
                        onNavigateToCourseTab && (
                          <button
                            type="button"
                            onClick={() => onNavigateToCourseTab(activeCourse.id, 'quizzes')}
                            className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            ဖြည့်ရန် →
                          </button>
                        )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* Clean A4 Printable Sheet (Portal to body, visible ONLY during @media print) */}
      {report &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="student-report-print-root" className="hidden print:block bg-white text-slate-900">
            <div className="max-w-[190mm] mx-auto font-sans text-slate-900 space-y-5">
              {/* Official A4 Header */}
              <div className="flex items-center justify-between gap-4 pb-4 border-b-2 border-slate-900">
                <div className="flex items-center gap-3.5">
                  <AcademyLogo size="sm" className="w-14 h-14 shadow-none border border-slate-300" />
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-widest text-slate-600">
                      DR. SI THU AUNG · SWANARH ACADEMY
                    </div>
                    <h1 className="text-xl font-extrabold text-slate-950 tracking-tight">
                      Official Student Academic Report Card
                    </h1>
                    <p className="text-xs text-slate-600">
                      ကျောင်းသား သင်ယူမှုတိုးတက်မှု မှတ်တမ်းလွှာ
                    </p>
                  </div>
                </div>
                <div className="text-right text-xs">
                  <div className="font-bold text-slate-900">
                    Grade: {report.gradeCode} ({report.overallScore}%)
                  </div>
                  <div className="font-mono text-[10px] text-slate-600 mt-0.5">
                    Generated (MMT): {report.lastUpdatedMmt}
                  </div>
                </div>
              </div>

              {/* Student & Course Identity Grid */}
              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-lg border border-slate-300 bg-slate-50 text-xs">
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Student Name / ကျောင်းသားအမည်
                  </div>
                  <div className="text-sm font-extrabold text-slate-950 mt-0.5">
                    {report.studentName}
                  </div>
                  <div className="font-mono text-[11px] text-slate-600">
                    @{report.studentUsername}
                    {report.rollNo ? ` · Roll #${report.rollNo}` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Course & Batch / သင်တန်းအမည်
                  </div>
                  <div className="text-sm font-extrabold text-slate-950 mt-0.5">
                    {report.course.title}
                  </div>
                  <div className="font-mono text-[11px] text-slate-600">
                    {report.course.code} · {report.course.batch} · {report.course.instructorName}
                  </div>
                </div>
              </div>

              {/* 4 KPI Summary Strip */}
              <div className="grid grid-cols-4 gap-2.5">
                <div className="p-3 rounded-lg border border-slate-300">
                  <div className="text-[10px] font-bold text-slate-500">Attendance</div>
                  <div className="text-lg font-extrabold font-mono text-slate-950 mt-0.5">
                    {report.attendanceRate}%
                  </div>
                  <div className="text-[10px] text-slate-600">
                    {report.attendedCount}/{report.totalSessions} sessions
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-300">
                  <div className="text-[10px] font-bold text-slate-500">Exam Average</div>
                  <div className="text-lg font-extrabold font-mono text-slate-950 mt-0.5">
                    {report.completedExams > 0 ? `${report.examAverageScore}%` : '—'}
                  </div>
                  <div className="text-[10px] text-slate-600">
                    {report.completedExams}/{report.totalExams} done · {report.passedExams} passed
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-300">
                  <div className="text-[10px] font-bold text-slate-500">Forms & Assignments</div>
                  <div className="text-lg font-extrabold font-mono text-slate-950 mt-0.5">
                    {report.completedFormsAndAssignments}/{report.totalFormsAndAssignments}
                  </div>
                  <div className="text-[10px] text-slate-600">Completed</div>
                </div>
                <div className="p-3 rounded-lg border border-slate-300">
                  <div className="text-[10px] font-bold text-slate-500">Book Delivery</div>
                  <div className="text-xs font-extrabold text-slate-950 mt-1">
                    {report.bookDelivery.statusLabel}
                  </div>
                  <div className="text-[10px] text-slate-600 mt-0.5">
                    {report.bookDelivery.receivedAt || report.bookDelivery.shippedAt || 'Live Status'}
                  </div>
                </div>
              </div>

              {/* Library Eligibility Summary */}
              <div className="p-3 rounded-lg border border-slate-300 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-extrabold text-slate-950">
                  <span>Library ဖတ်ရှုခွင့် အခြေအနေ (Digital Library Eligibility)</span>
                  <span>
                    {report.libraryEligibility.allMet
                      ? '✓ Eligible (ပြည့်မီပြီး)'
                      : 'Pending (လိုအပ်နေသေးသည်)'}
                  </span>
                </div>
                {report.libraryEligibility.requirements.length > 0 && (
                  <div className="grid grid-cols-1 gap-1 text-[11px] text-slate-700 pt-1">
                    {report.libraryEligibility.requirements.map((req) => (
                      <div key={req.id} className="flex items-center justify-between gap-2">
                        <span>
                          {req.met ? '✓' : '✗'} {req.label} ({req.currentText})
                        </span>
                        <span className="font-semibold">
                          {req.met ? 'ပြည့်မီပြီး' : 'လိုအပ်နေသေးသည်'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Exam Results Table */}
              <div className="space-y-1.5">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                  1. စာမေးပွဲ ရမှတ်မှတ်တမ်း (Exam Results)
                </h2>
                {report.examRows.length === 0 ? (
                  <p className="text-xs text-slate-600">စာမေးပွဲ မှတ်တမ်း မရှိသေးပါ။</p>
                ) : (
                  <table className="w-full border-collapse border border-slate-300 text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800">
                        <th className="border border-slate-300 py-1.5 px-2.5 text-left">Exam Title</th>
                        <th className="border border-slate-300 py-1.5 px-2 text-right">Score</th>
                        <th className="border border-slate-300 py-1.5 px-2 text-center">Status</th>
                        <th className="border border-slate-300 py-1.5 px-2.5 text-right">Submitted (MMT)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.examRows.map((exam) => (
                        <tr key={exam.quizId}>
                          <td className="border border-slate-300 py-1.5 px-2.5 font-semibold">
                            {exam.title}
                          </td>
                          <td className="border border-slate-300 py-1.5 px-2 text-right font-mono">
                            {exam.percentage !== null
                              ? `${
                                  exam.totalQuestions > 0
                                    ? `${exam.correctCount}/${exam.totalQuestions} `
                                    : ''
                                }(${exam.percentage}%)`
                              : '—'}
                          </td>
                          <td className="border border-slate-300 py-1.5 px-2 text-center font-semibold">
                            {exam.status === 'passed'
                              ? 'Pass'
                              : exam.status === 'failed'
                              ? 'Fail'
                              : 'မဖြေရသေး'}
                          </td>
                          <td className="border border-slate-300 py-1.5 px-2.5 text-right font-mono text-[11px]">
                            {exam.submittedAtMmt || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Attendance Breakdown Summary */}
              <div className="space-y-1.5">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                  2. တက်ရောက်မှု အနှစ်ချုပ် (Attendance Summary)
                </h2>
                <div className="grid grid-cols-4 gap-2 text-xs text-center">
                  <div className="p-2 rounded border border-slate-300">
                    <div className="text-[10px] text-slate-500">Present</div>
                    <div className="font-mono font-bold text-slate-950">{report.presentCount}</div>
                  </div>
                  <div className="p-2 rounded border border-slate-300">
                    <div className="text-[10px] text-slate-500">Late</div>
                    <div className="font-mono font-bold text-slate-950">{report.lateCount}</div>
                  </div>
                  <div className="p-2 rounded border border-slate-300">
                    <div className="text-[10px] text-slate-500">Excused</div>
                    <div className="font-mono font-bold text-slate-950">{report.excusedCount}</div>
                  </div>
                  <div className="p-2 rounded border border-slate-300">
                    <div className="text-[10px] text-slate-500">Absent</div>
                    <div className="font-mono font-bold text-slate-950">{report.absentCount}</div>
                  </div>
                </div>
              </div>

              {/* Data Forms & Assignments Table */}
              {report.formAndAssignmentRows.length > 0 && (
                <div className="space-y-1.5">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                    3. Data Forms & Assignments
                  </h2>
                  <table className="w-full border-collapse border border-slate-300 text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800">
                        <th className="border border-slate-300 py-1.5 px-2.5 text-left">Item</th>
                        <th className="border border-slate-300 py-1.5 px-2 text-center">Status</th>
                        <th className="border border-slate-300 py-1.5 px-2.5 text-right">Date (MMT)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.formAndAssignmentRows.map((item) => (
                        <tr key={item.id}>
                          <td className="border border-slate-300 py-1.5 px-2.5 font-semibold">
                            {item.title}
                            {item.gradeLabel ? ` (${item.gradeLabel})` : ''}
                          </td>
                          <td className="border border-slate-300 py-1.5 px-2 text-center font-semibold">
                            {item.status === 'completed' ? 'ပြီးစီးပြီး' : 'မဖြည့်ရသေး'}
                          </td>
                          <td className="border border-slate-300 py-1.5 px-2.5 text-right font-mono text-[11px]">
                            {item.submittedAtMmt || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Official Verification Footer */}
              <div className="pt-3 border-t border-slate-300 flex items-center justify-between text-[10px] text-slate-600">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-700" />
                  <span>Verified Academic Record · SwanArh Academy Classroom OS</span>
                </div>
                <span className="font-mono">
                  Student ID: {report.studentId} · {report.lastUpdatedMmt} MMT
                </span>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
