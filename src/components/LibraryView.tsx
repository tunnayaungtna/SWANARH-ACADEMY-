import React, { useState, useEffect, useMemo } from 'react';
import {
  Course,
  User,
  LibraryItem,
  LibraryItemType,
  LibraryAccessRules,
  LibraryChannelConfig,
} from '../types/classroom';
import { ClassroomDB } from '../services/storage';
import { SupabaseService, supabase } from '../services/supabase';
import { AcademyLogo } from './AcademyLogo';
import { AudioReaderPlayer } from './AudioReaderPlayer';
import { OFFICIAL_ACADEMY_LOGO } from '../assets/officialLogoData';
import {
  LIBRARY_READS_UPDATED_EVENT,
  LIBRARY_TOPIC_PRESETS,
  cleanLibraryDisplayTitle,
  isLibraryItemUnreadForStudent,
  markLibraryItemRead,
  resolveNotificationTargetCourses,
} from '../utils/libraryHelpers';
import { useSeasonalFocusPause } from '../utils/seasonalTheme';
import {
  LibraryEbookCard,
  LibraryLongNoteCard,
  LibraryOverviewRoom,
  LibraryRoomFilterBar,
  LibraryRoomTab,
} from './library/LibraryRooms';
import {
  BookOpen,
  FileText,
  Youtube,
  Video,
  Plus,
  Search,
  Lock,
  EyeOff,
  Eye,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Edit3,
  Trash2,
  Pin,
  RefreshCw,
  Download,
  X,
  Upload,
  Sparkles,
  Users,
  Bookmark,
  BookmarkCheck,
  ChevronRight,
  ChevronDown,
  LayoutGrid,
  Megaphone,
  Play,
  Sliders,
  Bold,
  Italic,
  Underline,
  Highlighter,
  Palette,
  Heading1,
  Heading2,
  List,
  ListOrdered,
  AlignLeft,
  AlignCenter,
  Eraser,
  ExternalLink,
} from 'lucide-react';

interface LibraryViewProps {
  course?: Course;
  currentUser: User;
  onRefresh: () => void;
  onNavigateTab?: (tab: 'attendance' | 'quizzes') => void;
  initialItemId?: string | null;
  onConsumedInitialItem?: () => void;
}

type LibraryFilterTab = LibraryRoomTab;

interface LiveYouTubeFeedVideo {
  videoId: string;
  title: string;
  publishedAt: string;
  thumbnailUrl: string;
  videoUrl: string;
}

interface LiveTikTokFeedVideo {
  videoId: string;
  title: string;
  publishedAt?: string;
  timestampMs?: number;
  thumbnailUrl?: string;
  videoUrl: string;
}

function decodeTikTokSnowflakeTimestampMs(videoId: string): number {
  try {
    const clean = String(videoId || '').replace(/\D/g, '');
    if (clean.length < 15) return 0;
    const sec = Number(BigInt(clean) >> 32n);
    if (sec > 1400000000 && sec < 4000000000) {
      return sec * 1000;
    }
    return 0;
  } catch {
    return 0;
  }
}

function formatTikTokUploadDate(videoId: string, existingDate?: string): string {
  if (existingDate && existingDate.trim()) return existingDate.trim();
  const ts = decodeTikTokSnowflakeTimestampMs(videoId);
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function sortTikTokVideosNewestFirst(videos: LiveTikTokFeedVideo[]): LiveTikTokFeedVideo[] {
  return [...videos].sort((a, b) => {
    try {
      const idA = BigInt(String(a.videoId || '').replace(/\D/g, '') || '0');
      const idB = BigInt(String(b.videoId || '').replace(/\D/g, '') || '0');
      if (idB > idA) return 1;
      if (idB < idA) return -1;
      return 0;
    } catch {
      return (
        decodeTikTokSnowflakeTimestampMs(b.videoId) -
        decodeTikTokSnowflakeTimestampMs(a.videoId)
      );
    }
  });
}

const GLOBAL_LIBRARY_COURSE_FALLBACK: Course = {
  id: 'GLOBAL_LIBRARY',
  code: 'LIBRARY',
  title: 'Swanarh Academy Digital Library',
  section: 'All Batches',
  batch: 'Academy-Wide',
  description: 'Official Swanarh Academy Digital Library',
  instructorName: 'Dr. Si Thu Aung',
  instructorEmail: 'admin@swanarhacademy.com',
  bannerImage: '',
  themeColor: 'indigo',
  enrolledStudentIds: [],
  totalLessons: 0,
  totalAssignments: 0,
  totalQuizzes: 0,
};

function extractYouTubeVideoId(url: string): string {
  const clean = (url || '').trim();
  if (!clean) return '';
  if (/^[a-zA-Z0-9_-]{11}$/.test(clean)) return clean;
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/|youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/i,
    /[?&]v=([a-zA-Z0-9_-]{11})/i,
  ];
  for (const p of patterns) {
    const m = clean.match(p);
    if (m && m[1]) return m[1];
  }
  return '';
}

function extractTikTokVideoId(url: string): string {
  const clean = (url || '').trim();
  if (!clean) return '';
  if (/^\d{15,22}$/.test(clean)) return clean;
  const m = clean.match(/\/video\/(\d{15,22})/i) || clean.match(/\/v\/(\d{15,22})/i);
  return m && m[1] ? m[1] : '';
}

function extractTikTokHandle(urlOrHandle: string): string {
  const clean = (urlOrHandle || '').trim();
  if (!clean) return 'dr..si.thu.aung.s';
  const m = clean.match(/tiktok\.com\/@([a-zA-Z0-9._-]+)/i);
  if (m && m[1]) return m[1].replace(/\?.*$/, '');
  const candidate = clean.replace(/^@+/, '').split(/[/?#]/)[0] || 'dr..si.thu.aung.s';
  return /^[a-zA-Z0-9._-]{2,60}$/.test(candidate) ? candidate : 'dr..si.thu.aung.s';
}

function extractYouTubeHandle(urlOrHandle: string): string {
  const clean = (urlOrHandle || '').trim();
  if (!clean) return '@swanarhacademy';
  const m = clean.match(/youtube\.com\/(@[a-zA-Z0-9._-]+)/i);
  if (m && m[1]) return m[1];
  const base = clean.replace(/^https?:\/\/(www\.)?youtube\.com\//i, '').split(/[/?#]/)[0];
  if (!base) return '@swanarhacademy';
  const candidate = base.startsWith('@') ? base : `@${base.replace(/^@+/, '')}`;
  return /^@[a-zA-Z0-9._-]{2,60}$/.test(candidate) ? candidate : '@swanarhacademy';
}

function isSafeLibraryFileUrl(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  return /^(https?:\/\/|data:application\/pdf;base64,|data:application\/epub\+zip;base64,)/i.test(
    trimmed
  );
}

function isSafePdfEmbedUrl(rawUrl?: string): boolean {
  if (!isSafeLibraryFileUrl(rawUrl)) return false;
  const trimmed = (rawUrl || '').trim();
  if (/^data:application\/pdf;base64,/i.test(trimmed)) return true;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        parsed.pathname.toLowerCase().endsWith('.pdf')
      );
    } catch {
      return false;
    }
  }
  return false;
}

const ALLOWED_RICH_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  'ins',
  's',
  'strike',
  'del',
  'mark',
  'span',
  'font',
  'p',
  'div',
  'br',
  'h1',
  'h2',
  'h3',
  'h4',
  'ul',
  'ol',
  'li',
  'blockquote',
  'hr',
  'sub',
  'sup',
  'code',
  'pre',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
]);

const ALLOWED_STYLE_PROPS = new Set([
  'color',
  'background-color',
  'background',
  'font-weight',
  'font-style',
  'text-decoration',
  'text-decoration-line',
  'text-decoration-color',
  'text-decoration-style',
  'font-size',
  'text-align',
  'line-height',
  'border-bottom',
  'padding',
  'margin-top',
  'margin-bottom',
]);

function isRichHtmlContent(raw?: string): boolean {
  if (!raw) return false;
  return /<\/?(b|strong|i|em|u|ins|s|strike|del|mark|span|font|p|div|br|h1|h2|h3|h4|ul|ol|li|blockquote|table)\b[^>]*>/i.test(
    raw
  );
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Converts plain text (including markdown-style **bold**, __underline__, ==highlight==, # headings)
 * into clean HTML so existing plain-text notes and newly pasted notes render with rich book typography.
 */
function convertPlainNoteToRichHtml(raw?: string): string {
  if (!raw) return '';
  if (isRichHtmlContent(raw)) {
    return sanitizeRichNoteHtml(raw);
  }
  const lines = raw.split(/\r?\n/);
  const htmlLines = lines.map((line) => {
    let escaped = escapeHtmlText(line);
    // Support **bold**
    escaped = escaped.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    // Support __underline__
    escaped = escaped.replace(/__([^_]+)__/g, '<u>$1</u>');
    // Support ==highlight==
    escaped = escaped.replace(
      /==([^=]+)==/g,
      '<mark style="background-color:#fef08a;color:#1e293b;padding:0 3px;border-radius:3px;">$1</mark>'
    );

    if (/^###\s+(.+)/.test(escaped)) {
      return `<h3>${escaped.replace(/^###\s+/, '')}</h3>`;
    }
    if (/^##\s+(.+)/.test(escaped)) {
      return `<h2>${escaped.replace(/^##\s+/, '')}</h2>`;
    }
    if (/^#\s+(.+)/.test(escaped)) {
      return `<h1>${escaped.replace(/^#\s+/, '')}</h1>`;
    }
    if (/^\s*[-•]\s+(.+)/.test(escaped)) {
      return `<div style="padding-left:1.25rem;">• ${escaped.replace(/^\s*[-•]\s+/, '')}</div>`;
    }
    return escaped.trim().length === 0 ? '<br/>' : `<p>${escaped}</p>`;
  });
  return htmlLines.join('');
}

/**
 * Safely sanitizes rich HTML from paste or editor while preserving bold, underline, colors,
 * highlights, font sizes, headings, lists, and paragraph alignment.
 */
function sanitizeRichNoteHtml(dirtyHtml?: string): string {
  if (!dirtyHtml) return '';
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return escapeHtmlText(dirtyHtml);
  }
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(dirtyHtml, 'text/html');

    const sanitizeNode = (node: Node): Node | null => {
      if (node.nodeType === Node.TEXT_NODE) {
        return document.createTextNode(node.textContent || '');
      }
      if (node.nodeType !== Node.ELEMENT_NODE) {
        return null;
      }
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();

      if (
        tag === 'script' ||
        tag === 'style' ||
        tag === 'iframe' ||
        tag === 'object' ||
        tag === 'embed' ||
        tag === 'meta' ||
        tag === 'link' ||
        tag === 'svg' ||
        tag === 'math' ||
        tag === 'template' ||
        tag === 'noscript' ||
        tag === 'form' ||
        tag === 'input' ||
        tag === 'button' ||
        tag === 'textarea' ||
        tag === 'select'
      ) {
        return null;
      }

      if (!ALLOWED_RICH_TAGS.has(tag)) {
        const frag = document.createDocumentFragment();
        Array.from(el.childNodes).forEach((child) => {
          const cleanChild = sanitizeNode(child);
          if (cleanChild) frag.appendChild(cleanChild);
        });
        return frag;
      }

      const cleanEl = document.createElement(tag === 'font' ? 'span' : tag);

      // Preserve <font color="..." size="..."> from browser execCommand or Word paste
      if (tag === 'font') {
        const fontColor = el.getAttribute('color');
        if (fontColor && /^[#a-zA-Z0-9(),.\s%-]{1,40}$/.test(fontColor)) {
          cleanEl.style.color = fontColor;
        }
      }

      // Preserve safe inline styles (bold, underline, text color, highlight background, alignment)
      const rawStyle = el.getAttribute('style') || '';
      if (rawStyle) {
        const safeRules: string[] = [];
        rawStyle.split(';').forEach((decl) => {
          const colonIdx = decl.indexOf(':');
          if (colonIdx === -1) return;
          const prop = decl.slice(0, colonIdx).trim().toLowerCase();
          const val = decl.slice(colonIdx + 1).trim();
          if (
            ALLOWED_STYLE_PROPS.has(prop) &&
            val &&
            !/url\s*\(|expression\s*\(|javascript:/i.test(val)
          ) {
            safeRules.push(`${prop}: ${val}`);
          }
        });
        if (safeRules.length > 0) {
          cleanEl.setAttribute('style', safeRules.join('; '));
        }
      }

      Array.from(el.childNodes).forEach((child) => {
        const cleanChild = sanitizeNode(child);
        if (cleanChild) cleanEl.appendChild(cleanChild);
      });

      return cleanEl;
    };

    const container = document.createElement('div');
    Array.from(doc.body.childNodes).forEach((child) => {
      const cleaned = sanitizeNode(child);
      if (cleaned) container.appendChild(cleaned);
    });
    return container.innerHTML;
  } catch {
    return escapeHtmlText(dirtyHtml);
  }
}

function stripHtmlForPreview(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|tr)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[#*`_>-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const OFFICIAL_SWANARH_YOUTUBE_CHANNEL_ID = 'UCk0VikA7fYKBuoJkI_cOxRg';
const CLOUD_RELAY_ORIGIN = 'https://ais-pre-x3aphtm3a4npfd5tmiiqhv-683201169391.asia-southeast1.run.app';

const OFFICIAL_SWANARH_YOUTUBE_VIDEOS: LiveYouTubeFeedVideo[] = [
  {
    videoId: 'JuojeHJ4u4c',
    title: 'A heartfelt message from one of my beloved students in Japan.',
    publishedAt: 'Nov 12, 2026',
  },
  {
    videoId: '-nOET2U31rg',
    title: 'A personal stake',
    publishedAt: 'Nov 10, 2026',
  },
  {
    videoId: 'ypvtik2fgRg',
    title: 'Even as',
    publishedAt: 'Nov 6, 2026',
  },
  {
    videoId: 'zGWCnHqvSSw',
    title: 'Jet lag',
    publishedAt: 'Nov 5, 2026',
  },
  {
    videoId: 'JdcDs1Aj0VE',
    title: 'No matter how',
    publishedAt: 'Nov 4, 2026',
  },
  {
    videoId: 'P2LLq2L5KAA',
    title: '၄ /၂၀၂၆ နှင့် ၅/ ၂၀၂၆ ကြေငြာစာအတွက် ရာထူးဝင်ခွင့်သင်တန်း',
    publishedAt: 'Nov 3, 2026',
  },
  {
    videoId: 'CSJm7Kt33VY',
    title: 'Get over',
    publishedAt: 'Oct 30, 2026',
  },
  {
    videoId: 'DVsIznkQAoI',
    title: 'Compound noun',
    publishedAt: 'Oct 29, 2026',
  },
  {
    videoId: 'YxrztqjZLFU',
    title: 'Back when + Clause',
    publishedAt: 'Oct 27, 2026',
  },
  {
    videoId: 'wubX0qYHAeU',
    title: 'Future Perfect',
    publishedAt: 'Oct 26, 2026',
  },
  {
    videoId: 'twcAmPkXL_A',
    title: 'Future Tense (Part 5)',
    publishedAt: 'Oct 25, 2026',
  },
  {
    videoId: '7sjjyMF4wYk',
    title: 'Future Tense (Part 4)',
    publishedAt: 'Oct 24, 2026',
  },
  {
    videoId: 'DAK2RLg9jtg',
    title: 'Future Tense (Part 3)',
    publishedAt: 'Oct 23, 2026',
  },
  {
    videoId: 'O1keiMKZrPw',
    title: 'Future Tense (Part 2)',
    publishedAt: 'Oct 22, 2026',
  },
  {
    videoId: 'kxyotbO4ZhY',
    title: 'Future Tense (Part 1)',
    publishedAt: 'Oct 21, 2026',
  },
  {
    videoId: '0WmU26TcUeQ',
    title: 'Present and Past Perfect Continuous',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: '9tAjIvvEosQ',
    title: 'Lest',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: '0qXycEEhoy4',
    title: 'Now that (Usage & Examples)',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: 'aRblqAMoiXk',
    title: 'A couple of',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: '9zK663jFzGA',
    title: 'And... as well / as well as',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: 'pZBNDH2Ztns',
    title: 'Now that',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: '6Bby3ND-4og',
    title: 'Have a hard time + Ving',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: 'zfb2BZdW1i4',
    title: 'Go overboard',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: 'rvHxkMuUqZg',
    title: 'As far as',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: 'PxmBf9eqVt8',
    title: 'As long as',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: 'OFK7Q3fXNX8',
    title: 'As soon as',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: '9_B70m3L3Zs',
    title: 'Feel like',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: 'xQA4pvOKyFY',
    title: 'Past Simple',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: 'QDGqPQJpStc',
    title: 'Reach and Arrive',
    publishedAt: 'SwanArh Academy',
  },
  {
    videoId: '6jS8DHNeI1A',
    title: 'What matters most',
    publishedAt: 'SwanArh Academy',
  },
].map((v) => ({
  ...v,
  thumbnailUrl: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
  videoUrl: `https://www.youtube.com/watch?v=${v.videoId}`,
}));

const CLOUD_DEV_RELAY_ORIGIN = 'https://ais-dev-x3aphtm3a4npfd5tmiiqhv-683201169391.asia-southeast1.run.app';
const LIVE_YOUTUBE_CACHE_KEY = 'swanarh_live_youtube_feed_cache_v4';
const LIVE_TIKTOK_CACHE_KEY = 'swanarh_live_tiktok_feed_cache_v5';

const OFFICIAL_SWANARH_TIKTOK_VIDEOS: LiveTikTokFeedVideo[] = sortTikTokVideosNewestFirst(
  [
    {
      videoId: '7719218946133576981',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #အထွေထွေဗဟုသုတ #UCSB #မြန်မာ',
    },
    {
      videoId: '7718797429469908245',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #UCSB #အထွေထွေဗဟုသုတ #ဝင်ခွင့်သင်တန်း',
    },
    {
      videoId: '7718437677497945345',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #UCSB #အထွေထွေဗဟုသုတ #ဝင်ခွင့်သင်တန်း',
    },
    {
      videoId: '7718075848926006548',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #UCSB #အထွေထွေဗဟုသုတ #ဝင်ခွင့်သင်တန်း',
    },
    {
      videoId: '7717612033306266901',
      title:
        'Interjections Part 4 #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #English #UCSB #GED',
    },
    {
      videoId: '7717608132452699413',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #UCSB #အထွေထွေဗဟုသုတ #ဝင်ခွင့်သင်တန်း',
    },
    {
      videoId: '7717230440565787925',
      title:
        'Interjections Part-3 #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #GED #ဝင်ခွင့်သင်တန်း #English',
    },
    {
      videoId: '7717225347414052116',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #UCSB #အထွေထွေဗဟုသုတ #ဝင်ခွင့်သင်တန်း',
    },
    {
      videoId: '7716860262388698388',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #UCSB #အထွေထွေဗဟုသုတ #ဝင်ခွင့်သင်တန်း',
    },
    {
      videoId: '7716472308046646580',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #UCSB #အထွေထွေဗဟုသုတ #ဝင်ခွင့်သင်တန်း',
    },
    {
      videoId: '7713644397006572820',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #UCSB #အထွေထွေဗဟုသုတ #ဝင်ခွင့်သင်တန်း',
    },
    {
      videoId: '7713031781280173332',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #UCSB #အထွေထွေဗဟုသုတ #ဝင်ခွင့်သင်တန်း',
    },
    {
      videoId: '7712894694245567765',
      title:
        'Common Interjections Part 2 #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #English #UCSB #GED',
    },
    {
      videoId: '7712790512268234036',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် #ဆရာဒေါက်တာစည်သူအောင် #စွမ်းအားရာထူးဝင်ခွင့်သင်တန်းနှင့်အင်္ဂလိပ်စာသင်တန်းများ #UCSB #အထွေထွေဗဟုသုတ #ဝင်ခွင့်သင်တန်း',
    },
    {
      videoId: '7712388431933934900',
      title:
        'Common Interjections Part 1 — ဆရာဒေါက်တာစည်သူအောင် (စွမ်းအား ရာထူးဝင်ခွင့်သင်တန်းနှင့် အင်္ဂလိပ်စာသင်တန်းများ #English #UCSB #GED)',
    },
    {
      videoId: '7712381537790168321',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် (အပိုင်း ၁) — UCSB အထွေထွေဗဟုသုတနှင့် ရာထူးဝင်ခွင့် လေ့ကျင့်ခန်း',
    },
    {
      videoId: '7711884806786764052',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် (အပိုင်း ၂) — UCSB အထွေထွေဗဟုသုတနှင့် ရာထူးဝင်ခွင့် လေ့ကျင့်ခန်း',
    },
    {
      videoId: '7711655174200151316',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် (အပိုင်း ၃) — UCSB အထွေထွေဗဟုသုတနှင့် ရာထူးဝင်ခွင့် လေ့ကျင့်ခန်း',
    },
    {
      videoId: '7711330768659762453',
      title:
        'SWANARH Academy သင်တန်းများ အသေးစိတ် စုံစမ်းအပ်နှံရန် လမ်းညွှန် — Dr. Si Thu Aung',
    },
    {
      videoId: '7711274278485773588',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် (အပိုင်း ၄) — UCSB အထွေထွေဗဟုသုတနှင့် ရာထူးဝင်ခွင့် လေ့ကျင့်ခန်း',
    },
    {
      videoId: '7710806847556521217',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် (အပိုင်း ၅) — UCSB အထွေထွေဗဟုသုတနှင့် ရာထူးဝင်ခွင့် လေ့ကျင့်ခန်း',
    },
    {
      videoId: '7710549914119621908',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် (အပိုင်း ၆) — UCSB အထွေထွေဗဟုသုတနှင့် ရာထူးဝင်ခွင့် လေ့ကျင့်ခန်း',
    },
    {
      videoId: '7710086799976172806',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် (အပိုင်း ၇) — UCSB အထွေထွေဗဟုသုတနှင့် ရာထူးဝင်ခွင့် လေ့ကျင့်ခန်း',
    },
    {
      videoId: '7709802131942870292',
      title:
        'SWANARH Academy သင်တန်းအချိန်စာရင်းနှင့် ဆက်သွယ်ရန် လမ်းညွှန် — Dr. Si Thu Aung',
    },
    {
      videoId: '7709800688548580628',
      title:
        'သုတရေးရာ သတင်းစာ ကောက်နုတ်ချက် (အပိုင်း ၈) — UCSB အထွေထွေဗဟုသုတနှင့် ရာထူးဝင်ခွင့် လေ့ကျင့်ခန်း',
    },
    {
      videoId: '7686849242882690324',
      title:
        'PSC/UCSB အကြိုသင်တန်း (MOFA အထူး) — Preparatory Course for Civil Service Officer Recruitment Exam (အရာထမ်း ဝင်ခွင့်စာမေးပွဲ အကြိုပြင်ဆင်မှုသင်တန်း)',
    },
    {
      videoId: '7632240573637741845',
      title: 'By + Ving အသုံးပြုပုံ ရှင်းလင်းချက် — Dr. Si Thu Aung (Swanarh Academy English)',
    },
    {
      videoId: '7606326061525208340',
      title:
        'Wh-Cleft Sentences, Emphasis with “Do/Does/Did”, Fronting & CLEFT + RELATIVE CLAUSE (Double Structure) — English Grammar Lesson',
    },
  ].map((v) => ({
    ...v,
    timestampMs: decodeTikTokSnowflakeTimestampMs(v.videoId),
    publishedAt: formatTikTokUploadDate(v.videoId),
    videoUrl: `https://www.tiktok.com/@dr..si.thu.aung.s/video/${v.videoId}`,
  }))
);

export const LibraryView: React.FC<LibraryViewProps> = ({
  course,
  currentUser,
  onRefresh,
  onNavigateTab,
  initialItemId,
  onConsumedInitialItem,
}) => {
  const activeCourse = course || GLOBAL_LIBRARY_COURSE_FALLBACK;
  const isStaff = currentUser.role === 'admin' || currentUser.role === 'co_admin';

  const [filterTab, setFilterTab] = useState<LibraryFilterTab>('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [roomCourseFilter, setRoomCourseFilter] = useState<string>('all');
  const [roomCategoryFilter, setRoomCategoryFilter] = useState<string>('all');
  const [ytPlaylistSearch, setYtPlaylistSearch] = useState('');
  const [ttPlaylistSearch, setTtPlaylistSearch] = useState('');
  const [showAdminQuickSyncYt, setShowAdminQuickSyncYt] = useState(false);
  const [showAdminQuickSyncTt, setShowAdminQuickSyncTt] = useState(false);
  const [showUploadDropdown, setShowUploadDropdown] = useState(false);
  const [libraryReadsTick, setLibraryReadsTick] = useState(0);
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`library_bookmarks_${currentUser.id}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Instructor preview & management states
  const [previewAsRestrictedStudent, setPreviewAsRestrictedStudent] = useState(false);
  const [showEditorModal, setShowEditorModal] = useState(false);
  const [editingItem, setEditingItem] = useState<LibraryItem | null>(null);
  const [showChannelSettingsModal, setShowChannelSettingsModal] = useState(false);
  const [showAccessInspectorModal, setShowAccessInspectorModal] = useState(false);
  const [activeReaderItem, setActiveReaderItem] = useState<LibraryItem | null>(null);

  // Automatically pause seasonal particles inside the distraction-free Library Reading Room
  useSeasonalFocusPause('library-reader-view', Boolean(activeReaderItem));

  // Reader appearance states
  const [readerFontSize, setReaderFontSize] = useState<number>(17);
  const [readerTheme, setReaderTheme] = useState<'light' | 'sepia' | 'dark'>('sepia');

  // Live Auto-Sync YouTube & TikTok Channel Feed states (Pre-seeded with official @swanarhacademy & @dr..si.thu.aung.s videos so 0ms blank state never happens)
  const [liveYtVideos, setLiveYtVideos] = useState<LiveYouTubeFeedVideo[]>(() => {
    try {
      const cachedRaw = localStorage.getItem(LIVE_YOUTUBE_CACHE_KEY);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const map = new Map<string, LiveYouTubeFeedVideo>();
          [...parsed, ...OFFICIAL_SWANARH_YOUTUBE_VIDEOS].forEach((v: LiveYouTubeFeedVideo) => {
            if (v && /^[a-zA-Z0-9_-]{11}$/.test(v.videoId) && !map.has(v.videoId)) {
              map.set(v.videoId, {
                videoId: v.videoId,
                title: v.title || 'SwanArh Academy Video',
                publishedAt: v.publishedAt || 'SwanArh Academy',
                thumbnailUrl:
                  v.thumbnailUrl || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
                videoUrl: v.videoUrl || `https://www.youtube.com/watch?v=${v.videoId}`,
              });
            }
          });
          return Array.from(map.values());
        }
      }
    } catch {
      // ignore storage error
    }
    return OFFICIAL_SWANARH_YOUTUBE_VIDEOS;
  });
  const [liveYtChannelId, setLiveYtChannelId] = useState<string>(
    () => OFFICIAL_SWANARH_YOUTUBE_CHANNEL_ID
  );
  const [activeLiveYtVideoId, setActiveLiveYtVideoId] = useState<string>(
    () => OFFICIAL_SWANARH_YOUTUBE_VIDEOS[0]?.videoId || 'JuojeHJ4u4c'
  );
  const userManuallyPickedYtRef = React.useRef<boolean>(false);

  const [liveTtVideos, setLiveTtVideos] = useState<LiveTikTokFeedVideo[]>(() => {
    try {
      const cachedRaw =
        localStorage.getItem(LIVE_TIKTOK_CACHE_KEY) ||
        localStorage.getItem('swanarh_live_tiktok_feed_cache_v4');
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const map = new Map<string, LiveTikTokFeedVideo>();
          [...parsed, ...OFFICIAL_SWANARH_TIKTOK_VIDEOS].forEach((v: LiveTikTokFeedVideo) => {
            if (v && /^\d{15,22}$/.test(v.videoId) && !map.has(v.videoId)) {
              map.set(v.videoId, {
                ...v,
                timestampMs: v.timestampMs || decodeTikTokSnowflakeTimestampMs(v.videoId),
                publishedAt: formatTikTokUploadDate(v.videoId, v.publishedAt),
              });
            }
          });
          return sortTikTokVideosNewestFirst(Array.from(map.values()));
        }
      }
    } catch {
      // ignore storage error
    }
    return OFFICIAL_SWANARH_TIKTOK_VIDEOS;
  });
  const [activeLiveTtVideoId, setActiveLiveTtVideoId] = useState<string>(
    () => OFFICIAL_SWANARH_TIKTOK_VIDEOS[0]?.videoId || '7719218946133576981'
  );
  const userManuallyPickedTtRef = React.useRef<boolean>(false);
  const lastChannelSyncAtRef = React.useRef<number>(0);
  const [tiktokPlayerMode, setTiktokPlayerMode] = useState<'player_v1' | 'embed_v2'>('player_v1');
  const [isSyncingChannels, setIsSyncingChannels] = useState(false);
  const [quickSyncYtLink, setQuickSyncYtLink] = useState('');
  const [quickSyncTtLink, setQuickSyncTtLink] = useState('');
  const [isQuickSyncingLink, setIsQuickSyncingLink] = useState(false);

  const [toastMessage, setToastMessage] = useState<{
    type: 'success' | 'info' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [isSavingItem, setIsSavingItem] = useState(false);
  const [announcingItemId, setAnnouncingItemId] = useState<string | null>(null);

  // Form states for Create / Edit Library Item
  const [formType, setFormType] = useState<LibraryItemType>('long_note');
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formCategory, setFormCategory] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formFileUrl, setFormFileUrl] = useState('');
  const [formFileName, setFormFileName] = useState('');
  const [formFileSize, setFormFileSize] = useState('');
  const [formVideoUrl, setFormVideoUrl] = useState('');
  const [formIsPinned, setFormIsPinned] = useState(false);
  const [formWatermark, setFormWatermark] = useState(true);
  const [formAllowDownload, setFormAllowDownload] = useState(false);
  const [formNotifyStream, setFormNotifyStream] = useState(true);
  const [formRules, setFormRules] = useState<LibraryAccessRules>({
    enabled: true,
    allowedCourseIds: [],
    blockedCourseIds: [],
    minAttendancePercentage: 80,
    requireAllExamsSubmitted: true,
    requireAllExamsPassed: false,
    requireAllDataFormsSubmitted: true,
    hideWhenRestricted: true,
  });
  const [isFetchingOembed, setIsFetchingOembed] = useState(false);
  const [isUploadingEbookFile, setIsUploadingEbookFile] = useState(false);
  const richEditorRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onReadsUpdated = () => setLibraryReadsTick((t) => t + 1);
    window.addEventListener(LIBRARY_READS_UPDATED_EVENT, onReadsUpdated);
    return () => window.removeEventListener(LIBRARY_READS_UPDATED_EVENT, onReadsUpdated);
  }, []);

  const handleMarkItemRead = (itemId: string) => {
    if (currentUser.role === 'student') {
      markLibraryItemRead(currentUser.id, itemId);
    }
  };

  const handleOpenReaderItem = (item: LibraryItem) => {
    handleMarkItemRead(item.id);
    setActiveReaderItem(item);
  };

  const execRichCommand = (command: string, value?: string) => {
    const editor = richEditorRef.current;
    if (!editor) return;
    editor.focus();
    try {
      document.execCommand('styleWithCSS', false, 'true');
    } catch {
      // ignore
    }
    document.execCommand(command, false, value);
    setFormContent(sanitizeRichNoteHtml(editor.innerHTML));
  };

  const handleRichEditorPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const htmlData = e.clipboardData.getData('text/html');
    const textData = e.clipboardData.getData('text/plain');
    if (htmlData && htmlData.trim()) {
      e.preventDefault();
      const cleanHtml = sanitizeRichNoteHtml(htmlData);
      document.execCommand('insertHTML', false, cleanHtml);
      if (richEditorRef.current) {
        setFormContent(sanitizeRichNoteHtml(richEditorRef.current.innerHTML));
      }
    } else if (textData) {
      e.preventDefault();
      const formattedPlain = convertPlainNoteToRichHtml(textData);
      document.execCommand('insertHTML', false, formattedPlain);
      if (richEditorRef.current) {
        setFormContent(sanitizeRichNoteHtml(richEditorRef.current.innerHTML));
      }
    }
  };

  const channelConfig: LibraryChannelConfig = ClassroomDB.getLibraryChannelConfig(
    activeCourse.id
  );
  const [cfgYoutubeUrl, setCfgYoutubeUrl] = useState(channelConfig.youtubeChannelUrl);
  const [cfgYoutubeChannelId, setCfgYoutubeChannelId] = useState(
    channelConfig.youtubeChannelId || ''
  );
  const [cfgTiktokUrl, setCfgTiktokUrl] = useState(channelConfig.tiktokProfileUrl);
  const [cfgAutoEmbed, setCfgAutoEmbed] = useState(channelConfig.autoEmbedLiveFeeds);
  const [cfgDefaultRules, setCfgDefaultRules] = useState<LibraryAccessRules>(
    channelConfig.defaultEbookNoteAccessRules
  );

  // All courses in the academy so teachers can configure class-level visibility (Allowed / Blocked Classes)
  const allManagedCourses = useMemo(() => {
    const adminUser =
      ClassroomDB.getAllUsers().find((u) => u.role === 'admin') || currentUser;
    return ClassroomDB.getCourses(adminUser);
  }, [currentUser, showEditorModal, libraryReadsTick]);

  const showToast = (
    text: string,
    type: 'success' | 'info' | 'warning' | 'error' = 'success'
  ) => {
    setToastMessage({ type, text });
    setTimeout(() => setToastMessage(null), type === 'error' ? 7500 : 4500);
  };

  // Fetch all YouTube & TikTok videos automatically from the channels + Supabase Cloud (works on Cloud Run AND static GitHub Pages)
  const syncLiveChannelFeeds = async (force: boolean = false) => {
    setIsSyncingChannels(true);
    try {
      const ytHandle = extractYouTubeHandle(channelConfig.youtubeChannelUrl);
      const isDefaultSwanarh = ytHandle.toLowerCase() === '@swanarhacademy';
      const cid =
        channelConfig.youtubeChannelId ||
        (isDefaultSwanarh ? OFFICIAL_SWANARH_YOUTUBE_CHANNEL_ID : '');
      const ttHandle = extractTikTokHandle(channelConfig.tiktokProfileUrl);

      const mergeYouTubeVideos = (incomingLists: LiveYouTubeFeedVideo[][]) => {
        const mergedMap = new Map<string, LiveYouTubeFeedVideo>();
        for (const list of incomingLists) {
          for (const v of list) {
            if (v && /^[a-zA-Z0-9_-]{11}$/.test(v.videoId) && !mergedMap.has(v.videoId)) {
              mergedMap.set(v.videoId, {
                videoId: v.videoId,
                title: v.title || 'SwanArh Academy Video',
                publishedAt: v.publishedAt || 'SwanArh Academy',
                thumbnailUrl:
                  v.thumbnailUrl || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
                videoUrl: v.videoUrl || `https://www.youtube.com/watch?v=${v.videoId}`,
              });
            }
          }
        }
        if (isDefaultSwanarh) {
          OFFICIAL_SWANARH_YOUTUBE_VIDEOS.forEach((v) => {
            if (!mergedMap.has(v.videoId)) {
              mergedMap.set(v.videoId, v);
            }
          });
        }
        return Array.from(mergedMap.values());
      };

      const cacheBuster = force ? `&_t=${Date.now()}` : '';
      const ytQuery = `handle=${encodeURIComponent(ytHandle)}&channelId=${encodeURIComponent(
        cid
      )}${force ? '&force=1' : ''}${cacheBuster}`;
      const ttQuery = `handle=${encodeURIComponent(ttHandle)}${force ? '&force=1' : ''}${cacheBuster}`;

      // Tier 1: Same-origin API -> Tier 2: Cloud Run Relays -> Tier 3: Public RSS2JSON Fallback (with cache-busting on force)
      const fetchYouTubeFeedWithFallbacks = async (): Promise<{
        videos: LiveYouTubeFeedVideo[];
        channelId: string;
      } | null> => {
        const endpoints = [
          `/api/youtube-feed?${ytQuery}`,
          `${CLOUD_RELAY_ORIGIN}/api/youtube-feed?${ytQuery}`,
          `${CLOUD_DEV_RELAY_ORIGIN}/api/youtube-feed?${ytQuery}`,
        ];
        for (const ep of endpoints) {
          try {
            const resp = await fetch(ep, { cache: 'no-store' });
            if (!resp.ok) continue;
            const contentType = resp.headers.get('content-type') || '';
            if (!contentType.includes('application/json')) continue;
            const data = await resp.json();
            if (Array.isArray(data?.videos) && data.videos.length > 0) {
              return {
                videos: data.videos,
                channelId: data.channelId || cid,
              };
            }
          } catch {
            // try next endpoint
          }
        }

        // Tier 3: Pure Client-Side Public RSS-to-JSON Fallback (for static hosting if Cloud Run relay is unreachable)
        if (cid) {
          try {
            const rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(
              cid
            )}${force ? `&_t=${Math.floor(Date.now() / 60000)}` : ''}`;
            const rss2JsonRes = await fetch(
              `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rssUrl)}`
            );
            if (rss2JsonRes.ok) {
              const rssData = await rss2JsonRes.json();
              if (Array.isArray(rssData?.items) && rssData.items.length > 0) {
                const parsed: LiveYouTubeFeedVideo[] = [];
                for (const item of rssData.items) {
                  const vid =
                    extractYouTubeVideoId(String(item.link || '')) ||
                    String(item.guid || '').replace(/^yt:video:/, '');
                  if (/^[a-zA-Z0-9_-]{11}$/.test(vid)) {
                    let formattedDate = String(item.pubDate || 'SwanArh Academy');
                    try {
                      const d = new Date(formattedDate);
                      if (!Number.isNaN(d.getTime())) {
                        formattedDate = d.toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        });
                      }
                    } catch {
                      // keep raw
                    }
                    parsed.push({
                      videoId: vid,
                      title: String(item.title || 'SwanArh Academy Video').trim(),
                      publishedAt: formattedDate,
                      thumbnailUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
                      videoUrl: `https://www.youtube.com/watch?v=${vid}`,
                    });
                  }
                }
                if (parsed.length > 0) {
                  return { videos: parsed, channelId: cid };
                }
              }
            }
          } catch {
            // ignore fallback error
          }
        }
        return null;
      };

      const fetchTikTokFeedWithFallbacks = async (): Promise<LiveTikTokFeedVideo[] | null> => {
        const endpoints = [
          `/api/tiktok-feed?${ttQuery}`,
          `${CLOUD_RELAY_ORIGIN}/api/tiktok-feed?${ttQuery}`,
          `${CLOUD_DEV_RELAY_ORIGIN}/api/tiktok-feed?${ttQuery}`,
        ];
        for (const ep of endpoints) {
          try {
            const resp = await fetch(ep, { cache: 'no-store' });
            if (!resp.ok) continue;
            const contentType = resp.headers.get('content-type') || '';
            if (!contentType.includes('application/json')) continue;
            const data = await resp.json();
            if (Array.isArray(data?.videos) && data.videos.length > 0) {
              return data.videos;
            }
          } catch {
            // try next endpoint
          }
        }

        // Tier 3: Supabase Edge Function `channel-feeds` (enables live TikTok refresh even on static GitHub Pages)
        try {
          const { data: fnData, error: fnErr } = await supabase.functions.invoke('channel-feeds', {
            body: { platform: 'tiktok', handle: ttHandle, force },
          });
          if (!fnErr && Array.isArray(fnData?.videos) && fnData.videos.length > 0) {
            return fnData.videos;
          }
        } catch {
          // ignore if edge function is not yet deployed
        }

        return null;
      };

      // Pull from API / Relays AND Supabase Cloud (`libfeed-live-channels` + library items) in parallel!
      const [ytPayload, ttVideos, cloudLiveFeeds, libraryCloudChanged] = await Promise.all([
        fetchYouTubeFeedWithFallbacks(),
        fetchTikTokFeedWithFallbacks(),
        SupabaseService.getRemoteLiveChannelFeeds(force),
        ClassroomDB.syncLibraryFromCloud(course?.id, true),
      ]);

      if (libraryCloudChanged) {
        onRefresh();
      }

      const combinedYtIncoming: LiveYouTubeFeedVideo[][] = [];
      if (ytPayload && ytPayload.videos.length > 0) {
        combinedYtIncoming.push(ytPayload.videos);
      }
      if (cloudLiveFeeds && cloudLiveFeeds.youtubeVideos.length > 0) {
        combinedYtIncoming.push(cloudLiveFeeds.youtubeVideos);
      }

      const mergedYt = mergeYouTubeVideos(combinedYtIncoming);
      if (mergedYt.length > 0) {
        setLiveYtVideos(mergedYt);
        try {
          localStorage.setItem(LIVE_YOUTUBE_CACHE_KEY, JSON.stringify(mergedYt));
        } catch {
          // ignore storage quota
        }
        if (force || !userManuallyPickedYtRef.current) {
          if (mergedYt[0]?.videoId) {
            setActiveLiveYtVideoId(mergedYt[0].videoId);
          }
        } else {
          setActiveLiveYtVideoId((prev) =>
            prev && mergedYt.some((v) => v.videoId === prev) ? prev : mergedYt[0].videoId
          );
        }
        const resolvedCid = ytPayload?.channelId || cloudLiveFeeds?.youtubeChannelId || cid;
        if (resolvedCid) {
          setLiveYtChannelId(resolvedCid);
        }
      }

      const isDefaultTikTok = ttHandle.toLowerCase() === 'dr..si.thu.aung.s';
      const mergeTikTokVideos = (incomingLists: LiveTikTokFeedVideo[][]) => {
        const mergedMap = new Map<string, LiveTikTokFeedVideo>();
        for (const list of incomingLists) {
          for (const v of list) {
            if (v && /^\d{15,22}$/.test(v.videoId)) {
              const existing = mergedMap.get(v.videoId);
              const fallbackOfficial = OFFICIAL_SWANARH_TIKTOK_VIDEOS.find(
                (o) => o.videoId === v.videoId
              );
              const candidateTitle =
                v.title && !v.title.endsWith('TikTok Video')
                  ? v.title
                  : existing?.title && !existing.title.endsWith('TikTok Video')
                  ? existing.title
                  : fallbackOfficial?.title || `Dr. Si Thu Aung (@${ttHandle}) TikTok Video`;
              const tsMs = v.timestampMs || decodeTikTokSnowflakeTimestampMs(v.videoId);
              mergedMap.set(v.videoId, {
                videoId: v.videoId,
                title: candidateTitle,
                timestampMs: tsMs || undefined,
                publishedAt: formatTikTokUploadDate(v.videoId, v.publishedAt || existing?.publishedAt),
                thumbnailUrl: v.thumbnailUrl || existing?.thumbnailUrl,
                videoUrl:
                  v.videoUrl ||
                  existing?.videoUrl ||
                  `https://www.tiktok.com/@${ttHandle}/video/${v.videoId}`,
              });
            }
          }
        }
        if (isDefaultTikTok) {
          OFFICIAL_SWANARH_TIKTOK_VIDEOS.forEach((v) => {
            if (!mergedMap.has(v.videoId)) {
              mergedMap.set(v.videoId, v);
            }
          });
        }
        return sortTikTokVideosNewestFirst(Array.from(mergedMap.values()));
      };

      const combinedTtIncoming: LiveTikTokFeedVideo[][] = [];
      if (ttVideos && ttVideos.length > 0) {
        combinedTtIncoming.push(ttVideos);
      }
      if (cloudLiveFeeds && cloudLiveFeeds.tiktokVideos.length > 0) {
        combinedTtIncoming.push(cloudLiveFeeds.tiktokVideos);
      }

      const mergedTt = mergeTikTokVideos(combinedTtIncoming);

      // Enrich any generic TikTok titles client-side via CORS-friendly oEmbed
      const needsTitleEnrichment = mergedTt
        .slice(0, 6)
        .filter((v) => !v.title || v.title.endsWith('TikTok Video'));
      if (needsTitleEnrichment.length > 0) {
        await Promise.allSettled(
          needsTitleEnrichment.map(async (v) => {
            const targetUrl =
              v.videoUrl || `https://www.tiktok.com/@${ttHandle}/video/${v.videoId}`;
            for (const oembedUrl of [
              `https://www.tiktok.com/oembed?url=${encodeURIComponent(targetUrl)}`,
              `https://noembed.com/embed?url=${encodeURIComponent(targetUrl)}`,
            ]) {
              try {
                const r = await fetch(oembedUrl);
                if (!r.ok) continue;
                const d = await r.json();
                if (d?.title && String(d.title).trim()) {
                  v.title = String(d.title).trim().slice(0, 200);
                  if (d.thumbnail_url && !v.thumbnailUrl) {
                    v.thumbnailUrl = String(d.thumbnail_url);
                  }
                  break;
                }
              } catch {
                // try next oembed
              }
            }
          })
        );
      }

      if (mergedTt.length > 0) {
        setLiveTtVideos(mergedTt);
        try {
          localStorage.setItem(LIVE_TIKTOK_CACHE_KEY, JSON.stringify(mergedTt));
        } catch {
          // ignore storage quota
        }
        if (force || !userManuallyPickedTtRef.current) {
          if (mergedTt[0]?.videoId) {
            setActiveLiveTtVideoId(mergedTt[0].videoId);
          }
        } else {
          setActiveLiveTtVideoId((prev) =>
            prev && mergedTt.some((v) => v.videoId === prev) ? prev : mergedTt[0].videoId
          );
        }
      }

      // Persist merged live feeds back to Supabase Cloud whenever ANY newly discovered video ID is missing from cloud
      // (Previously compared `.length > cloud.length`, which failed because TikTok embed returns ~13 newest videos while cloud holds 18+)
      const cloudYtIdSet = new Set((cloudLiveFeeds?.youtubeVideos || []).map((v) => v.videoId));
      const cloudTtIdSet = new Set((cloudLiveFeeds?.tiktokVideos || []).map((v) => v.videoId));
      const hasNewYtForCloud = mergedYt.some((v) => !cloudYtIdSet.has(v.videoId));
      const hasNewTtForCloud = mergedTt.some((v) => !cloudTtIdSet.has(v.videoId));
      if (force || hasNewYtForCloud || hasNewTtForCloud) {
        SupabaseService.upsertRemoteLiveChannelFeeds({
          youtubeChannelId: ytPayload?.channelId || cid,
          youtubeVideos: mergedYt,
          tiktokVideos: mergedTt,
        }).catch(() => {});
      }
      lastChannelSyncAtRef.current = Date.now();

      if (force) {
        onRefresh();
        showToast(
          `Sync အောင်မြင်ပါသည်! YouTube (${mergedYt.length}) ခု နှင့် TikTok (${mergedTt.length}) ခု အသစ်ဆုံးဗီဒီယိုများကို အပေါ်ဆုံး (#1) တွင် ပြသထားပါပြီ။`,
          'success'
        );
      }
    } catch {
      if (force) {
        showToast('ဗီဒီယိုစာရင်း Sync ဆွဲပြီးပါပြီ။', 'info');
      }
    } finally {
      setIsSyncingChannels(false);
    }
  };

  // 1-Click Instant Video Link Sync (Allows Admin/Co-Admin to paste any brand-new YouTube or TikTok URL and push it to #1 for all students in <50ms)
  const handleQuickVideoLinkSync = async (
    rawUrl: string,
    targetPlatform: 'youtube' | 'tiktok'
  ) => {
    const cleanUrl = (rawUrl || '').trim();
    if (!cleanUrl) {
      showToast(
        targetPlatform === 'youtube'
          ? 'ကျေးဇူးပြု၍ YouTube Video Link သို့မဟုတ် Video ID ထည့်ပေးပါ။'
          : 'ကျေးဇူးပြု၍ TikTok Video Link သို့မဟုတ် Video ID ထည့်ပေးပါ။',
        'warning'
      );
      return;
    }

    setIsQuickSyncingLink(true);
    try {
      let videoId =
        targetPlatform === 'youtube'
          ? extractYouTubeVideoId(cleanUrl)
          : extractTikTokVideoId(cleanUrl);
      let title = '';
      let thumbnailUrl = '';
      let publishedAt = new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      let canonicalUrl = cleanUrl;

      // Step 1: Try server/relay `/api/resolve-video-link` (resolves mobile vt.tiktok.com short links too)
      const resolveEndpoints = [
        `/api/resolve-video-link?url=${encodeURIComponent(cleanUrl)}`,
        `${CLOUD_RELAY_ORIGIN}/api/resolve-video-link?url=${encodeURIComponent(cleanUrl)}`,
        `${CLOUD_DEV_RELAY_ORIGIN}/api/resolve-video-link?url=${encodeURIComponent(cleanUrl)}`,
      ];
      for (const ep of resolveEndpoints) {
        try {
          const resp = await fetch(ep, { cache: 'no-store' });
          if (!resp.ok) continue;
          const ct = resp.headers.get('content-type') || '';
          if (!ct.includes('application/json')) continue;
          const data = await resp.json();
          if (data?.videoId) {
            videoId = String(data.videoId);
            title = String(data.title || '').trim();
            thumbnailUrl = String(data.thumbnailUrl || '').trim();
            publishedAt = String(data.publishedAt || publishedAt).trim();
            canonicalUrl = String(data.videoUrl || canonicalUrl).trim();
            break;
          }
        } catch {
          // try next
        }
      }

      // Step 2: Client-side oEmbed fallback (works on static GitHub Pages without backend)
      if (!title && (videoId || cleanUrl.startsWith('http'))) {
        const lookupUrl =
          targetPlatform === 'youtube'
            ? videoId
              ? `https://www.youtube.com/watch?v=${videoId}`
              : cleanUrl
            : videoId
            ? `https://www.tiktok.com/@${extractTikTokHandle(channelConfig.tiktokProfileUrl)}/video/${videoId}`
            : cleanUrl;

        const oembedUrls =
          targetPlatform === 'youtube'
            ? [
                `https://www.youtube.com/oembed?url=${encodeURIComponent(lookupUrl)}&format=json`,
                `https://noembed.com/embed?url=${encodeURIComponent(lookupUrl)}`,
              ]
            : [
                `https://www.tiktok.com/oembed?url=${encodeURIComponent(lookupUrl)}`,
                `https://noembed.com/embed?url=${encodeURIComponent(lookupUrl)}`,
              ];

        for (const oe of oembedUrls) {
          try {
            const res = await fetch(oe);
            if (!res.ok) continue;
            const d = await res.json();
            if (d?.title) {
              title = String(d.title).trim().slice(0, 200);
            }
            if (d?.thumbnail_url && !thumbnailUrl) {
              thumbnailUrl = String(d.thumbnail_url);
            }
            if (!videoId && d?.html) {
              const m = String(d.html).match(/data-video-id="(\d{15,22})"/i);
              if (m && m[1]) videoId = m[1];
            }
            if (title) break;
          } catch {
            // ignore
          }
        }
      }

      if (!videoId) {
        showToast(
          targetPlatform === 'youtube'
            ? 'YouTube Video ID ရှာမတွေ့ပါ။ Link အပြည့်အစုံ (ဥပမာ https://youtu.be/...) ထည့်ပေးပါ။'
            : 'TikTok Video ID ရှာမတွေ့ပါ။ TikTok Video Link အပြည့်အစုံ (ဥပမာ https://www.tiktok.com/@.../video/...) ထည့်ပေးပါ။',
          'warning'
        );
        return;
      }

      if (targetPlatform === 'youtube') {
        const newYtVideo: LiveYouTubeFeedVideo = {
          videoId,
          title: title || `SwanArh Academy YouTube Lesson (${publishedAt})`,
          publishedAt,
          thumbnailUrl: thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
        };
        const nextYtList = [
          newYtVideo,
          ...liveYtVideos.filter((v) => v.videoId !== videoId),
        ];
        setLiveYtVideos(nextYtList);
        setActiveLiveYtVideoId(videoId);
        userManuallyPickedYtRef.current = true;
        setQuickSyncYtLink('');
        try {
          localStorage.setItem(LIVE_YOUTUBE_CACHE_KEY, JSON.stringify(nextYtList));
        } catch {
          // ignore
        }

        ClassroomDB.saveLibraryItem(
          {
            course: activeCourse,
            itemType: 'youtube',
            title: newYtVideo.title,
            subtitle: `${extractYouTubeHandle(channelConfig.youtubeChannelUrl)} • YouTube Video`,
            category: 'YouTube သင်ခန်းစာ',
            description: newYtVideo.title,
            videoUrl: newYtVideo.videoUrl,
            embedId: videoId,
            channelHandle: extractYouTubeHandle(channelConfig.youtubeChannelUrl),
            isPinned: true,
            watermarkProtected: false,
            allowDownload: false,
            accessRules: {
              enabled: false,
              minAttendancePercentage: 80,
              requireAllExamsSubmitted: false,
              requireAllExamsPassed: false,
              requireAllDataFormsSubmitted: false,
              hideWhenRestricted: false,
            },
          },
          currentUser
        );

        await SupabaseService.upsertRemoteLiveChannelFeeds({
          youtubeChannelId: liveYtChannelId,
          youtubeVideos: nextYtList,
          tiktokVideos: liveTtVideos,
        });

        onRefresh();
        showToast(`YouTube ဗီဒီယိုအသစ် "${newYtVideo.title}" ကို #1 တွင် ချက်ချင်း Sync သွင်းပြီးပါပြီ!`, 'success');
      } else {
        const ttHandle = extractTikTokHandle(channelConfig.tiktokProfileUrl);
        const tsMs = decodeTikTokSnowflakeTimestampMs(videoId) || Date.now();
        const resolvedDate = formatTikTokUploadDate(videoId, publishedAt);
        const newTtVideo: LiveTikTokFeedVideo = {
          videoId,
          title: title || `Dr. Si Thu Aung (@${ttHandle}) TikTok Lesson (${resolvedDate})`,
          publishedAt: resolvedDate,
          timestampMs: tsMs,
          thumbnailUrl: thumbnailUrl || undefined,
          videoUrl: canonicalUrl.includes('/video/')
            ? canonicalUrl
            : `https://www.tiktok.com/@${ttHandle}/video/${videoId}`,
        };
        const nextTtList = sortTikTokVideosNewestFirst([
          newTtVideo,
          ...liveTtVideos.filter((v) => v.videoId !== videoId),
        ]);
        setLiveTtVideos(nextTtList);
        setActiveLiveTtVideoId(videoId);
        userManuallyPickedTtRef.current = true;
        setQuickSyncTtLink('');
        try {
          localStorage.setItem(LIVE_TIKTOK_CACHE_KEY, JSON.stringify(nextTtList));
        } catch {
          // ignore
        }

        ClassroomDB.saveLibraryItem(
          {
            course: activeCourse,
            itemType: 'tiktok',
            title: newTtVideo.title,
            subtitle: `@${ttHandle} • TikTok Video`,
            category: 'TikTok ဗီဒီယို',
            description: newTtVideo.title,
            videoUrl: newTtVideo.videoUrl,
            embedId: videoId,
            channelHandle: `@${ttHandle}`,
            isPinned: true,
            watermarkProtected: false,
            allowDownload: false,
            accessRules: {
              enabled: false,
              minAttendancePercentage: 80,
              requireAllExamsSubmitted: false,
              requireAllExamsPassed: false,
              requireAllDataFormsSubmitted: false,
              hideWhenRestricted: false,
            },
          },
          currentUser
        );

        await SupabaseService.upsertRemoteLiveChannelFeeds({
          youtubeChannelId: liveYtChannelId,
          youtubeVideos: liveYtVideos,
          tiktokVideos: nextTtList,
        });

        onRefresh();
        showToast(`TikTok ဗီဒီယိုအသစ် "${newTtVideo.title}" ကို #1 တွင် ချက်ချင်း Sync သွင်းပြီးပါပြီ!`, 'success');
      }
    } finally {
      setIsQuickSyncingLink(false);
    }
  };

  useEffect(() => {
    ClassroomDB.syncLibraryFromCloud(course?.id, true).then((changed) => {
      if (changed) onRefresh();
    });
    syncLiveChannelFeeds(false);

    // Auto-poll YouTube & TikTok channels every 60 seconds and on tab focus so new uploads appear automatically
    const pollInterval = window.setInterval(() => {
      syncLiveChannelFeeds(false);
    }, 60 * 1000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        syncLiveChannelFeeds(false);
        ClassroomDB.syncLibraryFromCloud(course?.id, true).then((changed) => {
          if (changed) onRefresh();
        });
      }
    };
    const handleRealtimeSync = () => {
      onRefresh();
      if (Date.now() - lastChannelSyncAtRef.current > 10_000) {
        syncLiveChannelFeeds(false);
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('classroom-realtime-sync', handleRealtimeSync);

    return () => {
      window.clearInterval(pollInterval);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('classroom-realtime-sync', handleRealtimeSync);
    };
  }, [activeCourse.id]);

  // Trigger a fresh sync when switching directly to the TikTok or YouTube tab if stale (>20s)
  useEffect(() => {
    if (
      (filterTab === 'tiktok' || filterTab === 'youtube') &&
      Date.now() - lastChannelSyncAtRef.current > 20_000
    ) {
      syncLiveChannelFeeds(false);
    }
  }, [filterTab]);

  const toggleBookmark = (itemId: string) => {
    const next = bookmarkedIds.includes(itemId)
      ? bookmarkedIds.filter((id) => id !== itemId)
      : [...bookmarkedIds, itemId];
    setBookmarkedIds(next);
    try {
      localStorage.setItem(`library_bookmarks_${currentUser.id}`, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const allItems = ClassroomDB.getLibraryItems(course?.id);

  // Current student's own eligibility status against default rules
  const myDefaultEligibility = useMemo(() => {
    return ClassroomDB.evaluateLibraryItemAccess(
      activeCourse.id,
      currentUser,
      channelConfig.defaultEbookNoteAccessRules
    );
  }, [activeCourse.id, currentUser, channelConfig.defaultEbookNoteAccessRules]);

  // Evaluate access for each item (YouTube & TikTok videos are ALWAYS allowed and visible for all students)
  const evaluatedItems = useMemo(() => {
    return allItems.map((item) => {
      const isVideoItem = item.itemType === 'youtube' || item.itemType === 'tiktok';
      const realAccess = ClassroomDB.evaluateLibraryItemAccess(
        item.courseId || activeCourse.id,
        currentUser,
        item.accessRules,
        item.itemType
      );
      if (
        !isVideoItem &&
        isStaff &&
        previewAsRestrictedStudent &&
        item.accessRules?.enabled
      ) {
        return {
          item,
          access: {
            ...realAccess,
            allowed: false,
            hideCompletely: Boolean(item.accessRules.hideWhenRestricted),
            attendancePct: 65,
            requiredAttendancePct: item.accessRules.minAttendancePercentage || 80,
            attendanceMet: false,
            examsMet: !item.accessRules.requireAllExamsSubmitted,
            dataFormsMet: !item.accessRules.requireAllDataFormsSubmitted,
            missingReasons: [
              `Roll Call အနည်းဆုံး ${
                item.accessRules.minAttendancePercentage || 80
              }% ပြည့်မီရန် လိုအပ်ပါသည် (လက်ရှိ နမူနာ Roll Call: 65%)`,
              ...(item.accessRules.requireAllExamsSubmitted
                ? ['Exam စာမေးပွဲ ဖြေဆိုပြီးသူ ဖြစ်ရပါမည်']
                : []),
              ...(item.accessRules.requireAllDataFormsSubmitted
                ? ['ကျောင်းသားအချက်အလက် Form ဖြည့်သွင်းပြီးသူ ဖြစ်ရပါမည်']
                : []),
            ],
          },
        };
      }
      return { item, access: realAccess };
    });
  }, [allItems, activeCourse.id, currentUser, isStaff, previewAsRestrictedStudent]);

  // Filter items according to visibility rules & global search (keep all types so each room & count stays accurate)
  const visibleEvaluatedItems = useMemo(() => {
    return evaluatedItems.filter(({ item, access }) => {
      if ((!isStaff || previewAsRestrictedStudent) && !access.allowed && access.hideCompletely) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchCleanTitle = cleanLibraryDisplayTitle(item.title).toLowerCase().includes(q);
        const matchSub = (item.subtitle || '').toLowerCase().includes(q);
        const matchCat = (item.category || '').toLowerCase().includes(q);
        const matchDesc = (item.description || '').toLowerCase().includes(q);
        return matchTitle || matchCleanTitle || matchSub || matchCat || matchDesc;
      }
      return true;
    });
  }, [evaluatedItems, isStaff, previewAsRestrictedStudent, searchQuery]);

  // Handle direct deep-link opening from Course Stream Library Update Post or Banner
  useEffect(() => {
    if (!initialItemId) return;
    const match = evaluatedItems.find(({ item }) => item.id === initialItemId);
    if (match) {
      if (match.item.itemType === 'ebook') {
        setFilterTab('ebook');
      } else if (match.item.itemType === 'long_note') {
        setFilterTab('long_note');
      }
      if (match.access.allowed || (isStaff && !previewAsRestrictedStudent)) {
        handleOpenReaderItem(match.item);
      } else {
        const reasonsText =
          match.access.missingReasons && match.access.missingReasons.length > 0
            ? match.access.missingReasons.join(' · ')
            : 'သတ်မှတ်ထားသော Roll Call / Exam / Form လိုအပ်ချက်များ ပြည့်မီရန် လိုအပ်ပါသည်။';
        showToast(
          `🔒 "${cleanLibraryDisplayTitle(match.item.title)}" ဖတ်ရှုရန် လိုအပ်ချက် — ${reasonsText}`,
          'warning'
        );
      }
      onConsumedInitialItem?.();
    }
  }, [initialItemId, evaluatedItems.length]);

  // Student eligibility inspector summary for Admin / Co-Admin
  const studentEligibilityRoster = useMemo(() => {
    if (!isStaff) return [];
    const allUsers = ClassroomDB.getAllUsers();
    const targetStudents = course
      ? allUsers.filter(
          (u) => u.role === 'student' && course.enrolledStudentIds.includes(u.id)
        )
      : allUsers.filter((u) => u.role === 'student');

    return targetStudents
      .map((stu) => {
        const ev = ClassroomDB.evaluateLibraryItemAccess(
          activeCourse.id,
          stu,
          channelConfig.defaultEbookNoteAccessRules
        );
        return { student: stu, evalResult: ev };
      })
      .sort((a, b) => b.evalResult.attendancePct - a.evalResult.attendancePct);
  }, [isStaff, course, activeCourse.id, channelConfig.defaultEbookNoteAccessRules]);

  const openCreateModal = (defaultType: LibraryItemType = 'long_note') => {
    const isRestrictedType = defaultType === 'ebook' || defaultType === 'long_note';
    setShowUploadDropdown(false);
    setEditingItem(null);
    setFormType(defaultType);
    setFormTitle('');
    setFormSubtitle(
      defaultType === 'youtube'
        ? '@swanarhacademy • YouTube Video'
        : defaultType === 'tiktok'
        ? '@dr..si.thu.aung.s • TikTok Video'
        : 'Dr. Si Thu Aung • Swanarh Academy'
    );
    setFormCategory(
      defaultType === 'ebook' || defaultType === 'long_note'
        ? 'General'
        : defaultType === 'youtube'
        ? 'YouTube သင်ခန်းစာ'
        : 'TikTok ဗီဒီယို'
    );
    setFormDescription('');
    setFormContent('');
    setFormFileUrl('');
    setFormFileName('');
    setFormFileSize('');
    setFormVideoUrl('');
    setFormIsPinned(false);
    setFormWatermark(isRestrictedType);
    setFormAllowDownload(false);
    setFormNotifyStream(isRestrictedType);
    setFormRules(
      isRestrictedType
        ? {
            ...channelConfig.defaultEbookNoteAccessRules,
            allowedCourseIds:
              channelConfig.defaultEbookNoteAccessRules.allowedCourseIds || [],
            blockedCourseIds:
              channelConfig.defaultEbookNoteAccessRules.blockedCourseIds || [],
          }
        : {
            enabled: false,
            allowedCourseIds: [],
            blockedCourseIds: [],
            minAttendancePercentage: 80,
            requireAllExamsSubmitted: false,
            requireAllExamsPassed: false,
            requireAllDataFormsSubmitted: false,
            hideWhenRestricted: false,
          }
    );
    setShowEditorModal(true);
    setTimeout(() => {
      if (richEditorRef.current) {
        richEditorRef.current.innerHTML = '';
      }
    }, 30);
  };

  const openEditModal = (item: LibraryItem) => {
    setShowUploadDropdown(false);
    setEditingItem(item);
    setFormType(item.itemType);
    setFormTitle(item.title);
    setFormSubtitle(item.subtitle || '');
    setFormCategory(item.category || '');
    setFormDescription(item.description || '');
    setFormContent(item.content || '');
    setFormFileUrl(item.fileUrl || '');
    setFormFileName(item.fileName || '');
    setFormFileSize(item.fileSize || '');
    setFormVideoUrl(item.videoUrl || '');
    setFormIsPinned(Boolean(item.isPinned));
    setFormWatermark(item.watermarkProtected !== false);
    setFormAllowDownload(Boolean(item.allowDownload));
    setFormNotifyStream(false);
    setFormRules({
      ...item.accessRules,
      allowedCourseIds: item.accessRules.allowedCourseIds || [],
      blockedCourseIds: item.accessRules.blockedCourseIds || [],
    });
    setShowEditorModal(true);
    setTimeout(() => {
      if (richEditorRef.current) {
        richEditorRef.current.innerHTML = convertPlainNoteToRichHtml(item.content || '');
      }
    }, 30);
  };

  const toggleAllowedCourse = (cid: string, isDefaultConfig: boolean = false) => {
    if (isDefaultConfig) {
      setCfgDefaultRules((prev) => {
        const cur = prev.allowedCourseIds || [];
        const nextAllowed = cur.includes(cid)
          ? cur.filter((id) => id !== cid)
          : [...cur, cid];
        const nextBlocked = (prev.blockedCourseIds || []).filter((id) => id !== cid);
        return { ...prev, allowedCourseIds: nextAllowed, blockedCourseIds: nextBlocked };
      });
      return;
    }
    setFormRules((prev) => {
      const cur = prev.allowedCourseIds || [];
      const nextAllowed = cur.includes(cid)
        ? cur.filter((id) => id !== cid)
        : [...cur, cid];
      const nextBlocked = (prev.blockedCourseIds || []).filter((id) => id !== cid);
      return { ...prev, allowedCourseIds: nextAllowed, blockedCourseIds: nextBlocked };
    });
  };

  const toggleBlockedCourse = (cid: string, isDefaultConfig: boolean = false) => {
    if (isDefaultConfig) {
      setCfgDefaultRules((prev) => {
        const cur = prev.blockedCourseIds || [];
        const nextBlocked = cur.includes(cid)
          ? cur.filter((id) => id !== cid)
          : [...cur, cid];
        const nextAllowed = (prev.allowedCourseIds || []).filter((id) => id !== cid);
        return { ...prev, blockedCourseIds: nextBlocked, allowedCourseIds: nextAllowed };
      });
      return;
    }
    setFormRules((prev) => {
      const cur = prev.blockedCourseIds || [];
      const nextBlocked = cur.includes(cid)
        ? cur.filter((id) => id !== cid)
        : [...cur, cid];
      const nextAllowed = (prev.allowedCourseIds || []).filter((id) => id !== cid);
      return { ...prev, blockedCourseIds: nextBlocked, allowedCourseIds: nextAllowed };
    });
  };

  const handleAutoFetchVideoMetadata = async (rawUrl: string) => {
    const url = rawUrl.trim();
    if (!url) return;
    setIsFetchingOembed(true);
    try {
      const isTikTok = url.toLowerCase().includes('tiktok.com');
      const isYouTube =
        url.toLowerCase().includes('youtube.com') || url.toLowerCase().includes('youtu.be');
      if (isTikTok && formType !== 'tiktok') setFormType('tiktok');
      if (isYouTube && formType !== 'youtube') setFormType('youtube');

      let resolvedTitle = '';
      let resolvedAuthor = '';
      let resolvedCanonicalUrl = url;

      // Try server / relay resolver first (supports vt.tiktok.com / vm.tiktok.com short links too)
      for (const ep of [
        `/api/resolve-video-link?url=${encodeURIComponent(url)}`,
        `${CLOUD_RELAY_ORIGIN}/api/resolve-video-link?url=${encodeURIComponent(url)}`,
        `${CLOUD_DEV_RELAY_ORIGIN}/api/resolve-video-link?url=${encodeURIComponent(url)}`,
      ]) {
        try {
          const resp = await fetch(ep, { cache: 'no-store' });
          if (!resp.ok) continue;
          const ct = resp.headers.get('content-type') || '';
          if (!ct.includes('application/json')) continue;
          const d = await resp.json();
          if (d?.title) resolvedTitle = String(d.title).trim();
          if (d?.authorName) resolvedAuthor = String(d.authorName).trim();
          if (d?.videoUrl) resolvedCanonicalUrl = String(d.videoUrl).trim();
          if (resolvedTitle) break;
        } catch {
          // try next
        }
      }

      if (!resolvedTitle) {
        const oembedEndpoints = isTikTok
          ? [
              `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`,
              `https://noembed.com/embed?url=${encodeURIComponent(url)}`,
            ]
          : isYouTube
          ? [
              `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
              `https://noembed.com/embed?url=${encodeURIComponent(url)}`,
            ]
          : [];

        for (const oe of oembedEndpoints) {
          try {
            const res = await fetch(oe);
            if (!res.ok) continue;
            const data = await res.json();
            if (data?.title) {
              resolvedTitle = String(data.title).trim();
            }
            if (data?.author_name) {
              resolvedAuthor = String(data.author_name).trim();
            }
            if (resolvedTitle) break;
          } catch {
            // try next
          }
        }
      }

      if (resolvedCanonicalUrl && resolvedCanonicalUrl !== url) {
        setFormVideoUrl(resolvedCanonicalUrl);
      }
      if (resolvedTitle && !formTitle.trim()) {
        setFormTitle(resolvedTitle.slice(0, 160));
      }
      if (resolvedAuthor) {
        setFormSubtitle(`${resolvedAuthor} • ${isTikTok ? 'TikTok' : 'YouTube'}`);
      }
      if (resolvedTitle) {
        showToast('ဗီဒီယို ခေါင်းစဉ်နှင့် အချက်အလက်များကို အလိုအလျောက် ဆွဲယူပြီးပါပြီ!', 'info');
      }
    } catch {
      // ignore
    } finally {
      setIsFetchingOembed(false);
    }
  };

  const handleEbookFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
    setFormFileName(file.name);
    setFormFileSize(`${sizeMB} MB`);
    if (!formTitle.trim()) {
      setFormTitle(file.name.replace(/\.[^/.]+$/, ''));
    }

    setIsUploadingEbookFile(true);
    try {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
      const storagePath = `library/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;
      const mimeType =
        file.type ||
        (file.name.toLowerCase().endsWith('.pdf')
          ? 'application/pdf'
          : 'application/octet-stream');

      let { error: uploadError } = await supabase.storage
        .from('classroom-files')
        .upload(storagePath, file, {
          cacheControl: '3600',
          upsert: true,
          contentType: mimeType,
        });

      if (uploadError && /bucket.*not found/i.test(uploadError.message || '')) {
        try {
          await supabase.storage.createBucket('classroom-files', {
            public: true,
            fileSizeLimit: 52428800,
          });
          const retryRes = await supabase.storage
            .from('classroom-files')
            .upload(storagePath, file, {
              cacheControl: '3600',
              upsert: true,
              contentType: mimeType,
            });
          uploadError = retryRes.error;
        } catch {
          // ignore
        }
      }

      if (uploadError) {
        showToast(
          `Supabase Storage (classroom-files) သို့ ဖိုင်တင်ရာတွင် အမှားဖြစ်ပေါ်နေပါသည်: ${uploadError.message}`,
          'warning'
        );
        return;
      }

      const { data: pubData } = supabase.storage
        .from('classroom-files')
        .getPublicUrl(storagePath);

      if (pubData?.publicUrl) {
        setFormFileUrl(pubData.publicUrl);
        showToast(
          `"${file.name}" (${sizeMB} MB) ကို Supabase Storage (classroom-files) သို့ အောင်မြင်စွာ တင်သွင်းပြီးပါပြီ!`,
          'success'
        );
      }
    } catch (err: unknown) {
      showToast(
        `Supabase Storage သို့ ဖိုင်တင်ရာတွင် အမှားဖြစ်ပေါ်နေပါသည်: ${
          err instanceof Error ? err.message : String(err)
        }`,
        'warning'
      );
    } finally {
      setIsUploadingEbookFile(false);
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingItem) return;
    if (isUploadingEbookFile) {
      showToast('ဖိုင်ကို Supabase Storage သို့ တင်နေဆဲဖြစ်ပါသည်။ ခေတ္တစောင့်ဆိုင်းပေးပါ။', 'info');
      return;
    }
    if (!formTitle.trim()) {
      showToast('ကျေးဇူးပြု၍ ခေါင်းစဉ် (Title) ထည့်သွင်းပေးပါ။', 'warning');
      return;
    }

    setIsSavingItem(true);
    try {
      let embedId = '';
      let channelHandle = '';
      if (formType === 'youtube') {
        embedId = extractYouTubeVideoId(formVideoUrl);
        channelHandle = extractYouTubeHandle(channelConfig.youtubeChannelUrl);
      } else if (formType === 'tiktok') {
        embedId = extractTikTokVideoId(formVideoUrl);
        channelHandle = `@${extractTikTokHandle(formVideoUrl || channelConfig.tiktokProfileUrl)}`;
      }

      const saved = ClassroomDB.saveLibraryItem(
        {
          id: editingItem?.id,
          course: activeCourse,
          itemType: formType,
          title: formTitle,
          subtitle: formSubtitle,
          category: formCategory,
          description: formDescription,
          content: formContent,
          fileUrl: formFileUrl,
          fileName: formFileName,
          fileSize: formFileSize,
          videoUrl: formVideoUrl,
          embedId,
          channelHandle,
          isPinned: formIsPinned,
          watermarkProtected: formWatermark,
          allowDownload: formType === 'ebook' ? formAllowDownload : false,
          accessRules: formRules,
        },
        currentUser
      );

      if (formType === 'youtube' && embedId) {
        const newYt: LiveYouTubeFeedVideo = {
          videoId: embedId,
          title: saved.title,
          publishedAt: saved.createdAt,
          thumbnailUrl: `https://i.ytimg.com/vi/${embedId}/hqdefault.jpg`,
          videoUrl: saved.videoUrl || `https://www.youtube.com/watch?v=${embedId}`,
        };
        const nextYt = [newYt, ...liveYtVideos.filter((v) => v.videoId !== embedId)];
        setLiveYtVideos(nextYt);
        setActiveLiveYtVideoId(embedId);
        userManuallyPickedYtRef.current = true;
        try {
          localStorage.setItem(LIVE_YOUTUBE_CACHE_KEY, JSON.stringify(nextYt));
        } catch {
          // ignore
        }
        SupabaseService.upsertRemoteLiveChannelFeeds({
          youtubeChannelId: liveYtChannelId,
          youtubeVideos: nextYt,
          tiktokVideos: liveTtVideos,
        }).catch(() => {});
      } else if (formType === 'tiktok' && embedId) {
        const ttHandle = extractTikTokHandle(channelConfig.tiktokProfileUrl);
        const newTt: LiveTikTokFeedVideo = {
          videoId: embedId,
          title: saved.title,
          publishedAt: formatTikTokUploadDate(embedId, saved.createdAt),
          timestampMs: decodeTikTokSnowflakeTimestampMs(embedId) || Date.now(),
          videoUrl: saved.videoUrl || `https://www.tiktok.com/@${ttHandle}/video/${embedId}`,
        };
        const nextTt = sortTikTokVideosNewestFirst([
          newTt,
          ...liveTtVideos.filter((v) => v.videoId !== embedId),
        ]);
        setLiveTtVideos(nextTt);
        setActiveLiveTtVideoId(embedId);
        userManuallyPickedTtRef.current = true;
        try {
          localStorage.setItem(LIVE_TIKTOK_CACHE_KEY, JSON.stringify(nextTt));
        } catch {
          // ignore
        }
        SupabaseService.upsertRemoteLiveChannelFeeds({
          youtubeChannelId: liveYtChannelId,
          youtubeVideos: liveYtVideos,
          tiktokVideos: nextTt,
        }).catch(() => {});
      }

      // Optional Auto-Notify in targeted Course Stream(s) — inserts directly into Supabase `public.posts`
      let announceResult: {
        ok: boolean;
        insertedCount: number;
        targetCourseNames: string[];
        errorMessage?: string;
      } | null = null;

      if (formNotifyStream && (formType === 'ebook' || formType === 'long_note')) {
        const adminUser =
          ClassroomDB.getAllUsers().find((u) => u.role === 'admin') || currentUser;
        const freshCourses = ClassroomDB.getCourses(adminUser);
        const targetCourses = resolveNotificationTargetCourses(
          saved,
          activeCourse,
          freshCourses.length > 0 ? freshCourses : allManagedCourses
        );
        announceResult = await ClassroomDB.publishLibraryStreamAnnouncements({
          item: saved,
          targetCourses,
          currentUser,
        });
      }

      setShowEditorModal(false);
      onRefresh();

      if (announceResult && !announceResult.ok) {
        console.error(
          '[LibraryView] Stream announcement insert failed after saving library item:',
          announceResult.errorMessage
        );
        showToast(
          `စာကြည့်တိုက်သို့ သိမ်းပြီးသော်လည်း Course Stream (public.posts) ထဲသို့ အသိပေး Post တင်ရာတွင် အမှားဖြစ်ပေါ်ခဲ့ပါသည်: ${announceResult.errorMessage}`,
          'error'
        );
      } else if (announceResult && announceResult.ok && announceResult.insertedCount > 0) {
        const coursePreview =
          announceResult.targetCourseNames.length <= 3
            ? ` (${announceResult.targetCourseNames.join(', ')})`
            : '';
        showToast(
          editingItem
            ? `စာကြည့်တိုက် အချက်အလက် ပြင်ဆင်ပြီး အတန်း (${announceResult.insertedCount}) ခု${coursePreview} ၏ Stream တွင် အသိပေး Post တင်ပြီးပါပြီ!`
            : `စာကြည့်တိုက်သို့ အသစ်တင်ပြီး အတန်း (${announceResult.insertedCount}) ခု${coursePreview} ၏ Stream တွင် အသိပေး Post အလိုအလျောက် တင်ပြီးပါပြီ!`,
          'success'
        );
      } else {
        showToast(
          editingItem
            ? 'စာကြည့်တိုက် အချက်အလက် ပြင်ဆင်သိမ်းဆည်းပြီးပါပြီ!'
            : 'စာကြည့်တိုက်သို့ အသစ်ထည့်သွင်းပြီးပါပြီ!',
          'success'
        );
      }
    } finally {
      setIsSavingItem(false);
    }
  };

  // Manual 1-click Stream Announcement for existing eBook & Long-Form Note cards (Admin/Co-Admin)
  const handleAnnounceItemToStream = async (item: LibraryItem) => {
    if (!isStaff || announcingItemId) return;
    setAnnouncingItemId(item.id);
    try {
      const adminUser =
        ClassroomDB.getAllUsers().find((u) => u.role === 'admin') || currentUser;
      const freshCourses = ClassroomDB.getCourses(adminUser);
      const targetCourses = resolveNotificationTargetCourses(
        item,
        activeCourse,
        freshCourses.length > 0 ? freshCourses : allManagedCourses
      );

      const res = await ClassroomDB.publishLibraryStreamAnnouncements({
        item,
        targetCourses,
        currentUser,
      });

      if (!res.ok) {
        console.error('[LibraryView] Manual Stream announcement failed:', res.errorMessage);
        showToast(
          `Stream အသိပေး Post (public.posts) တင်ရာတွင် အမှားဖြစ်ပေါ်နေပါသည်: ${res.errorMessage}`,
          'error'
        );
        return;
      }

      onRefresh();
      const coursePreview =
        res.targetCourseNames.length <= 3 ? ` (${res.targetCourseNames.join(', ')})` : '';
      showToast(
        `📢 "${cleanLibraryDisplayTitle(item.title)}" ကို အတန်း (${res.insertedCount}) ခု${coursePreview} ၏ Stream တွင် အသိပေး Post တင်ပြီးပါပြီ!`,
        'success'
      );
    } finally {
      setAnnouncingItemId(null);
    }
  };

  const handleToggleDownloadPermission = (item: LibraryItem) => {
    if (!isStaff) return;
    const nextAllowed = !Boolean(item.allowDownload);
    const updated = ClassroomDB.toggleLibraryItemDownloadPermission(
      item.id,
      nextAllowed,
      currentUser
    );
    if (updated) {
      if (activeReaderItem?.id === item.id) {
        setActiveReaderItem(updated);
      }
      onRefresh();
      showToast(
        nextAllowed
          ? `"${item.title}" အတွက် eBook Download ဆွဲခွင့် ဖွင့်ပေးလိုက်ပါပြီ (Allow Download)။`
          : `"${item.title}" အတွက် eBook Download ဆွဲခွင့် ပိတ်လိုက်ပါပြီ (စာကြည့်တိုက်အတွင်း ဖတ်ရှုရန်သာ)။`,
        'info'
      );
    }
  };

  const handleDeleteItem = (item: LibraryItem) => {
    ClassroomDB.deleteLibraryItem(item.id, currentUser);
    if (activeReaderItem?.id === item.id) {
      setActiveReaderItem(null);
    }
    onRefresh();
    showToast(`"${item.title}" ကို စာကြည့်တိုက်မှ ဖယ်ရှားပြီးပါပြီ။`, 'info');
  };

  const handleSaveChannelSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const ytHandle = extractYouTubeHandle(cfgYoutubeUrl);
    const ttHandle = `@${extractTikTokHandle(cfgTiktokUrl)}`;
    ClassroomDB.saveLibraryChannelConfig(
      activeCourse.id,
      {
        youtubeChannelUrl: cfgYoutubeUrl.trim() || 'https://youtube.com/@swanarhacademy',
        youtubeHandle: ytHandle,
        youtubeChannelId: cfgYoutubeChannelId.trim(),
        tiktokProfileUrl:
          cfgTiktokUrl.trim() || 'https://www.tiktok.com/@dr..si.thu.aung.s',
        tiktokHandle: ttHandle,
        autoEmbedLiveFeeds: cfgAutoEmbed,
        defaultEbookNoteAccessRules: cfgDefaultRules,
      },
      currentUser
    );

    ClassroomDB.bulkUpdateLibraryAccessRules(
      activeCourse.id,
      ['ebook', 'long_note'],
      cfgDefaultRules,
      currentUser
    );

    setShowChannelSettingsModal(false);
    syncLiveChannelFeeds(true);
    onRefresh();
    showToast('စာကြည့်တိုက် Channel နှင့် အတန်းလိုက် ကန့်သတ်ချက် စည်းမျဉ်းများ သိမ်းဆည်းပြီးပါပြီ!');
  };

  const tiktokCleanHandle = extractTikTokHandle(channelConfig.tiktokProfileUrl);
  const youtubeCleanHandle = extractYouTubeHandle(channelConfig.youtubeChannelUrl);

  const uploadsPlaylistId = useMemo(() => {
    const cid = liveYtChannelId || channelConfig.youtubeChannelId || '';
    if (/^UC[a-zA-Z0-9_-]{20,28}$/.test(cid)) {
      return `UU${cid.slice(2)}`;
    }
    return '';
  }, [liveYtChannelId, channelConfig.youtubeChannelId]);

  // Merge all live channel videos + custom instructor-added YouTube / TikTok items (UNRESTRICTED for all students)
  // Custom instructor-added items are placed FIRST (sorted newest first) so newly added videos always appear at #1
  const allYouTubeGalleryVideos = useMemo(() => {
    const map = new Map<string, LiveYouTubeFeedVideo>();
    const q = searchQuery.trim().toLowerCase();

    const customYtItems = allItems
      .filter((item) => item.itemType === 'youtube')
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

    customYtItems.forEach((item) => {
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !(item.description || '').toLowerCase().includes(q)
      ) {
        return;
      }
      const vid = item.embedId || extractYouTubeVideoId(item.videoUrl || '');
      if (vid && !map.has(vid)) {
        map.set(vid, {
          videoId: vid,
          title: item.title,
          publishedAt: item.createdAt,
          thumbnailUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          videoUrl: item.videoUrl || `https://www.youtube.com/watch?v=${vid}`,
        });
      }
    });

    liveYtVideos.forEach((v) => {
      if (!q || v.title.toLowerCase().includes(q)) {
        if (!map.has(v.videoId)) {
          map.set(v.videoId, v);
        }
      }
    });

    return Array.from(map.values());
  }, [liveYtVideos, allItems, searchQuery]);

  const allTikTokGalleryVideos = useMemo(() => {
    const map = new Map<string, LiveTikTokFeedVideo>();
    const q = searchQuery.trim().toLowerCase();

    const customTtItems = allItems
      .filter((item) => item.itemType === 'tiktok')
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

    customTtItems.forEach((item) => {
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !(item.description || '').toLowerCase().includes(q)
      ) {
        return;
      }
      const vid = item.embedId || extractTikTokVideoId(item.videoUrl || '');
      if (vid && !map.has(vid)) {
        map.set(vid, {
          videoId: vid,
          title: item.title,
          timestampMs: decodeTikTokSnowflakeTimestampMs(vid) || item.createdAtMs,
          publishedAt: formatTikTokUploadDate(vid, item.createdAt),
          videoUrl:
            item.videoUrl || `https://www.tiktok.com/@${tiktokCleanHandle}/video/${vid}`,
        });
      }
    });

    liveTtVideos.forEach((v) => {
      if (!q || v.title.toLowerCase().includes(q)) {
        if (!map.has(v.videoId)) {
          map.set(v.videoId, {
            ...v,
            timestampMs: v.timestampMs || decodeTikTokSnowflakeTimestampMs(v.videoId),
            publishedAt: formatTikTokUploadDate(v.videoId, v.publishedAt),
          });
        }
      }
    });

    return sortTikTokVideosNewestFirst(Array.from(map.values()));
  }, [liveTtVideos, allItems, tiktokCleanHandle, searchQuery]);

  const allEbookEntries = useMemo(
    () => visibleEvaluatedItems.filter(({ item }) => item.itemType === 'ebook'),
    [visibleEvaluatedItems]
  );

  const allNoteEntries = useMemo(
    () => visibleEvaluatedItems.filter(({ item }) => item.itemType === 'long_note'),
    [visibleEvaluatedItems]
  );

  const unreadEbookCount = useMemo(
    () =>
      allEbookEntries.filter(({ item, access }) =>
        isLibraryItemUnreadForStudent(currentUser, item, access.allowed)
      ).length + (libraryReadsTick >= 0 ? 0 : 0),
    [allEbookEntries, currentUser, libraryReadsTick]
  );

  const unreadNoteCount = useMemo(
    () =>
      allNoteEntries.filter(({ item, access }) =>
        isLibraryItemUnreadForStudent(currentUser, item, access.allowed)
      ).length + (libraryReadsTick >= 0 ? 0 : 0),
    [allNoteEntries, currentUser, libraryReadsTick]
  );

  const activeRoomEntries = filterTab === 'ebook' ? allEbookEntries : allNoteEntries;

  const availableCoursesForRoom = useMemo(() => {
    const usedIds = new Set<string>();
    activeRoomEntries.forEach(({ item }) => {
      const allowed = item.accessRules?.allowedCourseIds || [];
      if (allowed.length > 0) {
        allowed.forEach((id) => usedIds.add(id));
      } else if (item.courseId && item.courseId !== 'GLOBAL_LIBRARY') {
        usedIds.add(item.courseId);
      }
    });
    return allManagedCourses.filter((c) => usedIds.has(c.id));
  }, [activeRoomEntries, allManagedCourses]);

  const availableCategoriesForRoom = useMemo(() => {
    const set = new Set<string>();
    activeRoomEntries.forEach(({ item }) => {
      if (item.category && item.category.trim()) {
        set.add(item.category.trim());
      }
    });
    return Array.from(set);
  }, [activeRoomEntries]);

  const applyRoomFilters = (entries: typeof allEbookEntries) => {
    return entries.filter(({ item }) => {
      if (roomCourseFilter !== 'all') {
        const allowed = item.accessRules?.allowedCourseIds || [];
        const matchesAllowed = allowed.includes(roomCourseFilter);
        const matchesOwner = allowed.length === 0 && item.courseId === roomCourseFilter;
        if (!matchesAllowed && !matchesOwner) return false;
      }
      if (roomCategoryFilter !== 'all') {
        if ((item.category || '').trim() !== roomCategoryFilter) return false;
      }
      return true;
    });
  };

  const filteredEbookEntries = useMemo(
    () => applyRoomFilters(allEbookEntries),
    [allEbookEntries, roomCourseFilter, roomCategoryFilter]
  );

  const filteredNoteEntries = useMemo(
    () => applyRoomFilters(allNoteEntries),
    [allNoteEntries, roomCourseFilter, roomCategoryFilter]
  );

  // Bookmarked collections grouped cleanly by media type
  const bookmarkedEbooks = useMemo(
    () => allEbookEntries.filter(({ item }) => bookmarkedIds.includes(item.id)),
    [allEbookEntries, bookmarkedIds]
  );
  const bookmarkedNotes = useMemo(
    () => allNoteEntries.filter(({ item }) => bookmarkedIds.includes(item.id)),
    [allNoteEntries, bookmarkedIds]
  );
  const bookmarkedYoutube = useMemo(
    () =>
      allYouTubeGalleryVideos.filter((v) => bookmarkedIds.includes(`yt:${v.videoId}`)),
    [allYouTubeGalleryVideos, bookmarkedIds]
  );
  const bookmarkedTiktok = useMemo(
    () =>
      allTikTokGalleryVideos.filter((v) => bookmarkedIds.includes(`tt:${v.videoId}`)),
    [allTikTokGalleryVideos, bookmarkedIds]
  );

  const counts = useMemo(() => {
    const totalBookmarks =
      bookmarkedEbooks.length +
      bookmarkedNotes.length +
      bookmarkedYoutube.length +
      bookmarkedTiktok.length;
    return {
      overview:
        allEbookEntries.length +
        allNoteEntries.length +
        allYouTubeGalleryVideos.length +
        allTikTokGalleryVideos.length,
      ebook: allEbookEntries.length,
      long_note: allNoteEntries.length,
      youtube: allYouTubeGalleryVideos.length,
      tiktok: allTikTokGalleryVideos.length,
      bookmarks: totalBookmarks,
    };
  }, [
    allEbookEntries.length,
    allNoteEntries.length,
    allYouTubeGalleryVideos.length,
    allTikTokGalleryVideos.length,
    bookmarkedEbooks.length,
    bookmarkedNotes.length,
    bookmarkedYoutube.length,
    bookmarkedTiktok.length,
  ]);

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`p-3.5 rounded-2xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-3 shadow-sm ${
            toastMessage.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/80 border-rose-400 dark:border-rose-700 text-rose-800 dark:text-rose-200'
              : toastMessage.type === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/70 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200'
              : 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          <span>{toastMessage.text}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-xs underline cursor-pointer shrink-0"
          >
            ပိတ်မည်
          </button>
        </div>
      )}

      {/* PREMIUM ARCHITECTURAL LIBRARY HEADER */}
      <div className="neu-raised rounded-3xl overflow-hidden border border-amber-500/20">
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-5 sm:px-7 py-5 sm:py-6 text-white">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <AcademyLogo size="md" className="ring-2 ring-amber-400/70 shadow-lg" />
              <div className="min-w-0 space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-widest text-amber-300/90 font-semibold">
                  Swanarh Academy · Royal Digital Athenaeum
                </div>
                <h2 className="text-lg sm:text-2xl font-serif font-extrabold tracking-tight text-white truncate">
                  စွမ်းအား ဒစ်ဂျစ်တယ် စာကြည့်တိုက် (Grand Library)
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  သင်တန်းလက်စွဲ eBook စာအုပ်များ · အထူးစာရှည်မှတ်စုများ · {youtubeCleanHandle} YouTube နှင့် @{tiktokCleanHandle} TikTok ဗီဒီယိုစုစည်းမှု
                </p>
              </div>
            </div>

            {/* Single Unified Admin Action Bar (Consolidated Upload Dropdown + Compact Inspector & Settings) */}
            {isStaff && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowUploadDropdown((v) => !v)}
                    className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-md transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>အသစ်တင်ရန်</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        showUploadDropdown ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {showUploadDropdown && (
                    <>
                      <div
                        className="fixed inset-0 z-30"
                        onClick={() => setShowUploadDropdown(false)}
                      />
                      <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 z-40 text-slate-800 dark:text-slate-100">
                        <button
                          type="button"
                          onClick={() => openCreateModal('ebook')}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-bold hover:bg-emerald-50 dark:hover:bg-emerald-950/50 flex items-center gap-2.5 cursor-pointer"
                        >
                          <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>eBook တင်ရန် (PDF)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openCreateModal('long_note')}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-bold hover:bg-amber-50 dark:hover:bg-amber-950/50 flex items-center gap-2.5 cursor-pointer"
                        >
                          <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span>စာရှည်မှတ်စု တင်ရန်</span>
                        </button>
                        <div className="my-1 border-t border-slate-200/70 dark:border-slate-800" />
                        <button
                          type="button"
                          onClick={() => openCreateModal('youtube')}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-bold hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center gap-2.5 cursor-pointer"
                        >
                          <Youtube className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                          <span>YouTube Video ထည့်ရန်</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openCreateModal('tiktok')}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-bold hover:bg-cyan-50 dark:hover:bg-cyan-950/50 flex items-center gap-2.5 cursor-pointer"
                        >
                          <Video className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                          <span>TikTok Video ထည့်ရန်</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowAccessInspectorModal(true)}
                  className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                  title="မည်သည့်ကျောင်းသားများ မြင်တွေ့ခွင့်ရှိသလဲ စစ်ဆေးရန်"
                >
                  <Users className="w-3.5 h-3.5 text-amber-300" />
                  <span>
                    မြင်တွေ့ခွင့် ({studentEligibilityRoster.filter((s) => s.evalResult.allowed).length}/
                    {studentEligibilityRoster.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCfgYoutubeUrl(channelConfig.youtubeChannelUrl);
                    setCfgYoutubeChannelId(channelConfig.youtubeChannelId || '');
                    setCfgTiktokUrl(channelConfig.tiktokProfileUrl);
                    setCfgAutoEmbed(channelConfig.autoEmbedLiveFeeds);
                    setCfgDefaultRules({
                      ...channelConfig.defaultEbookNoteAccessRules,
                      allowedCourseIds:
                        channelConfig.defaultEbookNoteAccessRules.allowedCourseIds || [],
                      blockedCourseIds:
                        channelConfig.defaultEbookNoteAccessRules.blockedCourseIds || [],
                    });
                    setShowChannelSettingsModal(true);
                  }}
                  className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                  title="ကန့်သတ်ချက်နှင့် Channel Settings"
                >
                  <Sliders className="w-3.5 h-3.5 text-amber-300" />
                  <span>Settings</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Sub-Bar: Instructor Access Rule Summary & Student Eligibility Status */}
        <div className="p-4 sm:p-5 space-y-4">
          {isStaff && (
            <div className="neu-inset rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <span className="font-extrabold text-slate-900 dark:text-white">
                    လက်ရှိ eBook & Note ကန့်သတ်ချက် —{' '}
                  </span>
                  {channelConfig.defaultEbookNoteAccessRules.enabled ? (
                    <span>
                      Roll Call ≥{' '}
                      {channelConfig.defaultEbookNoteAccessRules.minAttendancePercentage || 80}% ·{' '}
                      {channelConfig.defaultEbookNoteAccessRules.requireAllExamsSubmitted
                        ? 'Exam ဖြေပြီးသူ · '
                        : ''}
                      {channelConfig.defaultEbookNoteAccessRules.requireAllDataFormsSubmitted
                        ? 'အချက်အလက် Form ဖြည့်ပြီးသူ · '
                        : ''}
                      {(channelConfig.defaultEbookNoteAccessRules.allowedCourseIds?.length || 0) > 0
                        ? `ရွေးချယ်ထားသော အတန်း (${channelConfig.defaultEbookNoteAccessRules.allowedCourseIds?.length}) ခုသာ မြင်ရမည် · `
                        : 'အတန်းအားလုံး (သတ်မှတ်ချက်ပြည့်မီသူ) · '}
                      {(channelConfig.defaultEbookNoteAccessRules.blockedCourseIds?.length || 0) > 0
                        ? `ဖျောက်ထားသော အတန်း (${channelConfig.defaultEbookNoteAccessRules.blockedCourseIds?.length}) ခု · `
                        : ''}
                      {channelConfig.defaultEbookNoteAccessRules.hideWhenRestricted
                        ? 'မကိုက်ညီသူများအား လုံးဝဖျောက်ထားသည်'
                        : 'သော့ခတ်ပုံစံဖြင့် လိုအပ်ချက်ပြသသည်'}
                    </span>
                  ) : (
                    <span>ကန့်သတ်ချက် ပိတ်ထားသည်</span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setPreviewAsRestrictedStudent((v) => !v)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer shrink-0 transition-all ${
                  previewAsRestrictedStudent
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'neu-btn text-slate-600 dark:text-slate-300'
                }`}
              >
                {previewAsRestrictedStudent ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>ကန့်သတ်ခံရသူအမြင် စမ်းသပ်နေသည် (ပြန်ပိတ်ရန်)</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    <span>ကန့်သတ်ခံရသူအမြင် စမ်းကြည့်ရန်</span>
                  </>
                )}
              </button>
            </div>
          )}

          {!isStaff && channelConfig.defaultEbookNoteAccessRules.enabled && (
            <div className="neu-inset rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-300">
                <span className="font-extrabold text-slate-900 dark:text-white">
                  သင်၏ စာကြည့်တိုက် ဝင်ရောက်ခွင့် အခြေအနေ —
                </span>
                <span>
                  Roll Call: <strong>{myDefaultEligibility.attendancePct}%</strong> (လိုအပ်ချက် ≥{' '}
                  {myDefaultEligibility.requiredAttendancePct || 80}%)
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Exam: <strong>{myDefaultEligibility.submittedExams}/{myDefaultEligibility.totalExams}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Data Form:{' '}
                  <strong>
                    {myDefaultEligibility.submittedDataForms}/{myDefaultEligibility.totalDataForms}
                  </strong>
                </span>
              </div>

              {!myDefaultEligibility.allowed && onNavigateTab && (
                <div className="flex items-center gap-2 shrink-0">
                  {!myDefaultEligibility.attendanceMet && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab('attendance')}
                      className="px-3 py-1.5 rounded-xl neu-btn text-[11px] font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                    >
                      Attendance ကြည့်ရန် →
                    </button>
                  )}
                  {(!myDefaultEligibility.examsMet || !myDefaultEligibility.dataFormsMet) && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab('quizzes')}
                      className="px-3 py-1.5 rounded-xl neu-btn text-[11px] font-bold text-indigo-700 dark:text-indigo-300 cursor-pointer"
                    >
                      Exam / Form ဖြည့်ရန် →
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 6-Room Library Navigation: All-Visible Compact 3-Col Grid on Mobile (<768px) -> Clean Horizontal Bar on md+ */}
          <div className="space-y-3 min-w-0">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 min-w-0">
              <div
                role="tablist"
                aria-label="Digital Library Rooms"
                className="bg-slate-100/85 dark:bg-slate-900/75 p-1.5 rounded-2xl border border-slate-200/70 dark:border-slate-800 grid grid-cols-3 gap-1.5 md:flex md:flex-wrap md:items-center md:gap-1.5 min-w-0"
              >
                {[
                  {
                    id: 'overview' as LibraryFilterTab,
                    label: 'ပင်မ (Overview)',
                    mobileLabel: 'ပင်မ',
                    count: counts.overview,
                    unread: unreadEbookCount + unreadNoteCount,
                    icon: <LayoutGrid className="w-4 h-4 shrink-0" />,
                    accent: 'text-indigo-600 dark:text-indigo-400',
                  },
                  {
                    id: 'ebook' as LibraryFilterTab,
                    label: 'eBook စာအုပ်စင်',
                    mobileLabel: 'eBooks',
                    count: counts.ebook,
                    unread: unreadEbookCount,
                    icon: <BookOpen className="w-4 h-4 shrink-0" />,
                    accent: 'text-emerald-600 dark:text-emerald-400',
                  },
                  {
                    id: 'long_note' as LibraryFilterTab,
                    label: 'စာရှည်မှတ်စုများ',
                    mobileLabel: 'မှတ်စုများ',
                    count: counts.long_note,
                    unread: unreadNoteCount,
                    icon: <FileText className="w-4 h-4 shrink-0" />,
                    accent: 'text-amber-600 dark:text-amber-400',
                  },
                  {
                    id: 'youtube' as LibraryFilterTab,
                    label: 'YouTube ဗီဒီယို',
                    mobileLabel: 'YouTube',
                    count: counts.youtube,
                    unread: 0,
                    icon: <Youtube className="w-4 h-4 shrink-0" />,
                    accent: 'text-rose-600 dark:text-rose-400',
                  },
                  {
                    id: 'tiktok' as LibraryFilterTab,
                    label: 'TikTok ဗီဒီယို',
                    mobileLabel: 'TikTok',
                    count: counts.tiktok,
                    unread: 0,
                    icon: <Video className="w-4 h-4 shrink-0" />,
                    accent: 'text-cyan-600 dark:text-cyan-400',
                  },
                  {
                    id: 'bookmarks' as LibraryFilterTab,
                    label: 'မှတ်သားထားသည်များ',
                    mobileLabel: 'Bookmarks',
                    count: counts.bookmarks,
                    unread: 0,
                    icon: <Bookmark className="w-4 h-4 shrink-0" />,
                    accent: 'text-amber-500',
                  },
                ].map((tab) => {
                  const isActive = filterTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      aria-selected={isActive}
                      type="button"
                      onClick={() => {
                        setFilterTab(tab.id);
                        setRoomCourseFilter('all');
                        setRoomCategoryFilter('all');
                      }}
                      className={`relative min-w-0 flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-xl min-h-[54px] text-center transition-all cursor-pointer md:flex-row md:min-h-[40px] md:px-3 md:py-2 md:gap-1.5 md:text-left md:whitespace-nowrap ${
                        isActive
                          ? 'bg-indigo-600 text-white shadow-sm md:bg-white md:dark:bg-slate-800 md:text-indigo-700 md:dark:text-indigo-300 md:ring-1 md:ring-indigo-200 md:dark:ring-indigo-500/40'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      {/* Mobile Top-Right Corner Unread / Count Badge */}
                      <span className="md:hidden absolute top-1 right-1.5 pointer-events-none">
                        {tab.unread > 0 ? (
                          <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white font-mono text-[9px] font-extrabold flex items-center justify-center tabular-nums leading-none ring-1 ring-white dark:ring-slate-900">
                            {tab.unread > 9 ? '9+' : tab.unread}
                          </span>
                        ) : tab.count > 0 ? (
                          <span
                            className={`min-w-[16px] h-[16px] px-1 rounded-full font-mono text-[9px] font-bold flex items-center justify-center tabular-nums leading-none ${
                              isActive
                                ? 'bg-white/25 text-white'
                                : 'bg-slate-200/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {tab.count}
                          </span>
                        ) : null}
                      </span>

                      <span className={isActive ? 'text-white md:text-indigo-600 md:dark:text-indigo-400' : tab.accent}>
                        {tab.icon}
                      </span>
                      <span className="md:hidden text-[11px] font-semibold leading-tight line-clamp-1 max-w-full">
                        {tab.mobileLabel}
                      </span>
                      <span className="hidden md:inline text-xs font-bold leading-tight">
                        {tab.label}
                      </span>
                      <span className="hidden md:inline-flex items-center gap-1 shrink-0">
                        {tab.unread > 0 ? (
                          <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white font-mono text-[10px] font-extrabold tabular-nums">
                            NEW {tab.unread}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[10px] font-bold tabular-nums">
                            {tab.count}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Global Library Search Input */}
              <div className="relative w-full xl:w-64 shrink-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="စာအုပ်၊ မှတ်စု၊ ဗီဒီယို ရှာရန်..."
                  className="w-full pl-9 pr-8 py-2.5 rounded-xl neu-inset text-xs text-slate-800 dark:text-slate-100 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* TAB 1: OVERVIEW LANDING ROOM (Fast, Scannable, Zero Heavy Iframes) */}
      {filterTab === 'overview' && (
        <LibraryOverviewRoom
          currentUser={currentUser}
          isStaff={isStaff}
          previewAsRestrictedStudent={previewAsRestrictedStudent}
          allManagedCourses={allManagedCourses}
          ebookEntries={allEbookEntries}
          noteEntries={allNoteEntries}
          youtubeVideos={allYouTubeGalleryVideos}
          tiktokVideos={allTikTokGalleryVideos}
          bookmarkedIds={bookmarkedIds}
          onToggleBookmark={toggleBookmark}
          onOpenReader={handleOpenReaderItem}
          onMarkRead={handleMarkItemRead}
          onSwitchRoom={(tab) => {
            setFilterTab(tab);
            setRoomCourseFilter('all');
            setRoomCategoryFilter('all');
          }}
          onSelectYouTubeVideo={(videoId) => {
            userManuallyPickedYtRef.current = true;
            setActiveLiveYtVideoId(videoId);
            setFilterTab('youtube');
          }}
          onSelectTikTokVideo={(videoId) => {
            userManuallyPickedTtRef.current = true;
            setActiveLiveTtVideoId(videoId);
            setFilterTab('tiktok');
          }}
          onEditItem={isStaff ? openEditModal : undefined}
          onDeleteItem={isStaff ? handleDeleteItem : undefined}
          onToggleDownloadPermission={isStaff ? handleToggleDownloadPermission : undefined}
          onAnnounceToStream={isStaff ? handleAnnounceItemToStream : undefined}
          announcingItemId={announcingItemId}
        />
      )}

      {/* TAB 2: DEDICATED EBOOK BOOKSHELF ROOM */}
      {filterTab === 'ebook' && (
        <div className="neu-raised rounded-3xl p-4 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-800 pb-3.5">
            <div>
              <h3 className="text-sm sm:text-base font-serif font-extrabold text-slate-900 dark:text-slate-100">
                📚 eBook စာအုပ်စင် ({filteredEbookEntries.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                သင်တန်း eBook စာအုပ်များကို အတန်းနှင့် ကဏ္ဍအလိုက် စစ်ထုတ်၍ စာဖတ်ခန်းတွင် ဖတ်ရှုနိုင်ပါသည်
              </p>
            </div>
          </div>

          <LibraryRoomFilterBar
            courses={availableCoursesForRoom}
            selectedCourseFilter={roomCourseFilter}
            onSelectCourseFilter={setRoomCourseFilter}
            categories={availableCategoriesForRoom}
            selectedCategoryFilter={roomCategoryFilter}
            onSelectCategoryFilter={setRoomCategoryFilter}
          />

          {filteredEbookEntries.length === 0 ? (
            <div className="neu-inset rounded-2xl p-8 text-center space-y-2">
              <BookOpen className="w-9 h-9 text-emerald-500 mx-auto opacity-75" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                ဖော်ပြရန် eBook စာအုပ် မရှိသေးပါ
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                သတ်မှတ်ထားသော အတန်း၊ Roll Call %၊ Exam နှင့် အချက်အလက် Form ပြည့်မီသော ကျောင်းသားများအတွက် စာအုပ်များ ဤစာအုပ်စင်တွင် ပေါ်လာပါမည်။
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredEbookEntries.map((entry) => (
                <LibraryEbookCard
                  key={entry.item.id}
                  entry={entry}
                  currentUser={currentUser}
                  isStaff={isStaff}
                  previewAsRestrictedStudent={previewAsRestrictedStudent}
                  allManagedCourses={allManagedCourses}
                  isBookmarked={bookmarkedIds.includes(entry.item.id)}
                  onToggleBookmark={toggleBookmark}
                  onOpenReader={handleOpenReaderItem}
                  onMarkRead={handleMarkItemRead}
                  onEdit={isStaff ? openEditModal : undefined}
                  onDelete={isStaff ? handleDeleteItem : undefined}
                  onToggleDownloadPermission={isStaff ? handleToggleDownloadPermission : undefined}
                  onAnnounceToStream={isStaff ? handleAnnounceItemToStream : undefined}
                  announcingItemId={announcingItemId}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DEDICATED EDITORIAL LONG-FORM NOTES READING ROOM */}
      {filterTab === 'long_note' && (
        <div className="neu-raised rounded-3xl p-4 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-800 pb-3.5">
            <div>
              <h3 className="text-sm sm:text-base font-serif font-extrabold text-slate-900 dark:text-slate-100">
                📝 စာရှည်မှတ်စုများ (Editorial Reading Room · {filteredNoteEntries.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                အထူးသင်ခန်းစာ စာရှည်မှတ်စုများကို အေးချမ်းစွာ ဖတ်ရှုနိုင်ရန် သီးသန့်စုစည်းထားပါသည်
              </p>
            </div>
          </div>

          <LibraryRoomFilterBar
            courses={availableCoursesForRoom}
            selectedCourseFilter={roomCourseFilter}
            onSelectCourseFilter={setRoomCourseFilter}
            categories={availableCategoriesForRoom}
            selectedCategoryFilter={roomCategoryFilter}
            onSelectCategoryFilter={setRoomCategoryFilter}
          />

          {filteredNoteEntries.length === 0 ? (
            <div className="neu-inset rounded-2xl p-8 text-center space-y-2">
              <FileText className="w-9 h-9 text-amber-500 mx-auto opacity-75" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                ဖော်ပြရန် စာရှည်မှတ်စု မရှိသေးပါ
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                သတ်မှတ်ထားသော အတန်း၊ Roll Call %၊ Exam နှင့် အချက်အလက် Form ပြည့်မီသော ကျောင်းသားများအတွက် စာရှည်မှတ်စုများ ဤနေရာတွင် ပေါ်လာပါမည်။
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredNoteEntries.map((entry) => (
                <LibraryLongNoteCard
                  key={entry.item.id}
                  entry={entry}
                  currentUser={currentUser}
                  isStaff={isStaff}
                  allManagedCourses={allManagedCourses}
                  isBookmarked={bookmarkedIds.includes(entry.item.id)}
                  onToggleBookmark={toggleBookmark}
                  onOpenReader={handleOpenReaderItem}
                  onEdit={isStaff ? openEditModal : undefined}
                  onDelete={isStaff ? handleDeleteItem : undefined}
                  onAnnounceToStream={isStaff ? handleAnnounceItemToStream : undefined}
                  announcingItemId={announcingItemId}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4 & TAB 5: DEDICATED YOUTUBE & TIKTOK MEDIA ROOMS (Lazy-Mounted Only When Active) */}
      {(filterTab === 'youtube' || filterTab === 'tiktok') && (
        <div className="space-y-6">
          {/* 4. YouTube Channel Complete Video Theater (@swanarhacademy) */}
          {filterTab === 'youtube' && (
            <div className="neu-raised rounded-3xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/70 dark:border-slate-700/60 pb-3.5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-600 text-white flex items-center justify-center shadow-sm shrink-0">
                    <Youtube className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-serif font-extrabold text-slate-900 dark:text-slate-100">
                      Swanarh Academy — YouTube သင်ခန်းစာနှင့် ဗီဒီယိုစာကြည့်တိုက် ({youtubeCleanHandle})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      YouTube Channel မှ ဗီဒီယိုအားလုံး အလိုအလျောက် တန်းပေါ်ပြီး စာကြည့်တိုက်အတွင်း တိုက်ရိုက်ကြည့်ရှုနိုင်ပါသည်
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => syncLiveChannelFeeds(true)}
                    disabled={isSyncingChannels}
                    className="px-3 py-2 rounded-xl neu-btn text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-rose-600 ${
                        isSyncingChannels ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Sync</span>
                  </button>
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => setShowAdminQuickSyncYt((v) => !v)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border transition-colors ${
                        showAdminQuickSyncYt
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'neu-btn text-rose-700 dark:text-rose-300 border-rose-500/25'
                      }`}
                    >
                      <span>Admin Quick Sync</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          showAdminQuickSyncYt ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  )}
                </div>
              </div>

              {isStaff && showAdminQuickSyncYt && (
                <div className="neu-inset rounded-2xl p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center gap-2 border border-rose-500/20">
                  <span className="text-[11px] font-extrabold text-rose-700 dark:text-rose-300 shrink-0 px-1">
                    ⚡ YouTube Quick Sync —
                  </span>
                  <input
                    type="text"
                    value={quickSyncYtLink}
                    onChange={(e) => setQuickSyncYtLink(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleQuickVideoLinkSync(quickSyncYtLink, 'youtube');
                      }
                    }}
                    placeholder="YouTube Link (သို့) Video ID ကို Paste ချပါ (ဥပမာ https://youtu.be/...)"
                    className="flex-1 px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-300/70 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                  <button
                    type="button"
                    disabled={isQuickSyncingLink}
                    onClick={() => handleQuickVideoLinkSync(quickSyncYtLink, 'youtube')}
                    className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer shadow-2xs"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isQuickSyncingLink ? 'animate-spin' : ''}`}
                    />
                    <span>#1 တွင် ချက်ချင်း Sync သွင်းမည်</span>
                  </button>
                </div>
              )}

              {/* YouTube Cinema Player + Full Video Catalog */}
              {(() => {
                const baseYtVideos =
                  allYouTubeGalleryVideos.length > 0
                    ? allYouTubeGalleryVideos
                    : OFFICIAL_SWANARH_YOUTUBE_VIDEOS;
                const ytQ = ytPlaylistSearch.trim().toLowerCase();
                const displayVideos = ytQ
                  ? baseYtVideos.filter((v) => v.title.toLowerCase().includes(ytQ))
                  : baseYtVideos;
                const currentVideoId =
                  /^[a-zA-Z0-9_-]{11}$/.test(activeLiveYtVideoId)
                    ? activeLiveYtVideoId
                    : baseYtVideos[0]?.videoId ||
                      OFFICIAL_SWANARH_YOUTUBE_VIDEOS[0]?.videoId ||
                      'JuojeHJ4u4c';
                const currentVideoObj =
                  baseYtVideos.find((v) => v.videoId === currentVideoId) ||
                  OFFICIAL_SWANARH_YOUTUBE_VIDEOS.find((v) => v.videoId === currentVideoId);

                return (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
                    {/* Main Cinema Player */}
                    <div className="lg:col-span-7 space-y-2.5 min-w-0">
                      <div className="aspect-video w-full rounded-2xl overflow-hidden bg-slate-950 shadow-lg border border-slate-800">
                        <iframe
                          key={currentVideoId}
                          src={`https://www.youtube.com/embed/${encodeURIComponent(
                            currentVideoId
                          )}?rel=0&modestbranding=1&playsinline=1`}
                          title={currentVideoObj?.title || 'Swanarh Academy YouTube Theater'}
                          className="w-full h-full border-0"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                          referrerPolicy="strict-origin-when-cross-origin"
                          allowFullScreen
                        />
                      </div>
                      <div className="px-1 flex items-center justify-between gap-2 flex-wrap">
                        <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 leading-snug">
                          {currentVideoObj?.title || 'Swanarh Academy YouTube Video'}
                        </p>
                        {currentVideoObj?.publishedAt && (
                          <span className="text-[11px] font-mono text-rose-600 dark:text-rose-400 font-bold shrink-0">
                            {currentVideoObj.publishedAt}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Full Scrollable Gallery of All Channel Videos with Inline Search & Bookmarks */}
                    <div className="lg:col-span-5 space-y-2.5 min-w-0">
                      <div className="text-xs font-extrabold text-slate-700 dark:text-slate-300 px-1 flex items-center justify-between gap-2">
                        <span>
                          YouTube ဗီဒီယိုစာရင်း ({displayVideos.length} ခု) — နှိပ်၍ ကြည့်ရှုပါ
                        </span>
                      </div>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={ytPlaylistSearch}
                          onChange={(e) => setYtPlaylistSearch(e.target.value)}
                          placeholder="YouTube သင်ခန်းစာ ရှာရန်..."
                          className="w-full pl-8 pr-7 py-2 rounded-xl neu-inset text-xs text-slate-800 dark:text-slate-100 focus:outline-none"
                        />
                        {ytPlaylistSearch && (
                          <button
                            type="button"
                            onClick={() => setYtPlaylistSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5 max-h-[380px] sm:max-h-[430px] overflow-y-auto pr-1">
                        {displayVideos.map((v, idx) => {
                          const isPlaying = v.videoId === currentVideoId;
                          const isYtSaved = bookmarkedIds.includes(`yt:${v.videoId}`);
                          return (
                            <div
                              key={v.videoId}
                              onClick={() => {
                                userManuallyPickedYtRef.current = true;
                                setActiveLiveYtVideoId(v.videoId);
                              }}
                              className={`p-2 sm:p-2.5 rounded-2xl text-left transition-all cursor-pointer flex items-center gap-2.5 sm:gap-3 min-w-0 ${
                                isPlaying
                                  ? 'ring-2 ring-rose-500 bg-rose-500/10'
                                  : 'neu-inset hover:bg-slate-200/40 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <div className="relative w-24 sm:w-28 aspect-video rounded-xl overflow-hidden bg-slate-900 shrink-0">
                                <img
                                  src={v.thumbnailUrl}
                                  alt={v.title}
                                  className="w-full h-full object-cover"
                                  loading="lazy"
                                />
                                <span className="absolute inset-0 bg-black/30 flex items-center justify-center">
                                  <Play className="w-4 h-4 text-white fill-white" />
                                </span>
                              </div>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="text-[10px] font-mono text-rose-600 dark:text-rose-400 font-bold truncate">
                                  #{idx + 1} {isPlaying ? '· ▶ ယခုဖွင့်ထားသည်' : ''}
                                </div>
                                <p className="text-xs font-bold text-slate-800 dark:text-slate-100 line-clamp-2 leading-snug">
                                  {v.title}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleBookmark(`yt:${v.videoId}`);
                                }}
                                className={`p-1.5 rounded-lg shrink-0 cursor-pointer ${
                                  isYtSaved
                                    ? 'text-amber-500'
                                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                }`}
                                title="မှတ်သားရန်"
                              >
                                {isYtSaved ? (
                                  <BookmarkCheck className="w-4 h-4" />
                                ) : (
                                  <Bookmark className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* 5. TikTok Channel Complete Video Gallery (@dr..si.thu.aung.s) */}
          {filterTab === 'tiktok' && (
            <div className="neu-raised rounded-3xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/70 dark:border-slate-700/60 pb-3.5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-cyan-600 text-white flex items-center justify-center shadow-sm shrink-0">
                    <Video className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-serif font-extrabold text-slate-900 dark:text-slate-100">
                      Dr. Si Thu Aung — TikTok သင်ခန်းစာနှင့် ဗီဒီယိုစာကြည့်တိုက် (@{tiktokCleanHandle})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      TikTok ဗီဒီယိုများကို စာကြည့်တိုက်အတွင်း တိုက်ရိုက်ဖွင့်ကြည့်နိုင်သလို Open TikTok နှိပ်၍ TikTok တွင်လည်း တိုက်ရိုက်ဖွင့်နိုင်ပါသည်
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={`https://www.tiktok.com/@${encodeURIComponent(tiktokCleanHandle)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open TikTok (@{tiktokCleanHandle})</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => syncLiveChannelFeeds(true)}
                    disabled={isSyncingChannels}
                    className="px-3 py-2 rounded-xl neu-btn text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-cyan-600 ${
                        isSyncingChannels ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Sync</span>
                  </button>
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => setShowAdminQuickSyncTt((v) => !v)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border transition-colors ${
                        showAdminQuickSyncTt
                          ? 'bg-cyan-600 text-white border-cyan-600'
                          : 'neu-btn text-cyan-700 dark:text-cyan-300 border-cyan-500/25'
                      }`}
                    >
                      <span>Admin Quick Sync</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          showAdminQuickSyncTt ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  )}
                </div>
              </div>

              {isStaff && showAdminQuickSyncTt && (
                <div className="neu-inset rounded-2xl p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center gap-2 border border-cyan-500/20">
                  <span className="text-[11px] font-extrabold text-cyan-700 dark:text-cyan-300 shrink-0 px-1">
                    ⚡ TikTok Quick Sync —
                  </span>
                  <input
                    type="text"
                    value={quickSyncTtLink}
                    onChange={(e) => setQuickSyncTtLink(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleQuickVideoLinkSync(quickSyncTtLink, 'tiktok');
                      }
                    }}
                    placeholder="TikTok Link (သို့) Mobile Share Link (vt.tiktok.com/...) ကို Paste ချပါ"
                    className="flex-1 px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-300/70 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                  />
                  <button
                    type="button"
                    disabled={isQuickSyncingLink}
                    onClick={() => handleQuickVideoLinkSync(quickSyncTtLink, 'tiktok')}
                    className="px-3.5 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer shadow-2xs"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isQuickSyncingLink ? 'animate-spin' : ''}`}
                    />
                    <span>#1 တွင် ချက်ချင်း Sync သွင်းမည်</span>
                  </button>
                </div>
              )}

              {(() => {
                const baseTikTokVideos =
                  allTikTokGalleryVideos.length > 0
                    ? allTikTokGalleryVideos
                    : OFFICIAL_SWANARH_TIKTOK_VIDEOS;
                const ttQ = ttPlaylistSearch.trim().toLowerCase();
                const displayTikTokVideos = ttQ
                  ? baseTikTokVideos.filter((v) => v.title.toLowerCase().includes(ttQ))
                  : baseTikTokVideos;
                const currentTikTokId = /^\d{15,22}$/.test(activeLiveTtVideoId)
                  ? activeLiveTtVideoId
                  : baseTikTokVideos[0]?.videoId ||
                    OFFICIAL_SWANARH_TIKTOK_VIDEOS[0]?.videoId ||
                    '7686849242882690324';
                const currentTikTokObj =
                  baseTikTokVideos.find((v) => v.videoId === currentTikTokId) ||
                  OFFICIAL_SWANARH_TIKTOK_VIDEOS.find((v) => v.videoId === currentTikTokId) ||
                  baseTikTokVideos[0];
                const currentTikTokUrl =
                  currentTikTokObj?.videoUrl ||
                  `https://www.tiktok.com/@${tiktokCleanHandle}/video/${currentTikTokId}`;
                const playerIframeSrc =
                  tiktokPlayerMode === 'player_v1'
                    ? `https://www.tiktok.com/player/v1/${encodeURIComponent(
                        currentTikTokId
                      )}?autoplay=0&rel=0&music_info=1&description=1`
                    : `https://www.tiktok.com/embed/v2/${encodeURIComponent(currentTikTokId)}`;

                return (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    {/* Left Column: Direct In-App TikTok Video Player */}
                    <div className="lg:col-span-5 space-y-3 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                        <div className="inline-flex items-center rounded-xl neu-inset p-1 gap-1">
                          <button
                            type="button"
                            onClick={() => setTiktokPlayerMode('player_v1')}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition-all ${
                              tiktokPlayerMode === 'player_v1'
                                ? 'bg-cyan-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            ▶ တိုက်ရိုက် Player (Direct)
                          </button>
                          <button
                            type="button"
                            onClick={() => setTiktokPlayerMode('embed_v2')}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition-all ${
                              tiktokPlayerMode === 'embed_v2'
                                ? 'bg-cyan-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            TikTok Card Player
                          </button>
                        </div>

                        <a
                          href={currentTikTokUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open TikTok</span>
                        </a>
                      </div>

                      <div className="w-full rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 shadow-lg">
                        <iframe
                          key={`${tiktokPlayerMode}_${currentTikTokId}`}
                          src={playerIframeSrc}
                          title={currentTikTokObj?.title || 'TikTok Direct Video Player'}
                          className="w-full h-[540px] sm:h-[580px] border-0"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                          referrerPolicy="strict-origin-when-cross-origin"
                          allowFullScreen
                        />
                      </div>

                      <div className="neu-inset rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono font-bold text-cyan-600 dark:text-cyan-400">
                            <span>▶ ယခုဖွင့်ထားသော TikTok ဗီဒီယို (@{tiktokCleanHandle})</span>
                            {currentTikTokObj?.publishedAt && (
                              <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300">
                                📅 {currentTikTokObj.publishedAt}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug mt-0.5">
                            {currentTikTokObj?.title || 'Dr. Si Thu Aung TikTok Video'}
                          </p>
                        </div>
                        <a
                          href={currentTikTokUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0 shadow-sm cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open TikTok တွင် ဖွင့်ရန်</span>
                        </a>
                      </div>
                    </div>

                    {/* Right Column: Complete Interactive TikTok Video Catalog with Inline Search & Bookmarks */}
                    <div className="lg:col-span-7 space-y-2.5 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                        <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                          @{tiktokCleanHandle} ၏ TikTok ဗီဒီယိုစာရင်း ({displayTikTokVideos.length} ခု)
                        </span>
                      </div>

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={ttPlaylistSearch}
                          onChange={(e) => setTtPlaylistSearch(e.target.value)}
                          placeholder="TikTok သင်ခန်းစာ ရှာရန်..."
                          className="w-full pl-8 pr-7 py-2 rounded-xl neu-inset text-xs text-slate-800 dark:text-slate-100 focus:outline-none"
                        />
                        {ttPlaylistSearch && (
                          <button
                            type="button"
                            onClick={() => setTtPlaylistSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 max-h-[620px] overflow-y-auto pr-1">
                        {displayTikTokVideos.map((tv, i) => {
                          const isPlaying = tv.videoId === currentTikTokId;
                          const isTtSaved = bookmarkedIds.includes(`tt:${tv.videoId}`);
                          const itemTikTokUrl =
                            tv.videoUrl ||
                            `https://www.tiktok.com/@${tiktokCleanHandle}/video/${tv.videoId}`;
                          const isRecentNew = i < 2 && !ttQ;
                          return (
                            <div
                              key={tv.videoId}
                              onClick={() => {
                                userManuallyPickedTtRef.current = true;
                                setActiveLiveTtVideoId(tv.videoId);
                              }}
                              className={`p-3 sm:p-3.5 rounded-2xl transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                isPlaying
                                  ? 'ring-2 ring-cyan-500 bg-cyan-500/10'
                                  : 'neu-inset hover:bg-slate-200/40 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <div className="flex items-start gap-3 min-w-0 flex-1">
                                <div
                                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 font-mono text-xs font-extrabold shadow-sm ${
                                    isPlaying
                                      ? 'bg-cyan-600 text-white'
                                      : 'bg-slate-900 text-cyan-400 border border-slate-700'
                                  }`}
                                >
                                  <Play className="w-4 h-4 fill-current" />
                                </div>
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[10px] font-mono font-extrabold text-cyan-700 dark:text-cyan-400">
                                      TIKTOK #{i + 1}
                                    </span>
                                    {isRecentNew && (
                                      <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-rose-600 to-amber-500 text-white text-[10px] font-extrabold shadow-2xs">
                                        ✨ NEW အသစ်
                                      </span>
                                    )}
                                    {tv.publishedAt && (
                                      <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                                        · 📅 {tv.publishedAt}
                                      </span>
                                    )}
                                    {isPlaying && (
                                      <span className="px-2 py-0.5 rounded-md bg-cyan-600 text-white text-[10px] font-extrabold">
                                        ▶ ယခု တိုက်ရိုက်ဖွင့်ထားသည်
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                                    {tv.title}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleBookmark(`tt:${tv.videoId}`);
                                  }}
                                  className={`p-1.5 rounded-lg cursor-pointer ${
                                    isTtSaved
                                      ? 'text-amber-500'
                                      : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                  }`}
                                  title="မှတ်သားရန်"
                                >
                                  {isTtSaved ? (
                                    <BookmarkCheck className="w-4 h-4" />
                                  ) : (
                                    <Bookmark className="w-4 h-4" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    userManuallyPickedTtRef.current = true;
                                    setActiveLiveTtVideoId(tv.videoId);
                                  }}
                                  className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                                    isPlaying
                                      ? 'bg-cyan-600 text-white'
                                      : 'neu-btn text-cyan-700 dark:text-cyan-300'
                                  }`}
                                >
                                  <Play className="w-3 h-3 fill-current" />
                                  <span>{isPlaying ? 'ဖွင့်ထားသည်' : 'ကြည့်ရန်'}</span>
                                </button>

                                <a
                                  href={itemTikTokUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="px-2.5 py-1.5 rounded-xl bg-rose-600/10 hover:bg-rose-600 hover:text-white text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer"
                                  title="TikTok App / Website တွင် တိုက်ရိုက်ဖွင့်ရန်"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>TikTok</span>
                                </a>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: BOOKMARKS ROOM (Grouped Cleanly by Type) */}
      {filterTab === 'bookmarks' && (
        <div className="neu-raised rounded-3xl p-4 sm:p-6 space-y-6">
          <div className="border-b border-slate-200/70 dark:border-slate-800 pb-3.5">
            <h3 className="text-sm sm:text-base font-serif font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <BookmarkCheck className="w-4 h-4 text-amber-500" />
              <span>မှတ်သားထားသည်များ (My Bookmarks · {counts.bookmarks})</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              သင်မှတ်သားထားသော eBooks၊ စာရှည်မှတ်စုများနှင့် ဗီဒီယိုများကို အမျိုးအစားအလိုက် စုစည်းထားပါသည်
            </p>
          </div>

          {counts.bookmarks === 0 ? (
            <div className="neu-inset rounded-2xl p-8 text-center space-y-2">
              <Bookmark className="w-9 h-9 text-amber-500 mx-auto opacity-75" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                မှတ်သားထားသော စာအုပ် သို့မဟုတ် ဗီဒီယို မရှိသေးပါ
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                စာအုပ်၊ မှတ်စု သို့မဟုတ် ဗီဒီယိုတစ်ခုချင်းစီရှိ Bookmark ခလုတ်ကို နှိပ်၍ သိမ်းဆည်းထားနိုင်ပါသည်။
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {bookmarkedEbooks.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    📚 eBooks ({bookmarkedEbooks.length})
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {bookmarkedEbooks.map((entry) => (
                      <LibraryEbookCard
                        key={entry.item.id}
                        entry={entry}
                        currentUser={currentUser}
                        isStaff={isStaff}
                        previewAsRestrictedStudent={previewAsRestrictedStudent}
                        allManagedCourses={allManagedCourses}
                        isBookmarked={true}
                        onToggleBookmark={toggleBookmark}
                        onOpenReader={handleOpenReaderItem}
                        onMarkRead={handleMarkItemRead}
                        onEdit={isStaff ? openEditModal : undefined}
                        onDelete={isStaff ? handleDeleteItem : undefined}
                        onToggleDownloadPermission={isStaff ? handleToggleDownloadPermission : undefined}
                        onAnnounceToStream={isStaff ? handleAnnounceItemToStream : undefined}
                        announcingItemId={announcingItemId}
                      />
                    ))}
                  </div>
                </div>
              )}

              {bookmarkedNotes.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    📝 စာရှည်မှတ်စုများ ({bookmarkedNotes.length})
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {bookmarkedNotes.map((entry) => (
                      <LibraryLongNoteCard
                        key={entry.item.id}
                        entry={entry}
                        currentUser={currentUser}
                        isStaff={isStaff}
                        allManagedCourses={allManagedCourses}
                        isBookmarked={true}
                        onToggleBookmark={toggleBookmark}
                        onOpenReader={handleOpenReaderItem}
                        onEdit={isStaff ? openEditModal : undefined}
                        onDelete={isStaff ? handleDeleteItem : undefined}
                        onAnnounceToStream={isStaff ? handleAnnounceItemToStream : undefined}
                        announcingItemId={announcingItemId}
                      />
                    ))}
                  </div>
                </div>
              )}

              {bookmarkedYoutube.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                    🎬 YouTube ဗီဒီယိုများ ({bookmarkedYoutube.length})
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {bookmarkedYoutube.map((v) => (
                      <div
                        key={v.videoId}
                        onClick={() => {
                          userManuallyPickedYtRef.current = true;
                          setActiveLiveYtVideoId(v.videoId);
                          setFilterTab('youtube');
                        }}
                        className="neu-inset rounded-2xl p-2.5 flex items-center gap-3 cursor-pointer hover:ring-2 hover:ring-rose-500/50 transition-all"
                      >
                        <img
                          src={v.thumbnailUrl}
                          alt={v.title}
                          className="w-24 aspect-video rounded-xl object-cover shrink-0 bg-slate-900"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 line-clamp-2">
                            {v.title}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleBookmark(`yt:${v.videoId}`);
                          }}
                          className="p-1.5 text-amber-500 cursor-pointer shrink-0"
                          title="Bookmark ဖြုတ်ရန်"
                        >
                          <BookmarkCheck className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {bookmarkedTiktok.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
                    🎵 TikTok ဗီဒီယိုများ ({bookmarkedTiktok.length})
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {bookmarkedTiktok.map((tv) => (
                      <div
                        key={tv.videoId}
                        onClick={() => {
                          userManuallyPickedTtRef.current = true;
                          setActiveLiveTtVideoId(tv.videoId);
                          setFilterTab('tiktok');
                        }}
                        className="neu-inset rounded-2xl p-3 flex items-center gap-3 cursor-pointer hover:ring-2 hover:ring-cyan-500/50 transition-all"
                      >
                        <div className="w-10 h-10 rounded-xl bg-slate-900 text-cyan-400 flex items-center justify-center shrink-0">
                          <Play className="w-4 h-4 fill-current" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 line-clamp-2">
                            {tv.title}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleBookmark(`tt:${tv.videoId}`);
                          }}
                          className="p-1.5 text-amber-500 cursor-pointer shrink-0"
                          title="Bookmark ဖြုတ်ရန်"
                        >
                          <BookmarkCheck className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* DISTRACTION-FREE READING ROOM MODAL WITH OFFICIAL CLASSROOM LOGO WATERMARK */}
      {activeReaderItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4">
          <div
            className={`relative w-full max-w-4xl max-h-[92dvh] rounded-3xl shadow-2xl border flex flex-col overflow-hidden transition-colors ${
              readerTheme === 'dark'
                ? 'bg-slate-900 border-slate-700 text-slate-100'
                : readerTheme === 'sepia'
                ? 'bg-[#fbf6ea] border-[#e6d8b8] text-[#2d2417]'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            {/* Reader Top Control Bar */}
            <div className="relative z-20 px-4 sm:px-6 py-3.5 border-b border-current/10 flex flex-wrap items-center justify-between gap-3 bg-inherit">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <AcademyLogo size="sm" />
                <div className="min-w-0">
                  <div className="text-[11px] font-mono opacity-75">
                    Swanarh Academy Digital Library ·{' '}
                    {activeReaderItem.itemType === 'ebook' ? 'eBook Reader' : 'Study Note Reader'}
                  </div>
                  <h3 className="text-sm sm:text-base font-serif font-extrabold truncate">
                    {cleanLibraryDisplayTitle(activeReaderItem.title)}
                  </h3>
                </div>
              </div>

              {/* Font Size & Theme Controls */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setReaderFontSize((s) => Math.max(13, s - 2))}
                  className="px-2.5 py-1.5 rounded-xl border border-current/20 text-xs font-extrabold cursor-pointer hover:bg-current/5"
                >
                  A-
                </button>
                <span className="text-xs font-mono px-1">{readerFontSize}px</span>
                <button
                  type="button"
                  onClick={() => setReaderFontSize((s) => Math.min(26, s + 2))}
                  className="px-2.5 py-1.5 rounded-xl border border-current/20 text-xs font-extrabold cursor-pointer hover:bg-current/5"
                >
                  A+
                </button>

                <div className="h-4 w-[1px] bg-current/15 mx-1" />

                <button
                  type="button"
                  onClick={() => setReaderTheme('light')}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer border ${
                    readerTheme === 'light'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'border-current/20'
                  }`}
                >
                  Light
                </button>
                <button
                  type="button"
                  onClick={() => setReaderTheme('sepia')}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer border ${
                    readerTheme === 'sepia'
                      ? 'bg-amber-700 text-white border-amber-700'
                      : 'border-current/20'
                  }`}
                >
                  Sepia
                </button>
                <button
                  type="button"
                  onClick={() => setReaderTheme('dark')}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer border ${
                    readerTheme === 'dark'
                      ? 'bg-slate-700 text-white border-slate-600'
                      : 'border-current/20'
                  }`}
                >
                  Dark
                </button>

                <button
                  type="button"
                  onClick={() => setActiveReaderItem(null)}
                  className="ml-2 p-2 rounded-xl bg-rose-600 text-white cursor-pointer"
                  title="ပိတ်ရန်"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Reader Content Viewport with Official Classroom Logo Watermark */}
            <div className="relative flex-1 overflow-y-auto p-5 sm:p-8 space-y-6 select-text">
              {activeReaderItem.watermarkProtected && (
                <div
                  className="pointer-events-none select-none absolute inset-0 flex flex-col items-center justify-center overflow-hidden z-10"
                  aria-hidden="true"
                >
                  {/* Large Center Official Classroom Crest Logo Watermark */}
                  <img
                    src={OFFICIAL_ACADEMY_LOGO}
                    alt=""
                    className="w-72 h-72 sm:w-96 sm:h-96 object-contain opacity-[0.07]"
                  />
                  {/* Diagonal Repeating Logo + Student Identity Watermark Grid */}
                  <div className="absolute inset-0 flex flex-wrap items-center justify-center gap-16 opacity-[0.06]">
                    {Array.from({ length: 9 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="-rotate-12 flex items-center gap-2.5 text-xs font-mono font-extrabold whitespace-nowrap"
                      >
                        <img
                          src={OFFICIAL_ACADEMY_LOGO}
                          alt=""
                          className="w-7 h-7 rounded-full object-contain"
                        />
                        <span>
                          SWANARH ACADEMY · {currentUser.name} (@{currentUser.username})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Embedded PDF / External eBook Viewer if fileUrl is present and passes strict URL scheme validation */}
              {isSafeLibraryFileUrl(activeReaderItem.fileUrl) &&
                (() => {
                  const canStudentDownload = Boolean(activeReaderItem.allowDownload);
                  const canCurrentUserDownload =
                    canStudentDownload || (isStaff && !previewAsRestrictedStudent);
                  const basePdfUrl = activeReaderItem.fileUrl!;
                  const embedPdfUrl =
                    !canCurrentUserDownload && !basePdfUrl.includes('#')
                      ? `${basePdfUrl}#toolbar=0&navpanes=0&scrollbar=1`
                      : basePdfUrl;

                  return (
                    <div
                      className="relative z-20 space-y-3"
                      onContextMenu={(e) => {
                        if (!canCurrentUserDownload) {
                          e.preventDefault();
                        }
                      }}
                    >
                      <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2 text-xs font-bold flex-wrap">
                          <BookOpen className="w-4 h-4 text-indigo-600 shrink-0" />
                          <span>
                            ပူးတွဲပါ eBook ဖိုင်: {activeReaderItem.fileName || 'Course_eBook.pdf'}
                            {activeReaderItem.fileSize ? ` (${activeReaderItem.fileSize})` : ''}
                          </span>
                          {canStudentDownload ? (
                            <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold">
                              📥 Download ခွင့်ပြုထားသည်
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[11px] font-extrabold">
                              🔒 Download ပိတ်ထားသည် (ဖတ်ရှုရန်သာ)
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          {isStaff &&
                            !previewAsRestrictedStudent &&
                            activeReaderItem.itemType === 'ebook' && (
                              <button
                                type="button"
                                onClick={() => handleToggleDownloadPermission(activeReaderItem)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer border transition-all ${
                                  canStudentDownload
                                    ? 'bg-rose-600/15 text-rose-700 dark:text-rose-300 border-rose-500/30 hover:bg-rose-600 hover:text-white'
                                    : 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-600 hover:text-white'
                                }`}
                              >
                                <Lock className="w-3.5 h-3.5" />
                                <span>
                                  {canStudentDownload
                                    ? 'ကျောင်းသား Download ပိတ်ရန်'
                                    : 'ကျောင်းသား Download ခွင့်ပြုရန်'}
                                </span>
                              </button>
                            )}

                          {canCurrentUserDownload ? (
                            <a
                              href={activeReaderItem.fileUrl}
                              download={
                                activeReaderItem.fileName ||
                                `${cleanLibraryDisplayTitle(activeReaderItem.title)}.pdf`
                              }
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => handleMarkItemRead(activeReaderItem.id)}
                              className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold flex items-center gap-1.5"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>
                                {canStudentDownload
                                  ? 'eBook ဒေါင်းလုဒ်ဆွဲရန်'
                                  : 'eBook ဒေါင်းလုဒ်ဆွဲရန် (ဆရာသီးသန့်)'}
                              </span>
                            </a>
                          ) : (
                            <span className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-extrabold flex items-center gap-1.5">
                              <Lock className="w-3.5 h-3.5 shrink-0" />
                              <span>စာကြည့်တိုက်အတွင်း ဖတ်ရှုရန်သာ (Download ခွင့်မပြုပါ)</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {isSafePdfEmbedUrl(activeReaderItem.fileUrl) ? (
                        <iframe
                          src={embedPdfUrl}
                          title={activeReaderItem.title}
                          sandbox="allow-scripts allow-same-origin"
                          className="w-full h-[520px] rounded-2xl border border-current/15"
                        />
                      ) : null}
                    </div>
                  );
                })()}

              {/* Smart Audio Reader (Text-to-Speech) for Long Notes & eBook Summaries */}
              {(activeReaderItem.content || activeReaderItem.description) && (
                <div className="relative z-20 max-w-3xl mx-auto">
                  <AudioReaderPlayer
                    title={activeReaderItem.title}
                    rawTextOrHtml={
                      activeReaderItem.content || activeReaderItem.description || ''
                    }
                  />
                </div>
              )}

              {/* Formatted Long-Form Article / Note Body (Preserves Bold, Underline, Text Colors, Highlights & Copy-Paste Styling) */}
              {activeReaderItem.content && (
                <article
                  style={{ fontSize: `${readerFontSize}px`, lineHeight: 1.9 }}
                  className="relative z-20 max-w-3xl mx-auto rounded-2xl p-4 sm:p-8 border border-current/10 shadow-inner font-sans [&_h1]:text-2xl [&_h1]:font-serif [&_h1]:font-extrabold [&_h1]:mt-5 [&_h1]:mb-3 [&_h2]:text-xl [&_h2]:font-serif [&_h2]:font-extrabold [&_h2]:mt-4 [&_h2]:mb-2.5 [&_h3]:text-lg [&_h3]:font-extrabold [&_h3]:mt-3.5 [&_h3]:mb-2 [&_p]:mb-3.5 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:my-3 [&_li]:mb-1.5 [&_u]:underline [&_u]:decoration-2 [&_u]:underline-offset-4 [&_strong]:font-extrabold [&_b]:font-extrabold [&_blockquote]:border-l-4 [&_blockquote]:border-amber-500 [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:my-3.5 break-words"
                  dangerouslySetInnerHTML={{
                    __html: convertPlainNoteToRichHtml(activeReaderItem.content),
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* INSTRUCTOR CREATE / EDIT LIBRARY ITEM MODAL WITH CLASS-BASED & STUDENT GATING */}
      {showEditorModal && isStaff && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4">
          <div className="neu-raised rounded-3xl w-full max-w-2xl max-h-[92dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
                {editingItem
                  ? 'စာကြည့်တိုက် အချက်အလက်နှင့် အတန်းလိုက် ကန့်သတ်ချက် ပြင်ဆင်ရန်'
                  : 'စာကြည့်တိုက်သို့ စာအုပ် / မှတ်စုရှည် / Video အသစ်ထည့်သွင်းရန်'}
              </h3>
              <button
                type="button"
                onClick={() => setShowEditorModal(false)}
                className="p-2 rounded-xl neu-btn text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="space-y-4 text-xs">
              {/* Item Type Selector */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'long_note', label: 'စာရှည်မှတ်စု' },
                  { id: 'ebook', label: 'eBook (PDF)' },
                  { id: 'youtube', label: 'YouTube Video' },
                  { id: 'tiktok', label: 'TikTok Video' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      const nextType = t.id as LibraryItemType;
                      setFormType(nextType);
                      if (!editingItem) {
                        const isGateType = nextType === 'ebook' || nextType === 'long_note';
                        setFormRules((prev) => ({
                          ...prev,
                          enabled: isGateType,
                        }));
                      }
                      if (nextType === 'long_note' || nextType === 'ebook') {
                        setTimeout(() => {
                          if (richEditorRef.current) {
                            richEditorRef.current.innerHTML = convertPlainNoteToRichHtml(
                              formContent
                            );
                          }
                        }, 20);
                      }
                    }}
                    className={`py-2.5 px-3 rounded-xl font-extrabold cursor-pointer transition-all ${
                      formType === t.id
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'neu-btn text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {(formType === 'youtube' || formType === 'tiktok') && (
                <div className="space-y-1.5">
                  <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                    {formType === 'youtube'
                      ? 'YouTube Video Link (ထည့်လိုက်သည်နှင့် Library တွင် Video တန်းပေါ်ပါမည်)'
                      : 'TikTok Video Link (ထည့်လိုက်သည်နှင့် Library တွင် Video တန်းပေါ်ပါမည်)'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={formVideoUrl}
                      onChange={(e) => setFormVideoUrl(e.target.value)}
                      onBlur={() => handleAutoFetchVideoMetadata(formVideoUrl)}
                      placeholder={
                        formType === 'youtube'
                          ? 'https://www.youtube.com/watch?v=...'
                          : 'https://www.tiktok.com/@dr..si.thu.aung.s/video/...'
                      }
                      className="flex-1 px-3.5 py-2.5 rounded-xl neu-inset text-slate-800 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => handleAutoFetchVideoMetadata(formVideoUrl)}
                      disabled={isFetchingOembed}
                      className="px-3 py-2 rounded-xl neu-btn font-bold text-indigo-600 dark:text-indigo-300 shrink-0 cursor-pointer flex items-center gap-1"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{isFetchingOembed ? 'ဆွဲယူနေသည်...' : 'ခေါင်းစဉ်ယူရန်'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                    ခေါင်းစဉ် (Title) *
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="ဥပမာ — အခန်း (၁) အထူးမှတ်စုရှည် / သင်တန်း eBook..."
                    className="w-full px-3.5 py-2.5 rounded-xl neu-inset text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                    ရေးသားသူ / ကဏ္ဍ (Subtitle)
                  </label>
                  <input
                    type="text"
                    value={formSubtitle}
                    onChange={(e) => setFormSubtitle(e.target.value)}
                    placeholder="Dr. Si Thu Aung • Swanarh Academy"
                    className="w-full px-3.5 py-2.5 rounded-xl neu-inset text-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              {(formType === 'ebook' || formType === 'long_note') && (
                <div className="space-y-1.5">
                  <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                    ကဏ္ဍ / Topic (Category Tag — Optional)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {LIBRARY_TOPIC_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setFormCategory(preset)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border transition-colors ${
                          formCategory === preset
                            ? 'bg-amber-500 text-slate-950 border-amber-500'
                            : 'bg-white/60 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    placeholder="သို့မဟုတ် စိတ်ကြိုက် Topic ရိုက်ထည့်ပါ (ဥပမာ Essay, Grammar, Exam Prep...)"
                    className="w-full px-3.5 py-2 rounded-xl neu-inset text-slate-800 dark:text-slate-100"
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                  အကျဉ်းချုပ် ဖော်ပြချက် (Short Summary)
                </label>
                <textarea
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="ဤစာအုပ် / မှတ်စု အကြောင်း အကျဉ်းချုပ်..."
                  className="w-full px-3.5 py-2 rounded-xl neu-inset text-slate-800 dark:text-slate-100"
                />
              </div>

              {formType === 'ebook' && (
                <div className="neu-inset rounded-2xl p-3.5 space-y-3.5">
                  <div className="space-y-2">
                    <label className="font-extrabold text-slate-800 dark:text-slate-100 block">
                      eBook PDF ဖိုင် တင်ရန် သို့မဟုတ် Direct eBook Link ထည့်ရန်
                    </label>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                      <label className="px-3.5 py-2 rounded-xl neu-btn font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5 cursor-pointer w-fit">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {isUploadingEbookFile
                            ? 'Uploading to Supabase Storage...'
                            : 'PDF / eBook ဖိုင် ရွေးချယ်ရန်'}
                        </span>
                        <input
                          type="file"
                          accept=".pdf,.epub,.doc,.docx,image/*"
                          onChange={handleEbookFileUpload}
                          disabled={isUploadingEbookFile}
                          className="hidden"
                        />
                      </label>
                      <input
                        type="text"
                        value={formFileUrl}
                        onChange={(e) => setFormFileUrl(e.target.value)}
                        placeholder="သို့မဟုတ် eBook URL ထည့်ပါ..."
                        className="flex-1 px-3 py-2 rounded-xl bg-white/70 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700"
                      />
                    </div>
                    {formFileName && (
                      <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                        ရွေးချယ်ထားသောဖိုင်: {formFileName} ({formFileSize})
                      </p>
                    )}
                  </div>

                  {/* eBook Download Permission Control for Admin & Co-Admin */}
                  <div className="pt-3 border-t border-slate-300/60 dark:border-slate-700/60 space-y-2">
                    <label className="font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <Download className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>
                        eBook ဒေါင်းလုဒ်ဆွဲခွင့် သတ်မှတ်ချက် (Admin / Co-Admin Download Permission):
                      </span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setFormAllowDownload(false)}
                        className={`p-3 rounded-xl text-left border transition-all cursor-pointer flex items-start gap-2.5 ${
                          !formAllowDownload
                            ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                            : 'bg-white/60 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-extrabold text-xs">
                            🔒 Download ပိတ်ထားမည် (ဖတ်ရှုရန်သာ)
                          </div>
                          <div
                            className={`text-[11px] mt-0.5 ${
                              !formAllowDownload
                                ? 'text-rose-100'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            ကျောင်းသားများ စာကြည့်တိုက်အတွင်း ဖတ်ရှုနိုင်သော်လည်း PDF ဒေါင်းလုဒ်ဆွဲခွင့် မရှိပါ
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setFormAllowDownload(true)}
                        className={`p-3 rounded-xl text-left border transition-all cursor-pointer flex items-start gap-2.5 ${
                          formAllowDownload
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                            : 'bg-white/60 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <Download className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-extrabold text-xs">
                            📥 Download လုပ်ခွင့်ပြုမည် (Allow Download)
                          </div>
                          <div
                            className={`text-[11px] mt-0.5 ${
                              formAllowDownload
                                ? 'text-emerald-100'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            သတ်မှတ်ချက်ပြည့်မီသော ကျောင်းသားများ eBook PDF ဖိုင်ကို ဒေါင်းလုဒ်ဆွဲနိုင်ပါမည်
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {(formType === 'long_note' || formType === 'ebook') && (
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                      သင်တန်း စာရှည်ကြီး / အထူးမှတ်စု အပြည့်အစုံ (Rich Text & Copy-Paste Formatting)
                    </label>
                    <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold">
                      ✨ Word / Google Docs / Website မှ Bold, အရောင်, မျဉ်းတား အတိုင်း Copy-Paste တိုက်ရိုက်ချနိုင်ပါသည်
                    </span>
                  </div>

                  {/* Rich Text Formatting Toolbar */}
                  <div className="neu-inset rounded-2xl p-2 flex flex-wrap items-center gap-1.5 border border-slate-300/70 dark:border-slate-700/80">
                    {/* Bold / Italic / Underline / Strikethrough */}
                    <button
                      type="button"
                      onClick={() => execRichCommand('bold')}
                      className="px-2.5 py-1.5 rounded-xl neu-btn font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1 cursor-pointer hover:text-indigo-600"
                      title="စာလုံးအထူ (Bold - Ctrl+B)"
                    >
                      <Bold className="w-3.5 h-3.5" />
                      <span>Bold</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => execRichCommand('underline')}
                      className="px-2.5 py-1.5 rounded-xl neu-btn font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1 cursor-pointer hover:text-indigo-600"
                      title="စာသားအောက် မျဉ်းတားရန် (Underline - Ctrl+U)"
                    >
                      <Underline className="w-3.5 h-3.5" />
                      <span className="underline">မျဉ်းတား</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => execRichCommand('italic')}
                      className="px-2 py-1.5 rounded-xl neu-btn font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1 cursor-pointer hover:text-indigo-600"
                      title="စာလုံးအစောင်း (Italic - Ctrl+I)"
                    >
                      <Italic className="w-3.5 h-3.5" />
                    </button>

                    <div className="h-5 w-[1px] bg-slate-300 dark:bg-slate-700 mx-0.5" />

                    {/* Headings */}
                    <button
                      type="button"
                      onClick={() => execRichCommand('formatBlock', 'H1')}
                      className="px-2 py-1.5 rounded-xl neu-btn font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-0.5 cursor-pointer"
                      title="ခေါင်းစဉ်ကြီး (Heading 1)"
                    >
                      <Heading1 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => execRichCommand('formatBlock', 'H2')}
                      className="px-2 py-1.5 rounded-xl neu-btn font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-0.5 cursor-pointer"
                      title="ခေါင်းစဉ်လတ် (Heading 2)"
                    >
                      <Heading2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => execRichCommand('formatBlock', 'P')}
                      className="px-2 py-1.5 rounded-xl neu-btn font-bold text-slate-700 dark:text-slate-200 cursor-pointer text-[11px]"
                      title="ပုံမှန်စာပိုဒ် (Normal Text)"
                    >
                      စာပိုဒ်
                    </button>

                    <div className="h-5 w-[1px] bg-slate-300 dark:bg-slate-700 mx-0.5" />

                    {/* Text Colors (စာလုံးအရောင်များ) */}
                    <div className="flex items-center gap-1 px-1.5 py-1 rounded-xl bg-white/60 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <Palette className="w-3.5 h-3.5 text-slate-500 mr-0.5" />
                      {[
                        { color: '#0f172a', label: 'အနက် (Default)' },
                        { color: '#dc2626', label: 'အနီရောင် (Red)' },
                        { color: '#2563eb', label: 'အပြာရောင် (Blue)' },
                        { color: '#059669', label: 'အစိမ်းရောင် (Green)' },
                        { color: '#7c3aed', label: 'ခရမ်းရောင် (Purple)' },
                        { color: '#d97706', label: 'ရွှေဝါ/လိမ္မော် (Amber)' },
                      ].map((sw) => (
                        <button
                          key={sw.color}
                          type="button"
                          onClick={() => execRichCommand('foreColor', sw.color)}
                          title={`စာလုံးအရောင်: ${sw.label}`}
                          style={{ backgroundColor: sw.color }}
                          className="w-4.5 h-4.5 rounded-full border border-white shadow-sm cursor-pointer hover:scale-110 transition-transform"
                        />
                      ))}
                      <input
                        type="color"
                        onChange={(e) => execRichCommand('foreColor', e.target.value)}
                        title="စိတ်ကြိုက် စာလုံးအရောင် ရွေးရန်"
                        className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                      />
                    </div>

                    {/* Highlight Colors (နောက်ခံ Highlight အရောင်များ) */}
                    <div className="flex items-center gap-1 px-1.5 py-1 rounded-xl bg-white/60 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <Highlighter className="w-3.5 h-3.5 text-amber-600 mr-0.5" />
                      {[
                        { bg: '#fef08a', label: 'အဝါရောင် Highlight' },
                        { bg: '#bbf7d0', label: 'အစိမ်းနု Highlight' },
                        { bg: '#bfdbfe', label: 'အပြာနု Highlight' },
                        { bg: '#fecdd3', label: 'ပန်းရောင် Highlight' },
                        { bg: 'transparent', label: 'Highlight ဖြုတ်ရန်' },
                      ].map((hl) => (
                        <button
                          key={hl.label}
                          type="button"
                          onClick={() => execRichCommand('hiliteColor', hl.bg)}
                          title={hl.label}
                          style={{
                            backgroundColor: hl.bg === 'transparent' ? '#ffffff' : hl.bg,
                          }}
                          className="w-4.5 h-4.5 rounded-md border border-slate-300 shadow-sm cursor-pointer hover:scale-110 transition-transform flex items-center justify-center text-[9px] font-bold text-slate-700"
                        >
                          {hl.bg === 'transparent' ? '✕' : 'A'}
                        </button>
                      ))}
                    </div>

                    <div className="h-5 w-[1px] bg-slate-300 dark:bg-slate-700 mx-0.5" />

                    {/* Lists & Alignment */}
                    <button
                      type="button"
                      onClick={() => execRichCommand('insertUnorderedList')}
                      className="px-2 py-1.5 rounded-xl neu-btn text-slate-700 dark:text-slate-200 cursor-pointer"
                      title="Bullet List"
                    >
                      <List className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => execRichCommand('insertOrderedList')}
                      className="px-2 py-1.5 rounded-xl neu-btn text-slate-700 dark:text-slate-200 cursor-pointer"
                      title="Numbered List"
                    >
                      <ListOrdered className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => execRichCommand('justifyLeft')}
                      className="px-2 py-1.5 rounded-xl neu-btn text-slate-700 dark:text-slate-200 cursor-pointer"
                      title="ဘယ်ဘက်ညှိရန်"
                    >
                      <AlignLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => execRichCommand('justifyCenter')}
                      className="px-2 py-1.5 rounded-xl neu-btn text-slate-700 dark:text-slate-200 cursor-pointer"
                      title="အလယ်ညှိရန်"
                    >
                      <AlignCenter className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => execRichCommand('removeFormat')}
                      className="px-2 py-1.5 rounded-xl neu-btn text-rose-600 dark:text-rose-400 cursor-pointer flex items-center gap-1"
                      title="ရွေးထားသော စာသားမှ Formatting ပြန်ရှင်းရန်"
                    >
                      <Eraser className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Rich Text ContentEditable Surface (Preserves Bold, Colors, Underlines on Copy-Paste) */}
                  <div
                    ref={richEditorRef}
                    contentEditable
                    suppressContentEditableWarning
                    onInput={(e) => {
                      setFormContent(sanitizeRichNoteHtml(e.currentTarget.innerHTML));
                    }}
                    onBlur={(e) => {
                      setFormContent(sanitizeRichNoteHtml(e.currentTarget.innerHTML));
                    }}
                    onPaste={handleRichEditorPaste}
                    data-placeholder="သင်တန်းမှ စာရှည်ကြီးများ၊ သင်ခန်းစာ မှတ်စုရှည်များကို ဤနေရာတွင် ရိုက်ထည့်ပါ သို့မဟုတ် Word / Google Docs / Telegram / Website မှ Bold, အရောင်, မျဉ်းတား ပုံစံအတိုင်း Copy-Paste တိုက်ရိုက်ချနိုင်ပါသည်..."
                    className="w-full min-h-[260px] max-h-[440px] overflow-y-auto px-4 py-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm font-sans leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500 empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400 [&_h1]:text-xl [&_h1]:font-extrabold [&_h1]:my-2 [&_h2]:text-lg [&_h2]:font-extrabold [&_h2]:my-1.5 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_u]:underline [&_u]:decoration-2 [&_u]:underline-offset-4 [&_b]:font-extrabold [&_strong]:font-extrabold"
                  />
                </div>
              )}

              {/* CLASS-LEVEL & STUDENT REQUIREMENT GATING (ONLY FOR EBOOKS & LONG NOTES; VIDEOS ARE UNRESTRICTED) */}
              {formType === 'ebook' || formType === 'long_note' ? (
                <div className="neu-inset rounded-2xl p-4 space-y-3.5 border border-indigo-500/30">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <Lock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span className="font-extrabold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                        eBook နှင့် စာရှည်မှတ်စု အတန်းလိုက် မြင်တွေ့ခွင့်နှင့် Roll Call / Exam / Form ကန့်သတ်ချက်များ
                      </span>
                    </div>

                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formRules.enabled}
                        onChange={(e) =>
                          setFormRules((r) => ({ ...r, enabled: e.target.checked }))
                        }
                        className="w-4 h-4 accent-indigo-600 rounded"
                      />
                      <span className="font-extrabold text-indigo-700 dark:text-indigo-300">
                        ကန့်သတ်ချက် ဖွင့်ထားမည်
                      </span>
                    </label>
                  </div>

                  {/* 1. Which Classes CAN see & Which Classes CANNOT see */}
                  <div className="space-y-2.5 pt-2 border-t border-slate-300/50 dark:border-slate-700/50">
                    <div className="space-y-1.5">
                      <label className="font-extrabold text-emerald-700 dark:text-emerald-300 block">
                        ၁။ မည်သည့်အတန်းများကို မြင်စေမည်နည်း (ရွေးချယ်ထားသော အတန်းများသာ မြင်ရမည် · မရွေးပါက အတန်းအားလုံး မြင်ရမည်):
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {allManagedCourses.map((c) => {
                          const isSelected = (formRules.allowedCourseIds || []).includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => toggleAllowedCourse(c.id, false)}
                              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer border transition-all ${
                                isSelected
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white/60 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {isSelected ? '✓ ' : ''}
                              {c.code} ({c.title})
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="font-extrabold text-rose-700 dark:text-rose-300 block">
                        ၂။ မည်သည့်အတန်းများကို လုံးဝ မမြင်စေချင်သနည်း (ဖျောက်ထားမည့် အတန်းများ ရွေးရန်):
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {allManagedCourses.map((c) => {
                          const isBlocked = (formRules.blockedCourseIds || []).includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => toggleBlockedCourse(c.id, false)}
                              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer border transition-all ${
                                isBlocked
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-white/60 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {isBlocked ? '✕ မမြင်ရ: ' : ''}
                              {c.code} ({c.title})
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {formRules.enabled && (
                    <div className="space-y-3 pt-2 border-t border-slate-300/50 dark:border-slate-700/50">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <label className="font-bold text-slate-700 dark:text-slate-200">
                          ၃။ ကျောင်းသား Roll Call အနည်းဆုံး ရှိရမည့် % (မပြည့်သူများ မမြင်ရပါ):
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={formRules.minAttendancePercentage ?? 80}
                            onChange={(e) =>
                              setFormRules((r) => ({
                                ...r,
                                minAttendancePercentage: Math.max(
                                  0,
                                  Math.min(100, Number(e.target.value) || 0)
                                ),
                              }))
                            }
                            className="w-20 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 font-extrabold text-center"
                          />
                          <span className="font-extrabold">% နှင့်အထက်</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white/60 dark:bg-slate-800/60 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(formRules.requireAllExamsSubmitted)}
                            onChange={(e) =>
                              setFormRules((r) => ({
                                ...r,
                                requireAllExamsSubmitted: e.target.checked,
                              }))
                            }
                            className="w-4 h-4 accent-indigo-600"
                          />
                          <span className="font-bold">
                            Exam စာမေးပွဲ မဖြေဆိုရသေးသူများအား မမြင်စေရန် ပိတ်ထားမည်
                          </span>
                        </label>

                        <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white/60 dark:bg-slate-800/60 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(formRules.requireAllDataFormsSubmitted)}
                            onChange={(e) =>
                              setFormRules((r) => ({
                                ...r,
                                requireAllDataFormsSubmitted: e.target.checked,
                              }))
                            }
                            className="w-4 h-4 accent-indigo-600"
                          />
                          <span className="font-bold">
                            အချက်အလက် Form မဖြည့်ရသေးသူများအား မမြင်စေရန် ပိတ်ထားမည်
                          </span>
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            setFormRules((r) => ({ ...r, hideWhenRestricted: true }))
                          }
                          className={`p-2.5 rounded-xl text-left font-bold border cursor-pointer transition-all ${
                            formRules.hideWhenRestricted
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white/50 dark:bg-slate-800/50 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-extrabold">
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>လုံးဝ မမြင်ရအောင် ဖျောက်ထားမည် (Strict Hide)</span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setFormRules((r) => ({ ...r, hideWhenRestricted: false }))
                          }
                          className={`p-2.5 rounded-xl text-left font-bold border cursor-pointer transition-all ${
                            !formRules.hideWhenRestricted
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white/50 dark:bg-slate-800/50 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-extrabold">
                            <Lock className="w-3.5 h-3.5" />
                            <span>သော့ခတ်ပုံစံဖြင့် လိုအပ်ချက်ပြမည် (Locked Card)</span>
                          </div>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Auto-Notify Class in Stream Toggle (Default ON for new eBooks & Notes) */}
                  <div className="pt-3 border-t border-slate-300/50 dark:border-slate-700/50">
                    <label className="flex items-start gap-3 p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300/60 dark:border-amber-700/50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formNotifyStream}
                        onChange={(e) => setFormNotifyStream(e.target.checked)}
                        className="w-4 h-4 accent-amber-600 mt-0.5 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Megaphone className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span>
                            သက်ဆိုင်ရာ အတန်း Stream တွင် အသိပေး Post အလိုအလျောက် တင်မည် (Notify Class in Stream)
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                          ဖွင့်ထားပါက သက်ဆိုင်ရာ အတန်း(များ)၏ Stream (Supabase posts) တွင် “စာကြည့်တိုက်တွင် တိုက်ရိုက်ဖတ်ရှုရန်” ခလုတ်ပါသော အသိပေး Post အလိုအလျောက် တင်ပေးပါမည်။
                        </p>
                      </div>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-300/50 dark:border-slate-700/50">
                    <label className="inline-flex items-center gap-2 cursor-pointer font-bold">
                      <input
                        type="checkbox"
                        checked={formIsPinned}
                        onChange={(e) => setFormIsPinned(e.target.checked)}
                        className="w-4 h-4 accent-indigo-600"
                      />
                      <span>စာကြည့်တိုက် ထိပ်ဆုံးတွင် Pin ထိုးထားမည်</span>
                    </label>

                    <label className="inline-flex items-center gap-2 cursor-pointer font-bold">
                      <input
                        type="checkbox"
                        checked={formWatermark}
                        onChange={(e) => setFormWatermark(e.target.checked)}
                        className="w-4 h-4 accent-indigo-600"
                      />
                      <span>Classroom Logo နှင့် ကျောင်းသားအမည် Watermark ထည့်ထားမည်</span>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="neu-inset rounded-2xl p-3.5 border border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/20 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200 font-bold text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      YouTube နှင့် TikTok ဗီဒီယိုများကို မည်သည့် သင်တန်းသားမဆို ကန့်သတ်ချက်မရှိ ကြည့်ရှုနိုင်ပါသည် (eBook နှင့် စာရှည်မှတ်စုများကိုသာ ကန့်သတ်ပါသည်)
                    </span>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-xs">
                    <input
                      type="checkbox"
                      checked={formIsPinned}
                      onChange={(e) => setFormIsPinned(e.target.checked)}
                      className="w-4 h-4 accent-indigo-600"
                    />
                    <span>ထိပ်ဆုံးတွင် Pin ထိုးထားမည်</span>
                  </label>
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isSavingItem}
                  onClick={() => setShowEditorModal(false)}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl neu-btn font-bold cursor-pointer disabled:opacity-60"
                >
                  မလုပ်တော့ပါ
                </button>
                <button
                  type="submit"
                  disabled={isSavingItem || isUploadingEbookFile}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl neu-btn-primary font-extrabold cursor-pointer disabled:opacity-60"
                >
                  {isSavingItem ? 'သိမ်းဆည်း၍ Stream တင်နေပါသည်...' : 'သိမ်းဆည်းမည်'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CHANNEL & GLOBAL CLASS ACCESS RULES SETTINGS MODAL */}
      {showChannelSettingsModal && isStaff && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4">
          <div className="neu-raised rounded-3xl w-full max-w-xl max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                အတန်းလိုက် မြင်တွေ့ခွင့်၊ Roll Call / Exam / Form နှင့် Channel စည်းမျဉ်းများ
              </h3>
              <button
                type="button"
                onClick={() => setShowChannelSettingsModal(false)}
                className="p-2 rounded-xl neu-btn cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveChannelSettings} className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                  သင်တန်း YouTube Channel Link (@swanarhacademy)
                </label>
                <input
                  type="url"
                  value={cfgYoutubeUrl}
                  onChange={(e) => setCfgYoutubeUrl(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl neu-inset text-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                  သင်တန်း TikTok Channel Link (@dr..si.thu.aung.s)
                </label>
                <input
                  type="url"
                  value={cfgTiktokUrl}
                  onChange={(e) => setCfgTiktokUrl(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl neu-inset text-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="neu-inset rounded-2xl p-4 space-y-3.5 border border-indigo-500/30">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-slate-900 dark:text-slate-100">
                    eBook နှင့် စာရှည်မှတ်စုများအားလုံးအတွက် ကန့်သတ်ချက်
                  </span>
                  <input
                    type="checkbox"
                    checked={cfgDefaultRules.enabled}
                    onChange={(e) =>
                      setCfgDefaultRules((r) => ({ ...r, enabled: e.target.checked }))
                    }
                    className="w-4 h-4 accent-indigo-600"
                  />
                </div>

                {/* Allowed Classes */}
                <div className="space-y-1.5">
                  <label className="font-extrabold text-emerald-700 dark:text-emerald-300 block">
                    မြင်တွေ့ခွင့်ပြုမည့် အတန်းများ (မရွေးပါက အတန်းအားလုံး):
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {allManagedCourses.map((c) => {
                      const isSel = (cfgDefaultRules.allowedCourseIds || []).includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggleAllowedCourse(c.id, true)}
                          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer border ${
                            isSel
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white/60 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {isSel ? '✓ ' : ''}
                          {c.code}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Blocked Classes */}
                <div className="space-y-1.5">
                  <label className="font-extrabold text-rose-700 dark:text-rose-300 block">
                    မမြင်စေချင်သော အတန်းများ (ဖျောက်ထားမည့် အတန်းများ):
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {allManagedCourses.map((c) => {
                      const isBlk = (cfgDefaultRules.blockedCourseIds || []).includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggleBlockedCourse(c.id, true)}
                          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer border ${
                            isBlk
                              ? 'bg-rose-600 text-white border-rose-600'
                              : 'bg-white/60 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {isBlk ? '✕ မမြင်ရ: ' : ''}
                          {c.code}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="font-bold">အနည်းဆုံး Roll Call % (79% အောက် ဖျောက်ရန် = 80%):</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={cfgDefaultRules.minAttendancePercentage ?? 80}
                    onChange={(e) =>
                      setCfgDefaultRules((r) => ({
                        ...r,
                        minAttendancePercentage: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-20 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 font-extrabold text-center"
                  />
                </div>

                <label className="flex items-center gap-2 cursor-pointer font-bold">
                  <input
                    type="checkbox"
                    checked={Boolean(cfgDefaultRules.requireAllExamsSubmitted)}
                    onChange={(e) =>
                      setCfgDefaultRules((r) => ({
                        ...r,
                        requireAllExamsSubmitted: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-indigo-600"
                  />
                  <span>Exam စာမေးပွဲ မဖြေဆိုရသေးသူများအား မမြင်ရအောင် ကန့်သတ်မည်</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer font-bold">
                  <input
                    type="checkbox"
                    checked={Boolean(cfgDefaultRules.requireAllDataFormsSubmitted)}
                    onChange={(e) =>
                      setCfgDefaultRules((r) => ({
                        ...r,
                        requireAllDataFormsSubmitted: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-indigo-600"
                  />
                  <span>ကျောင်းသား အချက်အလက် Form မဖြည့်ရသေးသူများအား မမြင်ရအောင် ကန့်သတ်မည်</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer font-bold text-indigo-700 dark:text-indigo-300">
                  <input
                    type="checkbox"
                    checked={Boolean(cfgDefaultRules.hideWhenRestricted)}
                    onChange={(e) =>
                      setCfgDefaultRules((r) => ({
                        ...r,
                        hideWhenRestricted: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-indigo-600"
                  />
                  <span>မကိုက်ညီသူများအား လုံးဝမမြင်ရအောင် ဖျောက်ထားမည်</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowChannelSettingsModal(false)}
                  className="px-4 py-2 rounded-xl neu-btn font-bold cursor-pointer"
                >
                  ပိတ်မည်
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl neu-btn-primary font-extrabold cursor-pointer"
                >
                  သိမ်းဆည်းပြီး အားလုံးသို့ သက်ရောက်စေမည်
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* INSTRUCTOR STUDENT ELIGIBILITY INSPECTOR MODAL */}
      {showAccessInspectorModal && isStaff && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="neu-raised rounded-3xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  eBook & စာရှည်မှတ်စု မြင်တွေ့ခွင့်ရှိသူ / ကန့်သတ်ခံရသူ စာရင်းစစ်ဆေးရန်
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  အတန်း၊ Roll Call ≥ {channelConfig.defaultEbookNoteAccessRules.minAttendancePercentage || 80}% နှင့် Exam / Data Form ပြည့်မီမှု အခြေအနေ
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAccessInspectorModal(false)}
                className="p-2 rounded-xl neu-btn cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="neu-inset p-3 rounded-2xl">
                <span className="text-slate-500 block">စုစုပေါင်း ကျောင်းသား</span>
                <span className="text-base font-extrabold text-slate-900 dark:text-white">
                  {studentEligibilityRoster.length} ဦး
                </span>
              </div>
              <div className="neu-inset p-3 rounded-2xl">
                <span className="text-emerald-600 dark:text-emerald-400 font-bold block">
                  မြင်တွေ့ဖတ်ရှုခွင့် ရရှိသူ
                </span>
                <span className="text-base font-extrabold text-emerald-700 dark:text-emerald-300">
                  {studentEligibilityRoster.filter((s) => s.evalResult.allowed).length} ဦး
                </span>
              </div>
              <div className="neu-inset p-3 rounded-2xl">
                <span className="text-rose-600 dark:text-rose-400 font-bold block">
                  ကန့်သတ်/ဖျောက်ထားခံရသူ
                </span>
                <span className="text-base font-extrabold text-rose-700 dark:text-rose-300">
                  {studentEligibilityRoster.filter((s) => !s.evalResult.allowed).length} ဦး
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {studentEligibilityRoster.map(({ student, evalResult }, idx) => (
                <div
                  key={student.id}
                  className="neu-inset rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <span className="text-slate-400 font-mono">#{idx + 1}</span>
                      <span>{student.name}</span>
                      <span className="text-[11px] font-mono text-slate-500">
                        @{student.username}
                      </span>
                    </div>
                    {!evalResult.allowed && evalResult.missingReasons.length > 0 && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400 font-bold">
                        အကြောင်းရင်း: {evalResult.missingReasons.join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 text-[11px] font-bold">
                    <span
                      className={
                        evalResult.attendanceMet
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-rose-700 dark:text-rose-300'
                      }
                    >
                      Roll Call: {evalResult.attendancePct}%
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        evalResult.examsMet
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }
                    >
                      Exam: {evalResult.submittedExams}/{evalResult.totalExams}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        evalResult.dataFormsMet
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }
                    >
                      Form: {evalResult.submittedDataForms}/{evalResult.totalDataForms}
                    </span>
                    <span aria-hidden="true">·</span>
                    {evalResult.allowed ? (
                      <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>မြင်ရသည်</span>
                      </span>
                    ) : (
                      <span className="text-rose-600 dark:text-rose-400 flex items-center gap-1">
                        <XCircle className="w-3.5 h-3.5" />
                        <span>ဖျောက်ထားသည်</span>
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
