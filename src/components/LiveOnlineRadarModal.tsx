import React, { useState, useMemo } from 'react';
import {
  X,
  Radio,
  Users,
  ShieldCheck,
  GraduationCap,
  Search,
  Smartphone,
  Monitor,
  Tablet,
  Layers,
  Clock,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { User, Course, OnlinePresenceUser } from '../types/classroom';
import { resolveAvatarUrl, DEFAULT_AVATAR_SVG } from '../data/presetAvatars';

interface LiveOnlineRadarModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User;
  onlineUsers: OnlinePresenceUser[];
  allUsers: User[];
  courses: Course[];
  activeCourse?: Course | null;
}

export const LiveOnlineRadarModal: React.FC<LiveOnlineRadarModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onlineUsers,
  allUsers,
  courses,
  activeCourse,
}) => {
  const isStaff = currentUser.role === 'admin' || currentUser.role === 'co_admin';
  const [selectedCourseFilter, setSelectedCourseFilter] = useState<string>(
    activeCourse ? activeCourse.id : 'all'
  );
  const [roleFilter, setRoleFilter] = useState<'all' | 'staff' | 'student'>('all');
  const [statusTab, setStatusTab] = useState<'online' | 'offline'>('online');
  const [searchQuery, setSearchQuery] = useState('');

  const onlineUserMap = useMemo(() => {
    const map = new Map<string, OnlinePresenceUser>();
    onlineUsers.forEach((u) => {
      if (u && u.userId) map.set(u.userId, u);
    });
    return map;
  }, [onlineUsers]);

  const selectedCourseObj = useMemo(
    () => courses.find((c) => c.id === selectedCourseFilter) || null,
    [courses, selectedCourseFilter]
  );

  // Filter visible online users
  const filteredOnlineUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return onlineUsers.filter((ou) => {
      if (roleFilter === 'staff' && ou.role === 'student') return false;
      if (roleFilter === 'student' && ou.role !== 'student') return false;

      if (selectedCourseObj) {
        const isEnrolledInCourse =
          ou.role === 'admin' ||
          ou.role === 'co_admin' ||
          selectedCourseObj.enrolledStudentIds.includes(ou.userId) ||
          ou.activeCourseId === selectedCourseObj.id;
        if (!isEnrolledInCourse) return false;
      }

      if (!q) return true;
      return (
        ou.name.toLowerCase().includes(q) ||
        (isStaff && ou.username.toLowerCase().includes(q)) ||
        (ou.activeCourseTitle && ou.activeCourseTitle.toLowerCase().includes(q)) ||
        (ou.activityLabel && ou.activityLabel.toLowerCase().includes(q))
      );
    });
  }, [onlineUsers, roleFilter, selectedCourseObj, searchQuery, isStaff]);

  // Offline students in selected course (or all courses for staff)
  const offlineUsers = useMemo(() => {
    if (!isStaff) return [];
    const q = searchQuery.trim().toLowerCase();
    return allUsers.filter((u) => {
      if (onlineUserMap.has(u.id)) return false;
      if (roleFilter === 'staff' && u.role === 'student') return false;
      if (roleFilter === 'student' && u.role !== 'student') return false;
      if (selectedCourseObj && u.role === 'student') {
        if (!selectedCourseObj.enrolledStudentIds.includes(u.id)) return false;
      }
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
      );
    });
  }, [allUsers, onlineUserMap, roleFilter, selectedCourseObj, searchQuery, isStaff]);

  const onlineStaffCount = useMemo(
    () => onlineUsers.filter((u) => u.role === 'admin' || u.role === 'co_admin').length,
    [onlineUsers]
  );
  const onlineStudentCount = useMemo(
    () => onlineUsers.filter((u) => u.role === 'student').length,
    [onlineUsers]
  );

  const formatDurationOnline = (onlineAtMs?: number) => {
    if (!onlineAtMs) return 'ယခုလေးတင်';
    const diffMins = Math.max(1, Math.floor((Date.now() - onlineAtMs) / 60000));
    if (diffMins < 60) return `${diffMins} မိနစ်ကြာ Online`;
    const hrs = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    return `${hrs} နာရီ ${mins} မိနစ်ကြာ Online`;
  };

  const renderDeviceIcon = (device?: 'Mobile' | 'Tablet' | 'Desktop') => {
    if (device === 'Mobile') return <Smartphone className="w-3.5 h-3.5 text-emerald-500" />;
    if (device === 'Tablet') return <Tablet className="w-3.5 h-3.5 text-indigo-500" />;
    return <Monitor className="w-3.5 h-3.5 text-sky-500" />;
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4">
      <div className="neu-raised rounded-3xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden border border-emerald-500/30 shadow-2xl">
        {/* Top Radar Header */}
        <div className="bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 px-4 sm:px-6 py-4 text-white flex items-center justify-between gap-3 shrink-0 border-b border-emerald-500/25">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 border-2 border-slate-900" />
              </span>
              <Radio className="w-5 h-5 text-emerald-300 animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] sm:text-[11px] font-mono uppercase tracking-widest text-emerald-300 font-extrabold">
                  🟢 SUPABASE PRO LIVE PRESENCE RADAR
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 text-[10px] font-mono font-extrabold">
                  REAL-TIME SYNC
                </span>
              </div>
              <h2 className="text-sm sm:text-lg font-extrabold tracking-tight text-white truncate">
                လက်ရှိ Online ရောက်ရှိနေသော ဆရာနှင့် ကျောင်းသားများ ({onlineUsers.length} ဦး)
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
            title="ပိတ်မည်"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="px-4 sm:px-6 py-3 bg-slate-100/95 dark:bg-slate-900/95 border-b border-slate-200/80 dark:border-slate-800 space-y-3 shrink-0">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="neu-inset-sm rounded-2xl p-2.5 sm:p-3 flex items-center gap-2.5 border border-emerald-500/25">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 font-extrabold">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 truncate">
                  စုစုပေါင်း Online
                </div>
                <div className="text-sm sm:text-base font-extrabold text-emerald-700 dark:text-emerald-300 font-mono">
                  {onlineUsers.length} ဦး
                </div>
              </div>
            </div>

            <div className="neu-inset-sm rounded-2xl p-2.5 sm:p-3 flex items-center gap-2.5 border border-amber-500/20">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 truncate">
                  ဆရာ / Co-Admin
                </div>
                <div className="text-sm sm:text-base font-extrabold text-amber-700 dark:text-amber-300 font-mono">
                  {onlineStaffCount} ဦး
                </div>
              </div>
            </div>

            <div className="neu-inset-sm rounded-2xl p-2.5 sm:p-3 flex items-center gap-2.5 border border-indigo-500/20">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <GraduationCap className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 truncate">
                  ကျောင်းသားများ
                </div>
                <div className="text-sm sm:text-base font-extrabold text-indigo-700 dark:text-indigo-300 font-mono">
                  {onlineStudentCount} ဦး
                </div>
              </div>
            </div>
          </div>

          {/* Filter Controls: Online vs Offline (for Staff), Course Filter, Role Filter & Search */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setStatusTab('online')}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-all ${
                  statusTab === 'online'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'neu-btn text-slate-600 dark:text-slate-300'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-current" />
                <span>🟢 လက်ရှိ Online ({filteredOnlineUsers.length})</span>
              </button>

              {isStaff && (
                <button
                  type="button"
                  onClick={() => setStatusTab('offline')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-all ${
                    statusTab === 'offline'
                      ? 'bg-slate-700 text-white shadow-xs'
                      : 'neu-btn text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span>⚪ Offline ဖြစ်နေသူ ({offlineUsers.length})</span>
                </button>
              )}

              {/* Course Filter Dropdown */}
              <select
                value={selectedCourseFilter}
                onChange={(e) => setSelectedCourseFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300/80 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <option value="all">🏫 အတန်းအားလုံး (All Classes)</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    [{c.code}] {c.title}
                  </option>
                ))}
              </select>

              {/* Role Filter Pills */}
              <div className="inline-flex rounded-xl bg-white/80 dark:bg-slate-800/80 p-0.5 border border-slate-200 dark:border-slate-700">
                {[
                  { id: 'all', label: 'အားလုံး' },
                  { id: 'staff', label: 'ဆရာ' },
                  { id: 'student', label: 'ကျောင်းသား' },
                ].map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRoleFilter(r.id as 'all' | 'staff' | 'student')}
                    className={`px-2 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition-all ${
                      roleFilter === r.id
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-52 shrink-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isStaff ? 'အမည် / @username ရှာရန်...' : 'အမည်ဖြင့် ရှာရန်...'}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300/80 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>
        </div>

        {/* Main Scrollable User Radar Grid */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3">
          {statusTab === 'online' ? (
            filteredOnlineUsers.length === 0 ? (
              <div className="neu-inset rounded-2xl p-8 text-center space-y-2">
                <Users className="w-8 h-8 text-emerald-500 mx-auto opacity-75" />
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  ရွေးချယ်ထားသော စစ်ထုတ်မှုအောက်တွင် လက်ရှိ Online ဝင်နေသူ မရှိသေးပါ
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredOnlineUsers.map((ou) => {
                  const isSelf = ou.userId === currentUser.id;
                  const isInstructorRole = ou.role === 'admin' || ou.role === 'co_admin';
                  return (
                    <div
                      key={ou.userId}
                      className={`p-3.5 rounded-2xl border transition-all flex items-start justify-between gap-3 ${
                        isSelf
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400/60 dark:border-emerald-600/50 shadow-xs'
                          : isInstructorRole
                          ? 'bg-amber-50/40 dark:bg-amber-950/20 border-amber-300/60 dark:border-amber-700/40'
                          : 'bg-white/90 dark:bg-slate-900/80 border-slate-200/80 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {/* Avatar with pulsing green online dot */}
                        <div className="relative shrink-0">
                          {ou.role === 'admin' ? (
                            <img
                              src={resolveAvatarUrl(ou.avatar)}
                              alt={ou.name}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = DEFAULT_AVATAR_SVG;
                              }}
                              className="w-11 h-11 rounded-full object-contain bg-white p-0.5 border-2 border-emerald-500 shadow-xs"
                            />
                          ) : ou.role === 'co_admin' ? (
                            <div className="w-11 h-11 rounded-2xl bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 font-extrabold text-sm flex items-center justify-center border-2 border-emerald-500">
                              👥
                            </div>
                          ) : (
                            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 text-white font-extrabold text-sm flex items-center justify-center border-2 border-emerald-400 shadow-xs">
                              {ou.name.trim().charAt(0).toUpperCase() || 'S'}
                            </div>
                          )}
                          <span
                            className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5"
                            title="Online Now"
                          >
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 border-2 border-white dark:border-slate-900" />
                          </span>
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                              {ou.name}
                            </span>
                            {isSelf && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold">
                                You (သင်)
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                                ou.role === 'admin'
                                  ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                                  : ou.role === 'co_admin'
                                  ? 'bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-300'
                                  : 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                              }`}
                            >
                              {ou.role === 'admin'
                                ? 'Lead Mentor (Admin)'
                                : ou.role === 'co_admin'
                                ? 'Co-Admin'
                                : 'Student'}
                            </span>
                          </div>

                          {(isStaff || isSelf) && (
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                              @{ou.username}
                            </div>
                          )}

                          {/* Live Activity & Active Classroom Badge (Visible to Staff or Self) */}
                          {(isStaff || isSelf) && (
                            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                              {ou.activeCourseCode && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20 text-[10px] font-extrabold">
                                  <Layers className="w-3 h-3" />
                                  <span>{ou.activeCourseCode}</span>
                                </span>
                              )}
                              {ou.activityLabel && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20 text-[10px] font-bold truncate max-w-full">
                                  <Sparkles className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{ou.activityLabel}</span>
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right Side: Online Status Pill, Device & Duration */}
                      <div className="flex flex-col items-end justify-between gap-1.5 shrink-0 text-right">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/90 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 text-[10px] font-extrabold">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                          <span>Online Now</span>
                        </span>

                        {isStaff && (
                          <div className="flex items-center gap-1 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                            {renderDeviceIcon(ou.deviceType)}
                            <span>{ou.deviceType || 'Device'}</span>
                          </div>
                        )}

                        <div className="flex items-center gap-1 text-[10px] text-slate-400 dark:text-slate-500 font-medium">
                          <Clock className="w-3 h-3" />
                          <span>{formatDurationOnline(ou.onlineAtMs)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            /* Offline Users Tab (For Admin & Co-Admin to quickly see who is not online yet) */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {offlineUsers.length === 0 ? (
                <div className="col-span-2 neu-inset rounded-2xl p-8 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    ကျောင်းသားအားလုံး Online ရောက်ရှိနေပါသည်!
                  </p>
                </div>
              ) : (
                offlineUsers.slice(0, 120).map((u) => (
                  <div
                    key={u.id}
                    className="p-3 rounded-2xl bg-white/60 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3 opacity-80"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative shrink-0">
                        <div className="w-9 h-9 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-extrabold text-xs flex items-center justify-center">
                          {u.name.trim().charAt(0).toUpperCase() || 'U'}
                        </div>
                        <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-slate-400 border-2 border-white dark:border-slate-900" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                          {u.name}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          @{u.username} {u.phone ? `· ${u.phone}` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px] font-bold shrink-0">
                      Offline
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 bg-slate-100/95 dark:bg-slate-900/95 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs">
          <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400 font-semibold">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            <span>
              Classroom ဖွင့်ထားသူတိုင်းကို Supabase Pro Realtime Presence ဖြင့် အလိုအလျောက် တိုက်ရိုက် ချိတ်ဆက်ပြသပေးနေပါသည်။
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl neu-btn-primary font-extrabold cursor-pointer"
          >
            ပိတ်မည်
          </button>
        </div>
      </div>
    </div>
  );
};
