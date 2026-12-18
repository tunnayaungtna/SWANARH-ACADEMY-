import React from 'react';
import { SeasonalThemeId } from '../utils/seasonalTheme';

interface SeasonalLogoWrapperProps {
  themeId: SeasonalThemeId;
  enabled: boolean;
  children: React.ReactNode;
  className?: string;
}

/**
 * Pure visual decorator wrapper around the existing SwanArh Academy logo.
 * Adds layered, realistic inline SVG craft accents (pointer-events-none) tuned
 * to the active Myanmar season without modifying the original logo asset or
 * affecting flex alignment / click behavior on 360px+ screens.
 */
export const SeasonalLogoWrapper: React.FC<SeasonalLogoWrapperProps> = ({
  themeId,
  enabled,
  children,
  className = '',
}) => {
  const showDecor = enabled && themeId !== 'default';

  return (
    <span className={`relative inline-flex items-center justify-center shrink-0 ${className}`}>
      {children}

      {showDecor && themeId === 'winter_snow' && (
        <svg
          viewBox="0 0 100 100"
          aria-hidden="true"
          className="seasonal-logo-overlay pointer-events-none absolute -inset-[10%] w-[120%] h-[120%] overflow-visible print:hidden"
        >
          <defs>
            <linearGradient id="swSnowCapGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="68%" stopColor="#f0f9ff" />
              <stop offset="100%" stopColor="#bae6fd" />
            </linearGradient>
            <linearGradient id="swScarfRedGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#e11d48" />
              <stop offset="52%" stopColor="#be123c" />
              <stop offset="100%" stopColor="#881337" />
            </linearGradient>
            <linearGradient id="swScarfTailGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#be123c" />
              <stop offset="100%" stopColor="#9f1239" />
            </linearGradient>
          </defs>

          {/* Soft sculpted fluffy snow cap resting organically on top curve of the logo */}
          <path
            d="M17 30 C16 20, 26 11, 39 10 C45 6, 56 6, 62 10 C75 11, 84 20, 83 30 C79 25, 73 28, 67 24 C61 21, 55 26, 48 23 C41 20, 34 26, 28 24 C23 23, 20 27, 17 30 Z"
            fill="url(#swSnowCapGrad)"
            stroke="#7dd3fc"
            strokeWidth="0.9"
            strokeLinejoin="round"
          />
          {/* Subtle snow cap shadow underside */}
          <path
            d="M20 28 C27 23, 36 25, 48 22 C60 25, 71 23, 80 28"
            fill="none"
            stroke="#93c5fd"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.55"
          />

          {/* Cozy knitted crimson red scarf (မာဖလာအနီ) tail swaying gently on right side */}
          <g className="seasonal-scarf-tail">
            <path
              d="M71 72 C76 74, 83 80, 84 93 L71 95 C70 86, 67 80, 64 76 Z"
              fill="url(#swScarfTailGrad)"
              stroke="#881337"
              strokeWidth="0.9"
            />
            {/* Knit rib stripes on tail */}
            <path
              d="M70 81 L81 80 M71 86 L82 85 M71.5 91 L83 90"
              stroke="#fda4af"
              strokeWidth="0.95"
              strokeLinecap="round"
              opacity="0.6"
            />
            {/* Delicate scarf fringe */}
            <path
              d="M72.5 95 L72 99 M75.8 94.6 L75.6 99 M79.2 94.2 L79.3 98.8 M82.5 93.4 L83 98"
              stroke="#be123c"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </g>

          {/* Main knitted scarf band draped around the lower curve of the circular emblem */}
          <path
            d="M15 69 C26 83, 40 89, 50 89 C60 89, 74 83, 85 69 C85 75, 81 82, 74 87 C65 93, 56 95, 50 95 C44 95, 35 93, 26 87 C19 82, 15 75, 15 69 Z"
            fill="url(#swScarfRedGrad)"
            stroke="#881337"
            strokeWidth="1"
            strokeLinejoin="round"
          />
          {/* Subtle ribbed knit stitch lines along the draped scarf */}
          <path
            d="M25 78 L23 84 M33 83 L31.5 89.5 M41.5 86.5 L41 93 M50 88 L50 94.2 M58.5 86.5 L59 93 M67 83 L68.5 89.5 M75 78 L77 84"
            stroke="#fecdd3"
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity="0.55"
          />
          {/* Shaded scarf knot fold on right side */}
          <ellipse
            cx="71.5"
            cy="78.5"
            rx="6.2"
            ry="4.8"
            transform="rotate(-18 71.5 78.5)"
            fill="#e11d48"
            stroke="#881337"
            strokeWidth="0.9"
          />
          <path
            d="M68 78 C70 76.5, 73 76.5, 75 78"
            fill="none"
            stroke="#fecdd3"
            strokeWidth="0.95"
            strokeLinecap="round"
            opacity="0.65"
          />
        </svg>
      )}

      {showDecor && themeId === 'new_year' && (
        <svg
          viewBox="0 0 100 100"
          aria-hidden="true"
          className="seasonal-logo-overlay pointer-events-none absolute -inset-[10%] w-[120%] h-[120%] overflow-visible print:hidden"
        >
          <defs>
            <linearGradient id="swChampagneHalo" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fef3c7" />
              <stop offset="45%" stopColor="#f59e0b" />
              <stop offset="75%" stopColor="#fde68a" />
              <stop offset="100%" stopColor="#d97706" />
            </linearGradient>
          </defs>
          {/* Refined champagne-gold metallic halo ring */}
          <circle
            cx="50"
            cy="50"
            r="45.5"
            fill="none"
            stroke="url(#swChampagneHalo)"
            strokeWidth="2.1"
            opacity="0.88"
          />
          {/* Three tiny pulsing four-point starlight glints */}
          <g className="seasonal-starlight-glint" style={{ transformOrigin: '84px 16px' }}>
            <path
              d="M84 8 L85.8 14.2 L92 16 L85.8 17.8 L84 24 L82.2 17.8 L76 16 L82.2 14.2 Z"
              fill="#fef08a"
              stroke="#d97706"
              strokeWidth="0.6"
            />
          </g>
          <g className="seasonal-starlight-glint-delay" style={{ transformOrigin: '16px 20px' }}>
            <path
              d="M16 14 L17.3 18.7 L22 20 L17.3 21.3 L16 26 L14.7 21.3 L10 20 L14.7 18.7 Z"
              fill="#fde68a"
              stroke="#d97706"
              strokeWidth="0.5"
            />
          </g>
          <g className="seasonal-starlight-glint" style={{ transformOrigin: '88px 76px' }}>
            <path
              d="M88 71.5 L89 75 L92.5 76 L89 77 L88 80.5 L87 77 L83.5 76 L87 75 Z"
              fill="#fef3c7"
            />
          </g>
        </svg>
      )}

      {showDecor && themeId === 'thingyan' && (
        <svg
          viewBox="0 0 100 100"
          aria-hidden="true"
          className="seasonal-logo-overlay pointer-events-none absolute -inset-[10%] w-[120%] h-[120%] overflow-visible print:hidden"
        >
          {/* Delicate golden Padauk flower cluster tucked at top-right rim */}
          <g transform="translate(65, 6)">
            {/* Subtle leafy twig */}
            <path
              d="M4 18 C10 12, 17 11, 24 14"
              fill="none"
              stroke="#15803d"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <ellipse cx="9" cy="14" rx="4.2" ry="2.2" transform="rotate(-30 9 14)" fill="#22c55e" />
            {/* Main golden Padauk blossom */}
            <g transform="translate(18, 12)">
              <circle cx="0" cy="-5.2" r="4.1" fill="#facc15" />
              <circle cx="5" cy="-1.6" r="4.1" fill="#fbbf24" />
              <circle cx="3.1" cy="4.2" r="4.1" fill="#facc15" />
              <circle cx="-3.1" cy="4.2" r="4.1" fill="#fde047" />
              <circle cx="-5" cy="-1.6" r="4.1" fill="#fbbf24" />
              <circle cx="0" cy="0" r="2.7" fill="#d97706" />
            </g>
            {/* Secondary companion blossom */}
            <g transform="translate(26, 22) scale(0.74)">
              <circle cx="0" cy="-5" r="4" fill="#fde047" />
              <circle cx="4.8" cy="-1.5" r="4" fill="#facc15" />
              <circle cx="3" cy="4" r="4" fill="#fbbf24" />
              <circle cx="-3" cy="4" r="4" fill="#facc15" />
              <circle cx="-4.8" cy="-1.5" r="4" fill="#fde047" />
              <circle cx="0" cy="0" r="2.5" fill="#d97706" />
            </g>
          </g>

          {/* Glossy translucent Thingyan water-droplet highlight near lower-left rim */}
          <g transform="translate(11, 70)">
            <path
              d="M7 0 C11 6, 13.5 9.8, 13.5 13 C13.5 16.6, 10.6 19.5, 7 19.5 C3.4 19.5, 0.5 16.6, 0.5 13 C0.5 9.8, 3 6, 7 0 Z"
              fill="#38bdf8"
              fillOpacity="0.62"
              stroke="#e0f2fe"
              strokeWidth="1"
            />
            <ellipse
              cx="4.8"
              cy="11.2"
              rx="1.6"
              ry="3"
              transform="rotate(-16 4.8 11.2)"
              fill="#ffffff"
              opacity="0.9"
            />
          </g>
        </svg>
      )}

      {showDecor && themeId === 'lantern_festival' && (
        <svg
          viewBox="0 0 100 100"
          aria-hidden="true"
          className="seasonal-logo-overlay pointer-events-none absolute -inset-[10%] w-[120%] h-[120%] overflow-visible print:hidden"
        >
          <defs>
            <radialGradient id="swLanternGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fef3c7" stopOpacity="0.9" />
              <stop offset="45%" stopColor="#f59e0b" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="swMiniLanternBody" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ea580c" />
              <stop offset="50%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#fde68a" />
            </linearGradient>
          </defs>

          {/* Soft radial amber halo behind bottom-right lantern */}
          <circle cx="83" cy="83" r="19" fill="url(#swLanternGlow)" />

          {/* Miniature gently swaying glowing paper lantern */}
          <g className="seasonal-mini-lantern">
            {/* Hanging cord */}
            <line x1="83" y1="67" x2="83" y2="73" stroke="#92400e" strokeWidth="1.2" />
            {/* Top cap */}
            <rect x="78.5" y="72.5" width="9" height="2" rx="1" fill="#92400e" />
            {/* Glowing ribbed paper lantern body */}
            <path
              d="M77 74.5 C73 78, 73 87, 77.5 90.5 L88.5 90.5 C93 87, 93 78, 89 74.5 Z"
              fill="url(#swMiniLanternBody)"
              stroke="#b45309"
              strokeWidth="0.8"
            />
            {/* Warm inner glow core */}
            <ellipse cx="83" cy="83" rx="3.4" ry="4.8" fill="#fffbeb" opacity="0.82" />
            {/* Bottom rim & tassel */}
            <rect x="79" y="90" width="8" height="1.8" rx="0.8" fill="#78350f" />
            <line x1="83" y1="91.8" x2="83" y2="96.5" stroke="#d97706" strokeWidth="1.2" strokeLinecap="round" />
          </g>
        </svg>
      )}
    </span>
  );
};
