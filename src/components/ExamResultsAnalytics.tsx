import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  PenLine,
  TrendingUp,
  Users,
  XCircle,
} from 'lucide-react';
import { DataFormField, Quiz, QuizQuestion, QuizSubmission, User } from '../types/classroom';
import {
  evaluateQuizSubmission,
  getShortAnswerDisplayKey,
  getShortAnswerMatchMode,
  isShortAnswerQuestion,
} from '../utils/examGrading';

const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

const DONUT_PALETTE = [
  '#4f46e5', // indigo-600
  '#10b981', // emerald-500
  '#f59e0b', // amber-500
  '#0ea5e9', // sky-500
  '#8b5cf6', // violet-500
  '#f43f5e', // rose-500
  '#14b8a6', // teal-500
  '#64748b', // slate-500
];

function normalizeAnswerIdx(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.trunc(val);
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return Math.trunc(parsed);
  }
  return -1;
}

function getQuestionCorrectIndex(q: QuizQuestion): number {
  const optsLen = Array.isArray(q.options) ? q.options.length : 0;
  const idx = normalizeAnswerIdx((q as any)?.correctIndex);
  return idx >= 0 && idx < optsLen ? idx : -1;
}

function getStudentAnswerForQuestion(
  sub: QuizSubmission | undefined,
  q: QuizQuestion,
  qIdx: number
): number {
  if (!sub || !sub.answers || typeof sub.answers !== 'object') return -1;
  const ansMap = sub.answers as Record<string, unknown>;
  if (q.id && ansMap[q.id] !== undefined) {
    return normalizeAnswerIdx(ansMap[q.id]);
  }
  const idxKey = String(qIdx);
  if (ansMap[idxKey] !== undefined) {
    return normalizeAnswerIdx(ansMap[idxKey]);
  }
  return -1;
}

export interface ComputedStudentScore {
  submission: QuizSubmission;
  score: number;
  correctCount: number;
  passed: boolean;
  pendingManualReviewCount: number;
}

export function computeExamSubmissionScores(
  quiz: Quiz,
  cleanQuestions: QuizQuestion[],
  submissions: QuizSubmission[]
): ComputedStudentScore[] {
  const hasGradableKey = cleanQuestions.some(
    (q) => isShortAnswerQuestion(q) || getQuestionCorrectIndex(q) >= 0
  );
  return submissions.map((sub) => {
    if (!hasGradableKey || cleanQuestions.length === 0) {
      return {
        submission: sub,
        score: sub.score,
        correctCount: typeof sub.correctCount === 'number' ? sub.correctCount : 0,
        passed: sub.passed,
        pendingManualReviewCount: sub.pendingManualReviewCount || 0,
      };
    }
    const evaluated = evaluateQuizSubmission({
      questions: cleanQuestions,
      answers: sub.answers,
      textAnswers: sub.textAnswers,
      manualGrades: sub.manualGrades,
      passingScore: quiz.passingScore,
    });
    return {
      submission: sub,
      score: evaluated.score,
      correctCount: evaluated.correctCount,
      passed: evaluated.passed,
      pendingManualReviewCount: evaluated.pendingManualReviewCount,
    };
  });
}

// ============================================================================
// EXAM SUMMARY TAB (KPIs + Score Distribution Bar Chart + Pass/Fail Donut + Missed Qs)
// ============================================================================

interface ExamSummaryTabProps {
  quiz: Quiz;
  cleanQuestions: QuizQuestion[];
  submissions: QuizSubmission[];
  enrolledStudents: User[];
}

export const ExamSummaryTab: React.FC<ExamSummaryTabProps> = ({
  quiz,
  cleanQuestions,
  submissions,
  enrolledStudents,
}) => {
  const [hoveredBucket, setHoveredBucket] = useState<number | null>(null);

  const computed = useMemo(
    () => computeExamSubmissionScores(quiz, cleanQuestions, submissions),
    [quiz, cleanQuestions, submissions]
  );

  const totalEnrolled = Math.max(enrolledStudents.length, computed.length);
  const submittedCount = computed.length;
  const passedCount = computed.filter((c) => c.passed).length;
  const failedCount = submittedCount - passedCount;
  const passRate = submittedCount > 0 ? Math.round((passedCount / submittedCount) * 100) : 0;
  const completionPct = totalEnrolled > 0 ? Math.round((submittedCount / totalEnrolled) * 100) : 0;

  const avgScore =
    submittedCount > 0
      ? Math.round(computed.reduce((sum, item) => sum + item.score, 0) / submittedCount)
      : 0;
  const avgCorrect =
    submittedCount > 0
      ? (
          computed.reduce((sum, item) => sum + item.correctCount, 0) / submittedCount
        ).toFixed(1)
      : '0';
  const highestScore =
    submittedCount > 0 ? Math.max(...computed.map((item) => item.score)) : 0;
  const lowestScore =
    submittedCount > 0 ? Math.min(...computed.map((item) => item.score)) : 0;

  // 5-Bucket Score Distribution: 0-20%, 21-40%, 41-60%, 61-80%, 81-100%
  const buckets = useMemo(() => {
    const ranges = [
      { label: '0–20%', min: 0, max: 20 },
      { label: '21–40%', min: 21, max: 40 },
      { label: '41–60%', min: 41, max: 60 },
      { label: '61–80%', min: 61, max: 80 },
      { label: '81–100%', min: 81, max: 100 },
    ];
    return ranges.map((r) => {
      const count = computed.filter((c) => {
        if (r.min === 0) return c.score >= 0 && c.score <= 20;
        return c.score >= r.min && c.score <= r.max;
      }).length;
      const pct = submittedCount > 0 ? Math.round((count / submittedCount) * 100) : 0;
      const isPassingBucket = r.max >= quiz.passingScore;
      return { ...r, count, pct, isPassingBucket };
    });
  }, [computed, submittedCount, quiz.passingScore]);

  const maxBucketCount = Math.max(1, ...buckets.map((b) => b.count));

  const studentsPendingManualCount = useMemo(
    () => computed.filter((c) => c.pendingManualReviewCount > 0).length,
    [computed]
  );

  // Frequently Missed Questions (< 50% correct rate — supports both MCQ and Short Answer)
  const frequentlyMissed = useMemo(() => {
    if (submittedCount === 0) return [];
    const evalsBySub = submissions.map((sub) =>
      evaluateQuizSubmission({
        questions: cleanQuestions,
        answers: sub.answers,
        textAnswers: sub.textAnswers,
        manualGrades: sub.manualGrades,
        passingScore: quiz.passingScore,
      })
    );
    return cleanQuestions
      .map((q, qIdx) => {
        const isShort = isShortAnswerQuestion(q);
        const correctIdx = getQuestionCorrectIndex(q);
        if (!isShort && correctIdx < 0) return null;
        let correctCount = 0;
        let gradedCount = 0;
        evalsBySub.forEach((ev) => {
          const item = ev.perQuestion[qIdx];
          if (!item) return;
          if (!item.isPendingManualReview) {
            gradedCount += 1;
            if (item.isCorrect) correctCount += 1;
          }
        });
        if (gradedCount === 0) return null;
        const pct = Math.round((correctCount / gradedCount) * 100);
        return {
          qIdx,
          question: q,
          isShort,
          correctIdx,
          correctCount,
          gradedCount,
          pct,
        };
      })
      .filter(
        (item): item is NonNullable<typeof item> => item !== null && item.pct < 50
      )
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 5);
  }, [cleanQuestions, submissions, submittedCount, quiz.passingScore]);

  // SVG Donut math
  const donutRadius = 56;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const passFraction = submittedCount > 0 ? passedCount / submittedCount : 0;
  const failFraction = submittedCount > 0 ? failedCount / submittedCount : 0;
  const passArc = passFraction * donutCircumference;
  const failArc = failFraction * donutCircumference;

  return (
    <div className="space-y-5">
      {studentsPendingManualCount > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-800/70 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200">
          <PenLine className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <span className="font-extrabold">
              အတိုဖြေမေးခွန်း စစ်ဆေးအမှတ်ပေးရန် ကျန်ရှိသူ ({studentsPendingManualCount}) ဦး ရှိနေပါသည်။
            </span>{' '}
            <span>
              "တစ်ဦးချင်းစာရင်း (Individual)" Tab တွင် ကျောင်းသား၏ အဖြေလွှာကိုဖွင့်၍ မှန်/မှား တိုက်ရိုက်အမှတ်ပေးနိုင်ပါသည်။
            </span>
          </div>
        </div>
      )}

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>ပျမ်းမျှအမှတ် (Average)</span>
            <TrendingUp className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {submittedCount > 0 ? `${avgScore}%` : '—'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {submittedCount > 0
              ? `ပျမ်းမျှမှန် ${avgCorrect} / ${cleanQuestions.length} ပုဒ်`
              : 'ဖြေဆိုသူ မရှိသေးပါ'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>အမြင့်ဆုံး / အနိမ့်ဆုံး</span>
            <Award className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
              {submittedCount > 0 ? `${highestScore}%` : '—'}
            </span>
            <span className="text-slate-400 font-bold text-sm">/</span>
            <span className="text-lg font-extrabold text-rose-600 dark:text-rose-400">
              {submittedCount > 0 ? `${lowestScore}%` : '—'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            အောင်မှတ်သတ်မှတ်ချက်: {quiz.passingScore}%
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>အောင်မြင်နှုန်း (Pass Rate)</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {submittedCount > 0 ? `${passRate}%` : '—'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            အောင် {passedCount} ဦး · ကျ {failedCount} ဦး
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>ဖြေဆိုပြီးသူ (Completion)</span>
            <Users className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-extrabold text-slate-900 dark:text-white">
              {submittedCount}
            </span>
            <span className="text-sm font-bold text-slate-400">/ {totalEnrolled} ဦး</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            ပြီးစီးမှု {completionPct}% · မဖြေရသေး {Math.max(0, totalEnrolled - submittedCount)} ဦး
          </div>
        </div>
      </div>

      {/* Charts Row: Score Distribution Histogram + Pass vs Fail Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Score Distribution Bar Chart */}
        <div className="lg:col-span-7 p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-indigo-500" />
                <span>အမှတ်ခွဲဝေမှုဇယား (Score Distribution)</span>
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                ရမှတ်အပိုင်းအခြားအလိုက် ကျောင်းသားဦးရေ (0% – 100%)
              </p>
            </div>
            {hoveredBucket !== null && buckets[hoveredBucket] && (
              <div className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-[11px] font-bold tabular-nums shrink-0">
                {buckets[hoveredBucket].label}: {buckets[hoveredBucket].count} ဦး (
                {buckets[hoveredBucket].pct}%)
              </div>
            )}
          </div>

          {submittedCount === 0 ? (
            <div className="h-48 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              ဖြေဆိုပြီးသည့် ကျောင်းသားမရှိသေးပါ
            </div>
          ) : (
            <div className="relative pt-6 pb-1">
              {/* Subtle Horizontal Gridlines */}
              <div className="relative h-44 flex items-end gap-2 sm:gap-4 px-1 border-b border-slate-200 dark:border-slate-800">
                <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                  <div className="border-t border-dashed border-slate-100 dark:border-slate-800/80 w-full" />
                  <div className="border-t border-dashed border-slate-100 dark:border-slate-800/80 w-full" />
                  <div className="border-t border-dashed border-slate-100 dark:border-slate-800/80 w-full" />
                  <div className="w-full" />
                </div>

                {buckets.map((bucket, idx) => {
                  const heightPct =
                    bucket.count === 0
                      ? 2
                      : Math.max(8, Math.round((bucket.count / maxBucketCount) * 100));
                  const isHovered = hoveredBucket === idx;
                  const barColor =
                    bucket.count === 0
                      ? 'bg-slate-200 dark:bg-slate-800'
                      : idx >= 3
                        ? 'bg-emerald-500 dark:bg-emerald-500'
                        : idx === 2
                          ? 'bg-indigo-500 dark:bg-indigo-500'
                          : 'bg-rose-400 dark:bg-rose-500';

                  return (
                    <div
                      key={bucket.label}
                      onMouseEnter={() => setHoveredBucket(idx)}
                      onMouseLeave={() => setHoveredBucket(null)}
                      className="relative z-10 flex-1 h-full flex flex-col items-center justify-end group cursor-default"
                    >
                      <span
                        className={`mb-1.5 text-xs font-extrabold tabular-nums transition-transform ${
                          isHovered
                            ? 'text-indigo-600 dark:text-indigo-400 scale-110'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {bucket.count}
                      </span>
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full max-w-[56px] rounded-t-lg transition-all duration-300 ${barColor} ${
                          isHovered ? 'opacity-100 ring-2 ring-indigo-500/40' : 'opacity-90'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>

              {/* X-axis Labels */}
              <div className="flex items-center gap-2 sm:gap-4 px-1 mt-2">
                {buckets.map((bucket, idx) => (
                  <div
                    key={bucket.label}
                    className={`flex-1 text-center text-[11px] font-bold tabular-nums ${
                      hoveredBucket === idx
                        ? 'text-indigo-600 dark:text-indigo-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <div>{bucket.label}</div>
                    <div className="text-[10px] font-medium text-slate-400">
                      {bucket.pct}%
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Pass vs Fail Donut Chart */}
        <div className="lg:col-span-5 p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
              အောင် / ကျ အချိုး (Pass vs. Fail)
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              အောင်မှတ် {quiz.passingScore}% နှင့်အထက် ဖြေဆိုနိုင်မှု
            </p>
          </div>

          <div className="my-4 flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center justify-center gap-5">
            <div className="relative w-36 h-36 shrink-0">
              <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
                <circle
                  cx="70"
                  cy="70"
                  r={donutRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="16"
                  className="text-slate-100 dark:text-slate-800"
                />
                {submittedCount > 0 && failedCount > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={donutRadius}
                    fill="none"
                    stroke="#f43f5e"
                    strokeWidth="16"
                    strokeDasharray={`${failArc} ${donutCircumference}`}
                    strokeDashoffset={-passArc}
                    strokeLinecap="butt"
                  />
                )}
                {submittedCount > 0 && passedCount > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={donutRadius}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="16"
                    strokeDasharray={`${passArc} ${donutCircumference}`}
                    strokeDashoffset={0}
                    strokeLinecap="butt"
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-none">
                  {submittedCount > 0 ? `${passRate}%` : '—'}
                </span>
                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 mt-1">
                  အောင်မြင်နှုန်း
                </span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-2.5">
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                  <span>အောင်မြင် (Passed)</span>
                </div>
                <div className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {passedCount} ဦး ({passRate}%)
                </div>
              </div>

              <div className="flex items-center justify-between p-2.5 rounded-lg bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/50">
                <div className="flex items-center gap-2 text-xs font-bold text-rose-800 dark:text-rose-300">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />
                  <span>ကျရှုံး (Failed)</span>
                </div>
                <div className="text-xs font-extrabold text-rose-700 dark:text-rose-300 tabular-nums">
                  {failedCount} ဦး ({submittedCount > 0 ? 100 - passRate : 0}%)
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Frequently Missed Questions (< 50% correct) */}
      <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-500" />
              <span>အများဆုံးမှားလေ့ရှိသော မေးခွန်းများ (Frequently Missed &lt; 50%)</span>
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              ကျောင်းသား ၅၀% အောက်သာ မှန်အောင်ဖြေနိုင်ခဲ့သော မေးခွန်းများ
            </p>
          </div>
          {frequentlyMissed.length > 0 && (
            <span className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-extrabold tabular-nums">
              {frequentlyMissed.length} ပုဒ်
            </span>
          )}
        </div>

        {submittedCount === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400">
            ကျောင်းသားများ ဖြေဆိုပြီးချိန်တွင် မှားများသော မေးခွန်းများကို အလိုအလျောက် ခွဲခြမ်းစိတ်ဖြာပြပေးပါမည်။
          </div>
        ) : frequentlyMissed.length === 0 ? (
          <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              မေးခွန်းအားလုံးတွင် ကျောင်းသား ၅၀% နှင့်အထက် မှန်ကန်စွာ ဖြေဆိုနိုင်ခဲ့ပါသည်။
            </span>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {frequentlyMissed.map((item) => {
              const correctLabel = OPTION_LABELS[item.correctIdx] || String(item.correctIdx + 1);
              const correctText = item.isShort
                ? getShortAnswerDisplayKey(item.question) || 'ဆရာစစ်ဆေးရန် (Manual Review)'
                : `${correctLabel}) ${item.question.options[item.correctIdx] || ''}`;
              return (
                <div key={item.question.id || item.qIdx} className="py-3 first:pt-1 last:pb-0 space-y-1.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                      <span className="text-rose-600 dark:text-rose-400 font-mono mr-1.5">
                        Q{item.qIdx + 1}.
                      </span>
                      {item.isShort && (
                        <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-extrabold align-middle">
                          အတိုဖြေ
                        </span>
                      )}
                      {item.question.question}
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-extrabold">
                        {item.correctCount} / {item.gradedCount} ဦး ({item.pct}%)
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-rose-500 transition-all"
                      style={{ width: `${Math.max(3, item.pct)}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    အဖြေမှန်:{' '}
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      {correctText}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// EXAM QUESTION ANALYSIS TAB (Per-Question Option Distribution Bars)
// ============================================================================

interface ExamQuestionAnalysisTabProps {
  cleanQuestions: QuizQuestion[];
  submissions: QuizSubmission[];
}

export const ExamQuestionAnalysisTab: React.FC<ExamQuestionAnalysisTabProps> = ({
  cleanQuestions,
  submissions,
}) => {
  const [onlyMissed, setOnlyMissed] = useState(false);
  const totalSubmitted = submissions.length;

  const analyzedQuestions = useMemo(() => {
    const evalsBySub = submissions.map((sub) => ({
      sub,
      evalRes: evaluateQuizSubmission({
        questions: cleanQuestions,
        answers: sub.answers,
        textAnswers: sub.textAnswers,
        manualGrades: sub.manualGrades,
        passingScore: 60,
      }),
    }));

    return cleanQuestions.map((q, qIdx) => {
      const isShort = isShortAnswerQuestion(q);
      if (isShort) {
        let correctCount = 0;
        let wrongCount = 0;
        let pendingCount = 0;
        let unanswered = 0;
        const responses: Array<{
          studentName: string;
          text: string;
          status: 'correct' | 'wrong' | 'pending' | 'unanswered';
        }> = [];

        evalsBySub.forEach(({ sub, evalRes }) => {
          const item = evalRes.perQuestion[qIdx];
          if (!item || !item.isAnswered) {
            unanswered += 1;
            responses.push({
              studentName: sub.studentName,
              text: '',
              status: 'unanswered',
            });
          } else if (item.isPendingManualReview) {
            pendingCount += 1;
            responses.push({
              studentName: sub.studentName,
              text: item.studentTextAnswer,
              status: 'pending',
            });
          } else if (item.isCorrect) {
            correctCount += 1;
            responses.push({
              studentName: sub.studentName,
              text: item.studentTextAnswer,
              status: 'correct',
            });
          } else {
            wrongCount += 1;
            responses.push({
              studentName: sub.studentName,
              text: item.studentTextAnswer,
              status: 'wrong',
            });
          }
        });

        const gradedCount = correctCount + wrongCount + unanswered;
        const correctPct =
          gradedCount > 0 ? Math.round((correctCount / gradedCount) * 100) : 0;

        return {
          q,
          qIdx,
          isShort: true as const,
          correctIdx: -1,
          optionCounts: [] as number[],
          unanswered,
          correctCount,
          wrongCount,
          pendingCount,
          correctPct,
          responses,
        };
      }

      const correctIdx = getQuestionCorrectIndex(q);
      const optionCounts = q.options.map(() => 0);
      let unanswered = 0;

      submissions.forEach((sub) => {
        const sIdx = getStudentAnswerForQuestion(sub, q, qIdx);
        if (sIdx >= 0 && sIdx < optionCounts.length) {
          optionCounts[sIdx] += 1;
        } else {
          unanswered += 1;
        }
      });

      const correctCount = correctIdx >= 0 ? optionCounts[correctIdx] || 0 : 0;
      const correctPct =
        totalSubmitted > 0 ? Math.round((correctCount / totalSubmitted) * 100) : 0;

      return {
        q,
        qIdx,
        isShort: false as const,
        correctIdx,
        optionCounts,
        unanswered,
        correctCount,
        wrongCount: Math.max(0, totalSubmitted - correctCount - unanswered),
        pendingCount: 0,
        correctPct,
        responses: [] as Array<{
          studentName: string;
          text: string;
          status: 'correct' | 'wrong' | 'pending' | 'unanswered';
        }>,
      };
    });
  }, [cleanQuestions, submissions, totalSubmitted]);

  const visibleQuestions = onlyMissed
    ? analyzedQuestions.filter(
        (item) => totalSubmitted > 0 && item.pendingCount < totalSubmitted && item.correctPct < 50
      )
    : analyzedQuestions;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
          စုစုပေါင်း မေးခွန်း {cleanQuestions.length} ပုဒ် · ဖြေဆိုသူ {totalSubmitted} ဦး၏ ရွေးချယ်မှုများ
        </div>
        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold">
          <button
            type="button"
            onClick={() => setOnlyMissed(false)}
            className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
              !onlyMissed
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            အားလုံး ({cleanQuestions.length})
          </button>
          <button
            type="button"
            onClick={() => setOnlyMissed(true)}
            className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
              onlyMissed
                ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            &lt;50% မှန် (
            {
              analyzedQuestions.filter(
                (a) => totalSubmitted > 0 && a.pendingCount < totalSubmitted && a.correctPct < 50
              ).length
            }
            )
          </button>
        </div>
      </div>

      {visibleQuestions.length === 0 ? (
        <div className="py-10 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-400">
          ရွေးချယ်ထားသော Filter နှင့် ကိုက်ညီသော မေးခွန်းမရှိပါ။
        </div>
      ) : (
        <div className="space-y-3.5">
          {visibleQuestions.map((item) => {
            const isWeak =
              totalSubmitted > 0 && item.pendingCount < totalSubmitted && item.correctPct < 50;
            const matchMode = item.isShort ? getShortAnswerMatchMode(item.q) : null;
            const shortKey = item.isShort ? getShortAnswerDisplayKey(item.q) : '';

            return (
              <div
                key={item.q.id || item.qIdx}
                className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 min-w-0">
                  <div className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug flex-1 min-w-0 break-words">
                    <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-1.5">
                      Q{item.qIdx + 1}.
                    </span>
                    {item.isShort && (
                      <span className="inline-flex items-center gap-1 mr-1.5 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/70 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-300 text-[10px] font-extrabold align-middle">
                        <PenLine className="w-3 h-3" />
                        အတိုဖြေ
                      </span>
                    )}
                    {item.q.question}
                  </div>
                  <div
                    className={`px-2.5 py-1 rounded-lg text-xs font-extrabold tabular-nums shrink-0 border ${
                      totalSubmitted === 0
                        ? 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                        : item.pendingCount > 0 && item.correctCount === 0 && item.wrongCount === 0
                          ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                          : isWeak
                            ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                            : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {item.pendingCount > 0 && item.correctCount === 0 && item.wrongCount === 0
                      ? `စစ်ရန် ${item.pendingCount} ဦး`
                      : `မှန် ${item.correctCount} / ${totalSubmitted} ဦး (${item.correctPct}%)`}
                  </div>
                </div>

                {item.isShort ? (
                  <div className="space-y-3">
                    {/* Answer Key + Grading Mode */}
                    <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 break-words">
                        <span className="font-extrabold text-emerald-800 dark:text-emerald-300">
                          အဖြေမှန် / စံပြအဖြေ:{' '}
                        </span>
                        <span className="font-semibold text-emerald-950 dark:text-emerald-100">
                          {shortKey || 'ဆရာကိုယ်တိုင်စစ်ဆေးမည် (Manual Review)'}
                        </span>
                      </div>
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
                        {matchMode === 'manual_only'
                          ? 'ဆရာကိုယ်တိုင်စစ်ဆေး'
                          : matchMode === 'keywords'
                            ? 'Keyword စစ်ဆေး'
                            : 'Smart Auto-Grade'}
                      </span>
                    </div>

                    {/* Status Breakdown Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                      <div className="px-3 py-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-between">
                        <span className="font-semibold text-emerald-800 dark:text-emerald-300">မှန်</span>
                        <span className="font-extrabold text-emerald-700 dark:text-emerald-300">{item.correctCount} ဦး</span>
                      </div>
                      <div className="px-3 py-2 rounded-lg bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200/70 dark:border-rose-800/60 flex items-center justify-between">
                        <span className="font-semibold text-rose-800 dark:text-rose-300">မှား</span>
                        <span className="font-extrabold text-rose-700 dark:text-rose-300">{item.wrongCount} ဦး</span>
                      </div>
                      <div className="px-3 py-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-800/60 flex items-center justify-between">
                        <span className="font-semibold text-amber-800 dark:text-amber-300">စစ်ရန်</span>
                        <span className="font-extrabold text-amber-700 dark:text-amber-300">{item.pendingCount} ဦး</span>
                      </div>
                      <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between">
                        <span className="font-semibold text-slate-600 dark:text-slate-400">မဖြေ</span>
                        <span className="font-extrabold text-slate-700 dark:text-slate-300">{item.unanswered} ဦး</span>
                      </div>
                    </div>

                    {/* Written Responses Sample List */}
                    {item.responses.length > 0 && (
                      <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
                        {item.responses.map((resp, rIdx) => (
                          <div
                            key={rIdx}
                            className="px-3 py-2 flex items-start justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <span className="font-bold text-slate-700 dark:text-slate-200 mr-2">
                                {resp.studentName}:
                              </span>
                              <span
                                className={
                                  resp.text
                                    ? 'text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words'
                                    : 'italic text-slate-400'
                                }
                              >
                                {resp.text || 'မဖြေဆိုခဲ့ပါ'}
                              </span>
                            </div>
                            <span
                              className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                                resp.status === 'correct'
                                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                                  : resp.status === 'pending'
                                    ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                                    : resp.status === 'wrong'
                                      ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                                      : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                              }`}
                            >
                              {resp.status === 'correct'
                                ? '✓ မှန်'
                                : resp.status === 'pending'
                                  ? '⏳ စစ်ရန်'
                                  : resp.status === 'wrong'
                                    ? '✗ မှား'
                                    : 'မဖြေ'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {item.q.options.map((optText, oIdx) => {
                      const count = item.optionCounts[oIdx] || 0;
                      const pct =
                        totalSubmitted > 0 ? Math.round((count / totalSubmitted) * 100) : 0;
                      const isCorrect = item.correctIdx === oIdx;
                      const label = OPTION_LABELS[oIdx] || String(oIdx + 1);

                      return (
                        <div
                          key={oIdx}
                          className={`p-2.5 rounded-lg border transition-colors ${
                            isCorrect
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-800/80'
                              : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-5 h-5 rounded-md font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                                  isCorrect
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {label}
                              </span>
                              <span
                                className={`truncate font-semibold ${
                                  isCorrect
                                    ? 'text-emerald-900 dark:text-emerald-200'
                                    : 'text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {optText}
                              </span>
                              {isCorrect && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-400 shrink-0">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  အဖြေမှန်
                                </span>
                              )}
                            </div>
                            <span
                              className={`font-extrabold tabular-nums shrink-0 ${
                                isCorrect
                                  ? 'text-emerald-700 dark:text-emerald-300'
                                  : count > 0
                                    ? 'text-slate-700 dark:text-slate-300'
                                    : 'text-slate-400'
                              }`}
                            >
                              {count} ဦး ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-white dark:bg-slate-900/90 overflow-hidden border border-slate-200/60 dark:border-slate-700/60">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                isCorrect
                                  ? 'bg-emerald-500'
                                  : pct >= 25
                                    ? 'bg-rose-400 dark:bg-rose-500'
                                    : 'bg-slate-400 dark:bg-slate-600'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}

                    {item.unanswered > 0 && (
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <XCircle className="w-3.5 h-3.5 text-slate-400" />
                          မဖြေဆိုခဲ့ (Unanswered)
                        </span>
                        <span className="font-bold">
                          {item.unanswered} ဦး (
                          {totalSubmitted > 0
                            ? Math.round((item.unanswered / totalSubmitted) * 100)
                            : 0}
                          %)
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// DATA FORM SUMMARY TAB & QUESTION ANALYSIS TAB
// ============================================================================

interface DataFormSummaryTabProps {
  fields: DataFormField[];
  submissions: QuizSubmission[];
  enrolledStudents: User[];
}

export const DataFormSummaryTab: React.FC<DataFormSummaryTabProps> = ({
  fields,
  submissions,
  enrolledStudents,
}) => {
  const totalEnrolled = Math.max(enrolledStudents.length, submissions.length);
  const submittedCount = submissions.length;
  const pendingCount = Math.max(0, totalEnrolled - submittedCount);
  const completionPct =
    totalEnrolled > 0 ? Math.round((submittedCount / totalEnrolled) * 100) : 0;

  const latestSubmittedAt = useMemo(() => {
    if (submissions.length === 0) return '—';
    const sorted = [...submissions].sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    );
    try {
      return new Date(sorted[0].submittedAt).toLocaleString('en-GB', {
        timeZone: 'Asia/Yangon',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return '—';
    }
  }, [submissions]);

  const fieldStats = useMemo(() => {
    const parsedAll = submissions.map((s) => s.formResponses || {});
    return fields.map((field) => {
      let answered = 0;
      parsedAll.forEach((ans) => {
        const val = String(ans[field.id] || '').trim();
        if (val.length > 0) answered += 1;
      });
      const pct = submittedCount > 0 ? Math.round((answered / submittedCount) * 100) : 0;
      return { field, answered, pct };
    });
  }, [fields, submissions, submittedCount]);

  const radius = 52;
  const circ = 2 * Math.PI * radius;
  const filledArc = (completionPct / 100) * circ;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>ဖြည့်သွင်းပြီးသူ</span>
            <Users className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
              {submittedCount}
            </span>
            <span className="text-sm font-bold text-slate-400">/ {totalEnrolled} ဦး</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            ပြီးစီးမှု {completionPct}%
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>မဖြည့်ရသေးသူ</span>
            <AlertTriangle className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {pendingCount} ဦး
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            သင်တန်းသားစာရင်းအရ
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>မေးခွန်းအကွက်များ</span>
            <ClipboardList className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {fields.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            မဖြစ်မနေဖြည့်ရန် {fields.filter((f) => f.required).length} ခု
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>နောက်ဆုံးဖြည့်ချိန်</span>
            <Clock className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-2 text-base font-extrabold text-slate-900 dark:text-white tabular-nums leading-tight">
            {latestSubmittedAt}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            MMT (UTC+06:30)
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Completion Donut */}
        <div className="lg:col-span-5 p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
              ဖောင်ဖြည့်သွင်းမှု အခြေအနေ (Completion)
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              သင်တန်းသားစုစုပေါင်းအနက် ဖြည့်သွင်းပြီးသူ အချိုး
            </p>
          </div>
          <div className="my-4 flex items-center justify-center gap-5">
            <div className="relative w-32 h-32 shrink-0">
              <svg viewBox="0 0 130 130" className="w-full h-full -rotate-90">
                <circle
                  cx="65"
                  cy="65"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="14"
                  className="text-slate-100 dark:text-slate-800"
                />
                {completionPct > 0 && (
                  <circle
                    cx="65"
                    cy="65"
                    r={radius}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="14"
                    strokeDasharray={`${filledArc} ${circ}`}
                    strokeLinecap="round"
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {completionPct}%
                </span>
                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                  ပြီးစီးမှု
                </span>
              </div>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <span>ဖြည့်ပြီး: {submittedCount} ဦး</span>
              </div>
              <div className="flex items-center gap-2 font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-700" />
                <span>မဖြည့်ရသေး: {pendingCount} ဦး</span>
              </div>
            </div>
          </div>
        </div>

        {/* Field Response Rate Overview */}
        <div className="lg:col-span-7 p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
              အကွက်တစ်ခုချင်းစီ ဖြည့်သွင်းနှုန်း (Field Completion)
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              ဖြည့်သွင်းပြီးသူ {submittedCount} ဦးအနက် အကွက်အလိုက် ဖြေဆိုထားမှု
            </p>
          </div>
          <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
            {fieldStats.map(({ field, answered, pct }, idx) => (
              <div key={field.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                    {idx + 1}. {field.label}
                  </span>
                  <span className="font-extrabold text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                    {answered}/{submittedCount} ({pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-indigo-500 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

interface DataFormQuestionAnalysisTabProps {
  fields: DataFormField[];
  submissions: QuizSubmission[];
}

export const DataFormQuestionAnalysisTab: React.FC<DataFormQuestionAnalysisTabProps> = ({
  fields,
  submissions,
}) => {
  const parsedSubmissions = useMemo(
    () =>
      submissions.map((sub) => ({
        sub,
        answers: sub.formResponses || {},
      })),
    [submissions]
  );

  if (submissions.length === 0) {
    return (
      <div className="py-12 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-sm text-slate-500 dark:text-slate-400">
        ဖောင်ဖြည့်သွင်းထားသော ကျောင်းသားမရှိသေးပါ။
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {fields.map((field, fIdx) => {
        const responses = parsedSubmissions
          .map(({ sub, answers }) => ({
            studentName: sub.studentName,
            submittedAt: sub.submittedAt,
            value: (answers[field.id] || '').trim(),
          }))
          .filter((r) => r.value.length > 0);

        const isChoice = field.type === 'select' && (field.options?.length || 0) > 0;

        if (isChoice) {
          const definedOpts = field.options || [];
          const countsMap = new Map<string, number>();
          definedOpts.forEach((opt) => countsMap.set(opt, 0));
          responses.forEach((r) => {
            countsMap.set(r.value, (countsMap.get(r.value) || 0) + 1);
          });
          const entries = Array.from(countsMap.entries());
          const totalAnswered = responses.length;

          // SVG Donut segments
          const radius = 44;
          const circ = 2 * Math.PI * radius;
          let runningOffset = 0;

          return (
            <div
              key={field.id}
              className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-1.5">
                      {fIdx + 1}.
                    </span>
                    {field.label}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    ဖြေဆိုမှု {totalAnswered} / {submissions.length} ဦး · ရွေးချယ်ရန် (Choice)
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                {/* Compact Donut Chart */}
                <div className="md:col-span-4 flex items-center justify-center">
                  <div className="relative w-32 h-32">
                    <svg viewBox="0 0 112 112" className="w-full h-full -rotate-90">
                      <circle
                        cx="56"
                        cy="56"
                        r={radius}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="14"
                        className="text-slate-100 dark:text-slate-800"
                      />
                      {totalAnswered > 0 &&
                        entries.map(([optLabel, count], idx) => {
                          if (count === 0) return null;
                          const segLen = (count / totalAnswered) * circ;
                          const segOffset = -runningOffset;
                          runningOffset += segLen;
                          return (
                            <circle
                              key={optLabel}
                              cx="56"
                              cy="56"
                              r={radius}
                              fill="none"
                              stroke={DONUT_PALETTE[idx % DONUT_PALETTE.length]}
                              strokeWidth="14"
                              strokeDasharray={`${segLen} ${circ}`}
                              strokeDashoffset={segOffset}
                            />
                          );
                        })}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                        {totalAnswered}
                      </span>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        အဖြေ
                      </span>
                    </div>
                  </div>
                </div>

                {/* Horizontal Percentage Bars */}
                <div className="md:col-span-8 space-y-2.5">
                  {entries.map(([optLabel, count], idx) => {
                    const pct =
                      totalAnswered > 0 ? Math.round((count / totalAnswered) * 100) : 0;
                    const color = DONUT_PALETTE[idx % DONUT_PALETTE.length];
                    return (
                      <div key={optLabel} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: color }}
                            />
                            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                              {optLabel}
                            </span>
                          </div>
                          <span className="font-extrabold text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                            {count} ဦး ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${pct}%`, backgroundColor: color }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        }

        // Non-choice field (text, textarea, number, phone, date): clean scrollable response summary
        return (
          <div
            key={field.id}
            className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <span className="font-mono text-indigo-600 dark:text-indigo-400">
                    {fIdx + 1}.
                  </span>
                  <span>{field.label}</span>
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  ဖြေဆိုမှု {responses.length} / {submissions.length} ဦး
                </p>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">
                <FileText className="w-3.5 h-3.5" />
                {field.type}
              </span>
            </div>

            {responses.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-400 bg-slate-50 dark:bg-slate-800/40 rounded-lg">
                ဤအကွက်တွင် ဖြည့်သွင်းထားသူ မရှိသေးပါ
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
                {responses.map((r, rIdx) => (
                  <div
                    key={`${field.id}_${rIdx}`}
                    className="px-3 py-2 flex items-start justify-between gap-3 text-xs"
                  >
                    <span className="text-slate-800 dark:text-slate-200 font-medium break-words whitespace-pre-wrap">
                      {r.value}
                    </span>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 font-semibold shrink-0">
                      {r.studentName}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
