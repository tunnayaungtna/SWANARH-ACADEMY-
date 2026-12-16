import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

// Reference-counted body scroll lock so stacked modals never prematurely unlock scroll
let activeModalLockCount = 0;
let previousBodyOverflow = '';

function lockBodyScroll() {
  if (typeof document === 'undefined') return;
  if (activeModalLockCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  activeModalLockCount += 1;
}

function unlockBodyScroll() {
  if (typeof document === 'undefined') return;
  activeModalLockCount = Math.max(0, activeModalLockCount - 1);
  if (activeModalLockCount === 0) {
    document.body.style.overflow = previousBodyOverflow;
  }
}

export type ResponsiveModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full';
export type ResponsiveModalZTier = 'base' | 'elevated' | 'critical';

const MODAL_SIZE_CLASSES: Record<ResponsiveModalSize, string> = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
  '2xl': 'sm:max-w-6xl',
  full: 'sm:max-w-7xl',
};

const MODAL_Z_CLASSES: Record<ResponsiveModalZTier, string> = {
  base: 'z-[50]',
  elevated: 'z-[70]',
  critical: 'z-[90]',
};

export interface ResponsiveModalProps {
  isOpen: boolean;
  onClose?: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  /** Custom header replacement if full header customization is needed */
  header?: React.ReactNode;
  /** Sticky bottom footer (automatically includes mobile safe-area inset padding) */
  footer?: React.ReactNode;
  children: React.ReactNode;
  size?: ResponsiveModalSize;
  zTier?: ResponsiveModalZTier;
  /** Default true. Set false for critical confirmation or unsaved-draft modals. */
  closeOnBackdropClick?: boolean;
  /** Default matches closeOnBackdropClick. */
  closeOnEscape?: boolean;
  /** Show top-right X button when onClose is provided (default true) */
  showCloseButton?: boolean;
  /** Extra classes for the outer modal surface */
  surfaceClassName?: string;
  /** Extra classes for the scrollable body container */
  bodyClassName?: string;
  /** Extra classes for the sticky header container */
  headerClassName?: string;
  /** Extra classes for the sticky footer container */
  footerClassName?: string;
  /** ARIA label fallback when title is a complex node */
  ariaLabel?: string;
}

/**
 * ResponsiveModal — Permanent App-Wide Modal Primitive
 * - Mobile (<640px): Bottom-sheet style (max-h-[92dvh], rounded-t-2xl) with sticky header,
 *   internally scrollable body (overscroll-contain), and sticky footer with safe-area padding.
 * - Tablet/Desktop (>=640px): Centered dialog with configurable size tiers.
 * - Rendered in a Portal to document.body to prevent overflow/stacking traps.
 */
export const ResponsiveModal: React.FC<ResponsiveModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  header,
  footer,
  children,
  size = 'md',
  zTier = 'base',
  closeOnBackdropClick = true,
  closeOnEscape,
  showCloseButton = true,
  surfaceClassName = '',
  bodyClassName = '',
  headerClassName = '',
  footerClassName = '',
  ariaLabel,
}) => {
  const allowEscape = closeOnEscape ?? closeOnBackdropClick;

  useEffect(() => {
    if (!isOpen) return;
    lockBodyScroll();
    return () => {
      unlockBodyScroll();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !allowEscape || !onClose) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, allowEscape, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const hasStandardHeader = Boolean(title || subtitle || icon || (showCloseButton && onClose));

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel || (typeof title === 'string' ? title : undefined)}
      className={`fixed inset-0 ${MODAL_Z_CLASSES[zTier]} flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/65 backdrop-blur-sm animate-fade-in`}
      onClick={(e) => {
        if (closeOnBackdropClick && onClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full ${MODAL_SIZE_CLASSES[size]} max-h-[92dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 shadow-2xl ${surfaceClassName}`}
      >
        {/* Subtle mobile bottom-sheet pull handle indicator */}
        <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
        </div>

        {/* Sticky Header */}
        {header ? (
          <div className={`shrink-0 ${headerClassName}`}>{header}</div>
        ) : hasStandardHeader ? (
          <div
            className={`shrink-0 px-4 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-start sm:items-center justify-between gap-3 ${headerClassName}`}
          >
            <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
              {icon && <div className="shrink-0 mt-0.5 sm:mt-0">{icon}</div>}
              <div className="min-w-0 flex-1">
                {title && (
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                    {title}
                  </h3>
                )}
                {subtitle && (
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug break-words">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
            {showCloseButton && onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="shrink-0 inline-flex items-center justify-center min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        ) : null}

        {/* Scrollable Body */}
        <div
          className={`flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 ${bodyClassName}`}
        >
          {children}
        </div>

        {/* Sticky Footer with safe-area padding */}
        {footer && (
          <div
            className={`shrink-0 px-4 sm:px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:py-3.5 border-t border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs ${footerClassName}`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export interface PageSectionProps extends React.HTMLAttributes<HTMLElement> {
  children: React.ReactNode;
}

/**
 * PageSection — Standardized vertical section rhythm & min-w-0 anti-overflow container
 */
export const PageSection: React.FC<PageSectionProps> = ({
  children,
  className = '',
  ...rest
}) => (
  <section className={`w-full min-w-0 space-y-4 sm:space-y-5 ${className}`} {...rest}>
    {children}
  </section>
);

export interface ResponsiveGridProps extends React.HTMLAttributes<HTMLDivElement> {
  cols?: 2 | 3 | 4;
  children: React.ReactNode;
}

const GRID_COL_CLASSES: Record<2 | 3 | 4, string> = {
  2: 'grid-cols-1 md:grid-cols-2',
  3: 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
};

/**
 * ResponsiveGrid — Standardized Mobile (1 col) -> Tablet (2 col) -> Desktop (3/4 col) grid
 */
export const ResponsiveGrid: React.FC<ResponsiveGridProps> = ({
  cols = 3,
  children,
  className = '',
  ...rest
}) => (
  <div className={`grid ${GRID_COL_CLASSES[cols]} gap-4 sm:gap-5 min-w-0 ${className}`} {...rest}>
    {children}
  </div>
);

export interface ResponsiveTableContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  bordered?: boolean;
}

/**
 * ResponsiveTableContainer — Wraps wide data tables in a safe horizontal scroller
 * so tables never push the outer page sideways on mobile phones.
 */
export const ResponsiveTableContainer: React.FC<ResponsiveTableContainerProps> = ({
  children,
  bordered = true,
  className = '',
  ...rest
}) => (
  <div
    className={`w-full max-w-full overflow-x-auto overscroll-x-contain ${
      bordered ? 'rounded-xl border border-slate-200/80 dark:border-slate-800' : ''
    } ${className}`}
    {...rest}
  >
    {children}
  </div>
);

export interface ResponsiveActionRowProps extends React.HTMLAttributes<HTMLDivElement> {
  /** 'stack' stacks full-width on narrow phones then row on sm+; 'wrap' wraps naturally */
  mode?: 'stack' | 'wrap';
  align?: 'start' | 'end' | 'between';
  children: React.ReactNode;
}

/**
 * ResponsiveActionRow — Clean mobile-first button row that stacks or wraps with safe touch gaps
 */
export const ResponsiveActionRow: React.FC<ResponsiveActionRowProps> = ({
  mode = 'stack',
  align = 'start',
  children,
  className = '',
  ...rest
}) => {
  const alignClass =
    align === 'end'
      ? 'sm:justify-end'
      : align === 'between'
      ? 'sm:justify-between'
      : 'sm:justify-start';
  const layoutClass =
    mode === 'wrap'
      ? 'flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0'
      : `flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 sm:gap-2.5 min-w-0 ${alignClass}`;

  return (
    <div className={`${layoutClass} ${className}`} {...rest}>
      {children}
    </div>
  );
};

export interface HorizontalScrollTabsProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

/**
 * HorizontalScrollTabs — Single-row horizontally scrollable tab container on mobile
 * that prevents multi-line filter tab wrap clutter while keeping touch momentum smooth.
 */
export const HorizontalScrollTabs: React.FC<HorizontalScrollTabsProps> = ({
  children,
  className = '',
  ...rest
}) => (
  <div
    className={`no-scrollbar flex items-center gap-1.5 overflow-x-auto whitespace-nowrap snap-x min-w-0 max-w-full ${className}`}
    {...rest}
  >
    {children}
  </div>
);
