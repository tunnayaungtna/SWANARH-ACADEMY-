import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Course, User } from '../../types/classroom';
import { AcademyLogo } from '../AcademyLogo';
import { resolveAvatarUrl, DEFAULT_AVATAR_SVG } from '../../data/presetAvatars';
import {
  BookOpen,
  Globe,
  NotebookPen,
  Award,
  ScrollText,
  HelpCircle,
  Users,
  Shield,
  Plus,
  LayoutGrid,
  Menu,
  X,
  ChevronRight,
  ChevronDown,
  Send,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  FileBarChart2,
} from 'lucide-react';

export interface AdaptiveAppShellProps {
  currentUser: User;
  courses: Course[];
  selectedCourse: Course | null;
  onNavigateHome: () => void;
  onSelectCourse: (course: Course) => void;
  onOpenStudentReport?: () => void;
  onOpenLibrary: () => void;
  onOpenWebsite: () => void;
  onOpenStudyNotebook: () => void;
  onOpenDigitalIdCard: () => void;
  onOpenRules: () => void;
  onOpenGuide: () => void;
  onOpenTelegramHotline: () => void;
  onOpenCreateCourse?: () => void;
  onOpenStudentDirectory?: () => void;
  onOpenAuditLog?: () => void;
  isDrawerOpen: boolean;
  onOpenDrawer: () => void;
  onCloseDrawer: () => void;
  unreadLibraryCount?: number;
  children: React.ReactNode;
}

const SIDEBAR_COLLAPSE_KEY = 'swanarh_sidebar_v11_collapsed';

function getCourseMonogram(course: Course): string {
  const codeChars = (course.code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (codeChars.length >= 2) return codeChars.slice(0, 2);
  const words = (course.title || '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
  return (course.title || 'CL').slice(0, 2).toUpperCase();
}

function getRoleLabel(role: User['role']): string {
  if (role === 'admin') return 'Administrator';
  if (role === 'co_admin') return 'Co-Admin';
  return 'Student';
}

/**
 * AdaptiveAppShell — Sidebar V11 (Classroom Liquid Sapphire & Indigo Architecture)
 * - Desktop (>= lg): Frosted ceramic-sapphire liquid glass sidebar with collapsible rail mode + smooth hover transitions
 * - Tablet (md..lg): Matching liquid glass slide-over drawer with Escape & backdrop dismissal
 * - Mobile (< md): Safe-area bottom navigation bar with indigo active accents + slide-over drawer
 */
export const AdaptiveAppShell: React.FC<AdaptiveAppShellProps> = ({
  currentUser,
  courses,
  selectedCourse,
  onNavigateHome,
  onSelectCourse,
  onOpenStudentReport,
  onOpenLibrary,
  onOpenWebsite,
  onOpenStudyNotebook,
  onOpenDigitalIdCard,
  onOpenRules,
  onOpenGuide,
  onOpenTelegramHotline,
  onOpenCreateCourse,
  onOpenStudentDirectory,
  onOpenAuditLog,
  isDrawerOpen,
  onOpenDrawer,
  onCloseDrawer,
  unreadLibraryCount = 0,
  children,
}) => {
  const isStaff = currentUser.role === 'admin' || currentUser.role === 'co_admin';

  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [courseSearch, setCourseSearch] = useState('');
  const [sectionsOpen, setSectionsOpen] = useState({
    courses: true,
    hub: true,
    faculty: true,
  });

  const toggleCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors in restricted contexts
      }
      return next;
    });
  };

  const toggleSection = (key: keyof typeof sectionsOpen) => {
    setSectionsOpen((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    if (!isDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseDrawer();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDrawerOpen, onCloseDrawer]);

  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.code || '').toLowerCase().includes(q)
    );
  }, [courses, courseSearch]);

  const handleNavAction = (fn: () => void) => {
    onCloseDrawer();
    fn();
  };

  const avatarSrc = resolveAvatarUrl(currentUser.avatar);

  const hubItems = [
    {
      id: 'library',
      label: 'Library စာကြည့်တိုက်',
      icon: BookOpen,
      tileTone: 'bg-amber-50/90 dark:bg-amber-500/12 border-amber-200/70 dark:border-amber-400/20 text-amber-600 dark:text-amber-300',
      onClick: onOpenLibrary,
      badge: unreadLibraryCount > 0 ? (unreadLibraryCount > 9 ? '9+' : String(unreadLibraryCount)) : null,
    },
    {
      id: 'website',
      label: 'စွမ်းအား Website',
      icon: Globe,
      tileTone: 'bg-emerald-50/90 dark:bg-emerald-500/12 border-emerald-200/70 dark:border-emerald-400/20 text-emerald-600 dark:text-emerald-300',
      onClick: onOpenWebsite,
      badge: null,
    },
    {
      id: 'notebook',
      label: 'မှတ်စုစာအုပ်',
      icon: NotebookPen,
      tileTone: 'bg-blue-50/90 dark:bg-blue-500/12 border-blue-200/70 dark:border-blue-400/20 text-blue-600 dark:text-blue-300',
      onClick: onOpenStudyNotebook,
      badge: null,
    },
    {
      id: 'id-card',
      label: 'Digital ID ကတ်',
      icon: Award,
      tileTone: 'bg-indigo-50/90 dark:bg-indigo-500/15 border-indigo-200/70 dark:border-indigo-400/25 text-indigo-600 dark:text-indigo-300',
      onClick: onOpenDigitalIdCard,
      badge: null,
    },
    {
      id: 'rules',
      label: 'စည်းကမ်းချက်များ',
      icon: ScrollText,
      tileTone: 'bg-teal-50/90 dark:bg-teal-500/12 border-teal-200/70 dark:border-teal-400/20 text-teal-600 dark:text-teal-300',
      onClick: onOpenRules,
      badge: null,
    },
    {
      id: 'guide',
      label: 'အသုံးပြုနည်း Guide',
      icon: HelpCircle,
      tileTone: 'bg-orange-50/90 dark:bg-orange-500/12 border-orange-200/70 dark:border-orange-400/20 text-orange-600 dark:text-orange-300',
      onClick: onOpenGuide,
      badge: null,
    },
    {
      id: 'telegram',
      label: 'Telegram Hotline',
      icon: Send,
      tileTone: 'bg-sky-50/90 dark:bg-sky-500/12 border-sky-200/70 dark:border-sky-400/20 text-sky-600 dark:text-sky-300',
      onClick: onOpenTelegramHotline,
      badge: null,
    },
  ];

  const renderSidebarInner = (compact: boolean, inDrawer: boolean) => (
    <div className="flex flex-col h-full min-h-0">
      {/* Top Brand Header */}
      <div
        className={`shrink-0 flex items-center ${
          compact ? 'justify-center px-2 py-3' : 'justify-between gap-2.5 px-3.5 py-3.5'
        } border-b sidebar-v11-divider`}
      >
        {!compact && (
          <button
            type="button"
            onClick={() => handleNavAction(onNavigateHome)}
            className="flex items-center gap-2.5 min-w-0 text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 rounded-xl"
          >
            <div className="p-0.5 rounded-full bg-gradient-to-br from-indigo-500/35 via-sky-400/30 to-transparent shrink-0 transition-transform duration-200 group-hover:scale-105">
              <AcademyLogo size="sm" className="w-8 h-8 shadow-none" />
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-extrabold tracking-tight text-slate-900 dark:text-white truncate leading-tight">
                SwanArh Academy
              </div>
              <div className="text-[10px] font-bold tracking-[0.14em] uppercase text-indigo-600/80 dark:text-indigo-300/80 truncate mt-0.5">
                Classroom
              </div>
            </div>
          </button>
        )}

        {inDrawer ? (
          <button
            type="button"
            onClick={onCloseDrawer}
            aria-label="Close navigation menu"
            className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-indigo-50/80 dark:hover:bg-slate-800/80 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
          >
            <X className="w-5 h-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={toggleCollapsed}
            title={compact ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 hover:bg-indigo-50/90 dark:hover:bg-slate-800/80 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
              compact ? 'w-10 h-10' : 'w-8 h-8 shrink-0'
            }`}
          >
            {compact ? (
              <PanelLeftOpen className="w-[18px] h-[18px]" />
            ) : (
              <PanelLeftClose className="w-[18px] h-[18px]" />
            )}
          </button>
        )}
      </div>

      {/* Scrollable Navigation Body */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto overscroll-contain sidebar-v11-scroll ${
          compact ? 'px-2 py-3 space-y-3' : 'px-3 py-3.5 space-y-4'
        }`}
      >
        {/* Section 1: Workspace & Courses */}
        <div className="space-y-1.5">
          {!compact && (
            <div className="px-2 pb-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-400/80">
              Workspace
            </div>
          )}

          {/* My Classes Primary Nav */}
          <button
            type="button"
            title={compact ? `My Classes (${courses.length})` : undefined}
            aria-label="My Classes"
            onClick={() => handleNavAction(onNavigateHome)}
            className={`group w-full flex items-center rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 ${
              compact
                ? 'justify-center w-11 h-11 mx-auto sidebar-v11-item-rail'
                : 'justify-between gap-2 px-3 py-2.5 min-h-[44px] sidebar-v11-item'
            } ${
              !selectedCourse
                ? 'sidebar-v11-active font-extrabold'
                : 'text-slate-700 dark:text-slate-200 font-semibold'
            }`}
          >
            <span className={`flex items-center ${compact ? 'justify-center' : 'gap-2.5 min-w-0'}`}>
              <span
                className={`inline-flex items-center justify-center w-7 h-7 rounded-lg shrink-0 transition-transform duration-150 group-hover:scale-105 ${
                  !selectedCourse
                    ? 'bg-white/20 text-white'
                    : 'bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200/70 dark:border-indigo-400/20 text-indigo-600 dark:text-indigo-300'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </span>
              {!compact && <span className="text-[13px] truncate">My Classes</span>}
            </span>
            {!compact && (
              <span
                className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-bold tabular-nums shrink-0 ${
                  !selectedCourse
                    ? 'bg-white/22 text-white'
                    : 'bg-indigo-50 dark:bg-slate-800 text-indigo-600 dark:text-indigo-300'
                }`}
              >
                {courses.length}
              </span>
            )}
          </button>

          {/* Student Report Card Shortcut */}
          {currentUser.role === 'student' && onOpenStudentReport && courses.length > 0 && (
            <button
              type="button"
              title={compact ? 'မှတ်တမ်း / Report Card' : undefined}
              aria-label="Student Report Card"
              onClick={() => handleNavAction(onOpenStudentReport)}
              className={`group w-full flex items-center rounded-xl text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-white font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 ${
                compact
                  ? 'justify-center w-11 h-11 mx-auto sidebar-v11-item-rail'
                  : 'gap-2.5 px-3 py-2 min-h-[42px] sidebar-v11-item text-left'
              }`}
            >
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-violet-50/90 dark:bg-violet-500/15 border border-violet-200/70 dark:border-violet-400/25 text-violet-600 dark:text-violet-300 shrink-0 transition-transform duration-150 group-hover:scale-105">
                <FileBarChart2 className="w-4 h-4" />
              </span>
              {!compact && (
                <span className="text-[12.5px] truncate">မှတ်တမ်း / Report Card</span>
              )}
            </button>
          )}

          {/* Active Courses List */}
          {courses.length > 0 && (
            <div className={compact ? 'pt-2 border-t sidebar-v11-divider space-y-1.5' : 'pt-2 space-y-1.5'}>
              {!compact && (
                <button
                  type="button"
                  onClick={() => toggleSection('courses')}
                  aria-expanded={sectionsOpen.courses}
                  className="w-full flex items-center justify-between px-2 py-1 rounded-lg text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-400/80 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <span>Active Courses</span>
                    <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                      ({courses.length})
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      sectionsOpen.courses ? 'rotate-0' : '-rotate-90'
                    }`}
                  />
                </button>
              )}

              {/* Quick filter when 4+ courses */}
              {!compact && sectionsOpen.courses && courses.length >= 4 && (
                <div className="relative px-0.5">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={courseSearch}
                    onChange={(e) => setCourseSearch(e.target.value)}
                    placeholder="Filter classes..."
                    aria-label="Filter active courses"
                    className="w-full sidebar-v11-search rounded-lg pl-8 pr-7 py-1.5 text-[12px] font-medium"
                  />
                  {courseSearch && (
                    <button
                      type="button"
                      onClick={() => setCourseSearch('')}
                      aria-label="Clear course filter"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {(compact || sectionsOpen.courses) && (
                <div
                  className={`space-y-1 ${
                    compact ? '' : 'max-h-56 overflow-y-auto overscroll-contain sidebar-v11-scroll pr-0.5'
                  }`}
                >
                  {filteredCourses.length === 0 && !compact ? (
                    <div className="px-3 py-2.5 text-[11px] text-slate-400 text-center">
                      No matching classes
                    </div>
                  ) : (
                    filteredCourses.map((course) => {
                      const isActive = selectedCourse?.id === course.id;
                      const monogram = getCourseMonogram(course);

                      if (compact) {
                        return (
                          <button
                            key={course.id}
                            type="button"
                            title={`${course.title} (${course.code})`}
                            aria-label={course.title}
                            onClick={() => handleNavAction(() => onSelectCourse(course))}
                            className={`relative w-11 h-11 mx-auto flex items-center justify-center rounded-xl text-[11px] font-extrabold tracking-tight transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 sidebar-v11-item-rail ${
                              isActive
                                ? 'sidebar-v11-course-active text-indigo-700 dark:text-indigo-200'
                                : 'bg-slate-100/80 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-white'
                            }`}
                          >
                            {isActive && (
                              <span
                                aria-hidden="true"
                                className="absolute left-0.5 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-full bg-gradient-to-b from-indigo-600 to-sky-500 dark:from-indigo-400 dark:to-sky-400"
                              />
                            )}
                            <span className="font-mono">{monogram}</span>
                          </button>
                        );
                      }

                      return (
                        <button
                          key={course.id}
                          type="button"
                          onClick={() => handleNavAction(() => onSelectCourse(course))}
                          className={`group relative w-full flex items-center justify-between gap-2.5 px-2.5 py-2 min-h-[42px] rounded-xl text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 sidebar-v11-item ${
                            isActive
                              ? 'sidebar-v11-course-active text-indigo-800 dark:text-indigo-100 font-bold'
                              : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium'
                          }`}
                        >
                          {isActive && (
                            <span
                              aria-hidden="true"
                              className="absolute left-1 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-full bg-gradient-to-b from-indigo-600 to-sky-500 dark:from-indigo-400 dark:to-sky-400"
                            />
                          )}
                          <span
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-lg font-mono text-[10px] font-extrabold shrink-0 transition-transform duration-150 group-hover:scale-105 ${
                              isActive
                                ? 'bg-indigo-600 text-white shadow-xs ml-1'
                                : 'bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 text-indigo-600 dark:text-indigo-300'
                            }`}
                          >
                            {monogram}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] truncate leading-snug">{course.title}</div>
                            <div
                              className={`text-[10px] font-mono truncate ${
                                isActive
                                  ? 'text-indigo-600/80 dark:text-indigo-300/85'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {course.code}
                            </div>
                          </div>
                          <ChevronRight
                            className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 ${
                              isActive
                                ? 'text-indigo-600 dark:text-indigo-300'
                                : 'text-slate-400/70 group-hover:text-indigo-500 dark:group-hover:text-indigo-300'
                            }`}
                          />
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Section 2: Academy Resources */}
        <div className="space-y-1 pt-3 border-t sidebar-v11-divider">
          {!compact && (
            <button
              type="button"
              onClick={() => toggleSection('hub')}
              aria-expanded={sectionsOpen.hub}
              className="w-full flex items-center justify-between px-2 py-1 rounded-lg text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-400/80 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
            >
              <span>Academy Hub</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  sectionsOpen.hub ? 'rotate-0' : '-rotate-90'
                }`}
              />
            </button>
          )}

          {(compact || sectionsOpen.hub) && (
            <div className="space-y-1">
              {hubItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={compact ? item.label : undefined}
                    aria-label={item.label}
                    onClick={() => handleNavAction(item.onClick)}
                    className={`group relative w-full flex items-center rounded-xl text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 ${
                      compact
                        ? 'justify-center w-11 h-11 mx-auto sidebar-v11-item-rail'
                        : 'justify-between gap-2 px-2.5 py-2 min-h-[42px] sidebar-v11-item text-left'
                    }`}
                  >
                    <span className={`flex items-center ${compact ? 'justify-center' : 'gap-2.5 min-w-0'}`}>
                      <span
                        className={`inline-flex items-center justify-center w-7 h-7 rounded-lg border shrink-0 transition-transform duration-150 group-hover:scale-105 ${item.tileTone}`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      {!compact && <span className="text-[12.5px] truncate">{item.label}</span>}
                    </span>

                    {item.badge && (
                      <span
                        className={`inline-flex items-center justify-center rounded-full bg-rose-600 text-white font-mono text-[10px] font-extrabold tabular-nums shadow-xs ${
                          compact
                            ? 'absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 text-[9px] ring-2 ring-white dark:ring-slate-900'
                            : 'min-w-[20px] h-5 px-1.5 shrink-0'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Section 3: Admin & Co-Admin Management */}
        {isStaff && (
          <div className="space-y-1 pt-3 border-t sidebar-v11-divider">
            {!compact && (
              <button
                type="button"
                onClick={() => toggleSection('faculty')}
                aria-expanded={sectionsOpen.faculty}
                className="w-full flex items-center justify-between px-2 py-1 rounded-lg text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-400/80 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <span>Faculty Controls</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    sectionsOpen.faculty ? 'rotate-0' : '-rotate-90'
                  }`}
                />
              </button>
            )}

            {(compact || sectionsOpen.faculty) && (
              <div className="space-y-1">
                {onOpenCreateCourse && (
                  <button
                    type="button"
                    title={compact ? 'Create Class' : undefined}
                    aria-label="Create Class"
                    onClick={() => handleNavAction(onOpenCreateCourse)}
                    className={`group w-full flex items-center rounded-xl text-indigo-700 dark:text-indigo-200 font-bold bg-indigo-50/85 dark:bg-indigo-500/14 border border-indigo-200/80 dark:border-indigo-400/25 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 ${
                      compact
                        ? 'justify-center w-11 h-11 mx-auto sidebar-v11-item-rail'
                        : 'gap-2.5 px-2.5 py-2 min-h-[42px] sidebar-v11-item text-left'
                    }`}
                  >
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-indigo-600 text-white shrink-0 transition-transform duration-150 group-hover:scale-105 shadow-xs">
                      <Plus className="w-4 h-4" />
                    </span>
                    {!compact && <span className="text-[12.5px] truncate">Create Class</span>}
                  </button>
                )}

                {onOpenStudentDirectory && (
                  <button
                    type="button"
                    title={compact ? 'Manage Users' : undefined}
                    aria-label="Manage Users"
                    onClick={() => handleNavAction(onOpenStudentDirectory)}
                    className={`group w-full flex items-center rounded-xl text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 ${
                      compact
                        ? 'justify-center w-11 h-11 mx-auto sidebar-v11-item-rail'
                        : 'gap-2.5 px-2.5 py-2 min-h-[42px] sidebar-v11-item text-left'
                    }`}
                  >
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-indigo-50/90 dark:bg-indigo-500/15 border border-indigo-200/70 dark:border-indigo-400/25 text-indigo-600 dark:text-indigo-300 shrink-0 transition-transform duration-150 group-hover:scale-105">
                      <Users className="w-4 h-4" />
                    </span>
                    {!compact && <span className="text-[12.5px] truncate">Manage Users</span>}
                  </button>
                )}

                {currentUser.role === 'admin' && onOpenAuditLog && (
                  <button
                    type="button"
                    title={compact ? 'Audit Log' : undefined}
                    aria-label="Audit Log"
                    onClick={() => handleNavAction(onOpenAuditLog)}
                    className={`group w-full flex items-center rounded-xl text-amber-700 dark:text-amber-300 hover:text-amber-800 dark:hover:text-amber-200 font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 ${
                      compact
                        ? 'justify-center w-11 h-11 mx-auto sidebar-v11-item-rail'
                        : 'gap-2.5 px-2.5 py-2 min-h-[42px] sidebar-v11-item text-left'
                    }`}
                  >
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-amber-50/90 dark:bg-amber-500/12 border border-amber-200/70 dark:border-amber-400/25 text-amber-600 dark:text-amber-300 shrink-0 transition-transform duration-150 group-hover:scale-105">
                      <Shield className="w-4 h-4" />
                    </span>
                    {!compact && <span className="text-[12.5px] truncate">Audit Log</span>}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom User Identity Footer */}
      <div className={`shrink-0 border-t sidebar-v11-divider ${compact ? 'p-2' : 'p-3'}`}>
        <div
          title={compact ? `${currentUser.name} · ${getRoleLabel(currentUser.role)}` : undefined}
          className={`flex items-center rounded-xl bg-slate-100/75 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700/60 ${
            compact ? 'justify-center p-1.5' : 'gap-2.5 px-2.5 py-2'
          }`}
        >
          <img
            src={avatarSrc}
            alt={currentUser.name}
            onError={(e) => {
              e.currentTarget.src = DEFAULT_AVATAR_SVG;
            }}
            className="w-8 h-8 rounded-full object-cover bg-white dark:bg-slate-800 ring-1 ring-indigo-300/70 dark:ring-indigo-400/40 shrink-0"
          />
          {!compact && (
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-bold text-slate-900 dark:text-slate-100 truncate leading-tight">
                {currentUser.name}
              </div>
              <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {getRoleLabel(currentUser.role)} · @{currentUser.username}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex-1 w-full max-w-[1600px] mx-auto flex min-w-0 relative">
      {/* Desktop Persistent Classroom Liquid Glass Sidebar V11 (>= lg) */}
      <aside
        aria-label="Primary Classroom Navigation"
        className={`hidden lg:flex flex-col shrink-0 sticky top-[5rem] self-start h-[calc(100dvh-5.75rem)] py-4 pl-4 pr-1 transition-[width] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          isCollapsed ? 'w-[86px]' : 'w-[276px]'
        }`}
      >
        <div className="sidebar-v11-shell rounded-2xl flex-1 min-h-0 flex flex-col overflow-hidden">
          {renderSidebarInner(isCollapsed, false)}
        </div>
      </aside>

      {/* Tablet & Mobile Slide-Over Classroom Navigation Drawer (< lg) */}
      {isDrawerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Classroom Navigation Drawer"
            className="fixed inset-0 z-[60] lg:hidden flex bg-slate-950/55 backdrop-blur-xs animate-fade-in"
            onClick={onCloseDrawer}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="sidebar-v11-shell sidebar-v11-drawer-panel w-[290px] max-w-[86vw] h-[100dvh] rounded-r-2xl border-l-0 border-y-0 flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
            >
              {renderSidebarInner(false, true)}
            </div>
          </div>,
          document.body
        )}

      {/* Centered Fluid Workspace (Mobile, Tablet & Desktop capped at max-w-6xl) */}
      <main className="flex-1 min-w-0 w-full">
        <div className="max-w-6xl w-full min-w-0 mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 pb-24 md:pb-10">
          {children}
        </div>
      </main>

      {/* Mobile Compact Bottom Navigation Bar (< md, safe-area aware, >=44px touch targets) */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/94 dark:bg-slate-900/94 backdrop-blur-md border-t border-slate-200/85 dark:border-slate-800 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_22px_rgba(30,58,138,0.08)]"
      >
        <div className="grid grid-cols-5 h-14 max-w-lg mx-auto px-1.5 gap-0.5 items-center">
          <button
            type="button"
            onClick={onNavigateHome}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl transition-colors cursor-pointer ${
              !selectedCourse
                ? 'bg-indigo-600/10 dark:bg-indigo-400/15 text-indigo-600 dark:text-indigo-300 font-extrabold'
                : 'text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 font-semibold'
            }`}
          >
            <LayoutGrid className="w-5 h-5 shrink-0" />
            <span className="text-[10px] leading-none truncate max-w-full">Classes</span>
          </button>

          <button
            type="button"
            onClick={onOpenLibrary}
            className="relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 font-semibold transition-colors cursor-pointer"
          >
            <BookOpen className="w-5 h-5 shrink-0" />
            <span className="text-[10px] leading-none truncate max-w-full">Library</span>
            {unreadLibraryCount > 0 && (
              <span className="absolute top-1 right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white font-mono text-[9px] font-extrabold flex items-center justify-center tabular-nums leading-none ring-1 ring-white dark:ring-slate-900">
                {unreadLibraryCount > 9 ? '9+' : unreadLibraryCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenStudyNotebook}
            className="flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 font-semibold transition-colors cursor-pointer"
          >
            <NotebookPen className="w-5 h-5 shrink-0" />
            <span className="text-[10px] leading-none truncate max-w-full">Notes</span>
          </button>

          <button
            type="button"
            onClick={onOpenDigitalIdCard}
            className="flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 font-semibold transition-colors cursor-pointer"
          >
            <Award className="w-5 h-5 shrink-0" />
            <span className="text-[10px] leading-none truncate max-w-full">ID Card</span>
          </button>

          <button
            type="button"
            onClick={onOpenDrawer}
            aria-label="Open menu drawer"
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl transition-colors cursor-pointer ${
              isDrawerOpen
                ? 'bg-indigo-600/10 dark:bg-indigo-400/15 text-indigo-600 dark:text-indigo-300 font-extrabold'
                : 'text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 font-semibold'
            }`}
          >
            <Menu className="w-5 h-5 shrink-0" />
            <span className="text-[10px] leading-none truncate max-w-full">Menu</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
