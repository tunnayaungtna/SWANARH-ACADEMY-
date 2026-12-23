import React, { useState, useEffect, useRef, useMemo, Suspense } from 'react';
import { User, Course, CoursePost, Assignment, Quiz, StudentProgress, CertificateData, NotificationItem } from './types/classroom';
import { ClassroomDB } from './services/storage';
import { SupabaseService, SUPABASE_RESTORE_ALL_DATA_SQL } from './services/supabase';
import { resolveAvatarUrl, DEFAULT_AVATAR_SVG } from './data/presetAvatars';
import { useBackHandler } from './utils/backNavigation';
import { LoginView } from './components/LoginView';
import { Navbar } from './components/Navbar';
import { CourseCard } from './components/CourseCard';
import { CourseDetail } from './components/CourseDetail';
import { AcademyRulesModal } from './components/AcademyRulesModal';
import { FirstLoginPasswordChangeModal } from './components/FirstLoginPasswordChangeModal';
import { SelectionDictionaryTrigger } from './components/SelectionDictionaryTrigger';
import { StudentBookDeliveryReminderBanner } from './components/BookDeliveryReminderBanner';
import { AdaptiveAppShell } from './components/ui/AdaptiveAppShell';
import {
  LIBRARY_READS_UPDATED_EVENT,
  getEligibleUnreadLibraryItems,
} from './utils/libraryHelpers';
import { ResponsiveModal, ResponsiveGrid } from './components/ui/ResponsivePrimitives';
import { SeasonalCanvasOverlay } from './components/SeasonalCanvasOverlay';
import {
  getActiveSeasonalTheme,
  getSeasonalEffectsEnabled,
  setSeasonalEffectsEnabled,
  SEASONAL_PREF_CHANGED_EVENT,
} from './utils/seasonalTheme';
import { StudentAcademicNotice } from './components/StudentAcademicNotice';
import {
  runSilentReminderSyncForAdminDashboard,
  runSilentReminderSyncForStudentSelf,
} from './utils/silentReminderSync';

const CertificateModal = React.lazy(() =>
  import('./components/CertificateModal').then((m) => ({ default: m.CertificateModal }))
);
const SecurityArchitectureModal = React.lazy(() =>
  import('./components/SecurityArchitectureModal').then((m) => ({
    default: m.SecurityArchitectureModal,
  }))
);
const CreateCourseModal = React.lazy(() =>
  import('./components/CreateCourseModal').then((m) => ({ default: m.CreateCourseModal }))
);
const SupabaseModal = React.lazy(() =>
  import('./components/SupabaseModal').then((m) => ({ default: m.SupabaseModal }))
);
const AdminAuditLogModal = React.lazy(() =>
  import('./components/AdminAuditLogModal').then((m) => ({ default: m.AdminAuditLogModal }))
);
const OfficialWebsiteModal = React.lazy(() =>
  import('./components/OfficialWebsiteModal').then((m) => ({ default: m.OfficialWebsiteModal }))
);
const ClassroomGuideModal = React.lazy(() =>
  import('./components/ClassroomGuideModal').then((m) => ({ default: m.ClassroomGuideModal }))
);
const DigitalIdCardModal = React.lazy(() =>
  import('./components/DigitalIdCardModal').then((m) => ({ default: m.DigitalIdCardModal }))
);
const StudyNotebookModal = React.lazy(() =>
  import('./components/StudyNotebookModal').then((m) => ({ default: m.StudyNotebookModal }))
);
const TelegramHotlineModal = React.lazy(() =>
  import('./components/TelegramHotlineModal').then((m) => ({ default: m.TelegramHotlineModal }))
);
const AdminStudentDirectoryModal = React.lazy(() =>
  import('./components/AdminStudentDirectoryModal').then((m) => ({
    default: m.AdminStudentDirectoryModal,
  }))
);
const LibraryView = React.lazy(() =>
  import('./components/LibraryView').then((m) => ({ default: m.LibraryView }))
);
const DictionaryModal = React.lazy(() =>
  import('./components/DictionaryModal').then((m) => ({ default: m.DictionaryModal }))
);
const StudentReportCardView = React.lazy(() =>
  import('./components/StudentReportCardView').then((m) => ({
    default: m.StudentReportCardView,
  }))
);
import { clearStudentSelfReportCache } from './services/studentReportService';
import {
  dispatchDeviceNotification,
  DeviceAlertPayload,
  requestDeviceNotificationPermission,
} from './utils/deviceNotifications';
import {
  BookOpen,
  Plus,
  ShieldCheck,
  Users,
  AlertTriangle,
  Lock,
  Layers,
  LogOut,
  Search,
  Database,
  ScrollText,
  CheckCircle2,
  Bell,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Check,
  History,
  Globe,
  BookA,
  HelpCircle,
  X,
  Award,
  NotebookPen,
  Send,
  Copy,
  ExternalLink,
  RefreshCw,
  FileBarChart2,
} from 'lucide-react';

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    ClassroomDB.init();
    return ClassroomDB.getCurrentUser();
  });
  const [allUsers, setAllUsers] = useState<User[]>(() =>
    currentUser ? ClassroomDB.getAllUsers() : []
  );
  const [courses, setCourses] = useState<Course[]>(() =>
    currentUser ? ClassroomDB.getCourses(currentUser) : []
  );
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const selectedCourseRef = useRef<Course | null>(null);
  selectedCourseRef.current = selectedCourse;
  const [courseSearch, setCourseSearch] = useState('');

  // Active course data
  const [posts, setPosts] = useState<CoursePost[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [progress, setProgress] = useState<StudentProgress>({
    studentId: '',
    courseId: '',
    completedLessonIds: [],
    completedAssignmentIds: [],
    passedQuizIds: [],
  });
  const [notifications, setNotifications] = useState<NotificationItem[]>(() =>
    currentUser ? ClassroomDB.getNotifications(currentUser.id) : []
  );

  // Modals & Drawers
  const [activeCertificate, setActiveCertificate] = useState<CertificateData | null>(null);
  const [showArchitectureModal, setShowArchitectureModal] = useState(false);
  const [showCreateCourseModal, setShowCreateCourseModal] = useState(false);
  const [showStudentDirectoryModal, setShowStudentDirectoryModal] = useState(false);
  const [showSupabaseModal, setShowSupabaseModal] = useState(false);
  const [showResetConfirmModal, setShowResetConfirmModal] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showAuditLogModal, setShowAuditLogModal] = useState(false);
  const [showWebsiteModal, setShowWebsiteModal] = useState(false);
  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showDictionaryModal, setShowDictionaryModal] = useState(false);
  const [showDigitalIdCardModal, setShowDigitalIdCardModal] = useState(false);
  const [showStudyNotebookModal, setShowStudyNotebookModal] = useState(false);
  const [showTelegramHotlineModal, setShowTelegramHotlineModal] = useState(false);
  const [showStudentReportModal, setShowStudentReportModal] = useState(false);
  const [studentReportCourseId, setStudentReportCourseId] = useState<string>('');
  const [dictionaryInitialQuery, setDictionaryInitialQuery] = useState('');
  const [showReorderPanel, setShowReorderPanel] = useState(false);
  const [draggedCourseId, setDraggedCourseId] = useState<string | null>(null);
  const [appBannerError, setAppBannerError] = useState<string | null>(null);
  const [supabasePermissionBlocked, setSupabasePermissionBlocked] = useState(false);
  const [copiedRestoreBannerSql, setCopiedRestoreBannerSql] = useState(false);
  const [isRestoringFromBanner, setIsRestoringFromBanner] = useState(false);
  const [restoreSuccessMessage, setRestoreSuccessMessage] = useState<string | null>(null);
  const [livePushBanner, setLivePushBanner] = useState<DeviceAlertPayload | null>(null);
  const livePushTimerRef = useRef<number | null>(null);
  const [selectedCourseInitialTab, setSelectedCourseInitialTab] = useState<
    'stream' | 'attendance' | 'quizzes' | 'book_delivery' | 'library' | 'report_card' | 'private_notes' | 'people'
  >('stream');
  const [bookDeliveryRefreshTick, setBookDeliveryRefreshTick] = useState(0);
  const [libraryReadsTick, setLibraryReadsTick] = useState(0);
  const [libraryInitialItemId, setLibraryInitialItemId] = useState<string | null>(null);
  const [showNavDrawer, setShowNavDrawer] = useState(false);

  useEffect(() => {
    const onReadsUpdated = () => setLibraryReadsTick((t) => t + 1);
    window.addEventListener(LIBRARY_READS_UPDATED_EVENT, onReadsUpdated);
    window.addEventListener('classroom-realtime-sync', onReadsUpdated);
    return () => {
      window.removeEventListener(LIBRARY_READS_UPDATED_EVENT, onReadsUpdated);
      window.removeEventListener('classroom-realtime-sync', onReadsUpdated);
    };
  }, []);

  // 100% Silent Background Academic Reminder Sync (Zero UI noise, no polling intervals)
  // - Admin/Co-Admin: throttled in localStorage to at most once every 6 hours per browser
  // - Student: self-only check for currentUser.id across enrolled courses
  useEffect(() => {
    if (!currentUser || selectedCourse || courses.length === 0) return;
    const timer = window.setTimeout(() => {
      if (currentUser.role === 'admin' || currentUser.role === 'co_admin') {
        void runSilentReminderSyncForAdminDashboard(currentUser, courses, allUsers);
      } else if (currentUser.role === 'student') {
        void runSilentReminderSyncForStudentSelf(currentUser, courses).then((inserted) => {
          if (inserted) {
            setNotifications(ClassroomDB.getNotifications(currentUser.id));
          }
        });
      }
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [currentUser?.id, currentUser?.role, selectedCourse?.id, courses.length]);

  // Mobile Back Key step-by-step navigation handlers (outer to inner)
  useBackHandler(showNavDrawer, () => setShowNavDrawer(false));
  useBackHandler(!!selectedCourse, () => setSelectedCourse(null));
  useBackHandler(!!activeCertificate, () => setActiveCertificate(null));
  useBackHandler(showArchitectureModal, () => setShowArchitectureModal(false));
  useBackHandler(showCreateCourseModal, () => setShowCreateCourseModal(false));
  useBackHandler(showStudentDirectoryModal, () => setShowStudentDirectoryModal(false));
  useBackHandler(showSupabaseModal, () => setShowSupabaseModal(false));
  useBackHandler(showResetConfirmModal, () => setShowResetConfirmModal(false));
  useBackHandler(showRulesModal, () => setShowRulesModal(false));
  useBackHandler(showAuditLogModal, () => setShowAuditLogModal(false));
  useBackHandler(showWebsiteModal, () => setShowWebsiteModal(false));
  useBackHandler(showLibraryModal, () => setShowLibraryModal(false));
  useBackHandler(showGuideModal, () => setShowGuideModal(false));
  useBackHandler(showDictionaryModal, () => setShowDictionaryModal(false));
  useBackHandler(showDigitalIdCardModal, () => setShowDigitalIdCardModal(false));
  useBackHandler(showStudyNotebookModal, () => setShowStudyNotebookModal(false));
  useBackHandler(showTelegramHotlineModal, () => setShowTelegramHotlineModal(false));
  useBackHandler(showStudentReportModal, () => setShowStudentReportModal(false));

  const handleOpenDictionary = (initialWord?: string) => {
    setDictionaryInitialQuery(initialWord ? initialWord.trim() : '');
    setShowDictionaryModal(true);
  };

  // Performance, Theme & Automatic MMT Seasonal UI State (Zero-Backend)
  const [isLowBandwidth, setIsLowBandwidth] = useState(false);
  const isLowBandwidthRef = useRef(false);
  isLowBandwidthRef.current = isLowBandwidth;
  const [theme, setTheme] = useState<'light' | 'dark'>(() => ClassroomDB.getTheme());
  const [refreshTick, setRefreshTick] = useState(0);
  const [activeSeasonalTheme, setActiveSeasonalTheme] = useState(() => getActiveSeasonalTheme());
  const [seasonalEffectsEnabled, setSeasonalEffectsEnabledState] = useState<boolean>(() =>
    getSeasonalEffectsEnabled()
  );
  const [dismissedNewYearBanner, setDismissedNewYearBanner] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('swanarh_dismissed_new_year_banner') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const syncSeason = () => setActiveSeasonalTheme(getActiveSeasonalTheme());
    const onPrefChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ enabled?: boolean }>)?.detail;
      if (typeof detail?.enabled === 'boolean') {
        setSeasonalEffectsEnabledState(detail.enabled);
      } else {
        setSeasonalEffectsEnabledState(getSeasonalEffectsEnabled());
      }
    };
    // Re-check MMT date once per hour or on URL navigation (zero backend calls)
    const timer = window.setInterval(syncSeason, 60 * 60 * 1000);
    window.addEventListener('popstate', syncSeason);
    window.addEventListener(SEASONAL_PREF_CHANGED_EVENT, onPrefChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('popstate', syncSeason);
      window.removeEventListener(SEASONAL_PREF_CHANGED_EVENT, onPrefChange);
    };
  }, []);

  const handleToggleSeasonalEffects = () => {
    const next = !seasonalEffectsEnabled;
    setSeasonalEffectsEnabledState(next);
    setSeasonalEffectsEnabled(next);
  };

  const handleDismissNewYearBanner = () => {
    setDismissedNewYearBanner(true);
    try {
      sessionStorage.setItem('swanarh_dismissed_new_year_banner', '1');
    } catch {
      // ignore
    }
  };

  const allVisibleNotes = useMemo(
    () => (currentUser ? ClassroomDB.getPrivateNotes(undefined, currentUser) : []),
    [currentUser, refreshTick]
  );

  const handleToggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    ClassroomDB.setTheme(nextTheme);
  };

  // Reload data when user changes or action taken
  const refreshData = () => {
    setRefreshTick((t) => t + 1);
    const user = ClassroomDB.getCurrentUser();
    setCurrentUser(user);
    setAllUsers(ClassroomDB.getAllUsers());
    setBookDeliveryRefreshTick((t) => t + 1);

    if (!user) {
      setCourses([]);
      setNotifications([]);
      setSelectedCourse(null);
      return;
    }

    // Strict Course Access Control (RLS simulation)
    const userCourses = ClassroomDB.getCourses(user);
    setCourses(userCourses);

    // Notifications
    setNotifications(ClassroomDB.getNotifications(user.id));

    // If a course is selected, refresh its child items using ref so background intervals never see stale null state
    const activeCourse = selectedCourseRef.current;
    if (activeCourse) {
      const verify = ClassroomDB.getCourseById(activeCourse.id, user);
      if (!verify.course) {
        setSelectedCourse(null);
      } else {
        setSelectedCourse(verify.course);
        setPosts(ClassroomDB.getPostsForCourse(verify.course.id, user));
        setAssignments(ClassroomDB.getAssignments(verify.course.id));
        setQuizzes(ClassroomDB.getQuizzes(verify.course.id));
        setProgress(ClassroomDB.getStudentProgress(user.id, verify.course.id));
      }
    }
  };

  useEffect(() => {
    // Allow first paint of LoginView or Dashboard to complete immediately before running network sync
    const initTimer = setTimeout(() => {
      ClassroomDB.init();
      refreshData();

      SupabaseService.checkConnection().then((conn) => {
        if (conn.permissionDenied) {
          setSupabasePermissionBlocked(true);
        } else {
          setSupabasePermissionBlocked(false);
        }
      });

      let isWakeUpdateReload = false;
      try {
        const currentUrl = new URL(window.location.href);
        if (currentUrl.searchParams.has('wake')) {
          isWakeUpdateReload = true;
          currentUrl.searchParams.delete('wake');
          window.history.replaceState({}, '', currentUrl.toString());
        }
        if (sessionStorage.getItem('swanarh_wake_update_sync')) {
          isWakeUpdateReload = true;
          sessionStorage.removeItem('swanarh_wake_update_sync');
        }
      } catch {
        // ignore
      }

      const loggedUser = ClassroomDB.getCurrentUser();
      if (loggedUser) {
        if (isWakeUpdateReload) {
          ClassroomDB.purgeStaleCacheAndForceSync().then(() => {
            if (!ClassroomDB.getCurrentUser()) {
              ClassroomDB.setCurrentUser(loggedUser);
            }
            refreshData();
          });
        } else {
          Promise.all([
            ClassroomDB.pullFromSupabase({ force: true }),
            ClassroomDB.syncAttendanceFromCloud(true),
            ClassroomDB.syncQuizzesFromCloud(true),
            ClassroomDB.syncPrivateNotesFromCloud(true),
            ClassroomDB.syncBookDeliveriesFromCloud(true),
          ]).then(() => {
            refreshData();
          });
        }
      } else {
        ClassroomDB.pullFromSupabase({
          force: true,
          tables: ['courses', 'profiles'],
        }).then(() => {
          refreshData();
        });
      }
    }, 10);

    // Defer non-critical expiration sweeps until after initial UI interaction window (2.5s)
    const deferredCleanupTimer = setTimeout(() => {
      const purgedComments = ClassroomDB.purgeExpiredComments();
      const purgedAudit = ClassroomDB.purgeExpiredAuditLogs(false);
      const purgedPrivateNotes = ClassroomDB.purgeExpiredRepliedPrivateNotes();
      if (purgedComments || purgedAudit || purgedPrivateNotes) {
        refreshData();
      }
    }, 2500);

    // Instant Realtime Broadcast + Postgres Changes subscription across all accounts & devices
    // Smartly routes each Realtime event to the affected table(s) and dispatches live update events to active modals/tabs
    const unsubscribeRealtime = SupabaseService.subscribeToRealtimeChanges((payload) => {
      const kinds =
        payload?.kinds && payload.kinds.length > 0
          ? payload.kinds
          : payload?.kind
          ? [payload.kind]
          : ['all'];

      const notifyActiveComponents = () => {
        refreshData();
        window.dispatchEvent(
          new CustomEvent('classroom-realtime-sync', { detail: { kinds } })
        );
      };

      const deletedChanged = ClassroomDB.applyRemoteDeletions(payload);
      const attPatchChanged = ClassroomDB.applyRealtimeAttendancePatches(
        payload?.attendancePatches
      );
      const notePatchChanged = ClassroomDB.applyRealtimePrivateNotePatches(
        payload?.privateNotePatches
      );
      const quizPatchChanged = ClassroomDB.applyRealtimeQuizPatches(
        payload?.quizPatches
      );
      const coursePatchChanged = ClassroomDB.applyRealtimeCoursePatches(
        payload?.coursePatches
      );
      const postPatchChanged = ClassroomDB.applyRealtimePostPatches(
        payload?.postPatches
      );
      if (
        deletedChanged ||
        attPatchChanged ||
        notePatchChanged ||
        quizPatchChanged ||
        coursePatchChanged ||
        postPatchChanged
      ) {
        notifyActiveComponents();
      }
      if (navigator.onLine === false) return;
      const loggedUser = ClassroomDB.getCurrentUser();
      if (!loggedUser) return;

      // Short random jitter (150ms to 600ms) before background HTTP syncs triggered by Realtime events
      // so concurrent students never hit Supabase at the exact same millisecond while keeping iOS & all OSes <0.5s responsive!
      const realtimeJitterMs = 150 + Math.floor(Math.random() * 450);

      if (kinds.includes('library') || kinds.includes('all')) {
        setTimeout(() => {
          ClassroomDB.syncLibraryFromCloud(undefined, true).then((libChanged) => {
            if (libChanged) notifyActiveComponents();
          });
        }, realtimeJitterMs);
        if (kinds.length === 1 && kinds[0] === 'library') {
          return;
        }
      }

      if (kinds.includes('book_delivery') || kinds.includes('all')) {
        setTimeout(() => {
          ClassroomDB.syncBookDeliveriesFromCloud(true).then((bdChanged) => {
            if (bdChanged) notifyActiveComponents();
          });
        }, realtimeJitterMs);
        if (kinds.length === 1 && kinds[0] === 'book_delivery') {
          return;
        }
      }

      if (kinds.includes('quiz') || kinds.includes('quiz_submission') || kinds.includes('all')) {
        if (loggedUser.role === 'student' && kinds.length === 1 && kinds[0] === 'quiz_submission') {
          return;
        }
        setTimeout(() => {
          ClassroomDB.syncQuizzesFromCloud(true).then((qzChanged) => {
            if (qzChanged) notifyActiveComponents();
          });
        }, realtimeJitterMs);
        if (
          kinds.length === 1 &&
          (kinds[0] === 'quiz' || kinds[0] === 'quiz_submission')
        ) {
          return;
        }
      }

      // 1. Fast path for Attendance-only events (already applied in 0ms via attendancePatches, plus jittered delta verification)
      if (kinds.length === 1 && kinds[0] === 'attendance') {
        setTimeout(() => {
          ClassroomDB.syncAttendanceFromCloud(true).then((attChanged) => {
            if (attChanged) {
              notifyActiveComponents();
            }
          });
        }, realtimeJitterMs);
        return;
      }

      // 1a. Fast path for Student Attendance Check-in events:
      if (kinds.length === 1 && kinds[0] === 'attendance_checkin') {
        if (loggedUser.role === 'student') {
          return;
        }
        setTimeout(() => {
          ClassroomDB.syncAttendanceFromCloud(true).then((attChanged) => {
            if (attChanged) {
              notifyActiveComponents();
            }
          });
        }, realtimeJitterMs);
        return;
      }

      // 1b. Fast path for Private Note events:
      // If `privateNotePatches` was already included in the broadcast payload, it was applied in 0ms above.
      if (kinds.length === 1 && kinds[0] === 'private_note') {
        if (
          loggedUser.role === 'student' &&
          payload?.targetUserIds &&
          payload.targetUserIds.length > 0 &&
          !payload.targetUserIds.includes(loggedUser.id)
        ) {
          return;
        }
        if (payload?.privateNotePatches && payload.privateNotePatches.length > 0) {
          notifyActiveComponents();
          return;
        }
        setTimeout(() => {
          ClassroomDB.syncPrivateNotesFromCloud(true).then((notesChanged) => {
            if (notesChanged) {
              notifyActiveComponents();
            }
          });
        }, realtimeJitterMs);
        return;
      }

      // 2. Fast path for Profile-only events
      if (kinds.length === 1 && kinds[0] === 'profile') {
        if (
          loggedUser.role === 'student' &&
          payload?.targetUserIds &&
          payload.targetUserIds.length > 0 &&
          !payload.targetUserIds.includes(loggedUser.id)
        ) {
          return;
        }
        setTimeout(() => {
          ClassroomDB.pullFromSupabase({ force: true, onlyProfiles: true }).then((updated) => {
            if (updated || !ClassroomDB.getCurrentUser()) {
              notifyActiveComponents();
            }
          });
        }, realtimeJitterMs);
        return;
      }

      // 3. Fast path for Delete events where deletedIds were already applied locally
      if (kinds.length === 1 && kinds[0] === 'delete' && payload?.deletedIds?.length) {
        notifyActiveComponents();
        return;
      }

      // 4. Targeted table pull for specific classroom updates (post, course, assignment, quiz, notification)
      if (!kinds.includes('all') && !kinds.includes('delete')) {
        const tableSet = new Set<
          'profiles' | 'courses' | 'posts' | 'assignments' | 'quizzes' | 'attendance' | 'notifications'
        >();
        for (const k of kinds) {
          if (k === 'post') {
            tableSet.add('posts');
            tableSet.add('notifications');
          } else if (k === 'course') {
            tableSet.add('courses');
            tableSet.add('notifications');
          } else if (k === 'notification' || k === 'notifs' || k === 'private_note') {
            tableSet.add('notifications');
          } else if (k === 'assignment' || k === 'submission') {
            if (loggedUser.role === 'student' && k === 'submission') continue;
            tableSet.add('assignments');
            tableSet.add('courses');
            tableSet.add('notifications');
          } else if (k === 'quiz' || k === 'quiz_submission') {
            if (loggedUser.role === 'student' && k === 'quiz_submission') continue;
            tableSet.add('quizzes');
            tableSet.add('courses');
            tableSet.add('notifications');
          } else if (k === 'attendance' || k === 'attendance_checkin') {
            if (loggedUser.role === 'student' && k === 'attendance_checkin') continue;
            tableSet.add('attendance');
          } else if (k === 'profile') {
            if (loggedUser.role === 'student') continue;
            tableSet.add('profiles');
          }
        }
        if (tableSet.size === 0) {
          return;
        }
        if (tableSet.size > 0) {
          setTimeout(() => {
            ClassroomDB.pullFromSupabase({
              force: true,
              tables: Array.from(tableSet),
            }).then((updated) => {
              if (updated || !ClassroomDB.getCurrentUser()) {
                notifyActiveComponents();
              }
            });
          }, realtimeJitterMs);
          return;
        }
      }

      setTimeout(() => {
        ClassroomDB.pullFromSupabase({ force: true }).then((updated) => {
          if (updated || !ClassroomDB.getCurrentUser()) {
            notifyActiveComponents();
          }
        });
      }, realtimeJitterMs);
    });

    // Multi-user / multi-tab & live attendance synchronization
    const handleStorageChange = () => {
      refreshData();
    };
    const handleRemoteAttendanceOpen = (e: Event) => {
      refreshData();
      const detail = (e as CustomEvent)?.detail;
      const loggedUser = ClassroomDB.getCurrentUser();
      if (!loggedUser || !detail?.courseId) return;
      const verify = ClassroomDB.getCourseById(detail.courseId, loggedUser);
      if (!verify.course) return;
      dispatchDeviceNotification({
        id: `att_open_${detail.courseId}_${detail.date || Date.now()}`,
        title: `🟢 Attendance ဖွင့်လှစ်လိုက်ပါပြီ — ${verify.course.title}`,
        body: `${verify.course.title} အတန်းအတွက် ယနေ့ Attendance လက်ခံနေပါပြီ။ ယခုပင် Check-in ဝင်ရောက်နိုင်ပါသည်။`,
        courseId: verify.course.id,
        targetTab: 'attendance',
        variant: 'attendance_open',
      });
    };
    const handleRemoteAttendanceClose = (e: Event) => {
      refreshData();
      const detail = (e as CustomEvent)?.detail;
      const loggedUser = ClassroomDB.getCurrentUser();
      if (!loggedUser || !detail?.courseId) return;
      const verify = ClassroomDB.getCourseById(detail.courseId, loggedUser);
      if (!verify.course) return;
      dispatchDeviceNotification({
        id: `att_close_${detail.courseId}_${detail.date || Date.now()}`,
        title: `🔴 Attendance ပိတ်သိမ်းလိုက်ပါပြီ — ${verify.course.title}`,
        body: `${verify.course.title} အတန်း၏ ယနေ့ Attendance စာရင်းသွင်းမှုကို ပိတ်သိမ်းလိုက်ပါပြီ။`,
        courseId: verify.course.id,
        targetTab: 'attendance',
        variant: 'attendance_close',
      });
    };
    const handleLiveDeviceAlert = (e: Event) => {
      const payload = (e as CustomEvent<DeviceAlertPayload>)?.detail;
      if (!payload) return;
      setLivePushBanner(payload);
      if (livePushTimerRef.current) {
        window.clearTimeout(livePushTimerRef.current);
      }
      livePushTimerRef.current = window.setTimeout(() => {
        setLivePushBanner(null);
      }, 6500);
    };
    const navigateToNotifTarget = (courseId?: string, targetTab?: string) => {
      if (!courseId) return;
      const loggedUser = ClassroomDB.getCurrentUser();
      if (!loggedUser) return;
      const check = ClassroomDB.getCourseById(courseId, loggedUser);
      if (!check.course) return;
      const validTab =
        targetTab === 'attendance' ||
        targetTab === 'quizzes' ||
        targetTab === 'private_notes' ||
        targetTab === 'people'
          ? targetTab
          : 'stream';
      setSelectedCourseInitialTab(validTab);
      setSelectedCourse(check.course);
      setPosts(ClassroomDB.getPostsForCourse(check.course.id, loggedUser));
      setAssignments(ClassroomDB.getAssignments(check.course.id));
      setQuizzes(ClassroomDB.getQuizzes(check.course.id));
      setProgress(ClassroomDB.getStudentProgress(loggedUser.id, check.course.id));
      setLivePushBanner(null);
    };
    const handleNotifNavigateEvent = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      navigateToNotifTarget(detail?.courseId, detail?.targetTab);
    };
    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'NOTIFICATION_CLICKED') {
        navigateToNotifTarget(event.data.courseId, event.data.targetTab);
      } else if (event.data && event.data.type === 'SW_ACTIVATED') {
        SupabaseService.clearAllClientCaches();
        SupabaseService.resumeRealtimeConnection(true);
        if (ClassroomDB.getCurrentUser() && navigator.onLine !== false) {
          ClassroomDB.pullFromSupabase({ force: true }).then(() => {
            refreshData();
          });
        }
      }
    };

    const handleSyncErrorEvent = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      const msg =
        detail?.message ||
        '⚠️ Cloud Sync သတိပေးချက်: Supabase Cloud သို့ သိမ်းဆည်းရာတွင် အခက်အခဲရှိနေပါသည်။';
      setAppBannerError(msg);
    };

    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('attendance-realtime-updated', handleStorageChange);
    window.addEventListener('attendance-opened-remotely', handleRemoteAttendanceOpen);
    window.addEventListener('attendance-closed-remotely', handleRemoteAttendanceClose);
    window.addEventListener('classroom-live-device-alert', handleLiveDeviceAlert);
    window.addEventListener('classroom-notification-navigate', handleNotifNavigateEvent);
    window.addEventListener('classroom-sync-error', handleSyncErrorEvent);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
    }

    let hasRequestedNotifPermission = false;
    let lastUserInteractionAt = Date.now();
    let lastWakeUpPullAt = 0;
    const markUserActive = () => {
      const now = Date.now();
      const wasIdle = now - lastUserInteractionAt > 25_000;
      lastUserInteractionAt = now;
      if (
        !hasRequestedNotifPermission &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default' &&
        ClassroomDB.getCurrentUser()
      ) {
        hasRequestedNotifPermission = true;
        requestDeviceNotificationPermission().catch(() => {});
      }
      const activeUser = ClassroomDB.getCurrentUser();
      if (activeUser && activeUser.role !== 'student') {
        SupabaseService.resumeRealtimeConnection();
      }
      if (
        wasIdle &&
        activeUser &&
        activeUser.role !== 'student' &&
        now - lastWakeUpPullAt >= 10_000 &&
        document.visibilityState === 'visible' &&
        navigator.onLine !== false &&
        !isLowBandwidthRef.current
      ) {
        lastWakeUpPullAt = now;
        ClassroomDB.syncAttendanceFromCloud(true).then((attUpdated) => {
          if (attUpdated) refreshData();
        });
        ClassroomDB.pullFromSupabase({ force: true, background: true }).then((updated) => {
          if (updated || !ClassroomDB.getCurrentUser()) {
            refreshData();
          }
        });
      }
    };
    window.addEventListener('pointerdown', markUserActive, { passive: true });
    window.addEventListener('keydown', markUserActive, { passive: true });
    window.addEventListener('touchstart', markUserActive, { passive: true });

    // When refreshing, focusing, or reopening the installed PWA from the background (especially on iOS Safari / Standalone PWA),
    // immediately recycle any suspended WebSocket (for admin/co_admin) and pull fresh authoritative data
    let lastWakeUpHandledAt = 0;
    const handleWakeUp = (ev?: Event) => {
      if (document.visibilityState === 'hidden') {
        return;
      }
      const isPersistedPageShow =
        Boolean(ev && ev.type === 'pageshow' && (ev as PageTransitionEvent).persisted);
      if (document.visibilityState === 'visible' || isPersistedPageShow) {
        const now = Date.now();
        lastUserInteractionAt = now;
        if (!isPersistedPageShow && now - lastWakeUpHandledAt < 2000) {
          return;
        }
        lastWakeUpHandledAt = now;
        const loggedUser = ClassroomDB.getCurrentUser();
        if (loggedUser && loggedUser.role !== 'student') {
          SupabaseService.resumeRealtimeConnection(true);
        }

        if ('serviceWorker' in navigator) {
          navigator.serviceWorker
            .getRegistration()
            .then((reg) => {
              if (reg) reg.update().catch(() => {});
            })
            .catch(() => {});
        }

        const purgedComments = ClassroomDB.purgeExpiredComments();
        const purgedAudit = ClassroomDB.purgeExpiredAuditLogs(false);
        const publishedDue = ClassroomDB.checkAndPublishDueScheduledPosts();
        if (purgedComments || purgedAudit || publishedDue) {
          refreshData();
        }

        if (loggedUser && navigator.onLine !== false && !isLowBandwidthRef.current) {
          lastWakeUpPullAt = now;
          Promise.all([
            ClassroomDB.syncAttendanceFromCloud(true),
            ClassroomDB.syncQuizzesFromCloud(true),
            ClassroomDB.syncPrivateNotesFromCloud(true),
            ClassroomDB.syncBookDeliveriesFromCloud(true),
            ClassroomDB.pullFromSupabase({ force: true }),
          ])
            .then(([attUpdated, quizUpdated, notesUpdated, bookUpdated, fullUpdated]) => {
              if (
                attUpdated ||
                quizUpdated ||
                notesUpdated ||
                bookUpdated ||
                fullUpdated ||
                !ClassroomDB.getCurrentUser()
              ) {
                refreshData();
              }
            })
            .catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', handleWakeUp);
    window.addEventListener('pageshow', handleWakeUp);
    window.addEventListener('focus', handleWakeUp);

    // Backup live Attendance check for Admin / Co-Admin accounts only
    // (Students do NOT run global background intervals; they auto-refresh every 45-60s with jitter only inside Exam or Attendance tabs)
    const liveAttendanceCheckInterval = setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        navigator.onLine !== false &&
        !isLowBandwidthRef.current
      ) {
        const loggedUser = ClassroomDB.getCurrentUser();
        if (loggedUser && loggedUser.role !== 'student') {
          SupabaseService.resumeRealtimeConnection();
          ClassroomDB.syncAttendanceFromCloud(false).then((attChanged) => {
            if (attChanged) {
              refreshData();
            }
          });
        }
      }
    }, 30_000);

    // Backup delta sync for Admin / Co-Admin accounts only
    const syncInterval = setInterval(() => {
      const idleMs = Date.now() - lastUserInteractionAt;
      const isUserActive = idleMs <= 45 * 60_000;
      const loggedUser = ClassroomDB.getCurrentUser();
      if (!loggedUser || loggedUser.role === 'student') {
        return;
      }
      if (!isUserActive) {
        SupabaseService.pauseRealtimeConnection();
        return;
      }
      if (
        document.visibilityState === 'visible' &&
        navigator.onLine !== false &&
        !isLowBandwidthRef.current
      ) {
        SupabaseService.resumeRealtimeConnection();
        ClassroomDB.pullFromSupabase({ force: true, background: true }).then((updated) => {
          if (updated || !ClassroomDB.getCurrentUser()) {
            refreshData();
          }
        });
      }
    }, 45_000);

    // 20-second local timer to immediately auto-publish any due scheduled posts
    const scheduledPostsInterval = setInterval(() => {
      const publishedAny = ClassroomDB.checkAndPublishDueScheduledPosts();
      if (publishedAny) {
        refreshData();
      }
    }, 20_000);

    // 90-second local timer to silently auto-delete expired comments (>2 days), notifications (>30 mins), and Audit Logs (>2 days)
    const notifCleanupInterval = setInterval(() => {
      const publishedDue = ClassroomDB.checkAndPublishDueScheduledPosts();
      const purgedComments = ClassroomDB.purgeExpiredComments();
      const purgedNotifs = ClassroomDB.purgeExpiredNotifications();
      const purgedAudit = ClassroomDB.purgeExpiredAuditLogs();
      if (publishedDue || purgedComments || purgedNotifs || purgedAudit) {
        refreshData();
      }
    }, 90_000);

    // Automatically sync immediately whenever internet connection is restored
    const handleOnline = () => {
      lastUserInteractionAt = Date.now();
      const loggedUser = ClassroomDB.getCurrentUser();
      if (loggedUser && loggedUser.role !== 'student') {
        SupabaseService.resumeRealtimeConnection(true);
      }
      if (loggedUser) {
        Promise.all([
          ClassroomDB.syncAttendanceFromCloud(true),
          ClassroomDB.syncQuizzesFromCloud(true),
          ClassroomDB.syncPrivateNotesFromCloud(true),
          ClassroomDB.syncBookDeliveriesFromCloud(true),
          ClassroomDB.pullFromSupabase({ force: true }),
        ])
          .then(([attUpdated, quizUpdated, notesUpdated, bookUpdated, updated]) => {
            if (
              attUpdated ||
              quizUpdated ||
              notesUpdated ||
              bookUpdated ||
              updated ||
              !ClassroomDB.getCurrentUser()
            ) {
              refreshData();
            }
          })
          .catch(() => {});
      }
    };
    window.addEventListener('online', handleOnline);

    return () => {
      clearTimeout(initTimer);
      clearTimeout(deferredCleanupTimer);
      unsubscribeRealtime();
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('attendance-realtime-updated', handleStorageChange);
      window.removeEventListener('attendance-opened-remotely', handleRemoteAttendanceOpen);
      window.removeEventListener('attendance-closed-remotely', handleRemoteAttendanceClose);
      window.removeEventListener('classroom-live-device-alert', handleLiveDeviceAlert);
      window.removeEventListener('classroom-notification-navigate', handleNotifNavigateEvent);
      window.removeEventListener('classroom-sync-error', handleSyncErrorEvent);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
      }
      window.removeEventListener('pointerdown', markUserActive);
      window.removeEventListener('keydown', markUserActive);
      window.removeEventListener('touchstart', markUserActive);
      document.removeEventListener('visibilitychange', handleWakeUp);
      window.removeEventListener('pageshow', handleWakeUp);
      window.removeEventListener('focus', handleWakeUp);
      window.removeEventListener('online', handleOnline);
      clearInterval(liveAttendanceCheckInterval);
      clearInterval(syncInterval);
      clearInterval(scheduledPostsInterval);
      clearInterval(notifCleanupInterval);
    };
  }, []);

  const handleSelectUser = (user: User) => {
    ClassroomDB.setCurrentUser(user);
    setCurrentUser(user);
    const userCourses = ClassroomDB.getCourses(user);
    setCourses(userCourses);
    setNotifications(ClassroomDB.getNotifications(user.id));

    if (selectedCourse) {
      const isAllowed =
        user.role === 'admin' ||
        user.role === 'co_admin' ||
        selectedCourse.enrolledStudentIds.includes(user.id);
      if (!isAllowed) {
        setSelectedCourse(null);
      } else {
        setPosts(ClassroomDB.getPostsForCourse(selectedCourse.id, user));
        setAssignments(ClassroomDB.getAssignments(selectedCourse.id));
        setQuizzes(ClassroomDB.getQuizzes(selectedCourse.id));
        setProgress(ClassroomDB.getStudentProgress(user.id, selectedCourse.id));
      }
    }

    Promise.all([
      ClassroomDB.pullFromSupabase({ force: true }),
      ClassroomDB.syncAttendanceFromCloud(true),
      ClassroomDB.syncQuizzesFromCloud(true),
      ClassroomDB.syncPrivateNotesFromCloud(true),
      ClassroomDB.syncBookDeliveriesFromCloud(true),
    ]).then(() => {
      refreshData();
    });
  };

  const handleLogout = () => {
    clearStudentSelfReportCache();
    ClassroomDB.logout();
    setCurrentUser(null);
    setSelectedCourse(null);
    setShowStudentReportModal(false);
    setCourses([]);
  };

  const handleOpenStudentReportModal = (courseId?: string) => {
    if (!currentUser || currentUser.role !== 'student') return;
    const targetId = courseId || selectedCourse?.id || courses[0]?.id || '';
    setStudentReportCourseId(targetId);
    setShowStudentReportModal(true);
  };

  const handleOpenCourse = (
    course: Course,
    initialTab:
      | 'stream'
      | 'attendance'
      | 'quizzes'
      | 'book_delivery'
      | 'library'
      | 'report_card'
      | 'private_notes'
      | 'people' = 'stream'
  ) => {
    if (!currentUser) return;
    const check = ClassroomDB.getCourseById(course.id, currentUser);
    if (!check.course) {
      setAppBannerError(check.error || 'Access Denied: You are not enrolled in this course.');
      setTimeout(() => setAppBannerError(null), 5000);
      return;
    }

    setSelectedCourseInitialTab(initialTab);
    setSelectedCourse(check.course);
    setPosts(ClassroomDB.getPostsForCourse(check.course.id, currentUser));
    setAssignments(ClassroomDB.getAssignments(check.course.id));
    setQuizzes(ClassroomDB.getQuizzes(check.course.id));
    setProgress(ClassroomDB.getStudentProgress(currentUser.id, check.course.id));

    // Pull latest classroom data across all tabs when entering a classroom
    if (navigator.onLine !== false && !isLowBandwidthRef.current) {
      Promise.all([
        ClassroomDB.pullFromSupabase({ force: true }),
        ClassroomDB.syncAttendanceFromCloud(true),
        ClassroomDB.syncQuizzesFromCloud(true),
        ClassroomDB.syncPrivateNotesFromCloud(true),
        ClassroomDB.syncBookDeliveriesFromCloud(true),
        ClassroomDB.syncLibraryFromCloud(check.course.id, true),
      ]).then(() => {
        refreshData();
      });
    }
  };

  const handleOpenCourseById = (
    courseId: string,
    initialTab:
      | 'stream'
      | 'attendance'
      | 'quizzes'
      | 'book_delivery'
      | 'library'
      | 'report_card'
      | 'private_notes'
      | 'people' = 'stream'
  ) => {
    if (!currentUser) return;
    const target = courses.find((c) => c.id === courseId);
    if (target) {
      handleOpenCourse(target, initialTab);
    }
  };

  const handleResetData = () => {
    setShowResetConfirmModal(true);
  };

  const confirmResetData = () => {
    ClassroomDB.resetAll();
    setSelectedCourse(null);
    setShowResetConfirmModal(false);
    refreshData();
  };

  // If user is not authenticated, display the dedicated Login View immediately
  if (!currentUser) {
    return (
      <>
        <SeasonalCanvasOverlay
          themeId={activeSeasonalTheme.id}
          enabled={seasonalEffectsEnabled}
        />
        <LoginView
          onLoginSuccess={(user) => {
            setCurrentUser(user);
            refreshData();
            SupabaseService.resumeRealtimeConnection();
            Promise.all([
              ClassroomDB.pullFromSupabase({ force: true }),
              ClassroomDB.syncAttendanceFromCloud(true),
              ClassroomDB.syncQuizzesFromCloud(true),
              ClassroomDB.syncPrivateNotesFromCloud(true),
            ]).then(() => {
              refreshData();
            });
          }}
          onOpenArchitecture={() => setShowArchitectureModal(true)}
          onOpenTelegramHotline={() => setShowTelegramHotlineModal(true)}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
        {showArchitectureModal && (
          <Suspense fallback={null}>
            <SecurityArchitectureModal
              isOpen={showArchitectureModal}
              onClose={() => setShowArchitectureModal(false)}
            />
          </Suspense>
        )}
        {showTelegramHotlineModal && (
          <Suspense fallback={null}>
            <TelegramHotlineModal
              isOpen={showTelegramHotlineModal}
              onClose={() => setShowTelegramHotlineModal(false)}
              currentUser={null}
              activeCourse={null}
            />
          </Suspense>
        )}
      </>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-clip neu-canvas text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors duration-300">
      <SeasonalCanvasOverlay
        themeId={activeSeasonalTheme.id}
        enabled={seasonalEffectsEnabled}
      />
      <Suspense fallback={null}>
        {/* Top Bar Contract Navbar */}
        <Navbar
          currentUser={currentUser}
          allUsers={allUsers}
          onSelectUser={handleSelectUser}
          onLogout={handleLogout}
          onOpenArchitecture={() => setShowArchitectureModal(true)}
          onOpenStudentDirectory={() => setShowStudentDirectoryModal(true)}
          onOpenAuditLog={() => setShowAuditLogModal(true)}
          onOpenRules={() => setShowRulesModal(true)}
          onOpenWebsite={() => setShowWebsiteModal(true)}
          onOpenLibrary={() => setShowLibraryModal(true)}
          onOpenGuide={() => setShowGuideModal(true)}
          onOpenDigitalIdCard={() => setShowDigitalIdCardModal(true)}
          onOpenStudyNotebook={() => setShowStudyNotebookModal(true)}
          onOpenTelegramHotline={() => setShowTelegramHotlineModal(true)}
          onResetData={handleResetData}
          onNavigateHome={() => setSelectedCourse(null)}
          notifications={notifications}
          onRefreshNotifications={refreshData}
          onSelectNotificationCourse={handleOpenCourseById}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onUpdateCurrentUser={(updated) => {
            setCurrentUser(updated);
            refreshData();
          }}
          onToggleNavDrawer={() => setShowNavDrawer((prev) => !prev)}
          activeCourseTitle={selectedCourse?.title}
          seasonalThemeId={activeSeasonalTheme.id}
          seasonalIcon={
            activeSeasonalTheme.id !== 'default' ? activeSeasonalTheme.toggleIcon : undefined
          }
          seasonalEffectsEnabled={seasonalEffectsEnabled}
          onToggleSeasonalEffects={
            activeSeasonalTheme.id !== 'default' ? handleToggleSeasonalEffects : undefined
          }
        />
      </Suspense>

      {/* Unified Adaptive App Shell: Desktop Persistent Left Sidebar + Tablet Drawer + Centered max-w-6xl Workspace + Mobile Bottom Nav */}
      <AdaptiveAppShell
        currentUser={currentUser}
        courses={courses}
        selectedCourse={selectedCourse}
        onNavigateHome={() => setSelectedCourse(null)}
        onSelectCourse={(course) => handleOpenCourse(course, 'stream')}
        onOpenStudentReport={
          currentUser.role === 'student' && courses.length > 0
            ? () => handleOpenStudentReportModal(selectedCourse?.id || courses[0]?.id)
            : undefined
        }
        onOpenLibrary={() => setShowLibraryModal(true)}
        onOpenWebsite={() => setShowWebsiteModal(true)}
        onOpenStudyNotebook={() => setShowStudyNotebookModal(true)}
        onOpenDigitalIdCard={() => setShowDigitalIdCardModal(true)}
        onOpenRules={() => setShowRulesModal(true)}
        onOpenGuide={() => setShowGuideModal(true)}
        onOpenTelegramHotline={() => setShowTelegramHotlineModal(true)}
        onOpenCreateCourse={
          currentUser.role === 'admin' || currentUser.role === 'co_admin'
            ? () => setShowCreateCourseModal(true)
            : undefined
        }
        onOpenStudentDirectory={
          currentUser.role === 'admin' || currentUser.role === 'co_admin'
            ? () => setShowStudentDirectoryModal(true)
            : undefined
        }
        onOpenAuditLog={
          currentUser.role === 'admin' ? () => setShowAuditLogModal(true) : undefined
        }
        isDrawerOpen={showNavDrawer}
        onOpenDrawer={() => setShowNavDrawer(true)}
        onCloseDrawer={() => setShowNavDrawer(false)}
        unreadLibraryCount={
          currentUser.role === 'student'
            ? getEligibleUnreadLibraryItems(currentUser).length + (libraryReadsTick >= 0 ? 0 : 0)
            : 0
        }
      >

        {/* Live Private Note / Leave Request Instant Alert Banner for Admin, Co-Admin & Students */}
        {(() => {
          if (currentUser.role === 'admin' || currentUser.role === 'co_admin') {
            const pendingNotes = allVisibleNotes.filter((n) => n.status === 'pending');
            if (pendingNotes.length === 0) return null;
            const latestNote = pendingNotes[0];
            if (
              selectedCourse &&
              selectedCourse.id === latestNote.courseId &&
              selectedCourseInitialTab === 'private_notes'
            ) {
              return null;
            }
            return (
              <div className="mb-5 p-4 rounded-2xl neu-card ring-2 ring-amber-500/45 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in">
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div className="p-2.5 rounded-xl bg-amber-600 text-white shrink-0 shadow-xs">
                    <Lock className="w-4 h-4 animate-pulse" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        📩 ကျောင်းသား သီးသန့်စာ / ခွင့်တိုင်စာ ({pendingNotes.length} စောင် မဖြေရသေးပါ)
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                        {latestNote.courseCode}
                      </span>
                    </div>
                    <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                      <strong>{latestNote.studentName}</strong>: {latestNote.subject} — "{latestNote.content}" ·{' '}
                      <span className="font-mono text-indigo-600 dark:text-indigo-400">
                        {latestNote.createdAt}
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      handleOpenCourseById(latestNote.courseId, 'private_notes');
                    }}
                    className="px-3.5 py-2 rounded-xl neu-btn-indigo text-xs font-bold cursor-pointer"
                  >
                    ချက်ချင်း ကြည့်ရှုဖြေကြားမည် →
                  </button>
                </div>
              </div>
            );
          }

          const unreadReplies = allVisibleNotes.filter(
            (n) => n.status !== 'pending' && !n.isReadByStudent
          );
          if (unreadReplies.length === 0) return null;
          const latestReply = unreadReplies[0];
          return (
            <div className="mb-5 p-4 rounded-2xl neu-card ring-2 ring-emerald-500/45 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="p-2.5 rounded-xl bg-emerald-600 text-white shrink-0 shadow-xs">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                    💬 သင်၏ သီးသန့်စာကို ဆရာ {latestReply.repliedByName || 'Instructor'} မှ ပြန်လည်ဖြေကြားလိုက်ပါပြီ!
                  </div>
                  <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                    [{latestReply.courseCode}] {latestReply.subject}: "{latestReply.replyContent}"
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    ClassroomDB.markPrivateNoteReadByStudent(latestReply.id);
                    refreshData();
                    handleOpenCourseById(latestReply.courseId, 'private_notes');
                  }}
                  className="px-3.5 py-2 rounded-xl neu-btn-indigo text-xs font-bold cursor-pointer"
                >
                  ဆရာ့အဖြေ ဖတ်ရှုမည် →
                </button>
              </div>
            </div>
          );
        })()}

        {/* Student Unread Classroom Post Notification Alert Banner */}
        {currentUser.role === 'student' &&
          notifications.some((n) => !n.isRead && n.type === 'post') && (() => {
            const latestPostNotif = notifications.find((n) => !n.isRead && n.type === 'post');
            if (!latestPostNotif) return null;
            return (
              <div className="mb-5 p-4 rounded-2xl neu-card ring-2 ring-indigo-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in">
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div className="p-2.5 rounded-xl bg-indigo-600 text-white shrink-0 shadow-xs">
                    <Bell className="w-4 h-4 animate-bounce" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {latestPostNotif.title}
                    </div>
                    <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      {latestPostNotif.message} ·{' '}
                      <span className="font-mono text-indigo-600 dark:text-indigo-400">
                        {latestPostNotif.createdAt}
                      </span>
                      {latestPostNotif.expiresAtMs && (
                        <span className="ml-1.5 font-mono text-amber-600 dark:text-amber-400 font-semibold">
                          (⏱ {Math.max(1, Math.ceil((latestPostNotif.expiresAtMs - Date.now()) / 60000))} မိနစ်အတွင်း Auto ပျက်မည်)
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      ClassroomDB.markNotificationRead(latestPostNotif.id);
                      refreshData();
                      if (latestPostNotif.courseId) {
                        handleOpenCourseById(latestPostNotif.courseId);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl neu-btn-indigo text-xs font-bold cursor-pointer"
                  >
                    အတန်းသို့ ဝင်ရောက်ဖတ်ရှုမည် →
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      ClassroomDB.markNotificationRead(latestPostNotif.id);
                      refreshData();
                    }}
                    className="px-2.5 py-2 rounded-xl neu-btn text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    ဖတ်ပြီး
                  </button>
                </div>
              </div>
            );
          })()}

        {/* Persistent Non-Dismissible Student Book Receipt Reminder Banner (Dashboard + >3 Days Once-Per-Session Modal) */}
        {currentUser.role === 'student' && !selectedCourse && (
          <StudentBookDeliveryReminderBanner
            currentUser={currentUser}
            refreshKey={bookDeliveryRefreshTick}
            enableOverdueSessionModal={true}
            onConfirmed={() => refreshData()}
            onOpenBookDeliveryTab={(courseId) => handleOpenCourseById(courseId, 'book_delivery')}
          />
        )}

        {/* Course-Targeted Student Unread Digital Library Update Banner on Dashboard */}
        {currentUser.role === 'student' &&
          !selectedCourse &&
          (() => {
            const unreadLibItems = getEligibleUnreadLibraryItems(currentUser);
            if (unreadLibItems.length === 0) return null;
            return (
              <div className="mb-5 p-3.5 sm:p-4 rounded-2xl neu-card ring-1 ring-amber-400/50 bg-gradient-to-r from-amber-50/85 via-white/90 to-indigo-50/75 dark:from-amber-950/35 dark:via-slate-900/90 dark:to-indigo-950/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in">
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div className="p-2.5 rounded-xl bg-amber-500 text-slate-950 shrink-0 shadow-xs">
                    <BookOpen className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                      📚 စာကြည့်တိုက်တွင် သင့်အတန်းအတွက် eBook / မှတ်စု အသစ် ({unreadLibItems.length}) ခု ရောက်ရှိနေပါသည်
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                      {unreadLibItems
                        .slice(0, 2)
                        .map((i) => i.title)
                        .join(' · ')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLibraryInitialItemId(null);
                    setShowLibraryModal(true);
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold cursor-pointer shrink-0 shadow-xs self-end sm:self-center transition-colors"
                >
                  ကြည့်ရှုရန် →
                </button>
              </div>
            );
          })()}

        {appBannerError && (
          <div className="mb-5 p-4 rounded-2xl neu-inset text-rose-800 dark:text-rose-200 text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>{appBannerError}</span>
            </div>
            <button
              onClick={() => setAppBannerError(null)}
              className="text-xs font-semibold underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
        {selectedCourse ? (
          /* Active Course Workspace (Stream, Attendance, People) */
          <Suspense
            fallback={
              <div className="py-16 text-center text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                သင်ခန်းစာအခန်းကို ဖွင့်နေပါသည်...
              </div>
            }
          >
            <CourseDetail
              course={selectedCourse}
              currentUser={currentUser}
              posts={posts}
              initialTab={selectedCourseInitialTab}
              onBack={() => {
                setSelectedCourse(null);
                setSelectedCourseInitialTab('stream');
              }}
              onRefresh={refreshData}
              onOpenCertificate={(cert) => setActiveCertificate(cert)}
            />
          </Suspense>
        ) : (
          /* Dashboard: Executive Academic Command Hub & Course Catalog */
          <div className="space-y-6 sm:space-y-7 min-w-0">
            {/* Dismissible New Year Top Greeting Strip (Jan 1 - Jan 7 MMT) */}
            {seasonalEffectsEnabled &&
              activeSeasonalTheme.id === 'new_year' &&
              activeSeasonalTheme.greetingStrip &&
              !dismissedNewYearBanner && (
                <div className="seasonal-print-hidden print:hidden rounded-2xl px-4 py-2.5 bg-gradient-to-r from-amber-50/95 via-yellow-50/90 to-amber-50/95 dark:from-amber-950/55 dark:via-yellow-950/40 dark:to-amber-950/55 border border-amber-300/70 dark:border-amber-600/45 flex items-center justify-between gap-3 shadow-2xs">
                  <p className="text-xs sm:text-sm font-extrabold text-amber-900 dark:text-amber-200 leading-snug break-words min-w-0">
                    {activeSeasonalTheme.greetingStrip}
                  </p>
                  <button
                    type="button"
                    onClick={handleDismissNewYearBanner}
                    aria-label="Dismiss New Year greeting"
                    className="p-1.5 rounded-lg text-amber-700/80 dark:text-amber-300/80 hover:bg-amber-200/50 dark:hover:bg-amber-900/50 transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

            {/* Executive Command Masthead & Segmented Academic Toolkit Dock */}
            <div
              className={`premium-masthead rounded-3xl p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden ${
                seasonalEffectsEnabled && activeSeasonalTheme.id === 'winter_snow'
                  ? 'ring-1 ring-sky-300/75 dark:ring-sky-400/35 shadow-[0_14px_34px_-12px_rgba(56,189,248,0.22)]'
                  : seasonalEffectsEnabled &&
                    (activeSeasonalTheme.id === 'thingyan' ||
                      activeSeasonalTheme.id === 'new_year' ||
                      activeSeasonalTheme.id === 'lantern_festival')
                  ? 'ring-1 ring-amber-300/70 dark:ring-amber-400/35 shadow-[0_14px_34px_-12px_rgba(245,158,11,0.18)]'
                  : ''
              }`}
            >
              {/* Top Row: User Identity, Live Online Presence & Primary Role Actions */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 pb-1">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="relative shrink-0">
                    <img
                      src={resolveAvatarUrl(currentUser.avatar)}
                      alt={currentUser.name}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = DEFAULT_AVATAR_SVG;
                      }}
                      className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl object-cover ring-2 ring-indigo-500/30 shadow-sm bg-white dark:bg-slate-800"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-lg bg-indigo-600/12 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold">
                        {currentUser.role === 'admin'
                          ? 'Lead Mentor · Admin'
                          : currentUser.role === 'co_admin'
                          ? 'Course Coordinator · Co-Admin'
                          : 'Authorized Student'}
                      </span>

                      {seasonalEffectsEnabled &&
                        activeSeasonalTheme.id !== 'default' &&
                        activeSeasonalTheme.bannerBadge && (
                          <span
                            className={`seasonal-print-hidden print:hidden inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold border ${
                              activeSeasonalTheme.id === 'winter_snow'
                                ? 'bg-sky-50/95 dark:bg-sky-950/60 text-sky-700 dark:text-sky-200 border-sky-200/90 dark:border-sky-700/60'
                                : 'bg-amber-50/95 dark:bg-amber-950/55 text-amber-800 dark:text-amber-200 border-amber-200/90 dark:border-amber-700/60'
                            }`}
                          >
                            {activeSeasonalTheme.bannerBadge}
                          </span>
                        )}

                      {currentUser.role === 'student' && currentUser.rulesAccepted && (
                        <button
                          type="button"
                          onClick={() => setShowRulesModal(true)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold cursor-pointer hover:underline"
                          title="သင်တန်းစည်းကမ်းချက်များကို သိရှိလိုက်နာပါမည်ဟု အတည်ပြုပြီး"
                        >
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          <span>စည်းကမ်းချက် အတည်ပြုပြီး</span>
                        </button>
                      )}
                    </div>

                    <h1 className="text-base sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight truncate mt-1">
                      {currentUser.name}
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                      @{currentUser.username} · {courses.length} Active {courses.length === 1 ? 'Classroom' : 'Classrooms'}
                    </p>
                  </div>
                </div>

                {/* Primary Role Actions & Sign Out */}
                <div className="flex flex-wrap items-center gap-2 self-stretch lg:self-center shrink-0">
                  {currentUser.role === 'student' && courses.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleOpenStudentReportModal(courses[0]?.id)}
                      className="neu-btn-indigo flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-2.5 text-white text-xs font-extrabold rounded-2xl cursor-pointer shadow-xs"
                      title="ကျွန်ုပ်၏ မှတ်တမ်းနှင့် Library ဖတ်ရှုခွင့် စစ်ဆေးရန်"
                    >
                      <FileBarChart2 className="w-4 h-4 shrink-0" />
                      <span>ကျွန်ုပ်၏ Report Card</span>
                    </button>
                  )}

                  {(currentUser.role === 'admin' || currentUser.role === 'co_admin') && (
                    <>
                      <button
                        onClick={() => setShowCreateCourseModal(true)}
                        className="neu-btn-indigo flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-2.5 text-white text-xs font-extrabold rounded-2xl cursor-pointer shadow-xs"
                      >
                        <Plus className="w-4 h-4 shrink-0" />
                        <span>Create Class</span>
                      </button>

                      <button
                        onClick={() => setShowStudentDirectoryModal(true)}
                        className="neu-btn flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-slate-800 dark:text-slate-100 text-xs font-extrabold rounded-2xl cursor-pointer"
                      >
                        <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span>Manage Users</span>
                      </button>

                      {currentUser.role === 'admin' && (
                        <button
                          onClick={() => setShowAuditLogModal(true)}
                          className="neu-btn flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-amber-800 dark:text-amber-300 text-xs font-extrabold rounded-2xl cursor-pointer border border-amber-500/20"
                          title="Admin နှင့် Co-Admin တို့၏ လုပ်ဆောင်ချက် မှတ်တမ်းအားလုံးကို စစ်ဆေးရန်"
                        >
                          <History className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span>Audit Log</span>
                        </button>
                      )}
                    </>
                  )}

                  <button
                    onClick={handleLogout}
                    className="neu-btn flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-rose-700 dark:text-rose-300 text-xs font-extrabold rounded-2xl cursor-pointer ml-auto lg:ml-0"
                  >
                    <LogOut className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>

              {/* Bottom Row: Segmented Academic Toolkit Dock (5 Core Student & Faculty Utilities) */}
              <div className="premium-tab-dock p-1.5 rounded-2xl grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowGuideModal(true)}
                  className="group flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-white/75 dark:bg-slate-900/60 hover:bg-white dark:hover:bg-slate-800/90 border border-white/80 dark:border-slate-800 transition-all cursor-pointer text-left"
                  title="Classroom အသုံးပြုနည်း (User Guide)"
                >
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shrink-0 shadow-2xs group-hover:scale-105 transition-transform">
                    <HelpCircle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                      အသုံးပြုနည်း Guide
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      Classroom လမ်းညွှန်
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setShowRulesModal(true)}
                  className="group flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-white/75 dark:bg-slate-900/60 hover:bg-white dark:hover:bg-slate-800/90 border border-white/80 dark:border-slate-800 transition-all cursor-pointer text-left"
                >
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 text-white flex items-center justify-center shrink-0 shadow-2xs group-hover:scale-105 transition-transform">
                    <ScrollText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                      စည်းကမ်းချက်များ
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      Academy Rules
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setShowDigitalIdCardModal(true)}
                  className="group flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-white/75 dark:bg-slate-900/60 hover:bg-white dark:hover:bg-slate-800/90 border border-white/80 dark:border-slate-800 transition-all cursor-pointer text-left"
                  title="ဒစ်ဂျစ်တယ် ကျောင်းသား/ဆရာ သက်သေခံကတ်ပြား (Digital Academic ID Card)"
                >
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-700 text-white flex items-center justify-center shrink-0 shadow-2xs group-hover:scale-105 transition-transform">
                    <Award className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                      Digital ID ကတ်
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      ကျောင်းသားကတ်ပြား
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setShowStudyNotebookModal(true)}
                  className="group flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-white/75 dark:bg-slate-900/60 hover:bg-white dark:hover:bg-slate-800/90 border border-white/80 dark:border-slate-800 transition-all cursor-pointer text-left"
                  title="ကိုယ်ပိုင် မှတ်စုစာအုပ်ငယ် (Personal Study Notebook)"
                >
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-2xs group-hover:scale-105 transition-transform">
                    <NotebookPen className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                      မှတ်စုစာအုပ်
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      Study Notebook
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setShowTelegramHotlineModal(true)}
                  className="col-span-2 sm:col-span-1 group flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-white/75 dark:bg-slate-900/60 hover:bg-white dark:hover:bg-slate-800/90 border border-white/80 dark:border-slate-800 transition-all cursor-pointer text-left"
                  title="✈️ Telegram Hotline Channel (Classroom Error သို့မဟုတ် အကောင့်အခက်အခဲရှိပါက ဆက်သွယ်ရန်)"
                >
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shrink-0 shadow-2xs group-hover:scale-105 transition-transform">
                    <Send className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                      Telegram Hotline
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      အကူအညီ ရယူရန်
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {/* Side-by-Side Premium Hub: စွမ်းအား Website & Library စာကြည့်တိုက် */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 items-stretch">
              {/* 1. စွမ်းအားသင်တန်း တရားဝင် ဝက်ဘ်ဆိုဒ် (Official Website) */}
              <div
                onClick={() => setShowWebsiteModal(true)}
                className="neu-card-interactive rounded-3xl p-4 sm:px-5 sm:py-4 flex items-center justify-between gap-3.5 border border-emerald-500/30 hover:border-emerald-500/60 transition-all cursor-pointer group min-w-0"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-700 text-white flex items-center justify-center shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                    <Globe className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 leading-snug truncate">
                        စွမ်းအား Official Website
                      </h3>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                        Web Portal
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      www.swanarhacademy.com · သင်တန်းအချက်အလက်များ
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowWebsiteModal(true);
                  }}
                  className="px-3.5 py-2 rounded-xl neu-btn-emerald font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                >
                  <span>ဖွင့်ရန်</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>

              {/* 2. စွမ်းအား ဒစ်ဂျစ်တယ် စာကြည့်တိုက် (Grand Digital Library) */}
              <div
                onClick={() => setShowLibraryModal(true)}
                className="neu-card-interactive rounded-3xl p-4 sm:px-5 sm:py-4 flex items-center justify-between gap-3.5 border border-indigo-500/30 hover:border-indigo-500/60 transition-all cursor-pointer group min-w-0"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-amber-500 via-orange-500 to-indigo-700 text-white flex items-center justify-center shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 leading-snug truncate">
                        Library စာကြည့်တိုက်
                      </h3>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300">
                        Digital Hub
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      eBooks · စာရှည်မှတ်စု · YouTube & TikTok ဗီဒီယိုများ
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowLibraryModal(true);
                  }}
                  className="px-3.5 py-2 rounded-xl neu-btn-indigo font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                >
                  <span>ဖွင့်ရန်</span>
                  <BookOpen className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>
            </div>

            {/* Subtle Student-Side Academic Notice (Self-Only, Dismissible) */}
            {currentUser.role === 'student' && courses.length > 0 && (
              <StudentAcademicNotice
                currentUser={currentUser}
                courses={courses}
                refreshKey={refreshTick}
                onOpenExam={(cid) => handleOpenCourseById(cid, 'quizzes')}
                onOpenReportCard={(cid) => handleOpenCourseById(cid, 'report_card')}
              />
            )}

            {/* Course Grid Header & Carved Search Bar */}
            <div className="space-y-5 min-w-0">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="neu-inset-sm p-2.5 rounded-2xl text-indigo-600 dark:text-indigo-400 shrink-0">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 truncate">
                        {currentUser.role === 'admin' || currentUser.role === 'co_admin'
                          ? 'All Managed Classes'
                          : 'Authorized Courses'}
                      </h2>
                      <span className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400">
                        ({courses.length})
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {currentUser.role === 'admin' || currentUser.role === 'co_admin'
                        ? 'အတန်းများကို စိတ်ကြိုက် အစီအစဉ် (Order) စီနိုင်ပြီး ပြောင်းလဲမှုအားလုံး စက်အားလုံးတွင် တန်းပြောင်းပါသည်'
                        : 'သင်တက်ရောက်ခွင့်ရရှိထားသော အတန်းများသို့ ဝင်ရောက်၍ သင်ခန်းစာများ လေ့လာနိုင်ပါသည်'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
                  {/* Admin / Co-Admin Custom Classroom Order Button */}
                  {(currentUser.role === 'admin' || currentUser.role === 'co_admin') && courses.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setShowReorderPanel((prev) => !prev)}
                      className={`flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
                        showReorderPanel
                          ? 'neu-btn-indigo text-white'
                          : 'neu-btn text-indigo-700 dark:text-indigo-300'
                      }`}
                    >
                      <ArrowUpDown className="w-4 h-4" />
                      <span>
                        {showReorderPanel
                          ? '✓ အစီအစဉ်စီခြင်း ပြီးပြီ (Done)'
                          : 'အတန်းများ အစီအစဉ်စီရန် (Order Classes)'}
                      </span>
                    </button>
                  )}

                  {/* Carved Neumorphic Course Search Filter */}
                  <div className="relative w-full sm:w-64 md:w-72">
                    <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Search courses or batches..."
                      value={courseSearch}
                      onChange={(e) => setCourseSearch(e.target.value)}
                      className="neu-input w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 rounded-2xl"
                    />
                  </div>
                </div>
              </div>

              {/* Interactive Custom Classroom Order Manager Panel for Admin & Co-Admin */}
              {showReorderPanel && (currentUser.role === 'admin' || currentUser.role === 'co_admin') && courses.length > 1 && (
                <div className="neu-raised rounded-3xl p-4 sm:p-5 border border-indigo-500/20 space-y-3.5 animate-in fade-in duration-200">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70 dark:border-slate-800">
                    <div>
                      <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                        <ArrowUpDown className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span>Custom Classroom Order (အတန်းများ စိတ်ကြိုက် အစီအစဉ်စီရန်)</span>
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Drag ဆွဲ၍ဖြစ်စေ၊ <strong>↑ / ↓</strong> ခလုတ် သို့မဟုတ် အမှတ်စဉ် ရွေးချယ်၍ဖြစ်စေ စိတ်ကြိုက်စီနိုင်ပါသည်။ စီထားသည့်အတိုင်း Admin, Co-Admin နှင့် ကျောင်းသားအားလုံးထံတွင် တန်းပေါ်ပါမည်။
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowReorderPanel(false)}
                      className="self-end sm:self-center px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0 shadow-xs"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>သိမ်းဆည်းပြီး ပိတ်မည်</span>
                    </button>
                  </div>

                  <div className="space-y-2">
                    {courses.map((course, idx) => (
                      <div
                        key={course.id}
                        draggable
                        onDragStart={() => setDraggedCourseId(course.id)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (!draggedCourseId || draggedCourseId === course.id) return;
                          const ids = courses.map((c) => c.id);
                          const fromIdx = ids.indexOf(draggedCourseId);
                          const toIdx = ids.indexOf(course.id);
                          if (fromIdx !== -1 && toIdx !== -1) {
                            ids.splice(fromIdx, 1);
                            ids.splice(toIdx, 0, draggedCourseId);
                            ClassroomDB.reorderCourses(ids);
                            refreshData();
                          }
                          setDraggedCourseId(null);
                        }}
                        onDragEnd={() => setDraggedCourseId(null)}
                        className={`neu-inset-sm rounded-2xl p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-all ${
                          draggedCourseId === course.id ? 'opacity-50 ring-2 ring-indigo-500' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="text-slate-400 cursor-grab active:cursor-grabbing shrink-0 hidden sm:block">
                            <GripVertical className="w-4 h-4" />
                          </div>
                          <span className="w-7 h-7 rounded-xl bg-indigo-600 text-white font-mono text-xs font-extrabold flex items-center justify-center shrink-0 shadow-2xs">
                            #{idx + 1}
                          </span>
                          <img
                            src={course.bannerImage}
                            alt={course.title}
                            referrerPolicy="no-referrer"
                            className="w-12 h-7 rounded-lg object-cover shrink-0 border border-slate-300 dark:border-slate-700 hidden xs:block"
                          />
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                              {course.title}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                              {course.code} · {course.batch} · {course.enrolledStudentIds.length} students
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-1.5 shrink-0">
                          <select
                            value={idx + 1}
                            onChange={(e) => {
                              ClassroomDB.moveCourseOrder(course.id, Number(e.target.value));
                              refreshData();
                            }}
                            className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
                            title="Move to specific position"
                          >
                            {courses.map((_, posIdx) => (
                              <option key={posIdx + 1} value={posIdx + 1}>
                                အမှတ်စဉ် #{posIdx + 1}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => {
                              ClassroomDB.moveCourseOrder(course.id, 'top');
                              refreshData();
                            }}
                            className="px-2 py-1 rounded-lg bg-slate-200/80 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-950 text-[11px] font-bold text-slate-700 dark:text-slate-300 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                            title="ထိပ်ဆုံး (#1) သို့ပို့မည်"
                          >
                            Top #1
                          </button>

                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => {
                              ClassroomDB.moveCourseOrder(course.id, 'up');
                              refreshData();
                            }}
                            className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-slate-700 dark:text-slate-200 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                            title="အပေါ်သို့ ရွှေ့မည် (Move Up)"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={idx === courses.length - 1}
                            onClick={() => {
                              ClassroomDB.moveCourseOrder(course.id, 'down');
                              refreshData();
                            }}
                            className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-slate-700 dark:text-slate-200 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                            title="အောက်သို့ ရွှေ့မည် (Move Down)"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {courses.length === 0 ? (
                <div className="neu-card p-8 sm:p-12 text-center rounded-3xl text-slate-500 dark:text-slate-400">
                  <div className="neu-inset-sm w-14 h-14 rounded-2xl mx-auto flex items-center justify-center mb-3 text-slate-400 dark:text-slate-500">
                    <Lock className="w-6 h-6" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    No Authorized Courses Found
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                    You are not currently enrolled in any active class cohorts. Please contact the Academy Faculty to obtain batch authorization.
                  </p>
                </div>
              ) : (
                <Suspense fallback={null}>
                  <ResponsiveGrid cols={3} className="sm:gap-6">
                    {courses
                      .filter((c) => {
                        if (!courseSearch.trim()) return true;
                        const q = courseSearch.toLowerCase();
                        return (
                          c.title.toLowerCase().includes(q) ||
                          c.code.toLowerCase().includes(q) ||
                          c.batch.toLowerCase().includes(q)
                        );
                      })
                      .map((course) => {
                        const studentProg = ClassroomDB.getStudentProgress(currentUser.id, course.id);
                        const fullIdx = courses.findIndex((c) => c.id === course.id);

                        return (
                          <CourseCard
                            key={course.id}
                            course={course}
                            currentUser={currentUser}
                            progress={studentProg}
                            courseIndex={fullIdx >= 0 ? fullIdx : 0}
                            totalCourses={courses.length}
                            onSelectCourse={handleOpenCourse}
                            onOpenReportCard={
                              currentUser.role === 'student'
                                ? (c) => handleOpenStudentReportModal(c.id)
                                : undefined
                            }
                            onRefresh={refreshData}
                          />
                        );
                      })}
                  </ResponsiveGrid>
                </Suspense>
              )}
            </div>
          </div>
        )}
      </AdaptiveAppShell>

      <Suspense fallback={null}>
        {/* Verified Certificate Modal */}
        {activeCertificate && (
          <CertificateModal
            certificate={activeCertificate}
            isOpen={!!activeCertificate}
            onClose={() => setActiveCertificate(null)}
          />
        )}

        {/* Technical Architecture & Deliverables Modal */}
        {showArchitectureModal && (
          <SecurityArchitectureModal
            isOpen={showArchitectureModal}
            onClose={() => setShowArchitectureModal(false)}
          />
        )}

        {/* Admin Create Course & Batch Modal */}
        {showCreateCourseModal && (
          <CreateCourseModal
            isOpen={showCreateCourseModal}
            onClose={() => setShowCreateCourseModal(false)}
            currentUser={currentUser}
            onCourseCreated={() => refreshData()}
          />
        )}

        {/* Admin Student Directory & Enrolment Manager Modal */}
        {showStudentDirectoryModal && (
          <Suspense
            fallback={
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs text-white text-xs font-bold">
                ⏳ Loading Student Directory...
              </div>
            }
          >
            <AdminStudentDirectoryModal
              isOpen={showStudentDirectoryModal}
              onClose={() => setShowStudentDirectoryModal(false)}
              courses={courses}
              onRefresh={refreshData}
            />
          </Suspense>
        )}

        {/* Supabase Integration & SQL Setup Modal */}
        {showSupabaseModal && (
          <SupabaseModal
            isOpen={showSupabaseModal}
            onClose={() => setShowSupabaseModal(false)}
          />
        )}

        {/* Primary Admin Security Audit Log Modal */}
        {showAuditLogModal && (
          <AdminAuditLogModal
            isOpen={showAuditLogModal}
            onClose={() => setShowAuditLogModal(false)}
            currentUser={currentUser}
            allUsers={allUsers}
            courses={courses}
          />
        )}

        {/* Academy Rules & Regulations Modal (Mandatory on Student First Login, or Viewable Anytime) */}
        {(showRulesModal || (currentUser.role === 'student' && !currentUser.rulesAccepted)) && (
          <AcademyRulesModal
            isOpen={true}
            currentUser={currentUser}
            allUsers={allUsers}
            isMandatory={currentUser.role === 'student' && !currentUser.rulesAccepted}
            onAcceptRules={() => {
              const updated = ClassroomDB.acceptAcademyRules(currentUser.id);
              if (updated) {
                setCurrentUser(updated);
              }
              setShowRulesModal(false);
              refreshData();
            }}
            onClose={() => setShowRulesModal(false)}
            onLogout={handleLogout}
          />
        )}

        {/* Mandatory First-Login Password Change Modal (Students after accepting Rules, and New Admin / Co-Admin accounts immediately on First Login) */}
        {Boolean(currentUser.mustChangePassword) &&
          (currentUser.role !== 'student' || Boolean(currentUser.rulesAccepted)) && (
            <FirstLoginPasswordChangeModal
              currentUser={currentUser}
              onPasswordChanged={(updatedUser) => {
                setCurrentUser(updatedUser);
                refreshData();
              }}
              onLogout={handleLogout}
            />
          )}

        {/* Official Academy Website In-App Viewer Modal (Method 3) */}
        {showWebsiteModal && (
          <OfficialWebsiteModal
            isOpen={showWebsiteModal}
            onClose={() => setShowWebsiteModal(false)}
          />
        )}

        {/* Standalone Academy-Wide Digital Library Modal (Opened alongside Official Website) */}
        <ResponsiveModal
          isOpen={showLibraryModal}
          onClose={() => setShowLibraryModal(false)}
          size="full"
          title="Swanarh Academy — Library စာကြည့်တိုက်"
          subtitle="eBooks · Notes · YouTube · TikTok"
          icon={<BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400" />}
          surfaceClassName="neu-canvas h-[94dvh] sm:h-[92dvh]"
          bodyClassName="p-2.5 sm:p-5 overflow-x-clip"
        >
          <Suspense
            fallback={
              <div className="p-8 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                ⏳ Loading Digital Library...
              </div>
            }
          >
            <LibraryView
              course={selectedCourse || courses[0]}
              currentUser={currentUser}
              onRefresh={refreshData}
              initialItemId={libraryInitialItemId}
              onConsumedInitialItem={() => setLibraryInitialItemId(null)}
            />
          </Suspense>
        </ResponsiveModal>

        {/* Student Self-Only Report Card Modal (Opened from Dashboard Header or Course Card Shortcut) */}
        {currentUser.role === 'student' && (
          <ResponsiveModal
            isOpen={showStudentReportModal}
            onClose={() => setShowStudentReportModal(false)}
            size="2xl"
            title="ကျွန်ုပ်၏ မှတ်တမ်း (My Report Card)"
            subtitle="Attendance · Exams · Library Eligibility · Book Delivery"
            icon={<FileBarChart2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />}
            surfaceClassName="neu-canvas"
            bodyClassName="p-3 sm:p-5 overflow-x-clip"
          >
            <Suspense
              fallback={
                <div className="p-8 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                  ⏳ မှတ်တမ်းအချက်အလက်များ ဖွင့်နေပါသည်...
                </div>
              }
            >
              <StudentReportCardView
                currentUser={currentUser}
                enrolledCourses={courses}
                selectedCourseId={studentReportCourseId || courses[0]?.id || ''}
                onSelectCourseId={(cid) => setStudentReportCourseId(cid)}
                onNavigateToCourseTab={(cid, tab) => {
                  setShowStudentReportModal(false);
                  handleOpenCourseById(cid, tab);
                }}
                isModalView={true}
              />
            </Suspense>
          </ResponsiveModal>
        )}

        {/* Cross-Device Live Push Notification Banner (Phone, Tablet & Computer Browser) */}
        {livePushBanner && (
          <div className="fixed top-3 right-3 left-3 sm:left-auto sm:w-96 z-[80] animate-in fade-in slide-in-from-top-3 duration-200">
            <div className="rounded-2xl bg-slate-900/95 dark:bg-slate-900/98 text-white border border-indigo-500/40 shadow-2xl p-3.5 backdrop-blur-md flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                  livePushBanner.variant === 'attendance_open'
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                    : livePushBanner.variant === 'attendance_close'
                    ? 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                    : 'bg-indigo-500/20 border-indigo-400/40 text-indigo-300'
                }`}
              >
                <Bell className="w-5 h-5" />
              </div>
              <div
                onClick={() => {
                  if (livePushBanner.courseId) {
                    window.dispatchEvent(
                      new CustomEvent('classroom-notification-navigate', {
                        detail: {
                          courseId: livePushBanner.courseId,
                          targetTab: livePushBanner.targetTab || 'stream',
                        },
                      })
                    );
                  } else {
                    setLivePushBanner(null);
                  }
                }}
                className="flex-1 min-w-0 cursor-pointer"
              >
                <div className="flex items-center gap-1.5 mb-0.5">
                  <span className="px-1.5 py-0.5 rounded bg-indigo-500/30 text-indigo-200 font-mono text-[9px] font-bold uppercase tracking-wider">
                    Classroom Alert
                  </span>
                </div>
                <p className="text-xs font-extrabold text-white leading-snug line-clamp-1">
                  {livePushBanner.title}
                </p>
                <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-2 mt-0.5">
                  {livePushBanner.body}
                </p>
                {livePushBanner.courseId && (
                  <span className="inline-flex items-center gap-1 mt-1.5 text-[10px] font-bold text-amber-300 hover:underline">
                    နှိပ်၍ တိုက်ရိုက်ကြည့်ရန် →
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLivePushBanner(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                aria-label="Close Notification Banner"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Persistent Premium Circular Floating Dictionary Button (Positioned safely above Mobile Bottom Nav Bar) */}
        <div className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-7 right-3.5 md:right-7 z-40 group">
          {/* Hover Tooltip Label on Desktop */}
          <div className="pointer-events-none absolute right-full mr-3 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 translate-x-2 group-hover:translate-x-0 transition-all duration-200 hidden sm:flex items-center">
            <div className="neu-raised px-3.5 py-2 rounded-2xl border border-indigo-500/25 shadow-xl whitespace-nowrap flex items-center gap-2">
              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                အင်္ဂလိပ် ⇄ မြန်မာ အဘိဓာန်
              </span>
              <span className="px-1.5 py-0.5 rounded-md bg-indigo-600 text-white font-mono text-[10px] font-bold">
                Dictionary
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleOpenDictionary()}
            aria-label="Open English to Myanmar Dictionary"
            title="English ⇄ Myanmar Dictionary (အင်္ဂလိပ် ⇄ မြန်မာ အဘိဓာန်)"
            className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-gradient-to-br from-indigo-600 via-indigo-700 to-slate-900 dark:from-indigo-500 dark:via-indigo-700 dark:to-slate-900 text-white shadow-[0_10px_28px_-4px_rgba(79,70,229,0.65)] hover:shadow-[0_14px_34px_-2px_rgba(79,70,229,0.85)] ring-4 ring-white/85 dark:ring-slate-800/90 hover:scale-105 active:scale-95 transition-all duration-200 flex flex-col items-center justify-center cursor-pointer"
          >
            {/* Subtle Inner Gloss Ring */}
            <span
              className="pointer-events-none absolute inset-1 rounded-full border border-white/25"
              aria-hidden="true"
            />
            <BookA className="w-6 h-6 sm:w-6.5 sm:h-6.5 text-white drop-shadow-xs" />
            <span className="mt-0.5 text-[8px] sm:text-[9px] font-mono font-extrabold tracking-tight text-amber-300 leading-none">
              EN⇄MM
            </span>
          </button>
        </div>

        {/* English ⇄ Myanmar Dictionary Modal (0 MB Supabase Usage) */}
        {showDictionaryModal && (
          <Suspense
            fallback={
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs text-white text-xs font-bold">
                ⏳ Loading Dictionary...
              </div>
            }
          >
            <DictionaryModal
              isOpen={showDictionaryModal}
              onClose={() => setShowDictionaryModal(false)}
              initialQuery={dictionaryInitialQuery}
            />
          </Suspense>
        )}

        {/* Classroom User Guide Modal (for Both Students & Teachers) */}
        {showGuideModal && (
          <ClassroomGuideModal
            isOpen={showGuideModal}
            onClose={() => setShowGuideModal(false)}
            currentUser={currentUser}
          />
        )}

        {/* Quick Text-Selection Lookup Trigger inside Classroom */}
        <SelectionDictionaryTrigger
          disabled={showDictionaryModal}
          onLookupWord={(word) => handleOpenDictionary(word)}
        />

        {/* Digital Academic ID Card Modal */}
        {showDigitalIdCardModal && (
          <DigitalIdCardModal
            isOpen={showDigitalIdCardModal}
            onClose={() => setShowDigitalIdCardModal(false)}
            user={currentUser}
            courses={courses}
          />
        )}

        {/* Personal Study Notebook Modal */}
        {showStudyNotebookModal && (
          <StudyNotebookModal
            isOpen={showStudyNotebookModal}
            onClose={() => setShowStudyNotebookModal(false)}
            currentUser={currentUser}
            courses={courses}
            activeCourseId={selectedCourse?.id}
          />
        )}

        {/* Telegram Hotline Channel & Classroom Error Support Modal */}
        {showTelegramHotlineModal && (
          <TelegramHotlineModal
            isOpen={showTelegramHotlineModal}
            onClose={() => setShowTelegramHotlineModal(false)}
            currentUser={currentUser}
            activeCourse={selectedCourse}
          />
        )}

        {/* Primary Admin Local Cache Reset Confirmation Modal */}
        {currentUser.role === 'admin' && (
          <ResponsiveModal
            isOpen={showResetConfirmModal}
            onClose={() => setShowResetConfirmModal(false)}
            size="sm"
            zTier="elevated"
            title="Reset Local Demo Data?"
            subtitle="Primary Admin Action Only"
            icon={
              <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-600 dark:text-rose-400">
                <AlertTriangle className="w-4 h-4" />
              </div>
            }
            footer={
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowResetConfirmModal(false)}
                  className="neu-btn px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmResetData}
                  className="px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-sm cursor-pointer"
                >
                  Confirm Reset
                </button>
              </div>
            }
          >
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              ဤလုပ်ဆောင်ချက်သည် ယခု Browser ပေါ်ရှိ Local Cache Data များကို မူလ Default အနေအထားသို့ ပြန်လည်သတ်မှတ်ပြီး Supabase Cloud မှ Data အသစ်များကို ပြန်လည်ဆွဲယူပေးမည် ဖြစ်ပါသည်။
            </p>
          </ResponsiveModal>
        )}
      </Suspense>

      {/* Quiet Footer (Extra mobile bottom padding clears fixed mobile nav bar) */}
      <footer className="mt-auto pt-4 pb-20 md:py-6 text-center text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-6xl mx-auto px-4 flex items-center justify-center">
          <span>Dr. Si Thu Aung · Swanarh Academy · Classroom OS Learning Platform</span>
        </div>
      </footer>
    </div>
  );
}
