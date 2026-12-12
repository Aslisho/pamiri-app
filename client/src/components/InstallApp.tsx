import { useEffect, useState, type ReactNode } from "react";
import { Share, SquarePlus, MoreVertical, MoreHorizontal, Copy, Check, X, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AppIcon } from "@/components/AppIcon";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  detectInstallWay, promptInstall, onInstallChange, openInChromeUrl,
  installCardHidden, hideInstallCard, type InstallWay,
} from "@/lib/install";

// Shugni text is not written yet (it must come from a native speaker), so Shugni shows Russian.
const TEXT = {
  title: { ru: "Deve на телефоне", tj: "Deve дар телефон", en: "Deve on your phone" },
  subtitle: { ru: "Как обычное приложение: значок на экране, открывается одним нажатием", tj: "Мисли барномаи оддӣ: нишона дар экран, бо як пахш кушода мешавад", en: "Like a normal app: an icon on your screen that opens in one tap" },
  install: { ru: "Установить", tj: "Насб кардан", en: "Install" },
  notNow: { ru: "Не сейчас", tj: "Ҳоло не", en: "Not now" },
  profileRow: { ru: "Установить Deve на телефон", tj: "Deve-ро ба телефон насб кунед", en: "Install Deve on your phone" },
  done: { ru: "Готово! Ищите оранжевый значок Deve на экране телефона.", tj: "Тайёр! Нишонаи норинҷии Deve-ро дар экрани телефон ёбед.", en: "Done! Look for the orange Deve icon on your phone screen." },
  stepsTitle: { ru: "Три шага", tj: "Се қадам", en: "Three steps" },
  iosStep1: { ru: "Нажмите «Поделиться» внизу экрана", tj: "Тугмаи «Поделиться»-ро дар поёни экран пахш кунед", en: "Tap Share at the bottom of the screen" },
  iosStep1Hint: { ru: "Нет такой кнопки? Нажмите ⋯ внизу, потом «Поделиться»", tj: "Чунин тугма нест? ⋯-ро дар поён, баъд «Поделиться»-ро пахш кунед", en: "No such button? Tap ⋯ at the bottom, then Share" },
  iosStep2: { ru: "Выберите «На экран „Домой“»", tj: "«На экран „Домой“»-ро интихоб кунед", en: "Choose Add to Home Screen" },
  iosStep2Hint: { ru: "Не видно? Прокрутите список вниз", tj: "Намебинед? Рӯйхатро ба поён кашед", en: "Can't see it? Scroll the list down" },
  iosStep3: { ru: "Нажмите «Добавить» — и всё!", tj: "«Добавить»-ро пахш кунед — тамом!", en: "Tap Add, and that's it!" },
  iosSignIn: { ru: "В приложении войдите ещё раз тем же именем и паролем.", tj: "Дар барнома бо ҳамон ном ва парол боз ворид шавед.", en: "In the app, log in again with the same username and password." },
  inappTitle: { ru: "Сначала откройте Deve в браузере", tj: "Аввал Deve-ро дар браузер кушоед", en: "Open Deve in your browser first" },
  inappWhy: { ru: "Instagram и другие приложения не умеют ставить Deve на телефон.", tj: "Instagram ва дигар барномаҳо Deve-ро ба телефон насб карда наметавонанд.", en: "Instagram and other apps can't put Deve on your phone." },
  inappIos: { ru: "Нажмите ⋯ вверху справа и выберите «Открыть в браузере» (Safari).", tj: "⋯-ро дар боло аз рост пахш кунед ва «Открыть в браузере» (Safari)-ро интихоб кунед.", en: "Tap ⋯ at the top right and choose Open in browser (Safari)." },
  openChrome: { ru: "Открыть в Chrome", tj: "Дар Chrome кушодан", en: "Open in Chrome" },
  orCopy: { ru: "Или скопируйте ссылку и вставьте её в браузер:", tj: "Ё пайвандро нусха карда, ба браузер гузоред:", en: "Or copy the link and paste it into your browser:" },
  copy: { ru: "Скопировать ссылку", tj: "Нусхаи пайванд", en: "Copy link" },
  copied: { ru: "Ссылка скопирована", tj: "Пайванд нусха шуд", en: "Link copied" },
  androidMenu1: { ru: "Нажмите ⋮ в углу браузера", tj: "⋮-ро дар кунҷи браузер пахш кунед", en: "Tap ⋮ in the corner of the browser" },
  androidMenu2: { ru: "Выберите «Установить приложение» или «Добавить на главный экран»", tj: "«Установить приложение» ё «Добавить на главный экран»-ро интихоб кунед", en: "Choose Install app or Add to Home screen" },
} as const;

type Key = keyof typeof TEXT;

function useText() {
  const { lang } = useLanguage();
  return (k: Key) => (lang === "tj" ? TEXT[k].tj : lang === "en" ? TEXT[k].en : TEXT[k].ru);
}

function useInstallWay(): InstallWay {
  const [way, setWay] = useState<InstallWay>(() => detectInstallWay());
  useEffect(() => onInstallChange(() => setWay(detectInstallWay())), []);
  return way;
}

function Step({ n, children, icon }: { n: number; children: ReactNode; icon?: ReactNode }) {
  return (
    <li className="flex items-center gap-3 rounded-xl bg-muted/40 p-3">
      <span className="w-8 h-8 rounded-full brand-gradient text-[#0e0d12] font-bold flex items-center justify-center shrink-0">{n}</span>
      <span className="text-sm leading-snug flex-1">{children}</span>
      {icon && <span className="text-primary shrink-0">{icon}</span>}
    </li>
  );
}

function CopyLink() {
  const tx = useText();
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/`;
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">{tx("orCopy")}</p>
      <div className="rounded-lg bg-muted/40 px-3 py-2 text-sm font-mono select-all break-all">{url}</div>
      <Button
        variant="secondary"
        className="w-full"
        onClick={async () => {
          try { await navigator.clipboard.writeText(url); setCopied(true); } catch { /* old browser: the link is selectable above */ }
        }}
        data-testid="button-install-copy"
      >
        {copied ? <Check size={16} className="mr-2" /> : <Copy size={16} className="mr-2" />}
        {copied ? tx("copied") : tx("copy")}
      </Button>
    </div>
  );
}

/** The step-by-step window for phones where the browser can't install by itself */
function StepsDialog({ way, open, onOpenChange }: { way: InstallWay; open: boolean; onOpenChange: (v: boolean) => void }) {
  const tx = useText();
  let body: ReactNode = null;
  let title: string = tx("stepsTitle");
  let description: string = tx("subtitle");

  if (way === "ios") {
    body = (
      <>
        <ol className="space-y-2">
          <Step n={1} icon={<Share size={22} />}>
            {tx("iosStep1")}
            <span className="block text-xs text-muted-foreground mt-0.5">{tx("iosStep1Hint")}</span>
          </Step>
          <Step n={2} icon={<SquarePlus size={22} />}>
            {tx("iosStep2")}
            <span className="block text-xs text-muted-foreground mt-0.5">{tx("iosStep2Hint")}</span>
          </Step>
          <Step n={3}>{tx("iosStep3")}</Step>
        </ol>
        <p className="text-xs text-muted-foreground">{tx("iosSignIn")}</p>
      </>
    );
  } else if (way === "inapp-ios" || way === "inapp-android") {
    title = tx("inappTitle");
    description = tx("inappWhy");
    body = (
      <>
        {way === "inapp-android" ? (
          <Button asChild className="w-full h-12 text-base" data-testid="button-install-open-chrome">
            <a href={openInChromeUrl()}>{tx("openChrome")}</a>
          </Button>
        ) : (
          <ol className="space-y-2">
            <Step n={1} icon={<MoreHorizontal size={22} />}>{tx("inappIos")}</Step>
          </ol>
        )}
        <CopyLink />
      </>
    );
  } else if (way === "android-menu") {
    body = (
      <ol className="space-y-2">
        <Step n={1} icon={<MoreVertical size={22} />}>{tx("androidMenu1")}</Step>
        <Step n={2} icon={<Download size={22} />}>{tx("androidMenu2")}</Step>
      </ol>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="dialog-install">
        <DialogHeader>
          <div className="flex justify-center pb-2"><AppIcon size={56} glow /></div>
          <DialogTitle className="text-center">{title}</DialogTitle>
          <DialogDescription className="text-center">{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">{body}</div>
      </DialogContent>
    </Dialog>
  );
}

/** One "Install" action: the browser's own window on Android, picture steps everywhere else */
function useInstallAction(way: InstallWay) {
  const [stepsOpen, setStepsOpen] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);
  const run = async () => {
    if (way === "prompt") {
      if (await promptInstall()) setJustInstalled(true);
    } else {
      setStepsOpen(true);
    }
  };
  const dialog = <StepsDialog way={way} open={stepsOpen} onOpenChange={setStepsOpen} />;
  return { run, dialog, justInstalled };
}

/** Slim bar under the week strip on «Учить». Hidden once installed, on computers, and for two weeks after ✕. */
export function InstallBar() {
  const tx = useText();
  const way = useInstallWay();
  const [hidden, setHidden] = useState(() => installCardHidden());
  const { run, dialog, justInstalled } = useInstallAction(way);

  if (justInstalled) {
    return (
      <div className="mt-2 flex items-center gap-2 text-sm" role="status" data-testid="card-install-done">
        <AppIcon size={24} />
        <span>{tx("done")}</span>
      </div>
    );
  }
  if (hidden || way === "installed" || way === "desktop") return null;

  return (
    <div className="mt-2 flex items-center gap-2.5" data-testid="card-install">
      <AppIcon size={30} />
      <span className="flex-1 min-w-0 text-sm font-bold leading-tight">{tx("title")}</span>
      <Button size="sm" className="h-8 px-3 shrink-0" onClick={run} data-testid="button-install">
        <Download size={14} className="mr-1.5" />
        {tx("install")}
      </Button>
      <button
        type="button"
        aria-label={tx("notNow")}
        className="p-1.5 -mr-1.5 rounded-full text-muted-foreground hover:text-foreground shrink-0"
        onClick={() => { hideInstallCard(); setHidden(true); }}
        data-testid="button-install-later"
      >
        <X size={16} />
      </button>
      {dialog}
    </div>
  );
}

/** Profile row: always there on phones until Deve is installed */
export function InstallRow() {
  const tx = useText();
  const way = useInstallWay();
  const { run, dialog, justInstalled } = useInstallAction(way);
  if (way === "installed" || way === "desktop") return null;
  return (
    <>
      <Button variant="secondary" className="w-full justify-start gap-3 h-12" onClick={run} data-testid="button-install-profile">
        <AppIcon size={28} />
        {justInstalled ? tx("done") : tx("profileRow")}
      </Button>
      {dialog}
    </>
  );
}
