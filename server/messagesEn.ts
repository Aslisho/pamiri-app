import type { Request, Response, NextFunction } from "express";

/**
 * English for the messages the API sends back to people. The app asks for
 * English with the header "X-Deve-Lang: en"; every other request gets the
 * Russian text exactly as before.
 */
export const MESSAGES_EN: Record<string, string> = {
  "Аккаунт не защищён паролем": "This account has no password",
  "Введите имя пользователя / email и пароль": "Enter your username or email and password",
  "Введите корректный email": "Enter a valid email",
  "Версия не найдена": "Version not found",
  "Выбирать написание могут носители и те, кто понимает шугнанский. Отметьте это в профиле 🙂": "Native speakers and those who understand Shugni can pick spellings. Mark it in your profile 🙂",
  "Голосование по этому исправлению уже закончено": "Voting on this correction has already ended",
  "Голосование по этому слову закончено": "Voting on this word has ended",
  "Доступ запрещён": "Access denied",
  "За себя поручиться нельзя 🙂": "You can't vouch for yourself 🙂",
  "Запрос с другого сайта отклонён": "Request from another site was refused",
  "Заявки нет": "No request",
  "Игра не найдена. Начните заново.": "Game not found. Start again.",
  "Имя пользователя уже занято": "That username is taken",
  "К этому аккаунту не привязан email": "No email is linked to this account",
  "Комментарий не найден": "Comment not found",
  "Комментарий слишком длинный (до 500 знаков)": "The comment is too long (up to 500 characters)",
  "Можно удалить только свой комментарий": "You can only delete your own comment",
  "Напишите комментарий": "Write a comment",
  "Напишите пару слов о себе": "Write a few words about yourself",
  "Напишите хотя бы пару слов": "Write at least a few words",
  "Неверные данные для входа": "Wrong username or password",
  "Неверный или истёкший код сброса": "The reset code is wrong or has expired",
  "Неверный текущий пароль": "The current password is wrong",
  "Неизвестное решение": "Unknown decision",
  "Некорректные настройки": "Invalid settings",
  "Нельзя голосовать за своё исправление": "You can't vote on your own correction",
  "Нельзя голосовать за своё слово": "You can't vote on your own word",
  "Неподдерживаемый адрес уведомлений": "Unsupported notification address",
  "Нет такого пользователя": "No such user",
  "Нет устройств для уведомлений": "No devices for notifications",
  "Новый пароль должен содержать минимум 6 символов": "The new password needs at least 6 characters",
  "Пароль слишком длинный": "The password is too long",
  "Пока экспертов принимает модератор": "For now a moderator accepts experts",
  "Попробуйте позже": "Try again later",
  "Пройдите хотя бы один урок, чтобы голосовать": "Do at least one lesson to vote",
  "Пройдите хотя бы один урок, чтобы голосовать за слова": "Do at least one lesson to vote on words",
  "Сервис email не настроен. Обратитесь к администратору.": "Email isn't set up. Contact the administrator.",
  "Слишком много исправлений за час. Попробуйте позже.": "Too many corrections in an hour. Try again later.",
  "Слишком много комментариев за час. Попробуйте позже.": "Too many comments in an hour. Try again later.",
  "Слишком много неверных попыток для этого аккаунта. Попробуйте через 15 минут.": "Too many wrong tries for this account. Try again in 15 minutes.",
  "Слишком много попыток. Попробуйте позже.": "Too many tries. Try again later.",
  "Слишком много регистраций. Попробуйте позже.": "Too many sign-ups. Try again later.",
  "Слишком много слов за час. Попробуйте позже.": "Too many words in an hour. Try again later.",
  "Слишком много сообщений. Попробуйте через несколько минут.": "Too many messages. Try again in a few minutes.",
  "Слово не найдено": "Word not found",
  "Сообщение слишком длинное": "The message is too long",
  "Такого написания нет": "No such spelling",
  "Такое слово уже есть в словаре или на проверке": "This word is already in the dictionary or in review",
  "Только для экспертов": "Experts only",
  "Только эмодзи, например 🍞": "Emoji only, for example 🍞",
  "Требуется авторизация": "Please log in",
  "Укажите имя пользователя": "Enter a username",
  "Это слово не из текущего урока. Начните урок заново.": "This word isn't from the current lesson. Start the lesson again.",
  "Это слово не приняли, исправить его нельзя": "This word wasn't accepted, so it can't be corrected",
  "Этот email уже используется": "This email is already in use",
  // Form checks (shared/schema.ts)
  "Имя пользователя: минимум 3 символа": "Username: at least 3 characters",
  "Имя пользователя: максимум 32 символа": "Username: at most 32 characters",
  "Имя пользователя: только латинские буквы, цифры и _ . -": "Username: only Latin letters, numbers and _ . -",
  "Введите имя": "Enter a name",
  "Имя: максимум 50 символов": "Name: at most 50 characters",
  "Пароль должен содержать минимум 6 символов": "The password needs at least 6 characters",
  "Слишком длинный текст": "The text is too long",
  "Введите слово": "Enter a word",
  "Введите перевод на английский": "Enter the English translation",
  "Введите перевод на русский": "Enter the Russian translation",
  "Выберите категорию": "Choose a topic",
  // security.ts
  "Ошибка валидации": "Invalid data",
  "Некорректный запрос": "Bad request",
  "Внутренняя ошибка сервера": "Server error",
};

/** Swap a Russian error or message for English when the app asked for English */
export function englishMessages(req: Request, res: Response, next: NextFunction) {
  if (req.get("x-deve-lang") !== "en") return next();
  const json = res.json.bind(res);
  res.json = (body?: unknown) => {
    if (body && typeof body === "object" && !Array.isArray(body)) {
      const b = body as Record<string, unknown>;
      const out: Record<string, unknown> = { ...b };
      for (const key of ["error", "message"]) {
        const v = b[key];
        if (typeof v === "string" && MESSAGES_EN[v]) out[key] = MESSAGES_EN[v];
      }
      return json(out);
    }
    return json(body);
  };
  next();
}
