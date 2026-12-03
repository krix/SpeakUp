/**
 * Sticker-Album – Katalog und Verdienstregeln.
 *
 * Dieses Modul ist bewusst frei von Abhängigkeiten: alle Daten werden als
 * Argumente übergeben. learner.js speichert die gesammelten Sticker im Profil
 * (`profile.stickers`), die Ansicht zeigt sie an.
 *
 * Es gibt zwei Arten:
 *   lesson      – automatisch durch geübte/gemeisterte Wörter eines Kapitels
 *   achievement – automatisch durch Erfolge (Runden, Serie, Punkte, Level …)
 */

/** Stufen pro Kapitel. `min` begrenzt die benötigte Wortzahl nach oben. */
const LESSON_TIERS = [
  { key: "start", icon: "🌱", title: "Erste Schritte", min: 3, mode: "seen" },
  { key: "fleißig", icon: "🔥", title: "Fleißig gelernt", min: 6, mode: "seen" },
  { key: "komplett", icon: "🏆", title: "Kapitel komplett", min: Infinity, mode: "seen" },
  { key: "meister", icon: "👑", title: "Alles gemeistert", min: Infinity, mode: "mastered" },
];

/**
 * Bildpfade der freigestellten Sticker. Die Pfade sind relativ zur index.html,
 * damit die PWA auch unter einem Unterpfad funktioniert. Als Bildformat nutzen
 * wir optimierte WebP-Dateien; die hochauflösenden PNGs bleiben als Originale
 * im selben Ordner.
 */
const LESSON_ART = {
  start: "./assets/stickers/erste-schritte.webp",
  "fleißig": "./assets/stickers/fleissig-gelernt.webp",
  komplett: "./assets/stickers/kapitel-komplett.webp",
  meister: "./assets/stickers/alles-gemeistert.webp",
};

const ACHIEVEMENT_ART = {
  "achievement:first-session": "./assets/stickers/erste-runde.webp",
  "achievement:perfect": "./assets/stickers/fehlerfrei.webp",
  "achievement:daily": "./assets/stickers/tagesziel.webp",
  "achievement:week": "./assets/stickers/wochenserie.webp",
  "achievement:points-100": "./assets/stickers/hundert-geschafft.webp",
  "achievement:level-5": "./assets/stickers/englisch-profi.webp",
  "achievement:correct-50": "./assets/stickers/grosser-wortschatz.webp",
  "achievement:mastered-10": "./assets/stickers/merker-meister.webp",
  "achievement:streak-3": "./assets/stickers/drei-tage-dabei.webp",
  "achievement:sessions-10": "./assets/stickers/zehn-runden.webp",
  "achievement:perfect-5": "./assets/stickers/fuenfmal-fehlerfrei.webp",
  "achievement:points-500": "./assets/stickers/sternenstarter.webp",
  "achievement:level-10": "./assets/stickers/sprachmagier.webp",
  "achievement:correct-100": "./assets/stickers/hundert-treffer.webp",
  "achievement:mastered-25": "./assets/stickers/box-5-profi.webp",
  "achievement:seen-20": "./assets/stickers/fleissige-feder.webp",
  "achievement:mix-5": "./assets/stickers/mix-profi.webp",
};

/** Einmalige Erfolgs-Sticker. `current` wird aus dem Profil berechnet. */
const ACHIEVEMENTS = [
  {
    id: "achievement:first-session",
    icon: "🎬",
    title: "Erste Runde",
    description: "Deine erste Lernrunde abgeschlossen.",
    goal: 1,
    current: (ctx) => ctx.profile.sessions || 0,
  },
  {
    id: "achievement:perfect",
    icon: "💎",
    title: "Fehlerfrei!",
    description: "Eine Runde ganz ohne Fehler geschafft.",
    goal: 1,
    current: (ctx) => ctx.profile.perfectSessions || 0,
  },
  {
    id: "achievement:daily",
    icon: "🎯",
    title: "Tagesziel",
    description: "50 Punkte an einem Tag gesammelt.",
    goal: 50,
    current: (ctx) => ctx.profile.daily?.points || 0,
  },
  {
    id: "achievement:week",
    icon: "🗓️",
    title: "Wochenserie",
    description: "7 Tage in Folge gelernt.",
    goal: 7,
    current: (ctx) => ctx.profile.streak?.best || 0,
  },
  {
    id: "achievement:points-100",
    icon: "🎉",
    title: "Hundert geschafft",
    description: "100 Punkte insgesamt gesammelt.",
    goal: 100,
    current: (ctx) => ctx.profile.points || 0,
  },
  {
    id: "achievement:level-5",
    icon: "🧠",
    title: "Englisch-Profi",
    description: "Level 5 erreicht.",
    goal: 5,
    current: (ctx) => ctx.level || 1,
  },
  {
    id: "achievement:correct-50",
    icon: "📚",
    title: "Großer Wortschatz",
    description: "50 richtige Antworten insgesamt.",
    goal: 50,
    current: (ctx) => ctx.profile.totalCorrect || 0,
  },
  {
    id: "achievement:mastered-10",
    icon: "🏅",
    title: "Merker-Meister",
    description: "10 Wörter in Box 5 gemeistert.",
    goal: 10,
    current: (ctx) => ctx.masteredIds?.size || 0,
  },
  {
    id: "achievement:streak-3",
    icon: "🔥",
    title: "Drei Tage dabei",
    description: "3 Tage in Folge gelernt.",
    goal: 3,
    current: (ctx) => ctx.profile.streak?.best || 0,
  },
  {
    id: "achievement:sessions-10",
    icon: "🎮",
    title: "Zehn Runden",
    description: "10 Lernrunden abgeschlossen.",
    goal: 10,
    current: (ctx) => ctx.profile.sessions || 0,
  },
  {
    id: "achievement:perfect-5",
    icon: "💎",
    title: "Fünfmal fehlerfrei",
    description: "5 Runden ganz ohne Fehler.",
    goal: 5,
    current: (ctx) => ctx.profile.perfectSessions || 0,
  },
  {
    id: "achievement:points-500",
    icon: "⭐",
    title: "Sternenstarter",
    description: "500 Punkte insgesamt gesammelt.",
    goal: 500,
    current: (ctx) => ctx.profile.points || 0,
  },
  {
    id: "achievement:level-10",
    icon: "🚀",
    title: "Sprachmagier",
    description: "Level 10 erreicht.",
    goal: 10,
    current: (ctx) => ctx.level || 1,
  },
  {
    id: "achievement:correct-100",
    icon: "📖",
    title: "Hundert Treffer",
    description: "100 richtige Antworten insgesamt.",
    goal: 100,
    current: (ctx) => ctx.profile.totalCorrect || 0,
  },
  {
    id: "achievement:mastered-25",
    icon: "🏆",
    title: "Box-5-Profi",
    description: "25 Wörter in Box 5 gemeistert.",
    goal: 25,
    current: (ctx) => ctx.masteredIds?.size || 0,
  },
  {
    id: "achievement:seen-20",
    icon: "✍️",
    title: "Fleißige Feder",
    description: "20 verschiedene Wörter geübt.",
    goal: 20,
    current: (ctx) => (ctx.words || []).filter((word) => (ctx.progress?.get(word.id)?.seen || 0) > 0).length,
  },
  {
    id: "achievement:mix-5",
    icon: "🌈",
    title: "Mix-Profi",
    description: "5 Mix-Runden gespielt.",
    goal: 5,
    current: (ctx) => ctx.profile.mixSessions || 0,
  },
];

const clampNumber = (value) => Math.max(0, Number(value) || 0);

/** Bereinigt gespeicherte Sticker-Einträge (alte/unbekannte IDs werden verworfen). */
export function normalizeStickerEntries(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const entries = [];
  for (const item of raw) {
    const id = typeof item?.id === "string" ? item.id.trim() : "";
    if (!id || seen.has(id)) continue;
    if (!/^(lesson|achievement):/.test(id) || id.length > 120) continue;
    seen.add(id);
    entries.push({
      id,
      at: Number(item.at) || Date.now(),
      ...(typeof item.source === "string" ? { source: item.source } : {}),
    });
    if (entries.length >= 300) break;
  }
  return entries;
}

/** Baut alle automatisch verdienbaren Sticker mit aktuellem Stand. */
export function buildEarnableStickers(ctx) {
  const { profile = {}, progress = new Map(), words = [], themes = [], masteredIds = new Set() } = ctx || {};
  const definitions = [];

  for (const theme of themes) {
    const themeWords = words.filter((word) => word.themeId === theme.id);
    const total = themeWords.length;
    if (!total) continue;

    for (const tier of LESSON_TIERS) {
      // „Fleißig gelernt“ ist erst ab 4 Wörtern sinnvoll – sonst ist das
      // Anfänger-Sticker bereits das ganze Kapitel.
      if (tier.key === "fleißig" && total <= 3) continue;
      const goal = tier.min === Infinity ? total : Math.min(tier.min, total);
      if (goal < 1) continue;

      const current =
        tier.mode === "mastered"
          ? themeWords.filter((word) => masteredIds.has(word.id)).length
          : themeWords.filter((word) => (progress.get(word.id)?.seen || 0) > 0).length;

      definitions.push({
        id: `lesson:${theme.id}:${tier.key}`,
        category: "lesson",
        source: "lesson",
        themeId: theme.id,
        themeName: theme.name,
        themeEmoji: theme.emoji || "📚",
        icon: tier.icon,
        art: LESSON_ART[tier.key] || "",
        title: `${theme.name}: ${tier.title}`,
        description:
          tier.mode === "mastered"
            ? `Alle ${goal} Wörter aus „${theme.name}“ in Box 5.`
            : `${goal} Wörter aus „${theme.name}“ geübt.`,
        goal,
        current: Math.min(current, goal),
        isMet: current >= goal,
      });
    }
  }

  for (const achievement of ACHIEVEMENTS) {
    const current = clampNumber(achievement.current(ctx || {}));
    definitions.push({
      id: achievement.id,
      category: "achievement",
      source: "achievement",
      icon: achievement.icon,
      art: ACHIEVEMENT_ART[achievement.id] || "",
      title: achievement.title,
      description: achievement.description,
      goal: achievement.goal,
      current: Math.min(current, achievement.goal),
      isMet: current >= achievement.goal,
    });
  }

  return definitions;
}

/**
 * Prüft alle automatischen Regeln und ergänzt `profile.stickers`.
 * @returns {Array} neu verdiente Sticker-Definitionen
 */
export function evaluateStickers(ctx) {
  const profile = ctx?.profile;
  if (!profile) return [];
  if (!Array.isArray(profile.stickers)) profile.stickers = [];
  const owned = new Set(profile.stickers.map((entry) => entry.id));
  const earned = [];
  const now = Date.now();

  for (const definition of buildEarnableStickers(ctx)) {
    if (owned.has(definition.id) || !definition.isMet) continue;
    profile.stickers.push({ id: definition.id, at: now, source: definition.source });
    owned.add(definition.id);
    earned.push(definition);
  }
  return earned;
}

/** Alle Sticker mit Status für die Album-Ansicht. */
export function getStickerStates(ctx) {
  const entries = ctx?.profile?.stickers || [];
  const owned = new Map(entries.map((entry) => [entry.id, entry]));
  const states = [];

  for (const definition of buildEarnableStickers(ctx)) {
    const entry = owned.get(definition.id);
    states.push({
      ...definition,
      earned: Boolean(entry),
      earnedAt: entry?.at || null,
    });
  }

  return states;
}

/** Kurzübersicht für die Album-Kopfzeile. */
export function getStickerCounts(states) {
  let earned = 0;
  let lessons = 0;
  let achievements = 0;
  for (const sticker of states) {
    if (sticker.earned) earned++;
    if (sticker.category === "lesson") lessons++;
    else if (sticker.category === "achievement") achievements++;
  }
  return { earned, total: states.length, lessons, achievements };
}
