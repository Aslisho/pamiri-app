import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { onUpdateReady, applyUpdate } from "@/lib/appUpdate";
import { useLanguage } from "@/contexts/LanguageContext";

/** "A new version is ready" bar, shown only when the app could not reload by itself */
export function UpdateBanner() {
  const [ready, setReady] = useState(false);
  const { t } = useLanguage();
  useEffect(() => onUpdateReady(setReady), []);
  if (!ready) return null;
  return (
    <div className="fixed left-1/2 -translate-x-1/2 top-[calc(env(safe-area-inset-top)+64px)] z-[80] w-[calc(100%-24px)] max-w-md" role="status" data-testid="update-banner">
      <div className="tile flex items-center gap-3 px-4 py-3 border-primary/50 shadow-lg">
        <RefreshCw size={18} className="text-primary shrink-0" />
        <span className="flex-1 text-sm font-bold">{t("update.ready")}</span>
        <button className="btn-3d btn-apricot h-9 px-4 text-sm" onClick={applyUpdate} data-testid="button-update-now">
          {t("update.button")}
        </button>
      </div>
    </div>
  );
}
