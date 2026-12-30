/*
 * Games Scorer: a score sheet for card games.
 *
 * Defines three elements:
 *   <games-scorer-view>   the score sheet itself
 *   <games-scorer-card>   a dashboard card wrapping the view (type: custom:games-scorer-card)
 *   <games-scorer-panel>  the sidebar page wrapping the view
 *
 * All data lives in Home Assistant and arrives over the games_scorer/subscribe
 * WebSocket command, so every device shows the same game. Scores are added
 * one at a time per player, like a paper Scrabble score sheet.
 */

const DOMAIN = "games_scorer";
const MAX_NAME = 12;
const MAX_GAME_NAME = 30;

const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const parseScore = (text) => {
  const t = String(text ?? "").trim().replace(/[\u2212\u2013]/g, "-");
  if (t === "") return { ok: true, value: null };
  if (!/^[-+]?\d+$/.test(t)) return { ok: false };
  const value = parseInt(t, 10);
  if (Math.abs(value) > 1000000) return { ok: false };
  return { ok: true, value };
};

const sumOf = (player) => player.entries.reduce((t, e) => t + e.value, 0);

const signed = (n) => (n < 0 ? `\u2212${-n}` : `+${n}`);

const plain = (n) => (n < 0 ? `\u2212${-n}` : `${n}`);

const PALETTE = [
  "var(--blue-color, #2196f3)",
  "var(--deep-orange-color, #ff5722)",
  "var(--purple-color, #9c27b0)",
  "var(--teal-color, #009688)",
  "var(--pink-color, #e91e63)",
  "var(--indigo-color, #3f51b5)",
  "var(--brown-color, #795548)",
  "var(--cyan-color, #00acc1)",
  "var(--deep-purple-color, #673ab7)",
  "var(--blue-grey-color, #607d8b)",
];

const colourFor = (index) => PALETTE[index % PALETTE.length];

/** A player's own colour; it stays with them when the turn order changes. */
const playerColour = (player, index) =>
  colourFor(Number.isInteger(player.colour) ? player.colour : index);

const freeColour = (list) => {
  const used = new Set(list.map((p) => p.colour));
  let c = 0;
  while (used.has(c)) c += 1;
  return c;
};

/** Shuffle a copy of the list, making sure the order changes when it can. */
const shuffled = (list) => {
  if (list.length < 2) return list.slice();
  for (let tries = 0; tries < 20; tries++) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    if (out.some((x, i) => x !== list[i])) return out;
  }
  return list.slice().reverse();
};

/** "E wins with 120" or "Tie: A and B on 50" for a finished game. */
const winnerText = (game) => {
  const winners = game.players.filter((p) => (game.winners || []).includes(p.id));
  if (!winners.length) return "";
  const score = plain(sumOf(winners[0]));
  if (winners.length === 1) return `${winners[0].name} wins with ${score}`;
  const names = winners.map((p) => p.name);
  const list = `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Tie: ${list} on ${score}`;
};

/** Rounds played: the most scores any one player has in the game. */
const roundsOf = (game) => game.players.reduce((m, p) => Math.max(m, p.entries.length), 0);

const roundsText = (game) => {
  const n = roundsOf(game);
  return `${n} round${n === 1 ? "" : "s"}`;
};

const gameDate = (game) =>
  new Date(game.finished_at || game.saved_at || game.ended || game.created).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

// Narrowest a player's lane gets before players drop onto another row.
const LANE_MIN = 76;
const LANE_GAP = 6;

const STYLES = `
  :host {
    display: block;
    --gs-card: var(--card-background-color, var(--ha-card-background, #fff));
    --gs-text: var(--primary-text-color, #212121);
    --gs-muted: var(--secondary-text-color, #727272);
    --gs-line: var(--divider-color, rgba(0,0,0,.12));
    --gs-plus: var(--success-color, #2e9d4f);
    --gs-minus: var(--error-color, #db4437);
  }
  * { box-sizing: border-box; }
  .wrap { padding: 10px 8px 14px; }
  :host([fill]) { display: flex; flex-direction: column; min-height: 100%; }
  :host([fill]) .wrap { flex: 1; display: flex; flex-direction: column; }
  :host([fill]) .panel { margin-top: auto; }

  /* Lanes: one per player. When they don't fit, extra players drop onto
     another row (the count per row is set from the card's width). */
  .lanes {
    display: grid; gap: 10px 6px;
    grid-template-columns: repeat(var(--per-row, 4), minmax(0, 1fr));
  }
  .lane {
    display: flex; flex-direction: column; min-width: 0; border-radius: 16px; overflow: hidden;
    background: transparent; background: color-mix(in srgb, var(--pc) 4%, transparent);
  }
  .lane .head { border-bottom: 1px solid var(--pc); padding: 6px 0 4px; }
  .lane .lines { padding: 2px 0 4px; }
  .lane .foot { margin-top: auto; border-top: 1px solid var(--gs-line); padding: 8px 2px 10px; text-align: center; }
  button.cell {
    all: unset; display: flex; justify-content: center; align-items: center; width: 100%; min-height: 48px;
    cursor: pointer; color: var(--gs-text); -webkit-tap-highlight-color: transparent;
  }
  .chip {
    display: inline-flex; align-items: center; justify-content: center;
    min-width: 42px; height: 42px; padding: 0 10px; border-radius: 21px;
    background: var(--pc); color: #fff; font-weight: 700; font-size: 1.2em; letter-spacing: .02em;
    max-width: calc(100% - 8px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  button.cell.name:active .chip { transform: scale(.95); }

  .line { display: flex; align-items: stretch; min-height: 46px; }
  .line + .line { border-top: 1px solid var(--gs-line); }
  .line .l, .line .r { flex: 1 1 50%; min-width: 0; display: flex; align-items: center; justify-content: center; white-space: nowrap; }
  .line .l { font-size: 1.05em; font-weight: 500; color: var(--gs-muted); font-variant-numeric: tabular-nums; }
  .line .r { font-size: 1.15em; font-weight: 700; font-variant-numeric: tabular-nums; }
  .line .first { color: var(--gs-text); font-weight: 700; font-size: 1.15em; }
  .pos { color: var(--gs-plus); color: color-mix(in srgb, var(--gs-plus) 75%, var(--gs-text)); }
  .neg { color: var(--gs-minus); color: color-mix(in srgb, var(--gs-minus) 75%, var(--gs-text)); }
  .zero { color: var(--gs-muted); }
  .line button.n {
    all: unset; width: 100%; height: 100%; min-height: 46px; text-align: center; cursor: pointer;
    -webkit-tap-highlight-color: transparent; border-radius: 8px;
  }
  .line button.n:active, .line button.n:focus-visible { background: var(--secondary-background-color, rgba(0,0,0,.06)); }
  input.add {
    width: calc(100% - 6px); min-width: 0; height: 38px; margin: 4px 3px; text-align: center;
    font: inherit; font-size: 1.05em; font-weight: 700; padding: 0 2px;
    border-radius: 10px; border: 1px solid var(--gs-line);
    background: var(--gs-card); color: var(--gs-text);
    transition: border-color .15s;
  }
  input.add:focus { outline: none; border-color: var(--pc); }
  input[type="number"] { -moz-appearance: textfield; appearance: textfield; }
  input[type="number"]::-webkit-inner-spin-button,
  input[type="number"]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
  .box { position: relative; display: block; width: 100%; }
  .box .go {
    display: none; position: absolute; right: 0; bottom: -6px; z-index: 1;
    width: 28px; height: 28px; border-radius: 50%; border: none; padding: 0; cursor: pointer;
    background: var(--pc); color: #fff; font-size: 16px; line-height: 28px; text-align: center;
    -webkit-tap-highlight-color: transparent;
  }
  .box:focus-within .go { display: block; }
  input.add::placeholder { color: var(--gs-muted); opacity: .7; font-weight: 500; }
  .total {
    display: inline-block; min-width: 2.4em; padding: 4px 10px; border-radius: 14px;
    background: color-mix(in srgb, var(--pc) 12%, transparent); color: var(--gs-text);
    font-weight: 700; font-size: 1.3em; font-variant-numeric: tabular-nums;
  }

  /* The controls stay at the bottom of the screen while the sheet scrolls. */
  .panel {
    position: sticky; bottom: 0; z-index: 3; margin: 12px -8px -14px; padding: 8px 8px calc(10px + env(safe-area-inset-bottom, 0px));
    background: var(--gs-card); border-top: 1px solid var(--gs-line);
    border-radius: 0 0 var(--ha-card-border-radius, 12px) var(--ha-card-border-radius, 12px);
  }
  :host([fill]) .panel { border-radius: 0; }
  .actions { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
  .actions .btn { padding: 0 12px; }
  .btn {
    font: inherit; border: none; border-radius: 24px; min-height: 48px; padding: 0 18px;
    cursor: pointer; background: var(--secondary-background-color, #eee);
    color: var(--gs-text); font-size: 1em; font-weight: 500;
    -webkit-tap-highlight-color: transparent; transition: filter .15s, transform .05s;
  }
  .btn:active { filter: brightness(.95); }
  .btn.primary { background: var(--primary-color); color: var(--text-primary-color, #fff); flex: 1 1 100%; font-size: 1.1em; font-weight: 600; }
  .btn.grow { flex: 1 1 0; }
  .btn.outline { background: none; border: 1px solid var(--gs-line); color: var(--primary-color); }
  .btn.danger { background: var(--gs-minus); color: #fff; }
  .btn.ghost { background: none; color: var(--primary-color); }
  .btn:disabled { opacity: .5; cursor: default; }
  .empty-state { padding: 18px 8px; text-align: center; color: var(--gs-muted); }
  .welcome { padding: 28px 12px 12px; text-align: center; }
  .welcome .big { font-size: 2.6em; line-height: 1; }
  .welcome p { color: var(--gs-muted); margin: 10px 0 0; }
  .msg { color: var(--gs-minus); margin-top: 8px; min-height: 1.2em; text-align: center; }
  .wrap > .msg:empty { display: none; }

  dialog {
    border: none; border-radius: 20px; padding: 0; width: min(440px, 94vw);
    background: var(--gs-card); color: var(--gs-text);
    box-shadow: 0 4px 20px rgba(0,0,0,.2);
  }
  dialog::backdrop { background: rgba(0,0,0,.5); }
  .dlg { padding: 20px; }
  .dlg h2 { margin: 0 0 6px; font-size: 1.25em; }
  .dlg p { margin: 4px 0 12px; color: var(--gs-muted); }
  .field { display: flex; gap: 8px; align-items: center; margin: 10px 0; }
  .field label { min-width: 3.5em; font-weight: 700; font-size: 1.15em; color: var(--primary-color); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 6em; }
  .field input {
    flex: 1; min-width: 0; font: inherit; font-size: 1.3em; min-height: 52px; padding: 0 14px;
    border-radius: 14px; border: 1px solid var(--gs-line);
    background: var(--secondary-background-color, #f5f5f5); color: var(--gs-text);
  }
  .field input:focus { outline: 2px solid var(--primary-color); outline-offset: 0; }
  .pm { min-width: 52px; font-size: 1.3em; padding: 0; }
  .row { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
  .past { max-height: 60vh; overflow-y: auto; margin: 8px -4px; }
  .past-item { padding: 12px 4px; border-bottom: 1px solid var(--gs-line); display: flex; gap: 8px; align-items: center; }
  .past-item:last-child { border-bottom: none; }
  .past-item .info { flex: 1; min-width: 0; }
  .past-item .when { color: var(--gs-muted); font-size: .85em; margin-top: 2px; }
  .past-item .scores { font-size: 1.05em; display: flex; flex-wrap: wrap; gap: 6px; }
  .past-item .ps { display: inline-flex; align-items: center; gap: 4px; }
  .past-item .result { margin-top: 4px; font-size: .95em; }
  .past-btns { display: flex; flex-direction: column; gap: 4px; flex: none; }
  .past-btns .btn { min-height: 40px; padding: 0 14px; }
  .label { font-size: .85em; font-weight: 600; color: var(--gs-muted); margin: 14px 0 6px; text-transform: uppercase; letter-spacing: .04em; }
  .game-title {
    all: unset; display: block; margin: 0 auto 10px; padding: 4px 12px; border-radius: 12px; cursor: pointer;
    text-align: center; font-size: 1.25em; font-weight: 700; color: var(--gs-text);
    max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    -webkit-tap-highlight-color: transparent;
  }
  .game-title.unnamed { font-size: .95em; font-weight: 500; color: var(--gs-muted); }
  .game-title:active { background: var(--secondary-background-color, rgba(0,0,0,.06)); }
  .past-item .gname { font-weight: 700; margin-bottom: 2px; }
  .game-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
  .pick.chosen-game { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
  .label-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .label-row .label { margin-bottom: 6px; }
  .btn.small { min-height: 36px; padding: 0 12px; margin-top: 8px; font-size: .95em; }
  .chosen, .known { display: flex; flex-wrap: wrap; gap: 6px; }
  .chosen { min-height: 44px; align-items: center; }
  .hint { color: var(--gs-muted); font-size: .95em; }
  .pick {
    font: inherit; font-size: 1em; font-weight: 600; min-height: 40px; padding: 0 14px; border-radius: 20px;
    border: 1px solid var(--gs-line); background: none; color: var(--gs-text); cursor: pointer;
    -webkit-tap-highlight-color: transparent; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .pick.on { background: var(--pc); border-color: var(--pc); color: #fff; }
  .pick.on .x { opacity: .8; font-size: .85em; margin-left: 2px; }
  .pick.picked { background: var(--secondary-background-color, rgba(0,0,0,.06)); color: var(--gs-muted); }
  .field .btn { min-height: 52px; }
  .seg { display: flex; gap: 6px; margin: 10px 0; }
  .seg .btn { flex: 1; border: 1px solid var(--gs-line); background: none; }
  .seg .btn.on { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: var(--primary-color); }
  .preview { text-align: center; font-size: 1.15em; font-weight: 600; margin: 12px 0 4px; }
  .banner {
    text-align: center; padding: 12px 8px; margin-bottom: 10px; border-radius: 14px;
    background: var(--secondary-background-color, rgba(0,0,0,.04));
  }
  .banner .big { font-size: 1.3em; font-weight: 700; }
  .banner .sub { color: var(--gs-muted); font-size: .9em; margin-top: 2px; }
  .lane.won .foot { border-top-color: var(--pc); }
  .past-item .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--pc); display: inline-block; }
`;

class GamesScorerView extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._state = null;
    this._error = "";
    this._unsub = null;
    this._subscribing = false;
    this._dialogOpen = false;
    this._pushedHistory = false;
    this._drafts = {};
    this._sheetMsg = "";
    this._onPopState = this._onPopState.bind(this);
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first || (!this._unsub && !this._subscribing)) this._subscribe();
    if (first) this._render();
  }

  get hass() {
    return this._hass;
  }

  connectedCallback() {
    window.addEventListener("popstate", this._onPopState);
    if (this._hass && !this._unsub) this._subscribe();
    this._render();
  }

  disconnectedCallback() {
    window.removeEventListener("popstate", this._onPopState);
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._dialogOpen) this._closeDialog(true);
    if (this._unsub) {
      const unsub = this._unsub;
      this._unsub = null;
      Promise.resolve(unsub).then((fn) => fn && fn()).catch(() => {});
    }
  }

  async _subscribe() {
    if (!this._hass || !this.isConnected || this._subscribing) return;
    this._subscribing = true;
    try {
      this._unsub = await this._hass.connection.subscribeMessage(
        (state) => {
          this._state = state;
          this._error = "";
          this._render();
        },
        { type: `${DOMAIN}/subscribe` }
      );
    } catch (err) {
      this._error =
        err && err.code === "unknown_command"
          ? "Games Scorer isn't set up yet. Add it under Settings > Devices & services."
          : `Couldn't load scores: ${(err && err.message) || err}`;
      this._render();
    } finally {
      this._subscribing = false;
    }
  }

  async _call(type, data = {}) {
    try {
      const result = await this._hass.callWS({ type: `${DOMAIN}/${type}`, ...data });
      if (result && result.current) {
        this._state = result;
        this._render();
      }
      return result;
    } catch (err) {
      throw new Error((err && err.message) || "Something went wrong");
    }
  }

  // ---------- main sheet ----------

  _render() {
    const root = this.shadowRoot;
    if (!root.querySelector("style")) {
      root.innerHTML = `<style>${STYLES}</style><div class="wrap"></div><dialog></dialog>`;
      const wrap = root.querySelector(".wrap");
      wrap.addEventListener("click", (ev) => this._onSheetClick(ev));
      wrap.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" && ev.target.matches("input.add")) {
          ev.preventDefault();
          this._addScore(ev.target.dataset.player, true);
        }
      });
      wrap.addEventListener("input", (ev) => {
        if (ev.target.matches("input.add")) this._drafts[ev.target.dataset.player] = ev.target.value;
      });
      // Tapping out of a score box saves what's in it.
      wrap.addEventListener("focusout", (ev) => {
        if (this._rendering || !ev.target.matches("input.add")) return;
        this._addScore(ev.target.dataset.player, false);
      });
      wrap.addEventListener("pointerdown", (ev) => {
        // The arrow keeps the box focused (and the keyboard up) while it saves.
        if (ev.target.closest(".go")) ev.preventDefault();
        // Hold refreshes until the tap finishes, so the button under the
        // finger isn't replaced before its click lands.
        this._pointerDown = true;
      });
      const release = () => {
        if (!this._pointerDown) return;
        setTimeout(() => {
          this._pointerDown = false;
          if (this._renderPending) {
            this._renderPending = false;
            this._render();
          }
        }, 60);
      };
      window.addEventListener("pointerup", release, true);
      window.addEventListener("pointercancel", release, true);
      const dlg = root.querySelector("dialog");
      dlg.addEventListener("cancel", (ev) => {
        ev.preventDefault();
        this._closeDialog();
      });
      dlg.addEventListener("click", (ev) => {
        if (ev.target === dlg) this._closeDialog();
      });
    }
    const wrap = root.querySelector(".wrap");
    if (this._pointerDown && this._state) {
      this._renderPending = true;
      return;
    }
    this._rendering = true;
    try {
      this._renderSheet(root, wrap);
    } finally {
      this._rendering = false;
    }
  }

  _renderSheet(root, wrap) {
    // Remember which score box had focus so a refresh doesn't drop the keyboard.
    const active = root.activeElement;
    const focusPid = active && active.matches && active.matches("input.add") ? active.dataset.player : null;

    if (this._error) {
      wrap.innerHTML = `<div class="empty-state">${esc(this._error)}</div>`;
      return;
    }
    if (!this._state) {
      wrap.innerHTML = `<div class="empty-state">Loading…</div>`;
      return;
    }

    const game = this._state.current;
    const players = game.players;
    const pastCount = this._state.past.length;
    const pastBtn = pastCount
      ? `<button class="btn grow" data-act="past">Past games (${pastCount})</button>`
      : "";

    if (!players.length) {
      wrap.innerHTML = `
        <div class="welcome"><div class="big">🃏</div><p>Pick who's playing to start.</p></div>
        <div class="panel">
          <div class="actions">
            <button class="btn primary" data-act="setup">Add players</button>
            ${pastBtn}
          </div>
        </div>`;
      return;
    }

    for (const pid of Object.keys(this._drafts)) {
      if (!players.some((p) => p.id === pid)) delete this._drafts[pid];
    }

    // Each lane reads like a paper score sheet: the running total on the
    // left and the next score on the right; the last line holds the box for
    // the score still to come.
    const scoreClass = (n) => (n > 0 ? "pos" : n < 0 ? "neg" : "zero");
    const finished = !!game.finished_at;
    const winners = game.winners || [];
    const lanes = players
      .map((p, i) => {
        const entries = p.entries;
        const draft = this._drafts[p.id] ?? "";
        const box = finished
          ? ""
          : `<span class="box"><input class="add" data-player="${esc(p.id)}" type="number" step="1" autocomplete="off" enterkeyhint="next" placeholder="+" aria-label="Next score for ${esc(p.name)}" value="${esc(draft)}"><button class="go" data-act="go" data-player="${esc(p.id)}" tabindex="-1" aria-label="Save and go to the next player">→</button></span>`;
        let lines;
        if (!entries.length) {
          lines = `<div class="line"><div class="l"></div><div class="r">${box}</div></div>`;
        } else {
          let total = 0;
          lines = entries
            .map((e, k) => {
              total += e.value;
              const left =
                k === 0 && !finished
                  ? `<button class="n first" data-act="entry" data-player="${esc(p.id)}" data-entry="${esc(e.id)}" aria-label="Edit ${esc(p.name)}'s first score">${plain(e.value)}</button>`
                  : plain(total);
              const next = entries[k + 1];
              const right = next && finished
                ? `<span class="${scoreClass(next.value)}">${signed(next.value)}</span>`
                : next
                ? `<button class="n ${scoreClass(next.value)}" data-act="entry" data-player="${esc(p.id)}" data-entry="${esc(next.id)}" aria-label="Edit ${esc(p.name)}'s score">${signed(next.value)}</button>`
                : box;
              return `<div class="line"><div class="l">${left}</div><div class="r">${right}</div></div>`;
            })
            .join("");
        }
        const won = finished && winners.includes(p.id);
        return `<div class="lane${won ? " won" : ""}" style="--pc:${playerColour(p, i)}">
          <div class="head"><button class="cell name" data-act="player" data-player="${esc(p.id)}" aria-label="Player ${esc(p.name)}"><span class="chip">${esc(p.name)}</span></button></div>
          <div class="lines">${lines}</div>
          <div class="foot"><span class="total">${won ? "🏆 " : ""}${plain(sumOf(p))}</span></div>
        </div>`;
      })
      .join("");
    const anyScores = players.some((p) => p.entries.length);

    wrap.innerHTML = `
      <button class="game-title${game.name ? "" : " unnamed"}" data-act="rename" aria-label="Name this game">${
        game.name ? esc(game.name) : "Name this game"
      }</button>
      ${
        finished
          ? `<div class="banner"><div class="big">🏆 ${esc(winnerText(game))}</div><div class="sub">${game.low_wins ? "Lowest score wins" : "Highest score wins"}</div></div>`
          : ""
      }
      <div class="lanes" style="--per-row:${this._perRow(players.length)}">${lanes}</div>
      <div class="msg">${esc(this._sheetMsg)}</div>
      ${anyScores || finished ? "" : `<div class="empty-state">Tap a box under a letter to add that player's score.</div>`}
      <div class="panel">
        <div class="actions">
          ${
            finished
              ? `<button class="btn outline grow" data-act="undoend">Undo end</button>`
              : `<button class="btn outline grow" data-act="addplayer">+ Player</button>
                 ${
                   anyScores
                     ? `<button class="btn outline grow" data-act="end">End game</button>`
                     : players.length > 1
                     ? `<button class="btn outline grow" data-act="shuffle" aria-label="Shuffle the turn order">🔀 Shuffle</button>`
                     : ""
                 }`
          }
          <button class="btn outline grow" data-act="new">New game</button>
          ${pastBtn}
        </div>
      </div>`;
    this._watchWidth();

    if (focusPid) {
      const again = this._addInput(focusPid);
      if (again) {
        again.focus({ preventScroll: true });
        const end = again.value.length;
        try {
          again.setSelectionRange(end, end);
        } catch (_e) {
          /* not all inputs allow it */
        }
      }
    }
  }

  /** How many lanes fit on one row; extra players drop to the next row, balanced. */
  _perRow(count) {
    const width = this._width || this.getBoundingClientRect().width || 0;
    if (!width) return count;
    const fit = Math.max(1, Math.floor((width - 16 + LANE_GAP) / (LANE_MIN + LANE_GAP)));
    if (count <= fit) return count;
    const rows = Math.ceil(count / fit);
    return Math.ceil(count / rows);
  }

  _watchWidth() {
    if (this._resizeObserver || typeof ResizeObserver === "undefined") return;
    this._resizeObserver = new ResizeObserver((items) => {
      const width = items[0] && items[0].contentRect.width;
      if (!width || Math.abs(width - (this._width || 0)) < 1) return;
      this._width = width;
      const lanes = this.shadowRoot.querySelector(".lanes");
      if (lanes && this._state) {
        lanes.style.setProperty("--per-row", this._perRow(this._state.current.players.length));
      }
    });
    this._resizeObserver.observe(this);
  }

  _addInput(pid) {
    return Array.from(this.shadowRoot.querySelectorAll("input.add")).find(
      (el) => el.dataset.player === pid
    );
  }

  _flashSheet(text) {
    this._sheetMsg = text || "";
    const m = this.shadowRoot.querySelector(".wrap > .msg");
    if (m) m.textContent = this._sheetMsg;
  }

  /**
   * Save what's in a player's box. With advance (Enter or the arrow), move
   * straight on to the next player's box, as play passes to them.
   */
  async _addScore(pid, advance) {
    const input = this._addInput(pid);
    if (!input || !this._state) return;
    const text = input.value;
    const parsed = parseScore(text);
    if (!parsed.ok) return this._flashSheet("Use a whole number, like 5 or -2.");
    if (parsed.value === null) {
      if (advance) this._focusNext(pid);
      return;
    }
    this._flashSheet("");
    input.value = "";
    delete this._drafts[pid];
    if (advance) this._focusNext(pid);

    try {
      await this._call("add_score", { player_id: pid, value: parsed.value });
    } catch (err) {
      this._drafts[pid] = text;
      const back = this._addInput(pid);
      if (back) {
        back.value = text;
        back.focus();
      }
      this._flashSheet(err.message);
    }
  }

  _focusNext(pid) {
    const players = this._state.current.players;
    const idx = players.findIndex((p) => p.id === pid);
    const next = players[(idx + 1) % players.length];
    const nextInput = next && this._addInput(next.id);
    if (nextInput) nextInput.focus({ preventScroll: true });
  }

  _onSheetClick(ev) {
    const el = ev.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act;
    if (act === "setup") this._openNewGame();
    else if (act === "entry") this._openEditScore(el.dataset.player, el.dataset.entry);
    else if (act === "player") this._openPlayer(el.dataset.player);
    else if (act === "addplayer") this._openAddPlayer();
    else if (act === "new") this._openNewGame();
    else if (act === "past") this._openPast();
    else if (act === "end") this._openEndGame();
    else if (act === "rename") this._openRenameGame();
    else if (act === "shuffle") {
      el.disabled = true;
      this._call("shuffle_players").catch((err) => {
        el.disabled = false;
        this._flashSheet(err.message);
      });
    }
    else if (act === "undoend") {
      el.disabled = true;
      this._call("undo_end_game").catch((err) => {
        el.disabled = false;
        this._flashSheet(err.message);
      });
    }
    else if (act === "go") this._addScore(el.dataset.player, true);
  }

  // ---------- dialog plumbing ----------

  _dialog() {
    return this.shadowRoot.querySelector("dialog");
  }

  /**
   * Open the shared dialog. A history entry is pushed so the Android Back
   * button (and browser Back) closes the dialog instead of leaving the page.
   */
  _openDialog(html, setup) {
    const dlg = this._dialog();
    dlg.innerHTML = `<div class="dlg">${html}</div>`;
    if (!this._dialogOpen) {
      this._dialogOpen = true;
      try {
        dlg.showModal();
      } catch (_e) {
        dlg.setAttribute("open", "");
      }
      if (!this._pushedHistory) {
        history.pushState({ ...(history.state || {}), gamesScorerDialog: true }, "");
        this._pushedHistory = true;
      }
    }
    if (setup) setup(dlg);
  }

  _closeDialog(fromPop = false) {
    if (!this._dialogOpen) return;
    this._dialogOpen = false;
    const dlg = this._dialog();
    if (typeof dlg.close === "function") {
      if (dlg.open) dlg.close();
    } else {
      dlg.removeAttribute("open");
    }
    dlg.innerHTML = "";
    if (this._pushedHistory) {
      this._pushedHistory = false;
      if (!fromPop) history.back();
    }
  }

  _onPopState() {
    if (this._dialogOpen) this._closeDialog(true);
  }

  _setMsg(dlg, text) {
    const m = dlg.querySelector(".msg");
    if (m) m.textContent = text || "";
  }

  _busy(dlg, on) {
    dlg.querySelectorAll("button").forEach((b) => (b.disabled = on));
  }

  async _submit(dlg, fn) {
    this._busy(dlg, true);
    try {
      await fn();
      this._closeDialog();
    } catch (err) {
      this._busy(dlg, false);
      this._setMsg(dlg, err.message);
    }
  }

  _scoreField(id, label, value) {
    return `<div class="field">
      <label for="${id}">${esc(label)}</label>
      <input id="${id}" data-score type="number" step="1" autocomplete="off" enterkeyhint="done" value="${value === null || value === undefined ? "" : esc(value)}">
    </div>`;
  }

  _player(id) {
    return this._state.current.players.find((p) => p.id === id);
  }

  // ---------- dialogs ----------

  _openEditScore(playerId, entryId) {
    const player = this._player(playerId);
    if (!player) return;
    const idx = player.entries.findIndex((e) => e.id === entryId);
    if (idx < 0) return;
    const value = player.entries[idx].value;
    this._openDialog(
      `<h2>${esc(player.name)}: score ${idx + 1}</h2>
       ${this._scoreField("v", player.name, value)}
       <div class="msg"></div>
       <div class="row">
         <button class="btn grow" data-x="cancel">Cancel</button>
         <button class="btn primary grow" data-x="ok">Save</button>
       </div>
       <div class="row">
         <button class="btn ghost grow" data-x="delete">Delete this score</button>
       </div>`,
      (dlg) => {
        const input = dlg.querySelector("#v");
        input.setAttribute("enterkeyhint", "done");
        const go = () => {
          const parsed = parseScore(input.value);
          if (!parsed.ok || parsed.value === null) return this._setMsg(dlg, "Use a whole number.");
          this._submit(dlg, () =>
            this._call("set_score", { player_id: playerId, entry_id: entryId, value: parsed.value })
          );
        };
        input.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), go()));
        dlg.querySelector('[data-x="cancel"]').onclick = () => this._closeDialog();
        dlg.querySelector('[data-x="ok"]').onclick = go;
        const del = dlg.querySelector('[data-x="delete"]');
        del.onclick = () => {
          if (!del.classList.contains("danger")) {
            del.classList.remove("ghost");
            del.classList.add("danger");
            del.textContent = "Tap again to delete";
            return;
          }
          this._submit(dlg, () =>
            this._call("delete_score", { player_id: playerId, entry_id: entryId })
          );
        };
        input.focus();
        input.select();
      }
    );
  }

  _openPlayer(playerId) {
    const player = this._player(playerId);
    if (!player) return;
    const hasScores = player.entries.length > 0;
    this._openDialog(
      `<h2>Player</h2>
       <div class="field"><input id="name" type="text" maxlength="${MAX_NAME}" autocomplete="off" autocapitalize="words" enterkeyhint="done" value="${esc(player.name)}"></div>
       <div class="msg"></div>
       <div class="row">
         <button class="btn grow" data-x="cancel">Cancel</button>
         <button class="btn primary grow" data-x="ok">Save</button>
       </div>
       <div class="row">
         <button class="btn ghost grow" data-x="remove">Remove ${esc(player.name)}</button>
       </div>`,
      (dlg) => {
        const input = dlg.querySelector("#name");
        const go = () => {
          const name = input.value.trim();
          if (!name) return this._setMsg(dlg, "Type a letter or name.");
          this._submit(dlg, () => this._call("rename_player", { player_id: playerId, name }));
        };
        input.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), go()));
        dlg.querySelector('[data-x="cancel"]').onclick = () => this._closeDialog();
        dlg.querySelector('[data-x="ok"]').onclick = go;
        const rm = dlg.querySelector('[data-x="remove"]');
        rm.onclick = () => {
          if (!rm.classList.contains("danger")) {
            rm.classList.remove("ghost");
            rm.classList.add("danger");
            rm.textContent = hasScores
              ? `Tap again to remove ${player.name} and their scores`
              : `Tap again to remove ${player.name}`;
            return;
          }
          this._submit(dlg, () => this._call("remove_player", { player_id: playerId }));
        };
        input.focus();
        input.select();
      }
    );
  }

  _openAddPlayer() {
    this._openDialog(
      `<h2>Add player</h2>
       <div class="field"><input id="name" type="text" maxlength="${MAX_NAME}" autocomplete="off" autocapitalize="words" enterkeyhint="done"></div>
       <div class="msg"></div>
       <div class="row">
         <button class="btn grow" data-x="cancel">Cancel</button>
         <button class="btn primary grow" data-x="ok">Add</button>
       </div>`,
      (dlg) => {
        const input = dlg.querySelector("#name");
        const go = () => {
          const name = input.value.trim();
          if (!name) return this._setMsg(dlg, "Type a letter or name.");
          this._submit(dlg, () => this._call("add_player", { name }));
        };
        input.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), go()));
        dlg.querySelector('[data-x="cancel"]').onclick = () => this._closeDialog();
        dlg.querySelector('[data-x="ok"]').onclick = go;
        input.focus();
      }
    );
  }

  /** Names from the current and past games, most recent first, no repeats. */
  _knownNames() {
    const seen = new Set();
    const names = [];
    const games = [this._state.current, ...this._state.past];
    for (const g of games) {
      for (const p of g.players) {
        const key = p.name.trim().toLowerCase();
        if (key && !seen.has(key)) {
          seen.add(key);
          names.push(p.name.trim());
        }
      }
    }
    return names;
  }

  /** Game names used before, most recent first, no repeats. */
  _knownGameNames() {
    const seen = new Set();
    const names = [];
    for (const g of [this._state.current, ...this._state.past]) {
      const n = (g.name || "").trim();
      if (n && !seen.has(n.toLowerCase())) {
        seen.add(n.toLowerCase());
        names.push(n);
      }
    }
    return names;
  }

  /** Markup for the game-name box plus chips of names used before. */
  _gameNameField(current) {
    const known = this._knownGameNames();
    return `<div class="label">Game</div>
       ${
         known.length
           ? `<div class="game-chips">${known
               .map((n) => `<button class="pick" data-game="${esc(n)}">${esc(n)}</button>`)
               .join("")}</div>`
           : ""
       }
       <div class="field"><input id="gamename" type="text" maxlength="${MAX_GAME_NAME}" autocomplete="off" autocapitalize="words" enterkeyhint="done" placeholder="Name this game (optional)" value="${esc(current || "")}"></div>`;
  }

  _wireGameNameField(dlg) {
    const input = dlg.querySelector("#gamename");
    const mark = () => {
      const v = input.value.trim().toLowerCase();
      dlg.querySelectorAll("[data-game]").forEach((b) =>
        b.classList.toggle("chosen-game", b.dataset.game.toLowerCase() === v)
      );
    };
    dlg.querySelectorAll("[data-game]").forEach((b) => {
      b.onclick = () => {
        input.value = input.value.trim().toLowerCase() === b.dataset.game.toLowerCase() ? "" : b.dataset.game;
        mark();
      };
    });
    input.addEventListener("input", mark);
    mark();
    return input;
  }

  _openRenameGame() {
    const game = this._state.current;
    this._openDialog(
      `<h2>Name this game</h2>
       ${this._gameNameField(game.name)}
       <div class="msg"></div>
       <div class="row">
         <button class="btn grow" data-x="cancel">Cancel</button>
         <button class="btn primary grow" data-x="ok">Save</button>
       </div>`,
      (dlg) => {
        const input = this._wireGameNameField(dlg);
        const go = () =>
          this._submit(dlg, () => this._call("rename_game", { name: input.value.trim() }));
        input.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), go()));
        dlg.querySelector('[data-x="cancel"]').onclick = () => this._closeDialog();
        dlg.querySelector('[data-x="ok"]').onclick = go;
        input.focus();
      }
    );
  }

  /** Pick who's playing: tap past players, or add a new one by name. */
  _openNewGame() {
    const game = this._state.current;
    const hasScores = game.players.some((p) => p.entries.length);
    const fresh = !game.players.length && !hasScores;
    const note = fresh
      ? ""
      : hasScores
      ? "The game you're on is saved to Past games, where you can load it again."
      : "The game you're on has no scores, so it won't be kept.";
    const known = this._knownNames();
    let chosen = game.players.map((p, i) => ({
      name: p.name,
      colour: Number.isInteger(p.colour) ? p.colour : i,
    }));

    this._openDialog(
      `<h2>${fresh ? "Who's playing?" : "New game"}</h2>
       ${note ? `<p>${note}</p>` : ""}
       ${this._gameNameField(game.name)}
       <div class="label-row"><div class="label">Playing, in turn order</div><button class="btn ghost small" data-x="shuffle">🔀 Shuffle</button></div>
       <div class="chosen"></div>
       ${
         known.length
           ? `<div class="label">Players from past games</div><div class="known"></div>`
           : ""
       }
       <div class="label">Add a new player</div>
       <div class="field">
         <input id="name" type="text" maxlength="${MAX_NAME}" autocomplete="off" autocapitalize="words" enterkeyhint="done" placeholder="Name or letter">
         <button class="btn" data-x="add">Add</button>
       </div>
       <div class="msg"></div>
       <div class="row">
         <button class="btn grow" data-x="cancel">Cancel</button>
         <button class="btn primary grow" data-x="ok">Start game</button>
       </div>`,
      (dlg) => {
        const input = dlg.querySelector("#name");
        const start = dlg.querySelector('[data-x="ok"]');
        const has = (name) => chosen.some((c) => c.name.toLowerCase() === name.toLowerCase());
        const shuffleBtn = dlg.querySelector('[data-x="shuffle"]');

        const draw = () => {
          const box = dlg.querySelector(".chosen");
          box.innerHTML = chosen.length
            ? chosen
                .map(
                  (c, i) =>
                    `<button class="pick on" style="--pc:${colourFor(c.colour)}" data-remove="${i}" aria-label="Remove ${esc(c.name)}">${esc(c.name)} <span class="x">✕</span></button>`
                )
                .join("")
            : `<div class="hint">Tap a player below, or add a new one.</div>`;
          box.querySelectorAll("[data-remove]").forEach((b) => {
            b.onclick = () => {
              chosen.splice(Number(b.dataset.remove), 1);
              draw();
            };
          });
          const knownBox = dlg.querySelector(".known");
          if (knownBox) {
            knownBox.innerHTML = known
              .map(
                (n) =>
                  `<button class="pick${has(n) ? " picked" : ""}" data-name="${esc(n)}">${has(n) ? "✓ " : "+ "}${esc(n)}</button>`
              )
              .join("");
            knownBox.querySelectorAll("[data-name]").forEach((b) => {
              b.onclick = () => {
                const n = b.dataset.name;
                if (has(n)) chosen = chosen.filter((c) => c.name.toLowerCase() !== n.toLowerCase());
                else if (chosen.length >= 12) return this._setMsg(dlg, "Up to 12 players.");
                else chosen.push({ name: n, colour: freeColour(chosen) });
                this._setMsg(dlg, "");
                draw();
              };
            });
          }
          start.disabled = !chosen.length;
          shuffleBtn.disabled = chosen.length < 2;
        };

        const add = () => {
          const n = input.value.trim();
          if (!n) return;
          if (has(n)) return this._setMsg(dlg, `${n} is already playing.`);
          if (chosen.length >= 12) return this._setMsg(dlg, "Up to 12 players.");
          chosen.push({ name: n, colour: freeColour(chosen) });
          input.value = "";
          this._setMsg(dlg, "");
          draw();
          input.focus();
        };

        input.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), add()));
        dlg.querySelector('[data-x="add"]').onclick = add;
        dlg.querySelector('[data-x="cancel"]').onclick = () => this._closeDialog();
        shuffleBtn.onclick = () => {
          chosen = shuffled(chosen);
          draw();
        };
        const gameName = this._wireGameNameField(dlg);
        gameName.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            input.focus();
          }
        });
        start.onclick = () => {
          if (input.value.trim()) add();
          if (!chosen.length) return;
          this._submit(dlg, () =>
            this._call("new_game", {
              players: chosen.map((c) => c.name),
              colours: chosen.map((c) => c.colour),
              name: gameName.value.trim(),
            })
          );
        };
        draw();
        if (!known.length) input.focus();
      }
    );
  }

  _openEndGame() {
    const game = this._state.current;
    let low = !!game.low_wins;
    this._openDialog(
      `<h2>End the game?</h2>
       <p>This names the winner and stops scoring. You can undo it.</p>
       <div class="seg" role="radiogroup" aria-label="Who wins">
         <button class="btn" data-low="0" role="radio">Highest wins</button>
         <button class="btn" data-low="1" role="radio">Lowest wins</button>
       </div>
       <div class="preview"></div>
       <div class="msg"></div>
       <div class="row">
         <button class="btn grow" data-x="cancel">Cancel</button>
         <button class="btn primary grow" data-x="ok">End game</button>
       </div>`,
      (dlg) => {
        const totals = game.players.map((p) => sumOf(p));
        const update = () => {
          dlg.querySelectorAll("[data-low]").forEach((b) => {
            const on = (b.dataset.low === "1") === low;
            b.classList.toggle("on", on);
            b.setAttribute("aria-checked", on ? "true" : "false");
          });
          const best = low ? Math.min(...totals) : Math.max(...totals);
          const preview = {
            ...game,
            winners: game.players.filter((p, i) => totals[i] === best).map((p) => p.id),
          };
          dlg.querySelector(".preview").textContent = `🏆 ${winnerText(preview)}`;
        };
        dlg.querySelectorAll("[data-low]").forEach((b) => {
          b.onclick = () => {
            low = b.dataset.low === "1";
            update();
          };
        });
        dlg.querySelector('[data-x="cancel"]').onclick = () => this._closeDialog();
        dlg.querySelector('[data-x="ok"]').onclick = () =>
          this._submit(dlg, () => this._call("end_game", { low_wins: low }));
        update();
      }
    );
  }

  _openPast() {
    const render = () => {
      const past = this._state.past;
      if (!past.length) {
        this._closeDialog();
        return;
      }
      const items = past
        .map((g) => {
          const when = gameDate(g);
          const result = g.finished_at ? `🏆 ${esc(winnerText(g))}` : "Not finished";
          const scores = g.players
            .map(
              (p, i) =>
                `<span class="ps" style="--pc:${playerColour(p, i)}"><span class="dot"></span><b>${esc(p.name)}</b> ${plain(sumOf(p))}</span>`
            )
            .join("");
          return `<div class="past-item">
            <div class="info">
              ${g.name ? `<div class="gname">${esc(g.name)}</div>` : ""}
              <div class="scores">${scores}</div>
              <div class="result">${result}</div>
              <div class="when">${esc(when)} · ${roundsText(g)}</div>
            </div>
            <div class="past-btns">
              <button class="btn outline" data-load="${esc(g.id)}">Load</button>
              <button class="btn ghost" data-del="${esc(g.id)}">Delete</button>
            </div>
          </div>`;
        })
        .join("");
      const dlg = this._dialog();
      dlg.querySelector(".dlg").innerHTML = `
        <h2>Past games</h2>
        <p>Loading a game puts the one you're on into Past games, so nothing is lost.</p>
        <div class="past">${items}</div>
        <div class="msg"></div>
        <div class="row"><button class="btn grow" data-x="close">Close</button></div>`;
      dlg.querySelector('[data-x="close"]').onclick = () => this._closeDialog();
      dlg.querySelectorAll("[data-load]").forEach((b) => {
        b.onclick = () =>
          this._submit(dlg, () => this._call("load_game", { game_id: b.dataset.load }));
      });
      dlg.querySelectorAll("[data-del]").forEach((b) => {
        b.onclick = async () => {
          if (!b.classList.contains("danger")) {
            b.classList.remove("ghost");
            b.classList.add("danger");
            b.textContent = "Tap again";
            return;
          }
          b.disabled = true;
          try {
            await this._call("delete_past_game", { game_id: b.dataset.del });
            render();
          } catch (err) {
            b.disabled = false;
            this._setMsg(dlg, err.message);
          }
        };
      });
    };
    this._openDialog("", render);
  }
}

class GamesScorerCard extends HTMLElement {
  setConfig(config) {
    this._config = config || {};
    this._build();
  }

  set hass(hass) {
    this._hass = hass;
    this._build();
    this._view.hass = hass;
  }

  _build() {
    if (this._view) {
      if (this._titleEl) this._titleEl.textContent = this._config.title || "";
      return;
    }
    const card = document.createElement("ha-card");
    this._titleEl = document.createElement("div");
    this._titleEl.style.cssText =
      "padding:12px 16px 0;font-size:1.2em;font-weight:500;color:var(--primary-text-color)";
    this._titleEl.textContent = (this._config && this._config.title) || "";
    this._view = document.createElement("games-scorer-view");
    card.appendChild(this._titleEl);
    card.appendChild(this._view);
    this.appendChild(card);
  }

  getCardSize() {
    return 6;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  static getStubConfig() {
    return {};
  }
}

class GamesScorerPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: flex; flex-direction: column; height: 100%; background: var(--primary-background-color); }
        .toolbar {
          display: flex; align-items: center; height: var(--header-height, 56px); padding: 0 8px; flex: none;
          background: var(--app-header-background-color, var(--primary-color));
          color: var(--app-header-text-color, var(--text-primary-color, #fff));
          font-size: 20px;
        }
        .title { margin-left: 8px; }
        .content { flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch; display: flex; flex-direction: column; }
        .sheet { max-width: 720px; width: 100%; margin: 0 auto; background: var(--card-background-color, #fff); flex: 1; display: flex; flex-direction: column; }
        games-scorer-view { flex: 1; }
      </style>
      <div class="toolbar"><ha-menu-button></ha-menu-button><div class="title">Scores</div></div>
      <div class="content"><div class="sheet"><games-scorer-view fill></games-scorer-view></div></div>`;
    this._menu = this.shadowRoot.querySelector("ha-menu-button");
    this._view = this.shadowRoot.querySelector("games-scorer-view");
  }

  set hass(hass) {
    this._menu.hass = hass;
    this._view.hass = hass;
  }

  set narrow(narrow) {
    this._menu.narrow = narrow;
  }

  set panel(_panel) {}
}

if (!customElements.get("games-scorer-view")) customElements.define("games-scorer-view", GamesScorerView);
if (!customElements.get("games-scorer-card")) customElements.define("games-scorer-card", GamesScorerCard);
if (!customElements.get("games-scorer-panel")) customElements.define("games-scorer-panel", GamesScorerPanel);

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "games-scorer-card")) {
  window.customCards.push({
    type: "games-scorer-card",
    name: "Games Scorer",
    description: "A score sheet for card games: letters on top, scores added one at a time with running totals.",
  });
}
