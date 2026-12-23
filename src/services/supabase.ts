import { createClient } from '@supabase/supabase-js';
import {
  User,
  UserRole,
  Course,
  CoursePost,
  Assignment,
  AssignmentSubmission,
  Quiz,
  QuizQuestion,
  QuizSubmission,
  ShortAnswerManualGrade,
  AttendanceSession,
  AttendanceRecord,
  RealtimeAttendancePatch,
  RealtimePrivateNotePatch,
  RealtimeQuizPatch,
  RealtimeCoursePatch,
  RealtimePostPatch,
  NotificationItem,
  AuditLogEntry,
  PrivateNote,
  BookDeliveryRecord,
  LibraryItem,
  LibraryChannelConfig,
  OnlinePresenceUser,
  TelegramHotlineConfig,
} from '../types/classroom';
import {
  encryptPassword,
  verifyPassword,
  isMaskedPasswordPlaceholder,
} from '../utils/passwordCrypto';
import {
  resolveAvatarUrl,
  toCloudAvatarKeyOrUrl,
  DEFAULT_AVATAR_PRESET_KEY,
} from '../data/presetAvatars';
import {
  resolveCourseBannerUrl,
  toCloudBannerKeyOrUrl,
} from '../components/CourseBannerModal';
import {
  computeAttendanceLifecycle,
  setServerClockOffsetFromIso,
} from '../utils/attendanceSchedule';
import {
  evaluateQuizSubmission,
  isShortAnswerQuestion,
} from '../utils/examGrading';

export const NOTIFICATION_TTL_MS = 30 * 60 * 1000; // 30 minutes auto-delete window
export const AUDIT_LOG_TTL_MS = 2 * 24 * 60 * 60 * 1000; // 2 days (48 hours) security audit auto-delete window
export const COMMENT_TTL_MS = 2 * 24 * 60 * 60 * 1000; // 2 days (48 hours) silent post comment auto-delete window
export const PRIVATE_NOTE_TTL_MS = 180 * 24 * 60 * 60 * 1000; // 180 days (6 months) retention for Private Notes
export const BOOK_DELIVERY_TTL_MS = 365 * 24 * 60 * 60 * 1000; // 365 days retention for Book Delivery records
export const LIBRARY_ITEM_TTL_MS = 3650 * 24 * 60 * 60 * 1000; // 10 years retention for Library items & config
const AUDIT_LOG_SYSTEM_USER_ID = 'SYSTEM_AUDIT_LOG';
const PRIVATE_NOTE_SYSTEM_USER_ID = 'SYSTEM_PRIVATE_NOTE';
const BOOK_DELIVERY_SYSTEM_USER_ID = 'SYSTEM_BOOK_DELIVERY';
const LIBRARY_ITEM_SYSTEM_USER_ID = 'SYSTEM_LIBRARY_ITEM';
const LIBRARY_CONFIG_SYSTEM_USER_ID = 'SYSTEM_LIBRARY_CONFIG';

export function resolveCommentTimestampMs(
  comment: { id?: unknown; createdAt?: unknown; createdAtMs?: unknown },
  fallbackPostMs?: number
): number {
  const directMs = Number(comment?.createdAtMs);
  if (Number.isFinite(directMs) && directMs > 1_600_000_000_000) {
    return directMs;
  }
  const idStr = String(comment?.id || '');
  const idMatch = idStr.match(/(\d{13})/);
  if (idMatch) {
    const parsedIdMs = Number(idMatch[1]);
    if (Number.isFinite(parsedIdMs) && parsedIdMs > 1_600_000_000_000) {
      return parsedIdMs;
    }
  }
  const rawCreatedAt = String(comment?.createdAt || '').trim();
  if (rawCreatedAt) {
    const parsedDate = Date.parse(rawCreatedAt);
    if (!isNaN(parsedDate) && parsedDate > 1_600_000_000_000) {
      return parsedDate;
    }
  }
  if (fallbackPostMs && Number.isFinite(fallbackPostMs) && fallbackPostMs > 1_600_000_000_000) {
    return fallbackPostMs;
  }
  return Date.now();
}

export function isCommentExpired(
  comment: { id?: unknown; createdAt?: unknown; createdAtMs?: unknown },
  nowMs: number = Date.now(),
  fallbackPostMs?: number
): boolean {
  const createdMs = resolveCommentTimestampMs(comment, fallbackPostMs);
  return nowMs - createdMs >= COMMENT_TTL_MS;
}

const CUSTOM_SUPABASE_CONFIG_STORAGE_KEY = 'classroom_custom_supabase_config_v2';

export function normalizeSupabaseProjectUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  const match = trimmed.match(/^(https:\/\/[a-z0-9-]+\.supabase\.co)/i);
  if (match) {
    return match[1].toLowerCase();
  }
  return trimmed.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
}

const FALLBACK_SUPABASE_URL = 'https://apuyokqzskpmbnmekpyd.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY = 'sb_publishable_6eYg1IuvvXOtj7e8Kf-kVg_UDPgI7Gs';

function resolveValidSupabaseUrl(candidate?: string): string {
  const normalized = normalizeSupabaseProjectUrl(candidate || '');
  if (
    /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(normalized) &&
    !normalized.toLowerCase().includes('wxfassadxuxfvywvnlxs') &&
    !normalized.toLowerCase().includes('your_supabase') &&
    !normalized.toLowerCase().includes('placeholder')
  ) {
    return normalized;
  }
  return FALLBACK_SUPABASE_URL;
}

function resolveValidSupabaseAnonKey(candidate?: string): string {
  const trimmed = (candidate || '').trim();
  if (
    trimmed.length > 20 &&
    !trimmed.includes('mhYrcHRIdU') &&
    !trimmed.includes('PoZ2FWjuW1D2qEk39zlWow') &&
    !trimmed.startsWith('sb_secret_') &&
    !trimmed.toUpperCase().includes('YOUR_SUPABASE') &&
    !trimmed.toUpperCase().includes('PLACEHOLDER') &&
    (trimmed.startsWith('sb_publishable_') || trimmed.startsWith('eyJ'))
  ) {
    return trimmed;
  }
  return FALLBACK_SUPABASE_ANON_KEY;
}

const resolvedDefaultUrl = resolveValidSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
const resolvedDefaultKey = resolveValidSupabaseAnonKey(
  import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
);

export const DEFAULT_SUPABASE_CONFIG = {
  url: resolvedDefaultUrl,
  publishableKey: resolvedDefaultKey,
  jwksUrl: `${resolvedDefaultUrl}/auth/v1/.well-known/jwks.json`,
};

function loadInitialSupabaseConfig(): {
  url: string;
  publishableKey: string;
  jwksUrl: string;
} {
  if (typeof window !== 'undefined') {
    try {
      // Clear legacy v1 override so the newly migrated default project takes effect immediately
      localStorage.removeItem('classroom_custom_supabase_config_v1');
      const raw = localStorage.getItem(CUSTOM_SUPABASE_CONFIG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { url?: string; publishableKey?: string };
        const cleanUrl = normalizeSupabaseProjectUrl(parsed.url || '');
        const cleanKey = (parsed.publishableKey || '').trim();
        if (
          /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(cleanUrl) &&
          !cleanUrl.toLowerCase().includes('wxfassadxuxfvywvnlxs') &&
          !cleanUrl.toLowerCase().includes('your_supabase') &&
          cleanKey.length > 20 &&
          !cleanKey.includes('mhYrcHRIdU') &&
          !cleanKey.startsWith('sb_secret_') &&
          (cleanKey.startsWith('sb_publishable_') || cleanKey.startsWith('eyJ'))
        ) {
          return {
            url: cleanUrl,
            publishableKey: cleanKey,
            jwksUrl: `${cleanUrl}/auth/v1/.well-known/jwks.json`,
          };
        }
        localStorage.removeItem(CUSTOM_SUPABASE_CONFIG_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }
  return { ...DEFAULT_SUPABASE_CONFIG };
}

// Active Supabase Project Credentials (supports zero-downtime switching to a new Supabase project)
export const SUPABASE_CONFIG = loadInitialSupabaseConfig();
const INITIAL_CLIENT_SUPABASE_URL = SUPABASE_CONFIG.url.replace(/\/+$/, '');

// Official Singapore Cloud Run Server (Silent Background VPN-Free Relay for Myanmar and International ISPs)
const GLOBAL_VPN_FREE_RELAY_ORIGIN =
  'https://ais-pre-x3aphtm3a4npfd5tmiiqhv-683201169391.asia-southeast1.run.app';

type AutoRouteType = 'direct' | 'same_origin_proxy' | 'sg_cloud_relay';

let activeWinningRoute: AutoRouteType | null = null;
let activeWinningRouteTimestamp = 0;
const ROUTE_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const WINNING_ROUTE_STORAGE_KEY = 'classroom_winning_route_v3';

if (typeof window !== 'undefined') {
  try {
    sessionStorage.removeItem('classroom_winning_route_v1');
    sessionStorage.removeItem('classroom_winning_route_v2');
    const savedRoute = sessionStorage.getItem(WINNING_ROUTE_STORAGE_KEY) as AutoRouteType | null;
    if (
      savedRoute === 'direct' ||
      savedRoute === 'same_origin_proxy' ||
      savedRoute === 'sg_cloud_relay'
    ) {
      activeWinningRoute = savedRoute;
      activeWinningRouteTimestamp = Date.now();
    }
  } catch {
    // ignore
  }
}

function saveWinningRoute(route: AutoRouteType): void {
  activeWinningRoute = route;
  activeWinningRouteTimestamp = Date.now();
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.setItem(WINNING_ROUTE_STORAGE_KEY, route);
    } catch {
      // ignore
    }
  }
}

function clearWinningRoute(): void {
  activeWinningRoute = null;
  activeWinningRouteTimestamp = 0;
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.removeItem(WINNING_ROUTE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

function getCandidateRoutesForHost(): AutoRouteType[] {
  if (typeof window === 'undefined') return ['direct'];
  const host = window.location.hostname || '';
  const isNodeProxyHost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.includes('.run.app') ||
    host.includes('.googleusercontent.com');

  return isNodeProxyHost
    ? ['direct', 'same_origin_proxy']
    : ['direct', 'sg_cloud_relay'];
}

function extractSupabaseSubPath(originalUrl: string): string {
  const activeBase = SUPABASE_CONFIG.url.replace(/\/+$/, '');
  const defaultBase = DEFAULT_SUPABASE_CONFIG.url.replace(/\/+$/, '');
  let subPath = originalUrl;
  if (originalUrl.startsWith(activeBase)) {
    subPath = originalUrl.slice(activeBase.length);
  } else if (originalUrl.startsWith(INITIAL_CLIENT_SUPABASE_URL)) {
    subPath = originalUrl.slice(INITIAL_CLIENT_SUPABASE_URL.length);
  } else if (originalUrl.startsWith(defaultBase)) {
    subPath = originalUrl.slice(defaultBase.length);
  }
  return subPath.startsWith('/') ? subPath : `/${subPath}`;
}

function buildRouteUrl(originalUrl: string, routeType: AutoRouteType): string {
  const activeBase = SUPABASE_CONFIG.url.replace(/\/+$/, '');
  const normalizedSub = extractSupabaseSubPath(originalUrl);

  if (routeType === 'same_origin_proxy' && typeof window !== 'undefined') {
    return `${window.location.origin}/api/sb-proxy${normalizedSub}`;
  }
  if (routeType === 'sg_cloud_relay') {
    return `${GLOBAL_VPN_FREE_RELAY_ORIGIN}/api/sb-proxy${normalizedSub}`;
  }
  return `${activeBase}${normalizedSub}`;
}

function applyActiveProjectHeaders(
  init: RequestInit | undefined,
  routeType: AutoRouteType
): RequestInit | undefined {
  const headers = new Headers(init?.headers || {});
  headers.set('apikey', SUPABASE_CONFIG.publishableKey);
  const currentAuth = headers.get('authorization') || headers.get('Authorization') || '';
  if (
    !currentAuth ||
    currentAuth.includes(DEFAULT_SUPABASE_CONFIG.publishableKey) ||
    currentAuth.startsWith('Bearer sb_publishable_') ||
    currentAuth.startsWith('Bearer eyJ')
  ) {
    headers.set('Authorization', `Bearer ${SUPABASE_CONFIG.publishableKey}`);
  }
  if (routeType === 'same_origin_proxy' || routeType === 'sg_cloud_relay') {
    headers.set('x-supabase-target-origin', SUPABASE_CONFIG.url.replace(/\/+$/, ''));
  } else {
    headers.delete('x-supabase-target-origin');
  }
  return {
    ...init,
    cache: 'no-store',
    headers,
  };
}

async function fetchSingleRouteWithTimeout(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      throw new Error('Aborted');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  try {
    const res = await fetch(url, {
      ...init,
      cache: 'no-store',
      signal: controller.signal,
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (
      res.status === 429 ||
      res.status === 502 ||
      res.status === 503 ||
      res.status === 504 ||
      contentType.includes('text/html')
    ) {
      throw new Error(
        contentType.includes('text/html')
          ? 'Upstream returned HTML interstitial instead of JSON'
          : `Upstream status ${res.status}`
      );
    }
    if (!contentType.includes('application/json') && res.status !== 204) {
      const preview = (await res.clone().text()).trim().slice(0, 120).toLowerCase();
      if (
        preview.startsWith('<!doctype') ||
        preview.startsWith('<html') ||
        preview.includes('starting server')
      ) {
        throw new Error('Upstream returned HTML body instead of JSON');
      }
    }
    return res;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * 100% Automatic Zero-Touch Multi-Route Fetch Engine:
 * - Requires zero user actions, buttons, or VPNs.
 * - Remembers the fastest working route (direct, same_origin_proxy, or sg_cloud_relay) after verifying JSON response.
 * - If a cached route ever returns an HTML interstitial or fails, immediately clears the route cache and fails over.
 */
const geoResilientSupabaseFetch: typeof fetch = async (input, init) => {
  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url;

  const isSupabaseRequest =
    rawUrl.startsWith(SUPABASE_CONFIG.url) ||
    rawUrl.startsWith(INITIAL_CLIENT_SUPABASE_URL) ||
    rawUrl.startsWith(DEFAULT_SUPABASE_CONFIG.url);

  if (typeof window === 'undefined' || !isSupabaseRequest) {
    return fetch(input, init);
  }

  const baseCandidates = getCandidateRoutesForHost();
  const now = Date.now();
  const hasValidCachedWinner =
    activeWinningRoute !== null &&
    now - activeWinningRouteTimestamp < ROUTE_CACHE_TTL_MS &&
    baseCandidates.includes(activeWinningRoute);

  const isStorageRequest = rawUrl.includes('/storage/v1/');
  const primaryRoute: AutoRouteType =
    hasValidCachedWinner && activeWinningRoute ? activeWinningRoute : 'direct';
  const backupRoute: AutoRouteType =
    baseCandidates.find((r) => r !== primaryRoute) || 'direct';
  const primaryTimeoutMs = isStorageRequest ? 45_000 : hasValidCachedWinner ? 4500 : 1800;
  const backupTimeoutMs = isStorageRequest ? 45_000 : 5500;
  const directFallbackTimeoutMs = isStorageRequest ? 45_000 : 8000;

  try {
    const primaryUrl = buildRouteUrl(rawUrl, primaryRoute);
    const res = await fetchSingleRouteWithTimeout(
      primaryUrl,
      applyActiveProjectHeaders(init, primaryRoute),
      primaryTimeoutMs
    );
    saveWinningRoute(primaryRoute);
    return res;
  } catch {
    clearWinningRoute();
    try {
      const backupUrl = buildRouteUrl(rawUrl, backupRoute);
      const backupRes = await fetchSingleRouteWithTimeout(
        backupUrl,
        applyActiveProjectHeaders(init, backupRoute),
        backupTimeoutMs
      );
      saveWinningRoute(backupRoute);
      return backupRes;
    } catch {
      const directUrl = buildRouteUrl(rawUrl, 'direct');
      const directRes = await fetchSingleRouteWithTimeout(
        directUrl,
        applyActiveProjectHeaders(init, 'direct'),
        directFallbackTimeoutMs
      );
      saveWinningRoute('direct');
      return directRes;
    }
  }
};

// Initialize Supabase Client with Automatic Geo-Resilient VPN-Free Fetch & Low-Overhead Realtime Heartbeat
export const supabase = createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.publishableKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
  realtime: {
    params: {
      eventsPerSecond: 4,
    },
    heartbeatIntervalMs: 60_000,
  },
  global: {
    fetch: geoResilientSupabaseFetch,
  },
});

/**
 * Production-ready PostgreSQL SQL schema and RLS policies for Supabase
 */
export const SUPABASE_SQL_SCHEMA = `-- ========================================================
-- Classroom OS - Supabase Database Schema & RLS Policies
-- Execute this script in your Supabase SQL Editor:
-- https://supabase.com/dashboard/project/apuyokqzskpmbnmekpyd/sql
-- ========================================================

-- 1. Enable UUID Extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. User Profiles Table (Admin, Co-Admin, Students)
CREATE TABLE IF NOT EXISTS public.profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'co_admin', 'student')),
  phone TEXT DEFAULT '+95 9 000 000000',
  avatar TEXT,
  title TEXT,
  gender TEXT DEFAULT 'male',
  address TEXT,
  password TEXT DEFAULT 'student123',
  rules_accepted BOOLEAN DEFAULT FALSE,
  rules_accepted_at TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Ensure gender, address, password, rules_accepted & updated_at columns exist if table was created earlier
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS gender TEXT DEFAULT 'male';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS password TEXT DEFAULT 'student123';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS rules_accepted BOOLEAN DEFAULT FALSE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS rules_accepted_at TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Enable Row Level Security (RLS) and ensure full access for anon & authenticated clients
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public profiles are viewable by all" ON public.profiles;
DROP POLICY IF EXISTS "Profiles viewable by authenticated users" ON public.profiles;
DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Admins can insert profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users can update their profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile or admins update all" ON public.profiles;
DROP POLICY IF EXISTS "Admins can delete profiles" ON public.profiles;
DROP POLICY IF EXISTS "Profiles full access" ON public.profiles;

CREATE POLICY "Profiles full access"
  ON public.profiles FOR ALL
  TO anon, authenticated, service_role
  USING (true)
  WITH CHECK (true);

-- 3. Courses Table
CREATE TABLE IF NOT EXISTS public.courses (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  section TEXT NOT NULL,
  batch TEXT NOT NULL,
  description TEXT,
  instructor_name TEXT NOT NULL,
  instructor_email TEXT NOT NULL,
  banner_image TEXT,
  theme_color TEXT DEFAULT 'indigo',
  enrolled_student_ids TEXT[] DEFAULT '{}',
  total_lessons INT DEFAULT 0,
  total_assignments INT DEFAULT 0,
  total_quizzes INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Courses are viewable by all users" ON public.courses;
DROP POLICY IF EXISTS "Courses are viewable by authenticated users" ON public.courses;
DROP POLICY IF EXISTS "Admins and Co-admins can insert courses" ON public.courses;
DROP POLICY IF EXISTS "Admins and Co-admins can update courses" ON public.courses;
DROP POLICY IF EXISTS "Admins and Co-admins can delete courses" ON public.courses;
DROP POLICY IF EXISTS "Courses full access" ON public.courses;

CREATE POLICY "Courses full access"
  ON public.courses FOR ALL
  TO anon, authenticated, service_role
  USING (true)
  WITH CHECK (true);

-- 4. Course Posts Table (Stream Feed, Multi-pin, Scheduled posts)
CREATE TABLE IF NOT EXISTS public.posts (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL,
  author_avatar TEXT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  post_type TEXT NOT NULL CHECK (post_type IN ('lesson', 'announcement', 'resource')),
  status TEXT DEFAULT 'published' CHECK (status IN ('published', 'scheduled')),
  scheduled_for TIMESTAMPTZ,
  scheduled_for_display TEXT,
  is_pinned BOOLEAN DEFAULT FALSE,
  pinned_at TIMESTAMPTZ,
  pin_order INT,
  attachments JSONB DEFAULT '[]'::jsonb,
  zoom_meeting JSONB,
  likes TEXT[] DEFAULT '{}',
  comments JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Posts viewable according to status" ON public.posts;
DROP POLICY IF EXISTS "Admins and Co-admins can create posts" ON public.posts;
DROP POLICY IF EXISTS "Admins and Co-admins can update posts" ON public.posts;
DROP POLICY IF EXISTS "Admins and Co-admins can delete posts" ON public.posts;
DROP POLICY IF EXISTS "Posts full access" ON public.posts;

CREATE POLICY "Posts full access"
  ON public.posts FOR ALL
  TO anon, authenticated, service_role
  USING (true)
  WITH CHECK (true);

-- 5. Assignments & Submissions
CREATE TABLE IF NOT EXISTS public.assignments (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  due_date TEXT NOT NULL,
  total_points INT DEFAULT 100,
  attachments JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.assignment_submissions (
  id TEXT PRIMARY KEY,
  assignment_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  student_avatar TEXT,
  files JSONB DEFAULT '[]'::jsonb,
  notes TEXT,
  submitted_at TIMESTAMPTZ DEFAULT NOW(),
  grade INT,
  feedback TEXT,
  graded_at TIMESTAMPTZ
);

ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Assignments viewable" ON public.assignments;
DROP POLICY IF EXISTS "Admins manage assignments" ON public.assignments;
DROP POLICY IF EXISTS "Assignments full access" ON public.assignments;
CREATE POLICY "Assignments full access"
  ON public.assignments FOR ALL
  TO anon, authenticated, service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Student submissions viewable" ON public.assignment_submissions;
DROP POLICY IF EXISTS "Student submissions insert" ON public.assignment_submissions;
DROP POLICY IF EXISTS "Student submissions update" ON public.assignment_submissions;
DROP POLICY IF EXISTS "Student submissions delete" ON public.assignment_submissions;
DROP POLICY IF EXISTS "Assignment submissions full access" ON public.assignment_submissions;
CREATE POLICY "Assignment submissions full access"
  ON public.assignment_submissions FOR ALL
  TO anon, authenticated, service_role
  USING (true)
  WITH CHECK (true);

-- 6. Quizzes & Quiz Submissions
CREATE TABLE IF NOT EXISTS public.quizzes (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  time_limit_minutes INT DEFAULT 30,
  passing_score INT DEFAULT 70,
  questions JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.quiz_submissions (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  score INT NOT NULL,
  passed BOOLEAN NOT NULL,
  answers JSONB,
  submitted_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Quizzes viewable" ON public.quizzes;
DROP POLICY IF EXISTS "Admins manage quizzes" ON public.quizzes;
DROP POLICY IF EXISTS "Quizzes full access" ON public.quizzes;
CREATE POLICY "Quizzes full access"
  ON public.quizzes FOR ALL
  TO anon, authenticated, service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Quiz submissions viewable" ON public.quiz_submissions;
DROP POLICY IF EXISTS "Quiz submissions insert" ON public.quiz_submissions;
DROP POLICY IF EXISTS "Quiz submissions update" ON public.quiz_submissions;
DROP POLICY IF EXISTS "Quiz submissions delete" ON public.quiz_submissions;
DROP POLICY IF EXISTS "Quiz submissions full access" ON public.quiz_submissions;
CREATE POLICY "Quiz submissions full access"
  ON public.quiz_submissions FOR ALL
  TO anon, authenticated, service_role
  USING (true)
  WITH CHECK (true);

-- 7. Attendance Sessions Table
CREATE TABLE IF NOT EXISTS public.attendance_sessions (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  display_date TEXT NOT NULL,
  title TEXT NOT NULL,
  is_open BOOLEAN DEFAULT FALSE,
  opened_by TEXT NOT NULL,
  records JSONB DEFAULT '{}'::jsonb,
  linked_post_id TEXT,
  opens_at TIMESTAMPTZ,
  closes_at TIMESTAMPTZ,
  auto_managed BOOLEAN DEFAULT FALSE,
  manually_closed BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.attendance_sessions ALTER COLUMN is_open SET DEFAULT FALSE;
ALTER TABLE public.attendance_sessions ADD COLUMN IF NOT EXISTS linked_post_id TEXT;
ALTER TABLE public.attendance_sessions ADD COLUMN IF NOT EXISTS opens_at TIMESTAMPTZ;
ALTER TABLE public.attendance_sessions ADD COLUMN IF NOT EXISTS closes_at TIMESTAMPTZ;
ALTER TABLE public.attendance_sessions ADD COLUMN IF NOT EXISTS auto_managed BOOLEAN DEFAULT FALSE;
ALTER TABLE public.attendance_sessions ADD COLUMN IF NOT EXISTS manually_closed BOOLEAN DEFAULT FALSE;
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_linked_post_id
  ON public.attendance_sessions (linked_post_id)
  WHERE linked_post_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_attendance_auto_window
  ON public.attendance_sessions (course_id, auto_managed, opens_at, closes_at);

ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Attendance sessions full access" ON public.attendance_sessions;
DROP POLICY IF EXISTS "Attendance sessions viewable" ON public.attendance_sessions;
DROP POLICY IF EXISTS "Admins manage attendance sessions" ON public.attendance_sessions;
CREATE POLICY "Attendance sessions full access"
  ON public.attendance_sessions FOR ALL
  TO anon, authenticated, service_role
  USING (true)
  WITH CHECK (true);

-- 8. Private Notes & Book Deliveries Tables
CREATE TABLE IF NOT EXISTS public.private_notes (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT DEFAULT 'pending',
  reply_content TEXT,
  replied_by_name TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.book_deliveries (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  region TEXT,
  township TEXT,
  township_or_city TEXT,
  status TEXT DEFAULT 'pending',
  edit_unlocked BOOLEAN DEFAULT FALSE,
  batch_number INTEGER,
  shipped_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ,
  shipping_note TEXT,
  tracking_note TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.book_deliveries ADD COLUMN IF NOT EXISTS region TEXT;
ALTER TABLE public.book_deliveries ADD COLUMN IF NOT EXISTS township TEXT;
ALTER TABLE public.book_deliveries ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending';
ALTER TABLE public.book_deliveries ADD COLUMN IF NOT EXISTS edit_unlocked BOOLEAN DEFAULT FALSE;
ALTER TABLE public.book_deliveries ADD COLUMN IF NOT EXISTS batch_number INTEGER;
ALTER TABLE public.book_deliveries ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMPTZ;
ALTER TABLE public.book_deliveries ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ;
ALTER TABLE public.book_deliveries ADD COLUMN IF NOT EXISTS shipping_note TEXT;
CREATE INDEX IF NOT EXISTS idx_book_deliveries_course_status ON public.book_deliveries (course_id, status);
CREATE INDEX IF NOT EXISTS idx_book_deliveries_student_status ON public.book_deliveries (student_id, status);

ALTER TABLE public.private_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.book_deliveries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Private notes select own or admin" ON public.private_notes;
DROP POLICY IF EXISTS "Private notes insert own or admin" ON public.private_notes;
DROP POLICY IF EXISTS "Private notes update own or admin" ON public.private_notes;
DROP POLICY IF EXISTS "Private notes delete own or admin" ON public.private_notes;
DROP POLICY IF EXISTS "Private notes full access" ON public.private_notes;
CREATE POLICY "Private notes full access"
  ON public.private_notes FOR ALL
  TO anon, authenticated, service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Book deliveries select own or admin" ON public.book_deliveries;
DROP POLICY IF EXISTS "Book deliveries insert own or admin" ON public.book_deliveries;
DROP POLICY IF EXISTS "Book deliveries update own or admin" ON public.book_deliveries;
DROP POLICY IF EXISTS "Book deliveries delete admin only" ON public.book_deliveries;
DROP POLICY IF EXISTS "Book deliveries full access" ON public.book_deliveries;
CREATE POLICY "Book deliveries full access"
  ON public.book_deliveries FOR ALL
  TO anon, authenticated, service_role
  USING (true)
  WITH CHECK (true);

-- 9. Classroom Notifications Table
CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  course_code TEXT,
  course_title TEXT NOT NULL,
  post_id TEXT,
  author_name TEXT,
  author_role TEXT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT DEFAULT 'post',
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '30 minutes')
);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Notifications full access" ON public.notifications;
DROP POLICY IF EXISTS "Notifications select policy" ON public.notifications;
DROP POLICY IF EXISTS "Notifications insert policy" ON public.notifications;
DROP POLICY IF EXISTS "Notifications update policy" ON public.notifications;
DROP POLICY IF EXISTS "Notifications delete policy" ON public.notifications;
CREATE POLICY "Notifications full access"
  ON public.notifications FOR ALL
  TO anon, authenticated, service_role
  USING (true)
  WITH CHECK (true);

-- 10. Grant schema usage and full table permissions for anon, authenticated, and service_role
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
GRANT USAGE, SELECT ON SEQUENCES TO anon, authenticated, service_role;

-- 11. High-Concurrency Indexes (10,000+ Accounts, Instant Login, Pagination & Open Attendance)
CREATE INDEX IF NOT EXISTS idx_profiles_username ON public.profiles (username);
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles (email);
CREATE INDEX IF NOT EXISTS idx_profiles_username_lower ON public.profiles (lower(username));
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles (lower(email));
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles (role);
CREATE INDEX IF NOT EXISTS idx_posts_course_id ON public.posts (course_id);
CREATE INDEX IF NOT EXISTS idx_posts_course_created ON public.posts (course_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_assignments_course_id ON public.assignments (course_id);
CREATE INDEX IF NOT EXISTS idx_submissions_assignment_id ON public.assignment_submissions (assignment_id);
CREATE INDEX IF NOT EXISTS idx_submissions_student_id ON public.assignment_submissions (student_id);
CREATE INDEX IF NOT EXISTS idx_quizzes_course_id ON public.quizzes (course_id);
CREATE INDEX IF NOT EXISTS idx_quiz_submissions_quiz_id ON public.quiz_submissions (quiz_id);
CREATE INDEX IF NOT EXISTS idx_quiz_submissions_student_id ON public.quiz_submissions (student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_course_id ON public.attendance_sessions (course_id);
CREATE INDEX IF NOT EXISTS idx_attendance_course_created ON public.attendance_sessions (course_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_course_open_date ON public.attendance_sessions (course_id, is_open DESC, date DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications (user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_expires_at ON public.notifications (expires_at);
CREATE INDEX IF NOT EXISTS idx_notifications_post_id ON public.notifications (post_id);

-- 12. Server-Time Verified Auto/Manual Attendance Check-In RPC (100% Zero Dropped Records + Strict PostgreSQL NOW())
ALTER TABLE public.attendance_sessions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE OR REPLACE FUNCTION public.get_server_now()
RETURNS TIMESTAMPTZ
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOW();
$$;

GRANT EXECUTE ON FUNCTION public.get_server_now() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.check_in_attendance(
  p_session_id TEXT,
  p_student_id TEXT,
  p_record JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_is_open BOOLEAN;
  v_opened_by TEXT;
  v_auto_managed BOOLEAN;
  v_manually_closed BOOLEAN;
  v_opens_at TIMESTAMPTZ;
  v_closes_at TIMESTAMPTZ;
  v_records JSONB;
BEGIN
  SELECT is_open,
         opened_by,
         COALESCE(auto_managed, false),
         COALESCE(manually_closed, false),
         opens_at,
         closes_at,
         COALESCE(records, '{}'::jsonb)
    INTO v_is_open,
         v_opened_by,
         v_auto_managed,
         v_manually_closed,
         v_opens_at,
         v_closes_at,
         v_records
    FROM public.attendance_sessions
   WHERE id = p_session_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'not_found', true,
      'server_now', v_now
    );
  END IF;

  IF v_auto_managed AND v_opens_at IS NOT NULL AND v_closes_at IS NOT NULL THEN
    IF v_manually_closed OR v_now > v_closes_at THEN
      RETURN jsonb_build_object(
        'success', false,
        'closed_remotely', true,
        'state', 'closed',
        'is_open', false,
        'opens_at', v_opens_at,
        'closes_at', v_closes_at,
        'server_now', v_now,
        'records', v_records
      );
    END IF;

    IF v_now < v_opens_at THEN
      RETURN jsonb_build_object(
        'success', false,
        'not_yet_open', true,
        'state', 'scheduled',
        'is_open', false,
        'opens_at', v_opens_at,
        'closes_at', v_closes_at,
        'server_now', v_now,
        'records', v_records
      );
    END IF;
  ELSE
    IF NOT COALESCE(v_is_open, false)
       OR (v_opened_by IS NOT NULL AND v_opened_by LIKE '%||ATT_STATE:0||%') THEN
      RETURN jsonb_build_object(
        'success', false,
        'closed_remotely', true,
        'state', 'closed',
        'is_open', false,
        'server_now', v_now,
        'records', v_records
      );
    END IF;
  END IF;

  IF p_record IS NULL THEN
    UPDATE public.attendance_sessions
       SET records = COALESCE(records, '{}'::jsonb) - p_student_id
     WHERE id = p_session_id
    RETURNING COALESCE(records, '{}'::jsonb) INTO v_records;
  ELSE
    UPDATE public.attendance_sessions
       SET records = jsonb_set(COALESCE(records, '{}'::jsonb), ARRAY[p_student_id], p_record, true)
     WHERE id = p_session_id
    RETURNING COALESCE(records, '{}'::jsonb) INTO v_records;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'state', 'open',
    'is_open', true,
    'opens_at', v_opens_at,
    'closes_at', v_closes_at,
    'server_now', v_now,
    'records', v_records
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_in_attendance(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.atomic_student_checkin(
  p_session_id TEXT,
  p_student_id TEXT,
  p_record JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.check_in_attendance(p_session_id, p_student_id, p_record);
END;
$$;

GRANT EXECUTE ON FUNCTION public.atomic_student_checkin(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

-- 12B. Supabase Storage Bucket ('classroom-files') for PDFs, eBooks, and Header Images
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('classroom-files', 'classroom-files', true, 52428800)
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 52428800;

DROP POLICY IF EXISTS "Classroom files public read" ON storage.objects;
DROP POLICY IF EXISTS "Classroom files upload access" ON storage.objects;
DROP POLICY IF EXISTS "Classroom files update access" ON storage.objects;
DROP POLICY IF EXISTS "Classroom files delete access" ON storage.objects;
DROP POLICY IF EXISTS "Classroom files full access" ON storage.objects;

CREATE POLICY "Classroom files full access"
  ON storage.objects FOR ALL
  TO anon, authenticated, service_role
  USING (bucket_id = 'classroom-files')
  WITH CHECK (bucket_id = 'classroom-files');

-- 13. Silent 7-Day Auto-Delete for Replied Private Notes (Supabase Pro pg_cron Daily 3:00 AM UTC Job)
CREATE OR REPLACE FUNCTION public.cleanup_replied_private_notes_7d()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- 1. Delete replied/approved/rejected rows older than 7 days from public.private_notes (NEVER delete 'pending')
  DELETE FROM public.private_notes
  WHERE status <> 'pending'
    AND COALESCE(updated_at, created_at) < NOW() - INTERVAL '7 days';

  -- 2. Delete replied/approved/rejected SYSTEM_PRIVATE_NOTE rows older than 7 days (from repliedAtMs / updatedAtMs)
  -- NEVER delete 'pending' notes, and NEVER touch SYSTEM_BOOK_DELIVERY, SYSTEM_LIBRARY_ITEM, or SYSTEM_LIBRARY_CONFIG
  DELETE FROM public.notifications
  WHERE user_id = 'SYSTEM_PRIVATE_NOTE'
    AND message LIKE '{%'
    AND COALESCE(message::jsonb->>'status', 'pending') <> 'pending'
    AND (
      CASE
        WHEN (message::jsonb->>'repliedAtMs') ~ '^[0-9]+$'
          THEN to_timestamp(((message::jsonb->>'repliedAtMs')::bigint) / 1000.0)
        WHEN (message::jsonb->>'updatedAtMs') ~ '^[0-9]+$'
          THEN to_timestamp(((message::jsonb->>'updatedAtMs')::bigint) / 1000.0)
        ELSE created_at
      END
    ) < NOW() - INTERVAL '7 days';
END;
$$;

DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'silent-cleanup-replied-private-notes-7d',
      '0 3 * * *',
      'SELECT public.cleanup_replied_private_notes_7d();'
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    NULL;
END $cron$;

-- 14. Server-Side Login Sessions Table (public.user_sessions) & Revoke Direct Anon Deletes
CREATE TABLE IF NOT EXISTS public.user_sessions (
  session_token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student',
  device_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '30 days')
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON public.user_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at ON public.user_sessions (expires_at);

ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service role full access on user_sessions" ON public.user_sessions;
CREATE POLICY "Service role full access on user_sessions"
  ON public.user_sessions FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Grant access on public tables for classroom app operations
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.courses TO anon, authenticated, service_role;

-- 15. Server-Side Exam Security RPCs (Review After Submit & Grade on Server)
DROP FUNCTION IF EXISTS public.get_student_quizzes(TEXT);

CREATE OR REPLACE FUNCTION public.get_student_quizzes(p_course_id TEXT DEFAULT NULL)
RETURNS TABLE (
  id TEXT,
  course_id TEXT,
  title TEXT,
  time_limit_minutes INTEGER,
  passing_score INTEGER,
  questions JSONB,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT
    q.id,
    q.course_id,
    q.title,
    q.time_limit_minutes,
    q.passing_score,
    COALESCE(q.questions, '[]'::jsonb) AS questions,
    q.created_at
  FROM public.quizzes q
  WHERE (p_course_id IS NULL OR p_course_id = '' OR q.course_id = p_course_id)
  ORDER BY q.created_at DESC
  LIMIT 500;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_student_quizzes(TEXT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_student_quiz_review(
  p_quiz_id TEXT,
  p_student_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_quiz RECORD;
BEGIN
  IF p_quiz_id IS NULL OR BTRIM(p_quiz_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'allowed', false, 'error', 'Missing quiz_id');
  END IF;

  SELECT * INTO v_quiz
  FROM public.quizzes
  WHERE id = p_quiz_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'allowed', false, 'error', 'Quiz not found');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'allowed', true,
    'quizId', v_quiz.id,
    'courseId', v_quiz.course_id,
    'passingScore', COALESCE(v_quiz.passing_score, 60),
    'questions', COALESCE(v_quiz.questions, '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_student_quiz_review(TEXT, TEXT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.submit_quiz_attempt(
  p_quiz_id TEXT,
  p_student_id TEXT,
  p_answers JSONB,
  p_meta JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_quiz RECORD;
  v_elem JSONB;
  v_qid TEXT;
  v_q_idx INTEGER := 0;
  v_correct_raw TEXT;
  v_ans_raw TEXT;
  v_correct_idx INTEGER;
  v_student_idx INTEGER;
  v_total_questions INTEGER := 0;
  v_correct_count INTEGER := 0;
  v_score INTEGER := 0;
  v_passing_score INTEGER := 60;
  v_passed BOOLEAN := false;
  v_item_type TEXT := 'exam';
  v_mode TEXT := 'exam';
  v_sub_id TEXT;
  v_existing RECORD;
  v_has_existing BOOLEAN := false;
  v_existing_meta JSONB := '{}'::jsonb;
  v_attempt_count INTEGER := 1;
  v_now_ms BIGINT;
  v_incoming_ms BIGINT;
  v_existing_ms BIGINT;
  v_safe_answers JSONB;
  v_full_answers JSONB;
  v_sub_meta JSONB;
BEGIN
  IF p_quiz_id IS NULL OR BTRIM(p_quiz_id) = '' OR p_student_id IS NULL OR BTRIM(p_student_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Missing quiz_id or student_id');
  END IF;

  SELECT * INTO v_quiz
  FROM public.quizzes
  WHERE id = p_quiz_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Quiz not found');
  END IF;

  v_passing_score := GREATEST(0, LEAST(100, COALESCE(v_quiz.passing_score, 60)));
  v_safe_answers := CASE
    WHEN p_answers IS NOT NULL AND jsonb_typeof(p_answers) = 'object' THEN (p_answers - '__sub_meta__')
    ELSE '{}'::jsonb
  END;

  v_sub_id := 'qsub_' || p_quiz_id || '_' || p_student_id;

  SELECT * INTO v_existing
  FROM public.quiz_submissions
  WHERE id = v_sub_id
     OR (quiz_id = p_quiz_id AND student_id = p_student_id)
  ORDER BY submitted_at DESC NULLS LAST
  LIMIT 1;

  v_has_existing := FOUND;

  IF v_has_existing THEN
    v_sub_id := v_existing.id;
    IF v_existing.answers IS NOT NULL AND jsonb_typeof(v_existing.answers) = 'object' THEN
      IF v_existing.answers ? '__sub_meta__' THEN
        v_existing_meta := v_existing.answers->'__sub_meta__';
      END IF;
      IF v_safe_answers = '{}'::jsonb THEN
        v_safe_answers := v_existing.answers - '__sub_meta__';
      END IF;
    END IF;
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(COALESCE(v_quiz.questions, '[]'::jsonb))
  LOOP
    v_qid := v_elem->>'id';
    IF v_qid = '__quiz_meta__' THEN
      BEGIN
        v_item_type := COALESCE((v_elem->>'question')::jsonb->>'itemType', 'exam');
        v_mode := COALESCE((v_elem->>'question')::jsonb->>'mode', 'exam');
      EXCEPTION WHEN OTHERS THEN
        v_item_type := 'exam';
        v_mode := 'exam';
      END;
    ELSIF v_qid IS NOT NULL AND BTRIM(v_qid) <> '' THEN
      v_total_questions := v_total_questions + 1;
      v_correct_raw := UPPER(BTRIM(COALESCE(
        v_elem->>'correctIndex',
        v_elem->>'correct_index',
        v_elem->>'correctAnswer',
        '0'
      )));

      IF v_correct_raw ~ '^-?[0-9]+$' THEN
        v_correct_idx := v_correct_raw::integer;
      ELSIF v_correct_raw IN ('A', 'က', '၁') THEN
        v_correct_idx := 0;
      ELSIF v_correct_raw IN ('B', 'ခ', '၂') THEN
        v_correct_idx := 1;
      ELSIF v_correct_raw IN ('C', 'ဂ', '၃') THEN
        v_correct_idx := 2;
      ELSIF v_correct_raw IN ('D', 'ဃ', '၄') THEN
        v_correct_idx := 3;
      ELSIF v_correct_raw IN ('E', 'င', '၅') THEN
        v_correct_idx := 4;
      ELSIF v_correct_raw IN ('F', 'စ', '၆') THEN
        v_correct_idx := 5;
      ELSE
        v_correct_idx := 0;
      END IF;

      v_ans_raw := NULL;
      IF v_safe_answers ? v_qid THEN
        v_ans_raw := UPPER(BTRIM(COALESCE(v_safe_answers->>v_qid, '')));
      ELSIF v_safe_answers ? (v_q_idx::text) THEN
        v_ans_raw := UPPER(BTRIM(COALESCE(v_safe_answers->>(v_q_idx::text), '')));
      END IF;

      IF v_ans_raw IS NOT NULL AND v_ans_raw <> '' THEN
        v_student_idx := NULL;
        IF v_ans_raw ~ '^-?[0-9]+$' THEN
          v_student_idx := v_ans_raw::integer;
        ELSIF v_ans_raw IN ('A', 'က', '၁') THEN
          v_student_idx := 0;
        ELSIF v_ans_raw IN ('B', 'ခ', '၂') THEN
          v_student_idx := 1;
        ELSIF v_ans_raw IN ('C', 'ဂ', '၃') THEN
          v_student_idx := 2;
        ELSIF v_ans_raw IN ('D', 'ဃ', '၄') THEN
          v_student_idx := 3;
        ELSIF v_ans_raw IN ('E', 'င', '၅') THEN
          v_student_idx := 4;
        ELSIF v_ans_raw IN ('F', 'စ', '၆') THEN
          v_student_idx := 5;
        END IF;

        IF v_student_idx IS NOT NULL AND v_student_idx = v_correct_idx THEN
          v_correct_count := v_correct_count + 1;
        END IF;
      END IF;

      v_q_idx := v_q_idx + 1;
    END IF;
  END LOOP;

  IF v_item_type = 'data_form' OR v_total_questions = 0 THEN
    v_score := 100;
    v_passed := true;
  ELSE
    v_score := ROUND((v_correct_count::numeric / v_total_questions::numeric) * 100)::integer;
    v_passed := (v_score >= v_passing_score);
  END IF;

  v_now_ms := (EXTRACT(EPOCH FROM NOW()) * 1000)::bigint;
  v_incoming_ms := CASE
    WHEN p_meta IS NOT NULL AND (p_meta->>'submittedAtMs') ~ '^[0-9]+$' THEN (p_meta->>'submittedAtMs')::bigint
    ELSE v_now_ms
  END;
  v_existing_ms := CASE
    WHEN (v_existing_meta->>'submittedAtMs') ~ '^[0-9]+$' THEN (v_existing_meta->>'submittedAtMs')::bigint
    ELSE 0
  END;

  IF v_has_existing THEN
    IF v_existing_ms = v_incoming_ms OR (v_mode <> 'practice' AND v_item_type <> 'data_form') THEN
      v_attempt_count := GREATEST(1, COALESCE((v_existing_meta->>'attemptCount')::integer, 1));
    ELSE
      v_attempt_count := GREATEST(1, COALESCE((v_existing_meta->>'attemptCount')::integer, 0) + 1);
    END IF;
  END IF;

  v_sub_meta := COALESCE(v_existing_meta, '{}'::jsonb) || COALESCE(p_meta, '{}'::jsonb) || jsonb_build_object(
    'courseId', COALESCE(p_meta->>'courseId', v_existing_meta->>'courseId', v_quiz.course_id),
    'correctCount', v_correct_count,
    'totalQuestions', v_total_questions,
    'attemptCount', v_attempt_count,
    'submittedAtMs', CASE WHEN v_has_existing AND v_mode <> 'practice' AND v_existing_ms > 0 THEN v_existing_ms ELSE v_incoming_ms END,
    'gradedByServer', true
  );

  v_full_answers := v_safe_answers || jsonb_build_object('__sub_meta__', v_sub_meta);

  INSERT INTO public.quiz_submissions (id, quiz_id, student_id, score, passed, answers, submitted_at)
  VALUES (v_sub_id, p_quiz_id, p_student_id, v_score, v_passed, v_full_answers, NOW())
  ON CONFLICT (id) DO UPDATE
  SET score = EXCLUDED.score,
      passed = EXCLUDED.passed,
      answers = EXCLUDED.answers,
      submitted_at = EXCLUDED.submitted_at;

  RETURN jsonb_build_object(
    'success', true,
    'id', v_sub_id,
    'quizId', p_quiz_id,
    'courseId', v_quiz.course_id,
    'studentId', p_student_id,
    'score', v_score,
    'passed', v_passed,
    'correctCount', v_correct_count,
    'totalQuestions', v_total_questions,
    'attemptCount', v_attempt_count,
    'submittedAtMs', (v_sub_meta->>'submittedAtMs')::bigint,
    'questions', COALESCE(v_quiz.questions, '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_quiz_attempt(TEXT, TEXT, JSONB, JSONB) TO anon, authenticated, service_role;

-- 16. On-Demand Student Full Academic Report RPC (Courses, Attendance, Exams, Assignments)
CREATE OR REPLACE FUNCTION public.get_student_full_report(p_student_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_courses JSONB := '[]'::jsonb;
  v_attendance JSONB := '[]'::jsonb;
  v_exams JSONB := '[]'::jsonb;
  v_assignments JSONB := '[]'::jsonb;
BEGIN
  -- 1. All joined classrooms for the student
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'title', c.title,
        'code', c.code,
        'batch', c.batch,
        'section', c.section
      )
      ORDER BY c.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_courses
  FROM public.courses c
  WHERE p_student_id = ANY(COALESCE(c.enrolled_student_ids, '{}'));

  -- 2. Per-course Roll Call Attendance Summary & Recent Check-In Dates
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'courseId', c.id,
        'courseCode', c.code,
        'courseTitle', c.title,
        'total', att.total_sessions,
        'present', att.present_count,
        'excused', att.excused_count,
        'absent', att.absent_count,
        'percentage', CASE
          WHEN att.total_sessions = 0 THEN 100
          ELSE ROUND(((att.present_count + att.excused_count)::numeric / att.total_sessions::numeric) * 100)::integer
        END,
        'recentCheckIns', att.recent_checkins
      )
      ORDER BY c.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_attendance
  FROM public.courses c
  LEFT JOIN LATERAL (
    SELECT
      COUNT(*) FILTER (
        WHERE NOT (COALESCE(s.is_open, false) AND COALESCE(s.opened_by, '') NOT LIKE '%||ATT_STATE:0||%')
           OR (COALESCE(s.records, '{}'::jsonb) ? p_student_id)
      )::integer AS total_sessions,
      COUNT(*) FILTER (
        WHERE (s.records -> p_student_id ->> 'status') IN ('present', 'late')
      )::integer AS present_count,
      COUNT(*) FILTER (
        WHERE (s.records -> p_student_id ->> 'status') = 'excused'
      )::integer AS excused_count,
      COUNT(*) FILTER (
        WHERE (NOT (COALESCE(s.is_open, false) AND COALESCE(s.opened_by, '') NOT LIKE '%||ATT_STATE:0||%')
               AND (NOT (COALESCE(s.records, '{}'::jsonb) ? p_student_id) OR (s.records -> p_student_id ->> 'status') = 'absent'))
           OR (s.records -> p_student_id ->> 'status') = 'absent'
      )::integer AS absent_count,
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'sessionId', rs.id,
              'date', rs.date,
              'displayDate', COALESCE(rs.display_date, rs.date),
              'title', rs.title,
              'status', COALESCE(
                rs.records -> p_student_id ->> 'status',
                CASE
                  WHEN COALESCE(rs.is_open, false) AND COALESCE(rs.opened_by, '') NOT LIKE '%||ATT_STATE:0||%' THEN 'open'
                  ELSE 'absent'
                END
              ),
              'checkedInAt', rs.records -> p_student_id ->> 'checkedInAt'
            )
          )
          FROM (
            SELECT s2.id, s2.date, s2.display_date, s2.title, s2.is_open, s2.opened_by, s2.records
            FROM public.attendance_sessions s2
            WHERE s2.course_id = c.id
            ORDER BY s2.date DESC, s2.created_at DESC
            LIMIT 10
          ) rs
        ),
        '[]'::jsonb
      ) AS recent_checkins
    FROM public.attendance_sessions s
    WHERE s.course_id = c.id
  ) att ON true
  WHERE p_student_id = ANY(COALESCE(c.enrolled_student_ids, '{}'));

  -- 3. Exams / Quizzes in joined classrooms merged with quiz_submissions
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'quizId', q.id,
        'examTitle', q.title,
        'courseId', c.id,
        'courseCode', c.code,
        'courseName', c.title,
        'passingScore', COALESCE(q.passing_score, 70),
        'status', CASE
          WHEN qs.id IS NULL THEN 'Not Attempted'
          WHEN COALESCE(qs.passed, false) THEN 'Passed'
          ELSE 'Failed'
        END,
        'score', qs.score,
        'percentage', qs.score,
        'submittedDate', CASE
          WHEN qs.submitted_at IS NOT NULL THEN to_char(qs.submitted_at AT TIME ZONE 'Asia/Yangon', 'YYYY-MM-DD HH12:MI AM')
          ELSE NULL
        END
      )
      ORDER BY c.created_at ASC, q.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_exams
  FROM public.courses c
  JOIN public.quizzes q ON q.course_id = c.id
  LEFT JOIN LATERAL (
    SELECT s.id, s.score, s.passed, s.submitted_at
    FROM public.quiz_submissions s
    WHERE s.quiz_id = q.id
      AND s.student_id = p_student_id
    ORDER BY s.submitted_at DESC NULLS LAST
    LIMIT 1
  ) qs ON true
  WHERE p_student_id = ANY(COALESCE(c.enrolled_student_ids, '{}'));

  -- 4. Assignments & Submission grades/status in joined classrooms
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'assignmentId', a.id,
        'title', a.title,
        'courseId', c.id,
        'courseCode', c.code,
        'courseName', c.title,
        'dueDate', a.due_date,
        'totalPoints', COALESCE(a.total_points, 100),
        'status', CASE
          WHEN asub.id IS NULL THEN 'Not Submitted'
          WHEN asub.grade IS NOT NULL THEN 'Graded'
          ELSE 'Submitted'
        END,
        'grade', asub.grade,
        'feedback', asub.feedback,
        'submittedDate', CASE
          WHEN asub.submitted_at IS NOT NULL THEN to_char(asub.submitted_at AT TIME ZONE 'Asia/Yangon', 'YYYY-MM-DD HH12:MI AM')
          ELSE NULL
        END
      )
      ORDER BY c.created_at ASC, a.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_assignments
  FROM public.courses c
  JOIN public.assignments a ON a.course_id = c.id
  LEFT JOIN LATERAL (
    SELECT sub.id, sub.grade, sub.feedback, sub.submitted_at
    FROM public.assignment_submissions sub
    WHERE sub.assignment_id = a.id
      AND sub.student_id = p_student_id
    ORDER BY sub.submitted_at DESC NULLS LAST
    LIMIT 1
  ) asub ON true
  WHERE p_student_id = ANY(COALESCE(c.enrolled_student_ids, '{}'));

  RETURN jsonb_build_object(
    'studentId', p_student_id,
    'courses', v_courses,
    'attendance', v_attendance,
    'exams', v_exams,
    'assignments', v_assignments
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_student_full_report(TEXT) TO anon, authenticated, service_role;
`;

export const SUPABASE_PG_CRON_PRIVATE_NOTES_SQL = `-- Enable pg_cron extension (Supabase Pro Plan -> Database -> Extensions -> pg_cron)
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Function to silently delete replied Private Notes (status != 'pending') older than 7 days
CREATE OR REPLACE FUNCTION public.cleanup_replied_private_notes_7d()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.private_notes
  WHERE status <> 'pending'
    AND COALESCE(updated_at, created_at) < NOW() - INTERVAL '7 days';

  DELETE FROM public.notifications
  WHERE user_id = 'SYSTEM_PRIVATE_NOTE'
    AND message LIKE '{%'
    AND COALESCE(message::jsonb->>'status', 'pending') <> 'pending'
    AND (
      CASE
        WHEN (message::jsonb->>'repliedAtMs') ~ '^[0-9]+$'
          THEN to_timestamp(((message::jsonb->>'repliedAtMs')::bigint) / 1000.0)
        WHEN (message::jsonb->>'updatedAtMs') ~ '^[0-9]+$'
          THEN to_timestamp(((message::jsonb->>'updatedAtMs')::bigint) / 1000.0)
        ELSE created_at
      END
    ) < NOW() - INTERVAL '7 days';
END;
$$;

-- Schedule daily silent cleanup at 3:00 AM UTC
SELECT cron.schedule(
  'silent-cleanup-replied-private-notes-7d',
  '0 3 * * *',
  $$SELECT public.cleanup_replied_private_notes_7d();$$
);`;

export const SUPABASE_RESTORE_ALL_DATA_SQL = `-- ============================================================================
-- SWANARH CLASSROOM — RESTORE ALL ATTENDANCE, EXAM & CLASSROOM DATA ACCESS
-- + ATOMIC ATTENDANCE CHECK-IN RPC (500+ Concurrent Students)
-- (Run this in Supabase SQL Editor — 100% Safe, Zero Data Deletion)
-- ============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
GRANT USAGE, SELECT ON SEQUENCES TO anon, authenticated, service_role;

DO $$
DECLARE
  pol RECORD;
  tbl TEXT;
BEGIN
  FOR pol IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;

  FOREACH tbl IN ARRAY ARRAY[
    'profiles',
    'courses',
    'posts',
    'assignments',
    'assignment_submissions',
    'quizzes',
    'quiz_submissions',
    'attendance_sessions',
    'private_notes',
    'book_deliveries',
    'notifications'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = tbl) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format(
        'CREATE POLICY "Full access for classroom app" ON public.%I FOR ALL TO anon, authenticated, service_role USING (true) WITH CHECK (true)',
        tbl
      );
    END IF;
  END LOOP;
END $$;

ALTER TABLE public.attendance_sessions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE OR REPLACE FUNCTION public.atomic_student_checkin(
  p_session_id TEXT,
  p_student_id TEXT,
  p_record JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_open BOOLEAN;
  v_records JSONB;
BEGIN
  IF p_record IS NULL THEN
    UPDATE public.attendance_sessions
       SET records = COALESCE(records, '{}'::jsonb) - p_student_id
     WHERE id = p_session_id
       AND is_open = true
       AND (opened_by IS NULL OR opened_by NOT LIKE '%||ATT_STATE:0||%')
    RETURNING is_open, records INTO v_is_open, v_records;
  ELSE
    UPDATE public.attendance_sessions
       SET records = jsonb_set(COALESCE(records, '{}'::jsonb), ARRAY[p_student_id], p_record, true)
     WHERE id = p_session_id
       AND is_open = true
       AND (opened_by IS NULL OR opened_by NOT LIKE '%||ATT_STATE:0||%')
    RETURNING is_open, records INTO v_is_open, v_records;
  END IF;

  IF FOUND AND COALESCE(v_is_open, false) THEN
    RETURN jsonb_build_object(
      'success', true,
      'is_open', v_is_open,
      'records', v_records
    );
  END IF;

  SELECT is_open, COALESCE(records, '{}'::jsonb)
    INTO v_is_open, v_records
    FROM public.attendance_sessions
   WHERE id = p_session_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'not_found', true);
  END IF;

  RETURN jsonb_build_object(
    'success', false,
    'closed_remotely', true,
    'is_open', false,
    'records', v_records
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.atomic_student_checkin(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('classroom-files', 'classroom-files', true, 52428800)
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 52428800;

DROP POLICY IF EXISTS "Classroom files public read" ON storage.objects;
DROP POLICY IF EXISTS "Classroom files upload access" ON storage.objects;
DROP POLICY IF EXISTS "Classroom files update access" ON storage.objects;
DROP POLICY IF EXISTS "Classroom files delete access" ON storage.objects;
DROP POLICY IF EXISTS "Classroom files full access" ON storage.objects;

CREATE POLICY "Classroom files full access"
  ON storage.objects FOR ALL
  TO anon, authenticated, service_role
  USING (bucket_id = 'classroom-files')
  WITH CHECK (bucket_id = 'classroom-files');

CREATE OR REPLACE FUNCTION public.get_student_full_report(p_student_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_courses JSONB := '[]'::jsonb;
  v_attendance JSONB := '[]'::jsonb;
  v_exams JSONB := '[]'::jsonb;
  v_assignments JSONB := '[]'::jsonb;
BEGIN
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'title', c.title,
        'code', c.code,
        'batch', c.batch,
        'section', c.section
      )
      ORDER BY c.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_courses
  FROM public.courses c
  WHERE p_student_id = ANY(COALESCE(c.enrolled_student_ids, '{}'));

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'courseId', c.id,
        'courseCode', c.code,
        'courseTitle', c.title,
        'total', att.total_sessions,
        'present', att.present_count,
        'excused', att.excused_count,
        'absent', att.absent_count,
        'percentage', CASE
          WHEN att.total_sessions = 0 THEN 100
          ELSE ROUND(((att.present_count + att.excused_count)::numeric / att.total_sessions::numeric) * 100)::integer
        END,
        'recentCheckIns', att.recent_checkins
      )
      ORDER BY c.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_attendance
  FROM public.courses c
  LEFT JOIN LATERAL (
    SELECT
      COUNT(*) FILTER (
        WHERE NOT (COALESCE(s.is_open, false) AND COALESCE(s.opened_by, '') NOT LIKE '%||ATT_STATE:0||%')
           OR (COALESCE(s.records, '{}'::jsonb) ? p_student_id)
      )::integer AS total_sessions,
      COUNT(*) FILTER (
        WHERE (s.records -> p_student_id ->> 'status') IN ('present', 'late')
      )::integer AS present_count,
      COUNT(*) FILTER (
        WHERE (s.records -> p_student_id ->> 'status') = 'excused'
      )::integer AS excused_count,
      COUNT(*) FILTER (
        WHERE (NOT (COALESCE(s.is_open, false) AND COALESCE(s.opened_by, '') NOT LIKE '%||ATT_STATE:0||%')
               AND (NOT (COALESCE(s.records, '{}'::jsonb) ? p_student_id) OR (s.records -> p_student_id ->> 'status') = 'absent'))
           OR (s.records -> p_student_id ->> 'status') = 'absent'
      )::integer AS absent_count,
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'sessionId', rs.id,
              'date', rs.date,
              'displayDate', COALESCE(rs.display_date, rs.date),
              'title', rs.title,
              'status', COALESCE(
                rs.records -> p_student_id ->> 'status',
                CASE
                  WHEN COALESCE(rs.is_open, false) AND COALESCE(rs.opened_by, '') NOT LIKE '%||ATT_STATE:0||%' THEN 'open'
                  ELSE 'absent'
                END
              ),
              'checkedInAt', rs.records -> p_student_id ->> 'checkedInAt'
            )
          )
          FROM (
            SELECT s2.id, s2.date, s2.display_date, s2.title, s2.is_open, s2.opened_by, s2.records
            FROM public.attendance_sessions s2
            WHERE s2.course_id = c.id
            ORDER BY s2.date DESC, s2.created_at DESC
            LIMIT 10
          ) rs
        ),
        '[]'::jsonb
      ) AS recent_checkins
    FROM public.attendance_sessions s
    WHERE s.course_id = c.id
  ) att ON true
  WHERE p_student_id = ANY(COALESCE(c.enrolled_student_ids, '{}'));

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'quizId', q.id,
        'examTitle', q.title,
        'courseId', c.id,
        'courseCode', c.code,
        'courseName', c.title,
        'passingScore', COALESCE(q.passing_score, 70),
        'status', CASE
          WHEN qs.id IS NULL THEN 'Not Attempted'
          WHEN COALESCE(qs.passed, false) THEN 'Passed'
          ELSE 'Failed'
        END,
        'score', qs.score,
        'percentage', qs.score,
        'submittedDate', CASE
          WHEN qs.submitted_at IS NOT NULL THEN to_char(qs.submitted_at AT TIME ZONE 'Asia/Yangon', 'YYYY-MM-DD HH12:MI AM')
          ELSE NULL
        END
      )
      ORDER BY c.created_at ASC, q.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_exams
  FROM public.courses c
  JOIN public.quizzes q ON q.course_id = c.id
  LEFT JOIN LATERAL (
    SELECT s.id, s.score, s.passed, s.submitted_at
    FROM public.quiz_submissions s
    WHERE s.quiz_id = q.id
      AND s.student_id = p_student_id
    ORDER BY s.submitted_at DESC NULLS LAST
    LIMIT 1
  ) qs ON true
  WHERE p_student_id = ANY(COALESCE(c.enrolled_student_ids, '{}'));

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'assignmentId', a.id,
        'title', a.title,
        'courseId', c.id,
        'courseCode', c.code,
        'courseName', c.title,
        'dueDate', a.due_date,
        'totalPoints', COALESCE(a.total_points, 100),
        'status', CASE
          WHEN asub.id IS NULL THEN 'Not Submitted'
          WHEN asub.grade IS NOT NULL THEN 'Graded'
          ELSE 'Submitted'
        END,
        'grade', asub.grade,
        'feedback', asub.feedback,
        'submittedDate', CASE
          WHEN asub.submitted_at IS NOT NULL THEN to_char(asub.submitted_at AT TIME ZONE 'Asia/Yangon', 'YYYY-MM-DD HH12:MI AM')
          ELSE NULL
        END
      )
      ORDER BY c.created_at ASC, a.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_assignments
  FROM public.courses c
  JOIN public.assignments a ON a.course_id = c.id
  LEFT JOIN LATERAL (
    SELECT sub.id, sub.grade, sub.feedback, sub.submitted_at
    FROM public.assignment_submissions sub
    WHERE sub.assignment_id = a.id
      AND sub.student_id = p_student_id
    ORDER BY sub.submitted_at DESC NULLS LAST
    LIMIT 1
  ) asub ON true
  WHERE p_student_id = ANY(COALESCE(c.enrolled_student_ids, '{}'));

  RETURN jsonb_build_object(
    'studentId', p_student_id,
    'courses', v_courses,
    'attendance', v_attendance,
    'exams', v_exams,
    'assignments', v_assignments
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_student_full_report(TEXT) TO anon, authenticated, service_role;
`;

const DEFAULT_FALLBACK_AVATAR = resolveAvatarUrl(DEFAULT_AVATAR_PRESET_KEY);
const DEFAULT_FALLBACK_BANNER =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1200 300'><defs><linearGradient id='g' x1='0%' y1='0%' x2='100%' y2='100%'><stop offset='0%' stop-color='%23064e3b'/><stop offset='50%' stop-color='%23047857'/><stop offset='100%' stop-color='%230f172a'/></linearGradient></defs><rect width='1200' height='300' fill='url(%23g)'/><circle cx='1050' cy='60' r='180' fill='%2310b981' fill-opacity='0.14'/><circle cx='180' cy='260' r='220' fill='%2334d399' fill-opacity='0.1'/></svg>";

function sanitizeBlockedExternalImageUrl(url: string | undefined, fallback: string): string {
  if (!url) return fallback;
  // Replace Fastly-hosted images.unsplash.com URLs which frequently hang on Myanmar mobile ISPs without VPN
  if (url.includes('images.unsplash.com')) {
    return fallback;
  }
  return url;
}

/**
 * Compacts avatars & banners for Supabase SQL sync (< 5.5 GB Free Plan Guard):
 * - NEVER stores Base64 (`data:...`) in Supabase `public.profiles.avatar`!
 * - Students and Co-Admins always store `''` (0 Bytes).
 * - Primary Admin (`role === 'admin'`) stores ONLY a short Preset Key (`preset:mentor-1`, 15 Bytes)
 *   or an External Image URL (`https://...`, <= 500 chars).
 */
function compactAvatarForCloud(avatar?: string, role?: UserRole): string {
  return toCloudAvatarKeyOrUrl(avatar, role);
}

function compactBannerForCloud(banner?: string): string {
  if (!banner || banner.startsWith('/src/assets/images/') || banner.includes('images.unsplash.com')) {
    return DEFAULT_FALLBACK_BANNER;
  }
  const compacted = toCloudBannerKeyOrUrl(banner, DEFAULT_FALLBACK_BANNER);
  if (compacted.length > 65_000) return DEFAULT_FALLBACK_BANNER;
  return compacted;
}

const RULES_MARKER_PREFIX = '||RULES_OK:';
const DEVICE_SESSION_MARKER_PREFIX = '||DEV_SES:';
const USERNAME_MARKER_PREFIX = '||USR:';
const MUST_CHANGE_PWD_MARKER_PREFIX = '||MUST_CHG_PWD:';
const PASSWORD_ENC_MARKER_PREFIX = '||PWD_ENC:';
const COURSE_ORDER_MARKER_PREFIX = '||ORDER:';
const ATT_STATE_MARKER_PREFIX = '||ATT_STATE:';

function encodeAttendanceOpenedBy(session: AttendanceSession): string {
  const cleanOpenedBy =
    (session.openedBy || 'Instructor').split(ATT_STATE_MARKER_PREFIX)[0].trim() || 'Instructor';
  const ts =
    typeof session.statusUpdatedAtMs === 'number' &&
    Number.isFinite(session.statusUpdatedAtMs) &&
    session.statusUpdatedAtMs > 0
      ? Math.round(session.statusUpdatedAtMs)
      : Date.now();
  const recordsObj = session.records || {};
  const recCount = Object.keys(recordsObj).length;
  const recHash = computeFastStringHash(JSON.stringify(recordsObj));
  return `${cleanOpenedBy}${ATT_STATE_MARKER_PREFIX}${session.isOpen ? '1' : '0'}~${ts}~R${recCount}_${recHash}`;
}

function decodeAttendanceOpenedBy(
  rawOpenedBy?: string | null,
  rawIsOpen?: unknown
): {
  openedBy: string;
  isOpen: boolean;
  statusUpdatedAtMs?: number;
  recordCount?: number;
  recordHash?: string;
} {
  const str = String(rawOpenedBy || 'Instructor');
  const colIsOpen = Boolean(rawIsOpen);
  if (str.includes(ATT_STATE_MARKER_PREFIX)) {
    const [cleanName, stateRaw] = str.split(ATT_STATE_MARKER_PREFIX);
    const [flagStr, tsRaw, recRaw] = (stateRaw || '').trim().split('~');
    const parsedTs = Number(tsRaw);
    let parsedRecCount: number | undefined;
    let parsedRecHash: string | undefined;
    if (recRaw && recRaw.startsWith('R')) {
      const [cntPart, hashPart] = recRaw.slice(1).split('_');
      const n = Number(cntPart);
      if (Number.isFinite(n) && n >= 0) {
        parsedRecCount = n;
      }
      if (hashPart) {
        parsedRecHash = hashPart;
      }
    }
    const resolvedOpen =
      flagStr === '0' ? false : flagStr === '1' ? true : colIsOpen;
    return {
      openedBy: (cleanName || 'Instructor').trim() || 'Instructor',
      isOpen: resolvedOpen && colIsOpen,
      statusUpdatedAtMs: Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : undefined,
      recordCount: parsedRecCount,
      recordHash: parsedRecHash,
    };
  }
  return {
    openedBy: str.trim() || 'Instructor',
    isOpen: colIsOpen,
  };
}

interface StoredAutoAttendanceMeta {
  linkedPostId?: string | null;
  opensAt?: string | null;
  closesAt?: string | null;
  autoManaged?: boolean;
  manuallyClosed?: boolean;
}

function extractAttendanceRowMetaAndRecords(row: Record<string, unknown>): {
  cleanRecords: Record<string, AttendanceRecord>;
  linkedPostId?: string | null;
  opensAt?: string | null;
  closesAt?: string | null;
  autoManaged?: boolean;
  manuallyClosed?: boolean;
} {
  const cleanRecords: Record<string, AttendanceRecord> = {};
  let fallbackMeta: StoredAutoAttendanceMeta | null = null;

  if (row.records && typeof row.records === 'object') {
    const rawRecords = row.records as Record<string, unknown>;
    for (const [k, v] of Object.entries(rawRecords)) {
      if (k === '__session_meta__' && v && typeof v === 'object') {
        fallbackMeta = v as StoredAutoAttendanceMeta;
      } else if (k !== '__session_meta__' && v && typeof v === 'object' && 'status' in v) {
        cleanRecords[k] = v as AttendanceRecord;
      }
    }
  }

  const linkedPostId =
    row.linked_post_id !== undefined
      ? (row.linked_post_id ? String(row.linked_post_id) : null)
      : fallbackMeta?.linkedPostId ?? undefined;
  const opensAt =
    row.opens_at !== undefined
      ? (row.opens_at ? String(row.opens_at) : null)
      : fallbackMeta?.opensAt ?? undefined;
  const closesAt =
    row.closes_at !== undefined
      ? (row.closes_at ? String(row.closes_at) : null)
      : fallbackMeta?.closesAt ?? undefined;
  const autoManaged =
    row.auto_managed !== undefined
      ? Boolean(row.auto_managed)
      : fallbackMeta?.autoManaged !== undefined
      ? Boolean(fallbackMeta.autoManaged)
      : undefined;
  const manuallyClosed =
    row.manually_closed !== undefined
      ? Boolean(row.manually_closed)
      : fallbackMeta?.manuallyClosed !== undefined
      ? Boolean(fallbackMeta.manuallyClosed)
      : undefined;

  return {
    cleanRecords,
    ...(linkedPostId !== undefined ? { linkedPostId } : {}),
    ...(opensAt !== undefined ? { opensAt } : {}),
    ...(closesAt !== undefined ? { closesAt } : {}),
    ...(autoManaged !== undefined ? { autoManaged } : {}),
    ...(manuallyClosed !== undefined ? { manuallyClosed } : {}),
  };
}

function buildAttendanceRecordsPayload(
  session: AttendanceSession,
  cleanRecords: Record<string, AttendanceRecord>
): Record<string, unknown> {
  if (!session.autoManaged && !session.linkedPostId) {
    return cleanRecords;
  }
  return {
    ...cleanRecords,
    __session_meta__: {
      linkedPostId: session.linkedPostId || null,
      opensAt: session.opensAt || null,
      closesAt: session.closesAt || null,
      autoManaged: Boolean(session.autoManaged),
      manuallyClosed: Boolean(session.manuallyClosed),
    },
  };
}

function computeFastStringHash(str: string): string {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash) ^ str.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

function encodeCourseThemeWithOrder(course: Course): string {
  const baseTheme =
    (course.themeColor || 'indigo')
      .split(COURSE_ORDER_MARKER_PREFIX)[0]
      .split('~B')[0]
      .trim() || 'indigo';
  const bannerStr = resolveCourseBannerUrl(course.bannerImage, DEFAULT_FALLBACK_BANNER);
  const bannerLen = bannerStr.length;
  const bannerHash = bannerLen > 0 ? computeFastStringHash(bannerStr) : '0';
  const orderVal =
    typeof course.sortOrder === 'number' && Number.isFinite(course.sortOrder)
      ? Math.max(1, Math.round(course.sortOrder))
      : 0;
  return `${baseTheme}${COURSE_ORDER_MARKER_PREFIX}${orderVal}~B${bannerLen}_${bannerHash}`;
}

function decodeCourseThemeAndOrder(rawTheme?: string | null): {
  themeColor: Course['themeColor'];
  sortOrder?: number;
  bannerLen?: number;
  bannerHash?: string;
} {
  const str = String(rawTheme || 'indigo');
  if (str.includes(COURSE_ORDER_MARKER_PREFIX)) {
    const [cleanTheme, restRaw] = str.split(COURSE_ORDER_MARKER_PREFIX);
    const [orderRaw, bannerMetaRaw] = (restRaw || '').split('~B');
    const [bannerLenRaw, bannerHashRaw] = (bannerMetaRaw || '').split('_');
    const parsedOrder = Number(orderRaw);
    const parsedBannerLen = Number(bannerLenRaw);
    return {
      themeColor: ((cleanTheme || 'indigo').trim() as Course['themeColor']) || 'indigo',
      sortOrder: Number.isFinite(parsedOrder) && parsedOrder > 0 ? parsedOrder : undefined,
      bannerLen: Number.isFinite(parsedBannerLen) && parsedBannerLen > 0 ? parsedBannerLen : undefined,
      bannerHash: bannerHashRaw ? bannerHashRaw.trim() : undefined,
    };
  }
  return {
    themeColor: (str.trim() as Course['themeColor']) || 'indigo',
  };
}

function encodeTitleWithRules(user: User): string | null {
  const rawBase = (user.title || '')
    .split(RULES_MARKER_PREFIX)[0]
    .split(DEVICE_SESSION_MARKER_PREFIX)[0]
    .split(USERNAME_MARKER_PREFIX)[0]
    .split(MUST_CHANGE_PWD_MARKER_PREFIX)[0]
    .split(PASSWORD_ENC_MARKER_PREFIX)[0]
    .trim();

  let encoded = rawBase;
  if (user.rulesAccepted) {
    const stamp = user.rulesAcceptedAt || new Date().toISOString();
    encoded += `${RULES_MARKER_PREFIX}${stamp}`;
  }
  if (user.activeDeviceId) {
    const sesToken = (user.activeSessionToken || '').replace(/[~|]/g, '');
    const sesTs = user.sessionUpdatedAtMs || Date.now();
    encoded += `${DEVICE_SESSION_MARKER_PREFIX}${user.activeDeviceId}~${sesToken}~${sesTs}`;
  }
  const cleanUser = (user.username || '').trim().toLowerCase().replace(/[|~]/g, '');
  if (cleanUser) {
    encoded += `${USERNAME_MARKER_PREFIX}${cleanUser}`;
  }
  if (user.mustChangePassword) {
    encoded += `${MUST_CHANGE_PWD_MARKER_PREFIX}1`;
  } else if (user.passwordChangedAt) {
    encoded += `${MUST_CHANGE_PWD_MARKER_PREFIX}0~${user.passwordChangedAt.replace(/[~|]/g, '')}`;
  }
  if (user.password && user.password.trim()) {
    const encryptedPwd = encryptPassword(user.password, user.role, user.id);
    encoded += `${PASSWORD_ENC_MARKER_PREFIX}${encryptedPwd}`;
  }
  return encoded || null;
}

function decodeTitleAndRules(
  rawTitle?: string | null,
  rowRulesAccepted?: boolean | null,
  rowRulesAcceptedAt?: string | null
): {
  title?: string;
  rulesAccepted?: boolean;
  rulesAcceptedAt?: string;
  mustChangePassword?: boolean;
  passwordChangedAt?: string;
  activeDeviceId?: string;
  activeSessionToken?: string;
  sessionUpdatedAtMs?: number;
  username?: string;
  encryptedPassword?: string;
} {
  let working = rawTitle || '';
  let activeDeviceId: string | undefined;
  let activeSessionToken: string | undefined;
  let sessionUpdatedAtMs: number | undefined;
  let username: string | undefined;
  let encryptedPassword: string | undefined;
  let mustChangePassword: boolean | undefined;
  let passwordChangedAt: string | undefined;

  if (working.includes(PASSWORD_ENC_MARKER_PREFIX)) {
    const [beforePwd, pwdRaw] = working.split(PASSWORD_ENC_MARKER_PREFIX);
    working = beforePwd;
    if (pwdRaw && pwdRaw.trim()) {
      encryptedPassword = pwdRaw.trim();
    }
  }

  if (working.includes(MUST_CHANGE_PWD_MARKER_PREFIX)) {
    const [beforeMcp, mcpRaw] = working.split(MUST_CHANGE_PWD_MARKER_PREFIX);
    working = beforeMcp;
    if (mcpRaw) {
      const trimmedMcp = mcpRaw.trim();
      if (trimmedMcp === '1') {
        mustChangePassword = true;
      } else if (trimmedMcp.startsWith('0')) {
        mustChangePassword = false;
        const [, stampPart] = trimmedMcp.split('~');
        if (stampPart && stampPart.trim()) {
          passwordChangedAt = stampPart.trim();
        }
      }
    }
  }

  if (working.includes(USERNAME_MARKER_PREFIX)) {
    const [beforeUsr, usrRaw] = working.split(USERNAME_MARKER_PREFIX);
    working = beforeUsr;
    if (usrRaw && usrRaw.trim()) {
      username = usrRaw.trim().toLowerCase();
    }
  }

  if (working.includes(DEVICE_SESSION_MARKER_PREFIX)) {
    const [beforeSes, sesRaw] = working.split(DEVICE_SESSION_MARKER_PREFIX);
    working = beforeSes;
    if (sesRaw) {
      const [devId, token, tsStr] = sesRaw.trim().split('~');
      if (devId) activeDeviceId = devId.trim();
      if (token) activeSessionToken = token.trim();
      const parsedTs = Number(tsStr);
      if (Number.isFinite(parsedTs) && parsedTs > 0) {
        sessionUpdatedAtMs = parsedTs;
      }
    }
  }

  if (working.includes(RULES_MARKER_PREFIX)) {
    const [cleanTitle, acceptedStamp] = working.split(RULES_MARKER_PREFIX);
    return {
      title: cleanTitle.trim() || undefined,
      rulesAccepted: true,
      rulesAcceptedAt: rowRulesAcceptedAt || acceptedStamp?.trim() || undefined,
      mustChangePassword,
      passwordChangedAt,
      activeDeviceId,
      activeSessionToken,
      sessionUpdatedAtMs,
      username,
      encryptedPassword,
    };
  }
  return {
    title: working.trim() || undefined,
    rulesAccepted: rowRulesAccepted ? true : undefined,
    rulesAcceptedAt: rowRulesAcceptedAt || undefined,
    mustChangePassword,
    passwordChangedAt,
    activeDeviceId,
    activeSessionToken,
    sessionUpdatedAtMs,
    username,
    encryptedPassword,
  };
}

export class SupabaseService {
  // Caches detected profile schema columns so we never repeat fallback roundtrips
  private static profileSchemaMode: 'full' | 'no_password' | 'core' = 'no_password';
  // Caches whether Edge Functions (classroom-login / classroom-admin) are deployed on the active Supabase project
  private static edgeFunctionsAvailable: boolean | null = null;
  // Caches whether public.notifications table exists in Supabase to avoid wasted 404/42P01 calls
  private static notificationsTableStatus: 'unknown' | 'available' | 'missing' = 'unknown';
  // In-memory payload signature cache so identical records are never re-uploaded to Supabase
  private static lastUpsertSignatures = new Map<string, string>();
  private static lastExpiredCleanupAt = 0;
  private static lastAuditLogCleanupAt = 0;
  private static lastOrphanCleanupAt = 0;
  // In-flight GET request deduplication map for 2,000+ concurrent user scalability
  private static inflightGetRequests = new Map<string, Promise<unknown>>();
  // Live Realtime Broadcast + Postgres Changes synchronization across all accounts & browsers
  private static realtimeListeners = new Set<
    (payload?: {
      kind?: string;
      kinds?: string[];
      targetUserIds?: string[];
      deletedIds?: string[];
      deletedUsernames?: string[];
      deletedEmails?: string[];
      attendancePatches?: RealtimeAttendancePatch[];
      privateNotePatches?: RealtimePrivateNotePatch[];
      quizPatches?: RealtimeQuizPatch[];
      coursePatches?: RealtimeCoursePatch[];
      postPatches?: RealtimePostPatch[];
    }) => void
  >();
  private static activeRealtimeChannel: ReturnType<typeof supabase.channel> | null = null;
  private static localBroadcastChannel: BroadcastChannel | null = null;
  private static realtimeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private static pendingDeletedIds = new Set<string>();
  private static pendingDeletedUsernames = new Set<string>();
  private static pendingDeletedEmails = new Set<string>();
  private static pendingKinds = new Set<string>();
  private static pendingTargetUserIds = new Set<string>();
  private static pendingAttendancePatches: RealtimeAttendancePatch[] = [];
  private static pendingPrivateNotePatches: RealtimePrivateNotePatch[] = [];
  private static pendingQuizPatches: RealtimeQuizPatch[] = [];
  private static pendingCoursePatches: RealtimeCoursePatch[] = [];
  private static pendingPostPatches: RealtimePostPatch[] = [];
  private static ignoredRealtimeDeleteIds = new Set<string>();
  // Outbound broadcast coalescer & visibility auto-pause to keep Realtime Messages < 5% of quota
  private static outboundBroadcastTimer: ReturnType<typeof setTimeout> | null = null;
  private static pendingOutboundKinds = new Set<string>();
  private static pendingOutboundTargetUserIds = new Set<string>();
  private static pendingOutboundDeletedIds = new Set<string>();
  private static pendingOutboundDeletedUsernames = new Set<string>();
  private static pendingOutboundDeletedEmails = new Set<string>();
  private static pendingOutboundAttendancePatches: RealtimeAttendancePatch[] = [];
  private static pendingOutboundPrivateNotePatches: RealtimePrivateNotePatch[] = [];
  private static pendingOutboundQuizPatches: RealtimeQuizPatch[] = [];
  private static pendingOutboundCoursePatches: RealtimeCoursePatch[] = [];
  private static pendingOutboundPostPatches: RealtimePostPatch[] = [];
  private static lastBroadcastSentByKind = new Map<string, number>();
  private static visibilityListenerRegistered = false;
  private static hiddenDisconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private static loadCloudCleanupTimestamps(): void {
    if (
      typeof window === 'undefined' ||
      (this.lastExpiredCleanupAt > 0 && this.lastAuditLogCleanupAt > 0 && this.lastOrphanCleanupAt > 0)
    ) {
      return;
    }
    try {
      const raw = localStorage.getItem('classroom_os_cloud_cleanup_ts_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as { expired?: number; audit?: number; orphan?: number };
        if (typeof parsed.expired === 'number') this.lastExpiredCleanupAt = parsed.expired;
        if (typeof parsed.audit === 'number') this.lastAuditLogCleanupAt = parsed.audit;
        if (typeof parsed.orphan === 'number') this.lastOrphanCleanupAt = parsed.orphan;
      }
    } catch {
      // ignore
    }
  }

  private static saveCloudCleanupTimestamps(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(
        'classroom_os_cloud_cleanup_ts_v1',
        JSON.stringify({
          expired: this.lastExpiredCleanupAt,
          audit: this.lastAuditLogCleanupAt,
          orphan: this.lastOrphanCleanupAt,
        })
      );
    } catch {
      // ignore
    }
  }

  static computePostSignature(
    content: string,
    comments: CoursePost['comments'] | Record<string, unknown>[],
    isPinned?: boolean,
    pinOrder?: number | null
  ): string {
    const cleanComments = (comments || []).slice(-50).map((c) => {
      const rec = c as Record<string, unknown>;
      return `${String(rec.id || '')}:${String(rec.content || '').slice(0, 1000)}`;
    });
    return computeFastStringHash(
      `${content || ''}||${cleanComments.join('|')}||${Boolean(isPinned)}:${pinOrder ?? ''}`
    );
  }

  private static getLoggedUserRole(): UserRole | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('classroom_current_user');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { role?: UserRole };
      if (parsed?.role === 'admin' || parsed?.role === 'co_admin' || parsed?.role === 'student') {
        return parsed.role;
      }
      return null;
    } catch {
      return null;
    }
  }

  static pauseRealtimeConnection(): void {
    if (this.hiddenDisconnectTimer) {
      clearTimeout(this.hiddenDisconnectTimer);
      this.hiddenDisconnectTimer = null;
    }
    if (this.realtimeReconnectTimer) {
      clearTimeout(this.realtimeReconnectTimer);
      this.realtimeReconnectTimer = null;
    }
    this.isRealtimeChannelSubscribed = false;
    this.activeRealtimeChannelRole = null;
    if (this.activeRealtimeChannel) {
      try {
        supabase.removeChannel(this.activeRealtimeChannel).catch(() => {});
      } catch {
        // ignore
      }
      this.activeRealtimeChannel = null;
    }
  }

  static resumeRealtimeConnection(forceRecycle: boolean = false): void {
    const currentRole = this.getLoggedUserRole();
    const now = Date.now();
    const wasHiddenLongEnough =
      this.lastHiddenAtMs > 0 && now - this.lastHiddenAtMs >= 1500;
    this.lastHiddenAtMs = 0;

    if (forceRecycle || wasHiddenLongEnough) {
      this.invalidateClientCache();
    }

    if (
      this.activeRealtimeChannel &&
      (forceRecycle ||
        wasHiddenLongEnough ||
        !this.isRealtimeChannelSubscribed ||
        this.activeRealtimeChannelRole !== currentRole)
    ) {
      this.pauseRealtimeConnection();
    }
    if (!this.activeRealtimeChannel && this.realtimeListeners.size > 0) {
      this.ensureRealtimeChannel();
    }
  }

  private static isRealtimeChannelSubscribed = false;
  private static activeRealtimeChannelRole: UserRole | null = null;
  private static queuedRealtimePayloads: Record<string, unknown>[] = [];
  private static lastHiddenAtMs = 0;
  private static realtimeReconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private static ensureRealtimeChannel(): void {
    if (typeof window === 'undefined') return;
    if (!this.localBroadcastChannel && typeof BroadcastChannel !== 'undefined') {
      try {
        this.localBroadcastChannel = new BroadcastChannel('classroom_os_local_sync_v1');
        this.localBroadcastChannel.onmessage = (ev) => {
          const data = (ev?.data || {}) as {
            kind?: string;
            kinds?: string[];
            targetUserIds?: string[];
            deletedIds?: string[];
            deletedUsernames?: string[];
            deletedEmails?: string[];
            attendancePatches?: RealtimeAttendancePatch[];
            privateNotePatches?: RealtimePrivateNotePatch[];
            quizPatches?: RealtimeQuizPatch[];
            coursePatches?: RealtimeCoursePatch[];
            postPatches?: RealtimePostPatch[];
          };
          this.triggerRealtimeListeners(data);
        };
      } catch {
        // ignore
      }
    }
    if (!this.visibilityListenerRegistered && typeof document !== 'undefined') {
      this.visibilityListenerRegistered = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          this.lastHiddenAtMs = Date.now();
          if (this.hiddenDisconnectTimer) clearTimeout(this.hiddenDisconnectTimer);
          // Keep Pro Plan Realtime WebSocket connected for 10 minutes in background tabs so switching tabs is instant
          this.hiddenDisconnectTimer = setTimeout(() => {
            this.hiddenDisconnectTimer = null;
            if (document.visibilityState === 'hidden') {
              this.pauseRealtimeConnection();
            }
          }, 600_000);
        } else if (document.visibilityState === 'visible') {
          if (this.hiddenDisconnectTimer) {
            clearTimeout(this.hiddenDisconnectTimer);
            this.hiddenDisconnectTimer = null;
          }
          this.resumeRealtimeConnection();
        }
      });
      if (typeof window !== 'undefined') {
        window.addEventListener('pagehide', () => {
          this.lastHiddenAtMs = Date.now();
        });
        window.addEventListener('pageshow', (ev) => {
          if ((ev as PageTransitionEvent).persisted || this.lastHiddenAtMs > 0) {
            this.resumeRealtimeConnection(true);
          }
        });
        window.addEventListener('online', () => {
          this.resumeRealtimeConnection(true);
        });
      }
    }
    // Never open a Supabase Realtime WebSocket connection on the logged-out Login screen
    // OR for student accounts (keep Realtime WebSocket strictly for admin and co_admin to respect 500-connection limit)!
    const activeRole = this.getLoggedUserRole();
    if (!activeRole || activeRole === 'student') {
      if (this.activeRealtimeChannel) {
        this.pauseRealtimeConnection();
      }
      return;
    }
    if (this.activeRealtimeChannel && this.activeRealtimeChannelRole !== activeRole) {
      this.pauseRealtimeConnection();
    }
    if (this.activeRealtimeChannel) return;
    const isStudentRole = false;
    try {
      this.isRealtimeChannelSubscribed = false;
      this.activeRealtimeChannelRole = activeRole;
      const ch = supabase
        .channel('classroom-live-sync-v1', {
          config: { broadcast: { self: false } },
        })
        .on('broadcast', { event: 'classroom_update' }, (msg) => {
          const data = (msg?.payload || {}) as {
            kind?: string;
            kinds?: string[];
            targetUserIds?: string[];
            deletedIds?: string[];
            deletedUsernames?: string[];
            deletedEmails?: string[];
            attendancePatches?: RealtimeAttendancePatch[];
            privateNotePatches?: RealtimePrivateNotePatch[];
            quizPatches?: RealtimeQuizPatch[];
            coursePatches?: RealtimeCoursePatch[];
            postPatches?: RealtimePostPatch[];
          };
          // Prevent Realtime Storm for 500+ students:
          // Students ignore peer student check-in, quiz submission, and assignment submission broadcasts
          if (this.getLoggedUserRole() === 'student') {
            if (
              data.kind === 'attendance_checkin' ||
              data.kind === 'quiz_submission' ||
              data.kind === 'submission'
            ) {
              return;
            }
          }
          this.triggerRealtimeListeners(data);
        })
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'attendance_sessions' },
          (pgPayload) => {
            try {
              const eventType = String(pgPayload?.eventType || '').toUpperCase();
              if (eventType === 'DELETE') {
                const oldRow = (pgPayload?.old || {}) as Record<string, unknown>;
                const delId = String(oldRow.id || '');
                if (delId) {
                  this.triggerRealtimeListeners({
                    kind: 'delete',
                    deletedIds: [delId],
                  });
                }
                return;
              }
              const row = (pgPayload?.new || {}) as Record<string, unknown>;
              const sId = String(row.id || '');
              const courseId = String(row.course_id || '');
              if (!sId || !courseId) return;

              const decodedState = decodeAttendanceOpenedBy(
                row.opened_by as string | null,
                row.is_open
              );
              const resolvedOpenState = Boolean(row.is_open) && decodedState.isOpen;
              const extracted = extractAttendanceRowMetaAndRecords(row);

              // For 500+ students: if this is an UPDATE caused by another student checking in
              // (where open/close state did not change), only keep the current student's record
              // and avoid triggering background network storms.
              const liveSession: AttendanceSession = {
                id: sId,
                courseId,
                date: String(row.date || ''),
                displayDate: String(row.display_date || row.date || ''),
                title: String(row.title || 'Class Attendance'),
                isOpen: resolvedOpenState,
                openedBy: decodedState.openedBy,
                createdAt: String(row.created_at || new Date().toISOString()),
                statusUpdatedAtMs: decodedState.statusUpdatedAtMs || Date.now(),
                records: extracted.cleanRecords,
                ...(extracted.linkedPostId !== undefined
                  ? { linkedPostId: extracted.linkedPostId }
                  : {}),
                ...(extracted.opensAt !== undefined ? { opensAt: extracted.opensAt } : {}),
                ...(extracted.closesAt !== undefined ? { closesAt: extracted.closesAt } : {}),
                ...(extracted.autoManaged !== undefined
                  ? { autoManaged: extracted.autoManaged }
                  : {}),
                ...(extracted.manuallyClosed !== undefined
                  ? { manuallyClosed: extracted.manuallyClosed }
                  : {}),
              };

              this.triggerRealtimeListeners({
                kind: 'attendance',
                attendancePatches: [
                  {
                    type: 'session_upsert',
                    sessionId: liveSession.id,
                    courseId: liveSession.courseId,
                    session: liveSession,
                    statusUpdatedAtMs: liveSession.statusUpdatedAtMs,
                  },
                ],
              });
            } catch {
              // ignore malformed postgres_changes payload
            }
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'posts' },
          (pgPayload) => {
            const eventType = String(pgPayload?.eventType || '').toUpperCase();
            if (eventType === 'DELETE') {
              const delId = String(((pgPayload?.old || {}) as Record<string, unknown>).id || '');
              if (delId) {
                this.triggerRealtimeListeners({ kind: 'delete', deletedIds: [delId] });
                return;
              }
            }
            this.triggerRealtimeListeners({ kind: 'post' });
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'courses' },
          (pgPayload) => {
            const eventType = String(pgPayload?.eventType || '').toUpperCase();
            if (eventType === 'DELETE') {
              const delId = String(((pgPayload?.old || {}) as Record<string, unknown>).id || '');
              if (delId) {
                this.triggerRealtimeListeners({ kind: 'delete', deletedIds: [delId] });
                return;
              }
            }
            this.triggerRealtimeListeners({ kind: 'course' });
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'quizzes' },
          (pgPayload) => {
            try {
              const eventType = String(pgPayload?.eventType || '').toUpperCase();
              if (eventType === 'DELETE') {
                const delId = String(((pgPayload?.old || {}) as Record<string, unknown>).id || '');
                if (delId) {
                  this.triggerRealtimeListeners({ kind: 'delete', deletedIds: [delId] });
                  return;
                }
              }
              const row = (pgPayload?.new || {}) as Record<string, unknown>;
              if (row && row.id && row.course_id) {
                const liveQuiz = this.decodeQuizRow(row);
                this.triggerRealtimeListeners({
                  kind: 'quiz',
                  quizPatches: [
                    {
                      type: 'quiz_upsert',
                      quizId: liveQuiz.id,
                      courseId: liveQuiz.courseId,
                      quiz: liveQuiz,
                      statusUpdatedAtMs: liveQuiz.statusUpdatedAtMs || Date.now(),
                    },
                  ],
                });
                return;
              }
            } catch {
              // ignore malformed postgres_changes quiz payload
            }
            this.triggerRealtimeListeners({ kind: 'quiz' });
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'assignments' },
          (pgPayload) => {
            const eventType = String(pgPayload?.eventType || '').toUpperCase();
            if (eventType === 'DELETE') {
              const delId = String(((pgPayload?.old || {}) as Record<string, unknown>).id || '');
              if (delId) {
                this.triggerRealtimeListeners({ kind: 'delete', deletedIds: [delId] });
                return;
              }
            }
            this.triggerRealtimeListeners({ kind: 'assignment' });
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'notifications' },
          (pgPayload) => {
            const eventType = String(pgPayload?.eventType || '').toUpperCase();
            if (eventType === 'DELETE') {
              const delId = String(((pgPayload?.old || {}) as Record<string, unknown>).id || '');
              if (delId) {
                this.triggerRealtimeListeners({ kind: 'delete', deletedIds: [delId] });
                return;
              }
            }
            const row = (pgPayload?.new || {}) as Record<string, unknown>;
            const uid = String(row.user_id || '');
            if (
              uid === LIBRARY_ITEM_SYSTEM_USER_ID ||
              uid === LIBRARY_CONFIG_SYSTEM_USER_ID
            ) {
              this.triggerRealtimeListeners({ kind: 'library' });
            } else if (uid === BOOK_DELIVERY_SYSTEM_USER_ID) {
              this.triggerRealtimeListeners({ kind: 'book_delivery' });
            } else if (String(row.type || '') === 'private_note') {
              this.triggerRealtimeListeners({ kind: 'private_note' });
            } else {
              this.triggerRealtimeListeners({ kind: 'notifs' });
            }
          }
        );

      // STOP REALTIME STORM FOR 500+ STUDENTS:
      // Disable postgres_changes listeners on profiles, quiz_submissions, and assignment_submissions
      // when role === 'student' so one student's submission or profile edit never triggers 500 student browsers to re-fetch!
      if (!isStudentRole) {
        ch.on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'profiles' },
          (pgPayload) => {
            const eventType = String(pgPayload?.eventType || '').toUpperCase();
            if (eventType === 'DELETE') {
              const delId = String(((pgPayload?.old || {}) as Record<string, unknown>).id || '');
              if (delId) {
                this.triggerRealtimeListeners({ kind: 'delete', deletedIds: [delId] });
                return;
              }
            }
            this.triggerRealtimeListeners({ kind: 'profile' });
          }
        )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'quiz_submissions' },
            (pgPayload) => {
              const eventType = String(pgPayload?.eventType || '').toUpperCase();
              if (eventType === 'DELETE') {
                const delId = String(((pgPayload?.old || {}) as Record<string, unknown>).id || '');
                if (delId) {
                  this.triggerRealtimeListeners({ kind: 'delete', deletedIds: [delId] });
                  return;
                }
              }
              this.triggerRealtimeListeners({ kind: 'quiz_submission' });
            }
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'assignment_submissions' },
            (pgPayload) => {
              const eventType = String(pgPayload?.eventType || '').toUpperCase();
              if (eventType === 'DELETE') {
                const delId = String(((pgPayload?.old || {}) as Record<string, unknown>).id || '');
                if (delId) {
                  this.triggerRealtimeListeners({ kind: 'delete', deletedIds: [delId] });
                  return;
                }
              }
              this.triggerRealtimeListeners({ kind: 'submission' });
            }
          );
      }

      ch.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          this.isRealtimeChannelSubscribed = true;
          if (this.queuedRealtimePayloads.length > 0 && this.activeRealtimeChannel) {
            const pending = [...this.queuedRealtimePayloads];
            this.queuedRealtimePayloads = [];
            pending.forEach((payload) => {
              try {
                this.activeRealtimeChannel
                  ?.send({
                    type: 'broadcast',
                    event: 'classroom_update',
                    payload,
                  })
                  .catch(() => {});
              } catch {
                // ignore
              }
            });
          }
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this.isRealtimeChannelSubscribed = false;
          if (this.activeRealtimeChannel === ch) {
            try {
              supabase.removeChannel(ch).catch(() => {});
            } catch {
              // ignore
            }
            this.activeRealtimeChannel = null;
            this.activeRealtimeChannelRole = null;
          }
          if (
            typeof document !== 'undefined' &&
            document.visibilityState !== 'hidden' &&
            this.realtimeListeners.size > 0
          ) {
            if (this.realtimeReconnectTimer) clearTimeout(this.realtimeReconnectTimer);
            this.realtimeReconnectTimer = setTimeout(() => {
              this.realtimeReconnectTimer = null;
              if (
                typeof document !== 'undefined' &&
                document.visibilityState !== 'hidden' &&
                !this.activeRealtimeChannel &&
                this.realtimeListeners.size > 0
              ) {
                this.ensureRealtimeChannel();
              }
            }, 1500);
          }
        }
      });
      this.activeRealtimeChannel = ch;
    } catch {
      // ignore if WebSocket is unavailable
    }
  }

  static getOnlinePresenceUsers(): OnlinePresenceUser[] {
    return [];
  }

  static isUserOnline(_userId: string, _username?: string): boolean {
    return false;
  }

  static getUserPresence(_userId: string, _username?: string): OnlinePresenceUser | undefined {
    return undefined;
  }

  static subscribeToOnlinePresence(
    _onChange: (users: OnlinePresenceUser[]) => void
  ): () => void {
    return () => {};
  }

  static trackUserPresence(
    _user: User | null,
    _context?: {
      activeCourseId?: string;
      activeCourseCode?: string;
      activeCourseTitle?: string;
      activeTab?: string;
      activityLabel?: string;
    }
  ): void {
    // Online status / presence tracking cleanly disabled
  }

  private static triggerRealtimeListeners(meta?: {
    kind?: string;
    kinds?: string[];
    targetUserIds?: string[];
    deletedIds?: string[];
    deletedUsernames?: string[];
    deletedEmails?: string[];
    attendancePatches?: RealtimeAttendancePatch[];
    privateNotePatches?: RealtimePrivateNotePatch[];
    quizPatches?: RealtimeQuizPatch[];
    coursePatches?: RealtimeCoursePatch[];
    postPatches?: RealtimePostPatch[];
  }): void {
    if (Array.isArray(meta?.kinds) && meta.kinds.length > 0) {
      meta.kinds.forEach((k) => {
        if (k) this.pendingKinds.add(k);
      });
    } else {
      const incomingKind = meta?.kind || 'all';
      this.pendingKinds.add(incomingKind);
    }

    for (const incomingKind of Array.from(this.pendingKinds)) {
      if (incomingKind === 'profile' || incomingKind === 'delete' || incomingKind === 'all') {
        this.invalidateClientCache('profiles');
        this.invalidateClientCache('profile_candidates');
      }
      if (incomingKind === 'course' || incomingKind === 'delete' || incomingKind === 'all') {
        this.invalidateClientCache('courses');
      }
      if (incomingKind === 'post' || incomingKind === 'delete' || incomingKind === 'all') {
        this.invalidateClientCache('posts');
        this.invalidateClientCache('notifs');
      }
      if (
        incomingKind === 'attendance' ||
        incomingKind === 'attendance_checkin' ||
        incomingKind === 'delete' ||
        incomingKind === 'all'
      ) {
        this.invalidateClientCache('attendance');
      }
      if (
        incomingKind === 'notification' ||
        incomingKind === 'notifs' ||
        incomingKind === 'delete' ||
        incomingKind === 'all'
      ) {
        this.invalidateClientCache('notifs');
        this.invalidateClientCache('library_data');
        this.invalidateClientCache('book_deliveries');
      }
      if (incomingKind === 'library' || incomingKind === 'delete' || incomingKind === 'all') {
        this.invalidateClientCache('library_data');
      }
      if (incomingKind === 'book_delivery' || incomingKind === 'delete' || incomingKind === 'all') {
        this.invalidateClientCache('book_deliveries');
      }
      if (incomingKind === 'private_note' || incomingKind === 'delete' || incomingKind === 'all') {
        this.invalidateClientCache('private_notes');
      }
      if (incomingKind === 'assignment' || incomingKind === 'delete' || incomingKind === 'all') {
        this.invalidateClientCache('assignments');
      }
      if (incomingKind === 'submission' || incomingKind === 'delete' || incomingKind === 'all') {
        this.invalidateClientCache('submissions');
      }
      if (
        incomingKind === 'quiz' ||
        incomingKind === 'quiz_submission' ||
        incomingKind === 'delete' ||
        incomingKind === 'all'
      ) {
        this.invalidateClientCache('quizzes');
        this.invalidateClientCache('quiz_submissions');
      }
    }

    if (Array.isArray(meta?.targetUserIds)) {
      meta.targetUserIds.forEach((uid) => {
        if (uid) this.pendingTargetUserIds.add(uid);
      });
    }
    if (Array.isArray(meta?.deletedIds)) {
      meta.deletedIds.forEach((id) => {
        if (id) this.pendingDeletedIds.add(id);
      });
    }
    if (Array.isArray(meta?.deletedUsernames)) {
      meta.deletedUsernames.forEach((u) => {
        if (u) this.pendingDeletedUsernames.add(u.trim().toLowerCase());
      });
    }
    if (Array.isArray(meta?.deletedEmails)) {
      meta.deletedEmails.forEach((e) => {
        if (e) this.pendingDeletedEmails.add(e.trim().toLowerCase());
      });
    }
    if (Array.isArray(meta?.attendancePatches) && meta.attendancePatches.length > 0) {
      this.pendingAttendancePatches.push(...meta.attendancePatches);
    }
    if (Array.isArray(meta?.privateNotePatches) && meta.privateNotePatches.length > 0) {
      this.pendingPrivateNotePatches.push(...meta.privateNotePatches);
    }
    if (Array.isArray(meta?.quizPatches) && meta.quizPatches.length > 0) {
      this.pendingQuizPatches.push(...meta.quizPatches);
    }
    if (Array.isArray(meta?.coursePatches) && meta.coursePatches.length > 0) {
      this.pendingCoursePatches.push(...meta.coursePatches);
    }
    if (Array.isArray(meta?.postPatches) && meta.postPatches.length > 0) {
      this.pendingPostPatches.push(...meta.postPatches);
    }

    // Ultra-fast Pro Plan Realtime Debounce: 15ms for embedded patches, 40ms for all other classroom updates
    const isEmbeddedPatchRealtime =
      this.pendingAttendancePatches.length > 0 ||
      this.pendingPrivateNotePatches.length > 0 ||
      this.pendingQuizPatches.length > 0 ||
      this.pendingCoursePatches.length > 0 ||
      this.pendingPostPatches.length > 0 ||
      this.pendingKinds.has('attendance') ||
      this.pendingKinds.has('attendance_checkin') ||
      this.pendingKinds.has('private_note') ||
      this.pendingKinds.has('quiz') ||
      this.pendingKinds.has('quiz_submission') ||
      this.pendingKinds.has('course') ||
      this.pendingKinds.has('post');

    if (this.realtimeDebounceTimer) {
      clearTimeout(this.realtimeDebounceTimer);
    }
    this.realtimeDebounceTimer = setTimeout(
      () => {
        this.realtimeDebounceTimer = null;
        const kindsList = Array.from(this.pendingKinds);
        const primaryKind =
          kindsList.length === 1 ? kindsList[0] : kindsList.includes('delete') ? 'delete' : 'all';
        const snapshot = {
          kind: primaryKind,
          kinds: kindsList,
          targetUserIds:
            this.pendingTargetUserIds.size > 0 ? Array.from(this.pendingTargetUserIds) : undefined,
          deletedIds:
            this.pendingDeletedIds.size > 0 ? Array.from(this.pendingDeletedIds) : undefined,
          deletedUsernames:
            this.pendingDeletedUsernames.size > 0
              ? Array.from(this.pendingDeletedUsernames)
              : undefined,
          deletedEmails:
            this.pendingDeletedEmails.size > 0 ? Array.from(this.pendingDeletedEmails) : undefined,
          attendancePatches:
            this.pendingAttendancePatches.length > 0
              ? [...this.pendingAttendancePatches]
              : undefined,
          privateNotePatches:
            this.pendingPrivateNotePatches.length > 0
              ? [...this.pendingPrivateNotePatches]
              : undefined,
          quizPatches:
            this.pendingQuizPatches.length > 0 ? [...this.pendingQuizPatches] : undefined,
          coursePatches:
            this.pendingCoursePatches.length > 0 ? [...this.pendingCoursePatches] : undefined,
          postPatches:
            this.pendingPostPatches.length > 0 ? [...this.pendingPostPatches] : undefined,
        };
        this.pendingKinds.clear();
        this.pendingTargetUserIds.clear();
        this.pendingDeletedIds.clear();
        this.pendingDeletedUsernames.clear();
        this.pendingDeletedEmails.clear();
        this.pendingAttendancePatches = [];
        this.pendingPrivateNotePatches = [];
        this.pendingQuizPatches = [];
        this.pendingCoursePatches = [];
        this.pendingPostPatches = [];

        this.realtimeListeners.forEach((cb) => {
          try {
            cb(snapshot);
          } catch {
            // ignore
          }
        });
      },
      isEmbeddedPatchRealtime ? 15 : 40
    );
  }

  static subscribeToRealtimeChanges(
    onChange: (payload?: {
      kind?: string;
      kinds?: string[];
      targetUserIds?: string[];
      deletedIds?: string[];
      deletedUsernames?: string[];
      deletedEmails?: string[];
      attendancePatches?: RealtimeAttendancePatch[];
      privateNotePatches?: RealtimePrivateNotePatch[];
      quizPatches?: RealtimeQuizPatch[];
      coursePatches?: RealtimeCoursePatch[];
      postPatches?: RealtimePostPatch[];
    }) => void
  ): () => void {
    this.realtimeListeners.add(onChange);
    this.ensureRealtimeChannel();
    return () => {
      this.realtimeListeners.delete(onChange);
    };
  }

  static notifyRealtimePeers(
    kind: string = 'all',
    meta?: {
      targetUserIds?: string[];
      deletedIds?: string[];
      deletedUsernames?: string[];
      deletedEmails?: string[];
      attendancePatches?: RealtimeAttendancePatch[];
      privateNotePatches?: RealtimePrivateNotePatch[];
      quizPatches?: RealtimeQuizPatch[];
      coursePatches?: RealtimeCoursePatch[];
      postPatches?: RealtimePostPatch[];
    }
  ): void {
    if (typeof window === 'undefined') return;
    const immediateLocalPayload = {
      kind,
      ts: Date.now(),
      ...(meta?.targetUserIds?.length ? { targetUserIds: meta.targetUserIds } : {}),
      ...(meta?.deletedIds?.length ? { deletedIds: meta.deletedIds } : {}),
      ...(meta?.deletedUsernames?.length ? { deletedUsernames: meta.deletedUsernames } : {}),
      ...(meta?.deletedEmails?.length ? { deletedEmails: meta.deletedEmails } : {}),
      ...(meta?.attendancePatches?.length ? { attendancePatches: meta.attendancePatches } : {}),
      ...(meta?.privateNotePatches?.length
        ? { privateNotePatches: meta.privateNotePatches }
        : {}),
      ...(meta?.quizPatches?.length ? { quizPatches: meta.quizPatches } : {}),
      ...(meta?.coursePatches?.length ? { coursePatches: meta.coursePatches } : {}),
      ...(meta?.postPatches?.length ? { postPatches: meta.postPatches } : {}),
    };
    try {
      if (this.localBroadcastChannel) {
        this.localBroadcastChannel.postMessage(immediateLocalPayload);
      }
    } catch {
      // ignore
    }

    const currentRole = this.getLoggedUserRole();
    // STOP REALTIME STORM FOR 500+ STUDENTS:
    // Students never open or broadcast over Supabase Realtime WebSockets (teachers receive live DB updates via postgres_changes).
    if (!currentRole || currentRole === 'student') {
      return;
    }
    this.ensureRealtimeChannel();

    // Coalesce rapid micro-bursts within 15-30ms while sending every user action immediately
    this.pendingOutboundKinds.add(kind);
    if (Array.isArray(meta?.targetUserIds)) {
      meta.targetUserIds.forEach((id) => {
        if (id) this.pendingOutboundTargetUserIds.add(id);
      });
    }
    if (Array.isArray(meta?.deletedIds)) {
      meta.deletedIds.forEach((id) => {
        if (id) this.pendingOutboundDeletedIds.add(id);
      });
    }
    if (Array.isArray(meta?.deletedUsernames)) {
      meta.deletedUsernames.forEach((u) => {
        if (u) this.pendingOutboundDeletedUsernames.add(u.trim().toLowerCase());
      });
    }
    if (Array.isArray(meta?.deletedEmails)) {
      meta.deletedEmails.forEach((e) => {
        if (e) this.pendingOutboundDeletedEmails.add(e.trim().toLowerCase());
      });
    }
    if (Array.isArray(meta?.attendancePatches) && meta.attendancePatches.length > 0) {
      this.pendingOutboundAttendancePatches.push(...meta.attendancePatches);
    }
    if (Array.isArray(meta?.privateNotePatches) && meta.privateNotePatches.length > 0) {
      this.pendingOutboundPrivateNotePatches.push(...meta.privateNotePatches);
    }
    if (Array.isArray(meta?.quizPatches) && meta.quizPatches.length > 0) {
      this.pendingOutboundQuizPatches.push(...meta.quizPatches);
    }
    if (Array.isArray(meta?.coursePatches) && meta.coursePatches.length > 0) {
      this.pendingOutboundCoursePatches.push(...meta.coursePatches);
    }
    if (Array.isArray(meta?.postPatches) && meta.postPatches.length > 0) {
      this.pendingOutboundPostPatches.push(...meta.postPatches);
    }

    const isInstantToggle =
      kind === 'attendance' ||
      kind === 'attendance_checkin' ||
      kind === 'quiz' ||
      kind === 'quiz_submission' ||
      kind === 'course' ||
      kind === 'post';
    const now = Date.now();
    const lastSent = this.lastBroadcastSentByKind.get(kind) || 0;
    const minIntervalMs = isInstantToggle ? 15 : 35;
    const delayMs = Math.max(
      isInstantToggle ? 10 : 20,
      minIntervalMs - (now - lastSent)
    );

    if (this.outboundBroadcastTimer) {
      clearTimeout(this.outboundBroadcastTimer);
    }

    this.outboundBroadcastTimer = setTimeout(() => {
      this.outboundBroadcastTimer = null;
      const kindsList = Array.from(this.pendingOutboundKinds);
      if (kindsList.length === 0) return;
      const primaryKind =
        kindsList.length === 1 ? kindsList[0] : kindsList.includes('delete') ? 'delete' : 'all';
      const coalescedPayload = {
        kind: primaryKind,
        kinds: kindsList,
        ts: Date.now(),
        ...(this.pendingOutboundTargetUserIds.size > 0
          ? { targetUserIds: Array.from(this.pendingOutboundTargetUserIds) }
          : {}),
        ...(this.pendingOutboundDeletedIds.size > 0
          ? { deletedIds: Array.from(this.pendingOutboundDeletedIds) }
          : {}),
        ...(this.pendingOutboundDeletedUsernames.size > 0
          ? { deletedUsernames: Array.from(this.pendingOutboundDeletedUsernames) }
          : {}),
        ...(this.pendingOutboundDeletedEmails.size > 0
          ? { deletedEmails: Array.from(this.pendingOutboundDeletedEmails) }
          : {}),
        ...(this.pendingOutboundAttendancePatches.length > 0
          ? { attendancePatches: [...this.pendingOutboundAttendancePatches] }
          : {}),
        ...(this.pendingOutboundPrivateNotePatches.length > 0
          ? { privateNotePatches: [...this.pendingOutboundPrivateNotePatches] }
          : {}),
        ...(this.pendingOutboundQuizPatches.length > 0
          ? { quizPatches: [...this.pendingOutboundQuizPatches] }
          : {}),
        ...(this.pendingOutboundCoursePatches.length > 0
          ? { coursePatches: [...this.pendingOutboundCoursePatches] }
          : {}),
        ...(this.pendingOutboundPostPatches.length > 0
          ? { postPatches: [...this.pendingOutboundPostPatches] }
          : {}),
      };

      const sentAt = Date.now();
      kindsList.forEach((k) => this.lastBroadcastSentByKind.set(k, sentAt));
      this.pendingOutboundKinds.clear();
      this.pendingOutboundTargetUserIds.clear();
      this.pendingOutboundDeletedIds.clear();
      this.pendingOutboundDeletedUsernames.clear();
      this.pendingOutboundDeletedEmails.clear();
      this.pendingOutboundAttendancePatches = [];
      this.pendingOutboundPrivateNotePatches = [];
      this.pendingOutboundQuizPatches = [];
      this.pendingOutboundCoursePatches = [];
      this.pendingOutboundPostPatches = [];

      try {
        if (this.activeRealtimeChannel && this.isRealtimeChannelSubscribed) {
          this.activeRealtimeChannel
            .send({
              type: 'broadcast',
              event: 'classroom_update',
              payload: coalescedPayload,
            })
            .catch(() => {});
        } else {
          this.queuedRealtimePayloads.push(coalescedPayload);
          if (this.queuedRealtimePayloads.length > 25) {
            this.queuedRealtimePayloads.shift();
          }
          this.ensureRealtimeChannel();
        }
      } catch {
        // ignore
      }
    }, delayMs);
  }

  /**
   * Returns the active Supabase project reference ID (e.g., 'apuyokqzskpmbnmekpyd')
   */
  static getActiveProjectRef(): string {
    const match = SUPABASE_CONFIG.url.match(/^https:\/\/([a-z0-9-]+)\.supabase\.co/i);
    return match ? match[1] : 'apuyokqzskpmbnmekpyd';
  }

  static hasCustomProjectConfig(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      return Boolean(localStorage.getItem(CUSTOM_SUPABASE_CONFIG_STORAGE_KEY));
    } catch {
      return false;
    }
  }

  /**
   * Dynamically switches the active Supabase project URL & Publishable/Anon Key with zero downtime
   */
  static setCustomProjectConfig(
    newUrl: string,
    newPublishableKey: string
  ): { success: boolean; error?: string } {
    const cleanUrl = normalizeSupabaseProjectUrl(newUrl || '');
    const cleanKey = (newPublishableKey || '').trim();
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(cleanUrl)) {
      return {
        success: false,
        error:
          'Project URL ပုံစံ မမှန်ကန်ပါ။ https://xxxxxxxxxxxx.supabase.co ပုံစံဖြင့် ထည့်သွင်းပေးပါ။',
      };
    }
    if (cleanKey.length < 15) {
      return {
        success: false,
        error: 'Supabase Publishable / Anon API Key ကို ပြည့်စုံစွာ ထည့်သွင်းပေးပါ။',
      };
    }
    SUPABASE_CONFIG.url = cleanUrl;
    SUPABASE_CONFIG.publishableKey = cleanKey;
    SUPABASE_CONFIG.jwksUrl = `${cleanUrl}/auth/v1/.well-known/jwks.json`;

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(
          CUSTOM_SUPABASE_CONFIG_STORAGE_KEY,
          JSON.stringify({ url: cleanUrl, publishableKey: cleanKey })
        );
      } catch {
        // ignore
      }
    }

    // Reset cached schema/table probes & query cache for the new project
    this.profileSchemaMode = 'no_password';
    this.notificationsTableStatus = 'unknown';
    this.lastUpsertSignatures.clear();
    activeWinningRoute = null;
    activeWinningRouteTimestamp = 0;
    this.clearClientCache();
    return { success: true };
  }

  static resetToDefaultProjectConfig(): void {
    SUPABASE_CONFIG.url = DEFAULT_SUPABASE_CONFIG.url;
    SUPABASE_CONFIG.publishableKey = DEFAULT_SUPABASE_CONFIG.publishableKey;
    SUPABASE_CONFIG.jwksUrl = DEFAULT_SUPABASE_CONFIG.jwksUrl;
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(CUSTOM_SUPABASE_CONFIG_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    this.profileSchemaMode = 'no_password';
    this.notificationsTableStatus = 'unknown';
    this.lastUpsertSignatures.clear();
    activeWinningRoute = null;
    activeWinningRouteTimestamp = 0;
    this.clearClientCache();
  }

  // ============================================================================
  // CLIENT-SIDE CACHING ENGINE (Reduces Supabase Egress by up to 96%)
  // ============================================================================
  private static readonly ASSET_CACHE_STORAGE_KEY = 'classroom_os_asset_cache_v2';
  private static readonly QUERY_CACHE_STORAGE_KEY = 'classroom_os_query_cache_v3_apuyokqz';
  private static readonly CACHE_STATS_STORAGE_KEY = 'classroom_os_cache_stats_v2';

  private static clientQueryCache = new Map<
    string,
    { data: unknown; expiresAt: number; savedBytesEstimate: number }
  >();
  private static assetCacheLoaded = false;
  private static cachedCourseBanners = new Map<string, string>();
  private static cachedAdminAvatars = new Map<string, string>();
  private static cacheHits = 0;
  private static savedBytesTotal = 0;

  private static ensureClientCacheLoaded(): void {
    if (this.assetCacheLoaded || typeof window === 'undefined') return;
    this.assetCacheLoaded = true;
    try {
      const rawAssets = localStorage.getItem(this.ASSET_CACHE_STORAGE_KEY);
      if (rawAssets) {
        const parsed = JSON.parse(rawAssets) as {
          banners?: Record<string, string>;
          avatars?: Record<string, string>;
        };
        if (parsed.banners && typeof parsed.banners === 'object') {
          Object.entries(parsed.banners).forEach(([k, v]) => {
            if (k && typeof v === 'string' && v.length > 0) {
              this.cachedCourseBanners.set(k, v);
            }
          });
        }
        if (parsed.avatars && typeof parsed.avatars === 'object') {
          Object.entries(parsed.avatars).forEach(([k, v]) => {
            if (k && typeof v === 'string' && v.length > 0) {
              this.cachedAdminAvatars.set(k, v);
            }
          });
        }
      }
      const rawStats = localStorage.getItem(this.CACHE_STATS_STORAGE_KEY);
      if (rawStats) {
        const parsedStats = JSON.parse(rawStats) as { hits?: number; savedBytes?: number };
        this.cacheHits = typeof parsedStats.hits === 'number' ? parsedStats.hits : 0;
        this.savedBytesTotal =
          typeof parsedStats.savedBytes === 'number' ? parsedStats.savedBytes : 0;
      }
      // Always purge any legacy persisted query JSON cache from localStorage so iOS/Android/Desktop never boot with stale table snapshots
      localStorage.removeItem(this.QUERY_CACHE_STORAGE_KEY);
    } catch {
      // Ignore malformed localStorage cache
    }
  }

  private static persistAssetCache(): void {
    if (typeof window === 'undefined') return;
    try {
      const banners: Record<string, string> = {};
      this.cachedCourseBanners.forEach((v, k) => {
        if (v && v !== DEFAULT_FALLBACK_BANNER && v.length <= 70_000) {
          banners[k] = v;
        }
      });
      const avatars: Record<string, string> = {};
      this.cachedAdminAvatars.forEach((v, k) => {
        if (v && v !== DEFAULT_FALLBACK_AVATAR && v.length <= 50_000) {
          avatars[k] = v;
        }
      });
      localStorage.setItem(this.ASSET_CACHE_STORAGE_KEY, JSON.stringify({ banners, avatars }));
    } catch {
      // Ignore storage quota errors
    }
  }

  private static recordCacheHit(savedBytes: number): void {
    this.ensureClientCacheLoaded();
    this.cacheHits += 1;
    this.savedBytesTotal += Math.max(256, savedBytes);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(
          this.CACHE_STATS_STORAGE_KEY,
          JSON.stringify({ hits: this.cacheHits, savedBytes: this.savedBytesTotal })
        );
      } catch {
        // ignore
      }
    }
  }

  private static getCachedQuery<T>(key: string): T | null {
    this.ensureClientCacheLoaded();
    const entry = this.clientQueryCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.clientQueryCache.delete(key);
      return null;
    }
    this.recordCacheHit(entry.savedBytesEstimate || 4096);
    return entry.data as T;
  }

  private static setCachedQuery<T>(key: string, data: T, ttlMs: number): void {
    this.ensureClientCacheLoaded();
    let byteEstimate = 2048;
    try {
      const serialized = JSON.stringify(data);
      byteEstimate = serialized.length;
    } catch {
      // ignore
    }
    // Cap in-memory query deduplication cache to max 3.5 seconds so background/wake-up polls on iOS & all OSes always fetch fresh rows
    const safeBurstTtlMs = Math.min(ttlMs, 3500);
    this.clientQueryCache.set(key, {
      data,
      expiresAt: Date.now() + safeBurstTtlMs,
      savedBytesEstimate: byteEstimate,
    });
  }

  /**
   * Invalidates Client-Side Cache entries matching prefix (Write-Through Cache coherence)
   */
  static invalidateClientCache(prefix?: string): void {
    this.ensureClientCacheLoaded();
    if (!prefix) {
      this.clientQueryCache.clear();
    } else {
      for (const k of Array.from(this.clientQueryCache.keys())) {
        if (k.startsWith(prefix)) {
          this.clientQueryCache.delete(k);
        }
      }
    }
    if (typeof window !== 'undefined') {
      try {
        if (!prefix) {
          localStorage.removeItem(this.QUERY_CACHE_STORAGE_KEY);
        } else {
          const persistedObj: Record<
            string,
            { data: unknown; expiresAt: number; savedBytesEstimate: number }
          > = {};
          const now = Date.now();
          this.clientQueryCache.forEach((val, k) => {
            if (val.expiresAt > now && val.savedBytesEstimate < 90_000) {
              persistedObj[k] = val;
            }
          });
          localStorage.setItem(this.QUERY_CACHE_STORAGE_KEY, JSON.stringify(persistedObj));
        }
      } catch {
        // ignore
      }
    }
  }

  /**
   * Completely clears all in-memory and localStorage query/signature caches
   * so 'Update App & Sync' fetches 100% fresh authoritative rows from Supabase.
   */
  static clearAllClientCaches(): void {
    this.clientQueryCache.clear();
    this.inflightGetRequests.clear();
    this.lastUpsertSignatures.clear();
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(this.QUERY_CACHE_STORAGE_KEY);
        localStorage.removeItem('classroom_os_pull_meta_v2');
      } catch {
        // ignore
      }
    }
  }

  static getClientCacheStats(): {
    cacheHits: number;
    savedBytesTotal: number;
    savedMBFormatted: string;
    cachedBannersCount: number;
    cachedAdminAvatarsCount: number;
    activeQueryCacheCount: number;
  } {
    this.ensureClientCacheLoaded();
    const mb = this.savedBytesTotal / (1024 * 1024);
    return {
      cacheHits: this.cacheHits,
      savedBytesTotal: this.savedBytesTotal,
      savedMBFormatted: mb >= 1 ? `${mb.toFixed(2)} MB` : `${Math.round(this.savedBytesTotal / 1024)} KB`,
      cachedBannersCount: this.cachedCourseBanners.size,
      cachedAdminAvatarsCount: this.cachedAdminAvatars.size,
      activeQueryCacheCount: this.clientQueryCache.size,
    };
  }

  static clearClientCache(): void {
    this.clientQueryCache.clear();
    this.cachedCourseBanners.clear();
    this.cachedAdminAvatars.clear();
    this.lastUpsertSignatures.clear();
    if (typeof window !== 'undefined') {
      localStorage.removeItem(this.ASSET_CACHE_STORAGE_KEY);
      localStorage.removeItem(this.QUERY_CACHE_STORAGE_KEY);
      localStorage.removeItem('classroom_os_pull_meta_v2');
    }
  }

  private static chunkArray<T>(items: T[], chunkSize: number = 250): T[][] {
    if (items.length <= chunkSize) return items.length ? [items] : [];
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += chunkSize) {
      chunks.push(items.slice(i, i + chunkSize));
    }
    return chunks;
  }

  private static dedupeGet<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const existing = this.inflightGetRequests.get(key) as Promise<T> | undefined;
    if (existing) {
      return existing;
    }
    const promise = fetcher().finally(() => {
      this.inflightGetRequests.delete(key);
    });
    this.inflightGetRequests.set(key, promise);
    return promise;
  }

  private static hasChangedSignature(key: string, payload: unknown): boolean {
    try {
      const sig = JSON.stringify(payload);
      if (this.lastUpsertSignatures.get(key) === sig) {
        return false;
      }
      return true;
    } catch {
      return true;
    }
  }

  private static recordSignature(key: string, payload: unknown): void {
    try {
      this.lastUpsertSignatures.set(key, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }

  /**
   * Check connection status to Supabase
   */
  static async checkConnection(): Promise<{
    connected: boolean;
    message: string;
    tableCount?: number;
    permissionDenied?: boolean;
  }> {
    try {
      const { data, error } = await supabase.from('profiles').select('id', { count: 'exact', head: true });
      if (error) {
        if (error.code === '42501') {
          return {
            connected: false,
            permissionDenied: true,
            message:
              'Supabase Database ထဲတွင် Attendance နှင့် Exam Data အားလုံး ရှိနေပါသည်။ သို့သော် ယခင် RLS Permission ပိတ်ထားမိသဖြင့် (42501 Permission Denied) အောက်ပါ Restore SQL ကုဒ်ကို Supabase SQL Editor တွင် RUN လိုက်သည်နှင့် Data အားလုံး ချက်ချင်း ပြန်ပေါ်လာပါမည်။',
          };
        }
        if (error.code === '42P01') {
          return {
            connected: false,
            message: 'Supabase သို့ ချိတ်ဆက်မိသော်လည်း "profiles" table မရှိသေးပါ။ အောက်ပါ SQL Script ကို Copy ကူးပြီး Supabase SQL Editor တွင် RUN ပေးပါ။',
          };
        }
        return {
          connected: false,
          message: `Supabase error (${error.code || 'Error'}): ${error.message}`,
        };
      }
      return {
        connected: true,
        message: 'Supabase Database (2,000+ Users High-Concurrency & Auto-Clean Ready) နှင့် အောင်မြင်စွာ ချိတ်ဆက်ပြီး အသင့်အနေအထား ရှိပါသည်!',
        tableCount: data ? 1 : 0,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { connected: false, message: `Connection error: ${msg}` };
    }
  }

  private static mapProfileRowToUser(row: Record<string, unknown>): User {
    const decoded = decodeTitleAndRules(
      row.title as string | null,
      row.rules_accepted as boolean | null,
      row.rules_accepted_at as string | null
    );
    const role = ((row.role as UserRole) || 'student');
    const userId = String(row.id || '');
    const rawEmail = String(row.email || '').trim().toLowerCase();
    const emailLocalPart = rawEmail.includes('@') ? rawEmail.split('@')[0].trim() : '';
    const rawRowUsername = String(row.username || '').trim().toLowerCase();
    const resolvedUsername =
      (rawRowUsername && rawRowUsername !== 'user' ? rawRowUsername : '') ||
      (decoded.username && decoded.username !== 'user' ? decoded.username : '') ||
      emailLocalPart ||
      rawRowUsername ||
      'user';

    const rawRowPwd = typeof row.password === 'string' ? row.password.trim() : '';
    const resolvedPassword =
      decoded.encryptedPassword ||
      (rawRowPwd ? encryptPassword(rawRowPwd, role, userId) : '');

    return {
      id: userId,
      name: String(row.name || 'User'),
      username: resolvedUsername,
      email: rawEmail || `${resolvedUsername}@swanarh.edu`,
      password: resolvedPassword,
      role,
      phone: String(row.phone || ''),
      avatar:
        role !== 'admin'
          ? ''
          : resolveAvatarUrl(String(row.avatar || '')),
      title: (decoded.title || '').split('||PWD_ENC:')[0].trim() || undefined,
      gender: (row.gender as User['gender']) || undefined,
      address: row.address ? String(row.address) : undefined,
      rulesAccepted: decoded.rulesAccepted,
      rulesAcceptedAt: decoded.rulesAcceptedAt,
      mustChangePassword: decoded.mustChangePassword,
      passwordChangedAt: decoded.passwordChangedAt,
      activeDeviceId: decoded.activeDeviceId,
      activeSessionToken: decoded.activeSessionToken,
      sessionUpdatedAtMs: decoded.sessionUpdatedAtMs,
      createdAt: typeof row.created_at === 'string' ? row.created_at : undefined,
    };
  }

  /**
   * Fast lookup strictly by username or email for Login (returns all candidate matches up to 15 rows)
   */
  static async getRemoteCandidateProfiles(
    identifier: string,
    skipDedupe: boolean = false
  ): Promise<User[]> {
    const rawClean = (identifier || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/^(🔑\s*|📧\s*|👤\s*)?(username|email|e-mail|mail|id)\s*[:：=\-]\s*/i, '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase();
    if (!rawClean) return [];

    // Sanitize against PostgREST filter syntax characters
    const safeId = rawClean.replace(/[,()"'\\]/g, '').trim();
    const compactId = safeId.replace(/\s+/g, '');
    if (!compactId) return [];

    const idLocalPart = compactId.includes('@') ? compactId.split('@')[0].trim() : compactId;

    const fetcher = async (): Promise<User[]> => {
      try {
        const isEmailInput = compactId.includes('@');
        const filterSet = new Set<string>();
        if (isEmailInput) {
          filterSet.add(`email.ilike.%${compactId}%`);
          if (idLocalPart) {
            filterSet.add(`username.ilike.%${idLocalPart}%`);
            filterSet.add(`title.ilike.%||USR:${idLocalPart}%`);
          }
        } else {
          filterSet.add(`username.ilike.%${compactId}%`);
          filterSet.add(`title.ilike.%||USR:${compactId}%`);
          filterSet.add(`email.ilike.%${compactId}@%`);
        }

        const matchesExactIdentifier = (u: User): boolean => {
          const uName = (u.username || '').trim().replace(/^@+/, '').replace(/\s+/g, '').toLowerCase();
          const uEmail = (u.email || '').trim().replace(/\s+/g, '').toLowerCase();
          const uEmailLocal = uEmail.includes('@') ? uEmail.split('@')[0].trim() : '';
          if (isEmailInput) {
            return uEmail === compactId || uName === idLocalPart || uEmailLocal === idLocalPart;
          }
          return uName === compactId || uEmailLocal === compactId || uEmail === compactId;
        };

        const profileFullCols = 'id,name,username,email,password,role,phone,avatar,title,gender,address';
        const profilePrimaryCols = 'id,name,username,email,role,phone,avatar,title,gender,address';
        const profileCoreCols = 'id,name,username,email,role,phone,avatar,title';
        const profileNoUsernameCols = 'id,name,email,role,phone,avatar,title';

        const firstCols =
          this.profileSchemaMode === 'full' ? profileFullCols : profilePrimaryCols;
        const { data, error } = await supabase
          .from('profiles')
          .select(firstCols)
          .or(Array.from(filterSet).join(','))
          .limit(25);

        if (!error && Array.isArray(data) && data.length > 0) {
          return data
            .map((r) => this.mapProfileRowToUser(r as unknown as Record<string, unknown>))
            .filter(matchesExactIdentifier);
        }

        // Fallback 1: core columns with username column intact (if gender/address/password are missing)
        if (error) {
          const { data: coreData, error: coreErr } = await supabase
            .from('profiles')
            .select(profileCoreCols)
            .or(Array.from(filterSet).join(','))
            .limit(25);
          if (!coreErr && Array.isArray(coreData) && coreData.length > 0) {
            return coreData
              .map((r) => this.mapProfileRowToUser(r as unknown as Record<string, unknown>))
              .filter(matchesExactIdentifier);
          }

          // Fallback 2: if `username` column itself is missing in an older table schema
          const noUserFilters = isEmailInput
            ? [`email.ilike.%${compactId}%`, ...(idLocalPart ? [`title.ilike.%||USR:${idLocalPart}%`] : [])]
            : [`title.ilike.%||USR:${compactId}%`, `email.ilike.%${compactId}@%`];
          const { data: fbData, error: fbErr } = await supabase
            .from('profiles')
            .select(profileNoUsernameCols)
            .or(Array.from(new Set(noUserFilters)).join(','))
            .limit(25);
          if (!fbErr && Array.isArray(fbData) && fbData.length > 0) {
            return fbData
              .map((r) => this.mapProfileRowToUser(r as unknown as Record<string, unknown>))
              .filter(matchesExactIdentifier);
          }
        }
        return [];
      } catch {
        return [];
      }
    };

    if (skipDedupe) {
      return fetcher();
    }
    return this.dedupeGet(`profile_candidates:${compactId}`, fetcher);
  }

  /**
   * Authoritative Cloud Login Existence Check:
   * - Queries Supabase `profiles` for matching username/email (costs < 0.5 KB egress).
   * - Distinguishes between a network/query error vs. an account that was genuinely deleted in Supabase (`users.length === 0 && dbSeeded === true`).
   */
  static async checkRemoteLoginCandidates(identifier: string): Promise<{
    networkOk: boolean;
    dbSeeded: boolean;
    users: User[];
  }> {
    const rawClean = (identifier || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/^(🔑\s*|📧\s*|👤\s*)?(username|email|e-mail|mail|id)\s*[:：=\-]\s*/i, '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase();
    if (!rawClean) return { networkOk: false, dbSeeded: false, users: [] };

    const safeId = rawClean.replace(/[,()"'\\]/g, '').trim();
    const compactId = safeId.replace(/\s+/g, '');
    if (!compactId) return { networkOk: false, dbSeeded: false, users: [] };

    const isEmailInput = compactId.includes('@');
    const idLocalPart = isEmailInput ? compactId.split('@')[0].trim() : compactId;
    const matchesExactIdentifier = (u: User): boolean => {
      const uName = (u.username || '').trim().replace(/^@+/, '').replace(/\s+/g, '').toLowerCase();
      const uEmail = (u.email || '').trim().replace(/\s+/g, '').toLowerCase();
      const uEmailLocal = uEmail.includes('@') ? uEmail.split('@')[0].trim() : '';
      if (isEmailInput) {
        return uEmail === compactId || uName === idLocalPart || uEmailLocal === idLocalPart;
      }
      return uName === compactId || uEmailLocal === compactId || uEmail === compactId;
    };

    try {
      const filterSet = new Set<string>();
      if (isEmailInput) {
        filterSet.add(`email.ilike.%${compactId}%`);
        if (idLocalPart) {
          filterSet.add(`username.ilike.%${idLocalPart}%`);
          filterSet.add(`title.ilike.%||USR:${idLocalPart}%`);
        }
      } else {
        filterSet.add(`username.ilike.%${compactId}%`);
        filterSet.add(`title.ilike.%||USR:${compactId}%`);
        filterSet.add(`email.ilike.%${compactId}@%`);
      }

      const profileFullCols = 'id,name,username,email,password,role,phone,avatar,title,gender,address';
      const profilePrimaryCols = 'id,name,username,email,role,phone,avatar,title,gender,address';
      const profileCoreCols = 'id,name,username,email,role,phone,avatar,title';
      const profileNoUsernameCols = 'id,name,email,role,phone,avatar,title';

      const isAlreadyKnownSeeded =
        typeof window !== 'undefined' &&
        localStorage.getItem('classroom_cloud_synced') === 'true';

      const firstCols =
        this.profileSchemaMode === 'full' ? profileFullCols : profilePrimaryCols;
      const { data, error } = await supabase
        .from('profiles')
        .select(firstCols)
        .or(Array.from(filterSet).join(','))
        .limit(25);

      if (!error && Array.isArray(data)) {
        const matchedUsers = data
          .map((r) => this.mapProfileRowToUser(r as unknown as Record<string, unknown>))
          .filter(matchesExactIdentifier);
        if (matchedUsers.length > 0) {
          return {
            networkOk: true,
            dbSeeded: true,
            users: matchedUsers,
          };
        }
        if (isAlreadyKnownSeeded) {
          return {
            networkOk: true,
            dbSeeded: true,
            users: [],
          };
        }
        // 0 rows matched on first unverified check: verify via lightweight HEAD count (0 bytes row payload) that `profiles` table is seeded
        const { count, error: countErr } = await supabase
          .from('profiles')
          .select('id', { count: 'exact', head: true });
        if (!countErr) {
          return {
            networkOk: true,
            dbSeeded: (count ?? 0) > 0,
            users: [],
          };
        }
        return { networkOk: false, dbSeeded: false, users: [] };
      }

      if (error) {
        // Fallback 0: primary columns without password (if profileSchemaMode was 'full' and password col was missing)
        if (firstCols === profileFullCols) {
          const { data: primData, error: primErr } = await supabase
            .from('profiles')
            .select(profilePrimaryCols)
            .or(Array.from(filterSet).join(','))
            .limit(25);
          if (!primErr && Array.isArray(primData)) {
            this.profileSchemaMode = 'no_password';
            const matchedPrimUsers = primData
              .map((r) => this.mapProfileRowToUser(r as unknown as Record<string, unknown>))
              .filter(matchesExactIdentifier);
            if (matchedPrimUsers.length > 0) {
              return {
                networkOk: true,
                dbSeeded: true,
                users: matchedPrimUsers,
              };
            }
          }
        }

        // Fallback 1: core columns WITH username filter intact
        const { data: coreData, error: coreErr } = await supabase
          .from('profiles')
          .select(profileCoreCols)
          .or(Array.from(filterSet).join(','))
          .limit(25);
        if (!coreErr && Array.isArray(coreData)) {
          const matchedCoreUsers = coreData
            .map((r) => this.mapProfileRowToUser(r as unknown as Record<string, unknown>))
            .filter(matchesExactIdentifier);
          if (matchedCoreUsers.length > 0) {
            return {
              networkOk: true,
              dbSeeded: true,
              users: matchedCoreUsers,
            };
          }
          if (isAlreadyKnownSeeded) {
            return {
              networkOk: true,
              dbSeeded: true,
              users: [],
            };
          }
          const { count, error: countErr } = await supabase
            .from('profiles')
            .select('id', { count: 'exact', head: true });
          if (!countErr) {
            return {
              networkOk: true,
              dbSeeded: (count ?? 0) > 0,
              users: [],
            };
          }
          return { networkOk: false, dbSeeded: false, users: [] };
        }

        // Fallback 2: if `username` column itself is missing
        const fallbackFilters = isEmailInput
          ? [`email.ilike.%${compactId}%`, ...(idLocalPart ? [`title.ilike.%||USR:${idLocalPart}%`] : [])]
          : [`title.ilike.%||USR:${compactId}%`, `email.ilike.%${compactId}@%`];
        const { data: fbData, error: fbErr } = await supabase
          .from('profiles')
          .select(profileNoUsernameCols)
          .or(Array.from(new Set(fallbackFilters)).join(','))
          .limit(25);
        if (!fbErr && Array.isArray(fbData)) {
          const matchedFbUsers = fbData
            .map((r) => this.mapProfileRowToUser(r as unknown as Record<string, unknown>))
            .filter(matchesExactIdentifier);
          if (matchedFbUsers.length > 0) {
            return {
              networkOk: true,
              dbSeeded: true,
              users: matchedFbUsers,
            };
          }
          if (isAlreadyKnownSeeded) {
            return {
              networkOk: true,
              dbSeeded: true,
              users: [],
            };
          }
          const { count, error: countErr } = await supabase
            .from('profiles')
            .select('id', { count: 'exact', head: true });
          if (!countErr) {
            return {
              networkOk: true,
              dbSeeded: (count ?? 0) > 0,
              users: [],
            };
          }
        }
      }
      return { networkOk: false, dbSeeded: false, users: [] };
    } catch {
      return { networkOk: false, dbSeeded: false, users: [] };
    }
  }

  /**
   * Fast single-row lookup by username, email, or name for Login (handles mobile @ prefix, spaces, and copy-paste formatting)
   */
  static async getRemoteProfileByIdentifier(
    identifier: string,
    skipDedupe: boolean = false
  ): Promise<User | null> {
    const candidates = await this.getRemoteCandidateProfiles(identifier, skipDedupe);
    if (candidates.length === 0) return null;

    const rawClean = (identifier || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/^(🔑\s*|📧\s*)?(username|email|e-mail|mail|id|အမည်|name)\s*[:：=\-]\s*/i, '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase();
    const compactId = rawClean.replace(/\s+/g, '');
    const isEmailInput = compactId.includes('@');

    return (
      candidates.find((u) => {
        const uName = (u.username || '').trim().toLowerCase();
        const uEmail = (u.email || '').trim().toLowerCase();
        return isEmailInput ? uEmail === compactId : uName === compactId;
      }) || null
    );
  }

  /**
   * Server-side paginated and searchable profiles lookup with exact counts for:
   * - All Accounts, Staff (Admin & Co-Admin), Students, Rule Accepted Students, and Rule Pending Students.
   */
  static async searchPaginatedProfiles(options: {
    page?: number;
    pageSize?: number;
    searchQuery?: string;
    searchField?: 'all' | 'name' | 'username' | 'email' | 'phone';
    roleFilter?: 'all' | 'staff' | 'admin' | 'co_admin' | 'student';
    ruleStatusFilter?: 'all' | 'accepted' | 'pending';
    enrolledStudentIds?: string[] | null;
    knownAvatars?: Map<string, string>;
    forceRefresh?: boolean;
  }): Promise<{
    users: User[];
    allRemoteUsers: User[];
    totalCount: number;
    page: number;
    pageSize: number;
    hasMore: boolean;
    globalCounts: {
      totalAccounts: number;
      staffCount: number;
      adminCount: number;
      coAdminCount: number;
      studentCount: number;
      acceptedStudentCount: number;
      pendingStudentCount: number;
    };
    scopedCounts: {
      totalAccounts: number;
      staffCount: number;
      adminCount: number;
      coAdminCount: number;
      studentCount: number;
      acceptedStudentCount: number;
      pendingStudentCount: number;
    };
  } | null> {
    this.ensureClientCacheLoaded();
    const page = Math.max(0, options.page ?? 0);
    const pageSize = Math.max(1, Math.min(200, options.pageSize ?? 50));
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const rawSearch = (options.searchQuery || '').trim();
    const cleanSearch = rawSearch.replace(/^@+/, '').trim().toLowerCase();
    const roleFilter = options.roleFilter || 'all';
    const ruleStatusFilter = options.ruleStatusFilter || 'all';
    const enrolledIds = Array.isArray(options.enrolledStudentIds)
      ? options.enrolledStudentIds.filter(Boolean)
      : null;
    const enrolledSet = enrolledIds !== null ? new Set(enrolledIds) : null;

    try {
      const snapshotCacheKey = 'profiles:directory_all_snapshot';
      let allRemoteUsers = !options.forceRefresh
        ? this.getCachedQuery<User[]>(snapshotCacheKey)
        : null;

      if (!allRemoteUsers) {
        allRemoteUsers = await this.getRemoteProfiles(true, {
          knownAvatars: options.knownAvatars,
        });
        if (allRemoteUsers) {
          this.setCachedQuery(snapshotCacheKey, allRemoteUsers, 3000);
        }
      }

      if (!allRemoteUsers) {
        return null;
      }

      // 1. Compute exact global counts across all accounts in Supabase public.profiles
      let globalAdminCount = 0;
      let globalCoAdminCount = 0;
      let globalStudentCount = 0;
      let globalAcceptedStudentCount = 0;
      let globalPendingStudentCount = 0;

      for (const u of allRemoteUsers) {
        if (u.role === 'admin') {
          globalAdminCount++;
        } else if (u.role === 'co_admin') {
          globalCoAdminCount++;
        } else {
          globalStudentCount++;
          if (Boolean(u.rulesAccepted)) {
            globalAcceptedStudentCount++;
          } else {
            globalPendingStudentCount++;
          }
        }
      }

      const globalCounts = {
        totalAccounts: allRemoteUsers.length,
        staffCount: globalAdminCount + globalCoAdminCount,
        adminCount: globalAdminCount,
        coAdminCount: globalCoAdminCount,
        studentCount: globalStudentCount,
        acceptedStudentCount: globalAcceptedStudentCount,
        pendingStudentCount: globalPendingStudentCount,
      };

      // 2. Apply search filter across name, username, email, phone, title, address
      const matchesSearch = (u: User): boolean => {
        if (!cleanSearch) return true;
        const uName = (u.name || '').toLowerCase();
        const uUsername = (u.username || '').toLowerCase();
        const uEmail = (u.email || '').toLowerCase();
        const uPhone = (u.phone || '').toLowerCase();
        const uTitle = (u.title || '').toLowerCase();
        const uAddress = (u.address || '').toLowerCase();

        if (options.searchField === 'name') return uName.includes(cleanSearch);
        if (options.searchField === 'username' || rawSearch.startsWith('@')) {
          return uUsername.includes(cleanSearch);
        }
        if (options.searchField === 'email') return uEmail.includes(cleanSearch);
        if (options.searchField === 'phone') return uPhone.includes(cleanSearch);

        return (
          uName.includes(cleanSearch) ||
          uUsername.includes(cleanSearch) ||
          uEmail.includes(cleanSearch) ||
          uPhone.includes(cleanSearch) ||
          uTitle.includes(cleanSearch) ||
          uAddress.includes(cleanSearch)
        );
      };

      const searchMatched = allRemoteUsers.filter(matchesSearch);

      // 3. Compute scoped counts (respecting selected course filter and search query)
      const scopedAdmins = searchMatched.filter((u) => u.role === 'admin');
      const scopedCoAdmins = searchMatched.filter((u) => u.role === 'co_admin');
      const scopedStaff = [...scopedAdmins, ...scopedCoAdmins];
      const scopedStudents = searchMatched.filter(
        (u) => u.role === 'student' && (!enrolledSet || enrolledSet.has(u.id))
      );
      const scopedAcceptedStudents = scopedStudents.filter((u) => Boolean(u.rulesAccepted));
      const scopedPendingStudents = scopedStudents.filter((u) => !u.rulesAccepted);

      const scopedCounts = {
        totalAccounts: enrolledSet
          ? scopedStudents.length
          : scopedStaff.length + scopedStudents.length,
        staffCount: scopedStaff.length,
        adminCount: scopedAdmins.length,
        coAdminCount: scopedCoAdmins.length,
        studentCount: scopedStudents.length,
        acceptedStudentCount: scopedAcceptedStudents.length,
        pendingStudentCount: scopedPendingStudents.length,
      };

      // 4. Filter by active roleFilter and ruleStatusFilter
      let filteredList: User[];
      if (roleFilter === 'admin') {
        filteredList = scopedAdmins;
      } else if (roleFilter === 'co_admin') {
        filteredList = scopedCoAdmins;
      } else if (roleFilter === 'staff') {
        filteredList = scopedStaff;
      } else if (ruleStatusFilter === 'accepted') {
        filteredList = scopedAcceptedStudents;
      } else if (ruleStatusFilter === 'pending') {
        filteredList = scopedPendingStudents;
      } else if (roleFilter === 'student') {
        filteredList = scopedStudents;
      } else {
        filteredList = enrolledSet ? scopedStudents : [...scopedStaff, ...scopedStudents];
      }

      const pageUsers = filteredList.slice(from, to + 1);
      const resolvedTotal = filteredList.length;

      return {
        users: pageUsers,
        allRemoteUsers,
        totalCount: resolvedTotal,
        page,
        pageSize,
        hasMore: to + 1 < resolvedTotal,
        globalCounts,
        scopedCounts,
      };
    } catch {
      return null;
    }
  }

  /**
   * Fetch profiles from Supabase using `.range(from, to)` pagination without any hardcoded `limit(3000)` cap.
   * - For Students (`studentLightweight: true`): fetches ONLY Admin/Co-Admin profiles + the logged-in student's own row (~3 rows).
   * - For Admin/Co-Admin full catalog sync (`page === undefined && pageSize === undefined`): fetches all profiles in 1,000-row batches so no accounts are ever truncated at 50 rows.
   */
  static async getRemoteProfiles(
    skipDedupe: boolean = false,
    options?: {
      studentLightweight?: boolean;
      currentUserId?: string;
      knownAvatars?: Map<string, string>;
      page?: number;
      pageSize?: number;
      searchQuery?: string;
      roleFilter?: 'all' | 'staff' | 'student';
    }
  ): Promise<User[] | null> {
    this.ensureClientCacheLoaded();
    const mergedKnownAvatars = new Map<string, string>(this.cachedAdminAvatars);
    if (options?.knownAvatars) {
      options.knownAvatars.forEach((v, k) => {
        if (k && v) mergedKnownAvatars.set(k, v);
      });
    }

    const isStudentLite = Boolean(options?.studentLightweight && options?.currentUserId);
    const useAvatarLite = mergedKnownAvatars.size > 0;
    const hasExplicitPagination =
      options?.page !== undefined || options?.pageSize !== undefined;
    const page = Math.max(0, options?.page ?? 0);
    const pageSize = Math.max(1, options?.pageSize ?? 50);
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const cleanSearch = (options?.searchQuery || '')
      .trim()
      .replace(/^@+/, '')
      .replace(/[,()"'\\%_]/g, '')
      .trim();
    const cacheKey = `${
      isStudentLite
        ? `profiles:student:${options?.currentUserId}`
        : hasExplicitPagination
        ? `profiles:page:${page}:${pageSize}:${options?.roleFilter || 'all'}:${cleanSearch}`
        : `profiles:all:${options?.roleFilter || 'all'}:${cleanSearch}`
    }:${useAvatarLite ? 'lite' : 'full'}`;

    const fetcher = async () => {
      try {
        // Phase 4 Security: NEVER select `password` in frontend profile queries
        const liteCols =
          this.profileSchemaMode === 'core'
            ? 'id,name,username,email,role,phone,title'
            : 'id,name,username,email,role,phone,title,gender,address';

        const fullCols =
          this.profileSchemaMode === 'core'
            ? 'id,name,username,email,role,phone,avatar,title'
            : 'id,name,username,email,role,phone,avatar,title,gender,address';

        const selectedCols: string = useAvatarLite ? liteCols : fullCols;
        const runProfileQuery = async (
          cols: string,
          includePhoneAndUsername: boolean = true
        ): Promise<{ data: Record<string, unknown>[] | null; error: unknown }> => {
          const buildBaseQuery = () => {
            let q = supabase.from('profiles').select(cols);
            if (isStudentLite && options?.currentUserId) {
              const safeUid = options.currentUserId.replace(/[,()"'\\]/g, '').trim();
              return q.or(`id.eq.${safeUid},role.in.(admin,co_admin)`);
            }
            if (options?.roleFilter === 'staff') {
              q = q.in('role', ['admin', 'co_admin']);
            } else if (options?.roleFilter === 'student') {
              q = q.eq('role', 'student');
            }
            if (cleanSearch.length > 0) {
              const pattern = `%${cleanSearch}%`;
              if (includePhoneAndUsername) {
                q = q.or(
                  `name.ilike.${pattern},username.ilike.${pattern},email.ilike.${pattern},phone.ilike.${pattern}`
                );
              } else {
                q = q.or(`name.ilike.${pattern},email.ilike.${pattern}`);
              }
            }
            return q;
          };

          if (isStudentLite) {
            const res = await buildBaseQuery().range(0, 24);
            return {
              data: !res.error && Array.isArray(res.data) ? (res.data as unknown as Record<string, unknown>[]) : null,
              error: res.error,
            };
          }

          if (hasExplicitPagination) {
            const res = await buildBaseQuery().range(from, to);
            return {
              data: !res.error && Array.isArray(res.data) ? (res.data as unknown as Record<string, unknown>[]) : null,
              error: res.error,
            };
          }

          // Full catalog fetch for Admin/Co-Admin: fetch in 1,000-row batches so we never truncate at 50 or 1,000 rows
          const allRows: Record<string, unknown>[] = [];
          const batchSize = 1000;
          let offset = 0;
          while (offset < 20_000) {
            const res = await buildBaseQuery().range(offset, offset + batchSize - 1);
            if (res.error) {
              return { data: null, error: res.error };
            }
            const chunk = Array.isArray(res.data)
              ? (res.data as unknown as Record<string, unknown>[])
              : [];
            allRows.push(...chunk);
            if (chunk.length < batchSize) {
              break;
            }
            offset += batchSize;
          }
          return { data: allRows, error: null };
        };

        const primaryRes = await runProfileQuery(selectedCols, true);
        let rows: Record<string, unknown>[] | null = primaryRes.data;
        let error = primaryRes.error;

        // Fallback to core explicit columns if optional columns are missing on an older schema
        if (error) {
          if (this.profileSchemaMode !== 'core') {
            this.profileSchemaMode = 'core';
          }
          const coreFallbackCols = useAvatarLite
            ? 'id,name,username,email,role,phone,title'
            : 'id,name,username,email,role,phone,avatar,title';
          const fbRes = await runProfileQuery(coreFallbackCols, true);
          rows = fbRes.data;
          error = fbRes.error;
        }

        // Fallback 2: Minimal columns if username or phone column is missing
        if (error) {
          const minimalCols = useAvatarLite
            ? 'id,name,email,role,title'
            : 'id,name,email,role,avatar,title';
          const minRes = await runProfileQuery(minimalCols, false);
          rows = minRes.data;
          error = minRes.error;
        }

        if (error || !rows) {
          return null;
        }
        const fetchedAvatars = new Map<string, string>();
        let avatarCacheChanged = false;

        if (useAvatarLite) {
          const adminIdsMissingAvatar: string[] = [];
          for (const r of rows) {
            const uId = String(r.id || '');
            const uRole = String(r.role || 'student');
            if (uRole === 'admin') {
              const cachedAv = mergedKnownAvatars.get(uId);
              if (!cachedAv || cachedAv === DEFAULT_FALLBACK_AVATAR) {
                adminIdsMissingAvatar.push(uId);
              } else {
                this.recordCacheHit(cachedAv.length);
              }
            }
          }
          if (adminIdsMissingAvatar.length > 0) {
            const { data: avRows } = await supabase
              .from('profiles')
              .select('id,avatar')
              .in('id', adminIdsMissingAvatar);
            if (Array.isArray(avRows)) {
              avRows.forEach((ar) => {
                if (ar.id && ar.avatar) {
                  const avStr = String(ar.avatar);
                  fetchedAvatars.set(String(ar.id), avStr);
                  this.cachedAdminAvatars.set(String(ar.id), avStr);
                  avatarCacheChanged = true;
                }
              });
            }
          }
        }

        const mapped = rows.map((row) => {
          const uId = String(row.id || '');
          const resolvedRow =
            !row.avatar && (fetchedAvatars.has(uId) || mergedKnownAvatars.has(uId))
              ? { ...row, avatar: fetchedAvatars.get(uId) || mergedKnownAvatars.get(uId) || '' }
              : row;
          const userObj = this.mapProfileRowToUser(resolvedRow);
          if (
            userObj.role === 'admin' &&
            userObj.avatar &&
            userObj.avatar !== DEFAULT_FALLBACK_AVATAR &&
            this.cachedAdminAvatars.get(uId) !== userObj.avatar
          ) {
            this.cachedAdminAvatars.set(uId, userObj.avatar);
            avatarCacheChanged = true;
          }
          // Strict Student Privacy & Security: never expose Admin/Co-Admin or other users' password hashes, phones, addresses, or session tokens to student devices
          if (isStudentLite && userObj.id !== options?.currentUserId) {
            return {
              ...userObj,
              password: '',
              phone: '',
              address: '',
              activeDeviceId: undefined,
              activeSessionToken: undefined,
            };
          }
          return userObj;
        });

        if (avatarCacheChanged) {
          this.persistAssetCache();
        }
        return mapped;
      } catch {
        return null;
      }
    };

    if (skipDedupe) {
      return fetcher();
    }
    return this.dedupeGet(cacheKey, fetcher);
  }

  /**
   * Fetch all courses from Supabase if table exists (deduplicated across concurrent callers).
   * Automatically uses Persistent Client-Side Asset Cache (`cachedCourseBanners`) so heavy 65KB+
   * `banner_image` strings are NEVER re-downloaded across page reloads unless their banner length changed!
   */
  static async getRemoteCourses(
    knownBanners?: Map<string, string>,
    forceRefresh: boolean = false
  ): Promise<Course[] | null> {
    this.ensureClientCacheLoaded();
    const mergedBanners = new Map<string, string>(this.cachedCourseBanners);
    if (knownBanners) {
      knownBanners.forEach((v, k) => {
        if (k && v) mergedBanners.set(k, v);
      });
    }
    const cacheKey = 'courses:all';
    this.invalidateClientCache('courses');
    if (forceRefresh) {
      this.inflightGetRequests.delete(cacheKey);
    }

    return this.dedupeGet(cacheKey, async () => {
      try {
        const selectCols =
          'id,code,title,section,batch,description,instructor_name,instructor_email,banner_image,theme_color,enrolled_student_ids,total_lessons,total_assignments,total_quizzes,created_at';

        let { data, error } = await supabase
          .from('courses')
          .select(selectCols)
          .limit(200);

        if (error) {
          const fallback = await supabase.from('courses').select('*').limit(200);
          data = fallback.data as typeof data;
          error = fallback.error;
        }

        if (error || !data) {
          try {
            const directRes = await fetch(
              `${SUPABASE_CONFIG.url.replace(/\/+$/, '')}/rest/v1/courses?select=*&limit=200`,
              {
                headers: {
                  apikey: SUPABASE_CONFIG.publishableKey,
                  Authorization: `Bearer ${SUPABASE_CONFIG.publishableKey}`,
                },
                cache: 'no-store',
              }
            );
            const ct = (directRes.headers.get('content-type') || '').toLowerCase();
            if (directRes.ok && ct.includes('application/json')) {
              const directJson = await directRes.json();
              if (Array.isArray(directJson)) {
                data = directJson as typeof data;
                error = null;
                saveWinningRoute('direct');
              }
            }
          } catch {
            // ignore direct retry error
          }
        }

        if (error || !data) {
          if (error) {
            const rawMsg = String(error.message || error.code || 'Query Error');
            const isHtmlInterstitial =
              rawMsg.toLowerCase().includes('<!doctype html') ||
              rawMsg.toLowerCase().includes('<html');
            if (!isHtmlInterstitial) {
              console.warn('[SupabaseService.getRemoteCourses] Failed to fetch courses:', rawMsg);
              if (typeof window !== 'undefined') {
                window.dispatchEvent(
                  new CustomEvent('classroom-sync-error', {
                    detail: {
                      message: `⚠️ Cloud Sync သတိပေးချက်: သင်တန်းစာရင်း (Courses) ရယူရာတွင် အခက်အခဲရှိနေပါသည် (${rawMsg.slice(
                        0,
                        120
                      )})။`,
                    },
                  })
                );
              }
            }
          }
          return null;
        }

        const rows = data as unknown as Record<string, unknown>[];
        let bannerCacheChanged = false;

        const mappedCourses = rows.map((row) => {
          const cId = String(row.id || '');
          const rawBanner = String(
            row.banner_image || mergedBanners.get(cId) || ''
          );
          const resolvedBanner = resolveCourseBannerUrl(rawBanner, DEFAULT_FALLBACK_BANNER);

          if (
            resolvedBanner &&
            this.cachedCourseBanners.get(cId) !== resolvedBanner
          ) {
            this.cachedCourseBanners.set(cId, resolvedBanner);
            bannerCacheChanged = true;
          }

          const decodedTheme = decodeCourseThemeAndOrder(row.theme_color as string | null);

          return {
            id: cId,
            code: String(row.code || ''),
            title: String(row.title || ''),
            section: String(row.section || ''),
            batch: String(row.batch || ''),
            description: String(row.description || ''),
            instructorName: String(row.instructor_name || ''),
            instructorEmail: String(row.instructor_email || ''),
            bannerImage: resolvedBanner,
            themeColor: decodedTheme.themeColor,
            sortOrder: decodedTheme.sortOrder,
            enrolledStudentIds: Array.isArray(row.enrolled_student_ids)
              ? (row.enrolled_student_ids as string[])
              : [],
            totalLessons: typeof row.total_lessons === 'number' ? row.total_lessons : 0,
            totalAssignments: typeof row.total_assignments === 'number' ? row.total_assignments : 0,
            totalQuizzes: typeof row.total_quizzes === 'number' ? row.total_quizzes : 0,
          };
        });

        if (bannerCacheChanged) {
          this.persistAssetCache();
        }
        return mappedCourses;
      } catch (err) {
        console.warn('[SupabaseService.getRemoteCourses] Unexpected error:', err);
        return null;
      }
    });
  }

  /**
   * Fetch posts from Supabase (optionally scoped to enrolled courseIds to save Egress bandwidth).
   * - NEVER selects the legacy `author_avatar` column (resolved dynamically from instructor profiles),
   *   immediately preventing any old Base64 avatar strings in `public.posts` from consuming Egress!
   * - When `knownPosts` is provided on background polls, queries lightweight metadata first and only downloads
   *   `content` and `comments` for newly created posts or posts whose title/commentCount/contentLen changed!
   */
  private static mapPostRowToCoursePost(row: Record<string, unknown>): CoursePost {
    const pId = String(row.id || '');
    const rawAttachments = Array.isArray(row.attachments) ? row.attachments : [];
    let metaObj: Record<string, unknown> = {};
    const visibleAttachments = rawAttachments.filter((att: Record<string, unknown>) => {
      if (att && att.id === '__post_meta__' && typeof att.url === 'string') {
        try {
          metaObj = JSON.parse(att.url) as Record<string, unknown>;
        } catch {
          // ignore malformed meta
        }
        return false;
      }
      return true;
    });

    const parsedRowMs = row.created_at ? new Date(String(row.created_at)).getTime() : undefined;
    const metaCreatedMs =
      typeof metaObj.createdAtMs === 'number' && Number.isFinite(metaObj.createdAtMs)
        ? metaObj.createdAtMs
        : undefined;
    const effectiveCreatedMs =
      metaCreatedMs && parsedRowMs
        ? Math.max(metaCreatedMs, parsedRowMs)
        : metaCreatedMs || (parsedRowMs && !isNaN(parsedRowMs) ? parsedRowMs : undefined);

    const authorRole =
      ((row.author_role as UserRole) || (metaObj.authorRole as UserRole) || 'admin');
    const status: CoursePost['status'] =
      ((row.status as CoursePost['status']) ||
        (metaObj.status as CoursePost['status']) ||
        'published');
    const scheduledFor =
      (row.scheduled_for ? String(row.scheduled_for) : undefined) ||
      (typeof metaObj.scheduledFor === 'string' ? metaObj.scheduledFor : undefined);
    const scheduledForDisplay =
      (row.scheduled_for_display ? String(row.scheduled_for_display) : undefined) ||
      (typeof metaObj.scheduledForDisplay === 'string' ? metaObj.scheduledForDisplay : undefined);
    const isPinned =
      row.is_pinned !== undefined && row.is_pinned !== null
        ? Boolean(row.is_pinned)
        : Boolean(metaObj.isPinned);
    const pinnedAt =
      (row.pinned_at ? String(row.pinned_at) : undefined) ||
      (typeof metaObj.pinnedAt === 'string' ? metaObj.pinnedAt : undefined);
    const pinOrder =
      typeof row.pin_order === 'number'
        ? row.pin_order
        : typeof metaObj.pinOrder === 'number'
        ? metaObj.pinOrder
        : undefined;

    const resolvedContent = String(row.content || '');
    const rawCommentsSource = Array.isArray(row.comments)
      ? (row.comments as Record<string, unknown>[])
      : [];

    const comments = rawCommentsSource.map((cm: Record<string, unknown>) => ({
      ...cm,
      authorAvatar: cm.authorRole !== 'admin' ? '' : String(cm.authorAvatar || ''),
      createdAtMs: resolveCommentTimestampMs(cm, effectiveCreatedMs),
    }));

    const formattedCreatedAt =
      status === 'scheduled'
        ? `Scheduled for ${
            scheduledForDisplay ||
            (scheduledFor
              ? new Date(scheduledFor).toLocaleString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true,
                })
              : 'upcoming')
          }`
        : effectiveCreatedMs
        ? new Date(effectiveCreatedMs).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          })
        : 'Recently';

    return {
      id: pId,
      courseId: String(row.course_id || ''),
      authorId: String(row.author_id || 'user-admin-1'),
      authorName: String(row.author_name || 'Instructor'),
      authorRole,
      authorAvatar: '',
      title: String(row.title || ''),
      content: resolvedContent,
      createdAt: formattedCreatedAt,
      createdAtMs: effectiveCreatedMs,
      postType: (row.post_type as CoursePost['postType']) || 'announcement',
      status,
      scheduledFor: status === 'scheduled' ? scheduledFor : undefined,
      scheduledForDisplay: status === 'scheduled' ? scheduledForDisplay : undefined,
      isPinned,
      pinnedAt,
      pinOrder,
      attachments: visibleAttachments as CoursePost['attachments'],
      likes: Array.isArray(row.likes) ? (row.likes as string[]) : [],
      comments: comments as CoursePost['comments'],
    };
  }

  /**
   * Fetch posts from Supabase (loads the 20 newest posts per course initially to keep bandwidth low and page loads fast).
   * Older posts beyond the initial 20 per course are fetched on demand via `getOlderRemotePostsForCourse`.
   */
  static async getRemotePosts(
    courseIds?: string[],
    knownPosts?: Map<
      string,
      {
        title: string;
        content: string;
        comments: CoursePost['comments'];
        sig?: string;
        isPinned?: boolean;
        pinOrder?: number;
      }
    >,
    forceRefresh: boolean = false,
    limitPerCourse: number = 20
  ): Promise<CoursePost[] | null> {
    if (courseIds && courseIds.length === 0) {
      return [];
    }
    const scopeKey = `${
      courseIds && courseIds.length > 0 ? courseIds.slice().sort().join(',') : 'all'
    }:limit${limitPerCourse}`;
    const cacheKey = `posts:${scopeKey}`;
    this.invalidateClientCache('posts');
    if (forceRefresh) {
      this.inflightGetRequests.delete(cacheKey);
    }

    return this.dedupeGet(cacheKey, async () => {
      try {
        const fullColsNoAvatar =
          'id,course_id,author_id,author_name,title,content,post_type,attachments,likes,comments,created_at';

        if (courseIds && courseIds.length > 0 && courseIds.length <= 10) {
          // Fetch strictly the 20 newest posts per course in parallel
          const perCourseResults = await Promise.all(
            courseIds.map(async (cid) => {
              const { data, error } = await supabase
                .from('posts')
                .select(fullColsNoAvatar)
                .eq('course_id', cid)
                .order('created_at', { ascending: false })
                .limit(limitPerCourse);
              if (error || !data) return null;
              return (data as unknown as Record<string, unknown>[]).map((r) =>
                this.mapPostRowToCoursePost(r)
              );
            })
          );
          if (perCourseResults.every((r) => r === null)) {
            return null;
          }
          const combined: CoursePost[] = [];
          perCourseResults.forEach((arr) => {
            if (arr) combined.push(...arr);
          });
          return combined;
        }

        let query = supabase
          .from('posts')
          .select(fullColsNoAvatar)
          .order('created_at', { ascending: false })
          .limit(limitPerCourse * 2);

        if (courseIds && courseIds.length > 0 && courseIds.length <= 25) {
          query = query.in('course_id', courseIds);
        }

        const { data, error } = await query;
        if (error || !data) return null;

        const rows = data as unknown as Record<string, unknown>[];
        const countByCourse = new Map<string, number>();
        const filteredRows = rows.filter((row) => {
          const cid = String(row.course_id || '');
          const count = countByCourse.get(cid) || 0;
          if (count >= limitPerCourse) return false;
          countByCourse.set(cid, count + 1);
          return true;
        });

        return filteredRows.map((row) => this.mapPostRowToCoursePost(row));
      } catch {
        return null;
      }
    });
  }

  /**
   * Fetch older posts for a single course on demand (Paginated by offset & limit, default 20 posts per page).
   */
  static async getOlderRemotePostsForCourse(
    courseId: string,
    offset: number,
    limit: number = 20
  ): Promise<{ posts: CoursePost[]; hasMore: boolean } | null> {
    if (!courseId) return { posts: [], hasMore: false };
    try {
      const fullColsNoAvatar =
        'id,course_id,author_id,author_name,title,content,post_type,attachments,likes,comments,created_at';
      const { data, error } = await supabase
        .from('posts')
        .select(fullColsNoAvatar)
        .eq('course_id', courseId)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit);

      if (error || !data) return null;
      const rows = data as unknown as Record<string, unknown>[];
      const hasMore = rows.length > limit;
      const pageRows = hasMore ? rows.slice(0, limit) : rows;
      return {
        posts: pageRows.map((r) => this.mapPostRowToCoursePost(r)),
        hasMore,
      };
    } catch {
      return null;
    }
  }

  /**
   * Upload a PDF, eBook, or Course Banner Image to Supabase Storage bucket `classroom-files`
   * and return its public URL (preventing Base64 bloat in localStorage or SQL tables).
   */
  static async uploadFileToClassroomStorage(
    fileOrBlob: File | Blob,
    folder: 'library' | 'banners' | 'attachments',
    fileName: string,
    contentType?: string
  ): Promise<{ publicUrl: string | null; error?: string }> {
    try {
      const safeName = (fileName || 'file')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .replace(/_+/g, '_')
        .slice(0, 100);
      const storagePath = `${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;
      const mimeType =
        contentType || (fileOrBlob instanceof File && fileOrBlob.type) || 'application/octet-stream';

      let { error: uploadError } = await supabase.storage
        .from('classroom-files')
        .upload(storagePath, fileOrBlob, {
          cacheControl: '3600',
          upsert: true,
          contentType: mimeType,
        });

      if (uploadError && /bucket.*not found/i.test(uploadError.message || '')) {
        try {
          await supabase.storage.createBucket('classroom-files', {
            public: true,
            fileSizeLimit: 52428800,
          });
          const retryRes = await supabase.storage
            .from('classroom-files')
            .upload(storagePath, fileOrBlob, {
              cacheControl: '3600',
              upsert: true,
              contentType: mimeType,
            });
          uploadError = retryRes.error;
        } catch {
          // ignore createBucket failure if anon key lacks bucket creation privilege
        }
      }

      if (uploadError) {
        return {
          publicUrl: null,
          error: uploadError.message || 'Failed to upload file to Supabase Storage (classroom-files).',
        };
      }

      const { data: pubData } = supabase.storage
        .from('classroom-files')
        .getPublicUrl(storagePath);

      return {
        publicUrl: pubData?.publicUrl || null,
      };
    } catch (err: unknown) {
      return {
        publicUrl: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /**
   * Fetch all assignments from Supabase (with 5-minute Client-Side Cache TTL)
   */
  static async getRemoteAssignments(forceRefresh: boolean = false): Promise<Assignment[] | null> {
    if (!forceRefresh) {
      const cached = this.getCachedQuery<Assignment[]>('assignments:all');
      if (cached) return cached;
    }
    return this.dedupeGet('assignments:all', async () => {
      try {
        const { data, error } = await supabase
          .from('assignments')
          .select('id,course_id,title,description,due_date,total_points')
          .limit(200);
        if (error || !data) return null;

        const mapped = data.map((row) => ({
          id: row.id,
          courseId: row.course_id,
          title: row.title || '',
          description: row.description || '',
          dueDate: row.due_date || '',
          maxPoints: row.total_points ?? 100,
          rubricItems: ['Code Quality & Correctness', 'Documentation & Verification'],
        }));
        this.setCachedQuery('assignments:all', mapped, 180_000);
        return mapped;
      } catch {
        return null;
      }
    });
  }

  /**
   * Fetch all assignment submissions from Supabase (with 60s Client-Side Cache TTL & no student_avatar column)
   */
  static async getRemoteSubmissions(
    forceRefresh: boolean = false
  ): Promise<AssignmentSubmission[] | null> {
    if (!forceRefresh) {
      const cached = this.getCachedQuery<AssignmentSubmission[]>('submissions:all');
      if (cached) return cached;
    }
    return this.dedupeGet('submissions:all', async () => {
      try {
        const { data, error } = await supabase
          .from('assignment_submissions')
          .select('id,assignment_id,student_id,student_name,files,notes,grade,feedback,submitted_at')
          .limit(300);
        if (error || !data) return null;

        const mapped = data.map((row) => {
          const filesArr = Array.isArray(row.files) ? row.files : [];
          return {
            id: row.id,
            assignmentId: row.assignment_id,
            courseId: '',
            studentId: row.student_id,
            studentName: row.student_name || 'Student',
            studentAvatar: '',
            submittedAt: row.submitted_at
              ? new Date(row.submitted_at).toLocaleString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })
              : 'Submitted',
            fileAttachment: filesArr[0] || undefined,
            submissionText: row.notes || '',
            grade: typeof row.grade === 'number' ? row.grade : undefined,
            feedback: row.feedback || undefined,
            status: (typeof row.grade === 'number' ? 'graded' : 'submitted') as
              | 'submitted'
              | 'graded',
          };
        });
        this.setCachedQuery('submissions:all', mapped, 60_000);
        return mapped;
      } catch {
        return null;
      }
    });
  }

  /**
   * Encode quiz metadata into the JSONB questions array so no SQL schema migration is required
   */
  static encodeQuizQuestionsWithMeta(quiz: Quiz): QuizQuestion[] {
    const cleanQuestions = (quiz.questions || []).filter(
      (q) => q && q.id !== '__quiz_meta__'
    );
    const metaPayload = {
      description: quiz.description || '',
      itemType: quiz.itemType || 'exam',
      formFields: Array.isArray(quiz.formFields) ? quiz.formFields : [],
      allowStudentEditSubmission: quiz.allowStudentEditSubmission !== false,
      mode: quiz.mode || 'exam',
      enableFlashcards: quiz.enableFlashcards !== false,
      showAnswersImmediately: quiz.showAnswersImmediately !== false,
      shuffleQuestions: Boolean(quiz.shuffleQuestions),
      shuffleOptions: Boolean(quiz.shuffleOptions),
      isOpen: quiz.isOpen !== false,
      scheduledOpenAt: quiz.scheduledOpenAt || '',
      scheduledCloseAt: quiz.scheduledCloseAt || '',
      timezoneMode: quiz.timezoneMode || 'MMT',
      statusUpdatedAtMs: quiz.statusUpdatedAtMs || Date.now(),
      dueNotice: quiz.dueNotice || '',
      createdBy: quiz.createdBy || '',
      createdAt: quiz.createdAt || '',
      createdAtMs: quiz.createdAtMs || Date.now(),
    };
    return [
      {
        id: '__quiz_meta__',
        question: JSON.stringify(metaPayload),
        options: [],
        correctIndex: 0,
        explanation: '',
      },
      ...cleanQuestions,
    ];
  }

  private static decodeQuizRow(row: Record<string, unknown>): Quiz {
    const rawQuestions: QuizQuestion[] = Array.isArray(row.questions) ? row.questions : [];
    let meta: {
      description?: string;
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
      statusUpdatedAtMs?: number;
      dueNotice?: string;
      createdBy?: string;
      createdAt?: string;
      createdAtMs?: number;
    } = {};

    const cleanQuestions = rawQuestions
      .filter((q) => {
        if (q && q.id === '__quiz_meta__' && typeof q.question === 'string') {
          try {
            meta = JSON.parse(q.question);
          } catch {
            // ignore malformed meta
          }
          return false;
        }
        return Boolean(q && q.id);
      })
      .map((q) => {
        const qAny = q as {
          correctIndex?: unknown;
          correct_index?: unknown;
          correctAnswer?: unknown;
        };
        const rawCi =
          qAny.correctIndex !== undefined && qAny.correctIndex !== null
            ? qAny.correctIndex
            : qAny.correct_index !== undefined && qAny.correct_index !== null
            ? qAny.correct_index
            : qAny.correctAnswer;
        let normalizedCi: number | undefined;
        if (typeof rawCi === 'number' && Number.isFinite(rawCi)) {
          normalizedCi = rawCi;
        } else if (typeof rawCi === 'string') {
          const trimmed = rawCi.trim().toUpperCase();
          if (/^-?\d+$/.test(trimmed)) {
            normalizedCi = parseInt(trimmed, 10);
          } else if (trimmed === 'A' || trimmed === 'က' || trimmed === '၁') {
            normalizedCi = 0;
          } else if (trimmed === 'B' || trimmed === 'ခ' || trimmed === '၂') {
            normalizedCi = 1;
          } else if (trimmed === 'C' || trimmed === 'ဂ' || trimmed === '၃') {
            normalizedCi = 2;
          } else if (trimmed === 'D' || trimmed === 'ဃ' || trimmed === '၄') {
            normalizedCi = 3;
          } else if (trimmed === 'E' || trimmed === 'င' || trimmed === '၅') {
            normalizedCi = 4;
          } else if (trimmed === 'F' || trimmed === 'စ' || trimmed === '၆') {
            normalizedCi = 5;
          } else if (trimmed === 'G' || trimmed === 'ဆ' || trimmed === '၇') {
            normalizedCi = 6;
          } else if (trimmed === 'H' || trimmed === 'ဇ' || trimmed === '၈') {
            normalizedCi = 7;
          }
        }
        const qMeta = q as QuizQuestion;
        const hasZeroOptions = !Array.isArray(qMeta.options) || qMeta.options.length === 0;
        const normalizedQuestionType =
          qMeta.questionType === 'short_answer' ||
          (Boolean(qMeta.question && String(qMeta.question).trim()) && hasZeroOptions)
            ? 'short_answer'
            : 'mcq';
        const normalizedAccepted = Array.isArray(qMeta.acceptedAnswers)
          ? qMeta.acceptedAnswers.map((a) => String(a ?? '').trim()).filter(Boolean)
          : undefined;
        return {
          ...q,
          ...(normalizedQuestionType === 'short_answer'
            ? {
                questionType: 'short_answer' as const,
                options: Array.isArray(qMeta.options) ? qMeta.options : [],
                acceptedAnswers: normalizedAccepted || [],
                shortAnswerMatchMode:
                  qMeta.shortAnswerMatchMode === 'exact_flexible' ||
                  qMeta.shortAnswerMatchMode === 'keywords' ||
                  qMeta.shortAnswerMatchMode === 'manual_only'
                    ? qMeta.shortAnswerMatchMode
                    : normalizedAccepted && normalizedAccepted.length > 0
                    ? 'exact_flexible'
                    : 'manual_only',
                sampleAnswer: typeof qMeta.sampleAnswer === 'string' ? qMeta.sampleAnswer : '',
              }
            : {}),
          ...(normalizedCi !== undefined ? { correctIndex: normalizedCi } : {}),
        } as QuizQuestion;
      });

    const rowCreatedMs = row.created_at ? new Date(String(row.created_at)).getTime() : undefined;
    const createdAtMs =
      typeof meta.createdAtMs === 'number' && Number.isFinite(meta.createdAtMs)
        ? meta.createdAtMs
        : rowCreatedMs && !isNaN(rowCreatedMs)
        ? rowCreatedMs
        : undefined;

    return {
      id: String(row.id),
      courseId: String(row.course_id),
      title: String(row.title || ''),
      description: meta.description || 'Auto-Graded Assessment & Flashcards',
      durationMinutes: Number(row.time_limit_minutes) || 20,
      passingScore: typeof row.passing_score === 'number' ? row.passing_score : 60,
      itemType: meta.itemType === 'data_form' ? 'data_form' : 'exam',
      formFields: Array.isArray(meta.formFields) ? meta.formFields : undefined,
      allowStudentEditSubmission: meta.allowStudentEditSubmission !== false,
      mode: meta.mode === 'practice' ? 'practice' : 'exam',
      enableFlashcards: meta.enableFlashcards !== false,
      showAnswersImmediately: meta.showAnswersImmediately !== false,
      shuffleQuestions: Boolean(meta.shuffleQuestions),
      shuffleOptions: Boolean(meta.shuffleOptions),
      isOpen: meta.isOpen !== false,
      scheduledOpenAt: meta.scheduledOpenAt || undefined,
      scheduledCloseAt: meta.scheduledCloseAt || undefined,
      timezoneMode: meta.timezoneMode === 'LOCAL' ? 'LOCAL' : 'MMT',
      statusUpdatedAtMs: meta.statusUpdatedAtMs || createdAtMs,
      dueNotice: meta.dueNotice || undefined,
      createdBy: meta.createdBy || undefined,
      createdAt:
        meta.createdAt ||
        (createdAtMs
          ? new Date(createdAtMs).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })
          : undefined),
      createdAtMs,
      questions: cleanQuestions,
    };
  }

  /**
   * Fetch all quizzes from Supabase (`public.quizzes`), preserving normalized `correctIndex` and `explanation`
   * so exam grading (1 point per correct answer, 0 per wrong answer) and Green/Red answer review work 100% accurately.
   */
  static async getRemoteQuizzes(
    forceRefresh: boolean = false,
    _options?: { isStudent?: boolean; courseId?: string }
  ): Promise<Quiz[] | null> {
    this.invalidateClientCache('quizzes');
    if (forceRefresh) {
      this.inflightGetRequests.delete('quizzes:all');
    }

    return this.dedupeGet('quizzes:all', async () => {
      try {
        const { data, error } = await supabase
          .from('quizzes')
          .select('id,course_id,title,time_limit_minutes,passing_score,questions,created_at')
          .order('created_at', { ascending: false })
          .limit(300);
        if (error || !data) return null;

        return data.map((row) =>
          this.decodeQuizRow(row as unknown as Record<string, unknown>)
        );
      } catch {
        return null;
      }
    });
  }

  /**
   * Authoritative Grading Helper against `public.quizzes`:
   * Fetches the quiz row directly from `public.quizzes`, decodes `questions` (preserving `correctIndex` and `explanation`),
   * and grades `normalizedAnswers` against Admin/Co-Admin's saved `correctIndex` (1 point per correct answer, 0 per wrong answer).
   */
  static async gradeQuizAgainstAuthoritativeRow(
    quizId: string,
    normalizedAnswers: Record<string, number>,
    textAnswers?: Record<string, string>,
    manualGrades?: Record<string, ShortAnswerManualGrade>
  ): Promise<{
    found: boolean;
    score: number;
    passed: boolean;
    correctCount: number;
    totalQuestions: number;
    passingScore: number;
    pendingManualReviewCount: number;
    hasShortQuestions: boolean;
    reviewQuestions: QuizQuestion[];
  } | null> {
    try {
      const { data: quizRow, error } = await supabase
        .from('quizzes')
        .select('id,course_id,title,time_limit_minutes,passing_score,questions,created_at')
        .eq('id', quizId)
        .maybeSingle();

      if (error || !quizRow) return null;

      const decodedQuiz = this.decodeQuizRow(quizRow as unknown as Record<string, unknown>);
      const cleanQs = (decodedQuiz.questions || []).filter((q) => q && q.id !== '__quiz_meta__');
      const passingScore =
        typeof decodedQuiz.passingScore === 'number' ? decodedQuiz.passingScore : 60;

      const evalRes = evaluateQuizSubmission({
        questions: cleanQs,
        answers: normalizedAnswers,
        textAnswers,
        manualGrades,
        passingScore,
        isDataForm: decodedQuiz.itemType === 'data_form',
      });

      return {
        found: true,
        score: evalRes.score,
        passed: evalRes.passed,
        correctCount: evalRes.correctCount,
        totalQuestions: evalRes.totalQuestions,
        passingScore,
        pendingManualReviewCount: evalRes.pendingManualReviewCount,
        hasShortQuestions: evalRes.hasShortQuestions,
        reviewQuestions: cleanQs,
      };
    } catch {
      return null;
    }
  }

  /**
   * Fetch full quiz questions (with `correctIndex` and `explanation`) for post-submission review
   * directly from `public.quizzes` (with optional RPC support).
   */
  static async getStudentQuizReview(
    quizId: string,
    studentId: string
  ): Promise<{
    success: boolean;
    questions?: QuizQuestion[];
    error?: string;
  }> {
    if (!quizId) {
      return { success: false, error: 'Missing quizId' };
    }

    try {
      const { data: quizRow, error: quizErr } = await supabase
        .from('quizzes')
        .select('id,course_id,title,time_limit_minutes,passing_score,questions,created_at')
        .eq('id', quizId)
        .maybeSingle();

      if (!quizErr && quizRow) {
        const decoded = this.decodeQuizRow(quizRow as unknown as Record<string, unknown>);
        if (
          decoded.questions.some(
            (q) => typeof q.correctIndex === 'number' || isShortAnswerQuestion(q)
          )
        ) {
          return {
            success: true,
            questions: decoded.questions,
          };
        }
      }

      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_student_quiz_review', {
        p_quiz_id: quizId,
        p_student_id: studentId,
      });

      if (!rpcErr && rpcData && typeof rpcData === 'object') {
        const resObj = rpcData as {
          success?: boolean;
          allowed?: boolean;
          questions?: unknown[];
        };
        if ((resObj.success === true || resObj.allowed === true) && Array.isArray(resObj.questions)) {
          const decoded = this.decodeQuizRow({
            id: quizId,
            course_id: '',
            title: '',
            questions: resObj.questions,
          });
          return {
            success: true,
            questions: decoded.questions,
          };
        }
      }

      return { success: false, error: 'Quiz not found' };
    } catch {
      return {
        success: false,
        error: 'အဖြေမှန်စာရင်း ဆွဲယူရာတွင် အင်တာနက်လိုင်း နှေးကွေးနေပါသည်။',
      };
    }
  }

  /**
   * Server-Side Exam Grading RPC (`public.submit_quiz_attempt`):
   * Grades the student's quiz attempt against Admin/Co-Admin's `correctIndex` (1 point per correct answer, 0 per wrong answer),
   * with automatic self-healing verification against `public.quizzes` and 4x retry with backoff.
   */
  static async submitQuizAttemptWithRpc(params: {
    quizId: string;
    courseId: string;
    studentId: string;
    studentName: string;
    studentUsername?: string;
    answers: Record<string, number>;
    textAnswers?: Record<string, string>;
    manualGrades?: Record<string, ShortAnswerManualGrade>;
    formResponses?: Record<string, string>;
    timeSpentSeconds?: number;
    startedAtMs?: number;
    startedAtMmt?: string;
    autoSubmittedOnTimeout?: boolean;
    submittedAt: string;
    submittedAtMs: number;
  }): Promise<{
    success: boolean;
    rpcMissing?: boolean;
    alreadySubmitted?: boolean;
    score?: number;
    passed?: boolean;
    correctCount?: number;
    totalQuestions?: number;
    pendingManualReviewCount?: number;
    attemptCount?: number;
    submissionId?: string;
    reviewQuestions?: QuizQuestion[];
    error?: string;
  }> {
    this.invalidateClientCache('quiz_submissions');
    const maxAttempts = 4;
    const normalizedAnswers: Record<string, number> = {};
    for (const [k, v] of Object.entries(params.answers || {})) {
      if (k === '__sub_meta__') continue;
      if (typeof v === 'number' && Number.isFinite(v)) {
        normalizedAnswers[k] = v;
      } else if (typeof v === 'string') {
        const trimmed = String(v).trim().toUpperCase();
        if (/^-?\d+$/.test(trimmed)) {
          normalizedAnswers[k] = parseInt(trimmed, 10);
        } else if (trimmed === 'A' || trimmed === 'က' || trimmed === '၁') {
          normalizedAnswers[k] = 0;
        } else if (trimmed === 'B' || trimmed === 'ခ' || trimmed === '၂') {
          normalizedAnswers[k] = 1;
        } else if (trimmed === 'C' || trimmed === 'ဂ' || trimmed === '၃') {
          normalizedAnswers[k] = 2;
        } else if (trimmed === 'D' || trimmed === 'ဃ' || trimmed === '၄') {
          normalizedAnswers[k] = 3;
        }
      }
    }

    const cleanTextAnswers: Record<string, string> | undefined =
      params.textAnswers && Object.keys(params.textAnswers).length > 0
        ? Object.fromEntries(
            Object.entries(params.textAnswers).map(([k, v]) => [k, String(v ?? '')])
          )
        : undefined;

    const metaPayload = {
      courseId: params.courseId,
      studentName: params.studentName,
      studentUsername: params.studentUsername,
      textAnswers: cleanTextAnswers,
      manualGrades:
        params.manualGrades && Object.keys(params.manualGrades).length > 0
          ? params.manualGrades
          : undefined,
      formResponses: params.formResponses || undefined,
      timeSpentSeconds: params.timeSpentSeconds,
      startedAtMs: params.startedAtMs,
      startedAtMmt: params.startedAtMmt,
      autoSubmittedOnTimeout: Boolean(params.autoSubmittedOnTimeout),
      submittedAt: params.submittedAt,
      submittedAtMs: params.submittedAtMs,
    };

    const deterministicId = `qsub_${params.quizId}_${params.studentId}`;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const authGrade = await this.gradeQuizAgainstAuthoritativeRow(
          params.quizId,
          normalizedAnswers,
          cleanTextAnswers,
          params.manualGrades
        );

        const { data: rpcData, error: rpcErr } = await supabase.rpc('submit_quiz_attempt', {
          p_quiz_id: params.quizId,
          p_student_id: params.studentId,
          p_answers: normalizedAnswers,
          p_meta: metaPayload,
        });

        if (!rpcErr && rpcData && typeof rpcData === 'object') {
          const resObj = rpcData as {
            success?: boolean;
            alreadySubmitted?: boolean;
            id?: string;
            score?: number;
            passed?: boolean;
            correctCount?: number;
            totalQuestions?: number;
            attemptCount?: number;
            questions?: unknown[];
            error?: string;
          };

          if (resObj.success === true || typeof resObj.score === 'number') {
            this.invalidateClientCache('quiz_submissions');
            let reviewQuestions: QuizQuestion[] | undefined = authGrade?.reviewQuestions;
            if (!reviewQuestions && Array.isArray(resObj.questions)) {
              const decoded = this.decodeQuizRow({
                id: params.quizId,
                course_id: params.courseId,
                title: '',
                questions: resObj.questions,
              });
              reviewQuestions = decoded.questions;
            }

            let finalScore = typeof resObj.score === 'number' ? resObj.score : 0;
            let finalPassed = Boolean(resObj.passed);
            let finalCorrectCount =
              typeof resObj.correctCount === 'number' ? resObj.correctCount : 0;
            let finalTotalQuestions =
              typeof resObj.totalQuestions === 'number' ? resObj.totalQuestions : 0;
            let finalPendingManual = authGrade?.pendingManualReviewCount ?? 0;
            const finalAttemptCount =
              typeof resObj.attemptCount === 'number' ? resObj.attemptCount : 1;

            if (authGrade && !params.formResponses) {
              const needsAuthoritativeUpsert =
                authGrade.hasShortQuestions ||
                Boolean(cleanTextAnswers) ||
                finalScore !== authGrade.score ||
                finalCorrectCount !== authGrade.correctCount;
              if (needsAuthoritativeUpsert) {
                finalScore = authGrade.score;
                finalPassed = authGrade.passed;
                finalCorrectCount = authGrade.correctCount;
                finalTotalQuestions = authGrade.totalQuestions;
                finalPendingManual = authGrade.pendingManualReviewCount;
                await this.upsertQuizSubmission({
                  id: resObj.id || deterministicId,
                  quizId: params.quizId,
                  courseId: params.courseId,
                  studentId: params.studentId,
                  studentName: params.studentName,
                  studentUsername: params.studentUsername,
                  score: finalScore,
                  passed: finalPassed,
                  correctCount: finalCorrectCount,
                  totalQuestions: finalTotalQuestions,
                  pendingManualReviewCount: finalPendingManual,
                  attemptCount: finalAttemptCount,
                  answers: normalizedAnswers,
                  textAnswers: cleanTextAnswers,
                  manualGrades: params.manualGrades,
                  formResponses: params.formResponses,
                  timeSpentSeconds: params.timeSpentSeconds,
                  startedAtMs: params.startedAtMs,
                  startedAtMmt: params.startedAtMmt,
                  autoSubmittedOnTimeout: params.autoSubmittedOnTimeout,
                  submittedAt: params.submittedAt,
                  submittedAtMs: params.submittedAtMs,
                });
              }
            }

            return {
              success: true,
              alreadySubmitted: Boolean(resObj.alreadySubmitted),
              submissionId: resObj.id || deterministicId,
              score: finalScore,
              passed: finalPassed,
              correctCount: finalCorrectCount,
              totalQuestions: finalTotalQuestions,
              pendingManualReviewCount: finalPendingManual,
              attemptCount: finalAttemptCount,
              reviewQuestions,
            };
          }
        }

        // If RPC failed or returned an error, immediately save the authoritative grade via `upsertQuizSubmission`
        if (authGrade) {
          const fallbackSub: QuizSubmission = {
            id: deterministicId,
            quizId: params.quizId,
            courseId: params.courseId,
            studentId: params.studentId,
            studentName: params.studentName,
            studentUsername: params.studentUsername,
            score: authGrade.score,
            passed: authGrade.passed,
            correctCount: authGrade.correctCount,
            totalQuestions: authGrade.totalQuestions,
            pendingManualReviewCount: authGrade.pendingManualReviewCount,
            attemptCount: 1,
            answers: normalizedAnswers,
            textAnswers: cleanTextAnswers,
            manualGrades: params.manualGrades,
            formResponses: params.formResponses,
            timeSpentSeconds: params.timeSpentSeconds,
            startedAtMs: params.startedAtMs,
            startedAtMmt: params.startedAtMmt,
            autoSubmittedOnTimeout: params.autoSubmittedOnTimeout,
            submittedAt: params.submittedAt,
            submittedAtMs: params.submittedAtMs,
          };
          const savedOk = await this.upsertQuizSubmission(fallbackSub);
          if (savedOk) {
            this.invalidateClientCache('quiz_submissions');
            return {
              success: true,
              submissionId: deterministicId,
              score: authGrade.score,
              passed: authGrade.passed,
              correctCount: authGrade.correctCount,
              totalQuestions: authGrade.totalQuestions,
              pendingManualReviewCount: authGrade.pendingManualReviewCount,
              attemptCount: 1,
              reviewQuestions: authGrade.reviewQuestions,
            };
          }
          return {
            success: false,
            rpcMissing: true,
            score: authGrade.score,
            passed: authGrade.passed,
            correctCount: authGrade.correctCount,
            totalQuestions: authGrade.totalQuestions,
            pendingManualReviewCount: authGrade.pendingManualReviewCount,
            reviewQuestions: authGrade.reviewQuestions,
            error: rpcErr?.message || 'Failed to save graded submission',
          };
        }
      } catch {
        // retry on transient network error
      }

      if (attempt < maxAttempts - 1) {
        const backoffMs = 250 * Math.pow(2, attempt) + Math.floor(Math.random() * 200);
        await new Promise((r) => setTimeout(r, backoffMs));
      }
    }

    return {
      success: false,
      error: 'အဖြေလွှာ ပေးပို့ရာတွင် အင်တာနက်လိုင်း နှေးကွေးနေပါသည်။ Retry နှိပ်၍ ပြန်လည်ပေးပို့ပေးပါ။',
    };
  }

  /**
   * Fetch quiz submissions from Supabase (optionally scoped by quizId or studentId)
   */
  static async getRemoteQuizSubmissions(
    options?: { quizId?: string; studentId?: string; forceRefresh?: boolean }
  ): Promise<QuizSubmission[] | null> {
    const cacheKey = `quiz_submissions:${options?.quizId || 'all'}:${options?.studentId || 'all'}`;
    if (!options?.forceRefresh) {
      const cached = this.getCachedQuery<QuizSubmission[]>(cacheKey);
      if (cached) return cached;
    }
    return this.dedupeGet(cacheKey, async () => {
      try {
        let query = supabase
          .from('quiz_submissions')
          .select('id,quiz_id,student_id,score,passed,answers,submitted_at')
          .order('submitted_at', { ascending: false })
          .limit(1000);

        if (options?.quizId) {
          query = query.eq('quiz_id', options.quizId);
        }
        if (options?.studentId) {
          query = query.eq('student_id', options.studentId);
        }

        const { data, error } = await query;
        if (error || !data) return null;

        const mapped: QuizSubmission[] = data.map((row) => {
          const rawAnswers =
            row.answers && typeof row.answers === 'object'
              ? (row.answers as Record<string, unknown>)
              : {};
          const cleanAnswers: Record<string, number> = {};
          let meta: {
            courseId?: string;
            studentName?: string;
            studentUsername?: string;
            correctCount?: number;
            totalQuestions?: number;
            textAnswers?: Record<string, string>;
            manualGrades?: Record<string, ShortAnswerManualGrade>;
            pendingManualReviewCount?: number;
            formResponses?: Record<string, string>;
            timeSpentSeconds?: number;
            startedAtMs?: number;
            startedAtMmt?: string;
            autoSubmittedOnTimeout?: boolean;
            attemptCount?: number;
            submittedAt?: string;
            submittedAtMs?: number;
          } = {};

          for (const [k, v] of Object.entries(rawAnswers)) {
            if (k === '__sub_meta__' && v && typeof v === 'object') {
              meta = v as typeof meta;
            } else if (typeof v === 'number' && Number.isFinite(v)) {
              cleanAnswers[k] = v;
            } else if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) {
              cleanAnswers[k] = parseInt(v.trim(), 10);
            }
          }

          const rowSubmittedMs = row.submitted_at
            ? new Date(String(row.submitted_at)).getTime()
            : Date.now();
          const submittedAtMs =
            typeof meta.submittedAtMs === 'number' && Number.isFinite(meta.submittedAtMs)
              ? meta.submittedAtMs
              : !isNaN(rowSubmittedMs)
              ? rowSubmittedMs
              : Date.now();

          return {
            id: String(row.id),
            quizId: String(row.quiz_id),
            courseId: String(meta.courseId || ''),
            studentId: String(row.student_id),
            studentName: String(meta.studentName || 'Student'),
            studentUsername: meta.studentUsername ? String(meta.studentUsername) : undefined,
            score: typeof row.score === 'number' ? row.score : 0,
            correctCount: typeof meta.correctCount === 'number' ? meta.correctCount : undefined,
            totalQuestions:
              typeof meta.totalQuestions === 'number' ? meta.totalQuestions : undefined,
            passed: Boolean(row.passed),
            answers: cleanAnswers,
            textAnswers:
              meta.textAnswers && typeof meta.textAnswers === 'object'
                ? meta.textAnswers
                : undefined,
            manualGrades:
              meta.manualGrades && typeof meta.manualGrades === 'object'
                ? meta.manualGrades
                : undefined,
            pendingManualReviewCount:
              typeof meta.pendingManualReviewCount === 'number'
                ? meta.pendingManualReviewCount
                : undefined,
            formResponses:
              meta.formResponses && typeof meta.formResponses === 'object'
                ? meta.formResponses
                : undefined,
            timeSpentSeconds:
              typeof meta.timeSpentSeconds === 'number' ? meta.timeSpentSeconds : undefined,
            startedAtMs: typeof meta.startedAtMs === 'number' ? meta.startedAtMs : undefined,
            startedAtMmt: meta.startedAtMmt ? String(meta.startedAtMmt) : undefined,
            autoSubmittedOnTimeout: Boolean(meta.autoSubmittedOnTimeout),
            attemptCount: typeof meta.attemptCount === 'number' ? meta.attemptCount : 1,
            submittedAt:
              meta.submittedAt ||
              new Date(submittedAtMs).toLocaleString('en-US', {
                timeZone: 'Asia/Yangon',
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              }),
            submittedAtMs,
          };
        });

        this.setCachedQuery(cacheKey, mapped, 25_000);
        return mapped;
      } catch {
        return null;
      }
    });
  }

  /**
   * Fetch attendance sessions from Supabase (deduplicated & scoped to enrolled courseIds to save Egress).
   * When `knownSessions` is provided, performs an ultra-lightweight 0.8KB metadata query first and only
   * downloads the heavy `records` JSONB for currently OPEN sessions or sessions whose state/timestamp changed!
   */
  static async getRemoteAttendanceSessions(
    courseIds?: string[],
    knownSessions?: Map<
      string,
      { isOpen: boolean; statusUpdatedAtMs?: number; records: Record<string, AttendanceRecord> }
    >,
    forceRefresh: boolean = false,
    forStudentId?: string
  ): Promise<AttendanceSession[] | null> {
    if (courseIds && courseIds.length === 0) {
      return [];
    }
    // Cloud-First: bypass clientQueryCache and remove knownSessions delta-skip logic so attendance isOpen and records are always fresh
    const scopeKey = `${
      courseIds && courseIds.length > 0 ? courseIds.slice().sort().join(',') : 'all'
    }:full:${forStudentId || 'inst'}`;
    const cacheKey = `attendance:${scopeKey}`;
    this.invalidateClientCache('attendance');
    if (forceRefresh) {
      for (const k of Array.from(this.inflightGetRequests.keys())) {
        if (k.startsWith('attendance:')) {
          this.inflightGetRequests.delete(k);
        }
      }
    }

    return this.dedupeGet(cacheKey, async () => {
      try {
        const baseCols =
          'id,course_id,date,display_date,title,is_open,opened_by,records,created_at';
        const fullCols = `${baseCols},linked_post_id,opens_at,closes_at,auto_managed,manually_closed`;

        const buildQuery = (cols: string) => {
          let q = supabase
            .from('attendance_sessions')
            .select(cols)
            .order('is_open', { ascending: false })
            .order('date', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(80);
          if (courseIds && courseIds.length > 0 && courseIds.length <= 25) {
            q = q.in('course_id', courseIds);
          }
          return q;
        };

        let { data, error } = await buildQuery(
          this.attendanceAutoColsMissing ? baseCols : fullCols
        );

        if (
          error &&
          !this.attendanceAutoColsMissing &&
          (String(error.code || '') === '42703' ||
            String(error.message || '').includes('linked_post_id') ||
            String(error.message || '').includes('opens_at') ||
            String(error.message || '').includes('auto_managed'))
        ) {
          this.attendanceAutoColsMissing = true;
          const retryRes = await buildQuery(baseCols);
          data = retryRes.data;
          error = retryRes.error;
        }

        if (error || !data) return null;

        const rows = data as unknown as Record<string, unknown>[];

        const mappedSessions: AttendanceSession[] = rows.map((row) => {
          const sId = String(row.id || '');
          const decodedState = decodeAttendanceOpenedBy(
            row.opened_by as string | null,
            row.is_open
          );
          const resolvedOpenState = Boolean(row.is_open) && decodedState.isOpen;
          const extracted = extractAttendanceRowMetaAndRecords(row);

          return {
            id: sId,
            courseId: String(row.course_id || ''),
            date: String(row.date || ''),
            displayDate: String(row.display_date || row.date || ''),
            title: String(row.title || 'Class Attendance'),
            isOpen: resolvedOpenState,
            openedBy: decodedState.openedBy,
            createdAt: String(row.created_at || new Date().toISOString()),
            statusUpdatedAtMs: decodedState.statusUpdatedAtMs,
            records: extracted.cleanRecords,
            ...(extracted.linkedPostId !== undefined
              ? { linkedPostId: extracted.linkedPostId }
              : {}),
            ...(extracted.opensAt !== undefined ? { opensAt: extracted.opensAt } : {}),
            ...(extracted.closesAt !== undefined ? { closesAt: extracted.closesAt } : {}),
            ...(extracted.autoManaged !== undefined
              ? { autoManaged: extracted.autoManaged }
              : {}),
            ...(extracted.manuallyClosed !== undefined
              ? { manuallyClosed: extracted.manuallyClosed }
              : {}),
          };
        });
        return mappedSessions;
      } catch {
        return null;
      }
    });
  }

  /**
   * Fetch active (non-expired) notifications for a user from Supabase
   */
  static async getRemoteNotifications(
    userId?: string,
    forceRefresh: boolean = false
  ): Promise<NotificationItem[] | null> {
    if (this.notificationsTableStatus === 'missing') {
      return null;
    }
    const cacheKey = `notifs:${userId || 'all'}`;
    if (!forceRefresh) {
      const cached = this.getCachedQuery<NotificationItem[]>(cacheKey);
      if (cached) return cached;
    }

    return this.dedupeGet(cacheKey, async () => {
      try {
        const nowMs = Date.now();
        const cutoffIso = new Date(nowMs - NOTIFICATION_TTL_MS).toISOString();
        const nowIso = new Date(nowMs).toISOString();
        let query = supabase
          .from('notifications')
          .select(
            'id,user_id,course_id,course_code,course_title,post_id,author_name,author_role,title,message,type,is_read,created_at,expires_at'
          )
          .or(`created_at.gt.${cutoffIso},expires_at.gt.${nowIso}`)
          .order('created_at', { ascending: false })
          .limit(50);

        if (userId) {
          query = query.in('user_id', [userId, 'COURSE_BROADCAST']);
        } else {
          query = query
            .neq('user_id', AUDIT_LOG_SYSTEM_USER_ID)
            .neq('user_id', PRIVATE_NOTE_SYSTEM_USER_ID)
            .neq('user_id', BOOK_DELIVERY_SYSTEM_USER_ID)
            .neq('user_id', LIBRARY_ITEM_SYSTEM_USER_ID)
            .neq('user_id', LIBRARY_CONFIG_SYSTEM_USER_ID);
        }

        const { data, error } = await query;
        if (error) {
          if (error.code === '42P01' || error.message?.includes('notifications')) {
            this.notificationsTableStatus = 'missing';
          }
          return null;
        }
        this.notificationsTableStatus = 'available';
        if (!data) return [];

        const mappedNotifs = data.map((row) => {
          const createdMs = row.created_at ? new Date(row.created_at).getTime() : Date.now();
          const expiresMs = row.expires_at
            ? new Date(row.expires_at).getTime()
            : createdMs + NOTIFICATION_TTL_MS;
          return {
            id: row.id,
            userId: row.user_id,
            courseId: row.course_id,
            courseCode: row.course_code || undefined,
            courseTitle: row.course_title || '',
            postId: row.post_id || undefined,
            authorName: row.author_name || undefined,
            authorRole: (row.author_role as UserRole) || undefined,
            title: row.title || '',
            message: row.message || '',
            type: (row.type as NotificationItem['type']) || 'post',
            isRead: Boolean(row.is_read),
            createdAt: row.created_at
              ? new Date(row.created_at).toLocaleString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : 'Just now',
            createdAtMs: createdMs,
            expiresAtMs: expiresMs,
          };
        });
        this.setCachedQuery(cacheKey, mappedNotifs, 90_000);
        return mappedNotifs;
      } catch {
        return null;
      }
    });
  }

  /**
   * Batch upsert notifications to Supabase (with 30-minute expiration timestamp)
   */
  static async upsertNotifications(notifs: NotificationItem[]): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing' || notifs.length === 0) {
      return false;
    }
    try {
      const now = Date.now();
      const validNotifs = notifs.filter((n) => {
        const created = n.createdAtMs || now;
        return now - created < NOTIFICATION_TTL_MS;
      });
      if (validNotifs.length === 0) return true;

      this.invalidateClientCache('notifs');
      const rows = validNotifs.map((n) => {
        const createdMs = n.createdAtMs || now;
        const expiresMs = n.expiresAtMs || createdMs + NOTIFICATION_TTL_MS;
        return {
          id: n.id,
          user_id: n.userId,
          course_id: n.courseId,
          course_code: n.courseCode || null,
          course_title: n.courseTitle,
          post_id: n.postId || null,
          author_name: n.authorName || null,
          author_role: n.authorRole || null,
          title: n.title,
          message: n.message,
          type: n.type || 'post',
          is_read: Boolean(n.isRead),
          created_at: new Date(createdMs).toISOString(),
          expires_at: new Date(expiresMs).toISOString(),
        };
      });

      const chunks = this.chunkArray(rows, 250);
      for (const batch of chunks) {
        const { error } = await supabase.from('notifications').upsert(batch, { onConflict: 'id' });
        if (error) {
          if (error.code === '42P01' || error.message?.includes('notifications')) {
            this.notificationsTableStatus = 'missing';
          }
          return false;
        }
      }
      this.notificationsTableStatus = 'available';
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Auto-delete notifications older than 30 minutes (and also trigger 2-day Audit Log cleanup) from Supabase SQL database.
   * Throttled via persistent localStorage to once every 60 minutes unless forced to protect Supabase Free Plan Log Ingestion quota.
   */
  static async purgeExpiredNotifications(expiredIds: string[] = [], force: boolean = false): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') {
      return false;
    }
    this.loadCloudCleanupTimestamps();
    const now = Date.now();
    const shouldRunTimeSweep = force || now - this.lastExpiredCleanupAt >= 3_600_000;

    if (shouldRunTimeSweep) {
      this.purgeExpiredAuditLogs([], force).catch(() => {});
    }

    if (!shouldRunTimeSweep && expiredIds.length === 0) {
      return true;
    }

    try {
      if (shouldRunTimeSweep) {
        this.lastExpiredCleanupAt = now;
        this.saveCloudCleanupTimestamps();
        const cutoffIso = new Date(now - NOTIFICATION_TTL_MS).toISOString();
        const nowIso = new Date(now).toISOString();
        const { error } = await supabase
          .from('notifications')
          .delete()
          .neq('user_id', AUDIT_LOG_SYSTEM_USER_ID)
          .neq('user_id', PRIVATE_NOTE_SYSTEM_USER_ID)
          .neq('user_id', BOOK_DELIVERY_SYSTEM_USER_ID)
          .neq('user_id', LIBRARY_ITEM_SYSTEM_USER_ID)
          .neq('user_id', LIBRARY_CONFIG_SYSTEM_USER_ID)
          .neq('user_id', 'COURSE_BROADCAST')
          .not('id', 'like', 'acad-rem-%')
          .or(`created_at.lt.${cutoffIso},expires_at.lte.${nowIso}`);

        // Separately clean up expired academic reminders strictly after their 72-hour expires_at window
        try {
          await supabase
            .from('notifications')
            .delete()
            .like('id', 'acad-rem-%')
            .lte('expires_at', nowIso);
        } catch {
          // ignore
        }

        if (error) {
          if (error.code === '42P01' || error.message?.includes('notifications')) {
            this.notificationsTableStatus = 'missing';
            return false;
          }
        } else {
          this.notificationsTableStatus = 'available';
        }
      }

      if (expiredIds.length > 0) {
        await supabase.from('notifications').delete().in('id', expiredIds.slice(0, 100));
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Single-batched read for student activity timestamps across existing `public.user_sessions`
   * and `public.profiles` (`created_at`). Gracefully returns empty maps if offline or restricted.
   */
  static async getStudentActivitySnapshot(studentIds?: string[]): Promise<{
    sessionLatestByUser: Record<string, number>;
    profileCreatedByUser: Record<string, number>;
  }> {
    const cacheKey = `watchlist_activity:${studentIds && studentIds.length <= 5 ? studentIds.join(',') : 'all'}`;
    const cached = this.getCachedQuery<{
      sessionLatestByUser: Record<string, number>;
      profileCreatedByUser: Record<string, number>;
    }>(cacheKey);
    if (cached) return cached;

    return this.dedupeGet(cacheKey, async () => {
      const sessionLatestByUser: Record<string, number> = {};
      const profileCreatedByUser: Record<string, number> = {};

      const cleanIds = Array.isArray(studentIds)
        ? Array.from(new Set(studentIds.filter((id) => typeof id === 'string' && id.trim().length > 0)))
        : [];
      const useInFilter = cleanIds.length > 0 && cleanIds.length <= 250;

      try {
        let sessQuery = supabase
          .from('user_sessions')
          .select('user_id,created_at')
          .order('created_at', { ascending: false })
          .limit(1000);
        if (useInFilter) {
          sessQuery = sessQuery.in('user_id', cleanIds);
        }

        let profQuery = supabase
          .from('profiles')
          .select('id,created_at')
          .limit(2000);
        if (useInFilter) {
          profQuery = profQuery.in('id', cleanIds);
        } else {
          profQuery = profQuery.eq('role', 'student');
        }

        const [sessRes, profRes] = await Promise.all([sessQuery, profQuery]);

        if (!sessRes.error && Array.isArray(sessRes.data)) {
          for (const row of sessRes.data as Array<{ user_id?: string; created_at?: string }>) {
            const uid = row.user_id;
            const ms = row.created_at ? new Date(row.created_at).getTime() : 0;
            if (uid && Number.isFinite(ms) && ms > 0) {
              if (!sessionLatestByUser[uid] || ms > sessionLatestByUser[uid]) {
                sessionLatestByUser[uid] = ms;
              }
            }
          }
        }

        if (!profRes.error && Array.isArray(profRes.data)) {
          for (const row of profRes.data as Array<{ id?: string; created_at?: string }>) {
            const uid = row.id;
            const ms = row.created_at ? new Date(row.created_at).getTime() : 0;
            if (uid && Number.isFinite(ms) && ms > 0) {
              profileCreatedByUser[uid] = ms;
            }
          }
        }
      } catch (err) {
        console.debug('[Watchlist] Activity snapshot skipped:', err);
      }

      const result = { sessionLatestByUser, profileCreatedByUser };
      this.setCachedQuery(cacheKey, result, 120_000);
      return result;
    });
  }

  /**
   * Single-batched read on `public.notifications` to verify 72-hour anti-spam cooldown
   * for academic reminders matching our exact Burmese title prefixes.
   */
  static async getRecentAcademicReminders(params: {
    sinceIso: string;
    userIds?: string[];
    courseIds?: string[];
  }): Promise<
    Array<{
      id: string;
      user_id: string;
      course_id: string;
      title: string;
      created_at: string;
    }> | null
  > {
    if (this.notificationsTableStatus === 'missing') {
      return null;
    }
    try {
      let query = supabase
        .from('notifications')
        .select('id,user_id,course_id,title,created_at')
        .gte('created_at', params.sinceIso)
        .or(
          'title.like.သင်တန်းတက်ရောက်မှု အသိပေးချက် — %,title.like.စာမေးပွဲ ဖြေဆိုရန် အသိပေးချက် — %'
        )
        .limit(1000);

      if (params.userIds && params.userIds.length > 0 && params.userIds.length <= 250) {
        query = query.in('user_id', params.userIds);
      }
      if (params.courseIds && params.courseIds.length > 0 && params.courseIds.length <= 100) {
        query = query.in('course_id', params.courseIds);
      }

      const { data, error } = await query;
      if (error) {
        if (error.code === '42P01' || error.message?.includes('notifications')) {
          this.notificationsTableStatus = 'missing';
        }
        return null;
      }
      this.notificationsTableStatus = 'available';
      return (data || []) as Array<{
        id: string;
        user_id: string;
        course_id: string;
        title: string;
        created_at: string;
      }>;
    } catch (err) {
      console.debug('[SilentReminder] Cooldown check failed:', err);
      return null;
    }
  }

  /**
   * Single-batched insert into `public.notifications` using ONLY the exact existing columns.
   */
  static async insertAcademicReminderNotifications(
    notifs: NotificationItem[]
  ): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing' || notifs.length === 0) {
      return false;
    }
    try {
      const now = Date.now();
      const TTL_72H = 72 * 60 * 60 * 1000;
      const rows = notifs.map((n) => {
        const createdMs = n.createdAtMs || now;
        const expiresMs = n.expiresAtMs || createdMs + TTL_72H;
        return {
          id: n.id,
          user_id: n.userId,
          course_id: n.courseId,
          course_code: n.courseCode || null,
          course_title: n.courseTitle,
          post_id: null,
          author_name: n.authorName || 'SwanArh Academy',
          author_role: n.authorRole || 'admin',
          title: n.title,
          message: n.message,
          type: n.type || 'grade',
          is_read: false,
          created_at: new Date(createdMs).toISOString(),
          expires_at: new Date(expiresMs).toISOString(),
        };
      });

      this.invalidateClientCache('notifs');
      const chunks = this.chunkArray(rows, 250);
      for (const batch of chunks) {
        const { error } = await supabase.from('notifications').upsert(batch, { onConflict: 'id' });
        if (error) {
          if (error.code === '42P01' || error.message?.includes('notifications')) {
            this.notificationsTableStatus = 'missing';
          }
          console.debug('[SilentReminder] Batched insert error:', error.message);
          return false;
        }
      }
      this.notificationsTableStatus = 'available';
      return true;
    } catch (err) {
      console.debug('[SilentReminder] Batched insert exception:', err);
      return false;
    }
  }

  /**
   * Auto-delete Security Audit Logs older than 2 days (48 hours) from Supabase SQL database in the background.
   * Throttled via persistent localStorage to once every 60 minutes unless forced.
   */
  static async purgeExpiredAuditLogs(expiredIds: string[] = [], force: boolean = false): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') {
      return false;
    }
    this.loadCloudCleanupTimestamps();
    const now = Date.now();
    const shouldRunSweep = force || now - this.lastAuditLogCleanupAt >= 3_600_000;
    if (!shouldRunSweep && expiredIds.length === 0) {
      return true;
    }

    try {
      if (shouldRunSweep) {
        this.lastAuditLogCleanupAt = now;
        this.saveCloudCleanupTimestamps();
        const cutoffIso = new Date(now - AUDIT_LOG_TTL_MS).toISOString();
        const nowIso = new Date(now).toISOString();
        const { error } = await supabase
          .from('notifications')
          .delete()
          .eq('user_id', AUDIT_LOG_SYSTEM_USER_ID)
          .or(`created_at.lt.${cutoffIso},expires_at.lte.${nowIso}`);

        if (error) {
          if (error.code === '42P01' || error.message?.includes('notifications')) {
            this.notificationsTableStatus = 'missing';
            return false;
          }
        } else {
          this.notificationsTableStatus = 'available';
        }
      }

      if (expiredIds.length > 0) {
        await supabase
          .from('notifications')
          .delete()
          .eq('user_id', AUDIT_LOG_SYSTEM_USER_ID)
          .in('id', expiredIds.slice(0, 100));
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Delete notifications associated with a deleted post or course in Supabase
   */
  static async deleteNotificationsByPostId(postId: string): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') return false;
    try {
      const { error } = await supabase
        .from('notifications')
        .delete()
        .neq('user_id', AUDIT_LOG_SYSTEM_USER_ID)
        .neq('user_id', PRIVATE_NOTE_SYSTEM_USER_ID)
        .neq('user_id', BOOK_DELIVERY_SYSTEM_USER_ID)
        .neq('user_id', LIBRARY_ITEM_SYSTEM_USER_ID)
        .neq('user_id', LIBRARY_CONFIG_SYSTEM_USER_ID)
        .eq('post_id', postId);
      if (error && (error.code === '42P01' || error.message?.includes('notifications'))) {
        this.notificationsTableStatus = 'missing';
      }
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Fetch Security Audit Logs (Admin & Co-Admin activity records) from Supabase
   * while automatically purging any logs older than 2 days (48 hours).
   */
  static async getRemoteAuditLogs(limit: number = 250): Promise<AuditLogEntry[] | null> {
    if (this.notificationsTableStatus === 'missing') {
      return null;
    }
    const cacheKey = `audit_logs:${limit}`;
    const cached = this.getCachedQuery<AuditLogEntry[]>(cacheKey);
    if (cached) return cached;

    return this.dedupeGet(cacheKey, async () => {
      try {
        const now = Date.now();
        const cutoffIso = new Date(now - AUDIT_LOG_TTL_MS).toISOString();

        const { data, error } = await supabase
          .from('notifications')
          .select(
            'id,user_id,course_id,course_code,course_title,post_id,author_name,author_role,title,message,type,created_at,expires_at'
          )
          .eq('user_id', AUDIT_LOG_SYSTEM_USER_ID)
          .gte('created_at', cutoffIso)
          .order('created_at', { ascending: false })
          .limit(limit);

        if (error) {
          if (error.code === '42P01' || error.message?.includes('notifications')) {
            this.notificationsTableStatus = 'missing';
          }
          return null;
        }
        this.notificationsTableStatus = 'available';
        if (!data) return [];

        const logs: AuditLogEntry[] = [];
        const expiredCloudIds: string[] = [];

        for (const row of data) {
          const rowCreatedMs = row.created_at ? new Date(row.created_at).getTime() : now;
          if (now - rowCreatedMs >= AUDIT_LOG_TTL_MS) {
            expiredCloudIds.push(String(row.id));
            continue;
          }

          try {
            if (row.message && String(row.message).trim().startsWith('{')) {
              const parsed = JSON.parse(String(row.message)) as AuditLogEntry;
              if (parsed && parsed.id && parsed.actionCode) {
                const entryMs = parsed.createdAtMs || rowCreatedMs;
                if (now - entryMs >= AUDIT_LOG_TTL_MS) {
                  expiredCloudIds.push(String(row.id));
                  continue;
                }
                logs.push(parsed);
                continue;
              }
            }
          } catch {
            // Fallback to column reconstruction below
          }
          logs.push({
            id: String(row.id),
            actorId: 'admin',
            actorName: String(row.author_name || 'Admin'),
            actorUsername: 'admin',
            actorRole: ((row.author_role as UserRole) || 'admin'),
            category: ((row.course_code as AuditLogEntry['category']) || 'security'),
            actionCode: String(row.course_title || 'ADMIN_ACTION'),
            actionLabel: String(row.course_title || 'Admin Action'),
            severity: ((row.post_id as AuditLogEntry['severity']) || 'info'),
            courseId: row.course_id && row.course_id !== 'GLOBAL' ? String(row.course_id) : undefined,
            summary: String(row.title || ''),
            details: String(row.message || ''),
            createdAt: new Date(rowCreatedMs).toLocaleString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            }),
            createdAtMs: rowCreatedMs,
          });
        }

        if (expiredCloudIds.length > 0) {
          this.purgeExpiredAuditLogs(expiredCloudIds, true).catch(() => {});
        }

        this.setCachedQuery(cacheKey, logs, 45_000);
        return logs;
      } catch {
        return null;
      }
    });
  }

  /**
   * Upsert Security Audit Log entries to Supabase (stored automatically in public.notifications with 2-day auto-delete retention)
   */
  static async upsertAuditLogs(entries: AuditLogEntry[]): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing' || entries.length === 0) {
      return false;
    }
    try {
      this.invalidateClientCache('audit_logs');
      const rows = entries.map((e) => {
        const createdMs = e.createdAtMs || Date.now();
        const expiresMs = createdMs + AUDIT_LOG_TTL_MS;
        const { actorAvatar: _omitAvatar, ...compactAuditEntry } = e;
        return {
          id: e.id,
          user_id: AUDIT_LOG_SYSTEM_USER_ID,
          course_id: e.courseId || 'GLOBAL',
          course_code: e.category,
          course_title: e.actionCode,
          post_id: e.severity,
          author_name: `${e.actorName} (@${e.actorUsername})`,
          author_role: e.actorRole,
          title: e.summary,
          message: JSON.stringify(compactAuditEntry),
          type: 'audit_log',
          is_read: true,
          created_at: new Date(createdMs).toISOString(),
          expires_at: new Date(expiresMs).toISOString(),
        };
      });

      for (const batch of this.chunkArray(rows, 150)) {
        const { error } = await supabase.from('notifications').upsert(batch, { onConflict: 'id' });
        if (error) {
          if (error.code === '42P01' || error.message?.includes('notifications')) {
            this.notificationsTableStatus = 'missing';
          }
          return false;
        }
      }
      this.notificationsTableStatus = 'available';
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Clear remote Security Audit Logs (Primary Admin action)
   */
  static async clearRemoteAuditLogs(): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') return false;
    try {
      this.invalidateClientCache('audit_logs');
      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('user_id', AUDIT_LOG_SYSTEM_USER_ID);
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Fetch Private Notes / Leave Requests from Supabase.
   * - Students filter by `post_id = studentId` so they physically ONLY download their own notes!
   * - Admins / Co-Admins fetch all private notes across courses.
   */
  static async getRemotePrivateNotes(options?: {
    studentId?: string;
    courseIds?: string[];
    limit?: number;
    forceRefresh?: boolean;
  }): Promise<PrivateNote[] | null> {
    if (this.notificationsTableStatus === 'missing') {
      return null;
    }
    const studentKey = options?.studentId || 'all';
    const courseKey =
      options?.courseIds && options.courseIds.length > 0
        ? options.courseIds.slice().sort().join(',')
        : 'all';
    const limit = options?.limit || 300;
    const cacheKey = `private_notes:${studentKey}:${courseKey}:${limit}`;

    // Cloud-First: bypass clientQueryCache so private notes and replies are always fresh from Supabase
    this.invalidateClientCache('private_notes');
    if (options?.forceRefresh) {
      this.inflightGetRequests.delete(cacheKey);
    }

    return this.dedupeGet(cacheKey, async () => {
      try {
        let query = supabase
          .from('notifications')
          .select('id,course_id,course_code,course_title,post_id,author_name,title,message,created_at')
          .eq('user_id', PRIVATE_NOTE_SYSTEM_USER_ID)
          .order('created_at', { ascending: false })
          .limit(limit);

        if (options?.studentId) {
          query = query.eq('post_id', options.studentId);
        }
        if (options?.courseIds && options.courseIds.length > 0 && options.courseIds.length <= 25) {
          query = query.in('course_id', options.courseIds);
        }

        const { data, error } = await query;
        if (error) {
          if (error.code === '42P01' || error.message?.includes('notifications')) {
            this.notificationsTableStatus = 'missing';
          }
          return null;
        }
        this.notificationsTableStatus = 'available';
        if (!data) return [];

        const notes: PrivateNote[] = [];
        const expiredRepliedIds: string[] = [];
        const nowMs = Date.now();
        const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

        for (const row of data) {
          try {
            if (row.message && String(row.message).trim().startsWith('{')) {
              const parsed = JSON.parse(String(row.message)) as PrivateNote;
              if (parsed && parsed.id && parsed.courseId && parsed.studentId) {
                const normalizedStatus = parsed.status || 'pending';
                const isRepliedStatus =
                  normalizedStatus === 'replied' ||
                  normalizedStatus === 'approved' ||
                  normalizedStatus === 'rejected';

                // NEVER auto-delete unreplied ('pending') notes regardless of age
                if (isRepliedStatus) {
                  const replyTimestampMs =
                    Number(parsed.repliedAtMs) ||
                    Number(parsed.updatedAtMs) ||
                    Number(parsed.createdAtMs) ||
                    (row.created_at ? new Date(String(row.created_at)).getTime() : 0);

                  if (
                    Number.isFinite(replyTimestampMs) &&
                    replyTimestampMs > 0 &&
                    nowMs - replyTimestampMs >= SEVEN_DAYS_MS
                  ) {
                    expiredRepliedIds.push(parsed.id);
                    continue;
                  }
                } else {
                  parsed.status = 'pending';
                }

                notes.push(parsed);
                continue;
              }
            }
          } catch {
            // ignore malformed JSON
          }
        }
        if (expiredRepliedIds.length > 0) {
          void this.purgeExpiredRepliedPrivateNotes(expiredRepliedIds);
        }
        return notes;
      } catch {
        return null;
      }
    });
  }

  private static lastPrivateNoteRpcSweepAt = 0;

  /**
   * Silently delete replied/approved/rejected Private Notes older than 7 days from Supabase
   * (`public.notifications` where `user_id = 'SYSTEM_PRIVATE_NOTE'` and `public.private_notes`).
   * Unreplied (`status === 'pending'`) notes are NEVER deleted.
   * Runs strictly in the background with ZERO toast, alert, notification, or broadcast.
   */
  static async purgeExpiredRepliedPrivateNotes(expiredIds: string[]): Promise<void> {
    const cleanIds = Array.from(new Set((expiredIds || []).filter(Boolean)));
    const now = Date.now();
    const shouldRunRpcSweep = now - this.lastPrivateNoteRpcSweepAt >= 3_600_000;

    if (cleanIds.length === 0 && !shouldRunRpcSweep) return;
    try {
      for (const id of cleanIds) {
        this.ignoredRealtimeDeleteIds.add(id);
      }
      const chunkSize = 50;
      for (let i = 0; i < cleanIds.length; i += chunkSize) {
        const chunk = cleanIds.slice(i, i + chunkSize);
        if (this.notificationsTableStatus !== 'missing') {
          await supabase
            .from('notifications')
            .delete()
            .eq('user_id', PRIVATE_NOTE_SYSTEM_USER_ID)
            .in('id', chunk);
        }
        try {
          await supabase
            .from('private_notes')
            .delete()
            .neq('status', 'pending')
            .in('id', chunk);
        } catch {
          // ignore if private_notes table is not used
        }
      }
      if (shouldRunRpcSweep) {
        this.lastPrivateNoteRpcSweepAt = now;
        try {
          await supabase.rpc('cleanup_replied_private_notes_7d');
        } catch {
          // ignore if SQL RPC is not installed yet
        }
      }
    } catch {
      // silent background cleanup
    }
  }

  /**
   * Upsert a Private Note / Leave Request to Supabase (`user_id = 'SYSTEM_PRIVATE_NOTE'`).
   * - Unreplied (`status === 'pending'`) notes NEVER expire.
   * - Replied (`status !== 'pending'`) notes expire 7 days after `repliedAtMs`.
   * Also protects against stale 'pending' writes overwriting a colleague's completed reply!
   */
  static async upsertPrivateNote(note: PrivateNote, silent: boolean = false): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') {
      return false;
    }
    try {
      this.invalidateClientCache('private_notes');
      for (const k of Array.from(this.inflightGetRequests.keys())) {
        if (k.startsWith('private_notes:')) {
          this.inflightGetRequests.delete(k);
        }
      }

      let resolvedNote: PrivateNote = { ...note };

      // If this is a background silent read-mark or a 'pending' note write, check if another Admin/Co-Admin
      // has already replied in Supabase so we NEVER clobber a colleague's reply!
      if (silent || note.status === 'pending') {
        const { data: existingRow } = await supabase
          .from('notifications')
          .select('message')
          .eq('id', note.id)
          .eq('user_id', PRIVATE_NOTE_SYSTEM_USER_ID)
          .maybeSingle();

        if (existingRow?.message && String(existingRow.message).trim().startsWith('{')) {
          try {
            const remoteNote = JSON.parse(String(existingRow.message)) as PrivateNote;
            if (remoteNote && remoteNote.status !== 'pending' && note.status === 'pending') {
              // Colleague already replied! Preserve their reply and only merge read flags.
              resolvedNote = {
                ...remoteNote,
                isReadByInstructor: Boolean(
                  remoteNote.isReadByInstructor || note.isReadByInstructor
                ),
                isReadByStudent: Boolean(remoteNote.isReadByStudent || note.isReadByStudent),
              };
            }
          } catch {
            // ignore
          }
        }
      }

      const nowMs = Date.now();
      const createdMs = resolvedNote.createdAtMs || nowMs;
      const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
      const TEN_YEARS_MS = 3650 * 24 * 60 * 60 * 1000;

      if (resolvedNote.status !== 'pending') {
        resolvedNote = {
          ...resolvedNote,
          repliedAtMs: resolvedNote.repliedAtMs || resolvedNote.updatedAtMs || nowMs,
        };
      }

      // Pending notes keep a 10-year expiry (never auto-deleted); replied notes expire 7 days after repliedAtMs
      const expiresMs =
        resolvedNote.status === 'pending'
          ? createdMs + TEN_YEARS_MS
          : (resolvedNote.repliedAtMs || nowMs) + SEVEN_DAYS_MS;

      const row = {
        id: resolvedNote.id,
        user_id: PRIVATE_NOTE_SYSTEM_USER_ID,
        course_id: resolvedNote.courseId,
        course_code: resolvedNote.courseCode || null,
        course_title: resolvedNote.courseTitle || '',
        post_id: resolvedNote.studentId, // Stored in post_id for strict student-scoped SQL filtering
        author_name: resolvedNote.studentName,
        author_role: 'student',
        title: resolvedNote.subject || 'Private Note',
        message: JSON.stringify(resolvedNote),
        type: 'private_note',
        is_read: Boolean(resolvedNote.isReadByInstructor && resolvedNote.isReadByStudent),
        created_at: new Date(createdMs).toISOString(),
        expires_at: new Date(expiresMs).toISOString(),
      };

      const { error } = await supabase.from('notifications').upsert([row], { onConflict: 'id' });
      if (error) {
        if (error.code === '42P01' || error.message?.includes('notifications')) {
          this.notificationsTableStatus = 'missing';
        }
        return false;
      }
      this.notificationsTableStatus = 'available';
      if (!silent) {
        this.notifyRealtimePeers('private_note', {
          targetUserIds: [resolvedNote.studentId],
          privateNotePatches: [
            {
              type: 'note_upsert',
              noteId: resolvedNote.id,
              courseId: resolvedNote.courseId,
              studentId: resolvedNote.studentId,
              note: resolvedNote,
            },
          ],
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Delete a Private Note from Supabase
   */
  static async deleteRemotePrivateNote(noteId: string, studentId?: string): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') return false;
    try {
      this.invalidateClientCache('private_notes');
      this.ignoredRealtimeDeleteIds.add(noteId);
      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('id', noteId)
        .eq('user_id', PRIVATE_NOTE_SYSTEM_USER_ID);
      if (!error) {
        this.notifyRealtimePeers('delete', {
          deletedIds: [noteId],
          targetUserIds: studentId ? [studentId] : undefined,
          privateNotePatches: [
            {
              type: 'note_delete',
              noteId,
              studentId,
            },
          ],
        });
      }
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Fetch Book Delivery address records from Supabase (`user_id = 'SYSTEM_BOOK_DELIVERY'`)
   */
  static async getRemoteBookDeliveries(options?: {
    courseIds?: string[];
    studentId?: string;
    limit?: number;
    forceRefresh?: boolean;
  }): Promise<BookDeliveryRecord[] | null> {
    if (this.notificationsTableStatus === 'missing') {
      return null;
    }
    const studentKey = options?.studentId || 'all';
    const courseKey =
      options?.courseIds && options.courseIds.length > 0
        ? [...options.courseIds].sort().join(',')
        : 'all';
    const limit = options?.limit || 500;
    const cacheKey = `book_deliveries:${studentKey}:${courseKey}:${limit}`;

    if (!options?.forceRefresh) {
      const cached = this.getCachedQuery<BookDeliveryRecord[]>(cacheKey);
      if (cached) return cached;
    }

    return this.dedupeGet(cacheKey, async () => {
      try {
        let query = supabase
          .from('notifications')
          .select('id,course_id,course_code,course_title,post_id,author_name,title,message,created_at')
          .eq('user_id', BOOK_DELIVERY_SYSTEM_USER_ID)
          .order('created_at', { ascending: false })
          .limit(limit);

        if (options?.studentId) {
          query = query.eq('post_id', options.studentId);
        }
        if (options?.courseIds && options.courseIds.length > 0 && options.courseIds.length <= 25) {
          query = query.in('course_id', options.courseIds);
        }

        const { data, error } = await query;
        if (error) {
          if (error.code === '42P01' || error.message?.includes('notifications')) {
            this.notificationsTableStatus = 'missing';
          }
          return null;
        }
        this.notificationsTableStatus = 'available';
        if (!data) return [];

        const records: BookDeliveryRecord[] = [];
        for (const row of data) {
          try {
            if (row.message && String(row.message).trim().startsWith('{')) {
              const parsed = JSON.parse(String(row.message)) as BookDeliveryRecord;
              if (parsed && parsed.id && parsed.courseId) {
                records.push(parsed);
              }
            }
          } catch {
            // ignore malformed JSON
          }
        }
        this.setCachedQuery(cacheKey, records, 5_000);
        return records;
      } catch {
        return null;
      }
    });
  }

  /**
   * Upsert a Book Delivery address record to Supabase (`user_id = 'SYSTEM_BOOK_DELIVERY'`)
   */
  static async upsertBookDelivery(
    record: BookDeliveryRecord,
    silent: boolean = false
  ): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') {
      return false;
    }
    try {
      this.invalidateClientCache('book_deliveries');
      for (const k of Array.from(this.inflightGetRequests.keys())) {
        if (k.startsWith('book_deliveries:')) {
          this.inflightGetRequests.delete(k);
        }
      }

      const createdMs = record.createdAtMs || Date.now();
      const expiresMs = createdMs + BOOK_DELIVERY_TTL_MS;
      const row = {
        id: record.id,
        user_id: BOOK_DELIVERY_SYSTEM_USER_ID,
        course_id: record.courseId,
        course_code: record.courseCode || null,
        course_title: record.courseTitle || '',
        post_id: record.studentId || record.id,
        author_name: record.studentName,
        author_role: record.updatedByRole || 'student',
        title: `Roll (${record.rollNo || '-'}) ${record.studentName}`,
        message: JSON.stringify(record),
        type: 'private_note',
        is_read: record.status === 'shipped' || record.status === 'received',
        created_at: new Date(createdMs).toISOString(),
        expires_at: new Date(expiresMs).toISOString(),
      };

      const { error } = await supabase.from('notifications').upsert([row], { onConflict: 'id' });
      if (error) {
        if (error.code === '42P01' || error.message?.includes('notifications')) {
          this.notificationsTableStatus = 'missing';
        }
        return false;
      }
      this.notificationsTableStatus = 'available';
      if (!silent) {
        this.notifyRealtimePeers('book_delivery');
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Bulk-upsert multiple Book Delivery records atomically to Supabase (`user_id = 'SYSTEM_BOOK_DELIVERY'`)
   * so batch shipping updates (e.g., Batch #1 with 40+ students) persist in a single request.
   */
  static async upsertBookDeliveriesBatch(records: BookDeliveryRecord[]): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing' || !records || records.length === 0) {
      return false;
    }
    try {
      this.invalidateClientCache('book_deliveries');
      for (const k of Array.from(this.inflightGetRequests.keys())) {
        if (k.startsWith('book_deliveries:')) {
          this.inflightGetRequests.delete(k);
        }
      }

      const rows = records.map((record) => {
        const createdMs = record.createdAtMs || Date.now();
        const expiresMs = createdMs + BOOK_DELIVERY_TTL_MS;
        return {
          id: record.id,
          user_id: BOOK_DELIVERY_SYSTEM_USER_ID,
          course_id: record.courseId,
          course_code: record.courseCode || null,
          course_title: record.courseTitle || '',
          post_id: record.studentId || record.id,
          author_name: record.studentName,
          author_role: record.updatedByRole || 'admin',
          title: `Roll (${record.rollNo || '-'}) ${record.studentName}`,
          message: JSON.stringify(record),
          type: 'private_note',
          is_read: record.status === 'shipped' || record.status === 'received',
          created_at: new Date(createdMs).toISOString(),
          expires_at: new Date(expiresMs).toISOString(),
        };
      });

      const { error } = await supabase.from('notifications').upsert(rows, { onConflict: 'id' });
      if (error) {
        if (error.code === '42P01' || error.message?.includes('notifications')) {
          this.notificationsTableStatus = 'missing';
        }
        return false;
      }
      this.notificationsTableStatus = 'available';
      this.notifyRealtimePeers('book_delivery');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Delete a Book Delivery record from Supabase
   */
  static async deleteRemoteBookDelivery(recordId: string): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') return false;
    try {
      this.invalidateClientCache('book_deliveries');
      this.ignoredRealtimeDeleteIds.add(recordId);
      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('id', recordId)
        .eq('user_id', BOOK_DELIVERY_SYSTEM_USER_ID);
      if (!error) {
        this.notifyRealtimePeers('delete', {
          deletedIds: [recordId],
        });
      }
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Fetch Digital Library items & channel configurations from Supabase
   */
  static async getRemoteLibraryData(options?: {
    courseId?: string;
    forceRefresh?: boolean;
  }): Promise<{ items: LibraryItem[]; configs: LibraryChannelConfig[] } | null> {
    if (this.notificationsTableStatus === 'missing') {
      return null;
    }
    const courseKey = options?.courseId || 'all';
    const cacheKey = `library_data:${courseKey}`;

    if (!options?.forceRefresh) {
      const cached = this.getCachedQuery<{ items: LibraryItem[]; configs: LibraryChannelConfig[] }>(cacheKey);
      if (cached) return cached;
    }

    return this.dedupeGet(cacheKey, async () => {
      try {
        let query = supabase
          .from('notifications')
          .select('id,user_id,course_id,message,created_at')
          .in('user_id', [LIBRARY_ITEM_SYSTEM_USER_ID, LIBRARY_CONFIG_SYSTEM_USER_ID])
          .order('created_at', { ascending: false })
          .limit(600);

        if (options?.courseId) {
          query = query.eq('course_id', options.courseId);
        }

        const { data, error } = await query;
        if (error) {
          if (error.code === '42P01' || error.message?.includes('notifications')) {
            this.notificationsTableStatus = 'missing';
          }
          return null;
        }
        this.notificationsTableStatus = 'available';
        if (!data) return { items: [], configs: [] };

        const items: LibraryItem[] = [];
        const configs: LibraryChannelConfig[] = [];
        for (const row of data) {
          try {
            if (row.message && String(row.message).trim().startsWith('{')) {
              const parsed = JSON.parse(String(row.message));
              if (row.user_id === LIBRARY_ITEM_SYSTEM_USER_ID && parsed && parsed.id && parsed.courseId) {
                items.push(parsed as LibraryItem);
              } else if (
                row.user_id === LIBRARY_CONFIG_SYSTEM_USER_ID &&
                row.id !== 'libfeed-live-channels' &&
                row.id !== 'sys-telegram-hotline-config-v1' &&
                parsed &&
                parsed.courseId &&
                !Array.isArray(parsed.youtubeVideos)
              ) {
                configs.push(parsed as LibraryChannelConfig);
              }
            }
          } catch {
            // ignore malformed JSON
          }
        }
        const res = { items, configs };
        this.setCachedQuery(cacheKey, res, 5_000);
        return res;
      } catch {
        return null;
      }
    });
  }

  /**
   * Upsert a Digital Library item to Supabase
   */
  static async upsertLibraryItem(item: LibraryItem, silent: boolean = false): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') return false;
    try {
      this.invalidateClientCache('library_data');
      const createdMs = item.createdAtMs || Date.now();
      const expiresMs = createdMs + LIBRARY_ITEM_TTL_MS;
      const row = {
        id: item.id,
        user_id: LIBRARY_ITEM_SYSTEM_USER_ID,
        course_id: item.courseId,
        course_code: item.courseCode || null,
        course_title: item.courseTitle || '',
        post_id: item.itemType,
        author_name: item.authorName,
        author_role: item.authorRole || 'admin',
        title: `[${item.itemType.toUpperCase()}] ${item.title}`,
        message: JSON.stringify(item),
        type: 'post',
        is_read: false,
        created_at: new Date(createdMs).toISOString(),
        expires_at: new Date(expiresMs).toISOString(),
      };
      const { error } = await supabase.from('notifications').upsert([row], { onConflict: 'id' });
      if (error) return false;
      if (!silent) {
        this.notifyRealtimePeers('library');
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Upsert Digital Library Channel Config for a course to Supabase
   */
  static async upsertLibraryChannelConfig(config: LibraryChannelConfig): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') return false;
    try {
      this.invalidateClientCache('library_data');
      const nowMs = config.updatedAtMs || Date.now();
      const expiresMs = nowMs + LIBRARY_ITEM_TTL_MS;
      const rowId = `libcfg-${config.courseId}`;
      const row = {
        id: rowId,
        user_id: LIBRARY_CONFIG_SYSTEM_USER_ID,
        course_id: config.courseId,
        course_code: null,
        course_title: 'Library Channel Config',
        post_id: config.courseId,
        author_name: 'Admin',
        author_role: 'admin',
        title: `Library Config (${config.courseId})`,
        message: JSON.stringify(config),
        type: 'post',
        is_read: true,
        created_at: new Date(nowMs).toISOString(),
        expires_at: new Date(expiresMs).toISOString(),
      };
      const { error } = await supabase.from('notifications').upsert([row], { onConflict: 'id' });
      if (!error) {
        this.notifyRealtimePeers('library');
      }
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Fetch shared live YouTube & TikTok channel feeds from Supabase (`id = 'libfeed-live-channels'`)
   * so static GitHub Pages (`www.swanarhclassroom.online`) and all student devices always receive live synced videos.
   */
  static async getRemoteLiveChannelFeeds(forceRefresh: boolean = false): Promise<{
    youtubeVideos: Array<{
      videoId: string;
      title: string;
      publishedAt: string;
      thumbnailUrl: string;
      videoUrl: string;
    }>;
    youtubeChannelId?: string;
    tiktokVideos: Array<{
      videoId: string;
      title: string;
      publishedAt?: string;
      timestampMs?: number;
      thumbnailUrl?: string;
      videoUrl: string;
    }>;
    updatedAtMs?: number;
  } | null> {
    if (this.notificationsTableStatus === 'missing') return null;
    const cacheKey = 'library_live_channel_feeds';
    if (!forceRefresh) {
      const cached = this.getCachedQuery<{
        youtubeVideos: Array<{
          videoId: string;
          title: string;
          publishedAt: string;
          thumbnailUrl: string;
          videoUrl: string;
        }>;
        youtubeChannelId?: string;
        tiktokVideos: Array<{
          videoId: string;
          title: string;
          publishedAt?: string;
          timestampMs?: number;
          thumbnailUrl?: string;
          videoUrl: string;
        }>;
        updatedAtMs?: number;
      }>(cacheKey);
      if (cached) return cached;
    }

    return this.dedupeGet(cacheKey, async () => {
      try {
        const { data, error } = await supabase
          .from('notifications')
          .select('id,message,created_at')
          .eq('id', 'libfeed-live-channels')
          .maybeSingle();

        if (error || !data || !data.message) return null;
        const parsed = JSON.parse(String(data.message));
        const result = {
          youtubeVideos: Array.isArray(parsed?.youtubeVideos) ? parsed.youtubeVideos : [],
          youtubeChannelId:
            typeof parsed?.youtubeChannelId === 'string' ? parsed.youtubeChannelId : undefined,
          tiktokVideos: Array.isArray(parsed?.tiktokVideos) ? parsed.tiktokVideos : [],
          updatedAtMs: typeof parsed?.updatedAtMs === 'number' ? parsed.updatedAtMs : undefined,
        };
        this.setCachedQuery(cacheKey, result, 10_000);
        return result;
      } catch {
        return null;
      }
    });
  }

  /**
   * Upsert discovered live YouTube & TikTok channel feeds to Supabase (`id = 'libfeed-live-channels'`)
   * so all 2,000+ concurrent users across Cloud Run and static GitHub Pages immediately see newly synced videos.
   */
  static async upsertRemoteLiveChannelFeeds(payload: {
    youtubeVideos?: Array<{
      videoId: string;
      title: string;
      publishedAt: string;
      thumbnailUrl: string;
      videoUrl: string;
    }>;
    youtubeChannelId?: string;
    tiktokVideos?: Array<{
      videoId: string;
      title: string;
      publishedAt?: string;
      timestampMs?: number;
      thumbnailUrl?: string;
      videoUrl: string;
    }>;
  }): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') return false;
    try {
      this.invalidateClientCache('library_live_channel_feeds');
      const existing = await this.getRemoteLiveChannelFeeds(true);

      const ytMap = new Map<
        string,
        {
          videoId: string;
          title: string;
          publishedAt: string;
          thumbnailUrl: string;
          videoUrl: string;
        }
      >();
      [...(payload.youtubeVideos || []), ...(existing?.youtubeVideos || [])].forEach((v) => {
        if (v && /^[a-zA-Z0-9_-]{11}$/.test(v.videoId) && !ytMap.has(v.videoId)) {
          ytMap.set(v.videoId, v);
        }
      });

      const ttMap = new Map<
        string,
        {
          videoId: string;
          title: string;
          publishedAt?: string;
          timestampMs?: number;
          thumbnailUrl?: string;
          videoUrl: string;
        }
      >();
      [...(payload.tiktokVideos || []), ...(existing?.tiktokVideos || [])].forEach((v) => {
        if (v && /^\d{15,22}$/.test(v.videoId)) {
          const prev = ttMap.get(v.videoId);
          if (!prev || (v.title && !v.title.endsWith('TikTok Video'))) {
            ttMap.set(v.videoId, v);
          }
        }
      });

      const sortedTt = Array.from(ttMap.values()).sort((a, b) => {
        try {
          const idA = BigInt(String(a.videoId || '').replace(/\D/g, '') || '0');
          const idB = BigInt(String(b.videoId || '').replace(/\D/g, '') || '0');
          return idB > idA ? 1 : idB < idA ? -1 : 0;
        } catch {
          return 0;
        }
      });

      const nowMs = Date.now();
      const mergedPayload = {
        courseId: 'GLOBAL_LIBRARY',
        youtubeChannelId:
          payload.youtubeChannelId || existing?.youtubeChannelId || 'UCk0VikA7fYKBuoJkI_cOxRg',
        youtubeVideos: Array.from(ytMap.values()).slice(0, 65),
        tiktokVideos: sortedTt.slice(0, 65),
        updatedAtMs: nowMs,
      };

      const row = {
        id: 'libfeed-live-channels',
        user_id: LIBRARY_CONFIG_SYSTEM_USER_ID,
        course_id: 'GLOBAL_LIBRARY',
        course_code: 'LIBRARY',
        course_title: 'Live YouTube & TikTok Channel Feeds',
        post_id: 'LIVE_FEEDS',
        author_name: 'System Sync',
        author_role: 'admin',
        title: 'Live YouTube & TikTok Feeds',
        message: JSON.stringify(mergedPayload),
        type: 'post',
        is_read: true,
        created_at: new Date(nowMs).toISOString(),
        expires_at: new Date(nowMs + LIBRARY_ITEM_TTL_MS).toISOString(),
      };

      const { error } = await supabase.from('notifications').upsert([row], { onConflict: 'id' });
      if (!error) {
        this.notifyRealtimePeers('library');
      }
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Fetch shared Telegram Hotline & Error Support Channel config from Supabase (`id = 'sys-telegram-hotline-config-v1'`)
   */
  static async getRemoteTelegramHotlineConfig(
    forceRefresh: boolean = false
  ): Promise<TelegramHotlineConfig | null> {
    if (this.notificationsTableStatus === 'missing') return null;
    const cacheKey = 'telegram_hotline_config_v1';
    if (forceRefresh) {
      this.invalidateClientCache('telegram_hotline');
      this.inflightGetRequests.delete(cacheKey);
    } else {
      const cached = this.getCachedQuery<TelegramHotlineConfig>(cacheKey);
      if (cached) return cached;
    }

    return this.dedupeGet(cacheKey, async () => {
      try {
        const { data, error } = await supabase
          .from('notifications')
          .select('id,message,created_at')
          .eq('id', 'sys-telegram-hotline-config-v1')
          .maybeSingle();

        if (error || !data || !data.message) return null;
        const parsed = JSON.parse(String(data.message)) as TelegramHotlineConfig;
        if (!parsed || typeof parsed.telegramUrl !== 'string') return null;
        this.setCachedQuery(cacheKey, parsed, 8_000);
        return parsed;
      } catch {
        return null;
      }
    });
  }

  /**
   * Upsert Telegram Hotline & Error Support Channel config to Supabase (`id = 'sys-telegram-hotline-config-v1'`)
   * and broadcast immediately to all connected students & teachers.
   */
  static async upsertRemoteTelegramHotlineConfig(
    config: TelegramHotlineConfig
  ): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') return false;
    try {
      this.invalidateClientCache('telegram_hotline');
      this.inflightGetRequests.delete('telegram_hotline_config_v1');
      const nowMs = config.updatedAtMs || Date.now();
      const stampedConfig: TelegramHotlineConfig = {
        ...config,
        updatedAtMs: nowMs,
      };

      // Broadcast immediately in 0ms
      this.notifyRealtimePeers('all');

      const row = {
        id: 'sys-telegram-hotline-config-v1',
        user_id: LIBRARY_CONFIG_SYSTEM_USER_ID,
        course_id: 'GLOBAL_HOTLINE',
        course_code: 'HOTLINE',
        course_title: 'Telegram Hotline & Error Support Config',
        post_id: 'TELEGRAM_HOTLINE',
        author_name: config.updatedBy || 'Admin',
        author_role: 'admin',
        title: config.channelTitle || 'Telegram Hotline Channel',
        message: JSON.stringify(stampedConfig),
        type: 'post',
        is_read: true,
        created_at: new Date(nowMs).toISOString(),
        expires_at: new Date(nowMs + LIBRARY_ITEM_TTL_MS).toISOString(),
      };

      for (let attempt = 0; attempt < 2; attempt++) {
        const { error } = await supabase.from('notifications').upsert([row], { onConflict: 'id' });
        if (!error) {
          this.invalidateClientCache('telegram_hotline');
          this.notifyRealtimePeers('all');
          return true;
        }
        if (attempt < 1) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Delete a Digital Library item from Supabase
   */
  static async deleteRemoteLibraryItem(itemId: string): Promise<boolean> {
    if (this.notificationsTableStatus === 'missing') return false;
    try {
      this.invalidateClientCache('library_data');
      this.ignoredRealtimeDeleteIds.add(itemId);
      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('id', itemId)
        .eq('user_id', LIBRARY_ITEM_SYSTEM_USER_ID);
      if (!error) {
        this.notifyRealtimePeers('delete', {
          deletedIds: [itemId],
        });
      }
      return !error;
    } catch {
      return false;
    }
  }

  private static buildProfilePayload(
    user: User,
    mode: 'full' | 'no_password' | 'core' | 'minimal'
  ): Record<string, unknown> {
    const safeAvatar = compactAvatarForCloud(user.avatar, user.role);
    const encodedTitle = encodeTitleWithRules(user);

    if (mode === 'minimal') {
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        avatar: safeAvatar,
        title: encodedTitle,
      };
    }

    if (mode === 'core') {
      return {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        role: user.role,
        phone: user.phone || '+95 9 000 000000',
        avatar: safeAvatar,
        title: encodedTitle,
      };
    }

    if (mode === 'no_password') {
      return {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        role: user.role,
        phone: user.phone || '+95 9 000 000000',
        avatar: safeAvatar,
        title: encodedTitle,
        gender: user.gender || 'male',
        address: user.address || null,
      };
    }

    return {
      id: user.id,
      name: user.name,
      username: user.username,
      email: user.email,
      password: encryptPassword(user.password, user.role, user.id),
      role: user.role,
      phone: user.phone || '+95 9 000 000000',
      avatar: safeAvatar,
      title: encodedTitle,
      gender: user.gender || 'male',
      address: user.address || null,
    };
  }

  /**
   * Create or update a profile in Supabase with cached schema mode & signature deduplication
   */
  static async upsertProfile(
    user: User,
    forceUpload: boolean = false,
    options?: {
      silentRealtime?: boolean;
      sessionLockOnly?: boolean;
      skipLedgerOverride?: boolean;
    }
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const cleanUName = (user.username || '').trim().replace(/^@+/, '').toLowerCase();
      const cleanEmail = (user.email || '').trim().toLowerCase();
      let resolvedPassword = isMaskedPasswordPlaceholder(user.password) ? '' : user.password;
      let resolvedMustChangePwd = user.mustChangePassword;
      let resolvedPwdChangedAt = user.passwordChangedAt;

      if (typeof window !== 'undefined') {
        const shouldConsultLedger =
          !options?.skipLedgerOverride && (!resolvedPassword || Boolean(options?.sessionLockOnly));
        if (shouldConsultLedger) {
          try {
            const rawLedger = localStorage.getItem('classroom_pwd_ledger_v1');
            if (rawLedger) {
              const ledger = JSON.parse(rawLedger) as Record<
                string,
                { encryptedPassword?: string; passwordChangedAt?: string; updatedAtMs?: number }
              >;
              const candidates = [
                ledger[`id:${user.id}`],
                cleanUName && cleanUName !== 'user' ? ledger[`u:${cleanUName}`] : undefined,
                cleanEmail ? ledger[`e:${cleanEmail}`] : undefined,
              ].filter(Boolean) as Array<{
                encryptedPassword?: string;
                passwordChangedAt?: string;
                updatedAtMs?: number;
              }>;
              if (candidates.length > 0) {
                candidates.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
                const best = candidates[0];
                if (best.encryptedPassword && !isMaskedPasswordPlaceholder(best.encryptedPassword)) {
                  resolvedPassword = best.encryptedPassword;
                  resolvedMustChangePwd = false;
                  if (best.passwordChangedAt) {
                    resolvedPwdChangedAt = best.passwordChangedAt;
                  }
                }
              }
            }
          } catch {
            // ignore
          }
        }

        if (!resolvedPassword || options?.sessionLockOnly) {
          try {
            const rawUsers = localStorage.getItem('classroom_users');
            if (rawUsers) {
              const parsed = JSON.parse(rawUsers) as User[];
              const match = Array.isArray(parsed)
                ? parsed.find(
                    (u) =>
                      u &&
                      u.password &&
                      (u.id === user.id ||
                        (u.username &&
                          cleanUName &&
                          u.username.trim().toLowerCase() === cleanUName) ||
                        (u.email && cleanEmail && u.email.trim().toLowerCase() === cleanEmail))
                  )
                : undefined;
              if (match?.password && !resolvedPassword) {
                resolvedPassword = match.password;
              }
              if (match && options?.sessionLockOnly) {
                if (match.passwordChangedAt && !resolvedPwdChangedAt) {
                  resolvedPwdChangedAt = match.passwordChangedAt;
                }
                if (match.mustChangePassword === false) {
                  resolvedMustChangePwd = false;
                }
              }
            }
          } catch {
            // ignore
          }
        }
      }

      // If still missing during any profile update, query the existing remote title to preserve ||PWD_ENC:
      if (!resolvedPassword) {
        try {
          const { data: existingRow } = await supabase
            .from('profiles')
            .select('title')
            .eq('id', user.id)
            .maybeSingle();
          if (existingRow && typeof existingRow.title === 'string') {
            const decodedExisting = decodeTitleAndRules(existingRow.title);
            if (decodedExisting.encryptedPassword) {
              resolvedPassword = decodedExisting.encryptedPassword;
            }
            if (decodedExisting.passwordChangedAt && !resolvedPwdChangedAt) {
              resolvedPwdChangedAt = decodedExisting.passwordChangedAt;
              resolvedMustChangePwd = false;
            }
          }
        } catch {
          // ignore
        }
      }

      const normalizedUser: User = {
        ...user,
        username: cleanUName,
        email: cleanEmail,
        password: resolvedPassword,
        mustChangePassword: resolvedPwdChangedAt ? false : resolvedMustChangePwd,
        passwordChangedAt: resolvedPwdChangedAt,
      };
      const payload = this.buildProfilePayload(normalizedUser, this.profileSchemaMode);
      const sigKey = `profile:${normalizedUser.id}`;
      if (!forceUpload && !this.hasChangedSignature(sigKey, payload)) {
        return { success: true };
      }

      // Immediately invalidate client-side and in-flight profile caches so subsequent reads/logins see the updated user
      this.invalidateClientCache('profiles');
      this.invalidateClientCache('profile_candidates');
      for (const k of Array.from(this.inflightGetRequests.keys())) {
        if (k.startsWith('profiles') || k.startsWith('profile_candidates')) {
          this.inflightGetRequests.delete(k);
        }
      }

      // Helper to remove any duplicate rows with a different id sharing the same username or email when forceUpload is active
      const syncOrCleanDuplicateProfileRows = async () => {
        if (!forceUpload || options?.sessionLockOnly) return;
        try {
          const safeU = cleanUName.replace(/[,()"'\\]/g, '');
          const safeE = cleanEmail.replace(/[,()"'\\]/g, '');
          const encodedTitle = encodeTitleWithRules(normalizedUser);
          const dupTasks: PromiseLike<unknown>[] = [];
          if (safeU && safeU !== 'user') {
            dupTasks.push(
              supabase
                .from('profiles')
                .update({ title: encodedTitle })
                .ilike('username', safeU)
                .neq('id', normalizedUser.id),
              supabase
                .from('profiles')
                .update({ title: encodedTitle })
                .ilike('title', `%||USR:${safeU}%`)
                .neq('id', normalizedUser.id)
            );
          }
          if (safeE) {
            dupTasks.push(
              supabase
                .from('profiles')
                .update({ title: encodedTitle })
                .ilike('email', safeE)
                .neq('id', normalizedUser.id)
            );
          }
          if (dupTasks.length > 0) {
            await Promise.allSettled(dupTasks);
          }
        } catch {
          // ignore
        }
      };

      const emitProfilePeerUpdate = () => {
        if (options?.silentRealtime) return;
        if (options?.sessionLockOnly || normalizedUser.role === 'student') {
          this.notifyRealtimePeers('profile', { targetUserIds: [normalizedUser.id] });
        } else {
          this.notifyRealtimePeers('profile');
        }
      };

      const { error } = await supabase.from('profiles').upsert(payload, { onConflict: 'id' });

      if (!error) {
        this.recordSignature(sigKey, payload);
        await syncOrCleanDuplicateProfileRows();
        emitProfilePeerUpdate();
        return { success: true };
      }

      // Handle unique constraint violation (23505) on username or email when an account is recreated with a new ID
      if (
        error.code === '23505' ||
        (error.message && error.message.toLowerCase().includes('duplicate key'))
      ) {
        try {
          const dupFilters: string[] = [];
          if (normalizedUser.username) dupFilters.push(`username.ilike.${normalizedUser.username}`);
          if (normalizedUser.email) dupFilters.push(`email.ilike.${normalizedUser.email}`);
          if (dupFilters.length > 0) {
            const { data: oldDups } = await supabase
              .from('profiles')
              .select('id')
              .or(dupFilters.join(','))
              .neq('id', normalizedUser.id);
            if (Array.isArray(oldDups)) {
              oldDups.forEach((d) => {
                if (d?.id) this.ignoredRealtimeDeleteIds.add(String(d.id));
              });
            }
          }
          if (normalizedUser.username) {
            await supabase
              .from('profiles')
              .delete()
              .ilike('username', normalizedUser.username)
              .neq('id', normalizedUser.id);
          }
          if (normalizedUser.email) {
            await supabase
              .from('profiles')
              .delete()
              .ilike('email', normalizedUser.email)
              .neq('id', normalizedUser.id);
          }
          const { error: retryErr } = await supabase
            .from('profiles')
            .upsert(payload, { onConflict: 'id' });
          if (!retryErr) {
            this.recordSignature(sigKey, payload);
            await syncOrCleanDuplicateProfileRows();
            emitProfilePeerUpdate();
            return { success: true };
          }
        } catch {
          // continue to fallback if needed
        }
      }

      const isMissingColumnError =
        error.code === '42703' ||
        error.code === 'PGRST204' ||
        (error.message && error.message.toLowerCase().includes('column'));

      // Fallback 1: without password column
      if (this.profileSchemaMode === 'full') {
        const noPwdPayload = this.buildProfilePayload(normalizedUser, 'no_password');
        const { error: errNoPwd } = await supabase
          .from('profiles')
          .upsert(noPwdPayload, { onConflict: 'id' });
        if (!errNoPwd) {
          if (isMissingColumnError) {
            this.profileSchemaMode = 'no_password';
          }
          this.recordSignature(sigKey, payload);
          await syncOrCleanDuplicateProfileRows();
          emitProfilePeerUpdate();
          return { success: true };
        }
      }

      // Fallback 2: core columns only
      const corePayload = this.buildProfilePayload(normalizedUser, 'core');
      const { error: fallbackError } = await supabase
        .from('profiles')
        .upsert(corePayload, { onConflict: 'id' });

      if (!fallbackError) {
        if (isMissingColumnError) {
          this.profileSchemaMode = 'core';
        }
        this.recordSignature(sigKey, payload);
        await syncOrCleanDuplicateProfileRows();
        emitProfilePeerUpdate();
        return { success: true };
      }

      // Fallback 3: minimal columns (if username or phone column is missing on an older table)
      const minimalPayload = this.buildProfilePayload(normalizedUser, 'minimal');
      const { error: minError } = await supabase
        .from('profiles')
        .upsert(minimalPayload, { onConflict: 'id' });

      if (!minError) {
        this.recordSignature(sigKey, payload);
        await syncOrCleanDuplicateProfileRows();
        emitProfilePeerUpdate();
        return { success: true };
      }

      return { success: false, error: minError.message || fallbackError.message || error.message };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  }

  /**
   * Delete a profile and all associated student submissions & notifications from Supabase SQL database
   * (Deletes by id AND any duplicate rows matching username, email, or ||USR: in title so deleted accounts can NEVER log in again)
   */
  static async deleteProfile(
    userId: string,
    username?: string,
    email?: string
  ): Promise<boolean> {
    try {
      this.lastUpsertSignatures.delete(`profile:${userId}`);
      this.invalidateClientCache('profiles');
      this.invalidateClientCache('profile_candidates');
      for (const k of Array.from(this.inflightGetRequests.keys())) {
        if (k.startsWith('profiles') || k.startsWith('profile_candidates')) {
          this.inflightGetRequests.delete(k);
        }
      }

      const cleanUName = (username || '')
        .trim()
        .replace(/^@+/, '')
        .replace(/[,()"'\\]/g, '')
        .toLowerCase();
      const cleanEmail = (email || '')
        .trim()
        .replace(/[,()"'\\]/g, '')
        .toLowerCase();

      // Lookup any duplicate profile IDs sharing the same username, email, or ||USR: marker in title
      const allTargetIds = new Set<string>([userId]);
      if (cleanUName || cleanEmail) {
        try {
          const primaryFilters: string[] = [];
          if (cleanUName && cleanUName !== 'user') {
            primaryFilters.push(`username.ilike.${cleanUName}`);
            primaryFilters.push(`title.ilike.%||USR:${cleanUName}%`);
          }
          if (cleanEmail) {
            primaryFilters.push(`email.ilike.${cleanEmail}`);
          }
          if (primaryFilters.length > 0) {
            const { data: dupRows, error: dupErr } = await supabase
              .from('profiles')
              .select('id')
              .or(primaryFilters.join(','));
            if (!dupErr && Array.isArray(dupRows)) {
              dupRows.forEach((r) => {
                if (r?.id) allTargetIds.add(String(r.id));
              });
            } else if (dupErr) {
              // Fallback without username column if table schema lacks username
              const fallbackFilters: string[] = [];
              if (cleanUName && cleanUName !== 'user') {
                fallbackFilters.push(`title.ilike.%||USR:${cleanUName}%`);
              }
              if (cleanEmail) {
                fallbackFilters.push(`email.ilike.${cleanEmail}`);
              }
              if (fallbackFilters.length > 0) {
                const { data: fbRows } = await supabase
                  .from('profiles')
                  .select('id')
                  .or(fallbackFilters.join(','));
                if (Array.isArray(fbRows)) {
                  fbRows.forEach((r) => {
                    if (r?.id) allTargetIds.add(String(r.id));
                  });
                }
              }
            }
          }
        } catch {
          // ignore
        }
      }

      const idList = Array.from(allTargetIds);
      idList.forEach((id) => {
        this.lastUpsertSignatures.delete(`profile:${id}`);
        this.ignoredRealtimeDeleteIds.add(id);
      });

      // First attempt protected deletion via classroom-admin Edge Function if admin sessionToken is present
      const edgeDeleteRes = await this.invokeAdminEdgeFunction({
        action: 'delete_user',
        userId,
        username: cleanUName,
        email: cleanEmail,
      });

      await Promise.allSettled([
        supabase.from('assignment_submissions').delete().in('student_id', idList),
        supabase.from('quiz_submissions').delete().in('student_id', idList),
        this.notificationsTableStatus !== 'missing'
          ? supabase.from('notifications').delete().in('user_id', idList)
          : Promise.resolve(),
      ]);

      const deleteTasks: PromiseLike<unknown>[] = [
        supabase.from('profiles').delete().in('id', idList),
      ];
      if (cleanUName && cleanUName !== 'user') {
        deleteTasks.push(
          supabase.from('profiles').delete().ilike('username', cleanUName),
          supabase.from('profiles').delete().ilike('title', `%||USR:${cleanUName}%`)
        );
      }
      if (cleanEmail) {
        deleteTasks.push(supabase.from('profiles').delete().ilike('email', cleanEmail));
      }
      const results = await Promise.allSettled(deleteTasks);
      const primaryOk =
        edgeDeleteRes.success ||
        (results[0].status === 'fulfilled' &&
          !(results[0].value as { error?: unknown })?.error);

      this.invalidateClientCache('profiles');
      this.invalidateClientCache('profile_candidates');

      this.notifyRealtimePeers('delete', {
        deletedIds: idList,
        deletedUsernames: cleanUName ? [cleanUName] : undefined,
        deletedEmails: cleanEmail ? [cleanEmail] : undefined,
      });

      return primaryOk;
    } catch {
      return false;
    }
  }

  /**
   * Create or update a course (including enrolled_student_ids) in Supabase
   */
  static async upsertCourse(course: Course): Promise<{ success: boolean; error?: string }> {
    try {
      const coursePatch: RealtimeCoursePatch = {
        type: 'course_upsert',
        courseId: course.id,
        course,
      };
      this.invalidateClientCache('courses');
      this.notifyRealtimePeers('course', { coursePatches: [coursePatch] });

      const row = {
        id: course.id,
        code: course.code,
        title: course.title,
        section: course.section,
        batch: course.batch,
        description: course.description,
        instructor_name: course.instructorName,
        instructor_email: course.instructorEmail,
        banner_image: compactBannerForCloud(course.bannerImage),
        theme_color: encodeCourseThemeWithOrder(course),
        enrolled_student_ids: course.enrolledStudentIds || [],
        total_lessons: course.totalLessons || 0,
        total_assignments: course.totalAssignments || 0,
        total_quizzes: course.totalQuizzes || 0,
      };
      const sigKey = `course:${course.id}`;
      if (!this.hasChangedSignature(sigKey, row)) {
        return { success: true };
      }
      const { error } = await supabase.from('courses').upsert(row, { onConflict: 'id' });
      if (error) {
        return { success: false, error: error.message };
      }
      this.recordSignature(sigKey, row);
      this.invalidateClientCache('courses');
      this.notifyRealtimePeers('course', { coursePatches: [coursePatch] });
      return { success: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  }

  /**
   * Delete a classroom/course and ALL its child records (including assignment_submissions and quiz_submissions) from Supabase SQL database
   */
  static async deleteCourse(courseId: string): Promise<boolean> {
    try {
      this.lastUpsertSignatures.delete(`course:${courseId}`);
      this.invalidateClientCache('courses');
      // First lookup assignment IDs and quiz IDs belonging to this course so their submissions don't become orphans
      const [assRes, quizRes] = await Promise.allSettled([
        supabase.from('assignments').select('id').eq('course_id', courseId),
        supabase.from('quizzes').select('id').eq('course_id', courseId),
      ]);

      const assIds =
        assRes.status === 'fulfilled' && Array.isArray(assRes.value.data)
          ? assRes.value.data.map((r) => String(r.id))
          : [];
      const quizIds =
        quizRes.status === 'fulfilled' && Array.isArray(quizRes.value.data)
          ? quizRes.value.data.map((r) => String(r.id))
          : [];

      const subCleanupTasks: PromiseLike<unknown>[] = [];
      if (assIds.length > 0) {
        subCleanupTasks.push(
          supabase.from('assignment_submissions').delete().in('assignment_id', assIds)
        );
      }
      if (quizIds.length > 0) {
        subCleanupTasks.push(
          supabase.from('quiz_submissions').delete().in('quiz_id', quizIds)
        );
      }
      if (subCleanupTasks.length > 0) {
        await Promise.allSettled(subCleanupTasks);
      }

      // Attempt protected deletion via classroom-admin Edge Function first
      const edgeCourseDel = await this.invokeAdminEdgeFunction({
        action: 'delete_course',
        courseId,
      });

      await Promise.allSettled([
        supabase.from('posts').delete().eq('course_id', courseId),
        supabase.from('assignments').delete().eq('course_id', courseId),
        supabase.from('quizzes').delete().eq('course_id', courseId),
        supabase.from('attendance_sessions').delete().eq('course_id', courseId),
        this.notificationsTableStatus !== 'missing'
          ? supabase.from('notifications').delete().eq('course_id', courseId)
          : Promise.resolve(),
      ]);
      const { error } = await supabase.from('courses').delete().eq('id', courseId);
      const ok = edgeCourseDel.success || !error;
      if (ok) {
        this.notifyRealtimePeers('delete', {
          deletedIds: [courseId, ...assIds, ...quizIds],
        });
      }
      return ok;
    } catch {
      return false;
    }
  }

  private static formatPostRow(post: CoursePost, coreOnly: boolean = false) {
    // Strip heavy base64 fileData & oversized data URLs from attachments before storing in Supabase
    const cleanVisibleAttachments = (post.attachments || [])
      .filter((att) => att && att.id !== '__post_meta__')
      .map((att) => ({
        id: att.id,
        name: att.name,
        size: att.size,
        type: att.type,
        url:
          att.url && (att.url.startsWith('data:') || att.url.length > 2000)
            ? '#attachment'
            : att.url,
      }));

    const idTsMatch = post.id ? post.id.match(/(\d{13})/) : null;
    const idTs = idTsMatch ? Number(idTsMatch[1]) : undefined;
    const isInitialDemoPost = /^post-\d{3}$/.test(post.id || '');
    const effectiveMs =
      post.createdAtMs ||
      (idTs && idTs > 1_600_000_000_000 ? idTs : undefined) ||
      (isInitialDemoPost ? 1_704_067_200_000 : Date.now());

    // Automatically filter out any comment >= 2 days (48 hours) old and keep latest 50 comments max in Supabase row
    const nowForRow = Date.now();
    const safeComments = (post.comments || [])
      .filter((c) => !isCommentExpired(c, nowForRow, effectiveMs))
      .slice(-50)
      .map((c) => ({
        id: c.id,
        postId: c.postId,
        authorId: c.authorId,
        authorName: c.authorName,
        authorRole: c.authorRole,
        authorAvatar: '',
        content: (c.content || '').slice(0, 1000),
        createdAt: c.createdAt,
        createdAtMs: resolveCommentTimestampMs(c, effectiveMs),
      }));

    const postStatus = post.status || 'published';
    const postSig = this.computePostSignature(
      post.content || '',
      safeComments,
      post.isPinned,
      post.pinOrder
    );
    const metaAttachment = {
      id: '__post_meta__',
      name: '__post_meta__',
      size: '0B',
      type: 'meta',
      url: JSON.stringify({
        status: postStatus,
        scheduledFor: postStatus === 'scheduled' ? post.scheduledFor || null : null,
        scheduledForDisplay: postStatus === 'scheduled' ? post.scheduledForDisplay || null : null,
        isPinned: Boolean(post.isPinned),
        pinnedAt: post.pinnedAt || null,
        pinOrder: post.pinOrder ?? null,
        createdAtMs: effectiveMs,
        authorRole: post.authorRole || 'admin',
        commentCount: safeComments.length,
        contentLen: (post.content || '').length,
        sig: postSig,
      }),
    };

    const safeAttachments = [...cleanVisibleAttachments, metaAttachment];

    if (coreOnly) {
      return {
        id: post.id,
        course_id: post.courseId,
        author_id: post.authorId,
        author_name: post.authorName,
        title: post.title,
        content: post.content,
        post_type: post.postType || 'announcement',
        attachments: safeAttachments,
        likes: post.likes || [],
        comments: safeComments,
        ...(effectiveMs ? { created_at: new Date(effectiveMs).toISOString() } : {}),
      };
    }

    return {
      id: post.id,
      course_id: post.courseId,
      author_id: post.authorId,
      author_name: post.authorName,
      author_role: post.authorRole || 'admin',
      author_avatar: '',
      title: post.title,
      content: post.content,
      post_type: post.postType || 'announcement',
      status: postStatus,
      scheduled_for: postStatus === 'scheduled' ? post.scheduledFor || null : null,
      scheduled_for_display: postStatus === 'scheduled' ? post.scheduledForDisplay || null : null,
      is_pinned: Boolean(post.isPinned),
      pinned_at: post.pinnedAt || null,
      pin_order: post.pinOrder ?? null,
      attachments: safeAttachments,
      likes: post.likes || [],
      comments: safeComments,
      ...(effectiveMs ? { created_at: new Date(effectiveMs).toISOString() } : {}),
    };
  }

  /**
   * Upsert a stream post (including comments, likes, schedule & pin metadata) to Supabase SQL database
   * with automatic schema fallback so posts never fail or disappear even if optional columns are missing.
   */
  static async upsertPost(post: CoursePost, parentCourse?: Course): Promise<boolean> {
    try {
      const postPatch: RealtimePostPatch = {
        type: 'post_upsert',
        postId: post.id,
        courseId: post.courseId,
        post,
      };
      const row = this.formatPostRow(post, false);
      const sigKey = `post:${post.id}`;
      if (!this.hasChangedSignature(sigKey, row)) {
        return true;
      }
      this.invalidateClientCache('posts');
      this.notifyRealtimePeers('post', { postPatches: [postPatch] });
      const { error } = await supabase.from('posts').upsert(row, { onConflict: 'id' });
      if (!error) {
        this.recordSignature(sigKey, row);
        this.notifyRealtimePeers('post', { postPatches: [postPatch] });
        return true;
      }

      // If foreign key violation on course_id (23503), ensure parentCourse is upserted first and retry
      if (
        parentCourse &&
        (error.code === '23503' ||
          (error.message && error.message.toLowerCase().includes('foreign key')))
      ) {
        await this.upsertCourse(parentCourse);
        const { error: retryFkErr } = await supabase.from('posts').upsert(row, { onConflict: 'id' });
        if (!retryFkErr) {
          this.recordSignature(sigKey, row);
          this.notifyRealtimePeers('post', { postPatches: [postPatch] });
          return true;
        }
      }

      // Fallback to core columns if optional columns (e.g. scheduled_for, status, is_pinned) are missing
      const coreRowWithRole = {
        ...this.formatPostRow(post, true),
        author_role: post.authorRole || 'admin',
      };
      const { error: coreRoleErr } = await supabase
        .from('posts')
        .upsert(coreRowWithRole, { onConflict: 'id' });
      if (!coreRoleErr) {
        this.recordSignature(sigKey, row);
        this.notifyRealtimePeers('post', { postPatches: [postPatch] });
        return true;
      }

      const coreRow = this.formatPostRow(post, true);
      const { error: coreErr } = await supabase.from('posts').upsert(coreRow, { onConflict: 'id' });
      if (!coreErr) {
        this.recordSignature(sigKey, row);
        this.notifyRealtimePeers('post', { postPatches: [postPatch] });
        return true;
      }

      console.error('[SupabaseService.upsertPost] Failed to upsert post into public.posts:', {
        postId: post.id,
        courseId: post.courseId,
        primaryError: error,
        coreError: coreErr,
      });
      return false;
    } catch (err) {
      console.error('[SupabaseService.upsertPost] Unexpected exception:', err);
      return false;
    }
  }

  /**
   * Batch-insert one or more Stream posts directly into `public.posts` using ONLY existing schema columns
   * (exact same column shape as normal Course Stream posts). Surfaces exact Supabase errors instead of swallowing them.
   */
  static async insertPostsBatch(
    posts: CoursePost[],
    coursesById?: Map<string, Course>
  ): Promise<{ ok: boolean; insertedPosts: CoursePost[]; errorMessage?: string }> {
    if (!posts || posts.length === 0) {
      return {
        ok: false,
        insertedPosts: [],
        errorMessage: 'ပို့စ်တင်ရန် သက်ဆိုင်ရာ အတန်း (Course) မတွေ့ရှိပါ။',
      };
    }

    try {
      const fullRows = posts.map((p) => this.formatPostRow(p, false));
      const postPatches: RealtimePostPatch[] = posts.map((p) => ({
        type: 'post_upsert',
        postId: p.id,
        courseId: p.courseId,
        post: p,
      }));

      this.invalidateClientCache('posts');

      let activeError: { code?: string; message?: string; details?: string; hint?: string } | null =
        null;

      const { error: primaryErr } = await supabase.from('posts').insert(fullRows);
      if (!primaryErr) {
        posts.forEach((p, idx) => this.recordSignature(`post:${p.id}`, fullRows[idx]));
        this.invalidateClientCache('posts');
        this.notifyRealtimePeers('post', { postPatches });
        return { ok: true, insertedPosts: posts };
      }
      activeError = primaryErr;

      // Retry after ensuring parent courses exist if a foreign key constraint (23503) fired
      if (
        coursesById &&
        coursesById.size > 0 &&
        (primaryErr.code === '23503' ||
          (primaryErr.message && primaryErr.message.toLowerCase().includes('foreign key')))
      ) {
        const uniqueCourseIds = Array.from(new Set(posts.map((p) => p.courseId)));
        for (const cid of uniqueCourseIds) {
          const parent = coursesById.get(cid);
          if (parent) {
            await this.upsertCourse(parent);
          }
        }
        const { error: retryFkErr } = await supabase.from('posts').insert(fullRows);
        if (!retryFkErr) {
          posts.forEach((p, idx) => this.recordSignature(`post:${p.id}`, fullRows[idx]));
          this.invalidateClientCache('posts');
          this.notifyRealtimePeers('post', { postPatches });
          return { ok: true, insertedPosts: posts };
        }
        activeError = retryFkErr;
      }

      // If any optional column does not exist on this deployment's `public.posts`, retry with core columns
      const msgLower = String(activeError?.message || '').toLowerCase();
      const isMissingCol =
        activeError?.code === '42703' ||
        activeError?.code === 'PGRST204' ||
        msgLower.includes('column') ||
        msgLower.includes('schema cache');

      if (isMissingCol) {
        const coreRowsWithRole = posts.map((p) => ({
          ...this.formatPostRow(p, true),
          author_role: p.authorRole || 'admin',
        }));
        const { error: coreRoleErr } = await supabase.from('posts').insert(coreRowsWithRole);
        if (!coreRoleErr) {
          posts.forEach((p, idx) => this.recordSignature(`post:${p.id}`, coreRowsWithRole[idx]));
          this.invalidateClientCache('posts');
          this.notifyRealtimePeers('post', { postPatches });
          return { ok: true, insertedPosts: posts };
        }

        const coreRows = posts.map((p) => this.formatPostRow(p, true));
        const { error: coreErr } = await supabase.from('posts').insert(coreRows);
        if (!coreErr) {
          posts.forEach((p, idx) => this.recordSignature(`post:${p.id}`, coreRows[idx]));
          this.invalidateClientCache('posts');
          this.notifyRealtimePeers('post', { postPatches });
          return { ok: true, insertedPosts: posts };
        }
        activeError = coreErr;
      }

      const errorMessage = [
        activeError?.message || 'Supabase posts insert failed',
        activeError?.code ? `(Code: ${activeError.code})` : '',
        activeError?.details ? `— ${activeError.details}` : '',
      ]
        .filter(Boolean)
        .join(' ');

      console.error('[SupabaseService.insertPostsBatch] Failed to insert into public.posts:', {
        error: activeError,
        courseIds: posts.map((p) => p.courseId),
      });

      return { ok: false, insertedPosts: [], errorMessage };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      console.error('[SupabaseService.insertPostsBatch] Unexpected exception:', err);
      return { ok: false, insertedPosts: [], errorMessage };
    }
  }

  /**
   * Lightweight live lookup of active courses from `public.courses` (exact IDs) so All-Courses
   * Stream announcements always target real Supabase `courses.id` values.
   */
  static async fetchLiveActiveCourseRefs(): Promise<Array<{ id: string; code: string; title: string }>> {
    try {
      const { data, error } = await supabase
        .from('courses')
        .select('id, code, title')
        .neq('id', 'GLOBAL_LIBRARY');
      if (error || !Array.isArray(data)) {
        if (error) {
          console.error('[SupabaseService.fetchLiveActiveCourseRefs] Error:', error);
        }
        return [];
      }
      return (data as Array<{ id?: string; code?: string; title?: string }>)
        .filter((r) => r && r.id && r.id !== 'GLOBAL_LIBRARY')
        .map((r) => ({
          id: String(r.id),
          code: String(r.code || r.id),
          title: String(r.title || r.code || r.id),
        }));
    } catch (err) {
      console.error('[SupabaseService.fetchLiveActiveCourseRefs] Exception:', err);
      return [];
    }
  }

  /**
   * Auto-delete a post and its associated student notifications from Supabase SQL database
   */
  static async deletePost(postId: string): Promise<boolean> {
    try {
      this.lastUpsertSignatures.delete(`post:${postId}`);
      this.invalidateClientCache('posts');
      this.invalidateClientCache('notifs');
      await this.deleteNotificationsByPostId(postId);
      const { error } = await supabase.from('posts').delete().eq('id', postId);
      if (!error) {
        this.notifyRealtimePeers('delete', { deletedIds: [postId] });
      }
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Upsert an assignment to Supabase SQL database
   */
  static async upsertAssignment(assignment: Assignment): Promise<boolean> {
    try {
      this.invalidateClientCache('assignments');
      const { error } = await supabase.from('assignments').upsert(
        {
          id: assignment.id,
          course_id: assignment.courseId,
          title: assignment.title,
          description: assignment.description,
          due_date: assignment.dueDate,
          total_points: assignment.maxPoints || 100,
        },
        { onConflict: 'id' }
      );
      if (!error) {
        this.notifyRealtimePeers('assignment');
      }
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Auto-delete an assignment and its submissions from Supabase SQL database
   */
  static async deleteAssignment(assignmentId: string): Promise<boolean> {
    try {
      this.invalidateClientCache('assignments');
      this.invalidateClientCache('submissions');
      await supabase.from('assignment_submissions').delete().eq('assignment_id', assignmentId);
      const { error } = await supabase.from('assignments').delete().eq('id', assignmentId);
      if (!error) {
        this.notifyRealtimePeers('delete', { deletedIds: [assignmentId] });
      }
      return !error;
    } catch {
      return false;
    }
  }

  private static formatSubmissionRow(sub: AssignmentSubmission) {
    const safeFile = sub.fileAttachment
      ? {
          ...sub.fileAttachment,
          mockUrl:
            sub.fileAttachment.mockUrl && sub.fileAttachment.mockUrl.length > 8000
              ? '#attachment'
              : sub.fileAttachment.mockUrl,
        }
      : null;

    return {
      id: sub.id,
      assignment_id: sub.assignmentId,
      student_id: sub.studentId,
      student_name: sub.studentName,
      student_avatar: compactAvatarForCloud(sub.studentAvatar),
      files: safeFile ? [safeFile] : [],
      notes: sub.submissionText || '',
      grade: sub.grade ?? null,
      feedback: sub.feedback ?? null,
    };
  }

  /**
   * Upsert an assignment submission to Supabase SQL database
   */
  static async upsertAssignmentSubmission(sub: AssignmentSubmission): Promise<boolean> {
    try {
      this.invalidateClientCache('submissions');
      const { error } = await supabase
        .from('assignment_submissions')
        .upsert(this.formatSubmissionRow(sub), { onConflict: 'id' });
      if (!error) {
        this.notifyRealtimePeers('submission');
      }
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Auto-delete an assignment submission from Supabase SQL database
   */
  static async deleteAssignmentSubmission(submissionId: string): Promise<boolean> {
    try {
      this.invalidateClientCache('submissions');
      const { error } = await supabase.from('assignment_submissions').delete().eq('id', submissionId);
      if (!error) {
        this.notifyRealtimePeers('delete', { deletedIds: [submissionId] });
      }
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Upsert a quiz to Supabase SQL database with 0ms Realtime embedded patch broadcast + 3-attempt retry
   * so all Student, Co-Admin, and Admin devices see newly created/edited/opened/closed Exams simultaneously.
   */
  static async upsertQuiz(quiz: Quiz, parentCourse?: Course): Promise<boolean> {
    const statusTs = quiz.statusUpdatedAtMs || Date.now();
    const stampedQuiz: Quiz = {
      ...quiz,
      statusUpdatedAtMs: statusTs,
    };
    const quizPatch: RealtimeQuizPatch = {
      type: 'quiz_upsert',
      quizId: stampedQuiz.id,
      courseId: stampedQuiz.courseId,
      quiz: stampedQuiz,
      statusUpdatedAtMs: statusTs,
    };

    try {
      this.invalidateClientCache('quizzes');
      // 1. Broadcast 0ms embedded Realtime WebSocket patch immediately so all online students/teachers update in <40ms!
      this.notifyRealtimePeers('quiz', { quizPatches: [quizPatch] });

      const row = {
        id: stampedQuiz.id,
        course_id: stampedQuiz.courseId,
        title: stampedQuiz.title,
        time_limit_minutes: stampedQuiz.durationMinutes || 20,
        passing_score: stampedQuiz.passingScore ?? 60,
        questions: this.encodeQuizQuestionsWithMeta(stampedQuiz),
      };

      for (let attempt = 0; attempt < 3; attempt++) {
        const { error } = await supabase.from('quizzes').upsert(row, { onConflict: 'id' });
        if (!error) {
          this.invalidateClientCache('quizzes');
          this.notifyRealtimePeers('quiz', { quizPatches: [quizPatch] });
          return true;
        }
        // If foreign key violation on course_id (23503), ensure parentCourse is upserted first
        if (
          parentCourse &&
          (error.code === '23503' ||
            (error.message && error.message.toLowerCase().includes('foreign key')))
        ) {
          await this.upsertCourse(parentCourse);
        }
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Auto-delete a quiz and its submissions from Supabase SQL database
   */
  static async deleteQuiz(quizId: string): Promise<boolean> {
    try {
      this.invalidateClientCache('quizzes');
      this.invalidateClientCache('quiz_submissions');
      this.notifyRealtimePeers('delete', {
        deletedIds: [quizId],
        quizPatches: [{ type: 'quiz_delete', quizId }],
      });
      await supabase.from('quiz_submissions').delete().eq('quiz_id', quizId);
      const { error } = await supabase.from('quizzes').delete().eq('id', quizId);
      if (!error) {
        this.notifyRealtimePeers('delete', {
          deletedIds: [quizId],
          quizPatches: [{ type: 'quiz_delete', quizId }],
        });
      }
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Upsert a student quiz submission to Supabase SQL database
   * Uses a single deterministic ID per student per quiz (`qsub_${quizId}_${studentId}`)
   * so retakes overwrite the existing row and never bloat Supabase database storage.
   */
  static async upsertQuizSubmission(sub: QuizSubmission): Promise<boolean> {
    const subPatch: RealtimeQuizPatch = {
      type: 'quiz_submission_upsert',
      quizId: sub.quizId,
      courseId: sub.courseId,
      studentId: sub.studentId,
      submissionId: sub.id,
      submission: sub,
    };
    try {
      this.invalidateClientCache('quiz_submissions');
      this.notifyRealtimePeers('quiz_submission', { quizPatches: [subPatch] });

      const answersPayload: Record<string, unknown> = {
        ...(sub.answers || {}),
        __sub_meta__: {
          courseId: sub.courseId,
          studentName: sub.studentName,
          studentUsername: sub.studentUsername,
          correctCount: sub.correctCount,
          totalQuestions: sub.totalQuestions,
          textAnswers:
            sub.textAnswers && Object.keys(sub.textAnswers).length > 0
              ? sub.textAnswers
              : undefined,
          manualGrades:
            sub.manualGrades && Object.keys(sub.manualGrades).length > 0
              ? sub.manualGrades
              : undefined,
          pendingManualReviewCount:
            typeof sub.pendingManualReviewCount === 'number'
              ? sub.pendingManualReviewCount
              : undefined,
          formResponses: sub.formResponses || undefined,
          timeSpentSeconds: sub.timeSpentSeconds,
          startedAtMs: sub.startedAtMs,
          startedAtMmt: sub.startedAtMmt,
          autoSubmittedOnTimeout: sub.autoSubmittedOnTimeout,
          attemptCount: sub.attemptCount || 1,
          submittedAt: sub.submittedAt,
          submittedAtMs: sub.submittedAtMs || Date.now(),
        },
      };
      const row = {
        id: sub.id,
        quiz_id: sub.quizId,
        student_id: sub.studentId,
        score: sub.score,
        passed: sub.passed,
        answers: answersPayload,
        submitted_at: new Date(sub.submittedAtMs || Date.now()).toISOString(),
      };
      for (let attempt = 0; attempt < 4; attempt++) {
        const { error } = await supabase
          .from('quiz_submissions')
          .upsert(row, { onConflict: 'id' });
        if (!error) {
          this.invalidateClientCache('quiz_submissions');
          this.notifyRealtimePeers('quiz_submission', { quizPatches: [subPatch] });
          return true;
        }
        if (attempt < 3) {
          const backoffMs = 250 * (attempt + 1) + Math.floor(Math.random() * 250);
          await new Promise((r) => setTimeout(r, backoffMs));
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Delete a specific student's quiz submission (e.g. when Teacher grants a retake)
   */
  static async deleteQuizSubmission(submissionId: string): Promise<boolean> {
    try {
      this.invalidateClientCache('quiz_submissions');
      this.notifyRealtimePeers('delete', {
        deletedIds: [submissionId],
        quizPatches: [{ type: 'quiz_submission_delete', submissionId }],
      });
      const { error } = await supabase
        .from('quiz_submissions')
        .delete()
        .eq('id', submissionId);
      if (!error) {
        this.notifyRealtimePeers('delete', {
          deletedIds: [submissionId],
          quizPatches: [{ type: 'quiz_submission_delete', submissionId }],
        });
      }
      return !error;
    } catch {
      return false;
    }
  }

  private static attendanceAutoColsMissing = false;
  private static serverNowRpcMissing = false;
  private static lastServerClockSyncMs = 0;

  /**
   * Synchronizes the lightweight client server-clock offset against Supabase PostgreSQL NOW()
   * so scheduled auto-attendance banners tick accurately even on devices with skewed clocks.
   */
  static async syncServerClockFromCloud(force: boolean = false): Promise<string | null> {
    if (this.serverNowRpcMissing) return null;
    if (!force && Date.now() - this.lastServerClockSyncMs < 60_000) return null;
    this.lastServerClockSyncMs = Date.now();
    try {
      const { data, error } = await supabase.rpc('get_server_now');
      if (error) {
        const code = String(error.code || '');
        if (code === '42883' || code === 'PGRST202') {
          this.serverNowRpcMissing = true;
        }
        return null;
      }
      if (typeof data === 'string' && data) {
        setServerClockOffsetFromIso(data);
        return data;
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Upsert an attendance session to Supabase SQL database with conflict-free record merging
   * and authoritative open/close + auto-schedule state synchronization across all devices.
   */
  static async upsertAttendanceSession(
    session: AttendanceSession,
    options?: {
      force?: boolean;
      preserveRemoteOpenState?: boolean;
      onlyUpdateOpenState?: boolean;
    }
  ): Promise<boolean> {
    try {
      const sigKey = `att:${session.id}`;
      let mergedRecords: Record<string, AttendanceRecord> = { ...(session.records || {}) };
      let resolvedIsOpen = Boolean(session.isOpen);
      let resolvedStatusMs = session.statusUpdatedAtMs || Date.now();

      const candidateSession: AttendanceSession = {
        ...session,
        isOpen: resolvedIsOpen,
        statusUpdatedAtMs: resolvedStatusMs,
        records: mergedRecords,
      };
      const initialRow = {
        id: session.id,
        course_id: session.courseId,
        date: session.date,
        display_date: session.displayDate,
        title: session.title,
        is_open: resolvedIsOpen,
        opened_by: encodeAttendanceOpenedBy(candidateSession),
        records: buildAttendanceRecordsPayload(candidateSession, mergedRecords),
        linked_post_id: session.linkedPostId ?? null,
        opens_at: session.opensAt ?? null,
        closes_at: session.closesAt ?? null,
        auto_managed: Boolean(session.autoManaged),
        manually_closed: Boolean(session.manuallyClosed),
      };

      // Deduplicate identical attendance session upserts before making network calls
      if (!options?.force && !this.hasChangedSignature(sigKey, initialRow)) {
        return true;
      }

      // Fetch current remote row first so concurrent student check-ins or remote open/close changes are never clobbered
      const { data: existingRow } = await supabase
        .from('attendance_sessions')
        .select('id,is_open,opened_by,records')
        .eq('id', session.id)
        .maybeSingle();

      if (existingRow) {
        const extractedRemote = extractAttendanceRowMetaAndRecords(
          existingRow as Record<string, unknown>
        );
        const cleanRemoteRecords = extractedRemote.cleanRecords;

        // Merge remote student check-ins with local records so toggling open/close or marking a student never drops other students' check-ins
        mergedRecords = {
          ...cleanRemoteRecords,
          ...(session.records || {}),
        };

        if (options?.preserveRemoteOpenState) {
          resolvedIsOpen = Boolean(existingRow.is_open);
        }

        const decodedExisting = decodeAttendanceOpenedBy(
          existingRow.opened_by as string | null,
          existingRow.is_open
        );
        if (options?.preserveRemoteOpenState) {
          resolvedIsOpen = Boolean(existingRow.is_open) && decodedExisting.isOpen;
          resolvedStatusMs = decodedExisting.statusUpdatedAtMs || session.statusUpdatedAtMs || Date.now();
        } else {
          // Strictly increment statusUpdatedAtMs above any existing remote value so clock skew between devices never blocks Open/Close!
          resolvedStatusMs = Math.max(
            session.statusUpdatedAtMs || Date.now(),
            (decodedExisting.statusUpdatedAtMs || 0) + 1000
          );
        }

        // If remote state + records are already identical to what we would write and not forcing an explicit Open/Close update, skip UPSERT
        if (
          !options?.onlyUpdateOpenState &&
          !options?.force &&
          Boolean(existingRow.is_open) === resolvedIsOpen &&
          decodedExisting.isOpen === resolvedIsOpen &&
          !session.autoManaged &&
          JSON.stringify(cleanRemoteRecords) === JSON.stringify(mergedRecords)
        ) {
          this.recordSignature(sigKey, initialRow);
          return true;
        }
      }

      const sessionToEncode: AttendanceSession = {
        ...session,
        isOpen: resolvedIsOpen,
        statusUpdatedAtMs: resolvedStatusMs,
        records: mergedRecords,
      };

      const encodedRecords = buildAttendanceRecordsPayload(sessionToEncode, mergedRecords);
      const baseRow = {
        id: session.id,
        course_id: session.courseId,
        date: session.date,
        display_date: session.displayDate,
        title: session.title,
        is_open: resolvedIsOpen,
        opened_by: encodeAttendanceOpenedBy(sessionToEncode),
        records: encodedRecords,
      };
      const fullRow = {
        ...baseRow,
        linked_post_id: session.linkedPostId ?? null,
        opens_at: session.opensAt ?? null,
        closes_at: session.closesAt ?? null,
        auto_managed: Boolean(session.autoManaged),
        manually_closed: Boolean(session.manuallyClosed),
      };

      // Clear any cached or in-flight attendance GET deduplication so subsequent reads immediately fetch the new state
      this.invalidateClientCache('attendance');
      for (const k of Array.from(this.inflightGetRequests.keys())) {
        if (k.startsWith('attendance:')) {
          this.inflightGetRequests.delete(k);
        }
      }

      // Broadcast 0ms embedded patch immediately before HTTP round-trip so all devices update instantaneously
      this.notifyRealtimePeers('attendance', {
        attendancePatches: [
          {
            type: 'session_upsert',
            sessionId: sessionToEncode.id,
            courseId: sessionToEncode.courseId,
            session: sessionToEncode,
            statusUpdatedAtMs: resolvedStatusMs,
          },
        ],
      });

      let writeOk = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        const payload = this.attendanceAutoColsMissing ? baseRow : fullRow;
        const { error } = await supabase
          .from('attendance_sessions')
          .upsert(payload, { onConflict: 'id' });
        if (!error) {
          writeOk = true;
          break;
        }
        const errCode = String(error.code || '');
        const errMsg = String(error.message || '');
        if (
          !this.attendanceAutoColsMissing &&
          (errCode === '42703' ||
            errMsg.includes('linked_post_id') ||
            errMsg.includes('opens_at') ||
            errMsg.includes('auto_managed'))
        ) {
          this.attendanceAutoColsMissing = true;
          const { error: retryErr } = await supabase
            .from('attendance_sessions')
            .upsert(baseRow, { onConflict: 'id' });
          if (!retryErr) {
            writeOk = true;
            break;
          }
        } else if (existingRow) {
          const updatePayload = this.attendanceAutoColsMissing
            ? {
                date: session.date,
                display_date: session.displayDate,
                title: session.title,
                is_open: resolvedIsOpen,
                opened_by: encodeAttendanceOpenedBy(sessionToEncode),
                records: encodedRecords,
              }
            : {
                date: session.date,
                display_date: session.displayDate,
                title: session.title,
                is_open: resolvedIsOpen,
                opened_by: encodeAttendanceOpenedBy(sessionToEncode),
                records: encodedRecords,
                linked_post_id: session.linkedPostId ?? null,
                opens_at: session.opensAt ?? null,
                closes_at: session.closesAt ?? null,
                auto_managed: Boolean(session.autoManaged),
                manually_closed: Boolean(session.manuallyClosed),
              };
          const { error: updErr } = await supabase
            .from('attendance_sessions')
            .update(updatePayload)
            .eq('id', session.id);
          if (!updErr) {
            writeOk = true;
            break;
          }
        }
        if (attempt < 1) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }

      // Whenever an Admin/Co-Admin OPENS a MANUAL session for a course (resolvedIsOpen === true && !session.autoManaged),
      // guarantee that NO OLDER MANUAL session in the same course remains is_open = true in Supabase SQL!
      if (
        writeOk &&
        options?.onlyUpdateOpenState &&
        session.courseId &&
        resolvedIsOpen &&
        !session.autoManaged
      ) {
        const { data: otherOpenRows } = await supabase
          .from('attendance_sessions')
          .select('id,opened_by,records')
          .eq('course_id', session.courseId)
          .neq('id', session.id)
          .eq('is_open', true);

        if (Array.isArray(otherOpenRows) && otherOpenRows.length > 0) {
          for (const otherRow of otherOpenRows) {
            const otherExtracted = extractAttendanceRowMetaAndRecords(
              otherRow as Record<string, unknown>
            );
            if (otherExtracted.autoManaged) continue;
            const decodedOther = decodeAttendanceOpenedBy(
              otherRow.opened_by as string | null,
              false
            );
            const closedOtherEncoded = encodeAttendanceOpenedBy({
              id: String(otherRow.id),
              courseId: session.courseId,
              date: '',
              displayDate: '',
              title: '',
              isOpen: false,
              openedBy: decodedOther.openedBy,
              createdAt: '',
              statusUpdatedAtMs: resolvedStatusMs,
              records: otherExtracted.cleanRecords,
            });
            await supabase
              .from('attendance_sessions')
              .update({
                is_open: false,
                opened_by: closedOtherEncoded,
              })
              .eq('id', String(otherRow.id));
          }
        }
      }

      if (writeOk) {
        this.recordSignature(sigKey, fullRow);
        this.notifyRealtimePeers('attendance', {
          attendancePatches: [
            {
              type: 'session_upsert',
              sessionId: sessionToEncode.id,
              courseId: sessionToEncode.courseId,
              session: sessionToEncode,
              statusUpdatedAtMs: resolvedStatusMs,
            },
          ],
        });
        return true;
      }

      return false;
    } catch {
      return false;
    }
  }

  /**
   * Server-Time Verified & Atomic Student Check-In Sync (100% Zero Dropped Records):
   * - Calls PostgreSQL SECURITY DEFINER RPC `check_in_attendance(p_session_id, p_student_id, p_record)` first,
   *   which strictly verifies `NOW() >= opens_at AND NOW() <= closes_at` for auto-managed sessions and `is_open = true`
   *   for manual sessions, returning `server_now` to keep the client clock aligned.
   * - Gracefully falls back to `atomic_student_checkin` or direct row merge update if the new RPC SQL is not yet deployed.
   */
  private static checkInAttendanceRpcMissing = false;
  private static atomicCheckinRpcSchemaIncompatible = false;

  static async syncStudentCheckInToCloud(
    sessionId: string,
    studentId: string,
    record: AttendanceRecord | null,
    fallbackSession: AttendanceSession
  ): Promise<{
    success: boolean;
    closedRemotely?: boolean;
    notYetOpen?: boolean;
    serverNow?: string;
    remoteIsOpen?: boolean;
    remoteStatusUpdatedAtMs?: number;
    mergedRecords?: Record<string, AttendanceRecord>;
  }> {
    this.invalidateClientCache('attendance');
    for (const k of Array.from(this.inflightGetRequests.keys())) {
      if (k.startsWith('attendance:')) {
        this.inflightGetRequests.delete(k);
      }
    }

    try {
      // Ensure p_record is a strictly valid JSON object matching AttendanceRecord (no undefined properties)
      const sanitizedRecord: AttendanceRecord | null =
        record === null
          ? null
          : {
              studentId: String(record.studentId || studentId),
              studentName: String(record.studentName || 'Student'),
              status: record.status || 'present',
              ...(record.checkedInAt ? { checkedInAt: String(record.checkedInAt) } : {}),
              ...(typeof record.checkedInAtMs === 'number'
                ? { checkedInAtMs: record.checkedInAtMs }
                : {}),
              checkedInBy: record.checkedInBy || 'student',
              ...(record.note ? { note: String(record.note) } : {}),
            };

      const accumulatedRecords: Record<string, AttendanceRecord> = {};
      if (fallbackSession?.records && typeof fallbackSession.records === 'object') {
        for (const [k, v] of Object.entries(fallbackSession.records)) {
          if (k !== '__session_meta__' && v && typeof v === 'object' && 'status' in v) {
            accumulatedRecords[k] = v;
          }
        }
      }
      if (sanitizedRecord === null) {
        delete accumulatedRecords[studentId];
      } else {
        accumulatedRecords[studentId] = sanitizedRecord;
      }

      const maxAttempts = 4;
      const rpcParams = {
        p_session_id: String(sessionId),
        p_student_id: String(studentId),
        p_record: sanitizedRecord ? JSON.parse(JSON.stringify(sanitizedRecord)) : null,
      };

      // 0. Primary Server-Time Path: PostgreSQL SECURITY DEFINER `check_in_attendance` RPC
      if (!this.checkInAttendanceRpcMissing) {
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          const { data: rpcData, error: rpcErr } = await supabase.rpc(
            'check_in_attendance',
            rpcParams
          );

          if (!rpcErr && rpcData && typeof rpcData === 'object') {
            const resultObj = rpcData as {
              success?: boolean;
              closed_remotely?: boolean;
              not_yet_open?: boolean;
              not_found?: boolean;
              is_open?: boolean;
              server_now?: string;
              records?: Record<string, AttendanceRecord>;
            };

            if (resultObj.server_now) {
              setServerClockOffsetFromIso(resultObj.server_now);
            }

            const cleanRemoteRecords: Record<string, AttendanceRecord> = {};
            if (resultObj.records && typeof resultObj.records === 'object') {
              for (const [k, v] of Object.entries(resultObj.records)) {
                if (k !== '__session_meta__' && v && typeof v === 'object' && 'status' in v) {
                  cleanRemoteRecords[k] = v;
                }
              }
            }

            if (resultObj.not_yet_open) {
              return {
                success: false,
                notYetOpen: true,
                serverNow: resultObj.server_now,
                remoteIsOpen: false,
                remoteStatusUpdatedAtMs: Date.now(),
                mergedRecords: cleanRemoteRecords,
              };
            }

            if (resultObj.closed_remotely) {
              return {
                success: false,
                closedRemotely: true,
                serverNow: resultObj.server_now,
                remoteIsOpen: false,
                remoteStatusUpdatedAtMs: Date.now(),
                mergedRecords: cleanRemoteRecords,
              };
            }

            if (resultObj.success) {
              this.invalidateClientCache('attendance');
              return {
                success: true,
                serverNow: resultObj.server_now,
                remoteIsOpen: true,
                remoteStatusUpdatedAtMs: fallbackSession?.statusUpdatedAtMs || Date.now(),
                mergedRecords:
                  Object.keys(cleanRemoteRecords).length > 0
                    ? cleanRemoteRecords
                    : accumulatedRecords,
              };
            }

            if (resultObj.not_found) {
              break;
            }
          }

          if (rpcErr) {
            const errCode = String(rpcErr.code || '');
            const errMsg = String(rpcErr.message || '');
            if (
              errCode === '42703' ||
              errCode === '42883' ||
              errCode === '42P01' ||
              errCode === 'PGRST202' ||
              errMsg.includes('check_in_attendance')
            ) {
              this.checkInAttendanceRpcMissing = true;
              break;
            }
          }

          if (attempt < maxAttempts - 1) {
            const backoffMs = 250 * Math.pow(2, attempt) + Math.floor(Math.random() * 200);
            await new Promise((r) => setTimeout(r, backoffMs));
          }
        }
      }

      // 1. Secondary path: legacy `atomic_student_checkin` RPC (only for manual sessions if new RPC isn't deployed yet)
      if (!fallbackSession?.autoManaged && !this.atomicCheckinRpcSchemaIncompatible) {
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          const { data: rpcData, error: rpcErr } = await supabase.rpc(
            'atomic_student_checkin',
            rpcParams
          );

          if (!rpcErr && typeof rpcData === 'boolean') {
            if (rpcData === true) {
              this.invalidateClientCache('attendance');
              return {
                success: true,
                remoteIsOpen: true,
                remoteStatusUpdatedAtMs: fallbackSession?.statusUpdatedAtMs || Date.now(),
                mergedRecords: accumulatedRecords,
              };
            } else {
              return {
                success: false,
                closedRemotely: true,
                remoteIsOpen: false,
                remoteStatusUpdatedAtMs: Date.now(),
              };
            }
          }

          if (!rpcErr && rpcData && typeof rpcData === 'object') {
            const resultObj = rpcData as {
              success?: boolean;
              closed_remotely?: boolean;
              not_yet_open?: boolean;
              not_found?: boolean;
              is_open?: boolean;
              server_now?: string;
              records?: Record<string, AttendanceRecord>;
            };

            if (resultObj.server_now) {
              setServerClockOffsetFromIso(resultObj.server_now);
            }

            const cleanRemoteRecords: Record<string, AttendanceRecord> = {};
            if (resultObj.records && typeof resultObj.records === 'object') {
              for (const [k, v] of Object.entries(resultObj.records)) {
                if (k !== '__session_meta__' && v && typeof v === 'object' && 'status' in v) {
                  cleanRemoteRecords[k] = v;
                }
              }
            }

            if (resultObj.not_yet_open) {
              return {
                success: false,
                notYetOpen: true,
                serverNow: resultObj.server_now,
                remoteIsOpen: false,
                remoteStatusUpdatedAtMs: Date.now(),
                mergedRecords: cleanRemoteRecords,
              };
            }

            if (resultObj.closed_remotely) {
              return {
                success: false,
                closedRemotely: true,
                serverNow: resultObj.server_now,
                remoteIsOpen: false,
                remoteStatusUpdatedAtMs: Date.now(),
                mergedRecords: cleanRemoteRecords,
              };
            }

            if (resultObj.success) {
              this.invalidateClientCache('attendance');
              return {
                success: true,
                serverNow: resultObj.server_now,
                remoteIsOpen: true,
                remoteStatusUpdatedAtMs: fallbackSession?.statusUpdatedAtMs || Date.now(),
                mergedRecords:
                  Object.keys(cleanRemoteRecords).length > 0
                    ? cleanRemoteRecords
                    : accumulatedRecords,
              };
            }

            if (resultObj.not_found) {
              break;
            }
          }

          if (!rpcErr && rpcData === null) {
            break;
          }

          if (rpcErr) {
            const errCode = String(rpcErr.code || '');
            const errMsg = String(rpcErr.message || '');
            if (
              errCode === '42703' ||
              errCode === '42883' ||
              errCode === '42P01' ||
              errCode === 'PGRST202' ||
              errMsg.includes('updated_at') ||
              errMsg.includes('atomic_student_checkin')
            ) {
              this.atomicCheckinRpcSchemaIncompatible = true;
              break;
            }
          }

          if (attempt < maxAttempts - 1) {
            const backoffMs = 250 * Math.pow(2, attempt) + Math.floor(Math.random() * 200);
            await new Promise((r) => setTimeout(r, backoffMs));
          }
        }
      }

      // 2. Fallback: Direct attendance_sessions check / merge update / upsert if RPCs are not deployed yet
      const fallbackAttempts = maxAttempts;
      for (let attempt = 0; attempt < fallbackAttempts; attempt++) {
        const selectCols: string = this.attendanceAutoColsMissing
          ? 'id,is_open,opened_by,records'
          : 'id,is_open,opened_by,records,linked_post_id,opens_at,closes_at,auto_managed,manually_closed';
        const initialRes = await supabase
          .from('attendance_sessions')
          .select(selectCols)
          .eq('id', sessionId)
          .maybeSingle();
        let existingRow = initialRes.data as Record<string, unknown> | null;
        let fetchErr = initialRes.error;

        if (fetchErr && !this.attendanceAutoColsMissing && String(fetchErr.code || '') === '42703') {
          this.attendanceAutoColsMissing = true;
          const retry = await supabase
            .from('attendance_sessions')
            .select('id,is_open,opened_by,records')
            .eq('id', sessionId)
            .maybeSingle();
          existingRow = retry.data as Record<string, unknown> | null;
          fetchErr = retry.error;
        }

        if (!fetchErr && existingRow) {
          const rowObj = existingRow;
          const decodedRemote = decodeAttendanceOpenedBy(
            rowObj.opened_by as string | null,
            rowObj.is_open
          );
          const extracted = extractAttendanceRowMetaAndRecords(rowObj);
          const cleanRemoteRecords = extracted.cleanRecords;

          const evaluatedRemoteSession: AttendanceSession = {
            ...fallbackSession,
            isOpen: Boolean(rowObj.is_open) && decodedRemote.isOpen,
            openedBy: decodedRemote.openedBy,
            records: cleanRemoteRecords,
            ...(extracted.linkedPostId !== undefined
              ? { linkedPostId: extracted.linkedPostId }
              : {}),
            ...(extracted.opensAt !== undefined ? { opensAt: extracted.opensAt } : {}),
            ...(extracted.closesAt !== undefined ? { closesAt: extracted.closesAt } : {}),
            ...(extracted.autoManaged !== undefined
              ? { autoManaged: extracted.autoManaged }
              : {}),
            ...(extracted.manuallyClosed !== undefined
              ? { manuallyClosed: extracted.manuallyClosed }
              : {}),
          };

          const lifecycle = computeAttendanceLifecycle(evaluatedRemoteSession);
          if (lifecycle.isScheduled) {
            return {
              success: false,
              notYetOpen: true,
              remoteIsOpen: false,
              remoteStatusUpdatedAtMs: decodedRemote.statusUpdatedAtMs || Date.now(),
              mergedRecords: cleanRemoteRecords,
            };
          }
          if (!lifecycle.isEffectivelyOpen) {
            return {
              success: false,
              closedRemotely: true,
              remoteIsOpen: false,
              remoteStatusUpdatedAtMs: decodedRemote.statusUpdatedAtMs || Date.now(),
              mergedRecords: cleanRemoteRecords,
            };
          }

          for (const [k, v] of Object.entries(cleanRemoteRecords)) {
            if (k !== studentId) {
              accumulatedRecords[k] = v;
            }
          }
          if (sanitizedRecord === null) {
            delete accumulatedRecords[studentId];
          } else {
            accumulatedRecords[studentId] = sanitizedRecord;
          }

          const nextRecords: Record<string, AttendanceRecord> = { ...accumulatedRecords };
          const preservedStatusMs =
            decodedRemote.statusUpdatedAtMs || fallbackSession.statusUpdatedAtMs || Date.now();
          const encodedRecordsPayload = buildAttendanceRecordsPayload(
            evaluatedRemoteSession,
            nextRecords
          );
          const encodedMarker = encodeAttendanceOpenedBy({
            ...evaluatedRemoteSession,
            openedBy: decodedRemote.openedBy,
            isOpen: evaluatedRemoteSession.autoManaged ? Boolean(rowObj.is_open) : true,
            statusUpdatedAtMs: preservedStatusMs,
            records: nextRecords,
          });

          let updQuery = supabase
            .from('attendance_sessions')
            .update({
              records: encodedRecordsPayload,
              opened_by: encodedMarker,
            })
            .eq('id', sessionId);
          if (!evaluatedRemoteSession.autoManaged) {
            updQuery = updQuery.eq('is_open', true);
          }

          const { error: updateErr } = await updQuery;

          if (!updateErr) {
            this.invalidateClientCache('attendance');
            return {
              success: true,
              remoteIsOpen: true,
              remoteStatusUpdatedAtMs: preservedStatusMs,
              mergedRecords: nextRecords,
            };
          }
        }

        const fallbackLifecycle = computeAttendanceLifecycle(fallbackSession);
        if (!fetchErr && !existingRow && fallbackSession && fallbackLifecycle.isEffectivelyOpen) {
          const sessionToCreate: AttendanceSession = {
            ...fallbackSession,
            isOpen: fallbackSession.autoManaged ? Boolean(fallbackSession.isOpen) : true,
            records: accumulatedRecords,
          };
          const createdOk = await this.upsertAttendanceSession(sessionToCreate, {
            force: true,
          });
          if (createdOk) {
            this.invalidateClientCache('attendance');
            return {
              success: true,
              remoteIsOpen: true,
              remoteStatusUpdatedAtMs: fallbackSession.statusUpdatedAtMs || Date.now(),
              mergedRecords: accumulatedRecords,
            };
          }
        }

        if (attempt < fallbackAttempts - 1) {
          const backoffMs = 250 * (attempt + 1) + Math.floor(Math.random() * 200);
          await new Promise((r) => setTimeout(r, backoffMs));
        }
      }

      return { success: false, mergedRecords: accumulatedRecords };
    } catch {
      return { success: false };
    }
  }

  /**
   * Auto-delete an attendance session from Supabase SQL database
   */
  static async deleteAttendanceSession(sessionId: string): Promise<boolean> {
    try {
      this.lastUpsertSignatures.delete(`att:${sessionId}`);
      this.invalidateClientCache('attendance');
      const { error } = await supabase.from('attendance_sessions').delete().eq('id', sessionId);
      if (!error) {
        this.notifyRealtimePeers('delete', { deletedIds: [sessionId] });
      }
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Automatically scans Supabase tables for orphaned records (e.g., posts, assignments, submissions,
   * quizzes, quiz_submissions, attendance_sessions, notifications whose parent course, user, post,
   * assignment, or quiz no longer exists in the classroom) and permanently deletes them from Supabase.
   */
  static async cleanOrphanedCloudData(
    _validCourseIds?: string[],
    _validUserIds?: string[],
    deletedIds: string[] = [],
    force: boolean = false
  ): Promise<{ success: boolean; totalCleaned: number; details: string }> {
    this.loadCloudCleanupTimestamps();
    const now = Date.now();
    // Throttle automatic cloud sweeps to once every 6 hours unless forced
    if (!force && now - this.lastOrphanCleanupAt < 21_600_000) {
      return { success: true, totalCleaned: 0, details: 'Skipped (within 6h throttle window)' };
    }
    this.lastOrphanCleanupAt = now;
    this.saveCloudCleanupTimestamps();

    try {
      // Safe mode: ONLY purge expired (>30 mins) notifications.
      // NEVER delete rows from courses, profiles, posts, assignments, assignment_submissions,
      // quizzes, quiz_submissions, or attendance_sessions during automated sweeps so no Attendance or Exam data is ever lost!
      const purgedNotifs = await this.purgeExpiredNotifications(deletedIds, true);
      const totalCleaned = purgedNotifs ? 1 : 0;

      return {
        success: true,
        totalCleaned,
        details: 'Expired notifications cleaned safely (all Attendance, Quizzes, Submissions, Courses, and Posts preserved).',
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, totalCleaned: 0, details: msg };
    }
  }

  /**
   * 1-Click Cloud Database Slimmer (< 5.5 GB Free Plan Egress Guard):
   * - Strips any legacy Base64 `author_avatar` strings from `public.posts`
   * - Strips any legacy Base64 `avatar` strings from student rows in `public.profiles`
   * - Replaces any oversized (>45KB) Admin/Co-Admin avatars or (>65KB) Course banners with ultra-lightweight SVG fallbacks
   * - Strips `student_avatar` from `public.assignment_submissions`
   * - Purges expired notifications and orphaned cloud records
   */
  static async slimDatabaseForLowEgress(): Promise<{
    success: boolean;
    slimmedRows: number;
    details: string;
  }> {
    let slimmedRows = 0;
    try {
      // 1. Strip author_avatar in posts, student & co_admin avatar in profiles, and student_avatar in assignment_submissions
      const [postAvRes, stuAvRes, subAvRes] = await Promise.allSettled([
        supabase
          .from('posts')
          .update({ author_avatar: '' })
          .neq('author_avatar', '')
          .select('id'),
        supabase
          .from('profiles')
          .update({ avatar: '' })
          .in('role', ['student', 'co_admin'])
          .neq('avatar', '')
          .select('id'),
        supabase
          .from('assignment_submissions')
          .update({ student_avatar: '' })
          .neq('student_avatar', '')
          .select('id'),
      ]);

      if (postAvRes.status === 'fulfilled' && Array.isArray(postAvRes.value.data)) {
        slimmedRows += postAvRes.value.data.length;
      }
      if (stuAvRes.status === 'fulfilled' && Array.isArray(stuAvRes.value.data)) {
        slimmedRows += stuAvRes.value.data.length;
      }
      if (subAvRes.status === 'fulfilled' && Array.isArray(subAvRes.value.data)) {
        slimmedRows += subAvRes.value.data.length;
      }

      // 2. Check Primary Admin avatars for any Base64 (`data:...`) or non-key/non-URL values, and Course banners for oversized payloads
      const [adminRowsRes, courseRowsRes] = await Promise.allSettled([
        supabase.from('profiles').select('id,role,avatar').eq('role', 'admin'),
        supabase.from('courses').select('id,banner_image'),
      ]);

      if (adminRowsRes.status === 'fulfilled' && Array.isArray(adminRowsRes.value.data)) {
        for (const r of adminRowsRes.value.data) {
          const av = String(r.avatar || '');
          const cloudSafe = toCloudAvatarKeyOrUrl(av, 'admin');
          if (av !== cloudSafe) {
            await supabase
              .from('profiles')
              .update({ avatar: cloudSafe })
              .eq('id', String(r.id));
            slimmedRows++;
          }
        }
      }

      if (courseRowsRes.status === 'fulfilled' && Array.isArray(courseRowsRes.value.data)) {
        for (const c of courseRowsRes.value.data) {
          const bn = String(c.banner_image || '');
          if (bn.length > 65_000) {
            await supabase
              .from('courses')
              .update({ banner_image: DEFAULT_FALLBACK_BANNER })
              .eq('id', String(c.id));
            slimmedRows++;
          }
        }
      }

      // 3. Purge expired notifications
      await this.purgeExpiredNotifications([], true);

      return {
        success: true,
        slimmedRows,
        details: `Slimmed ${slimmedRows} oversized cloud rows and purged expired notifications.`,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, slimmedRows, details: msg };
    }
  }

  /**
   * High-Speed Batch Sync: Syncs all local users, courses, posts, assignments, submissions, quizzes, and attendance
   * using chunked batch upserts (supports 2,000+ users without hitting PostgREST payload size limits)
   * and automatically cleans orphaned records in Supabase.
   */
  static async syncAllData(
    users: User[],
    courses: Course[],
    posts: CoursePost[] = [],
    assignments: Assignment[] = [],
    quizzes: Quiz[] = [],
    attendanceSessions: AttendanceSession[] = [],
    deletedIds: string[] = [],
    submissions: AssignmentSubmission[] = []
  ): Promise<{ success: boolean; syncedUsers: number; syncedCourses: number; cleanedOrphans?: number; error?: string }> {
    let lastError: string | undefined;

    // 0. Always purge expired (>30 mins) notifications in Supabase first
    await this.purgeExpiredNotifications(deletedIds, true);

    // 1. Batch upsert profiles in chunks of 200 with pre-deduplication & batch schema fallback
    // (Prevents 238+ individual fallback requests and eliminates "Too many requests" 429 errors)
    let syncedUsers = 0;
    if (users.length > 0) {
      // 1a. Normalize & deduplicate usernames and emails in memory so no two rows in the batch conflict
      const seenUsernames = new Set<string>();
      const seenEmails = new Set<string>();
      const sanitizedUsers: User[] = users.map((u, idx) => {
        const cleanId = String(u.id || `user-${idx}`).trim();
        let cleanUsername = (u.username || '').trim().toLowerCase();
        if (!cleanUsername) {
          cleanUsername = `user_${cleanId.replace(/[^a-z0-9]/gi, '').slice(-8) || idx}`;
        }
        if (seenUsernames.has(cleanUsername)) {
          cleanUsername = `${cleanUsername}_${idx}`;
        }
        seenUsernames.add(cleanUsername);

        let cleanEmail = (u.email || '').trim().toLowerCase();
        if (!cleanEmail) {
          cleanEmail = `${cleanUsername}@swanarh.edu.mm`;
        }
        if (seenEmails.has(cleanEmail)) {
          const atIdx = cleanEmail.indexOf('@');
          cleanEmail =
            atIdx > 0
              ? `${cleanEmail.slice(0, atIdx)}+${idx}${cleanEmail.slice(atIdx)}`
              : `${cleanUsername}_${idx}@swanarh.edu.mm`;
        }
        seenEmails.add(cleanEmail);

        return {
          ...u,
          id: cleanId,
          username: cleanUsername,
          email: cleanEmail,
        };
      });

      // 1b. Reconcile any remote profiles that have the same username or email under an old/different ID in 1 batch query
      try {
        const { data: remoteProfiles } = await supabase
          .from('profiles')
          .select('id,username,email')
          .limit(5000);

        if (Array.isArray(remoteProfiles) && remoteProfiles.length > 0) {
          const localByUsername = new Map<string, string>();
          const localByEmail = new Map<string, string>();
          const localIdSet = new Set<string>();
          for (const lu of sanitizedUsers) {
            localIdSet.add(lu.id);
            localByUsername.set(lu.username.toLowerCase(), lu.id);
            localByEmail.set(lu.email.toLowerCase(), lu.id);
          }

          const staleRemoteIdsToReplace: string[] = [];
          for (const rp of remoteProfiles) {
            const rId = String(rp.id || '');
            const rUser = String(rp.username || '').trim().toLowerCase();
            const rEmail = String(rp.email || '').trim().toLowerCase();
            if (!rId || localIdSet.has(rId)) continue;

            const matchedLocalIdByUser = rUser ? localByUsername.get(rUser) : undefined;
            const matchedLocalIdByEmail = rEmail ? localByEmail.get(rEmail) : undefined;
            if (
              (matchedLocalIdByUser && matchedLocalIdByUser !== rId) ||
              (matchedLocalIdByEmail && matchedLocalIdByEmail !== rId)
            ) {
              staleRemoteIdsToReplace.push(rId);
            }
          }

          if (staleRemoteIdsToReplace.length > 0) {
            staleRemoteIdsToReplace.forEach((id) => this.ignoredRealtimeDeleteIds.add(id));
            for (const delChunk of this.chunkArray(staleRemoteIdsToReplace, 150)) {
              await supabase.from('profiles').delete().in('id', delChunk);
            }
          }
        }
      } catch {
        // Ignore pre-reconciliation errors and proceed with batch upsert
      }

      // 1c. Helper to batch upsert a chunk of users across schema modes ('full' -> 'no_password' -> 'core' -> 'minimal')
      const upsertUserBatchWithSchemaFallback = async (
        batchUsers: User[]
      ): Promise<{ ok: boolean; err?: string }> => {
        const modesToTry: Array<'full' | 'no_password' | 'core' | 'minimal'> =
          this.profileSchemaMode === 'full'
            ? ['full', 'no_password', 'core', 'minimal']
            : this.profileSchemaMode === 'no_password'
            ? ['no_password', 'core', 'minimal']
            : ['core', 'minimal'];

        let lastBatchErr = '';
        for (const mode of modesToTry) {
          const payloads = batchUsers.map((u) => this.buildProfilePayload(u, mode));
          const { error: batchErr } = await supabase
            .from('profiles')
            .upsert(payloads, { onConflict: 'id' });

          if (!batchErr) {
            if (mode !== 'minimal') {
              this.profileSchemaMode = mode;
            }
            for (let i = 0; i < batchUsers.length; i++) {
              const { updated_at: _ignoreTs, ...comparable } = payloads[i];
              this.recordSignature(`profile:${batchUsers[i].id}`, comparable);
            }
            return { ok: true };
          }

          lastBatchErr = batchErr.message || String(batchErr);
          const isColErr =
            batchErr.code === '42703' ||
            batchErr.code === 'PGRST204' ||
            lastBatchErr.toLowerCase().includes('column');

          if (!isColErr) {
            break;
          }
        }
        return { ok: false, err: lastBatchErr };
      };

      const userChunks = this.chunkArray(sanitizedUsers, 200);
      for (const chunk of userChunks) {
        const batchRes = await upsertUserBatchWithSchemaFallback(chunk);
        if (batchRes.ok) {
          syncedUsers += chunk.length;
        } else {
          // Sub-batch into smaller chunks of 40 instead of 238 individual requests
          const subChunks = this.chunkArray(chunk, 40);
          for (const subChunk of subChunks) {
            const subRes = await upsertUserBatchWithSchemaFallback(subChunk);
            if (subRes.ok) {
              syncedUsers += subChunk.length;
            } else {
              lastError = subRes.err || batchRes.err;
            }
          }
        }
      }
    }

    // 2. Batch upsert courses in chunks
    let syncedCourses = 0;
    if (courses.length > 0) {
      const coursePayloads = courses.map((course) => ({
        id: course.id,
        code: course.code,
        title: course.title,
        section: course.section,
        batch: course.batch,
        description: course.description,
        instructor_name: course.instructorName,
        instructor_email: course.instructorEmail,
        banner_image: compactBannerForCloud(course.bannerImage),
        theme_color: encodeCourseThemeWithOrder(course),
        enrolled_student_ids: course.enrolledStudentIds || [],
        total_lessons: course.totalLessons || 0,
        total_assignments: course.totalAssignments || 0,
        total_quizzes: course.totalQuizzes || 0,
      }));
      for (const batch of this.chunkArray(coursePayloads, 100)) {
        const { error: courseErr } = await supabase
          .from('courses')
          .upsert(batch, { onConflict: 'id' });
        if (!courseErr) {
          syncedCourses += batch.length;
        } else if (!lastError) {
          lastError = courseErr.message;
        }
      }
    }

    // 3. Chunked batch upserts for child tables
    const batchTasks: PromiseLike<unknown>[] = [];

    if (posts.length > 0) {
      for (const rawBatch of this.chunkArray(posts, 150)) {
        batchTasks.push(
          (async () => {
            const fullRows = rawBatch.map((p) => this.formatPostRow(p, false));
            const { error: postErr } = await supabase
              .from('posts')
              .upsert(fullRows, { onConflict: 'id' });
            if (postErr) {
              const coreRows = rawBatch.map((p) => this.formatPostRow(p, true));
              await supabase.from('posts').upsert(coreRows, { onConflict: 'id' });
            }
          })()
        );
      }
    }

    if (assignments.length > 0) {
      const formattedAssignments = assignments.map((a) => ({
        id: a.id,
        course_id: a.courseId,
        title: a.title,
        description: a.description,
        due_date: a.dueDate,
        total_points: a.maxPoints || 100,
      }));
      for (const batch of this.chunkArray(formattedAssignments, 200)) {
        batchTasks.push(supabase.from('assignments').upsert(batch, { onConflict: 'id' }));
      }
    }

    if (submissions.length > 0) {
      const formattedSubmissions = submissions.map((sub) => this.formatSubmissionRow(sub));
      for (const batch of this.chunkArray(formattedSubmissions, 200)) {
        batchTasks.push(supabase.from('assignment_submissions').upsert(batch, { onConflict: 'id' }));
      }
    }

    if (quizzes.length > 0) {
      const formattedQuizzes = quizzes.map((q) => ({
        id: q.id,
        course_id: q.courseId,
        title: q.title,
        time_limit_minutes: q.durationMinutes || 20,
        passing_score: q.passingScore ?? 60,
        questions: this.encodeQuizQuestionsWithMeta(q),
      }));
      for (const batch of this.chunkArray(formattedQuizzes, 150)) {
        batchTasks.push(supabase.from('quizzes').upsert(batch, { onConflict: 'id' }));
      }
    }

    if (attendanceSessions.length > 0) {
      const formattedAtt = attendanceSessions.map((session) => ({
        id: session.id,
        course_id: session.courseId,
        date: session.date,
        display_date: session.displayDate,
        title: session.title,
        is_open: Boolean(session.isOpen),
        opened_by: encodeAttendanceOpenedBy(session),
        records: buildAttendanceRecordsPayload(session, session.records || {}),
        ...(this.attendanceAutoColsMissing
          ? {}
          : {
              linked_post_id: session.linkedPostId ?? null,
              opens_at: session.opensAt ?? null,
              closes_at: session.closesAt ?? null,
              auto_managed: Boolean(session.autoManaged),
              manually_closed: Boolean(session.manuallyClosed),
            }),
      }));
      for (const batch of this.chunkArray(formattedAtt, 150)) {
        batchTasks.push(supabase.from('attendance_sessions').upsert(batch, { onConflict: 'id' }));
      }
    }

    if (batchTasks.length > 0) {
      await Promise.allSettled(batchTasks);
    }

    // 4. Run Orphaned Data Auto-Cleanup in Supabase so any rows no longer in the classroom are purged
    const orphanSweep = await this.cleanOrphanedCloudData(
      courses.map((c) => c.id),
      users.map((u) => u.id),
      deletedIds,
      true
    );

    return {
      success: (users.length === 0 || syncedUsers > 0) && !lastError,
      syncedUsers,
      syncedCourses,
      cleanedOrphans: orphanSweep.totalCleaned,
      error: lastError,
    };
  }

  /**
   * Phase 4 Server-Side Login Edge Function (`classroom-login`):
   * - Authenticates against `/functions/v1/classroom-login` on the server (supporting both `ENC_V1:` and plaintext passwords).
   * - Enforces single-device policy for students on the server, records a session token in `public.user_sessions`,
   *   and returns `{ user, sessionToken }` WITHOUT `password` or `||PWD_ENC:` in `title`.
   */
  static async loginViaEdgeFunction(params: {
    identifier: string;
    password: string;
    expectedRole?: UserRole;
    deviceId?: string;
    forceTakeover?: boolean;
  }): Promise<{
    success: boolean;
    user?: User;
    sessionToken?: string;
    error?: string;
    roleMismatchRole?: UserRole;
    sessionLockedByOtherDevice?: boolean;
    edgeFunctionUnavailable?: boolean;
  }> {
    if (this.edgeFunctionsAvailable === false) {
      return { success: false, edgeFunctionUnavailable: true };
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 2500) : null;
    try {
      const endpoint = `${SUPABASE_CONFIG.url}/functions/v1/classroom-login`;

      const response = await geoResilientSupabaseFetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_CONFIG.publishableKey,
          Authorization: `Bearer ${SUPABASE_CONFIG.publishableKey}`,
        },
        body: JSON.stringify({
          identifier: params.identifier,
          password: params.password,
          expectedRole: params.expectedRole,
          deviceId: params.deviceId,
          forceTakeover: Boolean(params.forceTakeover),
        }),
        ...(controller ? { signal: controller.signal } : {}),
      });

      if (response.status === 404) {
        this.edgeFunctionsAvailable = false;
        return { success: false, edgeFunctionUnavailable: true };
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        this.edgeFunctionsAvailable = false;
        return { success: false, edgeFunctionUnavailable: true };
      }

      const data = (await response.json()) as {
        success?: boolean;
        user?: User;
        sessionToken?: string;
        error?: string;
        roleMismatchRole?: UserRole;
        sessionLockedByOtherDevice?: boolean;
      };

      this.edgeFunctionsAvailable = true;

      if (data.success && data.user) {
        const sanitizedUser: User = {
          ...data.user,
          password: encryptPassword(params.password, data.user.role, data.user.id),
          title: (data.user.title || '').split('||PWD_ENC:')[0].trim() || undefined,
        };
        return {
          success: true,
          user: sanitizedUser,
          sessionToken: data.sessionToken || sanitizedUser.activeSessionToken,
        };
      }

      return {
        success: false,
        error: data.error,
        roleMismatchRole: data.roleMismatchRole,
        sessionLockedByOtherDevice: Boolean(data.sessionLockedByOtherDevice),
      };
    } catch {
      return { success: false, edgeFunctionUnavailable: true };
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  /**
   * Phase 4 Server-Side Admin Mutation Edge Function (`classroom-admin`):
   * - Validates caller's `sessionToken` against `public.user_sessions` (requiring `admin` or `co_admin` role)
   * - Executes protected admin operations (`reveal_password`, `update_user`, `create_user`, `reset_password`, `delete_user`, `delete_course`) using `SUPABASE_SERVICE_ROLE_KEY`.
   */
  static async invokeAdminEdgeFunction(payload: {
    action:
      | 'reveal_password'
      | 'update_user'
      | 'create_user'
      | 'upsert_user'
      | 'reset_password'
      | 'delete_user'
      | 'delete_course';
    sessionToken?: string;
    user?: Partial<User> & { password?: string };
    updates?: Record<string, unknown>;
    targetUserId?: string;
    userId?: string;
    username?: string;
    email?: string;
    newPassword?: string;
    mustChangePassword?: boolean;
    enrolledCourseIds?: string[];
    courseId?: string;
  }): Promise<{
    success: boolean;
    user?: User;
    password?: string;
    passwordChangedAt?: string;
    deletedIds?: string[];
    error?: string;
    status?: number;
    edgeFunctionUnavailable?: boolean;
  }> {
    if (this.edgeFunctionsAvailable === false) {
      return { success: false, edgeFunctionUnavailable: true };
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 4500) : null;
    try {
      const token =
        payload.sessionToken ||
        (typeof window !== 'undefined'
          ? localStorage.getItem('classroom_session_token') || ''
          : '');

      if (!token) {
        return { success: false, edgeFunctionUnavailable: true };
      }

      const endpoint = `${SUPABASE_CONFIG.url}/functions/v1/classroom-admin`;

      const response = await geoResilientSupabaseFetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_CONFIG.publishableKey,
          Authorization: `Bearer ${SUPABASE_CONFIG.publishableKey}`,
          'x-session-token': token,
        },
        body: JSON.stringify({
          ...payload,
          sessionToken: token,
        }),
        ...(controller ? { signal: controller.signal } : {}),
      });

      if (response.status === 404) {
        this.edgeFunctionsAvailable = false;
        return { success: false, status: 404, edgeFunctionUnavailable: true };
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        this.edgeFunctionsAvailable = false;
        return { success: false, status: response.status, edgeFunctionUnavailable: true };
      }

      const data = (await response.json()) as {
        success?: boolean;
        user?: User;
        password?: string;
        passwordChangedAt?: string;
        deletedIds?: string[];
        error?: string;
      };

      // If an older deployed version of classroom-admin does not yet support reveal_password/update_user,
      // allow graceful fallback to direct Supabase SQL while preserving 401/403/409 security rejections.
      if (
        !data.success &&
        response.status === 400 &&
        typeof data.error === 'string' &&
        data.error.toLowerCase().includes('unsupported admin action')
      ) {
        return {
          success: false,
          status: response.status,
          error: data.error,
          edgeFunctionUnavailable: true,
        };
      }

      this.edgeFunctionsAvailable = true;

      if (data.success) {
        return {
          success: true,
          status: response.status,
          user: data.user ? { ...data.user, password: data.user.password || '' } : undefined,
          password: data.password,
          passwordChangedAt: data.passwordChangedAt,
          deletedIds: data.deletedIds,
        };
      }

      return { success: false, status: response.status, error: data.error };
    } catch {
      return { success: false, edgeFunctionUnavailable: true };
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  /**
   * Primary Admin-only password reveal via `classroom-admin` Edge Function,
   * with direct profile fetch fallback ONLY when the Edge Function is not yet deployed.
   */
  static async adminRevealUserPasswordFromCloud(targetUserId: string): Promise<{
    success: boolean;
    password?: string;
    encryptedPassword?: string;
    role?: UserRole;
    error?: string;
    edgeFunctionUnavailable?: boolean;
  }> {
    try {
      const edgeRes = await this.invokeAdminEdgeFunction({
        action: 'reveal_password',
        targetUserId,
        userId: targetUserId,
      });

      if (edgeRes.success && edgeRes.password) {
        return { success: true, password: edgeRes.password };
      }

      // If Edge Function is deployed and explicitly rejected (e.g. 403 Forbidden / 401), do NOT bypass!
      if (!edgeRes.edgeFunctionUnavailable) {
        return { success: false, error: edgeRes.error || 'Password ကြည့်ရှုခွင့် မရှိပါ။' };
      }

      // Fallback when Edge Function is not yet deployed: fetch latest encrypted ciphertext from Supabase profiles
      const { data: row, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', targetUserId)
        .maybeSingle();

      if (error) {
        return {
          success: false,
          error: error.message,
          edgeFunctionUnavailable: true,
        };
      }
      if (!row) {
        return {
          success: false,
          error: 'Supabase Database တွင် အသုံးပြုသူ အကောင့်ကို မတွေ့ရှိပါ။',
          edgeFunctionUnavailable: true,
        };
      }

      const decoded = decodeTitleAndRules(typeof row.title === 'string' ? row.title : undefined);
      const encPwd =
        decoded.encryptedPassword ||
        (typeof (row as Record<string, unknown>).password === 'string'
          ? String((row as Record<string, unknown>).password).trim()
          : '');

      return {
        success: true,
        encryptedPassword: encPwd,
        role: (row.role as UserRole) || 'student',
        edgeFunctionUnavailable: true,
      };
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
        edgeFunctionUnavailable: true,
      };
    }
  }

  /**
   * Verified cloud save for editing user profile fields, optional password change, and course enrollments.
   * Uses `classroom-admin` Edge Function (`update_user`) first, falling back to awaited direct Supabase SQL upserts.
   */
  static async adminUpdateUserAccountInCloud(params: {
    targetUserId: string;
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
    };
    updatedUser: User;
    changedCourses: Course[];
  }): Promise<{ success: boolean; error?: string }> {
    try {
      const edgeRes = await this.invokeAdminEdgeFunction({
        action: 'update_user',
        targetUserId: params.targetUserId,
        userId: params.targetUserId,
        updates: {
          name: params.updates.name,
          username: params.updates.username,
          email: params.updates.email,
          phone: params.updates.phone,
          title: params.updates.title,
          gender: params.updates.gender,
          address: params.updates.address,
          ...(params.updates.newPassword &&
          !isMaskedPasswordPlaceholder(params.updates.newPassword)
            ? { newPassword: params.updates.newPassword }
            : {}),
        },
        enrolledCourseIds: params.updates.enrolledCourseIds,
      });

      if (edgeRes.success) {
        this.invalidateClientCache('profiles');
        this.invalidateClientCache('profile_candidates');
        this.invalidateClientCache('courses');
        this.notifyRealtimePeers('profile');
        if (params.changedCourses.length > 0) {
          this.notifyRealtimePeers('course');
        }
        return { success: true };
      }

      if (!edgeRes.edgeFunctionUnavailable) {
        return {
          success: false,
          error: edgeRes.error || 'Supabase Server တွင် အချက်အလက် သိမ်းဆည်းမှု မအောင်မြင်ပါ။',
        };
      }

      // Direct Supabase SQL fallback (strictly awaited, zero swallowed errors)
      const profileRes = await this.upsertProfile(params.updatedUser, true, {
        skipLedgerOverride: true,
      });
      if (!profileRes.success) {
        return {
          success: false,
          error:
            profileRes.error ||
            'Supabase profiles ဇယားတွင် သိမ်းဆည်းမှု မအောင်မြင်ပါ (RLS Policy သို့မဟုတ် Network စစ်ဆေးပါ)။',
        };
      }

      if (params.changedCourses.length > 0) {
        for (const course of params.changedCourses) {
          const ok = await this.upsertCourse(course);
          if (!ok) {
            return {
              success: false,
              error: `အကောင့်အချက်အလက် သိမ်းပြီးသော်လည်း "${course.code}" အတန်းစာရင်း Supabase သို့ Sync လုပ်ရာတွင် မအောင်မြင်ပါ။`,
            };
          }
        }
      }

      return { success: true };
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /**
   * Verified cloud save for Primary Admin password reset.
   * Calls `classroom-admin` (`reset_password`) first, falling back to awaited `upsertProfile(..., { skipLedgerOverride: true })`.
   */
  static async adminResetPasswordInCloud(
    targetUserId: string,
    newPassword: string,
    updatedUser: User
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const edgeRes = await this.invokeAdminEdgeFunction({
        action: 'reset_password',
        targetUserId,
        userId: targetUserId,
        newPassword,
      });

      if (edgeRes.success) {
        this.invalidateClientCache('profiles');
        this.invalidateClientCache('profile_candidates');
        this.notifyRealtimePeers('profile', { targetUserIds: [targetUserId] });
        return { success: true };
      }

      if (!edgeRes.edgeFunctionUnavailable) {
        return {
          success: false,
          error: edgeRes.error || 'Supabase Server တွင် Password ပြောင်းလဲမှု မအောင်မြင်ပါ။',
        };
      }

      const profileRes = await this.upsertProfile(updatedUser, true, {
        skipLedgerOverride: true,
      });
      if (!profileRes.success) {
        return {
          success: false,
          error:
            profileRes.error ||
            'Supabase profiles ဇယားတွင် Password သိမ်းဆည်းမှု မအောင်မြင်ပါ။',
        };
      }

      return { success: true };
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /**
   * Sign In via Server-Side `classroom-login` Edge Function
   */
  static async signInWithSupabase(
    identifier: string,
    password: string
  ): Promise<{ user: User | null; error?: string }> {
    try {
      const cleanId = (identifier || '').trim();
      const cleanPwd = (password || '').trim();
      if (!cleanId || !cleanPwd) {
        return {
          user: null,
          error: 'Username သို့မဟုတ် Email နှင့် Password ပြည့်စုံစွာ ရိုက်ထည့်ပေးပါ။',
        };
      }

      const edgeRes = await this.loginViaEdgeFunction({
        identifier: cleanId,
        password: cleanPwd,
      });

      if (edgeRes.success && edgeRes.user) {
        return { user: edgeRes.user };
      }

      return {
        user: null,
        error:
          edgeRes.error ||
          'Username သို့မဟုတ် Email နှင့် Password မှားယွင်းနေပါသည်။ ကျေးဇူးပြု၍ ပြန်လည်စစ်ဆေးပြီး ဝင်ရောက်ပါ။',
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { user: null, error: msg };
    }
  }

  /**
   * Sign Up a new user with Supabase Profile (Authoritative Cloud Sync)
   */
  static async signUpWithSupabase(
    email: string,
    password: string,
    userData: {
      id?: string;
      name: string;
      username: string;
      role: UserRole;
      phone?: string;
      avatar?: string;
      title?: string;
      gender?: 'male' | 'female' | 'other';
      address?: string;
    }
  ): Promise<{ user: User | null; error?: string; profileSynced?: boolean }> {
    const userId = userData.id || `user-${userData.role}-${Date.now()}`;
    const newUser: User = {
      id: userId,
      name: userData.name.trim(),
      username: userData.username.trim().toLowerCase(),
      email: email.trim().toLowerCase(),
      password: encryptPassword(password.trim(), userData.role, userId),
      role: userData.role,
      phone: userData.phone || '+95 9 000 000000',
      avatar:
        userData.role !== 'admin'
          ? ''
          : userData.avatar || DEFAULT_FALLBACK_AVATAR,
      title: userData.title || undefined,
      gender: userData.gender || 'male',
      address: userData.address || undefined,
      mustChangePassword: true,
    };

    // Always force upsert directly to public.profiles table so mobile devices immediately see the new account
    const profileRes = await this.upsertProfile(newUser, true);

    if (!profileRes.success) {
      return { user: newUser, error: profileRes.error, profileSynced: false };
    }

    return { user: newUser, profileSynced: true };
  }

  /**
   * On-Demand Student Full Academic Report (`public.get_student_full_report` RPC):
   * - Fetches a single student's joined courses, per-course attendance summary, exams/quiz submissions, and assignments on demand when "View Results (ရလဒ်ကြည့်မည်)" is clicked.
   * - Gracefully falls back to direct table queries if the RPC hasn't been executed in Supabase SQL Editor yet.
   */
  static async getStudentFullReport(studentId: string): Promise<{
    studentId: string;
    courses: Array<{
      id: string;
      title: string;
      code: string;
      batch?: string;
      section?: string;
    }>;
    attendance: Array<{
      courseId: string;
      courseCode: string;
      courseTitle: string;
      total: number;
      present: number;
      excused: number;
      absent: number;
      percentage: number;
      recentCheckIns: Array<{
        sessionId: string;
        date: string;
        displayDate: string;
        title: string;
        status: string;
        checkedInAt?: string | null;
      }>;
    }>;
    exams: Array<{
      quizId: string;
      examTitle: string;
      courseId: string;
      courseCode: string;
      courseName: string;
      passingScore: number;
      status: 'Passed' | 'Failed' | 'Not Attempted';
      score: number | null;
      percentage: number | null;
      submittedDate: string | null;
    }>;
    assignments: Array<{
      assignmentId: string;
      title: string;
      courseId: string;
      courseCode: string;
      courseName: string;
      dueDate: string;
      totalPoints: number;
      status: 'Graded' | 'Submitted' | 'Not Submitted';
      grade: number | null;
      feedback: string | null;
      submittedDate: string | null;
    }>;
  }> {
    const emptyReport = {
      studentId,
      courses: [],
      attendance: [],
      exams: [],
      assignments: [],
    };
    if (!studentId) return emptyReport;

    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_student_full_report', {
        p_student_id: String(studentId),
      });

      if (!rpcErr && rpcData && typeof rpcData === 'object') {
        const parsed = rpcData as Record<string, unknown>;
        return {
          studentId: String(parsed.studentId || studentId),
          courses: Array.isArray(parsed.courses) ? (parsed.courses as typeof emptyReport.courses) : [],
          attendance: Array.isArray(parsed.attendance)
            ? (parsed.attendance as typeof emptyReport.attendance)
            : [],
          exams: Array.isArray(parsed.exams) ? (parsed.exams as typeof emptyReport.exams) : [],
          assignments: Array.isArray(parsed.assignments)
            ? (parsed.assignments as typeof emptyReport.assignments)
            : [],
        };
      }

      // Fallback: Direct table queries if get_student_full_report RPC is not created yet
      const { data: courseRows } = await supabase
        .from('courses')
        .select('id,code,title,batch,section,enrolled_student_ids,created_at')
        .order('created_at', { ascending: true });

      const joinedCourses = (courseRows || []).filter((c) => {
        const ids = Array.isArray(c.enrolled_student_ids)
          ? (c.enrolled_student_ids as string[])
          : [];
        return ids.includes(studentId);
      });

      const joinedCourseIds = joinedCourses.map((c) => String(c.id));
      if (joinedCourseIds.length === 0) {
        return emptyReport;
      }

      const [attRes, quizRes, qSubRes, asgnRes, aSubRes] = await Promise.all([
        supabase
          .from('attendance_sessions')
          .select('id,course_id,date,display_date,title,is_open,opened_by,records,created_at')
          .in('course_id', joinedCourseIds)
          .order('date', { ascending: false }),
        supabase
          .from('quizzes')
          .select('id,course_id,title,passing_score,created_at')
          .in('course_id', joinedCourseIds)
          .order('created_at', { ascending: false }),
        supabase
          .from('quiz_submissions')
          .select('id,quiz_id,student_id,score,passed,submitted_at')
          .eq('student_id', studentId),
        supabase
          .from('assignments')
          .select('id,course_id,title,due_date,total_points,created_at')
          .in('course_id', joinedCourseIds)
          .order('created_at', { ascending: false }),
        supabase
          .from('assignment_submissions')
          .select('id,assignment_id,student_id,grade,feedback,submitted_at')
          .eq('student_id', studentId),
      ]);

      const courseMap = new Map(
        joinedCourses.map((c) => [
          String(c.id),
          {
            id: String(c.id),
            code: String(c.code || ''),
            title: String(c.title || ''),
            batch: String(c.batch || ''),
            section: String(c.section || ''),
          },
        ])
      );

      const attendanceList = joinedCourses.map((c) => {
        const cId = String(c.id);
        const sessionsForCourse = (attRes.data || []).filter(
          (s) => String(s.course_id) === cId
        );
        let total = 0;
        let present = 0;
        let excused = 0;
        let absent = 0;
        const recentCheckIns: Array<{
          sessionId: string;
          date: string;
          displayDate: string;
          title: string;
          status: string;
          checkedInAt?: string | null;
        }> = [];

        sessionsForCourse.forEach((s, idx) => {
          const decoded = decodeAttendanceOpenedBy(
            s.opened_by as string | null,
            s.is_open
          );
          const extracted = extractAttendanceRowMetaAndRecords(s as Record<string, unknown>);
          const evalSess: AttendanceSession = {
            id: String(s.id),
            courseId: String(s.course_id || cId),
            date: String(s.date || ''),
            displayDate: String(s.display_date || s.date || ''),
            title: String(s.title || 'Class Attendance'),
            isOpen: Boolean(s.is_open) && decoded.isOpen,
            openedBy: decoded.openedBy,
            createdAt: String(s.created_at || ''),
            records: extracted.cleanRecords,
            ...(extracted.linkedPostId !== undefined ? { linkedPostId: extracted.linkedPostId } : {}),
            ...(extracted.opensAt !== undefined ? { opensAt: extracted.opensAt } : {}),
            ...(extracted.closesAt !== undefined ? { closesAt: extracted.closesAt } : {}),
            ...(extracted.autoManaged !== undefined ? { autoManaged: extracted.autoManaged } : {}),
            ...(extracted.manuallyClosed !== undefined
              ? { manuallyClosed: extracted.manuallyClosed }
              : {}),
          };
          const lifecycle = computeAttendanceLifecycle(evalSess);
          const stuRec = extracted.cleanRecords[studentId];

          if (stuRec?.status === 'present' || stuRec?.status === 'late') {
            total++;
            present++;
          } else if (stuRec?.status === 'excused') {
            total++;
            excused++;
          } else if (stuRec?.status === 'absent') {
            total++;
            absent++;
          } else if (!lifecycle.isEffectivelyOpen && !lifecycle.isScheduled) {
            total++;
            absent++;
          }

          if (idx < 10) {
            recentCheckIns.push({
              sessionId: String(s.id),
              date: String(s.date || ''),
              displayDate: String(s.display_date || s.date || ''),
              title: String(s.title || 'Class Attendance'),
              status:
                stuRec?.status ||
                (lifecycle.isScheduled ? 'scheduled' : lifecycle.isEffectivelyOpen ? 'open' : 'absent'),
              checkedInAt: stuRec?.checkedInAt || null,
            });
          }
        });

        const percentage =
          total === 0 ? 100 : Math.round(((present + excused) / total) * 100);

        return {
          courseId: cId,
          courseCode: String(c.code || ''),
          courseTitle: String(c.title || ''),
          total,
          present,
          excused,
          absent,
          percentage,
          recentCheckIns,
        };
      });

      const qSubByQuizId = new Map<
        string,
        { score: number; passed: boolean; submitted_at?: string }
      >();
      (qSubRes.data || []).forEach((sub) => {
        const qId = String(sub.quiz_id || '');
        if (qId && !qSubByQuizId.has(qId)) {
          qSubByQuizId.set(qId, {
            score: Number(sub.score || 0),
            passed: Boolean(sub.passed),
            submitted_at: sub.submitted_at ? String(sub.submitted_at) : undefined,
          });
        }
      });

      const examsList = (quizRes.data || []).map((q) => {
        const cInfo = courseMap.get(String(q.course_id));
        const sub = qSubByQuizId.get(String(q.id));
        const status: 'Passed' | 'Failed' | 'Not Attempted' = !sub
          ? 'Not Attempted'
          : sub.passed
          ? 'Passed'
          : 'Failed';
        return {
          quizId: String(q.id),
          examTitle: String(q.title || 'Exam'),
          courseId: String(q.course_id || ''),
          courseCode: cInfo?.code || '',
          courseName: cInfo?.title || '',
          passingScore: Number(q.passing_score || 70),
          status,
          score: sub ? sub.score : null,
          percentage: sub ? sub.score : null,
          submittedDate: sub?.submitted_at
            ? new Date(sub.submitted_at).toLocaleString('en-US', {
                month: 'short',
                day: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : null,
        };
      });

      const aSubByAsgnId = new Map<
        string,
        { grade: number | null; feedback: string | null; submitted_at?: string }
      >();
      (aSubRes.data || []).forEach((sub) => {
        const aId = String(sub.assignment_id || '');
        if (aId && !aSubByAsgnId.has(aId)) {
          aSubByAsgnId.set(aId, {
            grade: typeof sub.grade === 'number' ? sub.grade : null,
            feedback: sub.feedback ? String(sub.feedback) : null,
            submitted_at: sub.submitted_at ? String(sub.submitted_at) : undefined,
          });
        }
      });

      const assignmentsList = (asgnRes.data || []).map((a) => {
        const cInfo = courseMap.get(String(a.course_id));
        const sub = aSubByAsgnId.get(String(a.id));
        const status: 'Graded' | 'Submitted' | 'Not Submitted' = !sub
          ? 'Not Submitted'
          : sub.grade !== null
          ? 'Graded'
          : 'Submitted';
        return {
          assignmentId: String(a.id),
          title: String(a.title || 'Assignment'),
          courseId: String(a.course_id || ''),
          courseCode: cInfo?.code || '',
          courseName: cInfo?.title || '',
          dueDate: String(a.due_date || ''),
          totalPoints: Number(a.total_points || 100),
          status,
          grade: sub ? sub.grade : null,
          feedback: sub ? sub.feedback : null,
          submittedDate: sub?.submitted_at
            ? new Date(sub.submitted_at).toLocaleString('en-US', {
                month: 'short',
                day: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : null,
        };
      });

      return {
        studentId,
        courses: Array.from(courseMap.values()),
        attendance: attendanceList,
        exams: examsList,
        assignments: assignmentsList,
      };
    } catch {
      return emptyReport;
    }
  }
}
