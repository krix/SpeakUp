/**
 * Sticker-Album – Katalog und Verdienstregeln.
 *
 * Dieses Modul ist bewusst frei von Abhängigkeiten: alle Daten werden als
 * Argumente übergeben. learner.js speichert die gesammelten Sticker im Profil
 * (`profile.stickers`), die Ansicht zeigt sie an.
 *
 * Es gibt drei Arten:
 *   lesson      – automatisch durch geübte/gemeisterte Wörter eines Kapitels
 *   achievement – automatisch durch Erfolge (Runden, Serie, Punkte, Level …)
 *   shop        – mit dem separaten Sticker-Guthaben gekauft
 */

/** Stufen pro Kapitel. `min` begrenzt die benötigte Wortzahl nach oben. */
const LESSON_TIERS = [
  { key: "start", icon: "🌱", title: "Erste Schritte", min: 3, mode: "seen" },
  { key: "fleißig", icon: "🔥", title: "Fleißig gelernt", min: 6, mode: "seen" },
  { key: "komplett", icon: "🏆", title: "Kapitel komplett", min: Infinity, mode: "seen" },
  { key: "meister", icon: "👑", title: "Alles gemeistert", min: Infinity, mode: "mastered" },
];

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
];

/** Sticker, die mit dem verdienten Sticker-Guthaben gekauft werden können. */
export const SHOP_STICKERS = [
  { id: "shop:fox", icon: "🦊", title: "Fuchsfreund", description: "Ein flinker Begleiter für dein Album.", cost: 25 },
  { id: "shop:bee", icon: "🐝", title: "Fleißige Biene", description: "Für alle, die gern üben.", cost: 40 },
  { id: "shop:rocket", icon: "🚀", title: "Wort-Rakete", description: "Deine Wörter fliegen hoch hinaus.", cost: 60 },
  { id: "shop:rainbow", icon: "🌈", title: "Regenbogen", description: "Ein bisschen Farbe für jeden Tag.", cost: 90 },
  { id: "shop:castle", icon: "🏰", title: "Wort-Schloss", description: "Ein festes Haus für dein Wissen.", cost: 130 },
  { id: "shop:crown", icon: "👑", title: "Lern-Krone", description: "Für echte Wortköniginnen und -könige.", cost: 200 },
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
    if (!/^(lesson|achievement|shop):/.test(id) || id.length > 120) continue;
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

/** Sucht einen kaufbaren Sticker anhand seiner ID. */
export function getShopSticker(id) {
  return SHOP_STICKERS.find((sticker) => sticker.id === id) || null;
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
        icon: tier.icon,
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

  for (const sticker of SHOP_STICKERS) {
    const entry = owned.get(sticker.id);
    states.push({
      ...sticker,
      category: "shop",
      source: "shop",
      goal: 1,
      current: entry ? 1 : 0,
      earned: Boolean(entry),
      earnedAt: entry?.at || null,
      isMet: Boolean(entry),
    });
  }

  return states;
}

/** Kurzübersicht für die Album-Kopfzeile. */
export function getStickerCounts(states) {
  let earned = 0;
  let lessons = 0;
  let achievements = 0;
  let shop = 0;
  for (const sticker of states) {
    if (sticker.earned) earned++;
    if (sticker.category === "lesson") lessons++;
    else if (sticker.category === "achievement") achievements++;
    else shop++;
  }
  return { earned, total: states.length, lessons, achievements, shop };
}
