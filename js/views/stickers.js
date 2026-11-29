/** Sticker-Album: Lernerfolge sammeln, Fortschritt sehen und Sticker kaufen. */
import * as learner from "../core/learner.js";
import { getStickerCounts } from "../core/stickers.js";
import { icon, esc, showToast, formatDate } from "../ui/dom.js";
import { sfx } from "../ui/sfx.js";
import { confetti } from "../ui/confetti.js";

const FILTERS = [
  { id: "all", label: "Alle" },
  { id: "lesson", label: "Kapitel" },
  { id: "achievement", label: "Erfolge" },
  { id: "shop", label: "Shop" },
];

const CATEGORY_LABELS = {
  lesson: "Kapitel",
  achievement: "Erfolg",
  shop: "Shop",
};

export function renderStickers(main) {
  let filter = "all";
  let alive = true;

  function draw() {
    const profile = learner.getProfile();
    const states = learner.getStickerStates();
    const counts = getStickerCounts(states);
    const balance = Math.max(0, Number(profile?.stickerPoints) || 0);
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

      let footer = "";
      if (sticker.category === "shop") {
        if (earned) {
          footer = `<span class="sticker-owned">${icon("check")} Im Album</span>`;
        } else {
          const affordable = balance >= sticker.cost;
          footer = `
            <button type="button" class="btn btn-small ${affordable ? "" : "btn-ghost"}"
                    data-buy="${esc(sticker.id)}" ${affordable ? "" : "disabled"}>
              ${icon("star", "icon-star")} ${affordable ? `${sticker.cost} Punkte` : `Noch ${sticker.cost - balance} Punkte`}
            </button>`;
        }
      } else if (earned) {
        footer = `<span class="sticker-owned">${icon("check")} ${sticker.earnedAt ? `Gesammelt am ${esc(formatDate(sticker.earnedAt))}` : "Gesammelt"}</span>`;
      } else {
        footer = `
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
      }

      return `
        <article class="sticker-card ${earned ? "is-earned" : "is-locked"} sticker-${esc(sticker.category)}">
          <div class="sticker-art" aria-hidden="true">${esc(sticker.icon)}</div>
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
            <h1 id="sticker-title">Deine Sticker</h1>
            <p>Jedes geübte Kapitel und jeder Erfolg bringt dich weiter. Mit deinen Extrapunkten holst du dir außerdem neue Lieblingssticker.</p>
            <div class="sticker-hero-stats">
              <span><strong>${counts.earned}</strong><small>von ${counts.total} Stickern</small></span>
              <span><strong>${balance}</strong><small>Punkte zum Tauschen</small></span>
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
            <span>🌟</span><span>🏅</span><span>🎁</span>
          </div>
        </section>

        <div class="callout info mt-2">
          ${icon("info")}
          <p class="mb-0"><strong>So geht's:</strong> Übe Wörter in einem Kapitel für Teil- und Komplett-Sticker, feiere Erfolge oder kaufe Shop-Sticker mit deinem Sticker-Guthaben. Deine Gesamtpunkte für Level bleiben dabei erhalten.</p>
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

    main.querySelectorAll("[data-filter]").forEach((button) => {
      button.addEventListener("click", () => {
        filter = button.dataset.filter || "all";
        sfx.click();
        draw();
      });
    });

    main.querySelectorAll("[data-buy]").forEach((button) => {
      button.addEventListener("click", async () => {
        if (button.disabled) return;
        button.disabled = true;
        sfx.click();
        try {
          const result = await learner.buySticker(button.dataset.buy);
          if (!alive) return;
          if (result.alreadyOwned) {
            showToast("Dieser Sticker ist schon in deinem Album.", { iconName: "star" });
            draw();
            return;
          }
          sfx.celebrate();
          confetti({ count: 45, originY: 0.4 });
          showToast(`${result.sticker.icon} ${result.sticker.title} ist jetzt in deinem Album!`, {
            type: "success",
            iconName: "star",
          });
          draw();
        } catch (error) {
          showToast(error?.message || "Der Sticker konnte nicht gekauft werden.", {
            type: "warn",
            iconName: "info",
          });
          if (alive && button.isConnected) button.disabled = false;
        }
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
