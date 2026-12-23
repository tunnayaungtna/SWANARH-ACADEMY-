import {
  Quiz,
  QuizQuestion,
  QuizSubmission,
  ShortAnswerManualGrade,
  ShortAnswerMatchMode,
} from '../types/classroom';

export interface EvaluatedQuestionResult {
  questionId: string;
  questionIndex: number;
  isShortAnswer: boolean;
  isAnswered: boolean;
  isPendingManualReview: boolean;
  isCorrect: boolean;
  isManuallyGraded: boolean;
  autoMatched: boolean;
  studentOptionIndex?: number;
  correctOptionIndex?: number;
  studentTextAnswer: string;
  acceptedAnswers: string[];
  sampleAnswer: string;
  matchMode: ShortAnswerMatchMode;
  manualGrade?: ShortAnswerManualGrade;
}

export interface EvaluatedSubmissionSummary {
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  pendingManualReviewCount: number;
  totalQuestions: number;
  score: number;
  passed: boolean;
  hasShortQuestions: boolean;
  hasGradableKey: boolean;
  perQuestion: EvaluatedQuestionResult[];
}

const MYANMAR_CHOICE_MAP: Record<string, number> = {
  'က': 0,
  'ခ': 1,
  'ဂ': 2,
  'ဃ': 3,
  'င': 4,
  'စ': 5,
  'ဆ': 6,
  'ဇ': 7,
  '၁': 0,
  '၂': 1,
  '၃': 2,
  '၄': 3,
  '၅': 4,
  '၆': 5,
  '၇': 6,
  '၈': 7,
};

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export function normalizeChoiceIndex(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.max(0, Math.round(val));
  }
  if (typeof val === 'string') {
    const trimmed = val.trim().toUpperCase();
    if (/^\d+$/.test(trimmed)) {
      return Math.max(0, parseInt(trimmed, 10));
    }
    if (trimmed in MYANMAR_CHOICE_MAP) {
      return MYANMAR_CHOICE_MAP[trimmed];
    }
    const letterIdx = OPTION_LETTERS.indexOf(trimmed);
    if (letterIdx >= 0) {
      return letterIdx;
    }
  }
  return undefined;
}

const MYANMAR_TO_ARABIC_DIGITS: Record<string, string> = {
  '၀': '0',
  '၁': '1',
  '၂': '2',
  '၃': '3',
  '၄': '4',
  '၅': '5',
  '၆': '6',
  '၇': '7',
  '၈': '8',
  '၉': '9',
};

export function isShortAnswerQuestion(q?: QuizQuestion | null): boolean {
  if (!q) return false;
  if (q.questionType === 'short_answer') return true;
  // Self-heal any short question whose questionType was previously omitted (valid MCQ always has >= 2 options)
  if (
    q.id !== '__quiz_meta__' &&
    typeof q.question === 'string' &&
    q.question.trim().length > 0 &&
    (!Array.isArray(q.options) || q.options.length === 0)
  ) {
    return true;
  }
  return false;
}

export function getShortAnswerMatchMode(q: QuizQuestion): ShortAnswerMatchMode {
  if (
    q.shortAnswerMatchMode === 'exact_flexible' ||
    q.shortAnswerMatchMode === 'keywords' ||
    q.shortAnswerMatchMode === 'manual_only'
  ) {
    return q.shortAnswerMatchMode;
  }
  const accepted = getCleanAcceptedAnswers(q);
  return accepted.length > 0 ? 'exact_flexible' : 'manual_only';
}

export function getCleanAcceptedAnswers(q: QuizQuestion): string[] {
  if (!Array.isArray(q.acceptedAnswers)) return [];
  return q.acceptedAnswers
    .map((item) => String(item ?? '').trim())
    .filter((item) => item.length > 0);
}

/**
 * Splits teacher-entered accepted answer variants using |, ;, comma, or newline.
 */
export function splitAcceptedAnswerInput(raw: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[|;,\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Normalizes Myanmar & English short answers for smart comparison:
 * - Unicode NFC normalization
 * - Converts Myanmar digits (၀-၉) to standard digits (0-9)
 * - Lowercase (for English/Latin)
 * - Strips zero-width characters & leading/trailing punctuation (.,!?;:။၊"'`()[]{})
 * - Collapses repeated internal whitespace
 */
export function normalizeShortAnswerText(raw: string): string {
  if (!raw) return '';
  return raw
    .normalize('NFC')
    .replace(/[၀-၉]/g, (d) => MYANMAR_TO_ARABIC_DIGITS[d] ?? d)
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^[.,!?;:'"`()[\]{}။၊\-\s]+|[.,!?;:'"`()[\]{}။၊\-\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasMyanmarScript(text: string): boolean {
  return /[\u1000-\u109F]/.test(text);
}

export function matchShortAnswerAuto(
  studentText: string,
  acceptedAnswers: string[],
  matchMode: ShortAnswerMatchMode
): boolean {
  if (matchMode === 'manual_only') return false;
  const normStudent = normalizeShortAnswerText(studentText);
  if (!normStudent) return false;
  const compactStudent = hasMyanmarScript(normStudent) ? normStudent.replace(/\s+/g, '') : '';

  const cleanAccepted = acceptedAnswers
    .map((a) => normalizeShortAnswerText(a))
    .filter((a) => a.length > 0);

  if (cleanAccepted.length === 0) return false;

  if (matchMode === 'keywords') {
    return cleanAccepted.some((kw) => {
      // Support "term1 + term2" requiring ALL terms to appear
      if (kw.includes('+')) {
        const requiredParts = kw
          .split('+')
          .map((p) => p.trim())
          .filter(Boolean);
        return (
          requiredParts.length > 0 &&
          requiredParts.every((part) => {
            if (normStudent.includes(part)) return true;
            if (compactStudent && hasMyanmarScript(part)) {
              return compactStudent.includes(part.replace(/\s+/g, ''));
            }
            return false;
          })
        );
      }
      if (normStudent.includes(kw)) return true;
      if (compactStudent && hasMyanmarScript(kw)) {
        return compactStudent.includes(kw.replace(/\s+/g, ''));
      }
      return false;
    });
  }

  // 'exact_flexible': exact normalized match (plus Myanmar space-insensitive tolerance)
  return cleanAccepted.some((ans) => {
    if (normStudent === ans) return true;
    if (compactStudent && hasMyanmarScript(ans)) {
      return compactStudent === ans.replace(/\s+/g, '');
    }
    return false;
  });
}

export function getQuestionCorrectOptionIndex(q: QuizQuestion): number | undefined {
  if (isShortAnswerQuestion(q)) return undefined;
  const raw = q as unknown as Record<string, unknown>;
  return (
    normalizeChoiceIndex(q.correctIndex) ??
    normalizeChoiceIndex(raw.correct_index) ??
    normalizeChoiceIndex(raw.correctAnswer) ??
    normalizeChoiceIndex(raw.answer)
  );
}

export function getStudentTextAnswerForQuestion(
  textAnswers: Record<string, string> | undefined,
  q: QuizQuestion,
  qIndex: number
): string {
  if (!textAnswers || typeof textAnswers !== 'object') return '';
  if (typeof textAnswers[q.id] === 'string') return textAnswers[q.id];
  if (typeof textAnswers[String(qIndex)] === 'string') return textAnswers[String(qIndex)];
  return '';
}

export function getStudentChoiceForQuestion(
  answers: Record<string, number> | undefined,
  q: QuizQuestion,
  qIndex: number
): number | undefined {
  if (!answers || typeof answers !== 'object') return undefined;
  const byId = normalizeChoiceIndex(answers[q.id]);
  if (byId !== undefined) return byId;
  return normalizeChoiceIndex(answers[String(qIndex)]);
}

/**
 * Authoritative unified grading function for mixed MCQ / True-False + Short Question exams.
 * Used identically by local submit, Supabase authoritative verification, Teacher Scoreboard,
 * Individual Answer Sheet Viewer, and Analytics so all scores match 100%.
 */
export function evaluateQuizSubmission(params: {
  questions: QuizQuestion[];
  answers?: Record<string, number>;
  textAnswers?: Record<string, string>;
  manualGrades?: Record<string, ShortAnswerManualGrade>;
  passingScore?: number;
  isDataForm?: boolean;
}): EvaluatedSubmissionSummary {
  const cleanQs = (params.questions || []).filter((q) => q && q.id !== '__quiz_meta__');
  const totalQuestions = cleanQs.length;
  const passingScore = typeof params.passingScore === 'number' ? params.passingScore : 60;

  let correctCount = 0;
  let unansweredCount = 0;
  let pendingManualReviewCount = 0;
  let hasShortQuestions = false;
  let hasGradableKey = false;

  const perQuestion: EvaluatedQuestionResult[] = cleanQs.map((q, idx) => {
    const isShort = isShortAnswerQuestion(q);

    if (isShort) {
      hasShortQuestions = true;
      hasGradableKey = true;
      const studentText = getStudentTextAnswerForQuestion(params.textAnswers, q, idx).trim();
      const isAnswered = studentText.length > 0;
      const acceptedAnswers = getCleanAcceptedAnswers(q);
      const sampleAnswer = (q.sampleAnswer || '').trim();
      const matchMode = getShortAnswerMatchMode(q);
      const manualGrade = params.manualGrades?.[q.id] || params.manualGrades?.[String(idx)];
      const autoMatched = isAnswered
        ? matchShortAnswerAuto(studentText, acceptedAnswers, matchMode)
        : false;

      if (!isAnswered) {
        unansweredCount += 1;
      }

      let isCorrect = false;
      let isPendingManualReview = false;

      if (manualGrade && (manualGrade.status === 'correct' || manualGrade.status === 'wrong')) {
        isCorrect = manualGrade.status === 'correct';
      } else if (matchMode === 'manual_only') {
        if (isAnswered) {
          isPendingManualReview = true;
          pendingManualReviewCount += 1;
        }
        isCorrect = false;
      } else {
        isCorrect = autoMatched;
      }

      if (isCorrect) {
        correctCount += 1;
      }

      return {
        questionId: q.id,
        questionIndex: idx,
        isShortAnswer: true,
        isAnswered,
        isPendingManualReview,
        isCorrect,
        isManuallyGraded: Boolean(
          manualGrade && (manualGrade.status === 'correct' || manualGrade.status === 'wrong')
        ),
        autoMatched,
        studentTextAnswer: studentText,
        acceptedAnswers,
        sampleAnswer,
        matchMode,
        manualGrade,
      };
    }

    // Standard Multiple Choice / True-False question
    const correctOpt = getQuestionCorrectOptionIndex(q);
    if (typeof correctOpt === 'number') {
      hasGradableKey = true;
    }
    const studentOpt = getStudentChoiceForQuestion(params.answers, q, idx);
    const isAnswered = studentOpt !== undefined;
    if (!isAnswered) {
      unansweredCount += 1;
    }
    const isCorrect =
      isAnswered && typeof correctOpt === 'number' && Number(studentOpt) === Number(correctOpt);
    if (isCorrect) {
      correctCount += 1;
    }

    return {
      questionId: q.id,
      questionIndex: idx,
      isShortAnswer: false,
      isAnswered,
      isPendingManualReview: false,
      isCorrect,
      isManuallyGraded: false,
      autoMatched: isCorrect,
      studentOptionIndex: studentOpt,
      correctOptionIndex: correctOpt,
      studentTextAnswer: '',
      acceptedAnswers: [],
      sampleAnswer: '',
      matchMode: 'exact_flexible',
    };
  });

  const wrongCount = Math.max(0, totalQuestions - correctCount - pendingManualReviewCount);
  const score =
    params.isDataForm || totalQuestions === 0
      ? 100
      : Math.round((correctCount / totalQuestions) * 100);
  const passed = params.isDataForm || totalQuestions === 0 ? true : score >= passingScore;

  return {
    correctCount,
    wrongCount,
    unansweredCount,
    pendingManualReviewCount,
    totalQuestions,
    score,
    passed,
    hasShortQuestions,
    hasGradableKey,
    perQuestion,
  };
}

export function evaluateSubmissionForQuiz(
  quiz: Quiz,
  submission: QuizSubmission
): EvaluatedSubmissionSummary {
  return evaluateQuizSubmission({
    questions: quiz.questions || [],
    answers: submission.answers,
    textAnswers: submission.textAnswers,
    manualGrades: submission.manualGrades,
    passingScore: quiz.passingScore,
    isDataForm: quiz.itemType === 'data_form',
  });
}

export function getShortAnswerDisplayKey(q: QuizQuestion): string {
  const accepted = getCleanAcceptedAnswers(q);
  if (q.sampleAnswer && q.sampleAnswer.trim()) {
    return q.sampleAnswer.trim();
  }
  if (accepted.length > 0) {
    return accepted.join(' / ');
  }
  return 'ဆရာကိုယ်တိုင် စစ်ဆေးအမှတ်ပေးမည်';
}
