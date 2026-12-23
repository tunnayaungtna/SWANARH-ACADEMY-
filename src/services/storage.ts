import {
  User,
  UserRole,
  Course,
  CoursePost,
  PostComment,
  Assignment,
  AssignmentSubmission,
  Quiz,
  QuizQuestion,
  QuizSubmission,
  ShortAnswerManualGrade,
  StudentExamSession,
  StudentProgress,
  CertificateData,
  NotificationItem,
  AttendanceSession,
  AttendanceStatus,
  AttendanceRecord,
  RealtimeAttendancePatch,
  RealtimePrivateNotePatch,
  RealtimeQuizPatch,
  RealtimeCoursePatch,
  RealtimePostPatch,
  AuditLogEntry,
  AuditLogCategory,
  AuditLogSeverity,
  PrivateNote,
  PrivateNoteCategory,
  PrivateNoteStatus,
  BookDeliveryRecord,
  BookDeliveryStatus,
  BookDeliverySenderConfig,
  LibraryItem,
  LibraryItemType,
  LibraryAccessRules,
  LibraryChannelConfig,
  TelegramHotlineConfig,
} from '../types/classroom';
import { evaluateQuizSubmission } from '../utils/examGrading';
import {
  SupabaseService,
  NOTIFICATION_TTL_MS,
  AUDIT_LOG_TTL_MS,
  COMMENT_TTL_MS,
  resolveCommentTimestampMs,
  isCommentExpired,
} from './supabase';
import {
  computeAttendanceLifecycle,
  getServerSyncedNowMs,
  utcIsoToMmtParts,
  addMinutesToUtcIso,
  DEFAULT_AUTO_ATTENDANCE_DURATION_MINUTES,
} from '../utils/attendanceSchedule';
import { resolveAvatarUrl, toCloudAvatarKeyOrUrl, DEFAULT_AVATAR_SVG } from '../data/presetAvatars';
import {
  encryptPassword,
  verifyPassword,
  isEncryptedPassword,
  isMaskedPasswordPlaceholder,
  decryptPasswordForVerifiedAdmin,
  getDefaultPasswordForRole,
  getEncryptedHashFingerprint,
  computeSessionIntegritySeal,
  verifySessionIntegritySeal,
} from '../utils/passwordCrypto';
import {
  dispatchDeviceNotification,
  markDeviceNotifIdsSeen,
} from '../utils/deviceNotifications';
import {
  INITIAL_USERS,
  INITIAL_COURSES,
  INITIAL_POSTS,
  INITIAL_ASSIGNMENTS,
  INITIAL_SUBMISSIONS,
  INITIAL_QUIZZES,
  INITIAL_QUIZ_SUBMISSIONS,
  INITIAL_PROGRESS,
  INITIAL_NOTIFICATIONS,
  INITIAL_ATTENDANCE_SESSIONS,
} from '../data/mockData';
const DEFAULT_BANNER_INDIGO =
  "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1200' height='300' viewBox='0 0 1200 300'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%231e1b4b'/%3E%3Cstop offset='100%25' stop-color='%234338ca'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='1200' height='300' fill='url(%23g)'/%3E%3Ccircle cx='1050' cy='50' r='180' fill='%23ffffff' fill-opacity='0.06'/%3E%3C/svg%3E";
const DEFAULT_BANNER_EMERALD =
  "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1200' height='300' viewBox='0 0 1200 300'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%23064e3b'/%3E%3Cstop offset='100%25' stop-color='%230d9488'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='1200' height='300' fill='url(%23g)'/%3E%3Ccircle cx='1050' cy='50' r='180' fill='%23ffffff' fill-opacity='0.06'/%3E%3C/svg%3E";
const DEFAULT_BANNER_CYAN =
  "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1200' height='300' viewBox='0 0 1200 300'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%230f172a'/%3E%3Cstop offset='100%25' stop-color='%230284c7'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='1200' height='300' fill='url(%23g)'/%3E%3Ccircle cx='1050' cy='50' r='180' fill='%23ffffff' fill-opacity='0.06'/%3E%3C/svg%3E";

const STORAGE_KEYS = {
  CURRENT_USER: 'classroom_current_user',
  USERS: 'classroom_users',
  COURSES: 'classroom_courses',
  POSTS: 'classroom_posts',
  ASSIGNMENTS: 'classroom_assignments',
  SUBMISSIONS: 'classroom_submissions',
  QUIZZES: 'classroom_quizzes',
  QUIZ_SUBMISSIONS: 'classroom_quiz_submissions',
  PROGRESS: 'classroom_progress',
  NOTIFICATIONS: 'classroom_notifications',
  ATTENDANCE: 'classroom_attendance_sessions',
  RATE_LIMITS: 'classroom_rate_limits',
  SECURITY_SETTINGS: 'classroom_security_settings',
  THEME: 'classroom_theme',
  DELETED_IDS: 'classroom_deleted_ids',
  DEVICE_ID: 'classroom_os_device_id_v1',
  SESSION_TOKEN: 'classroom_os_session_token_v1',
  RECENT_WRITES: 'classroom_os_recent_writes_v1',
  CLOUD_SYNCED: 'classroom_os_cloud_synced_v1',
  KICK_REASON: 'classroom_os_kick_reason_v1',
  NOTIFIED_POST_IDS: 'classroom_os_notified_post_ids_v1',
  AUDIT_LOGS: 'classroom_os_audit_logs_v1',
  SESSION_SEAL: 'classroom_os_session_seal_v1',
  CLOUD_CONFIRMED_POSTS: 'classroom_os_cloud_confirmed_posts_v1',
  CLOUD_CONFIRMED_ATTENDANCE: 'classroom_os_cloud_confirmed_attendance_v1',
  CLOUD_CONFIRMED_USERS: 'classroom_os_cloud_confirmed_users_v1',
  DELETED_USERS_META: 'classroom_deleted_users_meta_v2',
  PRIVATE_NOTES: 'classroom_private_notes_v1',
  STUDENT_EXAM_SESSIONS: 'classroom_student_exam_sessions_v1',
  BOOK_DELIVERIES: 'classroom_book_deliveries_v1',
  BOOK_DELIVERY_SENDER: 'classroom_book_delivery_sender_v1',
  LIBRARY_ITEMS: 'classroom_library_items_v1',
  LIBRARY_CHANNEL_CONFIGS: 'classroom_library_channel_configs_v1',
  TELEGRAM_HOTLINE_CONFIG: 'classroom_telegram_hotline_config_v1',
  PASSWORD_OVERRIDE_LEDGER: 'classroom_pwd_ledger_v1',
};

const DEFAULT_TELEGRAM_HOTLINE_CONFIG: TelegramHotlineConfig = {
  enabled: true,
  channelTitle: 'SwanArh Classroom Telegram Hotline Channel',
  telegramUrl: 'https://t.me/swanarhhotline',
  telegramHandle: '@swanarhhotline',
  backupTelegramUrl: '',
  viberOrPhone: '+95 9 758 143 998',
  operatingHours: 'နေ့စဉ် နံနက် ၉:၀၀ နာရီ မှ ည ၁၀:၀၀ နာရီ အထိ (Daily 9:00 AM – 10:00 PM)',
  welcomeMessage:
    'Classroom အသုံးပြုရာတွင် Login ဝင်မရခြင်း၊ Attendance နှိပ်မရခြင်း၊ Exam ဖြေဆိုရာတွင် Error တစ်စုံတစ်ရာ ကြုံတွေ့ရပါက အောက်ပါ Telegram Hotline Channel (t.me/swanarhhotline) သို့ တိုက်ရိုက် ဆက်သွယ်ပြောကြားနိုင်ပါသည်။',
};

// Rate limiting in-memory / storage tracker
interface RateLimitBucket {
  timestamps: number[];
}

export interface SecuritySettings {
  textProtectionEnabled: boolean; // disable selection and right click
  dynamicWatermarkEnabled: boolean;
  watermarkOpacity: number; // 0.15 - 0.40
  domainRestriction: string;
}

export class ClassroomDB {
  // Fast O(1) in-memory cache to eliminate repeated localStorage JSON.parse calls during high-traffic UI renders
  private static memoryCache = new Map<string, unknown>();
  // O(1) memoized attendance stats cache for 2,000+ student lists (invalidated on attendance mutation)
  private static attendanceStatsCache = new Map<
    string,
    {
      totalSessions: number;
      presentCount: number;
      lateCount: number;
      excusedCount: number;
      absentCount: number;
      percentage: number;
    }
  >();
  private static storageListenerAttached = false;
  private static isInitialized = false;

  private static ensureStorageListener(): void {
    if (this.storageListenerAttached || typeof window === 'undefined') return;
    this.storageListenerAttached = true;
    window.addEventListener('storage', (e) => {
      if (e.key) {
        if (!this.LIVE_CLOUD_ONLY_KEYS.has(e.key)) {
          this.memoryCache.delete(e.key);
        }
        if (e.key === STORAGE_KEYS.ATTENDANCE) {
          this.attendanceStatsCache.clear();
        }
      } else {
        for (const k of Array.from(this.memoryCache.keys())) {
          if (!this.LIVE_CLOUD_ONLY_KEYS.has(k)) {
            this.memoryCache.delete(k);
          }
        }
        this.attendanceStatsCache.clear();
      }
    });
  }

  // Live classroom data keys are kept strictly in RAM (memoryCache) and fetched fresh from Supabase
  // so localStorage is reserved ONLY for current login session, theme, device ID, and static banner/avatar cache.
  private static readonly LIVE_CLOUD_ONLY_KEYS = new Set<string>([
    STORAGE_KEYS.COURSES,
    STORAGE_KEYS.POSTS,
    STORAGE_KEYS.ASSIGNMENTS,
    STORAGE_KEYS.SUBMISSIONS,
    STORAGE_KEYS.QUIZZES,
    STORAGE_KEYS.QUIZ_SUBMISSIONS,
    STORAGE_KEYS.PROGRESS,
    STORAGE_KEYS.NOTIFICATIONS,
    STORAGE_KEYS.ATTENDANCE,
    STORAGE_KEYS.AUDIT_LOGS,
    STORAGE_KEYS.PRIVATE_NOTES,
    STORAGE_KEYS.BOOK_DELIVERIES,
    STORAGE_KEYS.LIBRARY_ITEMS,
    STORAGE_KEYS.LIBRARY_CHANNEL_CONFIGS,
    STORAGE_KEYS.CLOUD_CONFIRMED_POSTS,
    STORAGE_KEYS.CLOUD_CONFIRMED_ATTENDANCE,
  ]);

  private static getItem<T>(key: string, defaultValue: T): T {
    this.ensureStorageListener();
    if (this.memoryCache.has(key)) {
      return this.memoryCache.get(key) as T;
    }
    if (this.LIVE_CLOUD_ONLY_KEYS.has(key)) {
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore
      }
      this.memoryCache.set(key, defaultValue);
      return defaultValue;
    }
    try {
      const item = localStorage.getItem(key);
      if (!item) return defaultValue;
      const parsed = JSON.parse(item) as T;
      this.memoryCache.set(key, parsed);
      return parsed;
    } catch {
      return defaultValue;
    }
  }

  private static setItem<T>(key: string, value: T): void {
    this.ensureStorageListener();
    this.memoryCache.set(key, value);
    if (key === STORAGE_KEYS.ATTENDANCE) {
      this.attendanceStatsCache.clear();
    }
    if (key === STORAGE_KEYS.CURRENT_USER) {
      try {
        if (value) {
          setTimeout(() => SupabaseService.resumeRealtimeConnection(), 0);
        } else {
          SupabaseService.pauseRealtimeConnection();
        }
      } catch {
        // ignore
      }
    }
    if (this.LIVE_CLOUD_ONLY_KEYS.has(key)) {
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore
      }
      return;
    }
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      console.warn('Storage quota exceeded or error writing:', e);
    }
  }

  private static getDeletedIds(): string[] {
    return this.getItem<string[]>(STORAGE_KEYS.DELETED_IDS, []);
  }

  private static recordDeletedIds(ids: string[]): void {
    if (!ids.length) return;
    const current = new Set(this.getDeletedIds());
    ids.forEach((id) => {
      if (id) {
        current.add(id);
        this.markLocalWrite(`del:${id}`);
      }
    });
    // Bound DELETED_IDS to the latest 800 items so localStorage stays lean
    const bounded = Array.from(current).slice(-800);
    this.setItem(STORAGE_KEYS.DELETED_IDS, bounded);
  }

  private static unmarkDeletedId(id: string): void {
    if (!id) return;
    const current = this.getDeletedIds();
    if (current.includes(id)) {
      this.setItem(
        STORAGE_KEYS.DELETED_IDS,
        current.filter((item) => item !== id)
      );
    }
  }

  private static getDeletedUsersMeta(): { usernames: string[]; emails: string[] } {
    const raw = this.getItem<{ usernames?: string[]; emails?: string[] }>(
      STORAGE_KEYS.DELETED_USERS_META,
      { usernames: [], emails: [] }
    );
    return {
      usernames: Array.isArray(raw?.usernames) ? raw.usernames : [],
      emails: Array.isArray(raw?.emails) ? raw.emails : [],
    };
  }

  private static recordDeletedUserMeta(usernames: string[], emails: string[]): void {
    const meta = this.getDeletedUsersMeta();
    const uSet = new Set(meta.usernames);
    const eSet = new Set(meta.emails);
    let changed = false;
    usernames.forEach((u) => {
      const clean = (u || '').trim().replace(/^@+/, '').toLowerCase();
      if (clean && clean !== 'user' && !uSet.has(clean)) {
        uSet.add(clean);
        changed = true;
      }
    });
    emails.forEach((e) => {
      const clean = (e || '').trim().toLowerCase();
      if (clean && !eSet.has(clean)) {
        eSet.add(clean);
        changed = true;
      }
    });
    if (changed) {
      this.setItem(STORAGE_KEYS.DELETED_USERS_META, {
        usernames: Array.from(uSet).slice(-800),
        emails: Array.from(eSet).slice(-800),
      });
    }
  }

  private static unmarkDeletedUserMeta(username?: string, email?: string): void {
    const cleanU = (username || '').trim().replace(/^@+/, '').toLowerCase();
    const cleanE = (email || '').trim().toLowerCase();
    if (!cleanU && !cleanE) return;
    const meta = this.getDeletedUsersMeta();
    const nextUsernames = cleanU ? meta.usernames.filter((u) => u !== cleanU) : meta.usernames;
    const nextEmails = cleanE ? meta.emails.filter((e) => e !== cleanE) : meta.emails;
    if (
      nextUsernames.length !== meta.usernames.length ||
      nextEmails.length !== meta.emails.length
    ) {
      this.setItem(STORAGE_KEYS.DELETED_USERS_META, {
        usernames: nextUsernames,
        emails: nextEmails,
      });
    }
  }

  private static isUserDeleted(
    user: User,
    deletedSet: Set<string>,
    deletedMeta?: { usernames: string[]; emails: string[] }
  ): boolean {
    if (!user) return true;
    if (deletedSet.has(user.id)) return true;
    const meta = deletedMeta || this.getDeletedUsersMeta();
    const uName = (user.username || '').trim().replace(/^@+/, '').toLowerCase();
    const uEmail = (user.email || '').trim().toLowerCase();
    if (uName && uName !== 'user' && meta.usernames.includes(uName)) return true;
    if (uEmail && meta.emails.includes(uEmail)) return true;
    return false;
  }

  private static getPasswordLedger(): Record<
    string,
    { encryptedPassword: string; passwordChangedAt: string; updatedAtMs: number }
  > {
    return this.getItem<
      Record<string, { encryptedPassword: string; passwordChangedAt: string; updatedAtMs: number }>
    >(STORAGE_KEYS.PASSWORD_OVERRIDE_LEDGER, {});
  }

  private static recordPasswordInLedger(
    user: { id: string; username?: string; email?: string; role: UserRole },
    plainOrEncryptedPwd: string,
    passwordChangedAt: string,
    updatedAtMs: number = Date.now()
  ): void {
    const encryptedPassword = encryptPassword(plainOrEncryptedPwd, user.role, user.id);
    const ledger = { ...this.getPasswordLedger() };
    const entry = {
      encryptedPassword,
      passwordChangedAt,
      updatedAtMs,
    };
    if (user.id) {
      ledger[`id:${user.id}`] = entry;
      this.markLocalWrite(user.id);
    }
    const cleanU = (user.username || '').trim().replace(/^@+/, '').toLowerCase();
    if (cleanU && cleanU !== 'user') {
      ledger[`u:${cleanU}`] = entry;
    }
    const cleanE = (user.email || '').trim().toLowerCase();
    if (cleanE) {
      ledger[`e:${cleanE}`] = entry;
    }
    this.setItem(STORAGE_KEYS.PASSWORD_OVERRIDE_LEDGER, ledger);
  }

  private static getLedgerEntryForUser(user: {
    id?: string;
    username?: string;
    email?: string;
  }): { encryptedPassword: string; passwordChangedAt: string; updatedAtMs: number } | null {
    const ledger = this.getPasswordLedger();
    const cleanU = (user.username || '').trim().replace(/^@+/, '').toLowerCase();
    const cleanE = (user.email || '').trim().toLowerCase();
    const matches = [
      user.id ? ledger[`id:${user.id}`] : undefined,
      cleanU && cleanU !== 'user' ? ledger[`u:${cleanU}`] : undefined,
      cleanE ? ledger[`e:${cleanE}`] : undefined,
    ].filter(Boolean) as Array<{
      encryptedPassword: string;
      passwordChangedAt: string;
      updatedAtMs: number;
    }>;
    if (matches.length === 0) return null;
    matches.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
    return matches[0];
  }

  private static removeUserFromPasswordLedger(
    ids: string[],
    usernames: string[],
    emails: string[]
  ): void {
    const ledger = { ...this.getPasswordLedger() };
    let changed = false;
    ids.forEach((id) => {
      if (id && ledger[`id:${id}`]) {
        delete ledger[`id:${id}`];
        changed = true;
      }
    });
    usernames.forEach((u) => {
      const cleanU = (u || '').trim().replace(/^@+/, '').toLowerCase();
      if (cleanU && ledger[`u:${cleanU}`]) {
        delete ledger[`u:${cleanU}`];
        changed = true;
      }
    });
    emails.forEach((e) => {
      const cleanE = (e || '').trim().toLowerCase();
      if (cleanE && ledger[`e:${cleanE}`]) {
        delete ledger[`e:${cleanE}`];
        changed = true;
      }
    });
    if (changed) {
      this.setItem(STORAGE_KEYS.PASSWORD_OVERRIDE_LEDGER, ledger);
    }
  }

  private static parsePasswordChangedTimestampMs(stamp?: string): number {
    if (!stamp || !stamp.trim()) return 0;
    const parsed = Date.parse(stamp.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  private static resolveStoredEncryptedPasswordForUser(user: User): string {
    const ledgerEntry = this.getLedgerEntryForUser(user);
    if (ledgerEntry?.encryptedPassword) {
      return ledgerEntry.encryptedPassword;
    }
    if (user.password && user.password.trim()) {
      return user.password;
    }
    const rawUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
    const cleanU = (user.username || '').trim().replace(/^@+/, '').toLowerCase();
    const cleanE = (user.email || '').trim().toLowerCase();
    const found = rawUsers.find((ru) => {
      if (!ru.password || !ru.password.trim()) return false;
      if (ru.id === user.id) return true;
      if (ru.role !== user.role) return false;
      const ruU = (ru.username || '').trim().replace(/^@+/, '').toLowerCase();
      const ruE = (ru.email || '').trim().toLowerCase();
      if (cleanU && cleanU !== 'user' && ruU === cleanU) return true;
      if (cleanE && ruE === cleanE) return true;
      return false;
    });
    return found?.password || '';
  }

  private static reconcileRemoteAndLocalPassword(
    remoteUser: User,
    existingUser?: User
  ): {
    password: string;
    mustChangePassword: boolean;
    passwordChangedAt?: string;
    shouldRepushToCloud: boolean;
  } {
    const ledgerEntry =
      this.getLedgerEntryForUser({
        id: remoteUser.id,
        username: remoteUser.username || existingUser?.username,
        email: remoteUser.email || existingUser?.email,
      }) || (existingUser ? this.getLedgerEntryForUser(existingUser) : null);

    const cleanRemoteEnc = (remoteUser.password || '').trim();
    const cleanExistingEnc = (existingUser?.password || '').trim();
    const ledgerEnc = (ledgerEntry?.encryptedPassword || '').trim();

    const remoteChangedMs = this.parsePasswordChangedTimestampMs(remoteUser.passwordChangedAt);
    const existingChangedMs = this.parsePasswordChangedTimestampMs(existingUser?.passwordChangedAt);
    const ledgerChangedMs = ledgerEntry?.updatedAtMs || 0;

    if (ledgerEntry && ledgerEnc) {
      if (cleanRemoteEnc && cleanRemoteEnc === ledgerEnc && !remoteUser.mustChangePassword) {
        return {
          password: ledgerEnc,
          mustChangePassword: false,
          passwordChangedAt: remoteUser.passwordChangedAt || ledgerEntry.passwordChangedAt,
          shouldRepushToCloud: false,
        };
      }

      if (
        cleanRemoteEnc &&
        cleanRemoteEnc !== ledgerEnc &&
        !remoteUser.mustChangePassword &&
        remoteChangedMs > ledgerChangedMs + 2000 &&
        remoteUser.passwordChangedAt
      ) {
        return {
          password: cleanRemoteEnc,
          mustChangePassword: false,
          passwordChangedAt: remoteUser.passwordChangedAt,
          shouldRepushToCloud: false,
        };
      }

      return {
        password: ledgerEnc,
        mustChangePassword: false,
        passwordChangedAt: ledgerEntry.passwordChangedAt || existingUser?.passwordChangedAt,
        shouldRepushToCloud: true,
      };
    }

    const mergedPwdChangedAt =
      remoteChangedMs >= existingChangedMs
        ? remoteUser.passwordChangedAt || existingUser?.passwordChangedAt
        : existingUser?.passwordChangedAt || remoteUser.passwordChangedAt;
    const mergedMustChangePwd = mergedPwdChangedAt
      ? false
      : remoteUser.mustChangePassword !== undefined
      ? Boolean(remoteUser.mustChangePassword)
      : Boolean(existingUser?.mustChangePassword);

    if (this.isRecentLocalWrite(remoteUser.id, 120_000) && cleanExistingEnc) {
      return {
        password: cleanExistingEnc,
        mustChangePassword: mergedMustChangePwd,
        passwordChangedAt: mergedPwdChangedAt,
        shouldRepushToCloud: Boolean(cleanRemoteEnc !== cleanExistingEnc),
      };
    }

    if (existingChangedMs > remoteChangedMs + 2000 && cleanExistingEnc) {
      return {
        password: cleanExistingEnc,
        mustChangePassword: false,
        passwordChangedAt: existingUser?.passwordChangedAt,
        shouldRepushToCloud: true,
      };
    }

    if (cleanRemoteEnc) {
      return {
        password: cleanRemoteEnc,
        mustChangePassword: mergedMustChangePwd,
        passwordChangedAt: mergedPwdChangedAt,
        shouldRepushToCloud: false,
      };
    }

    if (cleanExistingEnc) {
      return {
        password: cleanExistingEnc,
        mustChangePassword: mergedMustChangePwd,
        passwordChangedAt: mergedPwdChangedAt,
        shouldRepushToCloud: false,
      };
    }

    return {
      password: '',
      mustChangePassword: mergedMustChangePwd,
      passwordChangedAt: mergedPwdChangedAt,
      shouldRepushToCloud: false,
    };
  }

  /**
   * Immediately applies deletion broadcasts received over Realtime Channel / Postgres Changes
   * with 0 Bytes of database egress and logs out any deleted account right away.
   */
  static applyRemoteDeletions(meta?: {
    deletedIds?: string[];
    deletedUsernames?: string[];
    deletedEmails?: string[];
  }): boolean {
    if (!meta) return false;
    const ids = Array.isArray(meta.deletedIds) ? meta.deletedIds.filter(Boolean) : [];
    const usernames = Array.isArray(meta.deletedUsernames)
      ? meta.deletedUsernames.filter(Boolean)
      : [];
    const emails = Array.isArray(meta.deletedEmails) ? meta.deletedEmails.filter(Boolean) : [];
    if (ids.length === 0 && usernames.length === 0 && emails.length === 0) {
      return false;
    }

    if (ids.length > 0) {
      this.recordDeletedIds(ids);
    }
    if (usernames.length > 0 || emails.length > 0) {
      this.recordDeletedUserMeta(usernames, emails);
    }

    const deletedSet = new Set(this.getDeletedIds());
    const deletedMeta = this.getDeletedUsersMeta();
    let changed = false;

    const rawUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
    const filteredUsers = rawUsers.filter((u) => !this.isUserDeleted(u, deletedSet, deletedMeta));
    if (filteredUsers.length !== rawUsers.length) {
      this.setItem(STORAGE_KEYS.USERS, filteredUsers);
      changed = true;
    }

    const loggedUser = this.getCurrentUser();
    if (loggedUser && this.isUserDeleted(loggedUser, deletedSet, deletedMeta)) {
      this.forceLocalLogoutWithReason(
        'သင်၏ အကောင့်သည် စနစ်မှ ဖယ်ရှားခံထားရသဖြင့် အလိုအလျောက် Logout ထွက်ပေးထားပါသည်။'
      );
      changed = true;
    }

    if (ids.length > 0) {
      const rawCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
      const nextCourses = rawCourses
        .filter((c) => !deletedSet.has(c.id))
        .map((c) => {
          const nextEnrolled = c.enrolledStudentIds.filter((sid) => !deletedSet.has(sid));
          return nextEnrolled.length !== c.enrolledStudentIds.length
            ? { ...c, enrolledStudentIds: nextEnrolled }
            : c;
        });
      if (JSON.stringify(nextCourses) !== JSON.stringify(rawCourses)) {
        this.setItem(STORAGE_KEYS.COURSES, nextCourses);
        changed = true;
      }

      const rawPosts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
      const nextPosts = rawPosts.filter(
        (p) => !deletedSet.has(p.id) && !deletedSet.has(p.courseId)
      );
      if (nextPosts.length !== rawPosts.length) {
        this.setItem(STORAGE_KEYS.POSTS, nextPosts);
        changed = true;
      }

      const rawAss = this.getItem<Assignment[]>(STORAGE_KEYS.ASSIGNMENTS, INITIAL_ASSIGNMENTS);
      const nextAss = rawAss.filter((a) => !deletedSet.has(a.id) && !deletedSet.has(a.courseId));
      if (nextAss.length !== rawAss.length) {
        this.setItem(STORAGE_KEYS.ASSIGNMENTS, nextAss);
        changed = true;
      }

      const rawQuizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
      const nextQuizzes = rawQuizzes.filter(
        (q) => !deletedSet.has(q.id) && !deletedSet.has(q.courseId)
      );
      if (nextQuizzes.length !== rawQuizzes.length) {
        this.setItem(STORAGE_KEYS.QUIZZES, nextQuizzes);
        changed = true;
      }

      const rawAtt = this.getItem<AttendanceSession[]>(
        STORAGE_KEYS.ATTENDANCE,
        INITIAL_ATTENDANCE_SESSIONS
      );
      const nextAtt = rawAtt.filter(
        (att) => !deletedSet.has(att.id) && !deletedSet.has(att.courseId)
      );
      if (nextAtt.length !== rawAtt.length) {
        this.setItem(STORAGE_KEYS.ATTENDANCE, nextAtt);
        changed = true;
      }
    }

    return changed;
  }

  private static getCloudConfirmedPostIds(): Set<string> {
    return new Set(this.getItem<string[]>(STORAGE_KEYS.CLOUD_CONFIRMED_POSTS, []));
  }

  private static markPostCloudConfirmed(ids: string | string[]): void {
    const list = Array.isArray(ids) ? ids : [ids];
    if (!list.length) return;
    const current = this.getCloudConfirmedPostIds();
    let changed = false;
    list.forEach((id) => {
      if (id && !current.has(id)) {
        current.add(id);
        changed = true;
      }
    });
    if (changed) {
      const bounded = Array.from(current).slice(-1000);
      this.setItem(STORAGE_KEYS.CLOUD_CONFIRMED_POSTS, bounded);
    }
  }

  private static getCloudConfirmedAttendanceIds(): Set<string> {
    return new Set(this.getItem<string[]>(STORAGE_KEYS.CLOUD_CONFIRMED_ATTENDANCE, []));
  }

  private static markAttendanceCloudConfirmed(ids: string | string[]): void {
    const list = Array.isArray(ids) ? ids : [ids];
    if (!list.length) return;
    const current = this.getCloudConfirmedAttendanceIds();
    let changed = false;
    list.forEach((id) => {
      if (id && !current.has(id)) {
        current.add(id);
        changed = true;
      }
    });
    if (changed) {
      const bounded = Array.from(current).slice(-500);
      this.setItem(STORAGE_KEYS.CLOUD_CONFIRMED_ATTENDANCE, bounded);
    }
  }

  static getDeviceId(): string {
    try {
      let devId = localStorage.getItem(STORAGE_KEYS.DEVICE_ID);
      if (!devId) {
        devId = `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem(STORAGE_KEYS.DEVICE_ID, devId);
      }
      return devId;
    } catch {
      return 'dev-fallback-local';
    }
  }

  static getSessionToken(): string {
    try {
      return localStorage.getItem(STORAGE_KEYS.SESSION_TOKEN) || '';
    } catch {
      return '';
    }
  }

  private static generateAndSaveSessionToken(): string {
    const token = `ses-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      localStorage.setItem(STORAGE_KEYS.SESSION_TOKEN, token);
    } catch {
      // ignore
    }
    return token;
  }

  static setKickReason(reason: string): void {
    try {
      localStorage.setItem(STORAGE_KEYS.KICK_REASON, reason);
    } catch {
      // ignore
    }
  }

  static consumeKickReason(): string | null {
    try {
      const reason = localStorage.getItem(STORAGE_KEYS.KICK_REASON);
      if (reason) {
        localStorage.removeItem(STORAGE_KEYS.KICK_REASON);
      }
      return reason;
    } catch {
      return null;
    }
  }

  private static getCloudConfirmedUserIds(): Set<string> {
    return new Set(this.getItem<string[]>(STORAGE_KEYS.CLOUD_CONFIRMED_USERS, []));
  }

  private static markUserCloudConfirmed(ids: string | string[]): void {
    const list = Array.isArray(ids) ? ids : [ids];
    if (!list.length) return;
    const current = this.getCloudConfirmedUserIds();
    let changed = false;
    list.forEach((id) => {
      if (id && !current.has(id)) {
        current.add(id);
        changed = true;
      }
    });
    if (changed) {
      const bounded = Array.from(current).slice(-3000);
      this.setItem(STORAGE_KEYS.CLOUD_CONFIRMED_USERS, bounded);
    }
  }

  private static markLocalWrite(id: string): void {
    if (!id) return;
    const now = Date.now();
    const map = this.getItem<Record<string, number>>(STORAGE_KEYS.RECENT_WRITES, {});
    const next: Record<string, number> = {};
    for (const [k, ts] of Object.entries(map)) {
      if (k !== id && now - ts < 300_000) {
        next[k] = ts;
      }
    }
    next[id] = now;
    this.setItem(STORAGE_KEYS.RECENT_WRITES, next);
  }

  private static clearLocalWrite(id: string): void {
    if (!id) return;
    const map = this.getItem<Record<string, number>>(STORAGE_KEYS.RECENT_WRITES, {});
    if (id in map) {
      const next = { ...map };
      delete next[id];
      this.setItem(STORAGE_KEYS.RECENT_WRITES, next);
    }
  }

  private static isRecentLocalWrite(id: string, maxAgeMs: number = 60_000): boolean {
    if (!id) return false;
    const map = this.getItem<Record<string, number>>(STORAGE_KEYS.RECENT_WRITES, {});
    const ts = map[id];
    if (!ts) return false;
    return Date.now() - ts < maxAgeMs;
  }

  private static lastCheckInHealBySession = new Map<string, number>();

  /**
   * Persistent Local Student Self-Check-In Ledger:
   * Ensures that once a student clicks "Present" / "Late" / "Excused" on their phone,
   * their check-in record is permanently remembered in localStorage and NEVER wiped out
   * by stale caches or concurrent student check-in race conditions.
   */
  private static saveStudentLocalCheckIn(
    sessionId: string,
    studentId: string,
    record: AttendanceRecord
  ): void {
    if (!sessionId || !studentId || !record) return;
    try {
      const raw = localStorage.getItem('classroom_my_attendance_checkins_v1');
      const map: Record<string, { record: AttendanceRecord; updatedAtMs: number }> = raw
        ? JSON.parse(raw)
        : {};
      map[`${sessionId}:${studentId}`] = {
        record,
        updatedAtMs: Date.now(),
      };
      // Keep ledger bounded to latest 300 entries
      const keys = Object.keys(map);
      if (keys.length > 300) {
        keys.slice(0, keys.length - 300).forEach((k) => delete map[k]);
      }
      localStorage.setItem('classroom_my_attendance_checkins_v1', JSON.stringify(map));
    } catch {
      // ignore
    }
  }

  private static clearStudentLocalCheckIn(sessionId: string, studentId: string): void {
    if (!sessionId || !studentId) return;
    try {
      const raw = localStorage.getItem('classroom_my_attendance_checkins_v1');
      if (!raw) return;
      const map: Record<string, { record: AttendanceRecord; updatedAtMs: number }> =
        JSON.parse(raw);
      const key = `${sessionId}:${studentId}`;
      if (key in map) {
        delete map[key];
        localStorage.setItem('classroom_my_attendance_checkins_v1', JSON.stringify(map));
      }
    } catch {
      // ignore
    }
  }

  private static getStudentLocalCheckIn(
    sessionId: string,
    studentId: string
  ): { record: AttendanceRecord; updatedAtMs: number } | null {
    if (!sessionId || !studentId || typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('classroom_my_attendance_checkins_v1');
      if (!raw) return null;
      const map: Record<string, { record: AttendanceRecord; updatedAtMs: number }> =
        JSON.parse(raw);
      return map[`${sessionId}:${studentId}`] || null;
    } catch {
      return null;
    }
  }

  private static isInitialDemoUserId(id: string): boolean {
    return INITIAL_USERS.some((iu) => iu.id === id);
  }

  /**
   * One-time self-healing recovery for any newly created accounts that were falsely marked as deleted
   * by earlier login/sync false positives, cross-checking against the Audit Log (`USER_CREATED` vs `USER_DELETED`).
   */
  private static selfHealFalselyDeletedNewAccounts(): void {
    if (typeof window === 'undefined') return;
    try {
      if (localStorage.getItem('classroom_self_heal_new_accounts_v3') === 'true') {
        return;
      }
      localStorage.setItem('classroom_self_heal_new_accounts_v3', 'true');
      localStorage.removeItem('classroom_deleted_users_meta_v1');

      const auditLogs = this.getItem<AuditLogEntry[]>(STORAGE_KEYS.AUDIT_LOGS, []);
      const explicitDeletedUserIds = new Set<string>();
      const explicitDeletedUsernames: string[] = [];
      const explicitDeletedEmails: string[] = [];

      // Collect genuinely deleted user IDs/usernames/emails from USER_DELETED audit logs (sorted oldest -> newest)
      const chronologicalLogs = [...auditLogs].sort(
        (a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0)
      );
      const createdUserLogs = new Map<string, AuditLogEntry>();

      for (const log of chronologicalLogs) {
        if (log.actionCode === 'USER_CREATED' && log.targetId) {
          createdUserLogs.set(log.targetId, log);
          explicitDeletedUserIds.delete(log.targetId);
        } else if (log.actionCode === 'USER_DELETED') {
          if (log.targetId) {
            explicitDeletedUserIds.add(log.targetId);
            createdUserLogs.delete(log.targetId);
          }
          const uMatch = (log.targetName || '').match(/\(@([^)]+)\)/);
          if (uMatch && uMatch[1]) {
            explicitDeletedUsernames.push(uMatch[1].trim().toLowerCase());
          }
          const eMatch = (log.details || '').match(/Deleted Email:\s*([^\s|]+)/i);
          if (eMatch && eMatch[1]) {
            explicitDeletedEmails.push(eMatch[1].trim().toLowerCase());
          }
        }
      }

      // Clean false-positive user-* IDs from DELETED_IDS if they were never explicitly deleted via USER_DELETED
      const rawDeletedIds = this.getDeletedIds();
      const cleanedDeletedIds = rawDeletedIds.filter((id) => {
        if (id.startsWith('user-') && !this.isInitialDemoUserId(id)) {
          return explicitDeletedUserIds.has(id);
        }
        return true;
      });
      if (cleanedDeletedIds.length !== rawDeletedIds.length) {
        this.setItem(STORAGE_KEYS.DELETED_IDS, cleanedDeletedIds);
      }

      if (explicitDeletedUsernames.length > 0 || explicitDeletedEmails.length > 0) {
        this.recordDeletedUserMeta(explicitDeletedUsernames, explicitDeletedEmails);
      }

      // Restore any newly created user from USER_CREATED audit log if it was mistakenly purged from STORAGE_KEYS.USERS
      if (createdUserLogs.size > 0) {
        const currentUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, []);
        const currentIds = new Set(currentUsers.map((u) => u.id));
        const currentUsernames = new Set(
          currentUsers.map((u) => (u.username || '').trim().toLowerCase())
        );
        let restoredAny = false;

        createdUserLogs.forEach((log, targetId) => {
          if (currentIds.has(targetId) || explicitDeletedUserIds.has(targetId)) return;
          const nameAndUser = log.targetName || '';
          const uMatch = nameAndUser.match(/^(.*?)\s*\(@([^)]+)\)\s*$/);
          const parsedName = uMatch ? uMatch[1].trim() : nameAndUser.trim();
          const parsedUsername = uMatch ? uMatch[2].trim().toLowerCase() : '';
          if (!parsedName || !parsedUsername || currentUsernames.has(parsedUsername)) return;

          const detailsStr = log.details || '';
          const emailMatch = detailsStr.match(/Email:\s*([^|]+)/i);
          const phoneMatch = detailsStr.match(/Phone:\s*([^|]+)/i);
          const titleMatch = detailsStr.match(/အလုပ်အကိုင်\/ပညာအရည်အချင်း:\s*([^|]+)/i);
          const parsedEmail = emailMatch
            ? emailMatch[1].trim().toLowerCase()
            : `${parsedUsername}@swanarh.edu`;
          const parsedPhone = phoneMatch ? phoneMatch[1].trim() : '+95 9 000 000000';
          const parsedTitle = titleMatch ? titleMatch[1].trim() : undefined;
          const parsedRole: UserRole = targetId.startsWith('user-admin-')
            ? 'admin'
            : targetId.startsWith('user-co_admin-')
            ? 'co_admin'
            : 'student';
          const defaultPwd =
            parsedRole === 'admin'
              ? 'admin123'
              : parsedRole === 'co_admin'
              ? 'coadmin123'
              : 'student123';

          const restoredUser: User = {
            id: targetId,
            name: parsedName,
            username: parsedUsername,
            email: parsedEmail,
            password: encryptPassword(defaultPwd, parsedRole, targetId),
            phone: parsedPhone,
            role: parsedRole,
            avatar: parsedRole === 'admin' ? DEFAULT_AVATAR_SVG : '',
            title: parsedTitle,
            gender: 'male',
          };

          currentUsers.push(restoredUser);
          currentIds.add(targetId);
          currentUsernames.add(parsedUsername);
          this.unmarkDeletedId(targetId);
          this.unmarkDeletedUserMeta(parsedUsername, parsedEmail);
          this.markLocalWrite(targetId);
          restoredAny = true;

          try {
            SupabaseService.upsertProfile(restoredUser, true).catch(() => {});
          } catch {
            // ignore
          }
        });

        if (restoredAny) {
          this.setItem(STORAGE_KEYS.USERS, currentUsers);
        }
      }
    } catch {
      // ignore
    }
  }

  // Init default storage (Non-destructive: preserves live user data across all future AI Studio updates)
  static init(): void {
    if (this.isInitialized) return;
    this.isInitialized = true;

    // Restore full classroom data and clear any stale deletion blacklists
    try {
      this.LIVE_CLOUD_ONLY_KEYS.forEach((liveKey) => {
        localStorage.removeItem(liveKey);
      });
      if (localStorage.getItem('classroom_os_full_cloud_restore_v7') !== 'true') {
        localStorage.setItem('classroom_os_full_cloud_restore_v7', 'true');
        localStorage.removeItem(STORAGE_KEYS.DELETED_IDS);
        localStorage.removeItem(STORAGE_KEYS.DELETED_USERS_META);
        localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIRMED_ATTENDANCE);
        localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIRMED_POSTS);
        localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIRMED_USERS);
        this.purgedRemoteIds.clear();
      }
    } catch {
      // ignore
    }

    this.unmarkDeletedId('course-1793601039644');
    this.unmarkDeletedId('course-1793953578571');
    this.selfHealFalselyDeletedNewAccounts();
    const isCloudSynced = localStorage.getItem(STORAGE_KEYS.CLOUD_SYNCED) === 'true';
    const isSanitizedV3 = localStorage.getItem('classroom_init_sanitized_v3') === 'true';
    const deletedSet = new Set(this.getDeletedIds());
    deletedSet.delete('course-1793601039644');
    deletedSet.delete('course-1793953578571');
    const deletedMeta = this.getDeletedUsersMeta();

    if (!localStorage.getItem(STORAGE_KEYS.USERS)) {
      this.setItem(
        STORAGE_KEYS.USERS,
        INITIAL_USERS.filter((u) => !this.isUserDeleted(u, deletedSet, deletedMeta)).map((u) => ({
          ...u,
          avatar: u.role !== 'admin' ? '' : u.avatar,
          password: encryptPassword(u.password, u.role, u.id),
        }))
      );
    } else if (!isSanitizedV3) {
      // Ensure existing local student and co_admin accounts never retain any profile photo,
      // purge any deleted accounts, and encrypt any legacy plaintext passwords into ENC_V1 ciphertext locally
      // (Never push local users to Supabase on startup before pullFromSupabase runs so deleted accounts never resurrect!)
      const existingUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, []);
      let usersChanged = false;
      const filteredExisting = existingUsers.filter((u) => {
        if (this.isUserDeleted(u, deletedSet, deletedMeta)) {
          usersChanged = true;
          return false;
        }
        return true;
      });
      const sanitizedUsers = filteredExisting.map((u) => {
        const shouldStripAvatar = u.role !== 'admin' && Boolean(u.avatar);
        const needsEncryption = !isEncryptedPassword(u.password);
        if (shouldStripAvatar || needsEncryption) {
          usersChanged = true;
          return {
            ...u,
            avatar: u.role !== 'admin' ? '' : u.avatar,
            password: encryptPassword(u.password, u.role, u.id),
          };
        }
        return u;
      });
      if (usersChanged) {
        this.setItem(STORAGE_KEYS.USERS, sanitizedUsers);
      }
    }
    const existingCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, []);
    const legacyDemoCourseIds = new Set(['course-web-arch', 'course-data-sci', 'course-cyber-sec']);
    const validExistingCourses = Array.isArray(existingCourses)
      ? existingCourses.filter((c) => c && c.id && !legacyDemoCourseIds.has(c.id) && !deletedSet.has(c.id))
      : [];
    const hasJtB10 = validExistingCourses.some((c) => c.id === 'course-1793601039644');
    const hasAgri2026 = validExistingCourses.some((c) => c.id === 'course-1793953578571');
    if (validExistingCourses.length === 0 || !hasJtB10 || !hasAgri2026) {
      const mergedInitialMap = new Map<string, Course>();
      INITIAL_COURSES.forEach((ic) => {
        if (!deletedSet.has(ic.id)) {
          mergedInitialMap.set(ic.id, ic);
        }
      });
      validExistingCourses.forEach((ec) => {
        mergedInitialMap.set(ec.id, ec);
      });
      this.setItem(
        STORAGE_KEYS.COURSES,
        this.sortCoursesByCustomOrder(Array.from(mergedInitialMap.values()))
      );
    }
    if (!localStorage.getItem(STORAGE_KEYS.POSTS)) {
      this.setItem(
        STORAGE_KEYS.POSTS,
        isCloudSynced ? [] : INITIAL_POSTS.filter((p) => !deletedSet.has(p.id))
      );
    } else if (!isSanitizedV3) {
      // Remove legacy demo scheduled post-103 if present so it never loops notifications
      const existingPosts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, []);
      if (existingPosts.some((p) => p.id === 'post-103')) {
        this.setItem(
          STORAGE_KEYS.POSTS,
          existingPosts.filter((p) => p.id !== 'post-103')
        );
      }
    }
    if (!isSanitizedV3) {
      try {
        localStorage.setItem('classroom_init_sanitized_v3', 'true');
      } catch {
        // ignore
      }
    }
    if (!localStorage.getItem(STORAGE_KEYS.ASSIGNMENTS)) {
      this.setItem(
        STORAGE_KEYS.ASSIGNMENTS,
        isCloudSynced ? [] : INITIAL_ASSIGNMENTS.filter((a) => !deletedSet.has(a.id))
      );
    }
    if (!localStorage.getItem(STORAGE_KEYS.SUBMISSIONS)) {
      this.setItem(
        STORAGE_KEYS.SUBMISSIONS,
        isCloudSynced ? [] : INITIAL_SUBMISSIONS.filter((s) => !deletedSet.has(s.id))
      );
    }
    if (!localStorage.getItem(STORAGE_KEYS.QUIZZES)) {
      this.setItem(
        STORAGE_KEYS.QUIZZES,
        isCloudSynced ? [] : INITIAL_QUIZZES.filter((q) => !deletedSet.has(q.id))
      );
    }
    if (!localStorage.getItem(STORAGE_KEYS.QUIZ_SUBMISSIONS)) {
      this.setItem(
        STORAGE_KEYS.QUIZ_SUBMISSIONS,
        isCloudSynced ? [] : INITIAL_QUIZ_SUBMISSIONS.filter((qs) => !deletedSet.has(qs.id))
      );
    }
    if (!localStorage.getItem(STORAGE_KEYS.PROGRESS)) {
      this.setItem(STORAGE_KEYS.PROGRESS, isCloudSynced ? [] : INITIAL_PROGRESS);
    }
    if (!localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS)) {
      this.setItem(STORAGE_KEYS.NOTIFICATIONS, isCloudSynced ? [] : INITIAL_NOTIFICATIONS);
    }
    if (!localStorage.getItem(STORAGE_KEYS.ATTENDANCE)) {
      this.setItem(
        STORAGE_KEYS.ATTENDANCE,
        isCloudSynced ? [] : INITIAL_ATTENDANCE_SESSIONS.filter((att) => !deletedSet.has(att.id))
      );
    }
    if (!localStorage.getItem(STORAGE_KEYS.SECURITY_SETTINGS)) {
      const defaultSec: SecuritySettings = {
        textProtectionEnabled: true,
        dynamicWatermarkEnabled: true,
        watermarkOpacity: 0.22,
        domainRestriction: 'www.swanarhclassroom.online',
      };
      this.setItem(STORAGE_KEYS.SECURITY_SETTINGS, defaultSec);
    }
    if (!localStorage.getItem(STORAGE_KEYS.AUDIT_LOGS)) {
      const baseMs = Date.now();
      const seedLogs: AuditLogEntry[] = [
        {
          id: `audit-seed-1`,
          actorId: 'user-admin-1',
          actorName: 'Dr. Kyaw Swar',
          actorUsername: 'kyawswar.admin',
          actorRole: 'admin',
          actorAvatar: DEFAULT_AVATAR_SVG,
          category: 'security',
          actionCode: 'SECURITY_AUDIT_INITIALIZED',
          actionLabel: 'လုံခြုံရေး မှတ်တမ်းစနစ် စတင်ဖွင့်လှစ်ခြင်း (Audit System Active)',
          severity: 'info',
          targetType: 'system',
          targetName: 'Classroom OS Security Engine',
          summary:
            'Admin နှင့် Co-Admin လုပ်ဆောင်ချက် အားလုံးကို အလိုအလျောက် မှတ်တမ်းတင်သည့် Security Audit Log စနစ် စတင်အလုပ်လုပ်နေပါသည်။',
          details:
            'Tracks User Creation/Deletion, Password Resets, Classroom Edits/Reordering, Post Publishing/Deletion, and Attendance Actions in real time.',
          deviceId: this.getDeviceId(),
          createdAt: new Date(baseMs - 3600_000).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
          createdAtMs: baseMs - 3600_000,
        },
      ];
      this.setItem(STORAGE_KEYS.AUDIT_LOGS, seedLogs);
    }
    // Initialize persistent device ID & theme
    this.getDeviceId();
    this.setTheme(this.getTheme());
  }

  // ============================================================================
  // Security Audit Log Engine (Primary Admin Oversight of Admin & Co-Admin Actions)
  // ============================================================================

  static recordAuditLog(params: {
    actor?: User | null;
    category: AuditLogCategory;
    actionCode: string;
    actionLabel: string;
    severity?: AuditLogSeverity;
    targetType?: AuditLogEntry['targetType'];
    targetId?: string;
    targetName?: string;
    courseId?: string;
    courseCode?: string;
    courseTitle?: string;
    summary: string;
    details?: string;
  }): AuditLogEntry | null {
    const actor = params.actor || this.getCurrentUser();
    if (!actor || (actor.role !== 'admin' && actor.role !== 'co_admin')) {
      return null;
    }

    const nowMs = Date.now();
    const formattedTime = new Date(nowMs).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });

    const entry: AuditLogEntry = {
      id: `audit-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
      actorId: actor.id,
      actorName: actor.name,
      actorUsername: actor.username,
      actorRole: actor.role,
      category: params.category,
      actionCode: params.actionCode,
      actionLabel: params.actionLabel,
      severity: params.severity || 'info',
      targetType: params.targetType,
      targetId: params.targetId,
      targetName: params.targetName,
      courseId: params.courseId,
      courseCode: params.courseCode,
      courseTitle: params.courseTitle,
      summary: params.summary,
      details: params.details,
      deviceId: this.getDeviceId(),
      createdAt: formattedTime,
      createdAtMs: nowMs,
    };

    // Automatically purge any audit logs older than 2 days (48 hours) before storing
    this.purgeExpiredAuditLogs(false);

    const existing = this.getItem<AuditLogEntry[]>(STORAGE_KEYS.AUDIT_LOGS, []);
    // Keep up to 600 most recent audit log entries within the 2-day retention window sorted newest-first
    const updated = [
      entry,
      ...existing.filter((e) => e.id !== entry.id && nowMs - (e.createdAtMs || nowMs) < AUDIT_LOG_TTL_MS),
    ]
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
      .slice(0, 600);

    this.setItem(STORAGE_KEYS.AUDIT_LOGS, updated);

    // Sync immediately to Supabase in the background so Primary Admin sees it on all devices
    try {
      SupabaseService.upsertAuditLogs([entry]).catch(() => {});
    } catch {
      // ignore
    }

    return entry;
  }

  /**
   * Background Auto-Delete: Purges any Security Audit Logs older than 2 days (48 hours)
   * from both LocalStorage and Supabase SQL database automatically.
   */
  static purgeExpiredAuditLogs(forceCloudCleanup: boolean = false): boolean {
    const logs = this.getItem<AuditLogEntry[]>(STORAGE_KEYS.AUDIT_LOGS, []);
    const now = Date.now();
    const expiredIds: string[] = [];
    const activeLogs: AuditLogEntry[] = [];
    let mutated = false;

    for (const log of logs) {
      let createdMs = log.createdAtMs;
      if (!createdMs) {
        createdMs = this.extractTimestampFromId(log.id) || now;
        mutated = true;
      }

      if (now - createdMs >= AUDIT_LOG_TTL_MS) {
        expiredIds.push(log.id);
        mutated = true;
      } else {
        activeLogs.push(
          log.createdAtMs === createdMs ? log : { ...log, createdAtMs: createdMs }
        );
      }
    }

    if (mutated) {
      this.setItem(STORAGE_KEYS.AUDIT_LOGS, activeLogs);
    }

    const currentActor = this.getCurrentUser();
    const isInstructorActor =
      currentActor?.role === 'admin' || currentActor?.role === 'co_admin';
    if (isInstructorActor && (expiredIds.length > 0 || forceCloudCleanup)) {
      try {
        SupabaseService.purgeExpiredAuditLogs(expiredIds, forceCloudCleanup).catch(() => {});
      } catch {
        // ignore
      }
    }

    return expiredIds.length > 0;
  }

  static getAuditLogs(): AuditLogEntry[] {
    this.purgeExpiredAuditLogs(false);
    const now = Date.now();
    const logs = this.getItem<AuditLogEntry[]>(STORAGE_KEYS.AUDIT_LOGS, []);
    return logs
      .filter((l) => now - (l.createdAtMs || now) < AUDIT_LOG_TTL_MS)
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  }

  static async syncAuditLogsFromCloud(): Promise<AuditLogEntry[]> {
    try {
      this.purgeExpiredAuditLogs(false);
      const remoteLogs = await SupabaseService.getRemoteAuditLogs(250);
      if (remoteLogs && remoteLogs.length > 0) {
        const now = Date.now();
        const localLogs = this.getItem<AuditLogEntry[]>(STORAGE_KEYS.AUDIT_LOGS, []);
        const map = new Map<string, AuditLogEntry>();
        localLogs.forEach((l) => {
          if (now - (l.createdAtMs || now) < AUDIT_LOG_TTL_MS) {
            map.set(l.id, l);
          }
        });
        remoteLogs.forEach((rl) => {
          if (now - (rl.createdAtMs || now) < AUDIT_LOG_TTL_MS) {
            map.set(rl.id, rl);
          }
        });
        const merged = Array.from(map.values())
          .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
          .slice(0, 600);
        this.setItem(STORAGE_KEYS.AUDIT_LOGS, merged);
        return merged;
      }
    } catch {
      // ignore
    }
    return this.getAuditLogs();
  }

  static async clearAuditLogs(currentUser: User): Promise<{ success: boolean; error?: string }> {
    if (!currentUser || currentUser.role !== 'admin') {
      return {
        success: false,
        error: 'ခွင့်ပြုချက် မရှိပါ: Primary Admin သာလျှင် Security Audit Log မှတ်တမ်းများကို ရှင်းလင်းခွင့်ရှိပါသည်။',
      };
    }

    await SupabaseService.clearRemoteAuditLogs();
    this.setItem(STORAGE_KEYS.AUDIT_LOGS, []);

    this.recordAuditLog({
      actor: currentUser,
      category: 'security',
      actionCode: 'AUDIT_LOG_CLEARED',
      actionLabel: 'မှတ်တမ်းဟောင်းများ ရှင်းလင်းခြင်း (Audit Log Cleared)',
      severity: 'warning',
      targetType: 'system',
      targetName: 'Security Audit Log',
      summary: `Primary Admin ${currentUser.name} (@${currentUser.username}) မှ Audit Log မှတ်တမ်းဟောင်းများကို ရှင်းလင်းခဲ့ပါသည်။`,
    });

    return { success: true };
  }

  static downloadAuditLogsCSV(customLogs?: AuditLogEntry[]): {
    success: boolean;
    filename?: string;
    rowCount: number;
  } {
    const logs = customLogs || this.getAuditLogs();

    const escapeCsv = (val: string | number | undefined) => {
      let str = String(val ?? '');
      if (/^[=+\-\t\r]/.test(str)) {
        str = `'${str}`;
      }
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const headers = [
      'Timestamp',
      'Actor Name',
      'Actor Username',
      'Actor Role',
      'Category',
      'Action Code',
      'Action Label',
      'Severity',
      'Classroom / Course',
      'Target Item',
      'Summary (လုပ်ဆောင်ချက် အကျဉ်းချုပ်)',
      'Details (အသေးစိတ်)',
      'Device ID',
    ];

    const rows = logs.map((l) =>
      [
        l.createdAt,
        l.actorName,
        `@${l.actorUsername}`,
        l.actorRole === 'admin' ? 'Primary Admin' : 'Co-Admin',
        l.category.toUpperCase(),
        l.actionCode,
        l.actionLabel,
        l.severity.toUpperCase(),
        l.courseCode ? `${l.courseCode} — ${l.courseTitle || ''}` : l.courseTitle || 'Global / System',
        l.targetName || '—',
        l.summary,
        l.details || '—',
        l.deviceId || '—',
      ].map(escapeCsv)
    );

    const csvContent =
      '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `SwanArh_Security_Audit_Log_${dateStamp}.csv`;

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return {
      success: true,
      filename,
      rowCount: logs.length,
    };
  }

  // Theme Management
  static getTheme(): 'light' | 'dark' {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME);
    if (saved === 'dark' || saved === 'light') return saved;
    if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  }

  static setTheme(theme: 'light' | 'dark'): void {
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, theme);
      if (typeof document !== 'undefined') {
        if (theme === 'dark') {
          document.documentElement.classList.add('dark');
        } else {
          document.documentElement.classList.remove('dark');
        }
      }
    } catch {
      // ignore
    }
  }

  // Reset database to initial state (Restricted to Primary Admin)
  static resetAll(): void {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || currentLogged.role !== 'admin') {
      return;
    }
    this.memoryCache.clear();
    localStorage.clear();
    this.init();
  }

  // Security Settings
  static getSecuritySettings(): SecuritySettings {
    return this.getItem<SecuritySettings>(STORAGE_KEYS.SECURITY_SETTINGS, {
      textProtectionEnabled: true,
      dynamicWatermarkEnabled: true,
      watermarkOpacity: 0.22,
      domainRestriction: typeof window !== 'undefined' ? window.location.host : 'www.swanarhclassroom.online',
    });
  }

  static updateSecuritySettings(settings: Partial<SecuritySettings>): SecuritySettings {
    const currentLogged = this.getCurrentUser();
    const current = this.getSecuritySettings();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return current;
    }
    const updated = { ...current, ...settings };
    this.setItem(STORAGE_KEYS.SECURITY_SETTINGS, updated);
    this.recordAuditLog({
      actor: currentLogged,
      category: 'security',
      actionCode: 'SECURITY_SETTINGS_UPDATED',
      actionLabel: 'ဗီဒီယိုနှင့် လုံခြုံရေး Setting ပြင်ဆင်ခြင်း (Security Settings Updated)',
      severity: 'warning',
      targetType: 'system',
      targetName: 'Video & Content Protection',
      summary: `ဗီဒီယို Watermark နှင့် Content Protection လုံခြုံရေး သတ်မှတ်ချက်များကို ပြောင်းလဲခဲ့ပါသည်။`,
      details: `Text Protection: ${updated.textProtectionEnabled ? 'ON' : 'OFF'} | Dynamic Watermark: ${updated.dynamicWatermarkEnabled ? 'ON' : 'OFF'} (${Math.round(updated.watermarkOpacity * 100)}%)`,
    });
    return updated;
  }

  // Rate Limiting (Sliding Window Algorithm)
  static checkRateLimit(
    actionKey: string,
    userId: string,
    limit: number = 8,
    windowSeconds: number = 60
  ): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
    const now = Date.now();
    const windowMs = windowSeconds * 1000;
    const bucketKey = `${actionKey}:${userId}`;
    const allBuckets = this.getItem<Record<string, number[]>>(STORAGE_KEYS.RATE_LIMITS, {});

    const history = (allBuckets[bucketKey] || []).filter((timestamp) => now - timestamp < windowMs);

    if (history.length >= limit) {
      const oldestInWindow = history[0];
      const retryAfterSeconds = Math.ceil((oldestInWindow + windowMs - now) / 1000);
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    // Add current timestamp and save
    history.push(now);
    allBuckets[bucketKey] = history;
    this.setItem(STORAGE_KEYS.RATE_LIMITS, allBuckets);

    return {
      allowed: true,
      remaining: limit - history.length,
      retryAfterSeconds: 0,
    };
  }

  // Current User & Authentication (Protected by HMAC-SHA256 Session Integrity Seal)
  static getCurrentUser(): User | null {
    this.init();
    const storedUser = this.getItem<User | null>(STORAGE_KEYS.CURRENT_USER, null);
    if (!storedUser || !storedUser.id) return null;

    // Ensure the actively logged-in user's ID, username, and email are never blocked by stale deletion markers
    this.unmarkDeletedId(storedUser.id);
    this.unmarkDeletedUserMeta(storedUser.username, storedUser.email);

    let storedSeal = '';
    try {
      storedSeal = localStorage.getItem(STORAGE_KEYS.SESSION_SEAL) || '';
    } catch {
      // ignore storage read error
    }

    const storedUserSealValid =
      Boolean(storedSeal) &&
      (verifySessionIntegritySeal(
        storedUser.id,
        storedUser.role,
        storedUser.username,
        storedSeal
      ) ||
        verifySessionIntegritySeal(
          storedUser.id,
          storedUser.role,
          (storedUser.username || '').trim().toLowerCase(),
          storedSeal
        ));

    // Look up the user in the local directory (comparing role + id/username/email)
    const allUsers = this.getAllUsers();
    const storedUName = (storedUser.username || '').trim().replace(/^@+/, '').toLowerCase();
    const storedEmail = (storedUser.email || '').trim().toLowerCase();

    let freshUser =
      allUsers.find((u) => u.id === storedUser.id && u.role === storedUser.role) ||
      allUsers.find((u) => {
        if (u.role !== storedUser.role) return false;
        const uName = (u.username || '').trim().replace(/^@+/, '').toLowerCase();
        const uEmail = (u.email || '').trim().toLowerCase();
        if (storedUName && storedUName !== 'user' && uName === storedUName) return true;
        if (storedEmail && uEmail === storedEmail) return true;
        return false;
      }) ||
      allUsers.find((u) => u.id === storedUser.id);

    // Self-heal: if storedUser exists in CURRENT_USER (meaning the user did NOT click Logout and was NOT kicked via forceLocalLogoutWithReason),
    // but was temporarily filtered or missing from STORAGE_KEYS.USERS during a page refresh or Update App & Sync pass, restore storedUser!
    if (!freshUser) {
      const rawUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
      const existingRaw = rawUsers.find((u) => u.id === storedUser.id);
      const restoredUser: User = existingRaw
        ? { ...existingRaw, ...storedUser, role: existingRaw.role || storedUser.role }
        : { ...storedUser };
      const nextUsers = existingRaw
        ? rawUsers.map((u) => (u.id === storedUser.id ? restoredUser : u))
        : [...rawUsers, restoredUser];
      this.setItem(STORAGE_KEYS.USERS, nextUsers);
      freshUser = restoredUser;
    }

    // Security check: if storedUser's role in localStorage was tampered with in DevTools to differ from the authoritative user directory record
    if (storedUser.role !== freshUser.role) {
      this.memoryCache.delete(STORAGE_KEYS.CURRENT_USER);
      try {
        localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
        localStorage.removeItem(STORAGE_KEYS.SESSION_SEAL);
      } catch {
        // ignore
      }
      return null;
    }

    const freshUserSealValid =
      Boolean(storedSeal) &&
      (verifySessionIntegritySeal(
        freshUser.id,
        freshUser.role,
        freshUser.username,
        storedSeal
      ) ||
        verifySessionIntegritySeal(
          freshUser.id,
          freshUser.role,
          (freshUser.username || '').trim().toLowerCase(),
          storedSeal
        ));

    // Keep CURRENT_USER and SESSION_SEAL aligned if freshUser had its canonical ID or username normalized during cloud sync,
    // or if SESSION_SEAL was missing/evicted while CURRENT_USER is valid and matches freshUser.role.
    if (
      !freshUserSealValid ||
      !storedUserSealValid ||
      freshUser.id !== storedUser.id ||
      freshUser.username !== storedUser.username
    ) {
      const { password: _p, ...safeSessionUser } = freshUser;
      this.setItem(STORAGE_KEYS.CURRENT_USER, safeSessionUser);
      const refreshedSeal = computeSessionIntegritySeal(
        freshUser.id,
        freshUser.role,
        freshUser.username
      );
      this.setItem(STORAGE_KEYS.SESSION_SEAL, refreshedSeal);
      try {
        localStorage.setItem(STORAGE_KEYS.SESSION_SEAL, refreshedSeal);
      } catch {
        // ignore
      }
    }

    const { password: _pwd, ...safeUser } = freshUser;
    return safeUser;
  }

  static setCurrentUser(user: User | null): void {
    if (user === null) {
      this.memoryCache.delete(STORAGE_KEYS.CURRENT_USER);
      this.memoryCache.delete(STORAGE_KEYS.SESSION_SEAL);
      try {
        localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
        localStorage.removeItem(STORAGE_KEYS.SESSION_SEAL);
      } catch {
        // ignore
      }
    } else {
      this.unmarkDeletedId(user.id);
      this.unmarkDeletedUserMeta(user.username, user.email);
      const { password: _pwd, ...safeSessionUser } = user;
      this.setItem(STORAGE_KEYS.CURRENT_USER, safeSessionUser);
      const seal = computeSessionIntegritySeal(user.id, user.role, user.username);
      this.setItem(STORAGE_KEYS.SESSION_SEAL, seal);
      try {
        localStorage.setItem(STORAGE_KEYS.SESSION_SEAL, seal);
      } catch {
        // ignore
      }
    }
  }

  static logout(): void {
    const storedUser = this.getItem<User | null>(STORAGE_KEYS.CURRENT_USER, null);
    this.memoryCache.delete(STORAGE_KEYS.CURRENT_USER);
    this.memoryCache.delete(STORAGE_KEYS.SESSION_SEAL);
    try {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
      localStorage.removeItem(STORAGE_KEYS.SESSION_TOKEN);
      localStorage.removeItem(STORAGE_KEYS.SESSION_SEAL);
    } catch {
      // ignore
    }

    // Only mark activeDeviceId as LOGGED_OUT for student accounts (since Admin/Co-Admin can be active on multiple devices simultaneously)
    if (storedUser && storedUser.role === 'student') {
      const allUsers = this.getAllUsers();
      const idx = allUsers.findIndex((u) => u.id === storedUser.id);
      const baseUser = idx >= 0 ? allUsers[idx] : storedUser;
      const unlockedUser: User = {
        ...baseUser,
        avatar: '',
        activeDeviceId: 'LOGGED_OUT',
        activeSessionToken: '',
        sessionUpdatedAtMs: Date.now(),
      };
      if (idx >= 0) {
        allUsers[idx] = unlockedUser;
        this.setItem(STORAGE_KEYS.USERS, allUsers);
      }
      this.markLocalWrite(unlockedUser.id);
      try {
        SupabaseService.upsertProfile(unlockedUser, false, {
          silentRealtime: true,
          sessionLockOnly: true,
        }).catch(() => {});
      } catch {
        // ignore
      }
    }
    SupabaseService.pauseRealtimeConnection();
  }

  private static forceLocalLogoutWithReason(reason: string): void {
    this.memoryCache.delete(STORAGE_KEYS.CURRENT_USER);
    this.memoryCache.delete(STORAGE_KEYS.SESSION_SEAL);
    try {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
      localStorage.removeItem(STORAGE_KEYS.SESSION_TOKEN);
      localStorage.removeItem(STORAGE_KEYS.SESSION_SEAL);
    } catch {
      // ignore
    }
    this.setKickReason(reason);
  }

  private static normalizeLoginIdentifier(raw: string): {
    cleanId: string;
    compactId: string;
    idLocalPart: string;
    alphaNumId: string;
  } {
    const cleanId = (raw || '')
      .normalize('NFC')
      .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
      .replace(/^(🔑\s*|📧\s*|👤\s*)?(username|user\s*id|email|e-mail|mail|id)\s*[:：=\-]\s*/i, '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase();
    const compactId = cleanId.replace(/\s+/g, '');
    const idLocalPart = compactId.includes('@') ? compactId.split('@')[0].trim() : compactId;
    const alphaNumId = idLocalPart.replace(/[^a-z0-9\u1000-\u109f]/g, '');
    return { cleanId, compactId, idLocalPart, alphaNumId };
  }

  private static normalizeLoginPassword(raw: string): string {
    return (raw || '')
      .normalize('NFC')
      .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
      .replace(/^(🔒\s*)?(password|စကားဝှက်|လျှို့ဝှက်နံပါတ်)\s*[:：=\-]\s*/i, '')
      .trim();
  }

  static getRoleMismatchError(actualRole: UserRole, expectedRole: UserRole): string {
    const expectedLabel =
      expectedRole === 'admin'
        ? 'Admin (ဆရာ)'
        : expectedRole === 'co_admin'
        ? 'Co-Admin (တွဲဖက်ဆရာ)'
        : 'Student (ကျောင်းသား)';
    if (actualRole === 'admin') {
      return `🚫 ဝင်ရောက်ခွင့် မပြုပါ: ဤအကောင့်သည် Primary Admin (ဆရာ) အကောင့် ဖြစ်ပါသည်။ ${expectedLabel} နေရာမှ ဝင်ရောက်၍ မရပါ။ ကျေးဇူးပြု၍ အပေါ်ရှိ "Admin" Tab ကို ရွေးချယ်ပြီးမှ ဝင်ရောက်ပါ။`;
    }
    if (actualRole === 'co_admin') {
      return `🚫 ဝင်ရောက်ခွင့် မပြုပါ: ဤအကောင့်သည် Co-Admin (တွဲဖက်ဆရာ) အကောင့် ဖြစ်ပါသည်။ ${expectedLabel} နေရာမှ ဝင်ရောက်၍ မရပါ။ ကျေးဇူးပြု၍ အပေါ်ရှိ "Co-Admin" Tab ကို ရွေးချယ်ပြီးမှ ဝင်ရောက်ပါ။`;
    }
    return `🚫 ဝင်ရောက်ခွင့် မပြုပါ: ဤအကောင့်သည် ကျောင်းသား (Student) အကောင့် ဖြစ်ပါသည်။ ${expectedLabel} နေရာမှ လုံးဝ ဝင်ရောက်ခွင့် မရှိပါ။ ကျေးဇူးပြု၍ အပေါ်ရှိ "Student" Tab ကို ရွေးချယ်ပြီးမှ ဝင်ရောက်ပါ။`;
  }

  private static checkPasswordForUser(user: User, cleanPwd: string): boolean {
    if (!cleanPwd) return false;
    const effectiveEncryptedPwd = this.resolveStoredEncryptedPasswordForUser(user);
    if (!effectiveEncryptedPwd || !effectiveEncryptedPwd.trim()) {
      return cleanPwd.length >= 3;
    }
    if (verifyPassword(cleanPwd, effectiveEncryptedPwd, user.role)) {
      return true;
    }
    const normalizedPwd = cleanPwd
      .normalize('NFC')
      .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
      .trim();
    if (normalizedPwd && verifyPassword(normalizedPwd, effectiveEncryptedPwd, user.role)) {
      return true;
    }
    if (
      (user.mustChangePassword || !user.passwordChangedAt) &&
      cleanPwd === getDefaultPasswordForRole(user.role)
    ) {
      return true;
    }
    return false;
  }

  private static verifyCredentialsOnly(
    identifier: string,
    password: string,
    expectedRole?: UserRole
  ): { user: User | null; error?: string } {
    this.init();

    const { cleanId, compactId, idLocalPart } = this.normalizeLoginIdentifier(identifier);
    const cleanPwd = this.normalizeLoginPassword(password);

    if (!cleanId || !compactId || !cleanPwd) {
      return {
        user: null,
        error: 'Username သို့မဟုတ် Email နှင့် Password ပြည့်စုံစွာ ရိုက်ထည့်ပေးပါ။',
      };
    }

    const allUsers = this.getAllUsers();
    const isEmailInput = compactId.includes('@');
    const candidateSet = new Set<User>();

    for (const u of allUsers) {
      const uName = (u.username || '')
        .normalize('NFC')
        .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
        .trim()
        .replace(/^@+/, '')
        .replace(/\s+/g, '')
        .toLowerCase();
      const uEmail = (u.email || '')
        .normalize('NFC')
        .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
        .trim()
        .replace(/\s+/g, '')
        .toLowerCase();
      const uEmailLocal = uEmail.includes('@') ? uEmail.split('@')[0].trim() : '';
      if (isEmailInput) {
        if (
          uEmail === cleanId ||
          uEmail === compactId ||
          (idLocalPart && (uName === idLocalPart || uEmailLocal === idLocalPart))
        ) {
          candidateSet.add(u);
        }
      } else {
        if (uName === cleanId || uName === compactId || uEmailLocal === compactId || uEmail === compactId) {
          candidateSet.add(u);
        }
      }
    }

    const genericAuthError =
      'Username သို့မဟုတ် Email နှင့် Password မှားယွင်းနေပါသည်။ ကျေးဇူးပြု၍ ပြန်လည်စစ်ဆေးပြီး ဝင်ရောက်ပါ။ (Invalid username/email or password)';

    const candidates = Array.from(candidateSet);
    if (candidates.length === 0) {
      return {
        user: null,
        error: genericAuthError,
      };
    }

    const roleMatchedCandidates = expectedRole
      ? candidates.filter((u) => u.role === expectedRole)
      : candidates;

    // 1. Strictly verify candidates that match the selected role tab
    for (const candidate of roleMatchedCandidates) {
      if (this.checkPasswordForUser(candidate, cleanPwd)) {
        return { user: candidate };
      }
    }

    // 1b. If a roleMatchedCandidate exists in raw local storage with a more recent password (e.g. before cloud sync completed), check it too
    if (roleMatchedCandidates.length > 0) {
      const rawUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
      for (const candidate of roleMatchedCandidates) {
        const rawMatch = rawUsers.find(
          (ru) =>
            ru.role === candidate.role &&
            (ru.id === candidate.id ||
              (ru.username &&
                candidate.username &&
                ru.username.trim().toLowerCase() === candidate.username.trim().toLowerCase()) ||
              (ru.email &&
                candidate.email &&
                ru.email.trim().toLowerCase() === candidate.email.trim().toLowerCase()))
        );
        if (rawMatch && rawMatch.password && this.checkPasswordForUser(rawMatch, cleanPwd)) {
          const syncedCandidate: User = { ...candidate, password: rawMatch.password };
          return { user: syncedCandidate };
        }
      }
    }

    // 2. Strict Role Tab Isolation:
    // If an expectedRole tab (Student, Co-Admin, or Admin) was selected and the account belongs to a DIFFERENT role,
    // NEVER allow cross-role login! Immediately block and return the explicit role mismatch error.
    if (expectedRole) {
      for (const candidate of candidates) {
        if (candidate.role !== expectedRole && this.checkPasswordForUser(candidate, cleanPwd)) {
          return {
            user: null,
            error: this.getRoleMismatchError(candidate.role, expectedRole),
          };
        }
      }
      if (roleMatchedCandidates.length === 0 && candidates.length > 0) {
        return {
          user: null,
          error: this.getRoleMismatchError(candidates[0].role, expectedRole),
        };
      }
    }

    return {
      user: null,
      error: genericAuthError,
    };
  }

  /**
   * Phase 4 Security: Synchronous client-side password decryption remains disabled
   * so legacy UI callers can never leak passwords or overwrite real passwords with bullets.
   */
  static getDecryptedPassword(_user: User): string {
    return '••••••••';
  }

  /**
   * Strictly verifies that the current logged-in session belongs to a genuine Primary Admin
   * (role === 'admin' AND valid HMAC session integrity seal AND matches authoritative user directory).
   */
  private static isVerifiedPrimaryAdmin(actor: User | null): boolean {
    if (!actor || actor.role !== 'admin') return false;
    const storedSeal =
      this.getItem<string | null>(STORAGE_KEYS.SESSION_SEAL, null) ||
      (typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.SESSION_SEAL) : null);
    const sealValid =
      Boolean(storedSeal) &&
      (verifySessionIntegritySeal(actor.id, actor.role, actor.username, storedSeal) ||
        verifySessionIntegritySeal(
          actor.id,
          actor.role,
          (actor.username || '').trim().toLowerCase(),
          storedSeal
        ));
    if (!sealValid) return false;
    const dirRecord = this.getAllUsers().find((u) => u.id === actor.id);
    return !dirRecord || dirRecord.role === 'admin';
  }

  /**
   * Primary Admin-ONLY on-demand password reveal for Co-Admin, Student, or own Admin accounts.
   * - Co-Admins and Students are strictly rejected.
   * - Prefers server-side decryption via `classroom-admin` Edge Function (`reveal_password`).
   * - Falls back to in-memory decryption of the latest Supabase ciphertext ONLY if Edge Function is not yet deployed.
   * - Plaintext password is NEVER persisted to localStorage.
   */
  static async adminRevealUserPassword(
    targetUserId: string
  ): Promise<{ success: boolean; password?: string; error?: string }> {
    const actor = this.getCurrentUser();
    if (!this.isVerifiedPrimaryAdmin(actor)) {
      return {
        success: false,
        error: 'ခွင့်ပြုချက် မရှိပါ: Password ကြည့်ရှုခွင့်သည် Main Admin တစ်ဦးတည်းသာ ရှိပါသည်။',
      };
    }

    const users = this.getAllUsers();
    const targetUser = users.find((u) => u.id === targetUserId);
    if (targetUser && targetUser.role === 'admin' && targetUser.id !== actor!.id) {
      return {
        success: false,
        error: 'ခွင့်ပြုချက် မရှိပါ: အခြား Main Admin အကောင့်၏ Password ကို ကြည့်ရှုခွင့်မရှိပါ။',
      };
    }

    const cloudRes = await SupabaseService.adminRevealUserPasswordFromCloud(targetUserId);

    // Server-side Edge Function succeeded directly
    if (cloudRes.success && cloudRes.password) {
      if (targetUser) {
        this.recordAuditLog({
          actor: actor!,
          category: 'security',
          actionCode: 'PASSWORD_REVEALED',
          actionLabel: 'Admin မှ အကောင့် Password ကြည့်ရှုခြင်း (Admin Password Reveal)',
          severity: 'info',
          targetType: 'user',
          targetId: targetUser.id,
          targetName: `${targetUser.name} (@${targetUser.username})`,
          summary: `Main Admin "${actor!.name}" သည် "${targetUser.name}" (@${targetUser.username} · ${targetUser.role}) ၏ Password ကို ကြည့်ရှုခဲ့ပါသည်။`,
        });
      }
      return { success: true, password: cloudRes.password };
    }

    // If Edge Function is live and explicitly denied permission, do NOT fall back!
    if (!cloudRes.edgeFunctionUnavailable) {
      return {
        success: false,
        error: cloudRes.error || 'Password ကြည့်ရှုရာတွင် ခွင့်ပြုချက် မရှိပါ။',
      };
    }

    // Edge Function not yet deployed: decrypt fresh cloud ciphertext (or local record) strictly in memory
    const targetRole: UserRole = cloudRes.role || targetUser?.role || 'student';
    if (targetRole === 'admin' && targetUserId !== actor!.id) {
      return {
        success: false,
        error: 'ခွင့်ပြုချက် မရှိပါ: အခြား Main Admin အကောင့်၏ Password ကို ကြည့်ရှုခွင့်မရှိပါ။',
      };
    }

    const encryptedSource =
      (cloudRes.encryptedPassword && !isMaskedPasswordPlaceholder(cloudRes.encryptedPassword)
        ? cloudRes.encryptedPassword
        : '') ||
      (targetUser ? this.resolveStoredEncryptedPasswordForUser(targetUser) : '');

    const plainPassword = decryptPasswordForVerifiedAdmin(encryptedSource, targetRole);
    if (!plainPassword || isMaskedPasswordPlaceholder(plainPassword)) {
      return {
        success: false,
        error: 'ဤအကောင့်၏ Password ကို ဖတ်ရှု၍ မရပါ။ Password အသစ်ပြန်လည်သတ်မှတ်ပေးပါ။',
      };
    }

    if (targetUser) {
      this.recordAuditLog({
        actor: actor!,
        category: 'security',
        actionCode: 'PASSWORD_REVEALED',
        actionLabel: 'Admin မှ အကောင့် Password ကြည့်ရှုခြင်း (Admin Password Reveal)',
        severity: 'info',
        targetType: 'user',
        targetId: targetUser.id,
        targetName: `${targetUser.name} (@${targetUser.username})`,
        summary: `Main Admin "${actor!.name}" သည် "${targetUser.name}" (@${targetUser.username} · ${targetUser.role}) ၏ Password ကို ကြည့်ရှုခဲ့ပါသည်။`,
      });
    }

    return { success: true, password: plainPassword };
  }

  /**
   * Returns a short cryptographic fingerprint (e.g., ENC_V1:9f3a2b…e491c0) of the user's encrypted password.
   */
  static getPasswordFingerprint(user: User): string {
    const storedEnc = this.resolveStoredEncryptedPasswordForUser(user);
    return getEncryptedHashFingerprint(storedEnc, user.role, user.id);
  }

  static login(
    identifier: string,
    password: string,
    expectedRole?: UserRole,
    forceTakeover: boolean = false
  ): { user: User | null; deviceLocked?: boolean; error?: string } {
    const { cleanId } = this.normalizeLoginIdentifier(identifier);
    const cleanPwd = this.normalizeLoginPassword(password);
    const rateCheck = this.checkRateLimit('auth_login', cleanId || 'ip', 15, 60);
    if (!rateCheck.allowed) {
      return {
        user: null,
        error: `လုံခြုံရေးအရ ဝင်ရောက်ရန် ကြိုးပမ်းမှု များပြားနေပါသည်။ ${rateCheck.retryAfterSeconds} စက္ကန့် စောင့်ဆိုင်းပြီးမှ ပြန်လည်ကြိုးစားပါ။`,
      };
    }

    const check = this.verifyCredentialsOnly(identifier, password, expectedRole);
    if (!check.user) {
      return { user: null, error: check.error };
    }

    const matched = check.user;
    if (expectedRole && matched.role !== expectedRole) {
      return {
        user: null,
        error: this.getRoleMismatchError(matched.role, expectedRole),
      };
    }
    const localDeviceId = this.getDeviceId();
    const activeDev = matched.activeDeviceId || '';

    // Enforce Single-Device Policy (1 Account = 1 Device Only) STRICTLY FOR STUDENTS ONLY.
    // Note: If a newly created student account has NOT accepted the rules yet (!matched.rulesAccepted) or has NOT changed their initial password yet (matched.mustChangePassword),
    // allow the student's phone to claim the session automatically even if the Admin tested the login on a computer first.
    if (
      matched.role === 'student' &&
      Boolean(matched.rulesAccepted) &&
      !matched.mustChangePassword &&
      activeDev &&
      activeDev !== 'LOGGED_OUT' &&
      activeDev !== localDeviceId &&
      !forceTakeover
    ) {
      return {
        user: null,
        deviceLocked: true,
        error:
          'ဤကျောင်းသားအကောင့်သည် အခြားစက် (Device) တစ်ခုတွင် လက်ရှိ Login ဝင်ရောက်သုံးစွဲနေပါသည်။ ကျောင်းသားအကောင့်တစ်ခုလျှင် စက်တစ်ခုတည်းသာ (1 Student Account = 1 Device Only) အသုံးပြုခွင့်ရှိပါသည်။ ပထမစက်မှ Logout အရင်ထွက်ပေးပါ သို့မဟုတ် အောက်ပါခလုတ်ဖြင့် အခြားစက်မှ အကောင့်ထွက်ပြီး ဤစက်တွင် ပြောင်းလဲဝင်ရောက်ပါ။',
      };
    }

    const isSameStudentDeviceSession =
      matched.role === 'student' &&
      activeDev === localDeviceId &&
      Boolean(matched.activeSessionToken);
    const sessionToken = isSameStudentDeviceSession
      ? matched.activeSessionToken!
      : this.generateAndSaveSessionToken();
    if (isSameStudentDeviceSession) {
      try {
        localStorage.setItem(STORAGE_KEYS.SESSION_TOKEN, sessionToken);
      } catch {
        // ignore
      }
    }

    const needsPasswordRestamp =
      !matched.password ||
      !matched.password.trim() ||
      !verifyPassword(cleanPwd, matched.password, matched.role);
    const resolvedEncryptedPassword = needsPasswordRestamp
      ? encryptPassword(cleanPwd, matched.role, matched.id)
      : matched.password;

    const stampedUser: User = {
      ...matched,
      password: resolvedEncryptedPassword,
      avatar: matched.role !== 'admin' ? '' : matched.avatar,
      ...(matched.role === 'student'
        ? {
            activeDeviceId: localDeviceId,
            activeSessionToken: sessionToken,
            sessionUpdatedAtMs: isSameStudentDeviceSession
              ? matched.sessionUpdatedAtMs || Date.now()
              : Date.now(),
          }
        : {}),
    };

    const allUsers = this.getAllUsers();
    const idx = allUsers.findIndex((u) => u.id === stampedUser.id);
    if (idx >= 0) {
      allUsers[idx] = stampedUser;
    } else {
      allUsers.push(stampedUser);
    }
    this.setItem(STORAGE_KEYS.USERS, allUsers);

    this.markLocalWrite(stampedUser.id);
    this.setCurrentUser(stampedUser);
    SupabaseService.resumeRealtimeConnection();
    if (stampedUser.role === 'student' || needsPasswordRestamp) {
      // Persist student's activeDeviceId or restored ||PWD_ENC: to Supabase on login
      try {
        SupabaseService.upsertProfile(stampedUser, true, {
          silentRealtime: true,
          sessionLockOnly: stampedUser.role === 'student' && !needsPasswordRestamp,
        }).catch(() => {});
      } catch {
        // ignore
      }
    }
    if (stampedUser.role === 'admin' || stampedUser.role === 'co_admin') {
      this.recordAuditLog({
        actor: stampedUser,
        category: 'security',
        actionCode: 'ADMIN_LOGIN',
        actionLabel: 'အကောင့် ဝင်ရောက်ခြင်း (Admin / Co-Admin Sign-In)',
        severity: 'info',
        targetType: 'user',
        targetId: stampedUser.id,
        targetName: `${stampedUser.name} (@${stampedUser.username})`,
        summary: `${stampedUser.role === 'admin' ? 'Primary Admin' : 'Co-Admin'} ${stampedUser.name} (@${stampedUser.username}) သည် စနစ်သို့ Login ဝင်ရောက်ခဲ့ပါသည်။`,
        details: `Device ID: ${localDeviceId} | Role: ${stampedUser.role.toUpperCase()}`,
      });
    }

    return { user: stampedUser };
  }

  private static mergeRemoteUserIntoLocal(remoteUser: User, deletedSet: Set<string>): void {
    const deletedMeta = this.getDeletedUsersMeta();
    if (!remoteUser || this.isUserDeleted(remoteUser, deletedSet, deletedMeta)) return;
    const rawUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
    const remoteUName = (remoteUser.username || '').trim().replace(/^@+/, '').replace(/\s+/g, '').toLowerCase();
    const remoteEmail = (remoteUser.email || '').trim().replace(/\s+/g, '').toLowerCase();

    const idx = rawUsers.findIndex((u) => {
      if (u.id === remoteUser.id) return true;
      const uName = (u.username || '').trim().replace(/^@+/, '').replace(/\s+/g, '').toLowerCase();
      const uEmail = (u.email || '').trim().replace(/\s+/g, '').toLowerCase();
      if (remoteUName && remoteUName !== 'user' && uName === remoteUName) return true;
      if (remoteEmail && uEmail === remoteEmail) return true;
      return false;
    });
    const existing = idx >= 0 ? rawUsers[idx] : undefined;
    const reconciledPwd = this.reconcileRemoteAndLocalPassword(remoteUser, existing);
    const mergedUser: User = {
      ...(existing || {}),
      ...remoteUser,
      username:
        remoteUName && remoteUName !== 'user'
          ? remoteUName
          : existing?.username || remoteUName || 'user',
      email: remoteEmail || existing?.email || `${remoteUName}@swanarh.edu`,
      activeDeviceId: remoteUser.activeDeviceId,
      activeSessionToken: remoteUser.activeSessionToken,
      sessionUpdatedAtMs: remoteUser.sessionUpdatedAtMs,
      rulesAccepted: Boolean(remoteUser.rulesAccepted || existing?.rulesAccepted),
      rulesAcceptedAt: remoteUser.rulesAcceptedAt || existing?.rulesAcceptedAt,
      mustChangePassword: reconciledPwd.mustChangePassword,
      passwordChangedAt: reconciledPwd.passwordChangedAt,
      password: reconciledPwd.password,
    };
    if (idx >= 0) {
      rawUsers[idx] = mergedUser;
    } else {
      rawUsers.push(mergedUser);
    }
    this.setItem(STORAGE_KEYS.USERS, rawUsers);
  }

  private static mergeRemoteUsersBatchIntoLocal(remoteUsers: User[], deletedSet: Set<string>): void {
    if (!remoteUsers || remoteUsers.length === 0) return;
    const deletedMeta = this.getDeletedUsersMeta();
    const localUsers = this.getAllUsers().filter((u) => !this.isUserDeleted(u, deletedSet, deletedMeta));
    const userMap = new Map<string, User>();
    localUsers.forEach((u) => userMap.set(u.id, u));

    remoteUsers.forEach((ru) => {
      if (this.isUserDeleted(ru, deletedSet, deletedMeta)) return;
      const existing = userMap.get(ru.id);
      const ruName = (ru.username || '').trim().toLowerCase();
      const reconciledPwd = this.reconcileRemoteAndLocalPassword(ru, existing);
      userMap.set(ru.id, {
        ...(existing || {}),
        ...ru,
        username:
          ruName && ruName !== 'user'
            ? ruName
            : existing?.username || ruName || 'user',
        activeDeviceId: ru.activeDeviceId,
        activeSessionToken: ru.activeSessionToken,
        sessionUpdatedAtMs: ru.sessionUpdatedAtMs,
        rulesAccepted: Boolean(ru.rulesAccepted || existing?.rulesAccepted),
        rulesAcceptedAt: ru.rulesAcceptedAt || existing?.rulesAcceptedAt,
        mustChangePassword: reconciledPwd.mustChangePassword,
        passwordChangedAt: reconciledPwd.passwordChangedAt,
        avatar: ru.role !== 'admin' ? '' : ru.avatar || existing?.avatar || '',
        password: reconciledPwd.password,
      });
    });

    this.setItem(STORAGE_KEYS.USERS, Array.from(userMap.values()));
  }

  /**
   * Authoritative Cloud-Verified Login by Username or Email:
   * 1. When online, ALWAYS verifies against Supabase `profiles` first (< 0.5 KB query) before allowing login.
   * 2. If Supabase confirms the account was deleted (`dbSeeded && validRemoteUsers.length === 0`),
   *    purges any stale local/initial copy immediately and blocks login so deleted students can NEVER log in or re-upload themselves!
   */
  static async loginWithRemoteFallback(
    identifier: string,
    password: string,
    expectedRole?: UserRole,
    forceTakeover: boolean = false
  ): Promise<{ user: User | null; deviceLocked?: boolean; error?: string }> {
    this.init();
    const { cleanId, compactId, idLocalPart } = this.normalizeLoginIdentifier(identifier);
    const cleanPwd = this.normalizeLoginPassword(password);
    if (!cleanId || !cleanPwd) {
      return {
        user: null,
        error: 'Username သို့မဟုတ် Email နှင့် Password ပြည့်စုံစွာ ရိုက်ထည့်ပေးပါ။',
      };
    }

    const rateCheck = this.checkRateLimit('auth_login_remote', cleanId || 'ip', 15, 60);
    if (!rateCheck.allowed) {
      return {
        user: null,
        error: `လုံခြုံရေးအရ ဝင်ရောက်ရန် ကြိုးပမ်းမှု များပြားနေပါသည်။ ${rateCheck.retryAfterSeconds} စက္ကန့် စောင့်ဆိုင်းပြီးမှ ပြန်လည်ကြိုးစားပါ။`,
      };
    }

    const deletedSet = new Set(this.getDeletedIds());
    const deletedMeta = this.getDeletedUsersMeta();
    const cloudConfirmedUsers = this.getCloudConfirmedUserIds();

    // Immediately block any account explicitly deleted on this device
    if (
      deletedMeta.usernames.includes(compactId) ||
      deletedMeta.usernames.includes(idLocalPart) ||
      deletedMeta.emails.includes(compactId)
    ) {
      return {
        user: null,
        error: 'ဤအကောင့်သည် စနစ်မှ ဖျက်သိမ်းထားပြီးဖြစ်ပါသည်။',
      };
    }

    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      // Phase 4 Primary Auth Path: Server-Side `classroom-login` Edge Function
      const edgeLoginRes = await Promise.race([
        SupabaseService.loginViaEdgeFunction({
          identifier,
          password: cleanPwd,
          expectedRole,
          deviceId: this.getDeviceId(),
          forceTakeover,
        }),
        new Promise<Awaited<ReturnType<typeof SupabaseService.loginViaEdgeFunction>>>((resolve) =>
          setTimeout(() => resolve({ success: false, edgeFunctionUnavailable: true }), 8000)
        ),
      ]);

      if (!edgeLoginRes.edgeFunctionUnavailable) {
        if (edgeLoginRes.success && edgeLoginRes.user) {
          const serverUser: User = {
            ...edgeLoginRes.user,
            password: '',
            title: (edgeLoginRes.user.title || '').split('||PWD_ENC:')[0].trim() || undefined,
          };
          if (this.isUserDeleted(serverUser, deletedSet, deletedMeta)) {
            return {
              user: null,
              error: 'ဤအကောင့်သည် စနစ်မှ ဖျက်သိမ်းထားပြီးဖြစ်ပါသည်။',
            };
          }

          this.markUserCloudConfirmed(serverUser.id);
          this.mergeRemoteUserIntoLocal(serverUser, deletedSet);

          const sessionToken =
            edgeLoginRes.sessionToken ||
            serverUser.activeSessionToken ||
            this.generateAndSaveSessionToken();

          try {
            localStorage.setItem(STORAGE_KEYS.SESSION_TOKEN, sessionToken);
          } catch {
            // ignore
          }

          const deviceId = this.getDeviceId();
          const loggedUser: User = {
            ...serverUser,
            password: '',
            activeDeviceId: deviceId,
            activeSessionToken: sessionToken,
            sessionUpdatedAtMs: serverUser.sessionUpdatedAtMs || Date.now(),
          };

          this.setCurrentUser(loggedUser);
          SupabaseService.resumeRealtimeConnection();

          return { user: loggedUser };
        }

        if (edgeLoginRes.sessionLockedByOtherDevice) {
          return {
            user: null,
            deviceLocked: true,
            error: edgeLoginRes.error,
          };
        }

        if (edgeLoginRes.roleMismatchRole && expectedRole) {
          return {
            user: null,
            error: this.getRoleMismatchError(edgeLoginRes.roleMismatchRole, expectedRole),
          };
        }

        if (edgeLoginRes.error) {
          return {
            user: null,
            error: edgeLoginRes.error,
          };
        }
      }

      const remoteCheck = await Promise.race([
        SupabaseService.checkRemoteLoginCandidates(identifier),
        new Promise<{ networkOk: boolean; dbSeeded: boolean; users: User[] }>((resolve) =>
          setTimeout(() => resolve({ networkOk: false, dbSeeded: false, users: [] }), 8000)
        ),
      ]);

      if (remoteCheck.networkOk && remoteCheck.dbSeeded) {
        // 1. Filter out any remote profile that has been explicitly deleted
        const activeRemoteUsers = remoteCheck.users.filter(
          (ru) => !this.isUserDeleted(ru, deletedSet, deletedMeta)
        );

        if (activeRemoteUsers.length > 0) {
          activeRemoteUsers.forEach((ru) => {
            this.markUserCloudConfirmed(ru.id);
            this.mergeRemoteUserIntoLocal(ru, deletedSet);
          });
          return this.login(identifier, cleanPwd, expectedRole, forceTakeover);
        }

        // If remote had rows that were marked deleted locally, ensure we also purge them from Supabase in background
        remoteCheck.users.forEach((ru) => {
          if (this.isUserDeleted(ru, deletedSet, deletedMeta)) {
            SupabaseService.deleteProfile(ru.id, ru.username, ru.email).catch(() => {});
          }
        });

        // 2. 0 active matching profiles in Supabase: check if this account exists locally and has NOT been deleted
        const rawLocalUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
        const isEmailInput = compactId.includes('@');
        const matchingLocalUser = rawLocalUsers.find((u) => {
          if (this.isUserDeleted(u, deletedSet, deletedMeta)) {
            return false;
          }
          const uName = (u.username || '').trim().replace(/^@+/, '').replace(/\s+/g, '').toLowerCase();
          const uEmail = (u.email || '').trim().replace(/\s+/g, '').toLowerCase();
          const uEmailLocal = uEmail.includes('@') ? uEmail.split('@')[0].trim() : '';
          return isEmailInput
            ? uEmail === cleanId || uEmail === compactId || (idLocalPart && (uName === idLocalPart || uEmailLocal === idLocalPart))
            : uName === cleanId || uName === compactId || uEmailLocal === compactId;
        });

        if (matchingLocalUser) {
          const wasConfirmedAndRemotelyDeleted =
            cloudConfirmedUsers.has(matchingLocalUser.id) &&
            !this.isRecentLocalWrite(matchingLocalUser.id, 120_000);

          if (!wasConfirmedAndRemotelyDeleted) {
            try {
              SupabaseService.upsertProfile(matchingLocalUser, true).catch(() => {});
            } catch {
              // ignore
            }
            return this.login(identifier, cleanPwd, expectedRole, forceTakeover);
          }

          this.recordDeletedIds([matchingLocalUser.id]);
          this.recordDeletedUserMeta(
            matchingLocalUser.username ? [matchingLocalUser.username] : [],
            matchingLocalUser.email ? [matchingLocalUser.email] : []
          );
          this.setItem(
            STORAGE_KEYS.USERS,
            rawLocalUsers.filter((u) => u.id !== matchingLocalUser.id)
          );
          return {
            user: null,
            error: 'ဤအကောင့်သည် စနစ်မှ ဖျက်သိမ်းထားပြီးဖြစ်ပါသည်။',
          };
        }

        const wasExplicitlyDeleted =
          deletedMeta.usernames.includes(compactId) ||
          deletedMeta.usernames.includes(idLocalPart) ||
          deletedMeta.emails.includes(compactId);

        return {
          user: null,
          error: wasExplicitlyDeleted
            ? 'ဤအကောင့်သည် စနစ်မှ ဖျက်သိမ်းထားပြီးဖြစ်ပါသည်။'
            : 'Username သို့မဟုတ် Email နှင့် Password မှားယွင်းနေပါသည်။ ကျေးဇူးပြု၍ ပြန်လည်စစ်ဆေးပြီး ဝင်ရောက်ပါ။',
        };
      }
    }

    return this.login(identifier, cleanPwd, expectedRole, forceTakeover);
  }

  static getAllUsers(): User[] {
    const deletedSet = new Set(this.getDeletedIds());
    const deletedMeta = this.getDeletedUsersMeta();
    const users = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS).filter(
      (u) => !this.isUserDeleted(u, deletedSet, deletedMeta)
    );
    return users.map((u) => {
      if (u.role !== 'admin') {
        return u.avatar ? { ...u, avatar: '' } : u;
      }
      const resolved = resolveAvatarUrl(u.avatar);
      return u.avatar === resolved ? u : { ...u, avatar: resolved };
    });
  }

  /**
   * Merges a paginated slice of users fetched from Supabase into the in-memory volatile store
   * (without writing profiles into localStorage) so user actions (edit, password reset, enrollment)
   * work seamlessly on any paginated page.
   */
  static mergePaginatedUsersInMemory(remoteUsers: User[]): void {
    if (!Array.isArray(remoteUsers) || remoteUsers.length === 0) return;
    // Unmark any account that exists in Supabase and was not just deleted in the last 30 seconds
    remoteUsers.forEach((ru) => {
      if (ru && ru.id && !this.isRecentLocalWrite(`del:${ru.id}`, 30_000)) {
        this.unmarkDeletedId(ru.id);
        this.unmarkDeletedUserMeta(ru.username, ru.email);
      }
    });
    const deletedSet = new Set(this.getDeletedIds());
    const deletedMeta = this.getDeletedUsersMeta();
    const currentUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
    const byId = new Map<string, User>();
    currentUsers.forEach((u) => {
      if (u && u.id && !this.isUserDeleted(u, deletedSet, deletedMeta)) {
        byId.set(u.id, u);
      }
    });
    let changed = false;
    remoteUsers.forEach((ru) => {
      if (!ru || !ru.id || this.isUserDeleted(ru, deletedSet, deletedMeta)) return;
      const existing = byId.get(ru.id);
      if (!existing) {
        byId.set(ru.id, ru);
        changed = true;
      } else {
        const merged: User = {
          ...existing,
          ...ru,
          password: ru.password || existing.password,
          rulesAccepted: Boolean(existing.rulesAccepted || ru.rulesAccepted),
        };
        byId.set(ru.id, merged);
        changed = true;
      }
    });
    if (changed) {
      this.setItem(STORAGE_KEYS.USERS, Array.from(byId.values()));
    }
  }

  static registerNewUser(data: {
    name: string;
    username: string;
    email: string;
    phone: string;
    role: UserRole;
    password?: string;
    avatar?: string;
    title?: string;
    gender?: 'male' | 'female' | 'other';
    address?: string;
    initialCourseId?: string;
    initialCourseIds?: string[];
    skipCloudUpsert?: boolean;
  }): {
    user: User | null;
    error?: string;
    conflictType?: 'email' | 'username' | 'both';
    existingUser?: User;
  } {
    const currentLogged = this.getCurrentUser();
    if (currentLogged && currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin') {
      return {
        user: null,
        error: 'ခွင့်ပြုချက် မရှိပါ: အကောင့်အသစ် ဖန်တီးခွင့်သည် Admin နှင့် Co-Admin အကောင့်များအတွက်သာ ဖြစ်ပါသည်။',
      };
    }
    if (currentLogged && currentLogged.role === 'co_admin' && data.role === 'admin') {
      return {
        user: null,
        error: 'ခွင့်ပြုချက် မရှိပါ: Primary Admin အကောင့်အသစ်ကို Main Admin ကသာ ဖန်တီးနိုင်ပါသည်။',
      };
    }

    const users = this.getAllUsers();
    let cleanUsername = data.username.trim().replace(/^@+/, '').toLowerCase();
    if (!cleanUsername) {
      cleanUsername = `user${Math.floor(1000 + Math.random() * 9000)}`;
    }
    let cleanEmail = data.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      cleanEmail = `${cleanUsername}@swanarh.edu`;
    }
    const defaultPwd = data.role === 'admin' ? 'admin123' : data.role === 'co_admin' ? 'coadmin123' : 'student123';
    const cleanPassword = data.password?.trim() || defaultPwd;

    // Strictly check duplicate username or email — warn and DO NOT auto-add!
    const existingByUsername = users.find((u) => u.username.toLowerCase() === cleanUsername);
    const existingByEmail = users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (existingByUsername || existingByEmail) {
      const conflictType: 'email' | 'username' | 'both' =
        existingByUsername && existingByEmail
          ? 'both'
          : existingByEmail
          ? 'email'
          : 'username';
      const existingOwner = (existingByEmail || existingByUsername)!;
      const errorText =
        conflictType === 'both'
          ? `⚠️ သတိပေးချက်: Username "@${cleanUsername}" နှင့် Email "${cleanEmail}" တို့သည် စနစ်ထဲရှိ "${existingOwner.name}" (@${existingOwner.username}) အကောင့်တွင် ရှိပြီးသားဖြစ်နေပါသည်။ တန်းမထည့်ပေးပါ။`
          : conflictType === 'email'
          ? `⚠️ သတိပေးချက်: Email "${cleanEmail}" သည် စနစ်ထဲရှိ "${existingOwner.name}" (@${existingOwner.username}) အကောင့်တွင် ရှိပြီးသားဖြစ်နေပါသည်။ တန်းမထည့်ပေးပါ။`
          : `⚠️ သတိပေးချက်: Username "@${cleanUsername}" သည် စနစ်ထဲရှိ "${existingOwner.name}" (${existingOwner.email}) အကောင့်တွင် ရှိပြီးသားဖြစ်နေပါသည်။ တန်းမထည့်ပေးပါ။`;

      return {
        user: null,
        conflictType,
        existingUser: existingOwner,
        error: errorText,
      };
    }

    // Default Admin profile picture is the Official SwanArh Academy Application Logo
    const finalAvatar =
      data.role !== 'admin'
        ? ''
        : resolveAvatarUrl(data.avatar?.trim());

    let uniqueTs = Date.now();
    const existingIdSet = new Set(users.map((u) => u.id));
    while (existingIdSet.has(`user-${data.role}-${uniqueTs}`)) {
      uniqueTs++;
    }
    const newUserId = `user-${data.role}-${uniqueTs}`;
    const newUser: User = {
      id: newUserId,
      name: data.name.trim(),
      username: cleanUsername,
      email: cleanEmail,
      password: encryptPassword(cleanPassword, data.role, newUserId),
      phone: data.phone.trim() || '+95 9 000 000000',
      role: data.role,
      avatar: finalAvatar,
      title: data.title?.trim() || (data.role === 'admin' ? 'Administrator' : data.role === 'co_admin' ? 'Course Coordinator & Assistant Instructor' : undefined),
      gender: data.gender || 'male',
      address: data.address?.trim() || undefined,
      mustChangePassword: true,
    };

    const updatedUsers = [...users, newUser];
    this.unmarkDeletedId(newUser.id);
    this.unmarkDeletedUserMeta(cleanUsername, cleanEmail);
    this.markLocalWrite(newUser.id);
    this.setItem(STORAGE_KEYS.USERS, updatedUsers);

    // If initialCourseIds or initialCourseId provided, enroll student into all selected courses
    const coursesToEnroll = new Set<string>();
    if (data.initialCourseId) {
      coursesToEnroll.add(data.initialCourseId);
    }
    if (data.initialCourseIds && Array.isArray(data.initialCourseIds)) {
      data.initialCourseIds.forEach((cId) => coursesToEnroll.add(cId));
    }

    coursesToEnroll.forEach((cId) => {
      this.enrollStudent(cId, newUser.id, true);
    });

    // Background sync to Supabase unless caller awaits signUpWithSupabase directly
    if (!data.skipCloudUpsert) {
      try {
        SupabaseService.upsertProfile(newUser, true).catch(() => {});
      } catch {
        // ignore
      }
    }

    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const enrolledLabels = Array.from(coursesToEnroll)
      .map((cId) => {
        const found = allCourses.find((c) => c.id === cId);
        return found ? `${found.code} (${found.title})` : cId;
      })
      .join(', ');
    const roleLabel =
      newUser.role === 'admin'
        ? 'Primary Admin'
        : newUser.role === 'co_admin'
        ? 'Co-Admin (တွဲဖက် အက်ဒမင်)'
        : 'Student (ကျောင်းသား)';

    this.recordAuditLog({
      actor: currentLogged,
      category: 'user',
      actionCode: 'USER_CREATED',
      actionLabel:
        newUser.role === 'student'
          ? 'ကျောင်းသားအသစ် ထည့်သွင်းခြင်း (New Student Added)'
          : 'Admin / Co-Admin အကောင့်အသစ် ဖွင့်ခြင်း (Staff Account Created)',
      severity: newUser.role === 'student' ? 'info' : 'warning',
      targetType: 'user',
      targetId: newUser.id,
      targetName: `${newUser.name} (@${newUser.username})`,
      summary: `${roleLabel} အကောင့်အသစ် "${newUser.name}" (@${newUser.username}) ကို ဖန်တီးပေးခဲ့ပါသည်။`,
      details: `Email: ${newUser.email} | Phone: ${newUser.phone}${
        newUser.title ? ` | အလုပ်အကိုင်/ပညာအရည်အချင်း: ${newUser.title}` : ''
      } | Role: ${roleLabel}${
        enrolledLabels ? ` | Enrolled Classes: ${enrolledLabels}` : ''
      }`,
    });

    return { user: newUser };
  }

  static suggestUsername(rawName: string, ensureUnique: boolean = true): string {
    const trimmed = rawName.trim();
    if (!trimmed) return 'student';

    const mmWordMap: Array<[RegExp, string]> = [
      [/မောင်/g, 'mg'],
      [/ကို/g, 'ko'],
      [/ဒေါ်/g, 'daw'],
      [/ဦး/g, 'u'],
      [/အောင်/g, 'aung'],
      [/မင်း/g, 'min'],
      [/ခန့်/g, 'khant'],
      [/ကျော်/g, 'kyaw'],
      [/စွာ/g, 'swar'],
      [/ထွန်း/g, 'htun'],
      [/နေ/g, 'nay'],
      [/ဝင်း/g, 'win'],
      [/စု/g, 'su'],
      [/သူရ/g, 'thura'],
      [/သူ/g, 'thu'],
      [/စိုး/g, 'soe'],
      [/နိုင်/g, 'naing'],
      [/လင်း/g, 'lin'],
      [/ထက်/g, 'htet'],
      [/ဖြိုး/g, 'phyo'],
      [/ပိုင်/g, 'paing'],
      [/သက်/g, 'thet'],
      [/ဇော်/g, 'zaw'],
      [/မြတ်/g, 'myat'],
      [/နွယ်/g, 'nwe'],
      [/မေ/g, 'may'],
      [/သဇင်/g, 'thazin'],
      [/နှင်း/g, 'hnin'],
      [/ရတနာ/g, 'yadanar'],
      [/မိုး/g, 'moe'],
      [/လှိုင်/g, 'hlaing'],
      [/သန်း/g, 'than'],
      [/သိန်း/g, 'thein'],
      [/ဇင်/g, 'zin'],
      [/မာ/g, 'mar'],
      [/ဝေ/g, 'wai'],
      [/ယဉ်/g, 'yin'],
      [/ချို/g, 'cho'],
      [/နီ/g, 'ni'],
      [/ဖြူ/g, 'phyu'],
      [/ရွှေ/g, 'shwe'],
      [/စန်း/g, 'san'],
      [/မြင့်/g, 'myint'],
      [/ခင်/g, 'khin'],
      [/မျိုး/g, 'myo'],
      [/သီရိ/g, 'thiri'],
      [/နန္ဒာ/g, 'nandar'],
    ];

    let working = trimmed.toLowerCase();
    for (const [pattern, rom] of mmWordMap) {
      working = working.replace(pattern, rom);
    }

    let base = working.replace(/[^a-z0-9]/g, '');
    if (base.length < 3) {
      base = `stu${Math.floor(100 + Math.random() * 900)}`;
    } else if (base.length > 16) {
      base = base.slice(0, 16);
    }

    if (!ensureUnique) return base;

    const existingSet = new Set(this.getAllUsers().map((u) => u.username.toLowerCase()));
    if (!existingSet.has(base)) return base;

    let counter = 1;
    while (existingSet.has(`${base}${counter}`)) {
      counter++;
    }
    return `${base}${counter}`;
  }

  static registerNewStudent(data: {
    name: string;
    username: string;
    email: string;
    phone: string;
    password?: string;
    avatar?: string;
    title?: string;
    gender?: 'male' | 'female' | 'other';
    address?: string;
    initialCourseId?: string;
    initialCourseIds?: string[];
  }): { student: User | null; error?: string } {
    const res = this.registerNewUser({
      ...data,
      role: 'student',
    });
    return { student: res.user, error: res.error };
  }

  static updateUserProfilePicture(
    userId: string,
    avatarUrl: string
  ): { success: boolean; user?: User; error?: string } {
    const users = this.getAllUsers();
    const userIndex = users.findIndex((u) => u.id === userId);
    if (userIndex === -1) {
      return { success: false, error: 'User not found (အသုံးပြုသူ ရှာမတွေ့ပါ)' };
    }

    if (users[userIndex].role !== 'admin') {
      return {
        success: false,
        error: 'Primary Admin (ဆရာ) အကောင့်သာလျှင် Profile ဓာတ်ပုံ တင်ခွင့်ရှိပါသည်။ Co-Admin နှင့် ကျောင်းသားများအတွက် Profile ဓာတ်ပုံ စနစ် ပိတ်ထားပါသည်။',
      };
    }

    const cloudKeyOrUrl = toCloudAvatarKeyOrUrl(avatarUrl, 'admin');
    const resolvedDisplayAvatar = resolveAvatarUrl(cloudKeyOrUrl);

    users[userIndex].avatar = resolvedDisplayAvatar;
    this.markLocalWrite(userId);
    this.setItem(STORAGE_KEYS.USERS, users);

    const currentLogged = this.getCurrentUser();
    if (currentLogged && currentLogged.id === userId) {
      currentLogged.avatar = resolvedDisplayAvatar;
      this.setCurrentUser(currentLogged);
    }

    // Immediately propagate the new Admin profile picture to local posts & comments
    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    let postsChanged = false;
    const nextPosts = posts.map((p) => {
      let postModified = false;
      let nextAuthorAvatar = p.authorAvatar;
      if (p.authorId === userId && p.authorAvatar !== resolvedDisplayAvatar) {
        nextAuthorAvatar = resolvedDisplayAvatar;
        postModified = true;
      }
      const nextComments = (p.comments || []).map((c) => {
        if (c.authorId === userId && c.authorAvatar !== resolvedDisplayAvatar) {
          postModified = true;
          return { ...c, authorAvatar: resolvedDisplayAvatar };
        }
        return c;
      });
      if (postModified) {
        postsChanged = true;
        return { ...p, authorAvatar: nextAuthorAvatar, comments: nextComments };
      }
      return p;
    });

    if (postsChanged) {
      this.setItem(STORAGE_KEYS.POSTS, nextPosts);
    }

    try {
      SupabaseService.upsertProfile(users[userIndex], true).catch(() => {});
    } catch {
      // ignore
    }

    this.recordAuditLog({
      actor: currentLogged || users[userIndex],
      category: 'user',
      actionCode: 'PROFILE_PHOTO_UPDATED',
      actionLabel: 'ပရိုဖိုင်ဓာတ်ပုံ ပြောင်းလဲခြင်း (Profile Photo Changed)',
      severity: 'info',
      targetType: 'user',
      targetId: users[userIndex].id,
      targetName: `${users[userIndex].name} (@${users[userIndex].username})`,
      summary: `${users[userIndex].name} (@${users[userIndex].username}) ၏ Profile ဓာတ်ပုံကို (${cloudKeyOrUrl}) သို့ ပြောင်းလဲခဲ့ပြီး အတန်းအားလုံးတွင် တန်းပြောင်းပြီးဖြစ်ပါသည်။`,
      details: `Supabase Cloud Avatar Key/URL: ${cloudKeyOrUrl}`,
    });

    return { success: true, user: users[userIndex] };
  }

  /**
   * Internal preparation & validation shared by `updateUserAccountInfo` and `updateUserAccountInfoVerified`.
   * Enforces strict Primary Admin-only password editing and prevents UI bullet-mask corruption.
   */
  private static prepareUserAccountUpdate(
    targetUserId: string,
    updates: {
      name: string;
      username: string;
      email: string;
      phone?: string;
      title?: string;
      gender?: 'male' | 'female' | 'other';
      address?: string;
      newPassword?: string;
      enrolledCourseIds?: string[];
    }
  ): {
    success: boolean;
    error?: string;
    actor?: User;
    targetUser?: User;
    targetIdx?: number;
    users?: User[];
    updatedUser?: User;
    didChangePassword?: boolean;
    cleanNewPwd?: string;
    changedCourses?: Course[];
    updatedCourses?: Course[];
  } {
    const actor = this.getCurrentUser();
    if (!actor || (actor.role !== 'admin' && actor.role !== 'co_admin')) {
      return {
        success: false,
        error: 'ခွင့်ပြုချက် မရှိပါ: Admin သို့မဟုတ် Co-Admin များသာ အကောင့်အချက်အလက် ပြင်ဆင်ခွင့်ရှိပါသည်။',
      };
    }

    const users = this.getAllUsers();
    const targetIdx = users.findIndex((u) => u.id === targetUserId);
    if (targetIdx === -1) {
      return { success: false, error: 'ပြင်ဆင်မည့် အသုံးပြုသူ အကောင့်ကို မတွေ့ရှိပါ။' };
    }

    const targetUser = users[targetIdx];
    const isEditingSelf = actor.id === targetUserId;

    // Permission check: Co-Admin can edit their own account OR student non-password fields, never Admin or other Co-Admins
    if (actor.role === 'co_admin') {
      if (targetUser.role === 'admin') {
        return {
          success: false,
          error: 'ခွင့်ပြုချက် မရှိပါ: Main Admin အကောင့်၏ အချက်အလက်များကို Co-Admin မှ ပြင်ဆင်ခွင့်မရှိပါ။',
        };
      }
      if (targetUser.role === 'co_admin' && !isEditingSelf) {
        return {
          success: false,
          error: 'ခွင့်ပြုချက် မရှိပါ: Co-Admin သည် မိမိ၏ အကောင့်နှင့် ကျောင်းသားအကောင့်များကိုသာ ပြင်ဆင်နိုင်ပါသည်။',
        };
      }
    }

    const rawNewPwd = (updates.newPassword || '').trim();
    const hasRealNewPassword = Boolean(rawNewPwd && !isMaskedPasswordPlaceholder(rawNewPwd));

    // STRICT PASSWORD POLICY: Only Verified Primary Admin can edit Co-Admin or Student passwords!
    if (hasRealNewPassword) {
      if (!isEditingSelf && !this.isVerifiedPrimaryAdmin(actor)) {
        return {
          success: false,
          error: 'ခွင့်ပြုချက် မရှိပါ: Password ပြင်ဆင်ခွင့်သည် Main Admin တစ်ဦးတည်းသာ ရှိပါသည်။',
        };
      }
      if (targetUser.role === 'admin' && !isEditingSelf) {
        return {
          success: false,
          error: 'ခွင့်ပြုချက် မရှိပါ: အခြား Main Admin အကောင့်၏ Password ကို ပြင်ဆင်ခွင့်မရှိပါ။',
        };
      }
      if (rawNewPwd.length < 4) {
        return {
          success: false,
          error: 'Password အသစ်သည် အနည်းဆုံး စာလုံး (၄) လုံး ရှိရပါမည်။',
        };
      }
    }

    const cleanName = (updates.name || '').trim();
    const cleanUsername = (updates.username || '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase();
    const cleanEmail = (updates.email || '').trim().toLowerCase();

    if (!cleanName || !cleanUsername || !cleanEmail) {
      return {
        success: false,
        error: 'အမည် (Name)၊ Username နှင့် Email တို့ကို ပြည့်စုံစွာ ဖြည့်စွက်ပေးပါ။',
      };
    }

    // Check duplicate Username or Email against other accounts
    const dupUsernameUser = users.find(
      (u) => u.id !== targetUserId && u.username.toLowerCase() === cleanUsername
    );
    if (dupUsernameUser) {
      return {
        success: false,
        error: `Username "@${cleanUsername}" သည် "${dupUsernameUser.name}" အကောင့်တွင် ရှိပြီးသားဖြစ်နေပါသည်။ အခြား Username ရွေးချယ်ပေးပါ။`,
      };
    }

    const dupEmailUser = users.find(
      (u) => u.id !== targetUserId && u.email.toLowerCase() === cleanEmail
    );
    if (dupEmailUser) {
      return {
        success: false,
        error: `Email "${cleanEmail}" သည် "${dupEmailUser.name}" (@${dupEmailUser.username}) အကောင့်တွင် ရှိပြီးသားဖြစ်နေပါသည်။`,
      };
    }

    let resolvedEncryptedPassword =
      this.resolveStoredEncryptedPasswordForUser(targetUser) || targetUser.password;
    let nextPwdChangedAt = targetUser.passwordChangedAt;
    let nextMustChangePwd = Boolean(targetUser.mustChangePassword);
    let didChangePassword = false;

    if (hasRealNewPassword) {
      resolvedEncryptedPassword = encryptPassword(rawNewPwd, targetUser.role, targetUser.id);
      didChangePassword = true;
      nextPwdChangedAt = new Date().toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      nextMustChangePwd = false;
    }

    const updatedUser: User = {
      ...targetUser,
      name: cleanName,
      username: cleanUsername,
      email: cleanEmail,
      phone: updates.phone !== undefined ? updates.phone.trim() : targetUser.phone,
      title: updates.title !== undefined ? updates.title.trim() || undefined : targetUser.title,
      gender: updates.gender || targetUser.gender || 'male',
      address:
        updates.address !== undefined ? updates.address.trim() || undefined : targetUser.address,
      password: resolvedEncryptedPassword,
      passwordChangedAt: nextPwdChangedAt,
      mustChangePassword: nextMustChangePwd,
      avatar: targetUser.role !== 'admin' ? '' : targetUser.avatar,
    };

    const changedCourses: Course[] = [];
    let updatedCourses: Course[] | undefined;
    if (targetUser.role === 'student' && Array.isArray(updates.enrolledCourseIds)) {
      const desiredSet = new Set(updates.enrolledCourseIds);
      const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
      updatedCourses = courses.map((course) => {
        const currentlyEnrolled = course.enrolledStudentIds.includes(targetUserId);
        const shouldBeEnrolled = desiredSet.has(course.id);
        if (currentlyEnrolled === shouldBeEnrolled) return course;

        const nextEnrolledIds = shouldBeEnrolled
          ? Array.from(new Set([...course.enrolledStudentIds, targetUserId]))
          : course.enrolledStudentIds.filter((id) => id !== targetUserId);
        const nextCourse: Course = {
          ...course,
          enrolledStudentIds: nextEnrolledIds,
        };
        changedCourses.push(nextCourse);
        return nextCourse;
      });
    }

    return {
      success: true,
      actor,
      targetUser,
      targetIdx,
      users,
      updatedUser,
      didChangePassword,
      cleanNewPwd: hasRealNewPassword ? rawNewPwd : undefined,
      changedCourses,
      updatedCourses,
    };
  }

  private static commitPreparedUserAccountUpdate(
    prepared: NonNullable<ReturnType<typeof ClassroomDB.prepareUserAccountUpdate>>
  ): void {
    const actor = prepared.actor!;
    const targetUser = prepared.targetUser!;
    const targetIdx = prepared.targetIdx!;
    const users = prepared.users!;
    const updatedUser = prepared.updatedUser!;

    if (prepared.didChangePassword && updatedUser.password && updatedUser.passwordChangedAt) {
      this.recordPasswordInLedger(updatedUser, updatedUser.password, updatedUser.passwordChangedAt);
    }

    users[targetIdx] = updatedUser;
    this.setItem(STORAGE_KEYS.USERS, users);
    this.markLocalWrite(updatedUser.id);

    // Update current logged-in session if editing own profile
    if (actor.id === updatedUser.id) {
      this.setCurrentUser(updatedUser);
    }

    // Propagate updated Name to authored Posts, Comments, and Submissions if name changed
    if (targetUser.name !== updatedUser.name) {
      const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
      let postsChanged = false;
      const updatedPosts = posts.map((post) => {
        let postModified = false;
        const nextPostAuthorName =
          post.authorId === updatedUser.id ? updatedUser.name : post.authorName;
        if (nextPostAuthorName !== post.authorName) postModified = true;
        const nextComments = post.comments.map((cm) => {
          if (cm.authorId === updatedUser.id && cm.authorName !== updatedUser.name) {
            postModified = true;
            return { ...cm, authorName: updatedUser.name };
          }
          return cm;
        });
        if (postModified) {
          postsChanged = true;
          return {
            ...post,
            authorName: nextPostAuthorName,
            comments: nextComments,
          };
        }
        return post;
      });
      if (postsChanged) {
        this.setItem(STORAGE_KEYS.POSTS, updatedPosts);
      }

      const submissions = this.getItem<AssignmentSubmission[]>(
        STORAGE_KEYS.SUBMISSIONS,
        INITIAL_SUBMISSIONS
      );
      let subsChanged = false;
      const updatedSubs = submissions.map((sub) => {
        if (sub.studentId === updatedUser.id && sub.studentName !== updatedUser.name) {
          subsChanged = true;
          return { ...sub, studentName: updatedUser.name };
        }
        return sub;
      });
      if (subsChanged) {
        this.setItem(STORAGE_KEYS.SUBMISSIONS, updatedSubs);
      }
    }

    if (prepared.updatedCourses && prepared.changedCourses && prepared.changedCourses.length > 0) {
      prepared.changedCourses.forEach((c) => this.markLocalWrite(c.id));
      this.setItem(STORAGE_KEYS.COURSES, prepared.updatedCourses);
    }

    this.recordAuditLog({
      actor,
      category: prepared.didChangePassword ? 'security' : 'user',
      actionCode: prepared.didChangePassword ? 'USER_PROFILE_AND_PASSWORD_UPDATED' : 'USER_PROFILE_UPDATED',
      actionLabel:
        actor.id === updatedUser.id
          ? 'မိမိအကောင့် အချက်အလက် ပြင်ဆင်ခြင်း (Self Profile Updated)'
          : 'အကောင့် အချက်အလက် ပြင်ဆင်ခြင်း (User Account Info Edited)',
      severity: prepared.didChangePassword ? 'warning' : 'info',
      targetType: 'user',
      targetId: updatedUser.id,
      targetName: `${updatedUser.name} (@${updatedUser.username})`,
      summary: `${actor.name} သည် "${updatedUser.name}" (@${updatedUser.username} · ${updatedUser.role}) ၏ အကောင့်အချက်အလက်${
        prepared.didChangePassword ? ' နှင့် Password' : ''
      } များကို ပြင်ဆင်သိမ်းဆည်းခဲ့ပါသည်။`,
      details: `Email: ${updatedUser.email} | Phone: ${updatedUser.phone || '—'} | Title: ${
        updatedUser.title || '—'
      } | Gender: ${updatedUser.gender || '—'} | Address: ${updatedUser.address || '—'}${
        prepared.didChangePassword ? ' | Password: Updated (ENC_V1)' : ''
      }`,
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('classroom-realtime-sync'));
    }
  }

  /**
   * Verified Async Account Update:
   * Awaits Supabase confirmation (`classroom-admin` Edge Function -> direct SQL fallback) BEFORE reporting success,
   * so edits and password changes genuinely persist to Supabase and errors are surfaced clearly.
   */
  static async updateUserAccountInfoVerified(
    targetUserId: string,
    updates: {
      name: string;
      username: string;
      email: string;
      phone?: string;
      title?: string;
      gender?: 'male' | 'female' | 'other';
      address?: string;
      newPassword?: string;
      enrolledCourseIds?: string[];
    }
  ): Promise<{ success: boolean; user?: User; error?: string }> {
    const prepared = this.prepareUserAccountUpdate(targetUserId, updates);
    if (!prepared.success || !prepared.updatedUser) {
      return { success: false, error: prepared.error };
    }

    const cloudRes = await SupabaseService.adminUpdateUserAccountInCloud({
      targetUserId,
      updates: {
        ...updates,
        newPassword: prepared.cleanNewPwd,
      },
      updatedUser: prepared.updatedUser,
      changedCourses: prepared.changedCourses || [],
    });

    if (!cloudRes.success) {
      return {
        success: false,
        error:
          cloudRes.error ||
          'Supabase Database သို့ သိမ်းဆည်းရာတွင် မအောင်မြင်ပါ။ ကျေးဇူးပြု၍ ထပ်မံကြိုးစားပါ။',
      };
    }

    this.commitPreparedUserAccountUpdate(prepared);
    return { success: true, user: prepared.updatedUser };
  }

  /**
   * Backward-compatible synchronous wrapper (prefer `updateUserAccountInfoVerified` in UI forms).
   */
  static updateUserAccountInfo(
    targetUserId: string,
    updates: {
      name: string;
      username: string;
      email: string;
      phone?: string;
      title?: string;
      gender?: 'male' | 'female' | 'other';
      address?: string;
      newPassword?: string;
      enrolledCourseIds?: string[];
    }
  ): { success: boolean; user?: User; error?: string } {
    const prepared = this.prepareUserAccountUpdate(targetUserId, updates);
    if (!prepared.success || !prepared.updatedUser) {
      return { success: false, error: prepared.error };
    }

    this.commitPreparedUserAccountUpdate(prepared);

    SupabaseService.adminUpdateUserAccountInCloud({
      targetUserId,
      updates: {
        ...updates,
        newPassword: prepared.cleanNewPwd,
      },
      updatedUser: prepared.updatedUser,
      changedCourses: prepared.changedCourses || [],
    }).catch(() => {});

    return { success: true, user: prepared.updatedUser };
  }

  static acceptAcademyRules(userId: string): User | null {
    const users = this.getAllUsers();
    const userIndex = users.findIndex((u) => u.id === userId);
    if (userIndex === -1) return null;

    const acceptedStamp = new Date().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    const resolvedPwd =
      this.resolveStoredEncryptedPasswordForUser(users[userIndex]) || users[userIndex].password;

    users[userIndex] = {
      ...users[userIndex],
      password: resolvedPwd,
      rulesAccepted: true,
      rulesAcceptedAt: acceptedStamp,
    };
    this.setItem(STORAGE_KEYS.USERS, users);

    const currentLogged = this.getCurrentUser();
    if (currentLogged && currentLogged.id === userId) {
      this.setCurrentUser(users[userIndex]);
    }

    try {
      SupabaseService.upsertProfile(users[userIndex], true).catch(() => {});
    } catch {
      // ignore
    }

    return users[userIndex];
  }

  static changePassword(
    userId: string,
    oldPassword: string,
    newPassword: string
  ): { success: boolean; error?: string } {
    const users = this.getAllUsers();
    const userIndex = users.findIndex((u) => u.id === userId);
    if (userIndex === -1) {
      return { success: false, error: 'အသုံးပြုသူ အကောင့် မတွေ့ရှိပါ။' };
    }

    if (!this.checkPasswordForUser(users[userIndex], oldPassword.trim())) {
      return { success: false, error: 'လက်ရှိ လျှို့ဝှက်နံပါတ် (Current Password) မှားယွင်းနေပါသည်။' };
    }

    if (!newPassword || newPassword.trim().length < 4) {
      return { success: false, error: 'လျှို့ဝှက်နံပါတ် အသစ်သည် အနည်းဆုံး ၄ လုံး ရှိရပါမည်။' };
    }

    const encryptedNewPwd = encryptPassword(
      newPassword.trim(),
      users[userIndex].role,
      users[userIndex].id
    );
    const changedStamp = new Date().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const targetUName = (users[userIndex].username || '').trim().replace(/^@+/, '').toLowerCase();
    const targetEmail = (users[userIndex].email || '').trim().toLowerCase();

    // Update all matching records in users list (by id, username, or email) so no duplicate local entry retains an old password
    users.forEach((u, idx) => {
      const uName = (u.username || '').trim().replace(/^@+/, '').toLowerCase();
      const uEmail = (u.email || '').trim().toLowerCase();
      if (
        u.id === userId ||
        (targetUName && targetUName !== 'user' && uName === targetUName) ||
        (targetEmail && uEmail === targetEmail)
      ) {
        users[idx] = {
          ...u,
          password: encryptPassword(newPassword.trim(), u.role, u.id),
          mustChangePassword: false,
          passwordChangedAt: changedStamp,
        };
      }
    });

    this.recordPasswordInLedger(users[userIndex], encryptedNewPwd, changedStamp);
    this.markLocalWrite(userId);
    this.setItem(STORAGE_KEYS.USERS, users);

    const currentLogged = this.getCurrentUser();
    if (currentLogged && currentLogged.id === userId) {
      currentLogged.password = encryptedNewPwd;
      currentLogged.mustChangePassword = false;
      currentLogged.passwordChangedAt = changedStamp;
      this.setCurrentUser(currentLogged);
    }

    try {
      SupabaseService.upsertProfile(users[userIndex], true).catch(() => {});
    } catch {
      // ignore
    }

    if (users[userIndex].role === 'admin' || users[userIndex].role === 'co_admin') {
      this.recordAuditLog({
        actor: users[userIndex],
        category: 'security',
        actionCode: 'PASSWORD_CHANGED',
        actionLabel: 'ကိုယ်ပိုင် စကားဝှက် ပြောင်းလဲခြင်း (Own Password Changed)',
        severity: 'warning',
        targetType: 'user',
        targetId: users[userIndex].id,
        targetName: `${users[userIndex].name} (@${users[userIndex].username})`,
        summary: `${users[userIndex].name} (@${users[userIndex].username}) သည် မိမိ၏ အကောင့် Password ကို အသစ်ပြောင်းလဲခဲ့ပါသည် (ENC_V1 Encrypted)။`,
      });
    }

    return { success: true };
  }

  /**
   * Mandatory First-Login Password Change for newly created Student, Co-Admin, and Admin accounts.
   */
  static completeFirstLoginPasswordChange(
    userId: string,
    newPassword: string
  ): { success: boolean; user?: User; error?: string } {
    const users = this.getAllUsers();
    const userIndex = users.findIndex((u) => u.id === userId);
    if (userIndex === -1) {
      return { success: false, error: 'အသုံးပြုသူ အကောင့် မတွေ့ရှိပါ။' };
    }

    const cleanNew = (newPassword || '').trim();
    if (cleanNew.length < 4) {
      return {
        success: false,
        error: 'Password အသစ်သည် အနည်းဆုံး စာလုံး (၄) လုံး ရှိရပါမည်။',
      };
    }

    // Ensure the user actually picks a NEW password different from the default temporary password
    if (cleanNew === getDefaultPasswordForRole(users[userIndex].role)) {
      return {
        success: false,
        error: 'ယာယီ Password အဟောင်းနှင့် တူညီနေပါသည်။ မိမိကိုယ်ပိုင် Password အသစ်တစ်ခု ပြောင်းလဲသတ်မှတ်ပေးပါ။',
      };
    }

    const changedStamp = new Date().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    const encryptedNewPwd = encryptPassword(
      cleanNew,
      users[userIndex].role,
      users[userIndex].id
    );

    const targetUName = (users[userIndex].username || '').trim().replace(/^@+/, '').toLowerCase();
    const targetEmail = (users[userIndex].email || '').trim().toLowerCase();
    users.forEach((u, idx) => {
      const uName = (u.username || '').trim().replace(/^@+/, '').toLowerCase();
      const uEmail = (u.email || '').trim().toLowerCase();
      if (
        u.id === userId ||
        (targetUName && targetUName !== 'user' && uName === targetUName) ||
        (targetEmail && uEmail === targetEmail)
      ) {
        users[idx] = {
          ...u,
          password: encryptPassword(cleanNew, u.role, u.id),
          mustChangePassword: false,
          passwordChangedAt: changedStamp,
        };
      }
    });

    this.recordPasswordInLedger(users[userIndex], encryptedNewPwd, changedStamp);
    this.markLocalWrite(userId);
    this.setItem(STORAGE_KEYS.USERS, users);

    const currentLogged = this.getCurrentUser();
    if (currentLogged && currentLogged.id === userId) {
      this.setCurrentUser(users[userIndex]);
    }

    try {
      SupabaseService.upsertProfile(users[userIndex], true).catch(() => {});
    } catch {
      // ignore
    }

    this.recordAuditLog({
      actor: users[userIndex],
      category: 'security',
      actionCode: 'PASSWORD_CHANGED',
      actionLabel: 'ပထမဆုံးအကြိမ် အကောင့်ဝင်ချိန် ကိုယ်ပိုင်စကားဝှက် အသစ်ပြောင်းလဲခြင်း (First-Login Password Changed)',
      severity: 'info',
      targetType: 'user',
      targetId: users[userIndex].id,
      targetName: `${users[userIndex].name} (@${users[userIndex].username})`,
      summary: `${users[userIndex].name} (@${users[userIndex].username} · ${users[userIndex].role.toUpperCase()}) သည် ပထမဆုံးအကြိမ် အကောင့်ဝင်ရောက်ချိန်တွင် ကိုယ်ပိုင် Password အသစ်သို့ ပြောင်းလဲသတ်မှတ်ခဲ့ပါသည်။`,
    });

    return { success: true, user: users[userIndex] };
  }

  /**
   * Verified Async Primary Admin-ONLY password reset.
   * Strictly rejects Co-Admin and Student callers, guards against bullet masks, and awaits Supabase persistence.
   */
  static async adminUpdateStudentPasswordVerified(
    studentId: string,
    newPassword: string
  ): Promise<{ success: boolean; error?: string }> {
    const currentLogged = this.getCurrentUser();
    if (!this.isVerifiedPrimaryAdmin(currentLogged)) {
      return {
        success: false,
        error: 'ခွင့်ပြုချက် မရှိပါ: Password ပြင်ဆင်ခွင့်သည် Main Admin တစ်ဦးတည်းသာ ရှိပါသည်။',
      };
    }

    const users = this.getAllUsers();
    const userIndex = users.findIndex((u) => u.id === studentId);
    if (userIndex === -1) {
      return { success: false, error: 'အကောင့် မတွေ့ရှိပါ။' };
    }

    if (users[userIndex].role === 'admin' && users[userIndex].id !== currentLogged!.id) {
      return {
        success: false,
        error: 'ခွင့်ပြုချက် မရှိပါ: အခြား Main Admin ၏ စကားဝှက်ကို ပြောင်းလဲခွင့်မရှိပါ။',
      };
    }

    const cleanNew = (newPassword || '').trim();
    if (!cleanNew || cleanNew.length < 4 || isMaskedPasswordPlaceholder(cleanNew)) {
      return {
        success: false,
        error: 'လျှို့ဝှက်နံပါတ်အသစ်သည် အနည်းဆုံး ၄ လုံး ရှိရပါမည် (•••• ကို မသုံးပါနှင့်)။',
      };
    }

    const changedStamp = new Date().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const encryptedNewPwd = encryptPassword(
      cleanNew,
      users[userIndex].role,
      users[userIndex].id
    );

    const updatedTarget: User = {
      ...users[userIndex],
      password: encryptedNewPwd,
      mustChangePassword: false,
      passwordChangedAt: changedStamp,
    };

    const cloudRes = await SupabaseService.adminResetPasswordInCloud(
      studentId,
      cleanNew,
      updatedTarget
    );
    if (!cloudRes.success) {
      return {
        success: false,
        error:
          cloudRes.error ||
          'Supabase Database တွင် Password အသစ် သိမ်းဆည်းမှု မအောင်မြင်ပါ။',
      };
    }

    const targetUName = (users[userIndex].username || '').trim().replace(/^@+/, '').toLowerCase();
    const targetEmail = (users[userIndex].email || '').trim().toLowerCase();
    users.forEach((u, idx) => {
      const uName = (u.username || '').trim().replace(/^@+/, '').toLowerCase();
      const uEmail = (u.email || '').trim().toLowerCase();
      if (
        u.id === studentId ||
        (targetUName && targetUName !== 'user' && uName === targetUName) ||
        (targetEmail && uEmail === targetEmail)
      ) {
        users[idx] = {
          ...u,
          password: encryptPassword(cleanNew, u.role, u.id),
          mustChangePassword: false,
          passwordChangedAt: changedStamp,
        };
      }
    });

    this.recordPasswordInLedger(users[userIndex], encryptedNewPwd, changedStamp);
    this.markLocalWrite(studentId);
    this.setItem(STORAGE_KEYS.USERS, users);

    if (currentLogged && currentLogged.id === studentId) {
      this.setCurrentUser({
        ...currentLogged,
        password: encryptedNewPwd,
        mustChangePassword: false,
        passwordChangedAt: changedStamp,
      });
    }

    const targetUser = users[userIndex];
    this.recordAuditLog({
      actor: currentLogged!,
      category: 'security',
      actionCode: 'PASSWORD_RESET',
      actionLabel: 'အကောင့် စကားဝှက် ပြန်လည်သတ်မှတ်ပေးခြင်း (Password Reset)',
      severity: 'warning',
      targetType: 'user',
      targetId: targetUser.id,
      targetName: `${targetUser.name} (@${targetUser.username})`,
      summary: `${
        targetUser.role === 'student' ? 'ကျောင်းသား' : targetUser.role.toUpperCase()
      } "${targetUser.name}" (@${targetUser.username}) ၏ Password အသစ်ကို Main Admin မှ ပြောင်းလဲသိမ်းဆည်းပေးခဲ့ပါသည်။`,
      details: `Target Role: ${targetUser.role.toUpperCase()} | Encryption: ENC_V1 (${getEncryptedHashFingerprint(
        targetUser.password,
        targetUser.role,
        targetUser.id
      )})`,
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('classroom-realtime-sync'));
    }

    return { success: true };
  }

  static adminUpdateStudentPassword(
    studentId: string,
    newPassword: string
  ): { success: boolean; error?: string } {
    const currentLogged = this.getCurrentUser();
    if (!this.isVerifiedPrimaryAdmin(currentLogged)) {
      return {
        success: false,
        error: 'ခွင့်ပြုချက် မရှိပါ: Password ပြင်ဆင်ခွင့်သည် Main Admin တစ်ဦးတည်းသာ ရှိပါသည်။',
      };
    }

    const users = this.getAllUsers();
    const userIndex = users.findIndex((u) => u.id === studentId);
    if (userIndex === -1) {
      return { success: false, error: 'အကောင့် မတွေ့ရှိပါ။' };
    }

    if (users[userIndex].role === 'admin' && users[userIndex].id !== currentLogged!.id) {
      return {
        success: false,
        error: 'ခွင့်ပြုချက် မရှိပါ: အခြား Main Admin ၏ စကားဝှက်ကို ပြောင်းလဲခွင့်မရှိပါ။',
      };
    }

    const cleanNew = (newPassword || '').trim();
    if (!cleanNew || cleanNew.length < 4 || isMaskedPasswordPlaceholder(cleanNew)) {
      return {
        success: false,
        error: 'လျှို့ဝှက်နံပါတ်အသစ်သည် အနည်းဆုံး ၄ လုံး ရှိရပါမည်။',
      };
    }

    const changedStamp = new Date().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const encryptedNewPwd = encryptPassword(
      cleanNew,
      users[userIndex].role,
      users[userIndex].id
    );

    const targetUName = (users[userIndex].username || '').trim().replace(/^@+/, '').toLowerCase();
    const targetEmail = (users[userIndex].email || '').trim().toLowerCase();
    users.forEach((u, idx) => {
      const uName = (u.username || '').trim().replace(/^@+/, '').toLowerCase();
      const uEmail = (u.email || '').trim().toLowerCase();
      if (
        u.id === studentId ||
        (targetUName && targetUName !== 'user' && uName === targetUName) ||
        (targetEmail && uEmail === targetEmail)
      ) {
        users[idx] = {
          ...u,
          password: encryptPassword(cleanNew, u.role, u.id),
          mustChangePassword: false,
          passwordChangedAt: changedStamp,
        };
      }
    });

    this.recordPasswordInLedger(users[userIndex], encryptedNewPwd, changedStamp);
    this.markLocalWrite(studentId);
    this.setItem(STORAGE_KEYS.USERS, users);

    if (currentLogged && currentLogged.id === studentId) {
      this.setCurrentUser({
        ...currentLogged,
        password: encryptedNewPwd,
        mustChangePassword: false,
        passwordChangedAt: changedStamp,
      });
    }

    SupabaseService.adminResetPasswordInCloud(studentId, cleanNew, users[userIndex]).catch(
      () => {}
    );

    const targetUser = users[userIndex];
    this.recordAuditLog({
      actor: currentLogged!,
      category: 'security',
      actionCode: 'PASSWORD_RESET',
      actionLabel: 'အကောင့် စကားဝှက် ပြန်လည်သတ်မှတ်ပေးခြင်း (Password Reset)',
      severity: 'warning',
      targetType: 'user',
      targetId: targetUser.id,
      targetName: `${targetUser.name} (@${targetUser.username})`,
      summary: `${targetUser.role === 'student' ? 'ကျောင်းသား' : targetUser.role.toUpperCase()} "${targetUser.name}" (@${targetUser.username}) ၏ Password အသစ်ကို ပြောင်းလဲသတ်မှတ်ပေးခဲ့ပါသည်။`,
      details: `Target Role: ${targetUser.role.toUpperCase()} | Encryption: ENC_V1 (${getEncryptedHashFingerprint(
        targetUser.password,
        targetUser.role,
        targetUser.id
      )})`,
    });

    return { success: true };
  }

  static deleteUser(userId: string): { success: boolean; error?: string } {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return { success: false, error: 'ခွင့်ပြုချက် မရှိပါ။' };
    }

    const rawUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
    const users = this.getAllUsers();
    const target = users.find((u) => u.id === userId) || rawUsers.find((u) => u.id === userId);
    if (!target) {
      return { success: false, error: 'အသုံးပြုသူ မတွေ့ရှိပါ။' };
    }
    if (currentLogged.role === 'co_admin' && target.role === 'admin') {
      return { success: false, error: 'ခွင့်ပြုချက် မရှိပါ: Main Admin အကောင့်အား Co-Admin မှ ဖျက်ခွင့်မရှိပါ။' };
    }
    if (currentLogged.role === 'co_admin' && target.role === 'co_admin' && currentLogged.id !== target.id) {
      return { success: false, error: 'ခွင့်ပြုချက် မရှိပါ: Co-Admin အကောင့်အား Primary Admin မှသာ ဖျက်ခွင့်ရှိပါသည်။' };
    }
    const adminCount = users.filter((u) => u.role === 'admin').length;
    if (target.role === 'admin' && adminCount <= 1) {
      return { success: false, error: 'တစ်ခုတည်းသော Primary Admin အား ဖျက်၍မရပါ။' };
    }

    const targetUName = (target.username || '').trim().replace(/^@+/, '').toLowerCase();
    const targetEmail = (target.email || '').trim().toLowerCase();

    // Match target user ID plus any duplicate/initial user entries sharing the same username or email
    const matchingUserIds = new Set<string>([userId, target.id]);
    [...rawUsers, ...INITIAL_USERS].forEach((u) => {
      const uName = (u.username || '').trim().replace(/^@+/, '').toLowerCase();
      const uEmail = (u.email || '').trim().toLowerCase();
      if (
        u.id === userId ||
        (targetUName && targetUName !== 'user' && uName === targetUName) ||
        (targetEmail && uEmail === targetEmail)
      ) {
        matchingUserIds.add(u.id);
      }
    });
    const allDeletedUserIds = Array.from(matchingUserIds);

    this.recordDeletedIds(allDeletedUserIds);
    this.recordDeletedUserMeta(
      targetUName ? [targetUName] : [],
      targetEmail ? [targetEmail] : []
    );
    this.removeUserFromPasswordLedger(
      allDeletedUserIds,
      targetUName ? [targetUName] : [],
      targetEmail ? [targetEmail] : []
    );
    allDeletedUserIds.forEach((id) => {
      this.clearLocalWrite(id);
      this.markLocalWrite(`del:${id}`);
    });

    const updatedUsers = rawUsers.filter((u) => !matchingUserIds.has(u.id));
    this.setItem(STORAGE_KEYS.USERS, updatedUsers);

    if (currentLogged && matchingUserIds.has(currentLogged.id)) {
      this.logout();
    }

    // Remove from all course enrollments (and only upsert courses that actually had this student enrolled to save Egress!)
    const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    let coursesChanged = false;
    const updatedCourses = courses.map((c) => {
      const hadStudent = c.enrolledStudentIds.some((id) => matchingUserIds.has(id));
      if (!hadStudent) return c;
      coursesChanged = true;
      const updatedCourse: Course = {
        ...c,
        enrolledStudentIds: c.enrolledStudentIds.filter((id) => !matchingUserIds.has(id)),
      };
      this.markLocalWrite(updatedCourse.id);
      try {
        SupabaseService.upsertCourse(updatedCourse).catch(() => {});
      } catch {
        // ignore
      }
      return updatedCourse;
    });
    if (coursesChanged) {
      this.setItem(STORAGE_KEYS.COURSES, updatedCourses);
    }

    // Clean up attendance records for the deleted user
    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    let attChanged = false;
    const updatedSessions = sessions.map((s) => {
      if (!s.records) return s;
      const hasRec = allDeletedUserIds.some((id) => id in s.records);
      if (!hasRec) return s;
      attChanged = true;
      const nextRecs = { ...s.records };
      allDeletedUserIds.forEach((id) => {
        delete nextRecs[id];
      });
      return { ...s, records: nextRecs };
    });
    if (attChanged) {
      this.setItem(STORAGE_KEYS.ATTENDANCE, updatedSessions);
    }

    // Clean up likes & comments authored by the deleted user on posts
    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    let postsChanged = false;
    const updatedPosts = posts.map((p) => {
      const hadLike = (p.likes || []).some((id) => matchingUserIds.has(id));
      const hadComment = (p.comments || []).some((cm) => matchingUserIds.has(cm.authorId));
      if (!hadLike && !hadComment) return p;
      postsChanged = true;
      return {
        ...p,
        likes: (p.likes || []).filter((id) => !matchingUserIds.has(id)),
        comments: (p.comments || []).filter((cm) => !matchingUserIds.has(cm.authorId)),
      };
    });
    if (postsChanged) {
      this.setItem(STORAGE_KEYS.POSTS, updatedPosts);
    }

    // Clean up local student submissions, quiz submissions, progress, private notes & notifications
    const submissions = this.getItem<AssignmentSubmission[]>(STORAGE_KEYS.SUBMISSIONS, INITIAL_SUBMISSIONS);
    const removedSubIds = submissions
      .filter((s) => matchingUserIds.has(s.studentId))
      .map((s) => s.id);
    this.recordDeletedIds(removedSubIds);
    this.setItem(
      STORAGE_KEYS.SUBMISSIONS,
      submissions.filter((s) => !matchingUserIds.has(s.studentId))
    );

    const quizSubs = this.getItem<QuizSubmission[]>(STORAGE_KEYS.QUIZ_SUBMISSIONS, INITIAL_QUIZ_SUBMISSIONS);
    this.setItem(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      quizSubs.filter((qs) => !matchingUserIds.has(qs.studentId))
    );

    const allProgress = this.getItem<StudentProgress[]>(STORAGE_KEYS.PROGRESS, INITIAL_PROGRESS);
    this.setItem(
      STORAGE_KEYS.PROGRESS,
      allProgress.filter((p) => !matchingUserIds.has(p.studentId))
    );

    const privateNotes = this.getItem<Array<{ id: string; studentId: string }>>(
      STORAGE_KEYS.PRIVATE_NOTES,
      []
    );
    this.setItem(
      STORAGE_KEYS.PRIVATE_NOTES,
      privateNotes.filter((pn) => !matchingUserIds.has(pn.studentId))
    );

    const notifs = this.getItem<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, INITIAL_NOTIFICATIONS);
    this.setItem(
      STORAGE_KEYS.NOTIFICATIONS,
      notifs.filter((n) => !matchingUserIds.has(n.userId))
    );

    // Auto-delete from Supabase SQL database (by all matching IDs + username + email)
    allDeletedUserIds.forEach((delId) => {
      try {
        SupabaseService.deleteProfile(delId, targetUName, targetEmail).catch(() => {});
      } catch {
        // ignore
      }
    });

    this.recordAuditLog({
      actor: currentLogged,
      category: 'user',
      actionCode: 'USER_DELETED',
      actionLabel: 'အကောင့် ဖျက်သိမ်းခြင်း (Account Deleted)',
      severity: 'critical',
      targetType: 'user',
      targetId: target.id,
      targetName: `${target.name} (@${target.username})`,
      summary: `${target.role === 'student' ? 'ကျောင်းသား' : target.role.toUpperCase()} အကောင့် "${target.name}" (@${target.username}) ကို စနစ်မှ အပြီးတိုင် ဖျက်သိမ်းခဲ့ပါသည်။`,
      details: `Deleted Email: ${target.email} | Role: ${target.role.toUpperCase()} | Submissions cleaned: ${removedSubIds.length}`,
    });

    return { success: true };
  }

  static deleteStudent(studentId: string): boolean {
    return this.deleteUser(studentId).success;
  }

  /**
   * Dispatches a visible sync warning toast/banner when a critical Supabase write fails.
   */
  static notifyCloudSyncError(actionLabel: string, error?: unknown): void {
    const errText = error instanceof Error ? error.message : '';
    console.warn(`[ClassroomDB] Cloud sync failed for ${actionLabel}:`, error || 'returned false');
    if (typeof window !== 'undefined') {
      const message = `⚠️ Cloud Sync သတိပေးချက် (${actionLabel}): Supabase Cloud သို့ သိမ်းဆည်းရာတွင် အခက်အခဲရှိနေပါသည်${
        errText ? ` (${errText})` : ''
      }။ စက်ထဲတွင် သိမ်းဆည်းထားပြီး အင်တာနက်လိုင်းကောင်းသည်နှင့် Sync ပြန်လုပ်ပေးပါမည်။`;
      window.dispatchEvent(
        new CustomEvent('classroom-sync-error', {
          detail: { actionLabel, message, timestamp: Date.now() },
        })
      );
    }
  }

  // Custom Classroom Ordering Helper (Admin & Co-Admin custom order reflected for all users)
  static sortCoursesByCustomOrder(courses: Course[]): Course[] {
    return courses
      .map((course, idx) => ({
        course,
        idx,
        order:
          typeof course.sortOrder === 'number' && Number.isFinite(course.sortOrder)
            ? course.sortOrder
            : idx + 1,
      }))
      .sort((a, b) => {
        if (a.order !== b.order) return a.order - b.order;
        return a.idx - b.idx;
      })
      .map((entry, normalizedIdx) => ({
        ...entry.course,
        sortOrder: normalizedIdx + 1,
      }));
  }

  /**
   * Checks if a student is enrolled in a course by ID or by matching username/email alias,
   * automatically healing `course.enrolledStudentIds` if an alias ID was used.
   */
  static isStudentEnrolledInCourse(course: Course | undefined | null, student: User | undefined | null): boolean {
    if (!course || !student) return false;
    if (student.role === 'admin' || student.role === 'co_admin') return true;
    const enrolledIds = course.enrolledStudentIds || [];
    if (enrolledIds.includes(student.id)) return true;

    const stuUName = (student.username || '').trim().replace(/^@+/, '').toLowerCase();
    const stuEmail = (student.email || '').trim().toLowerCase();
    if (!stuUName && !stuEmail) return false;

    const allUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
    const enrolledSet = new Set(enrolledIds);
    const matchedAlias = allUsers.some((u) => {
      if (!u || !enrolledSet.has(u.id)) return false;
      const uName = (u.username || '').trim().replace(/^@+/, '').toLowerCase();
      const uEmail = (u.email || '').trim().toLowerCase();
      return (
        (stuUName && stuUName !== 'user' && uName === stuUName) ||
        (stuEmail && uEmail === stuEmail)
      );
    });
    return matchedAlias;
  }

  /**
   * Resilient lookup for a student's attendance record in a session:
   * 1. Direct lookup by `student.id` in `session.records`
   * 2. For the currently logged-in student: fallback to persistent local check-in ledger (`classroom_my_attendance_checkins_v1`)
   * 3. Alias fallback by matching `studentId` or normalized `studentName`
   */
  static getStudentAttendanceRecord(
    session: AttendanceSession | undefined | null,
    student: Pick<User, 'id' | 'name'> | string | undefined | null
  ): AttendanceRecord | undefined {
    if (!session || !student) return undefined;
    const records = session.records || {};
    const stuId = typeof student === 'string' ? student : student.id;
    const stuName = typeof student === 'string' ? '' : (student.name || '').trim().toLowerCase();

    if (stuId && records[stuId]) {
      return records[stuId];
    }

    // Check persistent local self-check-in ledger if not explicitly cleared
    if (stuId && !this.isRecentLocalWrite(`att-clear:${session.id}:${stuId}`, 60_000)) {
      const localSaved = this.getStudentLocalCheckIn(session.id, stuId);
      if (localSaved?.record) {
        return localSaved.record;
      }
    }

    for (const rec of Object.values(records)) {
      if (!rec || typeof rec !== 'object' || !('status' in rec)) continue;
      if (stuId && rec.studentId === stuId) {
        if (rec.status !== 'absent') return rec;
      }
      if (stuName && (rec.studentName || '').trim().toLowerCase() === stuName) {
        if (rec.status !== 'absent') return rec;
      }
    }

    // Fallback: If the student has an APPROVED leave request for this course & session.date,
    // automatically treat them as 'excused' (Auto Excused) even if the session was created before/after
    const approvedLeaves = this.getApprovedLeaveRequestsForDate(session.courseId, session.date);
    const matchingLeave = approvedLeaves.find(
      (n) =>
        (stuId && n.studentId === stuId) ||
        (stuName && (n.studentName || '').trim().toLowerCase() === stuName)
    );
    if (matchingLeave) {
      return {
        studentId: matchingLeave.studentId,
        studentName: matchingLeave.studentName,
        status: 'excused',
        checkedInAt: matchingLeave.repliedAt,
        checkedInAtMs: matchingLeave.repliedAtMs || matchingLeave.updatedAtMs,
        checkedInBy: 'instructor',
        note: `ခွင့်တိုင်ကြားစာ ခွင့်ပြုပြီး (${matchingLeave.repliedByName || 'Instructor'})`,
      };
    }

    if (stuId && records[stuId]) {
      return records[stuId];
    }
    return undefined;
  }

  /**
   * Returns all enrolled students for a course, including any student who has checked into one of the course's
   * attendance sessions even if their profile hasn't been synced into `localStorage.USERS` yet.
   */
  static getEnrolledStudentsForCourse(
    course: Course | undefined | null,
    sessions?: AttendanceSession[]
  ): User[] {
    if (!course) return [];
    const deletedSet = new Set(this.getDeletedIds());
    const allUsers = this.getAllUsers();
    const enrolledSet = new Set(course.enrolledStudentIds || []);
    const resultMap = new Map<string, User>();
    const seenNames = new Set<string>();

    for (const u of allUsers) {
      if (u && u.role === 'student' && !deletedSet.has(u.id) && enrolledSet.has(u.id)) {
        resultMap.set(u.id, u);
        if (u.name) seenNames.add(u.name.trim().toLowerCase());
      }
    }

    // Also include any student who has an active check-in record in the course's sessions
    // so an Instructor NEVER misses a student who clicked "Present" even before profile catalog refresh
    const sessionList = sessions || this.getAttendanceSessions(course.id);
    for (const sess of sessionList) {
      if (!sess?.records) continue;
      for (const [recKey, rec] of Object.entries(sess.records)) {
        if (!rec || typeof rec !== 'object' || !('status' in rec)) continue;
        const sid = rec.studentId || recKey;
        if (!sid || sid === '__session_meta__' || deletedSet.has(sid) || resultMap.has(sid)) {
          continue;
        }
        const existingUser = allUsers.find((u) => u.id === sid && u.role === 'student');
        if (existingUser) {
          resultMap.set(sid, existingUser);
          if (existingUser.name) seenNames.add(existingUser.name.trim().toLowerCase());
        } else if (
          rec.studentName &&
          !seenNames.has(rec.studentName.trim().toLowerCase()) &&
          (enrolledSet.has(sid) || rec.status === 'present' || rec.status === 'late' || rec.status === 'excused')
        ) {
          seenNames.add(rec.studentName.trim().toLowerCase());
          resultMap.set(sid, {
            id: sid,
            name: rec.studentName,
            username: sid.replace(/^user-(stu-)?/, ''),
            email: '',
            phone: '',
            role: 'student',
            avatar: '',
          });
        }
      }
    }

    return Array.from(resultMap.values());
  }

  // Strict Course & Class Access Control (RLS simulation)
  static getCourses(currentUser: User): Course[] {
    const deletedSet = new Set(this.getDeletedIds());
    deletedSet.delete('course-1793601039644');
    deletedSet.delete('course-1793953578571');
    let rawCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES).filter(
      (c) => !deletedSet.has(c.id)
    );
    if (rawCourses.length === 0) {
      rawCourses = INITIAL_COURSES.filter((c) => !deletedSet.has(c.id));
      this.setItem(STORAGE_KEYS.COURSES, rawCourses);
    }
    const allCourses = this.sortCoursesByCustomOrder(rawCourses);
    if (currentUser.role === 'admin' || currentUser.role === 'co_admin') {
      return allCourses;
    }
    // Strict Visibility Rule: Students MUST ONLY see and access courses they are officially enrolled in.
    return allCourses.filter((course) => this.isStudentEnrolledInCourse(course, currentUser));
  }

  static getCourseById(courseId: string, currentUser: User): { course: Course | null; error?: string } {
    const deletedSet = new Set(this.getDeletedIds());
    deletedSet.delete('course-1793601039644');
    deletedSet.delete('course-1793953578571');
    if (deletedSet.has(courseId)) {
      return { course: null, error: 'Course not found.' };
    }
    let allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    if (allCourses.length === 0) {
      allCourses = INITIAL_COURSES;
      this.setItem(STORAGE_KEYS.COURSES, allCourses);
    }
    const course = allCourses.find((c) => c.id === courseId && !deletedSet.has(c.id));
    if (!course) {
      return { course: null, error: 'Course not found.' };
    }
    // RLS check: Admins & Co-admins can access all courses
    if (currentUser.role === 'student' && !this.isStudentEnrolledInCourse(course, currentUser)) {
      return {
        course: null,
        error: `403 Forbidden: Row-Level Security policy "Enrolled students only" denied access to course "${course.title}".`,
      };
    }
    return { course };
  }

  static enrollStudent(courseId: string, studentId: string, skipAuditLog: boolean = false): boolean {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return false;
    }
    const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    let enrolledCourse: Course | null = null;
    const updated = courses.map((course) => {
      if (course.id === courseId) {
        if (!course.enrolledStudentIds.includes(studentId)) {
          const updatedCourse = {
            ...course,
            enrolledStudentIds: [...course.enrolledStudentIds, studentId],
          };
          enrolledCourse = updatedCourse;
          this.markLocalWrite(course.id);
          try {
            SupabaseService.upsertCourse(updatedCourse)
              .then((res) => {
                if (res.success) this.clearLocalWrite(course.id);
              })
              .catch(() => {});
          } catch {
            // ignore
          }
          return updatedCourse;
        }
      }
      return course;
    });
    this.setItem(STORAGE_KEYS.COURSES, updated);

    if (enrolledCourse && !skipAuditLog) {
      const targetCourse = enrolledCourse as Course;
      const student = this.getAllUsers().find((u) => u.id === studentId);
      this.recordAuditLog({
        actor: currentLogged,
        category: 'user',
        actionCode: 'STUDENT_ENROLLED',
        actionLabel: 'အတန်းသို့ ကျောင်းသား စာရင်းသွင်းခြင်း (Student Enrolled)',
        severity: 'info',
        targetType: 'user',
        targetId: studentId,
        targetName: student ? `${student.name} (@${student.username})` : studentId,
        courseId: targetCourse.id,
        courseCode: targetCourse.code,
        courseTitle: targetCourse.title,
        summary: `ကျောင်းသား "${student ? student.name : studentId}" ကို "${targetCourse.code} — ${targetCourse.title}" အတန်းသို့ ဝင်ခွင့်ပြု (Enroll) ခဲ့ပါသည်။`,
      });
    }
    return true;
  }

  static unenrollStudent(courseId: string, studentId: string): boolean {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return false;
    }
    const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    let unenrolledCourse: Course | null = null;
    const updated = courses.map((course) => {
      if (course.id === courseId && course.enrolledStudentIds.includes(studentId)) {
        const updatedCourse = {
          ...course,
          enrolledStudentIds: course.enrolledStudentIds.filter((id) => id !== studentId),
        };
        unenrolledCourse = updatedCourse;
        this.markLocalWrite(course.id);
        try {
          SupabaseService.upsertCourse(updatedCourse)
            .then((res) => {
              if (res.success) this.clearLocalWrite(course.id);
            })
            .catch(() => {});
        } catch {
          // ignore
        }
        return updatedCourse;
      }
      return course;
    });
    this.setItem(STORAGE_KEYS.COURSES, updated);

    if (unenrolledCourse) {
      const targetCourse = unenrolledCourse as Course;
      const student = this.getAllUsers().find((u) => u.id === studentId);
      this.recordAuditLog({
        actor: currentLogged,
        category: 'user',
        actionCode: 'STUDENT_UNENROLLED',
        actionLabel: 'အတန်းမှ ကျောင်းသား ဖယ်ရှားခြင်း (Student Unenrolled)',
        severity: 'warning',
        targetType: 'user',
        targetId: studentId,
        targetName: student ? `${student.name} (@${student.username})` : studentId,
        courseId: targetCourse.id,
        courseCode: targetCourse.code,
        courseTitle: targetCourse.title,
        summary: `ကျောင်းသား "${student ? student.name : studentId}" ကို "${targetCourse.code} — ${targetCourse.title}" အတန်းမှ ဖယ်ရှား (Unenroll) ခဲ့ပါသည်။`,
      });
    }
    return true;
  }

  static createCourse(newCourse: Omit<Course, 'id'>): Course {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      throw new Error('Unauthorized: Only Admin or Co-Admin can create courses.');
    }
    const existing = this.sortCoursesByCustomOrder(
      this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES)
    );
    const id = `course-${Date.now()}`;
    const course: Course = { ...newCourse, id, sortOrder: 1 };
    const shifted = existing.map((c, idx) => {
      const next = { ...c, sortOrder: idx + 2 };
      this.markLocalWrite(next.id);
      return next;
    });
    const updatedList = [course, ...shifted];
    this.markLocalWrite(course.id);
    this.setItem(STORAGE_KEYS.COURSES, updatedList);
    updatedList.forEach((c) => {
      try {
        SupabaseService.upsertCourse(c).catch(() => {});
      } catch {
        // ignore
      }
    });

    this.recordAuditLog({
      actor: currentLogged,
      category: 'course',
      actionCode: 'COURSE_CREATED',
      actionLabel: 'အတန်းအသစ် ဖွင့်လှစ်ခြင်း (Classroom Created)',
      severity: 'info',
      targetType: 'course',
      targetId: course.id,
      targetName: `${course.code} — ${course.title}`,
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      summary: `အတန်းအသစ် "${course.code}: ${course.title}" (${course.batch} · ${course.section}) ကို ဖန်တီးဖွင့်လှစ်ခဲ့ပါသည်။`,
      details: `Instructor: ${course.instructorName} | Enrolled Students: ${course.enrolledStudentIds.length}`,
    });

    return course;
  }

  /**
   * Reorders all classrooms according to an ordered array of course IDs (Admin & Co-Admin)
   * and immediately persists to LocalStorage + Supabase so all devices see the new order.
   */
  static reorderCourses(orderedCourseIds: string[]): Course[] {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    }
    const currentCourses = this.sortCoursesByCustomOrder(
      this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES)
    );
    const byId = new Map<string, Course>(currentCourses.map((c) => [c.id, c]));
    const reordered: Course[] = [];
    const seen = new Set<string>();

    orderedCourseIds.forEach((id) => {
      const found = byId.get(id);
      if (found && !seen.has(id)) {
        seen.add(id);
        reordered.push(found);
      }
    });

    currentCourses.forEach((c) => {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        reordered.push(c);
      }
    });

    const normalized = reordered.map((c, index) => {
      const updatedCourse: Course = { ...c, sortOrder: index + 1 };
      this.markLocalWrite(updatedCourse.id);
      return updatedCourse;
    });

    this.setItem(STORAGE_KEYS.COURSES, normalized);
    normalized.forEach((c) => {
      try {
        SupabaseService.upsertCourse(c)
          .then((res) => {
            if (res.success) this.clearLocalWrite(c.id);
          })
          .catch(() => {});
      } catch {
        // ignore
      }
    });

    const orderPreview = normalized.map((c, idx) => `#${idx + 1} ${c.code}`).join(' → ');
    this.recordAuditLog({
      actor: currentLogged,
      category: 'course',
      actionCode: 'COURSE_REORDERED',
      actionLabel: 'အတန်း အစီအစဉ် ပြောင်းလဲခြင်း (Classrooms Reordered)',
      severity: 'info',
      targetType: 'course',
      targetName: 'Classroom Catalog Order',
      summary: `Classroom အတန်းများ၏ ပြသသည့် အစီအစဉ် (Display Order) ကို ပြောင်းလဲသတ်မှတ်ခဲ့ပါသည်။`,
      details: `New Order: ${orderPreview}`,
    });

    return normalized;
  }

  /**
   * Moves a single course up, down, to top, to bottom, or to a specific 1-based position (Admin & Co-Admin).
   */
  static moveCourseOrder(
    courseId: string,
    target: 'up' | 'down' | 'top' | 'bottom' | number
  ): Course[] {
    const currentCourses = this.sortCoursesByCustomOrder(
      this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES)
    );
    const fromIndex = currentCourses.findIndex((c) => c.id === courseId);
    if (fromIndex === -1 || currentCourses.length <= 1) {
      return currentCourses;
    }

    let toIndex = fromIndex;
    if (target === 'up') {
      toIndex = Math.max(0, fromIndex - 1);
    } else if (target === 'down') {
      toIndex = Math.min(currentCourses.length - 1, fromIndex + 1);
    } else if (target === 'top') {
      toIndex = 0;
    } else if (target === 'bottom') {
      toIndex = currentCourses.length - 1;
    } else if (typeof target === 'number' && Number.isFinite(target)) {
      toIndex = Math.max(0, Math.min(currentCourses.length - 1, Math.round(target) - 1));
    }

    if (toIndex === fromIndex) {
      return currentCourses;
    }

    const nextIds = currentCourses.map((c) => c.id);
    const [movedId] = nextIds.splice(fromIndex, 1);
    nextIds.splice(toIndex, 0, movedId);

    return this.reorderCourses(nextIds);
  }

  static updateCourseBanner(
    courseId: string,
    bannerImage: string,
    applyToAllCourses: boolean = false
  ): Course | null {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return null;
    }
    const cleanBanner = bannerImage.trim();
    if (/^(javascript|vbscript|data:text\/html)/i.test(cleanBanner)) {
      return null;
    }
    const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    let updatedCourse: Course | null = null;
    const coursesToSync: Course[] = [];
    const updated = courses.map((c) => {
      if (applyToAllCourses || c.id === courseId) {
        const nextCourse: Course = {
          ...c,
          bannerImage: cleanBanner,
        };
        if (c.id === courseId) {
          updatedCourse = nextCourse;
        }
        this.markLocalWrite(nextCourse.id);
        coursesToSync.push(nextCourse);
        return nextCourse;
      }
      return c;
    });

    if (coursesToSync.length > 0) {
      this.setItem(STORAGE_KEYS.COURSES, updated);
      coursesToSync.forEach((c) => {
        try {
          SupabaseService.upsertCourse(c)
            .then((res) => {
              if (res.success) this.clearLocalWrite(c.id);
            })
            .catch(() => {});
        } catch {
          // ignore
        }
      });

      const targetCourse = (updatedCourse || coursesToSync[0]) as Course;
      this.recordAuditLog({
        actor: currentLogged,
        category: 'course',
        actionCode: 'COURSE_BANNER_UPDATED',
        actionLabel: 'အတန်း Header ပုံ ပြောင်းလဲခြင်း (Class Header Photo Changed)',
        severity: 'info',
        targetType: 'course',
        targetId: targetCourse.id,
        targetName: applyToAllCourses
          ? `All Classrooms (${coursesToSync.length} classes)`
          : `${targetCourse.code} — ${targetCourse.title}`,
        courseId: targetCourse.id,
        courseCode: targetCourse.code,
        courseTitle: targetCourse.title,
        summary: applyToAllCourses
          ? `အတန်းအားလုံး (${coursesToSync.length} ခု) ၏ Classroom Header ဓာတ်ပုံကို တစ်ပြိုင်တည်း ပြောင်းလဲခဲ့ပါသည်။`
          : `"${targetCourse.code} — ${targetCourse.title}" အတန်း၏ Header ဓာတ်ပုံကို ပြောင်းလဲခဲ့ပါသည်။`,
      });
    }
    return updatedCourse;
  }

  private static courseHasMorePostsMap = new Map<string, boolean>();

  static hasMoreCoursePosts(courseId: string): boolean {
    if (this.courseHasMorePostsMap.has(courseId)) {
      return Boolean(this.courseHasMorePostsMap.get(courseId));
    }
    const localCount = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS).filter(
      (p) => p.courseId === courseId
    ).length;
    return localCount >= 20;
  }

  static async loadMoreCoursePosts(
    courseId: string,
    pageSize: number = 20
  ): Promise<{ loadedCount: number; hasMore: boolean }> {
    const deletedSet = new Set(this.getDeletedIds());
    const currentPosts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS).filter(
      (p) => p.id !== 'post-103' && !deletedSet.has(p.id) && !deletedSet.has(p.courseId)
    );
    const existingCoursePosts = currentPosts.filter((p) => p.courseId === courseId);
    const offset = existingCoursePosts.length;

    const remotePage = await SupabaseService.getOlderRemotePostsForCourse(
      courseId,
      offset,
      pageSize
    );
    if (!remotePage) {
      return { loadedCount: 0, hasMore: this.hasMoreCoursePosts(courseId) };
    }

    this.courseHasMorePostsMap.set(courseId, remotePage.hasMore);
    if (remotePage.posts.length === 0) {
      return { loadedCount: 0, hasMore: false };
    }

    this.markPostCloudConfirmed(remotePage.posts.map((p) => p.id));
    const postMap = new Map<string, CoursePost>();
    currentPosts.forEach((p) => postMap.set(p.id, p));

    let addedCount = 0;
    remotePage.posts.forEach((rp) => {
      if (rp.id === 'post-103' || deletedSet.has(rp.id) || deletedSet.has(rp.courseId)) return;
      if (!postMap.has(rp.id)) {
        addedCount++;
      }
      postMap.set(rp.id, {
        ...postMap.get(rp.id),
        ...rp,
      });
    });

    const merged = Array.from(postMap.values()).sort(
      (a, b) => this.getPostSortTimestamp(b) - this.getPostSortTimestamp(a)
    );
    this.setItem(STORAGE_KEYS.POSTS, merged);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('storage'));
    }
    return {
      loadedCount: addedCount,
      hasMore: remotePage.hasMore,
    };
  }

  static deleteCourse(
    courseId: string,
    currentUser: User
  ): { success: boolean; error?: string } {
    if (currentUser.role !== 'admin' && currentUser.role !== 'co_admin') {
      return {
        success: false,
        error: 'ခွင့်ပြုချက် မရှိပါ: Classroom အတန်းများကို Admin နှင့် Co-Admin အကောင့်များသာ ဖျက်သိမ်းခွင့်ရှိပါသည်။',
      };
    }

    const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const target = courses.find((c) => c.id === courseId);
    if (!target) {
      return { success: false, error: 'အတန်း ရှာမတွေ့ပါ။' };
    }

    // Collect child IDs for deletion tracking
    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    const removedPostIds = posts.filter((p) => p.courseId === courseId).map((p) => p.id);

    const assignments = this.getItem<Assignment[]>(STORAGE_KEYS.ASSIGNMENTS, INITIAL_ASSIGNMENTS);
    const removedAssIds = assignments.filter((a) => a.courseId === courseId).map((a) => a.id);

    const submissions = this.getItem<AssignmentSubmission[]>(STORAGE_KEYS.SUBMISSIONS, INITIAL_SUBMISSIONS);
    const removedSubIds = submissions.filter((s) => s.courseId === courseId).map((s) => s.id);

    const quizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
    const removedQuizIds = quizzes.filter((q) => q.courseId === courseId).map((q) => q.id);

    const attendance = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const removedAttIds = attendance.filter((att) => att.courseId === courseId).map((att) => att.id);

    this.recordDeletedIds([
      courseId,
      ...removedPostIds,
      ...removedAssIds,
      ...removedSubIds,
      ...removedQuizIds,
      ...removedAttIds,
    ]);

    // Remove course and all its child items from local storage
    this.setItem(
      STORAGE_KEYS.COURSES,
      courses.filter((c) => c.id !== courseId)
    );
    this.setItem(
      STORAGE_KEYS.POSTS,
      posts.filter((p) => p.courseId !== courseId)
    );
    this.setItem(
      STORAGE_KEYS.ASSIGNMENTS,
      assignments.filter((a) => a.courseId !== courseId)
    );
    this.setItem(
      STORAGE_KEYS.SUBMISSIONS,
      submissions.filter((s) => s.courseId !== courseId)
    );
    this.setItem(
      STORAGE_KEYS.QUIZZES,
      quizzes.filter((q) => q.courseId !== courseId)
    );
    const quizSubs = this.getItem<QuizSubmission[]>(STORAGE_KEYS.QUIZ_SUBMISSIONS, INITIAL_QUIZ_SUBMISSIONS);
    this.setItem(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      quizSubs.filter((qs) => qs.courseId !== courseId)
    );
    const progress = this.getItem<StudentProgress[]>(STORAGE_KEYS.PROGRESS, INITIAL_PROGRESS);
    this.setItem(
      STORAGE_KEYS.PROGRESS,
      progress.filter((pr) => pr.courseId !== courseId)
    );
    const notifs = this.getItem<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, INITIAL_NOTIFICATIONS);
    this.setItem(
      STORAGE_KEYS.NOTIFICATIONS,
      notifs.filter((n) => n.courseId !== courseId)
    );
    this.setItem(
      STORAGE_KEYS.ATTENDANCE,
      attendance.filter((att) => att.courseId !== courseId)
    );

    // Auto-delete course and all child records in Supabase SQL database
    try {
      SupabaseService.deleteCourse(courseId).catch(() => {});
    } catch {
      // ignore
    }

    this.recordAuditLog({
      actor: currentUser,
      category: 'course',
      actionCode: 'COURSE_DELETED',
      actionLabel: 'အတန်း ဖျက်သိမ်းခြင်း (Classroom Deleted)',
      severity: 'critical',
      targetType: 'course',
      targetId: target.id,
      targetName: `${target.code} — ${target.title}`,
      courseId: target.id,
      courseCode: target.code,
      courseTitle: target.title,
      summary: `"${target.code}: ${target.title}" (${target.batch}) အတန်းနှင့် သက်ဆိုင်ရာ သင်ခန်းစာအားလုံးကို ဖျက်သိမ်းခဲ့ပါသည်။`,
      details: `Removed Posts: ${removedPostIds.length} | Assignments: ${removedAssIds.length} | Quizzes: ${removedQuizIds.length} | Attendance Sessions: ${removedAttIds.length}`,
    });

    return { success: true };
  }

  /**
   * Automatically detects and removes any orphaned records in LocalStorage AND Supabase
   * (e.g., enrollments for deleted users, or posts/assignments/submissions/quizzes/attendance/notifications
   * referencing a classroom course, post, assignment, quiz, or user that no longer exists).
   */
  static async cleanOrphanedLocalAndCloudData(
    forceCloudSweep: boolean = false,
    skipCloudSweep: boolean = false
  ): Promise<{ localCleaned: number; cloudCleaned: number; details: string }> {
    let localCleaned = 0;
    const deletedSet = new Set(this.getDeletedIds());

    // 1. Clean valid users & courses
    const rawUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
    const validUsers = rawUsers.filter((u) => u && u.id && !deletedSet.has(u.id));
    if (validUsers.length !== rawUsers.length) {
      localCleaned += rawUsers.length - validUsers.length;
      this.setItem(STORAGE_KEYS.USERS, validUsers);
    }
    const validUserIds = new Set(validUsers.map((u) => u.id));

    const rawCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    let coursesMutated = false;
    const validCourses: Course[] = [];
    for (const c of rawCourses) {
      if (!c || !c.id || deletedSet.has(c.id)) {
        localCleaned++;
        coursesMutated = true;
        continue;
      }
      const cleanEnrolled = (c.enrolledStudentIds || []).filter(
        (stuId) => Boolean(stuId) && !deletedSet.has(stuId)
      );
      if (cleanEnrolled.length !== (c.enrolledStudentIds || []).length) {
        localCleaned += (c.enrolledStudentIds || []).length - cleanEnrolled.length;
        coursesMutated = true;
        validCourses.push({ ...c, enrolledStudentIds: cleanEnrolled });
      } else {
        validCourses.push(c);
      }
    }
    if (coursesMutated) {
      this.setItem(STORAGE_KEYS.COURSES, validCourses);
    }
    const validCourseIds = new Set(validCourses.map((c) => c.id));

    // 2. Clean orphaned posts (and likes/comments from explicitly deleted users)
    const rawPosts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    let postsMutated = false;
    const validPosts: CoursePost[] = [];
    for (const p of rawPosts) {
      const isRealCourseId = Boolean(p?.courseId && /^course-\d{10,}/.test(p.courseId) && !deletedSet.has(p.courseId));
      if (!p || !p.id || deletedSet.has(p.id) || (!validCourseIds.has(p.courseId) && !isRealCourseId)) {
        localCleaned++;
        postsMutated = true;
        continue;
      }
      const cleanLikes = (p.likes || []).filter((uId) => Boolean(uId) && !deletedSet.has(uId));
      const cleanComments = (p.comments || []).filter(
        (cm) => cm && cm.id && !deletedSet.has(cm.id) && !deletedSet.has(cm.authorId)
      );
      if (
        cleanLikes.length !== (p.likes || []).length ||
        cleanComments.length !== (p.comments || []).length
      ) {
        postsMutated = true;
        validPosts.push({ ...p, likes: cleanLikes, comments: cleanComments });
      } else {
        validPosts.push(p);
      }
    }
    if (postsMutated) {
      this.setItem(STORAGE_KEYS.POSTS, validPosts);
    }
    const validPostIds = new Set(validPosts.map((p) => p.id));

    // 3. Clean orphaned assignments & assignment submissions
    const rawAssignments = this.getItem<Assignment[]>(STORAGE_KEYS.ASSIGNMENTS, INITIAL_ASSIGNMENTS);
    const validAssignments = rawAssignments.filter(
      (a) => a && a.id && !deletedSet.has(a.id) && validCourseIds.has(a.courseId)
    );
    if (validAssignments.length !== rawAssignments.length) {
      localCleaned += rawAssignments.length - validAssignments.length;
      this.setItem(STORAGE_KEYS.ASSIGNMENTS, validAssignments);
    }
    const validAssignmentIds = new Set(validAssignments.map((a) => a.id));

    const rawSubmissions = this.getItem<AssignmentSubmission[]>(
      STORAGE_KEYS.SUBMISSIONS,
      INITIAL_SUBMISSIONS
    );
    const validSubmissions = rawSubmissions.filter(
      (s) =>
        s &&
        s.id &&
        !deletedSet.has(s.id) &&
        validAssignmentIds.has(s.assignmentId) &&
        !deletedSet.has(s.studentId) &&
        (!s.courseId || validCourseIds.has(s.courseId))
    );
    if (validSubmissions.length !== rawSubmissions.length) {
      localCleaned += rawSubmissions.length - validSubmissions.length;
      this.setItem(STORAGE_KEYS.SUBMISSIONS, validSubmissions);
    }

    // 4. Clean orphaned quizzes & quiz submissions
    const rawQuizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
    const validQuizzes = rawQuizzes.filter(
      (q) => q && q.id && !deletedSet.has(q.id) && validCourseIds.has(q.courseId)
    );
    if (validQuizzes.length !== rawQuizzes.length) {
      localCleaned += rawQuizzes.length - validQuizzes.length;
      this.setItem(STORAGE_KEYS.QUIZZES, validQuizzes);
    }
    const validQuizIds = new Set(validQuizzes.map((q) => q.id));

    const rawQuizSubs = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    );
    const validQuizSubs = rawQuizSubs.filter(
      (qs) =>
        qs &&
        qs.id &&
        !deletedSet.has(qs.id) &&
        validQuizIds.has(qs.quizId) &&
        !deletedSet.has(qs.studentId) &&
        (!qs.courseId || validCourseIds.has(qs.courseId))
    );
    if (validQuizSubs.length !== rawQuizSubs.length) {
      localCleaned += rawQuizSubs.length - validQuizSubs.length;
      this.setItem(STORAGE_KEYS.QUIZ_SUBMISSIONS, validQuizSubs);
    }

    // 5. Clean orphaned attendance sessions & records ONLY for explicitly deleted students
    const rawAttendance = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    let attMutated = false;
    const validAttendance: AttendanceSession[] = [];
    for (const sess of rawAttendance) {
      if (!sess || !sess.id || deletedSet.has(sess.id) || !validCourseIds.has(sess.courseId)) {
        localCleaned++;
        attMutated = true;
        continue;
      }
      const records = sess.records || {};
      const recordKeys = Object.keys(records);
      const orphanRecordKeys = recordKeys.filter((stuId) => deletedSet.has(stuId));
      if (orphanRecordKeys.length > 0) {
        const cleanRecords = { ...records };
        orphanRecordKeys.forEach((k) => delete cleanRecords[k]);
        attMutated = true;
        validAttendance.push({ ...sess, records: cleanRecords });
      } else {
        validAttendance.push(sess);
      }
    }
    if (attMutated) {
      this.setItem(STORAGE_KEYS.ATTENDANCE, validAttendance);
    }

    // 6. Clean orphaned student progress
    const rawProgress = this.getItem<StudentProgress[]>(STORAGE_KEYS.PROGRESS, INITIAL_PROGRESS);
    const validProgress = rawProgress.filter(
      (pr) =>
        pr &&
        validCourseIds.has(pr.courseId) &&
        validUserIds.has(pr.studentId)
    );
    if (validProgress.length !== rawProgress.length) {
      localCleaned += rawProgress.length - validProgress.length;
      this.setItem(STORAGE_KEYS.PROGRESS, validProgress);
    }

    // 7. Clean orphaned or expired notifications
    this.purgeExpiredNotifications(forceCloudSweep);
    const rawNotifs = this.getItem<NotificationItem[]>(
      STORAGE_KEYS.NOTIFICATIONS,
      INITIAL_NOTIFICATIONS
    );
    const validNotifs = rawNotifs.filter(
      (n) =>
        n &&
        n.id &&
        !deletedSet.has(n.id) &&
        validCourseIds.has(n.courseId) &&
        validUserIds.has(n.userId) &&
        (!n.postId || validPostIds.has(n.postId))
    );
    if (validNotifs.length !== rawNotifs.length) {
      localCleaned += rawNotifs.length - validNotifs.length;
      this.setItem(STORAGE_KEYS.NOTIFICATIONS, validNotifs);
    }

    // 8. Run Supabase cloud orphan cleanup & Egress database slimmer when forced (unless skipped by caller)
    if (skipCloudSweep) {
      return {
        localCleaned,
        cloudCleaned: 0,
        details: `Local cleaned: ${localCleaned}.`,
      };
    }

    const [cloudRes, slimRes] = await Promise.all([
      SupabaseService.cleanOrphanedCloudData(
        Array.from(validCourseIds),
        Array.from(validUserIds),
        Array.from(deletedSet),
        forceCloudSweep
      ),
      forceCloudSweep
        ? SupabaseService.slimDatabaseForLowEgress()
        : Promise.resolve({ success: true, slimmedRows: 0, details: '' }),
    ]);

    return {
      localCleaned,
      cloudCleaned: cloudRes.totalCleaned + slimRes.slimmedRows,
      details: `Local cleaned: ${localCleaned}, Cloud cleaned: ${cloudRes.totalCleaned}, Slimmed rows: ${slimRes.slimmedRows}. ${cloudRes.details}`,
    };
  }

  static async slimCloudDatabaseForLowEgress(): Promise<{
    success: boolean;
    slimmedRows: number;
    cleanedOrphans: number;
    details: string;
  }> {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return {
        success: false,
        slimmedRows: 0,
        cleanedOrphans: 0,
        details: 'Unauthorized: Only Admin or Co-Admin can slim cloud database.',
      };
    }
    const [slimRes, orphanRes] = await Promise.all([
      SupabaseService.slimDatabaseForLowEgress(),
      this.cleanOrphanedLocalAndCloudData(true),
    ]);
    try {
      localStorage.setItem('classroom_egress_slimmed_v2', 'true');
    } catch {
      // ignore
    }
    return {
      success: slimRes.success,
      slimmedRows: slimRes.slimmedRows,
      cleanedOrphans: orphanRes.cloudCleaned + orphanRes.localCleaned,
      details: slimRes.details,
    };
  }

  static async syncWithSupabase(options?: { pushOnly?: boolean }): Promise<{
    success: boolean;
    syncedUsers: number;
    syncedCourses: number;
    syncedPosts?: number;
    syncedAttendance?: number;
    cleanedOrphans?: number;
    error?: string;
  }> {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return {
        success: false,
        syncedUsers: 0,
        syncedCourses: 0,
        error: 'Unauthorized: Only Admin or Co-Admin can run full database push sync.',
      };
    }
    if (!options?.pushOnly) {
      // First pull authoritative remote state so we never resurrect items deleted on another device
      await this.pullFromSupabase({ force: true });
    }
    // Clean local orphaned references first so we never push stale/orphaned data to Supabase
    // (Cloud orphan sweep runs once at the end of SupabaseService.syncAllData)
    await this.cleanOrphanedLocalAndCloudData(false, true);

    const users = this.getAllUsers();
    const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    const assignments = this.getItem<Assignment[]>(STORAGE_KEYS.ASSIGNMENTS, INITIAL_ASSIGNMENTS);
    const submissions = this.getItem<AssignmentSubmission[]>(STORAGE_KEYS.SUBMISSIONS, INITIAL_SUBMISSIONS);
    const quizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
    const attendance = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const deletedIds = this.getDeletedIds();
    const res = await SupabaseService.syncAllData(
      users,
      courses,
      posts,
      assignments,
      quizzes,
      attendance,
      deletedIds,
      submissions
    );
    return {
      ...res,
      syncedPosts: posts.filter((p) => !deletedIds.includes(p.id)).length,
      syncedAttendance: attendance.filter((a) => !deletedIds.includes(a.id)).length,
    };
  }

  /**
   * Exports a complete JSON snapshot of all Classroom data (Users, Courses, Posts, Comments, Attendance, Assignments, Quizzes)
   */
  static exportFullDatabaseBackup(): {
    filename: string;
    json: string;
    counts: {
      users: number;
      courses: number;
      posts: number;
      assignments: number;
      submissions: number;
      quizzes: number;
      attendance: number;
    };
  } {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return {
        filename: 'unauthorized.json',
        json: '{}',
        counts: {
          users: 0,
          courses: 0,
          posts: 0,
          assignments: 0,
          submissions: 0,
          quizzes: 0,
          attendance: 0,
        },
      };
    }
    const deletedSet = new Set(this.getDeletedIds());
    const users = this.getAllUsers().filter((u) => !deletedSet.has(u.id));
    const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES).filter(
      (c) => !deletedSet.has(c.id)
    );
    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS).filter(
      (p) => !deletedSet.has(p.id)
    );
    const assignments = this.getItem<Assignment[]>(
      STORAGE_KEYS.ASSIGNMENTS,
      INITIAL_ASSIGNMENTS
    ).filter((a) => !deletedSet.has(a.id));
    const submissions = this.getItem<AssignmentSubmission[]>(
      STORAGE_KEYS.SUBMISSIONS,
      INITIAL_SUBMISSIONS
    ).filter((s) => !deletedSet.has(s.id));
    const quizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES).filter(
      (q) => !deletedSet.has(q.id)
    );
    const attendance = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    ).filter((att) => !deletedSet.has(att.id));

    const payload = {
      schemaVersion: 'swanarh-classroom-backup-v2',
      exportedAt: new Date().toISOString(),
      sourceProjectUrl: SupabaseService.getActiveProjectRef(),
      counts: {
        users: users.length,
        courses: courses.length,
        posts: posts.length,
        assignments: assignments.length,
        submissions: submissions.length,
        quizzes: quizzes.length,
        attendance: attendance.length,
      },
      data: {
        users,
        courses,
        posts,
        assignments,
        submissions,
        quizzes,
        attendance,
      },
    };

    const dateStr = new Date().toISOString().slice(0, 10);
    return {
      filename: `swanarh-classroom-backup-${dateStr}.json`,
      json: JSON.stringify(payload, null, 2),
      counts: payload.counts,
    };
  }

  /**
   * Restores Classroom data from a backup JSON file and pushes it to the active Supabase project
   */
  static async importFullDatabaseBackup(jsonText: string): Promise<{
    success: boolean;
    message: string;
  }> {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return {
        success: false,
        message: 'ခွင့်ပြုချက် မရှိပါ: Admin နှင့် Co-Admin အကောင့်များသာ Database Backup ပြန်လည်ထည့်သွင်းခွင့်ရှိပါသည်။',
      };
    }

    try {
      const parsed = JSON.parse(jsonText) as {
        data?: {
          users?: User[];
          courses?: Course[];
          posts?: CoursePost[];
          assignments?: Assignment[];
          submissions?: AssignmentSubmission[];
          quizzes?: Quiz[];
          attendance?: AttendanceSession[];
        };
      };
      if (!parsed?.data || !Array.isArray(parsed.data.users) || !Array.isArray(parsed.data.courses)) {
        return {
          success: false,
          message: 'Backup JSON ဖိုင်ပုံစံ မမှန်ကန်ပါ။ swanarh-classroom-backup.json ဖိုင်ကိုသာ ရွေးချယ်ပေးပါ။',
        };
      }

      const { users, courses, posts, assignments, submissions, quizzes, attendance } = parsed.data;
      const sanitizedUsers = users.map((u) => ({
        ...u,
        avatar: u.role !== 'admin' ? '' : resolveAvatarUrl(u.avatar),
        password: encryptPassword(u.password, u.role, u.id),
      }));
      this.setItem(STORAGE_KEYS.DELETED_IDS, []);
      this.setItem(STORAGE_KEYS.USERS, sanitizedUsers);
      this.setItem(STORAGE_KEYS.COURSES, courses);
      if (Array.isArray(posts)) this.setItem(STORAGE_KEYS.POSTS, posts);
      if (Array.isArray(assignments)) this.setItem(STORAGE_KEYS.ASSIGNMENTS, assignments);
      if (Array.isArray(submissions)) this.setItem(STORAGE_KEYS.SUBMISSIONS, submissions);
      if (Array.isArray(quizzes)) this.setItem(STORAGE_KEYS.QUIZZES, quizzes);
      if (Array.isArray(attendance)) this.setItem(STORAGE_KEYS.ATTENDANCE, attendance);

      const syncRes = await this.syncWithSupabase({ pushOnly: true });
      if (!syncRes.success && syncRes.error) {
        return {
          success: false,
          message: `Local သို့ Data ပြန်ထည့်ပြီးသော်လည်း Supabase Sync Error ရှိနေပါသည်: ${syncRes.error}`,
        };
      }
      return {
        success: true,
        message: `✅ Backup ဖိုင်မှ အကောင့် (${sanitizedUsers.length}) ခု၊ သင်တန်း (${courses.length}) ခု၊ Post (${posts?.length || 0}) ခုနှင့် Attendance (${attendance?.length || 0}) ခုလုံးကို အောင်မြင်စွာ ပြန်လည်ထည့်သွင်းပြီး Supabase သို့ Sync လုပ်ပြီးပါပြီ!`,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        message: `Backup ဖိုင်ဖတ်ရာတွင် အမှားအယွင်းရှိနေပါသည်: ${msg}`,
      };
    }
  }

  /**
   * 1-Click Zero-Downtime Migration to a New Supabase Project:
   * 1. Switches active Supabase Project URL & Publishable/Anon Key
   * 2. Clears old project confirmation markers without touching local Classroom data
   * 3. Pushes 100% of Users, Courses, Posts, Comments, Assignments, Submissions, Quizzes & Attendance to the new Supabase project
   */
  static async migrateToNewSupabaseProject(
    newUrl: string,
    newPublishableKey: string
  ): Promise<{
    success: boolean;
    message: string;
    syncedUsers?: number;
    syncedCourses?: number;
    syncedPosts?: number;
    syncedAttendance?: number;
  }> {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return {
        success: false,
        message: 'ခွင့်ပြုချက် မရှိပါ: Admin နှင့် Co-Admin အကောင့်များသာ Supabase Project ပြောင်းရွှေ့ခွင့်ရှိပါသည်။',
      };
    }

    const switchRes = SupabaseService.setCustomProjectConfig(newUrl, newPublishableKey);
    if (!switchRes.success) {
      return {
        success: false,
        message: switchRes.error || 'Project URL သို့မဟုတ် API Key မမှန်ကန်ပါ။',
      };
    }

    // Reset cloud confirmation sets so all local items push cleanly to the new project
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(STORAGE_KEYS.CLOUD_SYNCED);
        localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIRMED_POSTS);
        localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIRMED_ATTENDANCE);
      } catch {
        // ignore
      }
    }
    this.lastFullPullAt = 0;
    this.lastCatalogPullAt = 0;
    this.lastProfilePullAt = 0;

    // Test connection to the new Supabase project first
    const conn = await SupabaseService.checkConnection();
    if (!conn.connected) {
      return {
        success: false,
        message: `Project အသစ်သို့ ချိတ်ဆက်ရာတွင် Table များ မတွေ့သေးပါ (${conn.message}) — ကျေးဇူးပြု၍ Project အသစ်၏ SQL Editor တွင် အောက်ပါ SQL Script ကို အရင် RUN ပေးပါ။`,
      };
    }

    // Push all local data directly to the new project (pushOnly: true prevents an empty new DB from deleting local items)
    const syncRes = await this.syncWithSupabase({ pushOnly: true });
    if (syncRes.error) {
      return {
        success: false,
        message: `Migration Sync Error: ${syncRes.error} — Project အသစ်၏ SQL Editor တွင် SQL Script ကို အရင် RUN ထားကြောင်း စစ်ဆေးပေးပါ။`,
      };
    }

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEYS.CLOUD_SYNCED, 'true');
      } catch {
        // ignore
      }
    }

    return {
      success: true,
      syncedUsers: syncRes.syncedUsers,
      syncedCourses: syncRes.syncedCourses,
      syncedPosts: syncRes.syncedPosts,
      syncedAttendance: syncRes.syncedAttendance,
      message: `🎉 Project အသစ် (${newUrl}) သို့ အောင်မြင်စွာ ပြောင်းလဲချိတ်ဆက်ပြီး အကောင့် (${syncRes.syncedUsers}) ခု၊ သင်တန်း (${syncRes.syncedCourses}) ခု၊ Post (${syncRes.syncedPosts || 0}) ခုနှင့် Attendance (${syncRes.syncedAttendance || 0}) ခုလုံးကို Data မပျက်ဘဲ အပြည့်အဝ ရွှေ့ပြောင်းပြီးပါပြီ!`,
    };
  }

  private static activePullPromise: Promise<boolean> | null = null;
  private static lastFullPullAt = 0;
  private static lastCatalogPullAt = 0;
  private static lastProfilePullAt = 0;
  private static pullMetaLoaded = false;
  private static purgedRemoteIds = new Set<string>();

  private static loadPullTimestampsFromCache(): void {
    if (this.pullMetaLoaded || typeof window === 'undefined') return;
    this.pullMetaLoaded = true;
    try {
      const raw = localStorage.getItem('classroom_os_pull_meta_v2');
      if (raw) {
        const parsed = JSON.parse(raw) as {
          lastFullPullAt?: number;
          lastCatalogPullAt?: number;
          lastProfilePullAt?: number;
        };
        if (typeof parsed.lastFullPullAt === 'number') this.lastFullPullAt = parsed.lastFullPullAt;
        if (typeof parsed.lastCatalogPullAt === 'number')
          this.lastCatalogPullAt = parsed.lastCatalogPullAt;
        if (typeof parsed.lastProfilePullAt === 'number')
          this.lastProfilePullAt = parsed.lastProfilePullAt;
      }
    } catch {
      // ignore
    }
  }

  private static savePullTimestampsToCache(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(
        'classroom_os_pull_meta_v2',
        JSON.stringify({
          lastFullPullAt: this.lastFullPullAt,
          lastCatalogPullAt: this.lastCatalogPullAt,
          lastProfilePullAt: this.lastProfilePullAt,
        })
      );
    } catch {
      // ignore
    }
  }

  private static extractTimestampFromId(id?: string): number | undefined {
    if (!id) return undefined;
    const match = id.match(/(\d{13})/);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > 1_600_000_000_000) {
        return parsed;
      }
    }
    return undefined;
  }

  static formatPostTimestamp(ms: number): string {
    try {
      return new Date(ms).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return 'Just now';
    }
  }

  /**
   * Computes a deterministic numeric sort timestamp for any CoursePost so that
   * newly created or newly auto-published posts ALWAYS appear at the very top (#1 spot) of the classroom stream.
   */
  static getPostSortTimestamp(post: CoursePost): number {
    if (!post) return 0;
    const now = Date.now();
    // Initial demo posts (post-100, post-101, etc.) get a fixed historical baseline (Jan 2024)
    // so any new post created by Admin or Co-Admin is ALWAYS sorted above demo posts
    if (/^post-\d{3}$/.test(post.id || '')) {
      const num = Number((post.id || '').replace('post-', '')) || 0;
      return 1_704_067_200_000 + num;
    }

    const idTs = this.extractTimestampFromId(post.id);
    let rawTs = 0;
    if (typeof post.createdAtMs === 'number' && Number.isFinite(post.createdAtMs) && post.createdAtMs > 0) {
      rawTs = idTs ? Math.max(post.createdAtMs, idTs) : post.createdAtMs;
    } else if (idTs) {
      rawTs = idTs;
    } else if (post.createdAt === 'Just now') {
      rawTs = now;
    } else if (post.createdAt && post.createdAt !== 'Recently') {
      const cleaned = post.createdAt.split('·')[0].replace('Scheduled for', '').trim();
      const parsed = Date.parse(cleaned);
      if (!isNaN(parsed) && parsed > 0) {
        rawTs = parsed;
      }
    }

    return rawTs || now;
  }

  /**
   * Supabase High-Speed Authoritative Sync:
   * - Enforces Single-Device Session Lock (1 Student Account = 1 Device Only) for students while allowing multi-device for Admin & Co-Admin
   * - Reconciles remote deletions authoritatively so classrooms/posts/users deleted on one device disappear on all devices immediately
   * - Immediately syncs Admin/Co-Admin profile picture changes and Classroom header photo changes across all devices
   * - Sorts classroom stream posts strictly newest-first
   * - Automatically purges notifications older than 30 minutes from both local storage & Supabase
   */
  static resetPullCooldownsForReload(): void {
    this.lastFullPullAt = 0;
    this.lastCatalogPullAt = 0;
    this.lastProfilePullAt = 0;
    this.lastAttendanceSyncAt = 0;
    this.lastPrivateNoteSyncAt = 0;
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('classroom_pull_ts_v1');
        localStorage.removeItem('classroom_os_pull_meta_v2');
      } catch {
        // ignore
      }
    }
  }

  /**
   * Clears stale local/query caches and student deletion markers in 0ms without making network calls,
   * while strictly locking and re-sealing the currently logged-in user's session so "Update App & Sync"
   * NEVER triggers an accidental auto-logout.
   */
  static prepareStaleCachePurgeForReload(): void {
    const loggedUser = this.getCurrentUser();
    SupabaseService.clearAllClientCaches();
    this.resetPullCooldownsForReload();

    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('classroom_cloud_confirmed_att_v1');
        localStorage.removeItem('classroom_cloud_confirmed_posts_v1');
        localStorage.removeItem('classroom_cloud_confirmed_users_v1');
        localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIRMED_ATTENDANCE);
        localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIRMED_POSTS);
        localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIRMED_USERS);
        localStorage.removeItem(STORAGE_KEYS.KICK_REASON);
        sessionStorage.setItem('swanarh_wake_update_sync', String(Date.now()));
        this.setItem(STORAGE_KEYS.DELETED_IDS, []);
      } catch {
        // ignore
      }
    }

    if (loggedUser) {
      this.unmarkDeletedId(loggedUser.id);
      this.unmarkDeletedUserMeta(loggedUser.username, loggedUser.email);
      const localDeviceId = this.getDeviceId();
      const sessionToken =
        this.getSessionToken() ||
        loggedUser.activeSessionToken ||
        this.generateAndSaveSessionToken();
      const rawUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
      const existingIdx = rawUsers.findIndex((u) => u.id === loggedUser.id);
      const baseUser = existingIdx >= 0 ? rawUsers[existingIdx] : loggedUser;
      const protectedUser: User = {
        ...baseUser,
        ...loggedUser,
        password: baseUser.password || loggedUser.password,
        ...(loggedUser.role === 'student'
          ? {
              activeDeviceId: localDeviceId,
              activeSessionToken: sessionToken,
              sessionUpdatedAtMs: Date.now(),
            }
          : {}),
      };
      if (existingIdx >= 0) {
        rawUsers[existingIdx] = protectedUser;
      } else {
        rawUsers.push(protectedUser);
      }
      this.setItem(STORAGE_KEYS.USERS, rawUsers);
      this.markLocalWrite(protectedUser.id);
      this.setCurrentUser(protectedUser);

      if (protectedUser.role === 'student') {
        try {
          SupabaseService.upsertProfile(protectedUser, true, {
            silentRealtime: true,
            sessionLockOnly: true,
          }).catch(() => {});
        } catch {
          // ignore
        }
      }
    }
  }

  /**
   * Wipes stale cached local classroom data (courses, attendance sessions, posts, assignments, quizzes,
   * private notes, notifications, and stale student deletion markers) while preserving login session,
   * delta signatures, and student check-in ledger, then pulls fresh authoritative state from Supabase in 1 pass.
   */
  static async purgeStaleCacheAndForceSync(): Promise<boolean> {
    const snapshotUser = this.getCurrentUser();
    this.prepareStaleCachePurgeForReload();
    const [pulled] = await Promise.all([
      this.pullFromSupabase({ force: true, cleanReplace: true }),
      this.syncLibraryFromCloud(undefined, true).catch(() => false),
      this.syncBookDeliveriesFromCloud(true).catch(() => false),
    ]);
    if (snapshotUser && !this.getCurrentUser()) {
      // Guarantee that an explicit "Update App & Sync" action never drops the active user session
      try {
        localStorage.removeItem(STORAGE_KEYS.KICK_REASON);
      } catch {
        // ignore
      }
      this.markLocalWrite(snapshotUser.id);
      this.setCurrentUser(snapshotUser);
    }
    return Boolean(pulled);
  }

  static async pullFromSupabase(options?: {
    force?: boolean;
    cleanReplace?: boolean;
    onlyProfiles?: boolean;
    background?: boolean;
    tables?: Array<'profiles' | 'courses' | 'posts' | 'assignments' | 'quizzes' | 'attendance' | 'notifications'>;
  }): Promise<boolean> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return false;
    }

    // Always check due scheduled posts first, plus silent 2-day comment cleanup, 30-minute notification cleanup & 2-day Audit Log cleanup
    const purgedLocalNotifs =
      this.checkAndPublishDueScheduledPosts() ||
      this.purgeExpiredComments() ||
      this.purgeExpiredNotifications() ||
      this.purgeExpiredAuditLogs();

    this.loadPullTimestampsFromCache();
    const force = Boolean(options?.force || options?.cleanReplace);
    const cleanReplace = Boolean(options?.cleanReplace);
    const onlyProfiles = Boolean(options?.onlyProfiles);
    const isBackground = Boolean(options?.background);
    const targetTables = options?.tables && options.tables.length > 0 ? new Set(options.tables) : null;
    const now = Date.now();
    const COOLDOWN_MS = 3_000; // 3s delta cooldown on Supabase Pro Plan (Realtime WebSocket handles live <45ms updates)
    const CATALOG_TTL_MS = 30_000; // 30-second catalog TTL for profiles, assignments & quizzes in background polls

    if (!targetTables && !cleanReplace) {
      if (onlyProfiles && !force && now - this.lastProfilePullAt < COOLDOWN_MS) {
        return purgedLocalNotifs;
      }
      if (!onlyProfiles && !force && now - this.lastFullPullAt < COOLDOWN_MS) {
        return purgedLocalNotifs;
      }
    }

    if (this.activePullPromise) {
      if (force || cleanReplace || targetTables) {
        try {
          await this.activePullPromise;
        } catch {
          // ignore
        }
      } else {
        return this.activePullPromise;
      }
    }

    this.activePullPromise = (async () => {
      try {
        const loggedUser = this.getCurrentUser();
        const isStudentLightweight = Boolean(loggedUser && loggedUser.role === 'student');
        if (cleanReplace && isStudentLightweight) {
          this.setItem(STORAGE_KEYS.DELETED_IDS, []);
        }
        const deletedSet = new Set(this.getDeletedIds());
        const deletedMeta = this.getDeletedUsersMeta();
        const newlyDiscoveredRemoteDeletions: string[] = [];
        const newlyDeletedUsernames: string[] = [];
        const newlyDeletedEmails: string[] = [];
        const knownAvatars = new Map<string, string>();
        this.getAllUsers().forEach((u) => {
          if (u.id && u.role === 'admin' && u.avatar) {
            knownAvatars.set(u.id, u.avatar);
          }
        });

        if (onlyProfiles) {
          this.lastProfilePullAt = Date.now();
          this.savePullTimestampsToCache();
          const remoteProfiles = await SupabaseService.getRemoteProfiles(force, {
            studentLightweight: Boolean(isStudentLightweight && loggedUser),
            currentUserId: loggedUser?.id,
            knownAvatars,
          });
          if (!remoteProfiles || remoteProfiles.length === 0) {
            return purgedLocalNotifs;
          }
          try {
            localStorage.setItem(STORAGE_KEYS.CLOUD_SYNCED, 'true');
          } catch {
            // ignore
          }
          const remoteProfileIds = new Set(remoteProfiles.map((ru) => ru.id));
          const remoteUsernames = new Set(
            remoteProfiles
              .map((ru) => (ru.username || '').trim().replace(/^@+/, '').toLowerCase())
              .filter(Boolean)
          );
          const remoteEmails = new Set(
            remoteProfiles
              .map((ru) => (ru.email || '').trim().toLowerCase())
              .filter(Boolean)
          );
          this.markUserCloudConfirmed(
            remoteProfiles.filter((ru) => !deletedSet.has(ru.id)).map((ru) => ru.id)
          );
          const cloudConfirmedUsers = this.getCloudConfirmedUserIds();
          const localUsers = this.getAllUsers().filter(
            (u) => !this.isUserDeleted(u, deletedSet, deletedMeta)
          );
          const prevJson = JSON.stringify(localUsers);
          const userMap = new Map<string, User>();
          const loggedUNameOnly = (loggedUser?.username || '').trim().replace(/^@+/, '').toLowerCase();
          const loggedEmailOnly = (loggedUser?.email || '').trim().toLowerCase();
          localUsers.forEach((u) => {
            const uName = (u.username || '').trim().replace(/^@+/, '').toLowerCase();
            const uEmail = (u.email || '').trim().toLowerCase();
            const isLoggedMatch =
              Boolean(loggedUser) &&
              (u.id === loggedUser!.id ||
                (loggedUNameOnly && loggedUNameOnly !== 'user' && uName === loggedUNameOnly) ||
                (loggedEmailOnly && uEmail === loggedEmailOnly));
            const isUnconfirmedNewUser =
              !this.isInitialDemoUserId(u.id) && !cloudConfirmedUsers.has(u.id);
            if (
              isLoggedMatch ||
              remoteProfileIds.has(u.id) ||
              this.isRecentLocalWrite(u.id) ||
              isUnconfirmedNewUser ||
              (isStudentLightweight && u.role === 'student' && u.id !== loggedUser?.id)
            ) {
              userMap.set(u.id, u);
              // Only Admin/Co-Admin with a recent local write should ever push an unconfirmed user to Supabase
              if (
                !isStudentLightweight &&
                loggedUser &&
                (loggedUser.role === 'admin' || loggedUser.role === 'co_admin') &&
                isUnconfirmedNewUser &&
                this.isRecentLocalWrite(u.id) &&
                !remoteProfileIds.has(u.id)
              ) {
                try {
                  SupabaseService.upsertProfile(u, false)
                    .then((res) => {
                      if (res.success) this.markUserCloudConfirmed([u.id]);
                    })
                    .catch(() => {});
                } catch {
                  // ignore
                }
              }
            } else {
              newlyDiscoveredRemoteDeletions.push(u.id);
              deletedSet.add(u.id);
              // Never mark a username/email as deleted if it belongs to loggedUser or any active remote profile
              if (uName && uName !== loggedUNameOnly && !remoteUsernames.has(uName)) {
                newlyDeletedUsernames.push(u.username);
              }
              if (uEmail && uEmail !== loggedEmailOnly && !remoteEmails.has(uEmail)) {
                newlyDeletedEmails.push(u.email);
              }
            }
          });
          remoteProfiles.forEach((ru) => {
            const isLoggedAccountMatch =
              Boolean(loggedUser) &&
              (ru.id === loggedUser!.id ||
                (ru.role === loggedUser!.role &&
                  ((loggedUNameOnly &&
                    loggedUNameOnly !== 'user' &&
                    (ru.username || '').trim().replace(/^@+/, '').toLowerCase() ===
                      loggedUNameOnly) ||
                    (loggedEmailOnly &&
                      (ru.email || '').trim().toLowerCase() === loggedEmailOnly))));
            if (!isLoggedAccountMatch && this.isUserDeleted(ru, deletedSet, deletedMeta)) {
              if (this.isRecentLocalWrite(`del:${ru.id}`, 30_000)) {
                return;
              }
              this.unmarkDeletedId(ru.id);
              this.unmarkDeletedUserMeta(ru.username, ru.email);
              deletedSet.delete(ru.id);
            }
            const existing =
              userMap.get(ru.id) || (isLoggedAccountMatch && loggedUser ? userMap.get(loggedUser.id) : undefined);
            const resolvedAvatar =
              ru.role !== 'admin'
                ? ''
                : this.isRecentLocalWrite(ru.id)
                ? existing?.avatar || ru.avatar || ''
                : ru.avatar || existing?.avatar || '';
            const reconciledPwd = this.reconcileRemoteAndLocalPassword(ru, existing);
            const isSameActiveStudentDevice =
              isLoggedAccountMatch &&
              ru.role === 'student' &&
              existing?.activeDeviceId === this.getDeviceId();
            const remoteSessionNewer =
              (ru.sessionUpdatedAtMs || 0) > (existing?.sessionUpdatedAtMs || 0) + 5000;
            const mergedProfile: User = {
              ...existing,
              ...ru,
              activeDeviceId:
                isSameActiveStudentDevice && !remoteSessionNewer
                  ? existing!.activeDeviceId
                  : ru.activeDeviceId || existing?.activeDeviceId,
              activeSessionToken:
                isSameActiveStudentDevice && !remoteSessionNewer
                  ? existing!.activeSessionToken
                  : ru.activeSessionToken || existing?.activeSessionToken,
              sessionUpdatedAtMs:
                isSameActiveStudentDevice && !remoteSessionNewer
                  ? existing!.sessionUpdatedAtMs
                  : ru.sessionUpdatedAtMs || existing?.sessionUpdatedAtMs,
              rulesAccepted: Boolean(ru.rulesAccepted || existing?.rulesAccepted),
              rulesAcceptedAt: ru.rulesAcceptedAt || existing?.rulesAcceptedAt,
              mustChangePassword: reconciledPwd.mustChangePassword,
              passwordChangedAt: reconciledPwd.passwordChangedAt,
              avatar: resolvedAvatar,
              password: reconciledPwd.password,
            };
            userMap.set(ru.id, mergedProfile);
            if (isLoggedAccountMatch && loggedUser && ru.id !== loggedUser.id) {
              userMap.delete(loggedUser.id);
              this.setCurrentUser(mergedProfile);
            }
          });
          if (newlyDiscoveredRemoteDeletions.length > 0) {
            this.recordDeletedIds(newlyDiscoveredRemoteDeletions);
            if (newlyDeletedUsernames.length > 0 || newlyDeletedEmails.length > 0) {
              this.recordDeletedUserMeta(newlyDeletedUsernames, newlyDeletedEmails);
            }
          }
          const mergedUsers = Array.from(userMap.values());
          if (JSON.stringify(mergedUsers) !== prevJson) {
            this.setItem(STORAGE_KEYS.USERS, mergedUsers);
            if (loggedUser && userMap.has(loggedUser.id)) {
              this.setCurrentUser(userMap.get(loggedUser.id)!);
            }
            return true;
          }
          return purgedLocalNotifs;
        }

        if (!targetTables) {
          this.lastFullPullAt = now;
        }
        const shouldFetchCatalog = targetTables
          ? targetTables.has('profiles') || targetTables.has('assignments') || targetTables.has('quizzes')
          : (!isBackground && force) || now - this.lastCatalogPullAt >= CATALOG_TTL_MS;
        if (shouldFetchCatalog && !targetTables) {
          this.lastCatalogPullAt = now;
          this.lastProfilePullAt = now;
        }
        this.savePullTimestampsToCache();

        const currentCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES).filter(
          (c) => !deletedSet.has(c.id)
        );
        // Scope student queries only to their enrolled courses when non-empty to save Supabase egress
        const enrolledIdsForStudent =
          loggedUser && loggedUser.role === 'student'
            ? currentCourses
                .filter((c) => this.isStudentEnrolledInCourse(c, loggedUser))
                .map((c) => c.id)
            : undefined;
        let studentScopedCourseIds =
          enrolledIdsForStudent && enrolledIdsForStudent.length > 0
            ? enrolledIdsForStudent
            : undefined;

        const knownBanners = new Map<string, string>();
        currentCourses.forEach((c) => {
          if (c.id && c.bannerImage) {
            knownBanners.set(c.id, c.bannerImage);
          }
        });

        // One-time automatic Cloud Database Slimming when Admin/Co-Admin connects so existing oversized Base64 rows are stripped
        if (
          loggedUser &&
          (loggedUser.role === 'admin' || loggedUser.role === 'co_admin') &&
          localStorage.getItem('classroom_egress_slimmed_v2') !== 'true'
        ) {
          try {
            localStorage.setItem('classroom_egress_slimmed_v2', 'true');
            SupabaseService.slimDatabaseForLowEgress().catch(() => {});
          } catch {
            // ignore
          }
        }

        const isAlreadyCloudSynced =
          typeof window !== 'undefined' &&
          localStorage.getItem(STORAGE_KEYS.CLOUD_SYNCED) === 'true';

        const wantProfiles = targetTables
          ? targetTables.has('profiles')
          : shouldFetchCatalog;
        const wantCourses = targetTables ? targetTables.has('courses') : true;
        const wantPosts = targetTables ? targetTables.has('posts') : true;
        const wantAssignments = targetTables ? targetTables.has('assignments') : shouldFetchCatalog;
        const wantQuizzes = targetTables ? targetTables.has('quizzes') : true;
        const wantAttendance = targetTables ? targetTables.has('attendance') : true;
        // On background polls for students, skip querying notifications table every time since 30-min post notifications are synthesized locally from posts
        const wantNotifications = targetTables
          ? targetTables.has('notifications')
          : !isBackground || !isStudentLightweight || shouldFetchCatalog;
        const shouldCheckStudentSessionLock =
          !wantProfiles &&
          !targetTables &&
          Boolean(loggedUser && loggedUser.role === 'student') &&
          now - this.lastProfilePullAt >= 180_000;
        if (shouldCheckStudentSessionLock) {
          this.lastProfilePullAt = now;
          this.savePullTimestampsToCache();
        }

        const [
          remoteProfiles,
          remoteCourses,
          initialRemotePosts,
          remoteAssignments,
          remoteQuizzes,
          remoteQuizSubmissions,
          initialRemoteAttendance,
          remoteNotifications,
          remotePrivateNotes,
          singleLoggedProfile,
        ] = await Promise.all([
          wantProfiles
            ? SupabaseService.getRemoteProfiles(force, {
                studentLightweight: Boolean(isStudentLightweight && loggedUser),
                currentUserId: loggedUser?.id,
                knownAvatars: isAlreadyCloudSynced || isBackground || cleanReplace ? knownAvatars : undefined,
              })
            : Promise.resolve(null),
          wantCourses
            ? SupabaseService.getRemoteCourses(knownBanners, force)
            : Promise.resolve(null),
          wantPosts
            ? SupabaseService.getRemotePosts(
                studentScopedCourseIds,
                undefined,
                force
              )
            : Promise.resolve(null),
          wantAssignments ? SupabaseService.getRemoteAssignments(force) : Promise.resolve(null),
          wantQuizzes ? SupabaseService.getRemoteQuizzes(force) : Promise.resolve(null),
          wantQuizzes
            ? SupabaseService.getRemoteQuizSubmissions({
                studentId: loggedUser?.role === 'student' ? loggedUser.id : undefined,
                forceRefresh: force,
              })
            : Promise.resolve(null),
          wantAttendance
            ? SupabaseService.getRemoteAttendanceSessions(
                studentScopedCourseIds,
                undefined,
                force,
                loggedUser?.role === 'student' ? loggedUser.id : undefined
              )
            : Promise.resolve(null),
          wantNotifications && loggedUser
            ? SupabaseService.getRemoteNotifications(loggedUser.id, force)
            : Promise.resolve(null),
          wantNotifications && loggedUser
            ? SupabaseService.getRemotePrivateNotes({
                studentId: loggedUser.role === 'student' ? loggedUser.id : undefined,
                courseIds: studentScopedCourseIds,
                forceRefresh: force,
              })
            : Promise.resolve(null),
          shouldCheckStudentSessionLock && loggedUser
            ? SupabaseService.getRemoteProfileByIdentifier(loggedUser.username || loggedUser.email, false)
            : Promise.resolve(null),
        ]);

        let remotePosts = initialRemotePosts;
        let remoteAttendance = initialRemoteAttendance;

        // If cleanReplace is active (user clicked 'Update App & Sync'), wipe out old cached arrays before reconciling
        // ONLY whenever Supabase returned non-empty arrays so valid data is never replaced by empty [] on transient network issues!
        if (cleanReplace) {
          if (remoteCourses !== null && remoteCourses.length > 0) {
            this.setItem(STORAGE_KEYS.COURSES, []);
          }
          if (remotePosts !== null && remotePosts.length > 0) {
            this.setItem(STORAGE_KEYS.POSTS, []);
          }
          if (remoteAttendance !== null && remoteAttendance.length > 0) {
            this.setItem(STORAGE_KEYS.ATTENDANCE, []);
          }
          if (remoteAssignments !== null && remoteAssignments.length > 0) {
            this.setItem(STORAGE_KEYS.ASSIGNMENTS, []);
          }
          if (remoteQuizzes !== null && remoteQuizzes.length > 0) {
            this.setItem(STORAGE_KEYS.QUIZZES, []);
          }
          if (remoteQuizSubmissions !== null && remoteQuizSubmissions.length > 0) {
            this.setItem(STORAGE_KEYS.QUIZ_SUBMISSIONS, []);
          }
          if (remotePrivateNotes !== null && remotePrivateNotes.length > 0) {
            this.setItem(STORAGE_KEYS.PRIVATE_NOTES, []);
          }
          if (remoteNotifications !== null && remoteNotifications.length > 0) {
            this.setItem(STORAGE_KEYS.NOTIFICATIONS, []);
          }
        }

        // If a student was just enrolled into a new classroom by Admin/Co-Admin, immediately fetch posts & attendance for their updated course list!
        if (loggedUser && loggedUser.role === 'student' && remoteCourses) {
          const updatedStudentCourseIds = remoteCourses
            .filter((rc) => !deletedSet.has(rc.id) && this.isStudentEnrolledInCourse(rc, loggedUser))
            .map((rc) => rc.id);
          const prevSet = new Set(studentScopedCourseIds || []);
          const hasNewlyEnrolledCourse = updatedStudentCourseIds.some((id) => !prevSet.has(id));
          if (hasNewlyEnrolledCourse && updatedStudentCourseIds.length > 0) {
            studentScopedCourseIds = updatedStudentCourseIds;
            const [refetchedPosts, refetchedAtt] = await Promise.all([
              SupabaseService.getRemotePosts(
                studentScopedCourseIds,
                undefined,
                true
              ),
              SupabaseService.getRemoteAttendanceSessions(
                studentScopedCourseIds,
                undefined,
                true,
                loggedUser.id
              ),
            ]);
            if (refetchedPosts) remotePosts = refetchedPosts;
            if (refetchedAtt) remoteAttendance = refetchedAtt;
          }
        }

        let updated = purgedLocalNotifs;
        // Detect if the remote Supabase project was just created (ONLY when Admin/Co-Admin is logged in, both profiles and courses are empty AND never cloud synced before)
        const isFreshUnseededRemoteDb =
          !isStudentLightweight &&
          Boolean(loggedUser && (loggedUser.role === 'admin' || loggedUser.role === 'co_admin')) &&
          !isAlreadyCloudSynced &&
          shouldFetchCatalog &&
          remoteProfiles !== null &&
          remoteProfiles.length === 0 &&
          remoteCourses !== null &&
          remoteCourses.length === 0 &&
          currentCourses.length > 0;

        const hasRemoteCatalogData =
          !isFreshUnseededRemoteDb &&
          ((remoteProfiles && remoteProfiles.length > 0) ||
            (remoteCourses && remoteCourses.length > 0));
        if (hasRemoteCatalogData) {
          try {
            localStorage.setItem(STORAGE_KEYS.CLOUD_SYNCED, 'true');
          } catch {
            // ignore
          }
        } else if (isFreshUnseededRemoteDb) {
          // Brand-new or freshly migrated Supabase tables detected: automatically push all local data to the new project
          try {
            const seedUsers = this.getAllUsers();
            const seedCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
            const seedPosts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
            const seedAssignments = this.getItem<Assignment[]>(STORAGE_KEYS.ASSIGNMENTS, INITIAL_ASSIGNMENTS);
            const seedSubmissions = this.getItem<AssignmentSubmission[]>(STORAGE_KEYS.SUBMISSIONS, INITIAL_SUBMISSIONS);
            const seedQuizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
            const seedAttendance = this.getItem<AttendanceSession[]>(
              STORAGE_KEYS.ATTENDANCE,
              INITIAL_ATTENDANCE_SESSIONS
            );
            SupabaseService.syncAllData(
              seedUsers,
              seedCourses,
              seedPosts,
              seedAssignments,
              seedQuizzes,
              seedAttendance,
              Array.from(deletedSet),
              seedSubmissions
            )
              .then((res) => {
                if (res.success) {
                  try {
                    localStorage.setItem(STORAGE_KEYS.CLOUD_SYNCED, 'true');
                  } catch {
                    // ignore
                  }
                }
              })
              .catch(() => {});
          } catch {
            // ignore
          }
        }
        const cloudActive =
          !isFreshUnseededRemoteDb &&
          (hasRemoteCatalogData ||
            localStorage.getItem(STORAGE_KEYS.CLOUD_SYNCED) === 'true');

        // 1. Reconcile Profiles & Verify Single-Device Session Lock (Students Only)
        const latestAvatarByUserId = new Map<string, string>();
        const localSessionStartedAtMs =
          loggedUser?.sessionUpdatedAtMs || 0;
        if (remoteProfiles && remoteProfiles.length > 0) {
          const remoteProfileIds = new Set(remoteProfiles.map((ru) => ru.id));
          const remoteUsernames = new Set(
            remoteProfiles
              .map((ru) => (ru.username || '').trim().replace(/^@+/, '').toLowerCase())
              .filter(Boolean)
          );
          const remoteEmails = new Set(
            remoteProfiles
              .map((ru) => (ru.email || '').trim().toLowerCase())
              .filter(Boolean)
          );
          this.markUserCloudConfirmed(
            remoteProfiles.filter((ru) => !deletedSet.has(ru.id)).map((ru) => ru.id)
          );
          const cloudConfirmedUsers = this.getCloudConfirmedUserIds();
          const localUsers = this.getAllUsers().filter(
            (u) => !this.isUserDeleted(u, deletedSet, deletedMeta)
          );
          const prevJson = JSON.stringify(localUsers);
          const userMap = new Map<string, User>();
          const loggedUName = (loggedUser?.username || '').trim().replace(/^@+/, '').toLowerCase();
          const loggedEmail = (loggedUser?.email || '').trim().toLowerCase();

          localUsers.forEach((u) => {
            const uName = (u.username || '').trim().replace(/^@+/, '').toLowerCase();
            const uEmail = (u.email || '').trim().toLowerCase();
            const isLoggedMatch =
              Boolean(loggedUser) &&
              (u.id === loggedUser!.id ||
                (loggedUName && loggedUName !== 'user' && uName === loggedUName) ||
                (loggedEmail && uEmail === loggedEmail));
            const isUnconfirmedNewUser =
              !this.isInitialDemoUserId(u.id) && !cloudConfirmedUsers.has(u.id);
            if (
              !cloudActive ||
              isFreshUnseededRemoteDb ||
              isLoggedMatch ||
              remoteProfileIds.has(u.id) ||
              this.isRecentLocalWrite(u.id) ||
              isUnconfirmedNewUser ||
              (isStudentLightweight && u.role === 'student' && u.id !== loggedUser?.id)
            ) {
              userMap.set(u.id, u);
              if (
                cloudActive &&
                !isStudentLightweight &&
                loggedUser &&
                (loggedUser.role === 'admin' || loggedUser.role === 'co_admin') &&
                isUnconfirmedNewUser &&
                this.isRecentLocalWrite(u.id) &&
                !remoteProfileIds.has(u.id)
              ) {
                try {
                  SupabaseService.upsertProfile(u, false)
                    .then((res) => {
                      if (res.success) this.markUserCloudConfirmed([u.id]);
                    })
                    .catch(() => {});
                } catch {
                  // ignore
                }
              }
            } else {
              newlyDiscoveredRemoteDeletions.push(u.id);
              deletedSet.add(u.id);
              if (uName && uName !== loggedUName && !remoteUsernames.has(uName)) {
                newlyDeletedUsernames.push(u.username);
              }
              if (uEmail && uEmail !== loggedEmail && !remoteEmails.has(uEmail)) {
                newlyDeletedEmails.push(u.email);
              }
            }
          });

          remoteProfiles.forEach((ru) => {
            const isLoggedAccountMatch =
              Boolean(loggedUser) &&
              (ru.id === loggedUser!.id ||
                (ru.role === loggedUser!.role &&
                  ((loggedUName &&
                    loggedUName !== 'user' &&
                    (ru.username || '').trim().replace(/^@+/, '').toLowerCase() === loggedUName) ||
                    (loggedEmail && (ru.email || '').trim().toLowerCase() === loggedEmail))));

            if (!isLoggedAccountMatch && this.isUserDeleted(ru, deletedSet, deletedMeta)) {
              if (this.isRecentLocalWrite(`del:${ru.id}`, 30_000)) {
                return;
              }
              this.unmarkDeletedId(ru.id);
              this.unmarkDeletedUserMeta(ru.username, ru.email);
              deletedSet.delete(ru.id);
            }
            const existing =
              userMap.get(ru.id) ||
              (isLoggedAccountMatch && loggedUser ? userMap.get(loggedUser.id) : undefined);
            const resolvedAvatar =
              ru.role !== 'admin'
                ? ''
                : this.isRecentLocalWrite(ru.id)
                ? existing?.avatar || ru.avatar || ''
                : ru.avatar || existing?.avatar || '';
            const reconciledPwd = this.reconcileRemoteAndLocalPassword(ru, existing);
            const isSameActiveStudentDevice =
              isLoggedAccountMatch &&
              ru.role === 'student' &&
              (existing?.activeDeviceId === this.getDeviceId() ||
                loggedUser?.activeDeviceId === this.getDeviceId());
            const localSessionTs =
              existing?.sessionUpdatedAtMs || localSessionStartedAtMs || 0;
            const remoteSessionNewer =
              Boolean(ru.rulesAccepted) &&
              !reconciledPwd.mustChangePassword &&
              Boolean(ru.activeDeviceId) &&
              ru.activeDeviceId !== 'LOGGED_OUT' &&
              (ru.sessionUpdatedAtMs || 0) > localSessionTs + 5000;
            const mergedProfile: User = {
              ...existing,
              ...ru,
              activeDeviceId:
                isSameActiveStudentDevice && !remoteSessionNewer
                  ? this.getDeviceId()
                  : ru.activeDeviceId || existing?.activeDeviceId,
              activeSessionToken:
                isSameActiveStudentDevice && !remoteSessionNewer
                  ? existing?.activeSessionToken || loggedUser?.activeSessionToken || this.getSessionToken()
                  : ru.activeSessionToken || existing?.activeSessionToken,
              sessionUpdatedAtMs:
                isSameActiveStudentDevice && !remoteSessionNewer
                  ? Math.max(localSessionTs, ru.sessionUpdatedAtMs || 0) || Date.now()
                  : ru.sessionUpdatedAtMs || existing?.sessionUpdatedAtMs,
              rulesAccepted: Boolean(ru.rulesAccepted || existing?.rulesAccepted),
              rulesAcceptedAt: ru.rulesAcceptedAt || existing?.rulesAcceptedAt,
              mustChangePassword: reconciledPwd.mustChangePassword,
              passwordChangedAt: reconciledPwd.passwordChangedAt,
              avatar: resolvedAvatar,
              password: reconciledPwd.password,
            };
            userMap.set(ru.id, mergedProfile);
            if (isLoggedAccountMatch && loggedUser && ru.id !== loggedUser.id) {
              userMap.delete(loggedUser.id);
              this.setCurrentUser(mergedProfile);
            }
            latestAvatarByUserId.set(ru.id, resolvedAvatar);
          });
          const merged = Array.from(userMap.values());
          if (JSON.stringify(merged) !== prevJson) {
            this.setItem(STORAGE_KEYS.USERS, merged);
            if (loggedUser && userMap.has(loggedUser.id)) {
              this.setCurrentUser(userMap.get(loggedUser.id)!);
            }
            updated = true;
          }
        } else {
          this.getAllUsers().forEach((u) => {
            latestAvatarByUserId.set(u.id, u.role !== 'admin' ? '' : u.avatar || '');
          });
        }

        // Single-Device Session Verification:
        // - Explicitly deleted accounts are logged out via Realtime `applyRemoteDeletions`.
        // - Single-Device Lock (1 Account = 1 Device Only) is enforced STRICTLY for 'student' accounts only!
        // - Admin and Co-Admin accounts can stay logged in on multiple devices simultaneously.
        const currentActiveUser = this.getCurrentUser() || loggedUser;
        if (currentActiveUser) {
          const activeUName = (currentActiveUser.username || '')
            .trim()
            .replace(/^@+/, '')
            .toLowerCase();
          const activeEmail = (currentActiveUser.email || '').trim().toLowerCase();
          const remoteUserForSession =
            (remoteProfiles &&
              remoteProfiles.find((ru) => {
                if (ru.id === currentActiveUser.id) return true;
                if (ru.role !== currentActiveUser.role) return false;
                const ruName = (ru.username || '').trim().replace(/^@+/, '').toLowerCase();
                const ruEmail = (ru.email || '').trim().toLowerCase();
                if (activeUName && activeUName !== 'user' && ruName === activeUName) return true;
                if (activeEmail && ruEmail === activeEmail) return true;
                return false;
              })) ||
            singleLoggedProfile;

          if (
            remoteProfiles &&
            remoteProfiles.length > 0 &&
            !remoteUserForSession &&
            !cleanReplace &&
            !this.isRecentLocalWrite(currentActiveUser.id)
          ) {
            // If the logged-in account is missing from remoteProfiles (e.g. initial/local profile not yet in Supabase),
            // push it to Supabase instead of falsely logging out the active user!
            if (!deletedSet.has(currentActiveUser.id)) {
              try {
                const rawUsers = this.getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
                const fullLocalUser =
                  rawUsers.find((u) => u.id === currentActiveUser.id) || currentActiveUser;
                SupabaseService.upsertProfile(fullLocalUser, true, {
                  silentRealtime: true,
                }).catch(() => {});
              } catch {
                // ignore
              }
            }
          } else if (remoteUserForSession && currentActiveUser.role === 'student') {
            const localDeviceId = this.getDeviceId();
            const remoteDevId = remoteUserForSession.activeDeviceId || '';
            const localSessionTs =
              localSessionStartedAtMs || currentActiveUser.sessionUpdatedAtMs || 0;
            const remoteSessionTs = remoteUserForSession.sessionUpdatedAtMs || 0;
            // Only kick this student device if another device logged in AFTER this device's active session started
            // AND the student account has already completed initial onboarding (rulesAccepted && !mustChangePassword)
            const isVerifiedNewerRemoteTakeover =
              Boolean(remoteDevId) &&
              remoteDevId !== 'LOGGED_OUT' &&
              remoteDevId !== localDeviceId &&
              Boolean(remoteUserForSession.rulesAccepted) &&
              !remoteUserForSession.mustChangePassword &&
              localSessionTs > 0 &&
              remoteSessionTs > localSessionTs + 5000 &&
              !cleanReplace &&
              !this.isRecentLocalWrite(currentActiveUser.id);

            if (isVerifiedNewerRemoteTakeover) {
              this.forceLocalLogoutWithReason(
                'သင်၏ ကျောင်းသားအကောင့်ကို အခြားစက် (Device) တစ်ခုတွင် Login ဝင်ရောက်သုံးစွဲနေသဖြင့် လုံခြုံရေးစည်းမျဉ်း (1 Student Account = 1 Device Only) အရ ဤစက်မှ အလိုအလျောက် ထွက်ပေးထားပါသည်။'
              );
              updated = true;
            } else if (
              !remoteDevId ||
              remoteDevId === 'LOGGED_OUT' ||
              remoteDevId !== localDeviceId ||
              cleanReplace
            ) {
              // Claim or re-confirm single-device lock for the active student session on this device
              const token = this.getSessionToken() || this.generateAndSaveSessionToken();
              const allUsers = this.getAllUsers();
              const idx = allUsers.findIndex((u) => u.id === currentActiveUser.id);
              const fullUser = idx >= 0 ? allUsers[idx] : currentActiveUser;
              const claimedUser: User = {
                ...fullUser,
                avatar: '',
                activeDeviceId: localDeviceId,
                activeSessionToken: token,
                sessionUpdatedAtMs: Math.max(localSessionTs, remoteSessionTs, Date.now()),
              };
              if (idx >= 0) {
                allUsers[idx] = claimedUser;
                this.setItem(STORAGE_KEYS.USERS, allUsers);
              }
              this.markLocalWrite(claimedUser.id);
              this.setCurrentUser(claimedUser);
              SupabaseService.upsertProfile(claimedUser, true, {
                silentRealtime: true,
                sessionLockOnly: true,
              }).catch(() => {});
            }
          }
        }

        // 2. Authoritative Courses Reconciliation (Deletions & Header Banner Edits on any device reflect immediately)
        if (remoteCourses !== null && remoteCourses.length > 0) {
          const remoteCourseIds = new Set(remoteCourses.map((rc) => rc.id));
          const localCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES).filter(
            (c) => !deletedSet.has(c.id)
          );
          const prevJson = JSON.stringify(localCourses);
          const courseMap = new Map<string, Course>();

          localCourses.forEach((c) => {
            if (!cloudActive || remoteCourseIds.has(c.id) || this.isRecentLocalWrite(c.id)) {
              courseMap.set(c.id, c);
            }
          });

          remoteCourses.forEach((rc) => {
            if (deletedSet.has(rc.id) && !this.isRecentLocalWrite(`del:${rc.id}`, 15_000)) {
              deletedSet.delete(rc.id);
              this.unmarkDeletedId(rc.id);
            } else if (deletedSet.has(rc.id)) {
              return;
            }
            const existing = courseMap.get(rc.id);
            const isRecentWrite = this.isRecentLocalWrite(rc.id);
            const resolvedBanner = isRecentWrite
              ? existing?.bannerImage || rc.bannerImage || ''
              : rc.bannerImage || existing?.bannerImage || '';
            const resolvedSortOrder = isRecentWrite
              ? existing?.sortOrder ?? rc.sortOrder
              : rc.sortOrder ?? existing?.sortOrder;
            courseMap.set(rc.id, {
              ...existing,
              ...rc,
              bannerImage: resolvedBanner,
              sortOrder: resolvedSortOrder,
            });
          });
          const merged = this.sortCoursesByCustomOrder(Array.from(courseMap.values()));
          if (merged.length > 0) {
            this.setItem(STORAGE_KEYS.COURSES, merged);
            if (JSON.stringify(merged) !== prevJson || localCourses.length === 0) {
              updated = true;
            }
          }
        }

        // 3. Authoritative Posts Reconciliation & Strict Newest-First Ordering
        if (remotePosts !== null) {
          if (this.checkAndPublishDueScheduledPosts()) {
            updated = true;
          }
          const remotePostIds = new Set(remotePosts.map((rp) => rp.id));
          this.markPostCloudConfirmed(remotePosts.map((rp) => rp.id));
          const confirmedCloudPosts = this.getCloudConfirmedPostIds();

          const fetchedCountByCourse = new Map<string, number>();
          const oldestFetchedMsByCourse = new Map<string, number>();
          remotePosts.forEach((rp) => {
            const cid = rp.courseId;
            fetchedCountByCourse.set(cid, (fetchedCountByCourse.get(cid) || 0) + 1);
            const ts = this.getPostSortTimestamp(rp);
            const curOldest = oldestFetchedMsByCourse.get(cid);
            if (curOldest === undefined || ts < curOldest) {
              oldestFetchedMsByCourse.set(cid, ts);
            }
          });
          fetchedCountByCourse.forEach((cnt, cid) => {
            if (!this.courseHasMorePostsMap.has(cid)) {
              this.courseHasMorePostsMap.set(cid, cnt >= 20);
            } else if (cnt < 20) {
              this.courseHasMorePostsMap.set(cid, false);
            }
          });

          const scopedCourseSet = studentScopedCourseIds ? new Set(studentScopedCourseIds) : null;
          const localPosts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS).filter(
            (p) => p.id !== 'post-103' && !deletedSet.has(p.id) && !deletedSet.has(p.courseId)
          );
          const prevJson = JSON.stringify(localPosts);
          const postMap = new Map<string, CoursePost>();
          const postsToPushToCloud: CoursePost[] = [];

          localPosts.forEach((p) => {
            const isInQueriedScope = !scopedCourseSet || scopedCourseSet.has(p.courseId);
            const isInitialDemo = /^post-\d{3}$/.test(p.id || '');
            const wasConfirmedInCloud = confirmedCloudPosts.has(p.id);
            const isRecentWrite = this.isRecentLocalWrite(p.id);
            const courseFetchedCount = fetchedCountByCourse.get(p.courseId) || 0;
            const courseOldestMs = oldestFetchedMsByCourse.get(p.courseId) || 0;
            const isOlderPaginatedPost =
              courseFetchedCount >= 20 && this.getPostSortTimestamp(p) <= courseOldestMs;

            if (remotePostIds.has(p.id) || isOlderPaginatedPost) {
              postMap.set(p.id, p);
            } else if (!isInQueriedScope) {
              // Out of student's queried course scope: keep locally without ever pushing to cloud!
              postMap.set(p.id, p);
            } else if (
              !cloudActive ||
              isRecentWrite ||
              (!wasConfirmedInCloud && !isInitialDemo && !isStudentLightweight)
            ) {
              postMap.set(p.id, p);
              if (isRecentWrite && !isInitialDemo) {
                postsToPushToCloud.push(p);
              }
            }
          });

          remotePosts.forEach((rp) => {
            if (rp.id === 'post-103') return;
            if ((deletedSet.has(rp.id) || deletedSet.has(rp.courseId)) && !this.isRecentLocalWrite(`del:${rp.id}`, 15_000)) {
              deletedSet.delete(rp.id);
              deletedSet.delete(rp.courseId);
              this.unmarkDeletedId(rp.id);
              this.unmarkDeletedId(rp.courseId);
            } else if (deletedSet.has(rp.id) || deletedSet.has(rp.courseId)) {
              return;
            }
            const existing = postMap.get(rp.id);
            const isLocalRecent = this.isRecentLocalWrite(rp.id);
            const wasAlreadyPublishedLocally =
              existing?.status === 'published' && rp.status === 'scheduled';
            const rpScheduledMs =
              rp.status === 'scheduled' ? this.parseScheduledTimestampMs(rp) : null;
            const isRpScheduleDueNow =
              rp.status === 'scheduled' &&
              (rpScheduledMs === null || rpScheduledMs <= Date.now());

            const resolvedStatus: CoursePost['status'] =
              wasAlreadyPublishedLocally || isRpScheduleDueNow
                ? 'published'
                : isLocalRecent && existing?.status
                ? existing.status
                : rp.status || existing?.status || 'published';

            const idTs = this.extractTimestampFromId(rp.id);
            const postTimestampMs =
              isRpScheduleDueNow && !wasAlreadyPublishedLocally
                ? Math.max(Date.now(), rpScheduledMs || 0)
                : Math.max(
                    rp.createdAtMs || 0,
                    existing?.createdAtMs || 0,
                    idTs || 0
                  ) || Date.now();

            const resolvedScheduledFor =
              resolvedStatus === 'scheduled'
                ? (isLocalRecent ? existing?.scheduledFor || rp.scheduledFor : rp.scheduledFor || existing?.scheduledFor)
                : undefined;
            const resolvedScheduledForDisplay =
              resolvedStatus === 'scheduled'
                ? (isLocalRecent
                    ? existing?.scheduledForDisplay || rp.scheduledForDisplay
                    : rp.scheduledForDisplay || existing?.scheduledForDisplay)
                : undefined;

            const formattedTime =
              resolvedStatus === 'scheduled'
                ? `Scheduled for ${resolvedScheduledForDisplay || resolvedScheduledFor || 'upcoming'}`
                : postTimestampMs
                ? this.formatPostTimestamp(postTimestampMs)
                : rp.createdAt || existing?.createdAt || 'Recently';

            const liveAuthorAvatar =
              rp.authorRole !== 'admin'
                ? ''
                : latestAvatarByUserId.get(rp.authorId) || rp.authorAvatar || existing?.authorAvatar || '';

            const rawCommentsList = Array.isArray(rp.comments)
              ? rp.comments
              : existing?.comments || [];
            const nowCommentCheckMs = Date.now();
            const hadExpiredRemoteComments =
              Array.isArray(rp.comments) &&
              rp.comments.some((cm) => isCommentExpired(cm, nowCommentCheckMs, postTimestampMs));

            const syncedComments = rawCommentsList
              .filter((cm) => !isCommentExpired(cm, nowCommentCheckMs, postTimestampMs))
              .map((cm) => ({
                ...cm,
                createdAtMs: resolveCommentTimestampMs(cm, postTimestampMs),
                authorAvatar:
                  cm.authorRole !== 'admin'
                    ? ''
                    : latestAvatarByUserId.get(cm.authorId) || cm.authorAvatar || '',
              }));

            const mergedPost: CoursePost = {
              ...existing,
              ...rp,
              title: isLocalRecent && existing?.title ? existing.title : rp.title || existing?.title || '',
              content: isLocalRecent && existing?.content ? existing.content : rp.content || existing?.content || '',
              postType: isLocalRecent && existing?.postType ? existing.postType : rp.postType || existing?.postType || 'announcement',
              status: resolvedStatus,
              scheduledFor: resolvedScheduledFor,
              scheduledForDisplay: resolvedScheduledForDisplay,
              isPinned: isLocalRecent && existing?.isPinned !== undefined ? existing.isPinned : Boolean(rp.isPinned ?? existing?.isPinned),
              pinnedAt: isLocalRecent && existing?.isPinned !== undefined ? existing.pinnedAt : (rp.pinnedAt || existing?.pinnedAt),
              pinOrder: isLocalRecent && existing?.isPinned !== undefined ? existing.pinOrder : (rp.pinOrder ?? existing?.pinOrder),
              authorAvatar: liveAuthorAvatar,
              createdAt: formattedTime,
              createdAtMs: postTimestampMs,
              comments: syncedComments,
              attachments: Array.isArray(rp.attachments)
                ? rp.attachments.map((att, idx) => {
                    const localAtt = existing?.attachments?.[idx];
                    if (att.url === '#attachment' && localAtt?.url) {
                      return localAtt;
                    }
                    return att;
                  })
                : existing?.attachments || [],
            };

            postMap.set(rp.id, mergedPost);

            if (
              isLocalRecent ||
              (!isStudentLightweight &&
                (wasAlreadyPublishedLocally || isRpScheduleDueNow || hadExpiredRemoteComments))
            ) {
              postsToPushToCloud.push(mergedPost);
            }
          });

          // Sort all posts newest-first so newly created or auto-published posts are ALWAYS at the top of the stream!
          const merged = Array.from(postMap.values()).sort(
            (a, b) => this.getPostSortTimestamp(b) - this.getPostSortTimestamp(a)
          );
          if (JSON.stringify(merged) !== prevJson) {
            this.setItem(STORAGE_KEYS.POSTS, merged);
            updated = true;
          }

          if (this.checkAndPublishDueScheduledPosts()) {
            updated = true;
          }

          if (postsToPushToCloud.length > 0) {
            const allCoursesNow = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
            const uniqueToPush = Array.from(new Map(postsToPushToCloud.map((p) => [p.id, p])).values());
            uniqueToPush.forEach((p) => {
              const parentCourse = allCoursesNow.find((c) => c.id === p.courseId);
              SupabaseService.upsertPost(p, parentCourse)
                .then((ok) => {
                  if (ok) this.markPostCloudConfirmed(p.id);
                })
                .catch(() => {});
            });
          }
        }

        // 4. Authoritative Assignments, Quizzes & Quiz Submissions Reconciliation
        if (remoteAssignments !== null && cloudActive) {
          const remoteAssIds = new Set(remoteAssignments.map((ra) => ra.id));
          const localAssignments = this.getItem<Assignment[]>(
            STORAGE_KEYS.ASSIGNMENTS,
            INITIAL_ASSIGNMENTS
          ).filter((a) => !deletedSet.has(a.id) && !deletedSet.has(a.courseId));
          const prevJson = JSON.stringify(localAssignments);
          const assMap = new Map<string, Assignment>();
          localAssignments.forEach((a) => {
            if (remoteAssIds.has(a.id) || this.isRecentLocalWrite(a.id)) {
              assMap.set(a.id, a);
            }
          });
          remoteAssignments.forEach((ra) => {
            if ((deletedSet.has(ra.id) || deletedSet.has(ra.courseId)) && !this.isRecentLocalWrite(`del:${ra.id}`, 15_000)) {
              deletedSet.delete(ra.id);
              deletedSet.delete(ra.courseId);
              this.unmarkDeletedId(ra.id);
              this.unmarkDeletedId(ra.courseId);
            } else if (deletedSet.has(ra.id) || deletedSet.has(ra.courseId)) {
              return;
            }
            const existing = assMap.get(ra.id);
            assMap.set(ra.id, { ...existing, ...ra });
          });
          const mergedAss = Array.from(assMap.values());
          if (JSON.stringify(mergedAss) !== prevJson) {
            this.setItem(STORAGE_KEYS.ASSIGNMENTS, mergedAss);
            updated = true;
          }
        }

        if (remoteQuizzes !== null && (cloudActive || remoteQuizzes.length > 0)) {
          const remoteQuizIds = new Set(remoteQuizzes.map((rq) => rq.id));
          const localQuizzes = this.getItem<Quiz[]>(
            STORAGE_KEYS.QUIZZES,
            INITIAL_QUIZZES
          ).filter((q) => !deletedSet.has(q.id) && !deletedSet.has(q.courseId));
          const prevJson = JSON.stringify(localQuizzes);
          const quizMap = new Map<string, Quiz>();
          localQuizzes.forEach((q) => {
            if (
              remoteQuizIds.has(q.id) ||
              this.isRecentLocalWrite(q.id, 20_000) ||
              this.isRecentLocalWrite(`quiz-open:${q.id}`, 20_000)
            ) {
              quizMap.set(q.id, q);
            }
          });
          remoteQuizzes.forEach((rq) => {
            // Always restore any quiz that exists in Supabase (both open and closed exams!)
            if ((deletedSet.has(rq.id) || deletedSet.has(rq.courseId)) && !this.isRecentLocalWrite(`del:${rq.id}`, 15_000)) {
              deletedSet.delete(rq.id);
              deletedSet.delete(rq.courseId);
              this.unmarkDeletedId(rq.id);
              this.unmarkDeletedId(rq.courseId);
            } else if (deletedSet.has(rq.id) || deletedSet.has(rq.courseId)) {
              return;
            }
            const existing = quizMap.get(rq.id);
            const isRecentQuizToggle =
              this.isRecentLocalWrite(rq.id, 15_000) ||
              this.isRecentLocalWrite(`quiz-open:${rq.id}`, 15_000);
            const localStatusMs = existing?.statusUpdatedAtMs || 0;
            const remoteStatusMs = rq.statusUpdatedAtMs || 0;
            const useLocalRecent = Boolean(
              existing && isRecentQuizToggle && localStatusMs >= remoteStatusMs
            );
            quizMap.set(rq.id, {
              ...existing,
              ...rq,
              ...(useLocalRecent
                ? {
                    isOpen: existing!.isOpen,
                    scheduledOpenAt: existing!.scheduledOpenAt,
                    scheduledCloseAt: existing!.scheduledCloseAt,
                    statusUpdatedAtMs: Math.max(localStatusMs, remoteStatusMs),
                  }
                : {
                    isOpen: rq.isOpen !== false,
                    scheduledOpenAt: rq.scheduledOpenAt,
                    scheduledCloseAt: rq.scheduledCloseAt,
                    statusUpdatedAtMs: Math.max(remoteStatusMs, localStatusMs) || rq.createdAtMs,
                  }),
            });
          });
          const mergedQuizzes = Array.from(quizMap.values()).sort(
            (a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0)
          );
          if (JSON.stringify(mergedQuizzes) !== prevJson) {
            this.setItem(STORAGE_KEYS.QUIZZES, mergedQuizzes);
            updated = true;
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('quiz-realtime-updated'));
            }
          }
        }

        if (remoteQuizSubmissions !== null && (cloudActive || remoteQuizSubmissions.length > 0)) {
          const studentFilterId =
            loggedUser && loggedUser.role === 'student' ? loggedUser.id : undefined;
          const localSubs = this.getItem<QuizSubmission[]>(
            STORAGE_KEYS.QUIZ_SUBMISSIONS,
            INITIAL_QUIZ_SUBMISSIONS
          ).filter((s) => !deletedSet.has(s.id) && !deletedSet.has(s.quizId));
          const prevSubsJson = JSON.stringify(localSubs);
          const subMap = new Map<string, QuizSubmission>();
          localSubs.forEach((s) => subMap.set(s.id, s));
          remoteQuizSubmissions.forEach((rs) => {
            if ((deletedSet.has(rs.id) || deletedSet.has(rs.quizId)) && !this.isRecentLocalWrite(`del:${rs.id}`, 15_000)) {
              deletedSet.delete(rs.id);
              deletedSet.delete(rs.quizId);
              this.unmarkDeletedId(rs.id);
              this.unmarkDeletedId(rs.quizId);
            } else if (deletedSet.has(rs.id) || deletedSet.has(rs.quizId)) {
              return;
            }
            if (studentFilterId && rs.studentId !== studentFilterId) return;
            const existing = subMap.get(rs.id);
            if (
              existing &&
              this.isRecentLocalWrite(rs.id, 15_000) &&
              (existing.submittedAtMs || 0) >= (rs.submittedAtMs || 0)
            ) {
              return;
            }
            subMap.set(rs.id, {
              ...existing,
              ...rs,
              courseId: rs.courseId || existing?.courseId || '',
            });
          });
          const mergedSubs = Array.from(subMap.values());
          if (JSON.stringify(mergedSubs) !== prevSubsJson) {
            this.setItem(STORAGE_KEYS.QUIZ_SUBMISSIONS, mergedSubs);
            updated = true;
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('quiz-realtime-updated'));
            }
          }
        }

        // 5. Notifications Reconciliation
        if (remoteNotifications && remoteNotifications.length > 0) {
          const localNotifs = this.getItem<NotificationItem[]>(
            STORAGE_KEYS.NOTIFICATIONS,
            INITIAL_NOTIFICATIONS
          );
          const prevJson = JSON.stringify(localNotifs);
          const notifMap = new Map<string, NotificationItem>();
          localNotifs.forEach((n) => notifMap.set(n.id, n));
          const readKeysForLogged = loggedUser
            ? this.getReadNotificationKeys(loggedUser.id)
            : new Set<string>();
          const currentCoursesForNotif = this.getItem<Course[]>(
            STORAGE_KEYS.COURSES,
            INITIAL_COURSES
          );
          const enrolledCourseIdsForNotif = new Set(
            currentCoursesForNotif
              .filter(
                (c) =>
                  loggedUser &&
                  (loggedUser.role === 'admin' ||
                    loggedUser.role === 'co_admin' ||
                    this.isStudentEnrolledInCourse(c, loggedUser))
              )
              .map((c) => c.id)
          );

          remoteNotifications.forEach((rn) => {
            const createdMs = rn.createdAtMs || this.extractTimestampFromId(rn.id) || Date.now();
            const isAcademicReminder = rn.id.startsWith('acad-rem-');
            if (isAcademicReminder) {
              const expMs = rn.expiresAtMs || createdMs + 72 * 60 * 60 * 1000;
              if (Date.now() >= expMs) {
                return;
              }
            } else if (Date.now() - createdMs >= NOTIFICATION_TTL_MS) {
              return;
            }
            const existing = notifMap.get(rn.id);
            const isAlreadyRead = Boolean(
              existing?.isRead ||
                rn.isRead ||
                readKeysForLogged.has(rn.id) ||
                (rn.postId && readKeysForLogged.has(`post:${rn.postId}`))
            );
            notifMap.set(rn.id, {
              ...existing,
              ...rn,
              isRead: isAlreadyRead,
            });

            // Trigger Cross-Device Notification on Phone, Tablet, or Computer Browser if this is a fresh unread notification for this user
            // Never fire noisy popup banners for quiet academic reminders
            if (
              !isAcademicReminder &&
              !existing &&
              !isAlreadyRead &&
              loggedUser &&
              rn.authorName !== loggedUser.name &&
              (rn.userId === loggedUser.id ||
                (rn.userId === 'COURSE_BROADCAST' && enrolledCourseIdsForNotif.has(rn.courseId)))
            ) {
              dispatchDeviceNotification({
                id: rn.id,
                title: rn.title,
                body: rn.message,
                courseId: rn.courseId,
                targetTab: rn.targetTab || (rn.type === 'private_note' ? 'private_notes' : 'stream'),
                variant: rn.type === 'private_note' ? 'private_note' : 'post',
                createdAtLabel: rn.createdAt,
              });
            }
          });
          const mergedNotifs = Array.from(notifMap.values());
          if (JSON.stringify(mergedNotifs) !== prevJson) {
            this.setItem(STORAGE_KEYS.NOTIFICATIONS, mergedNotifs);
            updated = true;
          }
        }

        if (this.purgeExpiredComments()) {
          updated = true;
        }

        if (this.purgeExpiredNotifications()) {
          updated = true;
        }

        // 6. Authoritative Attendance Sessions Reconciliation
        if (remoteAttendance !== null) {
          this.lastAttendanceSyncAt = Date.now();
          const attUpdated = this.reconcileRemoteAttendanceSessions(
            remoteAttendance,
            studentScopedCourseIds,
            cloudActive,
            deletedSet,
            newlyDiscoveredRemoteDeletions
          );
          if (attUpdated) {
            updated = true;
          }
        }

        // 7. Private Notes Reconciliation
        if (remotePrivateNotes !== null) {
          this.lastPrivateNoteSyncAt = Date.now();
          if (this.reconcileRemotePrivateNotes(remotePrivateNotes, deletedSet)) {
            updated = true;
          }
        }

        if (newlyDiscoveredRemoteDeletions.length > 0) {
          this.recordDeletedIds(newlyDiscoveredRemoteDeletions);
          if (newlyDeletedUsernames.length > 0 || newlyDeletedEmails.length > 0) {
            this.recordDeletedUserMeta(newlyDeletedUsernames, newlyDeletedEmails);
          }
          updated = true;
        }

        // Also sync Book Deliveries and Digital Library items in background on full pulls
        if (!onlyProfiles && !targetTables && loggedUser) {
          this.syncBookDeliveriesFromCloud(force).catch(() => false);
          this.syncLibraryFromCloud(undefined, force).catch(() => false);
        }

        return updated;
      } catch {
        return purgedLocalNotifs;
      } finally {
        this.activePullPromise = null;
      }
    })();

    return this.activePullPromise;
  }

  /**
   * Authoritative Attendance Sessions Reconciliation:
   * - Synchronizes Open/Close state (`isOpen`) immediately across all Admin, Co-Admin, and Student devices
   *   using `statusUpdatedAtMs` so student check-ins or stale caches NEVER block or revert Open/Close actions.
   * - Merges per-student check-in records without losing concurrent check-ins.
   */
  private static reconcileRemoteAttendanceSessions(
    remoteAttendance: AttendanceSession[],
    studentScopedCourseIds?: string[],
    cloudActive: boolean = true,
    externalDeletedSet?: Set<string>,
    externalNewDeletions?: string[]
  ): boolean {
    const loggedUserForAtt = this.getCurrentUser();
    const isInstructorForAtt = Boolean(
      loggedUserForAtt &&
        (loggedUserForAtt.role === 'admin' || loggedUserForAtt.role === 'co_admin')
    );
    const deletedSet = externalDeletedSet || new Set(this.getDeletedIds());
    const newlyDiscoveredRemoteDeletions = externalNewDeletions || [];
    const remoteAttIds = new Set(remoteAttendance.map((ratt) => ratt.id));
    this.markAttendanceCloudConfirmed(remoteAttendance.map((ratt) => ratt.id));
    const confirmedCloudAtt = this.getCloudConfirmedAttendanceIds();

    const scopedCourseSet =
      studentScopedCourseIds && studentScopedCourseIds.length > 0
        ? new Set(studentScopedCourseIds)
        : null;
    const localAttendance = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    ).filter((att) => !deletedSet.has(att.id) && !deletedSet.has(att.courseId));
    const prevJson = JSON.stringify(localAttendance);
    const prevOpenCourseIds = new Set(
      localAttendance
        .filter((a) => computeAttendanceLifecycle(a).isEffectivelyOpen)
        .map((a) => a.courseId)
    );
    const attMap = new Map<string, AttendanceSession>();
    const attToPushToCloud: AttendanceSession[] = [];

    localAttendance.forEach((att) => {
      const isInQueriedScope = !scopedCourseSet || scopedCourseSet.has(att.courseId);
      const isInitialDemo = /^att-sess-\d{1,4}$/.test(att.id || '');
      const wasConfirmedInCloud = confirmedCloudAtt.has(att.id);
      const isRecentAttWrite =
        this.isRecentLocalWrite(att.id, 20_000) ||
        this.isRecentLocalWrite(`att-open:${att.id}`, 20_000);
      const normalizedLocalAtt =
        isInitialDemo && !remoteAttIds.has(att.id) && att.isOpen
          ? { ...att, isOpen: false }
          : att;

      if (remoteAttIds.has(att.id)) {
        attMap.set(att.id, normalizedLocalAtt);
      } else if (!isInQueriedScope) {
        // Out of student's queried course scope: keep locally (always closed for students) without ever re-uploading to Supabase!
        attMap.set(
          att.id,
          !isInstructorForAtt && normalizedLocalAtt.isOpen
            ? { ...normalizedLocalAtt, isOpen: false }
            : normalizedLocalAtt
        );
      } else if (
        !cloudActive ||
        (isRecentAttWrite && !isInitialDemo)
      ) {
        // Preserve recently created or recently Realtime-patched sessions while the instructor's DB write is still in-flight!
        attMap.set(att.id, normalizedLocalAtt);
        if (isRecentAttWrite && isInstructorForAtt && !isInitialDemo) {
          attToPushToCloud.push(normalizedLocalAtt);
        }
      } else if (!wasConfirmedInCloud && !isInitialDemo && !cloudActive) {
        attMap.set(att.id, normalizedLocalAtt);
      }
    });

    remoteAttendance.forEach((ratt) => {
      // Always restore any attendance session that exists in Supabase (both open and closed sessions from earlier days/this morning!)
      // Never auto-delete remote attendance sessions due to stale local deleted_ids.
      if ((deletedSet.has(ratt.id) || deletedSet.has(ratt.courseId)) && !this.isRecentLocalWrite(`del:${ratt.id}`, 15_000)) {
        deletedSet.delete(ratt.id);
        deletedSet.delete(ratt.courseId);
        this.unmarkDeletedId(ratt.id);
        this.unmarkDeletedId(ratt.courseId);
      } else if (deletedSet.has(ratt.id) || deletedSet.has(ratt.courseId)) {
        return;
      }

      const existing = attMap.get(ratt.id);
      const isRecentOpenToggle = this.isRecentLocalWrite(`att-open:${ratt.id}`, 12_000);
      const localStatusMs = existing?.statusUpdatedAtMs || 0;
      const remoteStatusMs = ratt.statusUpdatedAtMs || 0;

      // Authoritative Open/Close Resolution:
      // - If this client just received a Realtime WebSocket patch or toggled Open/Close within the last 12s (`isRecentOpenToggle`)
      //   AND `localStatusMs > remoteStatusMs`, keep `existing.isOpen` so an in-flight/cached HTTP read never reverts a fresh Realtime patch!
      // - Otherwise, `Boolean(ratt.isOpen)` from Supabase wins!
      let resolvedIsOpen = Boolean(ratt.isOpen);
      let resolvedStatusMs = Math.max(remoteStatusMs, localStatusMs) || undefined;
      let resolvedAutoManaged =
        ratt.autoManaged !== undefined ? Boolean(ratt.autoManaged) : existing?.autoManaged;
      let resolvedManuallyClosed =
        ratt.manuallyClosed !== undefined ? Boolean(ratt.manuallyClosed) : existing?.manuallyClosed;
      let resolvedOpensAt = ratt.opensAt !== undefined ? ratt.opensAt : existing?.opensAt;
      let resolvedClosesAt = ratt.closesAt !== undefined ? ratt.closesAt : existing?.closesAt;
      let resolvedLinkedPostId =
        ratt.linkedPostId !== undefined ? ratt.linkedPostId : existing?.linkedPostId;

      if (existing && isRecentOpenToggle && localStatusMs >= remoteStatusMs) {
        resolvedIsOpen = Boolean(existing.isOpen);
        resolvedStatusMs = Math.max(localStatusMs, remoteStatusMs);
        resolvedAutoManaged = existing.autoManaged;
        resolvedManuallyClosed = existing.manuallyClosed;
        resolvedOpensAt = existing.opensAt;
        resolvedClosesAt = existing.closesAt;
        resolvedLinkedPostId = existing.linkedPostId;
        if (
          isInstructorForAtt &&
          (Boolean(existing.isOpen) !== Boolean(ratt.isOpen) ||
            Boolean(existing.manuallyClosed) !== Boolean(ratt.manuallyClosed) ||
            existing.closesAt !== ratt.closesAt ||
            existing.opensAt !== ratt.opensAt)
        ) {
          attToPushToCloud.push({
            ...existing,
            isOpen: resolvedIsOpen,
            statusUpdatedAtMs: Math.max(localStatusMs, remoteStatusMs + 1000, Date.now()),
          });
        }
      }

      const candidateForLifecycle: AttendanceSession = {
        ...existing,
        ...ratt,
        isOpen: resolvedIsOpen,
        autoManaged: resolvedAutoManaged,
        manuallyClosed: resolvedManuallyClosed,
        opensAt: resolvedOpensAt,
        closesAt: resolvedClosesAt,
        linkedPostId: resolvedLinkedPostId,
      };
      const effectiveIsOpen = computeAttendanceLifecycle(candidateForLifecycle).isEffectivelyOpen;

      // Reconcile student check-in records:
      // Start with authoritative remote records and union any known valid student check-ins so concurrent writes NEVER drop a student!
      const mergedRecords: Record<string, AttendanceRecord> = {
        ...(ratt.records || {}),
      };

      const loggedUser = this.getCurrentUser();
      if (!effectiveIsOpen) {
        // Session is CLOSED: if a student had already checked in before close, preserve their check-in record
        // unless an instructor explicitly marked them or the student had cleared it.
        if (loggedUser && loggedUser.role === 'student') {
          this.clearLocalWrite(`att-rec:${ratt.id}:${loggedUser.id}`);
          this.clearLocalWrite(`att-clear:${ratt.id}:${loggedUser.id}`);
          const savedLocal = this.getStudentLocalCheckIn(ratt.id, loggedUser.id);
          const existingMyRec = existing?.records?.[loggedUser.id] || savedLocal?.record;
          if (existingMyRec && !mergedRecords[loggedUser.id]) {
            mergedRecords[loggedUser.id] = existingMyRec;
          }
        } else if (isInstructorForAtt && existing?.records) {
          for (const [stuId, localRec] of Object.entries(existing.records)) {
            if (
              this.isRecentLocalWrite(`att-rec:${ratt.id}:${stuId}`, 60_000) ||
              (!mergedRecords[stuId] &&
                localRec &&
                (localRec.status === 'present' ||
                  localRec.status === 'late' ||
                  localRec.status === 'excused'))
            ) {
              mergedRecords[stuId] = localRec;
            }
          }
        }
      } else {
        // Session is OPEN: preserve all existing check-in records and heal any concurrent cloud overwrite,
        // while always allowing an instructor's authoritative override (`checkedInBy === 'instructor'`) to win on student devices!
        if (existing?.records) {
          for (const [stuId, localRec] of Object.entries(existing.records)) {
            const remoteRec = ratt.records?.[stuId];
            const instructorOverrodeOnCloud =
              !isInstructorForAtt && remoteRec?.checkedInBy === 'instructor';
            if (instructorOverrodeOnCloud) {
              continue;
            }
            if (
              this.isRecentLocalWrite(`att-rec:${ratt.id}:${stuId}`, 120_000) ||
              (!mergedRecords[stuId] &&
                localRec &&
                (localRec.status === 'present' ||
                  localRec.status === 'late' ||
                  localRec.status === 'excused'))
            ) {
              mergedRecords[stuId] = localRec;
            }
          }
        }

        if (loggedUser && loggedUser.role === 'student') {
          const isClearedRecently = this.isRecentLocalWrite(
            `att-clear:${ratt.id}:${loggedUser.id}`,
            60_000
          );
          if (isClearedRecently) {
            delete mergedRecords[loggedUser.id];
          } else {
            const savedLocal = this.getStudentLocalCheckIn(ratt.id, loggedUser.id);
            const myLocalRec = savedLocal?.record || existing?.records?.[loggedUser.id];
            const remoteMyRec = ratt.records?.[loggedUser.id];
            if (myLocalRec && remoteMyRec?.checkedInBy !== 'instructor') {
              mergedRecords[loggedUser.id] = myLocalRec;
              // If Supabase is missing our check-in (e.g., clobbered by another student's concurrent check-in),
              // automatically re-sync our check-in to Supabase!
              if (!remoteMyRec || remoteMyRec.status !== myLocalRec.status) {
                const lastHeal = this.lastCheckInHealBySession.get(ratt.id) || 0;
                if (Date.now() - lastHeal > 8_000) {
                  this.lastCheckInHealBySession.set(ratt.id, Date.now());
                  const healSession: AttendanceSession = {
                    ...existing,
                    ...ratt,
                    isOpen: true,
                    statusUpdatedAtMs: resolvedStatusMs,
                    records: mergedRecords,
                  };
                  SupabaseService.syncStudentCheckInToCloud(
                    ratt.id,
                    loggedUser.id,
                    myLocalRec,
                    healSession
                  ).catch(() => {});
                }
              }
            }
          }
        }
      }

      attMap.set(ratt.id, {
        ...existing,
        ...ratt,
        isOpen: resolvedIsOpen,
        statusUpdatedAtMs: resolvedStatusMs,
        records: mergedRecords,
        ...(resolvedLinkedPostId !== undefined ? { linkedPostId: resolvedLinkedPostId } : {}),
        ...(resolvedOpensAt !== undefined ? { opensAt: resolvedOpensAt } : {}),
        ...(resolvedClosesAt !== undefined ? { closesAt: resolvedClosesAt } : {}),
        ...(resolvedAutoManaged !== undefined ? { autoManaged: resolvedAutoManaged } : {}),
        ...(resolvedManuallyClosed !== undefined
          ? { manuallyClosed: resolvedManuallyClosed }
          : {}),
      });
    });

    if (!externalNewDeletions && newlyDiscoveredRemoteDeletions.length > 0) {
      this.recordDeletedIds(newlyDiscoveredRemoteDeletions);
    }

    // Enforce Single Open Session Per Course Rule (for MANUAL sessions only — auto-managed sessions use strict opensAt..closesAt windows):
    const openByCourse = new Map<string, AttendanceSession[]>();
    for (const sess of attMap.values()) {
      if (!sess.autoManaged && sess.isOpen) {
        const list = openByCourse.get(sess.courseId) || [];
        list.push(sess);
        openByCourse.set(sess.courseId, list);
      }
    }
    for (const [, openList] of openByCourse.entries()) {
      if (openList.length > 1) {
        openList.sort(
          (a, b) =>
            b.date.localeCompare(a.date) ||
            (b.statusUpdatedAtMs || 0) - (a.statusUpdatedAtMs || 0) ||
            b.id.localeCompare(a.id)
        );
        const newestOpen = openList[0];
        for (let i = 1; i < openList.length; i++) {
          const staleOpen = openList[i];
          const closedStale: AttendanceSession = {
            ...staleOpen,
            isOpen: false,
            statusUpdatedAtMs: Math.max(
              newestOpen.statusUpdatedAtMs || Date.now(),
              staleOpen.statusUpdatedAtMs || 0
            ),
          };
          attMap.set(staleOpen.id, closedStale);
          if (isInstructorForAtt) {
            attToPushToCloud.push(closedStale);
          }
        }
      }
    }

    const merged = Array.from(attMap.values()).sort(
      (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
    );

    if (isInstructorForAtt && attToPushToCloud.length > 0) {
      const uniqueToPush = Array.from(new Map(attToPushToCloud.map((a) => [a.id, a])).values());
      uniqueToPush.forEach((sess) => {
        SupabaseService.upsertAttendanceSession(sess, {
          force: true,
          onlyUpdateOpenState: Boolean(sess.isOpen) && !sess.autoManaged,
        })
          .then((ok) => {
            if (ok) this.markAttendanceCloudConfirmed(sess.id);
          })
          .catch(() => {});
      });
    }

    if (JSON.stringify(merged) !== prevJson) {
      this.setItem(STORAGE_KEYS.ATTENDANCE, merged);
      if (typeof window !== 'undefined') {
        const nextOpenCourseIds = new Set(
          merged
            .filter((a) => computeAttendanceLifecycle(a).isEffectivelyOpen)
            .map((a) => a.courseId)
        );
        for (const oldCourseId of prevOpenCourseIds) {
          if (!nextOpenCourseIds.has(oldCourseId)) {
            window.dispatchEvent(
              new CustomEvent('attendance-closed-remotely', {
                detail: { courseId: oldCourseId },
              })
            );
          }
        }
        for (const newCourseId of nextOpenCourseIds) {
          if (!prevOpenCourseIds.has(newCourseId)) {
            const openedSess = merged.find((a) => a.courseId === newCourseId && a.isOpen);
            window.dispatchEvent(
              new CustomEvent('attendance-opened-remotely', {
                detail: { courseId: newCourseId, session: openedSess },
              })
            );
          }
        }
        window.dispatchEvent(new CustomEvent('attendance-realtime-updated'));
      }
      return true;
    }
    return false;
  }

  /**
   * Applies incoming Realtime WebSocket attendance patches directly into localStorage in 0ms
   * so opening/closing Attendance (13th vs 12th) and Student "Present" check-ins update immediately
   * across all Admin, Co-Admin, and Student devices without waiting for HTTP polling.
   */
  static applyRealtimeAttendancePatches(patches?: RealtimeAttendancePatch[]): boolean {
    if (!Array.isArray(patches) || patches.length === 0) return false;
    const currentActor = this.getCurrentUser();
    const isInstructorActor = Boolean(
      currentActor && (currentActor.role === 'admin' || currentActor.role === 'co_admin')
    );
    const deletedSet = new Set(this.getDeletedIds());
    let deletedSetModified = false;
    const currentSessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    ).filter((s) => !deletedSet.has(s.id));
    const prevJson = JSON.stringify(currentSessions);
    const prevOpenCourseIds = new Set(
      currentSessions.filter((s) => Boolean(s.isOpen)).map((s) => s.courseId)
    );
    const sessMap = new Map<string, AttendanceSession>();
    currentSessions.forEach((s) => sessMap.set(s.id, s));

    for (const patch of patches) {
      if (!patch) continue;
      if (patch.type === 'session_upsert' && patch.session && patch.session.id) {
        const incoming = patch.session;
        if (!isInstructorActor || incoming.isOpen) {
          if (deletedSet.has(incoming.id) || deletedSet.has(incoming.courseId)) {
            deletedSet.delete(incoming.id);
            deletedSet.delete(incoming.courseId);
            deletedSetModified = true;
          }
        } else if (deletedSet.has(incoming.id)) {
          continue;
        }
        // If incoming session is OPEN, immediately close any other open session in the same course (e.g. close 12th when 13th opens!)
        if (incoming.isOpen && incoming.courseId) {
          for (const [id, existing] of sessMap.entries()) {
            if (id !== incoming.id && existing.courseId === incoming.courseId && existing.isOpen) {
              this.markLocalWrite(id);
              this.markLocalWrite(`att-open:${id}`);
              sessMap.set(id, {
                ...existing,
                isOpen: false,
                statusUpdatedAtMs: Math.max(
                  incoming.statusUpdatedAtMs || Date.now(),
                  existing.statusUpdatedAtMs || 0
                ),
              });
            }
          }
        }
        const prev = sessMap.get(incoming.id);
        const mergedRecs: Record<string, AttendanceRecord> = {
          ...(prev?.records || {}),
          ...(incoming.records || {}),
        };
        const resolvedStatusMs =
          Math.max(
            incoming.statusUpdatedAtMs || 0,
            patch.statusUpdatedAtMs || 0,
            prev?.statusUpdatedAtMs || 0
          ) || Date.now();
        this.markLocalWrite(incoming.id);
        this.markLocalWrite(`att-open:${incoming.id}`);
        sessMap.set(incoming.id, {
          ...prev,
          ...incoming,
          isOpen: Boolean(incoming.isOpen),
          statusUpdatedAtMs: resolvedStatusMs,
          records: mergedRecs,
        });
        this.markAttendanceCloudConfirmed(incoming.id);
      } else if (patch.type === 'session_close_all' && patch.courseId) {
        const closeTs = patch.statusUpdatedAtMs || Date.now();
        for (const [id, existing] of sessMap.entries()) {
          if (existing.courseId === patch.courseId && existing.isOpen) {
            this.markLocalWrite(id);
            this.markLocalWrite(`att-open:${id}`);
            sessMap.set(id, {
              ...existing,
              isOpen: false,
              statusUpdatedAtMs: Math.max(closeTs, existing.statusUpdatedAtMs || 0),
            });
          }
        }
      } else if (patch.type === 'student_checkin' && patch.sessionId && patch.studentId) {
        const existing = sessMap.get(patch.sessionId);
        if (existing) {
          const nextRecs = { ...(existing.records || {}) };
          if (patch.record === null || patch.record === undefined) {
            delete nextRecs[patch.studentId];
          } else {
            nextRecs[patch.studentId] = patch.record;
          }
          sessMap.set(patch.sessionId, {
            ...existing,
            records: nextRecs,
          });
        }
      }
    }

    if (deletedSetModified) {
      this.setItem(STORAGE_KEYS.DELETED_IDS, Array.from(deletedSet));
    }

    const updatedList = Array.from(sessMap.values()).sort(
      (a, b) =>
        Number(Boolean(b.isOpen)) - Number(Boolean(a.isOpen)) ||
        b.date.localeCompare(a.date) ||
        (b.statusUpdatedAtMs || 0) - (a.statusUpdatedAtMs || 0) ||
        b.id.localeCompare(a.id)
    );
    if (JSON.stringify(updatedList) !== prevJson) {
      this.setItem(STORAGE_KEYS.ATTENDANCE, updatedList);
      if (typeof window !== 'undefined') {
        const nextOpenCourseIds = new Set(
          updatedList.filter((s) => Boolean(s.isOpen)).map((s) => s.courseId)
        );
        for (const oldCourseId of prevOpenCourseIds) {
          if (!nextOpenCourseIds.has(oldCourseId)) {
            window.dispatchEvent(
              new CustomEvent('attendance-closed-remotely', {
                detail: { courseId: oldCourseId },
              })
            );
          }
        }
        for (const newCourseId of nextOpenCourseIds) {
          if (!prevOpenCourseIds.has(newCourseId)) {
            const openedSess = updatedList.find((s) => s.courseId === newCourseId && s.isOpen);
            window.dispatchEvent(
              new CustomEvent('attendance-opened-remotely', {
                detail: { courseId: newCourseId, session: openedSess },
              })
            );
          }
        }
        window.dispatchEvent(new CustomEvent('attendance-realtime-updated'));
      }
      return true;
    }
    return false;
  }

  /**
   * Applies incoming Realtime WebSocket quiz & exam submission patches directly into localStorage in 0ms
   * so creating/editing an Exam, opening/closing an Exam (isOpen), or submitting/resetting an Exam
   * updates simultaneously across 100% of Student, Co-Admin, and Admin devices without waiting for HTTP polling.
   */
  static applyRealtimeQuizPatches(patches?: RealtimeQuizPatch[]): boolean {
    if (!Array.isArray(patches) || patches.length === 0) return false;
    const currentActor = this.getCurrentUser();
    const isInstructorActor = Boolean(
      currentActor && (currentActor.role === 'admin' || currentActor.role === 'co_admin')
    );
    const deletedSet = new Set(this.getDeletedIds());
    let deletedSetModified = false;
    let changed = false;

    const currentQuizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES).filter(
      (q) => !deletedSet.has(q.id)
    );
    const prevQuizzesJson = JSON.stringify(currentQuizzes);
    const quizMap = new Map<string, Quiz>();
    currentQuizzes.forEach((q) => quizMap.set(q.id, q));

    const currentSubs = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    ).filter((s) => !deletedSet.has(s.id));
    const prevSubsJson = JSON.stringify(currentSubs);
    const subMap = new Map<string, QuizSubmission>();
    currentSubs.forEach((s) => subMap.set(s.id, s));

    for (const patch of patches) {
      if (!patch) continue;
      if (patch.type === 'quiz_upsert' && patch.quiz && patch.quiz.id) {
        const incoming = patch.quiz;
        if (deletedSet.has(incoming.id) || deletedSet.has(incoming.courseId)) {
          deletedSet.delete(incoming.id);
          deletedSet.delete(incoming.courseId);
          deletedSetModified = true;
        }
        const prev = quizMap.get(incoming.id);
        const incomingStatusMs = incoming.statusUpdatedAtMs || patch.statusUpdatedAtMs || Date.now();
        const prevStatusMs = prev?.statusUpdatedAtMs || 0;
        const resolvedStatusMs = Math.max(incomingStatusMs, prevStatusMs) || Date.now();
        const useIncomingOpenState = incomingStatusMs >= prevStatusMs;

        const mergedQuiz: Quiz = {
          ...prev,
          ...incoming,
          isOpen: useIncomingOpenState ? incoming.isOpen !== false : prev!.isOpen !== false,
          scheduledOpenAt: useIncomingOpenState ? incoming.scheduledOpenAt : prev?.scheduledOpenAt,
          scheduledCloseAt: useIncomingOpenState ? incoming.scheduledCloseAt : prev?.scheduledCloseAt,
          statusUpdatedAtMs: resolvedStatusMs,
        };
        this.markLocalWrite(incoming.id);
        this.markLocalWrite(`quiz-open:${incoming.id}`);
        quizMap.set(incoming.id, mergedQuiz);
      } else if (patch.type === 'quiz_delete' && patch.quizId) {
        quizMap.delete(patch.quizId);
        deletedSet.add(patch.quizId);
        deletedSetModified = true;
      } else if (patch.type === 'quiz_submission_upsert' && patch.submission && patch.submission.id) {
        const incomingSub = patch.submission;
        if (
          !isInstructorActor &&
          currentActor &&
          incomingSub.studentId !== currentActor.id
        ) {
          continue;
        }
        if (deletedSet.has(incomingSub.id)) {
          deletedSet.delete(incomingSub.id);
          deletedSetModified = true;
        }
        const prevSub = subMap.get(incomingSub.id);
        if (
          !prevSub ||
          (incomingSub.submittedAtMs || Date.now()) >= (prevSub.submittedAtMs || 0)
        ) {
          this.markLocalWrite(incomingSub.id);
          subMap.set(incomingSub.id, {
            ...prevSub,
            ...incomingSub,
            courseId: incomingSub.courseId || prevSub?.courseId || '',
          });
        }
      } else if (patch.type === 'quiz_submission_delete' && patch.submissionId) {
        subMap.delete(patch.submissionId);
        deletedSet.add(patch.submissionId);
        deletedSetModified = true;
        // Also clear any local locked StudentExamSession if this submission belonged to the current student
        if (currentActor && patch.submissionId.endsWith(`_${currentActor.id}`)) {
          const allSessions = this.getItem<Record<string, StudentExamSession>>(
            STORAGE_KEYS.STUDENT_EXAM_SESSIONS,
            {}
          );
          let sessChanged = false;
          for (const k of Object.keys(allSessions)) {
            if (k.endsWith(`__${currentActor.id}`)) {
              delete allSessions[k];
              sessChanged = true;
            }
          }
          if (sessChanged) {
            this.setItem(STORAGE_KEYS.STUDENT_EXAM_SESSIONS, allSessions);
          }
        }
      }
    }

    if (deletedSetModified) {
      this.setItem(STORAGE_KEYS.DELETED_IDS, Array.from(deletedSet));
    }

    const updatedQuizzes = Array.from(quizMap.values()).sort(
      (a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0)
    );
    if (JSON.stringify(updatedQuizzes) !== prevQuizzesJson) {
      this.setItem(STORAGE_KEYS.QUIZZES, updatedQuizzes);
      changed = true;
    }

    const updatedSubs = Array.from(subMap.values());
    if (JSON.stringify(updatedSubs) !== prevSubsJson) {
      this.setItem(STORAGE_KEYS.QUIZ_SUBMISSIONS, updatedSubs);
      changed = true;
    }

    if (changed && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('quiz-realtime-updated'));
    }
    return changed;
  }

  /**
   * Applies incoming Realtime WebSocket course patches (new courses, edited courses, student enrollments) in 0ms.
   */
  static applyRealtimeCoursePatches(patches?: RealtimeCoursePatch[]): boolean {
    if (!Array.isArray(patches) || patches.length === 0) return false;
    const deletedSet = new Set(this.getDeletedIds());
    let deletedSetModified = false;
    const currentCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES).filter(
      (c) => !deletedSet.has(c.id)
    );
    const prevJson = JSON.stringify(currentCourses);
    const courseMap = new Map<string, Course>();
    currentCourses.forEach((c) => courseMap.set(c.id, c));

    for (const patch of patches) {
      if (!patch) continue;
      if (patch.type === 'course_upsert' && patch.course && patch.course.id) {
        const incoming = patch.course;
        if (deletedSet.has(incoming.id)) {
          deletedSet.delete(incoming.id);
          deletedSetModified = true;
        }
        const prev = courseMap.get(incoming.id);
        this.markLocalWrite(incoming.id);
        courseMap.set(incoming.id, {
          ...prev,
          ...incoming,
          bannerImage: incoming.bannerImage || prev?.bannerImage || '',
          sortOrder: incoming.sortOrder ?? prev?.sortOrder,
        });
      } else if (patch.type === 'course_delete' && patch.courseId) {
        courseMap.delete(patch.courseId);
        deletedSet.add(patch.courseId);
        deletedSetModified = true;
      }
    }

    if (deletedSetModified) {
      this.setItem(STORAGE_KEYS.DELETED_IDS, Array.from(deletedSet));
    }

    const merged = this.sortCoursesByCustomOrder(Array.from(courseMap.values()));
    if (JSON.stringify(merged) !== prevJson) {
      this.setItem(STORAGE_KEYS.COURSES, merged);
      return true;
    }
    return false;
  }

  /**
   * Applies incoming Realtime WebSocket stream post patches (announcements, materials, comments, likes, pins) in 0ms.
   */
  static applyRealtimePostPatches(patches?: RealtimePostPatch[]): boolean {
    if (!Array.isArray(patches) || patches.length === 0) return false;
    const deletedSet = new Set(this.getDeletedIds());
    let deletedSetModified = false;
    const currentPosts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS).filter(
      (p) => p.id !== 'post-103' && !deletedSet.has(p.id)
    );
    const prevJson = JSON.stringify(currentPosts);
    const postMap = new Map<string, CoursePost>();
    currentPosts.forEach((p) => postMap.set(p.id, p));

    for (const patch of patches) {
      if (!patch) continue;
      if (patch.type === 'post_upsert' && patch.post && patch.post.id) {
        const incoming = patch.post;
        if (deletedSet.has(incoming.id) || deletedSet.has(incoming.courseId)) {
          deletedSet.delete(incoming.id);
          deletedSet.delete(incoming.courseId);
          deletedSetModified = true;
        }
        const prev = postMap.get(incoming.id);
        this.markLocalWrite(incoming.id);
        postMap.set(incoming.id, {
          ...prev,
          ...incoming,
        });
      } else if (patch.type === 'post_delete' && patch.postId) {
        postMap.delete(patch.postId);
        deletedSet.add(patch.postId);
        deletedSetModified = true;
      }
    }

    if (deletedSetModified) {
      this.setItem(STORAGE_KEYS.DELETED_IDS, Array.from(deletedSet));
    }

    const merged = Array.from(postMap.values()).sort(
      (a, b) => this.getPostSortTimestamp(b) - this.getPostSortTimestamp(a)
    );
    if (JSON.stringify(merged) !== prevJson) {
      this.setItem(STORAGE_KEYS.POSTS, merged);
      return true;
    }
    return false;
  }

  /**
   * Returns YYYY-MM-DD in the device's local timezone (avoids UTC lag in Myanmar where midnight-6:30am UTC is still yesterday!)
   */
  static getLocalTodayIso(d: Date = new Date()): string {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Formats exact check-in time down to the second + date (e.g., "09:15:42 AM · 13 Nov 2026")
   */
  static formatCheckInTimestamp(d: Date = new Date()): string {
    const timePart = d.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
    const datePart = d.toLocaleDateString('en-US', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    return `${timePart} · ${datePart}`;
  }

  /**
   * Fast, lightweight live Attendance sync from Supabase (called while viewing Attendance or Dashboard)
   * with a short deduplication cooldown and course scoping for students so Egress remains minimal.
   */
  private static activeAttendanceSyncPromise: Promise<boolean> | null = null;
  private static lastAttendanceSyncAt = 0;
  static async syncAttendanceFromCloud(force: boolean = false): Promise<boolean> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return false;
    }
    const now = Date.now();
    if (!force && now - this.lastAttendanceSyncAt < 1_500) {
      return false;
    }
    if (this.activeAttendanceSyncPromise) {
      if (force) {
        try {
          await this.activeAttendanceSyncPromise;
        } catch {
          // ignore
        }
      } else {
        return this.activeAttendanceSyncPromise;
      }
    }
    this.lastAttendanceSyncAt = now;
    this.activeAttendanceSyncPromise = (async () => {
      try {
        const loggedUser = this.getCurrentUser();
        const deletedSet = new Set(this.getDeletedIds());
        const currentCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES).filter(
          (c) => !deletedSet.has(c.id)
        );
        const enrolledIdsForStudent =
          loggedUser && loggedUser.role === 'student'
            ? currentCourses
                .filter((c) => this.isStudentEnrolledInCourse(c, loggedUser))
                .map((c) => c.id)
            : undefined;
        const studentScopedCourseIds =
          enrolledIdsForStudent && enrolledIdsForStudent.length > 0
            ? enrolledIdsForStudent
            : undefined;

        const remoteAttendance = await SupabaseService.getRemoteAttendanceSessions(
          studentScopedCourseIds,
          undefined,
          force,
          loggedUser?.role === 'student' ? loggedUser.id : undefined
        );
        if (!remoteAttendance) return false;
        const cloudActive =
          remoteAttendance.length > 0 ||
          localStorage.getItem(STORAGE_KEYS.CLOUD_SYNCED) === 'true';
        return this.reconcileRemoteAttendanceSessions(
          remoteAttendance,
          studentScopedCourseIds,
          cloudActive
        );
      } catch {
        return false;
      } finally {
        this.activeAttendanceSyncPromise = null;
      }
    })();
    return this.activeAttendanceSyncPromise;
  }

  /**
   * Reconciles remote Private Notes with local Private Notes using status priority + repliedAtMs / updatedAtMs.
   * CRITICAL: A replied/approved/rejected note NEVER regresses back to 'pending' due to a read-receipt timestamp!
   */
  private static reconcileRemotePrivateNotes(
    remoteNotes: PrivateNote[],
    externalDeletedSet?: Set<string>
  ): boolean {
    const deletedSet = externalDeletedSet || new Set(this.getDeletedIds());
    const localNotes = this.getItem<PrivateNote[]>(STORAGE_KEYS.PRIVATE_NOTES, []).filter(
      (n) => !deletedSet.has(n.id) && !deletedSet.has(n.courseId)
    );
    const prevJson = JSON.stringify(localNotes);
    const noteMap = new Map<string, PrivateNote>();

    localNotes.forEach((ln) => {
      noteMap.set(ln.id, ln);
    });

    const loggedUserForNote = this.getCurrentUser();
    remoteNotes.forEach((rn) => {
      if (!rn || !rn.id || deletedSet.has(rn.id) || deletedSet.has(rn.courseId)) {
        return;
      }
      const existing = noteMap.get(rn.id);
      if (!existing) {
        noteMap.set(rn.id, rn);
        if (loggedUserForNote) {
          if (
            (loggedUserForNote.role === 'admin' || loggedUserForNote.role === 'co_admin') &&
            rn.status === 'pending' &&
            !rn.isReadByInstructor
          ) {
            dispatchDeviceNotification({
              id: `pnote-new-${rn.id}`,
              title: `📩 [${rn.courseCode}] ကျောင်းသား သီးသန့်စာအသစ်`,
              body: `${rn.studentName}: ${rn.subject} — "${rn.content}"`,
              courseId: rn.courseId,
              targetTab: 'private_notes',
              variant: 'private_note',
              createdAtLabel: rn.createdAt,
            });
          } else if (
            loggedUserForNote.role === 'student' &&
            rn.studentId === loggedUserForNote.id &&
            rn.status !== 'pending' &&
            !rn.isReadByStudent
          ) {
            dispatchDeviceNotification({
              id: `pnote-reply-${rn.id}-${rn.repliedAtMs || rn.status}`,
              title: `💬 [${rn.courseCode}] ဆရာမှ သီးသန့်စာ ပြန်ဖြေလိုက်ပါပြီ`,
              body: `${rn.repliedByName || 'Instructor'}: "${rn.replyContent || rn.subject}"`,
              courseId: rn.courseId,
              targetTab: 'private_notes',
              variant: 'private_note',
              createdAtLabel: rn.repliedAt || rn.createdAt,
            });
          }
        }
        return;
      }
      const existingReplied = existing.status !== 'pending' && Boolean(existing.replyContent);
      const remoteReplied = rn.status !== 'pending' && Boolean(rn.replyContent);

      let winner: PrivateNote;
      if (remoteReplied && !existingReplied) {
        winner = rn;
        if (
          loggedUserForNote &&
          loggedUserForNote.role === 'student' &&
          rn.studentId === loggedUserForNote.id
        ) {
          dispatchDeviceNotification({
            id: `pnote-reply-${rn.id}-${rn.repliedAtMs || rn.status}`,
            title: `💬 [${rn.courseCode}] ဆရာမှ သီးသန့်စာ ပြန်ဖြေလိုက်ပါပြီ`,
            body: `${rn.repliedByName || 'Instructor'}: "${rn.replyContent || rn.subject}"`,
            courseId: rn.courseId,
            targetTab: 'private_notes',
            variant: 'private_note',
            createdAtLabel: rn.repliedAt || rn.createdAt,
          });
        }
      } else if (existingReplied && !remoteReplied) {
        winner = existing;
      } else if (remoteReplied && existingReplied) {
        const localReplyTs = existing.repliedAtMs || existing.updatedAtMs || 0;
        const remoteReplyTs = rn.repliedAtMs || rn.updatedAtMs || 0;
        winner = remoteReplyTs >= localReplyTs ? rn : existing;
      } else {
        const localTs = existing.updatedAtMs || existing.createdAtMs || 0;
        const remoteTs = rn.updatedAtMs || rn.createdAtMs || 0;
        winner = remoteTs >= localTs ? rn : existing;
      }

      noteMap.set(rn.id, {
        ...existing,
        ...winner,
        isReadByInstructor: Boolean(
          winner.status !== 'pending' || existing.isReadByInstructor || rn.isReadByInstructor
        ),
        isReadByStudent:
          winner.status !== 'pending' && existing.status === 'pending'
            ? Boolean(rn.isReadByStudent)
            : Boolean(existing.isReadByStudent || rn.isReadByStudent),
      });
    });

    const nowMs = Date.now();
    const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
    const expiredIds: string[] = [];
    const merged = Array.from(noteMap.values())
      .filter((n) => {
        if (!n || !n.id) return false;
        const isRepliedStatus =
          n.status === 'replied' || n.status === 'approved' || n.status === 'rejected';
        if (isRepliedStatus) {
          const refMs = Number(n.repliedAtMs) || Number(n.updatedAtMs) || Number(n.createdAtMs) || 0;
          if (refMs > 0 && nowMs - refMs >= SEVEN_DAYS_MS) {
            expiredIds.push(n.id);
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

    if (expiredIds.length > 0) {
      this.recordDeletedIds(expiredIds);
    }
    void SupabaseService.purgeExpiredRepliedPrivateNotes(expiredIds);

    if (JSON.stringify(merged) !== prevJson) {
      this.setItem(STORAGE_KEYS.PRIVATE_NOTES, merged);
      this.syncApprovedLeavesIntoLocalAttendance();
      return true;
    }
    return false;
  }

  private static activePrivateNoteSyncPromise: Promise<boolean> | null = null;
  private static lastPrivateNoteSyncAt = 0;
  static async syncPrivateNotesFromCloud(force: boolean = false): Promise<boolean> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return false;
    }
    const now = Date.now();
    if (!force && now - this.lastPrivateNoteSyncAt < 15_000) {
      return false;
    }
    if (this.activePrivateNoteSyncPromise) {
      if (force) {
        try {
          await this.activePrivateNoteSyncPromise;
        } catch {
          // ignore
        }
      } else {
        return this.activePrivateNoteSyncPromise;
      }
    }
    this.lastPrivateNoteSyncAt = now;
    this.activePrivateNoteSyncPromise = (async () => {
      try {
        const loggedUser = this.getCurrentUser();
        if (!loggedUser) return false;
        const deletedSet = new Set(this.getDeletedIds());
        const currentCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES).filter(
          (c) => !deletedSet.has(c.id)
        );
        const enrolledIdsForStudent =
          loggedUser.role === 'student'
            ? currentCourses
                .filter((c) => this.isStudentEnrolledInCourse(c, loggedUser))
                .map((c) => c.id)
            : undefined;
        const studentScopedCourseIds =
          enrolledIdsForStudent && enrolledIdsForStudent.length > 0
            ? enrolledIdsForStudent
            : undefined;

        const remoteNotes = await SupabaseService.getRemotePrivateNotes({
          studentId: loggedUser.role === 'student' ? loggedUser.id : undefined,
          courseIds: studentScopedCourseIds,
          forceRefresh: force,
        });
        if (!remoteNotes) return false;
        return this.reconcileRemotePrivateNotes(remoteNotes, deletedSet);
      } catch {
        return false;
      } finally {
        this.activePrivateNoteSyncPromise = null;
      }
    })();
    return this.activePrivateNoteSyncPromise;
  }

  private static activePrivateNoteTypingMap = new Map<
    string,
    { actorId: string; actorName: string; actorRole: UserRole; expiresAtMs: number }
  >();
  private static lastPrivateNoteTypingSentAt = new Map<string, number>();

  /**
   * Broadcasts to other Admins / Co-Admins that this instructor is currently typing a reply
   * to a specific Private Note so two instructors do not reply at the same time.
   * Throttled to once every 3.5 seconds per note to keep Supabase Realtime usage minimal.
   */
  static broadcastPrivateNoteTyping(note: PrivateNote, actor: User): void {
    if (actor.role !== 'admin' && actor.role !== 'co_admin') return;
    const now = Date.now();
    const lastSent = this.lastPrivateNoteTypingSentAt.get(note.id) || 0;
    if (now - lastSent < 3_500) return;
    this.lastPrivateNoteTypingSentAt.set(note.id, now);
    try {
      SupabaseService.notifyRealtimePeers('private_note', {
        privateNotePatches: [
          {
            type: 'note_typing',
            noteId: note.id,
            courseId: note.courseId,
            studentId: note.studentId,
            typingActorId: actor.id,
            typingActorName: actor.name,
            typingActorRole: actor.role,
            typingAtMs: now,
          },
        ],
      });
    } catch {
      // ignore
    }
  }

  static getActiveReplyTypingForNote(
    noteId: string,
    currentUserId?: string
  ): { actorId: string; actorName: string; actorRole: UserRole } | null {
    const entry = this.activePrivateNoteTypingMap.get(noteId);
    if (!entry) return null;
    if (Date.now() > entry.expiresAtMs) {
      this.activePrivateNoteTypingMap.delete(noteId);
      return null;
    }
    if (currentUserId && entry.actorId === currentUserId) {
      return null;
    }
    return entry;
  }

  /**
   * Applies incoming Realtime WebSocket private note patches directly into localStorage in 0ms
   * without waiting for a Supabase HTTP SELECT round-trip.
   * Strictly enforces student privacy (students only store notes where studentId === loggedUser.id).
   */
  static applyRealtimePrivateNotePatches(patches?: RealtimePrivateNotePatch[]): boolean {
    if (!patches || !Array.isArray(patches) || patches.length === 0) return false;
    const loggedUser = this.getCurrentUser();
    if (!loggedUser) return false;

    const deletedSet = new Set(this.getDeletedIds());
    let localNotes = this.getItem<PrivateNote[]>(STORAGE_KEYS.PRIVATE_NOTES, []).filter(
      (n) => !deletedSet.has(n.id) && !deletedSet.has(n.courseId)
    );
    const prevJson = JSON.stringify(localNotes);
    let typingChanged = false;
    const newlyRepliedNotes: PrivateNote[] = [];

    for (const patch of patches) {
      if (!patch || !patch.noteId) continue;

      // Enforce 1-on-1 Student Privacy: students ignore patches for other students
      if (loggedUser.role === 'student' && patch.studentId && patch.studentId !== loggedUser.id) {
        continue;
      }

      if (patch.type === 'note_typing') {
        if (
          (loggedUser.role === 'admin' || loggedUser.role === 'co_admin') &&
          patch.typingActorId &&
          patch.typingActorId !== loggedUser.id &&
          patch.typingActorName
        ) {
          this.activePrivateNoteTypingMap.set(patch.noteId, {
            actorId: patch.typingActorId,
            actorName: patch.typingActorName,
            actorRole: patch.typingActorRole || 'admin',
            expiresAtMs: Date.now() + 8_000,
          });
          typingChanged = true;
        }
        continue;
      }

      if (patch.type === 'note_delete') {
        this.activePrivateNoteTypingMap.delete(patch.noteId);
        localNotes = localNotes.filter((n) => n.id !== patch.noteId);
        continue;
      }

      if (patch.type === 'note_upsert' && patch.note) {
        const rn = patch.note;
        if (loggedUser.role === 'student' && rn.studentId !== loggedUser.id) {
          continue;
        }
        if (deletedSet.has(rn.id) || deletedSet.has(rn.courseId)) {
          continue;
        }
        if (rn.status !== 'pending') {
          this.activePrivateNoteTypingMap.delete(rn.id);
        }

        const existingIdx = localNotes.findIndex((n) => n.id === rn.id);
        if (existingIdx === -1) {
          localNotes = [rn, ...localNotes];
          if (
            (loggedUser.role === 'admin' || loggedUser.role === 'co_admin') &&
            rn.status === 'pending'
          ) {
            dispatchDeviceNotification({
              id: `pnote-new-${rn.id}`,
              title: `📩 [${rn.courseCode}] ကျောင်းသား သီးသန့်စာအသစ်`,
              body: `${rn.studentName}: ${rn.subject} — "${rn.content}"`,
              courseId: rn.courseId,
              targetTab: 'private_notes',
              variant: 'private_note',
              createdAtLabel: rn.createdAt,
            });
          } else if (rn.status !== 'pending' && loggedUser.role === 'student') {
            newlyRepliedNotes.push(rn);
            dispatchDeviceNotification({
              id: `pnote-reply-${rn.id}-${rn.repliedAtMs || rn.status}`,
              title: `💬 [${rn.courseCode}] ဆရာမှ သီးသန့်စာ ပြန်ဖြေလိုက်ပါပြီ`,
              body: `${rn.repliedByName || 'Instructor'}: "${rn.replyContent || rn.subject}"`,
              courseId: rn.courseId,
              targetTab: 'private_notes',
              variant: 'private_note',
              createdAtLabel: rn.repliedAt || rn.createdAt,
            });
          }
        } else {
          const existing = localNotes[existingIdx];
          const wasPending = existing.status === 'pending';
          const existingReplied = existing.status !== 'pending' && Boolean(existing.replyContent);
          const remoteReplied = rn.status !== 'pending' && Boolean(rn.replyContent);

          let winner: PrivateNote;
          if (remoteReplied && !existingReplied) {
            winner = rn;
          } else if (existingReplied && !remoteReplied) {
            winner = existing;
          } else if (remoteReplied && existingReplied) {
            const localReplyTs = existing.repliedAtMs || existing.updatedAtMs || 0;
            const remoteReplyTs = rn.repliedAtMs || rn.updatedAtMs || 0;
            winner = remoteReplyTs >= localReplyTs ? rn : existing;
          } else {
            const localTs = existing.updatedAtMs || existing.createdAtMs || 0;
            const remoteTs = rn.updatedAtMs || rn.createdAtMs || 0;
            winner = remoteTs >= localTs ? rn : existing;
          }

          const mergedNote: PrivateNote = {
            ...existing,
            ...winner,
            isReadByInstructor: Boolean(
              winner.status !== 'pending' || existing.isReadByInstructor || rn.isReadByInstructor
            ),
            isReadByStudent:
              winner.status !== 'pending' && existing.status === 'pending'
                ? Boolean(rn.isReadByStudent)
                : Boolean(existing.isReadByStudent || rn.isReadByStudent),
          };
          localNotes[existingIdx] = mergedNote;

          if (wasPending && mergedNote.status !== 'pending') {
            newlyRepliedNotes.push(mergedNote);
            if (loggedUser.role === 'student' && mergedNote.studentId === loggedUser.id) {
              dispatchDeviceNotification({
                id: `pnote-reply-${mergedNote.id}-${mergedNote.repliedAtMs || mergedNote.status}`,
                title: `💬 [${mergedNote.courseCode}] ဆရာမှ သီးသန့်စာ ပြန်ဖြေလိုက်ပါပြီ`,
                body: `${mergedNote.repliedByName || 'Instructor'}: "${mergedNote.replyContent || mergedNote.subject}"`,
                courseId: mergedNote.courseId,
                targetTab: 'private_notes',
                variant: 'private_note',
                createdAtLabel: mergedNote.repliedAt || mergedNote.createdAt,
              });
            }
          }
        }
      }
    }

    localNotes.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
    const notesChanged = JSON.stringify(localNotes) !== prevJson;
    if (notesChanged) {
      this.setItem(STORAGE_KEYS.PRIVATE_NOTES, localNotes);
      this.syncApprovedLeavesIntoLocalAttendance();
    }

    if ((notesChanged || typingChanged) && typeof window !== 'undefined') {
      try {
        window.dispatchEvent(
          new CustomEvent('private-note-realtime-update', {
            detail: { newlyRepliedNotes, typingChanged },
          })
        );
      } catch {
        // ignore
      }
    }

    return notesChanged || typingChanged;
  }

  /**
   * Safely parses the scheduled release timestamp (in ms) from a scheduled post.
   */
  static parseScheduledTimestampMs(post: CoursePost): number | null {
    if (!post) return null;
    if (post.scheduledFor) {
      const t = new Date(post.scheduledFor).getTime();
      if (!isNaN(t) && t > 0) return t;
    }
    if (post.scheduledForDisplay) {
      const t = Date.parse(post.scheduledForDisplay);
      if (!isNaN(t) && t > 0) return t;
    }
    if (post.createdAt && /^Scheduled for/i.test(post.createdAt)) {
      const cleaned = post.createdAt.replace(/^Scheduled for\s*/i, '').trim();
      const t = Date.parse(cleaned);
      if (!isNaN(t) && t > 0) return t;
    }
    return null;
  }

  /**
   * Checks all scheduled posts across all classrooms and automatically transitions any due post
   * (scheduledTime <= Date.now()) to 'published' at the top of the classroom stream, persists it
   * to LocalStorage and Supabase, and notifies enrolled students.
   */
  static checkAndPublishDueScheduledPosts(): boolean {
    const allPosts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    if (!allPosts || allPosts.length === 0) return false;
    const now = Date.now();
    let hasAutoPublished = false;
    const autoPublishedList: CoursePost[] = [];

    const processedPosts = allPosts.map((post) => {
      if (!post || post.status !== 'scheduled') return post;
      const scheduledTime = this.parseScheduledTimestampMs(post);
      if (scheduledTime === null || scheduledTime <= now) {
        hasAutoPublished = true;
        const publishMs = Math.max(now, scheduledTime || 0);
        const released: CoursePost = {
          ...post,
          status: 'published' as const,
          createdAt: this.formatPostTimestamp(publishMs),
          createdAtMs: publishMs,
          scheduledFor: undefined,
          scheduledForDisplay: undefined,
        };
        autoPublishedList.push(released);
        return released;
      }
      return post;
    });

    if (!hasAutoPublished) return false;

    const sortedPosts = [...processedPosts].sort(
      (a, b) => this.getPostSortTimestamp(b) - this.getPostSortTimestamp(a)
    );
    this.setItem(STORAGE_KEYS.POSTS, sortedPosts);

    const currentLogged = this.getCurrentUser();
    const isInstructor = Boolean(
      currentLogged && (currentLogged.role === 'admin' || currentLogged.role === 'co_admin')
    );
    if (isInstructor) {
      const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
      autoPublishedList.forEach((ap) => {
        this.unmarkDeletedId(ap.id);
        this.markLocalWrite(ap.id);
        const targetCourse = allCourses.find((c) => c.id === ap.courseId);
        try {
          SupabaseService.upsertPost(ap, targetCourse)
            .then((ok) => {
              if (ok) {
                this.markPostCloudConfirmed(ap.id);
              } else {
                this.notifyCloudSyncError('Scheduled Post အလိုအလျောက်တင်ခြင်း');
              }
            })
            .catch((err) => {
              this.notifyCloudSyncError('Scheduled Post အလိုအလျောက်တင်ခြင်း', err);
            });
        } catch (err) {
          this.notifyCloudSyncError('Scheduled Post အလိုအလျောက်တင်ခြင်း', err);
        }
        if (targetCourse && (ap.authorRole === 'admin' || ap.authorRole === 'co_admin')) {
          this.notifyEnrolledStudentsOfCoursePost(
            targetCourse,
            ap,
            ap.authorName,
            ap.authorRole
          );
        }
      });
    }

    return true;
  }

  // Posts / Stream Feed
  static getPostsForCourse(courseId: string, currentUser: User): CoursePost[] {
    const authResult = this.getCourseById(courseId, currentUser);
    if (!authResult.course) {
      return [];
    }

    // Always auto-publish any scheduled posts whose scheduled date/time has arrived & silently purge comments >= 2 days old
    this.checkAndPublishDueScheduledPosts();
    this.purgeExpiredComments();

    const allPosts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    const now = Date.now();

    // Filter by course
    const coursePosts = allPosts.filter((post) => post && post.courseId === courseId);

    // If current user is a student, only show published posts (or posts whose scheduled time is reached)
    const visiblePosts =
      currentUser.role === 'admin' || currentUser.role === 'co_admin'
        ? coursePosts
        : coursePosts.filter((post) => {
            if (!post.status || post.status === 'published') return true;
            const schedMs = this.parseScheduledTimestampMs(post);
            return schedMs === null || schedMs <= now;
          });

    // Strictly sort newest posts first (highest timestamp at index 0) so every new post appears at the very top of the classroom stream!
    return [...visiblePosts].sort(
      (a, b) => this.getPostSortTimestamp(b) - this.getPostSortTimestamp(a)
    );
  }

  static addPost(
    postData: Omit<CoursePost, 'id' | 'createdAt' | 'likes' | 'comments'> & {
      status?: 'published' | 'scheduled';
      scheduledFor?: string;
      scheduledForDisplay?: string;
    },
    currentUser: User
  ): { post: CoursePost | null; notifiedCount?: number; error?: string } {
    const isInstructor = currentUser.role === 'admin' || currentUser.role === 'co_admin';
    if (!isInstructor) {
      return {
        post: null,
        error: 'ခွင့်ပြုချက် မရှိပါ: သင်ခန်းစာနှင့် Post များကို Admin နှင့် Co-admin များသာ တင်ခွင့်ရှိပါသည်။ ကျောင်းသားများသည် Comment နှင့် Like သာ ပြုလုပ်နိုင်ပါသည်။',
      };
    }

    const rateCheck = this.checkRateLimit('post_create', currentUser.id, 10, 60);
    if (!rateCheck.allowed) {
      return { post: null, error: `Rate limit reached. Please wait ${rateCheck.retryAfterSeconds}s.` };
    }

    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    const isScheduled = isInstructor && postData.status === 'scheduled';
    const isPinned = isInstructor && Boolean(postData.isPinned);

    const nowMs = Date.now();
    const safeAttachments = (postData.attachments || []).map((att) => ({
      ...att,
      url: /^(javascript|vbscript|data:text\/html)/i.test((att.url || '').trim())
        ? '#'
        : att.url,
    }));
    const existingPostIds = new Set(posts.map((p) => p.id));
    const uniquePostId = existingPostIds.has(`post-${nowMs}`)
      ? `post-${nowMs}-${Math.random().toString(36).slice(2, 6)}`
      : `post-${nowMs}`;

    const newPost: CoursePost = {
      ...postData,
      attachments: safeAttachments,
      authorAvatar: currentUser.role !== 'admin' ? '' : currentUser.avatar || postData.authorAvatar,
      isPinned,
      status: isScheduled ? 'scheduled' : 'published',
      id: uniquePostId,
      createdAt: isScheduled
        ? `Scheduled for ${postData.scheduledForDisplay || 'upcoming'}`
        : this.formatPostTimestamp(nowMs),
      createdAtMs: nowMs,
      likes: [],
      comments: [],
    };

    this.unmarkDeletedId(newPost.id);
    this.markLocalWrite(newPost.id);
    const sortedPosts = [newPost, ...posts.filter((p) => p.id !== newPost.id)].sort(
      (a, b) => this.getPostSortTimestamp(b) - this.getPostSortTimestamp(a)
    );
    this.setItem(STORAGE_KEYS.POSTS, sortedPosts);

    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const course = allCourses.find((c) => c.id === postData.courseId);

    try {
      SupabaseService.upsertPost(newPost, course)
        .then((ok) => {
          if (ok) {
            this.clearLocalWrite(newPost.id);
            this.markPostCloudConfirmed(newPost.id);
          } else {
            this.notifyCloudSyncError('Post အသစ်တင်ခြင်း');
          }
        })
        .catch((err) => {
          this.notifyCloudSyncError('Post အသစ်တင်ခြင်း', err);
        });
    } catch (err) {
      this.notifyCloudSyncError('Post အသစ်တင်ခြင်း', err);
    }

    // Send notifications to all enrolled students in this classroom if published immediately
    let notifiedCount = 0;
    if (!isScheduled && course) {
      notifiedCount = this.notifyEnrolledStudentsOfCoursePost(
        course,
        newPost,
        currentUser.name,
        currentUser.role
      );
    }

    this.recordAuditLog({
      actor: currentUser,
      category: 'post',
      actionCode: isScheduled ? 'POST_SCHEDULED' : 'POST_CREATED',
      actionLabel: isScheduled
        ? 'Post အချိန်ဇယားဖြင့် တင်ခြင်း (Scheduled Post Created)'
        : 'Post အသစ် တင်ခြင်း (New Post Published)',
      severity: 'info',
      targetType: 'post',
      targetId: newPost.id,
      targetName: newPost.title,
      courseId: course?.id || postData.courseId,
      courseCode: course?.code,
      courseTitle: course?.title,
      summary: `"${course ? `${course.code} — ${course.title}` : postData.courseId}" အတန်းတွင် "${newPost.title}" (${newPost.postType}) ပို့စ်အသစ် ${
        isScheduled ? `အချိန်ဇယား (${postData.scheduledForDisplay || ''}) ဖြင့်` : 'ထိပ်ဆုံးမှ'
      } တင်ခဲ့ပါသည်။`,
      details: `Type: ${newPost.postType.toUpperCase()} | Status: ${newPost.status?.toUpperCase()} | Attachments: ${
        newPost.attachments?.length || 0
      } | Notified Students: ${notifiedCount}`,
    });

    return { post: newPost, notifiedCount };
  }

  /**
   * Directly batch-insert Library Update announcement posts into Supabase `public.posts`
   * using ONLY existing schema columns (with compact `||LIB_UPDATE:<itemId>:<ebook|note>||`
   * embedded inside `content`). Targets exact `courses.id` (single course or every active course
   * for All Courses), never swallows Supabase errors, and immediately refreshes local Stream cache.
   */
  static async publishLibraryStreamAnnouncements(params: {
    item: LibraryItem;
    targetCourses: Course[];
    currentUser: User;
  }): Promise<{
    ok: boolean;
    insertedCount: number;
    targetCourseNames: string[];
    errorMessage?: string;
  }> {
    const { item, currentUser } = params;
    const isInstructor = currentUser.role === 'admin' || currentUser.role === 'co_admin';
    if (!isInstructor) {
      return {
        ok: false,
        insertedCount: 0,
        targetCourseNames: [],
        errorMessage: 'ခွင့်ပြုချက် မရှိပါ — Admin နှင့် Co-Admin များသာ Stream အသိပေး Post တင်နိုင်ပါသည်။',
      };
    }

    // Build deduplicated target course list with real Supabase courses.id values
    const localCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const localCourseById = new Map<string, Course>(localCourses.map((c) => [c.id, c]));

    let resolvedTargets: Array<{ id: string; code: string; title: string }> = params.targetCourses
      .filter((c) => c && c.id && c.id !== 'GLOBAL_LIBRARY')
      .map((c) => ({ id: c.id, code: c.code || c.id, title: c.title || c.code || c.id }));

    // Fallback to live Supabase `public.courses` lookup if local target list is empty
    if (resolvedTargets.length === 0) {
      const liveRefs = await SupabaseService.fetchLiveActiveCourseRefs();
      const blockedSet = new Set(item.accessRules?.blockedCourseIds || []);
      const allowedIds = (item.accessRules?.allowedCourseIds || []).filter(Boolean);
      if (allowedIds.length > 0) {
        resolvedTargets = liveRefs.filter(
          (c) => allowedIds.includes(c.id) && !blockedSet.has(c.id)
        );
      } else if (item.courseId && item.courseId !== 'GLOBAL_LIBRARY') {
        const match = liveRefs.find((c) => c.id === item.courseId && !blockedSet.has(c.id));
        resolvedTargets = match ? [match] : [];
      } else {
        resolvedTargets = liveRefs.filter((c) => !blockedSet.has(c.id));
      }
    }

    // Deduplicate by course.id
    const uniqueTargets = Array.from(
      new Map(resolvedTargets.map((c) => [c.id, c])).values()
    );

    if (uniqueTargets.length === 0) {
      const errMsg =
        'Stream Post တင်ရန် သက်ဆိုင်ရာ အတန်း (Active Course) မတွေ့ရှိပါ။ ကျေးဇူးပြု၍ အတန်းတစ်ခုခု ဖွင့်ထားခြင်း သို့မဟုတ် Allowed Classes ရွေးချယ်ထားခြင်း ရှိ/မရှိ စစ်ဆေးပါ။';
      console.error('[publishLibraryStreamAnnouncements]', errMsg, { itemId: item.id });
      return {
        ok: false,
        insertedCount: 0,
        targetCourseNames: [],
        errorMessage: errMsg,
      };
    }

    const cleanTitle = String(item.title || '')
      .trim()
      .replace(/\.(pdf|epub|docx?|txt)$/i, '')
      .replace(/_+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();

    const isNote = item.itemType === 'long_note';
    const shortType = isNote ? 'note' : 'ebook';
    const typeLabel = isNote ? 'စာရှည်မှတ်စု အသစ်' : 'eBook အသစ်';
    const icon = isNote ? '📝' : '📚';
    const summaryBody =
      (item.description || '').trim() ||
      (isNote
        ? 'စာကြည့်တိုက်တွင် သင်တန်း စာရှည်မှတ်စုအသစ် တင်သွင်းထားပါသည်။ အောက်ပါခလုတ်ကိုနှိပ်၍ စာကြည့်တိုက်တွင် တိုက်ရိုက်ဖတ်ရှုနိုင်ပါသည်။'
        : 'စာကြည့်တိုက်တွင် သင်တန်း eBook စာအုပ်အသစ် တင်သွင်းထားပါသည်။ အောက်ပါခလုတ်ကိုနှိပ်၍ စာကြည့်တိုက်တွင် တိုက်ရိုက်ဖတ်ရှုနိုင်ပါသည်။');

    const contentWithMarker = `${summaryBody}\n\n||LIB_UPDATE:${item.id}:${shortType}||`;
    const baseMs = Date.now();

    const newPosts: CoursePost[] = uniqueTargets.map((target, idx) => {
      const postMs = baseMs + idx;
      const randSuffix = Math.random().toString(36).slice(2, 6);
      return {
        id: `post-lib-${postMs}-${idx}-${randSuffix}`,
        courseId: target.id,
        authorId: currentUser.id,
        authorName: currentUser.name,
        authorRole: currentUser.role,
        authorAvatar: currentUser.role !== 'admin' ? '' : currentUser.avatar || '',
        title: `${icon} [${typeLabel}] ${cleanTitle}`,
        content: contentWithMarker,
        postType: 'announcement',
        status: 'published',
        isPinned: false,
        attachments: [],
        createdAt: this.formatPostTimestamp(postMs),
        createdAtMs: postMs,
        likes: [],
        comments: [],
      };
    });

    const insertRes = await SupabaseService.insertPostsBatch(newPosts, localCourseById);
    if (!insertRes.ok) {
      return {
        ok: false,
        insertedCount: 0,
        targetCourseNames: [],
        errorMessage: insertRes.errorMessage || 'Supabase public.posts ထဲသို့ ထည့်သွင်းရာတွင် အမှားဖြစ်ပေါ်နေပါသည်။',
      };
    }

    // Confirmed inserted into Supabase `public.posts` -> update local Stream cache immediately
    const existingPosts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    const insertedIdSet = new Set(newPosts.map((p) => p.id));
    newPosts.forEach((p) => {
      this.unmarkDeletedId(p.id);
      this.clearLocalWrite(p.id);
      this.markPostCloudConfirmed(p.id);
    });

    const mergedSorted = [
      ...newPosts,
      ...existingPosts.filter((p) => !insertedIdSet.has(p.id)),
    ].sort((a, b) => this.getPostSortTimestamp(b) - this.getPostSortTimestamp(a));
    this.setItem(STORAGE_KEYS.POSTS, mergedSorted);

    // Notify enrolled students & log audit entry per course
    newPosts.forEach((post) => {
      const courseObj = localCourseById.get(post.courseId);
      if (courseObj) {
        this.notifyEnrolledStudentsOfCoursePost(
          courseObj,
          post,
          currentUser.name,
          currentUser.role
        );
      }
    });

    this.recordAuditLog({
      actor: currentUser,
      category: 'post',
      actionCode: 'POST_CREATED',
      actionLabel: 'Library Update အသိပေး Post တင်ခြင်း',
      severity: 'info',
      targetType: 'post',
      targetId: newPosts[0]?.id || item.id,
      targetName: cleanTitle,
      courseId: uniqueTargets[0]?.id,
      summary: `စာကြည့်တိုက် "${cleanTitle}" (${typeLabel}) အတွက် အတန်း (${uniqueTargets.length}) ခု၏ Stream တွင် အသိပေး Post တင်ပြီးပါပြီ။`,
      details: `Courses: ${uniqueTargets.map((c) => c.code).join(', ')}`,
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('classroom-realtime-sync', {
          detail: { table: 'posts', source: 'library-announcement', count: newPosts.length },
        })
      );
    }

    return {
      ok: true,
      insertedCount: newPosts.length,
      targetCourseNames: uniqueTargets.map((c) => c.code || c.title),
    };
  }

  static updatePost(
    postId: string,
    updates: Partial<CoursePost>,
    currentUser: User
  ): { post: CoursePost | null; error?: string } {
    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    const target = posts.find((p) => p.id === postId);
    if (!target) {
      return { post: null, error: 'Post not found.' };
    }

    const isInstructor = currentUser.role === 'admin' || currentUser.role === 'co_admin';
    if (!isInstructor) {
      return { post: null, error: 'Unauthorized: Admin နှင့် Co-admin များသာ Post များကို ပြင်ဆင်ခွင့်ရှိပါသည်။' };
    }

    let updatedPost: CoursePost | null = null;
    const nowMs = Date.now();

    const newPosts = posts.map((p) => {
      if (p.id === postId) {
        const transitioningToPublished =
          p.status === 'scheduled' && updates.status === 'published';
        const sanitizedUpdateAttachments = Array.isArray(updates.attachments)
          ? updates.attachments.map((att) => ({
              ...att,
              url: /^(javascript|vbscript|data:text\/html)/i.test((att.url || '').trim())
                ? '#'
                : att.url,
            }))
          : undefined;
        updatedPost = {
          ...p,
          ...updates,
          ...(sanitizedUpdateAttachments ? { attachments: sanitizedUpdateAttachments } : {}),
          ...(transitioningToPublished
            ? {
                createdAt: this.formatPostTimestamp(nowMs),
                createdAtMs: nowMs,
                scheduledFor: undefined,
                scheduledForDisplay: undefined,
              }
            : {}),
        };
        return updatedPost;
      }
      return p;
    });

    if (!updatedPost) {
      return { post: null, error: 'Post not found.' };
    }

    const finalPost = updatedPost as CoursePost;
    this.unmarkDeletedId(finalPost.id);
    this.markLocalWrite(finalPost.id);
    const sortedPosts = [...newPosts].sort(
      (a, b) => this.getPostSortTimestamp(b) - this.getPostSortTimestamp(a)
    );
    this.setItem(STORAGE_KEYS.POSTS, sortedPosts);

    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const course = allCourses.find((c) => c.id === finalPost.courseId);
    try {
      SupabaseService.upsertPost(finalPost, course)
        .then((ok) => {
          if (ok) {
            this.clearLocalWrite(finalPost.id);
            this.markPostCloudConfirmed(finalPost.id);
          } else {
            this.notifyCloudSyncError('Post ပြင်ဆင်ခြင်း');
          }
        })
        .catch((err) => {
          this.notifyCloudSyncError('Post ပြင်ဆင်ခြင်း', err);
        });
    } catch (err) {
      this.notifyCloudSyncError('Post ပြင်ဆင်ခြင်း', err);
    }

    this.recordAuditLog({
      actor: currentUser,
      category: 'post',
      actionCode: 'POST_UPDATED',
      actionLabel: 'Post ပြင်ဆင်ခြင်း (Post Edited)',
      severity: 'info',
      targetType: 'post',
      targetId: finalPost.id,
      targetName: finalPost.title,
      courseId: course?.id || finalPost.courseId,
      courseCode: course?.code,
      courseTitle: course?.title,
      summary: `"${course ? `${course.code} — ${course.title}` : finalPost.courseId}" အတန်းရှိ "${finalPost.title}" ပို့စ်ကို ပြင်ဆင်ခဲ့ပါသည်။`,
    });

    return { post: updatedPost };
  }

  static togglePinPost(
    postId: string,
    currentUser: User
  ): { success: boolean; isPinned?: boolean; error?: string; pinnedCount?: number } {
    if (currentUser.role !== 'admin' && currentUser.role !== 'co_admin') {
      return { success: false, error: 'Unauthorized: Only instructors/admins/co-admins can pin or unpin posts.' };
    }

    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    const target = posts.find((p) => p.id === postId);
    if (!target) {
      return { success: false, error: 'Post not found.' };
    }

    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const course = allCourses.find((c) => c.id === target.courseId);

    // Count existing pinned posts for this course (excluding the target post itself)
    const otherPinned = posts.filter((p) => p.courseId === target.courseId && p.isPinned && p.id !== postId);

    if (target.isPinned) {
      // Unpin post
      let updatedTarget: CoursePost | null = null;
      const updated = posts.map((p) => {
        if (p.id === postId) {
          updatedTarget = {
            ...p,
            isPinned: false,
            pinnedAt: undefined,
            pinOrder: undefined,
          };
          return updatedTarget;
        }
        return p;
      });
      this.markLocalWrite(postId);
      this.setItem(STORAGE_KEYS.POSTS, updated);
      if (updatedTarget) {
        const finalTarget = updatedTarget as CoursePost;
        try {
          SupabaseService.upsertPost(finalTarget, course)
            .then((ok) => {
              if (ok) {
                this.clearLocalWrite(finalTarget.id);
                this.markPostCloudConfirmed(finalTarget.id);
              } else {
                this.notifyCloudSyncError('Post Unpin လုပ်ခြင်း');
              }
            })
            .catch((err) => {
              this.notifyCloudSyncError('Post Unpin လုပ်ခြင်း', err);
            });
        } catch (err) {
          this.notifyCloudSyncError('Post Unpin လုပ်ခြင်း', err);
        }
      }
      this.recordAuditLog({
        actor: currentUser,
        category: 'post',
        actionCode: 'POST_UNPINNED',
        actionLabel: 'Post Pin ဖြုတ်ခြင်း (Post Unpinned)',
        severity: 'info',
        targetType: 'post',
        targetId: target.id,
        targetName: target.title,
        courseId: course?.id || target.courseId,
        courseCode: course?.code,
        courseTitle: course?.title,
        summary: `"${target.title}" ပို့စ်ကို Pin ဖြုတ်ခဲ့ပါသည်။`,
      });
      return { success: true, isPinned: false, pinnedCount: otherPinned.length };
    } else {
      // Pin post - check max 3 pinned limit
      if (otherPinned.length >= 3) {
        return {
          success: false,
          error: 'ဤအတန်းတွင် Pin post အများဆုံး ၃ ခုသာ တစ်ပြိုင်တည်း ထားရှိနိုင်ပါသည်။ အခြား Pin post တစ်ခုကို Unpin ပြုလုပ်ပြီးမှ ထပ်မံ Pin လုပ်ပါ။ (Maximum 3 pinned posts reached)',
          pinnedCount: otherPinned.length,
        };
      }

      const newOrder = otherPinned.length + 1;
      let updatedTarget: CoursePost | null = null;
      const updated = posts.map((p) => {
        if (p.id === postId) {
          updatedTarget = {
            ...p,
            isPinned: true,
            pinnedAt: new Date().toISOString(),
            pinOrder: newOrder,
          };
          return updatedTarget;
        }
        return p;
      });
      this.markLocalWrite(postId);
      this.setItem(STORAGE_KEYS.POSTS, updated);
      if (updatedTarget) {
        const finalTarget = updatedTarget as CoursePost;
        try {
          SupabaseService.upsertPost(finalTarget, course)
            .then((ok) => {
              if (ok) {
                this.clearLocalWrite(finalTarget.id);
                this.markPostCloudConfirmed(finalTarget.id);
              } else {
                this.notifyCloudSyncError('Post Pin ထောက်ခြင်း');
              }
            })
            .catch((err) => {
              this.notifyCloudSyncError('Post Pin ထောက်ခြင်း', err);
            });
        } catch (err) {
          this.notifyCloudSyncError('Post Pin ထောက်ခြင်း', err);
        }
      }
      this.recordAuditLog({
        actor: currentUser,
        category: 'post',
        actionCode: 'POST_PINNED',
        actionLabel: 'Post Pin ထောက်ခြင်း (Post Pinned)',
        severity: 'info',
        targetType: 'post',
        targetId: target.id,
        targetName: target.title,
        courseId: course?.id || target.courseId,
        courseCode: course?.code,
        courseTitle: course?.title,
        summary: `"${target.title}" ပို့စ်ကို အတန်းထိပ်တွင် Pin (#${newOrder}) ထောက်ခဲ့ပါသည်။`,
      });
      return { success: true, isPinned: true, pinnedCount: newOrder };
    }
  }

  static publishScheduledPostNow(
    postId: string,
    currentUser: User
  ): { success: boolean; notifiedCount?: number; error?: string } {
    if (currentUser.role !== 'admin' && currentUser.role !== 'co_admin') {
      return { success: false, error: 'Unauthorized: Only instructors/admins/co-admins can publish scheduled posts.' };
    }

    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    const target = posts.find((p) => p.id === postId);
    if (!target) {
      return { success: false, error: 'Post not found.' };
    }

    let publishedPost: CoursePost | null = null;
    const nowMs = Date.now();
    const updated = posts.map((p) => {
      if (p.id === postId) {
        publishedPost = {
          ...p,
          status: 'published' as const,
          createdAt: this.formatPostTimestamp(nowMs),
          createdAtMs: nowMs,
          scheduledFor: undefined,
          scheduledForDisplay: undefined,
        };
        return publishedPost;
      }
      return p;
    });

    const sortedUpdated = [...updated].sort(
      (a, b) => this.getPostSortTimestamp(b) - this.getPostSortTimestamp(a)
    );
    this.setItem(STORAGE_KEYS.POSTS, sortedUpdated);

    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const course = allCourses.find((c) => c.id === target.courseId);

    if (publishedPost) {
      const finalPublished = publishedPost as CoursePost;
      this.unmarkDeletedId(finalPublished.id);
      this.markLocalWrite(finalPublished.id);
      try {
        SupabaseService.upsertPost(finalPublished, course)
          .then((ok) => {
            if (ok) {
              this.markPostCloudConfirmed(finalPublished.id);
            } else {
              this.notifyCloudSyncError('Scheduled Post တင်ခြင်း');
            }
          })
          .catch((err) => {
            this.notifyCloudSyncError('Scheduled Post တင်ခြင်း', err);
          });
      } catch (err) {
        this.notifyCloudSyncError('Scheduled Post တင်ခြင်း', err);
      }
    }

    // Send notifications to all enrolled students in this classroom
    let notifiedCount = 0;
    if (course && publishedPost) {
      notifiedCount = this.notifyEnrolledStudentsOfCoursePost(
        course,
        publishedPost,
        currentUser.name,
        currentUser.role
      );
    }

    this.recordAuditLog({
      actor: currentUser,
      category: 'post',
      actionCode: 'POST_PUBLISHED_NOW',
      actionLabel: 'Scheduled Post ချက်ချင်းတင်ခြင်း (Scheduled Post Published)',
      severity: 'info',
      targetType: 'post',
      targetId: target.id,
      targetName: target.title,
      courseId: course?.id || target.courseId,
      courseCode: course?.code,
      courseTitle: course?.title,
      summary: `အချိန်ဇယားသတ်မှတ်ထားသော "${target.title}" ပို့စ်ကို ချက်ချင်း Publish ပြုလုပ်ခဲ့ပါသည်။`,
    });

    return { success: true, notifiedCount };
  }

  static deletePost(postId: string, currentUser: User): boolean {
    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    const target = posts.find((p) => p.id === postId);
    if (!target) return false;

    const isInstructor = currentUser.role === 'admin' || currentUser.role === 'co_admin';
    if (!isInstructor) {
      return false;
    }

    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const course = allCourses.find((c) => c.id === target.courseId);

    const updated = posts.filter((p) => p.id !== postId);
    this.setItem(STORAGE_KEYS.POSTS, updated);

    // Also remove any notifications linked to this post locally
    const notifs = this.getItem<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, INITIAL_NOTIFICATIONS);
    const removedNotifIds = notifs.filter((n) => n.postId === postId).map((n) => n.id);
    if (removedNotifIds.length > 0) {
      this.setItem(
        STORAGE_KEYS.NOTIFICATIONS,
        notifs.filter((n) => n.postId !== postId)
      );
    }

    this.recordDeletedIds([postId, ...removedNotifIds]);

    // Auto-delete post and its notifications from Supabase SQL database
    try {
      SupabaseService.deletePost(postId).catch(() => {});
    } catch {
      // ignore
    }

    this.recordAuditLog({
      actor: currentUser,
      category: 'post',
      actionCode: 'POST_DELETED',
      actionLabel: 'Post ဖျက်သိမ်းခြင်း (Post Deleted)',
      severity: 'critical',
      targetType: 'post',
      targetId: target.id,
      targetName: target.title,
      courseId: course?.id || target.courseId,
      courseCode: course?.code,
      courseTitle: course?.title,
      summary: `"${course ? `${course.code} — ${course.title}` : target.courseId}" အတန်းမှ "${target.title}" (Author: ${target.authorName}) ပို့စ်ကို ဖျက်သိမ်းခဲ့ပါသည်။`,
      details: `Post ID: ${target.id} | Original Author: ${target.authorName} (${target.authorRole}) | Created: ${target.createdAt}`,
    });

    return true;
  }

  static toggleLike(postId: string, userId: string): boolean {
    const rateCheck = this.checkRateLimit('like_toggle', userId, 25, 60);
    if (!rateCheck.allowed) return false;

    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    const targetPost = posts.find((p) => p.id === postId);
    if (!targetPost) return false;

    const currentLogged = this.getCurrentUser();
    if (currentLogged) {
      const access = this.getCourseById(targetPost.courseId, currentLogged);
      if (!access.course) return false;
    }

    let updatedPost: CoursePost | null = null;
    const updated = posts.map((post) => {
      if (post.id === postId) {
        const hasLiked = post.likes.includes(userId);
        updatedPost = {
          ...post,
          likes: hasLiked ? post.likes.filter((id) => id !== userId) : [...post.likes, userId],
        };
        return updatedPost;
      }
      return post;
    });
    this.setItem(STORAGE_KEYS.POSTS, updated);
    if (updatedPost) {
      try {
        SupabaseService.upsertPost(updatedPost)
          .then((ok) => {
            if (!ok) this.notifyCloudSyncError('Post Like ပြုလုပ်ခြင်း');
          })
          .catch((err) => {
            this.notifyCloudSyncError('Post Like ပြုလုပ်ခြင်း', err);
          });
      } catch (err) {
        this.notifyCloudSyncError('Post Like ပြုလုပ်ခြင်း', err);
      }
    }
    return true;
  }

  static addComment(
    postId: string,
    content: string,
    currentUser: User
  ): { comment: PostComment | null; error?: string } {
    const cleanContent = content.trim().slice(0, 2000);
    if (!cleanContent) {
      return { comment: null, error: 'Comment စာသား ရိုက်ထည့်ပေးပါ။' };
    }

    const rateCheck = this.checkRateLimit('comment_post', currentUser.id, 6, 60);
    if (!rateCheck.allowed) {
      return {
        comment: null,
        error: `Anti-spam rate limit triggered. Please wait ${rateCheck.retryAfterSeconds}s before commenting again.`,
      };
    }

    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    const targetPost = posts.find((p) => p.id === postId);
    if (!targetPost) {
      return { comment: null, error: 'Post not found.' };
    }

    // Strict course enrollment verification before allowing comment
    const access = this.getCourseById(targetPost.courseId, currentUser);
    if (!access.course) {
      return { comment: null, error: access.error || 'Access denied.' };
    }

    const nowMs = Date.now();
    const newComment: PostComment = {
      id: `comm-${nowMs}`,
      postId,
      authorId: currentUser.id,
      authorName: currentUser.name,
      authorRole: currentUser.role,
      authorAvatar: currentUser.role !== 'admin' ? '' : currentUser.avatar,
      content: cleanContent,
      createdAt: this.formatPostTimestamp(nowMs),
      createdAtMs: nowMs,
    };

    let updatedPost: CoursePost | null = null;
    const updated = posts.map((post) => {
      if (post.id === postId) {
        const postEffectiveMs =
          post.createdAtMs || this.extractTimestampFromId(post.id) || undefined;
        const activeExistingComments = (post.comments || []).filter(
          (c) => !isCommentExpired(c, nowMs, postEffectiveMs)
        );
        updatedPost = {
          ...post,
          comments: [...activeExistingComments, newComment],
        };
        return updatedPost;
      }
      return post;
    });

    this.setItem(STORAGE_KEYS.POSTS, updated);
    if (updatedPost) {
      try {
        SupabaseService.upsertPost(updatedPost)
          .then((ok) => {
            if (!ok) this.notifyCloudSyncError('Comment ရေးသားခြင်း');
          })
          .catch((err) => {
            this.notifyCloudSyncError('Comment ရေးသားခြင်း', err);
          });
      } catch (err) {
        this.notifyCloudSyncError('Comment ရေးသားခြင်း', err);
      }
    }
    return { comment: newComment };
  }

  /**
   * Silently auto-deletes all post comments that are >= 2 days (48 hours / COMMENT_TTL_MS) old
   * from both local storage and Supabase without any UI alert, notification, or audit log.
   */
  static purgeExpiredComments(): boolean {
    const allPosts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    if (!allPosts || allPosts.length === 0) return false;

    const now = Date.now();
    let mutated = false;
    const postsWithPurgedComments: CoursePost[] = [];

    const updatedPosts = allPosts.map((post) => {
      if (!post || !Array.isArray(post.comments) || post.comments.length === 0) {
        return post;
      }
      const postEffectiveMs =
        post.createdAtMs ||
        this.extractTimestampFromId(post.id) ||
        (/^post-\d{3}$/.test(post.id || '') ? 1_704_067_200_000 : undefined);

      let postCommentsChanged = false;
      let commentExpiredRemoved = false;
      const activeComments: PostComment[] = [];

      for (const c of post.comments) {
        const resolvedMs = resolveCommentTimestampMs(c, postEffectiveMs);
        if (now - resolvedMs >= COMMENT_TTL_MS) {
          commentExpiredRemoved = true;
          postCommentsChanged = true;
          mutated = true;
        } else {
          if (c.createdAtMs !== resolvedMs) {
            postCommentsChanged = true;
            mutated = true;
            activeComments.push({ ...c, createdAtMs: resolvedMs });
          } else {
            activeComments.push(c);
          }
        }
      }

      if (!postCommentsChanged) {
        return post;
      }

      const cleanedPost: CoursePost = {
        ...post,
        comments: activeComments,
      };
      if (commentExpiredRemoved) {
        postsWithPurgedComments.push(cleanedPost);
      }
      return cleanedPost;
    });

    if (mutated) {
      this.setItem(STORAGE_KEYS.POSTS, updatedPosts);
    }

    const currentLogged = this.getCurrentUser();
    const isInstructor = Boolean(
      currentLogged && (currentLogged.role === 'admin' || currentLogged.role === 'co_admin')
    );
    if (isInstructor && postsWithPurgedComments.length > 0) {
      const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
      postsWithPurgedComments.forEach((cleanedPost) => {
        this.markLocalWrite(cleanedPost.id);
        const parentCourse = allCourses.find((c) => c.id === cleanedPost.courseId);
        try {
          SupabaseService.upsertPost(cleanedPost, parentCourse).catch(() => {});
        } catch {
          // ignore
        }
      });
    }

    return postsWithPurgedComments.length > 0;
  }

  static deleteComment(postId: string, commentId: string, currentUser: User): boolean {
    const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
    const targetPost = posts.find((p) => p.id === postId);
    if (!targetPost) return false;

    const targetComment = targetPost.comments.find((c) => c.id === commentId);
    if (!targetComment) return false;

    const isInstructor = currentUser.role === 'admin' || currentUser.role === 'co_admin';
    if (!isInstructor && targetComment.authorId !== currentUser.id) {
      return false;
    }

    let updatedPost: CoursePost | null = null;
    const updated = posts.map((post) => {
      if (post.id === postId) {
        updatedPost = {
          ...post,
          comments: post.comments.filter((c) => c.id !== commentId),
        };
        return updatedPost;
      }
      return post;
    });

    this.setItem(STORAGE_KEYS.POSTS, updated);
    if (updatedPost) {
      try {
        SupabaseService.upsertPost(updatedPost)
          .then((ok) => {
            if (!ok) this.notifyCloudSyncError('Comment ဖျက်သိမ်းခြင်း');
          })
          .catch((err) => {
            this.notifyCloudSyncError('Comment ဖျက်သိမ်းခြင်း', err);
          });
      } catch (err) {
        this.notifyCloudSyncError('Comment ဖျက်သိမ်းခြင်း', err);
      }
    }
    if (isInstructor) {
      const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
      const course = allCourses.find((c) => c.id === targetPost.courseId);
      this.recordAuditLog({
        actor: currentUser,
        category: 'post',
        actionCode: 'COMMENT_DELETED',
        actionLabel: 'Comment ဖျက်သိမ်းခြင်း (Comment Deleted)',
        severity: 'warning',
        targetType: 'post',
        targetId: targetPost.id,
        targetName: targetPost.title,
        courseId: course?.id || targetPost.courseId,
        courseCode: course?.code,
        courseTitle: course?.title,
        summary: `"${targetPost.title}" ပို့စ်အောက်ရှိ ${targetComment.authorName} ၏ Comment ကို ဖျက်သိမ်းခဲ့ပါသည်။`,
        details: `Deleted Comment: "${targetComment.content.slice(0, 120)}"`,
      });
    }
    return true;
  }

  // Assignments
  static getAssignments(courseId: string): Assignment[] {
    const deletedSet = new Set(this.getDeletedIds());
    const assignments = this.getItem<Assignment[]>(STORAGE_KEYS.ASSIGNMENTS, INITIAL_ASSIGNMENTS);
    return assignments.filter(
      (a) => a.courseId === courseId && !deletedSet.has(a.id) && !deletedSet.has(a.courseId)
    );
  }

  static getSubmissions(assignmentId: string, currentUser: User): AssignmentSubmission[] {
    const deletedSet = new Set(this.getDeletedIds());
    const submissions = this.getItem<AssignmentSubmission[]>(
      STORAGE_KEYS.SUBMISSIONS,
      INITIAL_SUBMISSIONS
    ).filter((s) => !deletedSet.has(s.id) && !deletedSet.has(s.assignmentId));
    if (currentUser.role === 'admin' || currentUser.role === 'co_admin') {
      return submissions.filter((s) => s.assignmentId === assignmentId);
    }
    return submissions.filter((s) => s.assignmentId === assignmentId && s.studentId === currentUser.id);
  }

  static submitAssignment(
    assignmentId: string,
    courseId: string,
    submissionText: string,
    fileName: string,
    currentUser: User
  ): AssignmentSubmission {
    const access = this.getCourseById(courseId, currentUser);
    if (!access.course) {
      throw new Error(access.error || 'Access denied.');
    }
    const cleanText = (submissionText || '').trim().slice(0, 5000);
    const cleanFileName = (fileName || '').replace(/[<>"'\\]/g, '').trim().slice(0, 200);
    const submissions = this.getItem<AssignmentSubmission[]>(STORAGE_KEYS.SUBMISSIONS, INITIAL_SUBMISSIONS);
    const existingIndex = submissions.findIndex(
      (s) => s.assignmentId === assignmentId && s.studentId === currentUser.id
    );

    const submission: AssignmentSubmission = {
      id: existingIndex >= 0 ? submissions[existingIndex].id : `sub-${Date.now()}`,
      assignmentId,
      courseId,
      studentId: currentUser.id,
      studentName: currentUser.name,
      studentAvatar: currentUser.role !== 'admin' ? '' : currentUser.avatar,
      submissionText: cleanText,
      fileAttachment: {
        name: cleanFileName || `${currentUser.username}_assignment_submission.pdf`,
        size: '1.8 MB',
        uploadDate: 'Today',
        mockUrl: '#',
      },
      status: 'submitted',
      submittedAt: 'Today at ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    let updated: AssignmentSubmission[];
    if (existingIndex >= 0) {
      updated = [...submissions];
      updated[existingIndex] = submission;
    } else {
      updated = [submission, ...submissions];
    }
    this.setItem(STORAGE_KEYS.SUBMISSIONS, updated);
    try {
      SupabaseService.upsertAssignmentSubmission(submission).catch(() => {});
    } catch {
      // ignore
    }

    // Track progress
    this.recordCompletedAssignment(currentUser.id, courseId, assignmentId);

    return submission;
  }

  static gradeAssignment(submissionId: string, grade: number, feedback: string): boolean {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return false;
    }
    const safeGrade = Math.max(0, Math.min(100, Number.isFinite(grade) ? Math.round(grade) : 0));
    const safeFeedback = (feedback || '').trim().slice(0, 2000);

    const submissions = this.getItem<AssignmentSubmission[]>(STORAGE_KEYS.SUBMISSIONS, INITIAL_SUBMISSIONS);
    const target = submissions.find((s) => s.id === submissionId);
    if (!target) return false;

    let gradedSub: AssignmentSubmission | null = null;
    const updated = submissions.map((s) => {
      if (s.id === submissionId) {
        gradedSub = {
          ...s,
          status: 'graded' as const,
          grade: safeGrade,
          feedback: safeFeedback,
          gradedAt: 'Just now',
        };
        return gradedSub;
      }
      return s;
    });

    this.setItem(STORAGE_KEYS.SUBMISSIONS, updated);
    if (gradedSub) {
      try {
        SupabaseService.upsertAssignmentSubmission(gradedSub).catch(() => {});
      } catch {
        // ignore
      }
    }

    // Notify student
    this.addNotification({
      userId: target.studentId,
      courseId: target.courseId,
      courseTitle: 'Course Assignment',
      title: 'Assignment Graded',
      message: `Your score: ${safeGrade}/100. "${safeFeedback}"`,
      type: 'grade',
    });

    this.recordAuditLog({
      actor: currentLogged,
      category: 'academic',
      actionCode: 'ASSIGNMENT_GRADED',
      actionLabel: 'Assignment အမှတ်ပေးခြင်း (Assignment Graded)',
      severity: 'info',
      targetType: 'assignment',
      targetId: target.id,
      targetName: target.studentName,
      courseId: target.courseId,
      summary: `ကျောင်းသား "${target.studentName}" ၏ Assignment အား အမှတ် (${safeGrade}/100) ပေးခဲ့ပါသည်။`,
      details: safeFeedback ? `Feedback: ${safeFeedback}` : undefined,
    });

    return true;
  }

  static deleteAssignment(assignmentId: string, currentUser: User): boolean {
    if (currentUser.role !== 'admin' && currentUser.role !== 'co_admin') return false;
    const assignments = this.getItem<Assignment[]>(STORAGE_KEYS.ASSIGNMENTS, INITIAL_ASSIGNMENTS);
    const targetAss = assignments.find((a) => a.id === assignmentId);
    if (!targetAss) return false;

    this.setItem(
      STORAGE_KEYS.ASSIGNMENTS,
      assignments.filter((a) => a.id !== assignmentId)
    );
    const submissions = this.getItem<AssignmentSubmission[]>(STORAGE_KEYS.SUBMISSIONS, INITIAL_SUBMISSIONS);
    const subIds = submissions.filter((s) => s.assignmentId === assignmentId).map((s) => s.id);
    this.setItem(
      STORAGE_KEYS.SUBMISSIONS,
      submissions.filter((s) => s.assignmentId !== assignmentId)
    );
    this.recordDeletedIds([assignmentId, ...subIds]);

    try {
      SupabaseService.deleteAssignment(assignmentId).catch(() => {});
    } catch {
      // ignore
    }

    this.recordAuditLog({
      actor: currentUser,
      category: 'academic',
      actionCode: 'ASSIGNMENT_DELETED',
      actionLabel: 'Assignment ဖျက်သိမ်းခြင်း (Assignment Deleted)',
      severity: 'warning',
      targetType: 'assignment',
      targetId: targetAss.id,
      targetName: targetAss.title,
      courseId: targetAss.courseId,
      summary: `"${targetAss.title}" Assignment ကို ဖျက်သိမ်းခဲ့ပါသည်။`,
    });
    return true;
  }

  static deleteSubmission(submissionId: string, currentUser: User): boolean {
    if (currentUser.role !== 'admin' && currentUser.role !== 'co_admin') return false;
    const submissions = this.getItem<AssignmentSubmission[]>(STORAGE_KEYS.SUBMISSIONS, INITIAL_SUBMISSIONS);
    if (!submissions.some((s) => s.id === submissionId)) return false;

    this.setItem(
      STORAGE_KEYS.SUBMISSIONS,
      submissions.filter((s) => s.id !== submissionId)
    );
    this.recordDeletedIds([submissionId]);

    try {
      SupabaseService.deleteAssignmentSubmission(submissionId).catch(() => {});
    } catch {
      // ignore
    }
    return true;
  }

  // Quizzes & Scoring
  static normalizeQuizIndex(val: unknown): number | undefined {
    if (typeof val === 'number' && Number.isFinite(val)) {
      return Math.max(0, Math.round(val));
    }
    if (typeof val === 'string') {
      const trimmed = val.trim().toUpperCase();
      if (/^\d+$/.test(trimmed)) {
        return Math.max(0, parseInt(trimmed, 10));
      }
      const letterMap: Record<string, number> = {
        A: 0,
        B: 1,
        C: 2,
        D: 3,
        E: 4,
        F: 5,
        G: 6,
        H: 7,
        'က': 0,
        'ခ': 1,
        'ဂ': 2,
        'ဃ': 3,
        'င': 4,
        'စ': 5,
        'ဆ': 6,
        'ဇ': 7,
        '၁': 0,
        '၂': 1,
        '၃': 2,
        '၄': 3,
        '၅': 4,
        '၆': 5,
        '၇': 6,
        '၈': 7,
      };
      if (trimmed in letterMap) {
        return letterMap[trimmed];
      }
    }
    return undefined;
  }

  static getQuizzes(courseId: string): Quiz[] {
    const deletedSet = new Set(this.getDeletedIds());
    const quizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
    return quizzes
      .filter(
        (q) => q.courseId === courseId && !deletedSet.has(q.id) && !deletedSet.has(q.courseId)
      )
      .map((q) => {
        const cachedReview = this.getReviewedQuizQuestions(q.id);
        const reviewById = new Map<string, QuizQuestion>();
        if (cachedReview) {
          cachedReview.forEach((rq) => {
            if (rq && rq.id) reviewById.set(rq.id, rq);
          });
        }
        return {
          ...q,
          questions: (q.questions || []).map((item, idx) => {
            if (!item || item.id === '__quiz_meta__') return item;
            const rawItem = item as unknown as Record<string, unknown>;
            const matchedReview =
              reviewById.get(item.id) || (cachedReview && cachedReview[idx]) || undefined;
            const normIdx =
              this.normalizeQuizIndex(item.correctIndex) ??
              this.normalizeQuizIndex(rawItem.correct_index) ??
              this.normalizeQuizIndex(rawItem.correctAnswer) ??
              this.normalizeQuizIndex(rawItem.answer) ??
              (matchedReview ? this.normalizeQuizIndex(matchedReview.correctIndex) : undefined);
            return {
              ...item,
              ...(typeof normIdx === 'number' ? { correctIndex: normIdx } : {}),
              ...(item.explanation || !matchedReview?.explanation
                ? {}
                : { explanation: matchedReview.explanation }),
            };
          }),
        };
      })
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  }

  static formatMyanmarDateTime(ms: number = Date.now(), includeSeconds: boolean = false): string {
    try {
      return (
        new Date(ms).toLocaleString('en-GB', {
          timeZone: 'Asia/Yangon',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          ...(includeSeconds ? { second: '2-digit' } : {}),
          hour12: true,
        }) + ' (MMT)'
      );
    } catch {
      return new Date(ms).toLocaleString('en-US');
    }
  }

  static normalizeScheduleStringWithTimezone(
    raw?: string,
    timezoneMode: 'MMT' | 'LOCAL' = 'MMT'
  ): string | undefined {
    const trimmed = (raw || '').trim();
    if (!trimmed) return undefined;
    if (timezoneMode !== 'LOCAL') {
      // If string is YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss without timezone offset, anchor explicitly to Myanmar Standard Time (+06:30)
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
        return `${trimmed}:00+06:30`;
      }
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
        return `${trimmed}+06:30`;
      }
      // If it already has an offset, convert or keep as +06:30
      const parsedMs = Date.parse(trimmed);
      if (!Number.isNaN(parsedMs)) {
        const mmtShifted = new Date(parsedMs + (6 * 60 + 30) * 60 * 1000);
        const yyyy = mmtShifted.getUTCFullYear();
        const mm = String(mmtShifted.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(mmtShifted.getUTCDate()).padStart(2, '0');
        const hh = String(mmtShifted.getUTCHours()).padStart(2, '0');
        const min = String(mmtShifted.getUTCMinutes()).padStart(2, '0');
        const ss = String(mmtShifted.getUTCSeconds()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}+06:30`;
      }
    }
    return trimmed;
  }

  static parseQuizScheduleMs(raw?: string, timezoneMode: 'MMT' | 'LOCAL' = 'MMT'): number {
    if (!raw || !raw.trim()) return NaN;
    const trimmed = raw.trim();
    if (timezoneMode !== 'LOCAL') {
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
        return Date.parse(`${trimmed}:00+06:30`);
      }
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
        return Date.parse(`${trimmed}+06:30`);
      }
    }
    return Date.parse(trimmed);
  }

  static getStudentExamSession(quiz: Quiz, studentId: string): StudentExamSession | null {
    const allSessions = this.getItem<Record<string, StudentExamSession>>(
      STORAGE_KEYS.STUDENT_EXAM_SESSIONS,
      {}
    );
    const key = `${quiz.id}__${studentId}`;
    const existing = allSessions[key];
    if (!existing) return null;

    // If the student has no submission (e.g. teacher reset their attempt from another device or reopened the exam with a newer statusUpdatedAtMs),
    // automatically clear any stale locked/expired session so the student can immediately take the exam!
    const hasSubmission = this.getQuizSubmissions(quiz.id, studentId).length > 0;
    if (
      !hasSubmission &&
      (existing.isLockedOut ||
        (quiz.isOpen !== false &&
          (quiz.statusUpdatedAtMs || 0) > (existing.quizStatusUpdatedAtMs || 0) &&
          Date.now() >= existing.expiresAtMs))
    ) {
      delete allSessions[key];
      this.setItem(STORAGE_KEYS.STUDENT_EXAM_SESSIONS, allSessions);
      return null;
    }

    // If the teacher updated the quiz durationMinutes after the student started (while still active), adjust expiresAtMs proportionally
    const targetDuration = Math.max(1, Number(quiz.durationMinutes) || 20);
    if (existing.durationMinutes !== targetDuration && !existing.isLockedOut) {
      const updated: StudentExamSession = {
        ...existing,
        durationMinutes: targetDuration,
        expiresAtMs: existing.startedAtMs + targetDuration * 60 * 1000,
      };
      allSessions[key] = updated;
      this.setItem(STORAGE_KEYS.STUDENT_EXAM_SESSIONS, allSessions);
      return updated;
    }
    return existing;
  }

  static startOrResumeStudentExamSession(
    quiz: Quiz,
    studentId: string,
    forceNewForPractice: boolean = false
  ): StudentExamSession {
    const allSessions = this.getItem<Record<string, StudentExamSession>>(
      STORAGE_KEYS.STUDENT_EXAM_SESSIONS,
      {}
    );
    const key = `${quiz.id}__${studentId}`;
    const existing = allSessions[key];
    const durationMinutes = Math.max(1, Number(quiz.durationMinutes) || 20);

    if (existing && !forceNewForPractice) {
      const nextExpiresAtMs = existing.startedAtMs + durationMinutes * 60 * 1000;
      if (existing.durationMinutes !== durationMinutes || existing.expiresAtMs !== nextExpiresAtMs) {
        const synced: StudentExamSession = {
          ...existing,
          durationMinutes,
          expiresAtMs: nextExpiresAtMs,
        };
        allSessions[key] = synced;
        this.setItem(STORAGE_KEYS.STUDENT_EXAM_SESSIONS, allSessions);
        return synced;
      }
      return existing;
    }

    const nowMs = Date.now();
    const newSession: StudentExamSession = {
      quizId: quiz.id,
      courseId: quiz.courseId,
      studentId,
      startedAtMs: nowMs,
      startedAtMmt: this.formatMyanmarDateTime(nowMs, true),
      durationMinutes,
      expiresAtMs: nowMs + durationMinutes * 60 * 1000,
      draftAnswers: {},
      draftTextAnswers: {},
      fiveMinWarningShown: false,
      isLockedOut: false,
      quizStatusUpdatedAtMs: quiz.statusUpdatedAtMs || nowMs,
    };

    allSessions[key] = newSession;
    this.setItem(STORAGE_KEYS.STUDENT_EXAM_SESSIONS, allSessions);
    return newSession;
  }

  static updateStudentExamSessionDraft(
    quizId: string,
    studentId: string,
    draftAnswers: Record<string, number>,
    fiveMinWarningShown?: boolean,
    draftTextAnswers?: Record<string, string>
  ): void {
    const allSessions = this.getItem<Record<string, StudentExamSession>>(
      STORAGE_KEYS.STUDENT_EXAM_SESSIONS,
      {}
    );
    const key = `${quizId}__${studentId}`;
    const existing = allSessions[key];
    if (!existing) return;
    allSessions[key] = {
      ...existing,
      draftAnswers,
      ...(draftTextAnswers !== undefined ? { draftTextAnswers } : {}),
      ...(typeof fiveMinWarningShown === 'boolean' ? { fiveMinWarningShown } : {}),
    };
    this.setItem(STORAGE_KEYS.STUDENT_EXAM_SESSIONS, allSessions);
  }

  static lockStudentExamSession(quizId: string, studentId: string): void {
    const allSessions = this.getItem<Record<string, StudentExamSession>>(
      STORAGE_KEYS.STUDENT_EXAM_SESSIONS,
      {}
    );
    const key = `${quizId}__${studentId}`;
    const existing = allSessions[key];
    if (!existing) return;
    allSessions[key] = {
      ...existing,
      isLockedOut: true,
    };
    this.setItem(STORAGE_KEYS.STUDENT_EXAM_SESSIONS, allSessions);
  }

  static clearStudentExamSession(quizId: string, studentId: string): void {
    const allSessions = this.getItem<Record<string, StudentExamSession>>(
      STORAGE_KEYS.STUDENT_EXAM_SESSIONS,
      {}
    );
    const key = `${quizId}__${studentId}`;
    if (key in allSessions) {
      delete allSessions[key];
      this.setItem(STORAGE_KEYS.STUDENT_EXAM_SESSIONS, allSessions);
    }
  }

  static getQuestionBank(): Array<
    QuizQuestion & { sourceQuizTitle: string; sourceCourseId: string }
  > {
    const quizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
    const seen = new Set<string>();
    const bank: Array<QuizQuestion & { sourceQuizTitle: string; sourceCourseId: string }> = [];

    for (const qz of quizzes) {
      if (!qz || qz.itemType === 'data_form') continue;
      for (const q of qz.questions || []) {
        if (!q || q.id === '__quiz_meta__' || !q.question?.trim()) continue;
        const normKey = q.question.trim().toLowerCase();
        if (!seen.has(normKey)) {
          seen.add(normKey);
          bank.push({
            ...q,
            sourceQuizTitle: qz.title || 'Exam',
            sourceCourseId: qz.courseId || '',
          });
        }
      }
    }
    return bank;
  }

  static saveQuiz(
    quizInput: {
      id?: string;
      courseId: string;
      title: string;
      description: string;
      durationMinutes: number;
      passingScore: number;
      itemType?: 'exam' | 'data_form';
      formFields?: Quiz['formFields'];
      allowStudentEditSubmission?: boolean;
      mode?: 'exam' | 'practice';
      enableFlashcards?: boolean;
      showAnswersImmediately?: boolean;
      shuffleQuestions?: boolean;
      shuffleOptions?: boolean;
      isOpen?: boolean;
      scheduledOpenAt?: string;
      scheduledCloseAt?: string;
      timezoneMode?: 'MMT' | 'LOCAL';
      dueNotice?: string;
      questions: Quiz['questions'];
    },
    currentUser: User
  ): Quiz | null {
    if (currentUser.role !== 'admin' && currentUser.role !== 'co_admin') return null;
    const quizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
    const isEditing = Boolean(quizInput.id && quizzes.some((q) => q.id === quizInput.id));
    const existing = isEditing ? quizzes.find((q) => q.id === quizInput.id) : undefined;
    const nowMs = Date.now();
    const isDataForm =
      quizInput.itemType === 'data_form' || existing?.itemType === 'data_form';
    const quizId =
      existing?.id ||
      `${isDataForm ? 'dform' : 'quiz'}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
    const tzMode: 'MMT' | 'LOCAL' = quizInput.timezoneMode === 'LOCAL' ? 'LOCAL' : 'MMT';

    const savedQuiz: Quiz = {
      id: quizId,
      courseId: quizInput.courseId,
      title: quizInput.title.trim(),
      description:
        quizInput.description.trim() ||
        (isDataForm
          ? 'ကျောင်းသား အချက်အလက် တောင်းခံလွှာ (Student Data Collection Form)'
          : 'Auto-Graded Assessment & Flashcards'),
      durationMinutes: Math.max(1, Number(quizInput.durationMinutes) || 20),
      passingScore: Math.min(100, Math.max(1, Number(quizInput.passingScore) || 60)),
      itemType: isDataForm ? 'data_form' : 'exam',
      formFields: isDataForm ? quizInput.formFields || [] : undefined,
      allowStudentEditSubmission:
        quizInput.allowStudentEditSubmission !== undefined
          ? quizInput.allowStudentEditSubmission
          : true,
      mode: quizInput.mode === 'practice' ? 'practice' : 'exam',
      enableFlashcards: isDataForm ? false : quizInput.enableFlashcards !== false,
      showAnswersImmediately: quizInput.showAnswersImmediately !== false,
      shuffleQuestions: isDataForm ? false : Boolean(quizInput.shuffleQuestions),
      shuffleOptions: isDataForm ? false : Boolean(quizInput.shuffleOptions),
      isOpen: quizInput.isOpen !== false,
      timezoneMode: tzMode,
      scheduledOpenAt: this.normalizeScheduleStringWithTimezone(quizInput.scheduledOpenAt, tzMode),
      scheduledCloseAt: this.normalizeScheduleStringWithTimezone(quizInput.scheduledCloseAt, tzMode),
      statusUpdatedAtMs: nowMs,
      dueNotice: quizInput.dueNotice?.trim() || undefined,
      createdBy: existing?.createdBy || currentUser.name,
      createdAt:
        existing?.createdAt ||
        new Date(nowMs).toLocaleDateString('en-US', {
          timeZone: 'Asia/Yangon',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        }),
      createdAtMs: existing?.createdAtMs || nowMs,
      questions: (quizInput.questions || []).map((q, idx) => {
        const isShort =
          q.questionType === 'short_answer' ||
          (!Array.isArray(q.options) || q.options.map((o) => o.trim()).filter(Boolean).length === 0);
        const id = q.id && q.id !== '__quiz_meta__' ? q.id : `q-${nowMs}-${idx + 1}`;
        if (isShort) {
          const cleanAccepted = Array.isArray(q.acceptedAnswers)
            ? q.acceptedAnswers.map((a) => String(a ?? '').trim()).filter(Boolean)
            : [];
          const rawMode = q.shortAnswerMatchMode;
          const matchMode =
            rawMode === 'exact_flexible' || rawMode === 'keywords' || rawMode === 'manual_only'
              ? rawMode
              : cleanAccepted.length > 0
                ? 'exact_flexible'
                : 'manual_only';
          return {
            id,
            questionType: 'short_answer' as const,
            question: q.question.trim(),
            options: [],
            correctIndex: 0,
            acceptedAnswers: cleanAccepted,
            shortAnswerMatchMode: matchMode,
            sampleAnswer: (q.sampleAnswer || '').trim(),
            explanation: (q.explanation || '').trim(),
          };
        }
        const trimmedOpts = (q.options || []).map((opt) => opt.trim()).filter(Boolean);
        return {
          id,
          questionType: 'mcq' as const,
          question: q.question.trim(),
          options: trimmedOpts,
          correctIndex: Math.max(
            0,
            Math.min(Math.max(0, trimmedOpts.length - 1), Number(q.correctIndex) || 0)
          ),
          explanation: (q.explanation || '').trim(),
        };
      }),
    };

    const nextQuizzes = isEditing
      ? quizzes.map((q) => (q.id === quizId ? savedQuiz : q))
      : [savedQuiz, ...quizzes];
    this.unmarkDeletedId(quizId);
    this.unmarkDeletedId(savedQuiz.courseId);
    this.setItem(STORAGE_KEYS.QUIZZES, nextQuizzes);
    this.markLocalWrite(quizId);
    this.markLocalWrite(`quiz-open:${quizId}`);

    // Update course totalQuizzes count
    const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const courseQuizzesCount = nextQuizzes.filter((q) => q.courseId === savedQuiz.courseId).length;
    const targetCourse = courses.find((c) => c.id === savedQuiz.courseId);
    let updatedCourse: Course | undefined = targetCourse;
    if (targetCourse) {
      updatedCourse = { ...targetCourse, totalQuizzes: courseQuizzesCount };
      this.setItem(
        STORAGE_KEYS.COURSES,
        courses.map((c) => (c.id === updatedCourse!.id ? updatedCourse! : c))
      );
      try {
        SupabaseService.upsertCourse(updatedCourse).catch(() => {});
      } catch {
        // ignore
      }
    }

    try {
      SupabaseService.upsertQuiz(savedQuiz, updatedCourse).catch(() => {});
    } catch {
      // ignore
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('quiz-realtime-updated', {
          detail: { courseId: savedQuiz.courseId, quiz: savedQuiz },
        })
      );
    }

    // Broadcast notification when creating a new quiz or data form
    if (!isEditing && targetCourse) {
      const modeLabel = isDataForm
        ? 'ကျောင်းသား အချက်အလက် တောင်းခံလွှာ (Data Form)'
        : savedQuiz.mode === 'practice'
        ? 'လေ့ကျင့်ခန်း Quiz & ကတ်ပြား'
        : 'စာမေးပွဲ (Exam Room)';
      const newNotif: NotificationItem = {
        id: `notif-quiz-${nowMs}`,
        userId: 'COURSE_BROADCAST',
        courseId: targetCourse.id,
        courseCode: targetCourse.code,
        courseTitle: targetCourse.title,
        authorName: currentUser.name,
        authorRole: currentUser.role,
        title: `${isDataForm ? '📋' : '📝'} ${targetCourse.code}: ${modeLabel} အသစ် — "${savedQuiz.title}"`,
        message: isDataForm
          ? `တောင်းခံထားသော အချက်အလက် (${(savedQuiz.formFields || []).length}) ချက် — Exam Room ထဲတွင် ဝင်ရောက်ဖြည့်သွင်းပေးပါ (ဆရာ ${currentUser.name})`
          : `မေးခွန်း (${savedQuiz.questions.length}) ပုဒ် · ဖြေဆိုချိန် ${savedQuiz.durationMinutes} မိနစ် · အောင်မှတ် ${savedQuiz.passingScore}% (ဆရာ ${currentUser.name})`,
        type: 'quiz',
        targetTab: 'quizzes',
        isRead: false,
        createdAt: 'Just now',
        createdAtMs: nowMs,
        expiresAtMs: nowMs + 30 * 60 * 1000,
      };
      const existingNotifs = this.getItem<NotificationItem[]>(
        STORAGE_KEYS.NOTIFICATIONS,
        INITIAL_NOTIFICATIONS
      );
      this.setItem(STORAGE_KEYS.NOTIFICATIONS, [newNotif, ...existingNotifs]);
      try {
        SupabaseService.upsertNotifications([newNotif]).catch(() => {});
      } catch {
        // ignore
      }
    }

    this.recordAuditLog({
      actor: currentUser,
      category: 'academic',
      actionCode: isEditing ? 'QUIZ_UPDATED' : 'QUIZ_CREATED',
      actionLabel: isEditing
        ? 'Exam ပြင်ဆင်ခြင်း (Exam Updated)'
        : 'Exam အသစ် ဖန်တီးခြင်း (Exam Created)',
      severity: 'info',
      targetType: 'quiz',
      targetId: savedQuiz.id,
      targetName: savedQuiz.title,
      courseId: savedQuiz.courseId,
      summary: `"${savedQuiz.title}" (${savedQuiz.questions.length} ပုဒ်) ကို ${
        isEditing ? 'ပြင်ဆင်' : 'ဖန်တီး'
      }ခဲ့ပါသည်။`,
    });

    return savedQuiz;
  }

  static toggleQuizOpenStatus(
    quizId: string,
    nextIsOpen: boolean,
    currentUser: User
  ): Quiz | null {
    if (currentUser.role !== 'admin' && currentUser.role !== 'co_admin') return null;
    const quizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
    const target = quizzes.find((q) => q.id === quizId);
    if (!target) return null;

    const nowMs = Date.now();
    const tzMode = target.timezoneMode === 'LOCAL' ? 'LOCAL' : 'MMT';
    let scheduledOpenAt = target.scheduledOpenAt;
    let scheduledCloseAt = target.scheduledCloseAt;
    if (nextIsOpen) {
      // When Admin/Co-Admin manually clicks "နှိပ်၍ ဖွင့်မည် (Open Exam)", ALWAYS clear scheduledOpenAt
      // so slight phone clock drift between teacher and students never traps any student in "အချိန်ဇယားဖြင့် ဖွင့်မည်"!
      scheduledOpenAt = undefined;
      const closeMs = this.parseQuizScheduleMs(scheduledCloseAt, tzMode);
      if (!Number.isNaN(closeMs) && closeMs <= nowMs + 5 * 60 * 1000) {
        scheduledCloseAt = undefined;
      }
    }

    const updated: Quiz = {
      ...target,
      isOpen: nextIsOpen,
      scheduledOpenAt,
      scheduledCloseAt,
      statusUpdatedAtMs: nowMs,
    };

    this.unmarkDeletedId(quizId);
    this.unmarkDeletedId(updated.courseId);
    this.setItem(
      STORAGE_KEYS.QUIZZES,
      quizzes.map((q) => (q.id === quizId ? updated : q))
    );
    this.markLocalWrite(quizId);
    this.markLocalWrite(`quiz-open:${quizId}`);

    const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const targetCourse = courses.find((c) => c.id === updated.courseId);

    try {
      SupabaseService.upsertQuiz(updated, targetCourse).catch(() => {});
    } catch {
      // ignore
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('quiz-realtime-updated', {
          detail: { courseId: updated.courseId, quiz: updated },
        })
      );
    }

    if (nextIsOpen && targetCourse) {
      const cleanCount = (updated.questions || []).filter(
        (q) => q && q.id !== '__quiz_meta__'
      ).length;
      const newNotif: NotificationItem = {
        id: `notif-quiz-open-${nowMs}`,
        userId: 'COURSE_BROADCAST',
        courseId: targetCourse.id,
        courseCode: targetCourse.code,
        courseTitle: targetCourse.title,
        authorName: currentUser.name,
        authorRole: currentUser.role,
        title: `🟢 ${targetCourse.code}: Exam Room ဖွင့်လိုက်ပါပြီ — "${updated.title}"`,
        message: `မေးခွန်း (${cleanCount}) ပုဒ် · ဖြေဆိုချိန် ${updated.durationMinutes} မိနစ် — ယခု ဝင်ရောက်ဖြေဆိုနိုင်ပါပြီ!`,
        type: 'quiz',
        targetTab: 'quizzes',
        isRead: false,
        createdAt: 'Just now',
        createdAtMs: nowMs,
        expiresAtMs: nowMs + 30 * 60 * 1000,
      };
      const existingNotifs = this.getItem<NotificationItem[]>(
        STORAGE_KEYS.NOTIFICATIONS,
        INITIAL_NOTIFICATIONS
      );
      this.setItem(STORAGE_KEYS.NOTIFICATIONS, [newNotif, ...existingNotifs]);
      try {
        SupabaseService.upsertNotifications([newNotif]).catch(() => {});
      } catch {
        // ignore
      }
    }

    return updated;
  }

  static deleteQuiz(quizId: string, currentUser: User): boolean {
    if (currentUser.role !== 'admin' && currentUser.role !== 'co_admin') return false;
    const quizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
    const targetQuiz = quizzes.find((q) => q.id === quizId);
    if (!targetQuiz) return false;

    const remainingQuizzes = quizzes.filter((q) => q.id !== quizId);
    this.setItem(STORAGE_KEYS.QUIZZES, remainingQuizzes);
    const quizSubs = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    );
    this.setItem(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      quizSubs.filter((qs) => qs.quizId !== quizId)
    );
    this.recordDeletedIds([quizId]);

    // Update course totalQuizzes count
    const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const targetCourse = courses.find((c) => c.id === targetQuiz.courseId);
    if (targetCourse) {
      const courseQuizzesCount = remainingQuizzes.filter(
        (q) => q.courseId === targetQuiz.courseId
      ).length;
      const updatedCourse: Course = { ...targetCourse, totalQuizzes: courseQuizzesCount };
      this.setItem(
        STORAGE_KEYS.COURSES,
        courses.map((c) => (c.id === updatedCourse.id ? updatedCourse : c))
      );
      try {
        SupabaseService.upsertCourse(updatedCourse).catch(() => {});
      } catch {
        // ignore
      }
    }

    try {
      SupabaseService.deleteQuiz(quizId).catch(() => {});
    } catch {
      // ignore
    }

    this.recordAuditLog({
      actor: currentUser,
      category: 'academic',
      actionCode: 'QUIZ_DELETED',
      actionLabel: 'Quiz ဖျက်သိမ်းခြင်း (Quiz Deleted)',
      severity: 'warning',
      targetType: 'quiz',
      targetId: targetQuiz.id,
      targetName: targetQuiz.title,
      courseId: targetQuiz.courseId,
      summary: `"${targetQuiz.title}" Quiz ကို ဖျက်သိမ်းခဲ့ပါသည်။`,
    });
    return true;
  }

  static getQuizSubmissions(quizId: string, studentId: string): QuizSubmission[] {
    const deletedSet = new Set(this.getDeletedIds());
    const submissions = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    );
    return submissions
      .filter((qs) => qs.quizId === quizId && qs.studentId === studentId && !deletedSet.has(qs.id))
      .sort((a, b) => (b.submittedAtMs || 0) - (a.submittedAtMs || 0));
  }

  static getAllQuizSubmissionsForQuiz(quizId: string): QuizSubmission[] {
    const loggedUser = this.getCurrentUser();
    const deletedSet = new Set(this.getDeletedIds());
    const submissions = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    );
    // Strict Student Privacy: Students can ONLY read their own submissions!
    if (loggedUser && loggedUser.role === 'student') {
      return this.getQuizSubmissions(quizId, loggedUser.id);
    }
    // Deduplicate by studentId (keeping latest submission per student)
    const byStudent = new Map<string, QuizSubmission>();
    submissions.forEach((qs) => {
      if (qs.quizId !== quizId || deletedSet.has(qs.id)) return;
      const prev = byStudent.get(qs.studentId);
      if (!prev || (qs.submittedAtMs || 0) >= (prev.submittedAtMs || 0)) {
        byStudent.set(qs.studentId, qs);
      }
    });
    return Array.from(byStudent.values()).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (a.submittedAtMs || 0) - (b.submittedAtMs || 0);
    });
  }

  static resetStudentQuizSubmission(quizId: string, studentId: string, currentUser: User): boolean {
    if (currentUser.role !== 'admin' && currentUser.role !== 'co_admin') return false;
    this.clearStudentExamSession(quizId, studentId);
    const submissions = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    );
    const matchingIds = submissions
      .filter((qs) => qs.quizId === quizId && qs.studentId === studentId)
      .map((qs) => qs.id);
    const deterministicId = `qsub_${quizId}_${studentId}`;
    const allIdsToRemove = Array.from(new Set([...matchingIds, deterministicId]));

    this.setItem(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      submissions.filter((qs) => !(qs.quizId === quizId && qs.studentId === studentId))
    );
    this.recordDeletedIds(allIdsToRemove);

    allIdsToRemove.forEach((id) => {
      try {
        SupabaseService.deleteQuizSubmission(id).catch(() => {});
      } catch {
        // ignore
      }
    });
    return true;
  }

  private static quizSubmissionSyncStateMap = new Map<
    string,
    { status: 'idle' | 'saving' | 'saved' | 'error'; error?: string; updatedAtMs: number }
  >();

  static getQuizSubmissionSyncState(quizId: string): {
    status: 'idle' | 'saving' | 'saved' | 'error';
    error?: string;
    updatedAtMs: number;
  } {
    return (
      this.quizSubmissionSyncStateMap.get(quizId) || {
        status: 'idle',
        updatedAtMs: 0,
      }
    );
  }

  private static setQuizSubmissionSyncState(
    quizId: string,
    status: 'idle' | 'saving' | 'saved' | 'error',
    error?: string,
    serverSubmission?: QuizSubmission
  ): void {
    const entry = { status, error, updatedAtMs: Date.now() };
    this.quizSubmissionSyncStateMap.set(quizId, entry);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('quiz-submission-sync-state', {
          detail: { quizId, ...entry, submission: serverSubmission },
        })
      );
    }
  }

  private static reviewedQuizQuestionsMap = new Map<string, QuizQuestion[]>();

  static getReviewedQuizQuestions(quizId: string): QuizQuestion[] | null {
    return this.reviewedQuizQuestionsMap.get(quizId) || null;
  }

  static applyReviewedQuizQuestions(quizId: string, reviewQuestions: QuizQuestion[]): void {
    if (!quizId || !Array.isArray(reviewQuestions) || reviewQuestions.length === 0) return;
    this.reviewedQuizQuestionsMap.set(quizId, reviewQuestions);

    // Also persist the normalized answer key into STORAGE_KEYS.QUIZZES so grading & review are instant
    const allQuizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
    const reviewMap = new Map<string, QuizQuestion>();
    reviewQuestions.forEach((rq) => {
      if (rq && rq.id && rq.id !== '__quiz_meta__') {
        reviewMap.set(rq.id, rq);
      }
    });

    let updatedAnyQuiz = false;
    const nextQuizzes = allQuizzes.map((q) => {
      if (q.id !== quizId) return q;
      updatedAnyQuiz = true;
      return {
        ...q,
        questions: (q.questions || []).map((item, idx) => {
          if (!item || item.id === '__quiz_meta__') return item;
          const matched = reviewMap.get(item.id) || reviewQuestions[idx];
          if (!matched) return item;
          const normIdx =
            this.normalizeQuizIndex(matched.correctIndex) ??
            this.normalizeQuizIndex(item.correctIndex);
          return {
            ...item,
            ...(typeof normIdx === 'number' ? { correctIndex: normIdx } : {}),
            ...(matched.explanation ? { explanation: matched.explanation } : {}),
          };
        }),
      };
    });

    if (updatedAnyQuiz) {
      this.setItem(STORAGE_KEYS.QUIZZES, nextQuizzes);
    }
  }

  static async fetchStudentQuizReview(
    quizId: string,
    studentId: string
  ): Promise<QuizQuestion[] | null> {
    const cached = this.reviewedQuizQuestionsMap.get(quizId);
    if (cached && cached.some((q) => typeof q.correctIndex === 'number')) {
      return cached;
    }
    const reviewRes = await SupabaseService.getStudentQuizReview(quizId, studentId);
    if (reviewRes.success && reviewRes.questions && reviewRes.questions.length > 0) {
      this.applyReviewedQuizQuestions(quizId, reviewRes.questions);
      return reviewRes.questions;
    }
    return null;
  }

  static updateLocalQuizSubmissionGrade(
    quizId: string,
    studentId: string,
    gradePatch: {
      score: number;
      correctCount: number;
      totalQuestions: number;
      passed: boolean;
      pendingManualReviewCount?: number;
      manualGrades?: Record<string, ShortAnswerManualGrade>;
    }
  ): QuizSubmission | undefined {
    const deterministicId = `qsub_${quizId}_${studentId}`;
    const allSubs = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    );
    let updatedSub: QuizSubmission | undefined;
    const nextSubs = allSubs.map((item) => {
      if (item.id === deterministicId || (item.quizId === quizId && item.studentId === studentId)) {
        updatedSub = {
          ...item,
          score: gradePatch.score,
          correctCount: gradePatch.correctCount,
          totalQuestions: gradePatch.totalQuestions,
          passed: gradePatch.passed,
          ...(typeof gradePatch.pendingManualReviewCount === 'number'
            ? { pendingManualReviewCount: gradePatch.pendingManualReviewCount }
            : {}),
          ...(gradePatch.manualGrades !== undefined
            ? { manualGrades: gradePatch.manualGrades }
            : {}),
        };
        return updatedSub;
      }
      return item;
    });
    if (updatedSub) {
      this.setItem(STORAGE_KEYS.QUIZ_SUBMISSIONS, nextSubs);
      this.markLocalWrite(updatedSub.id);
      if (updatedSub.passed) {
        this.recordPassedQuiz(studentId, updatedSub.courseId, quizId);
      }
      void SupabaseService.upsertQuizSubmission(updatedSub);
    }
    return updatedSub;
  }

  /**
   * Teacher (Admin / Co-Admin) manual grading or override for a student's Short Question answer.
   * Recalculates authoritative total score, pass/fail, and pending review count, persists locally,
   * and syncs immediately to Supabase (`public.quiz_submissions`).
   */
  static gradeShortQuestionSubmission(
    quiz: Quiz,
    studentId: string,
    questionId: string,
    grade: { status: 'correct' | 'wrong'; note?: string } | null,
    grader: User
  ): QuizSubmission | undefined {
    if (grader.role !== 'admin' && grader.role !== 'co_admin') {
      return undefined;
    }
    const deterministicId = `qsub_${quiz.id}_${studentId}`;
    const allSubs = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    );
    const targetSub = allSubs.find(
      (item) =>
        item.id === deterministicId || (item.quizId === quiz.id && item.studentId === studentId)
    );
    if (!targetSub) return undefined;

    const nextManualGrades: Record<string, ShortAnswerManualGrade> = {
      ...(targetSub.manualGrades || {}),
    };
    if (grade === null) {
      delete nextManualGrades[questionId];
    } else {
      nextManualGrades[questionId] = {
        status: grade.status,
        note: grade.note?.trim() || undefined,
        gradedBy: grader.name,
        gradedAt: this.formatMyanmarDateTime(Date.now(), false),
      };
    }

    const storedQuiz = this.getQuizzes(quiz.courseId).find((q) => q.id === quiz.id) || quiz;
    const evalRes = evaluateQuizSubmission({
      questions: storedQuiz.questions || quiz.questions || [],
      answers: targetSub.answers,
      textAnswers: targetSub.textAnswers,
      manualGrades: nextManualGrades,
      passingScore: storedQuiz.passingScore,
      isDataForm: storedQuiz.itemType === 'data_form',
    });

    const updatedSub: QuizSubmission = {
      ...targetSub,
      manualGrades: Object.keys(nextManualGrades).length > 0 ? nextManualGrades : undefined,
      score: evalRes.score,
      correctCount: evalRes.correctCount,
      totalQuestions: evalRes.totalQuestions,
      passed: evalRes.passed,
      pendingManualReviewCount: evalRes.pendingManualReviewCount,
    };

    this.setItem(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      allSubs.map((item) => (item.id === targetSub.id ? updatedSub : item))
    );
    this.markLocalWrite(updatedSub.id);
    if (updatedSub.passed) {
      this.recordPassedQuiz(studentId, updatedSub.courseId || quiz.courseId, quiz.id);
    }
    void SupabaseService.upsertQuizSubmission(updatedSub);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('quiz-realtime-updated'));
    }
    return updatedSub;
  }

  /**
   * Batch grade multiple students' answers for a single Short Question in 1 click (e.g. identical answer group).
   * Atomically updates localStorage and syncs all affected submissions to Supabase.
   */
  static gradeShortQuestionBatch(
    quiz: Quiz,
    studentIds: string[],
    questionId: string,
    grade: { status: 'correct' | 'wrong'; note?: string } | null,
    grader: User
  ): QuizSubmission[] {
    if (grader.role !== 'admin' && grader.role !== 'co_admin') return [];
    const targetIdSet = new Set(studentIds.filter(Boolean));
    if (targetIdSet.size === 0) return [];

    const allSubs = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    );
    const storedQuiz = this.getQuizzes(quiz.courseId).find((q) => q.id === quiz.id) || quiz;
    const questionsToEval = storedQuiz.questions || quiz.questions || [];
    const nowFormatted = this.formatMyanmarDateTime(Date.now(), false);
    const updatedList: QuizSubmission[] = [];

    const nextAllSubs = allSubs.map((item) => {
      if (item.quizId !== quiz.id || !targetIdSet.has(item.studentId)) {
        return item;
      }
      const nextManualGrades: Record<string, ShortAnswerManualGrade> = {
        ...(item.manualGrades || {}),
      };
      if (grade === null) {
        delete nextManualGrades[questionId];
      } else {
        const existingNote = nextManualGrades[questionId]?.note;
        nextManualGrades[questionId] = {
          status: grade.status,
          note: grade.note !== undefined ? grade.note.trim() || undefined : existingNote,
          gradedBy: grader.name,
          gradedAt: nowFormatted,
        };
      }

      const evalRes = evaluateQuizSubmission({
        questions: questionsToEval,
        answers: item.answers,
        textAnswers: item.textAnswers,
        manualGrades: nextManualGrades,
        passingScore: storedQuiz.passingScore,
        isDataForm: storedQuiz.itemType === 'data_form',
      });

      const updatedSub: QuizSubmission = {
        ...item,
        manualGrades: Object.keys(nextManualGrades).length > 0 ? nextManualGrades : undefined,
        score: evalRes.score,
        correctCount: evalRes.correctCount,
        totalQuestions: evalRes.totalQuestions,
        passed: evalRes.passed,
        pendingManualReviewCount: evalRes.pendingManualReviewCount,
      };
      updatedList.push(updatedSub);
      return updatedSub;
    });

    if (updatedList.length > 0) {
      this.setItem(STORAGE_KEYS.QUIZ_SUBMISSIONS, nextAllSubs);
      updatedList.forEach((sub) => {
        this.markLocalWrite(sub.id);
        if (sub.passed) {
          this.recordPassedQuiz(sub.studentId, sub.courseId || quiz.courseId, quiz.id);
        }
        void SupabaseService.upsertQuizSubmission(sub);
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('quiz-realtime-updated'));
      }
    }
    return updatedList;
  }

  /**
   * 1-Click Teacher Power Action: Adds a valid student answer variant to a Short Question's
   * Accepted Answers list, persists the quiz to Supabase, and re-grades all matching submissions.
   */
  static addAcceptedAnswerAndRegrade(
    quiz: Quiz,
    questionId: string,
    newAcceptedAnswer: string,
    grader: User,
    alsoMarkStudentIds?: string[]
  ): { updatedQuiz: Quiz | null; updatedCount: number } {
    if (grader.role !== 'admin' && grader.role !== 'co_admin') {
      return { updatedQuiz: null, updatedCount: 0 };
    }
    const trimmedAns = newAcceptedAnswer.trim();
    if (!trimmedAns) return { updatedQuiz: null, updatedCount: 0 };

    const quizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
    const existingQuiz = quizzes.find((q) => q.id === quiz.id) || quiz;
    let changed = false;

    const nextQuestions = (existingQuiz.questions || []).map((q) => {
      if (q.id !== questionId) return q;
      const currentAccepted = Array.isArray(q.acceptedAnswers)
        ? q.acceptedAnswers.map((a) => String(a ?? '').trim()).filter(Boolean)
        : [];
      const alreadyExists = currentAccepted.some(
        (a) => a.toLowerCase() === trimmedAns.toLowerCase()
      );
      const mergedAccepted = alreadyExists ? currentAccepted : [...currentAccepted, trimmedAns];
      const nextMode =
        q.shortAnswerMatchMode === 'keywords'
          ? ('keywords' as const)
          : ('exact_flexible' as const);
      changed = true;
      return {
        ...q,
        questionType: 'short_answer' as const,
        acceptedAnswers: mergedAccepted,
        shortAnswerMatchMode: nextMode,
        sampleAnswer: q.sampleAnswer?.trim() ? q.sampleAnswer : mergedAccepted[0] || '',
      };
    });

    if (!changed) return { updatedQuiz: null, updatedCount: 0 };

    const updatedQuiz = this.saveQuiz(
      {
        ...existingQuiz,
        questions: nextQuestions,
      },
      grader
    );

    // Re-evaluate all submissions for this quiz against the updated answer key
    const allSubs = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    );
    const explicitIds = new Set(alsoMarkStudentIds || []);
    const nowFormatted = this.formatMyanmarDateTime(Date.now(), false);
    const changedSubs: QuizSubmission[] = [];

    const nextSubs = allSubs.map((sub) => {
      if (sub.quizId !== quiz.id) return sub;
      const nextManual = { ...(sub.manualGrades || {}) };
      // If teacher previously marked one of these matching students wrong or pending, mark them correct cleanly
      if (explicitIds.has(sub.studentId)) {
        nextManual[questionId] = {
          status: 'correct',
          note: nextManual[questionId]?.note,
          gradedBy: grader.name,
          gradedAt: nowFormatted,
        };
      }

      const evalRes = evaluateQuizSubmission({
        questions: nextQuestions,
        answers: sub.answers,
        textAnswers: sub.textAnswers,
        manualGrades: nextManual,
        passingScore: existingQuiz.passingScore,
        isDataForm: existingQuiz.itemType === 'data_form',
      });

      const updated: QuizSubmission = {
        ...sub,
        manualGrades: Object.keys(nextManual).length > 0 ? nextManual : undefined,
        score: evalRes.score,
        correctCount: evalRes.correctCount,
        totalQuestions: evalRes.totalQuestions,
        passed: evalRes.passed,
        pendingManualReviewCount: evalRes.pendingManualReviewCount,
      };
      if (
        updated.score !== sub.score ||
        updated.correctCount !== sub.correctCount ||
        updated.passed !== sub.passed ||
        (updated.pendingManualReviewCount || 0) !== (sub.pendingManualReviewCount || 0) ||
        explicitIds.has(sub.studentId)
      ) {
        changedSubs.push(updated);
      }
      return updated;
    });

    if (changedSubs.length > 0) {
      this.setItem(STORAGE_KEYS.QUIZ_SUBMISSIONS, nextSubs);
      changedSubs.forEach((sub) => {
        this.markLocalWrite(sub.id);
        if (sub.passed) {
          this.recordPassedQuiz(sub.studentId, sub.courseId || existingQuiz.courseId, quiz.id);
        }
        void SupabaseService.upsertQuizSubmission(sub);
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('quiz-realtime-updated'));
      }
    }

    return { updatedQuiz, updatedCount: changedSubs.length };
  }

  static async retryQuizSubmissionSync(quizId: string, studentId: string): Promise<boolean> {
    const deterministicId = `qsub_${quizId}_${studentId}`;
    const submissions = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    );
    const sub = submissions.find(
      (s) => s.id === deterministicId || (s.quizId === quizId && s.studentId === studentId)
    );
    if (!sub) return false;

    this.setQuizSubmissionSyncState(quizId, 'saving');
    const rpcRes = await SupabaseService.submitQuizAttemptWithRpc({
      quizId: sub.quizId,
      courseId: sub.courseId,
      studentId: sub.studentId,
      studentName: sub.studentName,
      studentUsername: sub.studentUsername,
      answers: sub.answers || {},
      textAnswers: sub.textAnswers,
      manualGrades: sub.manualGrades,
      formResponses: sub.formResponses,
      timeSpentSeconds: sub.timeSpentSeconds,
      startedAtMs: sub.startedAtMs,
      startedAtMmt: sub.startedAtMmt,
      autoSubmittedOnTimeout: sub.autoSubmittedOnTimeout,
      submittedAt: sub.submittedAt,
      submittedAtMs: sub.submittedAtMs || Date.now(),
    });

    if (rpcRes.success) {
      if (rpcRes.reviewQuestions && rpcRes.reviewQuestions.length > 0) {
        this.applyReviewedQuizQuestions(quizId, rpcRes.reviewQuestions);
      }
      const updatedSub: QuizSubmission = {
        ...sub,
        score: typeof rpcRes.score === 'number' ? rpcRes.score : sub.score,
        passed: typeof rpcRes.passed === 'boolean' ? rpcRes.passed : sub.passed,
        correctCount:
          typeof rpcRes.correctCount === 'number' ? rpcRes.correctCount : sub.correctCount,
        totalQuestions:
          typeof rpcRes.totalQuestions === 'number' ? rpcRes.totalQuestions : sub.totalQuestions,
        pendingManualReviewCount:
          typeof rpcRes.pendingManualReviewCount === 'number'
            ? rpcRes.pendingManualReviewCount
            : sub.pendingManualReviewCount,
      };
      const allSubs = this.getItem<QuizSubmission[]>(
        STORAGE_KEYS.QUIZ_SUBMISSIONS,
        INITIAL_QUIZ_SUBMISSIONS
      );
      this.setItem(
        STORAGE_KEYS.QUIZ_SUBMISSIONS,
        allSubs.map((item) => (item.id === sub.id ? updatedSub : item))
      );
      if (updatedSub.passed) {
        this.recordPassedQuiz(sub.studentId, sub.courseId, sub.quizId);
      }
      this.setQuizSubmissionSyncState(quizId, 'saved', undefined, updatedSub);
      return true;
    }

    if (rpcRes.rpcMissing) {
      const fallbackOk = await SupabaseService.upsertQuizSubmission(sub);
      if (fallbackOk) {
        this.setQuizSubmissionSyncState(quizId, 'saved', undefined, sub);
        return true;
      }
    }

    this.setQuizSubmissionSyncState(
      quizId,
      'error',
      rpcRes.error || 'အင်တာနက်လိုင်း နှေးကွေးနေပါသည်။ Retry နှိပ်၍ ပြန်လည်ပေးပို့ပေးပါ။'
    );
    return false;
  }

  static submitQuiz(
    quiz: Quiz,
    answers: Record<string, number>,
    currentUser: User,
    timeSpentSeconds?: number,
    options?: {
      startedAtMs?: number;
      startedAtMmt?: string;
      autoSubmittedOnTimeout?: boolean;
      textAnswers?: Record<string, string>;
    }
  ): {
    submission: QuizSubmission;
    passed: boolean;
    score: number;
    correctCount: number;
    totalQuestions: number;
    syncPromise: Promise<boolean>;
  } {
    const access = this.getCourseById(quiz.courseId, currentUser);
    if (!access.course) {
      throw new Error(access.error || 'Access denied.');
    }

    // Ensure we merge any full answer key stored in STORAGE_KEYS.QUIZZES or reviewedQuizQuestionsMap
    const storedQuiz = this.getQuizzes(quiz.courseId).find((q) => q.id === quiz.id) || quiz;
    const cleanQuestions = (storedQuiz.questions || quiz.questions || []).filter(
      (q) => q && q.id !== '__quiz_meta__'
    );
    const totalQuestions = cleanQuestions.length;
    const deterministicId = `qsub_${quiz.id}_${currentUser.id}`;
    const submissions = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    );
    const deletedSet = new Set(this.getDeletedIds());
    const prevSub = submissions.find(
      (qs) =>
        !deletedSet.has(qs.id) &&
        (qs.id === deterministicId || (qs.quizId === quiz.id && qs.studentId === currentUser.id))
    );

    // Normalize student MCQ answers so every key has a clean 0-based number index
    const normalizedAnswers: Record<string, number> = {};
    if (answers && typeof answers === 'object') {
      Object.entries(answers).forEach(([k, v]) => {
        const parsed = this.normalizeQuizIndex(v);
        if (typeof parsed === 'number') {
          normalizedAnswers[k] = parsed;
        }
      });
    }

    // Normalize Short Question written answers
    const normalizedTextAnswers: Record<string, string> = {};
    if (options?.textAnswers && typeof options.textAnswers === 'object') {
      Object.entries(options.textAnswers).forEach(([k, v]) => {
        const cleaned = String(v ?? '').trim();
        if (cleaned.length > 0) {
          normalizedTextAnswers[k] = cleaned;
        }
      });
    }

    // Security Guard for Students in Official Exam Mode:
    if (currentUser.role === 'student' && quiz.mode !== 'practice') {
      if (
        prevSub &&
        (prevSub.score > 0 ||
          (prevSub.correctCount ?? 0) > 0 ||
          (prevSub.textAnswers && Object.keys(prevSub.textAnswers).length > 0))
      ) {
        return {
          submission: prevSub,
          passed: prevSub.passed,
          score: prevSub.score,
          correctCount: prevSub.correctCount ?? 0,
          totalQuestions: prevSub.totalQuestions ?? totalQuestions,
          syncPromise: Promise.resolve(true),
        };
      }
      if (!prevSub && quiz.isOpen === false && !options?.autoSubmittedOnTimeout) {
        throw new Error('ဤစာမေးပွဲသည် ပိတ်သိမ်းထားပြီးဖြစ်သဖြင့် ဖြေဆိုပေးပို့၍ မရတော့ပါ။');
      }
    }

    // Unified Exam Grading (MCQ + True/False + Short Question Smart Auto-Grade / Keyword / Manual Review)
    const evalRes = evaluateQuizSubmission({
      questions: cleanQuestions,
      answers: normalizedAnswers,
      textAnswers: normalizedTextAnswers,
      passingScore: quiz.passingScore,
      isDataForm: quiz.itemType === 'data_form',
    });

    const correctCount = evalRes.correctCount;
    const score = evalRes.score;
    const passed = evalRes.passed;
    const nowMs = Date.now();

    // Lock or clear student active session
    if (quiz.mode === 'practice') {
      this.clearStudentExamSession(quiz.id, currentUser.id);
    } else {
      this.lockStudentExamSession(quiz.id, currentUser.id);
    }

    // Un-mark deterministicId from deletedIds in case teacher previously reset this student's attempt
    const deletedIds = this.getDeletedIds();
    if (deletedIds.includes(deterministicId)) {
      this.setItem(
        STORAGE_KEYS.DELETED_IDS,
        deletedIds.filter((id) => id !== deterministicId)
      );
    }

    const attemptCount = (prevSub?.attemptCount || 0) + 1;

    const newSub: QuizSubmission = {
      id: deterministicId,
      quizId: quiz.id,
      courseId: quiz.courseId,
      studentId: currentUser.id,
      studentName: currentUser.name,
      studentUsername: currentUser.username,
      score,
      correctCount,
      totalQuestions,
      passed,
      answers: normalizedAnswers,
      textAnswers:
        Object.keys(normalizedTextAnswers).length > 0 ? normalizedTextAnswers : undefined,
      pendingManualReviewCount: evalRes.pendingManualReviewCount,
      timeSpentSeconds,
      startedAtMs: options?.startedAtMs,
      startedAtMmt:
        options?.startedAtMmt ||
        (options?.startedAtMs ? this.formatMyanmarDateTime(options.startedAtMs, true) : undefined),
      autoSubmittedOnTimeout: Boolean(options?.autoSubmittedOnTimeout),
      attemptCount,
      submittedAt: this.formatMyanmarDateTime(nowMs, false),
      submittedAtMs: nowMs,
    };

    const filteredSubs = submissions.filter(
      (qs) => !(qs.quizId === quiz.id && qs.studentId === currentUser.id) && qs.id !== deterministicId
    );
    this.setItem(STORAGE_KEYS.QUIZ_SUBMISSIONS, [newSub, ...filteredSubs]);
    this.markLocalWrite(deterministicId);

    // Phase 4 Server-Side Exam Grading RPC (`public.submit_quiz_attempt`) + Authoritative Short-Answer Sync
    this.setQuizSubmissionSyncState(quiz.id, 'saving');
    const syncPromise = this.retryQuizSubmissionSync(quiz.id, currentUser.id).then((ok) => {
      if (!ok) {
        this.notifyCloudSyncError('စာမေးပွဲအဖြေလွှာ ပေးပို့ခြင်း');
      }
      return ok;
    });

    if (passed) {
      this.recordPassedQuiz(currentUser.id, quiz.courseId, quiz.id);
    }

    return { submission: newSub, passed, score, correctCount, totalQuestions, syncPromise };
  }

  static submitDataForm(
    form: Quiz,
    formResponses: Record<string, string>,
    currentUser: User
  ): QuizSubmission {
    const access = this.getCourseById(form.courseId, currentUser);
    if (!access.course) {
      throw new Error(access.error || 'Access denied.');
    }

    const nowMs = Date.now();
    const deterministicId = `qsub_${form.id}_${currentUser.id}`;
    const submissions = this.getItem<QuizSubmission[]>(
      STORAGE_KEYS.QUIZ_SUBMISSIONS,
      INITIAL_QUIZ_SUBMISSIONS
    );
    const deletedSet = new Set(this.getDeletedIds());
    const prevSub = submissions.find(
      (qs) =>
        !deletedSet.has(qs.id) &&
        (qs.id === deterministicId || (qs.quizId === form.id && qs.studentId === currentUser.id))
    );

    // Security Guard for Students submitting Data Forms:
    if (currentUser.role === 'student') {
      if (form.isOpen === false) {
        throw new Error('ဤ Form သည် ပိတ်သိမ်းထားပြီးဖြစ်သဖြင့် ဖြည့်သွင်းပေးပို့၍ မရတော့ပါ။');
      }
      const tzMode = form.timezoneMode === 'LOCAL' ? 'LOCAL' : 'MMT';
      const openMs = this.parseQuizScheduleMs(form.scheduledOpenAt, tzMode);
      const closeMs = this.parseQuizScheduleMs(form.scheduledCloseAt, tzMode);
      if (!Number.isNaN(openMs) && nowMs < openMs) {
        throw new Error('ဤ Form စတင်ဖွင့်လှစ်မည့် သတ်မှတ်ချိန် မရောက်သေးပါ။');
      }
      if (!Number.isNaN(closeMs) && nowMs >= closeMs) {
        throw new Error('ဤ Form ပိတ်သိမ်းချိန် ကျော်လွန်သွားပြီဖြစ်သဖြင့် ဖြည့်သွင်း၍ မရတော့ပါ။');
      }
      if (prevSub && form.allowStudentEditSubmission === false) {
        throw new Error('ဤ Form သည် တစ်ကြိမ်သာ ပေးပို့ခွင့်ပြုထားပြီး ပြန်လည်ပြင်ဆင်ခွင့် ပိတ်ထားပါသည်။');
      }
    }

    // Un-mark deterministicId from deletedIds if previously deleted
    const deletedIds = this.getDeletedIds();
    if (deletedIds.includes(deterministicId)) {
      this.setItem(
        STORAGE_KEYS.DELETED_IDS,
        deletedIds.filter((id) => id !== deterministicId)
      );
    }

    const attemptCount = (prevSub?.attemptCount || 0) + 1;

    const cleanResponses: Record<string, string> = {};
    Object.entries(formResponses || {}).forEach(([k, v]) => {
      cleanResponses[k] = String(v ?? '').trim();
    });

    const newSub: QuizSubmission = {
      id: deterministicId,
      quizId: form.id,
      courseId: form.courseId,
      studentId: currentUser.id,
      studentName: currentUser.name,
      studentUsername: currentUser.username,
      score: 100,
      correctCount: (form.formFields || []).length,
      totalQuestions: (form.formFields || []).length,
      passed: true,
      answers: {},
      formResponses: cleanResponses,
      attemptCount,
      submittedAt: this.formatMyanmarDateTime(nowMs, false),
      submittedAtMs: nowMs,
    };

    const filteredSubs = submissions.filter(
      (qs) => !(qs.quizId === form.id && qs.studentId === currentUser.id) && qs.id !== deterministicId
    );
    this.setItem(STORAGE_KEYS.QUIZ_SUBMISSIONS, [newSub, ...filteredSubs]);
    this.markLocalWrite(deterministicId);

    try {
      SupabaseService.upsertQuizSubmission(newSub)
        .then((ok) => {
          if (!ok) this.notifyCloudSyncError('Form ပေးပို့ခြင်း');
        })
        .catch((err) => {
          this.notifyCloudSyncError('Form ပေးပို့ခြင်း', err);
        });
    } catch (err) {
      this.notifyCloudSyncError('Form ပေးပို့ခြင်း', err);
    }

    return newSub;
  }

  static async syncQuizzesFromCloud(
    forceRefresh: boolean = false,
    quizId?: string,
    courseId?: string
  ): Promise<boolean> {
    try {
      const loggedUser = this.getCurrentUser();
      const studentFilterId =
        loggedUser && loggedUser.role === 'student' ? loggedUser.id : undefined;

      const [remoteQuizzes, remoteSubs] = await Promise.all([
        SupabaseService.getRemoteQuizzes(forceRefresh, {
          courseId,
          isStudent: Boolean(studentFilterId),
        }),
        SupabaseService.getRemoteQuizSubmissions({
          quizId,
          studentId: studentFilterId,
          forceRefresh,
        }),
      ]);

      let changed = false;
      const deletedSet = new Set(this.getDeletedIds());
      let deletedSetModified = false;

      if (remoteQuizzes !== null) {
        remoteQuizzes.forEach((rq) => {
          if (
            (deletedSet.has(rq.id) || deletedSet.has(rq.courseId)) &&
            !this.isRecentLocalWrite(`del:${rq.id}`, 15_000)
          ) {
            deletedSet.delete(rq.id);
            deletedSet.delete(rq.courseId);
            deletedSetModified = true;
          }
        });

        const localQuizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES).filter(
          (q) => !deletedSet.has(q.id) && !deletedSet.has(q.courseId)
        );
        const prevJson = JSON.stringify(localQuizzes);
        const remoteIds = new Set(remoteQuizzes.map((rq) => rq.id));
        const quizMap = new Map<string, Quiz>();

        localQuizzes.forEach((q) => {
          if (
            remoteIds.has(q.id) ||
            this.isRecentLocalWrite(q.id, 20_000) ||
            this.isRecentLocalWrite(`quiz-open:${q.id}`, 20_000)
          ) {
            quizMap.set(q.id, q);
          }
        });
        remoteQuizzes.forEach((rq) => {
          if (deletedSet.has(rq.id) || deletedSet.has(rq.courseId)) {
            return;
          }
          const existing = quizMap.get(rq.id);
          const isRecentQuizToggle =
            this.isRecentLocalWrite(rq.id, 15_000) ||
            this.isRecentLocalWrite(`quiz-open:${rq.id}`, 15_000);
          const localStatusMs = existing?.statusUpdatedAtMs || 0;
          const remoteStatusMs = rq.statusUpdatedAtMs || 0;
          const useLocalRecent = Boolean(
            existing && isRecentQuizToggle && localStatusMs >= remoteStatusMs
          );
          quizMap.set(rq.id, {
            ...existing,
            ...rq,
            ...(useLocalRecent
              ? {
                  isOpen: existing!.isOpen,
                  scheduledOpenAt: existing!.scheduledOpenAt,
                  scheduledCloseAt: existing!.scheduledCloseAt,
                  statusUpdatedAtMs: Math.max(localStatusMs, remoteStatusMs),
                }
              : {
                  isOpen: rq.isOpen !== false,
                  scheduledOpenAt: rq.scheduledOpenAt,
                  scheduledCloseAt: rq.scheduledCloseAt,
                  statusUpdatedAtMs: Math.max(remoteStatusMs, localStatusMs) || rq.createdAtMs,
                }),
          });
        });

        const merged = Array.from(quizMap.values()).sort(
          (a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0)
        );
        if (JSON.stringify(merged) !== prevJson) {
          this.setItem(STORAGE_KEYS.QUIZZES, merged);
          changed = true;
        }
      }

      if (remoteSubs !== null) {
        remoteSubs.forEach((rs) => {
          if (
            (deletedSet.has(rs.id) || deletedSet.has(rs.quizId)) &&
            !this.isRecentLocalWrite(`del:${rs.id}`, 15_000)
          ) {
            deletedSet.delete(rs.id);
            deletedSet.delete(rs.quizId);
            deletedSetModified = true;
          }
        });

        const localSubs = this.getItem<QuizSubmission[]>(
          STORAGE_KEYS.QUIZ_SUBMISSIONS,
          INITIAL_QUIZ_SUBMISSIONS
        ).filter(
          (s) =>
            !deletedSet.has(s.id) &&
            !deletedSet.has(s.quizId) &&
            (!studentFilterId || s.studentId === studentFilterId)
        );
        const prevSubsJson = JSON.stringify(localSubs);
        const subMap = new Map<string, QuizSubmission>();

        localSubs.forEach((s) => {
          subMap.set(s.id, s);
        });
        remoteSubs.forEach((rs) => {
          if (deletedSet.has(rs.id) || deletedSet.has(rs.quizId)) return;
          if (studentFilterId && rs.studentId !== studentFilterId) return;
          const existing = subMap.get(rs.id);
          if (
            existing &&
            this.isRecentLocalWrite(rs.id, 15_000) &&
            (existing.submittedAtMs || 0) >= (rs.submittedAtMs || 0)
          ) {
            return;
          }
          subMap.set(rs.id, {
            ...existing,
            ...rs,
            courseId: rs.courseId || existing?.courseId || '',
          });
        });

        const mergedSubs = Array.from(subMap.values());

        // Auto-heal any submission that was previously mis-graded as 0 when correctIndex was missing
        const allQuizzesNow = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
        const quizById = new Map<string, Quiz>();
        allQuizzesNow.forEach((qz) => quizById.set(qz.id, qz));

        const healedSubs = mergedSubs.map((sub) => {
          if (sub.formResponses && Object.keys(sub.formResponses).length > 0) {
            return sub;
          }
          const qz = quizById.get(sub.quizId);
          if (!qz || qz.itemType === 'data_form') return sub;
          const cleanQs = (qz.questions || []).filter((q) => q && q.id !== '__quiz_meta__');
          if (cleanQs.length === 0) return sub;

          const evalRes = evaluateQuizSubmission({
            questions: cleanQs,
            answers: sub.answers,
            textAnswers: sub.textAnswers,
            manualGrades: sub.manualGrades,
            passingScore: qz.passingScore || 60,
            isDataForm: false,
          });
          if (!evalRes.hasGradableKey) return sub;

          if (
            sub.score !== evalRes.score ||
            sub.correctCount !== evalRes.correctCount ||
            sub.totalQuestions !== evalRes.totalQuestions ||
            sub.passed !== evalRes.passed ||
            (sub.pendingManualReviewCount ?? 0) !== evalRes.pendingManualReviewCount
          ) {
            const healed: QuizSubmission = {
              ...sub,
              score: evalRes.score,
              correctCount: evalRes.correctCount,
              totalQuestions: evalRes.totalQuestions,
              passed: evalRes.passed,
              pendingManualReviewCount: evalRes.pendingManualReviewCount,
            };
            void SupabaseService.upsertQuizSubmission(healed);
            return healed;
          }
          return sub;
        });

        if (JSON.stringify(healedSubs) !== prevSubsJson) {
          this.setItem(STORAGE_KEYS.QUIZ_SUBMISSIONS, healedSubs);
          changed = true;
        }
      }

      if (deletedSetModified) {
        this.setItem(STORAGE_KEYS.DELETED_IDS, Array.from(deletedSet));
      }

      if (changed && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('quiz-realtime-updated'));
      }

      return changed;
    } catch {
      return false;
    }
  }

  /**
   * 1-Click Full Data Recovery from Supabase:
   * - Clears any stale local `classroom_deleted_ids` so closed Attendance sessions and closed Exams are never hidden
   * - Pulls all Profiles, Courses, Posts, Attendance Sessions, Quizzes, Quiz Submissions, Book Deliveries, and Private Notes from Supabase
   */
  static async forceRestoreAllFromSupabase(): Promise<{
    success: boolean;
    permissionDenied?: boolean;
    message: string;
    counts: {
      users: number;
      courses: number;
      posts: number;
      attendance: number;
      quizzes: number;
      quizSubmissions: number;
    };
  }> {
    try {
      const conn = await SupabaseService.checkConnection();
      if (!conn.connected) {
        return {
          success: false,
          permissionDenied: conn.permissionDenied,
          message: conn.message,
          counts: {
            users: 0,
            courses: 0,
            posts: 0,
            attendance: 0,
            quizzes: 0,
            quizSubmissions: 0,
          },
        };
      }

      // Clear any stale local deletion blacklists so all historical Attendance and Exam records in Supabase become visible
      localStorage.removeItem(STORAGE_KEYS.DELETED_IDS);
      localStorage.removeItem(STORAGE_KEYS.DELETED_USERS_META);
      localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIRMED_ATTENDANCE);
      localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIRMED_POSTS);
      localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIRMED_USERS);
      this.purgedRemoteIds.clear();
      SupabaseService.clearClientCache();

      await this.pullFromSupabase({ force: true, cleanReplace: false });
      await Promise.allSettled([
        this.syncAttendanceFromCloud(true),
        this.syncQuizzesFromCloud(true),
        this.syncBookDeliveriesFromCloud(true),
        this.syncLibraryFromCloud(undefined, true),
        this.syncPrivateNotesFromCloud(true),
      ]);

      const users = this.getAllUsers();
      const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, []);
      const posts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, []);
      const attendance = this.getItem<AttendanceSession[]>(STORAGE_KEYS.ATTENDANCE, []);
      const quizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, []);
      const quizSubmissions = this.getItem<QuizSubmission[]>(STORAGE_KEYS.QUIZ_SUBMISSIONS, []);

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('attendance-realtime-updated'));
        window.dispatchEvent(new CustomEvent('quiz-realtime-updated'));
        window.dispatchEvent(
          new CustomEvent('classroom-realtime-sync', { detail: { kinds: ['all'] } })
        );
      }

      return {
        success: true,
        message: `✅ Supabase မှ Data အားလုံး အောင်မြင်စွာ ပြန်ဆွဲယူပြီးပါပြီ! Attendance (${attendance.length}) ခု၊ Exam/Quiz (${quizzes.length}) ခု၊ Exam ဖြေဆိုမှုမှတ်တမ်း (${quizSubmissions.length}) ခု၊ သင်တန်း (${courses.length}) ခုနှင့် အကောင့် (${users.length}) ခု ပြန်လည်မြင်ရပါပြီ။`,
        counts: {
          users: users.length,
          courses: courses.length,
          posts: posts.length,
          attendance: attendance.length,
          quizzes: quizzes.length,
          quizSubmissions: quizSubmissions.length,
        },
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        message: `Restore Error: ${msg}`,
        counts: {
          users: 0,
          courses: 0,
          posts: 0,
          attendance: 0,
          quizzes: 0,
          quizSubmissions: 0,
        },
      };
    }
  }

  // Progress Tracking & Completion
  static getStudentProgress(studentId: string, courseId: string): StudentProgress {
    const allProgress = this.getItem<StudentProgress[]>(STORAGE_KEYS.PROGRESS, INITIAL_PROGRESS);
    const match = allProgress.find((p) => p.studentId === studentId && p.courseId === courseId);
    if (match) return match;

    const newProg: StudentProgress = {
      studentId,
      courseId,
      completedLessonIds: [],
      completedAssignmentIds: [],
      passedQuizIds: [],
    };
    return newProg;
  }

  static markLessonCompleted(studentId: string, courseId: string, lessonId: string): void {
    const allProgress = this.getItem<StudentProgress[]>(STORAGE_KEYS.PROGRESS, INITIAL_PROGRESS);
    let found = false;
    const updated = allProgress.map((p) => {
      if (p.studentId === studentId && p.courseId === courseId) {
        found = true;
        if (!p.completedLessonIds.includes(lessonId)) {
          return {
            ...p,
            completedLessonIds: [...p.completedLessonIds, lessonId],
          };
        }
      }
      return p;
    });

    if (!found) {
      updated.push({
        studentId,
        courseId,
        completedLessonIds: [lessonId],
        completedAssignmentIds: [],
        passedQuizIds: [],
      });
    }

    this.setItem(STORAGE_KEYS.PROGRESS, updated);
  }

  static recordCompletedAssignment(studentId: string, courseId: string, assignmentId: string): void {
    const allProgress = this.getItem<StudentProgress[]>(STORAGE_KEYS.PROGRESS, INITIAL_PROGRESS);
    let found = false;
    const updated = allProgress.map((p) => {
      if (p.studentId === studentId && p.courseId === courseId) {
        found = true;
        if (!p.completedAssignmentIds.includes(assignmentId)) {
          return {
            ...p,
            completedAssignmentIds: [...p.completedAssignmentIds, assignmentId],
          };
        }
      }
      return p;
    });

    if (!found) {
      updated.push({
        studentId,
        courseId,
        completedLessonIds: [],
        completedAssignmentIds: [assignmentId],
        passedQuizIds: [],
      });
    }

    this.setItem(STORAGE_KEYS.PROGRESS, updated);
  }

  static recordPassedQuiz(studentId: string, courseId: string, quizId: string): void {
    const allProgress = this.getItem<StudentProgress[]>(STORAGE_KEYS.PROGRESS, INITIAL_PROGRESS);
    let found = false;
    const updated = allProgress.map((p) => {
      if (p.studentId === studentId && p.courseId === courseId) {
        found = true;
        if (!p.passedQuizIds.includes(quizId)) {
          return {
            ...p,
            passedQuizIds: [...p.passedQuizIds, quizId],
          };
        }
      }
      return p;
    });

    if (!found) {
      updated.push({
        studentId,
        courseId,
        completedLessonIds: [],
        completedAssignmentIds: [],
        passedQuizIds: [quizId],
      });
    }

    this.setItem(STORAGE_KEYS.PROGRESS, updated);
  }

  static issueCertificate(student: User, course: Course): CertificateData {
    const certId = `CERT-EDU-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const attStats = this.getStudentAttendanceStats(course.id, student.id);
    const cert: CertificateData = {
      certificateId: certId,
      courseId: course.id,
      courseTitle: course.title,
      courseCode: course.code,
      studentId: student.id,
      studentName: student.name,
      issuedAt: new Date().toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      }),
      gradeAverage: 95,
      attendancePercentage: attStats.percentage,
      verificationUrl: `https://www.swanarhclassroom.online/verify/${certId}`,
      instructorSignature: `${course.instructorName} (Lead Faculty)`,
    };

    const allProgress = this.getItem<StudentProgress[]>(STORAGE_KEYS.PROGRESS, INITIAL_PROGRESS);
    let found = false;
    const updated = allProgress.map((p) => {
      if (p.studentId === student.id && p.courseId === course.id) {
        found = true;
        return {
          ...p,
          certificate: cert,
        };
      }
      return p;
    });

    if (!found) {
      updated.push({
        studentId: student.id,
        courseId: course.id,
        completedLessonIds: [],
        completedAssignmentIds: [],
        passedQuizIds: [],
        certificate: cert,
      });
    }

    this.setItem(STORAGE_KEYS.PROGRESS, updated);

    // Notify student
    this.addNotification({
      userId: student.id,
      courseId: course.id,
      courseTitle: course.title,
      title: 'Certificate Issued!',
      message: `Your official completion certificate (${certId}) with ${attStats.percentage}% attendance is ready for download.`,
      type: 'certificate',
    });

    return cert;
  }

  // Student Attendance & Daily Check-in System
  static getAttendanceSessions(courseId?: string): AttendanceSession[] {
    const loggedUser = this.getCurrentUser();
    const isStudent = loggedUser?.role === 'student';
    const deletedSet = new Set(this.getDeletedIds());
    const nowMs = getServerSyncedNowMs();
    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    ).filter(
      (s) =>
        (isStudent && computeAttendanceLifecycle(s, nowMs).isEffectivelyOpen) ||
        (!deletedSet.has(s.id) && !deletedSet.has(s.courseId))
    );
    const filtered = courseId ? sessions.filter((s) => s.courseId === courseId) : sessions;
    const rankOf = (s: AttendanceSession) => {
      const lc = computeAttendanceLifecycle(s, nowMs);
      if (lc.isEffectivelyOpen) return 2;
      if (lc.isScheduled) return 1;
      return 0;
    };
    return filtered.sort(
      (a, b) =>
        rankOf(b) - rankOf(a) ||
        b.date.localeCompare(a.date) ||
        (b.statusUpdatedAtMs || 0) - (a.statusUpdatedAtMs || 0) ||
        b.id.localeCompare(a.id)
    );
  }

  static getAttendanceSessionByPostId(postId: string): AttendanceSession | undefined {
    if (!postId) return undefined;
    const deletedSet = new Set(this.getDeletedIds());
    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    return sessions.find(
      (s) =>
        s.linkedPostId === postId &&
        !deletedSet.has(s.id) &&
        !deletedSet.has(s.courseId)
    );
  }

  /**
   * Creates or updates (in-place, zero duplicates) the auto-managed MMT attendance session
   * linked to a Classroom Post / Zoom announcement.
   */
  static syncAutoAttendanceForPost(
    post: CoursePost,
    config: {
      enabled: boolean;
      opensAtIso?: string;
      durationMinutes?: number;
    },
    actorUser: User
  ): AttendanceSession | null {
    if (actorUser.role !== 'admin' && actorUser.role !== 'co_admin') {
      return null;
    }

    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const existing = sessions.find((s) => s.linkedPostId === post.id);
    const maxExistingStatusMs = sessions.reduce(
      (max, s) => Math.max(max, s.statusUpdatedAtMs || 0),
      0
    );
    const nowMs = Math.max(Date.now(), maxExistingStatusMs + 1000);

    if (!config.enabled) {
      // Never delete historical attendance records; if a linked auto session exists, simply mark it manuallyClosed
      if (!existing) return null;
      const closedExisting: AttendanceSession = {
        ...existing,
        isOpen: false,
        manuallyClosed: true,
        statusUpdatedAtMs: nowMs,
      };
      const nextSessions = sessions.map((s) => (s.id === existing.id ? closedExisting : s));
      this.markLocalWrite(closedExisting.id);
      this.markLocalWrite(`att-open:${closedExisting.id}`);
      this.setItem(STORAGE_KEYS.ATTENDANCE, nextSessions);
      this.attendanceStatsCache.clear();
      try {
        SupabaseService.notifyRealtimePeers('attendance', {
          attendancePatches: [
            {
              type: 'session_upsert',
              sessionId: closedExisting.id,
              courseId: closedExisting.courseId,
              session: closedExisting,
              statusUpdatedAtMs: nowMs,
            },
          ],
        });
        SupabaseService.upsertAttendanceSession(closedExisting, { force: true }).catch(() => {});
      } catch {
        // ignore
      }
      return closedExisting;
    }

    const opensAtIso = config.opensAtIso;
    if (!opensAtIso) return null;
    const durationMinutes = Math.max(
      15,
      Math.round(config.durationMinutes || DEFAULT_AUTO_ATTENDANCE_DURATION_MINUTES)
    );
    const closesAtIso = addMinutesToUtcIso(opensAtIso, durationMinutes);
    const mmtParts = utcIsoToMmtParts(opensAtIso);
    if (!closesAtIso || !mmtParts) return null;

    const cleanTitle = (post.title || '').trim() || `Class Attendance (${mmtParts.displayDate})`;

    let targetSession: AttendanceSession;
    let nextSessions: AttendanceSession[];

    if (existing) {
      // Update existing linked session IN PLACE (prevents duplicate attendance sessions on post edit)
      const { records: mergedRecords } = this.buildAutoExcusedRecordsForDate(
        post.courseId,
        mmtParts.date,
        existing.records || {}
      );
      targetSession = {
        ...existing,
        courseId: post.courseId,
        date: mmtParts.date,
        displayDate: mmtParts.displayDate,
        title: cleanTitle,
        linkedPostId: post.id,
        opensAt: opensAtIso,
        closesAt: closesAtIso,
        autoManaged: true,
        manuallyClosed: false,
        isOpen: false,
        statusUpdatedAtMs: nowMs,
        records: mergedRecords,
      };
      nextSessions = sessions.map((s) => (s.id === existing.id ? targetSession : s));
    } else {
      const { records: autoExcusedRecords } = this.buildAutoExcusedRecordsForDate(
        post.courseId,
        mmtParts.date,
        {}
      );
      targetSession = {
        id: `att-auto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        courseId: post.courseId,
        date: mmtParts.date,
        displayDate: mmtParts.displayDate,
        title: cleanTitle,
        isOpen: false,
        openedBy: actorUser.name,
        createdAt: mmtParts.displayTime + ' MMT',
        statusUpdatedAtMs: nowMs,
        records: autoExcusedRecords,
        linkedPostId: post.id,
        opensAt: opensAtIso,
        closesAt: closesAtIso,
        autoManaged: true,
        manuallyClosed: false,
      };
      nextSessions = [targetSession, ...sessions];
    }

    this.markLocalWrite(targetSession.id);
    this.markLocalWrite(`att-open:${targetSession.id}`);
    this.setItem(STORAGE_KEYS.ATTENDANCE, nextSessions);
    this.attendanceStatsCache.clear();

    try {
      SupabaseService.notifyRealtimePeers('attendance', {
        attendancePatches: [
          {
            type: 'session_upsert',
            sessionId: targetSession.id,
            courseId: targetSession.courseId,
            session: targetSession,
            statusUpdatedAtMs: nowMs,
          },
        ],
      });
      SupabaseService.upsertAttendanceSession(targetSession, { force: true })
        .then((ok) => {
          if (ok) {
            this.markAttendanceCloudConfirmed(targetSession.id);
          } else {
            this.notifyCloudSyncError('Auto-Attendance အချိန်ဇယား သိမ်းဆည်းခြင်း');
          }
        })
        .catch((err) => {
          this.notifyCloudSyncError('Auto-Attendance အချိန်ဇယား သိမ်းဆည်းခြင်း', err);
        });
    } catch (err) {
      this.notifyCloudSyncError('Auto-Attendance အချိန်ဇယား သိမ်းဆည်းခြင်း', err);
    }

    return targetSession;
  }

  /**
   * 1-click Admin/Co-Admin manual override: immediately closes an auto-managed attendance session.
   */
  static closeAutoAttendanceNow(
    sessionId: string,
    actorUser?: User
  ): AttendanceSession | null {
    const currentLogged = actorUser || this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return null;
    }

    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const maxExistingStatusMs = sessions.reduce(
      (max, s) => Math.max(max, s.statusUpdatedAtMs || 0),
      0
    );
    const nowMs = Math.max(Date.now(), maxExistingStatusMs + 1000);
    let updatedSession: AttendanceSession | null = null;

    const updated = sessions.map((s) => {
      if (s.id === sessionId) {
        const { records: mergedRecords } = this.buildAutoExcusedRecordsForDate(
          s.courseId,
          s.date,
          s.records || {}
        );
        updatedSession = {
          ...s,
          isOpen: false,
          manuallyClosed: true,
          statusUpdatedAtMs: nowMs,
          records: mergedRecords,
        };
        return updatedSession;
      }
      return s;
    });

    if (!updatedSession) return null;

    const closedTarget = updatedSession as AttendanceSession;
    this.markLocalWrite(closedTarget.id);
    this.markLocalWrite(`att-open:${closedTarget.id}`);
    this.setItem(STORAGE_KEYS.ATTENDANCE, updated);
    this.attendanceStatsCache.clear();

    try {
      SupabaseService.notifyRealtimePeers('attendance', {
        attendancePatches: [
          {
            type: 'session_upsert',
            sessionId: closedTarget.id,
            courseId: closedTarget.courseId,
            session: closedTarget,
            statusUpdatedAtMs: nowMs,
          },
        ],
      });
      SupabaseService.upsertAttendanceSession(closedTarget, { force: true })
        .then((ok) => {
          if (ok) this.markAttendanceCloudConfirmed(closedTarget.id);
        })
        .catch(() => {});
    } catch {
      // ignore
    }

    return closedTarget;
  }

  /**
   * 1-click Admin/Co-Admin manual override: extends an auto-managed attendance session by +N minutes (default +30m).
   * If the session had already auto-closed or been closed manually, extends from current server time and reopens smoothly.
   */
  static extendAutoAttendance(
    sessionId: string,
    extraMinutes: number = 30,
    actorUser?: User
  ): AttendanceSession | null {
    const currentLogged = actorUser || this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return null;
    }

    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const maxExistingStatusMs = sessions.reduce(
      (max, s) => Math.max(max, s.statusUpdatedAtMs || 0),
      0
    );
    const nowMs = Math.max(Date.now(), maxExistingStatusMs + 1000);
    const serverNowMs = getServerSyncedNowMs();
    let updatedSession: AttendanceSession | null = null;

    const updated = sessions.map((s) => {
      if (s.id === sessionId) {
        const existingCloseMs = s.closesAt ? Date.parse(s.closesAt) : NaN;
        const baseMs =
          Number.isFinite(existingCloseMs) && existingCloseMs > serverNowMs
            ? existingCloseMs
            : serverNowMs;
        const nextClosesAtIso = new Date(baseMs + Math.max(5, extraMinutes) * 60_000).toISOString();
        const existingOpenMs = s.opensAt ? Date.parse(s.opensAt) : NaN;
        const nextOpensAtIso =
          Number.isFinite(existingOpenMs) ? s.opensAt! : new Date(serverNowMs).toISOString();

        updatedSession = {
          ...s,
          autoManaged: true,
          opensAt: nextOpensAtIso,
          closesAt: nextClosesAtIso,
          manuallyClosed: false,
          isOpen: false,
          statusUpdatedAtMs: nowMs,
        };
        return updatedSession;
      }
      return s;
    });

    if (!updatedSession) return null;

    const extendedTarget = updatedSession as AttendanceSession;
    this.markLocalWrite(extendedTarget.id);
    this.markLocalWrite(`att-open:${extendedTarget.id}`);
    this.setItem(STORAGE_KEYS.ATTENDANCE, updated);
    this.attendanceStatsCache.clear();

    try {
      SupabaseService.notifyRealtimePeers('attendance', {
        attendancePatches: [
          {
            type: 'session_upsert',
            sessionId: extendedTarget.id,
            courseId: extendedTarget.courseId,
            session: extendedTarget,
            statusUpdatedAtMs: nowMs,
          },
        ],
      });
      SupabaseService.upsertAttendanceSession(extendedTarget, { force: true })
        .then((ok) => {
          if (ok) this.markAttendanceCloudConfirmed(extendedTarget.id);
        })
        .catch(() => {});
    } catch {
      // ignore
    }

    return extendedTarget;
  }

  /**
   * Converts a timestamp in ms to local YYYY-MM-DD string.
   */
  private static getLocalIsoDateFromMs(ms?: number): string {
    if (!ms || isNaN(ms)) return '';
    const d = new Date(ms);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  /**
   * Returns all Leave Requests (category === 'leave_request') for a specific course and date (YYYY-MM-DD).
   */
  static getLeaveRequestsForCourseDate(courseId: string, date: string): PrivateNote[] {
    if (!courseId || !date) return [];
    const targetDate = date.trim();
    const deletedSet = new Set(this.getDeletedIds());
    const allNotes = this.getItem<PrivateNote[]>(STORAGE_KEYS.PRIVATE_NOTES, []).filter(
      (n) =>
        n &&
        n.id &&
        n.courseId === courseId &&
        n.category === 'leave_request' &&
        !deletedSet.has(n.id) &&
        !deletedSet.has(n.courseId) &&
        !deletedSet.has(n.studentId)
    );
    return allNotes.filter((n) => {
      const noteDate = (n.leaveDate || '').trim() || this.getLocalIsoDateFromMs(n.createdAtMs);
      return noteDate === targetDate;
    });
  }

  /**
   * Returns all PENDING (unanswered) Leave Requests for a specific course and date (YYYY-MM-DD).
   * Admin / Co-Admin MUST Approve or Reject these before closing or re-opening Attendance for that date.
   */
  static getPendingLeaveRequestsForDate(courseId: string, date: string): PrivateNote[] {
    return this.getLeaveRequestsForCourseDate(courseId, date).filter(
      (n) => n.status === 'pending'
    );
  }

  /**
   * Returns all APPROVED Leave Requests for a specific course and date (YYYY-MM-DD).
   * Students with approved leave requests are automatically marked 'excused' when Attendance is opened.
   */
  static getApprovedLeaveRequestsForDate(courseId: string, date: string): PrivateNote[] {
    return this.getLeaveRequestsForCourseDate(courseId, date).filter(
      (n) => n.status === 'approved'
    );
  }

  /**
   * Builds updated AttendanceRecord map with auto-excused entries for any student who has
   * an approved leave request for `(courseId, date)`.
   */
  static buildAutoExcusedRecordsForDate(
    courseId: string,
    date: string,
    existingRecords: Record<string, AttendanceRecord> = {}
  ): { records: Record<string, AttendanceRecord>; addedCount: number } {
    const approvedLeaves = this.getApprovedLeaveRequestsForDate(courseId, date);
    if (approvedLeaves.length === 0) {
      return { records: { ...existingRecords }, addedCount: 0 };
    }
    const nextRecords: Record<string, AttendanceRecord> = { ...existingRecords };
    let addedCount = 0;
    const nowMs = Date.now();
    const fallbackTime = this.formatCheckInTimestamp(new Date(nowMs));

    for (const leaveNote of approvedLeaves) {
      const prev = nextRecords[leaveNote.studentId];
      // Do not overwrite if student already has an excused, present, or late record
      if (prev && (prev.status === 'excused' || prev.status === 'present' || prev.status === 'late')) {
        continue;
      }
      nextRecords[leaveNote.studentId] = {
        studentId: leaveNote.studentId,
        studentName: leaveNote.studentName,
        status: 'excused',
        checkedInAt: leaveNote.repliedAt || fallbackTime,
        checkedInAtMs: leaveNote.repliedAtMs || leaveNote.updatedAtMs || nowMs,
        checkedInBy: 'instructor',
        note: `ခွင့်တိုင်ကြားစာ ခွင့်ပြုပြီး (${leaveNote.repliedByName || 'Instructor'})`,
      };
      addedCount++;
    }
    return { records: nextRecords, addedCount };
  }

  /**
   * Synchronizes all locally stored approved leave requests into matching local Attendance Sessions
   * without triggering extra network traffic.
   */
  static syncApprovedLeavesIntoLocalAttendance(): boolean {
    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    let anyChanged = false;
    const updated = sessions.map((sess) => {
      const { records, addedCount } = this.buildAutoExcusedRecordsForDate(
        sess.courseId,
        sess.date,
        sess.records || {}
      );
      if (addedCount > 0) {
        anyChanged = true;
        return {
          ...sess,
          records,
        };
      }
      return sess;
    });
    if (anyChanged) {
      this.setItem(STORAGE_KEYS.ATTENDANCE, updated);
    }
    return anyChanged;
  }

  /**
   * Checks whether an Attendance Session can be closed or re-opened.
   * Blocks closing or re-opening if there are pending (unanswered) student leave requests for that session's date.
   */
  static checkCanToggleAttendanceSession(sessionId: string): {
    allowed: boolean;
    session?: AttendanceSession;
    pendingLeaves: PrivateNote[];
    error?: string;
  } {
    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) {
      return { allowed: false, pendingLeaves: [], error: 'Attendance session မတွေ့ရှိပါ။' };
    }
    const pendingLeaves = this.getPendingLeaveRequestsForDate(session.courseId, session.date);
    if (pendingLeaves.length > 0) {
      const names = pendingLeaves.map((p) => p.studentName).join('၊ ');
      return {
        allowed: false,
        session,
        pendingLeaves,
        error: `⚠️ ဤနေ့ (${session.displayDate}) အတွက် ကျောင်းသား (${names}) တင်ပြထားသော ခွင့်တိုင်ကြားစာ (${pendingLeaves.length} စောင်) ကို Approve သို့မဟုတ် Reject မလုပ်ရသေးပါ။ ခွင့်တိုင်စာကို အရင် Approve သို့မဟုတ် Reject လုပ်ပြီးမှသာ Attendance ပိတ်ခွင့် နှင့် ပြန်ဖွင့်ခွင့် ရရှိပါမည်။`,
      };
    }
    return { allowed: true, session, pendingLeaves: [] };
  }

  /**
   * Checks whether all open Attendance Sessions for a course can be closed.
   */
  static checkCanCloseCourseAttendance(courseId: string): {
    allowed: boolean;
    pendingLeaves: PrivateNote[];
    error?: string;
  } {
    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    ).filter((s) => s.courseId === courseId && computeAttendanceLifecycle(s).isEffectivelyOpen);

    const pendingMap = new Map<string, PrivateNote>();
    for (const sess of sessions) {
      const pending = this.getPendingLeaveRequestsForDate(courseId, sess.date);
      pending.forEach((p) => pendingMap.set(p.id, p));
    }
    const pendingLeaves = Array.from(pendingMap.values());
    if (pendingLeaves.length > 0) {
      const names = pendingLeaves.map((p) => p.studentName).join('၊ ');
      return {
        allowed: false,
        pendingLeaves,
        error: `⚠️ ကျောင်းသား (${names}) တင်ပြထားသော ခွင့်တိုင်ကြားစာ (${pendingLeaves.length} စောင်) ကို Approve သို့မဟုတ် Reject မလုပ်ရသေးပါ။ ခွင့်တိုင်စာကို အရင် Approve သို့မဟုတ် Reject လုပ်ပြီးမှသာ Attendance ပိတ်ခွင့် ရရှိပါမည်။`,
      };
    }
    return { allowed: true, pendingLeaves: [] };
  }

  static createAttendanceSession(
    courseId: string,
    title: string,
    date: string,
    isOpen: boolean,
    currentUser: User,
    autoSchedule?: { opensAt: string; closesAt: string }
  ): AttendanceSession {
    if (currentUser.role !== 'admin' && currentUser.role !== 'co_admin') {
      throw new Error('Unauthorized: Only Admin or Co-Admin can create attendance sessions.');
    }
    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const parsedDate = new Date(date + 'T00:00:00');
    const displayDate = isNaN(parsedDate.getTime())
      ? date
      : parsedDate.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });

    const maxExistingStatusMs = sessions.reduce(
      (max, s) => Math.max(max, s.statusUpdatedAtMs || 0),
      0
    );
    const nowMs = Math.max(Date.now(), maxExistingStatusMs + 1000);

    // Automatically pre-populate 'excused' records for any students who have advance approved leave requests for this date!
    const { records: autoExcusedRecords, addedCount: autoExcusedCount } =
      this.buildAutoExcusedRecordsForDate(courseId, date, {});

    const isAutoManaged = Boolean(autoSchedule?.opensAt && autoSchedule?.closesAt);

    const newSession: AttendanceSession = {
      id: `att-sess-${Date.now()}`,
      courseId,
      date,
      displayDate,
      title: title.trim() || `Daily Class Check-in (${displayDate})`,
      isOpen: isAutoManaged ? false : isOpen,
      openedBy: currentUser.name,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      statusUpdatedAtMs: nowMs,
      records: autoExcusedRecords,
      ...(isAutoManaged
        ? {
            autoManaged: true,
            manuallyClosed: false,
            opensAt: autoSchedule!.opensAt,
            closesAt: autoSchedule!.closesAt,
          }
        : {}),
    };
    if (isAutoManaged) {
      newSession.isOpen = computeAttendanceLifecycle(
        newSession,
        getServerSyncedNowMs()
      ).isEffectivelyOpen;
    }

    // If creating a new OPEN manual session for this course, automatically close any previous open MANUAL sessions
    // (leave scheduled/auto-managed Zoom attendance sessions untouched!)
    const autoClosedSessions: AttendanceSession[] = [];
    const updatedExisting = sessions.map((s) => {
      if (!isAutoManaged && isOpen && s.courseId === courseId && s.isOpen && !s.autoManaged) {
        const closedOld: AttendanceSession = {
          ...s,
          isOpen: false,
          statusUpdatedAtMs: nowMs,
        };
        this.markLocalWrite(closedOld.id);
        this.markLocalWrite(`att-open:${closedOld.id}`);
        autoClosedSessions.push(closedOld);
        return closedOld;
      }
      return s;
    });

    this.markLocalWrite(newSession.id);
    this.markLocalWrite(`att-open:${newSession.id}`);
    if (autoExcusedCount > 0) {
      Object.keys(autoExcusedRecords).forEach((stuId) => {
        this.markLocalWrite(`att-rec:${newSession.id}:${stuId}`);
      });
    }
    this.setItem(STORAGE_KEYS.ATTENDANCE, [newSession, ...updatedExisting]);

    try {
      // Broadcast immediately so other Admin computers & Student devices see the new session in <150ms
      SupabaseService.notifyRealtimePeers('attendance', {
        attendancePatches: [
          ...autoClosedSessions.map((oldSess) => ({
            type: 'session_upsert' as const,
            sessionId: oldSess.id,
            courseId: oldSess.courseId,
            session: oldSess,
            statusUpdatedAtMs: nowMs,
          })),
          {
            type: 'session_upsert' as const,
            sessionId: newSession.id,
            courseId: newSession.courseId,
            session: newSession,
            statusUpdatedAtMs: nowMs,
          },
        ],
      });

      // Sequence old session closes first (without bulk course update), then upsert the newly opened session
      // so oldSess and newSession NEVER race in Supabase!
      (async () => {
        for (const oldSess of autoClosedSessions) {
          await SupabaseService.upsertAttendanceSession(oldSess, {
            force: true,
            onlyUpdateOpenState: false,
          }).catch((err) => {
            this.notifyCloudSyncError('Attendance Session ပိတ်ခြင်း', err);
            return false;
          });
        }
        const ok = await SupabaseService.upsertAttendanceSession(newSession, {
          force: true,
          onlyUpdateOpenState: !isAutoManaged && Boolean(isOpen),
        }).catch((err) => {
          this.notifyCloudSyncError('Attendance Session အသစ်ဖွင့်ခြင်း', err);
          return false;
        });
        if (ok) {
          this.markAttendanceCloudConfirmed(newSession.id);
        } else {
          this.notifyCloudSyncError('Attendance Session အသစ်ဖွင့်ခြင်း');
        }
      })();
    } catch (err) {
      this.notifyCloudSyncError('Attendance Session အသစ်ဖွင့်ခြင်း', err);
    }

    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const course = allCourses.find((c) => c.id === courseId);
    this.recordAuditLog({
      actor: currentUser,
      category: 'academic',
      actionCode: 'ATTENDANCE_SESSION_CREATED',
      actionLabel: 'Attendance Session အသစ်ဖွင့်ခြင်း (Attendance Created)',
      severity: 'info',
      targetType: 'attendance',
      targetId: newSession.id,
      targetName: newSession.title,
      courseId: course?.id || courseId,
      courseCode: course?.code,
      courseTitle: course?.title,
      summary: `"${course ? `${course.code} — ${course.title}` : courseId}" အတန်းအတွက် "${newSession.title}" (${displayDate}) Attendance Session ဖွင့်လှစ်ခဲ့ပါသည်။${
        autoExcusedCount > 0
          ? ` (ကြိုတင်ခွင့်ပြုပြီးသော ကျောင်းသား ${autoExcusedCount} ဦးအား အလိုအလျောက် Excused သတ်မှတ်ပေးပြီး)`
          : ''
      }`,
    });

    return newSession;
  }

  static toggleAttendanceSessionOpen(
    sessionId: string,
    isOpen: boolean,
    actorUser?: User
  ): AttendanceSession | null {
    const currentLogged = actorUser || this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return null;
    }

    // Block closing or re-opening if there are pending leave requests for this session's date!
    const toggleCheck = this.checkCanToggleAttendanceSession(sessionId);
    if (!toggleCheck.allowed) {
      return null;
    }

    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const targetCourseId = sessions.find((s) => s.id === sessionId)?.courseId;
    const maxExistingStatusMs = sessions.reduce(
      (max, s) => Math.max(max, s.statusUpdatedAtMs || 0),
      0
    );
    const nowMs = Math.max(Date.now(), maxExistingStatusMs + 1000);
    let updatedSession: AttendanceSession | null = null;
    let addedAutoExcusedCount = 0;
    const otherModifiedSessions: AttendanceSession[] = [];

    const updated = sessions.map((s) => {
      if (s.id === sessionId) {
        const { records: mergedRecords, addedCount } = this.buildAutoExcusedRecordsForDate(
          s.courseId,
          s.date,
          s.records || {}
        );
        addedAutoExcusedCount = addedCount;
        updatedSession = {
          ...s,
          isOpen,
          statusUpdatedAtMs: nowMs,
          records: mergedRecords,
        };
        return updatedSession;
      }
      // When opening/closing a MANUAL session, close any other lingering open MANUAL sessions in the same course
      // (do NOT interfere with auto-managed scheduled sessions)
      if (targetCourseId && s.courseId === targetCourseId && s.isOpen && !s.autoManaged) {
        const closedOther: AttendanceSession = {
          ...s,
          isOpen: false,
          statusUpdatedAtMs: nowMs,
        };
        this.markLocalWrite(closedOther.id);
        this.markLocalWrite(`att-open:${closedOther.id}`);
        otherModifiedSessions.push(closedOther);
        return closedOther;
      }
      return s;
    });

    this.markLocalWrite(sessionId);
    this.markLocalWrite(`att-open:${sessionId}`);
    this.setItem(STORAGE_KEYS.ATTENDANCE, updated);

    if (updatedSession) {
      const targetSess = updatedSession as AttendanceSession;
      try {
        SupabaseService.notifyRealtimePeers('attendance', {
          attendancePatches: [
            ...otherModifiedSessions.map((otherSess) => ({
              type: 'session_upsert' as const,
              sessionId: otherSess.id,
              courseId: otherSess.courseId,
              session: otherSess,
              statusUpdatedAtMs: nowMs,
            })),
            {
              type: 'session_upsert' as const,
              sessionId: targetSess.id,
              courseId: targetSess.courseId,
              session: targetSess,
              statusUpdatedAtMs: nowMs,
            },
          ],
        });

        (async () => {
          for (const otherSess of otherModifiedSessions) {
            await SupabaseService.upsertAttendanceSession(otherSess, {
              force: true,
              onlyUpdateOpenState: false,
            }).catch((err) => {
              this.notifyCloudSyncError('Attendance Session ပြောင်းလဲခြင်း', err);
              return false;
            });
          }
          const ok = await SupabaseService.upsertAttendanceSession(targetSess, {
            force: true,
            onlyUpdateOpenState: Boolean(isOpen),
          }).catch((err) => {
            this.notifyCloudSyncError('Attendance Session ပြောင်းလဲခြင်း', err);
            return false;
          });
          if (ok) {
            this.markAttendanceCloudConfirmed(targetSess.id);
          } else {
            this.notifyCloudSyncError('Attendance Session ပြောင်းလဲခြင်း');
          }
        })();
      } catch (err) {
        this.notifyCloudSyncError('Attendance Session ပြောင်းလဲခြင်း', err);
      }
      const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
      const course = allCourses.find((c) => c.id === targetSess.courseId);
      this.recordAuditLog({
        actor: currentLogged,
        category: 'academic',
        actionCode: isOpen ? 'ATTENDANCE_OPENED' : 'ATTENDANCE_CLOSED',
        actionLabel: isOpen
          ? 'Attendance ပြန်ဖွင့်ခြင်း (Attendance Opened)'
          : 'Attendance ပိတ်ခြင်း (Attendance Closed)',
        severity: 'info',
        targetType: 'attendance',
        targetId: targetSess.id,
        targetName: targetSess.title,
        courseId: course?.id || targetSess.courseId,
        courseCode: course?.code,
        courseTitle: course?.title,
        summary: `"${targetSess.title}" (${targetSess.displayDate}) Attendance Session ကို ${
          isOpen ? 'ဖွင့်လှစ် (Open)' : 'ပိတ်သိမ်း (Closed)'
        } ခဲ့ပါသည်။`,
      });
    }
    return updatedSession;
  }

  /**
   * Closes ALL open attendance sessions for a given courseId across local storage and Supabase SQL database.
   * Returns 0 if blocked by pending leave requests for an open session's date.
   */
  static closeAllOpenAttendanceForCourse(courseId: string, actorUser?: User): number {
    const currentLogged = actorUser || this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return 0;
    }

    const closeCheck = this.checkCanCloseCourseAttendance(courseId);
    if (!closeCheck.allowed) {
      return 0;
    }

    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const maxExistingStatusMs = sessions.reduce(
      (max, s) => Math.max(max, s.statusUpdatedAtMs || 0),
      0
    );
    const nowMs = Math.max(Date.now(), maxExistingStatusMs + 1000);
    const closedList: AttendanceSession[] = [];
    const updated = sessions.map((s) => {
      if (s.courseId === courseId && computeAttendanceLifecycle(s).isEffectivelyOpen) {
        const { records: mergedRecords } = this.buildAutoExcusedRecordsForDate(
          s.courseId,
          s.date,
          s.records || {}
        );
        const nextSess: AttendanceSession = {
          ...s,
          isOpen: false,
          ...(s.autoManaged ? { manuallyClosed: true } : {}),
          statusUpdatedAtMs: nowMs,
          records: mergedRecords,
        };
        this.markLocalWrite(nextSess.id);
        this.markLocalWrite(`att-open:${nextSess.id}`);
        closedList.push(nextSess);
        return nextSess;
      }
      return s;
    });

    if (closedList.length > 0) {
      this.setItem(STORAGE_KEYS.ATTENDANCE, updated);
      try {
        SupabaseService.notifyRealtimePeers('attendance', {
          attendancePatches: [
            {
              type: 'session_close_all',
              courseId,
              statusUpdatedAtMs: nowMs,
            },
            ...closedList.map((sess) => ({
              type: 'session_upsert' as const,
              sessionId: sess.id,
              courseId: sess.courseId,
              session: sess,
              statusUpdatedAtMs: nowMs,
            })),
          ],
        });
      } catch {
        // ignore
      }
      closedList.forEach((sess) => {
        try {
          SupabaseService.upsertAttendanceSession(sess, {
            force: true,
            onlyUpdateOpenState: false,
          })
            .then((ok) => {
              if (ok) {
                this.markAttendanceCloudConfirmed(sess.id);
              } else {
                this.notifyCloudSyncError('Attendance ပိတ်သိမ်းခြင်း');
              }
            })
            .catch((err) => {
              this.notifyCloudSyncError('Attendance ပိတ်သိမ်းခြင်း', err);
            });
        } catch (err) {
          this.notifyCloudSyncError('Attendance ပိတ်သိမ်းခြင်း', err);
        }
      });

      const primarySess = closedList[0];
      const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
      const course = allCourses.find((c) => c.id === courseId);
      this.recordAuditLog({
        actor: currentLogged,
        category: 'academic',
        actionCode: 'ATTENDANCE_CLOSED',
        actionLabel: 'Attendance ပိတ်ခြင်း (Attendance Closed)',
        severity: 'info',
        targetType: 'attendance',
        targetId: primarySess.id,
        targetName: primarySess.title,
        courseId: course?.id || courseId,
        courseCode: course?.code,
        courseTitle: course?.title,
        summary: `"${primarySess.title}" (${primarySess.displayDate}) Attendance Session ကို ပိတ်သိမ်း (Closed) ခဲ့ပါသည်။`,
      });
    }
    return closedList.length;
  }

  static deleteAttendanceSession(sessionId: string): boolean {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return false;
    }
    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const targetSess = sessions.find((s) => s.id === sessionId);
    const updated = sessions.filter((s) => s.id !== sessionId);
    this.setItem(STORAGE_KEYS.ATTENDANCE, updated);
    this.recordDeletedIds([sessionId]);

    // Auto-delete from Supabase SQL database
    try {
      SupabaseService.deleteAttendanceSession(sessionId).catch(() => {});
    } catch {
      // ignore
    }

    if (targetSess) {
      const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
      const course = allCourses.find((c) => c.id === targetSess.courseId);
      this.recordAuditLog({
        actor: currentLogged,
        category: 'academic',
        actionCode: 'ATTENDANCE_SESSION_DELETED',
        actionLabel: 'Attendance Session ဖျက်သိမ်းခြင်း (Attendance Deleted)',
        severity: 'warning',
        targetType: 'attendance',
        targetId: targetSess.id,
        targetName: targetSess.title,
        courseId: course?.id || targetSess.courseId,
        courseCode: course?.code,
        courseTitle: course?.title,
        summary: `"${targetSess.title}" (${targetSess.displayDate}) Attendance Session ကို ဖျက်သိမ်းခဲ့ပါသည်။`,
      });
    }
    return true;
  }

  private static studentCheckInSyncStateMap = new Map<
    string,
    {
      status: 'saving' | 'saved' | 'error';
      sessionId: string;
      studentId: string;
      desiredStatus: AttendanceStatus | 'clear';
      note?: string;
      updatedAtMs: number;
    }
  >();

  static getStudentCheckInSyncState(
    sessionId: string
  ): { status: 'saving' | 'saved' | 'error'; updatedAtMs: number } | null {
    const entry = this.studentCheckInSyncStateMap.get(sessionId);
    if (!entry) return null;
    return { status: entry.status, updatedAtMs: entry.updatedAtMs };
  }

  static retryStudentCheckInSync(sessionId: string, student: User): { success: boolean; error?: string } {
    const existingEntry = this.studentCheckInSyncStateMap.get(sessionId);
    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const target = sessions.find((s) => s.id === sessionId);
    const currentRec = target?.records?.[student.id];
    const statusToRetry: AttendanceStatus | 'clear' =
      existingEntry?.desiredStatus || (currentRec?.status as AttendanceStatus) || 'present';
    const noteToRetry = existingEntry?.note !== undefined ? existingEntry.note : currentRec?.note;
    return this.studentCheckIn(sessionId, student, statusToRetry, noteToRetry);
  }

  static studentCheckIn(
    sessionId: string,
    student: User,
    status: AttendanceStatus | 'clear' = 'present',
    note?: string
  ): { success: boolean; error?: string } {
    if (!student || student.role !== 'student') {
      return {
        success: false,
        error: 'ကျောင်းသားအကောင့်ဖြင့်သာ Self Check-in ပြုလုပ်နိုင်ပါသည်။',
      };
    }

    const rateCheck = this.checkRateLimit('attendance_checkin', student.id, 60, 60);
    if (!rateCheck.allowed) {
      return {
        success: false,
        error: `Check-in ကြိုးပမ်းမှု များပြားနေပါသည်။ ${rateCheck.retryAfterSeconds} စက္ကန့် စောင့်ဆိုင်းပါ။`,
      };
    }

    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const target = sessions.find((s) => s.id === sessionId);
    if (!target) {
      return { success: false, error: 'Attendance session မတွေ့ရှိပါ။' };
    }
    const targetLifecycle = computeAttendanceLifecycle(target, getServerSyncedNowMs());
    if (targetLifecycle.isScheduled) {
      return {
        success: false,
        error: `⏳ ${targetLifecycle.opensAtMmt || ''} တွင် Attendance အလိုအလျောက် ဖွင့်ပါမည်။ ဖွင့်ချိန်ရောက်မှသာ နှိပ်နိုင်ပါသည်။`,
      };
    }
    if (!targetLifecycle.isEffectivelyOpen) {
      return {
        success: false,
        error: targetLifecycle.isAutoManaged
          ? '🔒 Attendance အလိုအလျောက် ပိတ်သွားပါပြီ။'
          : '🔒 ဤအတန်းချိန်အတွက် Attendance ပိတ်သွားပြီဖြစ်သောကြောင့် နှိပ်၍ မရနိုင်တော့ပါ။ (Admin / Co-Admin ဖွင့်ပေးထားချိန်မှသာ နှိပ်နိုင်ပါသည်)',
      };
    }

    // Verify student is enrolled in the course (or heal alias enrollment if course exists)
    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const parentCourse = allCourses.find((c) => c.id === target.courseId);
    if (parentCourse && !parentCourse.enrolledStudentIds.includes(student.id)) {
      if (this.isStudentEnrolledInCourse(parentCourse, student)) {
        const healedCourses = allCourses.map((c) =>
          c.id === parentCourse.id
            ? { ...c, enrolledStudentIds: [...c.enrolledStudentIds, student.id] }
            : c
        );
        this.setItem(STORAGE_KEYS.COURSES, healedCourses);
      } else {
        return { success: false, error: 'သင်သည် ဤအတန်းတွင် စာရင်းသွင်းထားခြင်း မရှိပါ။' };
      }
    }

    if (status === 'excused') {
      return {
        success: false,
        error:
          '⚠️ ကျောင်းသားများ ကိုယ်တိုင် Excused (ခွင့်) တိုက်ရိုက်နှိပ်ခွင့် မရှိပါ။ "သီးသန့်စာ" Tab မှတစ်ဆင့် ခွင့်တိုင်ကြားစာ ပေးပို့ပြီး Admin / Co-Admin မှ Approve ပေးသည့်အခါမှသာ အလိုအလျောက် Excused ဖြစ်သွားပါမည်။',
      };
    }

    const previousRecordForStudent = target.records ? target.records[student.id] : undefined;
    if (
      status === 'clear' &&
      previousRecordForStudent?.status === 'excused' &&
      previousRecordForStudent?.checkedInBy === 'instructor'
    ) {
      return {
        success: false,
        error:
          '⚠️ ဆရာ (Admin / Co-Admin) မှ ခွင့်ပြုပေးထားသော Excused (ခွင့်) မှတ်တမ်းကို ကျောင်းသားဘက်မှ ဖျက်၍ မရပါ။',
      };
    }

    const nowMs = Date.now();
    const nowTime = this.formatCheckInTimestamp(new Date(nowMs));
    let updatedSession: AttendanceSession | null = null;
    let studentRecordToSync: AttendanceRecord | null = null;

    const updated = sessions.map((s) => {
      if (s.id === sessionId) {
        if (status === 'clear') {
          const nextRecords = { ...s.records };
          delete nextRecords[student.id];
          studentRecordToSync = null;
          updatedSession = {
            ...s,
            records: nextRecords,
          };
          return updatedSession;
        }

        const prevRec = s.records[student.id];
        const resolvedNote =
          note !== undefined ? note.trim() || undefined : prevRec?.note;
        const cleanRecord: AttendanceRecord = {
          studentId: String(student.id),
          studentName: String(student.name || student.username || 'Student'),
          status: status as AttendanceStatus,
          ...(status === 'absent'
            ? {}
            : {
                checkedInAt: nowTime,
                checkedInAtMs: nowMs,
              }),
          checkedInBy: 'student' as const,
          ...(resolvedNote ? { note: resolvedNote } : {}),
        };
        studentRecordToSync = cleanRecord;
        updatedSession = {
          ...s,
          records: {
            ...s.records,
            [student.id]: cleanRecord,
          },
        };
        return updatedSession;
      }
      return s;
    });

    if (status === 'clear') {
      this.clearLocalWrite(`att-rec:${sessionId}:${student.id}`);
      this.markLocalWrite(`att-clear:${sessionId}:${student.id}`);
      this.clearStudentLocalCheckIn(sessionId, student.id);
    } else if (studentRecordToSync) {
      this.clearLocalWrite(`att-clear:${sessionId}:${student.id}`);
      this.markLocalWrite(`att-rec:${sessionId}:${student.id}`);
      this.saveStudentLocalCheckIn(sessionId, student.id, studentRecordToSync);
    }

    this.setItem(STORAGE_KEYS.ATTENDANCE, updated);

    if (updatedSession) {
      const fallbackSess = updatedSession as AttendanceSession;
      const expectedRecord = studentRecordToSync;
      this.studentCheckInSyncStateMap.set(sessionId, {
        status: 'saving',
        sessionId,
        studentId: student.id,
        desiredStatus: status,
        note,
        updatedAtMs: Date.now(),
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('attendance-checkin-sync-state', {
            detail: { sessionId, status: 'saving' },
          })
        );
      }

      try {
        // Notify same-browser tabs locally (notifyRealtimePeers skips WebSocket broadcast when role === 'student')
        SupabaseService.notifyRealtimePeers('attendance_checkin', {
          attendancePatches: [
            {
              type: 'student_checkin',
              sessionId,
              courseId: target.courseId,
              studentId: student.id,
              record: expectedRecord,
            },
          ],
        });

        SupabaseService.syncStudentCheckInToCloud(
          sessionId,
          student.id,
          expectedRecord,
          fallbackSess
        )
          .then((res) => {
            if (res.closedRemotely || res.notYetOpen) {
              this.studentCheckInSyncStateMap.delete(sessionId);
              // Session was closed (or not yet open per Supabase NOW())! Revert local optimistic check-in
              this.clearLocalWrite(`att-rec:${sessionId}:${student.id}`);
              this.clearLocalWrite(`att-clear:${sessionId}:${student.id}`);
              if (!previousRecordForStudent) {
                this.clearStudentLocalCheckIn(sessionId, student.id);
              } else {
                this.saveStudentLocalCheckIn(sessionId, student.id, previousRecordForStudent);
              }
              const currentSessions = this.getItem<AttendanceSession[]>(
                STORAGE_KEYS.ATTENDANCE,
                INITIAL_ATTENDANCE_SESSIONS
              );
              const syncedClosed = currentSessions.map((cs) => {
                if (cs.id === sessionId) {
                  const revertedRecords = res.mergedRecords
                    ? { ...res.mergedRecords }
                    : { ...cs.records };
                  if (!res.mergedRecords) {
                    if (previousRecordForStudent) {
                      revertedRecords[student.id] = previousRecordForStudent;
                    } else {
                      delete revertedRecords[student.id];
                    }
                  }
                  return {
                    ...cs,
                    isOpen: false,
                    ...(cs.autoManaged && res.closedRemotely ? { manuallyClosed: cs.manuallyClosed } : {}),
                    statusUpdatedAtMs: res.remoteStatusUpdatedAtMs || Date.now(),
                    records: revertedRecords,
                  };
                }
                return cs;
              });
              this.setItem(STORAGE_KEYS.ATTENDANCE, syncedClosed);
              if (typeof window !== 'undefined') {
                window.dispatchEvent(
                  new CustomEvent('attendance-checkin-sync-state', {
                    detail: { sessionId, status: res.notYetOpen ? 'scheduled' : 'closed' },
                  })
                );
                window.dispatchEvent(
                  new CustomEvent('attendance-closed-remotely', {
                    detail: {
                      sessionId,
                      courseId: target.courseId,
                      notYetOpen: Boolean(res.notYetOpen),
                    },
                  })
                );
                window.dispatchEvent(new Event('storage'));
              }
            } else if (res.success) {
              this.studentCheckInSyncStateMap.set(sessionId, {
                status: 'saved',
                sessionId,
                studentId: student.id,
                desiredStatus: status,
                note,
                updatedAtMs: Date.now(),
              });
              this.markAttendanceCloudConfirmed(sessionId);
              if (res.mergedRecords) {
                const currentSessions = this.getItem<AttendanceSession[]>(
                  STORAGE_KEYS.ATTENDANCE,
                  INITIAL_ATTENDANCE_SESSIONS
                );
                const nextSynced = currentSessions.map((cs) => {
                  if (cs.id === sessionId) {
                    const nextRecs: Record<string, AttendanceRecord> = {
                      ...cs.records,
                      ...res.mergedRecords,
                    };
                    if (expectedRecord === null) {
                      delete nextRecs[student.id];
                    } else {
                      nextRecs[student.id] = expectedRecord;
                    }
                    return {
                      ...cs,
                      records: nextRecs,
                    };
                  }
                  return cs;
                });
                this.setItem(STORAGE_KEYS.ATTENDANCE, nextSynced);
              }
              if (typeof window !== 'undefined') {
                window.dispatchEvent(
                  new CustomEvent('attendance-checkin-sync-state', {
                    detail: { sessionId, status: 'saved' },
                  })
                );
                window.dispatchEvent(new Event('storage'));
              }
            } else {
              console.error('[ClassroomDB.studentCheckIn] Cloud check-in sync failed:', {
                sessionId,
                studentId: student.id,
                p_record: expectedRecord,
                syncResult: res,
              });
              this.studentCheckInSyncStateMap.set(sessionId, {
                status: 'error',
                sessionId,
                studentId: student.id,
                desiredStatus: status,
                note,
                updatedAtMs: Date.now(),
              });
              if (typeof window !== 'undefined') {
                window.dispatchEvent(
                  new CustomEvent('attendance-checkin-sync-state', {
                    detail: { sessionId, status: 'error' },
                  })
                );
              }
            }
          })
          .catch((err) => {
            console.error('[ClassroomDB.studentCheckIn] Exception in syncStudentCheckInToCloud:', {
              sessionId,
              studentId: student.id,
              p_record: expectedRecord,
              errorMessage: err instanceof Error ? err.message : String(err),
              error: err,
            });
            this.studentCheckInSyncStateMap.set(sessionId, {
              status: 'error',
              sessionId,
              studentId: student.id,
              desiredStatus: status,
              note,
              updatedAtMs: Date.now(),
            });
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('attendance-checkin-sync-state', {
                  detail: { sessionId, status: 'error' },
                })
              );
            }
          });
      } catch {
        // ignore
      }
    }
    return { success: true };
  }

  static instructorMarkAttendance(
    sessionId: string,
    student: User,
    status: AttendanceStatus,
    note?: string
  ): boolean {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return false;
    }
    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const nowMs = Date.now();
    const nowTime = this.formatCheckInTimestamp(new Date(nowMs));
    let updatedSession: AttendanceSession | null = null;
    let markedRecord: AttendanceRecord | null = null;
    const updated = sessions.map((s) => {
      if (s.id === sessionId) {
        const prevRecord = s.records[student.id];
        const preserveStudentSelfCheckIn =
          prevRecord?.checkedInBy === 'student' && prevRecord?.status === status;
        markedRecord = {
          studentId: student.id,
          studentName: student.name,
          status,
          checkedInAt:
            status === 'absent'
              ? undefined
              : preserveStudentSelfCheckIn
              ? prevRecord?.checkedInAt || nowTime
              : nowTime,
          checkedInAtMs:
            status === 'absent'
              ? undefined
              : preserveStudentSelfCheckIn
              ? prevRecord?.checkedInAtMs || nowMs
              : nowMs,
          checkedInBy: preserveStudentSelfCheckIn ? 'student' : 'instructor',
          note: note !== undefined ? note : prevRecord?.note,
        };
        updatedSession = {
          ...s,
          statusUpdatedAtMs: nowMs,
          records: {
            ...s.records,
            [student.id]: markedRecord,
          },
        };
        return updatedSession;
      }
      return s;
    });

    this.markLocalWrite(`att-rec:${sessionId}:${student.id}`);
    this.setItem(STORAGE_KEYS.ATTENDANCE, updated);
    if (updatedSession) {
      const targetSess = updatedSession as AttendanceSession;
      try {
        SupabaseService.notifyRealtimePeers('attendance', {
          attendancePatches: [
            {
              type: 'student_checkin',
              sessionId,
              courseId: targetSess.courseId,
              studentId: student.id,
              record: markedRecord,
            },
          ],
        });
        SupabaseService.upsertAttendanceSession(targetSess, {
          preserveRemoteOpenState: true,
        })
          .then((ok) => {
            if (ok) {
              this.clearLocalWrite(`att-rec:${sessionId}:${student.id}`);
            } else {
              this.notifyCloudSyncError('Attendance မှတ်တမ်းတင်ခြင်း');
            }
          })
          .catch((err) => {
            this.notifyCloudSyncError('Attendance မှတ်တမ်းတင်ခြင်း', err);
          });
      } catch (err) {
        this.notifyCloudSyncError('Attendance မှတ်တမ်းတင်ခြင်း', err);
      }
    }
    return true;
  }

  static markAllStudentsAttendance(
    sessionId: string,
    students: User[],
    status: AttendanceStatus
  ): boolean {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return false;
    }
    const sessions = this.getItem<AttendanceSession[]>(
      STORAGE_KEYS.ATTENDANCE,
      INITIAL_ATTENDANCE_SESSIONS
    );
    const nowMs = Date.now();
    const nowTime = this.formatCheckInTimestamp(new Date(nowMs));
    let updatedSession: AttendanceSession | null = null;
    const updated = sessions.map((s) => {
      if (s.id === sessionId) {
        const nextRecords: Record<string, AttendanceRecord> = { ...s.records };
        students.forEach((stu) => {
          const prevRec = nextRecords[stu.id];
          // Preserve instructor-approved Excused leave when bulk marking all students Present
          if (status === 'present' && prevRec?.status === 'excused' && prevRec?.checkedInBy === 'instructor') {
            return;
          }
          this.markLocalWrite(`att-rec:${sessionId}:${stu.id}`);
          const preserveStudentSelfCheckIn =
            prevRec?.checkedInBy === 'student' && prevRec?.status === status;
          nextRecords[stu.id] = {
            studentId: stu.id,
            studentName: stu.name,
            status,
            checkedInAt:
              status === 'absent'
                ? undefined
                : preserveStudentSelfCheckIn
                ? prevRec?.checkedInAt || nowTime
                : nowTime,
            checkedInAtMs:
              status === 'absent'
                ? undefined
                : preserveStudentSelfCheckIn
                ? prevRec?.checkedInAtMs || nowMs
                : nowMs,
            checkedInBy: preserveStudentSelfCheckIn ? 'student' : 'instructor',
          };
        });
        updatedSession = { ...s, statusUpdatedAtMs: nowMs, records: nextRecords };
        return updatedSession;
      }
      return s;
    });

    this.setItem(STORAGE_KEYS.ATTENDANCE, updated);
    if (updatedSession) {
      const targetSess = updatedSession as AttendanceSession;
      try {
        SupabaseService.notifyRealtimePeers('attendance', {
          attendancePatches: [
            {
              type: 'session_upsert',
              sessionId: targetSess.id,
              courseId: targetSess.courseId,
              session: targetSess,
              statusUpdatedAtMs: nowMs,
            },
          ],
        });
        SupabaseService.upsertAttendanceSession(targetSess, {
          preserveRemoteOpenState: true,
        })
          .then((ok) => {
            if (ok) {
              students.forEach((stu) => this.clearLocalWrite(`att-rec:${sessionId}:${stu.id}`));
            } else {
              this.notifyCloudSyncError('Attendance အားလုံးမှတ်တမ်းတင်ခြင်း');
            }
          })
          .catch((err) => {
            this.notifyCloudSyncError('Attendance အားလုံးမှတ်တမ်းတင်ခြင်း', err);
          });
      } catch (err) {
        this.notifyCloudSyncError('Attendance အားလုံးမှတ်တမ်းတင်ခြင်း', err);
      }
    }
    return true;
  }

  static getStudentAttendanceStats(
    courseId: string,
    studentId: string
  ): {
    totalSessions: number;
    presentCount: number;
    lateCount: number;
    excusedCount: number;
    absentCount: number;
    percentage: number;
  } {
    const cacheKey = `${courseId}:${studentId}`;
    const cached = this.attendanceStatsCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const sessions = this.getAttendanceSessions(courseId);
    const totalSessions = sessions.length;
    if (totalSessions === 0) {
      const emptyStats = {
        totalSessions: 0,
        presentCount: 0,
        lateCount: 0,
        excusedCount: 0,
        absentCount: 0,
        percentage: 100,
      };
      this.attendanceStatsCache.set(cacheKey, emptyStats);
      return emptyStats;
    }

    let presentCount = 0;
    let lateCount = 0;
    let excusedCount = 0;
    let absentCount = 0;
    let weightedAttended = 0;
    let pendingOpenCount = 0;

    const nowMs = getServerSyncedNowMs();
    sessions.forEach((sess) => {
      const rec = this.getStudentAttendanceRecord(sess, studentId);
      const lifecycle = computeAttendanceLifecycle(sess, nowMs);
      if (rec?.status === 'present') {
        presentCount++;
        weightedAttended += 1;
      } else if (rec?.status === 'late') {
        lateCount++;
        weightedAttended += 0.85; // Late counts as 85% credit
      } else if (rec?.status === 'excused') {
        excusedCount++;
        weightedAttended += 1; // Excused leave does not penalize percentage
      } else if (lifecycle.isEffectivelyOpen || lifecycle.isScheduled) {
        // Never count a currently open or upcoming scheduled session as absent prematurely
        pendingOpenCount++;
      } else {
        absentCount++;
      }
    });

    const gradedSessions = Math.max(0, totalSessions - pendingOpenCount);
    const percentage =
      gradedSessions === 0
        ? 100
        : Math.min(100, Math.round((weightedAttended / gradedSessions) * 100));
    const computed = {
      totalSessions,
      presentCount,
      lateCount,
      excusedCount,
      absentCount,
      percentage,
    };
    this.attendanceStatsCache.set(cacheKey, computed);
    return computed;
  }

  static calculateTotalAttendancePercentage(courseId: string, studentId: string): number {
    return this.getStudentAttendanceStats(courseId, studentId).percentage;
  }

  static downloadClassAttendanceCSV(courseId: string): {
    success: boolean;
    filename?: string;
    rowCount?: number;
  } {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return { success: false };
    }
    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const course = allCourses.find((c) => c.id === courseId);
    if (!course) return { success: false };

    // Chronological order of sessions for column headers
    const sessions = [...this.getAttendanceSessions(course.id)].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    const enrolledStudents = this.getEnrolledStudentsForCourse(course, sessions);

    const escapeCsv = (val: string | number | undefined) => {
      let str = String(val ?? '');
      // Prevent CSV Formula Injection in Excel / Google Sheets
      if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
      }
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const headers = [
      'Student Name',
      'Username',
      'Email',
      'Phone',
      'Gender',
      'Address',
      'Course Code',
      'Course Title',
      'Batch',
      'Total Sessions',
      'Present Count',
      'Late Count',
      'Excused Count',
      'Absent Count',
      'Total Attendance (%)',
      'Certificate Eligibility (>=75%)',
      ...sessions.map((s) => `${s.date} (${s.title})`),
    ];

    const rows = enrolledStudents.map((stu) => {
      const stats = this.getStudentAttendanceStats(course.id, stu.id);
      const sessionCells = sessions.map((sess) => {
        const rec = this.getStudentAttendanceRecord(sess, stu);
        if (!rec) return 'Absent';
        const statusLabel =
          rec.status.charAt(0).toUpperCase() + rec.status.slice(1);
        return rec.checkedInAt
          ? `${statusLabel} (${rec.checkedInAt})`
          : statusLabel;
      });

      return [
        stu.name,
        `@${stu.username}`,
        stu.email,
        stu.phone || '',
        stu.gender || '',
        stu.address || '',
        course.code,
        course.title,
        course.batch,
        stats.totalSessions,
        stats.presentCount,
        stats.lateCount,
        stats.excusedCount,
        stats.absentCount,
        `${stats.percentage}%`,
        stats.percentage >= 75 ? 'Eligible' : 'Below 75%',
        ...sessionCells,
      ].map(escapeCsv);
    });

    const csvContent =
      '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows.map((r) => r.join(','))].join('\r\n');

    const safeCode = course.code.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `Attendance_Report_${safeCode}_${dateStamp}.csv`;

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return {
      success: true,
      filename,
      rowCount: enrolledStudents.length,
    };
  }

  static downloadAllClassesAttendanceCSV(): {
    success: boolean;
    filename?: string;
    rowCount?: number;
  } {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return { success: false };
    }
    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const allUsers = this.getAllUsers();
    const students = allUsers.filter((u) => u.role === 'student');

    const escapeCsv = (val: string | number | undefined) => {
      let str = String(val ?? '');
      // Prevent CSV Formula Injection in Excel / Google Sheets
      if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
      }
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const headers = [
      'Course Code',
      'Course Title',
      'Batch',
      'Student Name',
      'Username',
      'Email',
      'Phone',
      'Gender',
      'Address',
      'Total Sessions',
      'Present Count',
      'Late Count',
      'Excused Count',
      'Absent Count',
      'Total Attendance (%)',
      'Certificate Eligibility (>=75%)',
    ];

    const rows: string[][] = [];
    allCourses.forEach((course) => {
      const enrolled = students.filter((s) => course.enrolledStudentIds.includes(s.id));
      enrolled.forEach((stu) => {
        const stats = this.getStudentAttendanceStats(course.id, stu.id);
        rows.push(
          [
            course.code,
            course.title,
            course.batch,
            stu.name,
            `@${stu.username}`,
            stu.email,
            stu.phone || '',
            stu.gender || '',
            stu.address || '',
            stats.totalSessions,
            stats.presentCount,
            stats.lateCount,
            stats.excusedCount,
            stats.absentCount,
            `${stats.percentage}%`,
            stats.percentage >= 75 ? 'Eligible' : 'Below 75%',
          ].map(escapeCsv)
        );
      });
    });

    const csvContent =
      '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `All_Classes_Attendance_Report_${dateStamp}.csv`;

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return {
      success: true,
      filename,
      rowCount: rows.length,
    };
  }

  static downloadRulesAcceptanceAuditCSV(
    filterMode: 'all' | 'accepted_only' = 'all'
  ): {
    success: boolean;
    filename?: string;
    acceptedCount: number;
    totalStudents: number;
  } {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return { success: false, acceptedCount: 0, totalStudents: 0 };
    }
    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const allUsers = this.getAllUsers();
    const allStudents = allUsers.filter((u) => u.role === 'student');
    const targetStudents =
      filterMode === 'accepted_only'
        ? allStudents.filter((s) => Boolean(s.rulesAccepted))
        : allStudents;

    const escapeCsv = (val: string | number | undefined) => {
      let str = String(val ?? '');
      if (/^[=+\-\t\r]/.test(str)) {
        str = `'${str}`;
      }
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const headers = [
      'Student ID',
      'Student Name',
      'Username',
      'Email',
      'Phone',
      'Gender',
      'Address',
      'Enrolled Courses',
      'Rule Status',
      'Declaration (သိရှိ လိုက်နာပါမည်)',
      'Accepted Timestamp',
    ];

    const rows = targetStudents.map((stu) => {
      const enrolledCodes = allCourses
        .filter((c) => c.enrolledStudentIds.includes(stu.id))
        .map((c) => `${c.code} (${c.batch})`)
        .join('; ');

      return [
        stu.id,
        stu.name,
        `@${stu.username}`,
        stu.email,
        stu.phone || '',
        stu.gender || '',
        stu.address || '',
        enrolledCodes || 'None',
        stu.rulesAccepted ? 'Accepted' : 'Pending',
        stu.rulesAccepted ? 'သိရှိ လိုက်နာပါမည် (Accepted)' : 'စည်းကမ်းချက် လက်ခံရန်ကျန် (Pending)',
        stu.rulesAccepted ? stu.rulesAcceptedAt || 'Accepted' : '—',
      ].map(escapeCsv);
    });

    const csvContent =
      '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `SwanArh_Rules_Acceptance_Audit_${dateStamp}.csv`;

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return {
      success: true,
      filename,
      acceptedCount: allStudents.filter((s) => Boolean(s.rulesAccepted)).length,
      totalStudents: allStudents.length,
    };
  }

  // Notifications (with 30-Minute Auto-Deletion locally & in Supabase)
  static purgeExpiredNotifications(forceCloudCleanup: boolean = false): boolean {
    const notifs = this.getItem<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, INITIAL_NOTIFICATIONS);
    const now = Date.now();
    const expiredIds: string[] = [];
    let mutated = false;

    const activeNotifs: NotificationItem[] = [];

    for (const n of notifs) {
      let createdMs = n.createdAtMs;
      if (!createdMs) {
        createdMs =
          this.extractTimestampFromId(n.id) ||
          this.extractTimestampFromId(n.postId) ||
          now;
        mutated = true;
      }
      const isAcademicReminder = n.id.startsWith('acad-rem-');
      const expiresMs =
        n.expiresAtMs || createdMs + (isAcademicReminder ? 72 * 60 * 60 * 1000 : NOTIFICATION_TTL_MS);

      const isExpired = isAcademicReminder
        ? now >= expiresMs
        : now >= expiresMs || now - createdMs >= NOTIFICATION_TTL_MS;

      if (isExpired) {
        expiredIds.push(n.id);
        mutated = true;
      } else {
        activeNotifs.push(
          n.createdAtMs === createdMs && n.expiresAtMs === expiresMs
            ? n
            : { ...n, createdAtMs: createdMs, expiresAtMs: expiresMs }
        );
      }
    }

    if (mutated) {
      this.setItem(STORAGE_KEYS.NOTIFICATIONS, activeNotifs);
    }

    if (expiredIds.length > 0 || forceCloudCleanup) {
      const currentActor = this.getCurrentUser();
      const isInstructorActor =
        currentActor?.role === 'admin' || currentActor?.role === 'co_admin';
      if (isInstructorActor) {
        try {
          SupabaseService.purgeExpiredNotifications(expiredIds, forceCloudCleanup).catch(() => {});
        } catch {
          // ignore
        }
      }
    }

    return expiredIds.length > 0;
  }

  private static getReadNotificationKeys(userId: string): Set<string> {
    if (typeof window === 'undefined') return new Set();
    try {
      const raw = localStorage.getItem(`classroom_read_notifs_${userId}`);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return new Set(arr.map(String));
      }
    } catch {
      // ignore
    }
    return new Set();
  }

  private static saveReadNotificationKeys(userId: string, keys: Set<string>): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(
        `classroom_read_notifs_${userId}`,
        JSON.stringify(Array.from(keys).slice(-300))
      );
    } catch {
      // ignore
    }
  }

  static getNotifications(userId: string): NotificationItem[] {
    this.purgeExpiredNotifications();
    const now = Date.now();
    const readKeys = this.getReadNotificationKeys(userId);
    const deletedSet = new Set(this.getDeletedIds());
    const user = this.getAllUsers().find((u) => u.id === userId) || this.getCurrentUser();
    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES).filter(
      (c) => !deletedSet.has(c.id)
    );
    const enrolledCourseMap = new Map<string, Course>();
    for (const c of allCourses) {
      if (user?.role === 'student' && c.enrolledStudentIds.includes(userId)) {
        enrolledCourseMap.set(c.id, c);
      }
    }

    const notifs = this.getItem<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, INITIAL_NOTIFICATIONS);
    const seenPostIds = new Set<string>();
    const regularNotifs: NotificationItem[] = [];

    for (const n of notifs) {
      const isDirectForUser = n.userId === userId;
      const isBroadcastForEnrolledCourse =
        n.userId === 'COURSE_BROADCAST' && enrolledCourseMap.has(n.courseId);
      if (!isDirectForUser && !isBroadcastForEnrolledCourse) continue;
      if (n.postId) {
        if (deletedSet.has(n.postId)) continue;
        seenPostIds.add(n.postId);
      }
      const isReadResolved =
        Boolean(n.isRead) ||
        readKeys.has(n.id) ||
        (n.postId ? readKeys.has(`post:${n.postId}`) : false);
      regularNotifs.push({
        ...n,
        userId,
        isRead: isReadResolved,
      });
    }

    // Synthesize 30-minute bell notifications directly from active published posts (< 30 mins old)
    // for enrolled students so 1 post row serves 2,000+ students with ZERO per-student notification row explosion!
    if (user?.role === 'student' && enrolledCourseMap.size > 0) {
      const allPosts = this.getItem<CoursePost[]>(STORAGE_KEYS.POSTS, INITIAL_POSTS);
      for (const post of allPosts) {
        if (!post || deletedSet.has(post.id) || post.status === 'scheduled') continue;
        if (seenPostIds.has(post.id)) continue;
        const course = enrolledCourseMap.get(post.courseId);
        if (!course) continue;
        const postCreatedMs =
          post.createdAtMs || this.extractTimestampFromId(post.id) || 0;
        if (!postCreatedMs || now - postCreatedMs >= NOTIFICATION_TTL_MS) continue;

        const synthId = `notif-course-post-${post.id}`;
        const roleLabel =
          post.authorRole === 'admin'
            ? 'Admin (ဆရာ)'
            : post.authorRole === 'co_admin'
            ? 'Co-Admin (တွဲဖက်ဆရာ)'
            : 'Instructor';
        const typeLabel =
          post.postType === 'lesson'
            ? 'သင်ခန်းစာအသစ် (New Lesson)'
            : post.postType === 'resource'
            ? 'သင်ထောက်ကူဖိုင် (New Resource)'
            : 'ကြေညာချက်အသစ် (New Announcement)';

        regularNotifs.push({
          id: synthId,
          userId,
          courseId: course.id,
          courseCode: course.code,
          courseTitle: course.title,
          postId: post.id,
          authorName: post.authorName,
          authorRole: post.authorRole,
          title: `📢 [${course.code}] ${typeLabel}: ${post.title}`,
          message: `${post.authorName} (${roleLabel}) မှ "${course.title}" အတန်းတွင် ပို့စ်အသစ် တင်ထားပါသည်။`,
          type: 'post',
          isRead: readKeys.has(synthId) || readKeys.has(`post:${post.id}`),
          createdAt: this.formatPostTimestamp(postCreatedMs),
          createdAtMs: postCreatedMs,
          expiresAtMs: postCreatedMs + NOTIFICATION_TTL_MS,
        });
      }
    }

    // Synthesize persistent Bell notifications for Pending Private Notes (Admin/Co-Admin)
    // and Unseen Instructor Replies (Students) so they NEVER disappear after 30 minutes!
    const persistentPrivateNotifs: NotificationItem[] = [];

    if (user && user.id === userId) {
      const notes = this.getPrivateNotes(undefined, user);
      if (user.role === 'admin' || user.role === 'co_admin') {
        for (const note of notes) {
          if (note.status === 'pending') {
            const catLabel =
              note.category === 'leave_request'
                ? '📅 ခွင့်တိုင်ကြားစာ (Leave Request)'
                : note.category === 'attendance_request'
                ? '✅ Attendance မနှိပ်မိ၍ တင်ပြခြင်း (Missed Attendance)'
                : note.category === 'question'
                ? '📘 သင်ခန်းစာ မေးခွန်း (Question)'
                : '💬 သီးသန့် တင်ပြချက် (Feedback)';
            persistentPrivateNotifs.push({
              id: `pnote-bell-instructor-${note.id}`,
              userId: user.id,
              courseId: note.courseId,
              courseCode: note.courseCode,
              courseTitle: note.courseTitle,
              authorName: note.studentName,
              authorRole: 'student',
              title: `${catLabel} — ${note.studentName}`,
              message: `[${note.courseCode}] ${note.subject}${
                note.leaveDate ? ` (ခွင့်ရက်: ${note.leaveDate})` : ''
              }: ${note.content.slice(0, 90)}${note.content.length > 90 ? '...' : ''}`,
              type: 'private_note',
              targetTab: 'private_notes',
              privateNoteId: note.id,
              isRead: Boolean(note.isReadByInstructor),
              createdAt: note.createdAt,
              createdAtMs: note.createdAtMs,
            });
          }
        }
      } else if (user.role === 'student') {
        for (const note of notes) {
          if (note.studentId === user.id && note.status !== 'pending' && !note.isReadByStudent) {
            const statusText =
              note.status === 'approved'
                ? 'ခွင့်ပြုပြီး ✓'
                : note.status === 'rejected'
                ? 'ငြင်းပယ်ထားသည်'
                : 'ဖြေကြားပြီး ✓';
            persistentPrivateNotifs.push({
              id: `pnote-bell-student-${note.id}`,
              userId: user.id,
              courseId: note.courseId,
              courseCode: note.courseCode,
              courseTitle: note.courseTitle,
              authorName: note.repliedByName || 'Instructor',
              authorRole: note.repliedByRole || 'admin',
              title: `💬 ဆရာမှ အဖြေပြန်ကြားထားပါသည် (${statusText})`,
              message: `[${note.courseCode}] ${note.subject} — "${(note.replyContent || '').slice(
                0,
                95
              )}${(note.replyContent || '').length > 95 ? '...' : ''}"`,
              type: 'private_note',
              targetTab: 'private_notes',
              privateNoteId: note.id,
              isRead: false,
              createdAt: note.repliedAt || note.createdAt,
              createdAtMs: note.repliedAtMs || note.createdAtMs,
            });
          }
        }
      }
    }

    return [...persistentPrivateNotifs, ...regularNotifs].sort(
      (a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0)
    );
  }

  static markNotificationRead(notificationId: string): void {
    if (notificationId.startsWith('pnote-bell-instructor-')) {
      const noteId = notificationId.replace('pnote-bell-instructor-', '');
      this.markPrivateNoteReadByInstructor(noteId);
      return;
    }
    if (notificationId.startsWith('pnote-bell-student-')) {
      const noteId = notificationId.replace('pnote-bell-student-', '');
      this.markPrivateNoteReadByStudent(noteId);
      return;
    }

    const activeUser = this.getCurrentUser();
    if (activeUser) {
      const readKeys = this.getReadNotificationKeys(activeUser.id);
      readKeys.add(notificationId);
      if (notificationId.startsWith('notif-course-post-')) {
        readKeys.add(`post:${notificationId.replace('notif-course-post-', '')}`);
      }
      this.saveReadNotificationKeys(activeUser.id, readKeys);
    }

    const notifs = this.getItem<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, INITIAL_NOTIFICATIONS);
    let targetDirectNotif: NotificationItem | null = null;
    const updated = notifs.map((n) => {
      if (n.id === notificationId) {
        if (activeUser && n.postId) {
          const readKeys = this.getReadNotificationKeys(activeUser.id);
          readKeys.add(`post:${n.postId}`);
          this.saveReadNotificationKeys(activeUser.id, readKeys);
        }
        if (n.userId !== 'COURSE_BROADCAST') {
          targetDirectNotif = { ...n, isRead: true };
          return targetDirectNotif;
        }
      }
      return n;
    });
    this.setItem(STORAGE_KEYS.NOTIFICATIONS, updated);
    if (
      targetDirectNotif &&
      activeUser &&
      (activeUser.role === 'admin' || activeUser.role === 'co_admin')
    ) {
      try {
        SupabaseService.upsertNotifications([targetDirectNotif]).catch(() => {});
      } catch {
        // ignore
      }
    }
  }

  static getAllAssignmentSubmissions(): AssignmentSubmission[] {
    return this.getItem<AssignmentSubmission[]>(STORAGE_KEYS.SUBMISSIONS, INITIAL_SUBMISSIONS);
  }

  static getAllQuizSubmissions(): QuizSubmission[] {
    return this.getItem<QuizSubmission[]>(STORAGE_KEYS.QUIZ_SUBMISSIONS, INITIAL_QUIZ_SUBMISSIONS);
  }

  static appendLocalNotifications(items: NotificationItem[]): void {
    if (!Array.isArray(items) || items.length === 0) return;
    const existing = this.getItem<NotificationItem[]>(
      STORAGE_KEYS.NOTIFICATIONS,
      INITIAL_NOTIFICATIONS
    );
    const map = new Map<string, NotificationItem>();
    existing.forEach((n) => map.set(n.id, n));
    items.forEach((n) => {
      if (!map.has(n.id)) {
        map.set(n.id, n);
      }
    });
    this.setItem(STORAGE_KEYS.NOTIFICATIONS, Array.from(map.values()));
  }

  static markAllNotificationsRead(userId: string): void {
    const user = this.getAllUsers().find((u) => u.id === userId) || this.getCurrentUser();
    if (user && user.id === userId) {
      const allNotes = this.getItem<PrivateNote[]>(STORAGE_KEYS.PRIVATE_NOTES, []);
      let notesMutated = false;
      const notesToSync: PrivateNote[] = [];
      const nowMs = Date.now();
      const updatedNotes = allNotes.map((note) => {
        if (
          (user.role === 'admin' || user.role === 'co_admin') &&
          !note.isReadByInstructor
        ) {
          notesMutated = true;
          // Do NOT advance updatedAtMs or re-upsert pending notes so we never overwrite another instructor's reply!
          return { ...note, isReadByInstructor: true };
        }
        if (
          user.role === 'student' &&
          note.studentId === user.id &&
          note.status !== 'pending' &&
          !note.isReadByStudent
        ) {
          notesMutated = true;
          const next = {
            ...note,
            isReadByStudent: true,
            repliedAtMs: note.repliedAtMs || note.updatedAtMs || nowMs,
          };
          notesToSync.push(next);
          return next;
        }
        return note;
      });
      if (notesMutated) {
        this.setItem(STORAGE_KEYS.PRIVATE_NOTES, updatedNotes);
        notesToSync.forEach((n) => {
          SupabaseService.upsertPrivateNote(n, true).catch(() => {});
        });
      }
    }

    const readKeys = this.getReadNotificationKeys(userId);
    const currentVisible = this.getNotifications(userId);
    currentVisible.forEach((item) => {
      readKeys.add(item.id);
      if (item.postId) {
        readKeys.add(`post:${item.postId}`);
      }
    });
    this.saveReadNotificationKeys(userId, readKeys);

    const notifs = this.getItem<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, INITIAL_NOTIFICATIONS);
    const updatedForUser: NotificationItem[] = [];
    const updated = notifs.map((n) => {
      if (n.userId === userId && !n.isRead) {
        const readItem = { ...n, isRead: true };
        updatedForUser.push(readItem);
        return readItem;
      }
      return n;
    });
    this.setItem(STORAGE_KEYS.NOTIFICATIONS, updated);
    if (
      updatedForUser.length > 0 &&
      user &&
      (user.role === 'admin' || user.role === 'co_admin')
    ) {
      try {
        SupabaseService.upsertNotifications(updatedForUser).catch(() => {});
      } catch {
        // ignore
      }
    }
  }

  // ============================================================================
  // PRIVATE STUDENT NOTES & LEAVE REQUESTS (သီးသန့် မေးမြန်းချက်နှင့် ခွင့်တိုင်စာစနစ်)
  // ============================================================================

  /**
   * Silently delete any replied/approved/rejected Private Note (`status !== 'pending'`)
   * older than 7 days (`7 * 24 * 60 * 60 * 1000` ms) from localStorage and Supabase.
   * Keep `status === 'pending'` notes untouched. Runs strictly in the background with
   * NO toast, alert, notification, or audit log.
   */
  static purgeExpiredRepliedPrivateNotes(): boolean {
    try {
      const existing = this.getItem<PrivateNote[]>(STORAGE_KEYS.PRIVATE_NOTES, []);
      if (!Array.isArray(existing) || existing.length === 0) return false;
      const nowMs = Date.now();
      const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
      const expiredIds: string[] = [];
      const kept: PrivateNote[] = [];

      for (const n of existing) {
        if (!n || !n.id) continue;
        const isRepliedStatus =
          n.status === 'replied' || n.status === 'approved' || n.status === 'rejected';
        if (isRepliedStatus) {
          const refMs = Number(n.repliedAtMs) || Number(n.updatedAtMs) || Number(n.createdAtMs) || 0;
          if (refMs > 0 && nowMs - refMs >= SEVEN_DAYS_MS) {
            expiredIds.push(n.id);
            continue;
          }
        }
        kept.push(n);
      }

      if (expiredIds.length === 0) return false;
      this.recordDeletedIds(expiredIds);
      this.setItem(STORAGE_KEYS.PRIVATE_NOTES, kept);
      void SupabaseService.purgeExpiredRepliedPrivateNotes(expiredIds);
      return true;
    } catch {
      return false;
    }
  }

  static getPrivateNotes(courseId?: string, viewer?: User | null): PrivateNote[] {
    const activeViewer = viewer || this.getCurrentUser();
    if (!activeViewer) return [];
    this.purgeExpiredRepliedPrivateNotes();
    const deletedSet = new Set(this.getDeletedIds());
    const validCourseIds = new Set(
      this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES)
        .filter((c) => !deletedSet.has(c.id))
        .map((c) => c.id)
    );

    const allNotes = this.getItem<PrivateNote[]>(STORAGE_KEYS.PRIVATE_NOTES, []).filter(
      (n) =>
        n &&
        n.id &&
        !deletedSet.has(n.id) &&
        !deletedSet.has(n.courseId) &&
        !deletedSet.has(n.studentId) &&
        validCourseIds.has(n.courseId)
    );

    const scoped = allNotes.filter((n) => {
      if (courseId && n.courseId !== courseId) return false;
      // Strict Privacy: Students can ONLY see their own private notes!
      if (activeViewer.role === 'student') {
        return n.studentId === activeViewer.id;
      }
      return true;
    });

    return scoped.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  }

  static getUnreadPrivateNotesCount(courseId?: string, viewer?: User | null): number {
    const activeViewer = viewer || this.getCurrentUser();
    if (!activeViewer) return 0;
    const notes = this.getPrivateNotes(courseId, activeViewer);
    if (activeViewer.role === 'admin' || activeViewer.role === 'co_admin') {
      // Count unanswered (pending) student notes/leave requests
      return notes.filter((n) => n.status === 'pending').length;
    }
    // For students, count replied/approved/rejected notes they haven't read yet
    return notes.filter((n) => n.status !== 'pending' && !n.isReadByStudent).length;
  }

  static createPrivateNote(
    data: {
      courseId: string;
      category: PrivateNoteCategory;
      subject: string;
      leaveDate?: string;
      content: string;
    },
    student: User
  ): PrivateNote {
    const courses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const course = courses.find((c) => c.id === data.courseId);
    if (!course) {
      throw new Error('သင်တန်းအခန်း မတွေ့ရှိပါ။');
    }
    const nowMs = Date.now();
    const timeLabel = this.formatPostTimestamp(nowMs);
    const defaultSubject =
      data.category === 'leave_request'
        ? `ခွင့်တိုင်ကြားစာ (${data.leaveDate || 'Leave Request'})`
        : data.category === 'attendance_request'
        ? `Attendance မနှိပ်မိ၍ တင်ပြခြင်း (${data.leaveDate || 'Attendance Request'})`
        : data.category === 'question'
        ? 'သင်ခန်းစာ မေးခွန်း (Lesson Question)'
        : 'သီးသန့် တင်ပြချက် (General Feedback)';

    const newNote: PrivateNote = {
      id: `pnote-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      studentId: student.id,
      studentName: student.name,
      studentUsername: student.username,
      category: data.category,
      subject: data.subject.trim() || defaultSubject,
      leaveDate:
        (data.category === 'leave_request' || data.category === 'attendance_request') && data.leaveDate
          ? data.leaveDate.trim()
          : undefined,
      content: data.content.trim(),
      status: 'pending',
      isReadByInstructor: false,
      isReadByStudent: true,
      createdAt: timeLabel,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };

    const existing = this.getItem<PrivateNote[]>(STORAGE_KEYS.PRIVATE_NOTES, []);
    this.markLocalWrite(newNote.id);
    this.setItem(STORAGE_KEYS.PRIVATE_NOTES, [newNote, ...existing]);

    // Immediately broadcast the new Private Note over WebSocket in <50ms so all connected
    // Admins and Co-Admins receive it instantaneously without waiting for HTTP round-trip
    try {
      SupabaseService.notifyRealtimePeers('private_note', {
        targetUserIds: [newNote.studentId],
        privateNotePatches: [
          {
            type: 'note_upsert',
            noteId: newNote.id,
            courseId: newNote.courseId,
            studentId: newNote.studentId,
            note: newNote,
          },
        ],
      });
      SupabaseService.upsertPrivateNote(newNote, true).catch(() => {});
    } catch {
      // ignore
    }

    return newNote;
  }

  static replyToPrivateNote(
    noteId: string,
    replyContent: string,
    newStatus: Exclude<PrivateNoteStatus, 'pending'>,
    instructor: User
  ): PrivateNote | null {
    if (instructor.role !== 'admin' && instructor.role !== 'co_admin') {
      throw new Error('Unauthorized: Only Admin or Co-Admin can reply to student private notes.');
    }
    const existing = this.getItem<PrivateNote[]>(STORAGE_KEYS.PRIVATE_NOTES, []);
    const target = existing.find((n) => n.id === noteId);
    if (!target) return null;

    const nowMs = Date.now();
    const timeLabel = this.formatPostTimestamp(nowMs);
    const isAttendanceReq = target.category === 'attendance_request';
    const defaultReply =
      newStatus === 'approved'
        ? isAttendanceReq
          ? `သင်တင်ပြသော (${target.leaveDate || 'သက်ဆိုင်ရာရက်'}) အတွက် Attendance ကို Present (တက်ရောက်) အဖြစ် မှတ်တမ်းတင်ပေးပြီး ဖြစ်ပါသည်။ ✓`
          : 'သင်တင်ပြသော ခွင့်တိုင်ကြားစာကို သိရှိခွင့်ပြုပေးလိုက်ပါသည်။ ✓'
        : newStatus === 'rejected'
        ? isAttendanceReq
          ? 'သင်တင်ပြသော Attendance တောင်းဆိုချက်ကို ခွင့်မပြုနိုင်ပါ။'
          : 'သင်တင်ပြသော ခွင့်တိုင်ကြားစာကို ခွင့်မပြုနိုင်ပါ။'
        : 'သင်၏ တင်ပြချက်ကို သိရှိဖြေကြားပေးလိုက်ပါသည်။';

    const updatedNote: PrivateNote = {
      ...target,
      status: newStatus,
      replyContent: replyContent.trim() || defaultReply,
      repliedById: instructor.id,
      repliedByName: instructor.name,
      repliedByRole: instructor.role,
      repliedAt: timeLabel,
      repliedAtMs: nowMs,
      isReadByInstructor: true,
      isReadByStudent: false,
      updatedAtMs: nowMs,
    };

    this.activePrivateNoteTypingMap.delete(noteId);
    const updatedList = existing.map((n) => (n.id === noteId ? updatedNote : n));
    this.markLocalWrite(noteId);
    this.setItem(STORAGE_KEYS.PRIVATE_NOTES, updatedList);

    // If this is a Leave Request or Attendance Request and an Attendance Session exists for that course & date:
    // - When APPROVED: automatically mark the student as 'excused' (for leave_request) or 'present' (for attendance_request) in all sessions for that date!
    // - When REJECTED (if previously approved): revert the auto-marked record to 'absent'
    if (target.category === 'leave_request' || target.category === 'attendance_request') {
      const targetLeaveDate =
        (target.leaveDate || '').trim() || this.getLocalIsoDateFromMs(target.createdAtMs);
      if (targetLeaveDate) {
        const matchingSessions = this.getAttendanceSessions(target.courseId).filter(
          (s) => s.date === targetLeaveDate
        );
        const studentUser: User = this.getAllUsers().find((u) => u.id === target.studentId) || {
          id: target.studentId,
          name: target.studentName,
          username: target.studentUsername,
          email: '',
          phone: '',
          role: 'student',
          avatar: '',
        };
        const targetStatus: AttendanceStatus =
          target.category === 'attendance_request' ? 'present' : 'excused';
        const approveNote =
          target.category === 'attendance_request'
            ? `သီးသန့်စာမှတစ်ဆင့် Present ပေးပြီး (${instructor.name})`
            : `ခွင့်တိုင်ကြားစာ ခွင့်ပြုပြီး (${instructor.name})`;
        if (newStatus === 'approved') {
          matchingSessions.forEach((matchingSession) => {
            this.instructorMarkAttendance(
              matchingSession.id,
              studentUser,
              targetStatus,
              approveNote
            );
          });
        } else if (newStatus === 'rejected' && target.status === 'approved') {
          matchingSessions.forEach((matchingSession) => {
            const existingRec = matchingSession.records?.[target.studentId];
            if (existingRec?.status === targetStatus && existingRec?.checkedInBy === 'instructor') {
              this.instructorMarkAttendance(
                matchingSession.id,
                studentUser,
                'absent',
                `တောင်းဆိုချက် ငြင်းပယ်ထားသည် (${instructor.name})`
              );
            }
          });
        }
      }
    }

    // Immediately broadcast the completed reply over WebSocket in <50ms so all other
    // Admins, Co-Admins, and the Student see it right away and never double-reply!
    try {
      SupabaseService.notifyRealtimePeers('private_note', {
        targetUserIds: [updatedNote.studentId],
        privateNotePatches: [
          {
            type: 'note_upsert',
            noteId: updatedNote.id,
            courseId: updatedNote.courseId,
            studentId: updatedNote.studentId,
            note: updatedNote,
          },
        ],
      });
      SupabaseService.upsertPrivateNote(updatedNote, true).catch(() => {});
    } catch {
      // ignore
    }

    this.recordAuditLog({
      actor: instructor,
      category: 'academic',
      actionCode: 'PRIVATE_NOTE_REPLIED',
      actionLabel: 'ကျောင်းသား သီးသန့်စာ/ခွင့်တိုင်စာ ပြန်ကြားခြင်း (Private Note Replied)',
      severity: 'info',
      targetType: 'user',
      targetId: target.studentId,
      targetName: target.studentName,
      courseId: target.courseId,
      courseCode: target.courseCode,
      courseTitle: target.courseTitle,
      summary: `${instructor.name} မှ ကျောင်းသား "${target.studentName}" ၏ သီးသန့်စာ (${target.subject}) ကို [${newStatus.toUpperCase()}] အဖြစ် ပြန်လည်ဖြေကြားခဲ့ပါသည်။`,
      details: `အဖြေ: ${updatedNote.replyContent}`,
    });

    return updatedNote;
  }

  static markPrivateNoteReadByInstructor(noteId: string): void {
    const existing = this.getItem<PrivateNote[]>(STORAGE_KEYS.PRIVATE_NOTES, []);
    let changed = false;
    const updated = existing.map((n) => {
      if (n.id === noteId && !n.isReadByInstructor) {
        changed = true;
        return { ...n, isReadByInstructor: true };
      }
      return n;
    });
    if (changed) {
      this.setItem(STORAGE_KEYS.PRIVATE_NOTES, updated);
    }
  }

  static markPrivateNoteReadByStudent(noteId: string): void {
    const existing = this.getItem<PrivateNote[]>(STORAGE_KEYS.PRIVATE_NOTES, []);
    let targetNote: PrivateNote | null = null;
    const nowMs = Date.now();
    const updated = existing.map((n) => {
      if (n.id === noteId && !n.isReadByStudent) {
        targetNote = {
          ...n,
          isReadByStudent: true,
          repliedAtMs: n.repliedAtMs || n.updatedAtMs || nowMs,
        };
        return targetNote;
      }
      return n;
    });
    if (targetNote) {
      this.setItem(STORAGE_KEYS.PRIVATE_NOTES, updated);
      SupabaseService.upsertPrivateNote(targetNote, true).catch(() => {});
    }
  }

  static markPrivateNotesReadForCourse(courseId: string, user: User): void {
    const existing = this.getItem<PrivateNote[]>(STORAGE_KEYS.PRIVATE_NOTES, []);
    const studentToSync: PrivateNote[] = [];
    let mutated = false;
    const nowMs = Date.now();
    const updated = existing.map((n) => {
      if (n.courseId !== courseId) return n;
      if (
        user.role === 'student' &&
        n.studentId === user.id &&
        n.status !== 'pending' &&
        !n.isReadByStudent
      ) {
        mutated = true;
        const next = {
          ...n,
          isReadByStudent: true,
          repliedAtMs: n.repliedAtMs || n.updatedAtMs || nowMs,
        };
        studentToSync.push(next);
        return next;
      }
      if (
        (user.role === 'admin' || user.role === 'co_admin') &&
        !n.isReadByInstructor
      ) {
        mutated = true;
        // CRITICAL: Do NOT overwrite updatedAtMs or push pending notes to Supabase when an instructor opens the tab!
        return { ...n, isReadByInstructor: true };
      }
      return n;
    });
    if (mutated) {
      this.setItem(STORAGE_KEYS.PRIVATE_NOTES, updated);
      studentToSync.forEach((n) => {
        SupabaseService.upsertPrivateNote(n, true).catch(() => {});
      });
    }
  }

  static deletePrivateNote(noteId: string, actor: User): boolean {
    const existing = this.getItem<PrivateNote[]>(STORAGE_KEYS.PRIVATE_NOTES, []);
    const target = existing.find((n) => n.id === noteId);
    if (!target) return false;
    if (
      actor.role !== 'admin' &&
      actor.role !== 'co_admin' &&
      target.studentId !== actor.id
    ) {
      return false;
    }
    this.activePrivateNoteTypingMap.delete(noteId);
    this.recordDeletedIds([noteId]);
    this.setItem(
      STORAGE_KEYS.PRIVATE_NOTES,
      existing.filter((n) => n.id !== noteId)
    );
    try {
      SupabaseService.notifyRealtimePeers('private_note', {
        targetUserIds: [target.studentId],
        privateNotePatches: [
          {
            type: 'note_delete',
            noteId,
            courseId: target.courseId,
            studentId: target.studentId,
          },
        ],
      });
      SupabaseService.deleteRemotePrivateNote(noteId, target.studentId).catch(() => {});
    } catch {
      // ignore
    }
    return true;
  }

  /* ============================================================================
   * BOOK DELIVERY (စာအုပ်ပို့ရန် လိပ်စာ နှင့် A4 4-Up PDF Label System)
   * ============================================================================ */

  static getDefaultBookDeliverySenderConfig(): BookDeliverySenderConfig {
    return {
      academyName: 'SwanArh Academy',
      addressLines: [
        'အမှတ် (၄၆၀)၊ ဗိုလ်လက်ျာလမ်း၊',
        'ရန်အောင် (၁) ရပ်ကွက်၊ ပျဉ်းမနားမြို့၊',
        'နေပြည်တော်။',
      ],
      phones: '09-428121183, 09-969012234',
    };
  }

  static getBookDeliverySenderConfig(): BookDeliverySenderConfig {
    const def = this.getDefaultBookDeliverySenderConfig();
    const saved = this.getItem<BookDeliverySenderConfig | null>(
      STORAGE_KEYS.BOOK_DELIVERY_SENDER,
      null
    );
    if (!saved || !saved.academyName) return def;
    return {
      academyName: saved.academyName.trim() || def.academyName,
      addressLines:
        Array.isArray(saved.addressLines) && saved.addressLines.length > 0
          ? saved.addressLines
          : def.addressLines,
      phones: saved.phones?.trim() || def.phones,
    };
  }

  static saveBookDeliverySenderConfig(config: BookDeliverySenderConfig): BookDeliverySenderConfig {
    const currentLogged = this.getCurrentUser();
    if (!currentLogged || (currentLogged.role !== 'admin' && currentLogged.role !== 'co_admin')) {
      return this.getBookDeliverySenderConfig();
    }
    const def = this.getDefaultBookDeliverySenderConfig();
    const cleaned: BookDeliverySenderConfig = {
      academyName: (config.academyName || '').trim() || def.academyName,
      addressLines: (config.addressLines || [])
        .map((l) => l.trim())
        .filter(Boolean),
      phones: (config.phones || '').trim() || def.phones,
    };
    if (cleaned.addressLines.length === 0) {
      cleaned.addressLines = def.addressLines;
    }
    this.setItem(STORAGE_KEYS.BOOK_DELIVERY_SENDER, cleaned);
    return cleaned;
  }

  static compareRollNumbers(aRoll: string, bRoll: string): number {
    const cleanA = (aRoll || '').trim();
    const cleanB = (bRoll || '').trim();
    const numA = parseInt(cleanA.replace(/[^0-9]/g, ''), 10);
    const numB = parseInt(cleanB.replace(/[^0-9]/g, ''), 10);
    if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
      return numA - numB;
    }
    if (!isNaN(numA) && isNaN(numB)) return -1;
    if (isNaN(numA) && !isNaN(numB)) return 1;
    return cleanA.localeCompare(cleanB, undefined, { numeric: true, sensitivity: 'base' });
  }

  static getBookDeliveries(courseId?: string): BookDeliveryRecord[] {
    const loggedUser = this.getCurrentUser();
    const deletedSet = new Set(this.getDeletedIds());
    const all = this.getItem<BookDeliveryRecord[]>(STORAGE_KEYS.BOOK_DELIVERIES, []).filter(
      (r) =>
        r &&
        r.id &&
        !deletedSet.has(r.id) &&
        // Strict Student Privacy: Students can ONLY see their own book delivery record!
        (!loggedUser || loggedUser.role !== 'student' || r.studentId === loggedUser.id)
    );
    const filtered = courseId ? all.filter((r) => r.courseId === courseId) : all;
    return [...filtered].sort((a, b) => this.compareRollNumbers(a.rollNo, b.rollNo));
  }

  static getStudentBookDelivery(courseId: string, studentId: string): BookDeliveryRecord | null {
    const records = this.getBookDeliveries(courseId);
    return records.find((r) => r.studentId === studentId) || null;
  }

  static getStudentShippedBookDeliveries(studentId: string): BookDeliveryRecord[] {
    if (!studentId) return [];
    const deletedSet = new Set(this.getDeletedIds());
    const all = this.getItem<BookDeliveryRecord[]>(STORAGE_KEYS.BOOK_DELIVERIES, []).filter(
      (r) =>
        r &&
        r.id &&
        !deletedSet.has(r.id) &&
        r.studentId === studentId &&
        r.status === 'shipped'
    );
    return [...all].sort((a, b) => (b.shippedAtMs || b.updatedAtMs || 0) - (a.shippedAtMs || a.updatedAtMs || 0));
  }

  static getNextBookDeliveryBatchNumber(courseId: string): number {
    const records = this.getBookDeliveries(courseId);
    let maxBatch = 0;
    for (const r of records) {
      if (typeof r.batchNumber === 'number' && Number.isFinite(r.batchNumber) && r.batchNumber > maxBatch) {
        maxBatch = r.batchNumber;
      }
    }
    return maxBatch + 1;
  }

  static saveBookDelivery(
    input: {
      id?: string;
      course: Course;
      studentId?: string;
      rollNo: string;
      studentName: string;
      region?: string;
      township?: string;
      streetAddress?: string;
      address: string;
      phone: string;
      note?: string;
      status?: BookDeliveryStatus;
      editUnlocked?: boolean;
      batchNumber?: number;
      shippingNote?: string;
    },
    actor: User
  ): BookDeliveryRecord {
    const access = this.getCourseById(input.course.id, actor);
    if (!access.course) {
      throw new Error(access.error || 'Access denied.');
    }

    const existing = this.getItem<BookDeliveryRecord[]>(STORAGE_KEYS.BOOK_DELIVERIES, []);
    const nowMs = Date.now();
    const timeLabel = this.formatMyanmarDateTime(nowMs);
    const isStaff = actor.role === 'admin' || actor.role === 'co_admin';
    // Strict Student Ownership: A student can ONLY save/update their own studentId
    const targetStudentId = isStaff
      ? input.studentId || `manual-${nowMs}-${Math.random().toString(36).slice(2, 6)}`
      : actor.id;

    // Match by explicit id (only if owned by student or staff) OR by (courseId + studentId)
    const matchIndex = existing.findIndex(
      (r) =>
        (input.id &&
          r.id === input.id &&
          (isStaff || r.studentId === actor.id)) ||
        (!input.id &&
          r.courseId === input.course.id &&
          r.studentId === targetStudentId &&
          !targetStudentId.startsWith('manual-'))
    );

    const prev = matchIndex >= 0 ? existing[matchIndex] : undefined;

    // Strict Immediate Post-Submission Lock Enforcement for Students:
    // Once submitted, a student cannot update their address UNLESS Admin explicitly unlocked it (`editUnlocked === true`)
    // AND the delivery status is still `pending` (or legacy `printed`).
    if (!isStaff && prev) {
      if (prev.status === 'shipped' || prev.status === 'received') {
        throw new Error('စာအုပ်ပို့ဆောင်ပြီးဖြစ်သောကြောင့် လိပ်စာပြင်ဆင်ခွင့် ပိတ်ထားပါသည်။');
      }
      if (prev.editUnlocked !== true) {
        throw new Error('လိပ်စာအတည်ပြုပြီးဖြစ်သောကြောင့် Admin ထံမှ ပြင်ဆင်ခွင့်ဖွင့်ပေးမှသာ ပြန်ပြင်နိုင်ပါသည်။');
      }
    }

    const recordId =
      prev?.id ||
      (isStaff && input.id ? input.id : undefined) ||
      `bookdel-${input.course.id}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;

    // Students cannot set status to 'shipped' — always force 'pending' on new/unlocked student submission
    const nextStatus: BookDeliveryStatus = isStaff
      ? input.status || prev?.status || 'pending'
      : 'pending';

    const isDispatched = nextStatus === 'shipped' || nextStatus === 'received';
    // Automatically lock on student submission/re-submission AND whenever dispatched
    const nextEditUnlocked: boolean = isDispatched
      ? false
      : isStaff
      ? input.editUnlocked !== undefined
        ? Boolean(input.editUnlocked)
        : Boolean(prev?.editUnlocked)
      : false;

    const nextBatchNumber = isDispatched
      ? isStaff && input.batchNumber !== undefined
        ? input.batchNumber
        : prev?.batchNumber
      : undefined;
    const nextShippingNote = isDispatched
      ? isStaff && input.shippingNote !== undefined
        ? input.shippingNote.trim() || undefined
        : prev?.shippingNote
      : undefined;

    const cleanRegion =
      input.region !== undefined ? input.region.trim() || undefined : prev?.region;
    const cleanTownship =
      input.township !== undefined ? input.township.trim() || undefined : prev?.township;
    const cleanStreetAddress =
      input.streetAddress !== undefined
        ? input.streetAddress.trim() || undefined
        : prev?.streetAddress;

    const record: BookDeliveryRecord = {
      id: recordId,
      courseId: input.course.id,
      courseCode: input.course.code,
      courseTitle: input.course.title,
      studentId: targetStudentId,
      rollNo: (input.rollNo || '').replace(/[^0-9]/g, ''),
      studentName: (input.studentName || '').trim(),
      region: cleanRegion,
      township: cleanTownship,
      streetAddress: cleanStreetAddress,
      address: (input.address || '').trim(),
      phone: (input.phone || '').trim(),
      note: input.note?.trim() || undefined,
      status: nextStatus,
      editUnlocked: nextEditUnlocked,
      batchNumber: nextBatchNumber,
      shippingNote: nextShippingNote,
      shippedAt: isDispatched ? prev?.shippedAt || timeLabel : undefined,
      shippedAtMs: isDispatched ? prev?.shippedAtMs || nowMs : undefined,
      receivedAt: nextStatus === 'received' ? prev?.receivedAt || timeLabel : undefined,
      receivedAtMs: nextStatus === 'received' ? prev?.receivedAtMs || nowMs : undefined,
      updatedByRole: actor.role,
      createdAt: prev?.createdAt || timeLabel,
      createdAtMs: prev?.createdAtMs || nowMs,
      updatedAtMs: nowMs,
    };

    const nextList =
      matchIndex >= 0
        ? existing.map((r, idx) => (idx === matchIndex ? record : r))
        : [record, ...existing];

    this.setItem(STORAGE_KEYS.BOOK_DELIVERIES, nextList);
    this.markLocalWrite(record.id);

    try {
      SupabaseService.upsertBookDelivery(record).catch(() => {});
    } catch {
      // ignore
    }

    return record;
  }

  static setBookDeliveryEditUnlocked(
    recordId: string,
    unlocked: boolean,
    actor: User
  ): BookDeliveryRecord | null {
    if (actor.role !== 'admin' && actor.role !== 'co_admin') return null;
    const existing = this.getItem<BookDeliveryRecord[]>(STORAGE_KEYS.BOOK_DELIVERIES, []);
    const target = existing.find((r) => r.id === recordId);
    if (!target) return null;
    // Permanently disabled once shipped or received
    if (target.status === 'shipped' || target.status === 'received') {
      return target;
    }

    const nowMs = Date.now();
    const updated: BookDeliveryRecord = {
      ...target,
      editUnlocked: Boolean(unlocked),
      updatedByRole: actor.role,
      updatedAtMs: nowMs,
    };

    const nextList = existing.map((r) => (r.id === recordId ? updated : r));
    this.setItem(STORAGE_KEYS.BOOK_DELIVERIES, nextList);
    this.markLocalWrite(updated.id);

    try {
      SupabaseService.upsertBookDelivery(updated).catch(() => {});
    } catch {
      // ignore
    }

    return updated;
  }

  static bulkImportBookDeliveries(
    course: Course,
    entries: Array<{
      rollNo: string;
      studentName: string;
      address: string;
      phone: string;
      note?: string;
    }>,
    actor: User
  ): BookDeliveryRecord[] {
    if (actor.role !== 'admin' && actor.role !== 'co_admin') {
      return [];
    }
    const existing = [...this.getItem<BookDeliveryRecord[]>(STORAGE_KEYS.BOOK_DELIVERIES, [])];
    const nowMs = Date.now();
    const timeLabel = this.formatMyanmarDateTime(nowMs);
    const savedRecords: BookDeliveryRecord[] = [];

    entries.forEach((item, idx) => {
      const cleanName = (item.studentName || '').trim();
      const cleanAddress = (item.address || '').trim();
      if (!cleanName && !cleanAddress) return;

      const cleanRoll =
        (item.rollNo || '').replace(/[^0-9]/g, '') || String(existing.length + idx + 1);
      const recordId = `bookdel-${course.id}-${nowMs}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
      const record: BookDeliveryRecord = {
        id: recordId,
        courseId: course.id,
        courseCode: course.code,
        courseTitle: course.title,
        studentId: `manual-${nowMs}-${idx}`,
        rollNo: cleanRoll,
        studentName: cleanName || 'Student',
        address: cleanAddress,
        phone: (item.phone || '').trim(),
        note: item.note?.trim() || undefined,
        status: 'pending',
        updatedByRole: actor.role,
        createdAt: timeLabel,
        createdAtMs: nowMs + idx,
        updatedAtMs: nowMs + idx,
      };
      existing.push(record);
      savedRecords.push(record);
      this.markLocalWrite(record.id);
    });

    if (savedRecords.length > 0) {
      this.setItem(STORAGE_KEYS.BOOK_DELIVERIES, existing);
      SupabaseService.upsertBookDeliveriesBatch(savedRecords).catch(() => {});
    }

    return savedRecords;
  }

  static markBookDeliveryBatchShipped(
    courseId: string,
    recordIds: string[],
    actor: User,
    options?: { batchNumber?: number; shippingNote?: string }
  ): { count: number; batchNumber: number } {
    if (actor.role !== 'admin' && actor.role !== 'co_admin') {
      return { count: 0, batchNumber: 0 };
    }
    if (!recordIds || recordIds.length === 0) {
      return { count: 0, batchNumber: 0 };
    }
    const batchNumber =
      options?.batchNumber && options.batchNumber > 0
        ? options.batchNumber
        : this.getNextBookDeliveryBatchNumber(courseId);
    const cleanNote = (options?.shippingNote || '').trim() || undefined;

    const idSet = new Set(recordIds);
    const existing = this.getItem<BookDeliveryRecord[]>(STORAGE_KEYS.BOOK_DELIVERIES, []);
    const nowMs = Date.now();
    const timeLabel = this.formatMyanmarDateTime(nowMs);
    const updatedToSync: BookDeliveryRecord[] = [];

    const nextList = existing.map((r) => {
      if (!idSet.has(r.id)) return r;
      const updated: BookDeliveryRecord = {
        ...r,
        status: 'shipped',
        editUnlocked: false,
        batchNumber,
        shippingNote: cleanNote,
        shippedAt: timeLabel,
        shippedAtMs: nowMs,
        receivedAt: undefined,
        receivedAtMs: undefined,
        updatedByRole: actor.role,
        updatedAtMs: nowMs,
      };
      updatedToSync.push(updated);
      this.markLocalWrite(updated.id);
      return updated;
    });

    if (updatedToSync.length > 0) {
      this.setItem(STORAGE_KEYS.BOOK_DELIVERIES, nextList);
      SupabaseService.upsertBookDeliveriesBatch(updatedToSync).catch(() => {});
    }

    return { count: updatedToSync.length, batchNumber };
  }

  static updateBookDeliveryStatus(
    recordIds: string[],
    status: BookDeliveryStatus,
    actor: User,
    options?: { batchNumber?: number; shippingNote?: string }
  ): number {
    if (actor.role !== 'admin' && actor.role !== 'co_admin') return 0;
    if (!recordIds || recordIds.length === 0) return 0;
    const idSet = new Set(recordIds);
    const existing = this.getItem<BookDeliveryRecord[]>(STORAGE_KEYS.BOOK_DELIVERIES, []);
    const nowMs = Date.now();
    const timeLabel = this.formatMyanmarDateTime(nowMs);
    const updatedToSync: BookDeliveryRecord[] = [];

    const nextList = existing.map((r) => {
      if (!idSet.has(r.id)) return r;
      const isDispatched = status === 'shipped' || status === 'received';
      const updated: BookDeliveryRecord = {
        ...r,
        status,
        editUnlocked: isDispatched ? false : Boolean(r.editUnlocked),
        batchNumber: isDispatched
          ? options?.batchNumber ?? r.batchNumber
          : undefined,
        shippingNote: isDispatched
          ? options?.shippingNote !== undefined
            ? options.shippingNote.trim() || undefined
            : r.shippingNote
          : undefined,
        shippedAt:
          status === 'shipped'
            ? r.shippedAt || timeLabel
            : status === 'received'
            ? r.shippedAt || timeLabel
            : undefined,
        shippedAtMs:
          status === 'shipped'
            ? r.shippedAtMs || nowMs
            : status === 'received'
            ? r.shippedAtMs || nowMs
            : undefined,
        receivedAt: status === 'received' ? r.receivedAt || timeLabel : undefined,
        receivedAtMs: status === 'received' ? r.receivedAtMs || nowMs : undefined,
        updatedByRole: actor.role,
        updatedAtMs: nowMs,
      };
      updatedToSync.push(updated);
      this.markLocalWrite(updated.id);
      return updated;
    });

    if (updatedToSync.length > 0) {
      this.setItem(STORAGE_KEYS.BOOK_DELIVERIES, nextList);
      SupabaseService.upsertBookDeliveriesBatch(updatedToSync).catch(() => {});
    }
    return updatedToSync.length;
  }

  static confirmStudentBookReceived(
    courseId: string,
    student: User,
    received: boolean
  ): BookDeliveryRecord | null {
    const existing = this.getItem<BookDeliveryRecord[]>(STORAGE_KEYS.BOOK_DELIVERIES, []);
    const target = existing.find((r) => r.courseId === courseId && r.studentId === student.id);
    if (!target) return null;

    const nowMs = Date.now();
    const timeLabel = this.formatMyanmarDateTime(nowMs);
    const nextStatus: BookDeliveryStatus = received
      ? 'received'
      : target.shippedAt || target.shippedAtMs
      ? 'shipped'
      : 'pending';

    const updated: BookDeliveryRecord = {
      ...target,
      status: nextStatus,
      receivedAt: received ? timeLabel : undefined,
      receivedAtMs: received ? nowMs : undefined,
      updatedByRole: student.role,
      updatedAtMs: nowMs,
    };

    const nextList = existing.map((r) => (r.id === target.id ? updated : r));
    this.setItem(STORAGE_KEYS.BOOK_DELIVERIES, nextList);
    this.markLocalWrite(updated.id);

    try {
      SupabaseService.upsertBookDelivery(updated).catch(() => {});
    } catch {
      // ignore
    }

    return updated;
  }

  static deleteBookDelivery(recordId: string, actor: User): boolean {
    const existing = this.getItem<BookDeliveryRecord[]>(STORAGE_KEYS.BOOK_DELIVERIES, []);
    const target = existing.find((r) => r.id === recordId);
    if (!target) return false;
    if (
      actor.role !== 'admin' &&
      actor.role !== 'co_admin' &&
      target.studentId !== actor.id
    ) {
      return false;
    }
    this.recordDeletedIds([recordId]);
    this.setItem(
      STORAGE_KEYS.BOOK_DELIVERIES,
      existing.filter((r) => r.id !== recordId)
    );
    try {
      SupabaseService.deleteRemoteBookDelivery(recordId).catch(() => {});
    } catch {
      // ignore
    }
    return true;
  }

  static async syncBookDeliveriesFromCloud(forceRefresh: boolean = false): Promise<boolean> {
    try {
      const currentUser = this.getCurrentUser();
      if (!currentUser) return false;
      const isStudent = currentUser.role === 'student';
      const remote = await SupabaseService.getRemoteBookDeliveries({
        studentId: isStudent ? currentUser.id : undefined,
        forceRefresh,
      });
      if (!remote) return false;

      const deletedSet = new Set(this.getDeletedIds());
      const local = this.getItem<BookDeliveryRecord[]>(STORAGE_KEYS.BOOK_DELIVERIES, []).filter(
        (r) =>
          r &&
          r.id &&
          !deletedSet.has(r.id) &&
          (!isStudent || r.studentId === currentUser.id)
      );
      const mergedMap = new Map<string, BookDeliveryRecord>();
      local.forEach((r) => mergedMap.set(r.id, r));

      let changed = false;
      for (const rem of remote) {
        if (!rem || !rem.id || deletedSet.has(rem.id)) continue;
        if (isStudent && rem.studentId !== currentUser.id) continue;
        const loc = mergedMap.get(rem.id);
        if (!loc) {
          mergedMap.set(rem.id, rem);
          changed = true;
        } else if ((rem.updatedAtMs || 0) > (loc.updatedAtMs || 0) && !this.isRecentLocalWrite(loc.id, 15_000)) {
          mergedMap.set(rem.id, rem);
          changed = true;
        }
      }

      if (changed) {
        this.setItem(STORAGE_KEYS.BOOK_DELIVERIES, Array.from(mergedMap.values()));
      }
      return changed;
    } catch {
      return false;
    }
  }

  /**
   * Default Library Channel Config for a course (pre-configured with @swanarhacademy YouTube & @dr..si.thu.aung.s TikTok)
   */
  static getDefaultLibraryChannelConfig(courseId: string): LibraryChannelConfig {
    return {
      courseId,
      youtubeChannelUrl: 'https://youtube.com/@swanarhacademy?si=KsKCGtp9Y-enjKnA',
      youtubeHandle: '@swanarhacademy',
      youtubeChannelId: 'UCk0VikA7fYKBuoJkI_cOxRg',
      tiktokProfileUrl: 'https://www.tiktok.com/@dr..si.thu.aung.s?_r=1&_t=ZS-9BidC4ArLuv',
      tiktokHandle: '@dr..si.thu.aung.s',
      autoEmbedLiveFeeds: true,
      defaultEbookNoteAccessRules: {
        enabled: true,
        minAttendancePercentage: 80, // 79% အောက် ကျောင်းသားများအား ကန့်သတ်မည်
        requireAllExamsSubmitted: true,
        requireAllExamsPassed: false,
        requireAllDataFormsSubmitted: true,
        hideWhenRestricted: true, // မကိုက်ညီသူများအား မမြင်ရအောင် ဖျောက်ထားမည်
      },
      updatedAtMs: 0,
    };
  }

  static getLibraryChannelConfig(courseId: string): LibraryChannelConfig {
    const all = this.getItem<Record<string, LibraryChannelConfig>>(
      STORAGE_KEYS.LIBRARY_CHANNEL_CONFIGS,
      {}
    );
    const saved = all[courseId];
    const def = this.getDefaultLibraryChannelConfig(courseId);
    if (!saved) return def;
    const isSwanarh =
      !saved.youtubeHandle ||
      saved.youtubeHandle.toLowerCase().includes('swanarhacademy') ||
      (saved.youtubeChannelUrl || '').toLowerCase().includes('swanarhacademy');
    return {
      ...def,
      ...saved,
      courseId,
      youtubeChannelId:
        saved.youtubeChannelId || (isSwanarh ? 'UCk0VikA7fYKBuoJkI_cOxRg' : def.youtubeChannelId),
      defaultEbookNoteAccessRules: {
        ...def.defaultEbookNoteAccessRules,
        ...(saved.defaultEbookNoteAccessRules || {}),
      },
    };
  }

  static saveLibraryChannelConfig(
    courseId: string,
    patch: Partial<LibraryChannelConfig>,
    actor: User
  ): LibraryChannelConfig {
    if (actor.role !== 'admin' && actor.role !== 'co_admin') {
      return this.getLibraryChannelConfig(courseId);
    }
    const all = {
      ...this.getItem<Record<string, LibraryChannelConfig>>(
        STORAGE_KEYS.LIBRARY_CHANNEL_CONFIGS,
        {}
      ),
    };
    const current = this.getLibraryChannelConfig(courseId);
    const nextConfig: LibraryChannelConfig = {
      ...current,
      ...patch,
      courseId,
      defaultEbookNoteAccessRules: {
        ...current.defaultEbookNoteAccessRules,
        ...(patch.defaultEbookNoteAccessRules || {}),
      },
      updatedAtMs: Date.now(),
    };
    all[courseId] = nextConfig;
    this.setItem(STORAGE_KEYS.LIBRARY_CHANNEL_CONFIGS, all);
    this.markLocalWrite(`libcfg-${courseId}`);

    try {
      SupabaseService.upsertLibraryChannelConfig(nextConfig).catch(() => {});
    } catch {
      // ignore
    }
    return nextConfig;
  }

  private static buildDefaultSeedLibraryItems(courseId: string): LibraryItem[] {
    const defRules: LibraryAccessRules = {
      enabled: true,
      allowedCourseIds: [],
      blockedCourseIds: [],
      minAttendancePercentage: 80,
      requireAllExamsSubmitted: true,
      requireAllExamsPassed: false,
      requireAllDataFormsSubmitted: true,
      hideWhenRestricted: true,
    };
    const baseMs = 1732500000000;
    return [
      {
        id: `lib-seed-note-${courseId}`,
        courseId,
        itemType: 'long_note',
        title: 'သင်တန်း အထူးမှတ်စုနှင့် လေ့လာရန် အနှစ်ချုပ် (Master Study Note)',
        subtitle: 'Swanarh Academy • Special Long-Form Lecture Note',
        category: 'အထူးမှတ်စု (Long Note)',
        description:
          'Roll Call 80% နှင့်အထက် ပြည့်မီပြီး Exam နှင့် အချက်အလက် Form ဖြည့်သွင်းပြီးသော ကျောင်းသားများအတွက် အထူးသင်ခန်းစာ စာရှည်မှတ်စု ဖြစ်ပါသည်။',
        content: `# Swanarh Academy — အထူးသင်ခန်းစာ စာရှည်မှတ်စု (Long-Form Study Note)

ဤအထူးမှတ်စုသည် သင်တန်းတွင် ပုံမှန်တက်ရောက်ပြီး (**Roll Call 80% နှင့်အထက်** ရှိသူများ)၊ **Exam** နှင့် **ကျောင်းသားအချက်အလက် Form** အပြည့်အစုံ ဖြည့်သွင်းထားသော ကျောင်းသား/သူများအတွက်သာ သီးသန့်ဖတ်ရှုနိုင်ရန် စီစဉ်ထားခြင်း ဖြစ်ပါသည်။

---

## ၁။ သင်ခန်းစာ အဓိက အနှစ်ချုပ် (Core Takeaways)
သင်တန်းကာလအတွင်း လေ့လာခဲ့သမျှ သဘောတရားများကို လက်တွေ့အသုံးချနိုင်ရန် အောက်ပါ အချက် (၃) ချက်ကို အဓိက မှတ်သားထားရန် လိုအပ်ပါသည် —

1. **အခြေခံ သဘောတရားများကို စနစ်တကျ နားလည်ခြင်း (Foundation Mastery)**
   သင်ခန်းစာတစ်ခုချင်းစီ၏ အဓိက သော့ချက်များကို အလွတ်ကျက်မှတ်ခြင်းထက် သဘောတရားကို နားလည်အောင် လေ့ကျင့်ပါ။
2. **နေ့စဉ် လက်တွေ့လေ့ကျင့်ခြင်း (Daily Practice & Application)**
   သင်တန်းမှ ပေးအပ်သော လေ့ကျင့်ခန်းများနှင့် စာမေးပွဲမေးခွန်းများကို အချိန်မှန် ပြန်လည်လေ့ကျင့်ပါ။
3. **သံသယရှိသည့် အချက်များကို ချက်ချင်းမေးမြန်းခြင်း (Active Feedback Loop)**
   နားမလည်သည့် အပိုင်းများရှိပါက Classroom ၏ သီးသန့်စာ (Private Notes) မှတစ်ဆင့် ဆရာများထံ တိုက်ရိုက်မေးမြန်းနိုင်ပါသည်။

---

## ၂။ စာဖတ်ရှုရာတွင် အသုံးပြုနိုင်သော စနစ်များ (Smart Reader Features)
* **Font Size ချိန်ညှိခြင်း (A- / A+)**: မိမိဖုန်း သို့မဟုတ် ကွန်ပျူတာနှင့် အဆင်ပြေဆုံး စာလုံးအရွယ်အစားကို ချိန်ညှိဖတ်ရှုနိုင်ပါသည်။
* **Reading Theme ပြောင်းလဲခြင်း**: မျက်စိမညောင်းစေရန် Light, Sepia (စာအုပ်ဝါရောင်), Dark Mode တို့ကို ရွေးချယ်နိုင်ပါသည်။
* **Official Classroom Logo Watermark**: စာဖတ်နေစဉ် Swanarh Academy ၏ တရားဝင် Classroom Logo နှင့် ကျောင်းသားအမည် Watermark ပါဝင်ပါသည်။`,
        authorName: 'Dr. Si Thu Aung (Swanarh Academy)',
        authorRole: 'admin',
        isPinned: true,
        watermarkProtected: true,
        accessRules: defRules,
        createdAt: 'Nov 25, 2026',
        createdAtMs: baseMs + 3000,
        updatedAtMs: baseMs + 3000,
      },
      {
        id: `lib-seed-ebook-${courseId}`,
        courseId,
        itemType: 'ebook',
        title: 'Swanarh Academy — သင်တန်းလက်စွဲ eBook (Official Course eBook)',
        subtitle: 'Dr. Si Thu Aung • Swanarh Academy Digital Library',
        category: 'သင်တန်းစာအုပ် (eBook)',
        description:
          'သင်တန်းသားများ အချိန်မရွေး ပြန်လည်ဖတ်ရှုလေ့လာနိုင်သော တရားဝင် eBook နှင့် အထူးရည်ညွှန်းစာအုပ် ဖြစ်ပါသည်။ (သတ်မှတ်ထားသော အတန်း၊ Roll Call 80% နှင့် Exam/Form ပြည့်မီသူများသာ မြင်တွေ့ဖတ်ရှုနိုင်ပါသည်)',
        content: `# Swanarh Academy — သင်တန်းလက်စွဲ eBook

ဤ eBook တွင် သင်တန်းတစ်ခုလုံး၏ အခန်းအလိုက် သင်ခန်းစာများ၊ ပုံစံများနှင့် အထူးမှတ်သားဖွယ်ရာ လမ်းညွှန်ချက်များကို စုစည်းဖော်ပြထားပါသည်။

## အခန်း (၁) — မိတ်ဆက်နှင့် အခြေခံလမ်းညွှန်
သင်တန်း၏ ရည်ရွယ်ချက်နှင့် လေ့လာမှုပုံစံများကို စနစ်တကျ ဖတ်ရှုနိုင်ပါသည်။ ဆရာများမှ PDF ဖိုင် သို့မဟုတ် Google Drive eBook Link များကိုလည်း ဤနေရာတွင် တိုက်ရိုက်ထည့်သွင်းပေးထားနိုင်ပြီး ကျောင်းသားများမှ App အတွင်း၌ပင် တိုက်ရိုက်ဖတ်ရှုနိုင်ပါသည်။`,
        fileName: 'Swanarh_Academy_Course_Handbook.pdf',
        fileSize: 'Digital Edition',
        authorName: 'Dr. Si Thu Aung (Swanarh Academy)',
        authorRole: 'admin',
        isPinned: true,
        watermarkProtected: true,
        accessRules: defRules,
        createdAt: 'Nov 25, 2026',
        createdAtMs: baseMs + 2000,
        updatedAtMs: baseMs + 2000,
      },
    ];
  }

  static getLibraryItems(courseId?: string): LibraryItem[] {
    const deletedSet = new Set(this.getDeletedIds());
    // Also filter out legacy seed YouTube/TikTok channel placeholder cards so they never show
    const stored = this.getItem<LibraryItem[]>(STORAGE_KEYS.LIBRARY_ITEMS, []).filter(
      (item) =>
        item &&
        item.id &&
        !deletedSet.has(item.id) &&
        !item.id.startsWith('lib-seed-yt-') &&
        !item.id.startsWith('lib-seed-tt-')
    );

    const targetKey = courseId || 'GLOBAL_LIBRARY';
    const courseItems = courseId
      ? stored.filter((item) => item.courseId === courseId || item.courseId === 'GLOBAL_LIBRARY')
      : stored;

    const hasAnyOrDeletedSeed =
      courseItems.length > 0 ||
      deletedSet.has(`lib-seed-note-${targetKey}`) ||
      deletedSet.has(`lib-seed-ebook-${targetKey}`);

    if (!hasAnyOrDeletedSeed) {
      const seeds = this.buildDefaultSeedLibraryItems(targetKey).filter(
        (s) => !deletedSet.has(s.id)
      );
      const combined = [...seeds, ...stored];
      this.setItem(STORAGE_KEYS.LIBRARY_ITEMS, combined);
      return seeds;
    }

    return [...courseItems].sort((a, b) => {
      if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
        return a.isPinned ? -1 : 1;
      }
      return (b.createdAtMs || 0) - (a.createdAtMs || 0);
    });
  }

  /**
   * Evaluates whether a student meets the access rules for a given LibraryItem (or custom LibraryAccessRules).
   * Checks:
   * 1. Allowed Classes (allowedCourseIds) & Blocked Classes (blockedCourseIds)
   * 2. Roll Call / Attendance percentage across the relevant class(es) (e.g. >= 80%, blocking <= 79%)
   * 3. Course Exam completion / passing (quizzes where itemType !== 'data_form')
   * 4. Student Data Form submission (quizzes where itemType === 'data_form')
   */
  static evaluateLibraryItemAccess(
    courseId: string,
    student: User,
    rules?: LibraryAccessRules,
    itemType?: LibraryItemType
  ): {
    allowed: boolean;
    hideCompletely: boolean;
    classMet: boolean;
    attendancePct: number;
    requiredAttendancePct: number;
    attendanceMet: boolean;
    totalExams: number;
    submittedExams: number;
    passedExams: number;
    examsMet: boolean;
    totalDataForms: number;
    submittedDataForms: number;
    dataFormsMet: boolean;
    missingReasons: string[];
  } {
    const allCourses = this.getItem<Course[]>(STORAGE_KEYS.COURSES, INITIAL_COURSES);
    const studentCourses = allCourses.filter((c) =>
      Array.isArray(c.enrolledStudentIds) && c.enrolledStudentIds.includes(student.id)
    );
    const studentCourseIdSet = new Set(studentCourses.map((c) => c.id));

    // Determine which course(s) to evaluate Roll Call, Exam, and Data Form against
    let evaluationCourseIds: string[] = [];
    if (rules?.allowedCourseIds && rules.allowedCourseIds.length > 0) {
      const matchingAllowed = rules.allowedCourseIds.filter((id) => studentCourseIdSet.has(id));
      evaluationCourseIds =
        matchingAllowed.length > 0 ? matchingAllowed : rules.allowedCourseIds;
    } else if (courseId && courseId !== 'GLOBAL_LIBRARY') {
      evaluationCourseIds = [courseId];
    } else if (studentCourses.length > 0) {
      evaluationCourseIds = studentCourses.map((c) => c.id);
    } else if (allCourses.length > 0) {
      evaluationCourseIds = [allCourses[0].id];
    }

    // Aggregate Attendance %, Exams, and Data Forms across the evaluation courses
    let maxAttendancePct = 0;
    let totalExams = 0;
    let submittedExams = 0;
    let passedExams = 0;
    let totalDataForms = 0;
    let submittedDataForms = 0;

    if (evaluationCourseIds.length === 0) {
      maxAttendancePct = 0;
    } else {
      for (const cid of evaluationCourseIds) {
        const attStats = this.getStudentAttendanceStats(cid, student.id);
        if (attStats.percentage > maxAttendancePct) {
          maxAttendancePct = attStats.percentage;
        }
        const quizzes = this.getQuizzes(cid);
        const cExams = quizzes.filter((q) => q.itemType !== 'data_form');
        const cForms = quizzes.filter((q) => q.itemType === 'data_form');

        totalExams += cExams.length;
        for (const exam of cExams) {
          const subs = this.getQuizSubmissions(exam.id, student.id);
          if (subs.length > 0) {
            submittedExams++;
            if (subs.some((s) => s.passed)) {
              passedExams++;
            }
          }
        }

        totalDataForms += cForms.length;
        for (const form of cForms) {
          const subs = this.getQuizSubmissions(form.id, student.id);
          if (subs.length > 0) {
            submittedDataForms++;
          }
        }
      }
    }

    // Staff (Admin / Co-Admin) or YouTube/TikTok videos always have full unrestricted access for every student
    if (
      student.role === 'admin' ||
      student.role === 'co_admin' ||
      itemType === 'youtube' ||
      itemType === 'tiktok'
    ) {
      return {
        allowed: true,
        hideCompletely: false,
        classMet: true,
        attendancePct: student.role === 'admin' || student.role === 'co_admin' ? 100 : maxAttendancePct,
        requiredAttendancePct: itemType === 'youtube' || itemType === 'tiktok' ? 0 : rules?.minAttendancePercentage || 0,
        attendanceMet: true,
        totalExams,
        submittedExams,
        passedExams,
        examsMet: true,
        totalDataForms,
        submittedDataForms,
        dataFormsMet: true,
        missingReasons: [],
      };
    }

    const missingReasons: string[] = [];
    let classMet = true;

    // Check Blocked Classes first (regardless of whether rules.enabled is true if blockedCourseIds is set)
    if (rules?.blockedCourseIds && rules.blockedCourseIds.length > 0) {
      const isEnrolledInBlocked = rules.blockedCourseIds.some((id) => studentCourseIdSet.has(id));
      if (isEnrolledInBlocked) {
        classMet = false;
        missingReasons.push('သင်၏ အတန်းအတွက် ဤစာအုပ်/မှတ်စုကို ကန့်သတ်ဖျောက်ထားပါသည်');
      }
    }

    // Check Allowed Classes
    if (rules?.allowedCourseIds && rules.allowedCourseIds.length > 0) {
      const isEnrolledInAllowed = rules.allowedCourseIds.some((id) => studentCourseIdSet.has(id));
      if (!isEnrolledInAllowed) {
        classMet = false;
        const allowedNames = allCourses
          .filter((c) => rules.allowedCourseIds?.includes(c.id))
          .map((c) => c.code || c.title)
          .join(', ');
        missingReasons.push(
          `သတ်မှတ်ထားသော အတန်း (${allowedNames || 'Selected Class'}) မှ ကျောင်းသားများသာ မြင်တွေ့ဖတ်ရှုခွင့်ရှိပါသည်`
        );
      }
    }

    if (!rules || !rules.enabled) {
      const allowedIfOnlyClassCheck = classMet;
      return {
        allowed: allowedIfOnlyClassCheck,
        hideCompletely: !allowedIfOnlyClassCheck,
        classMet,
        attendancePct: maxAttendancePct,
        requiredAttendancePct: 0,
        attendanceMet: true,
        totalExams,
        submittedExams,
        passedExams,
        examsMet: true,
        totalDataForms,
        submittedDataForms,
        dataFormsMet: true,
        missingReasons,
      };
    }

    // 1. Check Roll Call % requirement
    const reqAtt = Number(rules.minAttendancePercentage || 0);
    const attendanceMet = reqAtt <= 0 || maxAttendancePct >= reqAtt;
    if (!attendanceMet) {
      missingReasons.push(
        `Roll Call အနည်းဆုံး ${reqAtt}% ပြည့်မီရန် လိုအပ်ပါသည် (လက်ရှိ Roll Call: ${maxAttendancePct}%)`
      );
    }

    // 2. Check Exam completion / passing
    let examsMet = true;
    if (rules.requireAllExamsPassed && totalExams > 0) {
      if (passedExams < totalExams) {
        examsMet = false;
        missingReasons.push(
          `Exam စာမေးပွဲ အောင်မြင်ပြီးသူ ဖြစ်ရပါမည် (${passedExams}/${totalExams} ခု အောင်မြင်ထားသည်)`
        );
      }
    } else if (rules.requireAllExamsSubmitted && totalExams > 0) {
      if (submittedExams < totalExams) {
        examsMet = false;
        missingReasons.push(
          `Exam စာမေးပွဲ ဖြေဆိုပြီးသူ ဖြစ်ရပါမည် (${submittedExams}/${totalExams} ခု ဖြေဆိုထားသည်)`
        );
      }
    }

    // 3. Check Student Data Form completion
    let dataFormsMet = true;
    if (rules.requireAllDataFormsSubmitted && totalDataForms > 0) {
      if (submittedDataForms < totalDataForms) {
        dataFormsMet = false;
        missingReasons.push(
          `ကျောင်းသားအချက်အလက် Form ဖြည့်သွင်းပြီးသူ ဖြစ်ရပါမည် (${submittedDataForms}/${totalDataForms} ခု ဖြည့်ထားသည်)`
        );
      }
    }

    // 4. Optional specific quiz/form IDs check
    if (Array.isArray(rules.requiredQuizIds) && rules.requiredQuizIds.length > 0) {
      const allQuizzes = this.getItem<Quiz[]>(STORAGE_KEYS.QUIZZES, INITIAL_QUIZZES);
      for (const qId of rules.requiredQuizIds) {
        const targetQuiz = allQuizzes.find((q) => q.id === qId);
        if (!targetQuiz) continue;
        const subs = this.getQuizSubmissions(targetQuiz.id, student.id);
        if (subs.length === 0) {
          if (targetQuiz.itemType === 'data_form') {
            dataFormsMet = false;
          } else {
            examsMet = false;
          }
          missingReasons.push(`"${targetQuiz.title}" ဖြည့်သွင်း/ဖြေဆိုရန် လိုအပ်ပါသည်`);
        }
      }
    }

    const allowed =
      classMet && attendanceMet && examsMet && dataFormsMet && missingReasons.length === 0;
    return {
      allowed,
      hideCompletely: !allowed && (Boolean(rules.hideWhenRestricted) || !classMet),
      classMet,
      attendancePct: maxAttendancePct,
      requiredAttendancePct: reqAtt,
      attendanceMet,
      totalExams,
      submittedExams,
      passedExams,
      examsMet,
      totalDataForms,
      submittedDataForms,
      dataFormsMet,
      missingReasons,
    };
  }

  static saveLibraryItem(
    input: {
      id?: string;
      course: Course;
      itemType: LibraryItemType;
      title: string;
      subtitle?: string;
      category?: string;
      description?: string;
      content?: string;
      fileUrl?: string;
      fileName?: string;
      fileSize?: string;
      coverImage?: string;
      videoUrl?: string;
      embedId?: string;
      channelHandle?: string;
      isPinned?: boolean;
      watermarkProtected?: boolean;
      allowDownload?: boolean;
      accessRules: LibraryAccessRules;
    },
    actor: User
  ): LibraryItem {
    if (actor.role !== 'admin' && actor.role !== 'co_admin') {
      throw new Error('ဆရာ (Admin / Co-Admin) များသာ စာကြည့်တိုက်တွင် ထည့်သွင်း/ပြင်ဆင်နိုင်ပါသည်။');
    }
    // Ensure seed items exist before modifying
    this.getLibraryItems(input.course.id);
    const existing = this.getItem<LibraryItem[]>(STORAGE_KEYS.LIBRARY_ITEMS, []);
    const nowMs = Date.now();
    const timeLabel = this.formatMyanmarDateTime(nowMs);

    const matchIdx = input.id ? existing.findIndex((i) => i.id === input.id) : -1;
    const prev = matchIdx >= 0 ? existing[matchIdx] : undefined;
    const itemId =
      prev?.id ||
      input.id ||
      `lib-${input.course.id}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;

    this.unmarkDeletedId(itemId);

    const safeFileUrl =
      input.fileUrl &&
      /^(https?:\/\/|data:application\/pdf;base64,|data:application\/epub\+zip;base64,)/i.test(
        input.fileUrl.trim()
      )
        ? input.fileUrl.trim()
        : undefined;
    const safeVideoUrl =
      input.videoUrl && /^https?:\/\//i.test(input.videoUrl.trim())
        ? input.videoUrl.trim()
        : undefined;

    const record: LibraryItem = {
      id: itemId,
      courseId: input.course.id,
      courseCode: input.course.code,
      courseTitle: input.course.title,
      itemType: input.itemType,
      title: input.title.trim(),
      subtitle: input.subtitle?.trim() || undefined,
      category: input.category?.trim() || undefined,
      description: input.description?.trim() || undefined,
      content: input.content || undefined,
      fileUrl: safeFileUrl,
      fileName: input.fileName?.trim() || undefined,
      fileSize: input.fileSize?.trim() || undefined,
      coverImage: input.coverImage?.trim() || undefined,
      videoUrl: safeVideoUrl,
      embedId: input.embedId?.trim() || undefined,
      channelHandle: input.channelHandle?.trim() || undefined,
      authorName: prev?.authorName || actor.name,
      authorRole: prev?.authorRole || actor.role,
      isPinned: Boolean(input.isPinned),
      watermarkProtected:
        input.watermarkProtected !== undefined
          ? Boolean(input.watermarkProtected)
          : input.itemType === 'ebook' || input.itemType === 'long_note',
      allowDownload:
        input.allowDownload !== undefined
          ? Boolean(input.allowDownload)
          : prev?.allowDownload !== undefined
          ? Boolean(prev.allowDownload)
          : false,
      accessRules:
        input.itemType === 'youtube' || input.itemType === 'tiktok'
          ? {
              enabled: false,
              allowedCourseIds: [],
              blockedCourseIds: [],
              minAttendancePercentage: 0,
              requireAllExamsSubmitted: false,
              requireAllExamsPassed: false,
              requireAllDataFormsSubmitted: false,
              requiredQuizIds: [],
              hideWhenRestricted: false,
            }
          : {
              enabled: Boolean(input.accessRules.enabled),
              allowedCourseIds: Array.isArray(input.accessRules.allowedCourseIds)
                ? input.accessRules.allowedCourseIds
                : [],
              blockedCourseIds: Array.isArray(input.accessRules.blockedCourseIds)
                ? input.accessRules.blockedCourseIds
                : [],
              minAttendancePercentage: Number(input.accessRules.minAttendancePercentage ?? 80),
              requireAllExamsSubmitted: Boolean(input.accessRules.requireAllExamsSubmitted),
              requireAllExamsPassed: Boolean(input.accessRules.requireAllExamsPassed),
              requireAllDataFormsSubmitted: Boolean(input.accessRules.requireAllDataFormsSubmitted),
              requiredQuizIds: input.accessRules.requiredQuizIds || [],
              hideWhenRestricted:
                input.accessRules.hideWhenRestricted !== undefined
                  ? Boolean(input.accessRules.hideWhenRestricted)
                  : true,
            },
      createdAt: prev?.createdAt || timeLabel,
      createdAtMs: prev?.createdAtMs || nowMs,
      updatedAtMs: nowMs,
    };

    const nextList =
      matchIdx >= 0
        ? existing.map((item, idx) => (idx === matchIdx ? record : item))
        : [record, ...existing];

    this.setItem(STORAGE_KEYS.LIBRARY_ITEMS, nextList);
    this.markLocalWrite(record.id);

    // Sync to cloud (strip huge >180KB data URLs from cloud notification payload if needed to stay within row limits)
    try {
      const cloudRecord: LibraryItem =
        record.fileUrl && record.fileUrl.startsWith('data:') && record.fileUrl.length > 180_000
          ? { ...record, fileUrl: undefined }
          : record;
      SupabaseService.upsertLibraryItem(cloudRecord).catch(() => {});
    } catch {
      // ignore
    }

    return record;
  }

  static toggleLibraryItemDownloadPermission(
    itemId: string,
    allowDownload: boolean,
    actor: User
  ): LibraryItem | null {
    if (actor.role !== 'admin' && actor.role !== 'co_admin') {
      throw new Error('ဆရာ (Admin / Co-Admin) များသာ eBook Download ခွင့်ပြုချက်ကို ပြောင်းလဲနိုင်ပါသည်။');
    }
    const existing = this.getItem<LibraryItem[]>(STORAGE_KEYS.LIBRARY_ITEMS, []);
    const idx = existing.findIndex((i) => i.id === itemId);
    if (idx < 0) return null;

    const nowMs = Date.now();
    const updated: LibraryItem = {
      ...existing[idx],
      allowDownload: Boolean(allowDownload),
      updatedAtMs: nowMs,
    };

    const nextList = existing.map((item, i) => (i === idx ? updated : item));
    this.setItem(STORAGE_KEYS.LIBRARY_ITEMS, nextList);
    this.markLocalWrite(updated.id);

    try {
      const cloudRecord: LibraryItem =
        updated.fileUrl && updated.fileUrl.startsWith('data:') && updated.fileUrl.length > 180_000
          ? { ...updated, fileUrl: undefined }
          : updated;
      SupabaseService.upsertLibraryItem(cloudRecord).catch(() => {});
    } catch {
      // ignore
    }

    return updated;
  }

  static bulkUpdateLibraryAccessRules(
    courseId: string,
    targetTypes: LibraryItemType[],
    accessRules: LibraryAccessRules,
    actor: User
  ): number {
    if (actor.role !== 'admin' && actor.role !== 'co_admin') return 0;
    this.getLibraryItems(courseId);
    const existing = this.getItem<LibraryItem[]>(STORAGE_KEYS.LIBRARY_ITEMS, []);
    const typeSet = new Set(targetTypes);
    const nowMs = Date.now();
    const updatedItems: LibraryItem[] = [];

    const nextList = existing.map((item) => {
      if (item.courseId !== courseId || !typeSet.has(item.itemType)) return item;
      const updated: LibraryItem = {
        ...item,
        accessRules: { ...accessRules },
        updatedAtMs: nowMs,
      };
      updatedItems.push(updated);
      this.markLocalWrite(updated.id);
      return updated;
    });

    if (updatedItems.length > 0) {
      this.setItem(STORAGE_KEYS.LIBRARY_ITEMS, nextList);
      updatedItems.forEach((item, idx) => {
        const cloudRecord: LibraryItem =
          item.fileUrl && item.fileUrl.startsWith('data:') && item.fileUrl.length > 180_000
            ? { ...item, fileUrl: undefined }
            : item;
        SupabaseService.upsertLibraryItem(cloudRecord, idx > 0).catch(() => {});
      });
    }
    return updatedItems.length;
  }

  static deleteLibraryItem(itemId: string, actor: User): boolean {
    if (actor.role !== 'admin' && actor.role !== 'co_admin') return false;
    const existing = this.getItem<LibraryItem[]>(STORAGE_KEYS.LIBRARY_ITEMS, []);
    this.recordDeletedIds([itemId]);
    this.setItem(
      STORAGE_KEYS.LIBRARY_ITEMS,
      existing.filter((item) => item.id !== itemId)
    );
    try {
      SupabaseService.deleteRemoteLibraryItem(itemId).catch(() => {});
    } catch {
      // ignore
    }
    return true;
  }

  static async syncLibraryFromCloud(
    courseId?: string,
    forceRefresh: boolean = false
  ): Promise<boolean> {
    try {
      const remote = await SupabaseService.getRemoteLibraryData({
        courseId,
        forceRefresh,
      });
      if (!remote) return false;

      const deletedSet = new Set(this.getDeletedIds());
      const localItems = this.getItem<LibraryItem[]>(STORAGE_KEYS.LIBRARY_ITEMS, []).filter(
        (i) => i && i.id && !deletedSet.has(i.id)
      );
      const itemMap = new Map<string, LibraryItem>();
      localItems.forEach((i) => itemMap.set(i.id, i));

      let changed = false;
      for (const rem of remote.items) {
        if (!rem || !rem.id || deletedSet.has(rem.id)) continue;
        const loc = itemMap.get(rem.id);
        if (!loc) {
          itemMap.set(rem.id, rem);
          changed = true;
        } else if (
          (rem.updatedAtMs || 0) > (loc.updatedAtMs || 0) &&
          !this.isRecentLocalWrite(loc.id, 15_000)
        ) {
          // Preserve local data-url fileUrl if cloud payload omitted it for size
          itemMap.set(rem.id, {
            ...rem,
            fileUrl: rem.fileUrl || loc.fileUrl,
          });
          changed = true;
        }
      }

      if (changed) {
        this.setItem(STORAGE_KEYS.LIBRARY_ITEMS, Array.from(itemMap.values()));
      }

      if (remote.configs && remote.configs.length > 0) {
        const localConfigs = {
          ...this.getItem<Record<string, LibraryChannelConfig>>(
            STORAGE_KEYS.LIBRARY_CHANNEL_CONFIGS,
            {}
          ),
        };
        let cfgChanged = false;
        for (const remCfg of remote.configs) {
          if (!remCfg || !remCfg.courseId) continue;
          const locCfg = localConfigs[remCfg.courseId];
          if (
            !locCfg ||
            ((remCfg.updatedAtMs || 0) > (locCfg.updatedAtMs || 0) &&
              !this.isRecentLocalWrite(`libcfg-${remCfg.courseId}`, 15_000))
          ) {
            localConfigs[remCfg.courseId] = remCfg;
            cfgChanged = true;
          }
        }
        if (cfgChanged) {
          this.setItem(STORAGE_KEYS.LIBRARY_CHANNEL_CONFIGS, localConfigs);
          changed = true;
        }
      }

      return changed;
    } catch {
      return false;
    }
  }

  static addNotification(item: Omit<NotificationItem, 'id' | 'createdAt' | 'isRead'>): NotificationItem {
    this.purgeExpiredNotifications();
    const notifs = this.getItem<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, INITIAL_NOTIFICATIONS);
    const nowMs = Date.now();
    const timeLabel = new Date(nowMs).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    const newNotif: NotificationItem = {
      ...item,
      id: `notif-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: timeLabel,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + NOTIFICATION_TTL_MS,
      isRead: false,
    };
    this.setItem(STORAGE_KEYS.NOTIFICATIONS, [newNotif, ...notifs]);
    try {
      SupabaseService.upsertNotifications([newNotif]).catch(() => {});
    } catch {
      // ignore
    }
    return newNotif;
  }

  /**
   * Dispatches a classroom post notification to every student enrolled in `course.enrolledStudentIds`.
   * Each notification is stamped with a 30-minute expiration window (`expiresAtMs`) and synced to Supabase,
   * after which it is automatically deleted from both local storage and Supabase.
   */
  static notifyEnrolledStudentsOfCoursePost(
    course: Course,
    post: CoursePost,
    authorName: string,
    authorRole: UserRole
  ): number {
    if (!course.enrolledStudentIds || course.enrolledStudentIds.length === 0) {
      return 0;
    }

    // Deduplicate by post.id so the same post can NEVER trigger notifications more than once
    const notifiedPostIds = new Set(
      this.getItem<string[]>(STORAGE_KEYS.NOTIFIED_POST_IDS, [])
    );
    if (notifiedPostIds.has(post.id)) {
      return 0;
    }

    this.purgeExpiredNotifications();

    const nowMs = Date.now();
    const postCreatedMs =
      post.createdAtMs ||
      this.extractTimestampFromId(post.id) ||
      nowMs;

    // Do not create notifications if the post is already older than 30 minutes
    if (nowMs - postCreatedMs >= NOTIFICATION_TTL_MS) {
      return 0;
    }

    notifiedPostIds.add(post.id);
    this.setItem(
      STORAGE_KEYS.NOTIFIED_POST_IDS,
      Array.from(notifiedPostIds).slice(-500)
    );

    const expiresMs = postCreatedMs + NOTIFICATION_TTL_MS;
    const notifs = this.getItem<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, INITIAL_NOTIFICATIONS);
    const roleLabel =
      authorRole === 'admin'
        ? 'Admin (ဆရာ)'
        : authorRole === 'co_admin'
        ? 'Co-Admin (တွဲဖက်ဆရာ)'
        : 'Instructor';

    const typeLabel =
      post.postType === 'lesson'
        ? 'သင်ခန်းစာအသစ် (New Lesson)'
        : post.postType === 'resource'
        ? 'သင်ထောက်ကူဖိုင် (New Resource)'
        : 'ကြေညာချက်အသစ် (New Announcement)';

    const timeLabel = this.formatPostTimestamp(postCreatedMs);
    const broadcastId = `notif-course-post-${post.id}`;
    const alreadyExists = notifs.some((n) => n.id === broadcastId || n.postId === post.id);

    if (!alreadyExists) {
      const broadcastNotif: NotificationItem = {
        id: broadcastId,
        userId: 'COURSE_BROADCAST',
        courseId: course.id,
        courseCode: course.code,
        courseTitle: course.title,
        postId: post.id,
        authorName,
        authorRole,
        title: `📢 [${course.code}] ${typeLabel}: ${post.title}`,
        message: `${authorName} (${roleLabel}) မှ "${course.title}" အတန်းတွင် ပို့စ်အသစ် တင်ထားပါသည်။`,
        type: 'post',
        isRead: false,
        createdAt: timeLabel,
        createdAtMs: postCreatedMs,
        expiresAtMs: expiresMs,
      };

      this.setItem(STORAGE_KEYS.NOTIFICATIONS, [broadcastNotif, ...notifs]);

      // Sync ONLY 1 course-broadcast notification row to Supabase instead of N rows per student!
      // (Cuts Supabase notifications table writes, Realtime messages & Log Ingestion by 99.8%!)
      try {
        SupabaseService.upsertNotifications([broadcastNotif]).catch(() => {});
      } catch {
        // ignore
      }

      // Mark seen on the sender's device so it doesn't double-ring, and trigger if student
      const loggedUser = this.getCurrentUser();
      if (loggedUser && loggedUser.role !== 'student') {
        markDeviceNotifIdsSeen([broadcastNotif.id]);
      } else if (
        loggedUser &&
        loggedUser.role === 'student' &&
        course.enrolledStudentIds.includes(loggedUser.id)
      ) {
        dispatchDeviceNotification({
          id: broadcastNotif.id,
          title: broadcastNotif.title,
          body: broadcastNotif.message,
          courseId: course.id,
          targetTab: 'stream',
          variant: 'post',
          createdAtLabel: timeLabel,
        });
      }
    }

    return course.enrolledStudentIds.length;
  }

  /**
   * Returns the active Telegram Hotline & Error Support Channel configuration.
   */
  static getTelegramHotlineConfig(): TelegramHotlineConfig {
    const stored = this.getItem<Partial<TelegramHotlineConfig> | null>(
      STORAGE_KEYS.TELEGRAM_HOTLINE_CONFIG,
      null
    );
    if (!stored || typeof stored !== 'object') {
      return { ...DEFAULT_TELEGRAM_HOTLINE_CONFIG };
    }
    const rawUrl = (stored.telegramUrl || '').trim();
    const isLegacyDefault =
      !rawUrl || rawUrl === 'https://t.me/swanarhacademy' || rawUrl === '@swanarhacademy';
    const resolvedUrl = isLegacyDefault
      ? DEFAULT_TELEGRAM_HOTLINE_CONFIG.telegramUrl
      : rawUrl;
    const rawHandle = (stored.telegramHandle || '').trim();
    const resolvedHandle =
      !rawHandle || rawHandle === '@swanarhacademy'
        ? DEFAULT_TELEGRAM_HOTLINE_CONFIG.telegramHandle
        : rawHandle;

    const rawWelcome = (stored.welcomeMessage || '').trim();
    const isLegacyWelcome =
      !rawWelcome ||
      rawWelcome.startsWith('Classroom အသုံးပြုရာတွင် Login ဝင်မရခြင်း၊ Attendance နှိပ်မရခြင်း');

    return {
      ...DEFAULT_TELEGRAM_HOTLINE_CONFIG,
      ...stored,
      channelTitle:
        (stored.channelTitle || '').trim() || DEFAULT_TELEGRAM_HOTLINE_CONFIG.channelTitle,
      telegramUrl: resolvedUrl,
      telegramHandle: resolvedHandle,
      welcomeMessage: isLegacyWelcome
        ? DEFAULT_TELEGRAM_HOTLINE_CONFIG.welcomeMessage
        : rawWelcome,
    };
  }

  /**
   * Normalizes any Telegram input (`@username`, `t.me/username`, `https://t.me/...`) into a valid `https://t.me/...` URL.
   */
  static normalizeTelegramUrl(rawInput: string): string {
    const trimmed = (rawInput || '').trim();
    if (!trimmed) return 'https://t.me/swanarhhotline';
    if (/^https?:\/\/(t\.me|telegram\.me)\//i.test(trimmed)) {
      return trimmed;
    }
    if (/^(t\.me|telegram\.me)\//i.test(trimmed)) {
      return `https://${trimmed}`;
    }
    const handleClean = trimmed.replace(/^@+/, '').replace(/^https?:\/+/i, '').replace(/^(t\.me|telegram\.me)\//i, '').replace(/\s+/g, '');
    if (handleClean) {
      return `https://t.me/${handleClean}`;
    }
    return 'https://t.me/swanarhhotline';
  }

  /**
   * Saves updated Telegram Hotline & Error Support Channel configuration locally and syncs to Supabase Cloud immediately.
   */
  static saveTelegramHotlineConfig(
    partial: Partial<TelegramHotlineConfig>,
    actor?: User | null
  ): TelegramHotlineConfig {
    const current = this.getTelegramHotlineConfig();
    const effectiveActor = actor || this.getCurrentUser();
    if (
      !effectiveActor ||
      (effectiveActor.role !== 'admin' && effectiveActor.role !== 'co_admin')
    ) {
      return current;
    }
    const nowMs = Date.now();
    const nowLabel = new Date(nowMs).toLocaleString('en-US', {
      timeZone: 'Asia/Yangon',
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    const rawUrl = (partial.telegramUrl ?? current.telegramUrl).trim();
    const normalizedUrl = this.normalizeTelegramUrl(rawUrl);
    const derivedHandle =
      (partial.telegramHandle ?? current.telegramHandle ?? '').trim() ||
      (normalizedUrl.includes('t.me/')
        ? `@${normalizedUrl.split('t.me/')[1]?.split(/[/?#]/)[0] || 'swanarhacademy'}`
        : '@swanarhacademy');

    const updated: TelegramHotlineConfig = {
      ...current,
      ...partial,
      enabled: partial.enabled !== undefined ? Boolean(partial.enabled) : current.enabled,
      channelTitle:
        (partial.channelTitle ?? current.channelTitle).trim() ||
        DEFAULT_TELEGRAM_HOTLINE_CONFIG.channelTitle,
      telegramUrl: normalizedUrl,
      telegramHandle: derivedHandle.startsWith('@') ? derivedHandle : `@${derivedHandle}`,
      backupTelegramUrl: (partial.backupTelegramUrl ?? current.backupTelegramUrl ?? '').trim(),
      viberOrPhone: (partial.viberOrPhone ?? current.viberOrPhone ?? '').trim(),
      operatingHours: (partial.operatingHours ?? current.operatingHours ?? '').trim(),
      welcomeMessage:
        (partial.welcomeMessage ?? current.welcomeMessage).trim() ||
        DEFAULT_TELEGRAM_HOTLINE_CONFIG.welcomeMessage,
      updatedAt: `${nowLabel} MMT`,
      updatedAtMs: nowMs,
      updatedBy: actor?.name || current.updatedBy || 'Admin',
    };

    this.markLocalWrite('telegram-hotline-cfg');
    this.setItem(STORAGE_KEYS.TELEGRAM_HOTLINE_CONFIG, updated);

    try {
      SupabaseService.upsertRemoteTelegramHotlineConfig(updated).catch(() => {});
    } catch {
      // ignore
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('telegram-hotline-updated', { detail: updated }));
    }

    return updated;
  }

  /**
   * Pulls the latest Telegram Hotline & Error Support Channel configuration from Supabase Cloud.
   */
  static async syncTelegramHotlineFromCloud(forceRefresh: boolean = false): Promise<boolean> {
    try {
      if (this.isRecentLocalWrite('telegram-hotline-cfg', 10_000) && !forceRefresh) {
        return false;
      }
      const remote = await SupabaseService.getRemoteTelegramHotlineConfig(forceRefresh);
      if (!remote) return false;
      const local = this.getItem<TelegramHotlineConfig | null>(
        STORAGE_KEYS.TELEGRAM_HOTLINE_CONFIG,
        null
      );
      if (
        !local ||
        (remote.updatedAtMs || 0) > (local.updatedAtMs || 0) ||
        JSON.stringify(remote) !== JSON.stringify(local)
      ) {
        if (
          local &&
          (local.updatedAtMs || 0) > (remote.updatedAtMs || 0) &&
          this.isRecentLocalWrite('telegram-hotline-cfg', 15_000)
        ) {
          return false;
        }
        this.setItem(STORAGE_KEYS.TELEGRAM_HOTLINE_CONFIG, remote);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('telegram-hotline-updated', { detail: remote }));
        }
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
}



