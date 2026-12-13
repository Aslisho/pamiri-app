import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Check, X, Shield, Users, BookOpen, Edit3, UserX, Inbox, RotateCcw, Scale, Smile, Type } from "lucide-react";
import { defaultEmojiFor, isEmojiOnly } from "@shared/emoji";
import { LETTER_TABLE, CYRILLIC_TABLE_VERSION, toCyrillicDetailed } from "@shared/cyrillic";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useUser } from "@/contexts/UserContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cap } from "@/lib/utils";
import { ReviewQueue } from "@/pages/add";
import { errorText } from "@/hooks/use-learning";
import type { Word, User, WordSuggestion } from "@shared/schema";
import { tr, isEnglish } from "@/lib/translations";

type Tab = "review" | "suggestions" | "disputed" | "emoji" | "cyrillic" | "users" | "reports";

const TAB_HELP_EN: Record<Tab, string> = {
  review: "New words from learners. Add to the dictionary accepts a word at once, without a vote.",
  suggestions: "Corrections that are still being voted on. You can accept or decline them at once.",
  disputed: "The community wants to change a dictionary word. Compare the versions and decide what to show.",
  emoji: "Pictures for words in lessons. A picture is picked by the word's meaning; here you can change or remove it.",
  cyrillic: "Latin → Cyrillic. A native speaker checks the letter table; then switch Cyrillic on for everyone who chose it.",
  users: "Who is in the community: native speakers, where people are from, experts and the list of all learners.",
  reports: "App errors and messages from learners. Mark the ones that are solved.",
};

const TAB_HELP: Record<Tab, string> = {
  review: "Новые слова от участников. «Добавить в словарь» принимает слово сразу, без голосования.",
  suggestions: "Исправления, за которые ещё голосуют. Вы можете принять или отклонить их сразу.",
  disputed: "Сообщество хочет изменить словарное слово. Сравните варианты и решите, что показывать.",
  emoji: "Картинки к словам для уроков. Картинка подбирается по значению слова; здесь её можно заменить или убрать.",
  cyrillic: "Латиница → кириллица. Носитель языка проверяет таблицу букв; после этого включите кириллицу для всех, кто её выбрал.",
  users: "Кто в сообществе: носители, откуда люди, эксперты и список всех участников.",
  reports: "Ошибки в приложении и сообщения от участников. Отметьте решённые.",
};

export default function ModPage() {
  const { user } = useUser();
  const [activeTab, setActiveTab] = useState<Tab>("review");

  if (!user || user.role !== "moderator") {
    return (
      <div className="pt-16 pb-20 px-4 max-w-lg mx-auto text-center py-20">
        <p className="text-muted-foreground">{tr("Доступ запрещён", "Access denied")}</p>
      </div>
    );
  }

  const tabs: { id: Tab; label: string; icon: typeof Shield }[] = [
    { id: "review", label: tr("Слова", "Words"), icon: BookOpen },
    { id: "suggestions", label: tr("Исправл.", "Fixes"), icon: Edit3 },
    { id: "disputed", label: tr("Спорные", "Disputed"), icon: Scale },
    { id: "emoji", label: tr("Эмодзи", "Emoji"), icon: Smile },
    { id: "cyrillic", label: tr("Кирилл.", "Cyrillic"), icon: Type },
    { id: "users", label: tr("Юзеры", "Users"), icon: Users },
    { id: "reports", label: tr("Отчёты", "Reports"), icon: Inbox },
  ];

  return (
    <div className="pt-16 pb-20 px-4 max-w-lg mx-auto space-y-4">
      <div className="pt-4 flex items-center gap-2">
        <Shield size={20} className="text-primary" />
        <h2 className="text-lg font-bold" data-testid="text-mod-title">{tr("Панель модератора", "Moderator panel")}</h2>
      </div>

      {/* Tab switcher */}
      <div className="grid grid-cols-7 gap-1 bg-muted rounded-lg p-1">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md text-[10px] font-medium transition-colors ${
              activeTab === tab.id
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
            data-testid={`tab-${tab.id}`}
          >
            <tab.icon size={14} />
            {tab.label}
          </button>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">{(isEnglish() ? TAB_HELP_EN : TAB_HELP)[activeTab]}</p>

      {activeTab === "review" && <ReviewQueue user={user} isModerator={true} />}
      {activeTab === "suggestions" && <SuggestionsTab />}
      {activeTab === "disputed" && <DisputedTab />}
      {activeTab === "emoji" && <EmojiTab />}
      {activeTab === "cyrillic" && <CyrillicTab />}
      {activeTab === "users" && <><CommunitySummary /><ExpertsCard /><UsersTab /></>}
      {activeTab === "reports" && <ReportsTab />}
    </div>
  );
}

/* ===== WHO THE COMMUNITY IS ("Расскажите о себе" answers) ===== */
function CommunitySummary() {
  const { data } = useQuery<{ levels: Record<string, number>; places: { place: string; count: number }[] }>({
    queryKey: ["/api/admin/about-summary"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/about-summary")).json(),
  });
  if (!data) return null;
  const l = data.levels;
  return (
    <Card>
      <CardContent className="pt-4 pb-4 space-y-2 text-sm">
        <p className="font-semibold">{tr("Кто в сообществе", "Who is in the community")}</p>
        <p className="text-xs text-muted-foreground">
          {tr("Носители", "Native")}: <b className="text-foreground">{l.native ?? 0}</b> · {tr("Понимают", "Understand")}: <b className="text-foreground">{l.understand ?? 0}</b> · {tr("Учат с нуля", "From zero")}: <b className="text-foreground">{l.learner ?? 0}</b> · {tr("Не ответили", "No answer")}: <b className="text-foreground">{l.none ?? 0}</b>
        </p>
        {data.places.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {data.places.map((p) => (
              <span key={p.place} className="text-[11px] bg-muted rounded-full px-2 py-0.5">{p.place} · {p.count}</span>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ===== TRUSTED EXPERTS: their vote decides a word at once ===== */
interface ExpertRow { id: string; username: string; displayName: string; hometown: string }
interface CandidateRow extends ExpertRow { votes: number; decided: number; matched: number }
interface ApplicationRow extends CandidateRow { note: string; native: boolean }

function ExpertsCard() {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const { data } = useQuery<{
    experts: (ExpertRow & { addedAt: string })[]; candidates: CandidateRow[]; applications: ApplicationRow[]; trusted: ExpertRow[];
    trustedRule: { weight: number; native: { decided: number; matchedPercent: number }; other: { decided: number; matchedPercent: number } };
  }>({
    queryKey: ["/api/admin/experts"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/experts")).json(),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["/api/admin/experts"] });
  const add = useMutation({
    mutationFn: async (username: string) => (await apiRequest("POST", "/api/admin/experts", { username })).json(),
    onSuccess: () => { setName(""); setError(""); refresh(); },
    onError: (e: any) => setError(String(e?.message || tr("Не получилось", "Didn't work")).replace(/^\d+:\s*/, "")),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/admin/experts/${id}`)).json(),
    onSuccess: refresh,
  });
  const decline = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `/api/admin/experts/applications/${id}/decline`)).json(),
    onSuccess: refresh,
  });
  if (!data) return null;
  return (
    <Card data-testid="experts-card">
      <CardContent className="pt-4 pb-4 space-y-3 text-sm">
        <div>
          <p className="font-semibold">{tr("Эксперты", "Experts")}</p>
          <p className="text-xs text-muted-foreground">
            {tr("Голос эксперта решает сразу: 👍 добавляет новое слово или исправление, 👎 убирает его. Люди подают заявку сами в «Слова»; вам остаётся нажать «Принять».", "An expert's vote decides at once: 👍 adds a new word or correction, 👎 removes it. People apply themselves on the Words page; you just tap Accept.")}
          </p>
        </div>
        {data.applications.length > 0 && (
          <div className="space-y-2" data-testid="expert-applications">
            <p className="text-xs font-semibold">{tr("Заявки", "Requests")} ({data.applications.length})</p>
            {data.applications.map((a) => (
              <div key={a.id} className="rounded-lg bg-muted p-2 space-y-1">
                <p className="text-xs">
                  <b>{a.username}</b>{a.native && tr(" · носитель", " · native")}{a.hometown && ` · ${a.hometown}`}
                  <span className="text-muted-foreground"> · {tr("голосов", "votes")} {a.votes}{a.decided > 0 && tr(`, совпало ${a.matched} из ${a.decided}`, `, matched ${a.matched} of ${a.decided}`)}</span>
                </p>
                <p className="text-xs text-muted-foreground whitespace-pre-wrap">{a.note}</p>
                <div className="flex gap-2">
                  <Button size="sm" className="h-7 px-3 text-xs" disabled={add.isPending} onClick={() => add.mutate(a.username)} data-testid={`accept-expert-${a.username}`}>
                    {tr("Принять", "Accept")}
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 px-3 text-xs" disabled={decline.isPending} onClick={() => decline.mutate(a.id)}>
                    {tr("Не сейчас", "Not now")}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
        {data.experts.length === 0 ? (
          <p className="text-xs text-muted-foreground">{tr("Пока нет экспертов.", "No experts yet.")}</p>
        ) : (
          <div className="space-y-1">
            {data.experts.map((x) => (
              <div key={x.id} className="flex items-center justify-between gap-2" data-testid={`expert-${x.username}`}>
                <span className="truncate">{x.username}{x.hometown && <span className="text-muted-foreground text-xs"> · {x.hometown}</span>}</span>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-destructive" disabled={remove.isPending}
                  onClick={() => { if (confirm(tr(`Убрать ${x.username} из экспертов?`, `Remove ${x.username} from experts?`))) remove.mutate(x.id); }}>
                  {tr("Убрать", "Remove")}
                </Button>
              </div>
            ))}
          </div>
        )}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate(name.trim()); }}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={tr("Имя пользователя", "Username")}
            className="flex-1 min-w-0 rounded-md border border-border bg-background px-2 py-1 text-sm"
            data-testid="input-expert-username"
          />
          <Button type="submit" size="sm" disabled={add.isPending || !name.trim()} data-testid="button-add-expert">{tr("Добавить", "Add")}</Button>
        </form>
        {error && <p className="text-xs text-destructive">{error}</p>}
        <div className="space-y-1">
          <p className="text-xs font-semibold">{tr("Знатоки языка (появляются сами, голос ×5)", "Language experts (appear on their own, vote ×5)")}</p>
          <p className="text-[11px] text-muted-foreground">
            {tr(
              `Носители, у которых не меньше ${data.trustedRule.native.decided} решённых слов и ${data.trustedRule.native.matchedPercent}% совпадений с решением (остальные: ${data.trustedRule.other.decided} слов и ${data.trustedRule.other.matchedPercent}%). Их голос считается за ${data.trustedRule.weight}. Ничего делать не нужно.`,
              `Native speakers with at least ${data.trustedRule.native.decided} decided words and ${data.trustedRule.native.matchedPercent}% matching the decision (others: ${data.trustedRule.other.decided} words and ${data.trustedRule.other.matchedPercent}%). Their vote counts as ${data.trustedRule.weight}. Nothing to do.`,
            )}
          </p>
          {data.trusted.length === 0
            ? <p className="text-xs text-muted-foreground">{tr("Пока никого: появятся, когда слова начнут решаться.", "Nobody yet: they'll appear once words start being decided.")}</p>
            : <div className="flex flex-wrap gap-1">{data.trusted.map((t) => (
                <span key={t.id} className="text-[11px] bg-muted rounded-full px-2 py-0.5">{t.username}</span>
              ))}</div>}
        </div>
        {data.candidates.length > 0 && (
          <div className="space-y-1">
            <p className="text-xs font-semibold">{tr("Носители, которые проверяют больше всех", "Native speakers who check the most")}</p>
            {data.candidates.slice(0, 10).map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate">
                  {c.username}{c.hometown && <span className="text-muted-foreground"> · {c.hometown}</span>}
                  <span className="text-muted-foreground"> · {tr("голосов", "votes")} {c.votes}{c.decided > 0 && tr(`, совпало ${c.matched} из ${c.decided}`, `, matched ${c.matched} of ${c.decided}`)}</span>
                </span>
                <Button variant="outline" size="sm" className="h-6 px-2 text-[11px]" disabled={add.isPending}
                  onClick={() => add.mutate(c.username)}>
                  {tr("Сделать экспертом", "Make expert")}
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ===== DISPUTED: community vs dictionary ===== */
interface Disputed {
  suggestionId: number; wordId: number; note: string; author: string; authorNative: boolean; createdAt: string;
  current: { latinPamiri: string; cyrillicPamiri: string; english: string; russian: string; tajik: string; source: string };
  proposed: { latinPamiri: string; cyrillicPamiri: string; english: string; russian: string; tajik: string };
  votes: { nativeUp: number; nativeDown: number; otherUp: number; otherDown: number };
}

function FormBox({ title, f, tone }: { title: string; f: Disputed["proposed"] & { source?: string }; tone: string }) {
  return (
    <div className={`rounded-lg p-2.5 text-xs space-y-0.5 ${tone}`}>
      <p className="text-[10px] font-bold uppercase">{title}</p>
      <p className="text-base font-bold">{cap(f.latinPamiri)}</p>
      {f.cyrillicPamiri && <p className="text-muted-foreground">{f.cyrillicPamiri}</p>}
      <p>{f.russian} / {f.english}</p>
      {f.tajik && <p className="text-muted-foreground">{f.tajik}</p>}
      {f.source && <p className="text-[10px] text-muted-foreground pt-1">{f.source}</p>}
    </div>
  );
}

/** Change, remove or reset the picture each word gets in lessons */
function EmojiTab() {
  const [filter, setFilter] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const { data: words, isLoading } = useQuery<Word[]>({
    queryKey: ["/api/words"],
    queryFn: async () => (await apiRequest("GET", "/api/words")).json(),
  });
  const save = useMutation({
    mutationFn: async ({ id, emoji }: { id: number; emoji: string | null }) =>
      (await apiRequest("PUT", `/api/words/${id}/emoji`, { emoji })).json(),
    onSuccess: (_d, v) => {
      setError(null);
      setDrafts((d) => { const n = { ...d }; delete n[v.id]; return n; });
      queryClient.invalidateQueries({ queryKey: ["/api/words"] });
    },
    onError: () => setError(tr("Не сохранилось. Только эмодзи, например 🍞", "Didn't save. Emoji only, for example 🍞")),
  });
  if (isLoading) return <Skeleton className="h-40 w-full" />;
  const f = filter.trim().toLowerCase();
  const list = (words || [])
    .filter((w) => !onlyMissing || !w.emoji)
    .filter((w) => !f || [w.latinPamiri, w.cyrillicPamiri, w.russian, w.english].some((x) => (x || "").toLowerCase().includes(f)));
  const withPic = (words || []).filter((w) => w.emoji).length;
  return (
    <div className="space-y-3" data-testid="emoji-tab">
      <p className="text-sm text-muted-foreground">{tr("С картинкой", "With a picture")}: {withPic} {tr("из", "of")} {(words || []).length}. {tr("Слова без картинки учатся только текстом.", "Words without a picture are learned as text only.")}</p>
      <div className="flex gap-2 items-center">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={tr("Поиск слова", "Search for a word")} className="flex-1 h-10 rounded-lg border-2 border-border bg-card px-3 text-sm" data-testid="input-emoji-filter" />
        <label className="text-xs flex items-center gap-1 whitespace-nowrap">
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> {tr("без картинки", "no picture")}
        </label>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="space-y-2">
        {list.map((w) => {
          const def = defaultEmojiFor(w.english);
          const current = w.emoji || "";
          const draft = drafts[w.id] ?? current;
          const changed = draft.trim() !== current;
          const valid = draft.trim() === "" || isEmojiOnly(draft);
          return (
            <Card key={w.id}>
              <CardContent className="p-3 flex items-center gap-3">
                <input
                  value={draft}
                  onChange={(e) => setDrafts((d) => ({ ...d, [w.id]: e.target.value }))}
                  className={`w-16 h-12 text-center text-2xl rounded-lg border-2 bg-card ${valid ? "border-border" : "border-destructive"}`}
                  aria-label={tr(`Эмодзи для ${w.russian}`, `Emoji for ${w.english}`)}
                  data-testid={`input-emoji-${w.id}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="font-bold break-words">{w.latinPamiri}</p>
                  <p className="text-xs text-muted-foreground break-words">{w.russian} · {w.english}</p>
                  {current !== def && <p className="text-[11px] text-muted-foreground">{tr("Изменено модератором", "Changed by a moderator")}{def ? ` (${tr("было", "was")} ${def})` : ""}</p>}
                </div>
                <div className="flex flex-col gap-1">
                  {changed && (
                    <Button size="sm" disabled={!valid || save.isPending} onClick={() => save.mutate({ id: w.id, emoji: draft.trim() })} data-testid={`button-save-emoji-${w.id}`}>
                      {tr("Сохранить", "Save")}
                    </Button>
                  )}
                  {!changed && current !== def && (
                    <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => save.mutate({ id: w.id, emoji: null })}>
                      {tr("Вернуть", "Restore")}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function DisputedTab() {
  const { data, isLoading } = useQuery<Disputed[]>({
    queryKey: ["/api/admin/disputed"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/disputed")).json(),
  });
  const resolve = useMutation({
    mutationFn: async ({ id, how }: { id: number; how: "community" | "dictionary" | "both" }) =>
      (await apiRequest("POST", `/api/admin/disputed/${id}/resolve`, { how })).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/disputed"] });
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
      queryClient.invalidateQueries({ queryKey: ["/api/words"] });
    },
  });

  if (isLoading) return <Skeleton className="h-40 rounded-xl" />;
  if (!data || data.length === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center py-10">
        {tr("Спорных слов нет. Сюда попадают исправления словарных слов, за которые проголосовало сообщество.", "No disputed words. Corrections to dictionary words that the community voted for land here.")}
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {tr("Сообщество проголосовало за другой вариант словарного слова. Выберите, что показывать. Оба варианта сохраняются, решение можно изменить в «Истории слова».", "The community voted for another version of a dictionary word. Choose what to show. Both versions are kept, and you can change the decision in Word history.")}
      </p>
      {data.map((d) => {
        const v = d.votes;
        return (
          <Card key={d.suggestionId} data-testid={`disputed-${d.suggestionId}`}>
            <CardContent className="pt-4 pb-4 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <FormBox title={tr("Сейчас (словарь)", "Now (dictionary)")} f={d.current} tone="bg-muted/60" />
                <FormBox title={tr("Предлагают носители", "Native speakers suggest")} f={{ ...d.proposed, source: `${d.author}${d.authorNative ? tr(" · носитель", " · native") : ""}` }} tone="bg-success/10" />
              </div>
              {d.note && <p className="text-xs italic text-muted-foreground">«{d.note}»</p>}
              <p className="text-xs">
                {tr("За", "For")}: <b>{v.nativeUp}</b> {tr("носит.", "native")} + <b>{v.otherUp}</b> {tr("др.", "other")} · {tr("Против", "Against")}: <b>{v.nativeDown}</b> {tr("носит.", "native")} + <b>{v.otherDown}</b> {tr("др.", "other")}
              </p>
              <div className="grid grid-cols-1 gap-1.5">
                <Button size="sm" className="h-9" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: d.suggestionId, how: "community" })}>
                  {tr("Показывать вариант носителей", "Show the native speakers' version")}
                </Button>
                <Button size="sm" variant="outline" className="h-9" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: d.suggestionId, how: "both" })}>
                  {tr("Оба верны («также говорят»)", "Both are right (also said)")}
                </Button>
                <Button size="sm" variant="ghost" className="h-9" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: d.suggestionId, how: "dictionary" })}>
                  {tr("Оставить словарный", "Keep the dictionary one")}
                </Button>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

/* ===== SUGGESTIONS TAB ===== */
function SuggestionsTab() {
  const { data: suggestions, isLoading } = useQuery<(WordSuggestion & { originalWord?: Word })[]>({
    queryKey: ["/api/admin/suggestions"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/admin/suggestions");
      return res.json();
    },
  });

  const approveMutation = useMutation({
    mutationFn: async (suggestionId: number) => {
      const res = await apiRequest("POST", `/api/suggestions/${suggestionId}/approve`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/suggestions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/words"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/words"] });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (suggestionId: number) => {
      const res = await apiRequest("POST", `/api/suggestions/${suggestionId}/reject`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/suggestions"] });
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map(i => <Skeleton key={i} className="h-32 rounded-lg" />)}
      </div>
    );
  }

  if (!suggestions || suggestions.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground text-sm">
        {tr("Нет предложенных исправлений", "No suggested corrections")}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="text-xs text-muted-foreground">
        {suggestions.length} {tr("исправлений ожидают проверки", "corrections waiting for review")}
      </div>
      {suggestions.map(s => {
        const orig = s.originalWord;
        const changed = orig ? {
          latin: s.latinPamiri !== orig.latinPamiri,
          cyrillic: s.cyrillicPamiri !== orig.cyrillicPamiri,
          english: s.english !== orig.english,
          russian: s.russian !== orig.russian,
          tajik: (s.tajik || "") !== (orig.tajik || ""),
        } : { latin: false, cyrillic: false, english: false, russian: false, tajik: false };

        return (
          <Card key={s.id}>
            <CardContent className="pt-3 pb-3 space-y-2">
              {/* Original word */}
              {orig && (
                <div className="space-y-1">
                  <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">{tr("Текущее:", "Current:")}</span>
                  <div className="text-xs grid grid-cols-2 gap-1">
                    <div className={changed.latin ? "line-through text-muted-foreground" : ""}>
                      <span className="text-muted-foreground">{tr("Лат", "Lat")}: </span>{cap(orig.latinPamiri)}
                    </div>
                    <div className={changed.cyrillic ? "line-through text-muted-foreground" : ""}>
                      <span className="text-muted-foreground">{tr("Кир", "Cyr")}: </span>{orig.cyrillicPamiri ? cap(orig.cyrillicPamiri) : "—"}
                    </div>
                    <div className={changed.english ? "line-through text-muted-foreground" : ""}>
                      <span className="text-muted-foreground">EN: </span>{cap(orig.english)}
                    </div>
                    <div className={changed.russian ? "line-through text-muted-foreground" : ""}>
                      <span className="text-muted-foreground">RU: </span>{cap(orig.russian)}
                    </div>
                    {(orig.tajik || s.tajik) && (
                      <div className={changed.tajik ? "line-through text-muted-foreground col-span-2" : "col-span-2"}>
                        <span className="text-muted-foreground">TG: </span>{orig.tajik ? cap(orig.tajik) : "—"}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Suggested changes */}
              <div className="space-y-1">
                <span className="text-[10px] font-medium text-primary uppercase tracking-wider">{tr("Предложение:", "Suggested:")}</span>
                <div className="text-xs grid grid-cols-2 gap-1">
                  <div className={changed.latin ? "font-bold text-success dark:text-success" : ""}>
                    <span className="text-muted-foreground">{tr("Лат", "Lat")}: </span>{cap(s.latinPamiri)}
                  </div>
                  <div className={changed.cyrillic ? "font-bold text-success dark:text-success" : ""}>
                    <span className="text-muted-foreground">{tr("Кир", "Cyr")}: </span>{s.cyrillicPamiri ? cap(s.cyrillicPamiri) : "—"}
                  </div>
                  <div className={changed.english ? "font-bold text-success dark:text-success" : ""}>
                    <span className="text-muted-foreground">EN: </span>{cap(s.english)}
                  </div>
                  <div className={changed.russian ? "font-bold text-success dark:text-success" : ""}>
                    <span className="text-muted-foreground">RU: </span>{cap(s.russian)}
                  </div>
                  {(s.tajik || (s.originalWord?.tajik)) && (
                    <div className={`col-span-2 ${changed.tajik ? "font-bold text-success dark:text-success" : ""}`}>
                      <span className="text-muted-foreground">TG: </span>{s.tajik ? cap(s.tajik) : "—"}
                    </div>
                  )}
                </div>
              </div>

              {/* Vote count + actions */}
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2">
                  {orig && (
                    <Badge variant="outline" className="text-[10px]">{orig.category}</Badge>
                  )}
                </div>
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    className="h-7 px-3 text-xs"
                    onClick={() => approveMutation.mutate(s.id)}
                    disabled={approveMutation.isPending}
                  >
                    <Check size={12} className="mr-0.5" /> {tr("Принять", "Accept")}
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    className="h-7 px-3 text-xs"
                    onClick={() => rejectMutation.mutate(s.id)}
                    disabled={rejectMutation.isPending}
                  >
                    <X size={12} className="mr-0.5" /> {tr("Отклонить", "Decline")}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

/* ===== USERS TAB ===== */
function UsersTab() {
  const { data: users, isLoading } = useQuery<User[]>({
    queryKey: ["/api/admin/users"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/admin/users");
      return res.json();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (userId: string) => {
      const res = await apiRequest("DELETE", `/api/admin/users/${userId}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/leaderboard"] });
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map(i => <Skeleton key={i} className="h-16 rounded-lg" />)}
      </div>
    );
  }

  if (!users || users.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground text-sm">
        {tr("Нет пользователей", "No users")}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="text-xs text-muted-foreground mb-1">
        {tr("Всего", "Total")}: {users.length} {tr("пользователей", "users")}
      </div>
      {users.map(u => (
        <Card key={u.id} data-testid={`user-${u.id}`}>
          <CardContent className="pt-3 pb-3">
            <div className="flex items-center justify-between">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold truncate">{u.username}</p>
                  {u.role === "moderator" && (
                    <Badge variant="secondary" className="text-[10px]">{tr("Модератор", "Moderator")}</Badge>
                  )}
                </div>
                <div className="flex items-center gap-3 mt-1 text-[10px] text-muted-foreground">
                  <span>{tr("Ур.", "Lv.")} {u.level}</span>
                  <span>{u.totalXp} XP</span>
                  <span>{tr("Серия", "Streak")}: {u.currentStreak}</span>
                  <span>{new Date(u.createdAt).toLocaleDateString("ru-RU")}</span>
                </div>
              </div>
              {u.role !== "moderator" && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-destructive hover:text-destructive shrink-0"
                  onClick={() => {
                    if (confirm(tr(`Удалить пользователя "${u.username}"? Все данные будут потеряны.`, `Delete user "${u.username}"? All their data will be lost.`))) {
                      deleteMutation.mutate(u.id);
                    }
                  }}
                  disabled={deleteMutation.isPending}
                  data-testid={`delete-user-${u.id}`}
                >
                  <UserX size={14} />
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

// ─── Reports: crashes and user feedback ─────────────────────────────────────

interface AppEvent {
  id: string;
  kind: "server_error" | "client_error" | "feedback";
  message: string;
  details: string;
  userId: string | null;
  page: string | null;
  status: "new" | "done";
  createdAt: string;
}

const KIND_LABEL_EN: Record<AppEvent["kind"], string> = {
  feedback: "💬 Feedback",
  client_error: "🟠 App error",
  server_error: "🔴 Server error",
};

const KIND_LABEL: Record<AppEvent["kind"], string> = {
  feedback: "💬 Отзыв",
  client_error: "🟠 Ошибка в приложении",
  server_error: "🔴 Ошибка сервера",
};

function ReportsTab() {
  const [kind, setKind] = useState<"" | AppEvent["kind"]>("");
  const [status, setStatus] = useState<"new" | "done">("new");
  const [openId, setOpenId] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  // Download a fresh copy of the whole database (for safe keeping)
  async function downloadBackup() {
    setDownloading(true);
    try {
      const res = await fetch("/api/admin/backup", { credentials: "include", cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || "deve-backup.db.gz";
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      window.alert(tr("Не удалось скачать копию базы", "Couldn't download the database copy"));
    } finally {
      setDownloading(false);
    }
  }

  const listKey = ["/api/admin/events", kind, status];
  const { data: events, isLoading, isError, refetch } = useQuery<AppEvent[]>({
    queryKey: listKey,
    queryFn: async () =>
      (await apiRequest("GET", `/api/admin/events?status=${status}${kind ? `&kind=${kind}` : ""}`)).json(),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const { data: counts } = useQuery<Record<string, number>>({
    queryKey: ["/api/admin/events/counts"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/events/counts")).json(),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, next }: { id: string; next: "new" | "done" }) =>
      apiRequest("POST", `/api/admin/events/${id}/status`, { status: next }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/events"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/events/counts"] });
    },
  });

  const filters: { id: "" | AppEvent["kind"]; label: string }[] = [
    { id: "", label: tr("Все", "All") },
    { id: "feedback", label: `${tr("Отзывы", "Feedback")}${counts?.feedback ? ` (${counts.feedback})` : ""}` },
    { id: "client_error", label: `${tr("Приложение", "App")}${counts?.client_error ? ` (${counts.client_error})` : ""}` },
    { id: "server_error", label: `${tr("Сервер", "Server")}${counts?.server_error ? ` (${counts.server_error})` : ""}` },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {filters.map((f) => (
          <Button
            key={f.id || "all"}
            size="sm"
            variant={kind === f.id ? "default" : "secondary"}
            onClick={() => setKind(f.id)}
            data-testid={`reports-filter-${f.id || "all"}`}
          >
            {f.label}
          </Button>
        ))}
      </div>
      <div className="flex gap-1.5">
        <Button size="sm" variant={status === "new" ? "default" : "outline"} onClick={() => setStatus("new")}>{tr("Новые", "New")}</Button>
        <Button size="sm" variant={status === "done" ? "default" : "outline"} onClick={() => setStatus("done")}>{tr("Решённые", "Solved")}</Button>
        <Button size="sm" variant="outline" className="ml-auto" onClick={downloadBackup} disabled={downloading} data-testid="download-backup">
          {downloading ? tr("Готовим…", "Preparing…") : tr("Копия базы", "Database copy")}
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 rounded-lg" />)}</div>
      ) : isError ? (
        <div className="text-center py-8 space-y-2">
          <p className="text-sm text-muted-foreground">{tr("Не удалось загрузить отчёты", "Couldn't load reports")}</p>
          <Button variant="secondary" size="sm" onClick={() => refetch()}>{tr("Повторить", "Try again")}</Button>
        </div>
      ) : !events || events.length === 0 ? (
        <p className="text-center py-8 text-sm text-muted-foreground" data-testid="reports-empty">
          {status === "new" ? tr("Новых отчётов нет 🎉", "No new reports 🎉") : tr("Пока ничего", "Nothing yet")}
        </p>
      ) : (
        <div className="space-y-2">
          {events.map((ev) => (
            <Card key={ev.id} data-testid={`report-${ev.id}`}>
              <CardContent className="pt-3 pb-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="secondary" className="text-[10px]">{(isEnglish() ? KIND_LABEL_EN : KIND_LABEL)[ev.kind] ?? ev.kind}</Badge>
                  <span className="text-[10px] text-muted-foreground">
                    {new Date(ev.createdAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}
                  </span>
                </div>
                <p className="text-sm whitespace-pre-wrap break-words">{ev.message}</p>
                {ev.page && <p className="text-[11px] text-muted-foreground break-all">{tr("Страница", "Page")}: {ev.page}</p>}
                {ev.details && (
                  <button
                    type="button"
                    className="text-[11px] text-primary"
                    onClick={() => setOpenId(openId === ev.id ? null : ev.id)}
                  >
                    {openId === ev.id ? tr("Скрыть детали", "Hide details") : tr("Детали", "Details")}
                  </button>
                )}
                {openId === ev.id && (
                  <pre className="text-[10px] bg-muted rounded p-2 overflow-x-auto whitespace-pre-wrap break-all max-h-60">
                    {ev.details}
                  </pre>
                )}
                <Button
                  size="sm"
                  variant={ev.status === "new" ? "default" : "outline"}
                  className="w-full gap-1"
                  disabled={statusMutation.isPending}
                  onClick={() => statusMutation.mutate({ id: ev.id, next: ev.status === "new" ? "done" : "new" })}
                  data-testid={`button-report-status-${ev.id}`}
                >
                  {ev.status === "new" ? <><Check size={14} /> {tr("Решено", "Solved")}</> : <><RotateCcw size={14} /> {tr("Вернуть в новые", "Back to new")}</>}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

/* ===== CYRILLIC: the letter table for a native speaker to check, and the switch ===== */
interface CyrillicState {
  on: boolean; active: boolean; version: number | null; tableVersion: number;
  by: string | null; at: string | null; approvedBy: string | null;
}

function tableAsText(): string {
  const lines = LETTER_TABLE.map((r) => `${r.latin} → ${r.cyrillic}${r.check ? `   ❓ ${r.check}` : ""}`);
  return [
    `Deve: таблица букв шугнанского, латиница → кириллица (черновик, версия ${CYRILLIC_TABLE_VERSION})`,
    "Кириллица по алфавиту М. Меленченко («Шугнанские этюды», 2025). ❓ — нужно решение носителя языка.",
    "",
    ...lines,
  ].join("\n");
}

function CyrillicTab() {
  const { data: state } = useQuery<CyrillicState>({
    queryKey: ["/api/mod/cyrillic"],
    queryFn: async () => (await apiRequest("GET", "/api/mod/cyrillic")).json(),
  });
  const { data: words } = useQuery<Word[]>({
    queryKey: ["/api/admin/words"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/words")).json(),
  });
  const [approvedBy, setApprovedBy] = useState("");
  const [onlyQuestions, setOnlyQuestions] = useState(false);
  const [filter, setFilter] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = useMutation({
    mutationFn: async (on: boolean) => (await apiRequest("PUT", "/api/mod/cyrillic", { on, approvedBy })).json(),
    onSuccess: () => {
      setError(null);
      queryClient.invalidateQueries({ queryKey: ["/api/mod/cyrillic"] });
      queryClient.invalidateQueries({ queryKey: ["/api/script"] });
    },
    onError: (e: unknown) => setError(errorText(e)),
  });

  const questionLetters = LETTER_TABLE.filter((r) => r.check);
  const questionSet = new Set(questionLetters.flatMap((r) => [r.latin, ...(r.also ?? [])]).map((l) => l.normalize("NFD")));
  const hasQuestion = (latin: string) => {
    const s = latin.toLowerCase().normalize("NFD");
    return Array.from(questionSet).some((l) => s.includes(l));
  };

  const rows = (words || []).map((w) => {
    const auto = toCyrillicDetailed(w.latinPamiri);
    return { w, auto, typed: (w.cyrillicPamiri || "").trim(), question: hasQuestion(w.latinPamiri) || auto.unknown.length > 0 };
  });
  const f = filter.trim().toLowerCase();
  const list = rows
    .filter((r) => !onlyQuestions || r.question)
    .filter((r) => !f || [r.w.latinPamiri, r.auto.text, r.typed, r.w.russian, r.w.english].some((x) => (x || "").toLowerCase().includes(f)));
  const withUnknown = rows.filter((r) => r.auto.unknown.length > 0).length;
  const withTyped = rows.filter((r) => r.typed).length;

  const copy = async () => {
    try { await navigator.clipboard.writeText(tableAsText()); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* ignore */ }
  };

  return (
    <div className="space-y-3" data-testid="cyrillic-tab">
      <Card className={state?.active ? "border-success/50" : "border-primary/40"}>
        <CardContent className="pt-4 pb-4 space-y-2 text-sm">
          {!state ? <Skeleton className="h-10 w-full" /> : state.active ? (
            <p data-testid="cyrillic-status">
              <b className="text-success">Кириллица включена для всех.</b> Таблица версии {state.version}, проверил(а): <b>{state.approvedBy}</b>.
              {state.by && <span className="text-muted-foreground"> Включил {state.by}{state.at ? `, ${new Date(state.at).toLocaleString("ru-RU")}` : ""}.</span>}
            </p>
          ) : (
            <p data-testid="cyrillic-status">
              <b className="text-primary">Кириллица выключена.</b> Кто выбрал кириллицу, видит слова латиницей (кроме слов, где кириллицу вписали люди).
              {state.on && state.version !== state.tableVersion && <span> Таблица изменилась после одобрения (была версия {state.version}, теперь {state.tableVersion}): нужно проверить и включить снова.</span>}
            </p>
          )}
          {state && !state.active && (
            <div className="space-y-2 pt-1">
              <input
                value={approvedBy}
                onChange={(e) => setApprovedBy(e.target.value)}
                placeholder="Кто из носителей языка проверил таблицу"
                className="w-full h-10 rounded-lg border-2 border-border bg-card px-3 text-sm"
                data-testid="input-cyrillic-approved-by"
              />
              <Button className="w-full h-auto min-h-10 whitespace-normal py-2" disabled={!approvedBy.trim() || toggle.isPending} onClick={() => toggle.mutate(true)} data-testid="button-cyrillic-on">
                Таблица одобрена: включить для всех
              </Button>
            </div>
          )}
          {state?.active && (
            <Button variant="outline" className="w-full" disabled={toggle.isPending} onClick={() => toggle.mutate(false)} data-testid="button-cyrillic-off">
              Выключить кириллицу
            </Button>
          )}
          {error && <p className="text-xs text-destructive">{error}</p>}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold text-sm">Таблица букв · черновик, версия {CYRILLIC_TABLE_VERSION}</p>
        <Button size="sm" variant="outline" onClick={copy} data-testid="button-copy-table">{copied ? "Скопировано" : "Скопировать для носителя"}</Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Кириллица по алфавиту М. Меленченко («Шугнанские этюды», 2025). Слова не меняются: буквы заменяются по одной.
        Нужно решить: <b className="text-foreground">{questionLetters.length}</b> букв (отмечены ❓). Изменить таблицу можно только через новую версию приложения.
      </p>
      <Card>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <tbody>
              {LETTER_TABLE.map((r) => (
                <tr key={r.latin} className={`border-b border-border last:border-0 align-top ${r.check ? "bg-primary/5" : ""}`}>
                  <td className="px-3 py-1.5 font-bold w-10 lang-sh">{r.latin}</td>
                  <td className="px-1 py-1.5 text-muted-foreground w-4">→</td>
                  <td className="px-2 py-1.5 font-bold w-10 lang-sh">{r.cyrillic}</td>
                  <td className="px-2 py-1.5 text-[11px] text-muted-foreground leading-snug">{r.check ? `❓ ${r.check}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <p className="font-semibold text-sm pt-2">Все слова кириллицей</p>
      <p className="text-xs text-muted-foreground">
        Так их увидят те, кто выбрал кириллицу. Слов: {rows.length}. Своя кириллица, вписанная людьми: {withTyped} (её покажем вместо автоматической).
        {withUnknown > 0 && <> С буквами, которых нет в таблице: <b className="text-destructive">{withUnknown}</b>.</>}
      </p>
      <div className="flex gap-2 items-center">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Поиск слова" className="flex-1 h-10 rounded-lg border-2 border-border bg-card px-3 text-sm" data-testid="input-cyrillic-filter" />
        <label className="text-xs flex items-center gap-1 whitespace-nowrap">
          <input type="checkbox" checked={onlyQuestions} onChange={(e) => setOnlyQuestions(e.target.checked)} /> только с ❓
        </label>
      </div>
      {!words ? <Skeleton className="h-40 w-full" /> : (
        <Card>
          <CardContent className="p-0">
            <table className="w-full text-sm" data-testid="cyrillic-words">
              <tbody>
                {list.slice(0, 400).map(({ w, auto, typed, question }) => (
                  <tr key={w.id} className="border-b border-border last:border-0 align-top">
                    <td className="px-3 py-1.5 lang-sh break-words">{w.latinPamiri}</td>
                    <td className="px-2 py-1.5 lang-sh font-semibold break-words">
                      {typed || auto.text}{question && <span title="Есть буква с вопросом" className="ml-1">❓</span>}
                      {typed && typed !== auto.text && <span className="block text-[11px] font-normal text-muted-foreground">вписано людьми · авто: {auto.text}</span>}
                      {auto.unknown.length > 0 && <span className="block text-[11px] font-normal text-destructive">нет в таблице: {auto.unknown.join(" ")}</span>}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-muted-foreground">{w.russian}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
