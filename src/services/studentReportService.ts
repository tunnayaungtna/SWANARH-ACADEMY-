import {
  Course,
  User,
  AttendanceStatus,
  LibraryAccessRules,
  BookDeliveryStatus,
} from '../types/classroom';
import { ClassroomDB } from './storage';
import { SupabaseService } from './supabase';
import {
  computeStudentCoursePerformance,
  StudentCoursePerformance,
} from '../components/StudentReportCardModal';

const REPORT_CACHE_TTL_MS = 4 * 60 * 1000; // 4 minutes egress-safe TTL

export interface StudentSelfExamRow {
  quizId: string;
  title: string;
  passingScore: number;
  status: 'passed' | 'failed' | 'not_attempted';
  correctCount: number;
  totalQuestions: number;
  percentage: number | null;
  submittedAtMmt: string | null;
}

export interface StudentSelfAttendanceRow {
  sessionId: string;
  displayDate: string;
  date: string;
  title: string;
  status: AttendanceStatus;
  checkedInAt?: string;
}

export interface StudentSelfFormOrAssignmentRow {
  id: string;
  kind: 'data_form' | 'assignment';
  title: string;
  status: 'completed' | 'pending';
  submittedAtMmt: string | null;
  gradeLabel?: string;
  dueDate?: string;
}

export interface StudentLibraryRequirementItem {
  id: 'attendance' | 'exams' | 'data_forms' | 'class_access';
  label: string;
  met: boolean;
  currentText: string;
  targetText: string;
  guidanceText?: string;
  actionTab?: 'attendance' | 'quizzes';
  actionLabel?: string;
}

export interface StudentSelfBookDeliverySummary {
  hasRecord: boolean;
  status: BookDeliveryStatus | 'not_submitted';
  statusLabel: string;
  tone: 'amber' | 'indigo' | 'sky' | 'emerald';
  batchNumber?: number;
  rollNo: string;
  shippedAt?: string;
  receivedAt?: string;
}

export interface StudentSelfReportData {
  studentId: string;
  studentName: string;
  studentUsername: string;
  course: Course;
  rollNo: string;
  // Attendance (exact Admin parity, private admin notes stripped)
  totalSessions: number;
  gradedSessions: number;
  presentCount: number;
  lateCount: number;
  excusedCount: number;
  absentCount: number;
  attendedCount: number;
  attendanceRate: number;
  attendanceRows: StudentSelfAttendanceRow[];
  // Exams
  totalExams: number;
  completedExams: number;
  passedExams: number;
  examAverageScore: number;
  examRows: StudentSelfExamRow[];
  // Data Forms & Assignments
  totalDataForms: number;
  completedDataForms: number;
  totalAssignments: number;
  completedAssignments: number;
  totalFormsAndAssignments: number;
  completedFormsAndAssignments: number;
  formAndAssignmentRows: StudentSelfFormOrAssignmentRow[];
  // Book Delivery (safe student-facing status only)
  bookDelivery: StudentSelfBookDeliverySummary;
  // Library Eligibility
  libraryEligibility: {
    allMet: boolean;
    rulesActive: boolean;
    requiredAttendancePct: number;
    requirements: StudentLibraryRequirementItem[];
  };
  // Overall Grade (matches Admin calculation)
  overallScore: number;
  gradeCode: StudentCoursePerformance['gradeCode'];
  gradeLabel: string;
  // Original performance payload (sanitized of admin-only notes) for direct PDF fallback
  sanitizedPerformance: StudentCoursePerformance;
  // Cache & Sync Timestamps (MMT)
  lastUpdatedMs: number;
  lastUpdatedMmt: string;
  fromCache: boolean;
}

interface FullReportCacheEntry {
  fetchedAtMs: number;
  data: Awaited<ReturnType<typeof SupabaseService.getStudentFullReport>>;
}

interface CourseReportCacheEntry {
  fetchedAtMs: number;
  data: StudentSelfReportData;
}

const fullReportCache = new Map<string, FullReportCacheEntry>();
const courseReportCache = new Map<string, CourseReportCacheEntry>();

export function clearStudentSelfReportCache(studentId?: string): void {
  if (!studentId) {
    fullReportCache.clear();
    courseReportCache.clear();
    return;
  }
  fullReportCache.delete(studentId);
  for (const key of Array.from(courseReportCache.keys())) {
    if (key.startsWith(`${studentId}:`)) {
      courseReportCache.delete(key);
    }
  }
}

/**
 * Resolves the effective Library access rules for a course so the Student Report Card
 * displays the exact same requirements enforced by the Digital Library.
 */
function resolveEffectiveLibraryRules(courseId: string): LibraryAccessRules {
  const config = ClassroomDB.getLibraryChannelConfig(courseId);
  const defaultRules = config.defaultEbookNoteAccessRules;
  if (defaultRules && defaultRules.enabled) {
    return defaultRules;
  }

  // Fallback: inspect active course eBooks/Long-Notes if channel default is toggled off
  const items = ClassroomDB.getLibraryItems(courseId).filter(
    (item) =>
      (item.itemType === 'ebook' || item.itemType === 'long_note') &&
      item.accessRules?.enabled
  );

  if (items.length > 0) {
    const minAttendancePercentage = Math.max(
      0,
      ...items.map((i) => Number(i.accessRules?.minAttendancePercentage || 0))
    );
    const requireAllExamsSubmitted = items.some((i) =>
      Boolean(i.accessRules?.requireAllExamsSubmitted)
    );
    const requireAllExamsPassed = items.some((i) =>
      Boolean(i.accessRules?.requireAllExamsPassed)
    );
    const requireAllDataFormsSubmitted = items.some((i) =>
      Boolean(i.accessRules?.requireAllDataFormsSubmitted)
    );

    return {
      enabled: true,
      minAttendancePercentage,
      requireAllExamsSubmitted,
      requireAllExamsPassed,
      requireAllDataFormsSubmitted,
      hideWhenRestricted: true,
    };
  }

  return defaultRules || { enabled: false };
}

/**
 * Builds the student's self-only academic report for an enrolled course
 * using the exact same calculation logic as Admin's StudentReportCardModal
 * and ClassroomDB.evaluateLibraryItemAccess.
 */
function assembleStudentSelfReport(
  currentUser: User,
  course: Course,
  rpcReport: Awaited<ReturnType<typeof SupabaseService.getStudentFullReport>> | null,
  lastUpdatedMs: number,
  fromCache: boolean
): StudentSelfReportData {
  // 1. Compute core metrics using Admin's exact single-source-of-truth function
  const perf = computeStudentCoursePerformance(course, currentUser);

  // Strip any private admin-only remarks from attendance sessions & book delivery
  const sanitizedSessionItems = perf.sessionItems.map((item) => ({
    ...item,
    note: undefined,
  }));

  const sanitizedBookRecord = perf.bookRecord
    ? {
        ...perf.bookRecord,
        note: undefined,
        shippingNote: undefined,
      }
    : undefined;

  const sanitizedPerformance: StudentCoursePerformance = {
    ...perf,
    sessionItems: sanitizedSessionItems,
    bookRecord: sanitizedBookRecord,
  };

  // 2. Attendance rows (newest first for readability, private notes excluded)
  const attendanceRows: StudentSelfAttendanceRow[] = sanitizedSessionItems
    .map((item) => ({
      sessionId: item.session.id,
      displayDate: item.session.displayDate || item.session.date,
      date: item.session.date,
      title: item.session.title,
      status: item.status,
      checkedInAt: item.checkedInAt,
    }))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const attStats = ClassroomDB.getStudentAttendanceStats(course.id, currentUser.id);
  const gradedSessions =
    attStats.presentCount + attStats.lateCount + attStats.excusedCount + attStats.absentCount;
  const attendedCount = attStats.presentCount + attStats.lateCount + attStats.excusedCount;

  // 3. Exam rows (merge RPC fallback date if local submission date is missing)
  const rpcExamsByQuizId = new Map(
    (rpcReport?.exams || [])
      .filter((e) => e.courseId === course.id)
      .map((e) => [e.quizId, e])
  );

  const examRows: StudentSelfExamRow[] = perf.examItems.map((item) => {
    const rpcMatch = rpcExamsByQuizId.get(item.quiz.id);
    const sub = item.submission;
    const status: StudentSelfExamRow['status'] = sub
      ? sub.passed
        ? 'passed'
        : 'failed'
      : rpcMatch && rpcMatch.status !== 'Not Attempted'
      ? rpcMatch.status === 'Passed'
        ? 'passed'
        : 'failed'
      : 'not_attempted';

    const percentage =
      sub
        ? sub.score
        : rpcMatch && typeof rpcMatch.percentage === 'number'
        ? rpcMatch.percentage
        : null;

    const submittedAtMmt =
      sub?.submittedAt ||
      (sub?.submittedAtMs ? ClassroomDB.formatMyanmarDateTime(sub.submittedAtMs, false) : null) ||
      rpcMatch?.submittedDate ||
      null;

    return {
      quizId: item.quiz.id,
      title: item.quiz.title,
      passingScore: item.quiz.passingScore || 70,
      status,
      correctCount: item.correctCount,
      totalQuestions: item.questionCount,
      percentage,
      submittedAtMmt,
    };
  });

  // 4. Data Forms + Course Assignments (merged cleanly, zero admin-only internal notes)
  const dataFormRows: StudentSelfFormOrAssignmentRow[] = perf.formItems.map((item) => {
    const sub = item.submission;
    return {
      id: `form-${item.form.id}`,
      kind: 'data_form',
      title: item.form.title,
      status: sub ? 'completed' : 'pending',
      submittedAtMmt:
        sub?.submittedAt ||
        (sub?.submittedAtMs ? ClassroomDB.formatMyanmarDateTime(sub.submittedAtMs, false) : null),
    };
  });

  const rpcCourseAssignments = (rpcReport?.assignments || []).filter(
    (a) => a.courseId === course.id
  );
  const localCourseAssignments = ClassroomDB.getAssignments(course.id);

  const assignmentRowMap = new Map<string, StudentSelfFormOrAssignmentRow>();

  for (const a of localCourseAssignments) {
    const subs = ClassroomDB.getSubmissions(a.id, currentUser).filter(
      (s) => s.studentId === currentUser.id
    );
    const latest = subs[0];
    assignmentRowMap.set(a.id, {
      id: `asgn-${a.id}`,
      kind: 'assignment',
      title: a.title,
      status: latest ? 'completed' : 'pending',
      submittedAtMmt: latest?.submittedAt || null,
      gradeLabel:
        latest && typeof latest.grade === 'number'
          ? `${latest.grade} / ${a.maxPoints || 100}`
          : undefined,
      dueDate: a.dueDate || undefined,
    });
  }

  for (const a of rpcCourseAssignments) {
    if (!assignmentRowMap.has(a.assignmentId)) {
      const completed = a.status === 'Graded' || a.status === 'Submitted';
      assignmentRowMap.set(a.assignmentId, {
        id: `asgn-${a.assignmentId}`,
        kind: 'assignment',
        title: a.title,
        status: completed ? 'completed' : 'pending',
        submittedAtMmt: a.submittedDate || null,
        gradeLabel:
          typeof a.grade === 'number'
            ? `${a.grade} / ${a.totalPoints || 100}`
            : undefined,
        dueDate: a.dueDate || undefined,
      });
    }
  }

  const assignmentRows = Array.from(assignmentRowMap.values());
  const totalAssignments = assignmentRows.length;
  const completedAssignments = assignmentRows.filter((r) => r.status === 'completed').length;
  const formAndAssignmentRows = [...dataFormRows, ...assignmentRows];
  const totalFormsAndAssignments = perf.totalForms + totalAssignments;
  const completedFormsAndAssignments = perf.completedForms + completedAssignments;

  // 5. Book Delivery live status summary
  let bookDelivery: StudentSelfBookDeliverySummary;
  if (!sanitizedBookRecord) {
    bookDelivery = {
      hasRecord: false,
      status: 'not_submitted',
      statusLabel: 'လိပ်စာမဖြည့်ရသေး',
      tone: 'amber',
      rollNo: perf.rollNo,
    };
  } else if (sanitizedBookRecord.status === 'received') {
    bookDelivery = {
      hasRecord: true,
      status: 'received',
      statusLabel: 'လက်ခံရရှိပြီး',
      tone: 'emerald',
      batchNumber: sanitizedBookRecord.batchNumber,
      rollNo: perf.rollNo,
      shippedAt: sanitizedBookRecord.shippedAt,
      receivedAt: sanitizedBookRecord.receivedAt,
    };
  } else if (sanitizedBookRecord.status === 'shipped') {
    bookDelivery = {
      hasRecord: true,
      status: 'shipped',
      statusLabel: sanitizedBookRecord.batchNumber
        ? `ပို့ပြီး Batch #${sanitizedBookRecord.batchNumber}`
        : 'ပို့ပြီး',
      tone: 'sky',
      batchNumber: sanitizedBookRecord.batchNumber,
      rollNo: perf.rollNo,
      shippedAt: sanitizedBookRecord.shippedAt,
    };
  } else {
    bookDelivery = {
      hasRecord: true,
      status: sanitizedBookRecord.status,
      statusLabel: 'ပို့ရန်အသင့်',
      tone: 'indigo',
      batchNumber: sanitizedBookRecord.batchNumber,
      rollNo: perf.rollNo,
    };
  }

  // 6. Library Eligibility Checklist (reusing ClassroomDB.evaluateLibraryItemAccess directly)
  const effectiveRules = resolveEffectiveLibraryRules(course.id);
  const evalResult = ClassroomDB.evaluateLibraryItemAccess(
    course.id,
    currentUser,
    effectiveRules,
    'ebook'
  );

  const requirements: StudentLibraryRequirementItem[] = [];
  const rulesActive = Boolean(effectiveRules?.enabled);

  if (rulesActive) {
    const reqAttPct = Number(effectiveRules.minAttendancePercentage || 0);
    if (reqAttPct > 0) {
      let guidanceText: string | undefined;
      if (!evalResult.attendanceMet) {
        const weightedAttended =
          attStats.presentCount + attStats.excusedCount + attStats.lateCount * 0.85;
        if (reqAttPct < 100 && gradedSessions > 0) {
          const targetRatio = reqAttPct / 100;
          const needed = Math.max(
            1,
            Math.ceil((targetRatio * gradedSessions - weightedAttended) / (1 - targetRatio))
          );
          guidanceText = `${reqAttPct}% ပြည့်မီရန် နောက်ထပ် အတန်း (${needed}) ကြိမ် ဆက်တိုက် တက်ရောက်ရန် လိုအပ်ပါသည်`;
        } else {
          guidanceText = `Roll Call အနည်းဆုံး ${reqAttPct}% ပြည့်မီအောင် ပုံမှန်တက်ရောက်ပေးပါ`;
        }
      }
      requirements.push({
        id: 'attendance',
        label: `Roll Call တက်ရောက်မှု (${reqAttPct}% နှင့်အထက်)`,
        met: evalResult.attendanceMet,
        currentText: `${evalResult.attendancePct}%`,
        targetText: `≥ ${reqAttPct}%`,
        guidanceText,
        actionTab: 'attendance',
        actionLabel: 'Attendance စစ်ရန်',
      });
    }

    if (effectiveRules.requireAllExamsPassed) {
      const remainingToPass = Math.max(0, evalResult.totalExams - evalResult.passedExams);
      requirements.push({
        id: 'exams',
        label: 'သင်တန်း စာမေးပွဲများ အားလုံး အောင်မြင်ရန်',
        met: evalResult.examsMet,
        currentText: `${evalResult.passedExams} / ${evalResult.totalExams} အောင်မြင်`,
        targetText: 'အားလုံး အောင်မြင်ရန်',
        guidanceText: !evalResult.examsMet
          ? `အောင်မြင်ရန် ကျန်ရှိနေသော စာမေးပွဲ (${remainingToPass}) ခုကို ဖြေဆိုပေးပါ`
          : undefined,
        actionTab: 'quizzes',
        actionLabel: 'စာမေးပွဲခန်းသို့',
      });
    } else if (effectiveRules.requireAllExamsSubmitted) {
      const remainingExams = Math.max(0, evalResult.totalExams - evalResult.submittedExams);
      requirements.push({
        id: 'exams',
        label: 'သင်တန်း စာမေးပွဲများ အားလုံး ဖြေဆိုရန်',
        met: evalResult.examsMet,
        currentText: `${evalResult.submittedExams} / ${evalResult.totalExams} ဖြေဆိုပြီး`,
        targetText: 'အားလုံး ဖြေဆိုရန်',
        guidanceText: !evalResult.examsMet
          ? `မဖြေရသေးသော စာမေးပွဲ (${remainingExams}) ခု ဖြေဆိုရန် ကျန်ရှိနေပါသည်`
          : undefined,
        actionTab: 'quizzes',
        actionLabel: 'စာမေးပွဲဖြေရန်',
      });
    }

    if (effectiveRules.requireAllDataFormsSubmitted) {
      const remainingForms = Math.max(
        0,
        evalResult.totalDataForms - evalResult.submittedDataForms
      );
      requirements.push({
        id: 'data_forms',
        label: 'ကျောင်းသား အချက်အလက် Form များ ဖြည့်သွင်းရန်',
        met: evalResult.dataFormsMet,
        currentText: `${evalResult.submittedDataForms} / ${evalResult.totalDataForms} ဖြည့်သွင်းပြီး`,
        targetText: 'အားလုံး ဖြည့်သွင်းရန်',
        guidanceText: !evalResult.dataFormsMet
          ? `မဖြည့်ရသေးသော အချက်အလက် Form (${remainingForms}) ခု ဖြည့်သွင်းရန် ကျန်ရှိနေပါသည်`
          : undefined,
        actionTab: 'quizzes',
        actionLabel: 'Form ဖြည့်ရန်',
      });
    }
  }

  return {
    studentId: currentUser.id,
    studentName: currentUser.name,
    studentUsername: currentUser.username,
    course,
    rollNo: perf.rollNo,
    totalSessions: perf.totalSessions,
    gradedSessions,
    presentCount: attStats.presentCount,
    lateCount: attStats.lateCount,
    excusedCount: attStats.excusedCount,
    absentCount: attStats.absentCount,
    attendedCount,
    attendanceRate: perf.attendanceRate,
    attendanceRows,
    totalExams: perf.totalExams,
    completedExams: perf.completedExams,
    passedExams: perf.passedExams,
    examAverageScore: perf.examAverageScore,
    examRows,
    totalDataForms: perf.totalForms,
    completedDataForms: perf.completedForms,
    totalAssignments,
    completedAssignments,
    totalFormsAndAssignments,
    completedFormsAndAssignments,
    formAndAssignmentRows,
    bookDelivery,
    libraryEligibility: {
      allMet: evalResult.allowed,
      rulesActive,
      requiredAttendancePct: Number(effectiveRules?.minAttendancePercentage || 80),
      requirements,
    },
    overallScore: perf.overallScore,
    gradeCode: perf.gradeCode,
    gradeLabel: perf.gradeLabel,
    sanitizedPerformance,
    lastUpdatedMs,
    lastUpdatedMmt: ClassroomDB.formatMyanmarDateTime(lastUpdatedMs, false),
    fromCache,
  };
}

/**
 * STRICT SELF-ONLY student report loader with 4-minute egress-safe TTL cache.
 * - Never accepts an external studentId; ALWAYS uses `currentUser.id`.
 * - Verifies student role and official enrollment in `course`.
 * - Reuses `SupabaseService.getStudentFullReport(currentUser.id)` + exact Admin computation logic.
 */
export async function loadStudentSelfReport(
  currentUser: User,
  course: Course,
  options?: { forceRefresh?: boolean }
): Promise<StudentSelfReportData> {
  if (!currentUser || currentUser.role !== 'student') {
    throw new Error('Unauthorized: Student self report is only accessible to logged-in students.');
  }

  const isOfficiallyEnrolled =
    Array.isArray(course.enrolledStudentIds) &&
    course.enrolledStudentIds.includes(currentUser.id);
  if (!isOfficiallyEnrolled) {
    throw new Error('Access Denied: You are not officially enrolled in this course.');
  }

  const forceRefresh = Boolean(options?.forceRefresh);
  const nowMs = Date.now();
  const courseCacheKey = `${currentUser.id}:${course.id}`;

  const cachedCourseEntry = courseReportCache.get(courseCacheKey);
  if (
    !forceRefresh &&
    cachedCourseEntry &&
    nowMs - cachedCourseEntry.fetchedAtMs < REPORT_CACHE_TTL_MS
  ) {
    return {
      ...cachedCourseEntry.data,
      fromCache: true,
    };
  }

  // Sync fresh Supabase data if online and cache is cold or manual Refresh was clicked
  let rpcReport: Awaited<ReturnType<typeof SupabaseService.getStudentFullReport>> | null = null;
  const cachedFull = fullReportCache.get(currentUser.id);
  const isFullCacheValid =
    !forceRefresh && cachedFull && nowMs - cachedFull.fetchedAtMs < REPORT_CACHE_TTL_MS;

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    if (isFullCacheValid && cachedFull) {
      rpcReport = cachedFull.data;
    } else {
      const [fetchedRpc] = await Promise.all([
        SupabaseService.getStudentFullReport(currentUser.id).catch(() => null),
        ClassroomDB.syncAttendanceFromCloud(forceRefresh).catch(() => false),
        ClassroomDB.syncQuizzesFromCloud(forceRefresh).catch(() => false),
        ClassroomDB.syncBookDeliveriesFromCloud(forceRefresh).catch(() => false),
        ClassroomDB.syncLibraryFromCloud(course.id, forceRefresh).catch(() => false),
      ]);
      if (fetchedRpc) {
        rpcReport = fetchedRpc;
        fullReportCache.set(currentUser.id, {
          fetchedAtMs: Date.now(),
          data: fetchedRpc,
        });
      }
    }
  } else if (cachedFull) {
    rpcReport = cachedFull.data;
  }

  const freshTimestamp = Date.now();
  const assembled = assembleStudentSelfReport(
    currentUser,
    course,
    rpcReport,
    freshTimestamp,
    false
  );

  courseReportCache.set(courseCacheKey, {
    fetchedAtMs: freshTimestamp,
    data: assembled,
  });

  return assembled;
}

/**
 * Synchronous instant snapshot from already-loaded local cache while async Supabase sync runs.
 * Strict self-only guard enforced identically.
 */
export function getStudentSelfReportSnapshot(
  currentUser: User,
  course: Course
): StudentSelfReportData | null {
  if (!currentUser || currentUser.role !== 'student') return null;
  if (
    !Array.isArray(course.enrolledStudentIds) ||
    !course.enrolledStudentIds.includes(currentUser.id)
  ) {
    return null;
  }
  const key = `${currentUser.id}:${course.id}`;
  const cached = courseReportCache.get(key);
  if (cached && Date.now() - cached.fetchedAtMs < REPORT_CACHE_TTL_MS) {
    return { ...cached.data, fromCache: true };
  }
  const fullCached = fullReportCache.get(currentUser.id);
  return assembleStudentSelfReport(
    currentUser,
    course,
    fullCached?.data || null,
    Date.now(),
    true
  );
}
