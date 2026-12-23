import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Course,
  Quiz,
  QuizQuestion,
  QuizSubmission,
  ShortAnswerMatchMode,
  User,
} from '../types/classroom';
import { ClassroomDB } from '../services/storage';
import { useSeasonalFocusPause } from '../utils/seasonalTheme';
import {
  evaluateQuizSubmission,
  getCleanAcceptedAnswers,
  getShortAnswerDisplayKey,
  getShortAnswerMatchMode,
  getStudentTextAnswerForQuestion,
  isShortAnswerQuestion,
  matchShortAnswerAuto,
  splitAcceptedAnswerInput,
} from '../utils/examGrading';
import {
  FileQuestion,
  Plus,
  Clock,
  Award,
  CheckCircle2,
  XCircle,
  Sparkles,
  Layers,
  Play,
  RotateCcw,
  Eye,
  Edit3,
  Trash2,
  Users,
  Download,
  Search,
  Volume2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  AlertTriangle,
  KeyRound,
  ClipboardPaste,
  Check,
  X,
  RefreshCw,
  BookOpen,
  Globe,
  Lock,
  BellRing,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  Shuffle,
  Database,
  ArrowRight,
  BarChart3,
  ListChecks,
  PenLine,
  MessageSquareText,
  Copy,
  ArrowUp,
  ArrowDown,
  ScrollText,
  LayoutList,
  FlaskConical,
} from 'lucide-react';
import {
  DataFormEditorModal,
  StudentDataFormFillModal,
  DataFormResponsesModal,
  downloadDataFormExcelCsv,
  downloadDataFormPdf,
  DEFAULT_DATA_FORM_FIELDS,
} from './ExamRoomDataFormModals';
import {
  DraftRestoredBanner,
  UnsavedChangesConfirmModal,
  getDraftStorageKey,
  readDraft,
  removeDraft,
  writeDraft,
} from './UnsavedDraftGuardModal';
import {
  ExamQuestionAnalysisTab,
  ExamSummaryTab,
} from './ExamResultsAnalytics';
import { ShortQuestionGradingStudio } from './ShortQuestionGradingStudio';

interface QuizzesViewProps {
  course: Course;
  currentUser: User;
  onRefresh: () => void;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/**
 * Deterministic Fisher-Yates shuffle seeded by (quizId + studentId + sessionStartedAtMs)
 * so each student gets a unique question/option order that persists even if they refresh mid-exam.
 */
function seededShuffleArray<T>(items: T[], seedStr: string): T[] {
  const arr = [...items];
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let seed = hash >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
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

function resolveChoiceTokenIndex(rawToken: string): number {
  const token = rawToken.trim().toUpperCase();
  if (token in MYANMAR_CHOICE_MAP) return MYANMAR_CHOICE_MAP[token];
  const letterIdx = OPTION_LABELS.indexOf(token);
  if (letterIdx >= 0) return letterIdx;
  const num = parseInt(token, 10);
  if (!Number.isNaN(num) && num >= 1 && num <= 8) return num - 1;
  return -1;
}

/**
 * Normalizes any answer index or correctIndex value (number, numeric string "0".."7", or letter "A".."H" / "က".."ဇ")
 * into a clean 0-based option index so comparisons never fail due to string vs number types.
 */
function normalizeAnswerIdx(val: unknown): number | undefined {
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
    const letterIdx = OPTION_LABELS.indexOf(trimmed);
    if (letterIdx >= 0) {
      return letterIdx;
    }
  }
  return undefined;
}

function getQuestionCorrectIndex(q: QuizQuestion): number | undefined {
  const raw = q as unknown as Record<string, unknown>;
  return (
    normalizeAnswerIdx(q.correctIndex) ??
    normalizeAnswerIdx(raw.correct_index) ??
    normalizeAnswerIdx(raw.correctAnswer) ??
    normalizeAnswerIdx(raw.answer)
  );
}

function getStudentAnswerForQuestion(
  sub: QuizSubmission | undefined,
  q: QuizQuestion,
  qIndex: number
): number | undefined {
  if (!sub || !sub.answers) return undefined;
  const byId = normalizeAnswerIdx(sub.answers[q.id]);
  if (byId !== undefined) return byId;
  return normalizeAnswerIdx(sub.answers[String(qIndex)]);
}

export interface ExamAvailabilityInfo {
  isAvailable: boolean;
  state: 'open' | 'closed_manual' | 'scheduled_future' | 'closed_expired';
  badgeLabel: string;
  detailText?: string;
}

const MMT_OFFSET_MS = (6 * 60 + 30) * 60 * 1000; // UTC+06:30 (Myanmar Standard Time)

function parseScheduleDateTimeMs(
  iso?: string,
  timezoneMode: 'MMT' | 'LOCAL' = 'MMT'
): number {
  return ClassroomDB.parseQuizScheduleMs(iso, timezoneMode);
}

function formatScheduleDateTime(
  iso?: string,
  timezoneMode: 'MMT' | 'LOCAL' = 'MMT'
): string {
  if (!iso) return '';
  const ms = parseScheduleDateTimeMs(iso, timezoneMode);
  if (Number.isNaN(ms)) return iso;
  try {
    if (timezoneMode !== 'LOCAL') {
      return (
        new Date(ms).toLocaleString('en-GB', {
          timeZone: 'Asia/Yangon',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        }) + ' (မြန်မာစံတော်ချိန် MMT)'
      );
    }
    return new Date(ms).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return new Date(ms).toLocaleString('en-US');
  }
}

function formatLiveMyanmarClock(nowMs: number = Date.now()): string {
  try {
    return new Date(nowMs).toLocaleString('en-GB', {
      timeZone: 'Asia/Yangon',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return new Date(nowMs).toLocaleTimeString();
  }
}

function toDatetimeLocalInputValue(
  raw?: string,
  timezoneMode: 'MMT' | 'LOCAL' = 'MMT'
): string {
  if (!raw || !raw.trim()) return '';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const ms = parseScheduleDateTimeMs(trimmed, timezoneMode);
  if (Number.isNaN(ms)) return '';
  if (timezoneMode !== 'LOCAL') {
    const mmtDate = new Date(ms + MMT_OFFSET_MS);
    const yyyy = mmtDate.getUTCFullYear();
    const mm = String(mmtDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(mmtDate.getUTCDate()).padStart(2, '0');
    const hh = String(mmtDate.getUTCHours()).padStart(2, '0');
    const min = String(mmtDate.getUTCMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
  }
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

function getDatetimeLocalWithOffset(
  offsetMinutes: number = 0,
  timezoneMode: 'MMT' | 'LOCAL' = 'MMT',
  baseMs: number = Date.now()
): string {
  const targetMs = baseMs + offsetMinutes * 60 * 1000;
  if (timezoneMode !== 'LOCAL') {
    const mmtDate = new Date(targetMs + MMT_OFFSET_MS);
    const yyyy = mmtDate.getUTCFullYear();
    const mm = String(mmtDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(mmtDate.getUTCDate()).padStart(2, '0');
    const hh = String(mmtDate.getUTCHours()).padStart(2, '0');
    const min = String(mmtDate.getUTCMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
  }
  const d = new Date(targetMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

function formatCountdownClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function playExamWarningTone(kind: 'five_min' | 'time_up'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = kind === 'five_min' ? [587.33, 880, 587.33] : [440, 349.23, 293.66];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.18);
      gain.gain.setValueAtTime(0.12, now + idx * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.18 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.18);
      osc.stop(now + idx * 0.18 + 0.17);
    });
  } catch {
    // ignore audio restrictions
  }
}

function getExamAvailability(quiz: Quiz, nowMs: number = Date.now()): ExamAvailabilityInfo {
  const tzMode = quiz.timezoneMode === 'LOCAL' ? 'LOCAL' : 'MMT';
  if (quiz.isOpen === false) {
    return {
      isAvailable: false,
      state: 'closed_manual',
      badgeLabel: '🔒 Exam ပိတ်ထားသည် (Closed)',
      detailText: 'ဆရာမှ စာမေးပွဲကို ယာယီပိတ်ထားပါသည်',
    };
  }

  const openMs = parseScheduleDateTimeMs(quiz.scheduledOpenAt, tzMode);
  const closeMs = parseScheduleDateTimeMs(quiz.scheduledCloseAt, tzMode);

  if (!Number.isNaN(openMs) && nowMs < openMs) {
    return {
      isAvailable: false,
      state: 'scheduled_future',
      badgeLabel: '🕒 အချိန်ဇယားဖြင့် ဖွင့်မည် (Scheduled)',
      detailText: `စတင်ဖြေဆိုနိုင်မည့်အချိန်: ${formatScheduleDateTime(quiz.scheduledOpenAt, tzMode)}`,
    };
  }

  if (!Number.isNaN(closeMs) && nowMs > closeMs) {
    return {
      isAvailable: false,
      state: 'closed_expired',
      badgeLabel: '⏹️ ဖြေဆိုချိန် ကုန်ဆုံးပြီ (Ended)',
      detailText: `ပိတ်သိမ်းချိန်: ${formatScheduleDateTime(quiz.scheduledCloseAt, tzMode)}`,
    };
  }

  if (!Number.isNaN(closeMs)) {
    return {
      isAvailable: true,
      state: 'open',
      badgeLabel: '🟢 Exam ဖွင့်ထားသည် (Open)',
      detailText: `ပိတ်မည့်အချိန်: ${formatScheduleDateTime(quiz.scheduledCloseAt, tzMode)}`,
    };
  }

  return {
    isAvailable: true,
    state: 'open',
    badgeLabel: '🟢 Exam ဖွင့်ထားသည် (Open)',
  };
}

function formatDurationSeconds(sec?: number): string {
  if (!sec || sec <= 0) return '—';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (mins === 0) return `${rem}s`;
  return `${mins}m ${rem}s`;
}

function parseSmartBulkQuestions(
  rawText: string,
  defaultToShortQuestions: boolean = false
): QuizQuestion[] {
  if (!rawText || !rawText.trim()) return [];
  const normalized = rawText.replace(/\r\n/g, '\n').trim();

  // Split by blank lines first; if user pasted without blank lines, split before numbered question headers
  let blocks = normalized
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);

  if (blocks.length === 1) {
    const splitByQHeader = normalized
      .split(/\n(?=(?:Question\s*\d+|Q\d+|မေးခွန်း\s*[၀-၉\d]+|\(?\d+[.)။]|\(?[၀-၉]+[.)။])\s+)/i)
      .map((b) => b.trim())
      .filter(Boolean);
    if (splitByQHeader.length > 1) {
      blocks = splitByQHeader;
    } else if (defaultToShortQuestions) {
      // In Short-Questions-Only mode, allow 1 question per line if there are no answer/explanation prefixes
      const nonEmptyLines = normalized
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const hasMetaLines = nonEmptyLines.some((l) =>
        /^(?:အဖြေမှန်|အဖြေ|answer|ans|correct|စံပြအဖြေ|sample|model|reference|ရှင်းလင်းချက်|မှတ်ချက်|explanation|note)/i.test(
          l
        )
      );
      if (!hasMetaLines && nonEmptyLines.length > 1) {
        blocks = nonEmptyLines;
      }
    }
  }

  const parsed: QuizQuestion[] = [];
  const now = Date.now();

  blocks.forEach((block, idx) => {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    let questionText = '';
    const options: string[] = [];
    let correctIndex = 0;
    let explanation = '';
    let rawAnswerLine = '';
    let sampleAnswerLine = '';
    let explicitShortTag = false;
    let explicitMatchMode: ShortAnswerMatchMode | undefined;

    lines.forEach((line) => {
      // 0. Check Sample / Model Answer line (for Short Question)
      const sampleMatch = line.match(
        /^(?:စံပြအဖြေ|စံပြအဖြေမှန်|sample\s*answer|model\s*answer|reference\s*answer)\s*[:：=\-။]\s*(.+)$/i
      );
      if (sampleMatch) {
        sampleAnswerLine = sampleMatch[1].trim();
        return;
      }

      // 1. Check explicit Answer line (supports both MCQ choice token and Short Question free text)
      const ansLineMatch = line.match(
        /^(?:အဖြေမှန်|အဖြေ|answer|ans|correct(?:\s*answer)?)\s*[:：=\-။]\s*(.+)$/i
      );
      if (ansLineMatch) {
        const val = ansLineMatch[1].trim();
        rawAnswerLine = val;
        const choiceOnlyMatch = val.match(/^\(?([A-Ha-hက-ဇ၁-၈1-8])\)?$/);
        if (choiceOnlyMatch) {
          const resolved = resolveChoiceTokenIndex(choiceOnlyMatch[1]);
          if (resolved >= 0) {
            correctIndex = resolved;
          }
        }
        return;
      }

      // 2. Check Explanation / Note line (Myanmar or English)
      const expMatch = line.match(
        /^(?:ရှင်းလင်းချက်|မှတ်ချက်|အကြောင်းပြချက်|explanation|note|reason)\s*[:：=\-။]\s*(.+)$/i
      );
      if (expMatch) {
        explanation = expMatch[1].trim();
        return;
      }

      // 3. Check Option line: supports *A), (A), A., က), (က), က။, က-, ၁), etc.
      // Skip option parsing when user explicitly toggled Short-Questions-Only mode
      if (!defaultToShortQuestions) {
        const optMatch = line.match(
          /^([*✓✔])?\s*(?:\(([A-Ha-hက-ဇ၁-၈1-8])\)|([A-Ha-hက-ဇ])(?=[.)။:\-\s])|([1-8၁-၈])(?=[.)။:\-]))[.)။:\-\s]*(.+)$/
        );
        if (optMatch && (questionText.length > 0 || options.length > 0)) {
          let optText = (optMatch[5] || '').trim();
          const starred =
            Boolean(optMatch[1]) ||
            optText.startsWith('*') ||
            optText.endsWith('*') ||
            optText.endsWith('✓') ||
            optText.endsWith('✔') ||
            /\((?:အဖြေမှန်|အဖြေ|correct|ans|✓|✔)\)|\[(?:အဖြေမှန်|အဖြေ|correct|ans|✓|✔)\]/i.test(
              optText
            );

          optText = optText
            .replace(/^[*✓✔]+\s*/, '')
            .replace(/\s*[*✓✔]+$/, '')
            .replace(
              /\((?:အဖြေမှန်|အဖြေ|correct|ans|✓|✔)\)|\[(?:အဖြေမှန်|အဖြေ|correct|ans|✓|✔)\]/gi,
              ''
            )
            .trim();

          if (starred) {
            correctIndex = options.length;
          }
          if (optText) {
            options.push(optText);
          }
          return;
        }
      }

      // 4. Otherwise treat as Question text (supports multi-line Myanmar & English questions)
      if (!questionText) {
        let cleaned = line
          .replace(
            /^(?:Question\s*\d+|Q\d+|မေးခွန်း\s*\(?[၀-၉\d]+\)?|\(\d+\)|\([၀-၉]+\)|\d+|[၀-၉]+)[.)။:\-\s]+/i,
            ''
          )
          .trim();
        if (/\[(?:short(?:\s*question|\s*answer)?|အတိုဖြေ|short_answer)\]|\((?:short(?:\s*question|\s*answer)?|အတိုဖြေ)\)/i.test(cleaned)) {
          explicitShortTag = true;
          cleaned = cleaned
            .replace(/\[(?:short(?:\s*question|\s*answer)?|အတိုဖြေ|short_answer)\]|\((?:short(?:\s*question|\s*answer)?|အတိုဖြေ)\)/gi, '')
            .trim();
        }
        if (/\[(?:manual|ဆရာစစ်)\]/i.test(cleaned)) {
          explicitShortTag = true;
          explicitMatchMode = 'manual_only';
          cleaned = cleaned.replace(/\[(?:manual|ဆရာစစ်)\]/gi, '').trim();
        } else if (/\[(?:keyword|keywords|စကားလုံး)\]/i.test(cleaned)) {
          explicitShortTag = true;
          explicitMatchMode = 'keywords';
          cleaned = cleaned.replace(/\[(?:keyword|keywords|စကားလုံး)\]/gi, '').trim();
        }
        questionText = cleaned || line.trim();
      } else if (options.length === 0) {
        questionText += ` ${line}`;
      }
    });

    // Preserve exact number of choices provided (2 choices stays 2 choices, up to 8 choices max)
    if (!defaultToShortQuestions && questionText && options.length >= 2) {
      const keptOptions = options.slice(0, 8);
      parsed.push({
        id: `q-${now}-${idx + 1}`,
        questionType: 'mcq',
        question: questionText,
        options: keptOptions,
        correctIndex: Math.min(Math.max(0, correctIndex), keptOptions.length - 1),
        explanation,
      });
    } else if (
      questionText &&
      options.length === 0 &&
      (defaultToShortQuestions ||
        explicitShortTag ||
        rawAnswerLine.length > 0 ||
        sampleAnswerLine.length > 0 ||
        questionText.length >= 4)
    ) {
      const acceptedAnswers = rawAnswerLine ? splitAcceptedAnswerInput(rawAnswerLine) : [];
      const matchMode: ShortAnswerMatchMode =
        explicitMatchMode || (acceptedAnswers.length > 0 ? 'exact_flexible' : 'manual_only');
      parsed.push({
        id: `q-${now}-${idx + 1}`,
        questionType: 'short_answer',
        question: questionText,
        options: [],
        correctIndex: 0,
        acceptedAnswers,
        shortAnswerMatchMode: matchMode,
        sampleAnswer: sampleAnswerLine || acceptedAnswers[0] || '',
        explanation,
      });
    }
  });

  return parsed;
}

const SAMPLE_BULK_TEXT = `1. Choose the correct synonym for the word "Abundant":
A) Scarce
*B) Plentiful
C) Tiny
D) Weak
ရှင်းလင်းချက်: Abundant သည် ပေါများကြွယ်ဝသော (Plentiful) ဟု အဓိပ္ပာယ်ရပါသည်။

၂။ "The Earth revolves around the Sun." သည် မှန်ကန်ပါသလား။ (Choose 2 ခုတည်းပါသော နမူနာ)
*က) မှန်ပါသည် (True)
ခ) မှားပါသည် (False)
ရှင်းလင်းချက်: ကမ္ဘာသည် နေကို လှည့်ပတ်နေသောကြောင့် True (မှန်ပါသည်) ဖြစ်ပါသည်။

၃။ မြန်မာနိုင်ငံ၏ မြို့တော်အမည်ကို ရေးသားပါ။
အဖြေမှန်: နေပြည်တော်, Naypyidaw, Nay Pyi Taw
ရှင်းလင်းချက်: မြန်မာနိုင်ငံ၏ မြို့တော်မှာ နေပြည်တော် (Naypyidaw) ဖြစ်ပါသည်။`;

const SAMPLE_SHORT_BULK_TEXT = `၁။ မြန်မာနိုင်ငံ၏ မြို့တော်အမည်ကို ရေးသားပါ။
အဖြေမှန်: နေပြည်တော်, Naypyidaw, Nay Pyi Taw

၂။ [Keyword] Photosynthesis ဖြစ်စဉ်အတွက် လိုအပ်သော အဓိကအရာ (၂) ခုကို ရေးပါ။
အဖြေမှန်: နေရောင်ခြည် + ရေ | sunlight + water

၃။ သင်ယူခဲ့သော သင်ခန်းစာမှ အရေးကြီးဆုံး အချက် (၁) ချက်ကို ကိုယ်ပိုင်စကားဖြင့် အတိုချုံးရှင်းပြပါ။
စံပြအဖြေ: ကျောင်းသား၏ ကိုယ်ပိုင်နားလည်မှုအပေါ်မူတည်၍ ဆရာမှ စစ်ဆေးအမှတ်ပေးမည်`;

export const QuizzesView: React.FC<QuizzesViewProps> = ({ course, currentUser, onRefresh }) => {
  const isInstructor = currentUser.role === 'admin' || currentUser.role === 'co_admin';
  const [refreshTick, setRefreshTick] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  // Active modals / views
  const [activeTakeQuiz, setActiveTakeQuiz] = useState<Quiz | null>(null);
  const [activeFlashcardQuiz, setActiveFlashcardQuiz] = useState<Quiz | null>(null);
  const [reviewModalData, setReviewModalData] = useState<{
    quiz: Quiz;
    submission?: QuizSubmission;
    isAnswerKeyOnly?: boolean;
    submissionList?: QuizSubmission[];
    currentIndex?: number;
  } | null>(null);
  const [scoreboardQuiz, setScoreboardQuiz] = useState<Quiz | null>(null);
  const [editorQuiz, setEditorQuiz] = useState<Quiz | 'new' | null>(null);
  const [deleteConfirmQuiz, setDeleteConfirmQuiz] = useState<Quiz | null>(null);

  // Student Data Collection Form modals & filter state
  const [roomFilter, setRoomFilter] = useState<'all' | 'exam' | 'data_form'>('all');
  const [editorDataForm, setEditorDataForm] = useState<Quiz | 'new' | null>(null);
  const [activeFillDataForm, setActiveFillDataForm] = useState<Quiz | null>(null);
  const [responsesDataForm, setResponsesDataForm] = useState<Quiz | null>(null);
  const [downloadingFormPdfId, setDownloadingFormPdfId] = useState<string | null>(null);

  // Automatically pause seasonal particles during focused exam taking, answer sheet review, or form entry
  useSeasonalFocusPause(
    'quizzes-focus-view',
    Boolean(activeTakeQuiz || reviewModalData || activeFillDataForm)
  );

  // Live 1-second clock tick so Myanmar Standard Time (MMT), scheduled Exam Open/Close times,
  // and per-student active exam countdowns update in real time
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1_000);
    return () => clearInterval(timer);
  }, []);

  // Sync quizzes and submissions from cloud when opening tab + 0ms Realtime patch listener + 6s forced live sync
  useEffect(() => {
    let mounted = true;
    const pullLatestQuizzes = (force: boolean = true) => {
      if (navigator.onLine === false) return;
      ClassroomDB.syncQuizzesFromCloud(force).then((changed) => {
        if (mounted && changed) {
          setRefreshTick((t) => t + 1);
          onRefresh();
        }
      });
    };

    pullLatestQuizzes(true);

    const handleRealtimeSync = () => {
      if (mounted) {
        setRefreshTick((t) => t + 1);
        onRefresh();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && mounted) {
        setRefreshTick((t) => t + 1);
        pullLatestQuizzes(true);
      }
    };

    const handleSubmissionSyncState = () => {
      if (!mounted) return;
      setRefreshTick((t) => t + 1);
    };

    window.addEventListener('classroom-realtime-sync', handleRealtimeSync);
    window.addEventListener('quiz-realtime-updated', handleRealtimeSync);
    window.addEventListener('quiz-submission-sync-state', handleSubmissionSyncState);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Gentle staggered auto-refresh every 45–60 seconds (with random 1–5s jitter) ONLY while inside the Exam tab
    let staggeredTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleNextQuizRefresh = () => {
      const baseMs = 45_000 + Math.floor(Math.random() * 15_001); // 45-60s
      const jitterMs = 1_000 + Math.floor(Math.random() * 4_001); // 1-5s random jitter
      staggeredTimer = setTimeout(() => {
        if (!mounted) return;
        if (document.visibilityState === 'visible' && navigator.onLine !== false) {
          pullLatestQuizzes(true);
        }
        scheduleNextQuizRefresh();
      }, baseMs + jitterMs);
    };
    scheduleNextQuizRefresh();

    return () => {
      mounted = false;
      if (staggeredTimer) clearTimeout(staggeredTimer);
      window.removeEventListener('classroom-realtime-sync', handleRealtimeSync);
      window.removeEventListener('quiz-realtime-updated', handleRealtimeSync);
      window.removeEventListener('quiz-submission-sync-state', handleSubmissionSyncState);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [course.id]);

  const quizzes = useMemo(
    () => ClassroomDB.getQuizzes(course.id),
    [course.id, refreshTick]
  );

  // Automatically close and auto-submit any active student exam session whose individual duration expired while modal was closed
  useEffect(() => {
    if (isInstructor || activeTakeQuiz) return;
    let didExpireAny = false;
    quizzes.forEach((q) => {
      if (q.itemType === 'data_form' || q.mode === 'practice') return;
      const existingSubs = ClassroomDB.getQuizSubmissions(q.id, currentUser.id);
      if (existingSubs.length > 0) return;
      const session = ClassroomDB.getStudentExamSession(q, currentUser.id);
      if (session && !session.isLockedOut && nowMs >= session.expiresAtMs) {
        const elapsedSec = Math.max(1, Math.round((session.expiresAtMs - session.startedAtMs) / 1000));
        ClassroomDB.submitQuiz(q, session.draftAnswers || {}, currentUser, elapsedSec, {
          startedAtMs: session.startedAtMs,
          startedAtMmt: session.startedAtMmt,
          autoSubmittedOnTimeout: true,
        });
        ClassroomDB.lockStudentExamSession(q.id, currentUser.id);
        didExpireAny = true;
      }
    });
    if (didExpireAny) {
      setRefreshTick((t) => t + 1);
      onRefresh();
    }
  }, [nowMs, quizzes, isInstructor, activeTakeQuiz, currentUser]);

  const handleToggleExamOpen = (quiz: Quiz) => {
    const nextIsOpen = quiz.isOpen === false ? true : false;
    ClassroomDB.toggleQuizOpenStatus(quiz.id, nextIsOpen, currentUser);
    setRefreshTick((t) => t + 1);
    onRefresh();
  };

  const enrolledStudents = useMemo(() => {
    const allUsers = ClassroomDB.getAllUsers();
    return allUsers.filter(
      (u) => u.role === 'student' && course.enrolledStudentIds.includes(u.id)
    );
  }, [course.enrolledStudentIds, refreshTick]);

  const handleManualSync = async () => {
    setIsSyncingCloud(true);
    try {
      await ClassroomDB.syncQuizzesFromCloud(true);
      setRefreshTick((t) => t + 1);
      onRefresh();
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const examCount = useMemo(
    () => quizzes.filter((q) => q.itemType !== 'data_form').length,
    [quizzes]
  );
  const dataFormCount = useMemo(
    () => quizzes.filter((q) => q.itemType === 'data_form').length,
    [quizzes]
  );
  const filteredQuizzes = useMemo(() => {
    if (roomFilter === 'exam') return quizzes.filter((q) => q.itemType !== 'data_form');
    if (roomFilter === 'data_form') return quizzes.filter((q) => q.itemType === 'data_form');
    return quizzes;
  }, [quizzes, roomFilter]);

  const handleQuickDownloadFormPdf = async (
    form: Quiz,
    submissions: QuizSubmission[],
    mode: 'responses' | 'blank_form' = 'responses'
  ) => {
    setDownloadingFormPdfId(`${form.id}_${mode}`);
    try {
      await downloadDataFormPdf(form, course, submissions, mode === 'blank_form' ? 'blank_form' : 'auto');
    } finally {
      setDownloadingFormPdfId(null);
    }
  };

  // Student overall quiz stats
  const studentStats = useMemo(() => {
    if (isInstructor) return null;
    let completed = 0;
    let passed = 0;
    let totalScore = 0;
    let examItems = 0;
    let dataFormTotal = 0;
    let dataFormCompleted = 0;

    quizzes.forEach((q) => {
      const subs = ClassroomDB.getQuizSubmissions(q.id, currentUser.id);
      if (q.itemType === 'data_form') {
        dataFormTotal++;
        if (subs.length > 0) dataFormCompleted++;
        return;
      }
      examItems++;
      if (subs.length > 0) {
        completed++;
        totalScore += subs[0].score;
        if (subs[0].passed) passed++;
      }
    });

    return {
      total: examItems,
      completed,
      passed,
      avgScore: completed > 0 ? Math.round(totalScore / completed) : 0,
      dataFormTotal,
      dataFormCompleted,
    };
  }, [quizzes, currentUser.id, isInstructor, refreshTick]);

  // Instructor overall stats
  const instructorStats = useMemo(() => {
    if (!isInstructor) return null;
    let totalSubs = 0;
    let passedSubs = 0;
    let scoreSum = 0;
    let examItems = 0;
    let dataFormItems = 0;
    let dataFormSubs = 0;

    quizzes.forEach((q) => {
      const subs = ClassroomDB.getAllQuizSubmissionsForQuiz(q.id);
      if (q.itemType === 'data_form') {
        dataFormItems++;
        dataFormSubs += subs.length;
        return;
      }
      examItems++;
      totalSubs += subs.length;
      subs.forEach((s) => {
        scoreSum += s.score;
        if (s.passed) passedSubs++;
      });
    });

    return {
      totalQuizzes: examItems,
      dataFormItems,
      dataFormSubs,
      enrolledCount: enrolledStudents.length,
      totalSubmissions: totalSubs,
      avgScore: totalSubs > 0 ? Math.round(scoreSum / totalSubs) : 0,
      passRate: totalSubs > 0 ? Math.round((passedSubs / totalSubs) * 100) : 0,
    };
  }, [quizzes, enrolledStudents.length, isInstructor, refreshTick]);

  const activeSubmissionSyncNotices = useMemo(() => {
    return quizzes
      .map((q) => ({
        quiz: q,
        sync: ClassroomDB.getQuizSubmissionSyncState(q.id),
      }))
      .filter(({ sync }) => sync.status === 'saving' || sync.status === 'error');
  }, [quizzes, refreshTick]);

  return (
    <div className="space-y-6">
      {/* Phase 4 Exam Submission Network Sync Status Banner (Saving submission... / Retry) */}
      {activeSubmissionSyncNotices.map(({ quiz: qItem, sync }) => (
        <div
          key={`sync-banner-${qItem.id}`}
          className={`rounded-2xl px-4 py-3.5 border flex flex-wrap items-center justify-between gap-3 shadow-xs ${
            sync.status === 'saving'
              ? 'bg-amber-50/90 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100'
              : 'bg-rose-50/90 dark:bg-rose-950/70 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-100'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
            {sync.status === 'saving' ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  Saving submission... ({qItem.title} အဖြေလွှာကို Server သို့ ပေးပို့သိမ်းဆည်းနေပါသည်)
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>
                  {sync.error || 'အဖြေလွှာ ပေးပို့ရာတွင် အင်တာနက်လိုင်း နှေးကွေးနေပါသည်။ Retry နှိပ်၍ ပြန်ပို့ပေးပါ။'}
                </span>
              </>
            )}
          </div>
          {sync.status === 'error' && (
            <button
              type="button"
              onClick={() => {
                void ClassroomDB.retryQuizSubmissionSync(qItem.id, currentUser.id);
              }}
              className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry (ပြန်ပို့မည်)</span>
            </button>
          )}
        </div>
      ))}

      {/* Premium Exam Hub Header & Architectural KPI Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        {/* Top Row: Title, Live MMT Clock & Actions */}
        <div className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-slate-900 dark:bg-indigo-500/15 border border-slate-900/10 dark:border-indigo-400/20 flex items-center justify-center text-white dark:text-indigo-400 shrink-0 shadow-xs">
              <FileQuestion className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                  Exam Room
                </h3>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-100/80 dark:bg-slate-800/80 px-2.5 py-0.5 rounded-lg tabular-nums">
                  <Globe className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                  <span>MMT · {formatLiveMyanmarClock(nowMs)}</span>
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                စာမေးပွဲခန်း၊ လေ့ကျင့်ခန်းများနှင့် အချက်အလက် တောင်းခံလွှာများကို တစ်နေရာတည်းတွင် စီမံဖြေဆိုနိုင်ပါသည်
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleManualSync}
              disabled={isSyncingCloud}
              className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200/90 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              title="Cloud မှ အမှတ်စာရင်းနှင့် မေးခွန်းသစ်များ ရယူရန်"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-spin text-indigo-600 dark:text-indigo-400' : ''}`}
              />
              <span>Sync</span>
            </button>

            {isInstructor && (
              <>
                <button
                  type="button"
                  onClick={() => setEditorDataForm('new')}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800/80 hover:bg-teal-50/70 dark:hover:bg-teal-950/40 border border-slate-200/90 dark:border-slate-700 hover:border-teal-300 dark:hover:border-teal-700 text-slate-700 dark:text-slate-200 hover:text-teal-700 dark:hover:text-teal-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                  title="ကျောင်းသားများထံမှ လိုအပ်သော အချက်အလက်များ တောင်းခံရန် Form ဖန်တီးပြီး PDF / Excel ဒေါင်းလုဒ်ရယူရန်"
                >
                  <ClipboardList className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>Data Form အသစ်</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditorQuiz('new')}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Exam အသစ်ဖန်တီးမည်</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Integrated Hairline KPI Strip */}
        {isInstructor && instructorStats ? (
          <div className="border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/50 grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/60 dark:divide-slate-800">
            <div className="px-5 py-3.5 space-y-0.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                စာမေးပွဲ နှင့် ဖောင်များ
              </div>
              <div className="flex items-baseline gap-2 tabular-nums">
                <span className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                  {instructorStats.totalQuizzes}
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Exam · {instructorStats.dataFormItems} Form
                </span>
              </div>
            </div>

            <div className="px-5 py-3.5 space-y-0.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                အတန်းရှိ ကျောင်းသားဦးရေ
              </div>
              <div className="flex items-baseline gap-1.5 tabular-nums">
                <span className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                  {instructorStats.enrolledCount}
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">ဦး</span>
              </div>
            </div>

            <div className="px-5 py-3.5 space-y-0.5 border-t lg:border-t-0 border-slate-200/60 dark:border-slate-800">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                ဖြေဆိုပြီး အကြိမ်ရေ
              </div>
              <div className="flex items-baseline gap-1.5 tabular-nums">
                <span className="text-lg sm:text-xl font-bold text-indigo-600 dark:text-indigo-400">
                  {instructorStats.totalSubmissions}
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">ကြိမ်</span>
              </div>
            </div>

            <div className="px-5 py-3.5 space-y-0.5 border-t lg:border-t-0 border-slate-200/60 dark:border-slate-800">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                ပျမ်းမျှရမှတ် / အောင်ချက်
              </div>
              <div className="flex items-baseline gap-2 tabular-nums">
                <span className="text-lg sm:text-xl font-bold text-emerald-600 dark:text-emerald-400">
                  {instructorStats.avgScore}%
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  ({instructorStats.passRate}% Pass)
                </span>
              </div>
            </div>
          </div>
        ) : (
          studentStats && (
            <div className="border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/50 grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/60 dark:divide-slate-800">
              <div className="px-5 py-3.5 space-y-0.5">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  စာမေးပွဲ စုစုပေါင်း
                </div>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                    {studentStats.total}
                  </span>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">ခု</span>
                </div>
              </div>

              <div className="px-5 py-3.5 space-y-0.5">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  ဖြေဆိုပြီးသည့် အရေအတွက်
                </div>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-lg sm:text-xl font-bold text-indigo-600 dark:text-indigo-400">
                    {studentStats.completed}
                  </span>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    / {studentStats.total}
                  </span>
                </div>
              </div>

              <div className="px-5 py-3.5 space-y-0.5 border-t lg:border-t-0 border-slate-200/60 dark:border-slate-800">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  မိမိ ပျမ်းမျှရမှတ်
                </div>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-lg sm:text-xl font-bold text-emerald-600 dark:text-emerald-400">
                    {studentStats.avgScore}%
                  </span>
                </div>
              </div>

              <div className="px-5 py-3.5 space-y-0.5 border-t lg:border-t-0 border-slate-200/60 dark:border-slate-800">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  အောင်မြင်ပြီး / ဖောင်ဖြည့်ပြီး
                </div>
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                    {studentStats.passed}
                  </span>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Exam · {studentStats.dataFormCompleted}/{studentStats.dataFormTotal} Form
                  </span>
                </div>
              </div>
            </div>
          )
        )}
      </div>

      {/* Sleek Segmented Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
        <div className="no-scrollbar inline-flex items-center p-1 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 self-start overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setRoomFilter('all')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all whitespace-nowrap flex items-center gap-1.5 ${
              roomFilter === 'all'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span>အားလုံး</span>
            <span className="text-[11px] opacity-65 tabular-nums">{quizzes.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setRoomFilter('exam')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all whitespace-nowrap flex items-center gap-1.5 ${
              roomFilter === 'exam'
                ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <FileQuestion className="w-3.5 h-3.5 shrink-0" />
            <span>စာမေးပွဲများ</span>
            <span className="text-[11px] opacity-65 tabular-nums">{examCount}</span>
          </button>

          <button
            type="button"
            onClick={() => setRoomFilter('data_form')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all whitespace-nowrap flex items-center gap-1.5 ${
              roomFilter === 'data_form'
                ? 'bg-white dark:bg-slate-900 text-teal-600 dark:text-teal-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 shrink-0" />
            <span>Data Forms</span>
            <span className="text-[11px] opacity-65 tabular-nums">{dataFormCount}</span>
          </button>
        </div>

        <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
          စုစုပေါင်း {filteredQuizzes.length} ခု ပြသထားသည်
        </span>
      </div>

      {/* Exam & Data Form List */}
      {filteredQuizzes.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-10 sm:p-14 text-center space-y-3 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
            {roomFilter === 'data_form' ? (
              <ClipboardList className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            ) : (
              <FileQuestion className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            )}
          </div>
          <h4 className="text-base font-bold text-slate-900 dark:text-white">
            {roomFilter === 'data_form'
              ? 'အချက်အလက် တောင်းခံလွှာ (Data Form) မရှိသေးပါ'
              : 'Exam Room တွင် စာမေးပွဲ မရှိသေးပါ'}
          </h4>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            {isInstructor
              ? 'ကျောင်းသားများ တစ်ပြိုင်တည်း ဖြေဆိုရန် Auto-Graded Exam သို့မဟုတ် PDF / Excel ထုတ်ယူနိုင်သည့် Data Form အသစ်တစ်ခု စတင်ဖန်တီးနိုင်ပါသည်။'
              : 'ဆရာမှ စာမေးပွဲ သို့မဟုတ် အချက်အလက်ဖြည့်သွင်းရန် Form အသစ်တင်ပေးသည့်အခါ ဤနေရာတွင် ချက်ချင်း ပေါ်လာပါမည်။'}
          </p>
          {isInstructor && (
            <div className="pt-3 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setEditorDataForm('new')}
                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ClipboardList className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>Data Form ဖန်တီးမည်</span>
              </button>
              <button
                type="button"
                onClick={() => setEditorQuiz('new')}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Exam အသစ်ဖန်တီးမည်</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 ${
            filteredQuizzes.length > 1 ? 'xl:grid-cols-2' : ''
          } gap-5 items-stretch`}
        >
          {filteredQuizzes.map((quiz) => {
            const isDataForm = quiz.itemType === 'data_form';
            const formFields =
              quiz.formFields && quiz.formFields.length > 0
                ? quiz.formFields
                : DEFAULT_DATA_FORM_FIELDS;

            if (isDataForm) {
              const mySubmissions = ClassroomDB.getQuizSubmissions(quiz.id, currentUser.id);
              const myLatestSub = mySubmissions[0];
              const allFormSubs = isInstructor
                ? ClassroomDB.getAllQuizSubmissionsForQuiz(quiz.id)
                : mySubmissions;
              const tzMode = quiz.timezoneMode === 'LOCAL' ? 'LOCAL' : 'MMT';
              const availability = getExamAvailability(quiz, nowMs);
              const canStudentFill =
                isInstructor ||
                (availability.isAvailable &&
                  (!myLatestSub || quiz.allowStudentEditSubmission !== false));

              const isFormOpenNow = availability.state === 'open';
              const isFormScheduled = availability.state === 'scheduled_future';
              const formCompletionPct =
                enrolledStudents.length > 0
                  ? Math.min(100, Math.round((allFormSubs.length / enrolledStudents.length) * 100))
                  : 0;

              const formMetaParts: string[] = [
                tzMode === 'MMT' ? 'MMT (UTC+06:30)' : 'Local Time',
                `အချက်အလက် ${formFields.length} ချက်`,
              ];
              if (quiz.scheduledOpenAt) {
                formMetaParts.push(`ဖွင့်ချိန် ${formatScheduleDateTime(quiz.scheduledOpenAt, tzMode)}`);
              }
              if (quiz.scheduledCloseAt) {
                formMetaParts.push(`ပိတ်ချိန် ${formatScheduleDateTime(quiz.scheduledCloseAt, tzMode)}`);
              }

              return (
                <div
                  key={quiz.id}
                  className={`bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 border-l-4 ${
                    isFormOpenNow
                      ? 'border-l-teal-500'
                      : isFormScheduled
                        ? 'border-l-amber-400'
                        : 'border-l-slate-300 dark:border-l-slate-600'
                  } shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:shadow-[0_10px_28px_-10px_rgba(15,23,42,0.12)] hover:border-slate-300/90 dark:hover:border-slate-700 transition-all duration-200 p-5 sm:p-6 flex flex-col justify-between gap-5 h-full`}
                >
                  <div className="space-y-4">
                    {/* Top Row: Minimal Status Badge + Subtle Type Label */}
                    <div className="flex items-center justify-between gap-3">
                      {isFormOpenNow ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800/70 whitespace-nowrap">
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-teal-500" />
                          </span>
                          <span>Open</span>
                        </span>
                      ) : isFormScheduled ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/70 whitespace-nowrap">
                          <Clock className="w-3 h-3" />
                          <span>Scheduled</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50/80 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 border border-rose-200/60 dark:border-rose-800/50 whitespace-nowrap">
                          <Lock className="w-3 h-3" />
                          <span>Closed</span>
                        </span>
                      )}

                      <span className="text-xs font-medium text-teal-600/80 dark:text-teal-400/80 tracking-wide whitespace-nowrap shrink-0">
                        Data Form
                      </span>
                    </div>

                    {/* Title & Description */}
                    <div className="space-y-1.5">
                      <h4 className="text-lg font-bold text-slate-900 dark:text-white leading-snug tracking-tight">
                        {quiz.title}
                      </h4>
                      {quiz.description && (
                        <p className="line-clamp-2 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                          {quiz.description}
                        </p>
                      )}
                    </div>

                    {/* Structured Requested Fields Summary */}
                    <div className="space-y-2">
                      <div className="bg-slate-50/90 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700/60 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1.5">
                            <ClipboardList className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                            <span>တောင်းခံထားသည့် အချက်အလက်များ</span>
                          </span>
                          <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                            {formFields.length} ချက်
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {formFields.slice(0, 6).map((field, idx) => (
                            <span
                              key={field.id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300"
                            >
                              <span className="text-slate-400 tabular-nums">{idx + 1}.</span>
                              <span>{field.label}</span>
                              {field.required && <span className="text-rose-500">*</span>}
                            </span>
                          ))}
                          {formFields.length > 6 && (
                            <span className="text-[11px] font-medium text-slate-400 px-1">
                              +{formFields.length - 6} more
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Subtle Secondary Metadata Line */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 dark:text-slate-500 px-0.5">
                        {formMetaParts.map((part, idx) => (
                          <React.Fragment key={idx}>
                            {idx > 0 && <span aria-hidden="true">·</span>}
                            <span>{part}</span>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>

                    {/* Unified Clickable Progress Card (Admin) OR Submitted Status (Student) */}
                    {isInstructor ? (
                      <button
                        type="button"
                        onClick={() => setResponsesDataForm(quiz)}
                        className="w-full text-left p-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/40 hover:bg-teal-50/50 dark:hover:bg-teal-950/30 border border-slate-200/70 dark:border-slate-700/70 hover:border-teal-300/80 dark:hover:border-teal-700/80 transition-all cursor-pointer group space-y-2"
                        title="ကျောင်းသားများ ဖြည့်သွင်းထားသော အချက်အလက်စာရင်းနှင့် PDF / Excel ဒေါင်းလုဒ်ရယူရန်"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                            ဖောင်ဖြည့်ပြီးသူ{' '}
                            <span className="font-bold text-slate-900 dark:text-white">
                              {allFormSubs.length} / {enrolledStudents.length} ဦး
                            </span>{' '}
                            <span className="text-slate-500 dark:text-slate-400">
                              ({formCompletionPct}%)
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-600 dark:text-teal-400 group-hover:translate-x-0.5 transition-transform whitespace-nowrap">
                            <span>စာရင်းကြည့်ရန်</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-700/80 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-all duration-500"
                            style={{ width: `${formCompletionPct}%` }}
                          />
                        </div>
                      </button>
                    ) : myLatestSub ? (
                      <div className="px-3.5 py-3 rounded-xl border bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60 flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-emerald-950 dark:text-emerald-200">
                            အချက်အလက် ပေးပို့ပြီးပါပြီ
                          </div>
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 truncate">
                            {myLatestSub.submittedAt}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {/* Compact Premium Footer for Data Form */}
                  {isInstructor ? (
                    <div className="space-y-3 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setActiveFillDataForm(quiz)}
                          className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-semibold shadow-xs flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5 shrink-0" />
                          <span>Preview Form</span>
                        </button>

                        {/* Open/Close Toggle Switch */}
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`text-xs font-semibold ${
                              quiz.isOpen === false
                                ? 'text-slate-500 dark:text-slate-400'
                                : 'text-teal-700 dark:text-teal-400'
                            }`}
                          >
                            {quiz.isOpen === false ? 'Closed' : 'Open'}
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={quiz.isOpen !== false}
                            aria-label={quiz.isOpen === false ? 'Open Form' : 'Close Form'}
                            onClick={() => handleToggleExamOpen(quiz)}
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 ${
                              quiz.isOpen === false
                                ? 'bg-slate-200 dark:bg-slate-700'
                                : 'bg-teal-500'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                                quiz.isOpen === false ? 'translate-x-0' : 'translate-x-5'
                              }`}
                            />
                          </button>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={downloadingFormPdfId === `${quiz.id}_responses`}
                            onClick={() => handleQuickDownloadFormPdf(quiz, allFormSubs, 'responses')}
                            className="px-2.5 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100/80 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                            title="PDF ဖိုင်အဖြစ် ဒေါင်းလုဒ်ဆွဲရန်"
                          >
                            <FileText className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {downloadingFormPdfId === `${quiz.id}_responses`
                                ? 'PDF ထုတ်နေသည်...'
                                : `PDF (${allFormSubs.length})`}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => downloadDataFormExcelCsv(quiz, course, allFormSubs)}
                            className="px-2.5 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100/80 dark:hover:bg-slate-800 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                            title="Excel (.csv) ဖိုင်အဖြစ် ဒေါင်းလုဒ်ဆွဲရန်"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                            <span>Excel ({allFormSubs.length})</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditorDataForm(quiz)}
                            className="p-2 rounded-lg text-slate-400 dark:text-slate-500 hover:text-teal-600 dark:hover:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                            title="Form အချက်အလက်များ ပြင်ဆင်ရန် (Edit Data Form)"
                            aria-label="Edit Data Form"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeleteConfirmQuiz(quiz)}
                            className="p-2 rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer transition-colors"
                            title="Form ဖျက်သိမ်းရန် (Delete Form)"
                            aria-label="Delete Data Form"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-1 space-y-2.5">
                      {canStudentFill ? (
                        <button
                          type="button"
                          onClick={() => setActiveFillDataForm(quiz)}
                          className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-teal-600 to-teal-500 hover:from-teal-700 hover:to-teal-600 text-white text-sm font-semibold shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
                        >
                          <Edit3 className="w-4 h-4 shrink-0" />
                          <span>
                            {myLatestSub
                              ? 'ဖြည့်သွင်းထားသည်ကို ကြည့်မည် / ပြန်ပြင်မည်'
                              : 'ဖောင်ဖြည့်သွင်းမည်'}
                          </span>
                        </button>
                      ) : myLatestSub ? (
                        <button
                          type="button"
                          onClick={() => setActiveFillDataForm(quiz)}
                          className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
                        >
                          <Eye className="w-4 h-4 shrink-0" />
                          <span>ဖြည့်သွင်းထားသော အချက်အလက် ပြန်ကြည့်ရန်</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="w-full py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border border-slate-200/80 dark:border-slate-700 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 cursor-not-allowed"
                        >
                          <Lock className="w-4 h-4 shrink-0" />
                          <span className="truncate">
                            {availability.detailText || 'Form ဖြည့်သွင်းခွင့် ပိတ်ထားပါသည်'}
                          </span>
                        </button>
                      )}

                      <div className="flex items-center justify-center gap-3 pt-0.5">
                        <button
                          type="button"
                          disabled={downloadingFormPdfId === `${quiz.id}_responses`}
                          onClick={() => handleQuickDownloadFormPdf(quiz, allFormSubs, 'responses')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer transition-colors"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>
                            {downloadingFormPdfId === `${quiz.id}_responses`
                              ? 'PDF ထုတ်နေသည်...'
                              : 'PDF Download'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => downloadDataFormExcelCsv(quiz, course, allFormSubs)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          <span>Excel Download</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            }

            const cleanQuestions = (quiz.questions || []).filter(
              (q) => q && q.id !== '__quiz_meta__'
            );
            const mySubmissions = ClassroomDB.getQuizSubmissions(quiz.id, currentUser.id);
            const myLatestSub = mySubmissions[0];
            const allQuizSubs = isInstructor
              ? ClassroomDB.getAllQuizSubmissionsForQuiz(quiz.id)
              : [];
            const isPracticeMode = quiz.mode === 'practice';
            const tzMode = quiz.timezoneMode === 'LOCAL' ? 'LOCAL' : 'MMT';
            const availability = getExamAvailability(quiz, nowMs);

            // Check per-student individual exam timer session
            const activeStudentSession = ClassroomDB.getStudentExamSession(quiz, currentUser.id);
            const sessionRemainingSec =
              activeStudentSession && !activeStudentSession.isLockedOut
                ? Math.max(0, Math.ceil((activeStudentSession.expiresAtMs - nowMs) / 1000))
                : 0;
            const isStudentSessionInProgress = Boolean(
              activeStudentSession &&
                !activeStudentSession.isLockedOut &&
                sessionRemainingSec > 0 &&
                (!myLatestSub || isPracticeMode)
            );
            const isStudentSessionExpiredOrLocked = Boolean(
              !isPracticeMode &&
                ((activeStudentSession &&
                  (activeStudentSession.isLockedOut || nowMs >= activeStudentSession.expiresAtMs)) ||
                  Boolean(myLatestSub))
            );

            const canStudentTakeQuiz =
              isInstructor ||
              (availability.isAvailable &&
                (isPracticeMode || (!myLatestSub && !isStudentSessionExpiredOrLocked)));

            const shortQuestionCount = cleanQuestions.filter((q) =>
              isShortAnswerQuestion(q)
            ).length;
            const hasFullAnswerKey = cleanQuestions.some(
              (q) => isShortAnswerQuestion(q) || typeof getQuestionCorrectIndex(q) === 'number'
            );
            const myEvaluated =
              myLatestSub && hasFullAnswerKey && cleanQuestions.length > 0
                ? evaluateQuizSubmission({
                    questions: cleanQuestions,
                    answers: myLatestSub.answers,
                    textAnswers: myLatestSub.textAnswers,
                    manualGrades: myLatestSub.manualGrades,
                    passingScore: quiz.passingScore,
                  })
                : undefined;

            const correctCount = myLatestSub
              ? myEvaluated
                ? myEvaluated.correctCount
                : typeof myLatestSub.correctCount === 'number'
                ? myLatestSub.correctCount
                : 0
              : 0;
            const displayScore = myEvaluated ? myEvaluated.score : myLatestSub?.score ?? 0;
            const displayPassed = myEvaluated ? myEvaluated.passed : myLatestSub?.passed ?? false;
            const myPendingReviewCount = myEvaluated
              ? myEvaluated.pendingManualReviewCount
              : myLatestSub?.pendingManualReviewCount ?? 0;

            const instructorPendingReviewStudents =
              isInstructor && shortQuestionCount > 0
                ? allQuizSubs.filter((sub) => {
                    const ev = evaluateQuizSubmission({
                      questions: cleanQuestions,
                      answers: sub.answers,
                      textAnswers: sub.textAnswers,
                      manualGrades: sub.manualGrades,
                      passingScore: quiz.passingScore,
                    });
                    return ev.pendingManualReviewCount > 0;
                  }).length
                : 0;

            const isExamOpenNow = availability.state === 'open';
            const isExamScheduled = availability.state === 'scheduled_future';
            const submissionRatePct =
              enrolledStudents.length > 0
                ? Math.min(100, Math.round((allQuizSubs.length / enrolledStudents.length) * 100))
                : 0;

            const secondaryMetaParts: string[] = [];
            secondaryMetaParts.push(tzMode === 'MMT' ? 'MMT (UTC+06:30)' : 'Local Time');
            if (shortQuestionCount > 0) {
              secondaryMetaParts.push(`အတိုဖြေ ${shortQuestionCount} ပုဒ်`);
            }
            if (quiz.shuffleQuestions && quiz.shuffleOptions) {
              secondaryMetaParts.push('Shuffle Questions & Choices');
            } else if (quiz.shuffleQuestions) {
              secondaryMetaParts.push('Shuffle Questions');
            } else if (quiz.shuffleOptions) {
              secondaryMetaParts.push('Shuffle Choices');
            }
            if (quiz.enableFlashcards !== false) {
              secondaryMetaParts.push('Flashcards');
            }
            if (quiz.scheduledOpenAt) {
              secondaryMetaParts.push(`ဖွင့်ချိန် ${formatScheduleDateTime(quiz.scheduledOpenAt, tzMode)}`);
            }
            if (quiz.scheduledCloseAt) {
              secondaryMetaParts.push(`ပိတ်ချိန် ${formatScheduleDateTime(quiz.scheduledCloseAt, tzMode)}`);
            }

            return (
              <div
                key={quiz.id}
                className={`bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 border-l-4 ${
                  isExamOpenNow
                    ? 'border-l-emerald-500'
                    : isExamScheduled
                      ? 'border-l-amber-400'
                      : 'border-l-slate-300 dark:border-l-slate-600'
                } shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:shadow-[0_10px_28px_-10px_rgba(15,23,42,0.12)] hover:border-slate-300/90 dark:hover:border-slate-700 transition-all duration-200 p-5 sm:p-6 flex flex-col justify-between gap-5 h-full`}
              >
                <div className="space-y-4">
                  {/* 1. Top Row: Minimal Status Badge (Left) & Subtle Mode Tag (Right) */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="inline-flex items-center gap-2 min-w-0">
                      {isExamOpenNow ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/70 whitespace-nowrap">
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                          </span>
                          <span>Open</span>
                        </span>
                      ) : isExamScheduled ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/70 whitespace-nowrap">
                          <Clock className="w-3 h-3" />
                          <span>Scheduled</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50/80 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 border border-rose-200/60 dark:border-rose-800/50 whitespace-nowrap">
                          <Lock className="w-3 h-3" />
                          <span>Closed</span>
                        </span>
                      )}
                    </div>

                    <span className="text-xs font-medium text-slate-400 dark:text-slate-500 tracking-wide whitespace-nowrap shrink-0">
                      {isPracticeMode ? 'Practice' : 'Exam Mode'}
                    </span>
                  </div>

                  {/* Title & 2-Line Clamped Description */}
                  <div className="space-y-1.5">
                    <h4 className="text-lg font-bold text-slate-900 dark:text-white leading-snug tracking-tight">
                      {quiz.title}
                    </h4>
                    {quiz.description && (
                      <p className="line-clamp-2 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                        {quiz.description}
                      </p>
                    )}
                  </div>

                  {/* 2. Structured 3-Column Metadata Strip */}
                  <div className="space-y-2">
                    <div className="bg-slate-50/90 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700/60 rounded-xl grid grid-cols-3 divide-x divide-slate-200/70 dark:divide-slate-700/70 py-3">
                      <div className="flex flex-col items-center justify-center gap-0.5 px-2 text-center">
                        <div className="flex items-center gap-1.5">
                          <FileQuestion className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                          <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 tabular-nums whitespace-nowrap">
                            {cleanQuestions.length} ပုဒ်
                          </span>
                        </div>
                        <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
                          မေးခွန်း
                        </span>
                      </div>

                      <div className="flex flex-col items-center justify-center gap-0.5 px-2 text-center">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                          <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 tabular-nums whitespace-nowrap">
                            {quiz.durationMinutes} မိနစ်
                          </span>
                        </div>
                        <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
                          ကြာချိန်
                        </span>
                      </div>

                      <div className="flex flex-col items-center justify-center gap-0.5 px-2 text-center">
                        <div className="flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
                          <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 tabular-nums whitespace-nowrap">
                            {quiz.passingScore}%
                          </span>
                        </div>
                        <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
                          အောင်မှတ်
                        </span>
                      </div>
                    </div>

                    {/* Single Subtle Secondary Metadata Line */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 dark:text-slate-500 px-0.5">
                      {secondaryMetaParts.map((part, idx) => (
                        <React.Fragment key={idx}>
                          {idx > 0 && <span aria-hidden="true">·</span>}
                          <span>{part}</span>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>

                  {/* Active Student Countdown Strip (Preserved when student is mid-exam) */}
                  {isStudentSessionInProgress && activeStudentSession && (
                    <div
                      className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                        sessionRemainingSec <= 300
                          ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                          : 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-200/80 dark:border-indigo-800/70 text-indigo-900 dark:text-indigo-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold">
                        <Clock className="w-4 h-4 shrink-0 animate-pulse" />
                        <span>
                          လက်ကျန်ချိန်:{' '}
                          <span className="font-mono font-bold tabular-nums">
                            {formatCountdownClock(sessionRemainingSec)}
                          </span>
                        </span>
                      </div>
                      <div className="text-[11px] font-mono opacity-80 tabular-nums">
                        စနှိပ်ချိန်: {activeStudentSession.startedAtMmt} · ပိတ်မည့်ချိန်:{' '}
                        {ClassroomDB.formatMyanmarDateTime(activeStudentSession.expiresAtMs, true)}
                      </div>
                      {sessionRemainingSec <= 300 && (
                        <div className="w-full text-[11px] font-semibold text-rose-600 dark:text-rose-300 flex items-center gap-1.5">
                          <BellRing className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            သတ်မှတ်ချိန်ပြည့်ရန် (၅) မိနစ်အောက်သာ ကျန်ပါတော့သည် — အချိန်ပြည့်သည်နှင့် အလိုအလျောက် ပိတ်ပါမည်။
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 3. Unified Progress Card (Admin/Co-Admin) OR Clean Score Summary (Student) */}
                  {isInstructor ? (
                    <button
                      type="button"
                      onClick={() => setScoreboardQuiz(quiz)}
                      className="w-full text-left p-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/40 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30 border border-slate-200/70 dark:border-slate-700/70 hover:border-indigo-300/80 dark:hover:border-indigo-700/80 transition-all cursor-pointer group space-y-2"
                      title="ကျောင်းသား ရမှတ်စာရင်းနှင့် အဖြေလွှာများ ကြည့်ရန်"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                          ဖြေဆိုပြီးသူ{' '}
                          <span className="font-bold text-slate-900 dark:text-white">
                            {allQuizSubs.length} / {enrolledStudents.length} ဦး
                          </span>{' '}
                          <span className="text-slate-500 dark:text-slate-400">
                            ({submissionRatePct}%)
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 group-hover:translate-x-0.5 transition-transform whitespace-nowrap">
                          <span>အမှတ်စာရင်းကြည့်ရန်</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-700/80 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all duration-500"
                          style={{ width: `${submissionRatePct}%` }}
                        />
                      </div>
                      {instructorPendingReviewStudents > 0 && (
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 pt-0.5">
                          <PenLine className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            အတိုဖြေစစ်ဆေးရန် ကျန်ရှိသူ ({instructorPendingReviewStudents}) ဦး
                          </span>
                        </div>
                      )}
                    </button>
                  ) : myLatestSub ? (
                    <div
                      className={`px-3.5 py-3 rounded-xl border flex items-center justify-between gap-3 ${
                        displayPassed
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60'
                          : myPendingReviewCount > 0
                          ? 'bg-amber-50/75 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60'
                          : 'bg-rose-50/60 dark:bg-rose-950/25 border-rose-200/80 dark:border-rose-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center font-mono font-bold text-xs text-white shrink-0 tabular-nums ${
                            displayPassed
                              ? 'bg-emerald-600'
                              : myPendingReviewCount > 0
                              ? 'bg-amber-500'
                              : 'bg-rose-600'
                          }`}
                        >
                          {myPendingReviewCount > 0 && !displayPassed ? (
                            <Clock className="w-4 h-4" />
                          ) : (
                            `${displayScore}%`
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white tabular-nums flex items-center gap-2 flex-wrap">
                            <span>
                              {myPendingReviewCount > 0 && !displayPassed
                                ? `စစ်ပြီး ${correctCount} / ${cleanQuestions.length} မှတ်`
                                : `ရမှတ် ${correctCount} / ${cleanQuestions.length} မှတ်`}
                            </span>
                            <span
                              className={`text-[11px] font-semibold ${
                                displayPassed
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : myPendingReviewCount > 0
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }`}
                            >
                              {displayPassed
                                ? '· Passed'
                                : myPendingReviewCount > 0
                                ? '· စစ်ဆေးနေဆဲ (Pending Review)'
                                : '· Not Passed'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {myPendingReviewCount > 0
                              ? `အတိုဖြေ (${myPendingReviewCount}) ပုဒ် ဆရာစစ်ဆေးရန် ကျန်ရှိနေပါသည်`
                              : myLatestSub.autoSubmittedOnTimeout
                              ? 'အချိန်ပြည့်၍ အလိုအလျောက်ပိတ်ပြီး'
                              : 'ဖြေဆိုပြီး'}{' '}
                            · {myLatestSub.submittedAt}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* 4. Compact, Premium Action Footer */}
                {isInstructor ? (
                  <div className="space-y-3 pt-1">
                    {/* Primary Row: Preview Exam + Clean Open/Close Toggle Switch */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setActiveTakeQuiz(quiz)}
                        className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold shadow-xs flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>Preview Exam</span>
                      </button>

                      {/* Clean Open/Close Toggle Switch */}
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`text-xs font-semibold ${
                            quiz.isOpen === false
                              ? 'text-slate-500 dark:text-slate-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {quiz.isOpen === false ? 'Closed' : 'Open'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={quiz.isOpen !== false}
                          aria-label={
                            quiz.isOpen === false ? 'Open Exam' : 'Close Exam'
                          }
                          onClick={() => handleToggleExamOpen(quiz)}
                          title="စာမေးပွဲကို ချက်ချင်း အဖွင့် / အပိတ် (On/Off) ပြုလုပ်ရန်"
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 ${
                            quiz.isOpen === false
                              ? 'bg-slate-200 dark:bg-slate-700'
                              : 'bg-emerald-500'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                              quiz.isOpen === false ? 'translate-x-0' : 'translate-x-5'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {/* Subtle Divider + Compact Utility Row */}
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setReviewModalData({
                              quiz,
                              isAnswerKeyOnly: true,
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100/80 dark:hover:bg-slate-800 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                          title="မေးခွန်းနှင့် အဖြေမှန်များ အားလုံးကြည့်ရန် (Teacher Answer Key)"
                        >
                          <KeyRound className="w-3.5 h-3.5 shrink-0" />
                          <span>Answer Key</span>
                        </button>

                        {quiz.enableFlashcards !== false && cleanQuestions.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setActiveFlashcardQuiz(quiz)}
                            className="px-2.5 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100/80 dark:hover:bg-slate-800 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                          >
                            <Layers className="w-3.5 h-3.5 shrink-0" />
                            <span>Flashcards</span>
                          </button>
                        )}

                        {myLatestSub && (
                          <button
                            type="button"
                            onClick={() =>
                              setReviewModalData({
                                quiz,
                                submission: myLatestSub,
                              })
                            }
                            className="px-2.5 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100/80 dark:hover:bg-slate-800 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            <span>Preview Result ({correctCount}/{cleanQuestions.length})</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEditorQuiz(quiz)}
                          className="p-2 rounded-lg text-slate-400 dark:text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                          title="မေးခွန်းနှင့် Schedule ပြင်ဆင်ရန် (Edit Exam)"
                          aria-label="Edit Exam"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeleteConfirmQuiz(quiz)}
                          className="p-2 rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer transition-colors"
                          title="စာမေးပွဲ ဖျက်သိမ်းရန် (Delete Exam)"
                          aria-label="Delete Exam"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* Student Compact Premium Action Footer */
                  <div className="pt-1 space-y-2.5">
                    {isStudentSessionInProgress ? (
                      <button
                        type="button"
                        onClick={() => setActiveTakeQuiz(quiz)}
                        className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-700 hover:to-indigo-600 text-white text-sm font-semibold shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
                      >
                        <Clock className="w-4 h-4 animate-pulse shrink-0" />
                        <span>
                          ဆက်လက်ဖြေဆိုမည် ({formatCountdownClock(sessionRemainingSec)})
                        </span>
                      </button>
                    ) : myLatestSub ? (
                      <button
                        type="button"
                        onClick={() =>
                          setReviewModalData({
                            quiz,
                            submission: myLatestSub,
                          })
                        }
                        className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
                      >
                        <Eye className="w-4 h-4 shrink-0" />
                        <span>ရလဒ်နှင့် အဖြေလွှာကြည့်မည်</span>
                      </button>
                    ) : canStudentTakeQuiz ? (
                      <button
                        type="button"
                        onClick={() => setActiveTakeQuiz(quiz)}
                        className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-700 hover:to-indigo-600 text-white text-sm font-semibold shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
                      >
                        <Play className="w-4 h-4 fill-current shrink-0" />
                        <span>စာမေးပွဲ ဖြေဆိုမည်</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="w-full py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border border-slate-200/80 dark:border-slate-700 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 cursor-not-allowed"
                      >
                        <Lock className="w-4 h-4 shrink-0" />
                        <span className="truncate">
                          {isStudentSessionExpiredOrLocked
                            ? 'ဖြေဆိုခွင့် ပိတ်သိမ်းထားပါသည်'
                            : availability.detailText || 'စာမေးပွဲ ဖြေဆိုရန် ပိတ်ထားပါသည်'}
                        </span>
                      </button>
                    )}

                    {/* Subtle Secondary Actions for Practice Retake / Flashcards */}
                    {((myLatestSub && canStudentTakeQuiz && isPracticeMode) ||
                      (quiz.enableFlashcards !== false &&
                        cleanQuestions.length > 0 &&
                        availability.isAvailable)) && (
                      <div className="flex flex-wrap items-center justify-center gap-3 pt-0.5">
                        {myLatestSub && canStudentTakeQuiz && isPracticeMode && (
                          <button
                            type="button"
                            onClick={() => setActiveTakeQuiz(quiz)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>ပြန်လည်လေ့ကျင့်ဖြေဆိုမည်</span>
                          </button>
                        )}
                        {quiz.enableFlashcards !== false &&
                          cleanQuestions.length > 0 &&
                          availability.isAvailable && (
                            <button
                              type="button"
                              onClick={() => setActiveFlashcardQuiz(quiz)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                            >
                              <Layers className="w-3.5 h-3.5" />
                              <span>Flashcards ဖြင့် လေ့ကျင့်မည်</span>
                            </button>
                          )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 1. Take Quiz / Exam Modal */}
      {activeTakeQuiz && (
        <TakeQuizModal
          quiz={activeTakeQuiz}
          currentUser={currentUser}
          onClose={() => setActiveTakeQuiz(null)}
          onSubmitted={(submission, updatedQuiz) => {
            const completedQuiz =
              updatedQuiz ||
              ClassroomDB.getQuizzes(course.id).find((q) => q.id === activeTakeQuiz.id) ||
              activeTakeQuiz;
            setActiveTakeQuiz(null);
            setRefreshTick((t) => t + 1);
            onRefresh();
            // Automatically open the Graded Results & Correct Answers screen immediately after submitting!
            setReviewModalData({
              quiz: completedQuiz,
              submission,
            });
          }}
        />
      )}

      {/* 2. Review Answers, Explanations & Score Modal (For both Student & Teacher - Portal z-[70]) */}
      {reviewModalData && (
        <QuizAnswerReviewModal
          quiz={reviewModalData.quiz}
          submission={reviewModalData.submission}
          isAnswerKeyOnly={reviewModalData.isAnswerKeyOnly}
          currentUser={currentUser}
          onClose={() => setReviewModalData(null)}
          hasPrevStudent={
            Boolean(
              reviewModalData.submissionList &&
                typeof reviewModalData.currentIndex === 'number' &&
                reviewModalData.currentIndex > 0
            )
          }
          hasNextStudent={
            Boolean(
              reviewModalData.submissionList &&
                typeof reviewModalData.currentIndex === 'number' &&
                reviewModalData.currentIndex < reviewModalData.submissionList.length - 1
            )
          }
          studentNavLabel={
            reviewModalData.submissionList &&
            reviewModalData.submissionList.length > 0 &&
            typeof reviewModalData.currentIndex === 'number'
              ? `${reviewModalData.currentIndex + 1} / ${reviewModalData.submissionList.length}`
              : undefined
          }
          onPrevStudent={
            reviewModalData.submissionList &&
            typeof reviewModalData.currentIndex === 'number'
              ? () => {
                  setReviewModalData((prev) => {
                    if (
                      !prev ||
                      !prev.submissionList ||
                      typeof prev.currentIndex !== 'number' ||
                      prev.currentIndex <= 0
                    ) {
                      return prev;
                    }
                    const nextIdx = prev.currentIndex - 1;
                    return {
                      ...prev,
                      currentIndex: nextIdx,
                      submission: prev.submissionList[nextIdx],
                    };
                  });
                }
              : undefined
          }
          onNextStudent={
            reviewModalData.submissionList &&
            typeof reviewModalData.currentIndex === 'number'
              ? () => {
                  setReviewModalData((prev) => {
                    if (
                      !prev ||
                      !prev.submissionList ||
                      typeof prev.currentIndex !== 'number' ||
                      prev.currentIndex >= prev.submissionList.length - 1
                    ) {
                      return prev;
                    }
                    const nextIdx = prev.currentIndex + 1;
                    return {
                      ...prev,
                      currentIndex: nextIdx,
                      submission: prev.submissionList[nextIdx],
                    };
                  });
                }
              : undefined
          }
          onRetake={
            reviewModalData.quiz.mode === 'practice' && !reviewModalData.isAnswerKeyOnly
              ? () => {
                  const q = reviewModalData.quiz;
                  setReviewModalData(null);
                  setActiveTakeQuiz(q);
                }
              : undefined
          }
          onSubmissionUpdated={(updatedSub) => {
            setReviewModalData((prev) => {
              if (!prev) return prev;
              const nextList = prev.submissionList
                ? prev.submissionList.map((s) =>
                    s.studentId === updatedSub.studentId ? updatedSub : s
                  )
                : prev.submissionList;
              return {
                ...prev,
                submission:
                  prev.submission?.studentId === updatedSub.studentId
                    ? updatedSub
                    : prev.submission,
                submissionList: nextList,
              };
            });
            setRefreshTick((t) => t + 1);
            onRefresh();
          }}
        />
      )}

      {/* 3. Teacher Live Scoreboard & Student Answer Inspector Modal */}
      {scoreboardQuiz && isInstructor && (
        <TeacherQuizScoreboardModal
          quiz={scoreboardQuiz}
          course={course}
          enrolledStudents={enrolledStudents}
          currentUser={currentUser}
          onClose={() => setScoreboardQuiz(null)}
          onInspectStudentSubmission={(sub, orderedList) => {
            const idx = orderedList.findIndex((s) => s.studentId === sub.studentId);
            setReviewModalData({
              quiz: scoreboardQuiz,
              submission: sub,
              submissionList: orderedList.length > 0 ? orderedList : [sub],
              currentIndex: idx >= 0 ? idx : 0,
            });
          }}
          onDataChanged={() => {
            setRefreshTick((t) => t + 1);
            onRefresh();
          }}
        />
      )}

      {/* 4. Interactive 3D Flashcards Modal */}
      {activeFlashcardQuiz && (
        <FlashcardsPracticeModal
          quiz={activeFlashcardQuiz}
          onClose={() => setActiveFlashcardQuiz(null)}
        />
      )}

      {/* 5. Teacher Create / Edit Quiz Modal */}
      {editorQuiz && isInstructor && (
        <QuizEditorModal
          course={course}
          currentUser={currentUser}
          initialQuiz={editorQuiz === 'new' ? undefined : editorQuiz}
          onClose={() => setEditorQuiz(null)}
          onSaved={() => {
            setEditorQuiz(null);
            setRefreshTick((t) => t + 1);
            onRefresh();
          }}
        />
      )}

      {/* 5b. Teacher Create / Edit Student Data Collection Form Modal */}
      {editorDataForm && isInstructor && (
        <DataFormEditorModal
          course={course}
          currentUser={currentUser}
          initialForm={editorDataForm === 'new' ? undefined : editorDataForm}
          onClose={() => setEditorDataForm(null)}
          onSaved={() => {
            setEditorDataForm(null);
            setRefreshTick((t) => t + 1);
            onRefresh();
          }}
        />
      )}

      {/* 5c. Student Fill Data Collection Form Modal */}
      {activeFillDataForm && (
        <StudentDataFormFillModal
          form={activeFillDataForm}
          course={course}
          currentUser={currentUser}
          existingSubmission={
            ClassroomDB.getQuizSubmissions(activeFillDataForm.id, currentUser.id)[0]
          }
          onClose={() => setActiveFillDataForm(null)}
          onSubmitted={() => {
            setRefreshTick((t) => t + 1);
            onRefresh();
          }}
        />
      )}

      {/* 5d. Teacher Data Form Responses & PDF / Excel Export Modal */}
      {responsesDataForm && isInstructor && (
        <DataFormResponsesModal
          form={responsesDataForm}
          course={course}
          enrolledStudents={enrolledStudents}
          currentUser={currentUser}
          onClose={() => setResponsesDataForm(null)}
          onRefresh={() => {
            setRefreshTick((t) => t + 1);
            onRefresh();
          }}
        />
      )}

      {/* 6. Delete Confirmation Modal */}
      {deleteConfirmQuiz && isInstructor && (
        <div
          onClick={() => setDeleteConfirmQuiz(null)}
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200/90 dark:border-slate-800 p-6 space-y-5"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-200/70 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-bold text-slate-900 dark:text-white">
                  ဖျက်သိမ်းရန် အတည်ပြုပါ
                </h4>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                  <strong className="text-slate-800 dark:text-slate-200">
                    "{deleteConfirmQuiz.title}"
                  </strong>{' '}
                  နှင့် ၎င်း၏ ကျောင်းသားအမှတ်စာရင်းအားလုံးကို အပြီးတိုင် ဖျက်သိမ်းလိုပါသလား?
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDeleteConfirmQuiz(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
              >
                မဖျက်တော့ပါ
              </button>
              <button
                type="button"
                onClick={() => {
                  ClassroomDB.deleteQuiz(deleteConfirmQuiz.id, currentUser);
                  setDeleteConfirmQuiz(null);
                  setRefreshTick((t) => t + 1);
                  onRefresh();
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer flex items-center gap-1.5 shadow-xs transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>ဖျက်သိမ်းမည်</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 1. TAKE QUIZ / EXAM MODAL (Per-Student Timer, 5-Min Warning & Auto-Lock)
 * ============================================================================ */
const TakeQuizModal: React.FC<{
  quiz: Quiz;
  currentUser: User;
  onClose: () => void;
  onSubmitted: (submission: QuizSubmission, updatedQuiz?: Quiz) => void;
}> = ({ quiz, currentUser, onClose, onSubmitted }) => {
  const rawQuestions = useMemo(
    () => (quiz.questions || []).filter((q) => q && q.id !== '__quiz_meta__'),
    [quiz.questions]
  );

  // Initialize or resume per-student individual exam session anchored to their click timestamp
  const [session] = useState(() => {
    const existingSubs = ClassroomDB.getQuizSubmissions(quiz.id, currentUser.id);
    const existingSession = ClassroomDB.getStudentExamSession(quiz, currentUser.id);
    const shouldStartFresh =
      (quiz.mode === 'practice' &&
        (existingSubs.length > 0 ||
          !existingSession ||
          existingSession.isLockedOut ||
          Date.now() >= existingSession.expiresAtMs)) ||
      ((currentUser.role === 'admin' || currentUser.role === 'co_admin') &&
        (!existingSession ||
          existingSession.isLockedOut ||
          Date.now() >= existingSession.expiresAtMs));
    return ClassroomDB.startOrResumeStudentExamSession(quiz, currentUser.id, shouldStartFresh);
  });

  // Apply deterministic per-student question order shuffle when quiz.shuffleQuestions is enabled
  const questions = useMemo(() => {
    if (!quiz.shuffleQuestions) return rawQuestions;
    return seededShuffleArray(
      rawQuestions,
      `qshuffle|${quiz.id}|${currentUser.id}|${session.startedAtMs}`
    );
  }, [rawQuestions, quiz.shuffleQuestions, quiz.id, currentUser.id, session.startedAtMs]);

  const hasShortQuestions = useMemo(
    () => questions.some((q) => isShortAnswerQuestion(q)),
    [questions]
  );

  // Google-Forms-style full scrollable paper by default for Short Question exams, with 1-click Focus toggle
  const [examLayoutMode, setExamLayoutMode] = useState<'sheet' | 'single'>(() =>
    rawQuestions.some((q) => isShortAnswerQuestion(q)) ? 'sheet' : 'single'
  );
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>(
    () => session.draftAnswers || {}
  );
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>(
    () => session.draftTextAnswers || {}
  );
  const answersRef = useRef<Record<string, number>>(session.draftAnswers || {});
  const textAnswersRef = useRef<Record<string, string>>(session.draftTextAnswers || {});
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const hasSubmittedRef = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [draftSavedAtLabel, setDraftSavedAtLabel] = useState<string | null>(null);

  const totalDurationSeconds = Math.max(60, (session.durationMinutes || quiz.durationMinutes || 20) * 60);
  const [secondsLeft, setSecondsLeft] = useState(() =>
    Math.max(0, Math.ceil((session.expiresAtMs - Date.now()) / 1000))
  );
  const [showFiveMinPopup, setShowFiveMinPopup] = useState(false);
  const [fiveMinWarningTriggered, setFiveMinWarningTriggered] = useState(
    () => Boolean(session.fiveMinWarningShown)
  );
  const [isTimeExpiredLocked, setIsTimeExpiredLocked] = useState(
    () => Boolean(session.isLockedOut || Date.now() >= session.expiresAtMs)
  );
  const [autoLockedSubmission, setAutoLockedSubmission] = useState<QuizSubmission | null>(null);
  const [showConfirmUnanswered, setShowConfirmUnanswered] = useState(false);

  // Debounced sync of draft answers (both MCQ & Short Answer) to student session for smooth Myanmar typing
  useEffect(() => {
    answersRef.current = answers;
    textAnswersRef.current = textAnswers;
    if (hasSubmittedRef.current || isTimeExpiredLocked) return;

    const timer = window.setTimeout(() => {
      if (hasSubmittedRef.current || isTimeExpiredLocked) return;
      ClassroomDB.updateStudentExamSessionDraft(
        quiz.id,
        currentUser.id,
        answersRef.current,
        fiveMinWarningTriggered,
        textAnswersRef.current
      );
      const hasAny =
        Object.keys(answersRef.current).length > 0 ||
        Object.values(textAnswersRef.current).some((v) => v.trim().length > 0);
      if (hasAny) {
        setDraftSavedAtLabel('မူကြမ်း သိမ်းပြီး');
      }
    }, 320);

    return () => window.clearTimeout(timer);
  }, [answers, textAnswers, fiveMinWarningTriggered, quiz.id, currentUser.id, isTimeExpiredLocked]);

  // Flush draft immediately when closing/unmounting so zero keystrokes are ever lost
  useEffect(() => {
    return () => {
      if (!hasSubmittedRef.current && !isTimeExpiredLocked) {
        ClassroomDB.updateStudentExamSessionDraft(
          quiz.id,
          currentUser.id,
          answersRef.current,
          fiveMinWarningTriggered,
          textAnswersRef.current
        );
      }
    };
  }, [quiz.id, currentUser.id, fiveMinWarningTriggered, isTimeExpiredLocked]);

  const executeSubmit = async (isTimeoutAutoClose: boolean) => {
    if (hasSubmittedRef.current) return;
    hasSubmittedRef.current = true;
    setIsSubmitting(true);
    setShowConfirmUnanswered(false);

    const now = Date.now();
    const elapsedSec = isTimeoutAutoClose
      ? totalDurationSeconds
      : Math.max(1, Math.min(totalDurationSeconds, Math.round((now - session.startedAtMs) / 1000)));

    const result = ClassroomDB.submitQuiz(
      quiz,
      answersRef.current,
      currentUser,
      elapsedSec,
      {
        startedAtMs: session.startedAtMs,
        startedAtMmt: session.startedAtMmt,
        autoSubmittedOnTimeout: isTimeoutAutoClose,
        textAnswers: textAnswersRef.current,
      }
    );

    if (isTimeoutAutoClose) {
      ClassroomDB.lockStudentExamSession(quiz.id, currentUser.id);
      setIsTimeExpiredLocked(true);
      setAutoLockedSubmission(result.submission);
      playExamWarningTone('time_up');
      void result.syncPromise.then(() => {
        const latest =
          ClassroomDB.getQuizSubmissions(quiz.id, currentUser.id)[0] || result.submission;
        setAutoLockedSubmission(latest);
        setIsSubmitting(false);
      });
    } else {
      try {
        await result.syncPromise;
      } catch {
        // fallback to local graded submission
      }
      const latestSub =
        ClassroomDB.getQuizSubmissions(quiz.id, currentUser.id)[0] || result.submission;
      const refreshedQuiz =
        ClassroomDB.getQuizzes(quiz.courseId).find((q) => q.id === quiz.id) || quiz;
      setIsSubmitting(false);
      onSubmitted(latestSub, refreshedQuiz);
    }
  };

  // Authoritative 250ms clock check against session.expiresAtMs so background tabs never drift
  useEffect(() => {
    const tick = () => {
      const rem = Math.max(0, Math.ceil((session.expiresAtMs - Date.now()) / 1000));
      setSecondsLeft(rem);
      if (rem <= 0 && !hasSubmittedRef.current) {
        executeSubmit(true);
      }
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [session.expiresAtMs]);

  // Trigger 5-Minute Warning Notification (သတ်မှတ်ချိန် မပြည့်ခင် ၅ မိနစ်အလို သတိပေးချက်)
  useEffect(() => {
    if (
      secondsLeft > 0 &&
      secondsLeft <= 300 &&
      !fiveMinWarningTriggered &&
      !isTimeExpiredLocked
    ) {
      setFiveMinWarningTriggered(true);
      setShowFiveMinPopup(true);
      ClassroomDB.updateStudentExamSessionDraft(
        quiz.id,
        currentUser.id,
        answersRef.current,
        true,
        textAnswersRef.current
      );
      playExamWarningTone('five_min');
    }
  }, [secondsLeft, fiveMinWarningTriggered, isTimeExpiredLocked, quiz.id, currentUser.id]);

  if (questions.length === 0) return null;

  const isQuestionAnswered = (q: QuizQuestion) =>
    isShortAnswerQuestion(q)
      ? (textAnswers[q.id] || '').trim().length > 0
      : answers[q.id] !== undefined;

  const currentQ = questions[currentIdx] || questions[0];
  const answeredCount = questions.filter((q) => isQuestionAnswered(q)).length;
  const remainingPct = Math.min(100, Math.max(0, (secondsLeft / totalDurationSeconds) * 100));
  const isFiveMinWarningZone = secondsLeft > 0 && secondsLeft <= 300;
  const isOneMinCriticalZone = secondsLeft > 0 && secondsLeft <= 60;
  const expiresAtMmtLabel = ClassroomDB.formatMyanmarDateTime(session.expiresAtMs, true);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/85 backdrop-blur-sm">
      <div className="relative w-full max-w-3xl max-h-[95dvh] bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
        {/* Live Countdown Progress Bar at Top Edge */}
        <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 shrink-0 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              isTimeExpiredLocked || isOneMinCriticalZone
                ? 'bg-rose-600'
                : isFiveMinWarningZone
                ? 'bg-amber-500'
                : 'bg-emerald-500'
            }`}
            style={{ width: `${isTimeExpiredLocked ? 0 : remainingPct}%` }}
          />
        </div>

        {/* Exam Header with Live Count Time */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                {quiz.title}
              </h3>
              {(quiz.shuffleQuestions || quiz.shuffleOptions) && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 text-[10px] font-extrabold">
                  <Shuffle className="w-3 h-3" />
                  <span>Anti-Cheat ကျပန်းမေးခွန်းစနစ်</span>
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
              <span>
                ဖြေဆိုပြီး: <strong>{answeredCount}/{questions.length}</strong> ပုဒ်
              </span>
              <span>· သတ်မှတ်ကြာချိန်: {session.durationMinutes} မိနစ်</span>
              <span>· အောင်မှတ်: {quiz.passingScore}%</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Live Count Time Display */}
            <div
              className={`px-3.5 py-2 rounded-2xl font-mono text-xs sm:text-sm font-black flex items-center gap-2 border shadow-xs ${
                isTimeExpiredLocked
                  ? 'bg-rose-700 text-white border-rose-700'
                  : isOneMinCriticalZone
                  ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                  : isFiveMinWarningZone
                  ? 'bg-amber-500 text-slate-950 border-amber-600 animate-pulse'
                  : 'bg-indigo-600 text-white border-indigo-600'
              }`}
              title="လက်ကျန်ဖြေဆိုချိန် (Live Countdown Timer)"
            >
              <Clock className="w-4 h-4 shrink-0" />
              <div className="flex flex-col leading-tight">
                <span className="text-[9px] uppercase tracking-wider opacity-90 font-sans font-extrabold">
                  {isTimeExpiredLocked ? 'အချိန်ပြည့်ပြီ' : 'Count Time'}
                </span>
                <span className="text-sm sm:text-base tracking-tight">
                  {formatCountdownClock(secondsLeft)}
                </span>
              </div>
            </div>

            {!isTimeExpiredLocked && (
              <button
                type="button"
                onClick={onClose}
                className="px-2.5 py-2 rounded-xl bg-slate-200/70 dark:bg-slate-800 hover:bg-rose-100 text-slate-600 dark:text-slate-300 hover:text-rose-600 text-xs font-bold cursor-pointer"
                title="ခေတ္တပိတ်မည် (Timer သည် နောက်ကွယ်တွင် ဆက်လက်မှတ်သားနေပါမည်)"
              >
                ✕ ပိတ်မည်
              </button>
            )}
          </div>
        </div>

        {/* Per-Student Start Time & Expiry Time Bar (Myanmar Standard Time MMT) */}
        <div className="px-4 sm:px-6 py-2 bg-indigo-50/70 dark:bg-indigo-950/40 border-b border-indigo-100 dark:border-indigo-900/60 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-700 dark:text-slate-300 shrink-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              🟢 စနှိပ်သည့်အချိန်: <strong>{session.startedAtMmt}</strong>
            </span>
            <span>
              🛑 ပိတ်မည့်အချိန်: <strong className="text-rose-600 dark:text-rose-400">{expiresAtMmtLabel}</strong>
            </span>
          </div>
          <span className="text-[10px] font-sans font-bold text-indigo-700 dark:text-indigo-300">
            🇲🇲 မြန်မာစံတော်ချိန် (MMT · UTC+06:30)
          </span>
        </div>

        {/* Persistent 5-Minute Warning Banner (Shown throughout the last 5 minutes) */}
        {isFiveMinWarningZone && !isTimeExpiredLocked && (
          <div
            className={`px-4 sm:px-6 py-2.5 border-b flex items-center justify-between gap-3 shrink-0 ${
              isOneMinCriticalZone
                ? 'bg-rose-600 text-white border-rose-700'
                : 'bg-amber-100 dark:bg-amber-950/90 text-amber-950 dark:text-amber-100 border-amber-300 dark:border-amber-700'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-extrabold">
              <BellRing className="w-4 h-4 shrink-0 animate-bounce" />
              <span>
                ⚠️ သတိပေးချက် — သတ်မှတ်ဖြေဆိုချိန် ပြည့်ခါနီးပါပြီ! လက်ကျန်ချိန်{' '}
                <span className="font-mono underline px-1">
                  {formatCountdownClock(secondsLeft)}
                </span>{' '}
                သာ ကျန်ပါတော့သည်။ အချိန်ပြည့်သည်နှင့် Exam Form ဖြေဆိုခွင့် အလိုအလျောက် ပိတ်သိမ်းသွားပါမည်။
              </span>
            </div>
          </div>
        )}

        {/* Pop-up 5-Minute Alert Card when crossing the 5-minute mark */}
        {showFiveMinPopup && !isTimeExpiredLocked && (
          <div className="mx-4 sm:mx-6 mt-3 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950 border-2 border-amber-500 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-0.5 text-xs">
                <div className="font-black text-amber-950 dark:text-amber-100 text-sm">
                  ⏰ ၅ မိနစ် သတိပေးချက် — ဖြေဆိုချိန် ပြည့်ခါနီးပြီဖြစ်ပါသည်!
                </div>
                <p className="text-amber-900 dark:text-amber-200 leading-relaxed">
                  သတ်မှတ်ဖြေဆိုချိန် ပြည့်ရန်{' '}
                  <strong className="font-mono">{formatCountdownClock(secondsLeft)}</strong> သာ
                  ကျန်ပါတော့သည်။ သတ်မှတ်ချိန် ပြည့်သည်နှင့် Exam Form သည် အလိုအလျောက် ဖြေဆိုခွင့် ပိတ်သွားမည်ဖြစ်ပါသဖြင့် မိမိအဖြေများကို အမြန်ဆုံး စစ်ဆေးဖြေဆိုပေးပါ။
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowFiveMinPopup(false)}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold shrink-0 cursor-pointer"
            >
              သိရှိပါပြီ၊ ဆက်ဖြေမည်
            </button>
          </div>
        )}

        {/* Question Number Pills + Sheet / Focus Layout Switcher */}
        {!isTimeExpiredLocked && (
          <div className="px-4 sm:px-6 py-2.5 bg-slate-100/80 dark:bg-slate-900 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2.5 shrink-0">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto min-w-0 flex-1">
              {questions.map((q, idx) => {
                const isAnswered = isQuestionAnswered(q);
                const isCurrent = idx === currentIdx;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setCurrentIdx(idx);
                      if (examLayoutMode === 'sheet') {
                        const target = document.getElementById(`take-exam-q-${idx}`);
                        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }
                    }}
                    title={
                      isShortAnswerQuestion(q)
                        ? `မေးခွန်း ${idx + 1} (အတိုဖြေ)`
                        : `မေးခွန်း ${idx + 1}`
                    }
                    className={`w-7 h-7 rounded-lg font-mono text-xs font-extrabold shrink-0 transition-all cursor-pointer tabular-nums ${
                      isCurrent && examLayoutMode === 'single'
                        ? 'bg-indigo-600 text-white ring-2 ring-indigo-400 scale-105'
                        : isAnswered
                        ? 'bg-emerald-600 text-white'
                        : isCurrent
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700 hover:border-indigo-400'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            {/* Layout Mode Switcher: All Questions Sheet vs 1-by-1 Focus */}
            <div className="inline-flex items-center p-0.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
              <button
                type="button"
                onClick={() => setExamLayoutMode('sheet')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                  examLayoutMode === 'sheet'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="မေးခွန်းအားလုံးကို စာရွက်တစ်ပြိုင်နက် Scroll ဆွဲဖြေရန် (Google Forms ပုံစံ)"
              >
                <ScrollText className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">စာရွက်တစ်ပြိုင်နက်</span>
                <span className="sm:hidden">All</span>
              </button>
              <button
                type="button"
                onClick={() => setExamLayoutMode('single')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                  examLayoutMode === 'single'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="မေးခွန်းတစ်ပုဒ်ချင်းစီ အာရုံစိုက်ဖြေရန်"
              >
                <LayoutList className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">တစ်ပုဒ်ချင်း</span>
                <span className="sm:hidden">1x1</span>
              </button>
            </div>
          </div>
        )}

        {/* Main Body: Locked Screen if Time Expired, otherwise Question Form */}
        {isTimeExpiredLocked ? (
          <div className="p-6 sm:p-10 overflow-y-auto flex-1 flex flex-col items-center justify-center text-center space-y-5">
            <div className="w-16 h-16 rounded-3xl bg-rose-100 dark:bg-rose-950/80 border-2 border-rose-500 text-rose-600 dark:text-rose-400 flex items-center justify-center shadow-md">
              <Lock className="w-8 h-8" />
            </div>

            <div className="space-y-2 max-w-lg">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-xs font-extrabold">
                ⏰ သတ်မှတ်ဖြေဆိုချိန် ({session.durationMinutes} မိနစ်) ပြည့်သွားပါပြီ
              </span>
              <h4 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                Exam Form ဖြေဆိုခွင့် အလိုအလျောက် ပိတ်သိမ်းလိုက်ပါပြီ
              </h4>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                သင် စတင်နှိပ်ခဲ့သည့်အချိန် (<strong>{session.startedAtMmt}</strong>) မှစ၍ သတ်မှတ်ကြာချိန်{' '}
                <strong>{session.durationMinutes} မိနစ်</strong> ပြည့်သွားပြီဖြစ်သောကြောင့် Exam Form
                ကို ဆက်လက်ဖြေဆိုခွင့် ပိတ်သိမ်းပြီး သင်ရွေးချယ်ထားသော အဖြေ ({answeredCount}/{questions.length} ပုဒ်)
                ကို စနစ်မှ အလိုအလျောက် အမှတ်စစ်ဆေး သိမ်းဆည်းပေးထားပါသည်။
              </p>
            </div>

            <div className="w-full max-w-md p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs space-y-2 font-mono text-left">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">စတင်ဖြေဆိုချိန်:</span>
                <span className="font-bold text-slate-900 dark:text-white">{session.startedAtMmt}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">ဖြေဆိုခွင့်ပိတ်ချိန်:</span>
                <span className="font-bold text-rose-600 dark:text-rose-400">{expiresAtMmtLabel}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">ဖြေဆိုခဲ့သော မေးခွန်း:</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {answeredCount} / {questions.length} ပုဒ်
                </span>
              </div>
              {autoLockedSubmission && (
                <div className="flex items-center justify-between pt-1 border-t border-slate-200 dark:border-slate-700">
                  <span className="text-slate-500">ရရှိသော ရမှတ်:</span>
                  <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                    {autoLockedSubmission.score}% ({autoLockedSubmission.correctCount}/{questions.length} မှတ်)
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                if (autoLockedSubmission) {
                  onSubmitted(autoLockedSubmission);
                } else {
                  const latest = ClassroomDB.getQuizSubmissions(quiz.id, currentUser.id)[0];
                  if (latest) onSubmitted(latest);
                  else onClose();
                }
              }}
              className="px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-md flex items-center gap-2 cursor-pointer"
            >
              <Eye className="w-4 h-4" />
              <span>ရမှတ်နှင့် အဖြေမှန်များ ကြည့်ရှုမည် →</span>
            </button>
          </div>
        ) : (
          <>
            {/* Question Body: Google-Forms-Style Scrollable Sheet OR 1-by-1 Focus View */}
            <div
              ref={sheetScrollRef}
              className={`p-4 sm:p-6 overflow-y-auto flex-1 ${
                examLayoutMode === 'sheet'
                  ? 'bg-slate-50/70 dark:bg-slate-950/35 space-y-4'
                  : 'space-y-4'
              }`}
            >
              {(() => {
                const itemsToRender =
                  examLayoutMode === 'sheet'
                    ? questions.map((q, idx) => ({ q, idx }))
                    : [{ q: currentQ, idx: currentIdx }];

                return itemsToRender.map(({ q: itemQ, idx: itemIdx }) => {
                  const isShort = isShortAnswerQuestion(itemQ);
                  const answered = isQuestionAnswered(itemQ);
                  const shortTextVal = textAnswers[itemQ.id] || '';
                  const charCount = shortTextVal.trim().length;

                  const contentBlock = (
                    <div className="space-y-3.5">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 font-mono text-[11px] font-extrabold uppercase tracking-wider tabular-nums">
                              မေးခွန်း {itemIdx + 1} / {questions.length}
                            </span>
                            {isShort && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                                <PenLine className="w-3 h-3" />
                                <span>အတိုဖြေမေးခွန်း (Short Question)</span>
                              </span>
                            )}
                          </div>
                          {examLayoutMode === 'sheet' && (
                            <span
                              className={`text-[11px] font-bold inline-flex items-center gap-1 ${
                                answered
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {answered ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>ဖြေဆိုပြီး</span>
                                </>
                              ) : (
                                <span>မဖြေရသေး</span>
                              )}
                            </span>
                          )}
                        </div>
                        <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-relaxed whitespace-pre-line">
                          {itemQ.question}
                        </div>
                      </div>

                      {isShort ? (
                        <div className="space-y-2 pt-0.5">
                          <div className="rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-emerald-500 dark:focus-within:border-emerald-400 focus-within:ring-2 focus-within:ring-emerald-500/15 bg-white dark:bg-slate-900/90 transition-all overflow-hidden">
                            <textarea
                              rows={examLayoutMode === 'sheet' ? 3 : 4}
                              disabled={isTimeExpiredLocked}
                              value={shortTextVal}
                              onFocus={() => setCurrentIdx(itemIdx)}
                              onChange={(e) => {
                                if (isTimeExpiredLocked) return;
                                const val = e.target.value;
                                setTextAnswers((prev) => ({
                                  ...prev,
                                  [itemQ.id]: val,
                                }));
                              }}
                              placeholder="သင်၏ အဖြေကို ဤနေရာတွင် ရှင်းလင်းစွာ ရေးသားဖြေဆိုပါ..."
                              className="w-full p-3.5 sm:p-4 bg-transparent text-sm text-slate-900 dark:text-white leading-relaxed focus:outline-none resize-y min-h-[92px]"
                            />
                            <div className="px-3.5 py-2 bg-slate-50/90 dark:bg-slate-800/70 border-t border-slate-200/80 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>
                                {getShortAnswerMatchMode(itemQ) === 'manual_only'
                                  ? 'အဖြေလွှာအပ်ပြီးနောက် ဆရာမှ ဖတ်ရှုစစ်ဆေး အမှတ်ပေးပါမည်။'
                                  : 'အဖြေမှန်စာရင်းနှင့် အလိုအလျောက် တိုက်ဆိုင်စစ်ဆေးပေးပါမည်။'}
                              </span>
                              <span className="font-mono tabular-nums font-bold">
                                {charCount} စာလုံး
                              </span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2 pt-0.5">
                          {(() => {
                            const baseOptionEntries = itemQ.options.map((optText, origIdx) => ({
                              text: optText,
                              originalIdx: origIdx,
                            }));
                            const displayOptions = quiz.shuffleOptions
                              ? seededShuffleArray(
                                  baseOptionEntries,
                                  `oshuffle|${quiz.id}|${currentUser.id}|${session.startedAtMs}|${itemQ.id}`
                                )
                              : baseOptionEntries;

                            return displayOptions.map((entry, displayIdx) => {
                              const isSelected = answers[itemQ.id] === entry.originalIdx;
                              return (
                                <button
                                  key={entry.originalIdx}
                                  type="button"
                                  disabled={isTimeExpiredLocked}
                                  onClick={() => {
                                    if (isTimeExpiredLocked) return;
                                    setCurrentIdx(itemIdx);
                                    setAnswers((prev) => ({
                                      ...prev,
                                      [itemQ.id]: entry.originalIdx,
                                    }));
                                  }}
                                  className={`w-full p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer flex items-start gap-3 ${
                                    isSelected
                                      ? 'bg-indigo-50 dark:bg-indigo-950/70 border-indigo-600 dark:border-indigo-400 text-indigo-950 dark:text-white shadow-xs'
                                      : 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700/80 hover:border-indigo-300 text-slate-800 dark:text-slate-200'
                                  }`}
                                >
                                  <span
                                    className={`w-7 h-7 rounded-xl font-mono text-xs font-extrabold flex items-center justify-center shrink-0 ${
                                      isSelected
                                        ? 'bg-indigo-600 text-white'
                                        : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    {OPTION_LABELS[displayIdx] || displayIdx + 1}
                                  </span>
                                  <span className="text-xs sm:text-sm font-semibold leading-relaxed pt-0.5 break-words flex-1">
                                    {entry.text}
                                  </span>
                                </button>
                              );
                            });
                          })()}
                        </div>
                      )}
                    </div>
                  );

                  if (examLayoutMode === 'sheet') {
                    return (
                      <div
                        key={itemQ.id}
                        id={`take-exam-q-${itemIdx}`}
                        className={`p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border transition-colors scroll-mt-4 ${
                          answered
                            ? 'border-emerald-200/90 dark:border-emerald-800/70 shadow-xs'
                            : 'border-slate-200/90 dark:border-slate-800'
                        }`}
                      >
                        {contentBlock}
                      </div>
                    );
                  }

                  return <React.Fragment key={itemQ.id}>{contentBlock}</React.Fragment>;
                });
              })()}

              {showConfirmUnanswered && (
                <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                  <div className="font-extrabold">
                    မေးခွန်း ({questions.length - answeredCount}) ပုဒ် ဖြေဆိုရန် ကျန်နေပါသေးသည်!
                  </div>
                  <p>မဖြေရသေးသော မေးခွန်းများအတိုင်း အဖြေလွှာကို ယခု တန်းအပ်လိုပါသလား?</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShowConfirmUnanswered(false);
                        const firstUnansweredIdx = questions.findIndex(
                          (q) => !isQuestionAnswered(q)
                        );
                        if (firstUnansweredIdx >= 0) {
                          setCurrentIdx(firstUnansweredIdx);
                          if (examLayoutMode === 'sheet') {
                            document
                              .getElementById(`take-exam-q-${firstUnansweredIdx}`)
                              ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold cursor-pointer border border-amber-300/70 dark:border-amber-800"
                    >
                      မဖြေရသေးသည့်ပုဒ်သို့ သွားမည်
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => {
                        void executeSubmit(false);
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white font-extrabold cursor-pointer disabled:opacity-60"
                    >
                      {isSubmitting ? 'အမှတ်စစ်ဆေးနေပါသည်...' : 'သေချာပါသည်၊ အဖြေလွှာအပ်မည်'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Exam Footer Navigation */}
            <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex items-center justify-between gap-2 shrink-0">
              {examLayoutMode === 'single' ? (
                <button
                  type="button"
                  disabled={currentIdx === 0 || isSubmitting}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>ရှေ့တစ်ပုဒ်</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 min-w-0">
                  <span className="font-mono font-bold tabular-nums">
                    {answeredCount}/{questions.length} ဖြေပြီး
                  </span>
                  {draftSavedAtLabel && (
                    <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                      <Check className="w-3.5 h-3.5" />
                      <span>{draftSavedAtLabel}</span>
                    </span>
                  )}
                  {hasShortQuestions && answeredCount < questions.length && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextUnanswered = questions.findIndex(
                          (q) => !isQuestionAnswered(q)
                        );
                        if (nextUnanswered >= 0) {
                          setCurrentIdx(nextUnanswered);
                          document
                            .getElementById(`take-exam-q-${nextUnanswered}`)
                            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }
                      }}
                      className="hidden md:inline-flex px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 cursor-pointer"
                    >
                      မဖြေရသေးသည့်ပုဒ်သို့ →
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2">
                {examLayoutMode === 'single' && currentIdx < questions.length - 1 ? (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <span>နောက်တစ်ပုဒ်</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : null}

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    if (answeredCount < questions.length) {
                      setShowConfirmUnanswered(true);
                    } else {
                      void executeSubmit(false);
                    }
                  }}
                  className="px-4 sm:px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>အမှတ်စစ်ဆေးနေပါသည်...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>အဖြေလွှာအပ်မည် ({answeredCount}/{questions.length})</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. GRADED ANSWER SHEET & CORRECT ANSWERS REVIEW MODAL (Teacher & Student)
 * ============================================================================ */
const QuizAnswerReviewModal: React.FC<{
  quiz: Quiz;
  submission?: QuizSubmission;
  isAnswerKeyOnly?: boolean;
  currentUser: User;
  onClose: () => void;
  onRetake?: () => void;
  onPrevStudent?: () => void;
  onNextStudent?: () => void;
  hasPrevStudent?: boolean;
  hasNextStudent?: boolean;
  studentNavLabel?: string;
  onSubmissionUpdated?: (updatedSub: QuizSubmission) => void;
}> = ({
  quiz,
  submission,
  isAnswerKeyOnly,
  currentUser,
  onClose,
  onRetake,
  onPrevStudent,
  onNextStudent,
  hasPrevStudent,
  hasNextStudent,
  studentNavLabel,
  onSubmissionUpdated,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'correct' | 'wrong' | 'pending'>('all');
  const [liveSubmission, setLiveSubmission] = useState<QuizSubmission | undefined>(submission);
  const [syncState, setSyncState] = useState(() => ClassroomDB.getQuizSubmissionSyncState(quiz.id));
  const [reviewedQuestions, setReviewedQuestions] = useState<QuizQuestion[] | null>(() =>
    ClassroomDB.getReviewedQuizQuestions(quiz.id)
  );
  const [isLoadingReviewKey, setIsLoadingReviewKey] = useState(false);
  const [gradeNoteDrafts, setGradeNoteDrafts] = useState<Record<string, string>>({});
  const [gradingSavedQuestionId, setGradingSavedQuestionId] = useState<string | null>(null);

  const canTeacherGrade =
    (currentUser.role === 'admin' || currentUser.role === 'co_admin') &&
    !isAnswerKeyOnly &&
    Boolean(liveSubmission);

  useEffect(() => {
    setLiveSubmission(submission);
    setGradeNoteDrafts({});
    setGradingSavedQuestionId(null);
  }, [submission]);

  useEffect(() => {
    const handleSyncEvent = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as {
        quizId?: string;
        status?: 'idle' | 'saving' | 'saved' | 'error';
        error?: string;
        updatedAtMs?: number;
        submission?: QuizSubmission;
      };
      if (detail && detail.quizId === quiz.id) {
        setSyncState({
          status: detail.status || 'idle',
          error: detail.error,
          updatedAtMs: detail.updatedAtMs || Date.now(),
        });
        const cachedReview = ClassroomDB.getReviewedQuizQuestions(quiz.id);
        if (cachedReview) {
          setReviewedQuestions(cachedReview);
        }
        if (detail.submission) {
          setLiveSubmission(detail.submission);
        } else {
          const latest = ClassroomDB.getQuizSubmissions(
            quiz.id,
            submission?.studentId || currentUser.id
          )[0];
          if (latest) setLiveSubmission(latest);
        }
      }
    };
    window.addEventListener('quiz-submission-sync-state', handleSyncEvent);
    return () => window.removeEventListener('quiz-submission-sync-state', handleSyncEvent);
  }, [quiz.id, submission?.studentId, currentUser.id]);

  // If any question in quiz.questions is missing answer key info,
  // immediately fetch the authoritative answer key from Supabase so Green/Red review is 100% accurate.
  useEffect(() => {
    const baseQs = (quiz.questions || []).filter((q) => q && q.id !== '__quiz_meta__');
    const alreadyHasAllKeys =
      baseQs.length > 0 &&
      baseQs.every((q) => isShortAnswerQuestion(q) || typeof getQuestionCorrectIndex(q) === 'number');
    if (alreadyHasAllKeys) return;

    const cached = ClassroomDB.getReviewedQuizQuestions(quiz.id);
    if (
      cached &&
      cached.some((q) => isShortAnswerQuestion(q) || typeof getQuestionCorrectIndex(q) === 'number')
    ) {
      setReviewedQuestions(cached);
      return;
    }

    let mounted = true;
    const targetStudentId = submission?.studentId || currentUser.id;
    setIsLoadingReviewKey(true);
    ClassroomDB.fetchStudentQuizReview(quiz.id, targetStudentId)
      .then((res) => {
        if (!mounted) return;
        if (res && res.length > 0) {
          setReviewedQuestions(res);
        }
      })
      .finally(() => {
        if (mounted) setIsLoadingReviewKey(false);
      });

    return () => {
      mounted = false;
    };
  }, [quiz.id, quiz.questions, submission?.studentId, currentUser.id]);

  // Merge base quiz questions with any fetched review answer key and normalize correctIndex
  const questions = useMemo(() => {
    const storedQuiz = ClassroomDB.getQuizzes(quiz.courseId).find((item) => item.id === quiz.id);
    const base = ((storedQuiz?.questions?.length ? storedQuiz.questions : quiz.questions) || []).filter(
      (q) => q && q.id !== '__quiz_meta__'
    );
    const reviewById = new Map<string, QuizQuestion>();
    if (reviewedQuestions && reviewedQuestions.length > 0) {
      reviewedQuestions.forEach((rq) => {
        if (rq && rq.id) reviewById.set(rq.id, rq);
      });
    }
    return base.map((q, idx) => {
      const matched =
        reviewById.get(q.id) || (reviewedQuestions && reviewedQuestions[idx]) || undefined;
      const normCorrect =
        (matched ? getQuestionCorrectIndex(matched) : undefined) ?? getQuestionCorrectIndex(q);
      return {
        ...q,
        ...(typeof normCorrect === 'number' ? { correctIndex: normCorrect } : {}),
        ...(matched?.acceptedAnswers && !q.acceptedAnswers?.length
          ? { acceptedAnswers: matched.acceptedAnswers }
          : {}),
        ...(matched?.sampleAnswer && !q.sampleAnswer
          ? { sampleAnswer: matched.sampleAnswer }
          : {}),
        ...(matched?.shortAnswerMatchMode && !q.shortAnswerMatchMode
          ? { shortAnswerMatchMode: matched.shortAnswerMatchMode }
          : {}),
        explanation: matched?.explanation ?? q.explanation,
      };
    });
  }, [quiz.id, quiz.courseId, quiz.questions, reviewedQuestions]);

  const hasAnswerKeyOnClient = useMemo(
    () =>
      questions.some(
        (q) => isShortAnswerQuestion(q) || typeof getQuestionCorrectIndex(q) === 'number'
      ),
    [questions]
  );

  // Authoritative unified evaluation for MCQ + Short Questions (including teacher manual grades)
  const evalSummary = useMemo(() => {
    if (!liveSubmission || isAnswerKeyOnly || !hasAnswerKeyOnClient || questions.length === 0) {
      return null;
    }
    return evaluateQuizSubmission({
      questions,
      answers: liveSubmission.answers,
      textAnswers: liveSubmission.textAnswers,
      manualGrades: liveSubmission.manualGrades,
      passingScore: quiz.passingScore,
    });
  }, [questions, liveSubmission, isAnswerKeyOnly, hasAnswerKeyOnClient, quiz.passingScore]);

  // Authoritative 1-point per correct answer, 0-point per wrong/unanswered calculation
  const stats = useMemo(() => {
    if (!liveSubmission || isAnswerKeyOnly) {
      return {
        correct: questions.length,
        wrong: 0,
        unanswered: 0,
        pendingManualReview: 0,
        score: 100,
        passed: true,
      };
    }
    if (evalSummary) {
      return {
        correct: evalSummary.correctCount,
        wrong: evalSummary.wrongCount,
        unanswered: evalSummary.unansweredCount,
        pendingManualReview: evalSummary.pendingManualReviewCount,
        score: evalSummary.score,
        passed: evalSummary.passed,
      };
    }
    const correct = typeof liveSubmission.correctCount === 'number' ? liveSubmission.correctCount : 0;
    const total = questions.length;
    const pendingManualReview = liveSubmission.pendingManualReviewCount || 0;
    return {
      correct,
      wrong: Math.max(0, total - correct - pendingManualReview),
      unanswered: 0,
      pendingManualReview,
      score: liveSubmission.score,
      passed: liveSubmission.passed,
    };
  }, [questions.length, liveSubmission, isAnswerKeyOnly, evalSummary]);

  // Self-heal stored submission if it was previously saved with a stale score
  useEffect(() => {
    if (!liveSubmission || isAnswerKeyOnly || !hasAnswerKeyOnClient || questions.length === 0) {
      return;
    }
    if (
      liveSubmission.score !== stats.score ||
      liveSubmission.correctCount !== stats.correct ||
      liveSubmission.passed !== stats.passed ||
      (liveSubmission.pendingManualReviewCount || 0) !== stats.pendingManualReview
    ) {
      const healed = ClassroomDB.updateLocalQuizSubmissionGrade(
        quiz.id,
        liveSubmission.studentId,
        {
          score: stats.score,
          correctCount: stats.correct,
          totalQuestions: questions.length,
          passed: stats.passed,
          pendingManualReviewCount: stats.pendingManualReview,
        }
      );
      if (healed) {
        setLiveSubmission(healed);
      }
    }
  }, [
    hasAnswerKeyOnClient,
    isAnswerKeyOnly,
    liveSubmission,
    questions.length,
    quiz.id,
    stats.correct,
    stats.passed,
    stats.pendingManualReview,
    stats.score,
  ]);

  const handleTeacherGradeShortQuestion = (
    questionId: string,
    isCorrect: boolean | null,
    explicitNote?: string
  ) => {
    if (!liveSubmission || !canTeacherGrade) return;
    const existingNote = liveSubmission.manualGrades?.[questionId]?.note || '';
    const noteToSave =
      explicitNote !== undefined
        ? explicitNote.trim()
        : (gradeNoteDrafts[questionId] ?? existingNote).trim();

    const quizWithResolvedQuestions: Quiz = {
      ...quiz,
      questions,
    };

    const updatedSubmission = ClassroomDB.gradeShortQuestionSubmission(
      quizWithResolvedQuestions,
      liveSubmission.studentId,
      questionId,
      isCorrect === null
        ? null
        : {
            status: isCorrect ? 'correct' : 'wrong',
            note: noteToSave || undefined,
          },
      currentUser
    );
    if (updatedSubmission) {
      setLiveSubmission(updatedSubmission);
      onSubmissionUpdated?.(updatedSubmission);
      setGradingSavedQuestionId(questionId);
      window.setTimeout(() => {
        setGradingSavedQuestionId((prev) => (prev === questionId ? null : prev));
      }, 1800);
    }
  };

  const filteredQuestions = useMemo(() => {
    return questions
      .map((q, index) => ({
        q,
        index,
        evalItem: evalSummary ? evalSummary.perQuestion[index] : undefined,
      }))
      .filter(({ q, index, evalItem }) => {
        if (!liveSubmission || isAnswerKeyOnly || filterMode === 'all' || !hasAnswerKeyOnClient) {
          return true;
        }
        if (evalItem) {
          if (filterMode === 'pending') return evalItem.isPendingManualReview;
          if (filterMode === 'correct') return evalItem.isCorrect;
          return !evalItem.isCorrect && !evalItem.isPendingManualReview;
        }
        const selectedOpt = getStudentAnswerForQuestion(liveSubmission, q, index);
        const correctOpt = getQuestionCorrectIndex(q);
        const isCorrect =
          selectedOpt !== undefined && typeof correctOpt === 'number' && selectedOpt === correctOpt;
        if (filterMode === 'pending') return false;
        return filterMode === 'correct' ? isCorrect : !isCorrect;
      });
  }, [questions, evalSummary, liveSubmission, isAnswerKeyOnly, filterMode, hasAnswerKeyOnClient]);

  const isViewingOwn = liveSubmission?.studentId === currentUser.id;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-0 md:p-4">
      <div
        onClick={onClose}
        className="fixed inset-0 z-[65] bg-slate-950/80 backdrop-blur-sm"
        aria-hidden="true"
      />
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-[70] w-full h-[100dvh] max-h-[100dvh] rounded-none border-0 md:h-auto md:max-w-4xl md:max-h-[94dvh] bg-white dark:bg-slate-900 md:rounded-3xl shadow-2xl md:border md:border-slate-200 md:dark:border-slate-800 flex flex-col overflow-hidden"
      >
        {/* Mobile-Only Ultra-Slim Single-Row Sticky Top Bar (< 768px) */}
        <div className="md:hidden shrink-0 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] min-h-[52px] border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1 flex items-center gap-2">
            <span className="truncate font-semibold text-sm text-slate-900 dark:text-white">
              {isAnswerKeyOnly
                ? quiz.title
                : liveSubmission?.studentName || quiz.title}
            </span>
            {liveSubmission && !isAnswerKeyOnly && (
              <span
                className={`shrink-0 px-2 py-0.5 rounded-full font-mono text-[11px] font-extrabold tabular-nums ${
                  stats.passed
                    ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-300/70 dark:border-emerald-700/70'
                    : stats.pendingManualReview > 0
                    ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300/70 dark:border-amber-700/70'
                    : 'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-300/70 dark:border-rose-700/70'
                }`}
              >
                {stats.pendingManualReview > 0 && !stats.passed
                  ? `စစ်ဆေးနေဆဲ`
                  : `${stats.correct}/${questions.length}`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {(onPrevStudent || onNextStudent) && !isAnswerKeyOnly && (
              <div className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 p-0.5">
                <button
                  type="button"
                  onClick={onPrevStudent}
                  disabled={!hasPrevStudent}
                  aria-label="Previous Student"
                  title="ရှေ့ကျောင်းသား (Previous Student)"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onNextStudent}
                  disabled={!hasNextStudent}
                  aria-label="Next Student"
                  title="နောက်ကျောင်းသား (Next Student)"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close answer sheet"
              title="ပိတ်မည် (Close)"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-slate-700 dark:text-slate-200 hover:text-rose-600 cursor-pointer shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tablet & Desktop Modal Header (>= 768px — preserved identically) */}
        <div className="hidden md:flex px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                {isAnswerKeyOnly
                  ? '🔑 ဆရာသုံး အဖြေမှန်စာရင်း (Answer Key)'
                  : isViewingOwn
                  ? '📊 စာမေးပွဲ ရမှတ်နှင့် အဖြေမှန် တိုက်ဆိုင်စစ်ဆေးချက်'
                  : `👤 ${liveSubmission?.studentName} ၏ အဖြေလွှာနှင့် ရမှတ်`}
              </span>
              {!isAnswerKeyOnly && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                  🎯 ၁ ပုဒ်မှန် = ၁ မှတ် · မှား/မဖြေ = ၀ မှတ်
                </span>
              )}
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate mt-1">
              {quiz.title}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {(onPrevStudent || onNextStudent) && !isAnswerKeyOnly && (
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={onPrevStudent}
                  disabled={!hasPrevStudent}
                  className="px-2.5 py-1 rounded-lg text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer transition-colors"
                  title="ရှေ့ကျောင်းသား (Previous Student)"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">ရှေ့ကျောင်းသား (Prev)</span>
                  <span className="sm:hidden">Prev</span>
                </button>
                {studentNavLabel && (
                  <span className="px-2 py-0.5 text-[11px] font-extrabold font-mono text-indigo-600 dark:text-indigo-400 tabular-nums border-x border-slate-200 dark:border-slate-700">
                    {studentNavLabel}
                  </span>
                )}
                <button
                  type="button"
                  onClick={onNextStudent}
                  disabled={!hasNextStudent}
                  className="px-2.5 py-1 rounded-lg text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer transition-colors"
                  title="နောက်ကျောင်းသား (Next Student)"
                >
                  <span className="hidden sm:inline">နောက်ကျောင်းသား (Next)</span>
                  <span className="sm:hidden">Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl bg-slate-200/80 dark:bg-slate-800 hover:bg-rose-100 text-slate-700 dark:text-slate-200 hover:text-rose-600 text-xs font-extrabold cursor-pointer shrink-0"
            >
              ✕ ပိတ်မည်
            </button>
          </div>
        </div>

        {/* Saving submission... / Retry Status Banner inside Review Modal */}
        {(syncState.status === 'saving' || syncState.status === 'error') && !isAnswerKeyOnly && (
          <div
            className={`px-3 md:px-6 py-2 md:py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold shrink-0 ${
              syncState.status === 'saving'
                ? 'bg-amber-100 dark:bg-amber-950/90 text-amber-950 dark:text-amber-100 border-amber-300 dark:border-amber-800'
                : 'bg-rose-100 dark:bg-rose-950/90 text-rose-950 dark:text-rose-100 border-rose-300 dark:border-rose-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {syncState.status === 'saving' ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-700 shrink-0" />
                  <span className="break-words">⏳ Saving submission... (Server တွင် အမှတ်စစ်ဆေး သိမ်းဆည်းနေပါသည်...)</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  <span className="break-words">
                    ⚠️ {syncState.error || 'အင်တာနက်လိုင်း ပြတ်တောက်နေပါသည်။ Retry နှိပ်၍ ပြန်ပို့ပေးပါ။'}
                  </span>
                </>
              )}
            </div>
            {syncState.status === 'error' && (
              <button
                type="button"
                onClick={() => {
                  void ClassroomDB.retryQuizSubmissionSync(
                    quiz.id,
                    liveSubmission?.studentId || currentUser.id
                  );
                }}
                className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer shrink-0"
              >
                Retry (ပြန်ပို့မည်)
              </button>
            )}
          </div>
        )}

        {/* Tablet & Desktop Pinned Score Summary Banner (>= 768px — preserved identically) */}
        {liveSubmission && !isAnswerKeyOnly && (
          <div
            className={`hidden md:flex px-4 sm:px-6 py-4 border-b flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0 ${
              stats.passed
                ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60'
                : stats.pendingManualReview > 0
                ? 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/60'
                : 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60'
            }`}
          >
            <div className="flex items-center gap-3.5">
              <div
                className={`w-16 h-16 rounded-2xl flex flex-col items-center justify-center text-white font-mono shadow-sm shrink-0 ${
                  stats.passed
                    ? 'bg-emerald-600'
                    : stats.pendingManualReview > 0
                    ? 'bg-amber-500'
                    : 'bg-rose-600'
                }`}
              >
                <span className="text-base sm:text-lg font-black leading-none tabular-nums">
                  {stats.correct}/{questions.length}
                </span>
                <span className="text-[10px] font-extrabold mt-0.5 tabular-nums">
                  {stats.pendingManualReview > 0 && !stats.passed ? 'စစ်နေဆဲ' : `${stats.score}%`}
                </span>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                  <span>{liveSubmission.studentName}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-lg text-white font-mono text-xs sm:text-sm font-black tabular-nums ${
                      stats.pendingManualReview > 0 && !stats.passed
                        ? 'bg-amber-600'
                        : 'bg-emerald-600'
                    }`}
                  >
                    {stats.pendingManualReview > 0 && !stats.passed
                      ? `စစ်ပြီး: ${stats.correct} / ${questions.length} မှတ်`
                      : `ရမှတ်: ${stats.correct} / ${questions.length} မှတ် (${stats.score}%)`}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold ${
                      stats.passed
                        ? 'bg-emerald-100 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-200 border border-emerald-400'
                        : stats.pendingManualReview > 0
                        ? 'bg-amber-100 dark:bg-amber-900 text-amber-900 dark:text-amber-200 border border-amber-400'
                        : 'bg-rose-100 dark:bg-rose-900 text-rose-800 dark:text-rose-200 border border-rose-400'
                    }`}
                  >
                    {stats.passed
                      ? '✓ အောင်မြင်သည် (PASSED)'
                      : stats.pendingManualReview > 0
                      ? 'ဆရာစစ်ဆေးနေဆဲ (Pending Review)'
                      : '✗ မအောင်မြင်သေးပါ (FAILED)'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 font-extrabold border border-emerald-300 dark:border-emerald-700">
                    ✓ အဖြေမှန်: {stats.correct} ပုဒ် (+{stats.correct} မှတ်)
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 font-extrabold border border-rose-300 dark:border-rose-700">
                    ✗ အဖြေမှား: {stats.wrong} ပုဒ် (၀ မှတ်)
                  </span>
                  {stats.pendingManualReview > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 font-extrabold border border-amber-300 dark:border-amber-700">
                      ⏳ စစ်ရန်ကျန်: {stats.pendingManualReview} ပုဒ်
                    </span>
                  )}
                  {liveSubmission.timeSpentSeconds ? (
                    <span>⏱ ကြာချိန်: {formatDurationSeconds(liveSubmission.timeSpentSeconds)}</span>
                  ) : null}
                  <span>📅 အပ်နှံချိန်: {liveSubmission.submittedAt}</span>
                </div>
              </div>
            </div>

            {/* Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'bg-white/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                အားလုံး ({questions.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('correct')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                  filterMode === 'correct'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white/80 dark:bg-slate-800 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                ✓ အမှန် ({stats.correct})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('wrong')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                  filterMode === 'wrong'
                    ? 'bg-rose-600 text-white'
                    : 'bg-white/80 dark:bg-slate-800 text-rose-600 dark:text-rose-300'
                }`}
              >
                ✗ အမှား ({stats.wrong})
              </button>
              {stats.pendingManualReview > 0 && (
                <button
                  type="button"
                  onClick={() => setFilterMode('pending')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    filterMode === 'pending'
                      ? 'bg-amber-600 text-white'
                      : 'bg-amber-100/90 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700'
                  }`}
                >
                  ⏳ စစ်ရန် ({stats.pendingManualReview})
                </button>
              )}
            </div>
          </div>
        )}

        {/* Unified Scrollable Body (On Mobile: Summary Card + Questions Scroll Together; On md+: Question Breakdown) */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-3 md:p-6 space-y-3 md:space-y-4 pb-[max(2rem,env(safe-area-inset-bottom))] md:pb-6">
          {/* Mobile-Only Scrollable Student Info & Score Summary Card (Scrolls naturally out of the way) */}
          <div className="md:hidden space-y-2.5 min-w-0">
            {isAnswerKeyOnly ? (
              <div className="p-3.5 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/70 space-y-1 min-w-0">
                <div className="text-[11px] font-extrabold text-indigo-700 dark:text-indigo-300">
                  🔑 ဆရာသုံး အဖြေမှန်စာရင်း (Answer Key)
                </div>
                <div className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                  {quiz.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  စုစုပေါင်း မေးခွန်း {questions.length} ပုဒ် · အောင်မှတ် {quiz.passingScore}%
                </div>
              </div>
            ) : liveSubmission ? (
              <div
                className={`p-3.5 rounded-2xl border space-y-3 min-w-0 ${
                  stats.passed
                    ? 'bg-emerald-50/85 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/70'
                    : stats.pendingManualReview > 0
                    ? 'bg-amber-50/85 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70'
                    : 'bg-rose-50/85 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/70'
                }`}
              >
                {/* Top Meta Row: Exam Title & Student Nav Position */}
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                      {quiz.title}
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white break-words leading-snug mt-0.5">
                      {liveSubmission.studentName}
                    </div>
                  </div>
                  {studentNavLabel && (
                    <span className="shrink-0 px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono font-extrabold text-indigo-600 dark:text-indigo-400 tabular-nums">
                      {studentNavLabel}
                    </span>
                  )}
                </div>

                {/* Score Box + Pass/Fail + Correct/Wrong Breakdown */}
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-14 h-14 rounded-2xl flex flex-col items-center justify-center text-white font-mono shadow-xs shrink-0 ${
                      stats.passed
                        ? 'bg-emerald-600'
                        : stats.pendingManualReview > 0
                        ? 'bg-amber-500'
                        : 'bg-rose-600'
                    }`}
                  >
                    <span className="text-sm font-black leading-none tabular-nums">
                      {stats.correct}/{questions.length}
                    </span>
                    <span className="text-[10px] font-extrabold mt-0.5 tabular-nums">
                      {stats.pendingManualReview > 0 && !stats.passed ? 'စစ်နေဆဲ' : `${stats.score}%`}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold ${
                          stats.passed
                            ? 'bg-emerald-100 dark:bg-emerald-900/80 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700'
                            : stats.pendingManualReview > 0
                            ? 'bg-amber-100 dark:bg-amber-900/80 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700'
                            : 'bg-rose-100 dark:bg-rose-900/80 text-rose-800 dark:text-rose-200 border border-rose-300 dark:border-rose-700'
                        }`}
                      >
                        {stats.passed
                          ? '✓ PASSED'
                          : stats.pendingManualReview > 0
                          ? 'Pending Review'
                          : '✗ FAILED'}
                      </span>
                      <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                        အောင်မှတ် {quiz.passingScore}%
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                      <span className="font-extrabold text-emerald-700 dark:text-emerald-400">
                        ✓ မှန် {stats.correct}
                      </span>
                      <span className="font-extrabold text-rose-600 dark:text-rose-400">
                        ✗ မှား {stats.wrong}
                      </span>
                      {stats.pendingManualReview > 0 && (
                        <span className="font-extrabold text-amber-700 dark:text-amber-400">
                          ⏳ စစ်ရန် {stats.pendingManualReview}
                        </span>
                      )}
                      {liveSubmission.timeSpentSeconds ? (
                        <span>⏱ {formatDurationSeconds(liveSubmission.timeSpentSeconds)}</span>
                      ) : null}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-words">
                      📅 {liveSubmission.submittedAt}
                    </div>
                  </div>
                </div>

                {/* Mobile Filter Buttons (Inside Scrollable Summary Card) */}
                <div
                  className={`grid gap-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 ${
                    stats.pendingManualReview > 0 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setFilterMode('all')}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold text-center cursor-pointer transition-colors ${
                      filterMode === 'all'
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                        : 'bg-white/85 dark:bg-slate-800/90 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    အားလုံး ({questions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterMode('correct')}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold text-center cursor-pointer transition-colors ${
                      filterMode === 'correct'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white/85 dark:bg-slate-800/90 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    ✓ မှန် ({stats.correct})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterMode('wrong')}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold text-center cursor-pointer transition-colors ${
                      filterMode === 'wrong'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'bg-white/85 dark:bg-slate-800/90 text-rose-600 dark:text-rose-300'
                    }`}
                  >
                    ✗ မှား ({stats.wrong})
                  </button>
                  {stats.pendingManualReview > 0 && (
                    <button
                      type="button"
                      onClick={() => setFilterMode('pending')}
                      className={`py-2 px-2 rounded-xl text-[11px] font-bold text-center cursor-pointer transition-colors ${
                        filterMode === 'pending'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'bg-amber-100/90 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      ⏳ စစ်ရန် ({stats.pendingManualReview})
                    </button>
                  )}
                </div>

                {onRetake && (
                  <button
                    type="button"
                    onClick={onRetake}
                    className="w-full py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>ပြန်လည်ဖြေဆိုမည် (Retake)</span>
                  </button>
                )}
              </div>
            ) : null}
          </div>

          {/* Pending Manual Review Banner (for both Student & Teacher) */}
          {!isAnswerKeyOnly && stats.pendingManualReview > 0 && (
            <div className="p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200 min-w-0">
              <PenLine className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0 leading-relaxed">
                <span className="font-extrabold">
                  ⏳ အတိုဖြေမေးခွန်း ({stats.pendingManualReview}) ပုဒ် ဆရာစစ်ဆေးအမှတ်ပေးရန် ကျန်ရှိနေပါသည်။
                </span>{' '}
                <span>
                  {canTeacherGrade
                    ? 'အောက်ပါ အတိုဖြေမေးခွန်းတစ်ပုဒ်ချင်းစီတွင် "✓ မှန်သည် (+၁ မှတ်)" သို့မဟုတ် "✗ မှားသည် (၀ မှတ်)" နှိပ်၍ ချက်ချင်း အမှတ်ပေးနိုင်ပါသည်။'
                    : 'ဆရာမှ စစ်ဆေးအမှတ်ပေးပြီးသည်နှင့် သင်၏ စုစုပေါင်းရမှတ် အလိုအလျောက် ပြောင်းလဲပြသပေးပါမည်။'}
                </span>
              </div>
            </div>
          )}

          {isLoadingReviewKey && !hasAnswerKeyOnClient && (
            <div className="p-3.5 md:p-4 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center gap-2.5 text-xs font-bold text-indigo-800 dark:text-indigo-200 min-w-0">
              <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
              <span className="break-words">အဖြေမှန်စာရင်း (Answer Key) နှင့် ရမှတ်များကို တိုက်ဆိုင်စစ်ဆေးနေပါသည်...</span>
            </div>
          )}

          {filteredQuestions.map(({ q, index, evalItem }) => {
            const isShort = isShortAnswerQuestion(q);

            if (isShort) {
              const studentText = evalItem?.studentTextAnswer ?? liveSubmission?.textAnswers?.[q.id] ?? '';
              const isPendingReview = !isAnswerKeyOnly && Boolean(evalItem?.isPendingManualReview);
              const isCorrect = isAnswerKeyOnly || Boolean(evalItem?.isCorrect);
              const isUnanswered = !isAnswerKeyOnly && studentText.trim().length === 0;
              const manualGrade = liveSubmission?.manualGrades?.[q.id];
              const matchMode = getShortAnswerMatchMode(q);
              const acceptedList = getCleanAcceptedAnswers(q);
              const displayKey = getShortAnswerDisplayKey(q);
              const noteDraft =
                gradeNoteDrafts[q.id] !== undefined
                  ? gradeNoteDrafts[q.id]
                  : manualGrade?.note || '';

              return (
                <div
                  key={q.id}
                  className={`p-3.5 sm:p-5 rounded-2xl border-2 space-y-3 transition-all min-w-0 ${
                    isAnswerKeyOnly
                      ? 'bg-slate-50/70 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                      : isPendingReview
                      ? 'bg-amber-50/55 dark:bg-amber-950/25 border-amber-400 dark:border-amber-700'
                      : isCorrect
                      ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700'
                      : 'bg-rose-50/60 dark:bg-rose-950/30 border-rose-400 dark:border-rose-700'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-3 min-w-0">
                    <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-relaxed min-w-0 break-words">
                      <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-1.5">
                        #{index + 1}.
                      </span>
                      <span className="inline-flex items-center gap-1 mr-1.5 px-2 py-0.5 rounded-md bg-emerald-100/90 dark:bg-emerald-950/80 border border-emerald-300/80 dark:border-emerald-700/80 text-emerald-800 dark:text-emerald-300 text-[10px] font-extrabold align-middle">
                        <PenLine className="w-3 h-3" />
                        အတိုဖြေ
                      </span>
                      {q.question}
                    </div>

                    {!isAnswerKeyOnly && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-start">
                        <span
                          className={`px-2.5 sm:px-3 py-1 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 shadow-xs ${
                            isPendingReview
                              ? 'bg-amber-500 text-slate-950'
                              : isCorrect
                              ? 'bg-emerald-600 text-white'
                              : isUnanswered
                              ? 'bg-slate-600 text-white'
                              : 'bg-rose-600 text-white'
                          }`}
                        >
                          {isPendingReview ? (
                            <span>⏳ ဆရာစစ်ဆေးရန်ကျန်</span>
                          ) : isCorrect ? (
                            <>
                              <Check className="w-3.5 h-3.5 shrink-0" />
                              <span>အဖြေမှန် (+၁ မှတ် / 1 pt)</span>
                            </>
                          ) : isUnanswered ? (
                            <span>မဖြေဆိုခဲ့ပါ (၀ မှတ် / 0 pt)</span>
                          ) : (
                            <>
                              <X className="w-3.5 h-3.5 shrink-0" />
                              <span>အဖြေမှား (၀ မှတ် / 0 pt)</span>
                            </>
                          )}
                        </span>
                        {manualGrade && (
                          <span className="px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10px] font-bold">
                            ဆရာစစ်ပြီး
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Student Written Answer Block */}
                  {!isAnswerKeyOnly && (
                    <div
                      className={`p-3.5 rounded-xl border text-xs space-y-1.5 min-w-0 ${
                        isPendingReview
                          ? 'bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-700'
                          : isCorrect
                          ? 'bg-white dark:bg-slate-900 border-emerald-300 dark:border-emerald-700'
                          : 'bg-white dark:bg-slate-900 border-rose-300 dark:border-rose-700'
                      }`}
                    >
                      <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400">
                        {isViewingOwn ? 'သင်ရေးသားဖြေဆိုခဲ့သော အဖြေ:' : 'ကျောင်းသား ရေးသားဖြေဆိုထားသော အဖြေ:'}
                      </div>
                      <div
                        className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${
                          studentText.trim()
                            ? 'font-bold text-slate-900 dark:text-white'
                            : 'italic text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {studentText.trim() || 'မဖြေဆိုခဲ့ပါ'}
                      </div>
                    </div>
                  )}

                  {/* Accepted Answers & Model Answer Key Block */}
                  <div className="p-3.5 rounded-xl bg-emerald-100/75 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700/80 text-xs space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold text-emerald-900 dark:text-emerald-200 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>
                          {matchMode === 'manual_only'
                            ? 'စံပြအဖြေမှန် (Model Answer)'
                            : 'အဖြေမှန်စာရင်း (Correct / Accepted Answer)'}
                        </span>
                      </span>
                      <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        {matchMode === 'manual_only'
                          ? 'Manual Review'
                          : matchMode === 'keywords'
                            ? 'Keyword Match'
                            : 'Smart Auto-Grade'}
                      </span>
                    </div>

                    {acceptedList.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {acceptedList.map((ans, aIdx) => (
                          <span
                            key={`${ans}-${aIdx}`}
                            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-400/80 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 font-extrabold text-xs break-words"
                          >
                            {ans}
                          </span>
                        ))}
                      </div>
                    )}

                    {q.sampleAnswer &&
                      (!acceptedList.length ||
                        !acceptedList.some(
                          (a) => a.toLowerCase() === q.sampleAnswer?.trim().toLowerCase()
                        )) && (
                        <div className="text-emerald-950 dark:text-emerald-100 font-semibold leading-relaxed whitespace-pre-wrap break-words">
                          {q.sampleAnswer}
                        </div>
                      )}

                    {!displayKey && (
                      <div className="text-emerald-800/80 dark:text-emerald-300/80 italic">
                        စံပြအဖြေ မထည့်သွင်းထားပါ (ဆရာကိုယ်တိုင် ဖတ်ရှုစစ်ဆေးမည်)
                      </div>
                    )}
                  </div>

                  {/* Teacher Remark (visible to both student & teacher) */}
                  {manualGrade?.note && !canTeacherGrade && (
                    <div className="p-3 rounded-xl bg-sky-50/80 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs text-sky-950 dark:text-sky-200 flex items-start gap-2 min-w-0">
                      <MessageSquareText className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 break-words">
                        <span className="font-extrabold">ဆရာ့မှတ်ချက်: </span>
                        <span>{manualGrade.note}</span>
                      </div>
                    </div>
                  )}

                  {/* Instant Teacher Manual Grading & Override Bar */}
                  {canTeacherGrade && (
                    <div className="p-3 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-indigo-200/90 dark:border-indigo-800/70 space-y-2.5 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5">
                          <PenLine className="w-3.5 h-3.5 shrink-0" />
                          <span>ဆရာ အမှတ်စစ်ဆေး / ပြင်ဆင်ရန် (Instant Grade):</span>
                        </span>
                        {gradingSavedQuestionId === q.id && (
                          <span className="text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400">
                            ✓ သိမ်းဆည်းပြီး (Synced)
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleTeacherGradeShortQuestion(q.id, true)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                            manualGrade?.status === 'correct' || (!manualGrade && isCorrect && !isPendingReview)
                              ? 'bg-emerald-600 text-white shadow-xs ring-2 ring-emerald-500/30'
                              : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>မှန်သည် (+၁ မှတ်)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleTeacherGradeShortQuestion(q.id, false)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                            manualGrade?.status === 'wrong' || (!manualGrade && !isCorrect && !isPendingReview)
                              ? 'bg-rose-600 text-white shadow-xs ring-2 ring-rose-500/30'
                              : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700 hover:bg-rose-100'
                          }`}
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>မှားသည် (၀ မှတ်)</span>
                        </button>

                        {manualGrade && matchMode !== 'manual_only' && (
                          <button
                            type="button"
                            onClick={() => handleTeacherGradeShortQuestion(q.id, null)}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-bold cursor-pointer"
                            title="Auto-Grade စနစ်အတိုင်း ပြန်လည်ထားရှိမည်"
                          >
                            Auto ပြန်ထား
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={noteDraft}
                          onChange={(e) =>
                            setGradeNoteDrafts((prev) => ({
                              ...prev,
                              [q.id]: e.target.value,
                            }))
                          }
                          placeholder="ဆရာ့မှတ်ချက် ရေးထည့်ရန် (မထည့်လည်းရပါသည်)..."
                          className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                        />
                        {noteDraft.trim() !== (manualGrade?.note || '').trim() && (
                          <button
                            type="button"
                            onClick={() =>
                              handleTeacherGradeShortQuestion(
                                q.id,
                                manualGrade ? manualGrade.status === 'correct' : isCorrect,
                                noteDraft
                              )
                            }
                            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shrink-0 cursor-pointer"
                          >
                            မှတ်ချက်သိမ်းမည်
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Explanation Box */}
                  {q.explanation && (
                    <div className="p-3 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/60 text-xs text-indigo-950 dark:text-indigo-200 flex items-start gap-2 min-w-0">
                      <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 break-words">
                        <span className="font-extrabold">ရှင်းလင်းချက်: </span>
                        <span>{q.explanation}</span>
                      </div>
                    </div>
                  )}
                </div>
              );
            }

            const selectedOption = !isAnswerKeyOnly
              ? getStudentAnswerForQuestion(liveSubmission, q, index)
              : undefined;
            const correctOption = getQuestionCorrectIndex(q) ?? 0;
            const isCorrect =
              isAnswerKeyOnly ||
              (selectedOption !== undefined && selectedOption === correctOption);
            const isUnanswered = !isAnswerKeyOnly && selectedOption === undefined;

            const studentChosenLabel =
              selectedOption !== undefined
                ? `${OPTION_LABELS[selectedOption] || selectedOption + 1}) ${q.options[selectedOption] ?? ''}`
                : 'မဖြေဆိုခဲ့ပါ';
            const correctAnswerLabel = `${OPTION_LABELS[correctOption] || correctOption + 1}) ${
              q.options[correctOption] ?? ''
            }`;

            return (
              <div
                key={q.id}
                className={`p-3.5 sm:p-5 rounded-2xl border-2 space-y-3 transition-all min-w-0 ${
                  isAnswerKeyOnly
                    ? 'bg-slate-50/70 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                    : isCorrect
                    ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700'
                    : 'bg-rose-50/60 dark:bg-rose-950/30 border-rose-400 dark:border-rose-700'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-3 min-w-0">
                  <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-relaxed min-w-0 break-words">
                    <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-1.5">
                      #{index + 1}.
                    </span>
                    {q.question}
                  </div>

                  {!isAnswerKeyOnly && (
                    <span
                      className={`px-2.5 sm:px-3 py-1 rounded-full text-[11px] font-extrabold shrink-0 self-start inline-flex items-center gap-1 shadow-xs ${
                        isCorrect
                          ? 'bg-emerald-600 text-white'
                          : isUnanswered
                          ? 'bg-slate-600 text-white'
                          : 'bg-rose-600 text-white'
                      }`}
                    >
                      {isCorrect ? (
                        <>
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>အဖြေမှန် (+၁ မှတ် / 1 pt)</span>
                        </>
                      ) : isUnanswered ? (
                        <span>မဖြေဆိုခဲ့ပါ (၀ မှတ် / 0 pt)</span>
                      ) : (
                        <>
                          <X className="w-3.5 h-3.5 shrink-0" />
                          <span>အဖြေမှား (၀ မှတ် / 0 pt)</span>
                        </>
                      )}
                    </span>
                  )}
                </div>

                {/* Options with Clear GREEN for Correct Answer & RED for Wrong Student Answer */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
                  {q.options.map((opt, oIdx) => {
                    const isRightAnswer = oIdx === correctOption;
                    const isStudentPicked = !isAnswerKeyOnly && selectedOption === oIdx;

                    let cardStyle =
                      'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300';
                    if (isStudentPicked && isRightAnswer) {
                      // Student picked the CORRECT option -> Vibrant GREEN
                      cardStyle =
                        'bg-emerald-100/95 dark:bg-emerald-950/90 border-2 border-emerald-500 text-emerald-950 dark:text-emerald-100 font-bold ring-2 ring-emerald-500/30';
                    } else if (isStudentPicked && !isRightAnswer) {
                      // Student picked a WRONG option -> Vibrant RED
                      cardStyle =
                        'bg-rose-100/95 dark:bg-rose-950/90 border-2 border-rose-500 text-rose-950 dark:text-rose-100 font-bold ring-2 ring-rose-500/30';
                    } else if (isRightAnswer) {
                      // The true CORRECT option (when student picked wrong or unanswered) -> Vibrant GREEN
                      cardStyle =
                        'bg-emerald-100/95 dark:bg-emerald-950/85 border-2 border-emerald-500 text-emerald-950 dark:text-emerald-100 font-bold';
                    }

                    return (
                      <div
                        key={oIdx}
                        className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-2 min-w-0 ${cardStyle}`}
                      >
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <span
                            className={`w-6 h-6 rounded-lg font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                              isRightAnswer
                                ? 'bg-emerald-600 text-white'
                                : isStudentPicked
                                ? 'bg-rose-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {OPTION_LABELS[oIdx] || oIdx + 1}
                          </span>
                          <span className="leading-relaxed break-words min-w-0 pt-0.5">{opt}</span>
                        </div>

                        {(isStudentPicked || isRightAnswer) && (
                          <div className="flex flex-col items-start sm:items-end gap-1 shrink-0 pl-8 sm:pl-0">
                            {isStudentPicked && isRightAnswer && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-extrabold shadow-xs break-words">
                                ✓ သင်ရွေးချယ်ခဲ့သော အဖြေမှန် (+၁ မှတ်)
                              </span>
                            )}
                            {isStudentPicked && !isRightAnswer && (
                              <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-extrabold shadow-xs break-words">
                                ✗ သင်ဖြေဆိုခဲ့သော အဖြေမှား (၀ မှတ်)
                              </span>
                            )}
                            {!isStudentPicked && isRightAnswer && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-extrabold shadow-xs break-words">
                                ✓ အဖြေမှန် (Correct Answer)
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Clear Summary Callout: Confirm Correct Answer OR Show Wrong Answer vs True Correct Answer */}
                {!isAnswerKeyOnly && (
                  isCorrect ? (
                    <div className="p-3 rounded-xl bg-emerald-100/80 dark:bg-emerald-950/60 border border-emerald-400 dark:border-emerald-700 text-xs text-emerald-950 dark:text-emerald-200 flex items-start sm:items-center justify-between gap-2 font-bold min-w-0">
                      <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                        <span className="break-words min-w-0">
                          ✓ သင်ဖြေဆိုခဲ့သောအဖြေ မှန်ကန်ပါသည် ({correctAnswerLabel}) — ၁ မှတ် (+1 Point) ရရှိပါသည်။
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-mono text-[11px] font-black shrink-0">
                        +1 မှတ်
                      </span>
                    </div>
                  ) : (
                    <div className="p-3 sm:p-3.5 rounded-xl bg-white/95 dark:bg-slate-900/90 border-2 border-rose-300 dark:border-rose-800 text-xs space-y-2 shadow-xs min-w-0">
                      <div className="flex items-start gap-2 text-rose-700 dark:text-rose-300 font-bold min-w-0">
                        <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <div className="min-w-0 break-words">
                          <span className="font-extrabold">သင်ဖြေဆိုခဲ့သော အဖြေမှား: </span>
                          <span className="underline decoration-rose-500">{studentChosenLabel}</span>
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-mono text-[10px] font-black inline-block">
                            ၀ မှတ် (0 Point)
                          </span>
                        </div>
                      </div>
                      <div className="flex items-start gap-2 text-emerald-800 dark:text-emerald-300 font-bold pt-1.5 border-t border-slate-200 dark:border-slate-800 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div className="min-w-0 break-words">
                          <span className="font-extrabold">အဖြေမှန် (Correct Answer): </span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-200 border border-emerald-400 dark:border-emerald-700 font-extrabold inline-block break-words">
                            {correctAnswerLabel}
                          </span>
                        </div>
                      </div>
                    </div>
                  )
                )}

                {/* Explanation Box */}
                {q.explanation && (
                  <div className="p-3 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/60 text-xs text-indigo-950 dark:text-indigo-200 flex items-start gap-2 min-w-0">
                    <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                    <div className="min-w-0 break-words">
                      <span className="font-extrabold">ရှင်းလင်းချက်: </span>
                      <span>{q.explanation}</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Tablet & Desktop Footer (>= 768px — preserved identically) */}
        <div className="hidden md:flex px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 items-center justify-between gap-2 shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            စုစုပေါင်း မေးခွန်း ({questions.length}) ပုဒ် · ၁ ပုဒ်မှန် = ၁ မှတ် (စုစုပေါင်း {questions.length} မှတ်) · အောင်မှတ် {quiz.passingScore}%
          </span>
          <div className="flex items-center gap-2">
            {onRetake && (
              <button
                type="button"
                onClick={onRetake}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>ပြန်လည်ဖြေဆိုမည်</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-extrabold cursor-pointer"
            >
              ပိတ်မည် (Close)
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

/* ============================================================================
 * 3. TEACHER LIVE SCOREBOARD & STUDENT ANSWER INSPECTOR MODAL
 * ============================================================================ */
const TeacherQuizScoreboardModal: React.FC<{
  quiz: Quiz;
  course: Course;
  enrolledStudents: User[];
  currentUser: User;
  onClose: () => void;
  onInspectStudentSubmission: (sub: QuizSubmission, orderedSubmissions: QuizSubmission[]) => void;
  onDataChanged: () => void;
}> = ({
  quiz,
  course,
  enrolledStudents,
  currentUser,
  onClose,
  onInspectStudentSubmission,
  onDataChanged,
}) => {
  const [search, setSearch] = useState('');
  const [tabFilter, setTabFilter] = useState<
    'all' | 'submitted' | 'pending' | 'passed' | 'failed' | 'needs_review'
  >('all');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [localTick, setLocalTick] = useState(0);

  // Always read the latest persisted quiz so "+ Add to Answer Key" in Grading Studio updates scores live
  const liveQuiz = useMemo(
    () => ClassroomDB.getQuizzes(course.id).find((q) => q.id === quiz.id) || quiz,
    [course.id, quiz, localTick]
  );

  const cleanQuestions = useMemo(
    () => (liveQuiz.questions || []).filter((q) => q && q.id !== '__quiz_meta__'),
    [liveQuiz.questions]
  );

  const [analyticsTab, setAnalyticsTab] = useState<
    'summary' | 'grade_short' | 'questions' | 'individual'
  >(() => {
    const initialQs = (quiz.questions || []).filter((q) => q && q.id !== '__quiz_meta__');
    const hasShort = initialQs.some((q) => isShortAnswerQuestion(q));
    if (!hasShort) return 'summary';
    const initialSubs = ClassroomDB.getAllQuizSubmissionsForQuiz(quiz.id);
    const hasPending = initialSubs.some((sub) => {
      const ev = evaluateQuizSubmission({
        questions: initialQs,
        answers: sub.answers,
        textAnswers: sub.textAnswers,
        manualGrades: sub.manualGrades,
        passingScore: quiz.passingScore,
      });
      return ev.pendingManualReviewCount > 0;
    });
    return hasPending ? 'grade_short' : 'summary';
  });

  // Pull fresh submissions when teacher opens scoreboard & listen for live student submissions
  useEffect(() => {
    let mounted = true;
    ClassroomDB.syncQuizzesFromCloud(true, quiz.id).then((changed) => {
      if (mounted && changed) {
        setLocalTick((t) => t + 1);
        onDataChanged();
      }
    });
    const handleRealtimeSync = () => {
      if (mounted) {
        setLocalTick((t) => t + 1);
        onDataChanged();
      }
    };
    window.addEventListener('classroom-realtime-sync', handleRealtimeSync);
    window.addEventListener('quiz-realtime-updated', handleRealtimeSync);
    return () => {
      mounted = false;
      window.removeEventListener('classroom-realtime-sync', handleRealtimeSync);
      window.removeEventListener('quiz-realtime-updated', handleRealtimeSync);
    };
  }, [quiz.id]);

  const submissions = useMemo(
    () => ClassroomDB.getAllQuizSubmissionsForQuiz(quiz.id),
    [quiz.id, localTick]
  );

  const subByStudentId = useMemo(() => {
    const map = new Map<string, QuizSubmission>();
    submissions.forEach((s) => map.set(s.studentId, s));
    return map;
  }, [submissions]);

  // Combine enrolled students + any extra students who submitted
  const rows = useMemo(() => {
    const studentMap = new Map<string, { user?: User; submission?: QuizSubmission }>();
    enrolledStudents.forEach((st) => {
      studentMap.set(st.id, { user: st, submission: subByStudentId.get(st.id) });
    });
    submissions.forEach((sub) => {
      if (!studentMap.has(sub.studentId)) {
        studentMap.set(sub.studentId, { submission: sub });
      }
    });

    const hasKey = cleanQuestions.some(
      (q) => isShortAnswerQuestion(q) || typeof getQuestionCorrectIndex(q) === 'number'
    );

    const list = Array.from(studentMap.entries()).map(([studentId, item]) => {
      const name = item.user?.name || item.submission?.studentName || 'Student';
      const username = item.user?.username || item.submission?.studentUsername || '';
      const sub = item.submission;
      const evaluated =
        sub && hasKey && cleanQuestions.length > 0
          ? evaluateQuizSubmission({
              questions: cleanQuestions,
              answers: sub.answers,
              textAnswers: sub.textAnswers,
              manualGrades: sub.manualGrades,
              passingScore: quiz.passingScore,
            })
          : undefined;
      const correctCount = sub
        ? evaluated
          ? evaluated.correctCount
          : typeof sub.correctCount === 'number'
          ? sub.correctCount
          : 0
        : 0;
      const score = sub ? (evaluated ? evaluated.score : sub.score) : 0;
      const passed = sub ? (evaluated ? evaluated.passed : sub.passed) : false;
      const pendingManualReviewCount = sub
        ? evaluated
          ? evaluated.pendingManualReviewCount
          : sub.pendingManualReviewCount || 0
        : 0;

      return {
        studentId,
        name,
        username,
        submission: sub,
        correctCount,
        score,
        passed,
        pendingManualReviewCount,
      };
    });

    return list.sort((a, b) => {
      if (a.submission && !b.submission) return -1;
      if (!a.submission && b.submission) return 1;
      if (a.submission && b.submission) {
        if (b.score !== a.score) {
          return b.score - a.score;
        }
      }
      return a.name.localeCompare(b.name);
    });
  }, [enrolledStudents, subByStudentId, submissions, cleanQuestions, quiz.passingScore]);

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (tabFilter === 'submitted' && !r.submission) return false;
      if (tabFilter === 'pending' && r.submission) return false;
      if (tabFilter === 'passed' && (!r.submission || !r.passed)) return false;
      if (tabFilter === 'failed' && (!r.submission || r.passed)) return false;
      if (tabFilter === 'needs_review' && r.pendingManualReviewCount <= 0) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return r.name.toLowerCase().includes(q) || r.username.toLowerCase().includes(q);
      }
      return true;
    });
  }, [rows, tabFilter, search]);

  const handleRefreshCloud = async () => {
    setIsRefreshing(true);
    try {
      await ClassroomDB.syncQuizzesFromCloud(true, quiz.id);
      setLocalTick((t) => t + 1);
      onDataChanged();
    } finally {
      setIsRefreshing(false);
    }
  };

  const hasShortQuestions = useMemo(
    () => cleanQuestions.some((q) => isShortAnswerQuestion(q)),
    [cleanQuestions]
  );

  const handleExportCSV = () => {
    const escapeCsvCell = (raw: string | number): string => {
      const str = String(raw ?? '');
      // Neutralize spreadsheet formula injection (=, +, -, @) while preserving numbers/dashes
      const safe =
        /^[=+@]/.test(str) || (/^-/.test(str) && str.length > 1 && !/^-\d/.test(str))
          ? `'${str}`
          : str;
      return `"${safe.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    };

    const shortQuestionEntries = cleanQuestions
      .map((q, idx) => ({ q, idx }))
      .filter(({ q }) => isShortAnswerQuestion(q));

    const headers = [
      'No',
      'Student Name',
      'Username',
      'Status',
      'Score (%)',
      `Correct (/${cleanQuestions.length})`,
      'Result',
      ...(hasShortQuestions ? ['Pending Manual Review'] : []),
      'Submitted At',
      ...shortQuestionEntries.flatMap(({ q, idx }) => {
        const snippet = q.question.replace(/\s+/g, ' ').trim().slice(0, 40);
        return [`Q${idx + 1}: ${snippet}`, `Q${idx + 1} Grade`];
      }),
    ].map((h) => escapeCsvCell(h));

    const csvRows = rows.map((r, idx) => {
      const evalSummary =
        r.submission && cleanQuestions.length > 0
          ? evaluateQuizSubmission({
              questions: cleanQuestions,
              answers: r.submission.answers,
              textAnswers: r.submission.textAnswers,
              manualGrades: r.submission.manualGrades,
              passingScore: liveQuiz.passingScore,
            })
          : undefined;

      const statusLabel = r.submission
        ? r.passed
          ? 'PASS'
          : r.pendingManualReviewCount > 0
          ? 'PENDING REVIEW'
          : 'FAIL'
        : '-';

      const shortAnswerCols = shortQuestionEntries.flatMap(({ q, idx: qIdx }) => {
        if (!r.submission) return [escapeCsvCell('-'), escapeCsvCell('-')];
        const written = getStudentTextAnswerForQuestion(r.submission.textAnswers, q, qIdx).trim();
        const perQ = evalSummary?.perQuestion[qIdx];
        const gradeLabel = !perQ || !perQ.isAnswered
          ? 'မဖြေ'
          : perQ.isPendingManualReview
          ? 'စစ်ရန်ကျန်'
          : perQ.isCorrect
          ? 'မှန် (+1)'
          : 'မှား (0)';
        return [escapeCsvCell(written || '—'), escapeCsvCell(gradeLabel)];
      });

      return [
        idx + 1,
        escapeCsvCell(r.name),
        escapeCsvCell(r.username),
        escapeCsvCell(r.submission ? 'Submitted' : 'Not Submitted'),
        escapeCsvCell(
          r.submission
            ? r.pendingManualReviewCount > 0 && !r.passed
              ? `${r.score}% (Pending)`
              : `${r.score}%`
            : '-'
        ),
        escapeCsvCell(r.submission ? `${r.correctCount}/${cleanQuestions.length}` : '-'),
        escapeCsvCell(statusLabel),
        ...(hasShortQuestions
          ? [escapeCsvCell(r.submission ? `${r.pendingManualReviewCount}` : '-')]
          : []),
        escapeCsvCell(r.submission ? r.submission.submittedAt : '-'),
        ...shortAnswerCols,
      ];
    });

    const csvContent =
      '\uFEFF' + [headers.join(','), ...csvRows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${course.code}_${liveQuiz.title.slice(0, 25)}_Scores.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const submittedCount = rows.filter((r) => Boolean(r.submission)).length;
  const pendingCount = rows.length - submittedCount;
  const passedCount = rows.filter((r) => r.submission && r.passed).length;
  const failedCount = submittedCount - passedCount;
  const needsReviewCount = rows.filter((r) => r.pendingManualReviewCount > 0).length;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-5xl max-h-[94dvh] bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <div className="text-[11px] font-extrabold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">
              📊 ဆရာသုံး အမှတ်စာရင်းနှင့် အဖြေလွှာ စစ်ဆေးရေး (Teacher Scoreboard)
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
              {quiz.title} ({cleanQuestions.length} ပုဒ် · အောင်မှတ် {quiz.passingScore}%)
            </h3>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefreshCloud}
              disabled={isRefreshing}
              className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-indigo-600' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Excel (CSV) ထုတ်မည်</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold cursor-pointer"
            >
              ✕ ပိတ်မည်
            </button>
          </div>
        </div>

        {/* Scoreboard Tab Switcher (Includes By-Question Batch Grading Studio for Short Questions) */}
        <div className="no-scrollbar px-4 sm:px-6 pt-2 bg-slate-50/90 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setAnalyticsTab('summary')}
            className={`px-3.5 py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              analyticsTab === 'summary'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            <span>ခြုံငုံသုံးသပ်ချက် (Summary)</span>
          </button>
          {hasShortQuestions && (
            <button
              type="button"
              onClick={() => setAnalyticsTab('grade_short')}
              className={`px-3.5 py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                analyticsTab === 'grade_short'
                  ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <PenLine className="w-4 h-4" />
              <span>အတိုဖြေစစ်ဆေးရန် (Grade Short)</span>
              {needsReviewCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-white font-mono text-[10px] font-extrabold tabular-nums">
                  {needsReviewCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setAnalyticsTab('questions')}
            className={`px-3.5 py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              analyticsTab === 'questions'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <ListChecks className="w-4 h-4" />
            <span>မေးခွန်းအလိုက် (Question Analysis)</span>
          </button>
          <button
            type="button"
            onClick={() => setAnalyticsTab('individual')}
            className={`px-3.5 py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              analyticsTab === 'individual'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>တစ်ဦးချင်းစာရင်း (Individual · {submittedCount})</span>
          </button>
        </div>

        {/* Tab 1: Summary Analytics */}
        {analyticsTab === 'summary' && (
          <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-slate-50/50 dark:bg-slate-950/30">
            <ExamSummaryTab
              quiz={liveQuiz}
              cleanQuestions={cleanQuestions}
              submissions={submissions}
              enrolledStudents={enrolledStudents}
            />
          </div>
        )}

        {/* Tab 1b: By-Question Batch Grading Studio (Short Questions) */}
        {analyticsTab === 'grade_short' && hasShortQuestions && (
          <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-slate-50/50 dark:bg-slate-950/30">
            <ShortQuestionGradingStudio
              quiz={liveQuiz}
              cleanQuestions={cleanQuestions}
              submissions={submissions}
              currentUser={currentUser}
              onGraded={() => {
                setLocalTick((t) => t + 1);
                onDataChanged();
              }}
            />
          </div>
        )}

        {/* Tab 2: Question-by-Question Analysis */}
        {analyticsTab === 'questions' && (
          <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-slate-50/50 dark:bg-slate-950/30">
            <ExamQuestionAnalysisTab
              cleanQuestions={cleanQuestions}
              submissions={submissions}
            />
          </div>
        )}

        {/* Tab 3: Individual Student Submissions */}
        {analyticsTab === 'individual' && (
          <>
            {/* Filter & Search Bar */}
            <div className="px-4 sm:px-6 py-3 bg-slate-100/70 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTabFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    tabFilter === 'all'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  အားလုံး ({rows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTabFilter('submitted')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    tabFilter === 'submitted'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  ဖြေဆိုပြီး ({submittedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setTabFilter('pending')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    tabFilter === 'pending'
                      ? 'bg-amber-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  မဖြေရသေးသူ ({pendingCount})
                </button>
                <button
                  type="button"
                  onClick={() => setTabFilter('passed')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    tabFilter === 'passed'
                      ? 'bg-teal-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  အောင်မြင်သူ ({passedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setTabFilter('failed')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    tabFilter === 'failed'
                      ? 'bg-rose-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-300'
                  }`}
                >
                  ကျရှုံးသူ ({failedCount})
                </button>
                {needsReviewCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setTabFilter('needs_review')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1 ${
                      tabFilter === 'needs_review'
                        ? 'bg-amber-600 text-white'
                        : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700'
                    }`}
                  >
                    <PenLine className="w-3 h-3" />
                    <span>စစ်ရန်ကျန် ({needsReviewCount})</span>
                  </button>
                )}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ကျောင်းသားအမည် ရှာရန်..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Student Score List */}
            <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-2.5">
              {filteredRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  ရှာဖွေမှုနှင့် ကိုက်ညီသော ကျောင်းသားစာရင်း မရှိပါ။
                </div>
              ) : (
                (() => {
                  const orderedSubmitted = filteredRows
                    .map((r) => r.submission)
                    .filter((s): s is QuizSubmission => Boolean(s));
                  return filteredRows.map((row, idx) => {
                    const sub = row.submission;
                    return (
                      <div
                        key={row.studentId}
                        className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-7 h-7 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-mono text-xs font-extrabold flex items-center justify-center shrink-0">
                            #{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                              {row.name}{' '}
                              {row.username && (
                                <span className="text-[11px] font-mono font-normal text-slate-500">
                                  (@{row.username})
                                </span>
                              )}
                            </div>
                            {sub ? (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                {sub.startedAtMmt ? `စနှိပ်ချိန်: ${sub.startedAtMmt} · ` : ''}
                                အပ်နှံချိန်: {sub.submittedAt}{' '}
                                {sub.timeSpentSeconds
                                  ? `· ကြာချိန် ${formatDurationSeconds(sub.timeSpentSeconds)}`
                                  : ''}
                                {sub.autoSubmittedOnTimeout ? ' · (⏰ အချိန်ပြည့် Auto-Closed)' : ''}
                              </div>
                            ) : (
                              <div className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                                ⏳ မဖြေဆိုရသေးပါ
                              </div>
                            )}
                          </div>
                        </div>

                        {sub ? (
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {row.pendingManualReviewCount > 0 && (
                              <span className="px-2.5 py-1 rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[11px] font-extrabold inline-flex items-center gap-1 tabular-nums">
                                <PenLine className="w-3 h-3" />
                                <span>စစ်ရန် {row.pendingManualReviewCount} ပုဒ်</span>
                              </span>
                            )}
                            <span
                              className={`px-3 py-1 rounded-xl font-mono text-xs font-extrabold tabular-nums ${
                                row.passed
                                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
                                  : row.pendingManualReviewCount > 0
                                  ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700'
                                  : 'bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700'
                              }`}
                            >
                              {row.pendingManualReviewCount > 0 && !row.passed
                                ? `${row.correctCount}/${cleanQuestions.length} မှတ် · စစ်ဆေးနေဆဲ`
                                : `${row.correctCount}/${cleanQuestions.length} မှတ် · (${row.score}%) · ${
                                    row.passed ? 'PASS' : 'FAIL'
                                  }`}
                            </span>

                            <button
                              type="button"
                              onClick={() => onInspectStudentSubmission(sub, orderedSubmitted)}
                              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>
                                {row.pendingManualReviewCount > 0
                                  ? 'အဖြေလွှာစစ်ဆေးမည်'
                                  : 'အဖြေလွှာကြည့်ရန်'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                ClassroomDB.resetStudentQuizSubmission(
                                  quiz.id,
                                  row.studentId,
                                  currentUser
                                );
                                setLocalTick((t) => t + 1);
                                onDataChanged();
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-rose-100 text-slate-600 dark:text-slate-300 hover:text-rose-600 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              title="ဤကျောင်းသားအား ပြန်လည်ဖြေဆိုခွင့်ပြုရန် (Reset Attempt)"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>ပြန်ဖြေခွင့်ပြုမည်</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs font-mono text-slate-400">Pending</span>
                        )}
                      </div>
                    );
                  });
                })()
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 4. INTERACTIVE 3D FLASHCARDS PRACTICE MODAL (0% Supabase Usage)
 * ============================================================================ */
const FlashcardsPracticeModal: React.FC<{
  quiz: Quiz;
  onClose: () => void;
}> = ({ quiz, onClose }) => {
  const questions = useMemo(
    () => (quiz.questions || []).filter((q) => q && q.id !== '__quiz_meta__'),
    [quiz.questions]
  );
  const [cardIndex, setCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [masteredIds, setMasteredIds] = useState<Set<string>>(new Set());

  if (questions.length === 0) return null;
  const currentCard = questions[cardIndex] || questions[0];
  const isCurrentCardShort = isShortAnswerQuestion(currentCard);
  const currentCardAccepted = isCurrentCardShort ? getCleanAcceptedAnswers(currentCard) : [];
  const correctAnswerText = isCurrentCardShort
    ? getShortAnswerDisplayKey(currentCard) || 'စံပြအဖြေမထည့်သွင်းထားပါ'
    : currentCard.options[currentCard.correctIndex] || '';

  const speakText = (text: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'en-US';
      utter.rate = 0.92;
      window.speechSynthesis.speak(utter);
    }
  };

  const toggleMastered = () => {
    setMasteredIds((prev) => {
      const next = new Set(prev);
      if (next.has(currentCard.id)) next.delete(currentCard.id);
      else next.add(currentCard.id);
      return next;
    });
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-[11px] font-extrabold text-purple-600 dark:text-purple-400 uppercase tracking-wider flex items-center gap-1">
              <Layers className="w-3.5 h-3.5" />
              <span>🃏 Flashcards ကတ်ပြားလှန် လေ့ကျင့်ခန်း ({cardIndex + 1}/{questions.length})</span>
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate mt-0.5">
              {quiz.title}
            </h3>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold">
              ✓ ရပြီ: {masteredIds.size}/{questions.length}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1.5 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
            >
              ✕ ပိတ်မည်
            </button>
          </div>
        </div>

        {/* Interactive Flip Card */}
        <div
          onClick={() => setIsFlipped((f) => !f)}
          className={`min-h-[260px] sm:min-h-[300px] p-5 sm:p-7 rounded-3xl border-2 cursor-pointer transition-all flex flex-col justify-between select-none ${
            isFlipped
              ? 'bg-emerald-50/90 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-600'
              : 'bg-slate-50 dark:bg-slate-800/80 border-indigo-200 dark:border-indigo-800 hover:border-indigo-400'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-bold">
            <span
              className={`px-2.5 py-1 rounded-lg ${
                isFlipped
                  ? 'bg-emerald-600 text-white'
                  : 'bg-indigo-600 text-white'
              }`}
            >
              {isFlipped
                ? '✓ အဖြေမှန် (Answer Side)'
                : isCurrentCardShort
                  ? '✍️ အတိုဖြေမေးခွန်း (Short Question)'
                  : '❓ မေးခွန်း (Question Side)'}
            </span>

            <button
              type="button"
              onClick={(e) =>
                speakText(isFlipped ? correctAnswerText : currentCard.question, e)
              }
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 flex items-center gap-1 text-[11px] font-bold cursor-pointer"
              title="အသံထွက် နားထောင်ရန်"
            >
              <Volume2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Listen</span>
            </button>
          </div>

          {!isFlipped ? (
            <div className="my-auto py-4 space-y-4">
              <p className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-relaxed text-center whitespace-pre-line">
                {currentCard.question}
              </p>
              {isCurrentCardShort ? (
                <div className="max-w-md mx-auto px-4 py-3 rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-dashed border-emerald-300 dark:border-emerald-700 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
                  အဖြေကို စိတ်ထဲတွင် စဉ်းစားပြီး ကတ်ပြားကို နှိပ်၍ စံပြအဖြေမှန်နှင့် တိုက်ဆိုင်ကြည့်ပါ
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                  {currentCard.options.map((opt, idx) => (
                    <div
                      key={idx}
                      className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      <span className="font-mono font-extrabold text-indigo-600 dark:text-indigo-400 mr-1.5">
                        {OPTION_LABELS[idx]})
                      </span>
                      {opt}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="my-auto py-4 space-y-3 text-center">
              <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase">
                {isCurrentCardShort ? 'စံပြအဖြေမှန် (Model Answer)' : 'အဖြေမှန် (Correct Answer)'}
              </div>
              <div className="text-lg sm:text-xl font-black text-emerald-900 dark:text-emerald-100 whitespace-pre-wrap break-words">
                {isCurrentCardShort
                  ? correctAnswerText
                  : `${OPTION_LABELS[currentCard.correctIndex]}) ${correctAnswerText}`}
              </div>
              {isCurrentCardShort && currentCardAccepted.length > 1 && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                  {currentCardAccepted.map((ans, aIdx) => (
                    <span
                      key={aIdx}
                      className="px-2.5 py-0.5 rounded-lg bg-white/90 dark:bg-slate-900/80 border border-emerald-300 dark:border-emerald-700 text-[11px] font-bold text-emerald-800 dark:text-emerald-200"
                    >
                      {ans}
                    </span>
                  ))}
                </div>
              )}
              {currentCard.explanation && (
                <div className="p-3 rounded-2xl bg-white/90 dark:bg-slate-900/80 border border-emerald-200 dark:border-emerald-800 text-xs text-slate-700 dark:text-slate-200 max-w-lg mx-auto leading-relaxed">
                  <strong>💡 ရှင်းလင်းချက်:</strong> {currentCard.explanation}
                </div>
              )}
            </div>
          )}

          <div className="text-center text-[11px] font-bold text-slate-400 dark:text-slate-500">
            👆 ကတ်ပြားကို နှိပ်၍ {isFlipped ? 'မေးခွန်းဘက်သို့' : 'အဖြေမှန်ဘက်သို့'} လှန်ကြည့်ပါ
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={cardIndex === 0}
            onClick={() => {
              setIsFlipped(false);
              setCardIndex((i) => Math.max(0, i - 1));
            }}
            className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>ရှေ့ကတ်ပြား</span>
          </button>

          <button
            type="button"
            onClick={toggleMastered}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer flex items-center gap-1.5 ${
              masteredIds.has(currentCard.id)
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{masteredIds.has(currentCard.id) ? '✓ မှတ်မိပြီ (Mastered)' : 'မှတ်မိပြီဟု မှတ်သားမည်'}</span>
          </button>

          <button
            type="button"
            disabled={cardIndex >= questions.length - 1}
            onClick={() => {
              setIsFlipped(false);
              setCardIndex((i) => Math.min(questions.length - 1, i + 1));
            }}
            className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold disabled:opacity-40 flex items-center gap-1 cursor-pointer"
          >
            <span>နောက်ကတ်ပြား</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 5. TEACHER CREATE / EDIT QUIZ & EXAM MODAL (Visual Builder + Smart Paste)
 * ============================================================================ */
const QuizEditorModal: React.FC<{
  course: Course;
  currentUser: User;
  initialQuiz?: Quiz;
  onClose: () => void;
  onSaved: () => void;
}> = ({ course, currentUser, initialQuiz, onClose, onSaved }) => {
  const draftKey = useMemo(
    () => getDraftStorageKey(course.id, initialQuiz ? 'edit' : 'exam_new', initialQuiz?.id),
    [course.id, initialQuiz]
  );

  const baselineValues = useMemo(() => {
    const tzMode: 'MMT' | 'LOCAL' = initialQuiz?.timezoneMode === 'LOCAL' ? 'LOCAL' : 'MMT';
    const existingQs = (initialQuiz?.questions || []).filter(
      (q) => q && q.id !== '__quiz_meta__'
    );
    const defaultQuestions: QuizQuestion[] =
      existingQs.length > 0
        ? existingQs
        : [
            {
              id: 'q-initial-1',
              question: '',
              options: ['', '', '', ''],
              correctIndex: 0,
              explanation: '',
            },
          ];

    return {
      title: initialQuiz?.title || '',
      description:
        initialQuiz?.description ||
        'မေးခွန်းအားလုံးကို သေချာဖတ်ရှုပြီး အမှန်ဆုံးအဖြေကို ရွေးချယ်ဖြေဆိုပါ။ ဖြေဆိုပြီးသည်နှင့် ရမှတ်နှင့် အဖြေမှန်များကို ချက်ချင်း ကြည့်ရှုနိုင်ပါသည်။',
      mode: (initialQuiz?.mode || 'exam') as 'exam' | 'practice',
      durationMinutes: initialQuiz?.durationMinutes || 20,
      passingScore: initialQuiz?.passingScore || 60,
      enableFlashcards: initialQuiz?.enableFlashcards !== false,
      shuffleQuestions: initialQuiz ? Boolean(initialQuiz.shuffleQuestions) : true,
      shuffleOptions: initialQuiz ? Boolean(initialQuiz.shuffleOptions) : true,
      isOpen: initialQuiz?.isOpen !== false,
      timezoneMode: tzMode,
      scheduledOpenAt: toDatetimeLocalInputValue(initialQuiz?.scheduledOpenAt, tzMode),
      scheduledCloseAt: toDatetimeLocalInputValue(initialQuiz?.scheduledCloseAt, tzMode),
      questions: defaultQuestions,
      bulkText: '',
    };
  }, [initialQuiz]);

  const initialRestored = useMemo(
    () => readDraft<typeof baselineValues>(draftKey),
    [draftKey]
  );

  const [title, setTitle] = useState(initialRestored?.data.title ?? baselineValues.title);
  const [description, setDescription] = useState(
    initialRestored?.data.description ?? baselineValues.description
  );
  const [mode, setMode] = useState<'exam' | 'practice'>(
    initialRestored?.data.mode ?? baselineValues.mode
  );
  const [durationMinutes, setDurationMinutes] = useState(
    initialRestored?.data.durationMinutes ?? baselineValues.durationMinutes
  );
  const [passingScore, setPassingScore] = useState(
    initialRestored?.data.passingScore ?? baselineValues.passingScore
  );
  const [enableFlashcards, setEnableFlashcards] = useState(
    initialRestored?.data.enableFlashcards ?? baselineValues.enableFlashcards
  );
  const [shuffleQuestions, setShuffleQuestions] = useState<boolean>(
    initialRestored?.data.shuffleQuestions ?? baselineValues.shuffleQuestions
  );
  const [shuffleOptions, setShuffleOptions] = useState<boolean>(
    initialRestored?.data.shuffleOptions ?? baselineValues.shuffleOptions
  );
  const [isOpen, setIsOpen] = useState<boolean>(
    initialRestored?.data.isOpen ?? baselineValues.isOpen
  );
  const [timezoneMode, setTimezoneMode] = useState<'MMT' | 'LOCAL'>(
    initialRestored?.data.timezoneMode ?? baselineValues.timezoneMode
  );
  const [scheduledOpenAt, setScheduledOpenAt] = useState<string>(
    initialRestored?.data.scheduledOpenAt ?? baselineValues.scheduledOpenAt
  );
  const [scheduledCloseAt, setScheduledCloseAt] = useState<string>(
    initialRestored?.data.scheduledCloseAt ?? baselineValues.scheduledCloseAt
  );
  const [liveClockMs, setLiveClockMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setLiveClockMs(Date.now()), 1_000);
    return () => clearInterval(t);
  }, []);

  const [inputTab, setInputTab] = useState<'builder' | 'bulk' | 'bank'>('builder');
  const [bulkText, setBulkText] = useState(
    initialRestored?.data.bulkText ?? baselineValues.bulkText
  );
  const [bulkShortMode, setBulkShortMode] = useState(false);
  const [bankSearch, setBankSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shortAnswerInputMap, setShortAnswerInputMap] = useState<Record<string, string>>({});
  const [testAnswerMap, setTestAnswerMap] = useState<Record<string, string>>({});
  const [restoredDraftSavedAt, setRestoredDraftSavedAt] = useState<string | null>(
    initialRestored?.savedAt ?? null
  );
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);

  const allBankQuestions = useMemo(() => ClassroomDB.getQuestionBank(), []);

  const [questions, setQuestions] = useState<QuizQuestion[]>(
    initialRestored?.data.questions && Array.isArray(initialRestored.data.questions)
      ? initialRestored.data.questions
      : baselineValues.questions
  );

  const baselineSerializedRef = useRef(JSON.stringify(baselineValues));

  const currentDraftState = useMemo(
    () => ({
      title,
      description,
      mode,
      durationMinutes,
      passingScore,
      enableFlashcards,
      shuffleQuestions,
      shuffleOptions,
      isOpen,
      timezoneMode,
      scheduledOpenAt,
      scheduledCloseAt,
      questions,
      bulkText,
    }),
    [
      title,
      description,
      mode,
      durationMinutes,
      passingScore,
      enableFlashcards,
      shuffleQuestions,
      shuffleOptions,
      isOpen,
      timezoneMode,
      scheduledOpenAt,
      scheduledCloseAt,
      questions,
      bulkText,
    ]
  );

  const currentSerialized = useMemo(
    () => JSON.stringify(currentDraftState),
    [currentDraftState]
  );

  const isDirty = currentSerialized !== baselineSerializedRef.current;

  // Debounced (500ms) localStorage auto-save while editing
  useEffect(() => {
    if (!isDirty) return;
    const timer = window.setTimeout(() => {
      writeDraft(draftKey, currentDraftState);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [draftKey, currentDraftState, isDirty]);

  // Warn browser unload while editing with unsaved changes
  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const handleRequestClose = () => {
    if (isDirty) {
      setShowUnsavedConfirm(true);
      return;
    }
    onClose();
  };

  const handleClearDraft = () => {
    removeDraft(draftKey);
    setTitle(baselineValues.title);
    setDescription(baselineValues.description);
    setMode(baselineValues.mode);
    setDurationMinutes(baselineValues.durationMinutes);
    setPassingScore(baselineValues.passingScore);
    setEnableFlashcards(baselineValues.enableFlashcards);
    setShuffleQuestions(baselineValues.shuffleQuestions);
    setShuffleOptions(baselineValues.shuffleOptions);
    setIsOpen(baselineValues.isOpen);
    setTimezoneMode(baselineValues.timezoneMode);
    setScheduledOpenAt(baselineValues.scheduledOpenAt);
    setScheduledCloseAt(baselineValues.scheduledCloseAt);
    setQuestions(baselineValues.questions);
    setBulkText(baselineValues.bulkText);
    setRestoredDraftSavedAt(null);
    setErrorMsg(null);
  };

  const handleAddQuestion = () => {
    setQuestions((prev) => [
      ...prev,
      {
        id: `q-${Date.now()}-${prev.length + 1}`,
        questionType: 'mcq',
        question: '',
        options: ['', '', '', ''],
        correctIndex: 0,
        explanation: '',
      },
    ]);
  };

  const handleAddShortQuestion = () => {
    setQuestions((prev) => [
      ...prev,
      {
        id: `q-short-${Date.now()}-${prev.length + 1}`,
        questionType: 'short_answer',
        question: '',
        options: [],
        correctIndex: 0,
        acceptedAnswers: [],
        shortAnswerMatchMode: 'exact_flexible',
        sampleAnswer: '',
        explanation: '',
      },
    ]);
  };

  const handleAddMultipleShortQuestions = (count: number) => {
    const base = Date.now();
    setQuestions((prev) => {
      const nonEmpty = prev.filter((q) => q.question.trim().length > 0);
      const startIdx = nonEmpty.length;
      const added: QuizQuestion[] = Array.from({ length: count }, (_, i) => ({
        id: `q-short-${base}-${startIdx + i + 1}`,
        questionType: 'short_answer',
        question: '',
        options: [],
        correctIndex: 0,
        acceptedAnswers: [],
        shortAnswerMatchMode: 'exact_flexible',
        sampleAnswer: '',
        explanation: '',
      }));
      return [...nonEmpty, ...added];
    });
  };

  const handleSwitchAllBlankToShort = () => {
    setQuestions((prev) => {
      const hasTypedMcq = prev.some(
        (q) => !isShortAnswerQuestion(q) && q.question.trim().length > 0
      );
      if (hasTypedMcq) {
        return [
          ...prev,
          {
            id: `q-short-${Date.now()}-${prev.length + 1}`,
            questionType: 'short_answer',
            question: '',
            options: [],
            correctIndex: 0,
            acceptedAnswers: [],
            shortAnswerMatchMode: 'exact_flexible',
            sampleAnswer: '',
            explanation: '',
          },
        ];
      }
      return [
        {
          id: `q-short-${Date.now()}-1`,
          questionType: 'short_answer',
          question: '',
          options: [],
          correctIndex: 0,
          acceptedAnswers: [],
          shortAnswerMatchMode: 'exact_flexible',
          sampleAnswer: '',
          explanation: '',
        },
      ];
    });
  };

  const handleDuplicateQuestion = (qIdx: number) => {
    setQuestions((prev) => {
      const src = prev[qIdx];
      if (!src) return prev;
      const cloned: QuizQuestion = {
        ...src,
        id: `q-copy-${Date.now()}-${qIdx + 1}`,
        options: Array.isArray(src.options) ? [...src.options] : [],
        acceptedAnswers: Array.isArray(src.acceptedAnswers) ? [...src.acceptedAnswers] : undefined,
      };
      const next = [...prev];
      next.splice(qIdx + 1, 0, cloned);
      return next;
    });
  };

  const handleMoveQuestion = (qIdx: number, dir: -1 | 1) => {
    setQuestions((prev) => {
      const target = qIdx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(qIdx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleSwitchQuestionType = (qIdx: number, nextType: 'mcq' | 'short_answer') => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        if (nextType === 'short_answer') {
          const existingSample =
            q.sampleAnswer ||
            (Array.isArray(q.options) && q.options[q.correctIndex]?.trim()) ||
            '';
          const existingAccepted = getCleanAcceptedAnswers(q);
          return {
            ...q,
            questionType: 'short_answer',
            shortAnswerMatchMode: q.shortAnswerMatchMode || 'exact_flexible',
            acceptedAnswers:
              existingAccepted.length > 0
                ? existingAccepted
                : existingSample
                  ? [existingSample]
                  : [],
            sampleAnswer: existingSample,
          };
        }
        const safeOpts =
          Array.isArray(q.options) && q.options.length >= 2
            ? q.options
            : [q.sampleAnswer || getCleanAcceptedAnswers(q)[0] || '', '', '', ''];
        return {
          ...q,
          questionType: 'mcq',
          options: safeOpts,
          correctIndex: Math.min(Math.max(0, q.correctIndex || 0), safeOpts.length - 1),
        };
      })
    );
  };

  const handleAddAcceptedAnswer = (qIdx: number, qId: string, rawOverride?: string) => {
    const raw = (rawOverride ?? shortAnswerInputMap[qId] ?? '').trim();
    if (!raw) return;
    const newParts = splitAcceptedAnswerInput(raw);
    if (newParts.length === 0) return;

    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const current = getCleanAcceptedAnswers(q);
        const existingLower = new Set(current.map((c) => c.toLowerCase()));
        const merged = [...current];
        newParts.forEach((p) => {
          if (!existingLower.has(p.toLowerCase())) {
            merged.push(p);
            existingLower.add(p.toLowerCase());
          }
        });
        return {
          ...q,
          acceptedAnswers: merged,
          sampleAnswer: q.sampleAnswer?.trim() ? q.sampleAnswer : merged[0] || '',
        };
      })
    );
    setShortAnswerInputMap((prev) => ({ ...prev, [qId]: '' }));
  };

  const handleRemoveAcceptedAnswer = (qIdx: number, ansIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const current = getCleanAcceptedAnswers(q);
        const next = current.filter((_, idx) => idx !== ansIdx);
        return {
          ...q,
          acceptedAnswers: next,
        };
      })
    );
  };

  const handleRemoveQuestion = (idx: number) => {
    if (questions.length <= 1) return;
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleQuestionChange = (idx: number, field: keyof QuizQuestion, value: unknown) => {
    setQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, [field]: value } : q))
    );
  };

  const handleOptionChange = (qIdx: number, optIdx: number, val: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = [...q.options];
        nextOpts[optIdx] = val;
        return { ...q, options: nextOpts };
      })
    );
  };

  const handleAddOptionToQuestion = (qIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx || q.options.length >= 8) return q;
        return { ...q, options: [...q.options, ''] };
      })
    );
  };

  const handleRemoveOptionFromQuestion = (qIdx: number, optIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx || q.options.length <= 2) return q;
        const nextOpts = q.options.filter((_, idx) => idx !== optIdx);
        let nextCorrect = q.correctIndex;
        if (nextCorrect === optIdx) {
          nextCorrect = 0;
        } else if (nextCorrect > optIdx) {
          nextCorrect = nextCorrect - 1;
        }
        return {
          ...q,
          options: nextOpts,
          correctIndex: Math.min(nextCorrect, nextOpts.length - 1),
        };
      })
    );
  };

  const handleSetOptionCountForQuestion = (qIdx: number, targetCount: number) => {
    const clamped = Math.max(2, Math.min(8, targetCount));
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = [...q.options];
        while (nextOpts.length < clamped) nextOpts.push('');
        const sliced = nextOpts.slice(0, clamped);
        return {
          ...q,
          options: sliced,
          correctIndex: Math.min(q.correctIndex, sliced.length - 1),
        };
      })
    );
  };

  const handleApplyBulkPaste = () => {
    const parsed = parseSmartBulkQuestions(bulkText, bulkShortMode);
    if (parsed.length === 0) {
      setErrorMsg(
        'မေးခွန်းပုံစံ ရှာမတွေ့ပါ။ Multiple Choice အတွက် A) B) / က) ခ) ရွေးချယ်စရာများ သို့မဟုတ် Short Question အတွက် ၁။ / 1. မေးခွန်းစာသားများ ထည့်သွင်းပေးပါ။'
      );
      return;
    }
    const nonEmptyExisting = questions.filter((q) => q.question.trim().length > 0);
    setQuestions([...nonEmptyExisting, ...parsed]);
    setBulkText('');
    setInputTab('builder');
    setErrorMsg(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Exam ခေါင်းစဉ် (Title) ရိုက်ထည့်ပေးပါ။');
      return;
    }

    if (scheduledOpenAt && scheduledCloseAt) {
      const openMs = parseScheduleDateTimeMs(scheduledOpenAt, timezoneMode);
      const closeMs = parseScheduleDateTimeMs(scheduledCloseAt, timezoneMode);
      if (!Number.isNaN(openMs) && !Number.isNaN(closeMs) && closeMs <= openMs) {
        setErrorMsg('Exam ပိတ်သိမ်းချိန် (Close Time) သည် စတင်ဖွင့်ချိန် (Open Time) ထက် နောက်ကျရပါမည်။');
        return;
      }
    }

    const validQuestions = questions
      .map((q) => {
        if (isShortAnswerQuestion(q)) {
          const pendingChip = (shortAnswerInputMap[q.id] || '').trim();
          const baseAccepted = getCleanAcceptedAnswers(q);
          const extraAccepted = pendingChip ? splitAcceptedAnswerInput(pendingChip) : [];
          const mergedAccepted = [...baseAccepted];
          extraAccepted.forEach((item) => {
            if (!mergedAccepted.some((a) => a.toLowerCase() === item.toLowerCase())) {
              mergedAccepted.push(item);
            }
          });
          const sample = (q.sampleAnswer || '').trim() || mergedAccepted[0] || '';
          let matchMode = getShortAnswerMatchMode(q);
          // If teacher chose auto-grade/keywords without adding any accepted answer but provided a sample answer, use sample as accepted answer; otherwise gracefully switch to manual_only
          const finalAccepted =
            mergedAccepted.length > 0
              ? mergedAccepted
              : matchMode !== 'manual_only' && sample
                ? [sample]
                : [];
          if (matchMode !== 'manual_only' && finalAccepted.length === 0) {
            matchMode = 'manual_only';
          }
          return {
            ...q,
            questionType: 'short_answer' as const,
            question: q.question.trim(),
            options: [],
            correctIndex: 0,
            acceptedAnswers: finalAccepted,
            shortAnswerMatchMode: matchMode,
            sampleAnswer: sample,
            explanation: (q.explanation || '').trim(),
          };
        }
        // Keep non-empty options and adjust correctIndex if leading empty options were trimmed
        const pairs = (q.options || []).map((o, idx) => ({
          text: o.trim(),
          wasCorrect: idx === q.correctIndex,
        }));
        const nonEmpty = pairs.filter((p) => p.text.length > 0);
        const newCorrectIdx = nonEmpty.findIndex((p) => p.wasCorrect);
        return {
          ...q,
          questionType: 'mcq' as const,
          question: q.question.trim(),
          options: nonEmpty.map((p) => p.text),
          correctIndex: newCorrectIdx >= 0 ? newCorrectIdx : 0,
          explanation: (q.explanation || '').trim(),
        };
      })
      .filter((q) => {
        if (!q.question) return false;
        if (isShortAnswerQuestion(q)) return true;
        return q.options.length >= 2;
      });

    if (validQuestions.length === 0) {
      setErrorMsg(
        'အနည်းဆုံး မေးခွန်း (၁) ပုဒ် (Multiple Choice အတွက် ရွေးချယ်စရာ အနည်းဆုံး ၂ ခု သို့မဟုတ် Short Question မေးခွန်းစာသား) ပြည့်စုံစွာ ထည့်သွင်းပေးပါ။'
      );
      return;
    }

    ClassroomDB.saveQuiz(
      {
        id: initialQuiz?.id,
        courseId: course.id,
        title: title.trim(),
        description: description.trim(),
        durationMinutes,
        passingScore,
        mode,
        enableFlashcards,
        showAnswersImmediately: true,
        shuffleQuestions,
        shuffleOptions,
        isOpen,
        timezoneMode,
        scheduledOpenAt: scheduledOpenAt.trim() || undefined,
        scheduledCloseAt: scheduledCloseAt.trim() || undefined,
        questions: validQuestions,
      },
      currentUser
    );
    removeDraft(draftKey);
    onSaved();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-sm">
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-4xl max-h-[94dvh] bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {initialQuiz
                ? '✏️ Exam ပြင်ဆင်ရန် (Edit Exam & Schedule)'
                : '✨ Exam Room — စာမေးပွဲအသစ် ဖန်တီးရန်'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {course.code} — {course.title} (မြန်မာစံတော်ချိန် MMT Schedule + ကျောင်းသားတစ်ဦးချင်း ကြာချိန်ထိန်းချုပ်စနစ် ပါဝင်သည်)
            </p>
          </div>
          <button
            type="button"
            onClick={handleRequestClose}
            className="px-3 py-1.5 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold cursor-pointer"
          >
            ✕ ပိတ်မည်
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5 text-xs">
          {restoredDraftSavedAt && (
            <DraftRestoredBanner
              savedAt={restoredDraftSavedAt}
              onClearDraft={handleClearDraft}
            />
          )}
          {errorMsg && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold">
              ⚠️ {errorMsg}
            </div>
          )}

          {/* Quiz Settings Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                Exam ခေါင်းစဉ် (Title) *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="ဥပမာ — Week 1: English & မြန်မာစာ Exam"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold focus:outline-none focus:border-indigo-500"
                required
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                လမ်းညွှန်ချက် / ဖော်ပြချက် (Description)
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                ဖြေဆိုမှု ပုံစံ (Exam Mode)
              </label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as 'exam' | 'practice')}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold"
              >
                <option value="exam">
                  📝 စာမေးပွဲပုံစံ (Exam Mode — ၁ ကြိမ်ဖြေပြီး အချိန်ပြည့်သည်နှင့် ပိတ်သည်)
                </option>
                <option value="practice">
                  🔄 လေ့ကျင့်ခန်းပုံစံ (Practice Mode — အကြိမ်ကြိမ် ပြန်ဖြေနိုင်သည်)
                </option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                  ကျောင်းသား ဖြေဆိုချိန် ကြာချိန် (မိနစ်)
                </label>
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value) || 20)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono font-bold"
                />
                <span className="block text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                  * ကျောင်းသား "ဖြေဆိုမည်" စနှိပ်ချိန်မှစ၍ တွက်ချက်ပြီး ၅ မိနစ်အလိုတွင် သတိပေးပါသည်
                </span>
              </div>
              <div>
                <label className="block font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                  အောင်မှတ် (%)
                </label>
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={passingScore}
                  onChange={(e) => setPassingScore(Number(e.target.value) || 60)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono font-bold"
                />
              </div>
            </div>

            {/* Exam On/Off & Myanmar Standard Time (MMT) Schedule Control Box */}
            <div className="sm:col-span-2 p-3.5 sm:p-4 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <span>Exam On/Off နှင့် Schedule (မြန်မာ စံတော်ချိန် MMT သတ်မှတ်ချက်)</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    နိုင်ငံစုံမှ ဆရာများနှင့် ကျောင်းသားများ အချိန်တစ်ပြေးညီ ဖြစ်စေရန် မြန်မာ စံတော်ချိန် (UTC+06:30) ဖြင့် စမည့်အချိန်နှင့် ပိတ်မည့်အချိန် သတ်မှတ်နိုင်ပါသည်
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsOpen((v) => !v)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-extrabold cursor-pointer border transition-colors ${
                    isOpen
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-rose-600 text-white border-rose-600'
                  }`}
                >
                  {isOpen ? '🟢 Exam ON (ဖွင့်ထားသည်)' : '🔒 Exam OFF (ပိတ်ထားသည်)'}
                </button>
              </div>

              {/* Timezone Standard Selector (Myanmar Standard Time MMT vs Local) */}
              <div className="p-3 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-indigo-200/80 dark:border-indigo-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-0.5">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>စံတော်ချိန် သတ်မှတ်ချက် (Exam Timezone Standard)</span>
                  </div>
                  <div className="text-[11px] font-mono text-indigo-700 dark:text-indigo-300">
                    🇲🇲 လက်ရှိ မြန်မာစံတော်ချိန် (MMT): <strong>{formatLiveMyanmarClock(liveClockMs)}</strong>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setTimezoneMode('MMT')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer border transition-all ${
                      timezoneMode === 'MMT'
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    🇲🇲 မြန်မာ စံတော်ချိန် (MMT · UTC+06:30)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimezoneMode('LOCAL')}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer border transition-all ${
                      timezoneMode === 'LOCAL'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    🌐 Local Time
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-extrabold text-slate-700 dark:text-slate-200">
                      🟢 Exam စတင်ဖွင့်မည့်အချိန် ({timezoneMode === 'MMT' ? 'မြန်မာစံတော်ချိန် MMT' : 'Local'})
                    </label>
                    {scheduledOpenAt && (
                      <button
                        type="button"
                        onClick={() => setScheduledOpenAt('')}
                        className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                      >
                        ပြန်ဖြုတ်မည်
                      </button>
                    )}
                  </div>
                  <input
                    type="datetime-local"
                    value={scheduledOpenAt}
                    onChange={(e) => setScheduledOpenAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono text-xs"
                  />
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setScheduledOpenAt(getDatetimeLocalWithOffset(0, timezoneMode))
                      }
                      className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 cursor-pointer hover:bg-indigo-50"
                    >
                      ယခုချက်ချင်း (MMT Now)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setScheduledOpenAt(getDatetimeLocalWithOffset(30, timezoneMode))
                      }
                      className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer hover:bg-slate-100"
                    >
                      +၃၀ မိနစ်
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setScheduledOpenAt(getDatetimeLocalWithOffset(60, timezoneMode))
                      }
                      className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer hover:bg-slate-100"
                    >
                      +၁ နာရီ
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-extrabold text-slate-700 dark:text-slate-200">
                      🛑 Exam ပိတ်သိမ်းမည့်အချိန် ({timezoneMode === 'MMT' ? 'မြန်မာစံတော်ချိန် MMT' : 'Local'})
                    </label>
                    {scheduledCloseAt && (
                      <button
                        type="button"
                        onClick={() => setScheduledCloseAt('')}
                        className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                      >
                        ပြန်ဖြုတ်မည်
                      </button>
                    )}
                  </div>
                  <input
                    type="datetime-local"
                    value={scheduledCloseAt}
                    onChange={(e) => setScheduledCloseAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono text-xs"
                  />
                  <div className="flex flex-wrap items-center gap-1">
                    {[
                      { label: '+၁ နာရီ', mins: 60 },
                      { label: '+၂ နာရီ', mins: 120 },
                      { label: '+၆ နာရီ', mins: 360 },
                      { label: '+၁ ရက်', mins: 1440 },
                    ].map((preset) => (
                      <button
                        key={preset.mins}
                        type="button"
                        onClick={() => {
                          const baseMs = scheduledOpenAt
                            ? parseScheduleDateTimeMs(scheduledOpenAt, timezoneMode)
                            : Date.now();
                          setScheduledCloseAt(
                            getDatetimeLocalWithOffset(
                              preset.mins,
                              timezoneMode,
                              Number.isNaN(baseMs) ? Date.now() : baseMs
                            )
                          );
                        }}
                        className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer hover:bg-slate-100"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="sm:col-span-2 flex items-center justify-between p-3 rounded-2xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/60">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                <div>
                  <div className="font-extrabold text-slate-900 dark:text-white">
                    🃏 ကတ်ပြားလှန် လေ့ကျင့်ခန်း (Flashcards Mode) ပါ တစ်ပါတည်း ဖွင့်ပေးမည်
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    ကျောင်းသားများ မေးခွန်းများကို ကတ်ပြားလှန်၍ အသံထွက်နားထောင်ကာ လေ့ကျင့်နိုင်ပါမည်
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={enableFlashcards}
                onChange={(e) => setEnableFlashcards(e.target.checked)}
                className="w-4 h-4 accent-purple-600 cursor-pointer"
              />
            </div>

            {/* Anti-Cheat Question & Answer Shuffling Toggles */}
            <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex items-center justify-between p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                <div className="flex items-center gap-2 pr-2">
                  <Shuffle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <div>
                    <div className="font-extrabold text-slate-900 dark:text-white">
                      🔀 မေးခွန်းအစီအစဉ် ကျပန်းရောမွှေမည် (Auto-Shuffle Questions)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      ကျောင်းသားတစ်ဦးနှင့်တစ်ဦး မေးခွန်းနံပါတ် အစီအစဉ် မတူညီစေရန် အလိုအလျောက် ရောမွှေပေးမည်
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={shuffleQuestions}
                  onChange={(e) => setShuffleQuestions(e.target.checked)}
                  className="w-4 h-4 accent-amber-600 cursor-pointer shrink-0"
                />
              </div>

              <div className="flex items-center justify-between p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60">
                <div className="flex items-center gap-2 pr-2">
                  <Shuffle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div>
                    <div className="font-extrabold text-slate-900 dark:text-white">
                      🎲 အဖြေ (A, B, C, D) ကျပန်းရောမွှေမည် (Auto-Shuffle Choices)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      အဖြေကူးချ၍ မရစေရန် မေးခွန်းတစ်ပုဒ်ချင်းစီ၏ A, B, C, D အစီအစဉ်ကို ကျပန်းနေရာပြောင်းပေးမည်
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={shuffleOptions}
                  onChange={(e) => setShuffleOptions(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                />
              </div>
            </div>
          </div>

          {/* Input Mode Switcher: Visual Builder vs Smart Paste vs Question Bank */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setInputTab('builder')}
                  className={`px-3.5 py-2 rounded-xl font-extrabold flex items-center gap-1.5 cursor-pointer ${
                    inputTab === 'builder'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>တစ်ပုဒ်ချင်း ရေးသွင်းရန် ({questions.length} ပုဒ်)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInputTab('bulk')}
                  className={`px-3.5 py-2 rounded-xl font-extrabold flex items-center gap-1.5 cursor-pointer ${
                    inputTab === 'bulk'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>📋 စာသားဖြင့် အမြန်သွင်းရန် (Smart Paste)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInputTab('bank')}
                  className={`px-3.5 py-2 rounded-xl font-extrabold flex items-center gap-1.5 cursor-pointer ${
                    inputTab === 'bank'
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>🏦 မေးခွန်းဘဏ်မှ ရွေးထည့်ရန် (Question Bank · {allBankQuestions.length})</span>
                </button>
              </div>

              {inputTab === 'builder' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleAddQuestion}
                    className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Multiple Choice</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddShortQuestion}
                    className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center gap-1 cursor-pointer"
                  >
                    <PenLine className="w-3.5 h-3.5" />
                    <span>+ Short Question (အတိုဖြေ)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddMultipleShortQuestions(5)}
                    className="px-2.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold flex items-center gap-1 cursor-pointer"
                    title="အတိုဖြေမေးခွန်း (၅) ပုဒ် တစ်ခါတည်း ထပ်တိုးမည်"
                  >
                    <span>+ အတိုဖြေ (၅) ပုဒ်</span>
                  </button>
                </div>
              )}
            </div>

            {/* 1-Click Quick-Start Bar for New Short Question Exams */}
            {!initialQuiz &&
              inputTab === 'builder' &&
              questions.length === 1 &&
              !questions[0].question.trim() && (
                <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/60 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 text-xs text-emerald-900 dark:text-emerald-200">
                    <PenLine className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="font-bold">
                      Short Question Exam (အတိုဖြေသီးသန့်) ဖန်တီးလိုပါသလား?
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSwitchAllBlankToShort}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold cursor-pointer transition-colors"
                    >
                      Short Question ဖြင့် စတင်မည်
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBulkShortMode(true);
                        setInputTab('bulk');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 text-[11px] font-bold cursor-pointer transition-colors"
                    >
                      Smart Paste ဖြင့် အများကြီးသွင်းမည်
                    </button>
                  </div>
                </div>
              )}

            {inputTab === 'bank' ? (
              <div className="p-4 rounded-2xl bg-amber-50/50 dark:bg-slate-800/80 border border-amber-300/70 dark:border-amber-700/60 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Database className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span>Swanarh Academy မေးခွန်းဘဏ် (Question Bank Repository)</span>
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      ယခင် စာမေးပွဲများမှ မေးခွန်းဟောင်းများကို တစ်ချက်နှိပ်ရုံဖြင့် ယခု Exam ထဲသို့ ပြန်လည်ရွေးထည့်နိုင်ပါသည်
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const existingNorm = new Set(
                        questions.map((q) => q.question.trim().toLowerCase()).filter(Boolean)
                      );
                      const available = allBankQuestions.filter(
                        (bq) => !existingNorm.has(bq.question.trim().toLowerCase())
                      );
                      if (available.length === 0) return;
                      const randomFive = seededShuffleArray(
                        available,
                        `randompick|${Date.now()}`
                      ).slice(0, 5);
                      const cloned: QuizQuestion[] = randomFive.map((rq, idx) => ({
                        id: `q-bank-${Date.now()}-${idx}`,
                        questionType: isShortAnswerQuestion(rq) ? 'short_answer' : 'mcq',
                        question: rq.question,
                        options: Array.isArray(rq.options) ? [...rq.options] : [],
                        correctIndex: rq.correctIndex,
                        ...(isShortAnswerQuestion(rq)
                          ? {
                              acceptedAnswers: getCleanAcceptedAnswers(rq),
                              shortAnswerMatchMode: getShortAnswerMatchMode(rq),
                              sampleAnswer: rq.sampleAnswer || '',
                            }
                          : {}),
                        explanation: rq.explanation || '',
                      }));
                      const nonEmpty = questions.filter((q) => q.question.trim().length > 0);
                      setQuestions([...nonEmpty, ...cloned]);
                      setInputTab('builder');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>🎲 မေးခွန်းဘဏ်မှ ကျပန်း (၅) ပုဒ် အလိုအလျောက် ရွေးထည့်မည်</span>
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={bankSearch}
                    onChange={(e) => setBankSearch(e.target.value)}
                    placeholder="မေးခွန်းဘဏ်ထဲမှ မေးခွန်း သို့မဟုတ် စာမေးပွဲအမည်ဖြင့် ရှာဖွေရန်..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
                  {allBankQuestions
                    .filter((bq) => {
                      const q = bankSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        bq.question.toLowerCase().includes(q) ||
                        bq.sourceQuizTitle.toLowerCase().includes(q) ||
                        (bq.options || []).some((o: string) => o.toLowerCase().includes(q)) ||
                        getShortAnswerDisplayKey(bq).toLowerCase().includes(q)
                      );
                    })
                    .map((bq, bIdx) => {
                      const alreadyAdded = questions.some(
                        (eq) =>
                          eq.question.trim().toLowerCase() ===
                          bq.question.trim().toLowerCase()
                      );
                      const isBankShort = isShortAnswerQuestion(bq);
                      return (
                        <div
                          key={`${bq.id}-${bIdx}`}
                          className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-mono text-[10px] font-bold">
                                {bq.sourceQuizTitle}
                              </span>
                              {isBankShort && (
                                <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                                  Short Question
                                </span>
                              )}
                              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
                                ✓ အဖြေမှန်:{' '}
                                {isBankShort
                                  ? getShortAnswerDisplayKey(bq) || 'Manual Review'
                                  : `${OPTION_LABELS[bq.correctIndex] || 'A'} (${bq.options[bq.correctIndex]})`}
                              </span>
                            </div>
                            <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                              {bq.question}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={alreadyAdded}
                            onClick={() => {
                              const nonEmpty = questions.filter(
                                (q) => q.question.trim().length > 0
                              );
                              setQuestions([
                                ...nonEmpty,
                                {
                                  id: `q-bank-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                  questionType: isBankShort ? 'short_answer' : 'mcq',
                                  question: bq.question,
                                  options: Array.isArray(bq.options) ? [...bq.options] : [],
                                  correctIndex: bq.correctIndex,
                                  ...(isBankShort
                                    ? {
                                        acceptedAnswers: getCleanAcceptedAnswers(bq),
                                        shortAnswerMatchMode: getShortAnswerMatchMode(bq),
                                        sampleAnswer: bq.sampleAnswer || '',
                                      }
                                    : {}),
                                  explanation: bq.explanation || '',
                                },
                              ]);
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold shrink-0 cursor-pointer ${
                              alreadyAdded
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 cursor-default'
                                : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                            }`}
                          >
                            {alreadyAdded ? '✓ ထည့်သွင်းပြီး' : '+ ရွေးထည့်မည်'}
                          </button>
                        </div>
                      );
                    })}
                </div>
              </div>
            ) : inputTab === 'bulk' ? (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200 space-y-1">
                    <div>
                      မြန်မာစာ (<code className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-700 font-mono">က) ခ) ဂ) ဃ)</code>) သို့မဟုတ် English (<code className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-700 font-mono">A) B) C) D)</code>) နှင့် <strong>Short Question</strong> များကို Copy/Paste ချနိုင်ပါသည်။
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      <strong>Short Question အတွက်:</strong> <code className="px-1 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-mono">[Short]</code> tag မထည့်ဘဲ မေးခွန်းနံပါတ်တပ်၍ ရိုးရိုး Paste ချရုံဖြင့် အတိုဖြေအဖြစ် အလိုအလျောက် ခွဲပေးပါမည်။ <code className="px-1 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-mono">အဖြေမှန်: အဖြေ၁, အဖြေ၂ | အဖြေ၃</code> ဖြင့် အဖြေမှန်များ တစ်ခါတည်း ထည့်နိုင်ပါသည်။
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setBulkShortMode(true);
                        setBulkText(SAMPLE_SHORT_BULK_TEXT);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-bold text-[11px] cursor-pointer"
                    >
                      Short Question နမူနာ ထည့်ကြည့်ရန်
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBulkShortMode(false);
                        setBulkText(SAMPLE_BULK_TEXT);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] cursor-pointer"
                    >
                      Mixed နမူနာ ထည့်ကြည့်ရန်
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 text-xs font-bold text-emerald-900 dark:text-emerald-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={bulkShortMode}
                    onChange={(e) => setBulkShortMode(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                  />
                  <span>
                    အားလုံးကို Short Question (အတိုဖြေမေးခွန်း) အဖြစ်သာ ခွဲထည့်မည် (တစ်ကြောင်းလျှင် ၁ ပုဒ် သို့မဟုတ် နံပါတ်တပ်၍ Paste ချနိုင်သည်)
                  </span>
                </label>

                <textarea
                  rows={11}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={bulkShortMode ? SAMPLE_SHORT_BULK_TEXT : SAMPLE_BULK_TEXT}
                  className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-xs leading-relaxed text-slate-900 dark:text-white"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleApplyBulkPaste}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold cursor-pointer"
                  >
                    ✓ မေးခွန်းစာရင်းထဲသို့ အလိုအလျောက် ခွဲထည့်မည်
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {questions.map((q, qIdx) => {
                  const isShort = isShortAnswerQuestion(q);
                  const matchMode = isShort ? getShortAnswerMatchMode(q) : 'exact_flexible';
                  const acceptedList = isShort ? getCleanAcceptedAnswers(q) : [];
                  const chipDraft = shortAnswerInputMap[q.id] || '';

                  return (
                    <div
                      key={q.id}
                      className={`p-4 rounded-2xl border space-y-3 transition-colors ${
                        isShort
                          ? 'bg-emerald-50/35 dark:bg-emerald-950/15 border-emerald-200/90 dark:border-emerald-800/70'
                          : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`font-mono font-extrabold ${
                              isShort
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-indigo-600 dark:text-indigo-400'
                            }`}
                          >
                            မေးခွန်း #{qIdx + 1}
                          </span>

                          {/* Segmented Question Type Switcher */}
                          <div className="inline-flex items-center p-0.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                            <button
                              type="button"
                              onClick={() => handleSwitchQuestionType(qIdx, 'mcq')}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors cursor-pointer ${
                                !isShort
                                  ? 'bg-indigo-600 text-white shadow-xs'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              MCQ / True-False
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSwitchQuestionType(qIdx, 'short_answer')}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                                isShort
                                  ? 'bg-emerald-600 text-white shadow-xs'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              <PenLine className="w-3 h-3" />
                              <span>Short Question (အတိုဖြေ)</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {!isShort && (
                            <div className="flex items-center gap-1 bg-white dark:bg-slate-900 px-2 py-1 rounded-xl border border-slate-200 dark:border-slate-700">
                              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 mr-1">
                                Choose:
                              </span>
                              {[2, 3, 4].map((cnt) => (
                                <button
                                  key={cnt}
                                  type="button"
                                  onClick={() => handleSetOptionCountForQuestion(qIdx, cnt)}
                                  className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold cursor-pointer ${
                                    q.options.length === cnt
                                      ? 'bg-indigo-600 text-white'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                                  }`}
                                  title={`ရွေးချယ်စရာ ${cnt} ခု ထားရန်`}
                                >
                                  {cnt} ခု
                                </button>
                              ))}
                              {q.options.length < 8 && (
                                <button
                                  type="button"
                                  onClick={() => handleAddOptionToQuestion(qIdx)}
                                  className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 text-[10px] font-extrabold cursor-pointer"
                                  title="ရွေးချယ်စရာ အကွက် ၁ ခု ထပ်တိုးမည်"
                                >
                                  + ထပ်တိုး
                                </button>
                              )}
                            </div>
                          )}

                          <div className="inline-flex items-center gap-0.5 bg-white dark:bg-slate-900 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700">
                            <button
                              type="button"
                              disabled={qIdx === 0}
                              onClick={() => handleMoveQuestion(qIdx, -1)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                              title="အပေါ်သို့ ရွှေ့မည် (Move Up)"
                              aria-label="Move Up"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={qIdx === questions.length - 1}
                              onClick={() => handleMoveQuestion(qIdx, 1)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                              title="အောက်သို့ ရွှေ့မည် (Move Down)"
                              aria-label="Move Down"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDuplicateQuestion(qIdx)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title="ဤမေးခွန်းပုံစံကို ကူးယူမည် (Duplicate)"
                              aria-label="Duplicate Question"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {questions.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveQuestion(qIdx)}
                              className="text-rose-600 hover:underline text-[11px] font-bold flex items-center gap-1 cursor-pointer ml-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>ဖျက်မည်</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {isShort ? (
                        <textarea
                          rows={2}
                          value={q.question}
                          onChange={(e) => handleQuestionChange(qIdx, 'question', e.target.value)}
                          placeholder="အတိုဖြေမေးခွန်းစာသား ရိုက်ထည့်ပါ (ဥပမာ — မြန်မာနိုင်ငံ၏ မြို့တော်အမည်ကို ရေးသားပါ)..."
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold leading-relaxed focus:outline-none focus:border-emerald-500"
                        />
                      ) : (
                        <input
                          type="text"
                          value={q.question}
                          onChange={(e) => handleQuestionChange(qIdx, 'question', e.target.value)}
                          placeholder="မေးခွန်းစာသား ရိုက်ထည့်ပါ (မြန်မာစာ သို့မဟုတ် English)..."
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold"
                        />
                      )}

                      {isShort ? (
                        <div className="space-y-3">
                          {/* Grading Mode Selector */}
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                              အမှတ်စစ်ဆေးမည့် နည်းလမ်း (Short Answer Grading Mode):
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              {(
                                [
                                  {
                                    value: 'exact_flexible' as ShortAnswerMatchMode,
                                    title: 'Smart Auto-Grade',
                                    desc: 'အဖြေမှန်စာရင်းနှင့် တိုက်ဆိုင်၍ အလိုအလျောက် စစ်ပေးမည် (စာလုံးအကြီး/အသေး၊ Space ခွင့်လွှတ်)',
                                  },
                                  {
                                    value: 'keywords' as ShortAnswerMatchMode,
                                    title: 'Keyword Match',
                                    desc: 'ကျောင်းသားအဖြေထဲတွင် အဓိကစကားလုံး (Keyword) ပါဝင်လျှင် မှန်သည်ဟု အလိုအလျောက် စစ်ပေးမည်',
                                  },
                                  {
                                    value: 'manual_only' as ShortAnswerMatchMode,
                                    title: 'Manual Review',
                                    desc: 'အဖြေလွှာထဲတွင် ဆရာကိုယ်တိုင် ဖတ်ရှု၍ မှန် (+၁) / မှား (၀) အမှတ်ပေးမည်',
                                  },
                                ] as const
                              ).map((modeOpt) => {
                                const active = matchMode === modeOpt.value;
                                return (
                                  <button
                                    key={modeOpt.value}
                                    type="button"
                                    onClick={() =>
                                      handleQuestionChange(
                                        qIdx,
                                        'shortAnswerMatchMode',
                                        modeOpt.value
                                      )
                                    }
                                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                      active
                                        ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 ring-1 ring-emerald-500/40'
                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                                    }`}
                                  >
                                    <div
                                      className={`text-xs font-extrabold ${
                                        active
                                          ? 'text-emerald-800 dark:text-emerald-300'
                                          : 'text-slate-800 dark:text-slate-200'
                                      }`}
                                    >
                                      {active ? '✓ ' : ''}
                                      {modeOpt.title}
                                    </div>
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                                      {modeOpt.desc}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Accepted Answers Tag Builder (when Auto-Grade or Keyword Match) */}
                          {matchMode !== 'manual_only' && (
                            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-800/70 space-y-2.5">
                              <div className="text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300">
                                {matchMode === 'keywords'
                                  ? '✓ လက်ခံမည့် အဓိကစကားလုံးများ (Accepted Keywords)'
                                  : '✓ လက်ခံမည့် အဖြေမှန်များ (Accepted Answers — မြန်မာ/English စာလုံးပေါင်းမျိုးစုံ ထည့်ထားနိုင်သည်)'}
                              </div>

                              {acceptedList.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {acceptedList.map((ans, aIdx) => (
                                    <span
                                      key={`${ans}-${aIdx}`}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-100/90 dark:bg-emerald-950/80 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 text-xs font-bold"
                                    >
                                      <span>{ans}</span>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveAcceptedAnswer(qIdx, aIdx)}
                                        className="text-emerald-700 dark:text-emerald-300 hover:text-rose-600 cursor-pointer"
                                        title="ဖယ်ရှားမည်"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </span>
                                  ))}
                                </div>
                              )}

                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={chipDraft}
                                  onChange={(e) =>
                                    setShortAnswerInputMap((prev) => ({
                                      ...prev,
                                      [q.id]: e.target.value,
                                    }))
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleAddAcceptedAnswer(qIdx, q.id);
                                    }
                                  }}
                                  placeholder="အဖြေမှန် ရိုက်ထည့်ပြီး Enter နှိပ်ပါ (ကော်မာ , သို့မဟုတ် | ဖြင့် အများကြီးခွဲထည့်နိုင်သည် — ဥပမာ: နေပြည်တော်, Naypyidaw)..."
                                  className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-emerald-500"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleAddAcceptedAnswer(qIdx, q.id)}
                                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shrink-0 cursor-pointer"
                                >
                                  + ထည့်မည်
                                </button>
                              </div>

                              {/* Live Auto-Grade Simulator Tester */}
                              {acceptedList.length > 0 && (() => {
                                const testInput = testAnswerMap[q.id] || '';
                                const hasTest = testInput.trim().length > 0;
                                const isMatch = hasTest
                                  ? matchShortAnswerAuto(testInput, acceptedList, matchMode)
                                  : false;
                                return (
                                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-2">
                                    <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
                                      <FlaskConical className="w-3.5 h-3.5 text-indigo-500" />
                                      <span>စမ်းသပ်စစ်ဆေးရန်:</span>
                                    </div>
                                    <input
                                      type="text"
                                      value={testInput}
                                      onChange={(e) =>
                                        setTestAnswerMap((prev) => ({
                                          ...prev,
                                          [q.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="ကျောင်းသားဖြေနိုင်သည့် စာသားရိုက်၍ Auto-Grade စမ်းကြည့်ပါ..."
                                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-400"
                                    />
                                    {hasTest && (
                                      <span
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold shrink-0 whitespace-nowrap ${
                                          isMatch
                                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
                                            : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700'
                                        }`}
                                      >
                                        {isMatch ? '✓ မှန်သည် (+၁ မှတ်)' : '✗ မကိုက်ညီပါ'}
                                      </span>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          )}

                          {/* Model / Reference Answer */}
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                              စံပြအဖြေမှန် (Model / Reference Answer — အဖြေလွှာစစ်ဆေးချိန်တွင် ပြသပေးမည်)
                            </label>
                            <input
                              type="text"
                              value={q.sampleAnswer || ''}
                              onChange={(e) =>
                                handleQuestionChange(qIdx, 'sampleAnswer', e.target.value)
                              }
                              placeholder="ဥပမာ — မြန်မာနိုင်ငံ၏ မြို့တော်မှာ နေပြည်တော် (Naypyidaw) ဖြစ်ပါသည်။"
                              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                              ရွေးချယ်စရာ အဖြေများ (အဖြေမှန်ဖြစ်သော အကွက်ဘေးရှိ A, B, C ခလုတ်ကို နှိပ်၍ အစိမ်းရောင် အမှန်ခြစ်ပေးပါ):
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {q.options.map((opt, oIdx) => {
                              const isCorrect = q.correctIndex === oIdx;
                              const label = OPTION_LABELS[oIdx] || String(oIdx + 1);
                              return (
                                <div
                                  key={oIdx}
                                  className={`flex items-center gap-2 p-2 rounded-xl border ${
                                    isCorrect
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleQuestionChange(qIdx, 'correctIndex', oIdx)}
                                    className={`w-6 h-6 rounded-lg font-mono text-xs font-extrabold flex items-center justify-center shrink-0 cursor-pointer ${
                                      isCorrect
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                                    }`}
                                    title="ဤအဖြေကို အဖြေမှန်အဖြစ် သတ်မှတ်ရန် နှိပ်ပါ"
                                  >
                                    {label}
                                  </button>
                                  <input
                                    type="text"
                                    value={opt}
                                    onChange={(e) => handleOptionChange(qIdx, oIdx, e.target.value)}
                                    placeholder={`Option ${label}`}
                                    className="flex-1 bg-transparent text-slate-900 dark:text-white focus:outline-none text-xs min-w-0"
                                  />
                                  {isCorrect && (
                                    <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400 shrink-0">
                                      ✓ အဖြေမှန်
                                    </span>
                                  )}
                                  {q.options.length > 2 && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveOptionFromQuestion(qIdx, oIdx)}
                                      className="w-5 h-5 rounded-md hover:bg-rose-100 dark:hover:bg-rose-950/60 text-slate-400 hover:text-rose-600 flex items-center justify-center shrink-0 cursor-pointer"
                                      title="ဤရွေးချယ်စရာ အကွက်ကို လျှော့မည် (Remove Choice)"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div>
                        <input
                          type="text"
                          value={q.explanation}
                          onChange={(e) =>
                            handleQuestionChange(qIdx, 'explanation', e.target.value)
                          }
                          placeholder="💡 အဖြေမှန် ရှင်းလင်းချက် / မှတ်ချက် (မထည့်လည်းရပါသည်)..."
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs"
                        />
                      </div>
                    </div>
                  );
                })}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleAddQuestion}
                    className="w-full py-2.5 rounded-2xl border-2 border-dashed border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-400 font-extrabold hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>+ Multiple Choice / True-False ထပ်ထည့်မည်</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddShortQuestion}
                    className="w-full py-2.5 rounded-2xl border-2 border-dashed border-emerald-400 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400 font-extrabold hover:bg-emerald-50/50 dark:hover:bg-emerald-950/30 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <PenLine className="w-4 h-4" />
                    <span>+ Short Question (အတိုဖြေ) ထပ်ထည့်မည်</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Save Footer */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleRequestClose}
              className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 font-bold cursor-pointer"
            >
              မလုပ်တော့ပါ
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shadow-sm cursor-pointer flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {initialQuiz
                  ? 'ပြင်ဆင်ချက်များ သိမ်းဆည်းမည် (Save Changes)'
                  : `Exam (${questions.length} ပုဒ်) လွှင့်တင်မည်`}
              </span>
            </button>
          </div>
        </form>
      </div>

      <UnsavedChangesConfirmModal
        open={showUnsavedConfirm}
        onKeepEditing={() => setShowUnsavedConfirm(false)}
        onSaveDraftAndClose={() => {
          writeDraft(draftKey, currentDraftState);
          setShowUnsavedConfirm(false);
          onClose();
        }}
        onDiscardAndClose={() => {
          removeDraft(draftKey);
          setShowUnsavedConfirm(false);
          onClose();
        }}
      />
    </div>
  );
};
