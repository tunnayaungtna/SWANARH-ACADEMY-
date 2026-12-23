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
 * AdaptiveAppShell — Sidebar V11 (Premium Burgundy Navigation Architecture)
 * - Desktop (>= lg): Velvet burgundy persistent sidebar with collapsible rail mode + smooth hover transitions
 * - Tablet (md..lg): Matching burgundy slide-over drawer with Escape & backdrop dismissal
 * - Mobile (< md): Safe-area bottom navigation bar with burgundy active accents + slide-over drawer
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
      iconTone: 'text-amber-200',
      onClick: onOpenLibrary,
      badge: unreadLibraryCount > 0 ? (unreadLibraryCount > 9 ? '9+' : String(unreadLibraryCount)) : null,
    },
    {
      id: 'website',
      label: 'စွမ်းအား Website',
      icon: Globe,
      iconTone: 'text-emerald-200',
      onClick: onOpenWebsite,
      badge: null,
    },
    {
      id: 'notebook',
      label: 'မှတ်စုစာအုပ်',
      icon: NotebookPen,
      iconTone: 'text-sky-200',
      onClick: onOpenStudyNotebook,
      badge: null,
    },
    {
      id: 'id-card',
      label: 'Digital ID ကတ်',
      icon: Award,
      iconTone: 'text-rose-200',
      onClick: onOpenDigitalIdCard,
      badge: null,
    },
    {
      id: 'rules',
      label: 'စည်းကမ်းချက်များ',
      icon: ScrollText,
      iconTone: 'text-teal-200',
      onClick: onOpenRules,
      badge: null,
    },
    {
      id: 'guide',
      label: 'အသုံးပြုနည်း Guide',
      icon: HelpCircle,
      iconTone: 'text-orange-200',
      onClick: onOpenGuide,
      badge: null,
    },
    {
      id: 'telegram',
      label: 'Telegram Hotline',
      icon: Send,
      iconTone: 'text-cyan-200',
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
            className="flex items-center gap-2.5 min-w-0 text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200/70 rounded-xl"
          >
            <div className="p-0.5 rounded-full bg-gradient-to-br from-[#FDE68A]/60 via-[#FDA4AF]/40 to-transparent shrink-0 transition-transform duration-200 group-hover:scale-105">
              <AcademyLogo size="sm" className="w-8 h-8 shadow-none" />
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-extrabold tracking-tight text-[#FFF5F7] truncate leading-tight">
                SwanArh Academy
              </div>
              <div className="text-[10px] font-semibold tracking-[0.14em] uppercase text-[#E4B4C2]/80 truncate mt-0.5">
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
            className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl text-[#F5D6DF] hover:text-white hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200/70"
          >
            <X className="w-5 h-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={toggleCollapsed}
            title={compact ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`inline-flex items-center justify-center rounded-xl text-[#EAC0CC] hover:text-white hover:bg-white/10 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200/70 ${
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
            <div className="px-2 pb-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#DFAAB9]/75">
              Workspace
            </div>
          )}

          {/* My Classes Primary Nav */}
          <button
            type="button"
            title={compact ? `My Classes (${courses.length})` : undefined}
            aria-label="My Classes"
            onClick={() => handleNavAction(onNavigateHome)}
            className={`group w-full flex items-center rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200/75 ${
              compact
                ? 'justify-center w-11 h-11 mx-auto sidebar-v11-item-rail'
                : 'justify-between gap-2 px-3 py-2.5 min-h-[44px] sidebar-v11-item'
            } ${
              !selectedCourse
                ? 'sidebar-v11-active font-extrabold'
                : 'text-[#FAEAEE] font-semibold'
            }`}
          >
            <span className={`flex items-center ${compact ? 'justify-center' : 'gap-2.5 min-w-0'}`}>
              <span
                className={`inline-flex items-center justify-center w-7 h-7 rounded-lg shrink-0 transition-transform duration-150 group-hover:scale-105 ${
                  !selectedCourse
                    ? 'bg-[#7F1D3A]/12 text-[#6B122E]'
                    : 'bg-white/[0.08] text-[#FDE68A]'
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
                    ? 'bg-[#6B122E]/12 text-[#5B0F26]'
                    : 'bg-white/[0.10] text-[#F6D3DD]'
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
              className={`group w-full flex items-center rounded-xl text-[#FAEAEE] font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200/75 ${
                compact
                  ? 'justify-center w-11 h-11 mx-auto sidebar-v11-item-rail'
                  : 'gap-2.5 px-3 py-2.5 min-h-[42px] sidebar-v11-item text-left'
              }`}
            >
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-white/[0.08] border border-white/[0.06] text-[#FDE68A] shrink-0 transition-all duration-150 group-hover:bg-white/[0.15] group-hover:scale-105">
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
                  className="w-full flex items-center justify-between px-2 py-1 rounded-lg text-[10px] font-bold uppercase tracking-[0.14em] text-[#DFAAB9]/80 hover:text-[#FFF5F7] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <span>Active Courses</span>
                    <span className="font-mono text-[10px] text-[#E9BCC9]/70 tabular-nums">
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
                  <Search className="w-3.5 h-3.5 text-[#DFAAB9]/75 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-[#E6B8C5] hover:text-white cursor-pointer"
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
                    <div className="px-3 py-2.5 text-[11px] text-[#DFABB9]/75 text-center">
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
                            className={`relative w-11 h-11 mx-auto flex items-center justify-center rounded-xl text-[11px] font-extrabold tracking-tight transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200/75 sidebar-v11-item-rail ${
                              isActive
                                ? 'sidebar-v11-course-active text-[#FFF5F7]'
                                : 'bg-white/[0.06] text-[#F4D3DC] hover:text-white'
                            }`}
                          >
                            {isActive && (
                              <span
                                aria-hidden="true"
                                className="absolute left-0.5 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-full bg-gradient-to-b from-[#FDE68A] to-[#FDA4AF]"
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
                          className={`group relative w-full flex items-center justify-between gap-2.5 px-2.5 py-2 min-h-[42px] rounded-xl text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200/75 sidebar-v11-item ${
                            isActive
                              ? 'sidebar-v11-course-active text-[#FFF5F7] font-bold'
                              : 'text-[#F2D5DD] hover:text-white font-medium'
                          }`}
                        >
                          {isActive && (
                            <span
                              aria-hidden="true"
                              className="absolute left-1 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-full bg-gradient-to-b from-[#FDE68A] to-[#FDA4AF]"
                            />
                          )}
                          <span
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-lg font-mono text-[10px] font-extrabold shrink-0 transition-transform duration-150 group-hover:scale-105 ${
                              isActive
                                ? 'bg-[#FFF5F7]/20 text-[#FDE68A] ring-1 ring-[#FDE68A]/35 ml-1'
                                : 'bg-white/[0.07] text-[#EBBBC9]'
                            }`}
                          >
                            {monogram}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] truncate leading-snug">{course.title}</div>
                            <div className="text-[10px] font-mono text-[#D9A7B6]/80 truncate">
                              {course.code}
                            </div>
                          </div>
                          <ChevronRight
                            className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 ${
                              isActive ? 'text-[#FDE68A]' : 'text-[#D8A5B4]/60 group-hover:text-[#F8DCE4]'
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
              className="w-full flex items-center justify-between px-2 py-1 rounded-lg text-[10px] font-bold uppercase tracking-[0.14em] text-[#DFAAB9]/80 hover:text-[#FFF5F7] transition-colors cursor-pointer"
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
                    className={`group relative w-full flex items-center rounded-xl text-[#F7DFE6] hover:text-white font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200/75 ${
                      compact
                        ? 'justify-center w-11 h-11 mx-auto sidebar-v11-item-rail'
                        : 'justify-between gap-2 px-2.5 py-2 min-h-[42px] sidebar-v11-item text-left'
                    }`}
                  >
                    <span className={`flex items-center ${compact ? 'justify-center' : 'gap-2.5 min-w-0'}`}>
                      <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-white/[0.07] border border-white/[0.06] shrink-0 transition-all duration-150 group-hover:bg-white/[0.15] group-hover:scale-105">
                        <Icon className={`w-4 h-4 ${item.iconTone}`} />
                      </span>
                      {!compact && <span className="text-[12.5px] truncate">{item.label}</span>}
                    </span>

                    {item.badge && (
                      <span
                        className={`inline-flex items-center justify-center rounded-full bg-gradient-to-r from-[#E11D48] to-[#BE123C] text-white font-mono text-[10px] font-extrabold tabular-nums ring-1 ring-rose-200/45 shadow-sm ${
                          compact
                            ? 'absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 text-[9px]'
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
                className="w-full flex items-center justify-between px-2 py-1 rounded-lg text-[10px] font-bold uppercase tracking-[0.14em] text-[#DFAAB9]/80 hover:text-[#FFF5F7] transition-colors cursor-pointer"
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
                    className={`group w-full flex items-center rounded-xl text-[#FFF5F7] font-bold bg-white/[0.08] border border-[#FDE68A]/22 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200/75 ${
                      compact
                        ? 'justify-center w-11 h-11 mx-auto sidebar-v11-item-rail'
                        : 'gap-2.5 px-2.5 py-2 min-h-[42px] sidebar-v11-item text-left'
                    }`}
                  >
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#FDE68A]/18 text-[#FDE68A] shrink-0 transition-transform duration-150 group-hover:scale-105">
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
                    className={`group w-full flex items-center rounded-xl text-[#F7DFE6] hover:text-white font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200/75 ${
                      compact
                        ? 'justify-center w-11 h-11 mx-auto sidebar-v11-item-rail'
                        : 'gap-2.5 px-2.5 py-2 min-h-[42px] sidebar-v11-item text-left'
                    }`}
                  >
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-white/[0.07] border border-white/[0.06] text-rose-200 shrink-0 transition-all duration-150 group-hover:bg-white/[0.15] group-hover:scale-105">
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
                    className={`group w-full flex items-center rounded-xl text-[#FDE68A] hover:text-white font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200/75 ${
                      compact
                        ? 'justify-center w-11 h-11 mx-auto sidebar-v11-item-rail'
                        : 'gap-2.5 px-2.5 py-2 min-h-[42px] sidebar-v11-item text-left'
                    }`}
                  >
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-amber-300/12 border border-amber-200/18 text-amber-200 shrink-0 transition-all duration-150 group-hover:bg-amber-300/20 group-hover:scale-105">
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
          className={`flex items-center rounded-xl bg-black/22 border border-white/[0.08] ${
            compact ? 'justify-center p-1.5' : 'gap-2.5 px-2.5 py-2'
          }`}
        >
          <img
            src={avatarSrc}
            alt={currentUser.name}
            onError={(e) => {
              e.currentTarget.src = DEFAULT_AVATAR_SVG;
            }}
            className="w-8 h-8 rounded-full object-cover bg-white/10 ring-1 ring-[#FDE68A]/40 shrink-0"
          />
          {!compact && (
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-bold text-[#FFF5F7] truncate leading-tight">
                {currentUser.name}
              </div>
              <div className="text-[10.5px] text-[#DFAAB9]/85 truncate mt-0.5">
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
      {/* Desktop Persistent Burgundy Sidebar V11 (>= lg) */}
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

      {/* Tablet & Mobile Slide-Over Burgundy Navigation Drawer (< lg) */}
      {isDrawerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Classroom Navigation Drawer"
            className="fixed inset-0 z-[60] lg:hidden flex bg-[#16030A]/65 backdrop-blur-xs animate-fade-in"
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

      {/* Mobile Compact Bottom Navigation Bar (< md, safe-area aware, >=44px touch targets, Burgundy Accents) */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#1A0810]/95 backdrop-blur-md border-t border-rose-200/60 dark:border-rose-900/50 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_22px_rgba(45,6,20,0.10)]"
      >
        <div className="grid grid-cols-5 h-14 max-w-lg mx-auto px-1.5 gap-0.5 items-center">
          <button
            type="button"
            onClick={onNavigateHome}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl transition-colors cursor-pointer ${
              !selectedCourse
                ? 'bg-[#881337]/10 dark:bg-[#FDA4AF]/14 text-[#881337] dark:text-[#FDA4AF] font-extrabold'
                : 'text-slate-600 dark:text-rose-100/70 hover:text-[#881337] dark:hover:text-[#FDA4AF] font-semibold'
            }`}
          >
            <LayoutGrid className="w-5 h-5 shrink-0" />
            <span className="text-[10px] leading-none truncate max-w-full">Classes</span>
          </button>

          <button
            type="button"
            onClick={onOpenLibrary}
            className="relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-slate-600 dark:text-rose-100/75 hover:text-[#881337] dark:hover:text-[#FDA4AF] font-semibold transition-colors cursor-pointer"
          >
            <BookOpen className="w-5 h-5 shrink-0" />
            <span className="text-[10px] leading-none truncate max-w-full">Library</span>
            {unreadLibraryCount > 0 && (
              <span className="absolute top-1 right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#9F1239] text-white font-mono text-[9px] font-extrabold flex items-center justify-center tabular-nums leading-none ring-1 ring-white dark:ring-[#1A0810]">
                {unreadLibraryCount > 9 ? '9+' : unreadLibraryCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenStudyNotebook}
            className="flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-slate-600 dark:text-rose-100/75 hover:text-[#881337] dark:hover:text-[#FDA4AF] font-semibold transition-colors cursor-pointer"
          >
            <NotebookPen className="w-5 h-5 shrink-0" />
            <span className="text-[10px] leading-none truncate max-w-full">Notes</span>
          </button>

          <button
            type="button"
            onClick={onOpenDigitalIdCard}
            className="flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-slate-600 dark:text-rose-100/75 hover:text-[#881337] dark:hover:text-[#FDA4AF] font-semibold transition-colors cursor-pointer"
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
                ? 'bg-[#881337]/10 dark:bg-[#FDA4AF]/14 text-[#881337] dark:text-[#FDA4AF] font-extrabold'
                : 'text-slate-600 dark:text-rose-100/75 hover:text-[#881337] dark:hover:text-[#FDA4AF] font-semibold'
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
