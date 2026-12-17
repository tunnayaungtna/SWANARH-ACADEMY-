import { Course, CoursePost, LibraryItem, LibraryItemType, User } from '../types/classroom';
import { ClassroomDB } from '../services/storage';

export const LIBRARY_READS_UPDATED_EVENT = 'swanarh-library-reads-updated';
export const LIBRARY_UNREAD_WINDOW_DAYS = 14;

export const LIBRARY_TOPIC_PRESETS = [
  'General',
  'Essay',
  'Grammar',
  'Vocabulary',
  'Exam Prep',
  'Reading',
  'Listening',
  'Speaking',
] as const;

/**
 * Auto-clean raw file-style titles for crisp bookshelf display:
 * - Strips accidental trailing .pdf/.epub/.docx extensions
 * - Converts underscores (_) to clean spaces
 * - Collapses extra whitespace
 */
export function cleanLibraryDisplayTitle(raw: string): string {
  const base = String(raw || '')
    .trim()
    .replace(/\.(pdf|epub|docx?|txt)$/i, '')
    .replace(/_+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return base || String(raw || '').trim();
}

/**
 * Strip HTML markup and decode common entities to produce clean plain-text excerpts.
 */
export function stripHtmlToPlainText(htmlOrText: string): string {
  if (!htmlOrText) return '';
  return htmlOrText
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6])[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Estimate reading time in minutes (calibrated for both Myanmar and English scripts).
 */
export function estimateReadingTimeMinutes(htmlOrText: string): number {
  const plain = stripHtmlToPlainText(htmlOrText);
  if (!plain) return 1;
  const wordCount = plain.split(/\s+/).filter(Boolean).length;
  const charCount = plain.length;
  const byWords = wordCount / 180;
  const byChars = charCount / 720;
  return Math.max(1, Math.round(Math.max(byWords, byChars)));
}

function getReadsStorageKey(studentId: string): string {
  return `swanarh_library_reads_${studentId}`;
}

export function getStudentReadLibraryMap(studentId: string): Record<string, number> {
  if (!studentId || typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(getReadsStorageKey(studentId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function isLibraryItemReadByStudent(studentId: string, itemId: string): boolean {
  if (!studentId || !itemId) return false;
  const map = getStudentReadLibraryMap(studentId);
  return Boolean(map[itemId]);
}

export function markLibraryItemRead(studentId: string, itemId: string): void {
  if (!studentId || !itemId || typeof window === 'undefined') return;
  try {
    const map = getStudentReadLibraryMap(studentId);
    if (map[itemId]) return;
    map[itemId] = Date.now();
    window.localStorage.setItem(getReadsStorageKey(studentId), JSON.stringify(map));
    window.dispatchEvent(
      new CustomEvent(LIBRARY_READS_UPDATED_EVENT, {
        detail: { studentId, itemId },
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function isLibraryItemRecent(
  item: Pick<LibraryItem, 'createdAtMs' | 'createdAt'>,
  windowDays: number = LIBRARY_UNREAD_WINDOW_DAYS
): boolean {
  const cutoffMs = Date.now() - windowDays * 24 * 60 * 60 * 1000;
  if (typeof item.createdAtMs === 'number' && item.createdAtMs > 0) {
    return item.createdAtMs >= cutoffMs;
  }
  if (item.createdAt) {
    const parsed = Date.parse(item.createdAt);
    if (!Number.isNaN(parsed)) {
      return parsed >= cutoffMs;
    }
  }
  return false;
}

/**
 * Returns whether a specific LibraryItem should display a "NEW" unread indicator for the current user.
 * Strictly respects eligibility (`isAllowed`) and student-only read state.
 */
export function isLibraryItemUnreadForStudent(
  user: User,
  item: LibraryItem,
  isAllowed: boolean,
  windowDays: number = LIBRARY_UNREAD_WINDOW_DAYS
): boolean {
  if (user.role !== 'student') return false;
  if (!isAllowed) return false;
  if (item.itemType !== 'ebook' && item.itemType !== 'long_note') return false;
  if (!isLibraryItemRecent(item, windowDays)) return false;
  return !isLibraryItemReadByStudent(user.id, item.id);
}

/**
 * Computes eligible unread eBooks & Long-Form Notes for a student.
 * Strictly reuses `ClassroomDB.evaluateLibraryItemAccess` AND course enrollment targeting
 * so restricted/ineligible students NEVER see leaked notifications or counts.
 */
export function getEligibleUnreadLibraryItems(
  user: User,
  courseId?: string,
  windowDays: number = LIBRARY_UNREAD_WINDOW_DAYS
): LibraryItem[] {
  if (!user || user.role !== 'student') return [];

  const allStudentCourses = ClassroomDB.getCourses(user);
  const enrolledCourseIds = new Set(allStudentCourses.map((c) => c.id));
  const readMap = getStudentReadLibraryMap(user.id);
  const items = ClassroomDB.getLibraryItems(courseId);

  const seen = new Set<string>();
  const unread: LibraryItem[] = [];

  for (const item of items) {
    if (!item || !item.id || seen.has(item.id)) continue;
    if (item.itemType !== 'ebook' && item.itemType !== 'long_note') continue;
    if (readMap[item.id]) continue;
    if (!isLibraryItemRecent(item, windowDays)) continue;

    // Enforce strict course targeting when viewing globally or per-course
    const allowedIds = item.accessRules?.allowedCourseIds || [];
    const blockedIds = item.accessRules?.blockedCourseIds || [];

    if (courseId) {
      if (blockedIds.includes(courseId)) continue;
      if (allowedIds.length > 0 && !allowedIds.includes(courseId)) continue;
    } else {
      // Global view: item must target at least one of the student's enrolled courses (or be global & not blocked)
      if (allowedIds.length > 0) {
        if (!allowedIds.some((id) => enrolledCourseIds.has(id))) continue;
      } else if (item.courseId && item.courseId !== 'GLOBAL_LIBRARY') {
        if (!enrolledCourseIds.has(item.courseId)) continue;
      }
    }

    const evalCourseId =
      courseId ||
      (item.courseId && item.courseId !== 'GLOBAL_LIBRARY'
        ? item.courseId
        : allStudentCourses[0]?.id || 'GLOBAL_LIBRARY');

    const access = ClassroomDB.evaluateLibraryItemAccess(
      evalCourseId,
      user,
      item.accessRules,
      item.itemType
    );

    if (!access.allowed) continue;

    seen.add(item.id);
    unread.push(item);
  }

  return unread.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
}

/**
 * Resolve which Course(s) should receive an auto-posted Stream announcement when an eBook or Long-Form Note is saved.
 */
export function resolveNotificationTargetCourses(
  item: LibraryItem,
  activeCourse: Course,
  allCourses: Course[]
): Course[] {
  const blockedSet = new Set(item.accessRules?.blockedCourseIds || []);
  const allowedIds = item.accessRules?.allowedCourseIds || [];

  if (allowedIds.length > 0) {
    return allCourses.filter((c) => allowedIds.includes(c.id) && !blockedSet.has(c.id));
  }

  if (activeCourse.id && activeCourse.id !== 'GLOBAL_LIBRARY') {
    const matched = allCourses.find((c) => c.id === activeCourse.id) || activeCourse;
    return blockedSet.has(matched.id) ? [] : [matched];
  }

  return allCourses.filter((c) => c.id !== 'GLOBAL_LIBRARY' && !blockedSet.has(c.id));
}

// --- Course Stream Library Update Announcement Post Codec (Backward-Compatible, Zero DB Schema Changes) ---

const LIBRARY_LINK_PREFIX = '#swanarh-library:';

export interface ParsedLibraryStreamUpdate {
  itemId: string;
  itemType: LibraryItemType;
  category?: string;
}

export function buildLibraryStreamReferenceUrl(itemId: string, itemType: LibraryItemType): string {
  return `${LIBRARY_LINK_PREFIX}${itemId}|${itemType}`;
}

export function isLibraryStreamReferenceUrl(url?: string): boolean {
  return typeof url === 'string' && url.startsWith(LIBRARY_LINK_PREFIX);
}

export function extractLibraryStreamUpdateFromPost(
  post: CoursePost
): ParsedLibraryStreamUpdate | null {
  if (!Array.isArray(post.attachments)) return null;
  const refAtt = post.attachments.find((att) => isLibraryStreamReferenceUrl(att.url));
  if (!refAtt) return null;
  const payload = refAtt.url.slice(LIBRARY_LINK_PREFIX.length);
  const [itemId, rawType] = payload.split('|');
  if (!itemId) return null;
  const itemType: LibraryItemType =
    rawType === 'ebook' || rawType === 'long_note' || rawType === 'youtube' || rawType === 'tiktok'
      ? rawType
      : 'ebook';
  return {
    itemId,
    itemType,
    category: refAtt.size || undefined,
  };
}

/**
 * Checks whether a student should see a Library Update announcement post in the Course Stream.
 * Strictly prevents leaking restricted Library updates to ineligible students!
 */
export function canUserSeeLibraryStreamPost(
  post: CoursePost,
  user: User,
  courseId: string
): boolean {
  const ref = extractLibraryStreamUpdateFromPost(post);
  if (!ref) return true;
  if (user.role === 'admin' || user.role === 'co_admin') return true;

  const libraryItems = ClassroomDB.getLibraryItems(courseId);
  const targetItem =
    libraryItems.find((i) => i.id === ref.itemId) ||
    ClassroomDB.getLibraryItems().find((i) => i.id === ref.itemId);

  // If the item is not locally cached yet, allow displaying the post (opening it will re-evaluate access inside LibraryView)
  if (!targetItem) return true;

  const access = ClassroomDB.evaluateLibraryItemAccess(
    courseId || targetItem.courseId,
    user,
    targetItem.accessRules,
    targetItem.itemType
  );

  // Strictly hide if restricted/ineligible so restricted students never see leaked notifications
  return access.allowed;
}
