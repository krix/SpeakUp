/** Sticker-Album: Lernerfolge sammeln und Fortschritt sehen. */
import * as learner from "../core/learner.js";
import { getStickerCounts } from "../core/stickers.js";
import { icon, esc, showToast, formatDate, attachImageFallbacks } from "../ui/dom.js";
import { sfx } from "../ui/sfx.js";

const FILTERS = [
  { id: "all", label: "Alle" },
  { id: "lesson", label: "Kapitel" },
  { id: "achievement", label: "Erfolge" },
];

const CATEGORY_LABELS = {
  lesson: "Kapitel",
  achievement: "Erfolg",
};

/** Stabile, leicht unterschiedliche Drehungen – wie von Hand aufgeklebt. */
const TILT_STEPS = [-2.4, 1.6, -1.2, 2.1, -1.8, 1.1];

function stickerSeed(id) {
  let hash = 0;
  for (const character of String(id || "")) {
    hash = (hash * 31 + character.charCodeAt(0)) | 0;
  }
  return Math.abs(hash);
}

function stickerTilt(id) {
  return TILT_STEPS[stickerSeed(id) % TILT_STEPS.length];
}

function stickerArt(sticker, earned) {
  const seed = stickerSeed(sticker.id);
  const tilt = stickerTilt(sticker.id);
  const tapeTilt = ((seed % 7) - 3) * 1.1;
  const tapeShift = ((seed % 5) - 2) * 3;

  return `
    <div class="sticker-art" style="--tilt:${tilt}deg; --tape-tilt:${tapeTilt.toFixed(1)}deg; --tape-x:${tapeShift}px" aria-hidden="true">
      ${sticker.art ? `<img src="${esc(sticker.art)}" alt="" loading="lazy" decoding="async" data-fallback-image>` : ""}
      <span class="sticker-art-fallback" data-fallback${sticker.art ? " hidden" : ""}>${esc(sticker.icon)}</span>
      ${earned ? '<span class="sticker-tape"></span>' : ""}
    </div>`;
}

export function renderStickers(main) {
  let filter = "all";
  let alive = true;

  function draw() {
    const profile = learner.getProfile();
    const states = learner.getStickerStates();
    const counts = getStickerCounts(states);
    const points = Math.max(0, Number(profile?.points) || 0);
    const percent = counts.total ? Math.round((counts.earned / counts.total) * 100) : 0;
    const visible = filter === "all" ? states : states.filter((sticker) => sticker.category === filter);

    const filterButtons = FILTERS.map((item) => {
      const total = item.id === "all" ? counts.total : counts[item.id] || 0;
      return `
        <button type="button" class="chip ${filter === item.id ? "is-active" : ""}"
                data-filter="${item.id}" aria-pressed="${filter === item.id}">
          ${esc(item.label)} <span>${total}</span>
        </button>`;
    }).join("");

    const cards = visible.map((sticker) => {
      const earned = Boolean(sticker.earned);
      const goal = Math.max(1, Number(sticker.goal) || 1);
      const current = Math.min(goal, Math.max(0, Number(sticker.current) || 0));
      const remaining = Math.max(0, goal - current);
      const progressPercent = Math.round((current / goal) * 100);
      const category = CATEGORY_LABELS[sticker.category] || "Sticker";

      const footer = earned
        ? `<span class="sticker-owned">${icon("check")} ${sticker.earnedAt ? `Gesammelt am ${esc(formatDate(sticker.earnedAt))}` : "Gesammelt"}</span>`
        : `
          <div class="sticker-progress">
            <div class="sticker-progress-label">
              <span>${current}/${goal} ${goal === 1 ? "Schritt" : "Schritte"}</span>
              <span>Noch ${remaining}</span>
            </div>
            <div class="progress-track" role="progressbar" aria-valuenow="${progressPercent}"
                 aria-valuemin="0" aria-valuemax="100"
                 aria-label="Fortschritt für ${esc(sticker.title)}">
              <div class="progress-fill" style="width:${progressPercent}%"></div>
            </div>
          </div>`;

      return `
        <article class="sticker-card ${earned ? "is-earned" : "is-locked"} sticker-${esc(sticker.category)}">
          ${stickerArt(sticker, earned)}
          <div class="sticker-body">
            <span class="sticker-tag">${esc(category)}</span>
            <strong>${esc(sticker.title)}</strong>
            <small>${esc(sticker.description)}</small>
          </div>
          <div class="sticker-footer">${footer}</div>
        </article>`;
    }).join("");

    main.innerHTML = `
      <div class="sticker-page">
        <section class="sticker-hero" aria-labelledby="sticker-title">
          <div class="sticker-hero-copy">
            <span class="sticker-hero-kicker">${icon("star")} Sammelalbum</span>
            <h1 id="sticker-title">Dein Stickeralbum</h1>
            <p>Jedes geübte Kapitel und jeder Erfolg bringt einen neuen Sticker auf deine Albumseite. Sammle sie alle – ganz ohne Kleben.</p>
            <div class="sticker-hero-stats">
              <span><strong>${counts.earned}</strong><small>von ${counts.total} Stickern</small></span>
              <span><strong>${points}</strong><small>Punkte gesammelt</small></span>
            </div>
            <div class="sticker-hero-progress">
              <div class="sticker-progress-label">
                <span>Dein Album</span><span>${percent} %</span>
              </div>
              <div class="progress-track" role="progressbar" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100" aria-label="Sticker-Album">
                <div class="progress-fill" style="width:${percent}%"></div>
              </div>
            </div>
          </div>
          <div class="sticker-hero-art" aria-hidden="true">
            <img class="sticker-hero-sticker" src="./assets/stickers/sternenstarter.webp" alt="" width="512" height="512">
            <img class="sticker-hero-sticker" src="./assets/stickers/kapitel-komplett.webp" alt="" width="512" height="512">
            <img class="sticker-hero-sticker" src="./assets/stickers/mix-profi.webp" alt="" width="512" height="512">
          </div>
        </section>

        <div class="callout info mt-2">
          ${icon("info")}
          <p class="mb-0"><strong>So geht's:</strong> Übe Wörter in einem Kapitel für Teil- und Komplett-Sticker und feiere Erfolge. Tippe oben auf deine Punkte, um zu sehen, welches Level wie viele Punkte braucht.</p>
        </div>

        <section aria-labelledby="sticker-list-title">
          <div class="section-head">
            <h2 id="sticker-list-title">Mein Album</h2>
            <p>${counts.earned} gesammelt · ${Math.max(0, counts.total - counts.earned)} noch zu schaffen</p>
          </div>
          <div class="chip-row" role="group" aria-label="Sticker filtern">${filterButtons}</div>
          <div class="sticker-grid">
            ${cards || `<div class="card center muted">In dieser Kategorie gibt es noch keine Sticker.</div>`}
          </div>
        </section>
      </div>`;

    attachImageFallbacks(main);

    main.querySelectorAll("[data-filter]").forEach((button) => {
      button.addEventListener("click", () => {
        filter = button.dataset.filter || "all";
        sfx.click();
        draw();
      });
    });
  }

  draw();

  // Nach neuen Wörtern oder einem Profilwechsel können Regeln nachträglich
  // zutreffen. Das einmalige Nachprüfen ist billig und hält das Album aktuell.
  learner
    .syncStickers()
    .then((collected) => {
      if (!alive || !collected.length) return;
      draw();
      showToast(`${collected.length} ${collected.length === 1 ? "neuer Sticker" : "neue Sticker"} für dich!`, {
        type: "success",
        iconName: "star",
      });
    })
    .catch((error) => {
      console.warn("[stickers] Sticker konnten nicht nachgeprüft werden", error);
    });

  return () => {
    alive = false;
  };
}
