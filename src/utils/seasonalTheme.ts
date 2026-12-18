import { useEffect, useState } from 'react';

export type SeasonalThemeId =
  | 'winter_snow'
  | 'new_year'
  | 'thingyan'
  | 'lantern_festival'
  | 'default';

export interface MyanmarLunarFestivalWindow {
  /** Human-readable festival name (e.g., Thadingyut or Tazaungdaing) */
  name: string;
  /** Burmese greeting badge label shown on the Dashboard banner */
  badgeLabel: string;
  /** Inclusive start date in MMT (YYYY-MM-DD) */
  startDate: string;
  /** Inclusive end date in MMT (YYYY-MM-DD) */
  endDate: string;
}

/**
 * ============================================================================
 * CONFIGURABLE MYANMAR LUNAR FESTIVAL WINDOWS (Asia/Yangon — MMT, UTC+06:30)
 * ============================================================================
 * Edit or append future years' Thadingyut & Tazaungdaing full-moon windows
 * here — zero database or backend changes required.
 */
export const MYANMAR_LUNAR_FESTIVAL_WINDOWS: MyanmarLunarFestivalWindow[] = [
  // 2025
  {
    name: 'Thadingyut 2025',
    badgeLabel: '🏮 သီတင်းကျွတ် မီးထွန်းပွဲတော်',
    startDate: '2025-10-04',
    endDate: '2025-10-08',
  },
  {
    name: 'Tazaungdaing 2025',
    badgeLabel: '🏮 တန်ဆောင်တိုင် မီးထွန်းပွဲတော်',
    startDate: '2025-11-02',
    endDate: '2025-11-06',
  },
  // 2026
  {
    name: 'Thadingyut 2026',
    badgeLabel: '🏮 သီတင်းကျွတ် မီးထွန်းပွဲတော်',
    startDate: '2026-10-24',
    endDate: '2026-10-28',
  },
  {
    name: 'Tazaungdaing 2026',
    badgeLabel: '🏮 တန်ဆောင်တိုင် မီးထွန်းပွဲတော်',
    startDate: '2026-11-22',
    endDate: '2026-11-26',
  },
  // 2027
  {
    name: 'Thadingyut 2027',
    badgeLabel: '🏮 သီတင်းကျွတ် မီးထွန်းပွဲတော်',
    startDate: '2027-10-13',
    endDate: '2027-10-17',
  },
  {
    name: 'Tazaungdaing 2027',
    badgeLabel: '🏮 တန်ဆောင်တိုင် မီးထွန်းပွဲတော်',
    startDate: '2027-11-11',
    endDate: '2027-11-15',
  },
  // 2028
  {
    name: 'Thadingyut 2028',
    badgeLabel: '🏮 သီတင်းကျွတ် မီးထွန်းပွဲတော်',
    startDate: '2028-10-01',
    endDate: '2028-10-05',
  },
  {
    name: 'Tazaungdaing 2028',
    badgeLabel: '🏮 တန်ဆောင်တိုင် မီးထွန်းပွဲတော်',
    startDate: '2028-10-30',
    endDate: '2028-11-03',
  },
];

export interface ActiveSeasonalTheme {
  id: SeasonalThemeId;
  /** Icon emoji shown in the unobtrusive Navbar toggle button */
  toggleIcon: string;
  /** Short badge text shown on the Dashboard welcome banner (when applicable) */
  bannerBadge?: string;
  /** Dismissible top greeting banner text for New Year */
  greetingStrip?: string;
  /** Whether this theme came from ?previewSeason=... URL override */
  isPreviewOverride: boolean;
}

export const SEASONAL_EFFECTS_STORAGE_KEY = 'swanarh_seasonal_effects_enabled';
export const SEASONAL_PREF_CHANGED_EVENT = 'swanarh-seasonal-pref-changed';
const SEASONAL_FOCUS_CHANGED_EVENT = 'swanarh-seasonal-focus-changed';

const VALID_PREVIEW_THEMES = new Set<SeasonalThemeId>([
  'winter_snow',
  'new_year',
  'thingyan',
  'lantern_festival',
  'default',
]);

/**
 * Computes YYYY, MM, DD in Myanmar Standard Time (Asia/Yangon, UTC+06:30).
 */
export function getMyanmarDateParts(now: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  isoDate: string;
} {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Yangon',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(now);
    const year = Number(parts.find((p) => p.type === 'year')?.value);
    const month = Number(parts.find((p) => p.type === 'month')?.value);
    const day = Number(parts.find((p) => p.type === 'day')?.value);
    if (
      Number.isFinite(year) &&
      Number.isFinite(month) &&
      Number.isFinite(day) &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31
    ) {
      const mm = String(month).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      return { year, month, day, isoDate: `${year}-${mm}-${dd}` };
    }
  } catch {
    // Fallback to deterministic UTC+06:30 arithmetic below
  }

  const mmtDate = new Date(now.getTime() + 6.5 * 60 * 60 * 1000);
  const year = mmtDate.getUTCFullYear();
  const month = mmtDate.getUTCMonth() + 1;
  const day = mmtDate.getUTCDate();
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return { year, month, day, isoDate: `${year}-${mm}-${dd}` };
}

function readPreviewSeasonParam(): SeasonalThemeId | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('previewSeason')?.trim() as SeasonalThemeId | undefined;
    if (raw && VALID_PREVIEW_THEMES.has(raw)) {
      return raw;
    }
  } catch {
    // ignore malformed URL
  }
  return null;
}

function buildThemeConfig(
  id: SeasonalThemeId,
  isPreviewOverride: boolean,
  lanternLabel?: string
): ActiveSeasonalTheme {
  switch (id) {
    case 'winter_snow':
      return {
        id: 'winter_snow',
        toggleIcon: '❄️',
        bannerBadge: '❄️ Happy December',
        isPreviewOverride,
      };
    case 'new_year':
      return {
        id: 'new_year',
        toggleIcon: '✨',
        bannerBadge: '✨ Happy New Year',
        greetingStrip: '✨ နှစ်သစ်မှာ ပျော်ရွှင်အောင်မြင်ပါစေ — Happy New Year!',
        isPreviewOverride,
      };
    case 'thingyan':
      return {
        id: 'thingyan',
        toggleIcon: '🌼',
        bannerBadge: '🌼 မင်္ဂလာနှစ်သစ် သင်္ကြန်အခါသမယ',
        isPreviewOverride,
      };
    case 'lantern_festival':
      return {
        id: 'lantern_festival',
        toggleIcon: '🏮',
        bannerBadge: lanternLabel || '🏮 မီးထွန်းပွဲတော် အခါသမယ',
        isPreviewOverride,
      };
    default:
      return {
        id: 'default',
        toggleIcon: '',
        isPreviewOverride,
      };
  }
}

/**
 * Evaluates the active seasonal theme in Asia/Yangon (MMT, UTC+06:30),
 * honoring an optional `?previewSeason=...` URL query override.
 */
export function getActiveSeasonalTheme(now: Date = new Date()): ActiveSeasonalTheme {
  const preview = readPreviewSeasonParam();
  if (preview) {
    return buildThemeConfig(preview, true);
  }

  const { month, day, isoDate } = getMyanmarDateParts(now);

  // 1. Winter Snow: Dec 1 – Dec 31
  if (month === 12) {
    return buildThemeConfig('winter_snow', false);
  }

  // 2. New Year: Jan 1 – Jan 7
  if (month === 1 && day >= 1 && day <= 7) {
    return buildThemeConfig('new_year', false);
  }

  // 3. Thingyan: Apr 10 – Apr 20
  if (month === 4 && day >= 10 && day <= 20) {
    return buildThemeConfig('thingyan', false);
  }

  // 4. Lantern Festival (Thadingyut & Tazaungdaing configurable MMT date windows)
  const matchedLunar = MYANMAR_LUNAR_FESTIVAL_WINDOWS.find(
    (w) => isoDate >= w.startDate && isoDate <= w.endDate
  );
  if (matchedLunar) {
    return buildThemeConfig('lantern_festival', false, matchedLunar.badgeLabel);
  }

  // 5. Default: standard clean bright classroom UI
  return buildThemeConfig('default', false);
}

/**
 * Reads user preference for seasonal animations from localStorage.
 * Defaults to `true` (ON) when not yet explicitly toggled off.
 */
export function getSeasonalEffectsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SEASONAL_EFFECTS_STORAGE_KEY);
    if (raw === 'false' || raw === '0') return false;
    return true;
  } catch {
    return true;
  }
}

export function setSeasonalEffectsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SEASONAL_EFFECTS_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota/private mode errors
  }
  window.dispatchEvent(
    new CustomEvent(SEASONAL_PREF_CHANGED_EVENT, { detail: { enabled } })
  );
}

/* ============================================================================
 * FOCUS-VIEW AUTO-PAUSE REGISTRY (Exams, Answer Sheets, Library Readers)
 * ============================================================================ */
const activeFocusPauseLocks = new Set<string>();

export function setSeasonalFocusPauseLock(lockId: string, active: boolean): void {
  const hadLock = activeFocusPauseLocks.has(lockId);
  if (active && !hadLock) {
    activeFocusPauseLocks.add(lockId);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SEASONAL_FOCUS_CHANGED_EVENT));
    }
  } else if (!active && hadLock) {
    activeFocusPauseLocks.delete(lockId);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SEASONAL_FOCUS_CHANGED_EVENT));
    }
  }
}

export function isSeasonalFocusPaused(): boolean {
  return activeFocusPauseLocks.size > 0;
}

export function subscribeSeasonalFocusPause(callback: (paused: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => callback(activeFocusPauseLocks.size > 0);
  window.addEventListener(SEASONAL_FOCUS_CHANGED_EVENT, handler);
  return () => window.removeEventListener(SEASONAL_FOCUS_CHANGED_EVENT, handler);
}

/**
 * React hook for focus views (Exam taker, Answer Sheet viewer, Library eBook/Note reader)
 * to automatically pause and hide seasonal ambient particles while active.
 */
export function useSeasonalFocusPause(lockId: string, active: boolean): void {
  useEffect(() => {
    setSeasonalFocusPauseLock(lockId, active);
    return () => {
      setSeasonalFocusPauseLock(lockId, false);
    };
  }, [lockId, active]);
}

/**
 * Reactive React hook providing the active MMT seasonal theme config and
 * the user's persisted toggle state across Navbar, LoginView, and CourseDetail.
 */
export function useSeasonalThemeState(): {
  theme: ActiveSeasonalTheme;
  effectsEnabled: boolean;
  toggleEffects: () => void;
} {
  const [theme, setTheme] = useState<ActiveSeasonalTheme>(() => getActiveSeasonalTheme());
  const [effectsEnabled, setEffectsEnabled] = useState<boolean>(() => getSeasonalEffectsEnabled());

  useEffect(() => {
    const syncSeason = () => setTheme(getActiveSeasonalTheme());
    const onPrefChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ enabled?: boolean }>)?.detail;
      if (typeof detail?.enabled === 'boolean') {
        setEffectsEnabled(detail.enabled);
      } else {
        setEffectsEnabled(getSeasonalEffectsEnabled());
      }
    };

    const timer = window.setInterval(syncSeason, 60 * 60 * 1000);
    window.addEventListener('popstate', syncSeason);
    window.addEventListener(SEASONAL_PREF_CHANGED_EVENT, onPrefChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('popstate', syncSeason);
      window.removeEventListener(SEASONAL_PREF_CHANGED_EVENT, onPrefChange);
    };
  }, []);

  const toggleEffects = () => {
    const next = !effectsEnabled;
    setEffectsEnabled(next);
    setSeasonalEffectsEnabled(next);
  };

  return { theme, effectsEnabled, toggleEffects };
}

