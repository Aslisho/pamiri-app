import { getSaved } from "@/lib/storage";
// UI translations for Russian (ru), Shughni (sgh), Tajik (tj) and English (en)
// Shughni translations provided by native speakers
// Russian is the default/fallback language

export type UILanguage = "ru" | "sgh" | "tj" | "en";

const translations = {
  // ── Navigation (BottomNav) ──────────────────────────────────────
  "nav.home": { ru: "Главная", sgh: "Pêroyak", tj: "Асосӣ", en: "Home" },
  "nav.learn": { ru: "Учить", sgh: "Ẋeydo", tj: "Омӯзиш", en: "Learn" },
  "nav.words": { ru: "Слова", sgh: "", tj: "Калимаҳо", en: "Words" },
  "nav.add": { ru: "Добавить", sgh: "Naw", tj: "Илова", en: "Add" },
  "nav.dictionary": { ru: "Словарь", sgh: "Luɣat", tj: "Луғат", en: "Dictionary" },
  "nav.ranks": { ru: "Рейтинг", sgh: "Fāmchin", tj: "Рейтинг", en: "Ranking" },
  "nav.games": { ru: "Игры", sgh: "", tj: "Бозиҳо", en: "Games" },
  "nav.profile": { ru: "Профиль", sgh: "Wuz", tj: "Профил", en: "Me" },

  // ── Home page ───────────────────────────────────────────────────
  "home.welcome": { ru: "Добро пожаловать", sgh: "Salōmolek!", tj: "Хуш омадед", en: "Welcome" },
  "home.subtitle": { ru: "Давайте учить шугнанский", sgh: "Vet Khughnoni khoyam", tj: "Биёед забони шуғнонӣро омӯзем", en: "Let's learn Shugni" },
  "home.streak": { ru: "Серия дней", sgh: "Cōndum ruz", tj: "Силсилаи рӯзҳо", en: "Day streak" },
  "home.learned": { ru: "Изучено", sgh: "Kheyjen", tj: "Омӯхта шуд", en: "Learned" },
  "home.rank": { ru: "Ранг", sgh: "Zurê", tj: "Рутба", en: "Rank" },
  "home.wordOfDay": { ru: "Слово дня", sgh: "Nurinj kalimā", tj: "Калимаи рӯз", en: "Word of the day" },
  "home.tapToFlip": { ru: "Нажмите, чтобы увидеть перевод", sgh: "Žaqet, lākin tarjumā winet", tj: "Барои дидани тарҷума пахш кунед", en: "Tap to see the translation" },
  "home.startLesson": { ru: "Начать урок", sgh: "Sar kenām", tj: "Дарсро оғоз кунед", en: "Start lesson" },
  "home.level": { ru: "Уровень", sgh: "Uroven", tj: "Сатҳ", en: "Level" },
  "home.xpToLevel": { ru: "XP до уровня", sgh: "XP ga reδj", tj: "XP то сатҳи", en: "XP to level" },
  "home.nextLesson": { ru: "Следующий урок", sgh: "Tar pêro ẋêydo", tj: "Дарси навбатӣ", en: "Next lesson" },
  "home.dailyGoal": { ru: "Цель на день", sgh: "Cōndum hisob", tj: "Ҳадафи рӯзона", en: "Daily goal" },
  "home.nextUnlock": { ru: "Следующий: ", sgh: "Yega", tj: "Баъдӣ: ", en: "Next: " },
  "home.atLevel": { ru: "на уровне", sgh: "Urovente", tj: "дар сатҳи", en: "at level" },

  // ── Dictionary page ─────────────────────────────────────────────
  "dict.title": { ru: "Словарь", sgh: "Luɣat", tj: "Луғат", en: "Dictionary" },
  "dict.search": { ru: "Поиск...", sgh: "Ẋikido", tj: "Ҷустуҷӯ...", en: "Search..." },
  "dict.all": { ru: "Все", sgh: "Fukaϑ", tj: "Ҳама", en: "All" },
  "dict.noWords": { ru: "Слова не найдены", sgh: "Def kalimāenum nāvêrud", tj: "Калимае ёфт нашуд", en: "No words found" },
  "dict.needLevel": { ru: "Нужен уровень", sgh: "Darkor uroven", tj: "Сатҳи зарурӣ", en: "Needs level" },
  "dict.latin": { ru: "Латиница", sgh: "Latincê", tj: "Лотинӣ", en: "Latin" },
  "dict.cyrillic": { ru: "Кириллица", sgh: "Kirilcê", tj: "Кириллӣ", en: "Cyrillic" },
  "dict.source": { ru: "Источник", sgh: "Jōydod", tj: "Манбаъ", en: "Source" },
  "dict.sourceCommunity": { ru: "сообщество", sgh: "Jamoat", tj: "ҷомеа", en: "community" },
  "dict.sourceZarubin": { ru: "Зарубин", sgh: "Zarubin", tj: "Зарубин", en: "Zarubin" },
  "dict.sourceDictionary": { ru: "словарь", sgh: "Luɣat", tj: "луғат", en: "dictionary" },
  "dict.suggestCorrection": { ru: "Предложить исправление", sgh: "Rost chido", tj: "Пешниҳоди ислоҳ", en: "Suggest a correction" },
  "dict.yourVariant": { ru: "Ваш вариант:", sgh: "Tama muslat", tj: "Варианти шумо:", en: "Your version:" },
  "dict.submit": { ru: "Отправить", sgh: "Bēkhto", tj: "Фиристодан", en: "Send" },
  "dict.correctionSent": { ru: "Исправление отправлено! +5 XP", sgh: "Tama muslat bokhchak sut! +5 XP", tj: "Ислоҳ фиристода шуд! +5 XP", en: "Correction sent! +5 XP" },
  "dict.suggestions": { ru: "Предложения", sgh: "Muslat", tj: "Пешниҳодҳо", en: "Suggestions" },
  "dict.tajik": { ru: "Тадж.", sgh: "Toj", tj: "Тоҷ.", en: "Taj." },

  // ── Learn page ──────────────────────────────────────────────────
  "learn.title": { ru: "Выберите категорию", sgh: "Kategoriya zet", tj: "Категорияро интихоб кунед", en: "Choose a topic" },
  "learn.subtitle": { ru: "Проверьте свои знания", sgh: "Xu famchin chiset", tj: "Дониши худро санҷед", en: "Test what you know" },
  "learn.words": { ru: "слов", sgh: "kalimā", tj: "калима", en: "words" },
  "learn.match": { ru: "Матч", sgh: "Monande", tj: "Мувофиқат", en: "Match" },
  "learn.test": { ru: "Тест", sgh: "Imtihun", tj: "Санҷиш", en: "Test" },
  "learn.fewWords": { ru: "мало слов", sgh: "Kam kalimā", tj: "калимаи кам", en: "few words" },
  "learn.lvl": { ru: "Ур.", sgh: "Uroven", tj: "Сатҳ.", en: "Lv." },
  "learn.back": { ru: "Назад", sgh: "Tar zibo", tj: "Бозгашт", en: "Back" },
  "learn.whatMeans": { ru: "Что означает?", sgh: "De mane chiz?", tj: "Чӣ маъно дорад?", en: "What does it mean?" },
  "learn.finish": { ru: "Завершить", sgh: "Tayor", tj: "Хатм кунед", en: "Finish" },
  "learn.next": { ru: "Далее", sgh: "Iga", tj: "Баъдӣ", en: "Next" },
  "learn.correct": { ru: "правильно", sgh: "Rost", tj: "дуруст", en: "correct" },
  "learn.xpEarned": { ru: "Получено XP", sgh: "Zokhchin XP", tj: "XP гирифта шуд", en: "XP earned" },
  "learn.newLevel": { ru: "Новый уровень!", sgh: "Naw maqům!", tj: "Сатҳи нав!", en: "New level!" },
  "learn.newCategories": { ru: "Открыты новые категории:", sgh: "Naw soxt yet sut:", tj: "Категорияҳои нав кушода шуданд:", en: "New topics unlocked:" },
  "learn.newBadges": { ru: "Новые значки:", sgh: "Naw niẋůnen:", tj: "Нишонаҳои нав:", en: "New badges:" },
  "learn.categories": { ru: "Категории", sgh: "Namud", tj: "Категорияҳо", en: "Topics" },
  "learn.retry": { ru: "Ещё раз", sgh: "Ipithga", tj: "Бори дигар", en: "Try again" },
  "learn.round": { ru: "Раунд", sgh: "Raund", tj: "Давра", en: "Round" },
  "learn.matchInstruction": { ru: "Нажмите слово слева, затем его перевод справа", sgh: "Kalimāte az chap žaget, bād we tarjimā az xez", tj: "Калимаи чапро пахш кунед, сипас тарҷумаи ростро", en: "Tap a word on the left, then its translation on the right" },
  "learn.pairs": { ru: "пар", sgh: "Juft", tj: "ҷуфт", en: "pairs" },

  // ── Add page ────────────────────────────────────────────────────
  "add.addWord": { ru: "Добавить слово", sgh: "Kalimā jamet", tj: "Илова кардани калима", en: "Add a word" },
  "add.reviewWords": { ru: "Проверить слова", sgh: "Kalimaen rostê chiẋto", tj: "Баррасии калимаҳо", en: "Check words" },
  "add.addSubtitle": { ru: "Поделитесь словом, которое вы знаете", sgh: "Arčidom kalimā ca fāmet nivišet", tj: "Калимаеро, ки медонед, мубодила кунед", en: "Share a word you know" },
  "add.reviewSubtitle": { ru: "Помогите сообществу проверить новые слова", sgh: "Jamoatard yordam kinet naw kalimāen čiẋto", tj: "Ба ҷомеа дар санҷидани калимаҳои нав кӯмак кунед", en: "Help the community check new words" },
  "add.tabAdd": { ru: "Добавить", sgh: "Naw", tj: "Илова", en: "Add" },
  "add.tabReview": { ru: "Проверить", sgh: "Čiẋto", tj: "Баррасӣ", en: "Check" },
  "add.pamiriLatin": { ru: "Шугнанский (латиница)", sgh: "Шугнанский (латиница)", tj: "Шуғнонӣ (лотинӣ)", en: "Shugni (Latin)" },
  "add.pamiriCyrillic": { ru: "Шугнанский (кириллица)", sgh: "Шугнанский (кириллица)", tj: "Шуғнонӣ (кириллӣ)", en: "Shugni (Cyrillic)" },
  "add.english": { ru: "Английский", sgh: "Anglise", tj: "Англисӣ", en: "English" },
  "add.russian": { ru: "Русский", sgh: "Ruse", tj: "Русӣ", en: "Russian" },
  "add.tajik": { ru: "Таджикский", sgh: "Tojike", tj: "Тоҷикӣ", en: "Tajik" },
  "add.category": { ru: "Категория", sgh: "Kategoriya", tj: "Категория", en: "Topic" },
  "add.selectCategory": { ru: "Выберите категорию", sgh: "Kategoriya zet", tj: "Категорияро интихоб кунед", en: "Choose a topic" },
  "add.preview": { ru: "Предпросмотр", sgh: "Pero Čiẋto", tj: "Пешнамоиш", en: "Preview" },
  "add.submit": { ru: "Отправить", sgh: "Bēkhto", tj: "Фиристодан", en: "Send" },
  "add.xpOnApproval": { ru: "+50 XP после одобрения", sgh: "+50 XP", tj: "+50 XP пас аз тасдиқ", en: "+50 XP once approved" },
  "add.thanks": { ru: "Спасибо!", sgh: "Quluɣ!", tj: "Ташаккур!", en: "Thank you!" },
  "add.sentForReview": { ru: "Ваше слово отправлено на проверку сообществу", sgh: "Tamā kalimāta jamoat proverka kiẋt", tj: "Калимаи шумо барои баррасии ҷомеа фиристода шуд", en: "Your word was sent to the community for checking" },
  "add.error": { ru: "Что-то пошло не так", sgh: "Archizca xato sut", tj: "Чизе хато рафт", en: "Something went wrong" },
  "add.noWordsToReview": { ru: "Нет слов для проверки", sgh: "Kalimā nist", tj: "Калимае барои баррасӣ нест", en: "No words to check" },
  "add.comeBackLater": { ru: "Пока никто не добавил новых слов. Вернитесь позже!", sgh: "Gali ichāy kalimā nanivišč. Taredira vo yadet!", tj: "Ҳоло ҳеҷ кас калимаи нав илова накардааст. Баъдтар баргардед!", en: "Nobody has added new words yet. Come back later!" },
  "add.allReviewed": { ru: "Всё проверено!", sgh: "Fukaϑ čuẋčin!", tj: "Ҳама баррасӣ шуд!", en: "All checked!" },
  "add.wordsWaiting": { ru: "слов ждут проверки", sgh: "Kalimāta čisen", tj: "калима интизор аст", en: "words waiting to be checked" },
  "add.isCorrect": { ru: "Это слово верное на шугнанском?", sgh: "Ik yam kalimā pomerite rosto?", tj: "Оё ин калима дар забони шуғнонӣ дуруст аст?", en: "Is this word right in Shugni?" },
  "add.incorrect": { ru: "Неверно", sgh: "Ɣalat", tj: "Нодуруст", en: "Wrong" },
  "add.correct": { ru: "Верно", sgh: "Rost", tj: "Дуруст", en: "Right" },
  "add.xpPerReview": { ru: "XP, если сообщество решит так же, как вы. Не уверены — жмите «Не знаю»", sgh: "", tj: "XP, агар ҷамоа мисли шумо қарор диҳад. Агар боварӣ надоред — «Намедонам»-ро пахш кунед", en: "XP if the community decides the same as you. Not sure? Tap “I don't know”" },
  "add.xpEarned": { ru: "XP заработано", sgh: "XP jam čud", tj: "XP гирифта шуд", en: "XP earned" },
  "add.voteRecorded": { ru: "Голос записан! У слова теперь {n} голосов", sgh: "Tama awoz qabul sut! Me kalimāyand šič {n} awoz!", tj: "Овоз сабт шуд! Ҳоло калима {n} овоз дорад", en: "Vote counted! The word now has {n} votes" },
  "add.sessionSummary": { ru: "Вы проверили {x} слов. {y} из них близки к одобрению!", sgh: "Tamet {x} kalimā cuẋt. {y} qarib sic qabul chidard!", tj: "Шумо {x} калима баррасӣ кардед. {y} аз онҳо ба тасдиқ наздиканд!", en: "You checked {x} words. {y} of them are close to approval!" },
  "add.skip": { ru: "Не знаю — пропустить", sgh: "", tj: "Намедонам — гузаштан", en: "I don't know, skip" },
  "add.markReady": { ru: "Добавить в словарь", sgh: "Ar luɣat patewdo", tj: "Ба луғат илова кунед", en: "Add to the dictionary" },

  // ── Profile page ────────────────────────────────────────────────
  "profile.level": { ru: "Уровень", sgh: "Uroven", tj: "Сатҳ", en: "Level" },
  "profile.moderator": { ru: "Модератор", sgh: "Moderator", tj: "Модератор", en: "Moderator" },
  "profile.totalXp": { ru: "Всего XP", sgh: "Hama XP", tj: "Ҳамаи XP", en: "Total XP" },
  "profile.streak": { ru: "Серия", sgh: "Pes yakdigarath", tj: "Силсила", en: "Streak" },
  "profile.maxStreak": { ru: "Макс. серия", sgh: "Sar daroz", tj: "Ҳадди аксар. силсила", en: "Best streak" },
  "profile.learned": { ru: "Изучено", sgh: "Kheyjen", tj: "Омӯхта шуд", en: "Learned" },
  "profile.contributed": { ru: "Добавлено", sgh: "Yast", tj: "Илова карда шуд", en: "Added" },
  "profile.rank": { ru: "Ранг", sgh: "Zurê", tj: "Рутба", en: "Rank" },
  "profile.badges": { ru: "Значки", sgh: "Značoken", tj: "Нишонаҳо", en: "Badges" },
  "profile.script": { ru: "Шугнанское письмо", sgh: "Khati Pamiri", tj: "Хати шуғнонӣ", en: "Shugni script" },
  "profile.latin": { ru: "Латиница", sgh: "Latincê", tj: "Лотинӣ", en: "Latin" },
  "profile.cyrillic": { ru: "Кириллица", sgh: "Kirilcê", tj: "Кириллӣ", en: "Cyrillic" },
  "profile.recentActions": { ru: "Последние действия", sgh: "Korhoi Oxar", tj: "Амалҳои охирин", en: "Recent activity" },
  "profile.logout": { ru: "Выйти", sgh: "Nakhtidō", tj: "Баромадан", en: "Log out" },

  // ── Ranks page ──────────────────────────────────────────────────
  "ranks.title": { ru: "Лучшие ученики", sgh: "Sarvari Kheyjenon", tj: "Беҳтарин донишҷӯён", en: "Top learners" },
  "ranks.subtitle": { ru: "Таблица лидеров", sgh: "Jadwali Peshgamon", tj: "Ҷадвали пешсафон", en: "Leaderboard" },
  "ranks.noParticipants": { ru: "Пока нет участников", sgh: "Hali Ishtirokchinest", tj: "Ҳоло иштирокчие нест", en: "No one here yet" },
  "ranks.you": { ru: "(вы)", sgh: "(Wuz)", tj: "(шумо)", en: "(you)" },
  "ranks.level": { ru: "Уровень", sgh: "Uroven", tj: "Сатҳ", en: "Level" },
  "ranks.days": { ru: "дн.", sgh: "ruz", tj: "рӯз", en: "d" },
  // sgh left empty: shown in Russian until a native speaker adds the Shughni text
  "ranks.more": { ru: "Показать ещё", sgh: "", tj: "Боз нишон додан", en: "Show more" },
  "ranks.yourPlace": { ru: "Ваше место", sgh: "", tj: "Ҷои шумо", en: "Your place" },
  "ranks.learners": { ru: "участников", sgh: "", tj: "иштирокчӣ", en: "learners" },
  "ranks.error": { ru: "Не удалось загрузить рейтинг", sgh: "", tj: "Рейтинг бор нашуд", en: "Couldn't load the ranking" },
  "ranks.retry": { ru: "Повторить", sgh: "", tj: "Аз нав", en: "Try again" },

  // ── Feedback / support (sgh empty: shown in Russian until a native speaker adds it) ──
  "feedback.button": { ru: "Сообщить о проблеме или идее", sgh: "", tj: "Дар бораи мушкил ё ғоя нависед", en: "Report a problem or an idea" },
  "feedback.loginHelp": { ru: "Не получается войти? Напишите нам", sgh: "", tj: "Ворид шуда наметавонед? Ба мо нависед", en: "Can't log in? Write to us" },
  "feedback.title": { ru: "Напишите нам", sgh: "", tj: "Ба мо нависед", en: "Write to us" },
  "feedback.subtitle": { ru: "Нашли ошибку, неверное слово или есть идея? Мы читаем каждое сообщение.", sgh: "", tj: "Хато, калимаи нодуруст ё ғоя доред? Мо ҳар паёмро мехонем.", en: "Found a bug, a wrong word, or have an idea? We read every message." },
  "feedback.typeProblem": { ru: "Ошибка", sgh: "", tj: "Хато", en: "Bug" },
  "feedback.typeIdea": { ru: "Идея", sgh: "", tj: "Ғоя", en: "Idea" },
  "feedback.typeWord": { ru: "Слово", sgh: "", tj: "Калима", en: "Word" },
  "feedback.placeholder": { ru: "Опишите, что случилось или что улучшить…", sgh: "", tj: "Нависед, чӣ шуд ё чиро беҳтар кунем…", en: "Describe what happened or what to improve…" },
  "feedback.contact": { ru: "Телеграм или email для ответа (необязательно)", sgh: "", tj: "Телеграм ё email барои ҷавоб (ихтиёрӣ)", en: "Telegram or email for a reply (optional)" },
  "feedback.send": { ru: "Отправить", sgh: "", tj: "Фиристодан", en: "Send" },
  "feedback.thanks": { ru: "Спасибо! Сообщение отправлено.", sgh: "", tj: "Ташаккур! Паём фиристода шуд.", en: "Thanks! Message sent." },
  "feedback.error": { ru: "Не удалось отправить. Попробуйте ещё раз.", sgh: "", tj: "Фиристода нашуд. Боз кӯшиш кунед.", en: "Couldn't send. Try again." },

  // ── Language toggle ─────────────────────────────────────────────
  "lang.ru": { ru: "РУ", sgh: "RU", tj: "РУ", en: "RU" },
  "lang.sgh": { ru: "ШУГ", sgh: "SHU", tj: "ШУГ", en: "SHU" },
  "lang.tj": { ru: "ТОҶ", sgh: "TOJ", tj: "ТОҶ", en: "TOJ" },
  "lang.en": { ru: "EN", sgh: "EN", tj: "EN", en: "EN" },
  // ── New version ready (installed app) ───────────────────────────
  "update.ready": { ru: "Вышла новая версия Deve", sgh: "", tj: "Версияи нави Deve омода аст", en: "A new version of Deve is ready" },
  "update.button": { ru: "Обновить", sgh: "", tj: "Навсозӣ", en: "Update" },
  "net.offline": { ru: "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.", sgh: "", tj: "Пайвастшавӣ ба сервер нест. Интернетро санҷед ва боз кӯшиш кунед.", en: "Can't reach Deve. Check your internet and try again." },
  "net.offlineBar": { ru: "Нет интернета", sgh: "", tj: "Интернет нест", en: "You're offline" },
  "net.reconnecting": { ru: "Нет связи. Пробуем снова…", sgh: "", tj: "Пайвастшавӣ нест. Боз кӯшиш мекунем…", en: "No connection. Trying again…" },
  "net.retry": { ru: "Попробовать снова", sgh: "", tj: "Боз кӯшиш кунед", en: "Try again" },
} as const;

export type TranslationKey = keyof typeof translations;

/** The saved interface language, for code outside React (toasts, helpers) */
export function savedLang(): UILanguage {
  try {
    const s = getSaved("deve-ui-lang");
    return s === "sgh" || s === "tj" || s === "en" ? s : "ru";
  } catch {
    return "ru";
  }
}

/** Russian or English text for strings that are not in the table above (Shughni and Tajik show Russian) */
export function pick(lang: UILanguage, ru: string, en: string): string {
  return lang === "en" ? en : ru;
}

/** The screen language right now. LanguageProvider sets it on every render. */
let activeLang: UILanguage = savedLang();
export function setActiveLang(lang: UILanguage) {
  activeLang = lang;
}
export function activeLanguage(): UILanguage {
  return activeLang;
}
export function isEnglish(): boolean {
  return activeLang === "en";
}

/** Inline text in the current screen language: tr("Русский", "English") */
export function tr(ru: string, en: string): string {
  return activeLang === "en" ? en : ru;
}

export function t(key: TranslationKey, lang: UILanguage): string {
  const entry = translations[key];
  if (!entry) return key;
  return (entry as Record<string, string>)[lang] || entry.ru;
}
