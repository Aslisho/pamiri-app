import { ZivLogo } from "./ZivLogo";

/** The Deve app icon from the Reel and @aqle_naw: an orange tile with the mountain M */
export function AppIcon({ size = 36, glow = false, className = "" }: { size?: number; glow?: boolean; className?: string }) {
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 text-[#1a0d03] ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        background: "linear-gradient(145deg, #fdba74 0%, #f97316 45%, #ea580c 100%)",
        boxShadow: glow
          ? "0 0 0 1px rgba(255,255,255,.15) inset, 0 0 34px rgba(249,115,22,.55), 0 0 90px rgba(249,115,22,.25)"
          : "0 0 0 1px rgba(255,255,255,.15) inset, 0 2px 10px rgba(249,115,22,.35)",
      }}
      aria-hidden="true"
    >
      <ZivLogo size={size * 0.62} />
    </span>
  );
}
