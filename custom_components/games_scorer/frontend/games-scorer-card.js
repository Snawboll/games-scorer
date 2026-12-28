/*
 * Games Scorer: a score sheet for card games.
 *
 * Defines three elements:
 *   <games-scorer-view>   the score sheet itself
 *   <games-scorer-card>   a dashboard card wrapping the view (type: custom:games-scorer-card)
 *   <games-scorer-panel>  the sidebar page wrapping the view
 *
 * All data lives in Home Assistant and arrives over the games_scorer/subscribe
 * WebSocket command, so every device shows the same game.
 */

const DOMAIN = "games_scorer";
const MAX_NAME = 12;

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

/** Split "E K B", "E,K,B" or "EKB" into player names. */
const parsePlayers = (text) => {
  const t = String(text ?? "").trim();
  if (!t) return [];
  const parts = /[\s,]/.test(t) ? t.split(/[\s,]+/) : Array.from(t);
  return parts.map((p) => p.trim()).filter(Boolean).map((p) => p.slice(0, MAX_NAME));
};

const totalsFor = (game) => {
  const totals = {};
  for (const p of game.players) totals[p.id] = 0;
  for (const r of game.rounds) {
    for (const p of game.players) {
      const s = r.scores[p.id];
      if (typeof s === "number") totals[p.id] += s;
    }
  }
  return totals;
};

const STYLES = `
  :host { display: block; }
  * { box-sizing: border-box; }
  .wrap { padding: 8px 8px 12px; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; table-layout: fixed; }
  th, td { text-align: center; padding: 0; border-bottom: 1px solid var(--divider-color, #ddd); }
  col.num { width: 2.4em; }
  col.add { width: 3.2em; }
  thead th {
    position: sticky; top: 0; z-index: 1;
    background: var(--card-background-color, var(--ha-card-background, #fff));
    border-bottom: 2px solid var(--divider-color, #ddd);
  }
  tfoot td {
    position: sticky; bottom: 0; z-index: 1;
    background: var(--card-background-color, var(--ha-card-background, #fff));
    border-top: 2px solid var(--divider-color, #ddd); border-bottom: none;
    font-weight: 700; font-size: 1.25em; padding: 10px 2px;
  }
  .rn { color: var(--secondary-text-color); font-size: 0.85em; }
  button.cell {
    all: unset; display: block; width: 100%; min-height: 48px; line-height: 48px;
    cursor: pointer; font-size: 1.15em; color: var(--primary-text-color);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    -webkit-tap-highlight-color: transparent;
  }
  button.cell:active, button.cell:focus-visible { background: var(--secondary-background-color, rgba(0,0,0,.06)); }
  button.cell.name { font-weight: 700; font-size: 1.3em; color: var(--primary-color); }
  button.cell.empty { color: var(--secondary-text-color); }
  button.cell.addp { color: var(--primary-color); font-size: 1.6em; }
  .actions { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
  .btn {
    font: inherit; border: none; border-radius: 10px; min-height: 48px; padding: 0 16px;
    cursor: pointer; background: var(--secondary-background-color, #eee);
    color: var(--primary-text-color); font-size: 1em;
    -webkit-tap-highlight-color: transparent;
  }
  .btn.primary { background: var(--primary-color); color: var(--text-primary-color, #fff); flex: 1 1 100%; font-size: 1.1em; font-weight: 600; }
  .btn.grow { flex: 1 1 0; }
  .btn.danger { background: var(--error-color, #db4437); color: #fff; }
  .btn.ghost { background: none; color: var(--primary-color); }
  .btn:disabled { opacity: .5; cursor: default; }
  .empty-state { padding: 16px 8px; text-align: center; color: var(--secondary-text-color); }
  .msg { color: var(--error-color, #db4437); margin-top: 8px; min-height: 1.2em; }

  dialog {
    border: none; border-radius: 16px; padding: 0; width: min(440px, 94vw);
    background: var(--card-background-color, var(--ha-card-background, #fff));
    color: var(--primary-text-color);
    box-shadow: 0 8px 32px rgba(0,0,0,.35);
  }
  dialog::backdrop { background: rgba(0,0,0,.45); }
  .dlg { padding: 18px; }
  .dlg h2 { margin: 0 0 4px; font-size: 1.25em; }
  .dlg p { margin: 4px 0 12px; color: var(--secondary-text-color); }
  .field { display: flex; gap: 8px; align-items: center; margin: 8px 0; }
  .field label { min-width: 3.5em; font-weight: 700; font-size: 1.15em; color: var(--primary-color); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 6em; }
  .field input {
    flex: 1; min-width: 0; font: inherit; font-size: 1.3em; min-height: 52px; padding: 0 12px;
    border-radius: 10px; border: 1px solid var(--divider-color, #ccc);
    background: var(--secondary-background-color, #f5f5f5); color: var(--primary-text-color);
  }
  .field input:focus { outline: 2px solid var(--primary-color); outline-offset: 0; }
  .pm { min-width: 52px; font-size: 1.3em; }
  .row { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
  .past { max-height: 60vh; overflow-y: auto; margin: 8px -4px; }
  .past-item { padding: 10px 4px; border-bottom: 1px solid var(--divider-color, #ddd); display: flex; gap: 8px; align-items: center; }
  .past-item .info { flex: 1; min-width: 0; }
  .past-item .when { color: var(--secondary-text-color); font-size: .85em; }
  .past-item .scores { font-size: 1.05em; }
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
      root.querySelector(".wrap").addEventListener("click", (ev) => this._onSheetClick(ev));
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
        <div class="empty-state">Type a letter for each player to start.</div>
        <div class="actions">
          <button class="btn primary" data-act="setup">Add players</button>
          ${pastBtn}
        </div>`;
      return;
    }

    const totals = totalsFor(game);
    const cols = players.map(() => "<col>").join("");
    const head = players
      .map(
        (p) =>
          `<th><button class="cell name" data-act="player" data-player="${esc(p.id)}" aria-label="Player ${esc(p.name)}">${esc(p.name)}</button></th>`
      )
      .join("");
    const body = game.rounds
      .map((r, i) => {
        const cells = players
          .map((p) => {
            const s = r.scores[p.id];
            const has = typeof s === "number";
            return `<td><button class="cell${has ? "" : " empty"}" data-act="score" data-round="${esc(r.id)}" data-player="${esc(p.id)}" aria-label="Round ${i + 1}, ${esc(p.name)}">${has ? s : "–"}</button></td>`;
          })
          .join("");
        return `<tr><td class="rn">${i + 1}</td>${cells}<td></td></tr>`;
      })
      .join("");
    const foot = players.map((p) => `<td>${totals[p.id]}</td>`).join("");

    wrap.innerHTML = `
      <div class="scroll">
        <table>
          <colgroup><col class="num">${cols}<col class="add"></colgroup>
          <thead><tr><th></th>${head}<th><button class="cell addp" data-act="addplayer" aria-label="Add player">+</button></th></tr></thead>
          <tbody>${body}</tbody>
          <tfoot><tr><td class="rn">Σ</td>${foot}<td></td></tr></tfoot>
        </table>
      </div>
      ${game.rounds.length ? "" : `<div class="empty-state">No scores yet.</div>`}
      <div class="actions">
        <button class="btn primary" data-act="round">+ Add scores</button>
        <button class="btn grow" data-act="new">New game</button>
        ${pastBtn}
      </div>`;
  }

  _onSheetClick(ev) {
    const el = ev.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act;
    if (act === "setup") this._openSetup();
    else if (act === "round") this._openAddRound();
    else if (act === "score") this._openEditScore(el.dataset.round, el.dataset.player);
    else if (act === "player") this._openPlayer(el.dataset.player);
    else if (act === "addplayer") this._openAddPlayer();
    else if (act === "new") this._openNewGame();
    else if (act === "past") this._openPast();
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
      <input id="${id}" data-score type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" value="${value === null || value === undefined ? "" : esc(value)}">
      <button class="btn pm" data-pm="${id}" aria-label="Make negative or positive" tabindex="-1">±</button>
    </div>`;
  }

  _wirePlusMinus(dlg) {
    dlg.querySelectorAll("[data-pm]").forEach((b) =>
      b.addEventListener("click", () => {
        const input = dlg.querySelector(`#${b.dataset.pm}`);
        const v = input.value.trim();
        input.value = v.startsWith("-") ? v.slice(1) : `-${v.replace(/^\+/, "")}`;
        input.focus();
      })
    );
  }

  _player(id) {
    return this._state.current.players.find((p) => p.id === id);
  }

  // ---------- dialogs ----------

  _openSetup() {
    this._openDialog(
      `<h2>Players</h2>
       <p>Type a letter for each player, like EKB. Use spaces for longer names.</p>
       <div class="field"><input id="names" type="text" autocomplete="off" autocapitalize="characters" enterkeyhint="done"></div>
       <div class="msg"></div>
       <div class="row">
         <button class="btn grow" data-x="cancel">Cancel</button>
         <button class="btn primary grow" data-x="ok">Start</button>
       </div>`,
      (dlg) => {
        const input = dlg.querySelector("#names");
        const go = () => {
          const names = parsePlayers(input.value);
          if (!names.length) return this._setMsg(dlg, "Type at least one letter.");
          if (names.length > 12) return this._setMsg(dlg, "Up to 12 players.");
          this._submit(dlg, () => this._call("new_game", { players: names }));
        };
        dlg.querySelector('[data-x="cancel"]').onclick = () => this._closeDialog();
        dlg.querySelector('[data-x="ok"]').onclick = go;
        input.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), go()));
        input.focus();
      }
    );
  }

  _openAddRound() {
    const game = this._state.current;
    const n = game.rounds.length + 1;
    const fields = game.players.map((p, i) => this._scoreField(`s${i}`, p.name, "")).join("");
    this._openDialog(
      `<h2>Round ${n}</h2>
       ${fields}
       <div class="msg"></div>
       <div class="row">
         <button class="btn grow" data-x="cancel">Cancel</button>
         <button class="btn primary grow" data-x="ok">Save round</button>
       </div>`,
      (dlg) => {
        this._wirePlusMinus(dlg);
        const inputs = Array.from(dlg.querySelectorAll("input[data-score]"));
        if (inputs.length) inputs[inputs.length - 1].setAttribute("enterkeyhint", "done");
        const go = () => {
          const scores = {};
          let any = false;
          for (let i = 0; i < inputs.length; i++) {
            const parsed = parseScore(inputs[i].value);
            if (!parsed.ok) {
              inputs[i].focus();
              return this._setMsg(dlg, `${game.players[i].name}: use a whole number.`);
            }
            scores[game.players[i].id] = parsed.value;
            if (parsed.value !== null) any = true;
          }
          if (!any) return this._setMsg(dlg, "Enter at least one score.");
          this._submit(dlg, () => this._call("add_round", { scores }));
        };
        inputs.forEach((input, i) =>
          input.addEventListener("keydown", (e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (i < inputs.length - 1) inputs[i + 1].focus();
            else go();
          })
        );
        dlg.querySelector('[data-x="cancel"]').onclick = () => this._closeDialog();
        dlg.querySelector('[data-x="ok"]').onclick = go;
        if (inputs.length) inputs[0].focus();
      }
    );
  }

  _openEditScore(roundId, playerId) {
    const game = this._state.current;
    const idx = game.rounds.findIndex((r) => r.id === roundId);
    const player = this._player(playerId);
    if (idx < 0 || !player) return;
    const value = game.rounds[idx].scores[playerId];
    this._openDialog(
      `<h2>Round ${idx + 1}</h2>
       ${this._scoreField("v", player.name, typeof value === "number" ? value : "")}
       <div class="msg"></div>
       <div class="row">
         <button class="btn grow" data-x="cancel">Cancel</button>
         <button class="btn primary grow" data-x="ok">Save</button>
       </div>
       <div class="row">
         <button class="btn ghost grow" data-x="clear">Clear this score</button>
         <button class="btn ghost grow" data-x="delete">Delete round ${idx + 1}</button>
       </div>`,
      (dlg) => {
        this._wirePlusMinus(dlg);
        const input = dlg.querySelector("#v");
        input.setAttribute("enterkeyhint", "done");
        const save = (score) =>
          this._submit(dlg, () =>
            this._call("set_score", { round_id: roundId, player_id: playerId, score })
          );
        const go = () => {
          const parsed = parseScore(input.value);
          if (!parsed.ok) return this._setMsg(dlg, "Use a whole number.");
          save(parsed.value);
        };
        input.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), go()));
        dlg.querySelector('[data-x="cancel"]').onclick = () => this._closeDialog();
        dlg.querySelector('[data-x="ok"]').onclick = go;
        dlg.querySelector('[data-x="clear"]').onclick = () => save(null);
        const del = dlg.querySelector('[data-x="delete"]');
        del.onclick = () => {
          if (!del.classList.contains("danger")) {
            del.classList.remove("ghost");
            del.classList.add("danger");
            del.textContent = `Tap again to delete round ${idx + 1}`;
            return;
          }
          this._submit(dlg, () => this._call("delete_round", { round_id: roundId }));
        };
        input.focus();
        input.select();
      }
    );
  }

  _openPlayer(playerId) {
    const player = this._player(playerId);
    if (!player) return;
    const hasScores = this._state.current.rounds.some(
      (r) => typeof r.scores[playerId] === "number"
    );
    this._openDialog(
      `<h2>Player</h2>
       <div class="field"><input id="name" type="text" maxlength="${MAX_NAME}" autocomplete="off" autocapitalize="characters" enterkeyhint="done" value="${esc(player.name)}"></div>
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
       <div class="field"><input id="name" type="text" maxlength="${MAX_NAME}" autocomplete="off" autocapitalize="characters" enterkeyhint="done"></div>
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

  _openNewGame() {
    const game = this._state.current;
    const names = game.players.map((p) => p.name);
    const joined = names.every((n) => n.length === 1) ? names.join("") : names.join(" ");
    const keepNote = game.rounds.length
      ? "This game moves to Past games."
      : "This game has no scores, so it won't be kept.";
    this._openDialog(
      `<h2>New game</h2>
       <p>${keepNote} Change the players if you like.</p>
       <div class="field"><input id="names" type="text" autocomplete="off" autocapitalize="characters" enterkeyhint="done" value="${esc(joined)}"></div>
       <div class="msg"></div>
       <div class="row">
         <button class="btn grow" data-x="cancel">Cancel</button>
         <button class="btn primary grow" data-x="ok">Start new game</button>
       </div>`,
      (dlg) => {
        const input = dlg.querySelector("#names");
        const go = () => {
          const list = parsePlayers(input.value);
          if (!list.length) return this._setMsg(dlg, "Type at least one letter.");
          if (list.length > 12) return this._setMsg(dlg, "Up to 12 players.");
          this._submit(dlg, () => this._call("new_game", { players: list }));
        };
        input.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), go()));
        dlg.querySelector('[data-x="cancel"]').onclick = () => this._closeDialog();
        dlg.querySelector('[data-x="ok"]').onclick = go;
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
          const totals = totalsFor(g);
          const when = new Date(g.ended || g.created).toLocaleString(undefined, {
            weekday: "short",
            day: "numeric",
            month: "short",
            hour: "numeric",
            minute: "2-digit",
          });
          const scores = g.players
            .map((p) => `<b>${esc(p.name)}</b> ${totals[p.id]}`)
            .join(" · ");
          return `<div class="past-item">
            <div class="info">
              <div class="scores">${scores}</div>
              <div class="when">${esc(when)} · ${g.rounds.length} round${g.rounds.length === 1 ? "" : "s"}</div>
            </div>
            <button class="btn ghost" data-del="${esc(g.id)}">Delete</button>
          </div>`;
        })
        .join("");
      const dlg = this._dialog();
      dlg.querySelector(".dlg").innerHTML = `
        <h2>Past games</h2>
        <div class="past">${items}</div>
        <div class="msg"></div>
        <div class="row"><button class="btn grow" data-x="close">Close</button></div>`;
      dlg.querySelector('[data-x="close"]').onclick = () => this._closeDialog();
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
        .content { flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch; }
        .sheet { max-width: 720px; margin: 0 auto; background: var(--card-background-color, #fff); min-height: 100%; }
      </style>
      <div class="toolbar"><ha-menu-button></ha-menu-button><div class="title">Scores</div></div>
      <div class="content"><div class="sheet"><games-scorer-view></games-scorer-view></div></div>`;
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
    description: "A score sheet for card games: letters on top, a row per round, totals at the bottom.",
  });
}
