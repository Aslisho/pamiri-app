// Barsik — the snow leopard of the Pamirs, Deve's guide.
// Geometric shapes only, so moods are easy to read and to animate.
// He wears a toqi, the embroidered Pamiri cap.
export type Mood = "idle" | "happy" | "sad" | "cheer" | "think";
import { tr } from "@/lib/translations";

export function Barsik({ mood = "idle", size = 96, className = "", hat = true }: { mood?: Mood; size?: number; className?: string; hat?: boolean }) {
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
      aria-label={tr("Барсик, снежный барс", "Barsik the snow leopard")}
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
      {/* toqi: the Pamiri cap — quilted velvet top, padded rim,
          red woven band with white X and diamond motifs, red pompom */}
      {hat && (
        <g transform="rotate(-8 60 28)" strokeLinejoin="round">
          {/* woven band */}
          <path d="M35 22 A25 7.5 0 0 0 85 22 L85 32 A25 7.5 0 0 1 35 32 Z" fill="#D2353F" stroke={ink} strokeWidth="2.2" />
          <path d="M36.2 30.2 A24 7.4 0 0 0 83.8 30.2" fill="none" stroke="#FCFDFC" strokeWidth="1" strokeDasharray="1.3 1.3" />
          <g fill="none" stroke="#FCFDFC" strokeWidth="1.5" strokeLinecap="round">
            <path d="M41 27.6 l3.6 4 l-3.6 4 l-3.6 -4 z" />
            <path d="M60 30.2 l3.6 4 l-3.6 4 l-3.6 -4 z" />
            <path d="M79 27.6 l3.6 4 l-3.6 4 l-3.6 -4 z" />
            <path d="M47.6 30.4 l4.8 5 M52.4 30.4 l-4.8 5" />
            <path d="M67.6 30.4 l4.8 5 M72.4 30.4 l-4.8 5" />
          </g>
          <g fill="#FCFDFC">
            <circle cx="41" cy="31.6" r="1" /><circle cx="60" cy="34.2" r="1" /><circle cx="79" cy="31.6" r="1" />
          </g>
          {/* padded rim */}
          <ellipse cx="60" cy="20" rx="25.5" ry="7.4" fill="#C9B293" stroke={ink} strokeWidth="2.2" />
          {/* quilted velvet top */}
          <ellipse cx="60" cy="17.4" rx="23.5" ry="6.2" fill="#DCCAB3" stroke={ink} strokeWidth="1.8" />
          <g fill="none" stroke="#B39B7D" strokeWidth="1" strokeLinecap="round">
            <path d="M44 13.6 L76 21.2 M44 21.2 L76 13.6" />
            <path d="M47.5 15.4 L53 17.4 L47.5 19.4" />
            <path d="M72.5 15.4 L67 17.4 L72.5 19.4" />
            <path d="M54.5 12.2 L60 14.8 L65.5 12.2" />
            <path d="M54.5 22.6 L60 20 L65.5 22.6" />
          </g>
          {/* pompom */}
          <g fill="#D2353F" stroke={ink} strokeWidth="1.6">
            <circle cx="33.5" cy="30" r="4.8" />
          </g>
          <g fill="#E8606A">
            <circle cx="32" cy="28.4" r="1.3" /><circle cx="35" cy="31" r="1.1" /><circle cx="32.6" cy="32" r="0.9" />
          </g>
        </g>
      )}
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
