import { Course, NotificationItem, User } from '../types/classroom';
import { ClassroomDB } from '../services/storage';
import { SupabaseService } from '../services/supabase';
import {
  StudentWatchlistEntry,
  buildCourseWatchlistEntries,
} from './studentWatchlist';

export const ATTENDANCE_REMINDER_TITLE_PREFIX = 'သင်တန်းတက်ရောက်မှု အသိပေးချက် — ';
export const EXAM_REMINDER_TITLE_PREFIX = 'စာမေးပွဲ ဖြေဆိုရန် အသိပေးချက် — ';

const ADMIN_THROTTLE_STORAGE_KEY = 'swanarh_silent_reminder_admin_last_run_v1';
const STUDENT_THROTTLE_STORAGE_PREFIX = 'swanarh_silent_reminder_student_last_run_v1_';
const ADMIN_THROTTLE_MS = 6 * 60 * 60 * 1000; // At most once every 6 hours per browser
const STUDENT_THROTTLE_MS = 2 * 60 * 60 * 1000; // Avoid redundant student checks within 2 hours
const COOLDOWN_72H_MS = 72 * 60 * 60 * 1000; // Strict 72-hour (3-day) DB-verified cooldown

let activeSyncInFlight = false;
const courseAttendanceDebounceTimers = new Map<string, number>();

export function isAcademicReminderNotification(notif: Pick<NotificationItem, 'id' | 'title'>): boolean {
  if (!notif) return false;
  if (typeof notif.id === 'string' && notif.id.startsWith('acad-rem-')) return true;
  if (typeof notif.title === 'string') {
    return (
      notif.title.startsWith(ATTENDANCE_REMINDER_TITLE_PREFIX) ||
      notif.title.startsWith(EXAM_REMINDER_TITLE_PREFIX)
    );
  }
  return false;
}

export function resolveAcademicReminderTargetTab(
  notif: Pick<NotificationItem, 'id' | 'title' | 'type' | 'targetTab'>
): 'quizzes' | 'report_card' | null {
  if (!isAcademicReminderNotification(notif)) return null;
  if (notif.targetTab === 'quizzes' || notif.targetTab === 'report_card') {
    return notif.targetTab;
  }
  if (notif.type === 'quiz' || notif.title.startsWith(EXAM_REMINDER_TITLE_PREFIX)) {
    return 'quizzes';
  }
  return 'report_card';
}

function formatNaturalTimestamp(ms: number): string {
  try {
    return new Date(ms).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Just now';
  }
}

function buildHumanBurmeseReminder(
  entry: StudentWatchlistEntry,
  nowMs: number
): NotificationItem | null {
  const hasLowAtt = entry.reasons.includes('low_attendance');
  const hasMissedExam = entry.reasons.includes('missed_latest_exam') && Boolean(entry.missedExam);

  if (!hasLowAtt && !hasMissedExam) {
    return null;
  }

  const courseCode = entry.course.code || entry.course.title;
  const attSentence = `လက်ရှိ တက်ရောက်မှု ${entry.attendanceRate}% ရှိနေပါသည်။ သင်ခန်းစာများ မလွတ်စေရန်နှင့် 80% ပြည့်မီစေရန် ပုံမှန်ဆက်လက်တက်ရောက်ပေးပါ။`;
  const examSentence = entry.missedExam
    ? `${entry.missedExam.title} စာမေးပွဲ ဖြေဆိုရန် ကျန်ရှိနေပါသည်။ အဆင်ပြေသည့်အချိန်တွင် ဝင်ရောက်ဖြေဆိုပေးပါ။`
    : '';

  let title: string;
  let message: string;
  let type: NotificationItem['type'];
  let targetTab: NotificationItem['targetTab'];

  if (hasLowAtt && hasMissedExam && entry.missedExam) {
    title = `${ATTENDANCE_REMINDER_TITLE_PREFIX}${courseCode}`;
    message = `${attSentence} ထို့အပြင် ${entry.missedExam.title} စာမေးပွဲ ဖြေဆိုရန် ကျန်ရှိနေပါသဖြင့် အဆင်ပြေသည့်အချိန်တွင် ဝင်ရောက်ဖြေဆိုပေးပါ။`;
    type = 'grade';
    targetTab = 'report_card';
  } else if (hasMissedExam && entry.missedExam) {
    title = `${EXAM_REMINDER_TITLE_PREFIX}${courseCode}`;
    message = examSentence;
    type = 'quiz';
    targetTab = 'quizzes';
  } else {
    title = `${ATTENDANCE_REMINDER_TITLE_PREFIX}${courseCode}`;
    message = attSentence;
    type = 'grade';
    targetTab = 'report_card';
  }

  // Deterministic 72h bucket suffix further guards against duplicate writes from concurrent tabs
  const bucket72h = Math.floor(nowMs / COOLDOWN_72H_MS);
  const safeCourse = entry.course.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28);
  const safeStudent = entry.student.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28);

  return {
    id: `acad-rem-${safeCourse}-${safeStudent}-${bucket72h}`,
    userId: entry.student.id,
    courseId: entry.course.id,
    courseCode: entry.course.code,
    courseTitle: entry.course.title,
    authorName: 'SwanArh Academy',
    authorRole: 'admin',
    title,
    message,
    type,
    targetTab,
    isRead: false,
    createdAt: formatNaturalTimestamp(nowMs),
    createdAtMs: nowMs,
    expiresAtMs: nowMs + COOLDOWN_72H_MS,
  };
}

function readThrottleTs(key: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeThrottleTs(key: string, ts: number): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, String(ts));
  } catch {
    // ignore
  }
}

/**
 * Core silent batched dispatcher:
 * 1. Evaluates candidates from already-loaded local data
 * 2. Performs ONE batched read on `public.notifications` (72h window)
 * 3. Performs ONE batched upsert into `public.notifications` for non-cooldown (user_id, course_id) pairs
 * Never shows any UI feedback; fails quietly to `console.debug` if offline.
 */
async function dispatchCandidatesSilently(params: {
  courses: Course[];
  allUsers: User[];
  onlyStudentId?: string;
}): Promise<NotificationItem[]> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return [];
  }
  if (params.courses.length === 0 || activeSyncInFlight) {
    return [];
  }

  activeSyncInFlight = true;
  try {
    const nowMs = Date.now();
    const entries = buildCourseWatchlistEntries({
      courses: params.courses,
      allUsers: params.allUsers,
      onlyStudentId: params.onlyStudentId,
      nowMs,
    });

    const candidateNotifs = entries
      .map((entry) => buildHumanBurmeseReminder(entry, nowMs))
      .filter((item): item is NotificationItem => item !== null);

    if (candidateNotifs.length === 0) {
      return [];
    }

    const sinceIso = new Date(nowMs - COOLDOWN_72H_MS).toISOString();
    const userIds = Array.from(new Set(candidateNotifs.map((n) => n.userId)));
    const courseIds = Array.from(new Set(candidateNotifs.map((n) => n.courseId)));

    // Single batched DB read to enforce strict 72-hour anti-spam cooldown
    const recentRows = await SupabaseService.getRecentAcademicReminders({
      sinceIso,
      userIds,
      courseIds,
    });

    // If database read failed (offline / unavailable), abort silently rather than risking duplicate spam
    if (recentRows === null) {
      return [];
    }

    const cooledDownKeys = new Set<string>();
    for (const row of recentRows) {
      if (row.user_id && row.course_id) {
        cooledDownKeys.add(`${row.user_id}::${row.course_id}`);
      }
    }

    // Also deduplicate within the current batch: max 1 reminder per (user_id, course_id)
    const batchSeen = new Set<string>();
    const toInsert: NotificationItem[] = [];
    for (const notif of candidateNotifs) {
      const pairKey = `${notif.userId}::${notif.courseId}`;
      if (cooledDownKeys.has(pairKey) || batchSeen.has(pairKey)) continue;
      batchSeen.add(pairKey);
      toInsert.push(notif);
    }

    if (toInsert.length === 0) {
      return [];
    }

    const ok = await SupabaseService.insertAcademicReminderNotifications(toInsert);
    if (!ok) {
      return [];
    }
    return toInsert;
  } catch (err) {
    console.debug('[SilentReminder] Background sync skipped:', err);
    return [];
  } finally {
    activeSyncInFlight = false;
  }
}

/**
 * Trigger 1: Admin / Co-Admin Dashboard load — throttled to at most once every 6 hours per browser.
 * Produces zero UI output.
 */
export async function runSilentReminderSyncForAdminDashboard(
  currentUser: User,
  courses: Course[],
  allUsers: User[]
): Promise<void> {
  if (currentUser.role !== 'admin' && currentUser.role !== 'co_admin') return;
  if (courses.length === 0) return;

  const nowMs = Date.now();
  const lastRun = readThrottleTs(ADMIN_THROTTLE_STORAGE_KEY);
  if (nowMs - lastRun < ADMIN_THROTTLE_MS) {
    return;
  }

  writeThrottleTs(ADMIN_THROTTLE_STORAGE_KEY, nowMs);
  await dispatchCandidatesSilently({ courses, allUsers });
}

/**
 * Trigger 2: Admin / Co-Admin saves/updates an Attendance session — scoped strictly to that course.
 * Debounced slightly so rapid per-student attendance toggles coalesce into a single silent batch.
 * Produces zero UI output.
 */
export function scheduleSilentReminderSyncForCourseAttendance(
  currentUser: User,
  courseId: string
): void {
  if (currentUser.role !== 'admin' && currentUser.role !== 'co_admin') return;
  if (!courseId || typeof window === 'undefined') return;

  const existingTimer = courseAttendanceDebounceTimers.get(courseId);
  if (existingTimer) {
    window.clearTimeout(existingTimer);
  }

  const timerId = window.setTimeout(() => {
    courseAttendanceDebounceTimers.delete(courseId);
    const course = ClassroomDB.getCourses(currentUser).find((c) => c.id === courseId);
    if (!course) return;
    const allUsers = ClassroomDB.getAllUsers();
    void dispatchCandidatesSilently({
      courses: [course],
      allUsers,
    });
  }, 6000);

  courseAttendanceDebounceTimers.set(courseId, timerId);
}

/**
 * Trigger 3: Student logs in / loads their Dashboard — checks ONLY `currentUser.id`
 * across their own enrolled courses. Returns true if a new reminder was inserted so
 * the bell counter updates quietly.
 */
export async function runSilentReminderSyncForStudentSelf(
  currentUser: User,
  courses: Course[]
): Promise<boolean> {
  if (currentUser.role !== 'student') return false;
  const enrolledCourses = courses.filter(
    (c) => Array.isArray(c.enrolledStudentIds) && c.enrolledStudentIds.includes(currentUser.id)
  );
  if (enrolledCourses.length === 0) return false;

  const nowMs = Date.now();
  const throttleKey = `${STUDENT_THROTTLE_STORAGE_PREFIX}${currentUser.id}`;
  const lastRun = readThrottleTs(throttleKey);
  if (nowMs - lastRun < STUDENT_THROTTLE_MS) {
    return false;
  }

  writeThrottleTs(throttleKey, nowMs);
  const inserted = await dispatchCandidatesSilently({
    courses: enrolledCourses,
    allUsers: [currentUser],
    onlyStudentId: currentUser.id,
  });

  if (inserted.length > 0) {
    ClassroomDB.appendLocalNotifications(inserted);
    return true;
  }
  return false;
}
