import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";

/** A small bar while the phone has no internet, so a failed tap makes sense */
export function OfflineBar() {
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  const { t } = useLanguage();
  useEffect(() => {
    const update = () => setOffline(navigator.onLine === false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  if (!offline) return null;
  return (
    <div className="fixed left-1/2 -translate-x-1/2 top-[calc(env(safe-area-inset-top)+60px)] z-[90]" role="status" data-testid="offline-bar">
      <div className="tile flex items-center gap-2 px-3 py-1.5 text-xs font-bold shadow-lg">
        <WifiOff size={14} className="text-primary" />
        <span>{t("net.offlineBar")}</span>
      </div>
    </div>
  );
}
