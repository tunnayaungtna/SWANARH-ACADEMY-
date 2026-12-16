import React, { useState, useEffect } from 'react';
import {
  Course,
  User,
  PrivateNote,
  PrivateNoteCategory,
  PrivateNoteStatus,
  AttendanceSession,
  AttendanceStatus,
} from '../types/classroom';
import { ClassroomDB } from '../services/storage';
import {
  Lock,
  Send,
  CheckCircle2,
  Clock,
  XCircle,
  Calendar,
  BookOpen,
  MessageSquare,
  Search,
  Trash2,
  Edit3,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Reply,
  Zap,
  Plus,
  X,
} from 'lucide-react';

interface QuickReplyTemplate {
  id: string;
  label: string;
  text: string;
  isCustom?: boolean;
}

const CUSTOM_QUICK_REPLIES_STORAGE_KEY = 'swanarh_quick_reply_templates_v1';

const DEFAULT_QUICK_REPLY_TEMPLATES: QuickReplyTemplate[] = [
  {
    id: 'qr_present',
    label: '✓ Present ပေးပြီး',
    text: 'ကျောင်းတက်ချိန် (Present) အမှန်ခြစ်ပေးပြီးဖြစ်ပါသည်ခင်ဗျာ။',
  },
  {
    id: 'qr_late',
    label: '⏰ Late ပေးပြီး',
    text: 'ကျောင်းတက်ချိန် (Late - နောက်ကျ) မှတ်တမ်းတင်ပေးပြီးဖြစ်ပါသည်ခင်ဗျာ။',
  },
  {
    id: 'qr_leave_ok',
    label: '🗓️ ခွင့်လက်ခံပြီး',
    text: 'ခွင့်တိုင်ကြားစာကို လက်ခံမှတ်သားပေးပြီးဖြစ်ပါသည်။ သင်ခန်းစာ Video နှင့် Post များကို အချိန်မီ ပြန်လည်လေ့လာပေးပါခင်ဗျာ။',
  },
  {
    id: 'qr_check_stream',
    label: '📚 သင်ခန်းစာ ပြန်ကြည့်ရန်',
    text: 'သင်ခန်းစာအသေးစိတ်ကို Stream Tab ရှိ သက်ဆိုင်ရာ Post နှင့် Video များတွင် ပြန်လည်ကြည့်ရှုလေ့လာနိုင်ပါသည်ခင်ဗျာ။',
  },
  {
    id: 'qr_exam_form',
    label: '📝 Exam / Form လမ်းညွှန်',
    text: 'Exam Room & Data Forms ကို Stream သို့မဟုတ် Exam Room ခလုတ်မှတစ်ဆင့် ဝင်ရောက်ဖြေဆိုနိုင်ပါသည်ခင်ဗျာ။',
  },
  {
    id: 'qr_book_delivery',
    label: '📦 စာအုပ်ပို့ဆောင်ရေး',
    text: 'စာအုပ်ပို့ဆောင်မှု အခြေအနေနှင့် Tracking အချက်အလက်ကို စာအုပ်ပို့ဆောင်မှု (Book Delivery) Tab တွင် ဝင်ရောက်ကြည့်ရှုနိုင်ပါသည်ခင်ဗျာ။',
  },
  {
    id: 'qr_noted',
    label: '🙏 မှတ်သားထားပါပြီ',
    text: 'ဟုတ်ကဲ့ သေချာမှတ်သားထားပေးပါပြီခင်ဗျာ။ ကျေးဇူးတင်ပါသည်။',
  },
];

interface PrivateNotesViewProps {
  course: Course;
  currentUser: User;
  onRefresh: () => void;
}

export const PrivateNotesView: React.FC<PrivateNotesViewProps> = ({
  course,
  currentUser,
  onRefresh,
}) => {
  const isInstructor = currentUser.role === 'admin' || currentUser.role === 'co_admin';

  // Student compose state
  const [category, setCategory] = useState<PrivateNoteCategory>('question');
  const [subject, setSubject] = useState('');
  const [leaveDate, setLeaveDate] = useState(() => ClassroomDB.getLocalTodayIso());
  const [content, setContent] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Instructor filter & reply state
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'resolved'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | PrivateNoteCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [livePeerNotice, setLivePeerNotice] = useState<string | null>(null);
  const [, setTypingTick] = useState(0);

  // Per-note selected attendance session ID for 1-Click Quick Attendance Marking
  const [selectedSessionByNote, setSelectedSessionByNote] = useState<Record<string, string>>({});
  const [quickAttendanceToast, setQuickAttendanceToast] = useState<Record<string, string>>({});

  // Quick Reply Templates (Canned Responses) state for instructors
  const [customTemplates, setCustomTemplates] = useState<QuickReplyTemplate[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_QUICK_REPLIES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [addingTemplateForNoteId, setAddingTemplateForNoteId] = useState<string | null>(null);
  const [newTemplateLabel, setNewTemplateLabel] = useState('');
  const [newTemplateText, setNewTemplateText] = useState('');

  const allQuickReplyTemplates: QuickReplyTemplate[] = [
    ...DEFAULT_QUICK_REPLY_TEMPLATES,
    ...customTemplates,
  ];

  const handleSaveCustomTemplate = (noteId?: string) => {
    const cleanLabel = newTemplateLabel.trim();
    const cleanText = newTemplateText.trim();
    if (!cleanLabel || !cleanText) return;
    const created: QuickReplyTemplate = {
      id: `custom_qr_${Date.now()}`,
      label: cleanLabel,
      text: cleanText,
      isCustom: true,
    };
    const updated = [...customTemplates, created];
    setCustomTemplates(updated);
    try {
      localStorage.setItem(CUSTOM_QUICK_REPLIES_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore storage quota errors
    }
    setNewTemplateLabel('');
    setNewTemplateText('');
    setAddingTemplateForNoteId(null);
    if (noteId) {
      setReplyDrafts((prev) => ({
        ...prev,
        [noteId]: prev[noteId]?.trim() ? `${prev[noteId].trim()} ${cleanText}` : cleanText,
      }));
    }
  };

  const handleDeleteCustomTemplate = (templateId: string) => {
    const updated = customTemplates.filter((t) => t.id !== templateId);
    setCustomTemplates(updated);
    try {
      localStorage.setItem(CUSTOM_QUICK_REPLIES_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  const notes = ClassroomDB.getPrivateNotes(course.id, currentUser);
  const attendanceSessions = ClassroomDB.getAttendanceSessions(course.id);

  // Pull latest private notes from cloud FIRST before marking read so we never overwrite a colleague's reply
  useEffect(() => {
    let mounted = true;
    ClassroomDB.markPrivateNotesReadForCourse(course.id, currentUser);
    onRefresh();
    ClassroomDB.syncPrivateNotesFromCloud(true).then((changed) => {
      if (mounted) {
        ClassroomDB.markPrivateNotesReadForCourse(course.id, currentUser);
        if (changed) {
          onRefresh();
        }
      }
    });
    return () => {
      mounted = false;
    };
  }, [course.id, currentUser.id]);

  // Listen for instant WebSocket patches (new student note, colleague's completed reply, or colleague typing)
  useEffect(() => {
    const handleRealtimeNoteUpdate = (evt: Event) => {
      const customEvt = evt as CustomEvent<{
        newlyRepliedNotes?: PrivateNote[];
        typingChanged?: boolean;
      }>;
      const newlyReplied = customEvt.detail?.newlyRepliedNotes || [];
      if (isInstructor && newlyReplied.length > 0) {
        const forThisCourse = newlyReplied.filter(
          (n) => n.courseId === course.id && n.repliedById !== currentUser.id
        );
        if (forThisCourse.length > 0) {
          const latest = forThisCourse[0];
          setEditingNoteId((prev) => (prev === latest.id ? null : prev));
          setLivePeerNotice(
            `✅ ဆရာ ${latest.repliedByName || 'Instructor'} မှ "${latest.studentName}" ၏ သီးသန့်စာကို ယခုလေးတင် ပြန်လည်ဖြေကြားပြီးဖြစ်ပါသည်! (ထပ်မံဖြေကြားရန် မလိုအပ်တော့ပါ)`
          );
          setTimeout(() => setLivePeerNotice(null), 6000);
        }
      }
      setTypingTick((t) => t + 1);
      onRefresh();
    };
    window.addEventListener('private-note-realtime-update', handleRealtimeNoteUpdate);
    const typingExpiryTimer = setInterval(() => {
      setTypingTick((t) => t + 1);
    }, 3_000);
    return () => {
      window.removeEventListener('private-note-realtime-update', handleRealtimeNoteUpdate);
      clearInterval(typingExpiryTimer);
    };
  }, [course.id, currentUser.id, isInstructor]);

  // Fast fallback poll while inside the Private Notes tab (12s for Instructors, 20s for Students)
  useEffect(() => {
    let mounted = true;
    const pollMs = isInstructor ? 12_000 : 20_000;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        ClassroomDB.syncPrivateNotesFromCloud(false).then((changed) => {
          if (mounted && changed) {
            onRefresh();
          }
        });
      }
    }, pollMs);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [course.id, isInstructor]);

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      await ClassroomDB.syncPrivateNotesFromCloud(true);
      onRefresh();
    } finally {
      setIsSyncing(false);
    }
  };

  // Auto-detect the best matching AttendanceSession for a student's Private Note
  const resolveDefaultSessionForNote = (note: PrivateNote): AttendanceSession | undefined => {
    if (attendanceSessions.length === 0) return undefined;

    // 1. Exact match on note.leaveDate
    if (note.leaveDate) {
      const byLeaveDate = attendanceSessions.find((s) => s.date === note.leaveDate);
      if (byLeaveDate) return byLeaveDate;
    }

    // 2. Check if note subject or content mentions an ISO date (YYYY-MM-DD) or DD/MM/YYYY or DD-MM-YYYY
    const combinedText = `${note.subject} ${note.content}`;
    const isoMatch = combinedText.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (isoMatch) {
      const byIso = attendanceSessions.find((s) => s.date === isoMatch[1]);
      if (byIso) return byIso;
    }
    const dmyMatch = combinedText.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
    if (dmyMatch) {
      const dd = dmyMatch[1].padStart(2, '0');
      const mm = dmyMatch[2].padStart(2, '0');
      const yyyy = dmyMatch[3];
      const byDmy = attendanceSessions.find((s) => s.date === `${yyyy}-${mm}-${dd}`);
      if (byDmy) return byDmy;
    }

    // 3. Match the date the note was created
    if (note.createdAtMs) {
      const d = new Date(note.createdAtMs);
      const createdIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      const byCreated = attendanceSessions.find((s) => s.date === createdIso);
      if (byCreated) return byCreated;
    }

    // 4. Most recent session where the student is not yet marked 'present'
    const latestUnmarked = attendanceSessions.find(
      (s) => s.records?.[note.studentId]?.status !== 'present'
    );
    return latestUnmarked || attendanceSessions[0];
  };

  // 1-Click Quick Attendance Mark right inside the Private Note card (without auto-replying so instructor/co-admin replies manually)
  const handleQuickMarkAttendance = (
    note: PrivateNote,
    session: AttendanceSession,
    targetAttendanceStatus: AttendanceStatus
  ) => {
    const studentUser: User = ClassroomDB.getAllUsers().find((u) => u.id === note.studentId) || {
      id: note.studentId,
      name: note.studentName,
      username: note.studentUsername,
      email: '',
      phone: '',
      role: 'student',
      avatar: '',
    };

    const statusMyanmarLabel =
      targetAttendanceStatus === 'present'
        ? 'Present (တက်ရောက်)'
        : targetAttendanceStatus === 'late'
        ? 'Late (နောက်ကျ)'
        : targetAttendanceStatus === 'excused'
        ? 'Excused (ခွင့်)'
        : 'Absent (ပျက်ကွက်)';

    ClassroomDB.instructorMarkAttendance(
      session.id,
      studentUser,
      targetAttendanceStatus,
      `သီးသန့်စာမှ 1-Click ဖြင့် ${statusMyanmarLabel} ပေးပြီး (${currentUser.name})`
    );

    setQuickAttendanceToast((prev) => ({
      ...prev,
      [note.id]: `✅ ${note.studentName} (@${note.studentUsername}) ကို ${session.date} အတွက် "${statusMyanmarLabel}" အဖြစ် မှတ်တမ်းတင်ပေးပြီးပါပြီ! (အောက်ရှိ စာပြန်သည့်အကွက်တွင် ဆရာကိုယ်တိုင် စာပြန်နိုင်ပါသည်)`,
    }));
    setTimeout(() => {
      setQuickAttendanceToast((prev) => {
        const next = { ...prev };
        delete next[note.id];
        return next;
      });
    }, 5000);

    onRefresh();
  };

  const handleStudentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!content.trim()) {
      setSubmitError('ကျေးဇူးပြု၍ မေးမြန်းလိုသော အကြောင်းအရာ သို့မဟုတ် တင်ပြလိုသော အကြောင်းပြချက်ကို ရေးသားပါ။');
      return;
    }
    try {
      ClassroomDB.createPrivateNote(
        {
          courseId: course.id,
          category,
          subject: subject.trim(),
          leaveDate:
            category === 'leave_request' || category === 'attendance_request'
              ? leaveDate
              : undefined,
          content: content.trim(),
        },
        currentUser
      );
      setSubject('');
      setContent('');
      setSubmitSuccess(
        'သင်၏ သီးသန့်စာကို ဆရာ (Admin / Co-Admin) ထံသို့ အောင်မြင်စွာ ပေးပို့ပြီးပါပြီ! ဆရာ ပြန်လည်ဖြေကြားသည့်အခါ အပေါ်ဆုံး ခေါင်းလောင်းပုံ (Notification Bell) နှင့် ဤစာမျက်နှာတွင် ချက်ချင်း ပေါ်လာပါမည်။'
      );
      onRefresh();
      setTimeout(() => setSubmitSuccess(null), 5000);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'စာပေးပို့ရာတွင် အမှားဖြစ်ပေါ်ခဲ့ပါသည်။');
    }
  };

  const handleInstructorReply = (
    note: PrivateNote,
    newStatus: Exclude<PrivateNoteStatus, 'pending'>
  ) => {
    const draft = (replyDrafts[note.id] ?? note.replyContent ?? '').trim();
    ClassroomDB.replyToPrivateNote(note.id, draft, newStatus, currentUser);
    setEditingNoteId(null);
    onRefresh();
  };

  const handleDeleteNote = (noteId: string) => {
    ClassroomDB.deletePrivateNote(noteId, currentUser);
    setConfirmDeleteId(null);
    onRefresh();
  };

  const pendingCount = notes.filter((n) => n.status === 'pending').length;
  const resolvedCount = notes.filter((n) => n.status !== 'pending').length;

  const filteredNotes = notes.filter((n) => {
    if (statusFilter === 'pending' && n.status !== 'pending') return false;
    if (statusFilter === 'resolved' && n.status === 'pending') return false;
    if (categoryFilter !== 'all' && n.category !== categoryFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        n.studentName.toLowerCase().includes(q) ||
        n.studentUsername.toLowerCase().includes(q) ||
        n.subject.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        (n.replyContent || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const renderCategoryBadge = (cat: PrivateNoteCategory, noteLeaveDate?: string) => {
    if (cat === 'attendance_request') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl bg-cyan-100 dark:bg-cyan-950/70 text-cyan-800 dark:text-cyan-300 text-[11px] font-bold border border-cyan-300/60 dark:border-cyan-800/60">
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span>Attendance မနှိပ်မိ၍ တင်ပြချက်{noteLeaveDate ? ` (${noteLeaveDate})` : ''}</span>
        </span>
      );
    }
    if (cat === 'leave_request') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[11px] font-bold border border-amber-300/60 dark:border-amber-800/60">
          <Calendar className="w-3 h-3 shrink-0" />
          <span>ခွင့်တိုင်ကြားစာ{noteLeaveDate ? ` (${noteLeaveDate})` : ''}</span>
        </span>
      );
    }
    if (cat === 'question') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 text-[11px] font-bold border border-indigo-300/60 dark:border-indigo-800/60">
          <BookOpen className="w-3 h-3 shrink-0" />
          <span>သင်ခန်းစာ မေးခွန်း</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold border border-emerald-300/60 dark:border-emerald-800/60">
        <MessageSquare className="w-3 h-3 shrink-0" />
        <span>သီးသန့် တင်ပြချက်</span>
      </span>
    );
  };

  const renderStatusBadge = (status: PrivateNoteStatus) => {
    if (status === 'pending') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[11px] font-extrabold border border-rose-300/60 dark:border-rose-800/60">
          <Clock className="w-3 h-3 shrink-0 animate-pulse" />
          <span>မဖြေရသေး (Pending)</span>
        </span>
      );
    }
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[11px] font-extrabold border border-emerald-300/60 dark:border-emerald-800/60">
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span>ခွင့်ပြုပြီး (Approved)</span>
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-extrabold border border-slate-300 dark:border-slate-700">
          <XCircle className="w-3 h-3 shrink-0 text-rose-500" />
          <span>ငြင်းပယ်ထားသည် (Declined)</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 text-[11px] font-extrabold border border-indigo-300/60 dark:border-indigo-800/60">
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        <span>ဖြေကြားပြီး (Replied)</span>
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Privacy & Feature Banner */}
      <div className="neu-raised rounded-3xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-indigo-500/15">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className="neu-inset-sm p-3 rounded-2xl text-indigo-600 dark:text-indigo-400 shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                {isInstructor
                  ? 'ကျောင်းသား သီးသန့်မေးခွန်းများ၊ ခွင့်တိုင်စာနှင့် Attendance တင်ပြချက်များ'
                  : 'ဆရာသို့ သီးသန့်မေးမြန်းရန်၊ ခွင့်တိုင်ရန်နှင့် Attendance တင်ပြရန်'}
              </h3>
              <span className="px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                🔒 1-on-1 Private
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              {isInstructor
                ? 'ကျောင်းသားစာကတ်တိုင်းတွင် ပါဝင်သော "⚡ 1-Click Quick Attendance" ဘားဖြင့် Attendance Tab သို့ လုံးဝသွားစရာမလိုဘဲ ရက်စွဲရွေး၍ "✅ Present ပေးမည်" ကို တစ်ချက်တည်း နှိပ်နိုင်ပြီး အောက်ရှိ အကွက်မှ ဆရာကိုယ်တိုင် စာပြန်နိုင်ပါသည်။'
                : 'သင်ခန်းစာ မေးခွန်းများ၊ ခွင့်တိုင်စာများနှင့် Attendance မနှိပ်မိလိုက်သည့် ရက်စွဲများကို ဆရာ (Admin / Co-Admin) ထံသို့ သီးသန့် ပေးပို့နိုင်ပါသည်။'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleManualSync}
          disabled={isSyncing}
          className="neu-btn px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer self-end sm:self-center shrink-0"
          title="နောက်ဆုံးရ စာများကို ပြန်လည်ရယူရန်"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 ${isSyncing ? 'animate-spin' : ''}`} />
          <span>Sync</span>
        </button>
      </div>

      {livePeerNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{livePeerNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setLivePeerNotice(null)}
            className="text-xs underline shrink-0 cursor-pointer"
          >
            ပိတ်မည်
          </button>
        </div>
      )}

      {/* STUDENT COMPOSE FORM */}
      {!isInstructor && (
        <form
          onSubmit={handleStudentSubmit}
          className="neu-card rounded-3xl p-4 sm:p-6 space-y-4 border border-slate-200/70 dark:border-slate-800"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/60 dark:border-slate-800">
            <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Send className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>စာအသစ် ပေးပို့ရန် (Send New Private Note / Attendance or Leave Request)</span>
            </h4>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {course.code}
            </span>
          </div>

          {/* Category Selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              ၁။ အမျိုးအစား ရွေးချယ်ပါ (Select Category)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={() => setCategory('question')}
                className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2.5 transition-all cursor-pointer text-left ${
                  category === 'question'
                    ? 'neu-inset ring-2 ring-indigo-500/40 text-indigo-700 dark:text-indigo-300'
                    : 'neu-btn text-slate-600 dark:text-slate-300'
                }`}
              >
                <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <div>
                  <div>သင်ခန်းစာ မေးခွန်း</div>
                  <div className="text-[10px] font-normal opacity-75">Lesson Question</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCategory('attendance_request');
                  const latestMissed = attendanceSessions.find(
                    (s) => s.records?.[currentUser.id]?.status !== 'present'
                  );
                  if (latestMissed) {
                    setLeaveDate(latestMissed.date);
                  }
                }}
                className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2.5 transition-all cursor-pointer text-left ${
                  category === 'attendance_request'
                    ? 'neu-inset ring-2 ring-cyan-500/40 text-cyan-800 dark:text-cyan-300'
                    : 'neu-btn text-slate-600 dark:text-slate-300'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                <div>
                  <div>Attendance မနှိပ်မိ၍ တင်ပြခြင်း</div>
                  <div className="text-[10px] font-normal opacity-75">Missed Attendance</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCategory('leave_request')}
                className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2.5 transition-all cursor-pointer text-left ${
                  category === 'leave_request'
                    ? 'neu-inset ring-2 ring-amber-500/40 text-amber-800 dark:text-amber-300'
                    : 'neu-btn text-slate-600 dark:text-slate-300'
                }`}
              >
                <Calendar className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <div>
                  <div>ခွင့်တိုင်ကြားစာ</div>
                  <div className="text-[10px] font-normal opacity-75">Leave Request</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCategory('feedback')}
                className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2.5 transition-all cursor-pointer text-left ${
                  category === 'feedback'
                    ? 'neu-inset ring-2 ring-emerald-500/40 text-emerald-800 dark:text-emerald-300'
                    : 'neu-btn text-slate-600 dark:text-slate-300'
                }`}
              >
                <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div>
                  <div>အထွေထွေ တင်ပြချက်</div>
                  <div className="text-[10px] font-normal opacity-75">General Feedback</div>
                </div>
              </button>
            </div>
          </div>

          {/* Subject & Optional Date / Session Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                ၂။ ခေါင်းစဉ် / အကြောင်းအရာအကျဉ်း (Subject)
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={
                  category === 'attendance_request'
                    ? 'ဥပမာ — အတန်းတက်ရောက်ခဲ့သော်လည်း Attendance မနှိပ်မိပါသဖြင့်'
                    : category === 'leave_request'
                    ? 'ဥပမာ — ကျန်းမာရေးကြောင့် ၁ ရက် ခွင့်တိုင်ကြားခြင်း'
                    : category === 'question'
                    ? 'ဥပမာ — Lesson 2 မှ သင်ခန်းစာ မရှင်းလင်းချက် မေးမြန်းခြင်း'
                    : 'ဥပမာ — သင်တန်းချိန်နှင့် ပတ်သက်၍ တင်ပြချက်'
                }
                className="neu-input w-full px-3.5 py-2.5 rounded-xl text-xs sm:text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            {category === 'attendance_request' && (
              <div>
                <label className="block text-xs font-bold text-cyan-800 dark:text-cyan-300 mb-1.5">
                  📅 Attendance မနှိပ်မိခဲ့သည့် ရက်စွဲရွေးပါ (Select Missed Session Date)
                </label>
                {attendanceSessions.length > 0 ? (
                  <select
                    value={leaveDate}
                    onChange={(e) => setLeaveDate(e.target.value)}
                    className="neu-input w-full px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    {attendanceSessions.map((sess) => {
                      const recStatus = sess.records?.[currentUser.id]?.status || 'absent';
                      const statusTag =
                        recStatus === 'present'
                          ? '✅ Present (နှိပ်ပြီး)'
                          : recStatus === 'late'
                          ? '⏰ Late'
                          : recStatus === 'excused'
                          ? '📝 Excused'
                          : '❌ မနှိပ်ရသေး (Absent)';
                      return (
                        <option key={sess.id} value={sess.date}>
                          {sess.date} — {sess.title} [{statusTag}]
                        </option>
                      );
                    })}
                  </select>
                ) : (
                  <input
                    type="date"
                    value={leaveDate}
                    onChange={(e) => setLeaveDate(e.target.value)}
                    className="neu-input w-full px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                )}
              </div>
            )}

            {category === 'leave_request' && (
              <div>
                <label className="block text-xs font-bold text-amber-800 dark:text-amber-300 mb-1.5">
                  📅 ခွင့်ယူလိုသည့် ရက်စွဲ (Leave Date)
                </label>
                <input
                  type="date"
                  value={leaveDate}
                  onChange={(e) => setLeaveDate(e.target.value)}
                  className="neu-input w-full px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            )}
          </div>

          {/* Content Textarea */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              ၃။ အသေးစိတ် ရေးသားရန် (Message Details) <span className="text-rose-500">*</span>
            </label>
            <textarea
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                category === 'attendance_request'
                  ? 'မည်သည့်ရက်က အတန်းတက်ရောက်ခဲ့သော်လည်း Attendance မနှိပ်မိလိုက်ကြောင်း ဆရာသိရှိစေရန် ရေးသားပေးပါ...'
                  : category === 'leave_request'
                  ? 'အတန်းမတက်ရောက်နိုင်သည့် အကြောင်းပြချက်ကို ရေးသားပေးပါ...'
                  : 'ဆရာထံ သီးသန့်မေးမြန်းလိုသော အကြောင်းအရာကို ပြည့်စုံစွာ ရေးသားပေးပါ...'
              }
              className="neu-input w-full px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm text-slate-900 dark:text-slate-100 leading-relaxed"
            />
          </div>

          {submitError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
              {submitError}
            </div>
          )}

          {submitSuccess && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{submitSuccess}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>ဤစာသည် မိနစ် ၃၀ ကြာလျှင်လည်း လုံးဝ မပျက်သွားဘဲ ဆရာဖြေကြားသည့်အထိ ရှိနေပါမည်။</span>
            </div>

            <button
              type="submit"
              className="neu-btn-indigo px-5 py-2.5 rounded-xl text-xs font-extrabold text-white flex items-center justify-center gap-2 cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>ဆရာထံ ပေးပို့မည် (Send Private Note)</span>
            </button>
          </div>
        </form>
      )}

      {/* INSTRUCTOR FILTER & SEARCH BAR */}
      {isInstructor && (
        <div className="neu-card rounded-3xl p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Status Filter Pills */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                  statusFilter === 'all'
                    ? 'neu-btn-indigo text-white'
                    : 'neu-btn text-slate-600 dark:text-slate-300'
                }`}
              >
                အားလုံး ({notes.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('pending')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all flex items-center gap-1.5 ${
                  statusFilter === 'pending'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'neu-btn text-rose-700 dark:text-rose-300'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-current animate-pulse" />
                <span>မဖြေရသေး ({pendingCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('resolved')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                  statusFilter === 'resolved'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'neu-btn text-emerald-700 dark:text-emerald-300'
                }`}
              >
                ✓ ဖြေကြားပြီး ({resolvedCount})
              </button>
            </div>

            {/* Category Filter + Student Search */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | PrivateNoteCategory)}
                className="neu-input px-3 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <option value="all">အမျိုးအစား အားလုံး (All Types)</option>
                <option value="attendance_request">✅ Attendance မနှိပ်မိ၍ တင်ပြချက်များ</option>
                <option value="leave_request">📅 ခွင့်တိုင်ကြားစာများ</option>
                <option value="question">📘 သင်ခန်းစာ မေးခွန်းများ</option>
                <option value="feedback">💬 အထွေထွေ တင်ပြချက်များ</option>
              </select>

              <div className="relative w-full sm:w-60">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ကျောင်းသားအမည် / စာရှာရန်..."
                  className="neu-input w-full pl-9 pr-3 py-2 rounded-xl text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* NOTES LIST */}
      <div className="space-y-4">
        <div className="flex items-center justify-between px-1">
          <h4 className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200">
            {isInstructor
              ? `လက်ခံရရှိသော စာများ (${filteredNotes.length})`
              : `သင်ပေးပို့ထားသော စာများနှင့် ဆရာ့အဖြေများ (${filteredNotes.length})`}
          </h4>
        </div>

        {filteredNotes.length === 0 ? (
          <div className="neu-card rounded-3xl p-8 sm:p-12 text-center space-y-2">
            <div className="neu-inset-sm w-12 h-12 rounded-2xl mx-auto flex items-center justify-center text-slate-400">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300">
              {isInstructor
                ? 'လက်ရှိတွင် ကျောင်းသားများ ပေးပို့ထားသော သီးသန့်စာ မရှိသေးပါ။'
                : 'သင်ပေးပို့ထားသော သီးသန့်စာ သို့မဟုတ် ခွင့်တိုင်ကြားစာ မရှိသေးပါ။'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {isInstructor
                ? 'ကျောင်းသားတစ်ဦးမှ မေးခွန်း သို့မဟုတ် ခွင့်တိုင်စာ ပေးပို့လာပါက ဤနေရာနှင့် Notification Bell တွင် ချက်ချင်း ပေါ်လာပါမည်။'
                : 'အပေါ်ရှိ ဖောင်မှတစ်ဆင့် သင်ခန်းစာ မေးခွန်း သို့မဟုတ် ခွင့်တိုင်ကြားစာကို ဆရာထံ သီးသန့် ပေးပို့နိုင်ပါသည်။'}
            </p>
          </div>
        ) : (
          filteredNotes.map((note) => {
            const isReplyingOrEditing =
              isInstructor && (note.status === 'pending' || editingNoteId === note.id);
            const currentDraft =
              replyDrafts[note.id] !== undefined
                ? replyDrafts[note.id]
                : note.replyContent || '';

            const defaultMatchedSession = isInstructor
              ? resolveDefaultSessionForNote(note)
              : undefined;
            const selectedSessionId =
              selectedSessionByNote[note.id] || defaultMatchedSession?.id || '';
            const activeSession = attendanceSessions.find((s) => s.id === selectedSessionId);
            const studentCurrentAttStatus: AttendanceStatus =
              activeSession?.records?.[note.studentId]?.status || 'absent';

            return (
              <div
                key={note.id}
                className={`neu-card rounded-3xl p-4 sm:p-5 space-y-3.5 transition-all border ${
                  note.status === 'pending'
                    ? 'border-amber-500/30 dark:border-amber-500/30'
                    : 'border-slate-200/70 dark:border-slate-800'
                }`}
              >
                {/* Header: Student Identity, Category & Status */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-200/60 dark:border-slate-800">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-2xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center font-extrabold text-xs shrink-0">
                      🎓
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                          {note.studentName}
                        </span>
                        <span className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">
                          @{note.studentUsername}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        ပေးပို့ချိန်: {note.createdAt}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {renderCategoryBadge(note.category, note.leaveDate)}
                    {renderStatusBadge(note.status)}

                    {confirmDeleteId === note.id ? (
                      <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-950/70 px-2 py-1 rounded-xl border border-rose-300 dark:border-rose-800">
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(note.id)}
                          className="text-[11px] font-extrabold text-rose-600 dark:text-rose-400 px-1.5 cursor-pointer"
                        >
                          ဖျက်မည်
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-[11px] font-semibold text-slate-500 px-1 cursor-pointer"
                        >
                          မဖျက်ပါ
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(note.id)}
                        className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                        title="ဤစာကို ဖျက်ရန် (Delete Note)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Subject & Message Body */}
                <div className="space-y-1.5">
                  <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                    {note.subject}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-anywhere leading-relaxed neu-inset-sm p-3.5 rounded-2xl">
                    {note.content}
                  </p>
                </div>

                {/* ⚡ INSTRUCTOR 1-CLICK INLINE ATTENDANCE BAR (No Tab Switching Required!) */}
                {isInstructor && attendanceSessions.length > 0 && (
                  <div className="p-3 sm:p-3.5 rounded-2xl bg-cyan-50/70 dark:bg-cyan-950/30 border border-cyan-200/80 dark:border-cyan-800/60 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold text-cyan-900 dark:text-cyan-200">
                        <Zap className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                        <span>
                          ⚡ 1-Click Quick Attendance (Tab ပြောင်းစရာမလိုဘဲ ဤနေရာမှ တိုက်ရိုက် Present ပေးရန်)
                        </span>
                      </div>

                      {activeSession && (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold self-start sm:self-auto ${
                            studentCurrentAttStatus === 'present'
                              ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300/60'
                              : studentCurrentAttStatus === 'late'
                              ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300/60'
                              : studentCurrentAttStatus === 'excused'
                              ? 'bg-indigo-100 dark:bg-indigo-950/80 text-indigo-800 dark:text-indigo-300 border border-indigo-300/60'
                              : 'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-300/60'
                          }`}
                        >
                          <span>
                            လက်ရှိ ({activeSession.date}):{' '}
                            {studentCurrentAttStatus === 'present'
                              ? '✅ Present (တက်ရောက်)'
                              : studentCurrentAttStatus === 'late'
                              ? '⏰ Late (နောက်ကျ)'
                              : studentCurrentAttStatus === 'excused'
                              ? '📝 Excused (ခွင့်)'
                              : '❌ Absent (မနှိပ်ရသေး)'}
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2">
                      {/* Session Date Dropdown */}
                      <select
                        value={selectedSessionId}
                        onChange={(e) =>
                          setSelectedSessionByNote((prev) => ({
                            ...prev,
                            [note.id]: e.target.value,
                          }))
                        }
                        className="neu-input px-3 py-2 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer flex-1 min-w-0"
                      >
                        {attendanceSessions.map((sess) => {
                          const st = sess.records?.[note.studentId]?.status || 'absent';
                          const badge =
                            st === 'present'
                              ? '✅ Present'
                              : st === 'late'
                              ? '⏰ Late'
                              : st === 'excused'
                              ? '📝 Excused'
                              : '❌ Absent';
                          return (
                            <option key={sess.id} value={sess.id}>
                              📅 {sess.date} — {sess.title} ({badge})
                            </option>
                          );
                        })}
                      </select>

                      {/* 1-Click Action Buttons */}
                      {activeSession && (
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              handleQuickMarkAttendance(
                                note,
                                activeSession,
                                'present'
                              )
                            }
                            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>✅ Present ပေးမည်</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleQuickMarkAttendance(
                                note,
                                activeSession,
                                'late'
                              )
                            }
                            className="px-2.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer transition-colors"
                          >
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span>⏰ Late</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleQuickMarkAttendance(
                                note,
                                activeSession,
                                'excused'
                              )
                            }
                            className="px-2.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer transition-colors"
                          >
                            <Calendar className="w-3.5 h-3.5 shrink-0" />
                            <span>📝 ခွင့် (Excused)</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {quickAttendanceToast[note.id] && (
                      <div className="p-2.5 rounded-xl bg-emerald-100/90 dark:bg-emerald-950/80 border border-emerald-300 dark:border-emerald-700 text-xs font-extrabold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{quickAttendanceToast[note.id]}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Existing Instructor Reply Display */}
                {note.status !== 'pending' && note.replyContent && editingNoteId !== note.id && (
                  <div className="p-3.5 sm:p-4 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/35 border border-indigo-200/80 dark:border-indigo-800/60 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-900 dark:text-indigo-200">
                        <UserCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span>
                          ဆရာ့အဖြေ — {note.repliedByName || 'Instructor'}{' '}
                          <span className="font-normal text-[11px] opacity-80">
                            ({note.repliedByRole === 'admin' ? 'Lead Mentor / Admin' : 'Co-Admin'})
                          </span>
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {note.repliedAt && (
                          <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                            {note.repliedAt}
                          </span>
                        )}
                        {isInstructor && (
                          <button
                            type="button"
                            onClick={() => {
                              setReplyDrafts((prev) => ({
                                ...prev,
                                [note.id]: note.replyContent || '',
                              }));
                              setEditingNoteId(note.id);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 text-[11px] font-bold text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>ပြင်မည်</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-anywhere leading-relaxed">
                      {note.replyContent}
                    </p>
                  </div>
                )}

                {/* Instructor Reply / Approval Box */}
                {isReplyingOrEditing && (() => {
                  const activePeerTyping = ClassroomDB.getActiveReplyTypingForNote(
                    note.id,
                    currentUser.id
                  );
                  return (
                    <div className="pt-2 space-y-2.5">
                      {activePeerTyping && (
                        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300/80 dark:border-amber-800 text-[11px] sm:text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-2 animate-pulse">
                          <span>✍️</span>
                          <span>
                            လက်ရှိတွင် ဆရာ <strong>{activePeerTyping.actorName}</strong> ({activePeerTyping.actorRole === 'admin' ? 'Admin' : 'Co-Admin'}) မှ ဤစာကို ပြန်လည်ဖြေကြားရန် ရေးသားနေပါသည်... (၂ ယောက်ထပ်မဖြေမိစေရန် သတိပြုပါ)
                          </span>
                        </div>
                      )}

                      {/* Quick Reply Templates (Canned Responses) Bar */}
                      <div className="p-2.5 rounded-2xl bg-slate-50/90 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>💬 အမြန်ဖြေကြားရန် စာသားများ (Quick Reply Templates — နှိပ်ပါက အောက်ရှိအကွက်ထဲ စာသားဝင်သွားပြီး လိုသလိုပြင်၍ ပို့နိုင်သည်):</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (addingTemplateForNoteId === note.id) {
                                setAddingTemplateForNoteId(null);
                              } else {
                                setAddingTemplateForNoteId(note.id);
                                setNewTemplateText(currentDraft || '');
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-extrabold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>ကိုယ်ပိုင် အမြန်ပြန်စာ အသစ်မှတ်မည်</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {allQuickReplyTemplates.map((tpl) => (
                            <div
                              key={tpl.id}
                              className="inline-flex items-center rounded-xl bg-white dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 shadow-2xs overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  const existing = (replyDrafts[note.id] ?? '').trim();
                                  const nextVal = existing
                                    ? `${existing} ${tpl.text}`
                                    : tpl.text;
                                  setReplyDrafts((prev) => ({
                                    ...prev,
                                    [note.id]: nextVal,
                                  }));
                                  ClassroomDB.broadcastPrivateNoteTyping(note, currentUser);
                                }}
                                title={tpl.text}
                                className="px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                              >
                                {tpl.label}
                              </button>
                              {tpl.isCustom && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCustomTemplate(tpl.id)}
                                  title="ဤ ကိုယ်ပိုင် အမြန်ပြန်စာကို ဖျက်မည်"
                                  className="px-1.5 py-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 border-l border-slate-200 dark:border-slate-700 cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>

                        {addingTemplateForNoteId === note.id && (
                          <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                            <input
                              type="text"
                              value={newTemplateLabel}
                              onChange={(e) => setNewTemplateLabel(e.target.value)}
                              placeholder="ခလုတ်အမည် (ဥပမာ - ✅ စစ်ဆေးပြီး)"
                              className="sm:col-span-4 neu-input px-2.5 py-1.5 rounded-xl text-xs text-slate-900 dark:text-slate-100"
                            />
                            <input
                              type="text"
                              value={newTemplateText}
                              onChange={(e) => setNewTemplateText(e.target.value)}
                              placeholder="အမြန်ပြန်မည့် စာသားအပြည့်အစုံ..."
                              className="sm:col-span-6 neu-input px-2.5 py-1.5 rounded-xl text-xs text-slate-900 dark:text-slate-100"
                            />
                            <div className="sm:col-span-2 flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSaveCustomTemplate(note.id)}
                                disabled={!newTemplateLabel.trim() || !newTemplateText.trim()}
                                className="flex-1 px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-[11px] font-extrabold cursor-pointer"
                              >
                                မှတ်မည်
                              </button>
                              <button
                                type="button"
                                onClick={() => setAddingTemplateForNoteId(null)}
                                className="px-2 py-1.5 rounded-xl neu-btn text-slate-500 text-[11px] font-bold cursor-pointer"
                              >
                                ပိတ်
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <textarea
                        rows={2}
                        value={currentDraft}
                        onChange={(e) => {
                          const val = e.target.value;
                          setReplyDrafts((prev) => ({
                            ...prev,
                            [note.id]: val,
                          }));
                          if (val.trim().length > 0) {
                            ClassroomDB.broadcastPrivateNoteTyping(note, currentUser);
                          }
                        }}
                        placeholder={
                          note.category === 'leave_request' || note.category === 'attendance_request'
                            ? 'ဆရာ / လက်ထောက်ဆရာ ကိုယ်တိုင် ပြန်လည်ဖြေကြားလိုသော မှတ်ချက် သို့မဟုတ် အဖြေကို ဤနေရာတွင် ရေးသားပါ (သို့မဟုတ် အပေါ်ရှိ အမြန်ဖြေကြားရန် စာသားခလုတ်ကို နှိပ်ပါ)...'
                            : 'ကျောင်းသားထံ ပြန်လည်ဖြေကြားလိုသော အဖြေကို ရေးသားပါ (သို့မဟုတ် အပေါ်ရှိ အမြန်ဖြေကြားရန် စာသားခလုတ်ကို နှိပ်ပါ)...'
                        }
                        className="neu-input w-full px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm text-slate-900 dark:text-slate-100"
                      />

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {editingNoteId === note.id && (
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="neu-btn px-3 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            မပြင်တော့ပါ (Cancel)
                          </button>
                        )}

                        {(note.category === 'leave_request' ||
                          note.category === 'attendance_request') && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleInstructorReply(note, 'approved')}
                              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>
                                {note.category === 'attendance_request'
                                  ? '✓ Present ပေးမည် (Approve Present)'
                                  : '✓ ခွင့်ပြုသည် (Approve Leave)'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleInstructorReply(note, 'rejected')}
                              className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>ငြင်းပယ်သည် (Decline)</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => handleInstructorReply(note, 'replied')}
                          className="neu-btn-indigo px-4 py-2 rounded-xl text-xs font-extrabold text-white flex items-center gap-1.5 cursor-pointer"
                        >
                          <Reply className="w-3.5 h-3.5" />
                          <span>အဖြေပေးပို့မည် (Send Reply)</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
