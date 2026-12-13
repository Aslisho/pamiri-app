import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cap } from "@/lib/utils";
import { REJECT_REASONS, REASON_LABEL, REASON_TIP, type AnyReason, type RejectReason } from "@shared/reasons";

// "Мои": what happened to every word and correction you sent. Waiting, in
// the dictionary, or not added, and then why: the moderator's reason, or what
// voters said (their reasons, the spellings they proposed, their comments).
// Asked for by the owner and in feedback on 9 Dec 2026.

type Status = "pending" | "awaiting_moderator" | "approved" | "also" | "rejected" | "kept_dictionary";

interface Feedback {
  reasons: { reason: AnyReason; count: number }[];
  fixes: { text: string; russian: string; count: number }[];
  comments: { author: string; body: string; moderator: boolean }[];
}

export interface MyItem {
  key: string;
  kind: "word" | "correction";
  id: number;
  wordId: number;
  latinPamiri: string;
  cyrillicPamiri: string;
  russian: string;
  english: string;
  tajik: string;
  category: string;
  wordLatin: string;
  status: Status;
  decidedBy: "community" | "moderator" | null;
  reason: AnyReason | null;
  note: string;
  feedback: Feedback;
  up: number;
  down: number;
  createdAt: string;
  decidedAt: string | null;
  isNew: boolean;
}

export interface MySummary { pending: number; approved: number; rejected: number; unseen: number; unseenApproved: number; unseenRejected: number }
interface MyWordsData { items: MyItem[]; summary: MySummary; required: number }

export function useMyWordsSummary(enabled = true) {
  return useQuery<MySummary>({
    queryKey: ["/api/me/words/summary"],
    queryFn: async () => (await apiRequest("GET", "/api/me/words/summary")).json(),
    enabled,
    staleTime: 30_000,
  });
}

/** Open the add form with these fields filled in (used by "Исправить и отправить снова") */
export const ADD_PREFILL_KEY = "deve-add-prefill";
/** Open the words page on this tab */
export const WORDS_TAB_KEY = "deve-words-tab";
/** The dictionary's "Is this right?" button opens the words page searching for that word */
export const WORDS_SEARCH_KEY = "deve-words-search";

type Filter = "all" | "pending" | "approved" | "rejected";
const inFilter = (s: Status, f: Filter) =>
  f === "all"
  || (f === "pending" && (s === "pending" || s === "awaiting_moderator"))
  || (f === "approved" && (s === "approved" || s === "also"))
  || (f === "rejected" && (s === "rejected" || s === "kept_dictionary"));

export function MyWords() {
  const [filter, setFilter] = useState<Filter>("all");
  const { data, isLoading } = useQuery<MyWordsData>({
    queryKey: ["/api/me/words"],
    queryFn: async () => (await apiRequest("GET", "/api/me/words")).json(),
  });
  const seen = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/me/words/seen")).json(),
    // Only the counters: the list keeps its "новое" marks while it is open
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/me/words/summary"] }),
  });
  const unseen = data?.summary.unseen ?? 0;
  useEffect(() => {
    if (unseen > 0 && !seen.isPending && !seen.isSuccess) seen.mutate();
  }, [unseen]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading || !data) {
    return <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>;
  }
  if (data.items.length === 0) {
    return <p className="text-sm text-muted-foreground text-center py-10">Здесь будут слова, которые вы добавили или исправили, и что с ними стало.</p>;
  }
  const s = data.summary;
  const chips: { id: Filter; label: string; n: number }[] = [
    { id: "pending", label: "⏳ На проверке", n: s.pending },
    { id: "approved", label: "✅ В словаре", n: s.approved },
    { id: "rejected", label: "✗ Не принято", n: s.rejected },
  ];
  const shown = data.items.filter((i) => inFilter(i.status, filter));

  return (
    <div className="space-y-3" data-testid="my-words">
      <div className="flex flex-wrap gap-1.5">
        {chips.map((c) => (
          <button
            key={c.id}
            data-testid={`my-filter-${c.id}`}
            onClick={() => setFilter(filter === c.id ? "all" : c.id)}
            className={`text-xs rounded-full px-2.5 py-1 border transition-colors ${
              filter === c.id ? "border-primary bg-primary/10 text-foreground font-semibold" : "border-border text-muted-foreground"
            }`}
          >
            {c.label} <b className="text-foreground">{c.n}</b>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-6">Здесь пока пусто.</p>
      ) : (
        shown.map((it) => <MyWordCard key={it.key} item={it} required={data.required} />)
      )}
    </div>
  );
}

const STATUS_VIEW: Record<Status, { label: string; cls: string }> = {
  pending: { label: "⏳ на проверке", cls: "text-primary" },
  awaiting_moderator: { label: "⚖️ ждёт модератора", cls: "text-primary" },
  approved: { label: "✅ в словаре", cls: "text-success" },
  also: { label: "✅ «также говорят»", cls: "text-success" },
  rejected: { label: "✗ не принято", cls: "text-destructive" },
  kept_dictionary: { label: "✗ оставлен словарный", cls: "text-destructive" },
};

const by = (who: MyItem["decidedBy"]) => (who === "moderator" ? "решил модератор" : who === "community" ? "решило сообщество" : "");

function MyWordCard({ item, required }: { item: MyItem; required: number }) {
  const [, navigate] = useLocation();
  const view = STATUS_VIEW[item.status];
  const isCorrection = item.kind === "correction";
  const rejected = item.status === "rejected" || item.status === "kept_dictionary";
  const total = item.up + item.down;
  const f = item.feedback;

  const resend = () => {
    try {
      sessionStorage.setItem(ADD_PREFILL_KEY, JSON.stringify({
        latinPamiri: item.latinPamiri, cyrillicPamiri: item.cyrillicPamiri, russian: item.russian,
        english: item.english, tajik: item.tajik, category: item.category,
        hint: item.reason ? REASON_LABEL[item.reason] : "",
      }));
    } catch { /* storage blocked: the form just opens empty */ }
    navigate("/add");
  };

  return (
    <div
      className={`rounded-2xl border px-4 py-3 space-y-1.5 ${item.isNew ? "border-primary/50 bg-primary/5" : "border-border bg-card/60"}`}
      data-testid={`my-item-${item.key}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-lg font-bold word-text truncate">{cap(item.latinPamiri)}</p>
        <span className={`shrink-0 text-xs font-semibold ${view.cls}`} data-testid="my-status">
          {item.isNew && <span className="text-primary mr-1">● новое</span>}{view.label}
        </span>
      </div>
      <p className="text-sm">
        {cap(item.russian)} <span className="text-muted-foreground">· {item.english}</span>
        {item.tajik && <span className="text-muted-foreground"> · {item.tajik}</span>}
      </p>
      <p className="text-xs text-muted-foreground">
        {isCorrection ? <>Ваше исправление к слову «{cap(item.wordLatin || "—")}»</> : "Ваше слово"}
        {item.decidedBy && <> · {by(item.decidedBy)}</>}
      </p>

      {item.status === "pending" && (
        <div className="space-y-1">
          <div className="h-1 rounded-full bg-muted overflow-hidden flex">
            <div className="h-full bg-success" style={{ width: `${Math.min(100, (item.up / required) * 100)}%` }} />
            <div className="h-full bg-destructive" style={{ width: `${Math.min(100 - Math.min(100, (item.up / required) * 100), (item.down / required) * 100)}%` }} />
          </div>
          <p className="text-xs text-muted-foreground">
            Голосов: {total} из {required} · 👍 {item.up} · 👎 {item.down}
          </p>
          {(f.reasons.length > 0 || f.fixes.length > 0) && (
            <div className="rounded-lg bg-muted/50 p-2 text-xs space-y-1" data-testid="my-doubts">
              <p className="font-semibold">Пока есть сомнения</p>
              <FeedbackDetails f={f} />
            </div>
          )}
        </div>
      )}
      {item.status === "awaiting_moderator" && (
        <p className="text-xs text-muted-foreground">Сообщество согласилось с вашим исправлением. Модератор решит, показывать ли его вместо словарного варианта.</p>
      )}
      {item.status === "approved" && (
        <p className="text-xs text-success">{isCorrection ? "Слово исправлено так, как вы предложили." : "Слово в словаре и в уроках. Спасибо!"}</p>
      )}
      {item.status === "also" && (
        <p className="text-xs text-success">Ваш вариант добавлен рядом со словарным: «также говорят».</p>
      )}

      {rejected && (
        <div className="rounded-lg bg-destructive/10 border border-destructive/20 p-2.5 text-xs space-y-1.5" data-testid="my-reason">
          <p>
            <span className="text-muted-foreground">Почему: </span>
            <b data-testid="my-reason-label">{item.reason ? REASON_LABEL[item.reason] : "причину не указали"}</b>
          </p>
          {item.note && <p className="italic">«{item.note}»</p>}
          {item.reason && <p className="text-muted-foreground">{REASON_TIP[item.reason]}</p>}
          {item.decidedBy !== "moderator" && total > 0 && (
            <p className="text-muted-foreground">Голоса: 👍 {item.up} · 👎 {item.down}</p>
          )}
          <FeedbackDetails f={f} skipReason={item.reason} />
          {!isCorrection && item.reason !== "duplicate" && item.reason !== "joke" && item.reason !== "not_shugni" && (
            <Button size="sm" variant="outline" className="h-8 w-full text-xs gap-1 bg-background" onClick={resend} data-testid="button-resend">
              <RotateCcw size={12} /> Исправить и отправить снова
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function FeedbackDetails({ f, skipReason }: { f: Feedback; skipReason?: AnyReason | null }) {
  const reasons = f.reasons.filter((r) => r.reason !== skipReason || f.reasons.length > 1);
  return (
    <>
      {reasons.length > 0 && (
        <p>
          <span className="text-muted-foreground">Проверяющие отметили: </span>
          {reasons.map((r) => `${REASON_LABEL[r.reason]}${r.count > 1 ? ` (${r.count})` : ""}`).join(", ")}
        </p>
      )}
      {f.fixes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1" data-testid="my-fixes">
          <span className="text-muted-foreground">Предлагают:</span>
          {f.fixes.map((x) => (
            <span key={x.text} className="rounded-full bg-background border border-border px-2 py-0.5 font-semibold">
              {cap(x.text)}{x.russian && <span className="font-normal text-muted-foreground"> — {x.russian}</span>}{x.count > 1 && <span className="font-normal text-muted-foreground"> ×{x.count}</span>}
            </span>
          ))}
        </div>
      )}
      {f.comments.length > 0 && (
        <div className="space-y-0.5">
          {f.comments.map((c, i) => (
            <p key={i}>
              <span className="font-semibold">{c.author}{c.moderator ? " (модератор)" : ""}:</span> {c.body}
            </p>
          ))}
        </div>
      )}
    </>
  );
}

/** "Новости о ваших словах": shown on the words page until the person opens "Мои" */
export function MyWordsNews({ onOpen }: { onOpen: () => void }) {
  const { data } = useMyWordsSummary();
  if (!data || data.unseen === 0) return null;
  const parts: string[] = [];
  if (data.unseenApproved) parts.push(`${data.unseenApproved} в словаре`);
  if (data.unseenRejected) parts.push(`${data.unseenRejected} не принято`);
  return (
    <Card className="border-primary/40 bg-primary/5" data-testid="my-words-news">
      <CardContent className="py-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Решения по вашим словам</p>
          <p className="text-xs text-muted-foreground">{parts.join(" · ") || `${data.unseen} новых`}</p>
        </div>
        <Button size="sm" className="h-8 shrink-0" onClick={onOpen} data-testid="button-open-my-words">Посмотреть</Button>
      </CardContent>
    </Card>
  );
}

// ─── Picking a reason ───────────────────────────────────────────────────────

/**
 * "Что не так?": shown when someone votes "неверно" (mode "vote") or a
 * moderator turns a word or correction down (mode "moderator"). The reason is
 * optional for voters; it goes to the author.
 */
export function ReasonPicker({ mode, withFix = false, busy = false, submitLabel, options = REJECT_REASONS, onSubmit, onCancel }: {
  mode: "vote" | "moderator";
  /** Which reasons to offer (voters get the ones the vote counting knows) */
  options?: readonly RejectReason[];
  submitLabel?: string;
  withFix?: boolean;
  busy?: boolean;
  onSubmit: (reason: RejectReason | null, extra: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState<RejectReason | null>(null);
  const [extra, setExtra] = useState("");
  const showInput = mode === "moderator" || (withFix && reason === "spelling");
  return (
    <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 space-y-2" data-testid="reason-picker">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold">{mode === "vote" ? "Что не так? Автор увидит ваш ответ" : "Почему не добавить? Автор увидит причину"}</p>
        <button onClick={onCancel} aria-label="Отмена"><X size={14} /></button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((r) => (
          <button
            key={r}
            data-testid={`reason-${r}`}
            onClick={() => setReason(reason === r ? null : r)}
            className={`text-xs rounded-full px-2.5 py-1 border ${
              reason === r ? "border-destructive bg-destructive/15 text-foreground font-semibold" : "border-border bg-background text-muted-foreground"
            }`}
          >
            {REASON_LABEL[r]}
          </button>
        ))}
      </div>
      {showInput && (
        <Input
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
          maxLength={mode === "moderator" ? 300 : 120}
          placeholder={mode === "moderator" ? "Комментарий для автора (необязательно)" : "Как пишете вы?"}
          className="h-9 text-sm bg-background"
          data-testid="reason-extra"
        />
      )}
      <Button
        size="sm"
        variant="destructive"
        className="w-full h-9 text-xs"
        disabled={busy || (mode === "vote" && withFix && reason === "spelling" && !extra.trim())}
        onClick={() => onSubmit(reason, extra.trim())}
        data-testid="reason-submit"
      >
        {submitLabel ?? (mode === "vote" ? (reason === "spelling" ? "Предложить написание" : reason ? "Отправить «неверно»" : "Неверно, без причины") : "Не добавлять")}
      </Button>
    </div>
  );
}
