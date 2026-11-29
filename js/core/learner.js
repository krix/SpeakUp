/**
 * Lernlogik: Leitner-System (5 Boxen), Punkte, Level, Tages-Serie,
 * Abzeichen sowie Profil-/Einstellungsverwaltung.
 *
 * Der Fortschritt hängt ausschließlich an der stabilen Wort-ID.
 */
import db from "./db.js";
import bus from "./bus.js";
import { makeWordId } from "./hash.js";
import * as library from "./library.js";
import * as stickers from "./stickers.js";

const DAY = 24 * 60 * 60 * 1000;
/* Box 1 → morgen, Box 2 → in 2 Tagen, ... Box 5 → in 14 Tagen */
export const LEITNER_INTERVALS = [0, 1, 2, 4, 7, 14];
export const LEITNER_LABELS = {
  1: "Neu / schwer",
  2: "Am Lernen",
  3: "Gut im Kopf",
  4: "Fast sicher",
  5: "Gemeistert",
};

export const LEVEL_THRESHOLDS = [0, 80, 200, 360, 560, 800, 1100, 1450, 1850, 2300, 2800, 3400, 4100, 4900, 5800];
export const POINTS_PER_CORRECT = 1;
export const POINTS_PER_MASTERY = 10;

/** Einmalige Punkt-Meilensteine mit kindgerechten Belohnungen. */
export const MILESTONES = [
  { points: 100, icon: "🎉", title: "Hundert geschafft!" },
  { points: 250, icon: "🚀", title: "Richtig in Schwung!" },
  { points: 500, icon: "⭐", title: "Sternenstarter!" },
  { points: 1000, icon: "🏆", title: "Tausend Punkte!" },
  { points: 2000, icon: "👑", title: "Wort-Königin/-König!" },
];

/** Tagesziel für den zusätzlichen Bonus. */
export const DAILY_GOAL_POINTS = 50;
const LEVEL_TITLES = [
  "Wortstarter",
  "Wortfuchs",
  "Sprachspürnase",
  "Satzbauer",
  "Englisch-Profi",
  "Vokabelheld",
  "Sprachmagier",
  "Wortzauberer",
  "Sprachlegende",
  "SpeakUp-Star",
];

const DEFAULT_SETTINGS = {
  effects: true,
  autoSpeak: true,
  speechRate: 0.9,
  // Spracheingabe: "browser" (Web Speech API) oder "gemini" (Audio-Aufnahme → KI)
  speechProvider: "browser",
  speechModel: "gemini-3.5-flash-lite",
  mode: "mix",
  lastThemeId: "schule",
  handwriting: true,
  // Anbieter: "google-input-tools" | "google-vision" | "gemini" | "off"
  handwritingProvider: "google-input-tools",
  handwritingModel: "gemini-3.5-flash-lite",
};

const DEFAULT_PROFILE = {
  schemaVersion: 1,
  points: 0,
  totalCorrect: 0,
  totalAnswered: 0,
  sessions: 0,
  perfectSessions: 0,
  bestSessionStreak: 0,
  speakCorrect: 0,
  writeCorrect: 0,
  mixSessions: 0,
  streak: { count: 0, best: 0, lastDay: null },
  daily: { date: null, points: 0, words: 0, rewarded: false },
  // Aktive Übungszeit je Kalendertag (Schlüssel: JJJJ-MM-TT, Wert: ms).
  // Liegt im Profil, damit sie auch nach dem Löschen des Rundenverlaufs bleibt.
  practiceTime: {},
  badges: [],
  milestones: [],
  // Sticker-Album: gesammelte Sticker und separates, ausgebbares Guthaben.
  // `points` bleibt die Lebenszeit-Punktzahl für Level und Meilensteine.
  stickers: [],
  stickerPoints: 0,
  createdAt: null,
};

let profile = null;
let settings = null;
let consent = null;
let sessions = [];
const progress = new Map();

const clone = (value) => structuredClone(value);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function localDayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function yesterdayKey() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return localDayKey(d);
}

function normalizeProfile(raw) {
  const merged = {
    ...clone(DEFAULT_PROFILE),
    ...(raw && typeof raw === "object" ? raw : {}),
  };
  merged.streak = { ...DEFAULT_PROFILE.streak, ...(raw?.streak || {}) };
  merged.daily = { ...DEFAULT_PROFILE.daily, ...(raw?.daily || {}) };
  merged.badges = Array.isArray(raw?.badges)
    ? raw.badges.filter((badge) => badge && typeof badge.id === "string").map((badge) => ({ id: badge.id, at: badge.at || Date.now() }))
    : [];
  merged.points = Math.max(0, Number(merged.points) || 0);
  merged.totalCorrect = Math.max(0, Number(merged.totalCorrect) || 0);
  merged.totalAnswered = Math.max(0, Number(merged.totalAnswered) || 0);
  merged.sessions = Math.max(0, Number(merged.sessions) || 0);
  merged.perfectSessions = Math.max(0, Number(merged.perfectSessions) || 0);
  merged.bestSessionStreak = Math.max(0, Number(merged.bestSessionStreak) || 0);
  merged.speakCorrect = Math.max(0, Number(merged.speakCorrect) || 0);
  merged.writeCorrect = Math.max(0, Number(merged.writeCorrect) || 0);
  merged.mixSessions = Math.max(0, Number(merged.mixSessions) || 0);
  merged.daily.rewarded = Boolean(merged.daily.rewarded);
  merged.stickers = stickers.normalizeStickerEntries(merged.stickers);
  // Bestehende Profile erhalten als Startguthaben ihre bisherigen Punkte.
  merged.stickerPoints = raw && Object.prototype.hasOwnProperty.call(raw, "stickerPoints")
    ? Math.max(0, Number(raw.stickerPoints) || 0)
    : merged.points;

  const practiceTime = {};
  const rawPracticeTime = merged.practiceTime && typeof merged.practiceTime === "object" ? merged.practiceTime : {};
  for (const [day, value] of Object.entries(rawPracticeTime)) {
    const ms = Number(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(ms) && ms > 0) {
      practiceTime[day] = Math.round(ms);
    }
  }
  merged.practiceTime = Object.fromEntries(
    Object.entries(practiceTime).sort(([a], [b]) => a.localeCompare(b)).slice(-90)
  );
  // Alte Profile, die das Tagesziel heute schon erreicht haben, feiern nicht erneut.
  if (merged.daily.date === localDayKey() && merged.daily.points >= DAILY_GOAL_POINTS) {
    merged.daily.rewarded = true;
  }

  // Bestehende Profile mit hohen Punktzahlen erhalten ihre Meilensteine
  // nachträglich ohne Feier – sonst würden alte Stände erneut auslösen.
  merged.milestones = Array.isArray(merged.milestones)
    ? merged.milestones
        .filter((item) => MILESTONES.some((milestone) => milestone.points === item?.points))
        .map((item) => ({ points: item.points, at: item.at || null }))
    : [];
  const reached = new Set(merged.milestones.map((item) => item.points));
  for (const milestone of MILESTONES) {
    if (merged.points >= milestone.points && !reached.has(milestone.points)) {
      merged.milestones.push({ points: milestone.points, at: null });
      reached.add(milestone.points);
    }
  }

  merged.createdAt = merged.createdAt || new Date().toISOString();
  return merged;
}

function normalizeProgress(raw) {
  return {
    id: String(raw.id),
    box: clamp(Number(raw.box) || 1, 1, 5),
    seen: Math.max(0, Number(raw.seen) || 0),
    correct: Math.max(0, Number(raw.correct) || 0),
    wrong: Math.max(0, Number(raw.wrong) || 0),
    streak: Math.max(0, Number(raw.streak) || 0),
    lastSeen: Number(raw.lastSeen) || 0,
    lastCorrectAt: Number(raw.lastCorrectAt) || 0,
    dueAt: Number(raw.dueAt) || 0,
    masteredAt: Number(raw.masteredAt) || 0,
    // Getrennte Statistik nach Übungsart (Sprechen / Schreiben+Hören).
    speakSeen: Math.max(0, Number(raw.speakSeen) || 0),
    speakCorrect: Math.max(0, Number(raw.speakCorrect) || 0),
    writeSeen: Math.max(0, Number(raw.writeSeen) || 0),
    writeCorrect: Math.max(0, Number(raw.writeCorrect) || 0),
  };
}

export async function init() {
  profile = normalizeProfile(await db.kvGet("profile"));
  const storedSettings = await db.kvGet("settings");
  settings = { ...DEFAULT_SETTINGS, ...(storedSettings && typeof storedSettings === "object" ? storedSettings : {}) };
  consent = (await db.kvGet("consent")) || null;
  const allProgress = await db.progressAll();
  progress.clear();
  for (const record of allProgress) {
    if (record?.id) progress.set(record.id, normalizeProgress(record));
  }
  sessions = await db.sessionsAll();
  return { profile, settings, consent };
}

async function persistProfile() {
  await db.kvSet("profile", profile);
  bus.emit("learner:change", { profile, progress });
}

export function getProfile() {
  return profile;
}

export function getSettings() {
  return settings;
}

export function getConsent() {
  return consent;
}

export function needsConsent() {
  return !consent;
}

export function canUseOnlineFeatures() {
  return Boolean(consent?.allowOnline);
}

export async function setConsent(allowOnline) {
  consent = {
    version: 1,
    allowOnline: Boolean(allowOnline),
    acceptedAt: new Date().toISOString(),
  };
  await db.kvSet("consent", consent);
  bus.emit("consent:change", consent);
  return consent;
}

export async function clearConsent() {
  consent = null;
  await db.kvDelete("consent");
  bus.emit("consent:change", null);
}

export async function updateSettings(patch) {
  settings = { ...settings, ...patch };
  await db.kvSet("settings", settings);
  bus.emit("settings:change", settings);
  return settings;
}

export function getProgressMap() {
  return progress;
}

export function isMastered(record) {
  if (!record) return false;
  const totalCorrect = (record.correct || 0);
  const speakCorrect = record.speakCorrect || 0;
  const writeCorrect = record.writeCorrect || 0;
  const meetsRule = totalCorrect >= 5 && speakCorrect >= 2 && writeCorrect >= 2;
  // Rückwärtskompatibel: alte Box-5-Daten ohne Modusstatistik zählen weiter.
  const legacy = !record.speakSeen && !record.writeSeen && record.box >= 5 && record.seen > 0;
  return meetsRule || legacy;
}

export function getProgress(wordId) {
  return progress.get(wordId) || null;
}

export function getDisplayStreak() {
  if (!profile) return 0;
  const { lastDay, count } = profile.streak;
  if (lastDay === localDayKey() || lastDay === yesterdayKey()) return count;
  return 0;
}

export function getDailyGoal(goal = DAILY_GOAL_POINTS) {
  if (!profile) return { points: 0, percent: 0, goal };
  const points = profile.daily.date === localDayKey() ? profile.daily.points : 0;
  return { points, goal, percent: clamp(Math.round((points / goal) * 100), 0, 100) };
}

export function levelForPoints(points) {
  let index = 0;
  for (let i = 0; i < LEVEL_THRESHOLDS.length; i++) {
    if (points >= LEVEL_THRESHOLDS[i]) index = i;
  }
  return index + 1;
}

export function getLevelInfo(points = profile?.points || 0) {
  const level = levelForPoints(points);
  const index = Math.min(level - 1, LEVEL_THRESHOLDS.length - 1);
  const currentFloor = LEVEL_THRESHOLDS[index];
  const nextFloor = LEVEL_THRESHOLDS[index + 1] ?? null;
  const title = LEVEL_TITLES[Math.min(index, LEVEL_TITLES.length - 1)];
  const nextTitle = nextFloor !== null ? LEVEL_TITLES[Math.min(index + 1, LEVEL_TITLES.length - 1)] : null;
  const progressPercent = nextFloor ? clamp(Math.round(((points - currentFloor) / (nextFloor - currentFloor)) * 100), 0, 100) : 100;
  return {
    level,
    title,
    points,
    currentFloor,
    nextFloor,
    nextTitle,
    progressPercent,
    pointsToNext: nextFloor ? nextFloor - points : 0,
    isMax: nextFloor === null,
  };
}

/**
 * Wählt Wörter für eine Runde aus.
 * Bei mehreren Themen (z. B. "Alle Themen") werden Wörter themenübergreifend
 * gemischt, damit nicht nur ein zufälliges Thema dominiert.
 * Priorität bleibt: 60 % fällige Wiederholungen, 40 % neue Wörter, Rest danach.
 */
export function selectSessionWords(words, count = 10) {
  const now = Date.now();
  const byTheme = new Map();
  for (const word of words) {
    const themeId = word?.themeId || "_none";
    if (!byTheme.has(themeId)) byTheme.set(themeId, []);
    byTheme.get(themeId).push(word);
  }

  const byDue = (a, b) => (progress.get(a.id)?.dueAt || 0) - (progress.get(b.id)?.dueAt || 0);
  const byBox = (a, b) => {
    const pa = progress.get(a.id);
    const pb = progress.get(b.id);
    return (pa?.box || 1) - (pb?.box || 1) || (pa?.correct || 0) - (pb?.correct || 0);
  };
  const shuffle = (list) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };

  // Pro Thema priorisierte Warteschlange aufbauen.
  const themeQueues = [];
  for (const [themeId, list] of byTheme.entries()) {
    const due = [];
    const fresh = [];
    const later = [];
    for (const word of list) {
      const record = progress.get(word.id);
      if (!record || record.seen === 0) fresh.push(word);
      else if (!record.dueAt || record.dueAt <= now) due.push(word);
      else later.push(word);
    }
    due.sort(byDue);
    later.sort(byBox);
    shuffle(fresh);
    const queue = [];
    const dueTarget = Math.min(due.length, Math.ceil(count * 0.6));
    queue.push(...due.slice(0, dueTarget));
    const freshTarget = Math.min(fresh.length, Math.max(0, count - queue.length));
    queue.push(...fresh.slice(0, freshTarget));
    queue.push(...due.slice(dueTarget), ...later, ...fresh.slice(freshTarget));
    themeQueues.push({ themeId, queue });
  }

  // Themen mischen, dann round-robin ziehen – so enthält "Alle Themen"
  // wirklich Wörter aus verschiedenen Themen, sofern vorhanden.
  shuffle(themeQueues);
  const picked = [];
  const seen = new Set();
  let active = true;
  while (picked.length < count && active) {
    active = false;
    for (const entry of themeQueues) {
      while (entry.queue.length && seen.has(entry.queue[0].id)) entry.queue.shift();
      if (!entry.queue.length) continue;
      picked.push(entry.queue.shift());
      seen.add(picked[picked.length - 1].id);
      active = true;
      if (picked.length >= count) break;
    }
  }

  // Reihenfolge innerhalb der Runde mischen, damit die Modi variieren.
  return shuffle(picked).slice(0, count);
}

/** Eine Antwort innerhalb einer Runde speichern (sofort persistiert). */
export async function recordAttempt(wordId, correct, { promote = true, mode = null } = {}) {
  const now = Date.now();
  const record = progress.get(wordId) || {
    id: wordId,
    box: 1,
    seen: 0,
    correct: 0,
    wrong: 0,
    streak: 0,
    lastSeen: 0,
    lastCorrectAt: 0,
    dueAt: 0,
    masteredAt: 0,
    speakSeen: 0,
    speakCorrect: 0,
    writeSeen: 0,
    writeCorrect: 0,
  };

  record.seen += 1;
  record.lastSeen = now;
  // Modus-Statistik: "listen" zählt als Schreiben.
  if (mode === "speak") {
    record.speakSeen = (record.speakSeen || 0) + 1;
    if (correct) record.speakCorrect = (record.speakCorrect || 0) + 1;
  } else if (mode === "write" || mode === "listen") {
    record.writeSeen = (record.writeSeen || 0) + 1;
    if (correct) record.writeCorrect = (record.writeCorrect || 0) + 1;
  }

  if (correct) {
    record.correct += 1;
    record.streak += 1;
    record.lastCorrectAt = now;
    if (promote) {
      // 5-Stufen-Leitner, aber nur nach Regel: 5x richtig gesamt,
      // davon mindestens 2x sprechen und 2x schreiben.
      const totalCorrect = record.correct || 0;
      const speakCorrect = record.speakCorrect || 0;
      const writeCorrect = record.writeCorrect || 0;
      let allowedBox = 1;
      if (totalCorrect >= 1) allowedBox = 2;
      if (totalCorrect >= 2) allowedBox = 3;
      if (totalCorrect >= 3 && (speakCorrect >= 1 || writeCorrect >= 1)) allowedBox = 4;
      if (totalCorrect >= 5 && speakCorrect >= 2 && writeCorrect >= 2) allowedBox = 5;
      record.box = clamp(Math.max(record.box, Math.min(record.box + 1, allowedBox)), 1, 5);
    }
    if (isMastered(record)) {
      record.masteredAt = record.masteredAt || now;
      record.box = 5;
    }
    const days = LEITNER_INTERVALS[record.box] ?? 1;
    record.dueAt = now + days * DAY;
  } else {
    record.wrong += 1;
    record.streak = 0;
    record.box = 1;
    record.dueAt = now + LEITNER_INTERVALS[1] * DAY;
  }

  progress.set(wordId, record);
  await db.progressPut(record);
  bus.emit("progress:change", record);
  return record;
}

/**
 * Stellt einen zuvor gesicherten Fortschritt wieder her.
 *
 * Wird verwendet, wenn ein per Sprache oder Handschrift erkannter Fehler
 * nachträglich als richtig gewertet wird: Der falsche Versuch wird damit
 * vollständig zurückgenommen, bevor der richtige Versuch gespeichert wird.
 * So zählt der Versuch nicht doppelt und die Leitner-Box bleibt korrekt.
 */
export async function restoreProgress(wordId, snapshot) {
  if (snapshot && typeof snapshot === "object") {
    const restored = clone(snapshot);
    restored.id = wordId;
    progress.set(wordId, restored);
    await db.progressPut(restored);
    bus.emit("progress:change", restored);
    return restored;
  }
  progress.delete(wordId);
  await db.progressDelete(wordId);
  bus.emit("progress:change", null);
  return null;
}

/** Fortschritt nach einer Wortänderung auf die neue ID übertragen. */
export async function migrateProgress(oldId, newId) {
  if (!oldId || !newId || oldId === newId) return null;
  const oldRecord = progress.get(oldId);
  if (!oldRecord) return null;
  const existing = progress.get(newId);

  if (existing) {
    existing.seen += oldRecord.seen;
    existing.correct += oldRecord.correct;
    existing.wrong += oldRecord.wrong;
    existing.box = Math.max(existing.box, oldRecord.box);
    existing.streak = Math.max(existing.streak, oldRecord.streak);
    existing.lastSeen = Math.max(existing.lastSeen, oldRecord.lastSeen);
    existing.lastCorrectAt = Math.max(existing.lastCorrectAt, oldRecord.lastCorrectAt);
    existing.dueAt = Math.max(existing.dueAt, oldRecord.dueAt);
    existing.masteredAt = existing.masteredAt || oldRecord.masteredAt;
    await db.progressPut(existing);
    progress.delete(oldId);
  } else {
    const migrated = { ...oldRecord, id: newId };
    progress.set(newId, migrated);
    await db.progressPut(migrated);
    progress.delete(oldId);
  }
  await db.progressDelete(oldId);
  bus.emit("progress:change", null);
  return progress.get(newId) || null;
}

export async function deleteProgress(wordId) {
  progress.delete(wordId);
  await db.progressDelete(wordId);
  bus.emit("progress:change", null);
}

export async function pruneProgress(validIds) {
  const valid = validIds instanceof Set ? validIds : new Set(validIds);
  let removed = 0;
  for (const id of [...progress.keys()]) {
    if (!valid.has(id)) {
      progress.delete(id);
      await db.progressDelete(id);
      removed++;
    }
  }
  if (removed) bus.emit("progress:change", null);
  return removed;
}

export async function resetProgress() {
  progress.clear();
  profile = normalizeProfile({ createdAt: new Date().toISOString() });
  sessions = [];
  await db.progressClear();
  await db.sessionsClear();
  await persistProfile();
  return profile;
}

/* ---------- Abzeichen ---------- */
export const BADGES = [
  {
    id: "erste-runde",
    icon: "🚀",
    title: "Erste Runde",
    description: "Deine erste Lernrunde abgeschlossen.",
    test: ({ profile: p }) => p.sessions >= 1,
  },
  {
    id: "sprech-profi",
    icon: "🎤",
    title: "Sprich laut!",
    description: "10 Wörter richtig gesprochen.",
    test: ({ profile: p }) => p.speakCorrect >= 10,
  },
  {
    id: "schreibkuenstler",
    icon: "✏️",
    title: "Schreibkünstler",
    description: "10 Wörter richtig geschrieben.",
    test: ({ profile: p }) => p.writeCorrect >= 10,
  },
  {
    id: "feuerkette",
    icon: "🔥",
    title: "Feuerkette",
    description: "10 richtige Antworten in Folge in einer Runde.",
    test: ({ profile: p }) => p.bestSessionStreak >= 10,
  },
  {
    id: "perfekt",
    icon: "🌟",
    title: "Perfekt!",
    description: "Eine Runde ohne einen einzigen Fehler.",
    test: ({ profile: p }) => p.perfectSessions >= 1,
  },
  {
    id: "merker-meister",
    icon: "🏅",
    title: "Merker-Meister",
    description: "5 Wörter in Box 5 gemeistert.",
    test: ({ progress: map }) => [...map.values()].filter((record) => isMastered(record)).length >= 5,
  },
  {
    id: "wortschatz-50",
    icon: "📚",
    title: "Großer Wortschatz",
    description: "50 richtige Antworten insgesamt.",
    test: ({ profile: p }) => p.totalCorrect >= 50,
  },
  {
    id: "tagesziel",
    icon: "🎯",
    title: "Tagesziel!",
    description: `${DAILY_GOAL_POINTS} Punkte an einem Tag gesammelt.`,
    test: ({ profile: p }) => (p.daily?.points || 0) >= DAILY_GOAL_POINTS,
  },
  {
    id: "woche",
    icon: "🗓️",
    title: "Eine Woche dabei",
    description: "7 Tage in Folge gelernt.",
    test: ({ profile: p }) => (p.streak.best || 0) >= 7,
  },
  {
    id: "level-5",
    icon: "🧠",
    title: "Englisch-Profi",
    description: "Level 5 erreicht.",
    test: ({ profile: p }) => levelForPoints(p.points) >= 5,
  },
  {
    id: "thema-komplett",
    icon: "🏆",
    title: "Thema geschafft",
    description: "Alle Wörter eines Themas in Box 5.",
    test: ({ progress: map, words }) => {
      const byTheme = new Map();
      for (const word of words) {
        if (!byTheme.has(word.themeId)) byTheme.set(word.themeId, []);
        byTheme.get(word.themeId).push(word);
      }
      for (const list of byTheme.values()) {
        if (list.length >= 10 && list.every((word) => (map.get(word.id)?.box || 1) >= 5 && map.get(word.id)?.seen)) {
          return true;
        }
      }
      return false;
    },
  },
  {
    id: "mix-meister",
    icon: "🌈",
    title: "Mix-Meister",
    description: "5 Mix-Runden geschafft.",
    test: ({ profile: p }) => p.mixSessions >= 5,
  },
];

export function getBadgeStates() {
  const earned = new Map((profile?.badges || []).map((badge) => [badge.id, badge.at]));
  return BADGES.map((badge) => ({
    ...badge,
    earned: earned.has(badge.id),
    earnedAt: earned.get(badge.id) || null,
  }));
}

function evaluateBadges(words) {
  const earned = new Set((profile.badges || []).map((badge) => badge.id));
  const newlyEarned = [];
  for (const badge of BADGES) {
    if (earned.has(badge.id)) continue;
    if (badge.test({ profile, progress, words })) {
      newlyEarned.push(badge);
      profile.badges.push({ id: badge.id, at: Date.now() });
    }
  }
  return newlyEarned;
}

/** Zeigt alle Punkt-Meilensteine mit Status für die Fortschrittsseite. */
export function getMilestoneStates(points = profile?.points || 0) {
  const earned = new Map((profile?.milestones || []).map((item) => [item.points, item.at]));
  return MILESTONES.map((milestone) => ({
    ...milestone,
    earned: earned.has(milestone.points),
    earnedAt: earned.get(milestone.points) || null,
    remaining: Math.max(0, milestone.points - points),
  }));
}

/** Feiert Meilensteine nur dann, wenn sie gerade überschritten wurden. */
function evaluateMilestones(pointsBefore, pointsAfter) {
  const reached = new Set((profile.milestones || []).map((item) => item.points));
  const newlyEarned = [];
  for (const milestone of MILESTONES) {
    if (reached.has(milestone.points)) continue;
    if (pointsBefore < milestone.points && pointsAfter >= milestone.points) {
      const entry = { points: milestone.points, at: Date.now() };
      profile.milestones.push(entry);
      newlyEarned.push({ ...milestone, ...entry });
    }
  }
  return newlyEarned;
}

/**
 * Runde abschließen: Punkte, Serie, Statistik und Abzeichen speichern.
 * @param {object} summary
 */
export async function finishSession(summary) {
  const levelBefore = getLevelInfo().level;
  const pointsBefore = profile.points;
  const basePoints = Math.max(0, Math.round(summary.points || 0));
  const bonusPoints = Math.max(0, Math.round(summary.bonusPoints || 0));
  const pointsEarned = basePoints + bonusPoints;
  profile.points += pointsEarned;
  // Sticker-Guthaben wächst mit, die Lebenszeit-Punktzahl bleibt für Level erhalten.
  profile.stickerPoints = (profile.stickerPoints || 0) + pointsEarned;
  profile.totalAnswered += Math.max(0, summary.attempts || 0);
  profile.totalCorrect += Math.max(0, summary.correctAttempts || 0);
  profile.sessions += 1;
  if (summary.perfect) profile.perfectSessions += 1;
  profile.bestSessionStreak = Math.max(profile.bestSessionStreak, summary.maxStreak || 0);

  const modeCorrect = summary.modeCorrect || {};
  profile.speakCorrect += Math.max(0, modeCorrect.speak || 0);
  profile.writeCorrect += Math.max(0, (modeCorrect.write || 0) + (modeCorrect.listen || 0));
  if (summary.mode === "mix") profile.mixSessions += 1;

  const today = localDayKey();
  if (profile.streak.lastDay !== today) {
    profile.streak.count = profile.streak.lastDay === yesterdayKey() ? profile.streak.count + 1 : 1;
    profile.streak.lastDay = today;
  }
  profile.streak.best = Math.max(profile.streak.best || 0, profile.streak.count);

  const dailyWasRewarded = profile.daily.date === today ? Boolean(profile.daily.rewarded) : false;
  if (profile.daily.date !== today) {
    profile.daily = { date: today, points: 0, words: 0, rewarded: false };
  }
  profile.daily.points += pointsEarned;
  profile.daily.words += summary.totalWords || 0;

  const activeMs = Math.max(0, Math.round(summary.activeMs ?? summary.durationMs ?? 0));
  profile.practiceTime[today] = (profile.practiceTime[today] || 0) + activeMs;

  const dailyGoalReached = !dailyWasRewarded && profile.daily.points >= DAILY_GOAL_POINTS;
  if (dailyGoalReached) profile.daily.rewarded = true;

  const levelAfter = getLevelInfo().level;
  const newMilestones = evaluateMilestones(pointsBefore, profile.points);
  const newBadges = evaluateBadges(summary.words || []);
  const newStickers = collectStickers(levelAfter);

  const sessionRecord = {
    at: Date.now(),
    themeId: summary.themeId || null,
    mode: summary.mode || "mix",
    stars: summary.stars || 1,
    points: pointsEarned,
    totalWords: summary.totalWords || 0,
    firstTryCorrect: summary.firstTryCorrect || 0,
    attempts: summary.attempts || 0,
    durationMs: summary.durationMs || 0,
    activeMs,
  };
  sessions.unshift({ ...sessionRecord, id: `local-${Date.now()}` });
  sessions = sessions.slice(0, 100);
  await db.sessionAdd({ ...sessionRecord, at: sessionRecord.at });
  await persistProfile();
  if (newStickers.length) bus.emit("stickers:change", { newStickers });

  return {
    pointsEarned,
    basePoints,
    bonusPoints,
    wheel: summary.wheelReward || null,
    levelBefore,
    levelAfter,
    leveledUp: levelAfter > levelBefore,
    newMilestones,
    dailyGoalReached,
    newBadges,
    newStickers,
    profile,
    level: getLevelInfo(),
  };
}

/** Kontext für die Sticker-Regeln aus aktuellem Profil und Vokabeln. */
function stickerContext(level = getLevelInfo().level) {
  const masteredIds = new Set(
    [...progress]
      .filter(([, record]) => isMastered(record))
      .map(([id]) => id)
  );
  let words = [];
  let themes = [];
  try {
    words = library.getAllWords();
    themes = library.getThemes();
  } catch {
    // Vor dem Laden der Bibliothek gibt es noch keine Kapitel-Sticker.
  }
  return { profile, progress, words, themes, masteredIds, level };
}

/** Prüft automatische Sticker-Regeln, ohne zu speichern. */
function collectStickers(level = getLevelInfo().level) {
  if (!profile) return [];
  return stickers.evaluateStickers(stickerContext(level));
}

/** Sticker nachträglich auswerten (z. B. nach neuen Wörtern oder beim Album-Start). */
export async function syncStickers() {
  const collected = collectStickers();
  if (collected.length) {
    await persistProfile();
    bus.emit("stickers:change", { newStickers: collected });
  }
  return collected;
}

/** Alle Sticker mit Status für die Album-Ansicht. */
export function getStickerStates() {
  return stickers.getStickerStates(stickerContext());
}

/**
 * Kauft einen Shop-Sticker aus dem separaten Sticker-Guthaben.
 * Gesamtpunkte und Level bleiben dadurch unverändert.
 */
export async function buySticker(id) {
  if (!profile) throw new Error("Das Profil ist noch nicht geladen.");
  const sticker = stickers.getShopSticker(id);
  if (!sticker) throw new Error("Diesen Sticker gibt es nicht.");
  if ((profile.stickers || []).some((entry) => entry.id === sticker.id)) {
    return { sticker, alreadyOwned: true, spent: 0 };
  }
  if ((profile.stickerPoints || 0) < sticker.cost) {
    const missing = sticker.cost - (profile.stickerPoints || 0);
    throw new Error(`Dir fehlen noch ${missing} Punkte für diesen Sticker.`);
  }
  profile.stickerPoints -= sticker.cost;
  if (!Array.isArray(profile.stickers)) profile.stickers = [];
  profile.stickers.push({ id: sticker.id, at: Date.now(), source: "shop" });
  await persistProfile();
  bus.emit("stickers:change", { sticker, spent: sticker.cost });
  return { sticker, alreadyOwned: false, spent: sticker.cost };
}

export async function getSessions() {
  return [...sessions];
}

export async function reloadSessions() {
  sessions = await db.sessionsAll();
  return [...sessions];
}

/** Aktiv geübte Zeit auch für abgebrochene Runden festhalten. */
export async function recordPracticeTime(ms) {
  const amount = Math.max(0, Math.round(Number(ms) || 0));
  if (!amount || !profile) return;
  const today = localDayKey();
  profile.practiceTime[today] = (profile.practiceTime[today] || 0) + amount;
  await persistProfile();
}

/**
 * Übungszeit pro Kalendertag für die letzten `days` Tage.
 * Die Zeit liegt im Profil und bleibt damit auch nach dem Löschen des
 * Rundenverlaufs erhalten. Alte Runden ohne `activeMs` werden einmalig
 * aus der früheren Rundendauer übernommen.
 */
export function getPracticeDays(days = 14) {
  const count = Math.max(1, Math.min(60, Number(days) || 14));
  const tracked = profile?.practiceTime || {};
  const byDay = new Map();

  for (const session of sessions) {
    const at = Number(session?.at) || 0;
    if (!at) continue;
    const key = localDayKey(new Date(at));
    const entry = byDay.get(key) || {
      date: key,
      sessionMs: 0,
      legacyMs: 0,
      sessions: 0,
      points: 0,
      words: 0,
    };
    const hasTrackedTime = Object.prototype.hasOwnProperty.call(tracked, key);
    const isLegacy = session.activeMs === undefined || session.activeMs === null;
    const durationMs = Math.max(0, Number(isLegacy ? session.durationMs : session.activeMs) || 0);
    // Nur addieren, wenn für diesen Tag noch kein Profilwert vorliegt,
    // sonst würde dieselbe Runde doppelt gezählt.
    if (!hasTrackedTime) entry.sessionMs += durationMs;
    else if (isLegacy) entry.legacyMs += durationMs;
    entry.sessions += 1;
    entry.points += Math.max(0, Number(session.points) || 0);
    entry.words += Math.max(0, Number(session.totalWords) || 0);
    byDay.set(key, entry);
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const result = [];
  for (let offset = count - 1; offset >= 0; offset--) {
    const day = new Date(today);
    day.setDate(day.getDate() - offset);
    const key = localDayKey(day);
    const entry = byDay.get(key) || { date: key, sessionMs: 0, legacyMs: 0, sessions: 0, points: 0, words: 0 };
    const trackedMs = Math.max(0, Number(tracked[key]) || 0);
    result.push({
      date: key,
      durationMs: trackedMs + entry.sessionMs + entry.legacyMs,
      sessions: entry.sessions,
      points: entry.points,
      words: entry.words,
      label: day.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }),
      fullLabel: day.toLocaleDateString("de-DE", {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }),
      isToday: offset === 0,
    });
  }
  return result;
}

/** Gesamte aktiv geübte Zeit des aktuellen Profils. */
export function getPracticeTotal() {
  return Object.values(profile?.practiceTime || {}).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
}

/** Für den Elternbereich: Wortstatistik sortiert nach Fehlern. */
export function getWordAccuracy(wordId) {
  const record = progress.get(wordId);
  if (!record || !record.seen) return { seen: 0, correct: 0, wrong: 0, accuracy: null, box: 1 };
  return {
    seen: record.seen,
    correct: record.correct,
    wrong: record.wrong,
    accuracy: record.seen ? record.correct / record.seen : null,
    box: record.box,
  };
}

export function getBoxCounts() {
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const record of progress.values()) {
    if (!record.seen) continue;
    counts[clamp(record.box, 1, 5)] += 1;
  }
  return counts;
}

export function getWeakWords(words, limit = 6) {
  return words
    .map((word) => ({ word, record: progress.get(word.id) }))
    .filter(({ record }) => record && record.seen > 0 && record.box < 5)
    .sort((a, b) => {
      const aAcc = a.record.correct / Math.max(1, a.record.seen);
      const bAcc = b.record.correct / Math.max(1, b.record.seen);
      return aAcc - bAcc || a.record.box - b.record.box || b.record.wrong - a.record.wrong;
    })
    .slice(0, limit);
}

/** Daten für ein JSON-Backup (ohne Einwilligung – Datenschutz bleibt bewusst). */
export function getLearnerBackup() {
  return {
    profile: clone(profile),
    settings: clone(settings),
    progress: [...progress.values()].map((record) => clone(record)),
  };
}

export function restoreLearnerBackup(data) {
  // Wird nach dem Neuladen der Seite wirksam; hier nur validiert.
  if (!data || typeof data !== "object") return false;
  return Boolean(data.profile || data.progress);
}

export { localDayKey, DEFAULT_SETTINGS, DEFAULT_PROFILE, makeWordId };
