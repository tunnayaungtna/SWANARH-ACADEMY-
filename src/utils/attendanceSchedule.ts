import { AttendanceSession } from '../types/classroom';

export const MMT_TIMEZONE = 'Asia/Yangon';
export const MMT_UTC_OFFSET = '+06:30';
export const DEFAULT_AUTO_ATTENDANCE_DURATION_MINUTES = 180;

export const AUTO_ATTENDANCE_DURATION_PRESETS: ReadonlyArray<{
  minutes: number;
  label: string;
}> = [
  { minutes: 60, label: '1 hr' },
  { minutes: 120, label: '2 hrs' },
  { minutes: 180, label: '3 hrs' },
  { minutes: 240, label: '4 hrs' },
];

// Lightweight server-clock offset (serverNowMs - localDateNowMs) updated from Supabase NOW()
let serverClockOffsetMs = 0;

export function setServerClockOffsetFromIso(serverNowIso?: string | null): void {
  if (!serverNowIso) return;
  const parsed = Date.parse(serverNowIso);
  if (!Number.isFinite(parsed)) return;
  serverClockOffsetMs = parsed - Date.now();
}

export function getServerSyncedNowMs(): number {
  return Date.now() + serverClockOffsetMs;
}

/**
 * Strictly interprets a calendar date (YYYY-MM-DD) and time (HH:mm) as Myanmar Time (UTC+06:30),
 * regardless of the user's device timezone, and returns a UTC ISO-8601 TIMESTAMPTZ string.
 */
export function mmtDateTimeToUtcIso(dateYmd: string, timeHm: string): string | null {
  const cleanDate = (dateYmd || '').trim();
  const cleanTime = (timeHm || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return null;
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(cleanTime)) return null;
  const normalizedTime = cleanTime.length === 5 ? `${cleanTime}:00` : cleanTime;
  const parsed = new Date(`${cleanDate}T${normalizedTime}${MMT_UTC_OFFSET}`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function addMinutesToUtcIso(iso: string, minutes: number): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + Math.round(minutes) * 60_000).toISOString();
}

export function getDurationMinutesBetween(opensAtIso?: string, closesAtIso?: string): number {
  if (!opensAtIso || !closesAtIso) return DEFAULT_AUTO_ATTENDANCE_DURATION_MINUTES;
  const startMs = Date.parse(opensAtIso);
  const endMs = Date.parse(closesAtIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return DEFAULT_AUTO_ATTENDANCE_DURATION_MINUTES;
  }
  return Math.max(15, Math.round((endMs - startMs) / 60_000));
}

export interface MmtFormattedParts {
  date: string; // YYYY-MM-DD in Asia/Yangon
  time: string; // HH:mm (24h) in Asia/Yangon
  displayDate: string; // e.g., Dec 15, 2026
  displayTime: string; // e.g., 8:00 PM
  fullMmt: string; // e.g., Dec 15, 2026 · 8:00 PM MMT
  shortMmt: string; // e.g., Dec 15, 8:00 PM MMT
}

/**
 * Formats any UTC ISO timestamp strictly in Myanmar Time (Asia/Yangon, UTC+06:30)
 * regardless of the viewer's device timezone.
 */
export function utcIsoToMmtParts(iso: string): MmtFormattedParts | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);

  const dateYmd = new Intl.DateTimeFormat('en-CA', {
    timeZone: MMT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);

  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: MMT_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const hh = timeParts.find((p) => p.type === 'hour')?.value || '00';
  const mm = timeParts.find((p) => p.type === 'minute')?.value || '00';
  const timeHm = `${hh === '24' ? '00' : hh}:${mm}`;

  const displayDate = new Intl.DateTimeFormat('en-US', {
    timeZone: MMT_TIMEZONE,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(d);

  const shortDate = new Intl.DateTimeFormat('en-US', {
    timeZone: MMT_TIMEZONE,
    month: 'short',
    day: 'numeric',
  }).format(d);

  const displayTime = new Intl.DateTimeFormat('en-US', {
    timeZone: MMT_TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);

  return {
    date: dateYmd,
    time: timeHm,
    displayDate,
    displayTime,
    fullMmt: `${displayDate} · ${displayTime} MMT`,
    shortMmt: `${shortDate}, ${displayTime} MMT`,
  };
}

/**
 * Returns default MMT date & time strings for initializing the Auto-Attendance picker
 * (current Myanmar Time, cleanly rounded to the nearest minute).
 */
export function getDefaultMmtStartInputs(nowMs: number = getServerSyncedNowMs()): {
  date: string;
  time: string;
} {
  const parts = utcIsoToMmtParts(new Date(nowMs).toISOString());
  if (parts) {
    return { date: parts.date, time: parts.time };
  }
  return { date: new Date().toISOString().slice(0, 10), time: '19:00' };
}

/**
 * Detects whether a post text / link field contains a Zoom meeting URL (`zoom.us`).
 */
export function hasZoomUrl(text: string): boolean {
  if (!text) return false;
  return /(?:https?:\/\/)?(?:[a-z0-9-]+\.)?zoom\.us(?:\/|\b)/i.test(text);
}

export type AttendanceLifecycleState = 'scheduled' | 'open' | 'closed';

export interface AttendanceLifecycle {
  isAutoManaged: boolean;
  state: AttendanceLifecycleState;
  isEffectivelyOpen: boolean;
  isScheduled: boolean;
  isAutoClosed: boolean;
  isManuallyClosed: boolean;
  opensAtMs?: number;
  closesAtMs?: number;
  opensAtMmt?: string;
  closesAtMmt?: string;
  opensShortMmt?: string;
  closesShortMmt?: string;
  closesTimeMmt?: string;
}

/**
 * Single authoritative lifecycle evaluator shared across Post Cards, Attendance Tab,
 * student stats, and local check-in gating.
 */
export function computeAttendanceLifecycle(
  session: AttendanceSession | undefined | null,
  nowMs: number = getServerSyncedNowMs()
): AttendanceLifecycle {
  if (!session) {
    return {
      isAutoManaged: false,
      state: 'closed',
      isEffectivelyOpen: false,
      isScheduled: false,
      isAutoClosed: false,
      isManuallyClosed: false,
    };
  }

  const isAuto = Boolean(session.autoManaged && session.opensAt && session.closesAt);
  if (!isAuto) {
    const open = Boolean(session.isOpen);
    return {
      isAutoManaged: false,
      state: open ? 'open' : 'closed',
      isEffectivelyOpen: open,
      isScheduled: false,
      isAutoClosed: false,
      isManuallyClosed: !open,
    };
  }

  const opensAtMs = Date.parse(session.opensAt!);
  const closesAtMs = Date.parse(session.closesAt!);
  const opensParts = utcIsoToMmtParts(session.opensAt!);
  const closesParts = utcIsoToMmtParts(session.closesAt!);

  if (!Number.isFinite(opensAtMs) || !Number.isFinite(closesAtMs)) {
    const open = Boolean(session.isOpen) && !session.manuallyClosed;
    return {
      isAutoManaged: true,
      state: open ? 'open' : 'closed',
      isEffectivelyOpen: open,
      isScheduled: false,
      isAutoClosed: false,
      isManuallyClosed: Boolean(session.manuallyClosed),
    };
  }

  const manuallyClosed = Boolean(session.manuallyClosed);
  let state: AttendanceLifecycleState;
  let isAutoClosed = false;

  if (manuallyClosed) {
    state = 'closed';
  } else if (nowMs > closesAtMs) {
    state = 'closed';
    isAutoClosed = true;
  } else if (nowMs < opensAtMs) {
    state = 'scheduled';
  } else {
    state = 'open';
  }

  return {
    isAutoManaged: true,
    state,
    isEffectivelyOpen: state === 'open',
    isScheduled: state === 'scheduled',
    isAutoClosed,
    isManuallyClosed: manuallyClosed,
    opensAtMs,
    closesAtMs,
    opensAtMmt: opensParts?.fullMmt,
    closesAtMmt: closesParts?.fullMmt,
    opensShortMmt: opensParts?.shortMmt,
    closesShortMmt: closesParts?.shortMmt,
    closesTimeMmt: closesParts ? `${closesParts.displayTime} MMT` : undefined,
  };
}
