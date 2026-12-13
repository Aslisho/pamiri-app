// Why a word or a correction was not accepted (asked for on 9 Dec 2026: every
// person should see what happened to their words and, if one was not added,
// what the mistake was). Voters pick a reason when they vote "неверно", the
// moderator picks one when turning a word down; the author sees it in "Мои".

export const REJECT_REASONS = ["spelling", "meaning", "not_shugni", "duplicate", "joke", "other"] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

/** Reasons the app sets by itself (never picked by a person) */
export type SystemReason = "dictionary_kept" | "word_removed";
export type AnyReason = RejectReason | SystemReason;

export const REASON_LABEL: Record<AnyReason, string> = {
  spelling: "Ошибка в написании",
  meaning: "Неверный перевод",
  not_shugni: "Это не шугнанское слово",
  duplicate: "Такое слово уже есть",
  joke: "Это не слово или шутка",
  other: "Другое",
  dictionary_kept: "Оставлен вариант из словаря",
  word_removed: "Слово, которое вы исправляли, убрали",
};

/** What the author can do about it */
export const REASON_TIP: Record<AnyReason, string> = {
  spelling: "Проверьте буквы по подсказке под полем и отправьте слово снова.",
  meaning: "Проверьте перевод на русский и английский и отправьте снова.",
  not_shugni: "Похоже, это слово из таджикского или русского. Добавляйте только шугнанские слова.",
  duplicate: "Это слово уже есть в словаре. Найдите его в «Словах» и предложите исправление, если нужно.",
  joke: "Добавляйте настоящие шугнанские слова.",
  other: "Прочитайте комментарий ниже.",
  dictionary_kept: "Ваш вариант сохранён в истории слова, но показывается словарный.",
  word_removed: "Сообщество решило убрать само слово, поэтому исправление тоже закрыто.",
};

export function isRejectReason(v: unknown): v is RejectReason {
  return typeof v === "string" && (REJECT_REASONS as readonly string[]).includes(v);
}
