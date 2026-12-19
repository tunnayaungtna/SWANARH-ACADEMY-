import React, { useState, useEffect, Suspense, lazy } from 'react';
import { Course, CoursePost, User, CertificateData, AttendanceStatus } from '../types/classroom';
import { CourseStream } from './CourseStream';
import { PeopleView } from './PeopleView';
import { PrivateNotesView } from './PrivateNotesView';
import { ClassroomDB } from '../services/storage';
import { SupabaseService } from '../services/supabase';
import {
  computeAttendanceLifecycle,
  getServerSyncedNowMs,
} from '../utils/attendanceSchedule';
import { useBackHandler } from '../utils/backNavigation';
import {
  LIBRARY_READS_UPDATED_EVENT,
  getEligibleUnreadLibraryItems,
} from '../utils/libraryHelpers';
import { useSeasonalThemeState } from '../utils/seasonalTheme';
import { StudentAcademicNotice } from './StudentAcademicNotice';
import {
  ArrowLeft,
  MessageSquare,
  Users,
  CalendarCheck,
  Lock,
  Hand,
  Clock,
  CheckCircle2,
  FileQuestion,
  Package,
  RefreshCw,
  BookOpen,
  GraduationCap,
  FileBarChart2,
} from 'lucide-react';

const AttendanceView = lazy(() =>
  import('./AttendanceView').then((m) => ({ default: m.AttendanceView }))
);
const QuizzesView = lazy(() =>
  import('./QuizzesView').then((m) => ({ default: m.QuizzesView }))
);
const BookDeliveryView = lazy(() =>
  import('./BookDeliveryView').then((m) => ({ default: m.BookDeliveryView }))
);
const LibraryView = lazy(() =>
  import('./LibraryView').then((m) => ({ default: m.LibraryView }))
);
const StudentReportCardView = lazy(() =>
  import('./StudentReportCardView').then((m) => ({ default: m.StudentReportCardView }))
);

export type ClassroomTab =
  | 'stream'
  | 'attendance'
  | 'quizzes'
  | 'library'
  | 'book_delivery'
  | 'report_card'
  | 'private_notes'
  | 'people';

interface CourseDetailProps {
  course: Course;
  currentUser: User;
  posts: CoursePost[];
  initialTab?: ClassroomTab;
  onBack: () => void;
  onRefresh: () => void;
  onOpenCertificate: (cert: CertificateData) => void;
}

export const CourseDetail: React.FC<CourseDetailProps> = ({
  course,
  currentUser,
  posts,
  initialTab = 'stream',
  onBack,
  onRefresh,
  onOpenCertificate,
}) => {
  const [tabHistory, setTabHistory] = useState<ClassroomTab[]>([initialTab]);
  const activeTab = tabHistory[tabHistory.length - 1] || 'stream';
  const [, setLiveTick] = useState(0);
  const [liveNowMs, setLiveNowMs] = useState<number>(() => getServerSyncedNowMs());
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [liveStatusToast, setLiveStatusToast] = useState<{
    type: 'opened' | 'closed' | 'checked_in';
    message: string;
  } | null>(null);
  const [pendingLibraryItemId, setPendingLibraryItemId] = useState<string | null>(null);
  const [libraryReadsTick, setLibraryReadsTick] = useState(0);
  const seasonal = useSeasonalThemeState();
  const activeSeasonId = seasonal.effectsEnabled ? seasonal.theme.id : 'default';
  const [thingyanRipple, setThingyanRipple] = useState<{
    tabId: ClassroomTab;
    key: number;
  } | null>(null);
  const thingyanRippleTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (thingyanRippleTimerRef.current) {
        clearTimeout(thingyanRippleTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onReadsUpdated = () => setLibraryReadsTick((t) => t + 1);
    window.addEventListener(LIBRARY_READS_UPDATED_EVENT, onReadsUpdated);
    return () => window.removeEventListener(LIBRARY_READS_UPDATED_EVENT, onReadsUpdated);
  }, []);

  useEffect(() => {
    if (initialTab && initialTab !== activeTab) {
      setTabHistory((prev) => [...prev, initialTab]);
    }
  }, [initialTab, course.id]);

  // Fetch fresh data from Supabase when opening a course; keep background backup timers only for admin/co_admin
  useEffect(() => {
    let mounted = true;
    let toastTimer: ReturnType<typeof setTimeout> | null = null;

    const showLiveNotice = (type: 'opened' | 'closed' | 'checked_in', message: string) => {
      if (!mounted) return;
      setLiveStatusToast({ type, message });
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        if (mounted) setLiveStatusToast(null);
      }, 4500);
    };

    const syncCourseLiveState = (forcePull: boolean = false) => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        ClassroomDB.syncAttendanceFromCloud(forcePull).then((changed) => {
          if (mounted && changed) {
            setLiveTick((t) => t + 1);
            onRefresh();
          }
        });
      }
    };

    const handleRealtimeAttendanceUpdated = () => {
      if (!mounted) return;
      setLiveTick((t) => t + 1);
      onRefresh();
    };

    const handleRemoteAttendanceOpened = (ev: Event) => {
      if (!mounted) return;
      const detail = (ev as CustomEvent)?.detail as { courseId?: string } | undefined;
      if (detail?.courseId && detail.courseId !== course.id) return;
      setLiveTick((t) => t + 1);
      onRefresh();
      if (currentUser.role === 'student') {
        showLiveNotice(
          'opened',
          '🟢 ဆရာ (Admin / Co-Admin) မှ ယခုအတန်းအတွက် Attendance ဖွင့်ပေးလိုက်ပါပြီ! ယခု Present နှိပ်နိုင်ပါပြီ။'
        );
      }
    };

    const handleRemoteAttendanceClosed = (ev: Event) => {
      if (!mounted) return;
      const detail = (ev as CustomEvent)?.detail as { courseId?: string } | undefined;
      if (detail?.courseId && detail.courseId !== course.id) return;
      setLiveTick((t) => t + 1);
      onRefresh();
      if (currentUser.role === 'student') {
        showLiveNotice(
          'closed',
          '🔒 ဆရာ (Admin / Co-Admin) မှ ယခုအတန်း၏ Attendance ကို ပိတ်လိုက်ပါပြီ။'
        );
      }
    };

    // Always fetch fresh data directly from Supabase across all tabs when opening a course
    syncCourseLiveState(true);
    ClassroomDB.syncQuizzesFromCloud(true).then(() => {
      if (mounted) {
        setLiveTick((t) => t + 1);
        onRefresh();
      }
    });
    ClassroomDB.syncPrivateNotesFromCloud(true).then(() => {
      if (mounted) {
        setLiveTick((t) => t + 1);
        onRefresh();
      }
    });
    ClassroomDB.syncBookDeliveriesFromCloud(true).then(() => {
      if (mounted) {
        setLiveTick((t) => t + 1);
        onRefresh();
      }
    });
    ClassroomDB.syncLibraryFromCloud(course.id, true).then(() => {
      if (mounted) {
        setLiveTick((t) => t + 1);
        onRefresh();
      }
    });
    ClassroomDB.pullFromSupabase({
      force: true,
      tables: ['posts', 'courses', 'profiles', 'assignments', 'quizzes', 'attendance', 'notifications'],
    }).then(() => {
      if (mounted) {
        setLiveTick((t) => t + 1);
        onRefresh();
      }
    });

    // For students, do NOT run background timers across all tabs (Exam & Attendance tabs run their own 45-60s jittered auto-refresh).
    // Keep backup timers here only for Admin / Co-Admin accounts.
    let adminBackupTimer: ReturnType<typeof setInterval> | null = null;
    if (currentUser.role !== 'student') {
      adminBackupTimer = setInterval(() => {
        if (document.visibilityState === 'visible' && navigator.onLine !== false) {
          syncCourseLiveState(false);
          ClassroomDB.pullFromSupabase({
            force: true,
            tables: ['posts', 'courses', 'notifications'],
          }).then((changed) => {
            if (mounted && changed) {
              setLiveTick((t) => t + 1);
              onRefresh();
            }
          });
        }
      }, 45_000);
    }

    const handleCheckInSyncState = () => {
      if (!mounted) return;
      setLiveTick((t) => t + 1);
    };

    SupabaseService.syncServerClockFromCloud().then(() => {
      if (mounted) setLiveNowMs(getServerSyncedNowMs());
    });
    const liveClockTimer = setInterval(() => {
      if (mounted && document.visibilityState === 'visible') {
        setLiveNowMs(getServerSyncedNowMs());
      }
    }, 15_000);

    window.addEventListener('attendance-realtime-updated', handleRealtimeAttendanceUpdated);
    window.addEventListener('attendance-checkin-sync-state', handleCheckInSyncState);
    window.addEventListener('quiz-realtime-updated', handleRealtimeAttendanceUpdated);
    window.addEventListener('classroom-realtime-sync', handleRealtimeAttendanceUpdated);
    window.addEventListener('attendance-opened-remotely', handleRemoteAttendanceOpened);
    window.addEventListener('attendance-closed-remotely', handleRemoteAttendanceClosed);

    return () => {
      mounted = false;
      clearInterval(liveClockTimer);
      if (toastTimer) clearTimeout(toastTimer);
      if (adminBackupTimer) clearInterval(adminBackupTimer);
      window.removeEventListener('attendance-realtime-updated', handleRealtimeAttendanceUpdated);
      window.removeEventListener('attendance-checkin-sync-state', handleCheckInSyncState);
      window.removeEventListener('quiz-realtime-updated', handleRealtimeAttendanceUpdated);
      window.removeEventListener('classroom-realtime-sync', handleRealtimeAttendanceUpdated);
      window.removeEventListener('attendance-opened-remotely', handleRemoteAttendanceOpened);
      window.removeEventListener('attendance-closed-remotely', handleRemoteAttendanceClosed);
    };
  }, [course.id, currentUser.role]);

  const fetchFreshDataForTab = async (targetTab: ClassroomTab, isManualBtn: boolean = false) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (isManualBtn) {
      setIsManualRefreshing(true);
    }
    try {
      if (targetTab === 'attendance') {
        ClassroomDB.syncApprovedLeavesIntoLocalAttendance();
        await ClassroomDB.syncAttendanceFromCloud(true);
      } else if (targetTab === 'private_notes') {
        await ClassroomDB.syncPrivateNotesFromCloud(true);
      } else if (targetTab === 'quizzes') {
        await ClassroomDB.syncQuizzesFromCloud(true);
      } else if (targetTab === 'book_delivery') {
        await ClassroomDB.syncBookDeliveriesFromCloud(true);
      } else if (targetTab === 'library') {
        await ClassroomDB.syncLibraryFromCloud(course.id, true);
      } else if (targetTab === 'report_card') {
        await Promise.all([
          ClassroomDB.syncAttendanceFromCloud(true),
          ClassroomDB.syncQuizzesFromCloud(true),
          ClassroomDB.syncBookDeliveriesFromCloud(true),
          ClassroomDB.syncLibraryFromCloud(course.id, true),
        ]);
      } else if (targetTab === 'people') {
        await ClassroomDB.pullFromSupabase({
          force: true,
          tables: ['profiles', 'courses'],
        });
      } else {
        await Promise.all([
          ClassroomDB.syncAttendanceFromCloud(true),
          ClassroomDB.pullFromSupabase({
            force: true,
            tables: ['posts', 'courses', 'notifications'],
          }),
        ]);
      }
      setLiveTick((t) => t + 1);
      onRefresh();
      window.dispatchEvent(new CustomEvent('classroom-realtime-sync'));
    } finally {
      if (isManualBtn) {
        setTimeout(() => setIsManualRefreshing(false), 350);
      }
    }
  };

  const handleSwitchTab = (nextTab: ClassroomTab) => {
    if (activeSeasonId === 'thingyan') {
      setThingyanRipple({ tabId: nextTab, key: Date.now() });
      if (thingyanRippleTimerRef.current) {
        clearTimeout(thingyanRippleTimerRef.current);
      }
      thingyanRippleTimerRef.current = setTimeout(() => {
        setThingyanRipple(null);
      }, 620);
    }
    if (nextTab !== activeTab) {
      setTabHistory((prev) => [...prev, nextTab]);
    }
    void fetchFreshDataForTab(nextTab, false);
  };

  // Step back through visited tabs when mobile Back button is pressed
  useBackHandler(tabHistory.length > 1, () => {
    setTabHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  });

  const attendanceSessions = ClassroomDB.getAttendanceSessions(course.id);
  const openAttendanceSessions = attendanceSessions.filter(
    (s) => computeAttendanceLifecycle(s, liveNowMs).isEffectivelyOpen
  );
  const scheduledAttendanceSessions = attendanceSessions.filter(
    (s) => computeAttendanceLifecycle(s, liveNowMs).isScheduled
  );
  const hasOpenAttendance = openAttendanceSessions.length > 0;
  const hasScheduledAttendance = scheduledAttendanceSessions.length > 0;
  const unreadPrivateNotesCount = ClassroomDB.getUnreadPrivateNotesCount(course.id, currentUser);
  const courseQuizzesCount = ClassroomDB.getQuizzes(course.id).length;
  const courseBookDeliveriesCount = ClassroomDB.getBookDeliveries(course.id).length;
  const courseLibraryCount = ClassroomDB.getLibraryItems(course.id).length;
  const unreadCourseLibraryCount =
    currentUser.role === 'student'
      ? getEligibleUnreadLibraryItems(currentUser, course.id).length + (libraryReadsTick >= 0 ? 0 : 0)
      : 0;
  const studentAttendancePct =
    currentUser.role === 'student'
      ? ClassroomDB.calculateTotalAttendancePercentage(course.id, currentUser.id)
      : null;

  const handleQuickStudentCheckIn = (sessionId: string, status: AttendanceStatus) => {
    const res = ClassroomDB.studentCheckIn(sessionId, currentUser, status);
    if (!res.success && res.error) {
      setLiveStatusToast({ type: 'closed', message: res.error });
      setTimeout(() => setLiveStatusToast(null), 4000);
      setLiveTick((t) => t + 1);
      onRefresh();
      return;
    }
    setLiveStatusToast({
      type: 'checked_in',
      message:
        status === 'late'
          ? '⏰ Late (နောက်ကျတက်ရောက်) အဖြစ် မှတ်တမ်းတင်ပြီးပါပြီ!'
          : '✅ Present (တက်ရောက်သည်) အဖြစ် မှတ်တမ်းတင်ပြီးပါပြီ!',
    });
    setTimeout(() => setLiveStatusToast(null), 3500);
    setLiveTick((t) => t + 1);
    onRefresh();
  };

  const tabDefinitions: {
    id: ClassroomTab;
    label: string;
    mobileLabel: string;
    subLabel: string;
    icon: React.ReactNode;
    activeIconBg: string;
    activeText: string;
    activeBar: string;
    badge?: React.ReactNode;
    mobileBadge?: (isActive: boolean) => React.ReactNode;
    isAlert?: boolean;
  }[] = [
    {
      id: 'stream',
      label: 'Stream',
      mobileLabel: 'Stream',
      subLabel: 'သင်ခန်းစာများ',
      icon: <MessageSquare className="w-4 h-4 sm:w-[18px] sm:h-[18px] md:w-4 md:h-4 shrink-0" />,
      activeIconBg: 'bg-gradient-to-br from-indigo-500 to-indigo-700 text-white shadow-xs',
      activeText: 'text-indigo-700 dark:text-indigo-300',
      activeBar: 'from-indigo-500 to-sky-400',
      badge:
        posts.filter((p) => p.status !== 'scheduled').length > 0 ? (
          <span className="px-1.5 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px] font-bold tabular-nums">
            {posts.filter((p) => p.status !== 'scheduled').length}
          </span>
        ) : undefined,
      mobileBadge: (isActive) => {
        const count = posts.filter((p) => p.status !== 'scheduled').length;
        if (count <= 0) return null;
        return (
          <span
            className={`min-w-[16px] h-[16px] px-1 rounded-full font-mono text-[9px] font-extrabold flex items-center justify-center tabular-nums leading-none ${
              isActive
                ? 'bg-white/25 text-white'
                : 'bg-slate-200/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {count}
          </span>
        );
      },
    },
    {
      id: 'attendance',
      label: 'Attendance',
      mobileLabel: 'Attendance',
      subLabel: 'Roll Call',
      icon: <CalendarCheck className="w-4 h-4 sm:w-[18px] sm:h-[18px] md:w-4 md:h-4 shrink-0" />,
      activeIconBg: 'bg-gradient-to-br from-emerald-500 to-teal-700 text-white shadow-xs',
      activeText: 'text-emerald-700 dark:text-emerald-300',
      activeBar: 'from-emerald-500 to-teal-400',
      isAlert: hasOpenAttendance,
      badge: hasOpenAttendance ? (
        <span
          className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[9px] font-extrabold uppercase tracking-wider animate-pulse shrink-0"
          title="Attendance Check-in Open"
        >
          LIVE
        </span>
      ) : hasScheduledAttendance ? (
        <span
          className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[9px] font-extrabold uppercase tracking-wider shrink-0"
          title="Scheduled Auto-Attendance (MMT)"
        >
          AUTO
        </span>
      ) : studentAttendancePct !== null ? (
        <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono text-[10px] font-bold tabular-nums">
          {studentAttendancePct}%
        </span>
      ) : undefined,
      mobileBadge: (isActive) => {
        if (hasOpenAttendance) {
          return (
            <span
              className="relative flex h-2.5 w-2.5"
              title="Attendance Check-in Open"
            >
              <span
                className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-80 ${
                  isActive ? 'bg-emerald-200' : 'bg-emerald-400'
                }`}
              />
              <span
                className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                  isActive ? 'bg-emerald-300 ring-1 ring-white' : 'bg-emerald-500'
                }`}
              />
            </span>
          );
        }
        if (hasScheduledAttendance) {
          return (
            <span
              className={`h-2 w-2 rounded-full ${
                isActive ? 'bg-amber-300' : 'bg-amber-500'
              }`}
              title="Scheduled Auto-Attendance (MMT)"
            />
          );
        }
        if (studentAttendancePct !== null) {
          return (
            <span
              className={`px-1 h-[16px] rounded-full font-mono text-[9px] font-extrabold flex items-center justify-center tabular-nums leading-none ${
                isActive
                  ? 'bg-white/25 text-white'
                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {studentAttendancePct}%
            </span>
          );
        }
        return null;
      },
    },
    {
      id: 'quizzes',
      label: 'Exam Room',
      mobileLabel: 'Exam',
      subLabel: 'စာမေးပွဲခန်း',
      icon: <FileQuestion className="w-4 h-4 sm:w-[18px] sm:h-[18px] md:w-4 md:h-4 shrink-0" />,
      activeIconBg: 'bg-gradient-to-br from-violet-500 to-indigo-700 text-white shadow-xs',
      activeText: 'text-indigo-700 dark:text-indigo-300',
      activeBar: 'from-violet-500 to-indigo-500',
      badge:
        courseQuizzesCount > 0 ? (
          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-indigo-600 text-white font-mono text-[10px] font-extrabold flex items-center justify-center tabular-nums shrink-0">
            {courseQuizzesCount}
          </span>
        ) : undefined,
      mobileBadge: (isActive) =>
        courseQuizzesCount > 0 ? (
          <span
            className={`min-w-[16px] h-[16px] px-1 rounded-full font-mono text-[9px] font-extrabold flex items-center justify-center tabular-nums leading-none ${
              isActive ? 'bg-white text-indigo-700' : 'bg-indigo-600 text-white'
            }`}
          >
            {courseQuizzesCount}
          </span>
        ) : null,
    },
    {
      id: 'library',
      label: 'Library',
      mobileLabel: 'Library',
      subLabel: 'စာကြည့်တိုက်',
      icon: <BookOpen className="w-4 h-4 sm:w-[18px] sm:h-[18px] md:w-4 md:h-4 shrink-0" />,
      activeIconBg: 'bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-xs',
      activeText: 'text-amber-800 dark:text-amber-300',
      activeBar: 'from-amber-500 to-orange-400',
      badge:
        unreadCourseLibraryCount > 0 ? (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-rose-600 text-white font-mono text-[10px] font-extrabold tabular-nums shadow-xs">
            NEW {unreadCourseLibraryCount}
          </span>
        ) : courseLibraryCount > 0 ? (
          <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 font-mono text-[10px] font-bold tabular-nums">
            {courseLibraryCount}
          </span>
        ) : undefined,
      mobileBadge: (isActive) =>
        unreadCourseLibraryCount > 0 ? (
          <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white font-mono text-[9px] font-extrabold flex items-center justify-center tabular-nums leading-none ring-1 ring-white dark:ring-slate-900">
            {unreadCourseLibraryCount > 9 ? '9+' : unreadCourseLibraryCount}
          </span>
        ) : courseLibraryCount > 0 ? (
          <span
            className={`min-w-[16px] h-[16px] px-1 rounded-full font-mono text-[9px] font-extrabold flex items-center justify-center tabular-nums leading-none ${
              isActive
                ? 'bg-white/25 text-white'
                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
            }`}
          >
            {courseLibraryCount}
          </span>
        ) : null,
    },
    {
      id: 'book_delivery',
      label: 'စာအုပ်ယူရန်',
      mobileLabel: 'စာအုပ်ယူရန်',
      subLabel: 'Book Delivery',
      icon: <Package className="w-4 h-4 sm:w-[18px] sm:h-[18px] md:w-4 md:h-4 shrink-0" />,
      activeIconBg: 'bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-xs',
      activeText: 'text-sky-700 dark:text-sky-300',
      activeBar: 'from-sky-500 to-indigo-400',
      badge:
        courseBookDeliveriesCount > 0 &&
        (currentUser.role === 'admin' || currentUser.role === 'co_admin') ? (
          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-sky-600 text-white font-mono text-[10px] font-extrabold flex items-center justify-center tabular-nums shrink-0">
            {courseBookDeliveriesCount}
          </span>
        ) : undefined,
      mobileBadge: (isActive) =>
        courseBookDeliveriesCount > 0 &&
        (currentUser.role === 'admin' || currentUser.role === 'co_admin') ? (
          <span
            className={`min-w-[16px] h-[16px] px-1 rounded-full font-mono text-[9px] font-extrabold flex items-center justify-center tabular-nums leading-none ${
              isActive ? 'bg-white text-indigo-700' : 'bg-sky-600 text-white'
            }`}
          >
            {courseBookDeliveriesCount}
          </span>
        ) : null,
    },
    ...(currentUser.role === 'student'
      ? [
          {
            id: 'report_card' as ClassroomTab,
            label: 'မှတ်တမ်း',
            mobileLabel: 'မှတ်တမ်း',
            subLabel: 'Report Card',
            icon: (
              <FileBarChart2 className="w-4 h-4 sm:w-[18px] sm:h-[18px] md:w-4 md:h-4 shrink-0" />
            ),
            activeIconBg: 'bg-gradient-to-br from-indigo-500 to-emerald-600 text-white shadow-xs',
            activeText: 'text-indigo-700 dark:text-indigo-300',
            activeBar: 'from-indigo-500 to-emerald-500',
          },
        ]
      : []),
    {
      id: 'private_notes',
      label: 'သီးသန့်စာ',
      mobileLabel: 'သီးသန့်စာ',
      subLabel: 'ခွင့်တိုင် / မေးမြန်း',
      icon: <Lock className="w-4 h-4 sm:w-[18px] sm:h-[18px] md:w-4 md:h-4 shrink-0" />,
      activeIconBg: 'bg-gradient-to-br from-amber-500 to-rose-600 text-white shadow-xs',
      activeText: 'text-amber-800 dark:text-amber-300',
      activeBar: 'from-amber-500 to-rose-500',
      isAlert: unreadPrivateNotesCount > 0,
      badge:
        unreadPrivateNotesCount > 0 ? (
          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white font-mono text-[10px] font-extrabold flex items-center justify-center animate-pulse tabular-nums shrink-0">
            {unreadPrivateNotesCount}
          </span>
        ) : undefined,
      mobileBadge: () =>
        unreadPrivateNotesCount > 0 ? (
          <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white font-mono text-[9px] font-extrabold flex items-center justify-center animate-pulse tabular-nums leading-none ring-1 ring-white dark:ring-slate-900">
            {unreadPrivateNotesCount}
          </span>
        ) : null,
    },
    {
      id: 'people',
      label: 'People',
      mobileLabel: 'People',
      subLabel: 'အတန်းဖော်များ',
      icon: <Users className="w-4 h-4 sm:w-[18px] sm:h-[18px] md:w-4 md:h-4 shrink-0" />,
      activeIconBg: 'bg-gradient-to-br from-indigo-500 to-slate-700 text-white shadow-xs',
      activeText: 'text-indigo-700 dark:text-indigo-300',
      activeBar: 'from-indigo-500 to-slate-500',
      badge: (
        <span className="px-1.5 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px] font-bold tabular-nums">
          {course.enrolledStudentIds.length}
        </span>
      ),
      mobileBadge: (isActive) => (
        <span
          className={`min-w-[16px] h-[16px] px-1 rounded-full font-mono text-[9px] font-extrabold flex items-center justify-center tabular-nums leading-none ${
            isActive
              ? 'bg-white/25 text-white'
              : 'bg-slate-200/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          {course.enrolledStudentIds.length}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Executive Classroom Command Deck: Top Identity Strip + Integrated 7-Tab Luxury Dock */}
      <div className="premium-masthead rounded-3xl p-3.5 sm:p-5 space-y-3.5 sm:space-y-4 min-w-0">
        {/* Top Row: Back Navigation, Course Identity & Quick Contextual Metrics */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 min-w-0 pb-1">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <button
              onClick={onBack}
              className="neu-btn px-3 py-2.5 rounded-2xl text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer shrink-0 inline-flex items-center gap-1.5 text-xs font-extrabold"
              aria-label="Back to classes"
              title="အတန်းစာရင်းသို့ ပြန်သွားရန် (Back to My Classes)"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span className="hidden xs:inline">အတန်းများ</span>
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-lg bg-indigo-600/12 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-mono text-[11px] font-extrabold tracking-tight">
                  {course.code}
                </span>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 truncate">
                  {course.batch}
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate hidden sm:inline">
                  {course.section}
                </span>
              </div>
              <h2 className="text-base sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight truncate mt-0.5">
                {course.title}
              </h2>
            </div>
          </div>

          {/* Right Quick Telemetry Strip (Instructor, Manual Refresh & Live Attendance Status) */}
          <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap self-start md:self-center shrink-0">
            <div className="neu-inset-sm px-3 py-1.5 rounded-xl flex items-center gap-2 text-xs">
              <GraduationCap className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline">Instructor:</span>
              <span className="font-bold text-slate-800 dark:text-slate-200 truncate max-w-[140px] sm:max-w-none">
                {course.instructorName}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void fetchFreshDataForTab(activeTab, true)}
              disabled={isManualRefreshing}
              className="neu-btn px-3 py-1.5 rounded-xl text-indigo-700 dark:text-indigo-300 hover:text-indigo-600 dark:hover:text-indigo-200 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              title="Supabase Cloud မှ နောက်ဆုံးရ အချက်အလက်အသစ်များ ဆွဲယူရန် (Refresh Latest Data)"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isManualRefreshing ? 'animate-spin' : ''}`} />
              <span>{isManualRefreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>

            {hasOpenAttendance && (
              <button
                type="button"
                onClick={() => handleSwitchTab('attendance')}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors"
              >
                <span className="w-2 h-2 rounded-full bg-white animate-ping shrink-0" />
                <span>Roll Call ဖွင့်ထားဆဲ</span>
              </button>
            )}
          </div>
        </div>

        {/* Bottom Row: All-Visible Compact Icon Grid on Mobile (<768px) -> Clean Single-Row Horizontal Tab Bar on Tablet & Desktop (>=768px) */}
        <div
          role="tablist"
          aria-label="Classroom Navigation Tabs"
          className={`bg-slate-100/80 dark:bg-slate-900/75 p-1.5 rounded-2xl border border-slate-200/70 dark:border-slate-800 min-w-0 grid ${
            tabDefinitions.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
          } gap-2 md:flex md:flex-wrap md:items-center md:gap-1.5 ${
            activeSeasonId === 'winter_snow'
              ? 'seasonal-tabbar-winter'
              : activeSeasonId === 'new_year'
              ? 'seasonal-tabbar-newyear'
              : activeSeasonId === 'thingyan'
              ? 'seasonal-tabbar-thingyan'
              : activeSeasonId === 'lantern_festival'
              ? 'seasonal-tabbar-lantern'
              : ''
          }`}
        >
          {tabDefinitions.map((tab) => {
            const isActive = activeTab === tab.id;
            const useLightBadgeStyle =
              isActive && (activeSeasonId === 'default' || activeSeasonId === 'new_year');
            const renderedMobileBadge = tab.mobileBadge
              ? tab.mobileBadge(useLightBadgeStyle)
              : null;

            const activeTabClass =
              activeSeasonId === 'winter_snow'
                ? 'seasonal-tab-active-winter'
                : activeSeasonId === 'new_year'
                ? 'seasonal-tab-active-newyear'
                : activeSeasonId === 'thingyan'
                ? 'seasonal-tab-active-thingyan'
                : activeSeasonId === 'lantern_festival'
                ? 'seasonal-tab-active-lantern'
                : 'bg-indigo-600 text-white shadow-sm md:bg-white md:dark:bg-slate-800 md:text-indigo-700 md:dark:text-indigo-300 md:ring-1 md:ring-indigo-200 md:dark:ring-indigo-500/40';

            const inactiveTabClass = tab.isAlert
              ? 'bg-emerald-50/90 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-300/70 dark:ring-emerald-700/60 hover:bg-white/80 dark:hover:bg-slate-800/70'
              : activeSeasonId === 'winter_snow'
              ? 'text-slate-700 dark:text-slate-300 seasonal-tab-winter hover:text-sky-900 dark:hover:text-sky-100'
              : 'text-slate-600 dark:text-slate-300 hover:bg-white/65 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white';

            const activeIconClass =
              activeSeasonId === 'winter_snow'
                ? 'text-sky-700 dark:text-sky-200'
                : activeSeasonId === 'new_year'
                ? 'text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.55)]'
                : activeSeasonId === 'thingyan'
                ? 'text-amber-600 dark:text-amber-300'
                : activeSeasonId === 'lantern_festival'
                ? 'text-amber-600 dark:text-amber-300'
                : 'text-white md:text-indigo-600 md:dark:text-indigo-400';

            const activeMobileLabelClass =
              activeSeasonId === 'winter_snow'
                ? 'text-sky-900 dark:text-sky-100'
                : activeSeasonId === 'new_year'
                ? 'text-amber-100'
                : activeSeasonId === 'thingyan' || activeSeasonId === 'lantern_festival'
                ? 'text-amber-950 dark:text-amber-100'
                : 'text-white';

            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                type="button"
                onClick={() => handleSwitchTab(tab.id)}
                className={`relative group min-w-0 flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-xl min-h-[56px] text-center transition-all duration-150 cursor-pointer md:flex-row md:min-h-[42px] md:px-3.5 md:py-2 md:gap-2 md:text-left md:whitespace-nowrap ${
                  isActive ? activeTabClass : inactiveTabClass
                }`}
              >
                {/* Winter Snowdrift Cap: Sculpted white snow resting on top edge of active tab (stays under z-20 unread badges) */}
                {isActive && activeSeasonId === 'winter_snow' && (
                  <svg
                    viewBox="0 0 120 14"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    className="seasonal-snowdrift-cap pointer-events-none print:hidden absolute -top-[4px] inset-x-2 h-[10px] w-[calc(100%-1rem)] z-10 overflow-visible"
                  >
                    <defs>
                      <linearGradient id={`snowCap-${tab.id}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#ffffff" />
                        <stop offset="72%" stopColor="#f0f9ff" />
                        <stop offset="100%" stopColor="#bae6fd" stopOpacity="0.82" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M4 10 C12 2.5, 24 1.5, 36 5.2 C48 1.2, 64 1.2, 78 4.8 C92 1.6, 106 2.8, 116 10 C106 11.4, 94 9.5, 82 10.6 C68 11.8, 52 9.4, 38 10.8 C24 11.8, 12 11.2, 4 10 Z"
                      fill={`url(#snowCap-${tab.id})`}
                    />
                  </svg>
                )}

                {/* Thingyan Padauk Blossom Accent Indicator on Active Tab */}
                {isActive && activeSeasonId === 'thingyan' && (
                  <svg
                    viewBox="0 0 20 20"
                    aria-hidden="true"
                    className="seasonal-tab-flourish pointer-events-none print:hidden absolute top-1 left-1.5 w-3 h-3 z-10"
                  >
                    <circle cx="10" cy="4.8" r="3" fill="#facc15" />
                    <circle cx="14.9" cy="8.4" r="3" fill="#fbbf24" />
                    <circle cx="13" cy="14.2" r="3" fill="#f59e0b" />
                    <circle cx="7" cy="14.2" r="3" fill="#fbbf24" />
                    <circle cx="5.1" cy="8.4" r="3" fill="#fde047" />
                    <circle cx="10" cy="10" r="2.1" fill="#b45309" />
                  </svg>
                )}

                {/* Thingyan Tactile Aqua Water-Droplet Ripple on Tab Tap/Click */}
                {activeSeasonId === 'thingyan' && thingyanRipple?.tabId === tab.id && (
                  <span
                    className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl z-10 print:hidden"
                    aria-hidden="true"
                  >
                    <span
                      key={thingyanRipple.key}
                      className="seasonal-water-ripple seasonal-tab-flourish"
                    />
                  </span>
                )}

                {/* Lantern Festival Glowing Amber Candlelight Filament on Active Tab Top Edge */}
                {isActive && activeSeasonId === 'lantern_festival' && (
                  <span
                    aria-hidden="true"
                    className="seasonal-tab-flourish pointer-events-none print:hidden absolute top-0 inset-x-3 h-[2px] rounded-full bg-gradient-to-r from-transparent via-amber-400 to-transparent shadow-[0_0_8px_rgba(245,158,11,0.85)] z-10"
                  />
                )}

                {/* Mobile Top-Right Corner Status Dot / Badge (strictly z-20 above snowdrift cap) */}
                {renderedMobileBadge && (
                  <span className="md:hidden absolute top-1.5 right-2 z-20 pointer-events-none">
                    {renderedMobileBadge}
                  </span>
                )}

                {/* Tab Icon */}
                <span
                  className={`shrink-0 transition-transform duration-150 ${
                    isActive
                      ? activeIconClass
                      : tab.isAlert
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400'
                  }`}
                >
                  {tab.icon}
                </span>

                {/* Concise Mobile Label (<768px) */}
                <span
                  className={`md:hidden text-[11px] font-semibold leading-tight line-clamp-1 max-w-full ${
                    isActive ? activeMobileLabelClass : ''
                  }`}
                >
                  {tab.mobileLabel}
                </span>

                {/* Full Label on Tablet & Desktop (>=768px) */}
                <span className="hidden md:inline text-xs lg:text-sm font-semibold leading-tight">
                  {tab.label}
                </span>

                {/* Inline Badge on Tablet & Desktop (>=768px) */}
                {tab.badge && <span className="hidden md:inline-flex shrink-0">{tab.badge}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Attendance Open/Close Transition Notification Banner */}
      {liveStatusToast && (
        <div
          className={`p-3.5 rounded-2xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-3 shadow-sm transition-all ${
            liveStatusToast.type === 'closed'
              ? 'bg-rose-50 dark:bg-rose-950/70 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          <span>{liveStatusToast.message}</span>
          <button
            type="button"
            onClick={() => setLiveStatusToast(null)}
            className="text-xs underline opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            ပိတ်မည်
          </button>
        </div>
      )}

      {/* Instant Live Open Attendance Banner when Student is viewing Private Notes or People tab */}
      {currentUser.role === 'student' &&
        hasOpenAttendance &&
        activeTab !== 'stream' &&
        activeTab !== 'attendance' && (
          <div className="neu-card rounded-3xl p-4 sm:p-5 space-y-3 ring-2 ring-emerald-400/60">
            {openAttendanceSessions.map((sess) => {
              const myRec = ClassroomDB.getStudentAttendanceRecord(sess, currentUser);
              const syncState = ClassroomDB.getStudentCheckInSyncState(sess.id);
              return (
                <div
                  key={sess.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-xs sm:text-sm flex-wrap">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                      <span>
                        🟢 Open Attendance ဖွင့်ထားပါသည် ({sess.displayDate} — {sess.title})
                      </span>
                      {syncState?.status === 'saving' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[11px] font-bold animate-pulse">
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          <span>Saving...</span>
                        </span>
                      )}
                      {syncState?.status === 'saved' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 text-[11px] font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Cloud Saved ✓</span>
                        </span>
                      )}
                      {syncState?.status === 'error' && (
                        <button
                          type="button"
                          onClick={() => {
                            ClassroomDB.retryStudentCheckInSync(sess.id, currentUser);
                            setLiveTick((t) => t + 1);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold shadow-xs cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>⚠️ Network Error — Retry</span>
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      ဆရာ {sess.openedBy} မှ Attendance ဖွင့်ပေးထားပါသည်။ ယခုချက်ချင်း Present နှိပ်နိုင်ပါသည်။
                    </p>
                  </div>

                  {myRec ? (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>
                          {myRec.status === 'present'
                            ? 'Present (တက်ရောက်)'
                            : myRec.status === 'late'
                            ? 'Late (နောက်ကျ)'
                            : myRec.status === 'excused'
                            ? 'Excused (ခွင့်ပြုပြီး)'
                            : 'Absent'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSwitchTab('attendance')}
                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 text-indigo-600 dark:text-indigo-300 text-xs font-bold cursor-pointer"
                      >
                        Attendance သို့သွားရန် →
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleQuickStudentCheckIn(sess.id, 'present')}
                        className="px-4 py-2 rounded-xl neu-btn-emerald text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Hand className="w-3.5 h-3.5" />
                        <span>Mark Present (တက်ရောက်သည်)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickStudentCheckIn(sess.id, 'late')}
                        className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Late</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

      {/* Subtle Student-Side Academic Notice (Self-Only, Dismissible) */}
      {currentUser.role === 'student' && activeTab !== 'report_card' && (
        <StudentAcademicNotice
          currentUser={currentUser}
          courses={[course]}
          activeCourse={course}
          onOpenExam={() => handleSwitchTab('quizzes')}
          onOpenReportCard={() => handleSwitchTab('report_card')}
        />
      )}

      {/* Tab Viewport */}
      <div>
        {activeTab === 'stream' && (
          <CourseStream
            course={course}
            currentUser={currentUser}
            posts={posts}
            onRefresh={onRefresh}
            onOpenAttendance={() => handleSwitchTab('attendance')}
            onOpenPrivateNotes={() => handleSwitchTab('private_notes')}
            onOpenLibrary={(itemId) => {
              setPendingLibraryItemId(itemId || null);
              handleSwitchTab('library');
            }}
          />
        )}

        <Suspense
          fallback={
            <div className="neu-card rounded-3xl p-8 text-center text-xs sm:text-sm font-bold text-slate-500 dark:text-slate-400">
              ⏳ Loading view...
            </div>
          }
        >
          {activeTab === 'attendance' && (
            <AttendanceView
              course={course}
              currentUser={currentUser}
              onRefresh={onRefresh}
              onOpenCertificate={onOpenCertificate}
              onOpenPrivateNotes={() => handleSwitchTab('private_notes')}
            />
          )}

          {activeTab === 'quizzes' && (
            <QuizzesView
              course={course}
              currentUser={currentUser}
              onRefresh={onRefresh}
            />
          )}

          {activeTab === 'library' && (
            <LibraryView
              course={course}
              currentUser={currentUser}
              onRefresh={onRefresh}
              onNavigateTab={(t) => handleSwitchTab(t)}
              initialItemId={pendingLibraryItemId}
              onConsumedInitialItem={() => setPendingLibraryItemId(null)}
            />
          )}

          {activeTab === 'book_delivery' && (
            <BookDeliveryView
              course={course}
              currentUser={currentUser}
              onRefresh={onRefresh}
            />
          )}

          {activeTab === 'report_card' && currentUser.role === 'student' && (
            <StudentReportCardView
              currentUser={currentUser}
              enrolledCourses={[course]}
              selectedCourseId={course.id}
              onNavigateToCourseTab={(_courseId, tab) => handleSwitchTab(tab)}
            />
          )}
        </Suspense>

        {activeTab === 'private_notes' && (
          <PrivateNotesView
            course={course}
            currentUser={currentUser}
            onRefresh={onRefresh}
          />
        )}

        {activeTab === 'people' && (
          <PeopleView
            course={course}
            currentUser={currentUser}
            onRefresh={onRefresh}
            onOpenCertificate={onOpenCertificate}
          />
        )}
      </div>
    </div>
  );
};
