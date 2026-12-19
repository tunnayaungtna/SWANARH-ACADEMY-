import React, { useMemo, useState } from 'react';
import { Course, User } from '../types/classroom';
import { evaluateStudentOwnAcademicNotice } from '../utils/studentWatchlist';
import { ArrowRight, Info, X } from 'lucide-react';

interface StudentAcademicNoticeProps {
  currentUser: User;
  courses: Course[];
  /** When inside a specific course view, scope the notice to that course */
  activeCourse?: Course;
  refreshKey?: number;
  onOpenExam: (courseId: string) => void;
  onOpenReportCard: (courseId: string) => void;
}

export const StudentAcademicNotice: React.FC<StudentAcademicNoticeProps> = ({
  currentUser,
  courses,
  activeCourse,
  refreshKey = 0,
  onOpenExam,
  onOpenReportCard,
}) => {
  const scopeKey = activeCourse
    ? `swanarh_dismissed_acad_notice_${currentUser.id}_${activeCourse.id}`
    : `swanarh_dismissed_acad_notice_${currentUser.id}_dashboard`;

  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(scopeKey) === '1';
    } catch {
      return false;
    }
  });

  const noticeItems = useMemo(() => {
    if (currentUser.role !== 'student') return [];
    const targetCourses = activeCourse ? [activeCourse] : courses;
    return evaluateStudentOwnAcademicNotice(currentUser, targetCourses);
  }, [currentUser, courses, activeCourse, refreshKey]);

  if (currentUser.role !== 'student' || dismissed || noticeItems.length === 0) {
    return null;
  }

  const primary = noticeItems[0];
  const extraCount = noticeItems.length - 1;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(scopeKey, '1');
    } catch {
      // ignore
    }
  };

  let bodyText = '';
  if (primary.lowAttendance && primary.missedExam) {
    bodyText = `${activeCourse ? '' : `${primary.course.code} — `}လက်ရှိ တက်ရောက်မှု ${primary.attendanceRate}% (${primary.attendedCount}/${primary.totalSessions}) ရှိနေပြီး ${primary.missedExam.title} စာမေးပွဲ ဖြေဆိုရန် ကျန်ရှိနေပါသည်။`;
  } else if (primary.missedExam) {
    bodyText = `${activeCourse ? '' : `${primary.course.code} — `}${primary.missedExam.title} စာမေးပွဲ ဖြေဆိုရန် ကျန်ရှိနေပါသည်။ အဆင်ပြေသည့်အချိန်တွင် ဝင်ရောက်ဖြေဆိုပေးပါ။`;
  } else {
    bodyText = `${activeCourse ? '' : `${primary.course.code} — `}လက်ရှိ တက်ရောက်မှု ${primary.attendanceRate}% (${primary.attendedCount}/${primary.totalSessions}) ရှိနေပါသည်။ 80% ပြည့်မီစေရန် ပုံမှန်ဆက်လက်တက်ရောက်ပေးပါ။`;
  }

  if (extraCount > 0 && !activeCourse) {
    bodyText += ` (အခြားအတန်း ${extraCount} ခုတွင်လည်း စစ်ဆေးရန် ရှိနေပါသည်)`;
  }

  return (
    <div
      role="status"
      className="rounded-2xl px-4 py-3.5 bg-amber-50/75 dark:bg-slate-900/85 border border-amber-200/85 dark:border-amber-800/50 text-slate-800 dark:text-slate-200 flex items-start justify-between gap-3 min-w-0 w-full"
    >
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <div className="mt-0.5 text-amber-700 dark:text-amber-400 shrink-0">
          <Info className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-xs sm:text-[13px] leading-relaxed text-slate-800 dark:text-slate-200 break-words">
            {bodyText}
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            {primary.missedExam && (
              <button
                type="button"
                onClick={() => onOpenExam(primary.course.id)}
                className="inline-flex items-center gap-1 font-semibold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer whitespace-nowrap"
              >
                <span>စာမေးပွဲဖြေမည်</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenReportCard(primary.course.id)}
              className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:underline cursor-pointer whitespace-nowrap"
            >
              <span>မှတ်တမ်းကြည့်မည်</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={handleDismiss}
        aria-label="ပိတ်မည်"
        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-amber-100/70 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
