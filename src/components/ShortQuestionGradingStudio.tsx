import React, { useMemo, useState } from 'react';
import { Quiz, QuizQuestion, QuizSubmission, User } from '../types/classroom';
import { ClassroomDB } from '../services/storage';
import {
  evaluateQuizSubmission,
  getCleanAcceptedAnswers,
  getShortAnswerDisplayKey,
  getShortAnswerMatchMode,
  isShortAnswerQuestion,
  normalizeShortAnswerText,
} from '../utils/examGrading';
import { HorizontalScrollTabs, ResponsiveActionRow } from './ui/ResponsivePrimitives';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  MessageSquareText,
  PenLine,
  Plus,
  Search,
  User as UserIcon,
  X,
} from 'lucide-react';

interface ShortQuestionGradingStudioProps {
  quiz: Quiz;
  cleanQuestions: QuizQuestion[];
  submissions: QuizSubmission[];
  currentUser: User;
  onGraded: () => void;
}

type StudioStatusFilter = 'all' | 'pending' | 'correct' | 'wrong';
type StudioViewMode = 'grouped' | 'individual';

interface StudentQuestionResponse {
  submission: QuizSubmission;
  studentId: string;
  studentName: string;
  studentUsername: string;
  answerText: string;
  normalizedKey: string;
  isAnswered: boolean;
  isPending: boolean;
  isCorrect: boolean;
  isManuallyGraded: boolean;
  manualNote: string;
}

interface AnswerResponseGroup {
  key: string;
  displayAnswer: string;
  isUnanswered: boolean;
  items: StudentQuestionResponse[];
  pendingCount: number;
  correctCount: number;
  wrongCount: number;
}

export const ShortQuestionGradingStudio: React.FC<ShortQuestionGradingStudioProps> = ({
  quiz,
  cleanQuestions,
  submissions,
  currentUser,
  onGraded,
}) => {
  const shortQuestions = useMemo(
    () =>
      cleanQuestions
        .map((q, originalIdx) => ({ q, originalIdx }))
        .filter(({ q }) => isShortAnswerQuestion(q)),
    [cleanQuestions]
  );

  const [selectedShortIdx, setSelectedShortIdx] = useState<number>(0);
  const [viewMode, setViewMode] = useState<StudioViewMode>('grouped');
  const [statusFilter, setStatusFilter] = useState<StudioStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<Record<string, boolean>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const safeShortIdx = Math.min(selectedShortIdx, Math.max(0, shortQuestions.length - 1));
  const activeItem = shortQuestions[safeShortIdx];

  // Pre-evaluate all submissions once so question tabs & active view stay 100% consistent
  const evaluatedSubmissions = useMemo(() => {
    return submissions.map((sub) => ({
      sub,
      evalRes: evaluateQuizSubmission({
        questions: cleanQuestions,
        answers: sub.answers,
        textAnswers: sub.textAnswers,
        manualGrades: sub.manualGrades,
        passingScore: quiz.passingScore,
      }),
    }));
  }, [submissions, cleanQuestions, quiz.passingScore]);

  // Per-short-question pending/graded summary for navigation tabs
  const questionStats = useMemo(() => {
    return shortQuestions.map(({ originalIdx }) => {
      let pending = 0;
      let correct = 0;
      let wrong = 0;
      let answered = 0;
      evaluatedSubmissions.forEach(({ evalRes }) => {
        const perQ = evalRes.perQuestion[originalIdx];
        if (!perQ) return;
        if (perQ.isAnswered) answered += 1;
        if (perQ.isPendingManualReview) pending += 1;
        else if (perQ.isCorrect) correct += 1;
        else wrong += 1;
      });
      return { pending, correct, wrong, answered, total: evaluatedSubmissions.length };
    });
  }, [shortQuestions, evaluatedSubmissions]);

  const activeResponses = useMemo<StudentQuestionResponse[]>(() => {
    if (!activeItem) return [];
    const { q, originalIdx } = activeItem;
    return evaluatedSubmissions.map(({ sub, evalRes }) => {
      const perQ = evalRes.perQuestion[originalIdx];
      const text = (perQ?.studentTextAnswer || '').trim();
      const norm = text ? normalizeShortAnswerText(text) || text.toLowerCase() : '__unanswered__';
      const manualGrade = sub.manualGrades?.[q.id];
      return {
        submission: sub,
        studentId: sub.studentId,
        studentName: sub.studentName || 'Student',
        studentUsername: sub.studentUsername || '',
        answerText: text,
        normalizedKey: norm,
        isAnswered: Boolean(perQ?.isAnswered),
        isPending: Boolean(perQ?.isPendingManualReview),
        isCorrect: Boolean(perQ?.isCorrect),
        isManuallyGraded: Boolean(perQ?.isManuallyGraded),
        manualNote: manualGrade?.note || '',
      };
    });
  }, [activeItem, evaluatedSubmissions]);

  const filteredResponses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeResponses.filter((resp) => {
      if (statusFilter === 'pending' && !resp.isPending) return false;
      if (statusFilter === 'correct' && !resp.isCorrect) return false;
      if (statusFilter === 'wrong' && (resp.isCorrect || resp.isPending)) return false;
      if (!q) return true;
      return (
        resp.studentName.toLowerCase().includes(q) ||
        resp.studentUsername.toLowerCase().includes(q) ||
        resp.answerText.toLowerCase().includes(q)
      );
    });
  }, [activeResponses, statusFilter, searchQuery]);

  const groupedResponses = useMemo<AnswerResponseGroup[]>(() => {
    const map = new Map<string, AnswerResponseGroup>();
    for (const resp of filteredResponses) {
      const existing = map.get(resp.normalizedKey);
      if (existing) {
        existing.items.push(resp);
        if (resp.isPending) existing.pendingCount += 1;
        else if (resp.isCorrect) existing.correctCount += 1;
        else existing.wrongCount += 1;
      } else {
        map.set(resp.normalizedKey, {
          key: resp.normalizedKey,
          displayAnswer: resp.isAnswered ? resp.answerText : '',
          isUnanswered: !resp.isAnswered,
          items: [resp],
          pendingCount: resp.isPending ? 1 : 0,
          correctCount: !resp.isPending && resp.isCorrect ? 1 : 0,
          wrongCount: !resp.isPending && !resp.isCorrect ? 1 : 0,
        });
      }
    }
    // Sort: pending groups first, then largest count first, unanswered last
    return Array.from(map.values()).sort((a, b) => {
      if (a.isUnanswered !== b.isUnanswered) return a.isUnanswered ? 1 : -1;
      if ((b.pendingCount > 0) !== (a.pendingCount > 0)) return b.pendingCount > 0 ? 1 : -1;
      return b.items.length - a.items.length;
    });
  }, [filteredResponses]);

  const showTransientSaved = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => {
      setSavedNotice((curr) => (curr === msg ? null : curr));
    }, 2400);
  };

  if (shortQuestions.length === 0 || !activeItem) {
    return (
      <div className="py-12 text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400">
        ဤစာမေးပွဲတွင် အတိုဖြေမေးခွန်း (Short Question) မပါဝင်ပါ။
      </div>
    );
  }

  const activeQ = activeItem.q;
  const activeStats = questionStats[safeShortIdx] || {
    pending: 0,
    correct: 0,
    wrong: 0,
    answered: 0,
    total: 0,
  };
  const matchMode = getShortAnswerMatchMode(activeQ);
  const acceptedList = getCleanAcceptedAnswers(activeQ);
  const acceptedNormSet = new Set(acceptedList.map((a) => normalizeShortAnswerText(a)));
  const modelKeyText = getShortAnswerDisplayKey(activeQ);
  const gradedCount = activeStats.total - activeStats.pending;
  const gradedPct = activeStats.total > 0 ? Math.round((gradedCount / activeStats.total) * 100) : 100;

  const handleBatchGradeGroup = (
    group: AnswerResponseGroup,
    status: 'correct' | 'wrong'
  ) => {
    const ids = group.items.map((i) => i.studentId);
    ClassroomDB.gradeShortQuestionBatch(quiz, ids, activeQ.id, { status }, currentUser);
    onGraded();
    showTransientSaved(
      `${ids.length} ဦးအတွက် "${status === 'correct' ? 'မှန်သည် (+၁)' : 'မှားသည် (၀)'}" သိမ်းဆည်းပြီးပါပြီ`
    );
  };

  const handleAddVariantToKey = (group: AnswerResponseGroup) => {
    if (group.isUnanswered || !group.displayAnswer.trim()) return;
    const ids = group.items.map((i) => i.studentId);
    const { updatedCount } = ClassroomDB.addAcceptedAnswerAndRegrade(
      quiz,
      activeQ.id,
      group.displayAnswer.trim(),
      currentUser,
      ids
    );
    onGraded();
    showTransientSaved(
      `"${group.displayAnswer.trim()}" ကို အဖြေမှန်စာရင်းထဲ ထည့်သွင်းပြီး ${Math.max(
        ids.length,
        updatedCount
      )} ဦး၏ ရမှတ်ကို အလိုအလျောက် ပြင်ဆင်ပြီးပါပြီ`
    );
  };

  const handleIndividualGrade = (
    resp: StudentQuestionResponse,
    status: 'correct' | 'wrong' | null
  ) => {
    const draftKey = `${activeQ.id}::${resp.studentId}`;
    const note = noteDrafts[draftKey] !== undefined ? noteDrafts[draftKey] : resp.manualNote;
    ClassroomDB.gradeShortQuestionSubmission(
      quiz,
      resp.studentId,
      activeQ.id,
      status === null ? null : { status, note: note.trim() || undefined },
      currentUser
    );
    onGraded();
    showTransientSaved(`${resp.studentName} ၏ အမှတ်ကို သိမ်းဆည်းပြီးပါပြီ`);
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Top Question Navigator Strip */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PenLine className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
              မေးခွန်းအလိုက် အမြန်စစ်ဆေးရန် (By-Question Grading Studio)
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={safeShortIdx <= 0}
              onClick={() => setSelectedShortIdx((i) => Math.max(0, i - 1))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>ရှေ့ပုဒ်</span>
            </button>
            <span className="px-2 font-mono text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              {safeShortIdx + 1} / {shortQuestions.length}
            </span>
            <button
              type="button"
              disabled={safeShortIdx >= shortQuestions.length - 1}
              onClick={() =>
                setSelectedShortIdx((i) => Math.min(shortQuestions.length - 1, i + 1))
              }
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>နောက်ပုဒ်</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Question Jump Buttons */}
        <HorizontalScrollTabs>
          <div className="inline-flex items-center gap-1.5 pb-0.5">
            {shortQuestions.map(({ q, originalIdx }, idx) => {
              const st = questionStats[idx];
              const isSelected = idx === safeShortIdx;
              const hasPending = st && st.pending > 0;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setSelectedShortIdx(idx)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 tabular-nums ${
                    isSelected
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : hasPending
                        ? 'bg-amber-50/90 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:border-amber-400'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  <span className="font-mono">Q{originalIdx + 1}</span>
                  {hasPending ? (
                    <span
                      className={`text-[11px] font-mono ${
                        isSelected ? 'text-indigo-100' : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      · စစ်ရန် {st.pending}
                    </span>
                  ) : st && st.total > 0 ? (
                    <CheckCircle2
                      className={`w-3.5 h-3.5 ${
                        isSelected ? 'text-emerald-200' : 'text-emerald-500'
                      }`}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </HorizontalScrollTabs>
      </div>

      {/* Active Question Context & Reference Key */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                Q{activeItem.originalIdx + 1}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {matchMode === 'manual_only'
                  ? 'ဆရာကိုယ်တိုင်စစ်ဆေး (Manual Review)'
                  : matchMode === 'keywords'
                    ? 'Keyword Match'
                    : 'Smart Auto-Grade'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                စစ်ပြီး {gradedCount}/{activeStats.total} ဦး ({gradedPct}%)
              </span>
            </div>
            <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-relaxed whitespace-pre-line break-words">
              {activeQ.question}
            </h4>
          </div>

          <div className="flex items-center gap-3 text-xs tabular-nums shrink-0 text-slate-600 dark:text-slate-300">
            <span>
              မှန် <strong className="text-emerald-600 dark:text-emerald-400">{activeStats.correct}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              မှား <strong className="text-rose-600 dark:text-rose-400">{activeStats.wrong}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              စစ်ရန် <strong className="text-amber-600 dark:text-amber-400">{activeStats.pending}</strong>
            </span>
          </div>
        </div>

        {/* Reference Answer Key */}
        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
          <span className="font-semibold text-slate-500 dark:text-slate-400 shrink-0">
            အဖြေမှန် / စံပြအဖြေ:
          </span>
          <span className="font-semibold text-emerald-700 dark:text-emerald-300 break-words">
            {modelKeyText}
          </span>
        </div>

        {/* Saved Feedback Line */}
        {savedNotice && (
          <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}
      </div>

      {/* Controls Bar: Grouped vs Individual + Filter + Search */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-3 space-y-2.5">
        <ResponsiveActionRow mode="stack" align="between" className="gap-2.5">
          {/* View Mode Segmented Control */}
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 self-start">
            <button
              type="button"
              onClick={() => setViewMode('grouped')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                viewMode === 'grouped'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>တူညီအဖြေစုစည်း ({groupedResponses.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('individual')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                viewMode === 'individual'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <UserIcon className="w-3.5 h-3.5 shrink-0" />
              <span>တစ်ဦးချင်း ({filteredResponses.length})</span>
            </button>
          </div>

          <div className="relative flex-1 sm:max-w-xs min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="အဖြေစာသား သို့မဟုတ် ကျောင်းသားအမည် ရှာရန်..."
              className="w-full h-9 pl-8.5 pr-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </ResponsiveActionRow>

        <HorizontalScrollTabs>
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70">
            {(
              [
                { key: 'all' as StudioStatusFilter, label: 'အားလုံး', count: activeStats.total },
                { key: 'pending' as StudioStatusFilter, label: 'စစ်ရန်ကျန်', count: activeStats.pending },
                { key: 'correct' as StudioStatusFilter, label: 'မှန်', count: activeStats.correct },
                { key: 'wrong' as StudioStatusFilter, label: 'မှား', count: activeStats.wrong },
              ] as const
            ).map((f) => {
              const active = statusFilter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setStatusFilter(f.key)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 tabular-nums ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span>{f.label}</span>
                  <span className="font-mono text-[11px] opacity-75">{f.count}</span>
                </button>
              );
            })}
          </div>
        </HorizontalScrollTabs>
      </div>

      {/* Responses List */}
      {submissions.length === 0 ? (
        <div className="py-12 text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400">
          ဖြေဆိုအပ်နှံထားသော ကျောင်းသား မရှိသေးပါ။
        </div>
      ) : filteredResponses.length === 0 ? (
        <div className="py-10 text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400">
          ရွေးချယ်ထားသော စစ်ထုတ်မှုနှင့် ကိုက်ညီသော အဖြေ မရှိပါ။
        </div>
      ) : viewMode === 'grouped' ? (
        <div className="space-y-3">
          {groupedResponses.map((group) => {
            const allCorrect = group.correctCount === group.items.length;
            const allWrong = group.wrongCount === group.items.length;
            const hasPending = group.pendingCount > 0;
            const isExpanded = Boolean(expandedGroupKeys[group.key]);
            const isAlreadyInKey =
              !group.isUnanswered && acceptedNormSet.has(normalizeShortAnswerText(group.displayAnswer));

            return (
              <div
                key={group.key}
                className={`rounded-2xl border bg-white dark:bg-slate-900 p-4 space-y-3 transition-colors ${
                  hasPending
                    ? 'border-amber-300/90 dark:border-amber-800/80'
                    : allCorrect
                      ? 'border-emerald-200/90 dark:border-emerald-800/70'
                      : allWrong
                        ? 'border-rose-200/90 dark:border-rose-800/70'
                        : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* Answer Text + Count */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div
                      className={`text-sm sm:text-[15px] leading-relaxed whitespace-pre-wrap break-words ${
                        group.isUnanswered
                          ? 'italic text-slate-400 dark:text-slate-500'
                          : 'font-semibold text-slate-900 dark:text-white'
                      }`}
                    >
                      {group.isUnanswered ? 'မဖြေဆိုခဲ့ပါ (Blank)' : group.displayAnswer}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedGroupKeys((prev) => ({
                            ...prev,
                            [group.key]: !prev[group.key],
                          }))
                        }
                        className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        <span>ကျောင်းသား {group.items.length} ဦး</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          hasPending
                            ? 'text-amber-700 dark:text-amber-400'
                            : allCorrect
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : allWrong
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {hasPending
                          ? `စစ်ရန်ကျန် ${group.pendingCount} ဦး`
                          : allCorrect
                            ? 'မှန်သည် (+၁ မှတ်)'
                            : allWrong
                              ? 'မှားသည် (၀ မှတ်)'
                              : `မှန် ${group.correctCount} · မှား ${group.wrongCount}`}
                      </span>
                    </div>
                  </div>

                  {/* 1-Click Batch Grading Controls */}
                  {!group.isUnanswered && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleBatchGradeGroup(group, 'correct')}
                        className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                          allCorrect
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-700 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {group.items.length > 1
                            ? `အားလုံးမှန် (${group.items.length})`
                            : 'မှန်သည် (+၁)'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleBatchGradeGroup(group, 'wrong')}
                        className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                          allWrong
                            ? 'bg-rose-600 text-white shadow-xs'
                            : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-300/80 dark:border-rose-700 hover:bg-rose-100 dark:hover:bg-rose-900/60'
                        }`}
                      >
                        <X className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {group.items.length > 1
                            ? `အားလုံးမှား (${group.items.length})`
                            : 'မှားသည် (၀)'}
                        </span>
                      </button>

                      {!isAlreadyInKey && (
                        <button
                          type="button"
                          onClick={() => handleAddVariantToKey(group)}
                          title="ဤအဖြေကို မေးခွန်း၏ အဖြေမှန်စာရင်း (Answer Key) ထဲ ထည့်သွင်းပြီး ကိုက်ညီသူအားလုံးကို အလိုအလျောက် မှန်သည်ဟု သတ်မှတ်မည်"
                          className="px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5 shrink-0" />
                          <span>အဖြေမှန်ထဲထည့်</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Expandable Student List within Group */}
                {isExpanded && (
                  <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80">
                    {group.items.map((studentResp) => {
                      const draftKey = `${activeQ.id}::${studentResp.studentId}`;
                      const noteVal =
                        noteDrafts[draftKey] !== undefined
                          ? noteDrafts[draftKey]
                          : studentResp.manualNote;
                      return (
                        <div
                          key={studentResp.studentId}
                          className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              {studentResp.studentName}
                            </span>
                            {studentResp.studentUsername && (
                              <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                                @{studentResp.studentUsername}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="text"
                              value={noteVal}
                              onChange={(e) =>
                                setNoteDrafts((prev) => ({
                                  ...prev,
                                  [draftKey]: e.target.value,
                                }))
                              }
                              placeholder="မှတ်ချက် (optional)..."
                              className="h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 w-40 sm:w-48 focus:outline-none focus:border-indigo-500"
                            />
                            <button
                              type="button"
                              onClick={() => handleIndividualGrade(studentResp, 'correct')}
                              className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                studentResp.isCorrect
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-emerald-600'
                              }`}
                            >
                              ✓ မှန်
                            </button>
                            <button
                              type="button"
                              onClick={() => handleIndividualGrade(studentResp, 'wrong')}
                              className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                !studentResp.isCorrect && !studentResp.isPending
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-rose-600'
                              }`}
                            >
                              ✗ မှား
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* Individual Grading View */
        <div className="space-y-3">
          {filteredResponses.map((resp) => {
            const draftKey = `${activeQ.id}::${resp.studentId}`;
            const noteVal =
              noteDrafts[draftKey] !== undefined ? noteDrafts[draftKey] : resp.manualNote;

            return (
              <div
                key={resp.studentId}
                className={`rounded-2xl border bg-white dark:bg-slate-900 p-4 space-y-3 ${
                  resp.isPending
                    ? 'border-amber-300/90 dark:border-amber-800/80'
                    : resp.isCorrect
                      ? 'border-emerald-200/90 dark:border-emerald-800/70'
                      : 'border-rose-200/90 dark:border-rose-800/70'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      {resp.studentName}
                    </span>
                    {resp.studentUsername && (
                      <span className="ml-2 font-mono text-xs text-slate-400">
                        @{resp.studentUsername}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-xs font-bold ${
                      resp.isPending
                        ? 'text-amber-700 dark:text-amber-400'
                        : resp.isCorrect
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {resp.isPending
                      ? 'စစ်ဆေးရန်ကျန်'
                      : resp.isCorrect
                        ? 'မှန်သည် (+၁ မှတ်)'
                        : resp.isAnswered
                          ? 'မှားသည် (၀ မှတ်)'
                          : 'မဖြေဆိုခဲ့ပါ'}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 text-sm leading-relaxed whitespace-pre-wrap break-words text-slate-900 dark:text-slate-100">
                  {resp.isAnswered ? (
                    resp.answerText
                  ) : (
                    <span className="italic text-slate-400">မဖြေဆိုခဲ့ပါ</span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <MessageSquareText className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={noteVal}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({
                          ...prev,
                          [draftKey]: e.target.value,
                        }))
                      }
                      placeholder="ကျောင်းသားထံ ပြသမည့် ဆရာ့မှတ်ချက် (Optional)..."
                      className="w-full h-9 pl-8.5 pr-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleIndividualGrade(resp, 'correct')}
                      className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                        resp.isCorrect
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>မှန်သည်</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleIndividualGrade(resp, 'wrong')}
                      className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                        !resp.isCorrect && !resp.isPending
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-300/80 dark:border-rose-700 hover:bg-rose-100'
                      }`}
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>မှားသည်</span>
                    </button>
                    {resp.isManuallyGraded && matchMode !== 'manual_only' && (
                      <button
                        type="button"
                        onClick={() => handleIndividualGrade(resp, null)}
                        className="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Auto
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
