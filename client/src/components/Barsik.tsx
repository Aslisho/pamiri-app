// Barsik — the snow leopard of the Pamirs, Deve's guide.
// Geometric shapes only, so moods are easy to read and to animate.
export type Mood = "idle" | "happy" | "sad" | "cheer" | "think";

export function Barsik({ mood = "idle", size = 96, className = "" }: { mood?: Mood; size?: number; className?: string }) {
  const ink = "#1D2B36";
  const fur = "#F1F4F3";
  const spot = "#3A4A56";
  const pink = "#E9828E";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className={`barsik barsik-${mood} ${className}`}
      role="img"
      aria-label="Барсик, снежный барс"
    >
      {/* tail curling behind */}
      <path d="M96 104 C116 96 118 74 104 70" fill="none" stroke={ink} strokeWidth="10" strokeLinecap="round" />
      <path d="M96 104 C116 96 118 74 104 70" fill="none" stroke={fur} strokeWidth="5" strokeLinecap="round" />
      {/* ears */}
      <circle cx="31" cy="34" r="13" fill={fur} stroke={ink} strokeWidth="3" />
      <circle cx="89" cy="34" r="13" fill={fur} stroke={ink} strokeWidth="3" />
      <circle cx="31" cy="35" r="6" fill={pink} opacity="0.7" />
      <circle cx="89" cy="35" r="6" fill={pink} opacity="0.7" />
      {/* head */}
      <ellipse cx="60" cy="64" rx="42" ry="38" fill={fur} stroke={ink} strokeWidth="3" />
      {/* rosettes: small clusters of dark spots */}
      <g fill={spot}>
        <circle cx="52" cy="36" r="2.6" /><circle cx="58" cy="33" r="2.2" /><circle cx="56" cy="40" r="1.8" />
        <circle cx="68" cy="35" r="2.4" /><circle cx="73" cy="39" r="1.8" />
        <circle cx="26" cy="60" r="2.6" /><circle cx="29" cy="67" r="2" />
        <circle cx="94" cy="60" r="2.6" /><circle cx="91" cy="67" r="2" />
        <circle cx="33" cy="84" r="2" /><circle cx="87" cy="84" r="2" />
      </g>
      {/* muzzle */}
      <ellipse cx="60" cy="82" rx="18" ry="13" fill="#FFFFFF" />
      {(mood === "happy" || mood === "cheer") && (
        <g fill={pink} opacity="0.45">
          <circle cx="36" cy="76" r="6" />
          <circle cx="84" cy="76" r="6" />
        </g>
      )}

      {/* eyes */}
      {mood === "happy" || mood === "cheer" ? (
        <g fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round">
          <path d="M40 64 q6 -8 12 0" />
          <path d="M68 64 q6 -8 12 0" />
        </g>
      ) : (
        <g className="barsik-eyes">
          <ellipse cx="46" cy="63" rx="5.5" ry={mood === "sad" ? 5 : 7} fill={ink} />
          <ellipse cx="74" cy="63" rx="5.5" ry={mood === "sad" ? 5 : 7} fill={ink} />
          <circle cx="48" cy="60" r="1.8" fill="#fff" />
          <circle cx="76" cy="60" r="1.8" fill="#fff" />
        </g>
      )}
      {mood === "sad" && (
        <g stroke={ink} strokeWidth="3" strokeLinecap="round">
          <path d="M39 53 l11 4" />
          <path d="M81 53 l-11 4" />
        </g>
      )}
      {mood === "think" && (
        <path d="M68 52 l12 -3" stroke={ink} strokeWidth="3" strokeLinecap="round" />
      )}

      {/* nose */}
      <path d="M54 75 h12 l-6 6 z" fill={pink} stroke={ink} strokeWidth="2" strokeLinejoin="round" />

      {/* mouth */}
      {mood === "cheer" ? (
        <g>
          <path d="M48 86 q12 16 24 0 z" fill="#8E2B39" stroke={ink} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M54 92 q6 5 12 0" fill={pink} />
        </g>
      ) : mood === "sad" ? (
        <path d="M51 92 q9 -7 18 0" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" />
      ) : mood === "think" ? (
        <path d="M54 89 h12" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" />
      ) : (
        <path d="M60 81 v4 M60 85 q-5 6 -10 1 M60 85 q5 6 10 1" fill="none" stroke={ink} strokeWidth="2.6" strokeLinecap="round" />
      )}
      {/* whiskers */}
      <g stroke={ink} strokeWidth="1.6" strokeLinecap="round" opacity="0.55">
        <path d="M40 82 l-14 -2" />
        <path d="M40 86 l-13 3" />
        <path d="M80 82 l14 -2" />
        <path d="M80 86 l13 3" />
      </g>
    </svg>
  );
}
