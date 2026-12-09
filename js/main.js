/* ============================================================
   LANDFALL — game shell: state machine, HUD, radar, modals
   ============================================================ */
import * as THREE from 'three';
import { Input, Sfx, clamp, pad } from './core.js';
import { World } from './world.js';
import { Attract } from './stages.js';
import { CAMPAIGN as STAGES } from './stages2.js';

const $ = id => document.getElementById(id);
const DIFFS = {
  recruit: { label: 'Recruit', dmg: 0.6, aggr: 0.75, count: 0.85 },
  regular: { label: 'Regular', dmg: 1.0, aggr: 1.0, count: 1.0 },
  veteran: { label: 'Veteran', dmg: 1.35, aggr: 1.25, count: 1.2 }
};
const LIVES = 3;

class Game {
  constructor() {
    this.canvas = $('view');
    this.world = new World(this.canvas);
    Input.init(this.canvas);
    this.state = 'menu';
    this.score = 0; this.tour = 1; this.lives = LIVES; this.stageIdx = 0;
    this.best = +localStorage.getItem('lf_best') || 0;
    this.unlocked = +localStorage.getItem('lf_unlocked') || 0;
    // test mode: ?test unlocks every stage in Stage Select (saved progress is untouched),
    // ?stage=N goes straight to stage N's briefing, and Shift+N clears the current stage
    const qs = new URLSearchParams(location.search);
    this.testMode = qs.has('test') || qs.has('stage');
    this.directStage = clamp((parseInt(qs.get('stage'), 10) || 0) - 1, -1, STAGES.length - 1);
    this.diff = localStorage.getItem('lf_diff') || 'regular';
    this.endT = 0;
    this.markEls = [];
    this.radar = $('radar').getContext('2d');
    this.bindUI();
    this.resize();
    addEventListener('resize', () => this.resize());
    this.showMenu();
    if (this.directStage >= 0) this.newCampaign(this.directStage);
    this.last = performance.now();
    requestAnimationFrame(t => this.frame(t));
  }

  get D() {
    const d = DIFFS[this.diff], k = this.tour - 1;
    return { dmg: d.dmg * (1 + 0.12 * k), aggr: d.aggr * (1 + 0.2 * k), count: d.count * (1 + 0.15 * k) };
  }

  /* ---------------- UI wiring ---------------- */
  bindUI() {
    const unlockAudio = () => Sfx.ensure();
    addEventListener('pointerdown', unlockAudio);
    addEventListener('keydown', unlockAudio);
    $('btnStart').onclick = () => { Sfx.click(); this.newCampaign(0); };
    $('btnSelect').onclick = () => { Sfx.click(); this.stageSelect(); };
    $('btnHelp').onclick = () => { Sfx.click(); this.howTo(); };
    document.querySelectorAll('#diffSeg button').forEach(b => {
      b.onclick = () => { Sfx.click(); this.diff = b.dataset.d; localStorage.setItem('lf_diff', this.diff); this.refreshMenu(); };
    });
    $('sndBtn').onclick = () => { Sfx.ensure(); Sfx.setMuted(!Sfx.muted); this.refreshSound(); };
    $('pauseBtn').onclick = () => { if (this.state === 'play') this.pause(); };
    $('lockBtn').onclick = () => {
      Input.lockPref = !Input.lockPref; localStorage.setItem('lf_mouselock', Input.lockPref ? '1' : '0');
      if (!Input.lockPref) Input.unlock();
      this.refreshLock();
    };
    this.refreshSound(); this.refreshLock();
    // clicking the view during play re-captures the mouse (browsers refuse a capture right after Esc)
    this.canvas.addEventListener('mousedown', () => { if (this.state === 'play') Input.lock(); });
    // losing the capture (Esc, Alt+Tab) during play pauses the game
    document.addEventListener('pointerlockchange', () => {
      if (!Input.locked && this.state === 'play') { this.lockLostAt = performance.now(); this.pause(); }
    });
    addEventListener('keydown', e => {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.state === 'play') this.pause();
        // the same Esc that released the mouse must not also resume
        else if (this.state === 'paused' && performance.now() - (this.lockLostAt || 0) > 400) this.resume();
      }
      if (this.testMode && e.code === 'KeyN' && e.shiftKey && this.state === 'play') this.stageCleared();
      if (e.code === 'KeyM') { Sfx.ensure(); Sfx.setMuted(!Sfx.muted); this.refreshSound(); }
    });
    addEventListener('blur', () => { if (this.state === 'play') this.pause(); });
  }
  refreshLock() { $('lockBtn').textContent = Input.lockPref ? 'MOUSE LOCK ON' : 'MOUSE LOCK OFF'; $('lockBtn').classList.toggle('off', !Input.lockPref); }
  refreshSound() { $('sndBtn').textContent = Sfx.muted ? 'SOUND OFF' : 'SOUND ON'; $('sndBtn').classList.toggle('off', Sfx.muted); }
  resize() {
    const r = this.canvas.parentElement.getBoundingClientRect();
    this.world.resize(r.width, r.height);
    this.vw = r.width; this.vh = r.height;
  }

  /* ---------------- modal system ---------------- */
  modal({ kicker = '', title = '', body = '', buttons = [], wide = false }) {
    Input.unlock();   // every dialog needs the real cursor
    const m = $('modal');
    m.querySelector('.kicker').textContent = kicker;
    m.querySelector('h2').textContent = title;
    m.querySelector('.body').innerHTML = body;
    m.querySelector('.dossier').classList.toggle('wide', wide);
    const bar = m.querySelector('.actions');
    bar.innerHTML = '';
    buttons.forEach(b => {
      const el = document.createElement('button');
      el.className = 'btn' + (b.primary ? ' primary' : '') + (b.ghost ? ' ghost' : '');
      el.textContent = b.label;
      el.onclick = () => { Sfx.click(); if (!b.keep) this.closeModal(); b.action && b.action(); };
      bar.appendChild(el);
    });
    m.hidden = false;
    requestAnimationFrame(() => m.classList.add('show'));
    const prim = bar.querySelector('.primary'); if (prim) setTimeout(() => prim.focus(), 50);
  }
  closeModal() { const m = $('modal'); m.classList.remove('show'); m.hidden = true; }

  /* ---------------- menu ---------------- */
  showMenu() {
    this.unloadStage();
    this.state = 'menu';
    this.stage = new Attract(this);
    this.world.setAtmosphere(Attract.meta.atmos);
    this.stage.build();
    Input.unlock();
    $('hud').hidden = true; $('title').hidden = false;
    this.canvas.classList.remove('nocursor');
    Sfx.setEngine(30, 0);
    this.refreshMenu();
  }
  refreshMenu() {
    $('bestScore').textContent = pad(this.best, 7);
    document.querySelectorAll('#diffSeg button').forEach(b => b.classList.toggle('on', b.dataset.d === this.diff));
    $('testBadge').hidden = !this.testMode;
  }
  stageSelect() {
    const rows = STAGES.map((S, i) => {
      const lock = !this.testMode && i > this.unlocked;
      return `<button class="stage-row${lock ? ' locked' : ''}" data-i="${i}" ${lock ? 'disabled' : ''}>
        <span class="num">${String(i + 1).padStart(2, '0')}</span>
        <span class="nm"><b>${S.meta.code}</b><small>${S.meta.name}</small></span>
        <span class="st">${lock ? 'LOCKED' : 'DEPLOY ›'}</span></button>`;
    }).join('');
    this.modal({
      kicker: 'OPERATIONS MAP', title: 'Select Stage', wide: true,
      body: `<p class="muted">${this.testMode ? '<b>Test mode:</b> every stage is open, and Shift+N clears the stage you are playing.' : 'Clear a stage in the campaign to unlock it here.'} Stage select runs score from zero, with ${LIVES} lives.</p><div class="stage-list">${rows}</div>`,
      buttons: [{ label: 'Back', ghost: true }]
    });
    document.querySelectorAll('.stage-row:not(.locked)').forEach(b => b.onclick = () => { Sfx.click(); this.closeModal(); this.newCampaign(+b.dataset.i); });
  }
  howTo() {
    const cards = STAGES.map((S, i) => `<div class="howcard"><h4>${i + 1} · ${S.meta.code}</h4><ul>${S.meta.controls.map(([k, v]) => `<li><kbd>${k}</kbd><span>${v}</span></li>`).join('')}</ul></div>`).join('');
    this.modal({
      kicker: 'FIELD MANUAL', title: 'How to Play', wide: true,
      body: `<p class="muted">Ten stages make up one campaign. Clear all ten to start the next <b>Tour of Duty</b>, where the enemy is faster, harder and there are more of them. You have ${LIVES} lives, and each failed stage costs one. Esc or P pauses, and M toggles sound.</p><div class="howgrid">${cards}</div>`,
      buttons: [{ label: 'Understood', primary: true }]
    });
  }

  /* ---------------- campaign flow ---------------- */
  newCampaign(idx) {
    this.score = 0; this.tour = 1; this.lives = LIVES;
    this.loadStage(idx);
  }
  unloadStage() {
    if (this.stage && this.stage.dispose) this.stage.dispose();
    this.world.clearStage();
    this.stage = null;
  }
  loadStage(idx) {
    this.unloadStage();
    this.stageIdx = idx;
    const S = STAGES[idx];
    this.world.setAtmosphere(S.meta.atmos);
    this.stage = new S(this);
    this.stage.build();
    this.stageStartScore = this.score;
    this.state = 'brief';
    $('title').hidden = true; $('hud').hidden = true;
    this.canvas.classList.remove('nocursor');
    Sfx.sting();
    const ctrl = S.meta.controls.map(([k, v]) => `<li><kbd>${k}</kbd><span>${v}</span></li>`).join('');
    this.modal({
      kicker: `TOUR ${this.tour} · STAGE ${idx + 1} OF ${STAGES.length}`, title: `${S.meta.code} · ${S.meta.name}`,
      body: `<p>${S.meta.brief}</p><ul class="ctrl">${ctrl}</ul>
        <div class="briefstats"><span>LIVES <b>${'◆ '.repeat(this.lives).trim()}</b></span><span>SCORE <b>${pad(this.score, 7)}</b></span><span>DIFFICULTY <b>${DIFFS[this.diff].label}</b></span></div>`,
      buttons: [{ label: 'Abort to menu', ghost: true, action: () => this.showMenu() }, { label: 'Deploy', primary: true, action: () => this.begin() }]
    });
  }
  begin() {
    this.state = 'play';
    this.endT = 0;
    $('hud').hidden = false;
    $('hStage').textContent = `STAGE ${this.stageIdx + 1}/${STAGES.length}`;
    $('hCode').textContent = STAGES[this.stageIdx].meta.code;
    $('hHealthL').textContent = STAGES[this.stageIdx].meta.health;
    this.banner(STAGES[this.stageIdx].meta.code, STAGES[this.stageIdx].meta.name);
    Input.keys.clear(); Input.mouse.down = false;
    Input.lock();
  }
  pause() {
    this.state = 'paused';
    Sfx.setEngine(30, 0);
    this.modal({
      kicker: 'PAUSED', title: 'Standing By',
      body: `<div class="briefstats"><span>STAGE <b>${this.stageIdx + 1} · ${STAGES[this.stageIdx].meta.code}</b></span><span>SCORE <b>${pad(this.score, 7)}</b></span><span>LIVES <b>${this.lives}</b></span></div>
        <ul class="ctrl">${STAGES[this.stageIdx].meta.controls.map(([k, v]) => `<li><kbd>${k}</kbd><span>${v}</span></li>`).join('')}</ul>`,
      buttons: [
        { label: 'Quit to menu', ghost: true, action: () => this.confirmQuit() },
        { label: 'Restart stage', ghost: true, action: () => { this.score = this.stageStartScore; this.loadStage(this.stageIdx); } },
        { label: 'Resume', primary: true, action: () => this.resume() }
      ]
    });
  }
  confirmQuit() {
    this.modal({
      kicker: 'CONFIRM', title: 'Abandon the operation?', body: '<p>Your current campaign progress and score will be lost.</p>',
      buttons: [{ label: 'Keep fighting', ghost: true, action: () => this.resume() }, { label: 'Quit to menu', primary: true, action: () => { this.saveBest(); this.showMenu(); } }]
    });
  }
  resume() { this.closeModal(); this.state = 'play'; Input.keys.clear(); Input.mouse.down = false; Input.lock(); }

  saveBest() {
    if (this.score > this.best) { this.best = this.score; localStorage.setItem('lf_best', this.best); return true; }
    return false;
  }
  stageCleared() {
    this.state = 'clear';
    if (this.stageIdx + 1 > this.unlocked && this.stageIdx + 1 < STAGES.length) { this.unlocked = this.stageIdx + 1; localStorage.setItem('lf_unlocked', this.unlocked); }
    const gained = this.score - this.stageStartScore;
    const last = this.stageIdx === STAGES.length - 1;
    Sfx.setEngine(30, 0);
    if (last) {
      this.unlocked = STAGES.length - 1; localStorage.setItem('lf_unlocked', this.unlocked);
      const nb = this.saveBest();
      this.modal({
        kicker: `TOUR ${this.tour} COMPLETE`, title: 'The War Is Won',
        body: `<p>The commander has fallen, the prisoners are home and the island is free. Command has another operation waiting, and the enemy knows you're coming this time.</p>
          <div class="bigscore"><small>CAMPAIGN SCORE</small>${pad(this.score, 7)}${nb ? '<em>NEW BEST</em>' : ''}</div>`,
        buttons: [{ label: 'Main menu', ghost: true, action: () => this.showMenu() },
                  { label: `Begin Tour ${this.tour + 1}`, primary: true, action: () => { this.tour++; this.lives = Math.min(LIVES + 1, this.lives + 1); this.loadStage(0); } }]
      });
    } else {
      this.modal({
        kicker: `STAGE ${this.stageIdx + 1} CLEARED`, title: `${STAGES[this.stageIdx].meta.code} · Complete`,
        body: `<div class="briefstats"><span>STAGE SCORE <b>+${gained}</b></span><span>${STAGES[this.stageIdx].meta.health} <b>${Math.round(this.stage.health)}%</b></span><span>TOTAL <b>${pad(this.score, 7)}</b></span></div>
          <p class="muted">Next: <b>${STAGES[this.stageIdx + 1].meta.code}</b> · ${STAGES[this.stageIdx + 1].meta.name}</p>`,
        buttons: [{ label: 'Quit to menu', ghost: true, action: () => this.confirmQuit() }, { label: 'Continue', primary: true, action: () => this.loadStage(this.stageIdx + 1) }]
      });
    }
  }
  stageFailed() {
    this.state = 'over';
    this.lives--;
    Sfx.fail(); Sfx.setEngine(30, 0);
    if (this.lives > 0) {
      this.modal({
        kicker: 'MISSION FAILED', title: STAGES[this.stageIdx].meta.code,
        body: `<p>${this.stage.failed}</p><div class="briefstats"><span>LIVES LEFT <b>${this.lives}</b></span><span>SCORE <b>${pad(this.stageStartScore, 7)}</b></span></div><p class="muted">Retrying resets your score to what it was at the start of this stage.</p>`,
        buttons: [{ label: 'Quit to menu', ghost: true, action: () => { this.saveBest(); this.showMenu(); } }, { label: 'Retry stage', primary: true, action: () => { this.score = this.stageStartScore; this.loadStage(this.stageIdx); } }]
      });
    } else {
      const nb = this.saveBest();
      this.modal({
        kicker: 'GAME OVER', title: 'Operation Lost',
        body: `<p>${this.stage.failed} There are no units left to send.</p><div class="bigscore"><small>FINAL SCORE · TOUR ${this.tour}</small>${pad(this.score, 7)}${nb ? '<em>NEW BEST</em>' : ''}</div>`,
        buttons: [{ label: 'Main menu', ghost: true, action: () => this.showMenu() }, { label: 'New campaign', primary: true, action: () => this.newCampaign(0) }]
      });
    }
  }

  /* ---------------- stage callbacks ---------------- */
  addScore(n, pos) {
    this.score += n;
    if (pos && this.state === 'play') this.popup(`+${n}`, pos);
  }
  hurt(n, pos) {
    const v = $('vignette');
    v.style.opacity = clamp(0.25 + n / 30, 0.25, 0.9);
    clearTimeout(this._vt); this._vt = setTimeout(() => v.style.opacity = 0, 140);
    Sfx.hurt();
  }
  toast(msg) {
    const t = $('toast');
    if (t.textContent === msg && t.classList.contains('show')) return;
    t.textContent = msg; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
  }
  banner(title, sub = '') {
    const b = $('banner');
    b.querySelector('b').textContent = title; b.querySelector('span').textContent = sub;
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  }
  project(pos) {
    const v = pos.clone().project(this.world.camera);
    if (v.z > 1 || v.z < -1) return null;
    return { x: (v.x + 1) / 2 * this.vw, y: (1 - v.y) / 2 * this.vh, off: Math.abs(v.x) > 1 || Math.abs(v.y) > 1 };
  }
  popup(text, pos) {
    const p = this.project(pos);
    if (!p || p.off) return;
    const el = document.createElement('div');
    el.className = 'popup'; el.textContent = text;
    el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
    $('popups').appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }

  /* ---------------- HUD ---------------- */
  drawHud() {
    const h = this.stage.hud();
    if (!h) return;
    $('hObj').textContent = h.objective;
    $('hProg').style.width = (clamp(h.progress, 0, 1) * 100).toFixed(1) + '%';
    $('hProgL').textContent = h.progressLabel || '';
    $('hScore').textContent = pad(this.score, 7);
    $('hTour').textContent = `TOUR ${this.tour}`;
    $('hLives').textContent = '◆'.repeat(Math.max(0, this.lives));
    const hp = clamp(this.stage.health, 0, 100);
    const hb = $('hHealth');
    hb.style.width = hp + '%';
    hb.className = hp < 30 ? 'crit' : hp < 60 ? 'warn' : '';
    $('hHealthV').textContent = Math.round(hp) + '%';
    // meter
    const mt = $('hMeter');
    if (h.meter) {
      mt.hidden = false;
      mt.querySelector('label').textContent = h.meter.label;
      const i = mt.querySelector('i');
      i.style.width = (clamp(h.meter.value, 0, 1) * 100) + '%';
      i.className = h.meter.warn ? 'crit' : h.meter.good ? 'good' : '';
    } else mt.hidden = true;
    // stats
    const st = h.stats.map(([k, v]) => `<div><label>${k}</label><b>${v}</b></div>`).join('');
    if (st !== this._lastStats) { $('hStats').innerHTML = st; this._lastStats = st; }
    // warning
    const w = $('warn');
    w.textContent = h.warn ? `⚠ ${h.warn}` : '';
    w.classList.toggle('show', !!h.warn);
    // crosshair
    const cr = $('cross');
    cr.className = h.cross || 'none';
    if (h.cross === 'mouse') {
      cr.style.left = ((Input.mouse.x + 1) / 2 * this.vw) + 'px';
      cr.style.top = ((1 - Input.mouse.y) / 2 * this.vh) + 'px';
    } else { cr.style.left = '50%'; cr.style.top = '50%'; }
    this.canvas.classList.toggle('nocursor', h.cross === 'center' || h.cross === 'mouse');
    // world markers
    const marks = h.marks || [];
    const layer = $('marks');
    while (this.markEls.length < marks.length) { const d = document.createElement('div'); d.className = 'mk'; d.innerHTML = '<i></i><span></span>'; layer.appendChild(d); this.markEls.push(d); }
    this.markEls.forEach((el, i) => {
      const m = marks[i];
      if (!m) { el.style.display = 'none'; return; }
      const p = this.project(m.pos);
      if (!p || p.off) { el.style.display = 'none'; return; }
      el.style.display = 'block';
      el.className = 'mk ' + m.kind;
      el.style.transform = `translate(${p.x}px, ${p.y}px)`;
      const sp = el.lastChild;
      if (sp.textContent !== (m.label || '')) sp.textContent = m.label || '';
    });
    this.drawRadar(h);
  }
  drawRadar(h) {
    const c = this.radar, S = 180, R = S / 2 - 6;
    c.clearRect(0, 0, S, S);
    c.save(); c.translate(S / 2, S / 2);
    c.fillStyle = 'rgba(8,18,28,0.72)';
    c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(216,199,147,0.25)'; c.lineWidth = 1;
    for (const k of [0.33, 0.66, 1]) { c.beginPath(); c.arc(0, 0, R * k, 0, Math.PI * 2); c.stroke(); }
    c.beginPath(); c.moveTo(-R, 0); c.lineTo(R, 0); c.moveTo(0, -R); c.lineTo(0, R); c.stroke();
    // sweep
    const sw = (performance.now() / 1000 * 2) % (Math.PI * 2);
    const g = c.createConicGradient ? c.createConicGradient(sw, 0, 0) : null;
    if (g) {
      g.addColorStop(0, 'rgba(255,200,87,0.28)'); g.addColorStop(0.12, 'rgba(255,200,87,0)'); g.addColorStop(1, 'rgba(255,200,87,0)');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.fill();
    }
    const ctr = h.radarCenter || this.stage.playerC, yaw = h.heading || 0;
    const cs = Math.cos(yaw), sn = Math.sin(yaw), k = R / (h.radarRange || 400);
    for (const b of h.blips) {
      const dx = b.x - ctr.x, dz = b.z - ctr.z;
      let lx = (dx * cs - dz * sn) * k, lf = (-dx * sn - dz * cs) * k;
      const dd = Math.hypot(lx, lf);
      if (dd > R - 3) { if (!b.big) continue; lx *= (R - 4) / dd; lf *= (R - 4) / dd; }
      c.fillStyle = b.c;
      c.beginPath(); c.arc(lx, -lf, b.big ? 4.5 : 2.6, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = '#EDE6D2';
    c.beginPath(); c.moveTo(0, -7); c.lineTo(5, 5); c.lineTo(0, 2); c.lineTo(-5, 5); c.closePath(); c.fill();
    c.restore();
  }

  /* ---------------- main loop ---------------- */
  frame(t) {
    requestAnimationFrame(tt => this.frame(tt));
    let dt = (t - this.last) / 1000; this.last = t;
    dt = Math.min(dt, 1 / 20);
    const W = this.world, st = this.stage;
    if (!st) return;
    if (this.state === 'play') {
      st.update(dt);
      W.shots.update(dt, st);
      if (st.complete || st.failed) {
        this.endT += dt;
        if (this.endT > (st.complete ? 2.2 : 2.6)) st.complete ? this.stageCleared() : this.stageFailed();
      }
      this.drawHud();
    } else if (this.state === 'menu') {
      st.update(dt);
    } else if (this.state === 'brief') {
      st.preview(dt);
    } else if (this.state === 'clear' || this.state === 'over') {
      st.update(dt * 0.5);
      W.shots.update(dt * 0.5, st);
    }
    const slow = this.state === 'paused' ? 0 : dt;
    if (slow) W.update(slow);
    Sfx.setSea && Sfx.ctx && Sfx.setSea(this.state === 'paused' ? 0.3 : 1);
    W.render(slow);
    Input.endFrame();
  }
}

window.addEventListener('DOMContentLoaded', () => { window.game = new Game(); });
