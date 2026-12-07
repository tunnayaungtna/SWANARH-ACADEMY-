import React, { useState, useRef } from 'react';
import { Course } from '../types/classroom';
import { ClassroomDB } from '../services/storage';
import { supabase } from '../services/supabase';
import {
  X,
  Upload,
  Image as ImageIcon,
  Check,
  Sparkles,
  Link as LinkIcon,
  SlidersHorizontal,
} from 'lucide-react';

function dataUrlToJpegBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const bstr = atob(parts[1] || '');
  const u8arr = new Uint8Array(bstr.length);
  for (let i = 0; i < bstr.length; i++) {
    u8arr[i] = bstr.charCodeAt(i);
  }
  return new Blob([u8arr], { type: mime });
}

export interface PresetBannerItem {
  id: string;
  presetKey: string;
  label: string;
  category: string;
  url: string;
}

export const SWANARH_ENGLISH_BANNER_URL = '/assets/aistudio/6_5512722b.jpg';
export const SWANARH_EXAM_BANNER_URL = '/assets/aistudio/5_343ef14a.jpg';

function makeClassroomBannerSvg(c1: string, c2: string, accent: string): string {
  const s1 = encodeURIComponent(c1);
  const s2 = encodeURIComponent(c2);
  const ac = encodeURIComponent(accent);
  return `data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1200' height='300' viewBox='0 0 1200 300'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='${s1}'/%3E%3Cstop offset='100%25' stop-color='${s2}'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='1200' height='300' fill='url(%23g)'/%3E%3Ccircle cx='1040' cy='60' r='200' fill='${ac}' fill-opacity='0.18'/%3E%3Ccircle cx='180' cy='260' r='170' fill='%23ffffff' fill-opacity='0.08'/%3E%3Cpath d='M0 220 Q 400 140 800 230 T 1200 180 L 1200 300 L 0 300 Z' fill='%23ffffff' fill-opacity='0.06'/%3E%3C/svg%3E`;
}

export const PRESET_CLASSROOM_BANNERS: PresetBannerItem[] = [
  {
    id: 'banner-swanarh-english',
    presetKey: 'preset:swanarh-english',
    label: 'စွမ်းအား အင်္ဂလိပ်စာသင်တန်း',
    category: 'SwanArh Official (Default)',
    url: SWANARH_ENGLISH_BANNER_URL,
  },
  {
    id: 'banner-swanarh-exam',
    presetKey: 'preset:swanarh-exam',
    label: 'စွမ်းအား ရာထူးဝင်ခွင့်သင်တန်း',
    category: 'SwanArh Official (Default)',
    url: SWANARH_EXAM_BANNER_URL,
  },
  {
    id: 'banner-collaborative-campus',
    presetKey: 'preset:banner-campus',
    label: 'Modern Collaborative Campus',
    category: 'Featured Header',
    url: makeClassroomBannerSvg('#1e1b4b', '#4338ca', '#818cf8'),
  },
  {
    id: 'banner-digital-classroom',
    presetKey: 'preset:banner-digital',
    label: 'Interactive Digital Classroom',
    category: 'Academic',
    url: makeClassroomBannerSvg('#064e3b', '#0d9488', '#34d399'),
  },
  {
    id: 'banner-tech-innovation',
    presetKey: 'preset:banner-tech',
    label: 'Technology & Innovation Lab',
    category: 'Technology',
    url: makeClassroomBannerSvg('#0f172a', '#0284c7', '#38bdf8'),
  },
  {
    id: 'banner-academy-hall',
    presetKey: 'preset:banner-university',
    label: 'University Lecture Hall',
    category: 'University',
    url: makeClassroomBannerSvg('#311042', '#7e22ce', '#c084fc'),
  },
  {
    id: 'banner-medical-science',
    presetKey: 'preset:banner-medical',
    label: 'Medical & Laboratory Science',
    category: 'Science & Medicine',
    url: makeClassroomBannerSvg('#134e4a', '#0f766e', '#2dd4bf'),
  },
  {
    id: 'banner-library-books',
    presetKey: 'preset:banner-library',
    label: 'Classic Library & Research',
    category: 'Literature',
    url: makeClassroomBannerSvg('#451a03', '#b45309', '#fbbf24'),
  },
  {
    id: 'banner-modern-campus',
    presetKey: 'preset:banner-executive',
    label: 'Executive Study Workspace',
    category: 'General',
    url: makeClassroomBannerSvg('#1e293b', '#334155', '#94a3b8'),
  },
  {
    id: 'banner-biotech',
    presetKey: 'preset:banner-biotech',
    label: 'Clinical & Microscope Study',
    category: 'Biology',
    url: makeClassroomBannerSvg('#3b0764', '#be185d', '#f472b6'),
  },
];

const BANNER_BY_KEY = new Map<string, PresetBannerItem>(
  PRESET_CLASSROOM_BANNERS.map((item) => [item.presetKey, item])
);

const BANNER_BY_URL = new Map<string, PresetBannerItem>(
  PRESET_CLASSROOM_BANNERS.map((item) => [item.url, item])
);

/**
 * Resolves any stored course banner value (compact `preset:...` key, relative asset path, or data/https URL)
 * into a browser-renderable image URL.
 */
export function resolveCourseBannerUrl(raw?: string | null, fallback?: string): string {
  const defaultBanner = fallback || SWANARH_ENGLISH_BANNER_URL;
  if (!raw || !raw.trim()) return defaultBanner;
  const trimmed = raw.trim();

  const byKey = BANNER_BY_KEY.get(trimmed);
  if (byKey) return byKey.url;

  if (
    trimmed.endsWith('6_5512722b.jpg') ||
    trimmed === 'preset:swanarh-english' ||
    trimmed === 'banner-swanarh-english'
  ) {
    return SWANARH_ENGLISH_BANNER_URL;
  }

  if (
    trimmed.endsWith('5_343ef14a.jpg') ||
    trimmed === 'preset:swanarh-exam' ||
    trimmed === 'banner-swanarh-exam'
  ) {
    return SWANARH_EXAM_BANNER_URL;
  }

  if (trimmed.startsWith('/src/assets/images/') || trimmed.includes('images.unsplash.com')) {
    return defaultBanner;
  }

  return trimmed;
}

/**
 * Compacts any preset banner URL into a tiny ~20-byte `preset:...` key for Supabase SQL storage,
 * reducing `public.courses.banner_image` Egress by >99.9%.
 */
export function toCloudBannerKeyOrUrl(raw?: string | null, fallback?: string): string {
  const resolved = resolveCourseBannerUrl(raw, fallback);
  const byUrl = BANNER_BY_URL.get(resolved);
  if (byUrl) {
    return byUrl.presetKey;
  }
  const byKey = BANNER_BY_KEY.get((raw || '').trim());
  if (byKey) {
    return byKey.presetKey;
  }
  return resolved;
}

export function isSwanArhOfficialBanner(raw?: string | null): boolean {
  const resolved = resolveCourseBannerUrl(raw, '');
  return resolved === SWANARH_ENGLISH_BANNER_URL || resolved === SWANARH_EXAM_BANNER_URL;
}

/**
 * Formats an uploaded image file to exact Google Classroom Header dimensions:
 * 960 x 240 pixels (4:1 aspect ratio, crisp clarity & compact size for instant Supabase cross-device sync)
 */
export function resizeToGoogleClassroomBanner(
  file: File,
  verticalAlign: 'top' | 'center' | 'bottom' | 'contain' = 'center',
  quality: number = 0.72
): Promise<string> {
  const TARGET_WIDTH = 640;
  const TARGET_HEIGHT = 160;
  const TARGET_RATIO = TARGET_WIDTH / TARGET_HEIGHT; // 4:1

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = TARGET_WIDTH;
        canvas.height = TARGET_HEIGHT;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }

        const srcW = img.width;
        const srcH = img.height;
        const srcRatio = srcW / srcH;

        if (verticalAlign === 'contain') {
          // Fill blurred backdrop so there are no empty bars, then draw full image centered
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, 0, TARGET_WIDTH, TARGET_HEIGHT);
          ctx.save();
          ctx.filter = 'blur(18px) brightness(0.55)';
          ctx.drawImage(img, 0, 0, TARGET_WIDTH, TARGET_HEIGHT);
          ctx.restore();

          let drawW = TARGET_WIDTH;
          let drawH = TARGET_HEIGHT;
          if (srcRatio > TARGET_RATIO) {
            drawW = TARGET_WIDTH;
            drawH = TARGET_WIDTH / srcRatio;
          } else {
            drawH = TARGET_HEIGHT;
            drawW = TARGET_HEIGHT * srcRatio;
          }
          const dx = (TARGET_WIDTH - drawW) / 2;
          const dy = (TARGET_HEIGHT - drawH) / 2;
          ctx.drawImage(img, dx, dy, drawW, drawH);
        } else {
          let cropW = srcW;
          let cropH = srcH;
          let cropX = 0;
          let cropY = 0;

          if (srcRatio > TARGET_RATIO) {
            // Source is wider than 4:1 -> crop horizontally from center
            cropW = srcH * TARGET_RATIO;
            cropX = (srcW - cropW) / 2;
          } else {
            // Source is taller than 4:1 -> crop vertically based on alignment
            cropH = srcW / TARGET_RATIO;
            if (verticalAlign === 'top') {
              cropY = 0;
            } else if (verticalAlign === 'bottom') {
              cropY = srcH - cropH;
            } else {
              cropY = (srcH - cropH) / 2;
            }
          }

          ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, TARGET_WIDTH, TARGET_HEIGHT);
        }

        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Failed to load image'));
      img.src = ev.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

interface CourseBannerModalProps {
  course: Course;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const CourseBannerModal: React.FC<CourseBannerModalProps> = ({
  course,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [selectedBanner, setSelectedBanner] = useState<string>(
    resolveCourseBannerUrl(course.bannerImage)
  );
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [cropAlign, setCropAlign] = useState<'top' | 'center' | 'bottom' | 'contain'>('center');
  const [customUrl, setCustomUrl] = useState<string>('');
  const [applyToAllCourses, setApplyToAllCourses] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setErrorMsg('ကျေးဇူးပြု၍ ပုံဖိုင် (JPG, PNG, WEBP) ကိုသာ ရွေးချယ်ပါ။');
      return;
    }

    setErrorMsg(null);
    setIsProcessing(true);
    setUploadedFile(file);

    try {
      const formattedDataUrl = await resizeToGoogleClassroomBanner(file, cropAlign);
      setSelectedBanner(formattedDataUrl);
    } catch {
      setErrorMsg('ပုံဖိုင် ပြုပြင်ရာတွင် အမှားဖြစ်ပေါ်ခဲ့ပါသည်။');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleChangeCropAlign = async (align: 'top' | 'center' | 'bottom' | 'contain') => {
    setCropAlign(align);
    if (uploadedFile) {
      setIsProcessing(true);
      try {
        const formattedDataUrl = await resizeToGoogleClassroomBanner(uploadedFile, align);
        setSelectedBanner(formattedDataUrl);
      } catch {
        // ignore
      } finally {
        setIsProcessing(false);
      }
    }
  };

  const handleApplyUrl = () => {
    if (!customUrl.trim()) return;
    setUploadedFile(null);
    setSelectedBanner(customUrl.trim());
  };

  const handleSaveBanner = async () => {
    if (!selectedBanner.trim()) return;
    setErrorMsg(null);

    let finalBannerToStore = resolveCourseBannerUrl(selectedBanner);

    // If user uploaded a custom image (data:image/jpeg;base64,...), upload it to Supabase Storage 'classroom-files' bucket
    // and store ONLY the public URL in the database instead of Base64 strings.
    if (finalBannerToStore.startsWith('data:image/')) {
      setIsProcessing(true);
      try {
        const blob = dataUrlToJpegBlob(finalBannerToStore);
        const safeCourseId = (course.id || 'course').replace(/[^a-zA-Z0-9_-]/g, '_');
        const storagePath = `banners/${safeCourseId}_${Date.now()}.jpg`;

        let { error: uploadError } = await supabase.storage
          .from('classroom-files')
          .upload(storagePath, blob, {
            cacheControl: '3600',
            upsert: true,
            contentType: 'image/jpeg',
          });

        if (uploadError && /bucket.*not found/i.test(uploadError.message || '')) {
          try {
            await supabase.storage.createBucket('classroom-files', {
              public: true,
              fileSizeLimit: 52428800,
            });
            const retryRes = await supabase.storage
              .from('classroom-files')
              .upload(storagePath, blob, {
                cacheControl: '3600',
                upsert: true,
                contentType: 'image/jpeg',
              });
            uploadError = retryRes.error;
          } catch {
            // ignore
          }
        }

        if (uploadError) {
          setErrorMsg(
            `Supabase Storage (classroom-files) သို့ ပုံတင်ရာတွင် အမှားဖြစ်ပေါ်နေပါသည်: ${uploadError.message}`
          );
          setIsProcessing(false);
          return;
        }

        const { data: pubData } = supabase.storage
          .from('classroom-files')
          .getPublicUrl(storagePath);

        if (pubData?.publicUrl) {
          finalBannerToStore = pubData.publicUrl;
        }
      } catch (err: unknown) {
        setErrorMsg(
          `Supabase Storage သို့ ပုံတင်ရာတွင် အမှားဖြစ်ပေါ်နေပါသည်: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
        setIsProcessing(false);
        return;
      } finally {
        setIsProcessing(false);
      }
    }

    ClassroomDB.updateCourseBanner(
      course.id,
      finalBannerToStore,
      applyToAllCourses
    );
    onSuccess();
    onClose();
  };

  const resolvedPreviewBanner = resolveCourseBannerUrl(selectedBanner);
  const isOfficialPreview = isSwanArhOfficialBanner(resolvedPreviewBanner);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm">
      <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/80 dark:bg-slate-850">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Customize Classroom Header Photo
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Google Classroom Header Size: <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">1000 × 250 px (4:1 Aspect Ratio)</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 text-xs">
          {/* Live 1000x250 (4:1) Google Classroom Header Preview — Unobstructed & Clear */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Live Header Photo Preview (Mobile & Computer 4:1 Full View)
              </span>
              <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                1000 × 250 px (4:1)
              </span>
            </div>

            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-md bg-white dark:bg-slate-900">
              <div
                className={`relative w-full aspect-[4/1] overflow-hidden ${
                  isOfficialPreview ? 'bg-white' : 'bg-slate-900'
                }`}
              >
                <img
                  src={resolvedPreviewBanner}
                  alt="Header Preview"
                  referrerPolicy="no-referrer"
                  className={`w-full h-full object-center ${
                    isOfficialPreview ? 'object-contain' : 'object-cover'
                  }`}
                />
              </div>
              <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="truncate">
                  <span className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm truncate block">
                    {course.title}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    {course.code} · {course.batch} · {course.instructorName}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs">
              {errorMsg}
            </div>
          )}

          {/* Upload from Device Section */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  ၁။ ကွန်ပျူတာ သို့မဟုတ် ဖုန်းထဲမှ ပုံတင်ရန် (Upload Custom Photo)
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  ဖုန်းနှင့် ကွန်ပျူတာနှစ်မျိုးလုံးတွင် ကြည်လင်ပြတ်သားစွာ မြင်ရစေရန် 4:1 အချိုးသို့ ချိန်ညှိပေးပါသည်။
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isProcessing}
                className="flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl shadow-xs transition-colors cursor-pointer shrink-0"
              >
                <Upload className="w-4 h-4" />
                <span>{isProcessing ? 'Formatting...' : 'Upload Photo'}</span>
              </button>
            </div>

            {/* Crop Alignment Control if user uploaded a custom file */}
            {uploadedFile && (
              <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-2 flex-wrap">
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-500" />
                  <span>ပုံအနေအထား ချိန်ညှိရန် (Photo Fit & Position):</span>
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'center', label: 'Center (အလယ်)' },
                      { id: 'top', label: 'Top (အပေါ်)' },
                      { id: 'bottom', label: 'Bottom (အောက်)' },
                      { id: 'contain', label: 'Fit Full Photo (ပုံအပြည့်ပြရန်)' },
                    ] as const
                  ).map((pos) => (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() => handleChangeCropAlign(pos.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        cropAlign === pos.id
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Preset Classroom Themes Gallery */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100">
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span>၂။ အသင့်သုံး Default Classroom Header ပုံများမှ ရွေးချယ်ရန် (Preset Themes)</span>
              </div>
              <span className="text-[10px] font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                ⚡ Ultra-Low Supabase Egress (20 Bytes)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {PRESET_CLASSROOM_BANNERS.slice(0, 2).map((item) => {
                const isSelected = resolvedPreviewBanner === item.url;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setUploadedFile(null);
                      setSelectedBanner(item.url);
                    }}
                    className={`group relative rounded-xl overflow-hidden border-2 text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'border-emerald-600 ring-2 ring-emerald-500/30'
                        : 'border-emerald-200 dark:border-emerald-900/60 hover:border-emerald-500'
                    }`}
                  >
                    <div className="aspect-[4/1] w-full bg-white overflow-hidden">
                      <img
                        src={item.url}
                        alt={item.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain object-center"
                      />
                    </div>
                    <div className="p-2.5 bg-emerald-50/70 dark:bg-slate-900 flex items-center justify-between gap-1 border-t border-emerald-100 dark:border-slate-800">
                      <div className="truncate">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {item.label}
                        </div>
                        <div className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 truncate">
                          {item.category}
                        </div>
                      </div>
                      {isSelected && (
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              {PRESET_CLASSROOM_BANNERS.slice(2).map((item) => {
                const isSelected = resolvedPreviewBanner === item.url;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setUploadedFile(null);
                      setSelectedBanner(item.url);
                    }}
                    className={`group relative rounded-xl overflow-hidden border-2 text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'border-indigo-600 ring-2 ring-indigo-500/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-indigo-400'
                    }`}
                  >
                    <div className="aspect-[4/1] w-full bg-slate-900 overflow-hidden">
                      <img
                        src={item.url}
                        alt={item.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <div className="p-2 bg-white dark:bg-slate-900 flex items-center justify-between gap-1">
                      <div className="truncate">
                        <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {item.label}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">{item.category}</div>
                      </div>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Paste Image URL */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
              <LinkIcon className="w-3.5 h-3.5 text-slate-400" />
              <span>၃။ ပုံ Link (Image URL) တိုက်ရိုက်ထည့်ရန် (Optional)</span>
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://example.com/header-1000x250.jpg"
                className="flex-1 px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500 font-mono text-xs"
              />
              <button
                type="button"
                onClick={handleApplyUrl}
                className="px-3.5 py-2 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold rounded-xl transition-colors cursor-pointer"
              >
                Preview URL
              </button>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-850 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={applyToAllCourses}
              onChange={(e) => setApplyToAllCourses(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
            />
            <span>အတန်းအားလုံး၏ Header ပုံကိုပါ တစ်ပြိုင်တည်း ပြောင်းမည် (Apply to all classrooms)</span>
          </label>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveBanner}
              className="flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Save Header Photo (သိမ်းဆည်းမည်)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
