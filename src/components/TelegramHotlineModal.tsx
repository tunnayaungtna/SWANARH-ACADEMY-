import React, { useState, useEffect } from 'react';
import { User, Course, TelegramHotlineConfig } from '../types/classroom';
import { ClassroomDB } from '../services/storage';
import { useBackHandler } from '../utils/backNavigation';
import {
  Send,
  X,
  Copy,
  Check,
  ExternalLink,
  AlertTriangle,
  Clock,
  Phone,
  Settings,
  ShieldCheck,
  RefreshCw,
  MessageSquareWarning,
  Sparkles,
} from 'lucide-react';

interface TelegramHotlineModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: User | null;
  activeCourse?: Course | null;
}

const QUICK_ISSUE_TOPICS = [
  '🔑 Login ဝင်မရခြင်း / Password အခက်အခဲ',
  '📋 Attendance နှိပ်မရခြင်း / မပေါ်ခြင်း',
  '📝 Exam / စာမေးပွဲ ဖြေဆိုရာတွင် Error ဖြစ်ခြင်း',
  '🎬 Library Video / စာအုပ် ဖွင့်မရခြင်း',
  '📱 အခြား Classroom Application Error',
];

export const TelegramHotlineModal: React.FC<TelegramHotlineModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  activeCourse,
}) => {
  useBackHandler(isOpen, onClose);

  const isInstructor =
    currentUser?.role === 'admin' || currentUser?.role === 'co_admin';

  const [config, setConfig] = useState<TelegramHotlineConfig>(() =>
    ClassroomDB.getTelegramHotlineConfig()
  );
  const [selectedTopic, setSelectedTopic] = useState<string>(QUICK_ISSUE_TOPICS[0]);
  const [customIssueNote, setCustomIssueNote] = useState<string>('');
  const [guestUsernameOrPhone, setGuestUsernameOrPhone] = useState<string>('');
  const [copiedReport, setCopiedReport] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  // Admin / Co-Admin Editor State
  const [isEditingConfig, setIsEditingConfig] = useState<boolean>(false);
  const [draftTitle, setDraftTitle] = useState<string>(config.channelTitle);
  const [draftTelegramUrl, setDraftTelegramUrl] = useState<string>(config.telegramUrl);
  const [draftTelegramHandle, setDraftTelegramHandle] = useState<string>(
    config.telegramHandle || ''
  );
  const [draftBackupTelegramUrl, setDraftBackupTelegramUrl] = useState<string>(
    config.backupTelegramUrl || ''
  );
  const [draftViberOrPhone, setDraftViberOrPhone] = useState<string>(
    config.viberOrPhone || ''
  );
  const [draftOperatingHours, setDraftOperatingHours] = useState<string>(
    config.operatingHours || ''
  );
  const [draftWelcomeMessage, setDraftWelcomeMessage] = useState<string>(
    config.welcomeMessage
  );
  const [saveToast, setSaveToast] = useState<string | null>(null);

  const syncDraftsFromConfig = (cfg: TelegramHotlineConfig) => {
    setDraftTitle(cfg.channelTitle);
    setDraftTelegramUrl(cfg.telegramUrl);
    setDraftTelegramHandle(cfg.telegramHandle || '');
    setDraftBackupTelegramUrl(cfg.backupTelegramUrl || '');
    setDraftViberOrPhone(cfg.viberOrPhone || '');
    setDraftOperatingHours(cfg.operatingHours || '');
    setDraftWelcomeMessage(cfg.welcomeMessage);
  };

  useEffect(() => {
    if (!isOpen) return;
    const latest = ClassroomDB.getTelegramHotlineConfig();
    setConfig(latest);
    if (!isEditingConfig) {
      syncDraftsFromConfig(latest);
    }

    let mounted = true;
    setIsSyncing(true);
    ClassroomDB.syncTelegramHotlineFromCloud(true)
      .then((changed) => {
        if (mounted && changed) {
          const updated = ClassroomDB.getTelegramHotlineConfig();
          setConfig(updated);
          if (!isEditingConfig) {
            syncDraftsFromConfig(updated);
          }
        }
      })
      .finally(() => {
        if (mounted) setIsSyncing(false);
      });

    const handleHotlineUpdated = () => {
      const updated = ClassroomDB.getTelegramHotlineConfig();
      setConfig(updated);
      if (!isEditingConfig) {
        syncDraftsFromConfig(updated);
      }
    };

    window.addEventListener('telegram-hotline-updated', handleHotlineUpdated);
    return () => {
      mounted = false;
      window.removeEventListener('telegram-hotline-updated', handleHotlineUpdated);
    };
  }, [isOpen, isEditingConfig]);

  if (!isOpen) return null;

  const primaryTelegramHref = ClassroomDB.normalizeTelegramUrl(
    config.telegramUrl || config.telegramHandle || 'https://t.me/swanarhhotline'
  );
  const backupTelegramHref = config.backupTelegramUrl
    ? ClassroomDB.normalizeTelegramUrl(config.backupTelegramUrl)
    : '';

  const buildDiagnosticReportText = (): string => {
    const nowMmt = new Date().toLocaleString('en-US', {
      timeZone: 'Asia/Yangon',
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const deviceLabel = /iPad|Tablet/i.test(ua)
      ? 'Tablet'
      : /Mobile|Android|iPhone/i.test(ua)
      ? 'Mobile Phone'
      : 'Desktop / Laptop';

    const userLine = currentUser
      ? `👤 အမည် (Name): ${currentUser.name} (@${currentUser.username}) [${
          currentUser.role === 'admin'
            ? 'Admin'
            : currentUser.role === 'co_admin'
            ? 'Co-Admin'
            : 'Student'
        }]`
      : `👤 ဆက်သွယ်သူ (User/Phone): ${
          guestUsernameOrPhone.trim() || 'Login မဝင်ရသေးသူ (Guest / Login Screen)'
        }`;

    const courseLine = activeCourse
      ? `🏫 အတန်း (Class): [${activeCourse.code}] ${activeCourse.title}`
      : '🏫 အတန်း (Class): Dashboard / General Classroom';

    const noteLine = customIssueNote.trim()
      ? `📝 အသေးစိတ် ရှင်းလင်းချက်: ${customIssueNote.trim()}`
      : '📝 အသေးစိတ် ရှင်းလင်းချက်: (Screenshot သို့မဟုတ် အသေးစိတ်ကို ဆက်လက်ပေးပို့ပါမည်)';

    return [
      '🚨 [SwanArh Classroom — Error & Support Report]',
      '━━━━━━━━━━━━━━━━━━━━━━',
      userLine,
      courseLine,
      `⚠️ ကြုံတွေ့ရသည့် အခက်အခဲ: ${selectedTopic}`,
      noteLine,
      `📱 အသုံးပြုသည့်စက် (Device): ${deviceLabel}`,
      `⏰ အချိန် (MMT): ${nowMmt}`,
      '━━━━━━━━━━━━━━━━━━━━━━',
    ].join('\n');
  };

  const handleCopyDiagnosticReport = () => {
    const reportText = buildDiagnosticReportText();
    navigator.clipboard.writeText(reportText).catch(() => {});
    setCopiedReport(true);
    setTimeout(() => setCopiedReport(false), 3500);
  };

  const handleCopyTelegramLink = () => {
    navigator.clipboard.writeText(primaryTelegramHref).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isInstructor) return;
    const saved = ClassroomDB.saveTelegramHotlineConfig(
      {
        enabled: true,
        channelTitle: draftTitle,
        telegramUrl: draftTelegramUrl,
        telegramHandle: draftTelegramHandle,
        backupTelegramUrl: draftBackupTelegramUrl,
        viberOrPhone: draftViberOrPhone,
        operatingHours: draftOperatingHours,
        welcomeMessage: draftWelcomeMessage,
      },
      currentUser
    );
    setConfig(saved);
    syncDraftsFromConfig(saved);
    setIsEditingConfig(false);
    setSaveToast(
      '✅ Telegram Hotline Channel အချက်အလက်များကို သိမ်းဆည်းပြီး အကောင့်အားလုံးသို့ တစ်ပြိုင်နက် Sync လုပ်ပြီးပါပြီ!'
    );
    setTimeout(() => setSaveToast(null), 4000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl max-h-[92dvh] overflow-y-auto neu-card rounded-3xl p-5 sm:p-6 border border-sky-500/30 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200/70 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white flex items-center justify-center shadow-md shrink-0">
              <Send className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                  {config.channelTitle}
                </h2>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/80 text-sky-800 dark:text-sky-300 border border-sky-300/70 dark:border-sky-700 text-[11px] font-extrabold">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />
                  <span>Official Support</span>
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Classroom Error နှင့် အကောင့်အခက်အခဲများအတွက် တိုက်ရိုက်ဆက်သွယ်ရန် Hotline Channel
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isInstructor && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const announcementText = [
                      '📢 [အရေးကြီး အသိပေးကြေညာချက် — Classroom Technical Error Hotline]',
                      '',
                      'သင်တန်းသား/သူများ ခင်ဗျာ —',
                      'SwanArh Classroom Application အသုံးပြုရာတွင် နည်းပညာပိုင်းဆိုင်ရာ အခက်အခဲ (Technical Error) တစ်စုံတစ်ရာ ကြုံတွေ့ရပါက အချိန်မီ စစ်ဆေးဖြေရှင်းပေးနိုင်ရန်အတွက် Official Telegram Hotline Channel ကို ဖွင့်လှစ်ထားရှိပေးထားပါသည်။',
                      '',
                      '✈️ Telegram Hotline Link:',
                      primaryTelegramHref,
                      '',
                      '🛠️ မေးမြန်းနိုင်သည့် Technical Error များ —',
                      '• အကောင့် Login ဝင်မရခြင်း / Password အခက်အခဲဖြစ်ခြင်း',
                      '• Attendance (အတန်းတက်ရောက်မှု) နှိပ်မရခြင်း သို့မဟုတ် မပေါ်ခြင်း',
                      '• Exam Room (စာမေးပွဲ) ဖြေဆိုရာတွင် Error ဖြစ်ပေါ်ခြင်း',
                      '• Library အတွင်း သင်ခန်းစာ Video / စာအုပ် ဖွင့်မရခြင်း',
                      '',
                      '📸 ဆက်သွယ်ရာတွင် လိုက်နာပေးရန် —',
                      '၁။ မိမိကြုံတွေ့နေရသော Error ပြနေသည့် မျက်နှာပြင်ကို Screenshot ပုံရိုက်ပါ။',
                      '၂။ Classroom ထဲရှိ "✈️ Telegram Hotline" ခလုတ်ကိုနှိပ်ပြီး "📋 Error အချက်အလက် ကူးယူပြီး Telegram ဖွင့်မည်" မှတစ်ဆင့် မိမိအမည်၊ Username၊ အတန်းအမည် နှင့် Screenshot ပုံကို ပူးတွဲပေးပို့ပါ။',
                      '',
                      '⚠️ အထူးသတိပြုရန် —',
                      'ဤ Telegram Hotline Channel သည် Classroom Application နှင့် ပတ်သက်သည့် Technical Error များကိုသာ သီးသန့်ဖြေရှင်းပေးသည့် နေရာဖြစ်ပါသည်။ (သင်ခန်းစာမေးမြန်းခြင်းနှင့် ခွင့်တိုင်ကြားခြင်းများကို Classroom အတွင်းရှိ "သီးသန့်စာ / Private Notes" Tab တွင်သာ ပေးပို့ရန် ဖြစ်ပါသည်။)',
                    ].join('\n');
                    navigator.clipboard.writeText(announcementText).catch(() => {});
                    setSaveToast('📋 ကျောင်းသားများထံ ကြေညာရန် Official ကြေညာချက်စာသားကို Copy ကူးပြီးပါပြီ!');
                    setTimeout(() => setSaveToast(null), 4000);
                  }}
                  className="px-2.5 sm:px-3 py-2 rounded-xl neu-btn text-xs font-extrabold text-sky-700 dark:text-sky-300 flex items-center gap-1.5 cursor-pointer"
                  title="ကျောင်းသားများထံ ကြေညာရန် စာသား Copy ကူးယူမည်"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">ကြေညာချက်စာသား ကူးယူရန်</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    syncDraftsFromConfig(config);
                    setIsEditingConfig((prev) => !prev);
                  }}
                  className={`px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                    isEditingConfig
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'neu-btn text-indigo-700 dark:text-indigo-300'
                  }`}
                  title="Telegram Hotline Channel လင့်ခ်နှင့် အချက်အလက်များ ပြင်ဆင်ရန် (Admin / Co-Admin)"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {isEditingConfig ? 'ပြင်ဆင်မှု ပိတ်မည်' : 'Hotline ပြင်ဆင်ရန်'}
                  </span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="neu-btn p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              aria-label="Close Telegram Hotline Modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Save Toast */}
        {saveToast && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{saveToast}</span>
          </div>
        )}

        {/* Admin / Co-Admin Live Configuration Form */}
        {isInstructor && isEditingConfig && (
          <form
            onSubmit={handleSaveConfig}
            className="neu-inset rounded-2xl p-4 sm:p-5 space-y-4 border border-indigo-400/40 animate-fade-in"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-indigo-700 dark:text-indigo-300">
                <Settings className="w-4 h-4" />
                <span>
                  ⚙️ Telegram Hotline Channel ပြင်ဆင်ရန် (Admin / Co-Admin အားလုံး တစ်ပြိုင်တည်း ပြောင်းလဲမည်)
                </span>
              </div>
              {isSyncing && (
                <span className="text-[11px] text-slate-500 flex items-center gap-1">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  Syncing...
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Hotline Channel Title (ခေါင်းစဉ်) *
                </label>
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="ဥပမာ - SwanArh Classroom Telegram Hotline Channel"
                  className="w-full px-3.5 py-2.5 rounded-xl neu-input text-slate-900 dark:text-slate-100"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Telegram Channel / Hotline Link (သို့မဟုတ် @username) *
                </label>
                <input
                  type="text"
                  value={draftTelegramUrl}
                  onChange={(e) => setDraftTelegramUrl(e.target.value)}
                  placeholder="https://t.me/swanarhacademy သို့မဟုတ် @username"
                  className="w-full px-3.5 py-2.5 rounded-xl neu-input font-mono text-slate-900 dark:text-slate-100"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Telegram Username Handle (ဖော်ပြရန်)
                </label>
                <input
                  type="text"
                  value={draftTelegramHandle}
                  onChange={(e) => setDraftTelegramHandle(e.target.value)}
                  placeholder="@swanarhacademy"
                  className="w-full px-3.5 py-2.5 rounded-xl neu-input font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  အရန် Telegram Support Link (Optional)
                </label>
                <input
                  type="text"
                  value={draftBackupTelegramUrl}
                  onChange={(e) => setDraftBackupTelegramUrl(e.target.value)}
                  placeholder="https://t.me/..."
                  className="w-full px-3.5 py-2.5 rounded-xl neu-input font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Hotline Phone / Viber နံပါတ် (Optional)
                </label>
                <input
                  type="text"
                  value={draftViberOrPhone}
                  onChange={(e) => setDraftViberOrPhone(e.target.value)}
                  placeholder="+95 9 ..."
                  className="w-full px-3.5 py-2.5 rounded-xl neu-input font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  ဆက်သွယ်နိုင်သည့် အချိန် (Operating Hours)
                </label>
                <input
                  type="text"
                  value={draftOperatingHours}
                  onChange={(e) => setDraftOperatingHours(e.target.value)}
                  placeholder="နေ့စဉ် နံနက် ၉:၀၀ နာရီ မှ ည ၁၀:၀၀ နာရီ အထိ"
                  className="w-full px-3.5 py-2.5 rounded-xl neu-input text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  ကျောင်းသားများအတွက် လမ်းညွှန်ချက်စာသား (Support Notice) *
                </label>
                <textarea
                  rows={3}
                  value={draftWelcomeMessage}
                  onChange={(e) => setDraftWelcomeMessage(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl neu-input text-slate-900 dark:text-slate-100 leading-relaxed"
                  required
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsEditingConfig(false)}
                className="px-3.5 py-2 rounded-xl neu-btn text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                မပြင်တော့ပါ (Cancel)
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>သိမ်းဆည်းပြီး အကောင့်အားလုံးသို့ Sync လုပ်မည်</span>
              </button>
            </div>
          </form>
        )}

        {/* Main Telegram Hotline Channel Action Banner */}
        <div className="neu-inset rounded-2xl p-4 sm:p-5 space-y-4 border border-sky-400/35">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-extrabold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                  ✈️ Official Telegram Hotline
                </span>
                {config.telegramHandle && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-200 font-mono text-xs font-bold">
                    {config.telegramHandle}
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                {config.welcomeMessage}
              </p>
            </div>
          </div>

          {config.operatingHours && (
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-white/60 dark:bg-slate-900/60 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-800">
              <Clock className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>
                <strong>Hotline အချိန်:</strong> {config.operatingHours}
              </span>
            </div>
          )}

          {/* Direct Telegram Open & Copy Link Buttons */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <a
              href={primaryTelegramHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-600 hover:to-indigo-700 text-white text-xs sm:text-sm font-extrabold shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4 shrink-0" />
              <span>Telegram Hotline Channel သို့ တိုက်ရိုက်ဆက်သွယ်ရန်</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-85" />
            </a>

            <button
              type="button"
              onClick={handleCopyTelegramLink}
              className="py-3 px-4 rounded-2xl neu-btn text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              title="Telegram Hotline Link ကူးယူရန်"
            >
              {copiedLink ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-700 dark:text-emerald-300">Link ကူးပြီးပါပြီ</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span>Link ကူးယူရန်</span>
                </>
              )}
            </button>
          </div>

          {/* Optional Backup Telegram or Phone/Viber */}
          {(backupTelegramHref || config.viberOrPhone) && (
            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              {backupTelegramHref && (
                <a
                  href={backupTelegramHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>အရန် Telegram Support သို့ ဆက်သွယ်ရန်</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {config.viberOrPhone && (
                <div className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-semibold">
                  <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Ph / Viber Hotline:</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {config.viberOrPhone}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 1-Click Error Diagnostic Report Generator (Makes reporting Classroom Errors to Telegram effortless) */}
        <div className="neu-card rounded-2xl p-4 sm:p-5 space-y-3.5 border border-amber-500/25">
          <div className="flex items-start gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
              <MessageSquareWarning className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                🛠️ Classroom Error အမြန်သတင်းပို့ရန် (1-Click Error Report Builder)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                သင်ကြုံတွေ့နေရသော Error အမျိုးအစားကို ရွေးချယ်ပြီး <strong>"Error အချက်အလက် ကူးယူမည်"</strong> ကို နှိပ်ပါက သင့်အကောင့်နှင့် စက်အချက်အလက်များကို အလိုအလျောက် Copy ကူးပေးမည်ဖြစ်ပြီး Telegram Hotline တွင် တိုက်ရိုက် Paste ချပေးပို့နိုင်ပါသည်။
              </p>
            </div>
          </div>

          {!currentUser && (
            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                သင်၏ အမည်၊ Username သို့မဟုတ် ဖုန်းနံပါတ် (Admin မှ ပြန်လည်စစ်ဆေးပေးနိုင်ရန်)
              </label>
              <input
                type="text"
                value={guestUsernameOrPhone}
                onChange={(e) => setGuestUsernameOrPhone(e.target.value)}
                placeholder="ဥပမာ - Mg Mg (@mgmg) / 09..."
                className="w-full px-3.5 py-2 rounded-xl neu-input text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          {/* Quick Error Topic Selector */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
              ကြုံတွေ့ရသည့် Error အမျိုးအစား ရွေးချယ်ပါ -
            </label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_ISSUE_TOPICS.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => setSelectedTopic(topic)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                    selectedTopic === topic
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-amber-950/50'
                  }`}
                >
                  {topic}
                </button>
              ))}
            </div>
          </div>

          {/* Optional Details Input */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
              အသေးစိတ် ဖော်ပြချက် (ရေးလိုပါက ရေးနိုင်ပါသည်)
            </label>
            <input
              type="text"
              value={customIssueNote}
              onChange={(e) => setCustomIssueNote(e.target.value)}
              placeholder="ဥပမာ - Attendance နှိပ်သော်လည်း ပိတ်ထားသည်ဟု ပြနေပါသည်..."
              className="w-full px-3.5 py-2 rounded-xl neu-input text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          {/* Action Buttons: Copy Error Report & Open Telegram */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleCopyDiagnosticReport}
              className="flex-1 py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              {copiedReport ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>✅ Error အချက်အလက် Copy ကူးပြီးပါပြီ! (Telegram တွင် Paste ချပို့ပါ)</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>📋 Error အချက်အလက် ကူးယူမည် (Copy Error Report)</span>
                </>
              )}
            </button>

            <a
              href={primaryTelegramHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleCopyDiagnosticReport}
              className="py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Copy ကူးပြီး Telegram ဖွင့်မည်</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>SwanArh Academy · Classroom Technical Support</span>
          </span>
          {config.updatedAt && (
            <span className="font-mono text-[10px]">Updated: {config.updatedAt}</span>
          )}
        </div>
      </div>
    </div>
  );
};
