// One-time fill of missing Tajik meanings (asked for by the owner on 8 Dec 2026:
// "add tajik language to all the words").
//
// The starting words already have Tajik. Community words added in the app often
// came without it. These Tajik meanings were translated from each word's Russian
// and English meaning; the Shugni text is never touched. The owner spot-checks
// the list, and anyone can still correct a meaning on the "Слова" page.
//
// Safe by design:
//  - a word is changed only when its Russian meaning still matches and its Tajik
//    is empty (or, for one word, the placeholder text listed under `replace`);
//  - the word's main version in word_versions gets the same Tajik, if empty;
//  - the SQLite database is copied first (/data/deve-before-tajik-<date>.db);
//  - each batch runs once (app_settings flags tajik_fill_v1, tajik_fill_v2).
//
// Words added later get Tajik automatically: see autoTajik.ts.

import { existsSync } from "fs";
import { dirname, join } from "path";
import { storage } from "./storage";

interface Fill { id: number; russian: string; tajik: string; replace?: string }

/** First batch (8 Dec 2026), flag tajik_fill_v1 */
export const TAJIK_FILL: Fill[] = [
  {"id": 225, "russian": "Одежда", "tajik": "либос"},
  {"id": 226, "russian": "Дорога/путь", "tajik": "роҳ"},
  {"id": 227, "russian": "Ночь/вечер", "tajik": "шаб; бегоҳ"},
  {"id": 235, "russian": "Палец", "tajik": "ангушт", "replace": "Хз"},
  {"id": 257, "russian": "Носки", "tajik": "ҷуроб"},
  {"id": 258, "russian": "Кувалда", "tajik": "путк"},
  {"id": 274, "russian": "Скирда", "tajik": "ғарам"},
  {"id": 280, "russian": "Пошли, поехали", "tajik": "рафтем; биёед равем"},
  {"id": 282, "russian": "Птица", "tajik": "парранда"},
  {"id": 283, "russian": "Морковь", "tajik": "сабзӣ"},
  {"id": 285, "russian": "Палец", "tajik": "ангушт"},
  {"id": 289, "russian": "Праздник", "tajik": "ид; ҷашн"},
  {"id": 290, "russian": "Запрещенный/поганый/греховный", "tajik": "ҳаром"},
  {"id": 291, "russian": "Мотив/напев/мелодия", "tajik": "оҳанг; мақом"},
  {"id": 292, "russian": "Удивление", "tajik": "ҳайрат; тааҷҷуб"},
  {"id": 293, "russian": "Легко", "tajik": "осон"},
  {"id": 294, "russian": "Кость", "tajik": "устухон"},
  {"id": 295, "russian": "Разрушенный", "tajik": "вайрон"},
  {"id": 296, "russian": "Слепой", "tajik": "кӯр"},
  {"id": 298, "russian": "Губы", "tajik": "лабҳо"},
  {"id": 301, "russian": "Картина,Фото", "tajik": "сурат; акс"},
  {"id": 303, "russian": "Синий", "tajik": "кабуд"},
  {"id": 304, "russian": "Коричневый", "tajik": "қаҳваранг"},
  {"id": 305, "russian": "Солнце", "tajik": "офтоб; хуршед"},
  {"id": 306, "russian": "Послезавтра", "tajik": "пасфардо"},
  {"id": 307, "russian": "Позавчера", "tajik": "парерӯз"},
  {"id": 308, "russian": "Вчера", "tajik": "дирӯз"},
  {"id": 324, "russian": "Дети", "tajik": "кӯдакон; бачаҳо"},
  {"id": 325, "russian": "Куда", "tajik": "ба куҷо"},
  {"id": 326, "russian": "Кошка", "tajik": "гурба"},
  {"id": 358, "russian": "Слеза", "tajik": "ашк"},
  {"id": 359, "russian": "Жена", "tajik": "зан; ҳамсар"},
  {"id": 360, "russian": "Муж", "tajik": "шавҳар"},
  {"id": 361, "russian": "Она", "tajik": "ӯ"},
  {"id": 362, "russian": "Он", "tajik": "ӯ"},
  {"id": 363, "russian": "Маленький", "tajik": "хурд"},
  {"id": 364, "russian": "Дождь", "tajik": "борон"},
  {"id": 388, "russian": "Пёс", "tajik": "саг"},
  {"id": 389, "russian": "Собака, сука", "tajik": "саги мода"},
  {"id": 402, "russian": "Ложь", "tajik": "дурӯғ"},
  {"id": 403, "russian": "Баран", "tajik": "гӯсфанд; қӯчқор"},
  {"id": 405, "russian": "Серпантин", "tajik": "роҳи печдарпеч"},
  {"id": 406, "russian": "Ножницы", "tajik": "қайчӣ"},
  {"id": 409, "russian": "Старший", "tajik": "калонӣ; калонтар"},
  {"id": 410, "russian": "Чай", "tajik": "чой"},
  {"id": 424, "russian": "Да иди ты/Отстань", "tajik": "гум шав; маро ором гузор"},
  {"id": 426, "russian": "Собака", "tajik": "саг"},
  {"id": 492, "russian": "Лето", "tajik": "тобистон"},
  {"id": 494, "russian": "Бровь", "tajik": "абрӯ"},
  {"id": 495, "russian": "Холодно", "tajik": "хунук"},
  {"id": 496, "russian": "Заходи", "tajik": "даро; дароед"},
  {"id": 497, "russian": "Откуда ты?", "tajik": "Ту аз куҷоӣ?"},
  {"id": 498, "russian": "Карман", "tajik": "киса"},
  {"id": 499, "russian": "Камень", "tajik": "санг"},
  {"id": 500, "russian": "Купить", "tajik": "харидан"},
  {"id": 501, "russian": "Взять", "tajik": "гирифтан"},
  {"id": 502, "russian": "Звать/звонить", "tajik": "ҷеғ задан; занг задан"},
  {"id": 503, "russian": "Еда", "tajik": "хӯрок"},
  {"id": 506, "russian": "Корридор", "tajik": "долон"},
  {"id": 507, "russian": "Баран", "tajik": "гӯсфанд; қӯчқор"},
  {"id": 508, "russian": "Тёлка", "tajik": "ғунаҷин"},
  {"id": 509, "russian": "Девушка", "tajik": "духтар"},
  {"id": 510, "russian": "Парень", "tajik": "ҷавон; писар"},
  {"id": 511, "russian": "Сидеть", "tajik": "нишастан"},
  {"id": 512, "russian": "Читать", "tajik": "хондан"},
  {"id": 513, "russian": "Смотреть", "tajik": "нигоҳ кардан; тамошо кардан"},
  {"id": 514, "russian": "Слышать", "tajik": "шунидан"},
  {"id": 515, "russian": "Слушать", "tajik": "гӯш кардан"},
  {"id": 516, "russian": "Жить", "tajik": "зиндагӣ кардан"}
];

/** Second batch: words added on 8-9 Dec before automatic translation (flag tajik_fill_v2) */
export const TAJIK_FILL_V2: Fill[] = [
  {"id": 517, "russian": "Обязательно", "tajik": "ҳатман; албатта"},
  {"id": 518, "russian": "Падишах, император", "tajik": "подшоҳ"},
  {"id": 519, "russian": "Неправильно", "tajik": "нодуруст; ғалат"},
  {"id": 520, "russian": "Много, очень", "tajik": "бисёр; хеле"},
  {"id": 521, "russian": "Мост", "tajik": "пул; кӯпрук"},
  {"id": 522, "russian": "Надень", "tajik": "пӯш"},
  {"id": 523, "russian": "Обезьяна", "tajik": "маймун"},
  {"id": 524, "russian": "Ложка", "tajik": "қошуқ"},
  {"id": 525, "russian": "Денег нет", "tajik": "пул нест"},
  {"id": 526, "russian": "Ширчой", "tajik": "ширчой"},
  {"id": 527, "russian": "бабочка", "tajik": "шапарак"},
  {"id": 529, "russian": "Рассказ", "tajik": "қисса; ҳикоя"},
  {"id": 530, "russian": "волчица", "tajik": "гурги мода"},
  {"id": 531, "russian": "Мало", "tajik": "кам"},
  {"id": 532, "russian": "Мозг", "tajik": "мағз"},
  {"id": 533, "russian": "Яйцо", "tajik": "тухм"},
  {"id": 534, "russian": "Ветка", "tajik": "шох"},
  {"id": 535, "russian": "Жвачка", "tajik": "сақич"},
  {"id": 536, "russian": "Стена", "tajik": "девор"},
  {"id": 537, "russian": "Заяц", "tajik": "харгӯш"},
  {"id": 538, "russian": "Клянись", "tajik": "қасам хӯр"},
  {"id": 540, "russian": "Груша", "tajik": "нок"},
  {"id": 541, "russian": "Двор", "tajik": "ҳавлӣ"},
  {"id": 542, "russian": "Зуб", "tajik": "дандон"},
  {"id": 543, "russian": "Живот", "tajik": "шикам"},
  {"id": 544, "russian": "Нога", "tajik": "по"},
  {"id": 545, "russian": "Ноготь", "tajik": "нохун"},
  {"id": 546, "russian": "Волосы", "tajik": "мӯй"},
  {"id": 547, "russian": "Земля", "tajik": "замин"},
  {"id": 548, "russian": "Упал-а", "tajik": "афтод"},
  {"id": 549, "russian": "Сарай", "tajik": "оғил; анбор"},
  {"id": 550, "russian": "Писать", "tajik": "навиштан"},
  {"id": 551, "russian": "Ковёр", "tajik": "қолин"},
  {"id": 552, "russian": "Деньги", "tajik": "пул"},
  {"id": 553, "russian": "Монета", "tajik": "танга"},
  {"id": 554, "russian": "Вкусно", "tajik": "бомаза; болаззат"},
  {"id": 555, "russian": "Сухой", "tajik": "хушк"},
  {"id": 556, "russian": "Пример", "tajik": "мисол"},
  {"id": 557, "russian": "Окно", "tajik": "тиреза"},
  {"id": 558, "russian": "Дверь", "tajik": "дар"},
  {"id": 559, "russian": "Волос", "tajik": "мӯй"},
  {"id": 560, "russian": "Кожа", "tajik": "пӯст"},
  {"id": 561, "russian": "Дрова", "tajik": "ҳезум"},
  {"id": 562, "russian": "Укол-игла", "tajik": "сӯзан; сӯзандору"},
  {"id": 563, "russian": "Лекарство", "tajik": "дору"},
  {"id": 564, "russian": "Абрикосовая каша", "tajik": "шӯлаи зардолу"},
  {"id": 565, "russian": "Обувь", "tajik": "пойафзол"},
  {"id": 566, "russian": "Хлеб", "tajik": "нон"},
  {"id": 567, "russian": "Расставание", "tajik": "ҷудоӣ"},
  {"id": 568, "russian": "Мясо", "tajik": "гӯшт"},
  {"id": 569, "russian": "Прохладно", "tajik": "салқин"},
  {"id": 570, "russian": "Горячий", "tajik": "гарм"},
  {"id": 571, "russian": "Порог", "tajik": "остона"},
  {"id": 572, "russian": "Як", "tajik": "қутос"},
  {"id": 573, "russian": "Носки", "tajik": "ҷуроб"},
  {"id": 574, "russian": "Место", "tajik": "ҷой"},
  {"id": 575, "russian": "Сухофрукты", "tajik": "меваи хушк"},
  {"id": 576, "russian": "Как", "tajik": "чӣ тавр; чӣ хел"},
  {"id": 577, "russian": "Нитка", "tajik": "ришта"},
  {"id": 578, "russian": "Дикий", "tajik": "ваҳшӣ"},
  {"id": 579, "russian": "Нажимать, давить", "tajik": "пахш кардан; фишор додан"},
  {"id": 580, "russian": "Рисовать, тянуть", "tajik": "расм кашидан; кашидан"},
  {"id": 581, "russian": "Искать", "tajik": "ҷустан; кофтан"},
  {"id": 582, "russian": "Находить", "tajik": "ёфтан"},
  {"id": 583, "russian": "Сумасшедший", "tajik": "девона"},
  {"id": 584, "russian": "Крутить", "tajik": "тоб додан; гардондан"},
  {"id": 585, "russian": "Мазать", "tajik": "молидан"}
];

async function backup() {
  const dbPath = process.env.DATABASE_PATH;
  if (!dbPath || process.env.DATABASE_URL) return;
  const file = join(dirname(dbPath), `deve-before-tajik-${new Date().toISOString().slice(0, 10)}.db`);
  if (!existsSync(file)) await storage.sqlRun(`VACUUM INTO '${file.replace(/'/g, "")}'`);
  console.log(`[tajik] copy of the database saved as ${file}`);
}

export async function fillMissingTajik() {
  await runFill("tajik_fill_v1", TAJIK_FILL);
  await runFill("tajik_fill_v2", TAJIK_FILL_V2);
}

async function runFill(FLAG: string, list: Fill[]) {
  try {
    const done = await storage.sqlAll("SELECT value FROM app_settings WHERE key = ?", [FLAG]);
    if (done[0]) return;
    await backup();
    let filled = 0;
    for (const f of list) {
      const rows = await storage.sqlAll("SELECT id, russian, tajik FROM words WHERE id = ?", [f.id]);
      const w = rows[0];
      if (!w || String(w.russian || "").trim() !== f.russian) continue;
      const current = String(w.tajik || "").trim();
      if (current !== "" && current !== (f.replace ?? "")) continue;
      await storage.sqlRun("UPDATE words SET tajik = ? WHERE id = ?", [f.tajik, f.id]);
      await storage.sqlRun(
        "UPDATE word_versions SET tajik = ? WHERE word_id = ? AND status = 'main' AND (tajik IS NULL OR TRIM(tajik) = '' OR tajik = ?)",
        [f.tajik, f.id, f.replace ?? ""]);
      filled++;
    }
    await storage.sqlRun("INSERT INTO app_settings (key, value) VALUES (?, ?)", [FLAG, new Date().toISOString()]);
    console.log(`[tajik] ${FLAG}: filled the Tajik meaning of ${filled} words`);
  } catch (e: any) {
    console.error("[tajik] filling Tajik meanings failed:", e?.message || e);
  }
}
