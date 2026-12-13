import { z } from "zod";

// Users table schema
export const insertUserSchema = z.object({
  username: z.string().min(1),
  displayName: z.string().min(1),
  email: z.string().email().optional().nullable(),
  preferredLanguage: z.enum(["en", "ru"]).default("en"),
  preferredScript: z.enum(["latin", "cyrillic"]).default("latin"),
  password: z.string().optional(),
});

export type InsertUser = z.infer<typeof insertUserSchema>;

export const registerUserSchema = insertUserSchema.extend({
  username: z.string().trim()
    .min(3, "Имя пользователя: минимум 3 символа")
    .max(32, "Имя пользователя: максимум 32 символа")
    .regex(/^[A-Za-z0-9_.-]+$/, "Имя пользователя: только латинские буквы, цифры и _ . -"),
  displayName: z.string().trim().min(1, "Введите имя").max(50, "Имя: максимум 50 символов"),
  password: z.string().min(6, "Пароль должен содержать минимум 6 символов").max(128, "Пароль слишком длинный"),
  email: z.string().email("Введите корректный email").optional().or(z.literal("")),
});

export type RegisterUser = z.infer<typeof registerUserSchema>;

export const loginSchema = z.object({
  usernameOrEmail: z.string().min(1).max(254),
  password: z.string().min(1).max(128),
});

export type LoginRequest = z.infer<typeof loginSchema>;

export interface User {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  preferredLanguage: string;
  preferredScript: string;
  role: string;
  totalXp: number;
  level: number;
  currentStreak: number;
  longestStreak: number;
  lastActiveDate: string | null;
  createdAt: string;
  /** Only present server-side; stripped before sending to client */
  password?: string;
}

// Words table schema
const wordText = (max = 120) => z.string().trim().max(max, "Слишком длинный текст");

export const insertWordSchema = z.object({
  latinPamiri: wordText().pipe(z.string().min(1, "Введите слово")),
  cyrillicPamiri: wordText().default(""),
  english: wordText(200).pipe(z.string().min(1, "Введите перевод на английский")),
  russian: wordText(200).pipe(z.string().min(1, "Введите перевод на русский")),
  tajik: wordText(200).default(""),
  category: z.string().refine((c) => c in CATEGORY_UNLOCKS, "Выберите категорию"),
  source: z.enum(["manual", "zarubin", "community"]).default("community"),
  addedByUserId: z.string().nullable().default(null),
});

export type InsertWord = z.infer<typeof insertWordSchema>;

export interface Word {
  id: number;
  latinPamiri: string;
  cyrillicPamiri: string;
  english: string;
  russian: string;
  tajik: string;
  category: string;
  source: string;
  addedByUserId: string | null;
  verified: boolean;
  upvotesCount: number;
  createdAt: string;
  /** Picture for the meaning, when the API adds it ("" = none) */
  emoji?: string;
}

// UserProgress schema
export const insertProgressSchema = z.object({
  userId: z.string(),
  wordId: z.number(),
});

export type InsertProgress = z.infer<typeof insertProgressSchema>;

export interface UserProgress {
  id: number;
  userId: string;
  wordId: number;
  correctCount: number;
  incorrectCount: number;
  masteryLevel: number;
  lastReviewedAt: string | null;
}

// WordVotes schema
export const insertVoteSchema = z.object({
  wordId: z.number(),
  userId: z.string(),
  voteType: z.enum(["up", "down"]),
});

export type InsertVote = z.infer<typeof insertVoteSchema>;

export interface WordVote {
  id: number;
  wordId: number;
  userId: string;
  voteType: string;
  createdAt: string;
}

// XP Log schema
export const insertXpLogSchema = z.object({
  userId: z.string(),
  actionType: z.string(),
  xpEarned: z.number(),
  details: z.string().default(""),
});

export type InsertXpLog = z.infer<typeof insertXpLogSchema>;

export interface XpLog {
  id: number;
  userId: string;
  actionType: string;
  xpEarned: number;
  details: string;
  createdAt: string;
}

// Badges schema
export const insertBadgeSchema = z.object({
  userId: z.string(),
  badgeType: z.string(),
});

export type InsertBadge = z.infer<typeof insertBadgeSchema>;

export interface Badge {
  id: number;
  userId: string;
  badgeType: string;
  earnedAt: string;
}

// News schema
export const insertNewsSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(5000),
  authorId: z.string(),
});

export type InsertNews = z.infer<typeof insertNewsSchema>;

export interface NewsItem {
  id: number;
  title: string;
  content: string;
  authorId: string;
  createdAt: string;
}

// Community review type (Word + vote metadata)
export interface PendingWordReview extends Word {
  userVote: string | null;  // 'up' | 'down' | null
  upVotes: number;
  downVotes: number;
}

// Word Suggestions schema (corrections submitted by users)
export const insertSuggestionSchema = z.object({
  wordId: z.number(),
  userId: z.string(),
  latinPamiri: z.string().trim().min(1).max(120),
  cyrillicPamiri: z.string().trim().max(120).default(""),
  english: z.string().trim().min(1).max(200),
  russian: z.string().trim().min(1).max(200),
});

export type InsertSuggestion = z.infer<typeof insertSuggestionSchema>;

export interface WordSuggestion {
  id: number;
  wordId: number;
  userId: string;
  latinPamiri: string;
  cyrillicPamiri: string;
  english: string;
  russian: string;
  tajik?: string;
  upvotesCount: number;
  status: string; // 'pending' | 'approved' | 'rejected'
  createdAt: string;
}

// Suggestion Votes schema
export const insertSuggestionVoteSchema = z.object({
  suggestionId: z.number(),
  userId: z.string(),
  voteType: z.enum(["up", "down"]),
});

export type InsertSuggestionVote = z.infer<typeof insertSuggestionVoteSchema>;

export interface SuggestionVote {
  id: number;
  suggestionId: number;
  userId: string;
  voteType: string;
  createdAt: string;
}

// Quiz types
export interface QuizQuestion {
  wordId: number;
  questionType: "multiple_choice" | "match";
  prompt: string;
  correctAnswer: string;
  options: string[];
}

// Category unlock levels
// Number of net upvotes required for a word to be considered "ready for approval"
export const APPROVAL_THRESHOLD = 5;

export const CATEGORY_UNLOCKS: Record<string, { level: number; xpRequired: number }> = {
  "Greetings and Basics": { level: 1, xpRequired: 0 },
  "Numbers and Quantities": { level: 2, xpRequired: 200 },
  "Pronouns and Particles": { level: 3, xpRequired: 400 },
  "Family and Kinship": { level: 4, xpRequired: 600 },
  "The Human Body": { level: 5, xpRequired: 800 },
  "Adjectives and Qualities": { level: 6, xpRequired: 1000 },
  "Verbs and Actions": { level: 7, xpRequired: 1200 },
  "Food and Drink": { level: 8, xpRequired: 1500 },
  "Nature and Landscape": { level: 9, xpRequired: 1800 },
  "House and Home": { level: 10, xpRequired: 2100 },
  "Time and Seasons": { level: 11, xpRequired: 2400 },
  "Agriculture and Livestock": { level: 12, xpRequired: 2800 },
  "Animals and Birds": { level: 12, xpRequired: 2800 },
  "Household Objects and Tools": { level: 13, xpRequired: 3200 },
  "Clothing and Appearance": { level: 13, xpRequired: 3200 },
  "Social Life and Ceremonies": { level: 14, xpRequired: 3600 },
  "Trade and Money": { level: 14, xpRequired: 3600 },
  "Emotions and Mental States": { level: 15, xpRequired: 4000 },
  "Health and Illness": { level: 15, xpRequired: 4000 },
  "Speech and Communication": { level: 16, xpRequired: 4500 },
  "Movement and Travel": { level: 16, xpRequired: 4500 },
  "War and Conflict": { level: 17, xpRequired: 5000 },
  "Descriptive and Abstract": { level: 17, xpRequired: 5000 },
};

// Russian translations for category names
export const CATEGORY_RU: Record<string, string> = {
  "Greetings and Basics": "Приветствия и основы",
  "Numbers and Quantities": "Числа и количества",
  "Pronouns and Particles": "Местоимения и частицы",
  "Family and Kinship": "Семья и родство",
  "The Human Body": "Тело человека",
  "Adjectives and Qualities": "Прилагательные и качества",
  "Verbs and Actions": "Глаголы и действия",
  "Food and Drink": "Еда и напитки",
  "Nature and Landscape": "Природа и ландшафт",
  "House and Home": "Дом и жильё",
  "Time and Seasons": "Время и сезоны",
  "Agriculture and Livestock": "Сельское хозяйство",
  "Animals and Birds": "Животные и птицы",
  "Household Objects and Tools": "Предметы быта и инструменты",
  "Clothing and Appearance": "Одежда и внешность",
  "Social Life and Ceremonies": "Общество и обряды",
  "Trade and Money": "Торговля и деньги",
  "Emotions and Mental States": "Эмоции и состояния",
  "Health and Illness": "Здоровье и болезни",
  "Speech and Communication": "Речь и общение",
  "Movement and Travel": "Движение и путешествия",
  "War and Conflict": "Война и конфликты",
  "Descriptive and Abstract": "Описание и абстракции",
};

// Tajik translations for category names
export const CATEGORY_TJ: Record<string, string> = {
  "Greetings and Basics": "Салом ва асосҳо",
  "Numbers and Quantities": "Рақамҳо ва миқдорҳо",
  "Pronouns and Particles": "Ҷонишинҳо ва ҳиссачаҳо",
  "Family and Kinship": "Оила ва хешовандӣ",
  "The Human Body": "Бадани инсон",
  "Adjectives and Qualities": "Сифатҳо ва хусусиятҳо",
  "Verbs and Actions": "Феълҳо ва амалҳо",
  "Food and Drink": "Хӯрок ва нӯшокӣ",
  "Nature and Landscape": "Табиат ва манзара",
  "House and Home": "Хона ва манзил",
  "Time and Seasons": "Вақт ва мавсимҳо",
  "Agriculture and Livestock": "Кишоварзӣ ва чорводорӣ",
  "Animals and Birds": "Ҳайвонҳо ва паррандаҳо",
  "Household Objects and Tools": "Асбобҳои рӯзгор ва олотҳо",
  "Clothing and Appearance": "Либос ва намуди зоҳирӣ",
  "Social Life and Ceremonies": "Ҳаёти иҷтимоӣ ва маросимҳо",
  "Trade and Money": "Тиҷорат ва пул",
  "Emotions and Mental States": "Эҳсосот ва ҳолатҳои рӯҳӣ",
  "Health and Illness": "Саломатӣ ва беморӣ",
  "Speech and Communication": "Нутқ ва муоширот",
  "Movement and Travel": "Ҳаракат ва сафар",
  "War and Conflict": "Ҷанг ва низоъ",
  "Descriptive and Abstract": "Тавсифӣ ва мафҳумӣ",
};

// Shughni translations for category names
export const CATEGORY_SGH: Record<string, string> = {
  "Greetings and Basics": "Salōm at Asōs",
  "Numbers and Quantities": "Šumōr at Miqdōr",
  "Pronouns and Particles": "Zamīr at Ẑarf",
  "Family and Kinship": "Xešwandī",
  "The Human Body": "Odam Tana",
  "Adjectives and Qualities": "Sifat at Xususiyat",
  "Verbs and Actions": "Fe'l at Kōr",
  "Food and Drink": "Ẋōrōk at Nōšōk",
  "Nature and Landscape": "Ṭabīat at Manzara",
  "House and Home": "Xōnayat Manzil",
  "Time and Seasons": "Waxt at Fasl",
  "Agriculture and Livestock": "Kištdorey at Rama",
  "Animals and Birds": "Jōndor at Paranda",
  "Household Objects and Tools": "Asbobi Xōna",
  "Clothing and Appearance": "Libōs u Pōšok",
  "Social Life and Ceremonies": "Zindagīi Ijtimoī",
  "Trade and Money": "Tijōrat at Pul",
  "Emotions and Mental States": "Ehsōs at Rūhiyat",
  "Health and Illness": "Tandurustī at Naxōšī",
  "Speech and Communication": "Nuṭq at Guftugū",
  "Movement and Travel": "Harakat at Safar",
  "War and Conflict": "Thed at Wizid",
  "Descriptive and Abstract": "Tawsifī at Mafhumī",
};

// Get category name in the correct UI language
export function getCategoryName(category: string, lang: "ru" | "sgh" | "tj" | "en"): string {
  if (lang === "en") return category;
  if (lang === "sgh") return CATEGORY_SGH[category] || CATEGORY_RU[category] || category;
  if (lang === "tj") return CATEGORY_TJ[category] || CATEGORY_RU[category] || category;
  return CATEGORY_RU[category] || category;
}

export function getLevelFromXp(xp: number): number {
  if (xp >= 5000) return 17;
  if (xp >= 4500) return 16;
  if (xp >= 4000) return 15;
  if (xp >= 3600) return 14;
  if (xp >= 3200) return 13;
  if (xp >= 2800) return 12;
  if (xp >= 2400) return 11;
  if (xp >= 2100) return 10;
  if (xp >= 1800) return 9;
  if (xp >= 1500) return 8;
  if (xp >= 1200) return 7;
  if (xp >= 1000) return 6;
  if (xp >= 800) return 5;
  if (xp >= 600) return 4;
  if (xp >= 400) return 3;
  if (xp >= 200) return 2;
  return 1;
}

export function getXpForLevel(level: number): number {
  const thresholds: Record<number, number> = {
    1: 0, 2: 200, 3: 400, 4: 600, 5: 800, 6: 1000,
    7: 1200, 8: 1500, 9: 1800, 10: 2100, 11: 2400,
    12: 2800, 13: 3200, 14: 3600, 15: 4000, 16: 4500, 17: 5000,
  };
  return thresholds[level] || 0;
}

export function getXpForNextLevel(level: number): number {
  if (level >= 17) return 5000;
  return getXpForLevel(level + 1);
}
