import {
  AttendanceSession,
  AssignmentSubmission,
  Course,
  Quiz,
  QuizSubmission,
  User,
} from '../types/classroom';
import { ClassroomDB } from '../services/storage';

export type WatchlistReason = 'low_attendance' | 'missed_latest_exam' | 'inactive_7d';

export interface WatchlistMissedExam {
  id: string;
  title: string;
  publishedAtMs: number;
}

export interface StudentWatchlistEntry {
  key: string;
  student: User;
  course: Course;
  reasons: WatchlistReason[];
  attendanceRate: number;
  attendedCount: number;
  totalSessions: number;
  hasAttendanceRule: boolean;
  missedExam?: WatchlistMissedExam;
  inactiveDays?: number;
  lastActivityMs?: number;
  /** True when the student has zero recorded login/activity timestamps across sessions, quizzes, assignments, and attendance */
  hasNeverLoggedIn: boolean;
  /** 'high' when 2+ items need attention, 'moderate' when 1 item needs attention */
  severity: 'high' | 'moderate';
}

export interface WatchlistStudentBadgeInfo {
  severity: 'high' | 'moderate';
  tooltip: string;
  entryCount: number;
}

export interface WatchlistActivitySnapshot {
  sessionLatestByUser: Record<string, number>;
  profileCreatedByUser: Record<string, number>;
}

export interface StudentAcademicNoticeCourseItem {
  course: Course;
  lowAttendance: boolean;
  attendanceRate: number;
  attendedCount: number;
  totalSessions: number;
  missedExam?: WatchlistMissedExam;
}

const MMT_OFFSET_MS = 6.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const EXAM_GRACE_MS = 48 * HOUR_MS;
const INACTIVE_THRESHOLD_DAYS = 7;
const NEW_ACCOUNT_GRACE_DAYS = 3;
const ATTENDANCE_MIN_SESSIONS = 2;
const ATTENDANCE_MIN_PCT = 80;

const MYANMAR_DIGITS = ['၀', '၁', '၂', '၃', '၄', '၅', '၆', '၇', '၈', '၉'];

export function toMyanmarNumerals(num: number): string {
  return String(Math.max(0, Math.round(num)))
    .split('')
    .map((ch) => {
      const code = ch.charCodeAt(0) - 48;
      return code >= 0 && code <= 9 ? MYANMAR_DIGITS[code] : ch;
    })
    .join('');
}

/**
 * Returns a Date-compatible MMT wall-clock timestamp helper and current epoch ms.
 */
export function getMmtNowParts(nowMs: number = Date.now()): {
  nowMs: number;
  mmtDateIso: string;
  mmtDayStartUtcMs: number;
} {
  const mmtDate = new Date(nowMs + MMT_OFFSET_MS);
  const year = mmtDate.getUTCFullYear();
  const month = String(mmtDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(mmtDate.getUTCDate()).padStart(2, '0');
  const mmtMidnightUtcMs = Date.UTC(year, mmtDate.getUTCMonth(), mmtDate.getUTCDate()) - MMT_OFFSET_MS;
  return {
    nowMs,
    mmtDateIso: `${year}-${month}-${day}`,
    mmtDayStartUtcMs: mmtMidnightUtcMs,
  };
}

function parseTimestampMs(raw?: string | number | null): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1_000_000_000_000) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const trimmed = raw.trim();
    // YYYY-MM-DD date string -> interpret as MMT midnight
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [y, m, d] = trimmed.split('-').map(Number);
      if (y && m && d) {
        return Date.UTC(y, m - 1, d) - MMT_OFFSET_MS;
      }
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return undefined;
}

function extractEpochFromId(id?: string): number | undefined {
  if (!id) return undefined;
  const match = id.match(/(1[5-9]\d{11})/);
  if (!match) return undefined;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 1_500_000_000_000 ? parsed : undefined;
}

function resolveQuizPublishedMs(quiz: Quiz): number | undefined {
  return (
    parseTimestampMs(quiz.createdAtMs) ??
    parseTimestampMs(quiz.scheduledOpenAt) ??
    parseTimestampMs(quiz.createdAt) ??
    extractEpochFromId(quiz.id)
  );
}

function resolveAccountCreatedMs(
  student: User,
  activitySnapshot?: WatchlistActivitySnapshot
): number | undefined {
  return (
    activitySnapshot?.profileCreatedByUser?.[student.id] ??
    parseTimestampMs(student.createdAt) ??
    extractEpochFromId(student.id)
  );
}

function buildLatestActivityMap(params: {
  allAttendanceSessions: AttendanceSession[];
  allQuizSubmissions: QuizSubmission[];
  allAssignmentSubmissions: AssignmentSubmission[];
  users: User[];
  activitySnapshot?: WatchlistActivitySnapshot;
}): Record<string, number> {
  const latestByUser: Record<string, number> = {};

  const recordTs = (uid: string | undefined, ms: number | undefined) => {
    if (!uid || !ms || !Number.isFinite(ms) || ms <= 0) return;
    if (!latestByUser[uid] || ms > latestByUser[uid]) {
      latestByUser[uid] = ms;
    }
  };

  // 1. user_sessions.created_at (from batched snapshot) + local user sessionUpdatedAtMs
  if (params.activitySnapshot?.sessionLatestByUser) {
    Object.entries(params.activitySnapshot.sessionLatestByUser).forEach(([uid, ms]) => {
      recordTs(uid, ms);
    });
  }
  params.users.forEach((u) => {
    recordTs(u.id, parseTimestampMs(u.sessionUpdatedAtMs));
    recordTs(u.id, parseTimestampMs(u.rulesAcceptedAt));
    recordTs(u.id, parseTimestampMs(u.passwordChangedAt));
  });

  // 2. quiz_submissions.submitted_at
  params.allQuizSubmissions.forEach((sub) => {
    const ms =
      parseTimestampMs(sub.submittedAtMs) ??
      parseTimestampMs(sub.submittedAt) ??
      extractEpochFromId(sub.id);
    recordTs(sub.studentId, ms);
  });

  // 3. assignment_submissions
  params.allAssignmentSubmissions.forEach((sub) => {
    const ms = parseTimestampMs(sub.submittedAt) ?? extractEpochFromId(sub.id);
    recordTs(sub.studentId, ms);
  });

  // 4. attendance_sessions check-ins (only actual check-ins: present / late)
  params.allAttendanceSessions.forEach((sess) => {
    const sessFallbackMs =
      parseTimestampMs(sess.date) ??
      parseTimestampMs(sess.statusUpdatedAtMs) ??
      extractEpochFromId(sess.id);
    const records = sess.records || {};
    Object.values(records).forEach((rec) => {
      if (!rec || !rec.studentId) return;
      if (rec.status === 'present' || rec.status === 'late') {
        const checkInMs =
          parseTimestampMs(rec.checkedInAtMs) ??
          parseTimestampMs(rec.checkedInAt) ??
          sessFallbackMs;
        recordTs(rec.studentId, checkInMs);
      }
    });
  });

  return latestByUser;
}

/**
 * Evaluates enrolled students across the given active courses using Myanmar Standard Time (MMT).
 * Reuses already-loaded ClassroomDB state (zero per-student N+1 queries).
 */
export function buildCourseWatchlistEntries(params: {
  courses: Course[];
  allUsers: User[];
  activitySnapshot?: WatchlistActivitySnapshot;
  onlyStudentId?: string;
  nowMs?: number;
}): StudentWatchlistEntry[] {
  const { nowMs } = getMmtNowParts(params.nowMs ?? Date.now());
  const allAttendanceSessions = ClassroomDB.getAttendanceSessions();
  const allQuizSubmissions = ClassroomDB.getAllQuizSubmissions();
  const allAssignmentSubmissions = ClassroomDB.getAllAssignmentSubmissions();

  // Index attendance sessions by course
  const sessionsByCourse = new Map<string, AttendanceSession[]>();
  allAttendanceSessions.forEach((s) => {
    const list = sessionsByCourse.get(s.courseId) || [];
    list.push(s);
    sessionsByCourse.set(s.courseId, list);
  });

  // Index quiz submissions by quizId -> Set of studentIds
  const submittedStudentsByQuiz = new Map<string, Set<string>>();
  allQuizSubmissions.forEach((sub) => {
    if (!sub.quizId || !sub.studentId) return;
    const set = submittedStudentsByQuiz.get(sub.quizId) || new Set<string>();
    set.add(sub.studentId);
    submittedStudentsByQuiz.set(sub.quizId, set);
  });

  const userMap = new Map<string, User>();
  params.allUsers.forEach((u) => userMap.set(u.id, u));

  const latestActivityByUser = buildLatestActivityMap({
    allAttendanceSessions,
    allQuizSubmissions,
    allAssignmentSubmissions,
    users: params.allUsers,
    activitySnapshot: params.activitySnapshot,
  });

  const entries: StudentWatchlistEntry[] = [];

  for (const course of params.courses) {
    const courseSessions = sessionsByCourse.get(course.id) || [];
    const courseTotalSessions = courseSessions.length;
    const hasEnoughSessions = courseTotalSessions >= ATTENDANCE_MIN_SESSIONS;

    // Latest published exam (exclude data_form)
    const courseQuizzes = ClassroomDB.getQuizzes(course.id).filter(
      (q) => q && q.itemType !== 'data_form'
    );
    let latestEligibleExam: WatchlistMissedExam | undefined;
    if (courseQuizzes.length > 0) {
      const sortedQuizzes = [...courseQuizzes]
        .map((q) => ({ quiz: q, publishedAtMs: resolveQuizPublishedMs(q) }))
        .filter(
          (item): item is { quiz: Quiz; publishedAtMs: number } =>
            typeof item.publishedAtMs === 'number' &&
            item.publishedAtMs > 0 &&
            item.publishedAtMs <= nowMs
        )
        .sort((a, b) => b.publishedAtMs - a.publishedAtMs);

      const latest = sortedQuizzes[0];
      if (latest && nowMs - latest.publishedAtMs >= EXAM_GRACE_MS) {
        latestEligibleExam = {
          id: latest.quiz.id,
          title: latest.quiz.title,
          publishedAtMs: latest.publishedAtMs,
        };
      }
    }

    const latestExamSubmitters = latestEligibleExam
      ? submittedStudentsByQuiz.get(latestEligibleExam.id) || new Set<string>()
      : new Set<string>();

    // Enrolled students for this course (strictly role === 'student')
    const enrolledStudents: User[] = [];
    const seenStudentIds = new Set<string>();
    const rawEnrolledIds = Array.isArray(course.enrolledStudentIds)
      ? course.enrolledStudentIds
      : [];

    for (const sid of rawEnrolledIds) {
      if (params.onlyStudentId && sid !== params.onlyStudentId) continue;
      if (seenStudentIds.has(sid)) continue;
      const studentObj = userMap.get(sid);
      if (!studentObj || studentObj.role !== 'student') continue;
      seenStudentIds.add(sid);
      enrolledStudents.push(studentObj);
    }

    for (const student of enrolledStudents) {
      const reasons: WatchlistReason[] = [];

      // 1. Low Attendance (< 80% ONLY when course has >= 2 recorded sessions)
      const attStats = ClassroomDB.getStudentAttendanceStats(course.id, student.id);
      const attendedCount = attStats.presentCount + attStats.lateCount + attStats.excusedCount;
      const attendanceRate = attStats.percentage;
      const hasAttendanceRule = hasEnoughSessions && attStats.totalSessions >= ATTENDANCE_MIN_SESSIONS;

      if (hasAttendanceRule && attendanceRate < ATTENDANCE_MIN_PCT) {
        reasons.push('low_attendance');
      }

      // 2. Missed Latest Exam (published >= 48h ago and student has no submission)
      let missedExam: WatchlistMissedExam | undefined;
      if (latestEligibleExam && !latestExamSubmitters.has(student.id)) {
        reasons.push('missed_latest_exam');
        missedExam = latestEligibleExam;
      }

      // 3. Inactive >= 7 Days (ONLY for accounts created >= 3 days ago)
      const accountCreatedMs = resolveAccountCreatedMs(student, params.activitySnapshot);
      const isAccountOldEnough =
        typeof accountCreatedMs === 'number'
          ? nowMs - accountCreatedMs >= NEW_ACCOUNT_GRACE_DAYS * DAY_MS
          : true;

      let inactiveDays: number | undefined;
      const lastActivityMs = latestActivityByUser[student.id];

      if (isAccountOldEnough) {
        if (typeof lastActivityMs === 'number' && lastActivityMs > 0) {
          const elapsedDays = Math.floor((nowMs - lastActivityMs) / DAY_MS);
          if (elapsedDays >= INACTIVE_THRESHOLD_DAYS) {
            reasons.push('inactive_7d');
            inactiveDays = elapsedDays;
          }
        } else if (
          typeof accountCreatedMs === 'number' &&
          nowMs - accountCreatedMs >= INACTIVE_THRESHOLD_DAYS * DAY_MS
        ) {
          const elapsedSinceCreation = Math.floor((nowMs - accountCreatedMs) / DAY_MS);
          reasons.push('inactive_7d');
          inactiveDays = elapsedSinceCreation;
        }
      }

      if (reasons.length === 0) continue;

      const hasNeverLoggedIn = !(typeof lastActivityMs === 'number' && lastActivityMs > 0);

      entries.push({
        key: `${course.id}::${student.id}`,
        student,
        course,
        reasons,
        attendanceRate,
        attendedCount,
        totalSessions: attStats.totalSessions,
        hasAttendanceRule,
        missedExam,
        inactiveDays,
        lastActivityMs,
        hasNeverLoggedIn,
        severity: reasons.length >= 2 ? 'high' : 'moderate',
      });
    }
  }

  // Sort calmly: 2+ attention items first, then lowest attendance, then student name
  return entries.sort((a, b) => {
    if (b.reasons.length !== a.reasons.length) {
      return b.reasons.length - a.reasons.length;
    }
    if (a.attendanceRate !== b.attendanceRate) {
      return a.attendanceRate - b.attendanceRate;
    }
    return a.student.name.localeCompare(b.student.name);
  });
}

// ============================================================================
// 5-Minute Client-Side TTL Cache (Zero Redundant Computation / Zero Polling)
// ============================================================================
const WATCHLIST_CACHE_TTL_MS = 5 * 60 * 1000;

interface WatchlistCacheRecord {
  signature: string;
  computedAtMs: number;
  entries: StudentWatchlistEntry[];
}

let watchlistCache: WatchlistCacheRecord | null = null;

function buildWatchlistCacheSignature(params: {
  courses: Course[];
  allUsers: User[];
  activitySnapshot?: WatchlistActivitySnapshot;
  onlyStudentId?: string;
}): string {
  const courseSig = params.courses
    .map((c) => `${c.id}:${Array.isArray(c.enrolledStudentIds) ? c.enrolledStudentIds.length : 0}`)
    .join('|');
  const snapSessions = params.activitySnapshot
    ? Object.keys(params.activitySnapshot.sessionLatestByUser || {}).length
    : -1;
  const snapProfiles = params.activitySnapshot
    ? Object.keys(params.activitySnapshot.profileCreatedByUser || {}).length
    : -1;
  return `${params.onlyStudentId || '*'}#${params.allUsers.length}#${snapSessions}:${snapProfiles}#${courseSig}`;
}

export function invalidateWatchlistCache(): void {
  watchlistCache = null;
}

export function getCachedCourseWatchlistEntries(params: {
  courses: Course[];
  allUsers: User[];
  activitySnapshot?: WatchlistActivitySnapshot;
  onlyStudentId?: string;
  forceRefresh?: boolean;
}): StudentWatchlistEntry[] {
  const now = Date.now();
  const signature = buildWatchlistCacheSignature(params);

  if (
    !params.forceRefresh &&
    watchlistCache &&
    watchlistCache.signature === signature &&
    now - watchlistCache.computedAtMs < WATCHLIST_CACHE_TTL_MS
  ) {
    return watchlistCache.entries;
  }

  const entries = buildCourseWatchlistEntries({
    courses: params.courses,
    allUsers: params.allUsers,
    activitySnapshot: params.activitySnapshot,
    onlyStudentId: params.onlyStudentId,
    nowMs: now,
  });

  watchlistCache = {
    signature,
    computedAtMs: now,
    entries,
  };

  return entries;
}

/**
 * Aggregates watchlist status per student ID for subtle row indicators in Manage Users -> All Users.
 */
export function buildWatchlistStatusMap(
  entries: StudentWatchlistEntry[]
): Map<string, WatchlistStudentBadgeInfo> {
  const grouped = new Map<string, StudentWatchlistEntry[]>();
  for (const entry of entries) {
    const list = grouped.get(entry.student.id) || [];
    list.push(entry);
    grouped.set(entry.student.id, list);
  }

  const result = new Map<string, WatchlistStudentBadgeInfo>();
  grouped.forEach((studentEntries, studentId) => {
    const hasHigh = studentEntries.some((e) => e.severity === 'high');
    const summaryParts: string[] = [];
    for (const e of studentEntries) {
      const reasonTexts: string[] = [];
      if (e.reasons.includes('low_attendance')) {
        reasonTexts.push(`တက်ရောက်မှု ${e.attendanceRate}%`);
      }
      if (e.reasons.includes('missed_latest_exam') && e.missedExam) {
        reasonTexts.push(`စာမေးပွဲကျန် (${e.missedExam.title})`);
      }
      if (e.reasons.includes('inactive_7d')) {
        reasonTexts.push(
          e.hasNeverLoggedIn
            ? 'Login မဝင်ရသေး'
            : `${toMyanmarNumerals(e.inactiveDays || 7)} ရက် မဝင်ရောက်သေး`
        );
      }
      summaryParts.push(`${e.course.code}: ${reasonTexts.join(' · ')}`);
    }

    result.set(studentId, {
      severity: hasHigh ? 'high' : 'moderate',
      tooltip: `စောင့်ကြည့်ရန် — ${summaryParts.join(' | ')}`,
      entryCount: studentEntries.length,
    });
  });

  return result;
}

/**
 * Self-only student academic notice evaluator (strictly evaluates ONLY `student.id`).
 * Flags courses where Roll Call < 80% (course >= 2 sessions) OR latest exam (>= 48h old) is unattempted.
 */
export function evaluateStudentOwnAcademicNotice(
  student: User,
  courses: Course[],
  nowMs: number = Date.now()
): StudentAcademicNoticeCourseItem[] {
  if (student.role !== 'student') return [];
  const enrolledCourses = courses.filter(
    (c) => Array.isArray(c.enrolledStudentIds) && c.enrolledStudentIds.includes(student.id)
  );
  if (enrolledCourses.length === 0) return [];

  const entries = buildCourseWatchlistEntries({
    courses: enrolledCourses,
    allUsers: [student],
    onlyStudentId: student.id,
    nowMs,
  });

  const noticeItems: StudentAcademicNoticeCourseItem[] = [];
  for (const entry of entries) {
    const lowAttendance = entry.reasons.includes('low_attendance');
    const hasMissedExam = entry.reasons.includes('missed_latest_exam') && Boolean(entry.missedExam);
    if (!lowAttendance && !hasMissedExam) continue;

    noticeItems.push({
      course: entry.course,
      lowAttendance,
      attendanceRate: entry.attendanceRate,
      attendedCount: entry.attendedCount,
      totalSessions: entry.totalSessions,
      missedExam: hasMissedExam ? entry.missedExam : undefined,
    });
  }
  return noticeItems;
}
