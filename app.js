/* Dincharya — daily planner for shift workers.
   Everything is stored on this device (localStorage). No server, no email.
   Login: username + password (PBKDF2-SHA256), optional face / fingerprint unlock (WebAuthn, verified locally). */
'use strict';

/* ================= utilities ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const pad = n => String(n).padStart(2, '0');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const toMin = hm => { const [h, m] = String(hm || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const toHM = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
const fmt = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; let h = Math.floor(m / 60); const ap = h < 12 ? 'am' : 'pm'; h = h % 12 || 12; return h + ':' + pad(m % 60) + ' ' + ap; };
const dur = m => { m = Math.round(m); const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`; };
const dkey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return dkey(d); };
const todayKey = () => dkey(new Date());
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOWL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDate = k => { const d = fromKey(k); return `${DOWL[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`; };
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rand = n => crypto.getRandomValues(new Uint8Array(n));

const ICON = {
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  week: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  focus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7" opacity=".6"/><circle cx="12" cy="12" r="10.5" opacity=".3"/></svg>',
  journal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M9 9h6M9 13h4"/></svg>',
  you: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>',
  face: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9.5v1M15 9.5v1M12 9v4h-1M9 15.5c1.8 1.4 4.2 1.4 6 0"/></svg>',
};
const MOODS = [
  ['Rough', 'M8 16c2-2 6-2 8 0'], ['Low', 'M8.5 15.5c2-1 5-1 7 0'], ['Okay', 'M8.5 15h7'], ['Good', 'M8.5 14.5c2 1 5 1 7 0'], ['Great', 'M8 14c2 2.6 6 2.6 8 0'],
];
const moodSvg = i => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"/><circle cx="9" cy="10" r=".9" fill="currentColor"/><circle cx="15" cy="10" r=".9" fill="currentColor"/><path d="${MOODS[i][1]}"/></svg>`;

const COLORS = ['#7C6BD6', '#3F74B0', '#4E8A62', '#D4699A', '#B98A5A', '#2A9D8F', '#F2A541', '#C8414B', '#5B6177'];
const ACCENTS = ['#F2A541', '#7C6BD6', '#2A9D8F', '#D4699A', '#5AA9E6', '#C8414B'];
const ANCHORS = {
  wake: 'Right after waking', preShift: 'Before work', postShift: 'After work', morning: 'Morning', afternoon: 'Afternoon',
  evening: 'Evening', any: 'Any free time', bed: 'Before bed',
};
const KINDS = { meditation: 'Meditation', study: 'Study', diet: 'Meals', journal: 'Journal', reading: 'Reading', comm: 'Calls & messages', custom: 'Other' };
const PROMPTS = [
  'What took most of your energy today, and was it worth it?', 'What is one thing you want to do better tomorrow?',
  'Who made your day easier? Did you tell them?', 'What did you learn today, at work or in study?',
  'What are you worried about, and what is one small step you can take on it?', 'Describe a moment today when you felt calm.',
  'What did your body need today? Did it get it?', 'What would make tomorrow a good day?',
  'Which habit is getting easier? Which one is still hard?', 'Write about something you are looking forward to.',
];

/* ================= storage ================= */
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  del(k) { localStorage.removeItem(k); },
};
const users = () => LS.get('dc:users', {});
const saveUsers = u => LS.set('dc:users', u);
let U = null;      // current username
let D = null;      // current user's data
const save = () => { if (U && D) LS.set('dc:data:' + U, D); };

function defaults() {
  return {
    v: 1,
    settings: {
      sleepHours: 7.5, wake: '06:30', commute: 20, ready: 20, theme: 'auto', accent: '#F2A541', lockMins: 10,
      waterGoal: 8, avoidNight: true,
      presets: [
        { id: 'early', name: 'Early', start: '06:00', end: '14:30' },
        { id: 'day', name: 'Day', start: '09:00', end: '17:30' },
        { id: 'late', name: 'Late', start: '14:00', end: '22:30' },
        { id: 'night', name: 'Night', start: '22:00', end: '06:30' },
      ],
      pattern: { 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null },
    },
    cats: [
      { id: 'med-am', name: 'Morning meditation', icon: '🧘', color: '#7C6BD6', mins: 10, anchor: 'wake', prio: 3, kind: 'meditation', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false },
      { id: 'diet', name: 'Meals', icon: '🍲', color: '#4E8A62', mins: 30, anchor: 'meal', prio: 3, kind: 'diet', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false },
      { id: 'study', name: 'Study', icon: '📘', color: '#3F74B0', mins: 90, anchor: 'any', prio: 3, kind: 'study', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: true },
      { id: 'comm', name: 'Calls & messages', icon: '💬', color: '#2A9D8F', mins: 20, anchor: 'postShift', prio: 2, kind: 'comm', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false },
      { id: 'reading', name: 'Reading', icon: '📖', color: '#B98A5A', mins: 20, anchor: 'bed', prio: 2, kind: 'reading', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false },
      { id: 'journal', name: 'Journal', icon: '✍️', color: '#D4699A', mins: 10, anchor: 'bed', prio: 2, kind: 'journal', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false },
      { id: 'med-pm', name: 'Wind-down breathing', icon: '🌙', color: '#7C6BD6', mins: 5, anchor: 'bed', prio: 1, kind: 'meditation', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false },
    ],
    overrides: {}, done: {}, skip: {},
    med: [], study: { subjects: [{ id: 's1', name: 'My unit', color: '#3F74B0' }], log: [] },
    meals: { plan: {}, water: {} },
    journal: {}, books: [], readLog: [], people: [],
    onboarded: false,
  };
}

/* ================= crypto: password ================= */
async function hashPw(pw, saltB64, iter = 210000) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64), iterations: iter }, key, 256);
  return b64(bits);
}
const safeEq = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
function pwScore(pw) {
  let s = 0; if (pw.length >= 8) s++; if (pw.length >= 12) s++; if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++; if (/\d/.test(pw)) s++; if (/[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(4, s);
}

/* ================= crypto: face / fingerprint (WebAuthn, verified on device) ================= */
const bioSupported = async () => !!(window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false));
async function bioRegister(name) {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: rand(32), rp: { name: 'Dincharya' },
    user: { id: rand(16), name, displayName: name },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
    timeout: 60000, attestation: 'none',
  } });
  let pub = null, alg = null;
  try { const k = cred.response.getPublicKey && cred.response.getPublicKey(); if (k) { pub = b64(k); alg = cred.response.getPublicKeyAlgorithm(); } } catch {}
  return { id: b64(cred.rawId), pub, alg };
}
function derToRaw(der) { // ECDSA DER signature -> raw r||s (64 bytes)
  const d = new Uint8Array(der); let i = 2; if (d[1] & 0x80) i += d[1] & 0x7f;
  const read = () => { i++; const len = d[i++]; let v = d.slice(i, i + len); i += len; while (v.length > 32 && v[0] === 0) v = v.slice(1); const o = new Uint8Array(32); o.set(v, 32 - v.length); return o; };
  const r = read(), s = read(); const out = new Uint8Array(64); out.set(r); out.set(s, 32); return out;
}
async function bioVerify(info) {
  const challenge = rand(32);
  const a = await navigator.credentials.get({ publicKey: { challenge, allowCredentials: [{ type: 'public-key', id: unb64(info.id) }], userVerification: 'required', timeout: 60000 } });
  const client = JSON.parse(new TextDecoder().decode(a.response.clientDataJSON));
  const want = b64(challenge).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (client.type !== 'webauthn.get' || client.challenge !== want || client.origin !== location.origin) throw new Error('Unlock check failed');
  const auth = new Uint8Array(a.response.authenticatorData);
  if (!(auth[32] & 0x04)) throw new Error('Face or fingerprint was not verified');
  if (info.pub) { // verify signature with the stored public key
    const hash = await crypto.subtle.digest('SHA-256', a.response.clientDataJSON);
    const data = new Uint8Array(auth.length + 32); data.set(auth); data.set(new Uint8Array(hash), auth.length);
    let ok = false;
    if (info.alg === -7) {
      const key = await crypto.subtle.importKey('spki', unb64(info.pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(a.response.signature), data);
    } else if (info.alg === -257) {
      const key = await crypto.subtle.importKey('spki', unb64(info.pub), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
      ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, a.response.signature, data);
    } else ok = true;
    if (!ok) throw new Error('Signature did not match');
  }
  return true;
}

/* ================= session & auto-lock ================= */
let lastActive = Date.now();
function startSession(name) {
  U = name; D = Object.assign(defaults(), LS.get('dc:data:' + name, {}));
  D.settings = Object.assign(defaults().settings, D.settings);
  sessionStorage.setItem('dc:session', JSON.stringify({ u: name, t: Date.now() }));
  lastActive = Date.now(); applyTheme();
}
function lock() { sessionStorage.removeItem('dc:session'); const n = U; U = null; D = null; stopTimers(); renderAuth(n); }
['pointerdown', 'keydown', 'touchstart'].forEach(e => addEventListener(e, () => { lastActive = Date.now(); const s = sessionStorage.getItem('dc:session'); if (s && U) sessionStorage.setItem('dc:session', JSON.stringify({ u: U, t: Date.now() })); }, { passive: true }));
setInterval(() => { if (U && D && D.settings.lockMins > 0 && Date.now() - lastActive > D.settings.lockMins * 60000 && !timer.running) lock(); }, 15000);

/* ================= theme ================= */
function applyTheme() {
  const s = D ? D.settings : { theme: 'auto', accent: '#F2A541' };
  let t = s.theme; if (t === 'auto') { const h = new Date().getHours(); t = (h >= 19 || h < 6) ? 'dark' : 'light'; }
  document.documentElement.dataset.theme = t;
  document.documentElement.style.setProperty('--accent', s.accent || '#F2A541');
  $('meta[name=theme-color]').content = t === 'dark' ? '#1B1E3A' : '#EEF0F6';
}

/* ================= scheduler =================
   Builds a day around sleep and the work shift, then places routines by anchor and priority.
   Times are minutes from midnight of the given date (may go past 1440 into the next day). */
function shiftFor(k) {
  const o = D.overrides[k];
  if (o) return o.off ? null : { name: o.name || 'Shift', start: toMin(o.start), end: toMin(o.end) };
  const pid = D.settings.pattern[fromKey(k).getDay()];
  const p = pid && D.settings.presets.find(x => x.id === pid);
  return p ? { name: p.name, start: toMin(p.start), end: toMin(p.end), pid } : null;
}
function bedMins(k) { const dow = fromKey(k).getDay(); return D.cats.filter(c => c.on && c.anchor === 'bed' && c.days.includes(dow)).reduce((a, c) => a + c.mins, 0) + 10; }
function baseWindow(k) { // the day on its own, ignoring neighbouring days
  const s = D.settings, sleep = s.sleepHours * 60, awake = 1440 - sleep, commute = +s.commute || 0, ready = +s.ready || 0;
  let sh = shiftFor(k), kind = 'off', W = toMin(s.wake), B;
  if (sh && sh.end <= sh.start) sh.end += 1440;
  if (sh && sh.end - 1440 > 4 * 60) { kind = 'night'; B = sh.end + commute + Math.min(bedMins(k), 40); W = B - awake; return { W, B, sh, kind }; }
  if (sh) {
    kind = sh.start < 9 * 60 ? 'early' : sh.end > 20 * 60 ? 'late' : 'day';
    const leave = sh.start - commute - ready - 40;            // 40 min for morning routine + breakfast
    if (leave < W) W = leave;
    const need = sh.end + commute + bedMins(k);                // room to unwind after a late finish
    if (need > W + awake) W = Math.min(need - awake, sh.start - commute - ready - 120); // sleep in a little
  }
  B = Math.max(W + awake, sh ? sh.end + commute + 30 : 0);
  return { W, B, sh, kind };
}
function dayWindow(k) {
  const s = D.settings, sleep = s.sleepHours * 60;
  const w = baseWindow(k);
  if (w.kind !== 'night') {
    const y = baseWindow(addDays(k, -1));                      // recover from last night's shift
    if (y.kind === 'night') w.W = Math.max(w.W, y.B - 1440 + sleep);
    const t = baseWindow(addDays(k, 1));                       // go to bed in time for tomorrow
    if (t.kind !== 'night') w.B = Math.min(w.B, t.W + 1440 - sleep);
    if (w.sh) w.B = Math.max(w.B, w.sh.end + (+s.commute || 0) + 30);
    if (w.B <= w.W + 240) w.B = w.W + 240;
  }
  w.W = Math.round(w.W); w.B = Math.round(w.B);
  return w;
}
const CLOCKWIN = { morning: [300, 720], afternoon: [720, 1020], evening: [1020, 1320] };
function mealName(t) { const c = ((t % 1440) + 1440) % 1440; if (c >= 270 && c < 630) return 'Breakfast'; if (c >= 630 && c < 930) return 'Lunch'; if (c >= 930 && c < 1290) return 'Dinner'; return 'Light snack'; }
const isNightClock = t => { const c = ((t % 1440) + 1440) % 1440; return c < 360; };

function buildDay(k) {
  const s = D.settings, { W, B, sh, kind } = dayWindow(k), commute = +s.commute || 0, ready = +s.ready || 0;
  const dow = fromKey(k).getDay(), skip = D.skip[k] || {};
  const blocks = [], unplaced = [], notes = [];
  let free = [[W, B]];
  const occupy = (a, b) => { const nf = []; for (const [x, y] of free) { if (b <= x || a >= y) nf.push([x, y]); else { if (a > x) nf.push([x, a]); if (b < y) nf.push([b, y]); } } free = nf; };
  const add = (bl) => { blocks.push(bl); if (!bl.inside) occupy(bl.start, bl.end); };
  const place = (len, target, lo = W, hi = B) => {
    let best = null;
    for (const [a, b] of free) {
      const x = Math.max(a, lo), y = Math.min(b, hi) - len; if (y < x) continue;
      const p = Math.min(Math.max(target, x), y), d = Math.abs(p - target);
      if (!best || d < best.d) best = { p, d };
    }
    return best ? Math.round(best.p) : null;
  };
  const clockRange = (name) => { const [a, b] = CLOCKWIN[name]; for (const off of [0, 1440, -1440]) { const lo = Math.max(a + off, W), hi = Math.min(b + off, B); if (hi - lo >= 15) return [lo, hi]; } return null; };

  if (sh) {
    if (ready) add({ key: 'ready', name: 'Get ready', icon: '👟', color: '#5B6177', start: sh.start - commute - ready, end: sh.start - commute, fixed: true });
    if (commute) add({ key: 'go', name: 'Travel to work', icon: '🚗', color: '#5B6177', start: sh.start - commute, end: sh.start, fixed: true });
    add({ key: 'shift', name: sh.name + ' shift', icon: '💼', color: '#C8414B', start: sh.start, end: sh.end, fixed: true, work: true });
    if (commute) add({ key: 'back', name: 'Travel home', icon: '🚗', color: '#5B6177', start: sh.end, end: sh.end + commute, fixed: true });
  }
  const cats = D.cats.filter(c => c.on && c.days.includes(dow));
  const mk = (c, start, len, i = 0, extra = {}) => ({ key: c.id + (i ? '#' + i : ''), cat: c.id, kind: c.kind, name: c.name, icon: c.icon, color: c.color, start, end: start + len, skipped: !!skip[c.id + (i ? '#' + i : '')], ...extra });

  // 1. right after waking (in list order)
  let cur = W;
  for (const c of cats.filter(c => c.anchor === 'wake')) { const p = place(c.mins, cur, W, W + 240); if (p == null) { unplaced.push(c); continue; } add(mk(c, p, c.mins)); cur = p + c.mins; }
  // 2. before bed (list order ends at bedtime)
  const bedCats = cats.filter(c => c.anchor === 'bed');
  let bcur = B;
  for (const c of [...bedCats].reverse()) { const p = place(c.mins, bcur - c.mins, B - 300, B); if (p == null) { unplaced.push(c); continue; } add(mk(c, p, c.mins)); bcur = p; }
  // 3. meals
  const diet = cats.find(c => c.kind === 'diet');
  if (diet) {
    const len = diet.mins, awakeLen = B - W;
    const targets = [W + 50, Math.round(W + awakeLen * 0.42), B - 180];
    const names = kind === 'night' ? ['First meal', 'Main meal', 'Snack'] : ['Breakfast', 'Lunch', 'Dinner'];
    targets.forEach((t, i) => {
      let name = names[i];
      if (sh && t > sh.start && t < sh.end) {            // meal falls inside a shift -> eat on break
        const bt = Math.round(Math.min(Math.max(t, sh.start + 150), sh.end - 60));
        const light = s.avoidNight && isNightClock(bt);
        name = (light ? 'Light snack' : name) + ' (on break)';
        blocks.push(mk(diet, bt, light ? 15 : len, i + 1, { name, inside: true, meal: i + 1 }));
        if (light) notes.push('Night shift: keep food light between midnight and 6 am, and have your main meal before the shift.');
        return;
      }
      let p = place(len, t, t - 120, t + 120);
      if (p == null) p = place(len, t);
      if (p == null) { unplaced.push({ ...diet, name }); return; }
      const light = s.avoidNight && isNightClock(p);
      if (light) name = 'Light ' + name.toLowerCase();
      add(mk(diet, p, light ? Math.min(15, len) : len, i + 1, { name, meal: i + 1 }));
    });
  }
  // 4. around work
  for (const c of cats.filter(c => c.anchor === 'preShift' || c.anchor === 'postShift')) {
    if (!sh) { const p = place(c.mins, W + (B - W) / 2); if (p == null) unplaced.push(c); else add(mk(c, p, c.mins)); continue; }
    const p = c.anchor === 'preShift' ? place(c.mins, sh.start - commute - ready - c.mins, sh.start - 300, sh.start) : place(c.mins, sh.end + commute + 30, sh.end, sh.end + 360);
    const q = p ?? place(c.mins, W + (B - W) / 2);
    if (q == null) unplaced.push(c); else add(mk(c, q, c.mins));
  }
  // 5. flexible routines by priority
  const flex = cats.filter(c => ['morning', 'afternoon', 'evening', 'any'].includes(c.anchor)).sort((a, b) => b.prio - a.prio);
  for (const c of flex) {
    const parts = (c.split && c.mins > 60) ? (() => { const n = Math.ceil(c.mins / 50); const base = Math.round(c.mins / n); return Array.from({ length: n }, (_, i) => i === n - 1 ? c.mins - base * (n - 1) : base); })() : [c.mins];
    const range = c.anchor === 'any' ? [W, B] : (clockRange(c.anchor) || [W, B]);
    let placedAll = true, lastEnd = range[0];
    parts.forEach((len, i) => {
      let p = place(len, i ? lastEnd + 30 : range[0] + (c.anchor === 'any' ? (sh && sh.start - W > 180 ? 30 : (sh ? sh.end + commute + 60 - W : 90)) : 0), range[0], range[1]);
      if (p == null) p = place(len, lastEnd);
      if (p == null) { placedAll = false; return; }
      add(mk(c, p, len, parts.length > 1 ? i + 1 : 0, parts.length > 1 ? { name: `${c.name} · part ${i + 1}` } : {})); lastEnd = p + len;
    });
    if (!placedAll) unplaced.push(c);
  }
  // free time
  for (const [a, b] of free) if (b - a >= 25) blocks.push({ key: 'free' + a, name: 'Free time', icon: '·', color: 'var(--hair)', start: a, end: b, free: true });
  blocks.sort((a, b) => a.start - b.start || (a.inside ? 1 : -1));
  if (kind === 'night') notes.unshift('Night shift day: you sleep after the shift, so your day starts in the afternoon.');
  if (unplaced.length) notes.push(`Not enough free time for: ${[...new Set(unplaced.map(u => u.name))].join(', ')}. Shorten them in You → Routine, or they will wait for an off day.`);
  return { W, B, sh, kind, blocks, notes };
}

/* ================= rendering shell ================= */
let tab = 'today', youTab = 'meals', focusMode = 'meditate', viewDay = null, weekStart = null, jDay = null;
const app = () => $('#app');
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2200); }
function sheet(html, onMount) {
  closeSheet();
  const s = document.createElement('div'); s.className = 'scrim'; s.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  s.addEventListener('click', e => { if (e.target === s) closeSheet(); });
  document.body.appendChild(s); onMount && onMount(s.firstElementChild);
  const f = s.querySelector('input,button:not(.grab),select,textarea'); f && f.focus({ preventScroll: true });
}
const closeSheet = () => $$('.scrim').forEach(x => x.remove());
addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

function render() {
  if (!U) return renderAuth();
  if (!D.onboarded) return renderOnboarding();
  applyTheme();
  const tabs = [['today', 'Today'], ['week', 'Shifts'], ['focus', 'Focus'], ['journal', 'Journal'], ['you', 'You']];
  app().innerHTML = `<main class="shell" id="main"></main>
  <nav class="tabs" aria-label="Main">${tabs.map(([id, l]) => `<button data-tab="${id}" ${tab === id ? 'aria-current="page"' : ''}>${ICON[id]}<span>${l}</span></button>`).join('')}</nav>`;
  $$('nav.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); scrollTo(0, 0); });
  ({ today: renderToday, week: renderWeek, focus: renderFocus, journal: renderJournal, you: renderYou })[tab]();
}
const avatarColor = n => COLORS[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
function topbar(title, sub) {
  return `<header class="topbar"><div><div class="date">${esc(sub)}</div><h1>${esc(title)}</h1></div>
  <button class="avatar" style="background:${avatarColor(U)}" data-act="lock" aria-label="Lock app">${esc(U[0].toUpperCase())}</button></header>`;
}
function bindLock(root) { $$('[data-act=lock]', root).forEach(b => b.onclick = lock); }

/* ================= AUTH ================= */
function sunriseSvg() {
  return `<svg class="sunrise" viewBox="0 0 400 86" aria-hidden="true">
    <circle cx="200" cy="62" r="30" fill="#F2A541"><animate attributeName="cy" from="110" to="62" dur="1.6s" fill="freeze" calcMode="spline" keySplines=".2 .8 .2 1" keyTimes="0;1"/></circle>
    <path d="M0 86 L70 44 L120 62 L165 40 L235 58 L280 36 L340 60 L400 34 L400 86Z" fill="#323766"/>
    <path d="M0 86 L60 64 L130 78 L200 62 L270 76 L330 64 L400 76 L400 86Z" fill="#262A4D"/></svg>`;
}
function renderAuth(preselect) {
  document.documentElement.dataset.theme = 'dark';
  const all = users(), names = Object.keys(all);
  let mode = names.length ? 'login' : 'signup';
  let sel = preselect && all[preselect] ? preselect : names[0];
  const draw = () => {
    const u = all[sel];
    app().innerHTML = `<div class="auth"><div class="panel stack">
      <h1 class="wordmark">Dincharya<small>दिनचर्या · your day, split around your shifts</small></h1>
      ${sunriseSvg()}
      <div class="card stack">
      ${mode === 'login' ? `
        <h2>Welcome back</h2>
        <div class="profiles" role="group" aria-label="Profiles">${names.map(n => `<button class="profile" data-u="${esc(n)}" aria-pressed="${n === sel}"><span class="avatar" style="width:30px;height:30px;font-size:.9rem;background:${avatarColor(n)}">${esc(n[0].toUpperCase())}</span>${esc(n)}</button>`).join('')}</div>
        ${u && u.bio ? `<button class="face-btn" id="bioBtn">${ICON.face}<span><b>Unlock with face or fingerprint</b><br><span class="muted small">Uses your device's own lock</span></span></button><p class="muted small" style="text-align:center">or use your password</p>` : ''}
        <form id="loginForm" class="stack" autocomplete="on">
          <input type="text" name="username" value="${esc(sel || '')}" autocomplete="username" hidden>
          <label class="field"><span>Password</span><div class="pw-wrap"><input type="password" id="pw" autocomplete="current-password" required><button type="button" data-show>Show</button></div></label>
          <div class="err" id="err" role="alert"></div>
          <button class="btn accent block" type="submit">Unlock</button>
        </form>
        <button class="btn ghost block" id="toSignup">Create a new profile</button>`
      : `
        <h2>Create your profile</h2>
        <p class="muted small">No email needed. Pick a username and a password. Your plans stay on this device.</p>
        <form id="signupForm" class="stack" autocomplete="on">
          <label class="field"><span>Username</span><input type="text" id="un" autocomplete="username" required minlength="2" maxlength="24" pattern="[A-Za-z0-9_.\\-]+" placeholder="e.g. manish"></label>
          <label class="field"><span>Password (at least 8 characters)</span><div class="pw-wrap"><input type="password" id="pw" autocomplete="new-password" required minlength="8"><button type="button" data-show>Show</button></div>
            <div class="meter"><i id="meter"></i></div><span class="small muted" id="meterText"></span></label>
          <label class="field"><span>Repeat password</span><input type="password" id="pw2" autocomplete="new-password" required></label>
          <div class="err" id="err" role="alert"></div>
          <button class="btn accent block" type="submit">Create profile</button>
        </form>
        ${names.length ? '<button class="btn ghost block" id="toLogin">Back to sign in</button>' : ''}`}
      </div></div></div>`;
    $$('[data-show]').forEach(b => b.onclick = () => { const i = b.previousElementSibling; i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? 'Show' : 'Hide'; });
    $$('.profile').forEach(b => b.onclick = () => { sel = b.dataset.u; draw(); });
    $('#toSignup') && ($('#toSignup').onclick = () => { mode = 'signup'; draw(); });
    $('#toLogin') && ($('#toLogin').onclick = () => { mode = 'login'; draw(); });
    const err = m => { $('#err').textContent = m; };
    if (mode === 'login') {
      $('#loginForm').onsubmit = async e => {
        e.preventDefault(); const rec = users()[sel]; if (!rec) return err('Pick a profile first.');
        const wait = (rec.lockUntil || 0) - Date.now(); if (wait > 0) return err(`Too many tries. Wait ${Math.ceil(wait / 1000)} seconds.`);
        const h = await hashPw($('#pw').value, rec.salt, rec.iter);
        const all2 = users();
        if (safeEq(h, rec.hash)) { all2[sel].fails = 0; all2[sel].lockUntil = 0; saveUsers(all2); startSession(sel); render(); }
        else { const f = (all2[sel].fails || 0) + 1; all2[sel].fails = f; if (f >= 5) { all2[sel].lockUntil = Date.now() + 30000 * (f - 4); } saveUsers(all2); err(f >= 5 ? `Wrong password. Locked for ${30 * (f - 4)} seconds.` : `Wrong password. ${5 - f} tries left before a short lock.`); $('#pw').select(); }
      };
      $('#bioBtn') && ($('#bioBtn').onclick = async () => {
        try { await bioVerify(users()[sel].bio); startSession(sel); render(); }
        catch (e) { err(e.name === 'NotAllowedError' ? 'Face or fingerprint unlock was cancelled. Use your password.' : (e.message || 'Unlock failed. Use your password.')); }
      });
    } else {
      $('#pw').oninput = () => { const s = pwScore($('#pw').value); const c = ['#C8414B', '#C8414B', '#F2A541', '#4E8A62', '#2A9D8F'][s]; $('#meter').style.width = (s + 1) * 20 + '%'; $('#meter').style.background = c; $('#meterText').textContent = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'][s]; };
      $('#signupForm').onsubmit = async e => {
        e.preventDefault(); const name = $('#un').value.trim().toLowerCase(), pw = $('#pw').value;
        if (!/^[a-z0-9_.-]{2,24}$/.test(name)) return err('Use 2–24 letters, numbers, dots, dashes or underscores.');
        if (users()[name]) return err('That username is already on this device. Sign in instead.');
        if (pw.length < 8) return err('Password needs at least 8 characters.');
        if (pw !== $('#pw2').value) return err('The two passwords do not match.');
        const salt = b64(rand(16)), iter = 210000, hash = await hashPw(pw, salt, iter);
        const all2 = users(); all2[name] = { salt, iter, hash, created: Date.now() }; saveUsers(all2);
        LS.set('dc:data:' + name, defaults()); startSession(name); render();
      };
    }
  };
  draw();
}

/* ================= ONBOARDING ================= */
function renderOnboarding() {
  applyTheme();
  let step = 0;
  const s = D.settings;
  const draw = async () => {
    const bio = await bioSupported();
    const steps = [
      () => `<h2>Your sleep</h2><p class="muted">The planner protects your sleep first, then fits everything else around it.</p>
        <div class="grid2"><label class="field"><span>Sleep hours</span><input type="number" id="sh" min="5" max="10" step="0.5" value="${s.sleepHours}"></label>
        <label class="field"><span>Usual wake-up on days off</span><input type="time" id="wk" value="${s.wake}"></label>
        <label class="field"><span>Travel to work (min)</span><input type="number" id="cm" min="0" max="120" value="${s.commute}"></label>
        <label class="field"><span>Get ready before leaving (min)</span><input type="number" id="rd" min="0" max="90" value="${s.ready}"></label></div>`,
      () => `<h2>Your usual week</h2><p class="muted">Pick a shift for each day. You can change single days later in Shifts.</p>
        ${[1, 2, 3, 4, 5, 6, 0].map(d => `<div class="row between" style="padding:6px 0"><b>${DOWL[d]}</b><select data-dow="${d}" style="max-width:220px">${['<option value="">Day off</option>', ...s.presets.map(p => `<option value="${p.id}" ${s.pattern[d] === p.id ? 'selected' : ''}>${esc(p.name)} ${fmt(toMin(p.start))}–${fmt(toMin(p.end))}</option>`)].join('')}</select></div>`).join('')}
        <p class="small muted">Shift times are editable later in Shifts → Edit shift types.</p>`,
      () => `<h2>What matters to you</h2><p class="muted">Turn routines on and set how long each takes. Ten minutes of daily meditation is enough to start.</p>
        ${D.cats.map(c => `<div class="list-row"><span style="font-size:1.4rem">${c.icon}</span><div style="flex:1"><b>${esc(c.name)}</b><div class="small muted">${ANCHORS[c.anchor] || 'Around your day'}</div></div>
        <input type="number" data-mins="${c.id}" value="${c.mins}" min="5" max="240" step="5" style="width:84px" aria-label="${esc(c.name)} minutes"><label class="toggle"><input type="checkbox" data-on="${c.id}" ${c.on ? 'checked' : ''} aria-label="${esc(c.name)} on"><span></span></label></div>`).join('')}`,
      () => `<h2>Faster unlock</h2>${bio ? `<p class="muted">Use Face ID, Windows Hello or your fingerprint to open Dincharya. Your face never leaves your device; the app only gets a yes or no.</p>
        <button class="face-btn" id="enrol">${ICON.face}<span><b>Turn on face or fingerprint unlock</b></span></button><div class="err" id="err"></div>`
        : `<p class="muted">This browser has no face or fingerprint unlock. You can turn it on later from your phone in You → Account.</p>`}`,
    ];
    app().innerHTML = `<main class="shell" style="max-width:560px;padding-bottom:40px"><div class="row between" style="margin:10px 0 18px"><h1 style="font-size:1.6rem">Set up your day</h1><span class="muted">${step + 1} of ${steps.length}</span></div>
      <div class="progress-line" style="margin-bottom:18px"><i style="width:${(step + 1) / steps.length * 100}%"></i></div>
      <div class="card stack">${steps[step]()}</div>
      <div class="row between" style="margin-top:18px">${step ? '<button class="btn ghost" id="back">Back</button>' : '<span></span>'}<button class="btn accent" id="next">${step === steps.length - 1 ? 'Start planning' : 'Next'}</button></div></main>`;
    const collect = () => {
      if (step === 0) { s.sleepHours = Math.min(10, Math.max(5, +$('#sh').value || 7.5)); s.wake = $('#wk').value || '06:30'; s.commute = +$('#cm').value || 0; s.ready = +$('#rd').value || 0; }
      if (step === 1) $$('[data-dow]').forEach(x => s.pattern[x.dataset.dow] = x.value || null);
      if (step === 2) { $$('[data-mins]').forEach(x => { D.cats.find(c => c.id === x.dataset.mins).mins = Math.max(5, +x.value || 10); }); $$('[data-on]').forEach(x => { D.cats.find(c => c.id === x.dataset.on).on = x.checked; }); }
      save();
    };
    $('#back') && ($('#back').onclick = () => { collect(); step--; draw(); });
    $('#next').onclick = () => { collect(); if (step < steps.length - 1) { step++; draw(); } else { D.onboarded = true; save(); render(); } };
    $('#enrol') && ($('#enrol').onclick = async () => { try { const info = await bioRegister(U); const all = users(); all[U].bio = info; saveUsers(all); toast('Face or fingerprint unlock is on'); $('#enrol').innerHTML = ICON.face + '<span><b>Unlock is on</b></span>'; $('#enrol').disabled = true; } catch (e) { $('#err').textContent = 'Could not turn it on: ' + (e.message || e.name); } });
  };
  draw();
}

/* ================= TODAY ================= */
function arcPath(r, a0, a1) {
  const ang = m => (m / 1440) * 2 * Math.PI - Math.PI / 2;
  const p = m => [Math.cos(ang(m)) * r, Math.sin(ang(m)) * r];
  const [x0, y0] = p(a0), [x1, y1] = p(a1), large = (a1 - a0) > 720 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
function dialSvg(plan, isToday) {
  const R = 118, sw = 24;
  let s = `<svg viewBox="-160 -160 320 320" role="img" aria-label="24 hour plan for the day">`;
  s += `<circle r="${R}" fill="none" stroke="var(--hair)" stroke-width="${sw}"/>`;
  // sleep
  s += `<path d="${arcPath(R, plan.B, plan.W + 1440)}" fill="none" stroke="var(--sleep)" stroke-width="${sw}" opacity=".55"/>`;
  for (const b of plan.blocks) {
    if (b.free) continue;
    const r = b.inside ? R - 22 : R, w = b.inside ? 10 : sw - 2, end = Math.max(b.end, b.start + 4);
    s += `<path class="arc" data-key="${esc(b.key)}" d="${arcPath(r, b.start + 1, end - 1)}" fill="none" stroke="${b.color}" stroke-width="${w}" opacity="${b.skipped ? .3 : 1}"><title>${esc(b.name)} ${fmt(b.start)}–${fmt(b.end)}</title></path>`;
  }
  for (let h = 0; h < 24; h++) {
    const a = h / 24 * 2 * Math.PI - Math.PI / 2, r1 = R + 16, r2 = R + (h % 6 ? 20 : 24);
    s += `<line x1="${(Math.cos(a) * r1).toFixed(1)}" y1="${(Math.sin(a) * r1).toFixed(1)}" x2="${(Math.cos(a) * r2).toFixed(1)}" y2="${(Math.sin(a) * r2).toFixed(1)}" stroke="var(--muted)" stroke-width="${h % 6 ? 1 : 2}" opacity=".7"/>`;
    if (h % 6 === 0) s += `<text x="${(Math.cos(a) * (R + 36)).toFixed(1)}" y="${(Math.sin(a) * (R + 36) + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="var(--muted)" font-family="var(--body)">${['12 am', '6 am', '12 pm', '6 pm'][h / 6]}</text>`;
  }
  if (isToday) {
    const n = nowMin(), a = n / 1440 * 2 * Math.PI - Math.PI / 2;
    s += `<line x1="${(Math.cos(a) * (R - 40)).toFixed(1)}" y1="${(Math.sin(a) * (R - 40)).toFixed(1)}" x2="${(Math.cos(a) * (R + 14)).toFixed(1)}" y2="${(Math.sin(a) * (R + 14)).toFixed(1)}" stroke="var(--text)" stroke-width="3" stroke-linecap="round"/>`;
    s += `<circle cx="${(Math.cos(a) * R).toFixed(1)}" cy="${(Math.sin(a) * R).toFixed(1)}" r="7" fill="var(--accent)" stroke="var(--bg)" stroke-width="3"/>`;
  }
  return s + '</svg>';
}
function currentBlock(plan) {
  const n0 = nowMin(); const cands = [n0, n0 + 1440, n0 - 1440];
  for (const n of cands) { const b = plan.blocks.find(b => !b.inside && n >= b.start && n < b.end); if (b) return { b, left: b.end - n }; }
  for (const n of cands) { if (n >= plan.B && n < plan.W + 1440) return { b: { name: 'Sleep', key: 'sleep' }, left: plan.W + 1440 - n }; }
  return null;
}
function renderToday() {
  const k = viewDay || todayKey(), isToday = k === todayKey(), plan = buildDay(k), done = D.done[k] || {};
  const tasks = plan.blocks.filter(b => !b.fixed && !b.free && !b.skipped);
  const nd = tasks.filter(b => done[b.key]).length;
  const cur = isToday ? currentBlock(plan) : null;
  const kindLabel = { off: 'Day off', early: 'Early shift', day: 'Day shift', late: 'Late shift', night: 'Night shift' }[plan.kind];
  const hr = new Date().getHours(), greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  $('#main').innerHTML = topbar(isToday ? `${greet}, ${U}` : niceDate(k), isToday ? niceDate(k) : (k < todayKey() ? 'Looking back' : 'Planning ahead')) + `
  <div class="today">
    <section class="dialcol stack">
      <div class="dialwrap">${dialSvg(plan, isToday)}
        <div class="dial-center">${cur ? `<span class="now-label">Now</span><span class="now-name">${esc(cur.b.name)}</span><span class="now-left">${dur(cur.left)} left</span>` : `<span class="now-label">${kindLabel}</span><span class="now-name">${fmt(plan.W)}</span><span class="now-left">wake up</span>`}</div>
      </div>
      <div class="daykind"><span class="pill">${kindLabel}${plan.sh ? ` · ${fmt(plan.sh.start)}–${fmt(plan.sh.end)}` : ''}</span><span class="pill">Wake ${fmt(plan.W)}</span><span class="pill">Bed ${fmt(plan.B)}</span></div>
      <div class="row between"><button class="btn ghost" data-day="-1" aria-label="Previous day">‹ Prev</button>${isToday ? '' : '<button class="btn ghost" data-day="0">Today</button>'}<button class="btn ghost" data-day="1" aria-label="Next day">Next ›</button></div>
    </section>
    <section class="stack">
      <div class="card"><div class="row between"><h3>${nd} of ${tasks.length} done</h3><span class="muted small">${tasks.length ? Math.round(nd / tasks.length * 100) : 0}%</span></div><div class="progress-line" style="margin-top:10px"><i style="width:${tasks.length ? nd / tasks.length * 100 : 0}%"></i></div></div>
      ${plan.notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}
      <ol class="timeline">
        ${plan.blocks.map(b => {
          const isNow = cur && cur.b.key === b.key, d = !!done[b.key];
          return `<li class="tblock ${b.fixed ? 'fixed' : ''} ${b.free ? 'free' : ''} ${isNow ? 'is-now' : ''} ${d ? 'is-done' : ''} ${b.skipped ? 'is-skip' : ''}" style="--c:${b.color}" data-key="${esc(b.key)}" ${b.inside ? 'data-inside="1"' : ''}>
            <span class="t">${fmt(b.start)}</span><span class="bar"></span>
            <div class="body"><div class="n">${b.free ? '' : esc(b.icon) + ' '}${esc(b.name)}</div><div class="m">${dur(b.end - b.start)}${b.inside ? ' · during your shift' : ''}${b.skipped ? ' · skipped' : ''}${isNow ? ' · now' : ''}</div></div>
            ${b.fixed || b.free ? '<span></span>' : `<button class="check" role="checkbox" aria-checked="${d}" aria-label="Mark ${esc(b.name)} done" data-check="${esc(b.key)}">${ICON.check}</button>`}
          </li>`; }).join('')}
        <li class="tblock fixed" style="--c:var(--sleep)"><span class="t">${fmt(plan.B)}</span><span class="bar"></span><div class="body"><div class="n">😴 Sleep</div><div class="m">${dur(plan.W + 1440 - plan.B)} · until ${fmt(plan.W + 1440)}</div></div><span></span></li>
      </ol>
    </section>
  </div>`;
  bindLock($('#main'));
  $$('[data-day]').forEach(b => b.onclick = () => { const n = +b.dataset.day; viewDay = n === 0 ? null : addDays(k, n); if (viewDay === todayKey()) viewDay = null; renderToday(); });
  $$('[data-check]').forEach(b => b.onclick = e => { e.stopPropagation(); const key = b.dataset.check; D.done[k] = D.done[k] || {}; D.done[k][key] = !D.done[k][key]; if (!D.done[k][key]) delete D.done[k][key]; save(); renderToday(); });
  const open = key => { const b = plan.blocks.find(x => x.key === key); if (b && !b.free) blockSheet(k, b); };
  $$('.tblock[data-key]').forEach(el => el.onclick = () => open(el.dataset.key));
  $$('.arc').forEach(el => el.onclick = () => open(el.getAttribute('data-key')));
}
function blockSheet(k, b) {
  const d = !!(D.done[k] || {})[b.key];
  const go = { meditation: ['Start meditation', () => { tab = 'focus'; focusMode = 'meditate'; }], study: ['Start a focus session', () => { tab = 'focus'; focusMode = 'study'; }],
    journal: ['Open journal', () => { tab = 'journal'; jDay = k; }], reading: ['Open reading', () => { tab = 'you'; youTab = 'reading'; }],
    comm: ['See who to contact', () => { tab = 'you'; youTab = 'people'; }], diet: ['Open meals', () => { tab = 'you'; youTab = 'meals'; }] }[b.kind];
  const extra = b.kind === 'comm' ? (() => { const due = peopleDue(); return due.length ? `<p><b>Due today:</b> ${due.map(p => esc(p.name)).join(', ')}</p>` : '<p class="muted">Nobody is due. Add people in You → People.</p>'; })()
    : b.kind === 'diet' ? (() => { const pl = (D.meals.plan[fromKey(k).getDay()] || {})[b.meal]; return pl ? `<p><b>Planned:</b> ${esc(pl)}</p>` : ''; })() : '';
  sheet(`<div class="stack"><div class="row"><span style="font-size:2rem">${esc(b.icon)}</span><div><h2>${esc(b.name)}</h2><div class="muted">${fmt(b.start)} – ${fmt(b.end)} · ${dur(b.end - b.start)}</div></div></div>
    ${extra}
    ${b.fixed ? '<p class="muted">This block comes from your shift. Change it in Shifts.</p><button class="btn block" id="toWeek">Open shifts</button>' : `
    ${go ? `<button class="btn accent block" id="go">${go[0]}</button>` : ''}
    <div class="grid2"><button class="btn ghost" id="done">${d ? 'Mark not done' : 'Mark done'}</button><button class="btn ghost" id="skip">${b.skipped ? 'Bring back' : 'Skip today'}</button></div>
    <button class="btn ghost block" id="edit">Edit this routine</button>`}</div>`, el => {
    const q = s => $(s, el);
    q('#toWeek') && (q('#toWeek').onclick = () => { closeSheet(); tab = 'week'; render(); });
    q('#go') && (q('#go').onclick = () => { closeSheet(); go[1](); render(); });
    q('#done') && (q('#done').onclick = () => { D.done[k] = D.done[k] || {}; if (d) delete D.done[k][b.key]; else D.done[k][b.key] = true; save(); closeSheet(); renderToday(); });
    q('#skip') && (q('#skip').onclick = () => { D.skip[k] = D.skip[k] || {}; if (b.skipped) delete D.skip[k][b.key]; else D.skip[k][b.key] = true; save(); closeSheet(); renderToday(); });
    q('#edit') && (q('#edit').onclick = () => { closeSheet(); catSheet(D.cats.find(c => c.id === b.cat)); });
  });
}

/* ================= WEEK / SHIFTS ================= */
function mondayOf(k) { const d = fromKey(k), wd = (d.getDay() + 6) % 7; return addDays(k, -wd); }
function renderWeek() {
  weekStart = weekStart || mondayOf(todayKey());
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  let total = 0;
  const rows = days.map(k => {
    const plan = buildDay(k), sh = plan.sh; if (sh) total += sh.end - sh.start;
    const seg = (a, b, c) => { a = Math.max(a, 0); b = Math.min(b, 1440); return b > a ? `<i style="left:${a / 14.4}%;width:${(b - a) / 14.4}%;background:${c}"></i>` : ''; };
    let bar = '';
    // sleep segments within this calendar day (previous night + tonight)
    const prev = dayWindow(addDays(k, -1)); bar += seg(prev.B - 1440, plan.W, 'var(--sleep)'); bar += seg(plan.B, 1440, 'var(--sleep)');
    for (const b of buildDay(addDays(k, -1)).blocks) if (!b.free && !b.inside && b.end > 1440) bar += seg(b.start - 1440, b.end - 1440, b.color); // last night's shift spilling past midnight
    for (const b of plan.blocks) if (!b.free && !b.inside) bar += seg(b.start, b.end, b.color);
    const d = fromKey(k);
    return `<button class="weekday ${k === todayKey() ? 'is-today' : ''}" data-k="${k}"><div class="dn">${DOW[d.getDay()]}<small>${d.getDate()} ${MON[d.getMonth()]}</small></div>
      <div><span class="shiftchip">${sh ? `<span class="dot" style="background:var(--rhodo)"></span>${esc(sh.name)} · ${fmt(sh.start)}–${fmt(sh.end)}` : '<span class="dot" style="background:var(--hair)"></span>Day off'}${D.overrides[k] ? ' <span class="small muted">(changed)</span>' : ''}</span>
      <div class="minibar">${bar}</div></div></button>`;
  }).join('');
  const s = fromKey(weekStart), e = fromKey(days[6]);
  $('#main').innerHTML = topbar('Shifts', `${s.getDate()} ${MON[s.getMonth()]} – ${e.getDate()} ${MON[e.getMonth()]}`) + `
  <div class="stack" style="max-width:760px">
    <div class="row between"><button class="btn ghost" id="pw">‹ Week</button><div style="text-align:center"><b style="font-family:var(--display);font-size:1.4rem">${dur(total)}</b><div class="small muted">at work this week</div></div><button class="btn ghost" id="nw">Week ›</button></div>
    <div class="card"><div class="hours-axis"><span>12 am</span><span>6 am</span><span>12 pm</span><span>6 pm</span><span>12 am</span></div>${rows}</div>
    <p class="small muted">Tap a day to change its shift. Every routine on that day moves to fit.</p>
    <div class="grid2"><button class="btn ghost" id="pattern">Usual week</button><button class="btn ghost" id="presets">Edit shift types</button></div>
  </div>`;
  bindLock($('#main'));
  $('#pw').onclick = () => { weekStart = addDays(weekStart, -7); renderWeek(); };
  $('#nw').onclick = () => { weekStart = addDays(weekStart, 7); renderWeek(); };
  $$('.weekday').forEach(b => b.onclick = () => daySheet(b.dataset.k));
  $('#pattern').onclick = patternSheet; $('#presets').onclick = presetsSheet;
}
function daySheet(k) {
  const sh = shiftFor(k), P = D.settings.presets;
  sheet(`<div class="stack"><h2>${niceDate(k)}</h2>
    <div class="row wrap">${P.map(p => `<button class="chip" data-p="${p.id}" aria-pressed="${!!(sh && sh.start === toMin(p.start) && sh.end % 1440 === toMin(p.end))}">${esc(p.name)} ${fmt(toMin(p.start))}–${fmt(toMin(p.end))}</button>`).join('')}<button class="chip" data-p="off" aria-pressed="${!sh}">Day off</button></div>
    <h3>Custom times</h3><div class="grid2"><label class="field"><span>Start</span><input type="time" id="cs" value="${sh ? toHM(sh.start) : '09:00'}"></label><label class="field"><span>Finish</span><input type="time" id="ce" value="${sh ? toHM(sh.end) : '17:00'}"></label></div>
    <button class="btn accent block" id="saveC">Save custom shift</button>
    ${D.overrides[k] ? '<button class="btn ghost block" id="reset">Use my usual week for this day</button>' : ''}
    <button class="btn ghost block" id="view">See this day's plan</button></div>`, el => {
    $$('[data-p]', el).forEach(b => b.onclick = () => { const p = P.find(x => x.id === b.dataset.p); D.overrides[k] = p ? { name: p.name, start: p.start, end: p.end } : { off: true }; save(); closeSheet(); renderWeek(); toast('Day updated'); });
    $('#saveC', el).onclick = () => { D.overrides[k] = { name: 'Shift', start: $('#cs', el).value, end: $('#ce', el).value }; save(); closeSheet(); renderWeek(); toast('Custom shift saved'); };
    $('#reset', el) && ($('#reset', el).onclick = () => { delete D.overrides[k]; save(); closeSheet(); renderWeek(); });
    $('#view', el).onclick = () => { closeSheet(); viewDay = k === todayKey() ? null : k; tab = 'today'; render(); };
  });
}
function patternSheet() {
  const s = D.settings;
  sheet(`<div class="stack"><h2>Usual week</h2><p class="muted small">This repeats every week. Single-day changes win over it.</p>
    ${[1, 2, 3, 4, 5, 6, 0].map(d => `<div class="row between"><b>${DOWL[d]}</b><select data-dow="${d}" style="max-width:230px">${['<option value="">Day off</option>', ...s.presets.map(p => `<option value="${p.id}" ${s.pattern[d] === p.id ? 'selected' : ''}>${esc(p.name)} ${fmt(toMin(p.start))}–${fmt(toMin(p.end))}</option>`)].join('')}</select></div>`).join('')}
    <button class="btn accent block" id="ok">Save usual week</button></div>`, el => {
    $('#ok', el).onclick = () => { $$('[data-dow]', el).forEach(x => s.pattern[x.dataset.dow] = x.value || null); save(); closeSheet(); renderWeek(); toast('Usual week saved'); };
  });
}
function presetsSheet() {
  const s = D.settings;
  const draw = el => {
    el.innerHTML = `<div class="grab"></div><div class="stack"><h2>Shift types</h2>
    ${s.presets.map(p => `<div class="card stack" style="padding:12px"><input type="text" data-n="${p.id}" value="${esc(p.name)}" aria-label="Shift name">
      <div class="grid2"><input type="time" data-s="${p.id}" value="${p.start}" aria-label="Start"><input type="time" data-e="${p.id}" value="${p.end}" aria-label="Finish"></div>
      <button class="btn ghost" data-del="${p.id}">Delete</button></div>`).join('')}
    <button class="btn ghost block" id="addP">Add shift type</button><button class="btn accent block" id="ok">Save shift types</button></div>`;
    const collect = () => s.presets.forEach(p => { p.name = $(`[data-n="${p.id}"]`, el).value || 'Shift'; p.start = $(`[data-s="${p.id}"]`, el).value; p.end = $(`[data-e="${p.id}"]`, el).value; });
    $('#addP', el).onclick = () => { collect(); s.presets.push({ id: uid(), name: 'New shift', start: '10:00', end: '18:00' }); draw(el); };
    $$('[data-del]', el).forEach(b => b.onclick = () => { collect(); s.presets = s.presets.filter(p => p.id !== b.dataset.del); for (const d in s.pattern) if (s.pattern[d] === b.dataset.del) s.pattern[d] = null; draw(el); });
    $('#ok', el).onclick = () => { collect(); save(); closeSheet(); renderWeek(); toast('Shift types saved'); };
  };
  sheet('', el => draw(el));
}

/* ================= FOCUS: meditation + study ================= */
const PATTERNS = {
  box: { name: 'Box 4-4-4-4', steps: [['Breathe in', 4, 1], ['Hold', 4, 1], ['Breathe out', 4, 0], ['Hold', 4, 0]], about: 'Steady and calming. Good before a shift.' },
  calm: { name: '4-7-8', steps: [['Breathe in', 4, 1], ['Hold', 7, 1], ['Breathe out', 8, 0]], about: 'Long out-breath. Good before sleep.' },
  even: { name: 'Even 5.5', steps: [['Breathe in', 5.5, 1], ['Breathe out', 5.5, 0]], about: 'About 5–6 breaths a minute. Easy to keep up.' },
  silent: { name: 'Silent timer', steps: [], about: 'Just a timer and a bell. Follow your own breath.' },
};
const timer = { running: false, end: 0, left: 0, total: 0, iv: null, breathT: null, mode: null };
function stopTimers() { clearInterval(timer.iv); clearTimeout(timer.breathT); timer.running = false; }
let audioCtx;
function bell() {
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); const t = audioCtx.currentTime;
    [528, 792].forEach((f, i) => { const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.frequency.value = f; o.type = 'sine'; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25 / (i + 1), t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5); o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t + 3.6); });
  } catch {}
}
let medSel = { pat: 'box', mins: 10 }, studySel = { subj: null, mins: 25, brk: 5 };
function habitDays(kind) { // distinct days with a completed session (meditation) – counts toward the 66-day journey
  if (kind === 'meditation') return new Set(D.med.map(m => m.date)).size;
  return 0;
}
function streak(test) { // consecutive days ending today/yesterday; one missed day in a row is forgiven
  let k = todayKey(), n = 0, miss = 0; if (!test(k)) k = addDays(k, -1);
  for (let i = 0; i < 400; i++) { if (test(k)) { n++; miss = 0; } else { miss++; if (miss > 1) break; } k = addDays(k, -1); }
  return n;
}
function renderFocus() {
  $('#main').innerHTML = topbar('Focus', focusMode === 'meditate' ? 'Breathe, then begin' : 'One subject at a time') + `
  <div class="stack" style="max-width:640px;margin:0 auto">
    <div class="seg" role="group"><button data-fm="meditate" aria-pressed="${focusMode === 'meditate'}">Meditate</button><button data-fm="study" aria-pressed="${focusMode === 'study'}">Study</button></div>
    <div id="focusBody"></div></div>`;
  bindLock($('#main'));
  $$('[data-fm]').forEach(b => b.onclick = () => { if (timer.running && !confirmStop()) return; focusMode = b.dataset.fm; renderFocus(); });
  focusMode === 'meditate' ? meditateView() : studyView();
}
function confirmStop() { if (confirm('A session is running. Stop it?')) { stopTimers(); return true; } return false; }
function journeyRing(n) {
  const p = Math.min(1, n / 66), r = 26, c = 2 * Math.PI * r;
  return `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--hair)" stroke-width="7"/><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--accent)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${c * p} ${c}" transform="rotate(-90 32 32)"/><text x="32" y="37" text-anchor="middle" font-size="15" font-weight="800" fill="var(--text)" font-family="var(--display)">${n}</text></svg>`;
}
function meditateView() {
  const n = habitDays('meditation'), wk = D.med.filter(m => m.date >= addDays(todayKey(), -6)).reduce((a, m) => a + m.mins, 0);
  const P = PATTERNS[medSel.pat];
  $('#focusBody').innerHTML = `
    <div class="orb-stage"><div class="orb" id="orb"><div class="orb-text"><div class="phase" id="phase">${timer.running ? '' : 'Ready'}</div><div class="count" id="cnt">${medSel.mins} min</div></div></div></div>
    <div class="timer-big" id="tleft">${pad(medSel.mins)}:00</div>
    <div class="row" style="justify-content:center;gap:12px"><button class="btn accent" id="start" style="min-width:150px">Begin</button><button class="btn ghost" id="stop" disabled>End</button></div>
    <div class="card stack"><h3>Breathing pattern</h3><div class="row wrap">${Object.entries(PATTERNS).map(([id, p]) => `<button class="chip" data-pat="${id}" aria-pressed="${medSel.pat === id}">${p.name}</button>`).join('')}</div><p class="muted small">${P.about}</p>
      <h3>Length</h3><div class="row wrap">${[3, 5, 10, 15, 20, 30].map(m => `<button class="chip" data-min="${m}" aria-pressed="${medSel.mins === m}">${m} min</button>`).join('')}</div></div>
    <div class="card journey">${journeyRing(n)}<div><b>Day ${n} of your 66-day journey</b><div class="small muted">New habits take about 66 days on average. Missing one day does not reset your progress. ${dur(wk)} this week.</div></div></div>`;
  $$('[data-pat]').forEach(b => b.onclick = () => { if (timer.running) return; medSel.pat = b.dataset.pat; meditateView(); });
  $$('[data-min]').forEach(b => b.onclick = () => { if (timer.running) return; medSel.mins = +b.dataset.min; meditateView(); });
  $('#start').onclick = () => {
    if (timer.running) { // pause
      timer.running = false; timer.left = timer.end - Date.now(); clearInterval(timer.iv); clearTimeout(timer.breathT); $('#start').textContent = 'Resume'; $('#phase').textContent = 'Paused'; return;
    }
    bell(); timer.mode = 'med'; timer.total = timer.total && timer.left ? timer.total : medSel.mins * 60000; if (!timer.left) timer.left = timer.total;
    timer.end = Date.now() + timer.left; timer.running = true; $('#start').textContent = 'Pause'; $('#stop').disabled = false;
    const orb = $('#orb'), steps = PATTERNS[medSel.pat].steps, reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let si = 0;
    const breathe = () => {
      if (!timer.running || !steps.length) { if (!steps.length) { $('#phase').textContent = 'Breathe'; } return; }
      const [label, sec, big] = steps[si % steps.length]; si++;
      $('#phase').textContent = label; let c = Math.ceil(sec); $('#cnt').textContent = c;
      if (!reduce) { orb.style.transitionDuration = sec + 's'; orb.style.transform = `scale(${big ? 1 : .62})`; }
      const tick = setInterval(() => { c--; if (c > 0 && $('#cnt')) $('#cnt').textContent = c; else clearInterval(tick); }, 1000);
      timer.breathT = setTimeout(breathe, sec * 1000);
    };
    breathe();
    timer.iv = setInterval(() => {
      const left = timer.end - Date.now(); const el = $('#tleft'); if (!el) return;
      if (left <= 0) { finishMed(); return; }
      el.textContent = pad(Math.floor(left / 60000)) + ':' + pad(Math.floor(left / 1000) % 60);
    }, 250);
  };
  $('#stop').onclick = () => finishMed(true);
  if (!timer.running) { timer.left = 0; timer.total = 0; }
}
function finishMed(early) {
  const spent = Math.round((timer.total - Math.max(0, timer.end - Date.now())) / 60000);
  stopTimers(); timer.left = 0; timer.total = 0; bell();
  if (spent >= 1) {
    D.med.push({ date: todayKey(), mins: spent, pat: medSel.pat });
    const plan = buildDay(todayKey()), n = nowMin();
    const b = plan.blocks.filter(b => b.kind === 'meditation').sort((a, c) => Math.abs(a.start - n) - Math.abs(c.start - n))[0];
    if (b) { D.done[todayKey()] = D.done[todayKey()] || {}; D.done[todayKey()][b.key] = true; }
    save(); toast(`${spent} min logged${early ? '' : ' · well done'}`);
  } else toast('Session ended');
  meditateView();
}
function studyView() {
  const subs = D.study.subjects; studySel.subj = studySel.subj && subs.find(s => s.id === studySel.subj) ? studySel.subj : subs[0] && subs[0].id;
  const wk = addDays(todayKey(), -6), per = subs.map(s => ({ s, m: D.study.log.filter(l => l.subj === s.id && l.date >= wk).reduce((a, l) => a + l.mins, 0) }));
  $('#focusBody').innerHTML = `
    <div class="card stack" style="text-align:center"><div class="muted" id="sphase">${timer.running && timer.mode === 'study' ? 'Focus' : 'Ready to focus'}</div><div class="timer-big" id="stleft">${pad(studySel.mins)}:00</div>
      <div class="row" style="justify-content:center;gap:12px"><button class="btn accent" id="sgo" style="min-width:150px">Start focus</button><button class="btn ghost" id="sstop" disabled>End</button></div></div>
    <div class="card stack"><h3>Subject</h3><div class="row wrap">${subs.map(s => `<button class="chip" data-subj="${s.id}" aria-pressed="${studySel.subj === s.id}"><span class="dot" style="background:${s.color};display:inline-block;margin-right:6px"></span>${esc(s.name)}</button>`).join('')}<button class="chip" id="addSub">+ Subject</button></div>
      <h3>Focus length</h3><div class="row wrap">${[25, 45, 50, 90].map(m => `<button class="chip" data-sm="${m}" aria-pressed="${studySel.mins === m}">${m} min</button>`).join('')}</div>
      <h3>Break</h3><div class="row wrap">${[5, 10, 15].map(m => `<button class="chip" data-sb="${m}" aria-pressed="${studySel.brk === m}">${m} min</button>`).join('')}</div></div>
    <div class="card stack"><h3>This week</h3>${per.map(({ s, m }) => `<div class="list-row"><span class="dot" style="background:${s.color}"></span><span style="flex:1">${esc(s.name)}</span><b>${dur(m)}</b><button class="chip" data-delsub="${s.id}" aria-label="Remove ${esc(s.name)}">Remove</button></div>`).join('') || '<div class="empty">Add a subject to track your study time.</div>'}</div>`;
  $$('[data-subj]').forEach(b => b.onclick = () => { studySel.subj = b.dataset.subj; studyView(); });
  $$('[data-sm]').forEach(b => b.onclick = () => { if (timer.running) return; studySel.mins = +b.dataset.sm; studyView(); });
  $$('[data-sb]').forEach(b => b.onclick = () => { studySel.brk = +b.dataset.sb; studyView(); });
  $$('[data-delsub]').forEach(b => b.onclick = () => { if (!confirm('Remove this subject? Its logged time is kept.')) return; D.study.subjects = subs.filter(s => s.id !== b.dataset.delsub); save(); studyView(); });
  $('#addSub').onclick = () => sheet(`<div class="stack"><h2>New subject</h2><label class="field"><span>Name</span><input type="text" id="sn" maxlength="40" placeholder="e.g. PRT573 IAM"></label><div class="swatches">${COLORS.map((c, i) => `<button style="background:${c}" data-c="${c}" aria-pressed="${i === 1}" aria-label="Colour ${i + 1}"></button>`).join('')}</div><button class="btn accent block" id="ok">Add subject</button></div>`, el => {
    let col = COLORS[1]; $$('[data-c]', el).forEach(b => b.onclick = () => { col = b.dataset.c; $$('[data-c]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    $('#ok', el).onclick = () => { const n = $('#sn', el).value.trim(); if (!n) return; D.study.subjects.push({ id: uid(), name: n, color: col }); save(); closeSheet(); studyView(); };
  });
  const run = (mins, phase) => {
    timer.mode = 'study'; timer.running = true; timer.total = mins * 60000; timer.end = Date.now() + timer.total; timer.phase = phase;
    $('#sphase').textContent = phase === 'focus' ? 'Focus' : 'Break: stand up, drink water'; $('#sgo').textContent = 'Running'; $('#sgo').disabled = true; $('#sstop').disabled = false;
    timer.iv = setInterval(() => {
      const left = timer.end - Date.now(), el = $('#stleft'); if (!el) return;
      if (left <= 0) { clearInterval(timer.iv); bell(); if (phase === 'focus') { logStudy(mins); toast('Focus done. Take a break.'); run(studySel.brk, 'break'); } else { stopTimers(); toast('Break over'); studyView(); } return; }
      el.textContent = pad(Math.floor(left / 60000)) + ':' + pad(Math.floor(left / 1000) % 60);
    }, 250);
  };
  $('#sgo').onclick = () => { if (!studySel.subj) return toast('Add a subject first'); bell(); run(studySel.mins, 'focus'); };
  $('#sstop').onclick = () => { if (timer.phase === 'focus') { const m = Math.round((timer.total - (timer.end - Date.now())) / 60000); if (m >= 1) logStudy(m); } stopTimers(); studyView(); };
}
function logStudy(m) {
  D.study.log.push({ date: todayKey(), subj: studySel.subj, mins: m });
  const total = D.study.log.filter(l => l.date === todayKey()).reduce((a, l) => a + l.mins, 0);
  const plan = buildDay(todayKey()); let acc = 0; D.done[todayKey()] = D.done[todayKey()] || {};
  for (const b of plan.blocks.filter(b => b.kind === 'study')) { acc += b.end - b.start; if (total >= acc) D.done[todayKey()][b.key] = true; }
  save();
}

/* ================= JOURNAL ================= */
function renderJournal() {
  const k = jDay || todayKey(), e = D.journal[k] || { mood: null, good: ['', '', ''], text: '' };
  const prompt = PROMPTS[(fromKey(k).getTime() / 864e5 | 0) % PROMPTS.length];
  const past = Object.keys(D.journal).filter(x => x !== k && (D.journal[x].text || D.journal[x].good.some(Boolean))).sort().reverse().slice(0, 14);
  const words = (e.text || '').trim().split(/\s+/).filter(Boolean).length;
  $('#main').innerHTML = topbar('Journal', niceDate(k)) + `
  <div class="stack" style="max-width:680px">
    <div class="row between"><button class="btn ghost" id="jp">‹ Day</button>${k !== todayKey() ? '<button class="btn ghost" id="jt">Today</button>' : ''}<button class="btn ghost" id="jn" ${k >= todayKey() ? 'disabled' : ''}>Day ›</button></div>
    <div class="card stack"><h3>How was today?</h3><div class="moods">${MOODS.map((m, i) => `<button class="mood" data-mood="${i}" aria-pressed="${e.mood === i}">${moodSvg(i)}${m[0]}</button>`).join('')}</div></div>
    <div class="card stack"><h3>Three good things</h3><p class="muted small">Small is fine. A good coffee counts.</p>${[0, 1, 2].map(i => `<input type="text" data-good="${i}" value="${esc(e.good[i] || '')}" placeholder="${['Something that went well', 'Someone you are grateful for', 'Something you enjoyed'][i]}" aria-label="Good thing ${i + 1}">`).join('')}</div>
    <div class="card stack"><p class="prompt">${esc(prompt)}</p><textarea id="jt2" placeholder="Write freely. Nobody else sees this.">${esc(e.text)}</textarea><div class="row between small muted"><span id="wc">${words} words</span><span id="saved">Saves as you type</span></div></div>
    ${past.length ? `<div class="card stack"><h3>Earlier entries</h3>${past.map(p => { const x = D.journal[p]; return `<button class="list-row" data-open="${p}" style="width:100%;background:none;border-left:0;border-right:0;border-top:0;text-align:left"><span style="width:30px;color:var(--accent)">${x.mood != null ? moodSvg(x.mood) : ''}</span><span style="flex:1"><b>${niceDate(p)}</b><br><span class="small muted">${esc((x.text || x.good.filter(Boolean).join(' · ')).slice(0, 90))}</span></span></button>`; }).join('')}</div>` : ''}
  </div>`;
  bindLock($('#main'));
  const put = () => { D.journal[k] = e; const any = e.mood != null || e.text || e.good.some(Boolean); if (any) markKind(k, 'journal'); save(); };
  $$('[data-mood]').forEach(b => b.onclick = () => { e.mood = +b.dataset.mood; put(); $$('[data-mood]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  let t; const typed = () => { clearTimeout(t); $('#saved').textContent = 'Saving…'; t = setTimeout(() => { put(); $('#saved').textContent = 'Saved'; }, 400); };
  $$('[data-good]').forEach(i => i.oninput = () => { e.good[i.dataset.good] = i.value; typed(); });
  $('#jt2').oninput = () => { e.text = $('#jt2').value; $('#wc').textContent = e.text.trim().split(/\s+/).filter(Boolean).length + ' words'; typed(); };
  $('#jp').onclick = () => { jDay = addDays(k, -1); renderJournal(); };
  $('#jn').onclick = () => { jDay = addDays(k, 1); if (jDay === todayKey()) jDay = null; renderJournal(); };
  $('#jt') && ($('#jt').onclick = () => { jDay = null; renderJournal(); });
  $$('[data-open]').forEach(b => b.onclick = () => { jDay = b.dataset.open; renderJournal(); scrollTo(0, 0); });
}
function markKind(k, kind) { const plan = buildDay(k); const b = plan.blocks.find(b => b.kind === kind); if (b) { D.done[k] = D.done[k] || {}; D.done[k][b.key] = true; } }

/* ================= YOU: meals, reading, people, progress, routine, account ================= */
function peopleDue() { const t = todayKey(); return D.people.filter(p => !p.last || addDays(p.last, +p.every) <= t); }
function renderYou() {
  const tabsY = [['meals', 'Meals'], ['reading', 'Reading'], ['people', 'People'], ['progress', 'Progress'], ['routine', 'Routine'], ['account', 'Account']];
  $('#main').innerHTML = topbar('You', 'Make it yours') + `<div class="stack" style="max-width:760px">
    <div class="seg" role="group">${tabsY.map(([id, l]) => `<button data-yt="${id}" aria-pressed="${youTab === id}">${l}</button>`).join('')}</div><div id="ybody" class="stack"></div></div>`;
  bindLock($('#main'));
  $$('[data-yt]').forEach(b => b.onclick = () => { youTab = b.dataset.yt; renderYou(); });
  ({ meals: mealsView, reading: readingView, people: peopleView, progress: progressView, routine: routineView, account: accountView })[youTab]();
}
function mealsView() {
  const k = todayKey(), plan = buildDay(k), meals = plan.blocks.filter(b => b.kind === 'diet'), w = D.meals.water[k] || 0, goal = D.settings.waterGoal, dow = new Date().getDay();
  const pl = D.meals.plan[dow] || {};
  $('#ybody').innerHTML = `
    <div class="card stack"><h3>Today's meals</h3>${meals.length ? meals.map(b => `<div class="list-row"><span style="width:76px" class="small muted">${fmt(b.start)}</span><div style="flex:1"><b>${esc(b.name)}</b>${pl[b.meal] ? `<div class="small muted">${esc(pl[b.meal])}</div>` : ''}</div><button class="check" style="--c:${b.color}" role="checkbox" aria-checked="${!!(D.done[k] || {})[b.key]}" data-mk="${esc(b.key)}" aria-label="Ate ${esc(b.name)}">${ICON.check}</button></div>`).join('') : '<div class="empty">Meals are off. Turn them on in Routine.</div>'}
      ${plan.kind === 'night' ? '<div class="note">Night shift tip: eat your main meal before the shift and keep it light between midnight and 6 am. Research on night workers links night-time eating to higher blood sugar.</div>' : ''}</div>
    <div class="card stack"><div class="row between"><h3>Water</h3><span class="muted">${w} of ${goal} glasses</span></div><div class="water">${Array.from({ length: goal }, (_, i) => `<button data-w="${i + 1}" aria-pressed="${i < w}" aria-label="${i + 1} glasses"></button>`).join('')}</div></div>
    <div class="card stack"><h3>Weekly menu</h3><p class="muted small">Plan what you eat each day. It shows on your timeline.</p>
      <div class="row wrap">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button class="chip" data-md="${d}" aria-pressed="${d === (mealsView.d ?? dow)}">${DOW[d]}</button>`).join('')}</div>
      ${(() => { const d = mealsView.d ?? dow, p = D.meals.plan[d] || {}; return ['Meal 1 (first meal)', 'Meal 2', 'Meal 3 (last meal)'].map((l, i) => `<label class="field"><span>${l}</span><input type="text" data-mp="${i}" value="${esc(p[i + 1] || '')}" placeholder="${['Oats, banana, eggs', 'Dal, rice, vegetables', 'Chicken curry, roti, salad'][i]}"></label>`).join(''); })()}</div>`;
  $$('[data-mk]').forEach(b => b.onclick = () => { D.done[k] = D.done[k] || {}; D.done[k][b.dataset.mk] = !D.done[k][b.dataset.mk]; save(); mealsView(); });
  $$('[data-w]').forEach(b => b.onclick = () => { const n = +b.dataset.w; D.meals.water[k] = (w === n ? n - 1 : n); save(); mealsView(); });
  $$('[data-md]').forEach(b => b.onclick = () => { mealsView.d = +b.dataset.md; mealsView(); });
  $$('[data-mp]').forEach(i => i.onchange = () => { const d = mealsView.d ?? dow; D.meals.plan[d] = D.meals.plan[d] || {}; D.meals.plan[d][+i.dataset.mp + 1] = i.value; save(); toast('Menu saved'); });
}
function readingView() {
  const k = todayKey(), today = D.readLog.filter(r => r.date === k).reduce((a, r) => a + r.pages, 0);
  const days = Array.from({ length: 7 }, (_, i) => addDays(k, i - 6)), per = days.map(d => D.readLog.filter(r => r.date === d).reduce((a, r) => a + r.pages, 0)), mx = Math.max(10, ...per);
  $('#ybody').innerHTML = `
    <div class="card stack"><div class="row between"><h3>${today} pages today</h3><span class="muted small">${per.reduce((a, b) => a + b, 0)} this week</span></div>
      <div class="bars">${per.map((p, i) => `<div><i style="height:${p / mx * 100}%;background:#B98A5A"></i>${DOW[fromKey(days[i]).getDay()][0]}</div>`).join('')}</div></div>
    <div class="card stack"><h3>Books</h3>${D.books.map(b => `<div class="list-row" style="flex-wrap:wrap"><div style="flex:1;min-width:180px"><b>${esc(b.title)}</b> <span class="muted small">${esc(b.author || '')}</span><div class="book-bar"><i style="width:${b.pages ? Math.min(100, b.current / b.pages * 100) : 0}%"></i></div><div class="small muted">Page ${b.current} of ${b.pages || '?'}</div></div>
      <button class="btn ghost" data-log="${b.id}">Log pages</button><button class="chip" data-delb="${b.id}">Remove</button></div>`).join('') || '<div class="empty">Add the book you are reading now.</div>'}
      <button class="btn ghost block" id="addB">Add a book</button></div>`;
  $('#addB').onclick = () => sheet(`<div class="stack"><h2>New book</h2><label class="field"><span>Title</span><input type="text" id="bt" maxlength="80"></label><label class="field"><span>Author</span><input type="text" id="ba" maxlength="60"></label><label class="field"><span>Total pages</span><input type="number" id="bp" min="1" value="250"></label><button class="btn accent block" id="ok">Add book</button></div>`, el => {
    $('#ok', el).onclick = () => { const t = $('#bt', el).value.trim(); if (!t) return; D.books.push({ id: uid(), title: t, author: $('#ba', el).value.trim(), pages: +$('#bp', el).value || 0, current: 0 }); save(); closeSheet(); readingView(); };
  });
  $$('[data-log]').forEach(b => b.onclick = () => { const bk = D.books.find(x => x.id === b.dataset.log); sheet(`<div class="stack"><h2>${esc(bk.title)}</h2><label class="field"><span>I'm now on page</span><input type="number" id="pg" min="0" max="${bk.pages || 99999}" value="${bk.current}"></label><button class="btn accent block" id="ok">Save progress</button></div>`, el => {
    $('#ok', el).onclick = () => { const v = Math.max(0, +$('#pg', el).value || 0), diff = v - bk.current; bk.current = v; if (diff > 0) { D.readLog.push({ date: k, pages: diff, book: bk.id }); markKind(k, 'reading'); } save(); closeSheet(); readingView(); toast(diff > 0 ? `${diff} pages logged` : 'Progress saved'); };
  }); });
  $$('[data-delb]').forEach(b => b.onclick = () => { if (confirm('Remove this book?')) { D.books = D.books.filter(x => x.id !== b.dataset.delb); save(); readingView(); } });
}
function peopleView() {
  const t = todayKey();
  $('#ybody').innerHTML = `<div class="card stack"><h3>Stay in touch</h3><p class="muted small">Family, friends, workmates. Set how often you want to reach out and Dincharya reminds you in your calls block.</p>
    ${D.people.map(p => { const due = !p.last || addDays(p.last, +p.every) <= t; return `<div class="list-row"><span class="avatar" style="width:36px;height:36px;font-size:.9rem;background:${avatarColor(p.name)}">${esc(p.name[0].toUpperCase())}</span><div style="flex:1"><b>${esc(p.name)}</b> ${due ? '<span class="due">Due</span>' : ''}<div class="small muted">Every ${p.every} days${p.last ? ' · last ' + niceDate(p.last) : ''}${p.note ? ' · ' + esc(p.note) : ''}</div></div><button class="btn ghost" data-ct="${p.id}">Contacted</button><button class="chip" data-delp="${p.id}" aria-label="Remove ${esc(p.name)}">✕</button></div>`; }).join('') || '<div class="empty">Add someone you want to keep in touch with.</div>'}
    <button class="btn ghost block" id="addP">Add a person</button></div>`;
  $('#addP').onclick = () => sheet(`<div class="stack"><h2>New person</h2><label class="field"><span>Name</span><input type="text" id="pn" maxlength="40"></label><label class="field"><span>Reach out every</span><select id="pe">${[[1, 'day'], [2, '2 days'], [3, '3 days'], [7, 'week'], [14, '2 weeks'], [30, 'month']].map(([v, l]) => `<option value="${v}" ${v === 7 ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label class="field"><span>Note (optional)</span><input type="text" id="pnote" maxlength="60" placeholder="e.g. video call on Sunday"></label><button class="btn accent block" id="ok">Add person</button></div>`, el => {
    $('#ok', el).onclick = () => { const n = $('#pn', el).value.trim(); if (!n) return; D.people.push({ id: uid(), name: n, every: +$('#pe', el).value, last: null, note: $('#pnote', el).value.trim() }); save(); closeSheet(); peopleView(); };
  });
  $$('[data-ct]').forEach(b => b.onclick = () => { D.people.find(p => p.id === b.dataset.ct).last = t; markKind(t, 'comm'); save(); peopleView(); toast('Nice. Logged.'); });
  $$('[data-delp]').forEach(b => b.onclick = () => { if (confirm('Remove this person?')) { D.people = D.people.filter(p => p.id !== b.dataset.delp); save(); peopleView(); } });
}
function progressView() {
  const k = todayKey(), days = Array.from({ length: 7 }, (_, i) => addDays(k, i - 6));
  const rate = days.map(d => { const p = buildDay(d), t = p.blocks.filter(b => !b.fixed && !b.free && !b.skipped), dn = D.done[d] || {}; return t.length ? t.filter(b => dn[b.key]).length / t.length : 0; });
  const medMin = days.map(d => D.med.filter(m => m.date === d).reduce((a, m) => a + m.mins, 0)), mx = Math.max(10, ...medMin);
  const catStreak = c => streak(d => Object.keys(D.done[d] || {}).some(x => x === c.id || x.startsWith(c.id + '#')));
  $('#ybody').innerHTML = `
    <div class="card stack"><h3>Plan completed, last 7 days</h3><div class="bars">${rate.map((r, i) => `<div><i style="height:${Math.max(3, r * 100)}%"></i>${DOW[fromKey(days[i]).getDay()][0]}</div>`).join('')}</div></div>
    <div class="card stack"><h3>Meditation minutes</h3><div class="bars">${medMin.map((m, i) => `<div><span>${m || ''}</span><i style="height:${m / mx * 100}%;background:#7C6BD6"></i>${DOW[fromKey(days[i]).getDay()][0]}</div>`).join('')}</div>
      <div class="journey">${journeyRing(habitDays('meditation'))}<div><b>${habitDays('meditation')} of 66 days</b><div class="small muted">Days with at least one meditation session.</div></div></div></div>
    <div class="card stack"><h3>Streaks</h3><p class="small muted">A streak continues if you miss a single day.</p>${D.cats.filter(c => c.on).map(c => `<div class="list-row"><span style="font-size:1.3rem">${c.icon}</span><span style="flex:1">${esc(c.name)}</span><b>${catStreak(c)} days</b></div>`).join('')}</div>`;
}
function routineView() {
  const s = D.settings;
  $('#ybody').innerHTML = `
    <div class="card stack"><h3>Your routines</h3><p class="muted small">Tap a routine to change its length, time of day, colour, priority and days.</p>
      ${D.cats.map(c => `<button class="list-row" data-cat="${c.id}" style="width:100%;background:none;border-left:0;border-right:0;border-top:0;text-align:left;opacity:${c.on ? 1 : .5}"><span class="dot" style="background:${c.color};width:14px;height:14px"></span><span style="font-size:1.3rem">${c.icon}</span><span style="flex:1"><b>${esc(c.name)}</b><br><span class="small muted">${c.kind === 'diet' ? `${c.mins} min per meal` : dur(c.mins)} · ${c.anchor === 'meal' ? 'Spread through the day' : ANCHORS[c.anchor]}${c.on ? '' : ' · off'}</span></span><span class="muted">›</span></button>`).join('')}
      <button class="btn ghost block" id="addCat">Add a routine</button></div>
    <div class="card stack"><h3>Sleep and work</h3><div class="grid2">
      <label class="field"><span>Sleep hours</span><input type="number" id="sh" min="5" max="10" step="0.5" value="${s.sleepHours}"></label>
      <label class="field"><span>Wake-up on days off</span><input type="time" id="wk" value="${s.wake}"></label>
      <label class="field"><span>Travel to work (min)</span><input type="number" id="cm" min="0" max="120" value="${s.commute}"></label>
      <label class="field"><span>Get ready (min)</span><input type="number" id="rd" min="0" max="90" value="${s.ready}"></label>
      <label class="field"><span>Water goal (glasses)</span><input type="number" id="wg" min="1" max="16" value="${s.waterGoal}"></label></div>
      <div class="row between"><span>Keep food light midnight–6 am</span><label class="toggle"><input type="checkbox" id="an" ${s.avoidNight ? 'checked' : ''}><span></span></label></div></div>
    <div class="card stack"><h3>Look</h3><div class="seg" role="group">${[['auto', 'Follow the sun'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button data-th="${v}" aria-pressed="${s.theme === v}">${l}</button>`).join('')}</div>
      <div class="swatches">${ACCENTS.map(c => `<button style="background:${c}" data-ac="${c}" aria-pressed="${s.accent === c}" aria-label="Accent colour"></button>`).join('')}</div></div>`;
  const num = (id, key, f = Number) => $(id).onchange = () => { s[key] = f($(id).value); save(); toast('Saved'); };
  num('#sh', 'sleepHours', v => Math.min(10, Math.max(5, +v || 7.5))); num('#cm', 'commute'); num('#rd', 'ready'); num('#wg', 'waterGoal', v => Math.min(16, Math.max(1, +v || 8)));
  $('#wk').onchange = () => { s.wake = $('#wk').value; save(); toast('Saved'); };
  $('#an').onchange = () => { s.avoidNight = $('#an').checked; save(); };
  $$('[data-th]').forEach(b => b.onclick = () => { s.theme = b.dataset.th; save(); applyTheme(); routineView(); });
  $$('[data-ac]').forEach(b => b.onclick = () => { s.accent = b.dataset.ac; save(); applyTheme(); routineView(); });
  $$('[data-cat]').forEach(b => b.onclick = () => catSheet(D.cats.find(c => c.id === b.dataset.cat)));
  $('#addCat').onclick = () => catSheet(null);
}
function catSheet(c) {
  const isNew = !c; c = c ? JSON.parse(JSON.stringify(c)) : { id: uid(), name: '', icon: '⭐', color: COLORS[6], mins: 20, anchor: 'any', prio: 2, kind: 'custom', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false };
  sheet(`<div class="stack"><h2>${isNew ? 'New routine' : 'Edit routine'}</h2>
    <div class="row"><label class="field" style="width:80px"><span>Icon</span><input type="text" id="ci" value="${esc(c.icon)}" maxlength="4" style="text-align:center;font-size:1.3rem"></label><label class="field" style="flex:1"><span>Name</span><input type="text" id="cn" value="${esc(c.name)}" maxlength="40" placeholder="e.g. Gym, Prayer, Walk"></label></div>
    <div class="grid2"><label class="field"><span>${c.kind === 'diet' ? 'Minutes per meal' : 'Minutes'}</span><input type="number" id="cmn" min="5" max="480" step="5" value="${c.mins}"></label>
    ${c.kind === 'diet' ? '<span></span>' : `<label class="field"><span>When</span><select id="ca">${Object.entries(ANCHORS).map(([v, l]) => `<option value="${v}" ${c.anchor === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`}</div>
    ${c.kind === 'diet' ? '' : `<label class="field"><span>Type (links the routine to a screen)</span><select id="ck">${Object.entries(KINDS).filter(([v]) => v !== 'diet').map(([v, l]) => `<option value="${v}" ${c.kind === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`}
    <div><span class="small muted">Priority when time is short</span><div class="seg" role="group" style="margin-top:6px">${[[1, 'Low'], [2, 'Medium'], [3, 'High']].map(([v, l]) => `<button data-pr="${v}" aria-pressed="${c.prio === v}">${l}</button>`).join('')}</div></div>
    <div><span class="small muted">Days</span><div class="days7" style="margin-top:6px">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button data-dd="${d}" aria-pressed="${c.days.includes(d)}">${DOW[d].slice(0, 2)}</button>`).join('')}</div></div>
    <div><span class="small muted">Colour</span><div class="swatches" style="margin-top:6px">${COLORS.map(col => `<button style="background:${col}" data-cc="${col}" aria-pressed="${c.color === col}" aria-label="Colour"></button>`).join('')}</div></div>
    ${c.kind === 'diet' ? '' : `<div class="row between"><span>Split long sessions into parts</span><label class="toggle"><input type="checkbox" id="csp" ${c.split ? 'checked' : ''}><span></span></label></div>`}
    <div class="row between"><span>Routine is on</span><label class="toggle"><input type="checkbox" id="con" ${c.on ? 'checked' : ''}><span></span></label></div>
    <button class="btn accent block" id="ok">${isNew ? 'Add routine' : 'Save routine'}</button>
    ${isNew || ['diet'].includes(c.kind) ? '' : '<button class="btn danger block" id="del">Delete routine</button>'}</div>`, el => {
    $$('[data-pr]', el).forEach(b => b.onclick = () => { c.prio = +b.dataset.pr; $$('[data-pr]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    $$('[data-dd]', el).forEach(b => b.onclick = () => { const d = +b.dataset.dd; c.days = c.days.includes(d) ? c.days.filter(x => x !== d) : [...c.days, d]; b.setAttribute('aria-pressed', c.days.includes(d)); });
    $$('[data-cc]', el).forEach(b => b.onclick = () => { c.color = b.dataset.cc; $$('[data-cc]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    $('#ok', el).onclick = () => {
      c.name = $('#cn', el).value.trim() || 'My routine'; c.icon = $('#ci', el).value.trim() || '⭐'; c.mins = Math.max(5, +$('#cmn', el).value || 20);
      if ($('#ca', el)) c.anchor = $('#ca', el).value; if ($('#ck', el)) c.kind = $('#ck', el).value; if ($('#csp', el)) c.split = $('#csp', el).checked; c.on = $('#con', el).checked;
      const i = D.cats.findIndex(x => x.id === c.id); if (i >= 0) D.cats[i] = c; else D.cats.push(c);
      save(); closeSheet(); toast(isNew ? 'Routine added' : 'Routine saved'); render();
    };
    $('#del', el) && ($('#del', el).onclick = () => { if (!confirm(`Delete "${c.name}"?`)) return; D.cats = D.cats.filter(x => x.id !== c.id); save(); closeSheet(); render(); });
  });
}
async function accountView() {
  const rec = users()[U], bio = await bioSupported();
  $('#ybody').innerHTML = `
    <div class="card stack"><div class="row"><span class="avatar" style="background:${avatarColor(U)}">${esc(U[0].toUpperCase())}</span><div><b>${esc(U)}</b><div class="small muted">Profile created ${new Date(rec.created).toLocaleDateString()}</div></div></div>
      <div class="note">Your profile and plans are stored only on this device and browser. Nothing is sent to a server. Use a backup file to move to another device.</div></div>
    <div class="card stack"><h3>Face or fingerprint unlock</h3>
      ${rec.bio ? '<p class="muted small">On for this device.</p><button class="btn ghost block" id="bioOff">Turn off</button>' : bio ? '<button class="face-btn" id="bioOn" style="background:var(--bg);color:var(--text);border-color:var(--hair)">' + ICON.face + '<span><b>Turn on face or fingerprint unlock</b></span></button>' : '<p class="muted small">Not available in this browser. Try it on your phone, or in a browser with Windows Hello or Touch ID.</p>'}</div>
    <div class="card stack"><h3>Auto-lock</h3><select id="lk">${[[0, 'Never'], [2, 'After 2 minutes'], [5, 'After 5 minutes'], [10, 'After 10 minutes'], [30, 'After 30 minutes']].map(([v, l]) => `<option value="${v}" ${D.settings.lockMins === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="card stack"><h3>Change password</h3><input type="password" id="op" placeholder="Current password" autocomplete="current-password"><input type="password" id="np" placeholder="New password (8+ characters)" autocomplete="new-password"><div class="err" id="perr" style="color:var(--rhodo)"></div><button class="btn ghost block" id="chpw">Change password</button></div>
    <div class="card stack"><h3>Backup</h3><div class="grid2"><button class="btn ghost" id="exp">Download backup</button><label class="btn ghost" style="cursor:pointer">Restore backup<input type="file" id="imp" accept="application/json" hidden></label></div></div>
    <div class="grid2"><button class="btn block" id="out">Lock now</button><button class="btn danger block" id="delAcc">Delete profile</button></div>`;
  $('#bioOn') && ($('#bioOn').onclick = async () => { try { const info = await bioRegister(U); const all = users(); all[U].bio = info; saveUsers(all); toast('Unlock is on'); accountView(); } catch (e) { toast('Could not turn on: ' + (e.message || e.name)); } });
  $('#bioOff') && ($('#bioOff').onclick = () => { const all = users(); delete all[U].bio; saveUsers(all); toast('Unlock is off'); accountView(); });
  $('#lk').onchange = () => { D.settings.lockMins = +$('#lk').value; save(); toast('Saved'); };
  $('#chpw').onclick = async () => {
    const all = users(), r = all[U];
    if (!safeEq(await hashPw($('#op').value, r.salt, r.iter), r.hash)) return $('#perr').textContent = 'Current password is wrong.';
    if ($('#np').value.length < 8) return $('#perr').textContent = 'New password needs at least 8 characters.';
    r.salt = b64(rand(16)); r.iter = 210000; r.hash = await hashPw($('#np').value, r.salt, r.iter); saveUsers(all); $('#perr').textContent = ''; $('#op').value = $('#np').value = ''; toast('Password changed');
  };
  $('#exp').onclick = () => { const blob = new Blob([JSON.stringify({ app: 'dincharya', user: U, data: D }, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `dincharya-${U}-${todayKey()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  $('#imp').onchange = async e => { try { const j = JSON.parse(await e.target.files[0].text()); if (j.app !== 'dincharya' || !j.data) throw 0; if (!confirm('Replace this profile\'s plans with the backup?')) return; D = Object.assign(defaults(), j.data); save(); toast('Backup restored'); render(); } catch { toast('That file is not a Dincharya backup'); } };
  $('#out').onclick = lock;
  $('#delAcc').onclick = () => { if (!confirm(`Delete profile "${U}" and all its plans from this device? This cannot be undone.`)) return; const all = users(); delete all[U]; saveUsers(all); LS.del('dc:data:' + U); U = null; D = null; sessionStorage.removeItem('dc:session'); render(); };
}

/* ================= boot ================= */
function boot() {
  const s = JSON.parse(sessionStorage.getItem('dc:session') || 'null');
  if (s && users()[s.u] && Date.now() - s.t < 30 * 60000) { startSession(s.u); }
  render();
  setInterval(() => { if (U && D && D.onboarded && tab === 'today' && !$('.scrim')) { applyTheme(); renderToday(); } }, 60000);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();
