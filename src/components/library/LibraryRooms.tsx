import React from 'react';
import { Course, LibraryItem, User } from '../../types/classroom';
import { OFFICIAL_ACADEMY_LOGO } from '../../assets/officialLogoData';
import {
  cleanLibraryDisplayTitle,
  estimateReadingTimeMinutes,
  isLibraryItemRecent,
  isLibraryItemUnreadForStudent,
  stripHtmlToPlainText,
} from '../../utils/libraryHelpers';
import {
  BookOpen,
  FileText,
  Youtube,
  Video,
  Sparkles,
  ChevronRight,
  Lock,
  Download,
  Bookmark,
  BookmarkCheck,
  Edit3,
  Trash2,
  Pin,
  Play,
  Clock,
  Calendar,
  Filter,
  Megaphone,
  Loader2,
} from 'lucide-react';

export type LibraryRoomTab =
  | 'overview'
  | 'ebook'
  | 'long_note'
  | 'youtube'
  | 'tiktok'
  | 'bookmarks';

export interface EvaluatedLibraryEntry {
  item: LibraryItem;
  access: {
    allowed: boolean;
    hideCompletely: boolean;
    missingReasons: string[];
  };
}

export interface LibraryVideoSummary {
  videoId: string;
  title: string;
  publishedAt?: string;
  thumbnailUrl?: string;
  videoUrl: string;
}

const isSafeFileUrl = (url?: string): boolean => {
  if (!url) return false;
  const trimmed = url.trim();
  return /^(https?:\/\/|data:application\/pdf;base64,|data:application\/epub\+zip;base64,)/i.test(
    trimmed
  );
};

function getCourseBadgeLabel(item: LibraryItem, allManagedCourses: Course[]): string {
  const allowedIds = item.accessRules?.allowedCourseIds || [];
  if (allowedIds.length > 0) {
    const names = allManagedCourses
      .filter((c) => allowedIds.includes(c.id))
      .map((c) => c.code || c.title);
    if (names.length > 0) {
      return names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
    }
  }
  if (item.courseCode && item.courseId !== 'GLOBAL_LIBRARY') {
    return item.courseCode;
  }
  return 'All Classes';
}

/* ============================================================================
 * SHARED EBOOK CARD (Clean Title, Non-Clipping Burmese Cover Typography)
 * ============================================================================ */
interface EbookCardProps {
  entry: EvaluatedLibraryEntry;
  currentUser: User;
  isStaff: boolean;
  previewAsRestrictedStudent: boolean;
  allManagedCourses: Course[];
  isBookmarked: boolean;
  onToggleBookmark: (id: string) => void;
  onOpenReader: (item: LibraryItem) => void;
  onMarkRead: (itemId: string) => void;
  onEdit?: (item: LibraryItem) => void;
  onDelete?: (item: LibraryItem) => void;
  onToggleDownloadPermission?: (item: LibraryItem) => void;
  onAnnounceToStream?: (item: LibraryItem) => void;
  announcingItemId?: string | null;
}

export const LibraryEbookCard: React.FC<EbookCardProps> = ({
  entry,
  currentUser,
  isStaff,
  previewAsRestrictedStudent,
  allManagedCourses,
  isBookmarked,
  onToggleBookmark,
  onOpenReader,
  onMarkRead,
  onEdit,
  onDelete,
  onToggleDownloadPermission,
  onAnnounceToStream,
  announcingItemId,
}) => {
  const { item, access } = entry;
  const isLocked = !access.allowed;
  const displayTitle = cleanLibraryDisplayTitle(item.title);
  const isNewUnread = isLibraryItemUnreadForStudent(currentUser, item, access.allowed);
  const courseBadge = getCourseBadgeLabel(item, allManagedCourses);
  const canDownload =
    isSafeFileUrl(item.fileUrl) &&
    (Boolean(item.allowDownload) || (isStaff && !previewAsRestrictedStudent));

  return (
    <div className="neu-raised rounded-2xl p-4 flex flex-col justify-between gap-3.5 border border-slate-200/70 dark:border-slate-800/80 hover:border-emerald-500/40 transition-all min-w-0">
      <div className="space-y-3 min-w-0">
        {/* Top Row: Hardcover Book Spine + Action Controls */}
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            onClick={() => {
              if (!isLocked) onOpenReader(item);
            }}
            className={`w-24 sm:w-28 h-36 rounded-r-xl rounded-l-sm shrink-0 relative overflow-hidden shadow-md flex flex-col justify-between py-2.5 bg-gradient-to-br from-emerald-800 via-emerald-900 to-slate-950 border-l-4 border-amber-400 text-white select-none ${
              !isLocked ? 'cursor-pointer hover:scale-[1.02] transition-transform' : 'opacity-75'
            }`}
          >
            <div className="flex items-center justify-between px-2.5">
              <img
                src={OFFICIAL_ACADEMY_LOGO}
                alt=""
                className="w-5 h-5 rounded-full bg-white p-0.5 object-contain shrink-0"
              />
              <span className="text-[9px] font-mono uppercase tracking-wider text-amber-300 font-bold">
                EBOOK
              </span>
            </div>
            <div className="my-auto px-3 min-w-0">
              <div className="text-[11px] font-serif font-extrabold text-amber-50 break-words line-clamp-4 leading-snug">
                {displayTitle}
              </div>
            </div>
            <div className="px-2.5 text-[8px] font-mono text-amber-300/90 truncate border-t border-white/15 pt-1">
              SWANARH LIBRARY
            </div>
          </div>

          <div className="flex-1 min-w-0 space-y-2">
            {/* Badges & Action Icons */}
            <div className="flex items-start justify-between gap-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-1 min-w-0">
                {isNewUnread && (
                  <span className="px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9px] font-extrabold tracking-wide uppercase">
                    NEW
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-md bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold truncate max-w-[130px]">
                  {courseBadge}
                </span>
                {item.category && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold truncate max-w-[120px]">
                    {item.category}
                  </span>
                )}
                {item.isPinned && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                    <Pin className="w-3 h-3" />
                  </span>
                )}
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleBookmark(item.id)}
                  className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                    isBookmarked
                      ? 'text-amber-500'
                      : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                  title="မှတ်သားရန်"
                >
                  {isBookmarked ? (
                    <BookmarkCheck className="w-4 h-4" />
                  ) : (
                    <Bookmark className="w-4 h-4" />
                  )}
                </button>
                {isStaff && onEdit && (
                  <button
                    type="button"
                    onClick={() => onEdit(item)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                    title="ပြင်ဆင်ရန်"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                )}
                {isStaff && onDelete && (
                  <button
                    type="button"
                    onClick={() => onDelete(item)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                    title="ဖျက်ရန်"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Clean Display Title */}
            <h4 className="text-sm font-serif font-extrabold text-slate-900 dark:text-slate-100 leading-snug break-words line-clamp-2">
              {displayTitle}
            </h4>

            {item.description && (
              <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed break-words">
                {item.description}
              </p>
            )}

            {/* Compact Status Line */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              {item.fileSize && <span className="font-mono">{item.fileSize}</span>}
              {item.allowDownload ? (
                <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-0.5">
                  <Download className="w-3 h-3" /> Download ရသည်
                </span>
              ) : (
                <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-0.5">
                  <Lock className="w-3 h-3" /> Read-Only
                </span>
              )}
              {item.accessRules?.enabled && (
                <span className="text-amber-700 dark:text-amber-400">
                  · Roll Call ≥ {item.accessRules.minAttendancePercentage || 80}%
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Locked Requirements Box */}
        {isLocked && (
          <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 space-y-1">
            <div className="flex items-center gap-1.5 text-rose-700 dark:text-rose-300 text-[11px] font-extrabold">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>ဖတ်ရှုရန် လိုအပ်ချက်များ —</span>
            </div>
            <ul className="text-[11px] text-slate-700 dark:text-slate-300 pl-4 list-disc space-y-0.5">
              {access.missingReasons.map((r, idx) => (
                <li key={idx} className="font-medium">
                  {r}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {item.createdAt}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {isStaff && !previewAsRestrictedStudent && onToggleDownloadPermission && (
              <button
                type="button"
                onClick={() => onToggleDownloadPermission(item)}
                className={`w-fit px-2 py-0.5 rounded-md text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer border transition-colors ${
                  item.allowDownload
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
                }`}
              >
                {item.allowDownload ? 'DL ဖွင့်ထား' : 'DL ပိတ်ထား'}
              </button>
            )}
            {isStaff && !previewAsRestrictedStudent && onAnnounceToStream && (
              <button
                type="button"
                disabled={announcingItemId === item.id}
                onClick={() => onAnnounceToStream(item)}
                className="w-fit px-2 py-0.5 rounded-md text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer border bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border-indigo-500/30 transition-colors disabled:opacity-60"
                title="သက်ဆိုင်ရာ အတန်း Stream တွင် အသိပေး Post တင်မည်"
              >
                {announcingItemId === item.id ? (
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                ) : (
                  <Megaphone className="w-3 h-3 shrink-0" />
                )}
                <span>Stream တွင် အသိပေး Post တင်မည်</span>
              </button>
            )}
          </div>
        </div>

        {!isLocked && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenReader(item)}
              className="px-3.5 py-2 rounded-xl neu-btn-primary text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>ဖတ်ရှုရန်</span>
            </button>
            {canDownload && (
              <a
                href={item.fileUrl}
                download={item.fileName || `${displayTitle}.pdf`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onMarkRead(item.id)}
                className="px-2.5 py-2 rounded-xl neu-btn text-xs font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                title="PDF ဒေါင်းလုဒ်ဆွဲရန်"
              >
                <Download className="w-3.5 h-3.5" />
                <span>PDF</span>
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * SHARED EDITORIAL LONG-FORM NOTE CARD (Medium/Notion-style)
 * ============================================================================ */
interface LongNoteCardProps {
  entry: EvaluatedLibraryEntry;
  currentUser: User;
  isStaff: boolean;
  allManagedCourses: Course[];
  isBookmarked: boolean;
  onToggleBookmark: (id: string) => void;
  onOpenReader: (item: LibraryItem) => void;
  onEdit?: (item: LibraryItem) => void;
  onDelete?: (item: LibraryItem) => void;
  onAnnounceToStream?: (item: LibraryItem) => void;
  announcingItemId?: string | null;
}

export const LibraryLongNoteCard: React.FC<LongNoteCardProps> = ({
  entry,
  currentUser,
  isStaff,
  allManagedCourses,
  isBookmarked,
  onToggleBookmark,
  onOpenReader,
  onEdit,
  onDelete,
  onAnnounceToStream,
  announcingItemId,
}) => {
  const { item, access } = entry;
  const isLocked = !access.allowed;
  const displayTitle = cleanLibraryDisplayTitle(item.title);
  const isNewUnread = isLibraryItemUnreadForStudent(currentUser, item, access.allowed);
  const courseBadge = getCourseBadgeLabel(item, allManagedCourses);
  const excerpt = stripHtmlToPlainText(item.description || item.content || '');
  const readingMins = estimateReadingTimeMinutes(item.content || item.description || '');

  return (
    <article className="neu-raised rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3.5 border border-slate-200/70 dark:border-slate-800/80 hover:border-amber-500/45 transition-all min-w-0">
      <div className="space-y-2.5 min-w-0">
        {/* Top Metadata Row */}
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {isNewUnread && (
              <span className="px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9px] font-extrabold tracking-wide uppercase">
                NEW
              </span>
            )}
            <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
              {item.category || 'စာရှည်မှတ်စု'}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold truncate max-w-[140px]">
              {courseBadge}
            </span>
            {item.isPinned && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                <Pin className="w-3 h-3" /> Pinned
              </span>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleBookmark(item.id)}
              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                isBookmarked
                  ? 'text-amber-500'
                  : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
              title="မှတ်သားရန်"
            >
              {isBookmarked ? (
                <BookmarkCheck className="w-4 h-4" />
              ) : (
                <Bookmark className="w-4 h-4" />
              )}
            </button>
            {isStaff && onEdit && (
              <button
                type="button"
                onClick={() => onEdit(item)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                title="ပြင်ဆင်ရန်"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}
            {isStaff && onDelete && (
              <button
                type="button"
                onClick={() => onDelete(item)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                title="ဖျက်ရန်"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Title */}
        <h4
          onClick={() => {
            if (!isLocked) onOpenReader(item);
          }}
          className={`text-sm sm:text-base font-serif font-extrabold text-slate-900 dark:text-white leading-snug break-words line-clamp-2 ${
            !isLocked ? 'cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors' : ''
          }`}
        >
          {displayTitle}
        </h4>

        {/* Excerpt or Lock Checklist */}
        {isLocked ? (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 space-y-1">
            <div className="flex items-center gap-1.5 text-rose-700 dark:text-rose-300 text-xs font-extrabold">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>ဖတ်ရှုရန် လိုအပ်ချက်များ —</span>
            </div>
            <ul className="text-[11px] text-slate-700 dark:text-slate-300 pl-4 list-disc space-y-0.5">
              {access.missingReasons.map((r, idx) => (
                <li key={idx} className="font-medium">
                  {r}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          excerpt && (
            <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 line-clamp-3 leading-relaxed break-words">
              {excerpt}
            </p>
          )
        )}
      </div>

      {/* Footer: Reading Time, MMT Date, Admin Announce Button, Open Reader Button */}
      <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
            <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
              <Clock className="w-3 h-3 shrink-0" />
              <span>~{readingMins} မိနစ် ဖတ်ရှုချိန်</span>
            </span>
            <span className="inline-flex items-center gap-1 truncate">
              <Calendar className="w-3 h-3 shrink-0" />
              <span className="truncate">{item.createdAt}</span>
            </span>
          </div>
          {isStaff && onAnnounceToStream && (
            <button
              type="button"
              disabled={announcingItemId === item.id}
              onClick={() => onAnnounceToStream(item)}
              className="w-fit px-2 py-0.5 rounded-md text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer border bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border-indigo-500/30 transition-colors disabled:opacity-60"
              title="သက်ဆိုင်ရာ အတန်း Stream တွင် အသိပေး Post တင်မည်"
            >
              {announcingItemId === item.id ? (
                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
              ) : (
                <Megaphone className="w-3 h-3 shrink-0" />
              )}
              <span>Stream တွင် အသိပေး Post တင်မည်</span>
            </button>
          )}
        </div>

        {!isLocked && (
          <button
            type="button"
            onClick={() => onOpenReader(item)}
            className="px-4 py-2 rounded-xl neu-btn-primary text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>ဖတ်ရှုရန်</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </article>
  );
};

/* ============================================================================
 * FILTER CHIPS BAR (Course + Topic/Category for eBooks & Long Notes Rooms)
 * ============================================================================ */
interface RoomFilterBarProps {
  courses: Course[];
  selectedCourseFilter: string;
  onSelectCourseFilter: (val: string) => void;
  categories: string[];
  selectedCategoryFilter: string;
  onSelectCategoryFilter: (val: string) => void;
}

export const LibraryRoomFilterBar: React.FC<RoomFilterBarProps> = ({
  courses,
  selectedCourseFilter,
  onSelectCourseFilter,
  categories,
  selectedCategoryFilter,
  onSelectCategoryFilter,
}) => {
  if (courses.length === 0 && categories.length === 0) return null;

  return (
    <div className="neu-inset rounded-2xl p-3 space-y-2.5">
      {courses.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 mr-1">
            <Filter className="w-3 h-3" /> အတန်း:
          </span>
          <button
            type="button"
            onClick={() => onSelectCourseFilter('all')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
              selectedCourseFilter === 'all'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'bg-white/75 dark:bg-slate-800/75 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            အားလုံး
          </button>
          {courses.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectCourseFilter(c.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                selectedCourseFilter === c.id
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'bg-white/75 dark:bg-slate-800/75 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              {c.code || c.title}
            </button>
          ))}
        </div>
      )}

      {categories.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 mr-1">
            ကဏ္ဍ / Topic:
          </span>
          <button
            type="button"
            onClick={() => onSelectCategoryFilter('all')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
              selectedCategoryFilter === 'all'
                ? 'bg-amber-500 text-slate-950 shadow-2xs'
                : 'bg-white/75 dark:bg-slate-800/75 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            All
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => onSelectCategoryFilter(cat)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                selectedCategoryFilter === cat
                  ? 'bg-amber-500 text-slate-950 shadow-2xs'
                  : 'bg-white/75 dark:bg-slate-800/75 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * TAB 1: OVERVIEW LANDING ROOM (Fast, Scannable, Zero Heavy Iframes!)
 * ============================================================================ */
interface LibraryOverviewRoomProps {
  currentUser: User;
  isStaff: boolean;
  previewAsRestrictedStudent: boolean;
  allManagedCourses: Course[];
  ebookEntries: EvaluatedLibraryEntry[];
  noteEntries: EvaluatedLibraryEntry[];
  youtubeVideos: LibraryVideoSummary[];
  tiktokVideos: LibraryVideoSummary[];
  bookmarkedIds: string[];
  onToggleBookmark: (id: string) => void;
  onOpenReader: (item: LibraryItem) => void;
  onMarkRead: (itemId: string) => void;
  onSwitchRoom: (tab: LibraryRoomTab) => void;
  onSelectYouTubeVideo: (videoId: string) => void;
  onSelectTikTokVideo: (videoId: string) => void;
  onEditItem?: (item: LibraryItem) => void;
  onDeleteItem?: (item: LibraryItem) => void;
  onToggleDownloadPermission?: (item: LibraryItem) => void;
  onAnnounceToStream?: (item: LibraryItem) => void;
  announcingItemId?: string | null;
}

export const LibraryOverviewRoom: React.FC<LibraryOverviewRoomProps> = ({
  currentUser,
  isStaff,
  previewAsRestrictedStudent,
  allManagedCourses,
  ebookEntries,
  noteEntries,
  youtubeVideos,
  tiktokVideos,
  bookmarkedIds,
  onToggleBookmark,
  onOpenReader,
  onMarkRead,
  onSwitchRoom,
  onSelectYouTubeVideo,
  onSelectTikTokVideo,
  onEditItem,
  onDeleteItem,
  onToggleDownloadPermission,
  onAnnounceToStream,
  announcingItemId,
}) => {
  // Shelf 1: What's New (recent 14 days OR unread eligible eBooks & Notes, sorted newest first)
  const whatsNewEntries = [...ebookEntries, ...noteEntries]
    .filter(
      ({ item, access }) =>
        access.allowed &&
        (isLibraryItemUnreadForStudent(currentUser, item, access.allowed) ||
          isLibraryItemRecent(item, 14))
    )
    .sort((a, b) => (b.item.createdAtMs || 0) - (a.item.createdAtMs || 0))
    .slice(0, 4);

  const latestEbooks = ebookEntries.slice(0, 4);
  const latestNotes = noteEntries.slice(0, 4);
  const latestYoutube = youtubeVideos.slice(0, 4);
  const latestTiktok = tiktokVideos.slice(0, 4);

  return (
    <div className="space-y-6">
      {/* SHELF 1: WHAT'S NEW FOR YOUR CLASS */}
      {whatsNewEntries.length > 0 && (
        <section className="neu-raised rounded-3xl p-4 sm:p-5 space-y-3.5 border border-amber-400/35 bg-gradient-to-br from-amber-50/50 via-transparent to-indigo-50/40 dark:from-amber-950/20 dark:via-transparent dark:to-indigo-950/20">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
              <h3 className="text-sm sm:text-base font-serif font-extrabold text-slate-900 dark:text-white truncate">
                ✨ သင့်အတန်းအတွက် အသစ်တင်ထားသည်များ (What&apos;s New)
              </h3>
            </div>
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              နောက်ဆုံး ၁၄ ရက်အတွင်း eBook နှင့် စာရှည်မှတ်စုများ
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {whatsNewEntries.map(({ item, access }) => {
              const isEbook = item.itemType === 'ebook';
              const isUnread = isLibraryItemUnreadForStudent(currentUser, item, access.allowed);
              const title = cleanLibraryDisplayTitle(item.title);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenReader(item)}
                  className="text-left p-3.5 rounded-2xl bg-white/85 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 hover:border-amber-500/50 hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-2.5 min-w-0"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                          isEbook
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {isEbook ? '📚 eBook' : '📝 Note'}
                      </span>
                      {isUnread && (
                        <span className="px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9px] font-extrabold">
                          NEW
                        </span>
                      )}
                    </div>
                    <div className="text-xs sm:text-sm font-serif font-extrabold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug break-words">
                      {title}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400 pt-1.5 border-t border-slate-200/60 dark:border-slate-800">
                    <span className="truncate">{item.createdAt}</span>
                    <span className="font-extrabold text-indigo-600 dark:text-indigo-400 shrink-0">
                      ဖတ်ရန် →
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* SHELF 2: LATEST 4 EBOOKS */}
      <section className="neu-raised rounded-3xl p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-200/70 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h3 className="text-sm sm:text-base font-serif font-extrabold text-slate-900 dark:text-white truncate">
              📚 eBook စာအုပ်စင် ({ebookEntries.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onSwitchRoom('ebook')}
            className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <span>စာအုပ်အားလုံးကြည့်ရန်</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {latestEbooks.length === 0 ? (
          <div className="neu-inset rounded-2xl p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            ဖော်ပြရန် eBook စာအုပ် မရှိသေးပါ
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {latestEbooks.map((entry) => (
              <LibraryEbookCard
                key={entry.item.id}
                entry={entry}
                currentUser={currentUser}
                isStaff={isStaff}
                previewAsRestrictedStudent={previewAsRestrictedStudent}
                allManagedCourses={allManagedCourses}
                isBookmarked={bookmarkedIds.includes(entry.item.id)}
                onToggleBookmark={onToggleBookmark}
                onOpenReader={onOpenReader}
                onMarkRead={onMarkRead}
                onEdit={onEditItem}
                onDelete={onDeleteItem}
                onToggleDownloadPermission={onToggleDownloadPermission}
                onAnnounceToStream={onAnnounceToStream}
                announcingItemId={announcingItemId}
              />
            ))}
          </div>
        )}
      </section>

      {/* SHELF 3: LATEST 4 LONG-FORM NOTES */}
      <section className="neu-raised rounded-3xl p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-200/70 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <h3 className="text-sm sm:text-base font-serif font-extrabold text-slate-900 dark:text-white truncate">
              📝 စာရှည်မှတ်စုများ ({noteEntries.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onSwitchRoom('long_note')}
            className="text-xs font-extrabold text-amber-700 dark:text-amber-300 hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <span>မှတ်စုအားလုံးကြည့်ရန်</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {latestNotes.length === 0 ? (
          <div className="neu-inset rounded-2xl p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            ဖော်ပြရန် စာရှည်မှတ်စု မရှိသေးပါ
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {latestNotes.map((entry) => (
              <LibraryLongNoteCard
                key={entry.item.id}
                entry={entry}
                currentUser={currentUser}
                isStaff={isStaff}
                allManagedCourses={allManagedCourses}
                isBookmarked={bookmarkedIds.includes(entry.item.id)}
                onToggleBookmark={onToggleBookmark}
                onOpenReader={onOpenReader}
                onEdit={onEditItem}
                onDelete={onDeleteItem}
                onAnnounceToStream={onAnnounceToStream}
                announcingItemId={announcingItemId}
              />
            ))}
          </div>
        )}
      </section>

      {/* SHELF 4: LIGHTWEIGHT VIDEO PREVIEW STRIPS (Zero Heavy Iframes!) */}
      <section className="neu-raised rounded-3xl p-4 sm:p-6 space-y-5">
        <div className="flex items-center gap-2 border-b border-slate-200/70 dark:border-slate-800 pb-3">
          <Video className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <h3 className="text-sm sm:text-base font-serif font-extrabold text-slate-900 dark:text-white">
            🎬 ဗီဒီယို စာကြည့်တိုက် (YouTube &amp; TikTok)
          </h3>
        </div>

        {/* 4A. YouTube Preview Strip */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-rose-700 dark:text-rose-300">
              <Youtube className="w-4 h-4" />
              <span>YouTube သင်ခန်းစာများ ({youtubeVideos.length})</span>
            </span>
            <button
              type="button"
              onClick={() => onSwitchRoom('youtube')}
              className="text-xs font-extrabold text-rose-600 dark:text-rose-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              <span>အားလုံးကြည့်ရန်</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {latestYoutube.map((v) => (
              <button
                key={v.videoId}
                type="button"
                onClick={() => onSelectYouTubeVideo(v.videoId)}
                className="group text-left neu-inset rounded-2xl overflow-hidden hover:ring-2 hover:ring-rose-500/60 transition-all cursor-pointer flex flex-col min-w-0"
              >
                <div className="relative aspect-video w-full bg-slate-900 overflow-hidden">
                  <img
                    src={v.thumbnailUrl || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`}
                    alt={v.title}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <span className="absolute inset-0 bg-black/30 flex items-center justify-center">
                    <span className="w-9 h-9 rounded-full bg-rose-600/90 text-white flex items-center justify-center shadow-md">
                      <Play className="w-4 h-4 fill-white ml-0.5" />
                    </span>
                  </span>
                </div>
                <div className="p-2.5 space-y-1 min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug break-words">
                    {v.title}
                  </p>
                  {v.publishedAt && (
                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 block truncate">
                      {v.publishedAt}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* 4B. TikTok Preview Strip */}
        <div className="space-y-3 pt-2 border-t border-slate-200/60 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-cyan-700 dark:text-cyan-300">
              <Video className="w-4 h-4" />
              <span>TikTok သင်ခန်းစာတိုများ ({tiktokVideos.length})</span>
            </span>
            <button
              type="button"
              onClick={() => onSwitchRoom('tiktok')}
              className="text-xs font-extrabold text-cyan-600 dark:text-cyan-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              <span>အားလုံးကြည့်ရန်</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {latestTiktok.map((tv) => (
              <button
                key={tv.videoId}
                type="button"
                onClick={() => onSelectTikTokVideo(tv.videoId)}
                className="group text-left neu-inset rounded-2xl p-3 hover:ring-2 hover:ring-cyan-500/60 transition-all cursor-pointer flex items-start gap-2.5 min-w-0"
              >
                <div className="w-10 h-10 rounded-xl bg-slate-900 text-cyan-400 border border-slate-700 flex items-center justify-center shrink-0 group-hover:bg-cyan-600 group-hover:text-white transition-colors">
                  <Play className="w-4 h-4 fill-current" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug break-words">
                    {tv.title}
                  </p>
                  {tv.publishedAt && (
                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 block truncate">
                      📅 {tv.publishedAt}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
