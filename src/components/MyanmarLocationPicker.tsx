import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, MapPin, Search, X } from 'lucide-react';
import {
  ABROAD_OTHER_DIVISION_MM,
  ALL_DIVISION_OPTIONS,
  OTHER_TOWNSHIP_MM,
  OTHER_TOWNSHIP_OPTION,
  findDivisionByNameOrCode,
} from '../data/myanmarLocations';

interface DropdownOption {
  value: string;
  mm: string;
  en: string;
}

interface SearchableSelectProps {
  label: string;
  required?: boolean;
  placeholder: string;
  searchPlaceholder: string;
  value: string;
  options: DropdownOption[];
  disabled?: boolean;
  disabledHint?: string;
  error?: string;
  onChange: (value: string) => void;
}

const SearchableSelect: React.FC<SearchableSelectProps> = ({
  label,
  required,
  placeholder,
  searchPlaceholder,
  value,
  options,
  disabled = false,
  disabledHint,
  error,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 30);
    } else {
      setQuery('');
    }
  }, [open]);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.mm.toLowerCase().includes(q) ||
        opt.en.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q)
    );
  }, [options, query]);

  return (
    <div ref={containerRef} className="relative min-w-0 w-full">
      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
        {label} {required && <span className="text-rose-500">*</span>}
      </label>

      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-left text-sm flex items-center justify-between gap-2 transition-colors ${
          disabled
            ? 'bg-slate-100 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800 text-slate-400 cursor-not-allowed'
            : error
            ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-300 dark:border-rose-700 text-slate-900 dark:text-white cursor-pointer'
            : open
            ? 'bg-white dark:bg-slate-900 border-indigo-500 ring-2 ring-indigo-500/20 text-slate-900 dark:text-white cursor-pointer'
            : 'bg-slate-50 dark:bg-slate-800/90 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 text-slate-900 dark:text-white cursor-pointer'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
          {selectedOption ? (
            <span className="truncate font-semibold">
              {selectedOption.mm}{' '}
              <span className="text-xs font-normal text-slate-400">({selectedOption.en})</span>
            </span>
          ) : value ? (
            <span className="truncate font-semibold">{value}</span>
          ) : (
            <span className="truncate text-slate-400 font-normal">
              {disabled && disabledHint ? disabledHint : placeholder}
            </span>
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
            open ? 'rotate-180 text-indigo-500' : ''
          }`}
        />
      </button>

      {error && <p className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400">{error}</p>}

      {open && !disabled && (
        <div className="absolute left-0 right-0 w-full max-w-full z-40 mt-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden">
          <div className="p-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full pl-8 pr-8 py-2 sm:py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[min(15rem,45dvh)] overflow-y-auto overscroll-contain divide-y divide-slate-100/70 dark:divide-slate-800/70">
            {filtered.length === 0 ? (
              <div className="py-5 px-3 text-center text-xs text-slate-400">
                ရှာဖွေမှုနှင့် ကိုက်ညီသော ရွေးချယ်စရာ မတွေ့ပါ
              </div>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full px-3.5 py-2.5 text-left text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold'
                        : 'text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{opt.mm}</div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                        {opt.en}
                      </div>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export interface MyanmarLocationValue {
  regionSelection: string; // standardized Burmese division mm OR ABROAD_OTHER_DIVISION_MM
  manualRegion: string; // used when regionSelection === ABROAD_OTHER_DIVISION_MM
  townshipSelection: string; // standardized Burmese township mm OR OTHER_TOWNSHIP_MM
  manualTownship: string; // used when townshipSelection === OTHER_TOWNSHIP_MM or Abroad
}

interface MyanmarLocationPickerProps {
  value: MyanmarLocationValue;
  onChange: (next: MyanmarLocationValue) => void;
  disabled?: boolean;
  required?: boolean;
  showValidationErrors?: boolean;
}

export const MyanmarLocationPicker: React.FC<MyanmarLocationPickerProps> = ({
  value,
  onChange,
  disabled = false,
  required = true,
  showValidationErrors = false,
}) => {
  const isAbroad = value.regionSelection === ABROAD_OTHER_DIVISION_MM;
  const matchedDivision = useMemo(
    () => findDivisionByNameOrCode(value.regionSelection),
    [value.regionSelection]
  );

  const divisionOptions = useMemo<DropdownOption[]>(
    () =>
      ALL_DIVISION_OPTIONS.map((d) => ({
        value: d.mm,
        mm: d.mm,
        en: d.en,
      })),
    []
  );

  const townshipOptions = useMemo<DropdownOption[]>(() => {
    if (!matchedDivision) return [];
    return [
      ...matchedDivision.townships.map((t) => ({
        value: t.mm,
        mm: t.mm,
        en: t.en,
      })),
      {
        value: OTHER_TOWNSHIP_OPTION.mm,
        mm: OTHER_TOWNSHIP_OPTION.mm,
        en: OTHER_TOWNSHIP_OPTION.en,
      },
    ];
  }, [matchedDivision]);

  const isOtherTownship = value.townshipSelection === OTHER_TOWNSHIP_MM;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <SearchableSelect
          label="တိုင်းဒေသကြီး / ပြည်နယ် (Region / State)"
          required={required}
          placeholder="တိုင်း / ပြည်နယ် ရွေးချယ်ပါ..."
          searchPlaceholder="မြန်မာ (သို့) English ဖြင့် ရှာပါ (ဥပမာ - Yangon / ရန်ကုန်)"
          value={value.regionSelection}
          options={divisionOptions}
          disabled={disabled}
          error={
            showValidationErrors && !value.regionSelection.trim()
              ? 'တိုင်းဒေသကြီး / ပြည်နယ် ရွေးချယ်ပေးပါ'
              : undefined
          }
          onChange={(nextRegion) => {
            onChange({
              regionSelection: nextRegion,
              manualRegion: nextRegion === ABROAD_OTHER_DIVISION_MM ? value.manualRegion : '',
              townshipSelection: '',
              manualTownship: '',
            });
          }}
        />

        {!isAbroad ? (
          <SearchableSelect
            label="မြို့နယ် (Township)"
            required={required}
            placeholder="မြို့နယ် ရွေးချယ်ပါ..."
            disabledHint="တိုင်း / ပြည်နယ် အရင်ရွေးပါ"
            searchPlaceholder="မြန်မာ (သို့) English ဖြင့် ရှာပါ (ဥပမာ - Hlaing / လှိုင်)"
            value={value.townshipSelection}
            options={townshipOptions}
            disabled={disabled || !matchedDivision}
            error={
              showValidationErrors && matchedDivision && !value.townshipSelection.trim()
                ? 'မြို့နယ် ရွေးချယ်ပေးပါ'
                : undefined
            }
            onChange={(nextTownship) => {
              onChange({
                ...value,
                townshipSelection: nextTownship,
                manualTownship: nextTownship === OTHER_TOWNSHIP_MM ? value.manualTownship : '',
              });
            }}
          />
        ) : (
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              နိုင်ငံ / ဒေသ (Country / State) {required && <span className="text-rose-500">*</span>}
            </label>
            <input
              type="text"
              disabled={disabled}
              value={value.manualRegion}
              onChange={(e) => onChange({ ...value, manualRegion: e.target.value })}
              placeholder="ဥပမာ - Thailand (Bangkok), Singapore..."
              className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-65 ${
                showValidationErrors && !value.manualRegion.trim()
                  ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-300 dark:border-rose-700'
                  : 'bg-slate-50 dark:bg-slate-800/90 border-slate-200 dark:border-slate-700'
              }`}
            />
            {showValidationErrors && !value.manualRegion.trim() && (
              <p className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                နိုင်ငံ / ဒေသအမည် ထည့်သွင်းပေးပါ
              </p>
            )}
          </div>
        )}
      </div>

      {/* Manual Township Input when Abroad OR Other Township is chosen */}
      {(isAbroad || isOtherTownship) && (
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            {isAbroad
              ? 'မြို့ / မြို့နယ်အမည် (City / District)'
              : 'မြို့နယ် / မြို့နယ်ခွဲ အမည် (Manual Township)'}{' '}
            {required && <span className="text-rose-500">*</span>}
          </label>
          <input
            type="text"
            disabled={disabled}
            value={value.manualTownship}
            onChange={(e) => onChange({ ...value, manualTownship: e.target.value })}
            placeholder={
              isAbroad
                ? 'ဥပမာ - Chiang Mai / Orchard District'
                : 'သင်နေထိုင်သော မြို့နယ် သို့မဟုတ် မြို့နယ်ခွဲအမည် ရိုက်ထည့်ပါ'
            }
            className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-65 ${
              showValidationErrors && !value.manualTownship.trim()
                ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-300 dark:border-rose-700'
                : 'bg-slate-50 dark:bg-slate-800/90 border-slate-200 dark:border-slate-700'
            }`}
          />
          {showValidationErrors && !value.manualTownship.trim() && (
            <p className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
              မြို့နယ်အမည် ရိုက်ထည့်ပေးပါ
            </p>
          )}
        </div>
      )}
    </div>
  );
};
