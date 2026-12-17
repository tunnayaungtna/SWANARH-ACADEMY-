import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Course, User } from '../../types/classroom';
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
  Send,
} from 'lucide-react';

export interface AdaptiveAppShellProps {
  currentUser: User;
  courses: Course[];
  selectedCourse: Course | null;
  onNavigateHome: () => void;
  onSelectCourse: (course: Course) => void;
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

/**
 * AdaptiveAppShell — Unified Single-Source-of-Truth Navigation Architecture
 * - Desktop (>= lg): Stable persistent left sidebar (w-64 shrink-0) + centered fluid workspace (max-w-6xl mx-auto)
 * - Tablet (md..lg): Collapsible slide-over drawer + comfortable container padding
 * - Mobile (< md): Compact fixed bottom thumb-zone navigation bar (safe-area aware, >=44px tap targets) + slide-over drawer
 */
export const AdaptiveAppShell: React.FC<AdaptiveAppShellProps> = ({
  currentUser,
  courses,
  selectedCourse,
  onNavigateHome,
  onSelectCourse,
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

  useEffect(() => {
    if (!isDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseDrawer();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDrawerOpen, onCloseDrawer]);

  const handleNavAction = (fn: () => void) => {
    onCloseDrawer();
    fn();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-5 pr-0.5">
        {/* Section 1: Workspace & Courses */}
        <div className="space-y-1">
          <div className="px-2.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Classroom Workspace
          </div>

          <button
            type="button"
            onClick={() => handleNavAction(onNavigateHome)}
            className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
              !selectedCourse
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <LayoutGrid className="w-4 h-4 shrink-0" />
              <span className="truncate">My Classes</span>
            </span>
            <span
              className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold shrink-0 ${
                !selectedCourse
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {courses.length}
            </span>
          </button>

          {courses.length > 0 && (
            <div className="pt-1.5 space-y-1">
              <div className="px-2.5 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Active Courses
              </div>
              <div className="space-y-0.5 max-h-56 overflow-y-auto overscroll-contain pr-0.5">
                {courses.map((course) => {
                  const isActive = selectedCourse?.id === course.id;
                  return (
                    <button
                      key={course.id}
                      type="button"
                      onClick={() => handleNavAction(() => onSelectCourse(course))}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[40px] rounded-xl text-left transition-all cursor-pointer ${
                        isActive
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 ring-1 ring-indigo-500/30 font-extrabold'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 font-semibold'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs truncate leading-snug">{course.title}</div>
                        <div className="text-[10px] font-mono text-slate-400 dark:text-slate-500 truncate">
                          {course.code}
                        </div>
                      </div>
                      <ChevronRight
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-indigo-500' : 'text-slate-400/70'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Section 2: Academy Resources */}
        <div className="space-y-1 pt-2 border-t border-slate-200/70 dark:border-slate-800">
          <div className="px-2.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Academy Hub
          </div>

          <button
            type="button"
            onClick={() => handleNavAction(onOpenLibrary)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer text-left"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="truncate">Library စာကြည့်တိုက်</span>
            </span>
            {unreadLibraryCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-white font-mono text-[10px] font-extrabold tabular-nums shrink-0 shadow-xs">
                {unreadLibraryCount > 9 ? '9+' : unreadLibraryCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleNavAction(onOpenWebsite)}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer text-left"
          >
            <Globe className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="truncate">စွမ်းအား Website</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavAction(onOpenStudyNotebook)}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer text-left"
          >
            <NotebookPen className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="truncate">မှတ်စုစာအုပ်</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavAction(onOpenDigitalIdCard)}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer text-left"
          >
            <Award className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="truncate">Digital ID ကတ်</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavAction(onOpenRules)}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer text-left"
          >
            <ScrollText className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
            <span className="truncate">စည်းကမ်းချက်များ</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavAction(onOpenGuide)}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer text-left"
          >
            <HelpCircle className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
            <span className="truncate">အသုံးပြုနည်း Guide</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavAction(onOpenTelegramHotline)}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors cursor-pointer text-left"
          >
            <Send className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <span className="truncate">Telegram Hotline</span>
          </button>
        </div>

        {/* Section 3: Admin & Co-Admin Management */}
        {isStaff && (
          <div className="space-y-1 pt-2 border-t border-slate-200/70 dark:border-slate-800">
            <div className="px-2.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Faculty Controls
            </div>

            {onOpenCreateCourse && (
              <button
                type="button"
                onClick={() => handleNavAction(onOpenCreateCourse)}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors cursor-pointer text-left"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="truncate">Create Class</span>
              </button>
            )}

            {onOpenStudentDirectory && (
              <button
                type="button"
                onClick={() => handleNavAction(onOpenStudentDirectory)}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer text-left"
              >
                <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="truncate">Manage Users</span>
              </button>
            )}

            {currentUser.role === 'admin' && onOpenAuditLog && (
              <button
                type="button"
                onClick={() => handleNavAction(onOpenAuditLog)}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors cursor-pointer text-left"
              >
                <Shield className="w-4 h-4 shrink-0" />
                <span className="truncate">Audit Log</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex-1 w-full max-w-[1600px] mx-auto flex min-w-0 relative">
      {/* Desktop Persistent Left Sidebar (>= lg) */}
      <aside
        aria-label="Primary Classroom Navigation"
        className="hidden lg:flex flex-col w-64 shrink-0 sticky top-[5rem] self-start h-[calc(100dvh-5.75rem)] py-4 pl-4 pr-1"
      >
        <div className="neu-raised rounded-2xl flex-1 min-h-0 flex flex-col p-3 overflow-hidden">
          {sidebarContent}
        </div>
      </aside>

      {/* Tablet & Mobile Slide-Over Navigation Drawer (< lg) */}
      {isDrawerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Classroom Navigation Drawer"
            className="fixed inset-0 z-[60] lg:hidden flex bg-slate-950/60 backdrop-blur-xs animate-fade-in"
            onClick={onCloseDrawer}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-72 max-w-[85vw] h-[100dvh] bg-white dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                    SwanArh Classroom
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    @{currentUser.username}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onCloseDrawer}
                  aria-label="Close navigation menu"
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1 min-h-0 p-3 pb-[max(1rem,env(safe-area-inset-bottom))] overflow-hidden flex flex-col">
                {sidebarContent}
              </div>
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
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/94 dark:bg-slate-900/94 backdrop-blur-md border-t border-slate-200/85 dark:border-slate-800 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_22px_rgba(15,23,42,0.08)]"
      >
        <div className="grid grid-cols-5 h-14 max-w-lg mx-auto px-1">
          <button
            type="button"
            onClick={onNavigateHome}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl transition-colors cursor-pointer ${
              !selectedCourse
                ? 'text-indigo-600 dark:text-indigo-400 font-extrabold'
                : 'text-slate-500 dark:text-slate-400 font-semibold'
            }`}
          >
            <LayoutGrid className="w-5 h-5 shrink-0" />
            <span className="text-[10px] leading-none truncate max-w-full">Classes</span>
          </button>

          <button
            type="button"
            onClick={onOpenLibrary}
            className="relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 font-semibold transition-colors cursor-pointer"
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
            className="flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 font-semibold transition-colors cursor-pointer"
          >
            <NotebookPen className="w-5 h-5 shrink-0" />
            <span className="text-[10px] leading-none truncate max-w-full">Notes</span>
          </button>

          <button
            type="button"
            onClick={onOpenDigitalIdCard}
            className="flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 font-semibold transition-colors cursor-pointer"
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
                ? 'text-indigo-600 dark:text-indigo-400 font-extrabold'
                : 'text-slate-600 dark:text-slate-300 font-semibold'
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
