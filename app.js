/* Dincharya v2 — daily planner for shift workers.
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
/* ================= languages ================= */
const LANGS = window.I18N_LANGS || [['en', 'English']];
const LANG = (() => {
  try { const s = localStorage.getItem('dc:lang'); if (s && LANGS.some(l => l[0] === s)) return s; } catch (e) {}
  const n = (navigator.language || 'en').toLowerCase();
  const m = LANGS.find(([c]) => n === c || n.startsWith(c + '-') || (c === 'fil' && (n.startsWith('tl') || n.startsWith('fil'))));
  return m ? m[0] : 'en';
})();
const LOC = { zh: 'zh-CN', fil: 'fil-PH', pa: 'pa-IN' }[LANG] || LANG;
const TR = (() => {
  if (LANG === 'en' || !window.I18N || !window.I18N[LANG]) return null;
  const [kv, pv] = window.I18N[LANG];
  const map = new Map(window.I18N_K.map((k, i) => [k, kv[i]]));
  const pats = window.I18N_P.map((p, i) => [new RegExp('^' + p.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '(.+?)') + '$', 's'), pv[i], (p.match(/\{\d\}/g) || []).map(x => +x[1])]);
  return { map, pats };
})();
const trCore = (t, depth = 0) => {
  if (TR.map.has(t)) return TR.map.get(t);
  if (depth > 3) return null;
  for (const [re, out, ids] of TR.pats) {
    const m = t.match(re); if (!m) continue;
    const caps = m.slice(1).map(v => [v, trCore(v, depth + 1)]);
    if (caps.some(([v, x]) => x == null && !/\d/.test(v) && v.split(' ').length > 3)) continue; // a whole English sentence is not a name
    return out.replace(/\{(\d)\}/g, (_, n) => { const c = caps[ids.indexOf(+n)] || ['', null]; return c[1] ?? c[0]; });
  }
  const sm = t.match(/^([^\p{L}\p{N}"“(＋+]*[＋+]?\s*)(.*?)([^\p{L}\p{N}"”)]*)$/u);
  if (sm && (sm[1] || sm[3]) && sm[2] && sm[2] !== t) { const inner = trCore(sm[2], depth + 1); if (inner != null) return sm[1] + inner + sm[3]; }
  return null;
};
function trText(s) { // translate one piece of interface text; anything unknown stays as it is
  if (!TR || !s) return s;
  const t = s.replace(/\s+/g, ' ').trim(); if (!t || !/\p{L}/u.test(t)) return s;
  const out = trCore(t); if (out == null) return s;
  const lead = s.match(/^\s*/)[0], tail = s.match(/\s*$/)[0];
  return lead + out + tail;
}
if (TR) {
  const ATTRS = ['placeholder', 'aria-label', 'title'], seen = new WeakMap();
  const skip = el => !el || el.closest('script,style,textarea,[data-notr],.wordmark');
  const doText = n => { const v = n.nodeValue; if (seen.get(n) === v || skip(n.parentElement)) return; const o = trText(v); if (o !== v) n.nodeValue = o; seen.set(n, n.nodeValue); };
  const doAttrs = el => { if (skip(el)) return; for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const o = trText(v); if (o !== v) el.setAttribute(a, o); } } };
  const walk = root => {
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1) return;
    doAttrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (w.nextNode()) { const n = w.currentNode; if (n.nodeType === 3) doText(n); else doAttrs(n); }
  };
  const start = () => {
    walk(document.body);
    new MutationObserver(ms => { for (const m of ms) { if (m.type === 'childList') m.addedNodes.forEach(walk); else if (m.type === 'characterData') doText(m.target); else if (m.type === 'attributes') doAttrs(m.target); } })
      .observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  const _c = window.confirm.bind(window), _a = window.alert.bind(window);
  window.confirm = m => _c(trText(String(m))); window.alert = m => _a(trText(String(m)));
}
document.documentElement.lang = LANG;
document.documentElement.dir = LANG === 'ar' ? 'rtl' : 'ltr';
const INTL = LANG !== 'en' && (() => { try { return Intl.DateTimeFormat.supportedLocalesOf([LOC]).length > 0 && !/Monday|Mon/.test(new Intl.DateTimeFormat(LOC, { weekday: 'long', month: 'short' }).format(new Date(2024, 0, 8))); } catch (e) { return false; } })(); // some browsers lack a language's dates
const NF = new Intl.NumberFormat(INTL ? LOC : 'en'), TF = INTL ? new Intl.DateTimeFormat(LOC, { hour: 'numeric', minute: '2-digit' }) : null;
const langPicker = () => `<label class="lang-pick" data-notr><span aria-hidden="true">🌐</span><select id="langSel" aria-label="Language">${LANGS.map(([c, n]) => `<option value="${c}" ${c === LANG ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`;
document.addEventListener('change', e => { if (e.target && e.target.id === 'langSel') { try { localStorage.setItem('dc:lang', e.target.value); } catch (x) {} location.reload(); } });

const fmt = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; if (TF) return TF.format(new Date(2000, 0, 1, Math.floor(m / 60), m % 60)); let h = Math.floor(m / 60); const ap = h < 12 ? 'am' : 'pm'; h = h % 12 || 12; return h + ':' + pad(m % 60) + ' ' + (TR ? trText(ap) : ap); };
const dur = m => { m = Math.round(m); const h = Math.floor(m / 60), r = m % 60; if (TR) { const H = trText('h'), M = trText('min'); return h ? (r ? `${NF.format(h)} ${H} ${NF.format(r)} ${M}` : `${NF.format(h)} ${H}`) : `${NF.format(r)} ${M}`; } return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`; };
const dkey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return dkey(d); };
const todayKey = () => dkey(new Date());
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOWL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
if (INTL) { const wd = (o) => Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(LOC, { weekday: o }).format(new Date(2024, 0, 7 + i))); DOW.splice(0, 7, ...wd('short')); DOWL.splice(0, 7, ...wd('long')); MON.splice(0, 12, ...Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(LOC, { month: 'short' }).format(new Date(2024, i, 15)))); }
const niceDate = k => { const d = fromKey(k); if (INTL) return new Intl.DateTimeFormat(LOC, { weekday: 'long', day: 'numeric', month: 'short' }).format(d); return `${DOWL[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`; };
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch {} };

const ICON = {
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  week: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  focus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7" opacity=".6"/><circle cx="12" cy="12" r="10.5" opacity=".3"/></svg>',
  day: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.3"/><circle cx="4.5" cy="12" r="1.3"/><circle cx="4.5" cy="18" r="1.3"/></svg>',
  journal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M9 9h6M9 13h4"/></svg>',
  you: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>',
  face: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9.5v1M15 9.5v1M12 9v4h-1M9 15.5c1.8 1.4 4.2 1.4 6 0"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/></svg>',
};
const MOODS = [
  ['Rough', 'M8 16c2-2 6-2 8 0'], ['Low', 'M8.5 15.5c2-1 5-1 7 0'], ['Okay', 'M8.5 15h7'], ['Good', 'M8.5 14.5c2 1 5 1 7 0'], ['Great', 'M8 14c2 2.6 6 2.6 8 0'],
];
const moodSvg = i => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"/><circle cx="9" cy="10" r=".9" fill="currentColor"/><circle cx="15" cy="10" r=".9" fill="currentColor"/><path d="${MOODS[i][1]}"/></svg>`;

const COLORS = ['#7C6BD6', '#3F74B0', '#4E8A62', '#D4699A', '#B98A5A', '#2A9D8F', '#F2A541', '#C8414B', '#E07A3F', '#5B6177'];
const ACCENTS = ['#F2A541', '#7C6BD6', '#2A9D8F', '#D4699A', '#5AA9E6', '#C8414B'];
const ANCHORS = {
  wake: 'Right after waking', preShift: 'Before work', postShift: 'After work', morning: 'Morning', afternoon: 'Afternoon',
  evening: 'Evening', any: 'Any free time', bed: 'Before bed', at: 'At a set time',
};
const KINDS = { meditation: 'Meditation', study: 'Study', diet: 'Meals', journal: 'Journal', reading: 'Reading', comm: 'Calls & messages', gym: 'Gym workout', custom: 'Other' };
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
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('Storage is full or blocked on this browser'); } },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const users = () => LS.get('dc:users', {});
const saveUsers = u => LS.set('dc:users', u);
let U = null;      // current username
let D = null;      // current user's data
const save = () => { if (U && D) LS.set('dc:data:' + U, D); };
// ask the browser to keep our storage (helps stop iPhone / Chrome clearing it)
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch {}

function defaults() {
  return {
    v: 2,
    settings: {
      sleepHours: 7.5, wake: '06:30', commute: 20, ready: 20, theme: 'auto', accent: '#F2A541', lockMins: 0,
      waterGoal: 8, avoidNight: true, faceOnOpen: true, ambient: 'off', ambVol: 0.6, voice: true,
      remindOn: true, remindSound: 'bell', remindLead: 0, remindShift: true,
      jobs: [{ id: 'work', name: 'Work', color: '#C8414B' }],
      presets: [
        { id: 'early', name: 'Early', job: 'work', start: '06:00', end: '14:30' },
        { id: 'day', name: 'Day', job: 'work', start: '09:00', end: '17:30' },
        { id: 'late', name: 'Late', job: 'work', start: '14:00', end: '22:30' },
        { id: 'night', name: 'Night', job: 'work', start: '22:00', end: '06:30' },
      ],
      pattern: { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] },
    },
    cats: [
      { id: 'med-am', name: 'Morning meditation', icon: '🧘', color: '#7C6BD6', mins: 10, anchor: 'wake', prio: 3, kind: 'meditation', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false },
      { id: 'diet', name: 'Meals', icon: '🍲', color: '#4E8A62', mins: 30, anchor: 'meal', prio: 3, kind: 'diet', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false },
      { id: 'study', name: 'Study', icon: '📘', color: '#3F74B0', mins: 90, anchor: 'any', prio: 3, kind: 'study', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: true },
      { id: 'comm', name: 'Calls & messages', icon: '💬', color: '#2A9D8F', mins: 20, anchor: 'postShift', prio: 2, kind: 'comm', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false },
      { id: 'reading', name: 'Reading', icon: '📖', color: '#B98A5A', mins: 20, anchor: 'bed', prio: 2, kind: 'reading', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false },
      { id: 'journal', name: 'Journal', icon: '✍️', color: '#D4699A', mins: 10, anchor: 'bed', prio: 2, kind: 'journal', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false },
      { id: 'med-pm', name: 'Bedtime breathing', icon: '🌙', color: '#7C6BD6', mins: 5, anchor: 'bed', prio: 1, kind: 'meditation', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false },
    ],
    overrides: {}, done: {}, skip: {}, moves: {}, extras: {},
    med: [], study: { subjects: [{ id: 's1', name: 'My unit', color: '#3F74B0' }], log: [] },
    meals: { plan: {}, water: {}, log: {} }, dayplan: {}, gym: { plan: {}, log: {}, rest: 90 },
    journal: {}, books: [], readLog: [], people: [],
    onboarded: false,
  };
}
const ROUTINE_DESC = {
  'med-am': 'A short sit-down meditation to start the day calm', diet: 'Your meals, timed around your shifts', study: 'Focused study blocks, split into parts',
  comm: 'Call or message family and friends', reading: 'Read a few pages of your book', journal: 'Write how the day went and three good things',
  'med-pm': 'Slow breathing for 5 minutes to help you fall asleep',
};
const ROUTINE_LIB = [ // name, icon, colour, minutes, when, kind, what it's for, priority (3 must do, 2 should do, 1 nice to do)
  ['Mind', [['Meditation', '🧘', '#7C6BD6', 10, 'wake', 'meditation', 'Sit quietly and follow your breath', 3], ['Prayer or puja', '🙏', '#F2A541', 15, 'wake', 'custom', 'Time for prayer, puja or quiet reflection', 2], ['Gratitude', '💛', '#D4699A', 5, 'bed', 'journal', 'Write three things you are thankful for', 1], ['Breathing break', '🌬️', '#7C6BD6', 5, 'afternoon', 'meditation', 'Five slow minutes to reset in the middle of the day', 1], ['Bedtime breathing', '🌙', '#7C6BD6', 5, 'bed', 'meditation', 'Slow breathing to help you fall asleep', 2], ['Journal', '✍️', '#D4699A', 10, 'bed', 'journal', 'Write how the day went', 2]]],
  ['Body', [['Gym workout', '🏋️', '#C8414B', 60, 'afternoon', 'gym', 'Strength training at the gym', 2], ['Home workout', '💪', '#C8414B', 30, 'morning', 'custom', 'Push-ups, squats and core at home', 2], ['Walk', '🚶', '#4E8A62', 30, 'evening', 'custom', 'A walk outside to move and reset', 2], ['Run', '🏃', '#E07A3F', 30, 'morning', 'custom', 'A run or jog', 1], ['Yoga', '🧎', '#2A9D8F', 20, 'morning', 'custom', 'Gentle stretching and breathing', 1], ['Stretching', '🤸', '#2A9D8F', 10, 'bed', 'custom', 'Loosen up after work', 1], ['Sport or football', '⚽', '#4E8A62', 90, 'evening', 'custom', 'Training or a match', 1], ['Swimming', '🏊', '#3F74B0', 45, 'any', 'custom', 'Laps at the pool or beach', 1], ['Cycling', '🚴', '#E07A3F', 45, 'any', 'custom', 'A ride outside or on a bike machine', 1]]],
  ['Learn', [['Study', '📘', '#3F74B0', 90, 'any', 'study', 'Focused study blocks', 3], ['Assignment', '📝', '#3F74B0', 120, 'any', 'study', 'Work on an assignment that is due', 3], ['Revision', '🔁', '#3F74B0', 45, 'any', 'study', 'Go over notes and practise questions', 2], ['Watch a lecture', '🎓', '#3F74B0', 60, 'any', 'study', 'Catch up on a class or recording', 2], ['Reading', '📖', '#B98A5A', 20, 'bed', 'reading', 'Read a few pages of your book', 2], ['Online course', '💻', '#3F74B0', 45, 'any', 'study', 'Work through a course or certificate', 2], ['Language practice', '🗣️', '#3F74B0', 15, 'any', 'study', 'Practise a language, for example on Duolingo', 1], ['Coding practice', '⌨️', '#5B6177', 45, 'any', 'study', 'Build or practise code', 2]]],
  ['Home', [['Cook', '🍳', '#E07A3F', 45, 'evening', 'custom', 'Cook a meal', 2], ['Meal prep', '🥡', '#E07A3F', 60, 'any', 'custom', 'Cook ahead for the next few days', 2], ['Dishes', '🍽️', '#5B6177', 15, 'evening', 'custom', 'Wash up and clear the kitchen', 2], ['Tidy up', '🧹', '#5B6177', 15, 'evening', 'custom', 'A quick clean of your space', 2], ['Laundry', '🧺', '#5B6177', 30, 'any', 'custom', 'Wash, dry and fold', 1], ['Ironing', '👔', '#5B6177', 20, 'any', 'custom', 'Iron clothes for the week', 1], ['Grocery shopping', '🛒', '#4E8A62', 45, 'any', 'custom', 'Shop for the week', 2], ['Gardening', '🌱', '#4E8A62', 30, 'morning', 'custom', 'Water and look after plants', 1]]],
  ['Work and money', [['Job applications', '📨', '#3F74B0', 45, 'any', 'custom', 'Find and apply for jobs', 2], ['Side work', '🧰', '#5B6177', 60, 'any', 'custom', 'Freelance, delivery or a side project', 2], ['Emails and admin', '📧', '#5B6177', 20, 'any', 'custom', 'Reply to emails and sort paperwork', 2], ['Bills and banking', '🧾', '#4E8A62', 15, 'any', 'custom', 'Pay bills and check your accounts', 2], ['Budget check', '💰', '#4E8A62', 10, 'any', 'custom', 'Check spending and plan money', 1], ['Plan tomorrow', '🗒️', '#F2A541', 10, 'bed', 'custom', "Check tomorrow's shifts and plan ahead", 2]]],
  ['People', [['Calls & messages', '💬', '#2A9D8F', 20, 'postShift', 'comm', 'Call or message family and friends', 2], ['Family call', '📞', '#2A9D8F', 30, 'evening', 'comm', 'A longer call with family', 2], ['Partner time', '❤️', '#C8414B', 60, 'evening', 'custom', 'Time together, phones away', 2], ['Friends', '🧑‍🤝‍🧑', '#2A9D8F', 60, 'evening', 'custom', 'Catch up with friends', 1], ["Kids' homework", '🧒', '#F2A541', 30, 'evening', 'custom', 'Help the kids with school work', 2], ['Pet care', '🐾', '#B98A5A', 20, 'morning', 'custom', 'Feed, walk and play with your pet', 2]]],
  ['You', [['Hobby time', '🎨', '#B98A5A', 45, 'any', 'custom', 'Anything you enjoy', 1], ['Music practice', '🎸', '#D4699A', 30, 'any', 'custom', 'Practise an instrument or singing', 1], ['Painting', '🖌️', '#D4699A', 45, 'any', 'custom', 'Paint or draw', 1], ['Skincare', '🧴', '#D4699A', 10, 'bed', 'custom', 'Wash and look after your skin', 1], ['Nap', '😴', '#5B6177', 20, 'afternoon', 'custom', 'A short rest to recharge', 1], ['Screen-free time', '📵', '#5B6177', 30, 'bed', 'custom', 'Phone away before bed', 1], ['Rest', '🛋️', '#5B6177', 30, 'any', 'custom', 'Time to do nothing and recover', 1]]],
];
const LEVEL = { 3: { n: 1, name: 'Must do', color: '#D64545' }, 2: { n: 2, name: 'Should do', color: '#E8A33D' }, 1: { n: 3, name: 'Nice to do', color: '#3F86D6' } }; // stored priority → what people see
const levelOf = p => LEVEL[p] || LEVEL[2];
const TASK_LENS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180];
function migrate(d) { // upgrade data saved by older versions
  const base = defaults();
  d = Object.assign(base, d); d.settings = Object.assign(defaults().settings, d.settings);
  const s = d.settings;
  if (!s.jobs || !s.jobs.length) s.jobs = [{ id: 'work', name: 'Work', color: '#C8414B' }];
  s.presets.forEach(p => { if (!p.job) p.job = s.jobs[0].id; });
  for (let i = 0; i < 7; i++) { const v = s.pattern[i]; s.pattern[i] = Array.isArray(v) ? v : v ? [v] : []; }
  for (const k in d.overrides) { const o = d.overrides[k]; if (o && !o.off && !o.shifts) d.overrides[k] = { shifts: [{ job: s.jobs[0].id, name: o.name || 'Shift', start: o.start, end: o.end }] }; }
  d.cats.forEach(c => { if (c.id === 'med-pm' && c.name === 'Wind-down breathing') c.name = 'Bedtime breathing'; if (c.desc == null && ROUTINE_DESC[c.id]) c.desc = ROUTINE_DESC[c.id]; });
  d.moves = d.moves || {}; d.extras = d.extras || {}; d.meals.log = d.meals.log || {}; d.gym = d.gym || { plan: {}, log: {}, rest: 90 }; d.dayplan = d.dayplan || {};
  d.cats.forEach(c => { if (c.kind === 'custom' && /^gym/i.test(c.name)) c.kind = 'gym'; }); d.v = 3;
  return d;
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

/* ================= session, remember-me & auto-lock ================= */
let lastActive = Date.now();
const REMEMBER_DAYS = 30;
function startSession(name, remember) {
  U = name; D = migrate(LS.get('dc:data:' + name, {}));
  save();
  sessionStorage.setItem('dc:session', JSON.stringify({ u: name, t: Date.now() }));
  if (remember) LS.set('dc:remember', { u: name, until: Date.now() + REMEMBER_DAYS * 864e5 });
  LS.set('dc:last', name);
  lastActive = Date.now(); applyTheme();
}
function lock(signOut) {
  if (signOut) LS.del('dc:remember');
  sessionStorage.removeItem('dc:session'); const n = U; U = null; D = null; stopTimers(); renderAuth(n, { noAuto: true });
}
['pointerdown', 'keydown', 'touchstart'].forEach(e => addEventListener(e, () => { lastActive = Date.now(); if (U) sessionStorage.setItem('dc:session', JSON.stringify({ u: U, t: Date.now() })); }, { passive: true }));
setInterval(() => { if (U && D && D.settings.lockMins > 0 && Date.now() - lastActive > D.settings.lockMins * 60000 && !timer.running) lock(false); }, 15000);

/* ================= theme ================= */
function applyTheme() {
  const s = D ? D.settings : { theme: 'auto', accent: '#F2A541' };
  let t = s.theme; if (t === 'auto') { const h = new Date().getHours(); t = (h >= 19 || h < 6) ? 'dark' : 'light'; }
  document.documentElement.dataset.theme = t;
  document.documentElement.style.setProperty('--accent', s.accent || '#F2A541');
  $('meta[name=theme-color]').content = t === 'dark' ? '#1B1E3A' : '#E9ECF5';
}

/* ================= sound ================= */
let audioCtx;
const ac = () => (audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)());
let noiseBuf;
function tick() { // soft, short click like an iPhone picker (filtered noise, no harsh square wave)
  try {
    const c = ac(); if (c.state === 'suspended') c.resume();
    if (!noiseBuf) { const n = Math.floor(c.sampleRate * 0.014); noiseBuf = c.createBuffer(1, n, c.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 5); }
    const t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 1.1; g.gain.value = 0.5;
    s.connect(f).connect(g).connect(c.destination); s.start(t);
  } catch {}
  buzz(4);
}
addEventListener('pointerdown', () => { try { const c = ac(); if (c.state !== 'running') c.resume(); } catch {} }, { passive: true });
function bell() {
  try { const c = ac(), t = c.currentTime;
    [528, 792].forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; o.type = 'sine'; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25 / (i + 1), t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5); o.connect(g).connect(c.destination); o.start(t); o.stop(t + 3.6); });
  } catch {}
}
function chime() {
  try { const c = ac(), t = c.currentTime;
    [660, 880, 1320].forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(), s = t + i * 0.18; o.frequency.value = f; o.type = 'triangle'; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.2, s + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, s + 1.2); o.connect(g).connect(c.destination); o.start(s); o.stop(s + 1.3); });
  } catch {}
}
function tickTock() { for (let i = 0; i < 8; i++) setTimeout(tick, i * 380); }
const SOUNDS = { bell: ['Bell', bell], chime: ['Chime', chime], tick: ['Ticking clock', tickTock] };
const playSound = name => (SOUNDS[name] || SOUNDS.bell)[1]();

/* ================= time picker: iPhone-style rotating wheels with a click on every step ================= */
let clickBuf;
const hapticTick = (() => { // Android: vibrate. iPhone (iOS 18+): toggling a hidden switch gives the system haptic tap.
  let lbl;
  return () => {
    if (navigator.vibrate) { navigator.vibrate(5); return; }
    try { if (!lbl) { lbl = document.createElement('label'); lbl.setAttribute('aria-hidden', 'true'); lbl.style.cssText = 'position:fixed;left:-200px;top:0;opacity:0;pointer-events:none'; lbl.innerHTML = '<input type="checkbox" switch tabindex="-1">'; lbl.addEventListener('click', e => e.stopPropagation()); document.body.appendChild(lbl); } lbl.click(); } catch {}
  };
})();
function wheelClick() { // a soft, short "tock" — quiet and rounded, never harsh
  const now = performance.now(); if (now - (wheelClick.last || 0) < 45) return; wheelClick.last = now;
  try {
    const c = ac(); if (c.state === 'suspended') c.resume();
    const t = c.currentTime, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(1250, t); o.frequency.exponentialRampToValueAtTime(620, t + .02);
    f.type = 'lowpass'; f.frequency.value = 2200;
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.075, t + .003); g.gain.exponentialRampToValueAtTime(.0001, t + .035);
    o.connect(f).connect(g).connect(c.destination); o.start(t); o.stop(t + .045);
  } catch {}
  hapticTick();
}
function pickTime(hm, title = 'Pick a time') {
  // Flick the hour, minute and am/pm wheels. Each number clicks as it passes the middle.
  return new Promise(resolve => {
    const ROW = 36, STEP = 19, RAD = ROW / (STEP * Math.PI / 180), h0 = Math.floor(toMin(hm) / 60), m0 = toMin(hm) % 60;
    const cols = [
      { key: 'h', label: 'Hour', vals: [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], txt: v => v, rep: 9, start: h0 % 12 },
      { key: 'm', label: 'Minute', vals: Array.from({ length: 60 }, (_, i) => i), txt: v => pad(v), rep: 5, start: m0 },
      { key: 'ap', label: 'am or pm', vals: ['am', 'pm'], txt: v => v, rep: 1, start: h0 >= 12 ? 1 : 0 },
    ];
    const sel = {};
    let done = false, me = null, lastTick = 0;
    const value = () => { const hh = cols[0].vals[sel.h] % 12 + (sel.ap ? 12 : 0); return pad(hh) + ':' + pad(cols[1].vals[sel.m]); };
    const finish = v => { if (done) return; done = true; me && me.isConnected && closeOne(me); resolve(v); };
    const wheels = cols.map(c => `<div class="iw iw-${c.key}" data-w="${c.key}" tabindex="0" role="listbox" aria-label="${c.label}">${Array.from({ length: c.rep }, () => c.vals.map(v => `<div class="iwi">${c.txt(v)}</div>`).join('')).join('')}</div>`).join('');
    me = sheet(`<div class="stack tp"><div class="row between"><h2>${esc(title)}</h2><b class="tp-now" id="tpBig" aria-live="polite"></b></div>
      <div class="iwheels"><div class="iw-band" aria-hidden="true"></div>${wheels}</div>
      <div class="grid2"><button class="btn ghost" id="tpX">Cancel</button><button class="btn accent" id="tpOk">Set time</button></div></div>`, el => {
      const big = el.querySelector('#tpBig'), show = () => { big.textContent = fmt(toMin(value())); };
      cols.forEach(c => {
        const w = el.querySelector(`[data-w="${c.key}"]`), items = w.children, n = c.vals.length, mid = Math.floor(c.rep / 2) * n;
        let cur = mid + c.start, raf = 0, endT = 0;
        sel[c.key] = c.start;
        const paint = () => {
          raf = 0; const pos = w.scrollTop / ROW, from = Math.max(0, Math.floor(pos) - 6), to = Math.min(items.length - 1, Math.ceil(pos) + 6);
          for (let i = from; i <= to; i++) {
            const d = i - pos, a = d * STEP, r = a * Math.PI / 180, it = items[i];
            if (Math.abs(a) >= 90) { it.style.opacity = 0; continue; }
            it.style.transform = `translateY(${(RAD * Math.sin(r) - d * ROW).toFixed(2)}px) perspective(400px) rotateX(${(-a).toFixed(1)}deg)`;
            it.style.opacity = Math.max(.1, Math.pow(Math.cos(r), 1.6)).toFixed(2);
          }
          const idx = Math.round(pos);
          if (idx !== cur && idx >= 0 && idx < items.length) {
            if (items[cur]) items[cur].classList.remove('on'); cur = idx; items[cur].classList.add('on');
            sel[c.key] = idx % n; show();
            const t = performance.now(); if (t - lastTick > 22) { lastTick = t; wheelClick(); }
          }
        };
        w.addEventListener('scroll', () => {
          if (!raf) raf = requestAnimationFrame(paint);
          clearTimeout(endT);
          endT = setTimeout(() => { // keep the looping wheels away from their ends, without a visible jump
            if (c.rep > 1) { const idx = Math.round(w.scrollTop / ROW), copy = Math.floor(idx / n); if (copy < 2 || copy > c.rep - 3) { const ni = mid + idx % n; w.scrollTop = ni * ROW; cur = ni; for (const it of w.querySelectorAll('.on')) it.classList.remove('on'); items[ni].classList.add('on'); paint(); } }
          }, 180);
        }, { passive: true });
        w.addEventListener('click', e => { const it = e.target.closest('.iwi'); if (!it) return; w.scrollTo({ top: [...items].indexOf(it) * ROW, behavior: 'smooth' }); });
        w.addEventListener('keydown', e => { const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!d) return; e.preventDefault(); w.scrollBy({ top: d * ROW, behavior: 'smooth' }); });
        requestAnimationFrame(() => { w.scrollTop = cur * ROW; items[cur].classList.add('on'); paint(); });
      });
      show();
      el.querySelector('#tpX').onclick = () => finish(null);
      el.querySelector('#tpOk').onclick = () => { buzz(15); finish(value()); };
    }, () => finish(null), true);
  });
}
/* ===== phone feel: keyboard-aware sheets, tab bar that hides while you scroll ===== */
(() => {
  const vv = window.visualViewport;
  if (vv) { const f = () => document.documentElement.style.setProperty('--kb', Math.max(0, innerHeight - vv.height - vv.offsetTop) + 'px'); vv.addEventListener('resize', f); vv.addEventListener('scroll', f); }
  addEventListener('focusin', e => { const t = e.target; if (t.matches && t.matches('.sheet input, .sheet textarea, .sheet select')) setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 320); });
  let lastY = scrollY;
  addEventListener('scroll', () => {
    const nav = $('nav.tabs'), y = scrollY; if (!nav) return;
    if (y > lastY + 6 && y > 80) nav.classList.add('hide'); else if (y < lastY - 6 || y < 40) nav.classList.remove('hide');
    lastY = y;
  }, { passive: true });
  addEventListener('click', e => { const nav = $('nav.tabs'); if (nav && nav.classList.contains('hide') && !e.target.closest('button,a,input,select,textarea,label,.wheel')) nav.classList.remove('hide'); });
})();
const timeBtn = (id, hm, attrs = '') => `<button type="button" class="timebtn" id="${id}" data-time="${hm}" ${attrs}>${fmt(toMin(hm))}</button>`;
const timeBtnA = (attrs, hm, label = '') => `<button type="button" class="timebtn" data-time="${hm}" ${attrs}>${fmt(toMin(hm))}</button>`;
function bindTimeBtns(root) {
  $$('.timebtn', root).forEach(b => b.onclick = async () => {
    const v = await pickTime(b.dataset.time, b.getAttribute('aria-label') || 'Pick a time');
    if (v) { b.dataset.time = v; b.textContent = fmt(toMin(v)); b.dispatchEvent(new Event('change', { bubbles: true })); }
  });
}

/* ================= jobs & shifts ================= */
const jobOf = id => D.settings.jobs.find(j => j.id === id) || D.settings.jobs[0] || { id: 'work', name: 'Work', color: '#C8414B' };
function shiftsFor(k) {
  const o = D.overrides[k]; let raw;
  if (o) raw = o.off ? [] : (o.shifts || []);
  else raw = (D.settings.pattern[fromKey(k).getDay()] || []).map(pid => D.settings.presets.find(x => x.id === pid)).filter(Boolean).map(p => ({ job: p.job, name: p.name, start: p.start, end: p.end }));
  const out = raw.map(r => { const j = jobOf(r.job); let s = toMin(r.start), e = toMin(r.end); if (e <= s) e += 1440; return { job: j.id, jobName: j.name, color: j.color, travel: j.travel, name: r.name, start: s, end: e }; });
  return out.sort((a, b) => a.start - b.start);
}

/* ================= scheduler =================
   Builds a day around sleep and the work shifts, then places routines by anchor and priority.
   Times are minutes from midnight of the given date (may go past 1440 into the next day). */
function bedMins(k) { const dow = fromKey(k).getDay(); return D.cats.filter(c => c.on && c.anchor === 'bed' && c.days.includes(dow)).reduce((a, c) => a + c.mins, 0) + 10; }
function baseWindow(k) { // the day on its own, ignoring neighbouring days
  const s = D.settings, sleep = s.sleepHours * 60, awake = 1440 - sleep, commute = +s.commute || 0, ready = +s.ready || 0;
  const shifts = shiftsFor(k); let kind = 'off', W = toMin(s.wake), B;
  const sh = shifts.length ? { start: shifts[0].start, end: Math.max(...shifts.map(x => x.end)) } : null;
  const tvl = x => x && x.travel != null && x.travel !== '' ? +x.travel : commute, go = tvl(shifts[0]), back = tvl([...shifts].sort((a, b) => b.end - a.end)[0]);
  if (sh && sh.end - 1440 > 4 * 60) { kind = 'night'; B = sh.end + back + Math.min(bedMins(k), 40); W = B - awake; return { W, B, sh, shifts, kind }; }
  if (sh) {
    kind = shifts.length > 1 ? 'multi' : sh.start < 9 * 60 ? 'early' : sh.end > 20 * 60 ? 'late' : 'day';
    const leave = sh.start - go - ready - 40;                  // 40 min for morning routine + breakfast
    if (leave < W) W = leave;
    const need = sh.end + back + bedMins(k);                   // room to unwind after a late finish
    if (need > W + awake) W = Math.min(need - awake, sh.start - go - ready - 120); // sleep in a little
  }
  B = Math.max(W + awake, sh ? sh.end + back + 30 : 0);
  return { W, B, sh, shifts, kind };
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
  const o = (D.sleepAt || {})[k] || {};                      // bedtime / wake-up you set by hand for this day
  if (o.wake) w.W = toMin(o.wake);
  if (o.bed) { let b = toMin(o.bed); while (b <= w.W + 120) b += 1440; w.B = b; }
  w.W = Math.round(w.W); w.B = Math.round(w.B);
  return w;
}
const CLOCKWIN = { morning: [300, 720], afternoon: [720, 1020], evening: [1020, 1320] };
const isNightClock = t => { const c = ((t % 1440) + 1440) % 1440; return c < 360; };

function buildDay(k, opts = {}) {
  const s = D.settings, { W, B, sh, shifts, kind } = dayWindow(k), commute = +s.commute || 0, ready = +s.ready || 0;
  const dow = fromKey(k).getDay(), skip = D.skip[k] || {}, moves = D.moves[k] || {};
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

  // work: get ready, travel, each shift, travel between jobs, travel home (each can be moved by hand)
  const tv = x => x.travel != null && x.travel !== '' ? +x.travel : commute; // each job can have its own travel time
  const addW = bl => { const mv = moves[bl.key]; if (mv && !bl.shift) { let st = toMin(mv.start); st = [st, st + 1440, st - 1440].sort((x, y) => Math.abs(x - bl.start) - Math.abs(y - bl.start))[0]; bl = { ...bl, start: st, end: st + (+mv.len || bl.end - bl.start), moved: true }; } if (!bl.shift) bl.skipped = !!skip[bl.key]; add(bl); };
  shifts.forEach((x, i) => {
    const prev = shifts[i - 1], t = tv(x);
    if (i === 0) {
      if (ready) addW({ key: 'ready', name: 'Get ready', icon: '👟', color: '#5B6177', start: x.start - t - ready, end: x.start - t, fixed: true, work: true });
      if (t) addW({ key: 'go0', name: `Travel to ${x.jobName}`, icon: '🚗', color: '#5B6177', start: x.start - t, end: x.start, fixed: true, work: true });
    } else if (t && x.start - prev.end >= tv(prev) + t + 60) { // long gap: go home, then out again
      addW({ key: 'home' + i, name: 'Travel home', icon: '🚗', color: '#5B6177', start: prev.end, end: prev.end + tv(prev), fixed: true, work: true });
      addW({ key: 'go' + i, name: `Travel to ${x.jobName}`, icon: '🚗', color: '#5B6177', start: x.start - t, end: x.start, fixed: true, work: true });
    } else if (t) {
      const st = Math.max(prev.end, x.start - t);
      if (x.start > st) addW({ key: 'go' + i, name: `Travel to ${x.jobName}`, icon: '🚗', color: '#5B6177', start: st, end: x.start, fixed: true, work: true });
    }
    add({ key: 'shift' + i, name: `${x.jobName} · ${x.name}`, icon: '💼', color: x.color, start: x.start, end: x.end, fixed: true, work: true, shift: true });
    if (i === shifts.length - 1 && t) addW({ key: 'back', name: 'Travel home', icon: '🚗', color: '#5B6177', start: x.end, end: x.end + t, fixed: true, work: true });
  });
  // one-off tasks the person added for this day
  for (const x of (D.extras[k] || [])) { const st = toMin(x.start) + (toMin(x.start) < W - 60 ? 1440 : 0); add({ key: 'x:' + x.id, extra: x.id, kind: 'extra', name: x.name, icon: x.icon || '📌', color: x.color || '#E07A3F', start: st, end: st + x.mins }); }

  const cats = D.cats.filter(c => c.on && c.days.includes(dow) && !skip[c.id]); // a task skipped for this day frees its time
  const mk = (c, start, len, i = 0, extra = {}) => ({ key: c.id + (i ? '#' + i : ''), cat: c.id, kind: c.kind, name: c.name, icon: c.icon, color: c.color, start, end: start + len, skipped: !!skip[c.id + (i ? '#' + i : '')], ...extra });
  // blocks the person moved by hand come first
  const pinned = new Set();
  for (const key in moves) {
    const [cid, idx] = key.split('#'), c = cats.find(x => x.id === cid); if (!c) continue;
    const mv = moves[key], st = toMin(mv.start) + (toMin(mv.start) < W - 60 ? 1440 : 0);
    add(mk(c, st, mv.len, idx ? +idx : 0, { moved: true, ...(mv.name ? { name: mv.name } : {}), ...(c.kind === 'diet' ? { meal: +idx } : {}) }));
    pinned.add(key);
  }

  // 0. routines the person set at a fixed time
  for (const c of cats.filter(c => c.anchor === 'at' && c.at)) { if (pinned.has(c.id)) continue; let st = toMin(c.at); if (st < W - 60) st += 1440; add(mk(c, st, c.mins, 0, { moved: true })); }
  // 1. right after waking (in list order)
  let cur = W;
  for (const c of cats.filter(c => c.anchor === 'wake')) { if (pinned.has(c.id)) continue; const p = place(c.mins, cur, W, W + 240); if (p == null) { unplaced.push(c); continue; } add(mk(c, p, c.mins)); cur = p + c.mins; }
  // 2. before bed (list order ends at bedtime)
  let bcur = B;
  for (const c of cats.filter(c => c.anchor === 'bed').reverse()) { if (pinned.has(c.id)) continue; const p = place(c.mins, bcur - c.mins, B - 300, B); if (p == null) { unplaced.push(c); continue; } add(mk(c, p, c.mins)); bcur = p; }
  // 3. meals
  const diet = cats.find(c => c.kind === 'diet');
  if (diet) {
    const len = diet.mins, awakeLen = B - W;
    const targets = [W + 50, Math.round(W + awakeLen * 0.42), B - 180];
    const names = kind === 'night' ? ['First meal', 'Main meal', 'Snack'] : ['Breakfast', 'Lunch', 'Dinner'];
    targets.forEach((t, i) => {
      if (pinned.has('diet#' + (i + 1))) return;
      let name = names[i];
      const inShift = shifts.find(x => t > x.start && t < x.end);
      if (inShift) {                                     // meal falls inside a shift -> eat on break
        const bt = Math.round(Math.min(Math.max(t, inShift.start + Math.min(150, (inShift.end - inShift.start) / 2)), inShift.end - 45));
        const light = s.avoidNight && isNightClock(bt);
        name = (light ? 'Light snack' : name) + ' (on break)';
        blocks.push(mk(diet, bt, light ? 15 : Math.min(len, 30), i + 1, { name, inside: true, meal: i + 1 }));
        if (light) notes.push('Night shift: keep food light between midnight and 6 am, and have your main meal before the shift.');
        return;
      }
      let p = place(len, t, t - 120, t + 120);
      if (p == null) p = place(len, t);
      if (i === 0 && sh && kind !== 'night' && t < sh.start && (p == null || p >= sh.start)) {
        const q = place(15, t, W, sh.start);
        if (q != null) { add(mk(diet, q, 15, 1, { name: 'Quick breakfast', meal: 1 })); return; }
        blocks.push(mk(diet, sh.start + 90, 15, 1, { name: 'Breakfast (on break)', inside: true, meal: 1 })); return;
      }
      if (p == null) { unplaced.push({ ...diet, name }); return; }
      const light = s.avoidNight && isNightClock(p);
      if (light) name = 'Light ' + name.toLowerCase();
      add(mk(diet, p, light ? Math.min(15, len) : len, i + 1, { name, meal: i + 1 }));
    });
  }
  // 4. around work
  for (const c of cats.filter(c => c.anchor === 'preShift' || c.anchor === 'postShift')) {
    if (pinned.has(c.id)) continue;
    if (!sh) { const p = place(c.mins, W + (B - W) / 2); if (p == null) unplaced.push(c); else add(mk(c, p, c.mins)); continue; }
    const p = c.anchor === 'preShift' ? place(c.mins, sh.start - commute - ready - c.mins, sh.start - 300, sh.start) : place(c.mins, sh.end + commute + 30, sh.end, sh.end + 360);
    const q = p ?? place(c.mins, W + (B - W) / 2);
    if (q == null) unplaced.push(c); else add(mk(c, q, c.mins));
  }
  // 5. flexible routines by priority
  const flex = cats.filter(c => ['morning', 'afternoon', 'evening', 'any'].includes(c.anchor)).sort((a, b) => b.prio - a.prio);
  const placeCat = c => {
    const parts = (c.split && c.mins > 60) ? (() => { const n = Math.ceil(c.mins / 50); const base = Math.round(c.mins / n); return Array.from({ length: n }, (_, i) => i === n - 1 ? c.mins - base * (n - 1) : base); })() : [c.mins];
    const range = c.anchor === 'any' ? [W, B] : (clockRange(c.anchor) || [W, B]);
    let placedAll = true, lastEnd = range[0];
    parts.forEach((len, i) => {
      const key = parts.length > 1 ? c.id + '#' + (i + 1) : c.id; if (pinned.has(key)) return;
      let p = place(len, i ? lastEnd + 30 : range[0] + (c.anchor === 'any' ? (sh && sh.start - W > 180 ? 30 : (sh ? sh.end + commute + 60 - W : 90)) : 0), range[0], range[1]);
      if (p == null) p = place(len, lastEnd);
      if (p == null) { placedAll = false; return; }
      add(mk(c, p, len, parts.length > 1 ? i + 1 : 0, parts.length > 1 ? { name: `${c.name} · part ${i + 1}` } : {})); lastEnd = p + len;
    });
    if (!placedAll) unplaced.push(c);
    const ps = blocks.filter(b => b.cat === c.id && / · part \d+$/.test(b.name)).sort((a, b) => a.start - b.start);
    ps.forEach((b, i) => { b.name = `${c.name} · part ${i + 1}`; });
  };
  // the person's extra tasks for this day, placed in priority order together with the daily tasks
  const dp = opts.noPlan ? null : D.dayplan[k], unfit = [];
  const placeTask = t => {
    const L = PRIO[t.prio] || PRIO[2], from = Math.max(dp.from != null ? Math.max(W, dp.from) : W, t.after || 0), base = { kind: 'task', ptask: t.id, icon: t.icon || L.icon, color: L.color, prio: t.prio };
    if (t.start) { let st = toMin(t.start); if (st < W - 60) st += 1440; add({ key: 'p:' + t.id, name: t.name, start: st, end: st + t.mins, moved: true, skipped: !!skip['p:' + t.id], ...base }); return; }
    const n = t.mins > 60 ? Math.ceil(t.mins / 50) : 1, part = Math.round(t.mins / n), lens = Array.from({ length: n }, (_, i) => i === n - 1 ? t.mins - part * (n - 1) : part), got = [];
    let last = from;
    for (const len of lens) { const p = place(len, got.length ? last + 10 : from, from, B); if (p == null) break; const b = { key: 'p:' + t.id + (n > 1 ? '#' + (got.length + 1) : ''), name: t.name, start: p, end: p + len, ...base }; b.skipped = !!skip[b.key]; add(b); got.push(b); last = p + len; }
    if (n > 1) got.sort((a, b) => a.start - b.start).forEach((b, i) => { b.name = `${t.name} · part ${i + 1}`; });
    if (got.length < n) unfit.push(t);
  };
  [...flex.map(c => ({ c, lv: 4 - c.prio })), ...(dp ? dp.tasks : []).map(t => ({ t, lv: t.prio }))].sort((a, b) => a.lv - b.lv).forEach(x => x.c ? placeCat(x.c) : placeTask(x.t));
  if (unfit.length) notes.push(`Not enough time for: ${unfit.map(t => t.name).join(', ')}. Use Move to tomorrow in your priorities.`);
  // free time
  for (const [a, b] of free) if (b - a >= 25) blocks.push({ key: 'free' + a, name: 'Free time', icon: '·', color: 'var(--hair)', start: a, end: b, free: true });
  blocks.sort((a, b) => a.start - b.start || (a.inside ? 1 : -1));
  if (kind === 'night') notes.unshift('Night shift day: you sleep after the shift, so your day starts in the afternoon.');
  if (kind === 'multi') notes.unshift(`${shifts.length} jobs today. Travel between them is planned in.`);
  for (let i = 1; i < shifts.length; i++) if (shifts[i].start < shifts[i - 1].end) notes.unshift(`${shifts[i - 1].jobName} and ${shifts[i].jobName} shifts overlap. Check the times with Change.`);
  for (const b of blocks) if ((b.moved || b.extra) && !b.skipped && shifts.some(x => b.start < x.end && b.end > x.start)) notes.push(`${b.name} is set during a shift.`);
  if (unplaced.length) notes.push(`Not enough free time for: ${[...new Set(unplaced.map(u => u.name))].join(', ')}. Shorten them, or move something with Edit plan.`);
  return { W, B, sh, shifts, kind, blocks, notes, unfit, missing: [...new Set(unplaced.filter(u => u.kind !== 'diet' && u.id).map(u => u.id))] };
}

/* ================= reminders ================= */
const fired = new Set();
function reminderCheck() {
  if (!U || !D || !D.settings.remindOn) return;
  const k = todayKey(), n = nowMin(), lead = +D.settings.remindLead || 0;
  if (n >= 480 && !fired.has('bd' + k)) { fired.add('bd' + k); const bd = bdaysSoon(k, 0); if (bd.length && LS.get('dc:bdseen:' + U, '') !== k) { LS.set('dc:bdseen:' + U, k); playSound(D.settings.remindSound); banner(`🎂 ${bd.map(p => p.name).join(', ')}`, 'Birthday today. Call or send a message.'); } }
  planNudge(k, n);
  for (const kk of [addDays(k, -1), k]) {
    const off = kk === k ? 0 : -1440, plan = buildDay(kk);
    for (const b of plan.blocks) {
      if (b.free || b.skipped || b.inside || (b.fixed && !(b.shift || b.key === 'ready') ) || (b.shift && !D.settings.remindShift)) continue;
      const at = b.start + off - lead, id = kk + b.key;
      if (n >= at && n < at + 1.5 && !fired.has(id)) { fired.add(id); notify(b, lead); }
    }
  }
}
async function notify(b, lead) {
  playSound(D.settings.remindSound); buzz([120, 80, 120]);
  const title = `${b.icon} ${b.name}`, body = lead ? `Starts in ${lead} min (${fmt(b.start)})` : `Now · ${dur(b.end - b.start)}`;
  banner(title, body);
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      if (reg && reg.showNotification) reg.showNotification(title, { body, icon: 'icon.svg', tag: b.key, vibrate: [120, 80, 120] });
      else new Notification(title, { body, icon: 'icon.svg', tag: b.key });
    }
  } catch {}
}
function banner(title, body, onTap) {
  $$('.banner').forEach(x => x.remove());
  const el = document.createElement('div'); el.className = 'banner'; el.setAttribute('role', 'alert');
  el.innerHTML = `<span class="bn-ico">${ICON.bell}</span><div><b>${esc(title)}</b><div class="small">${esc(body)}</div></div><button aria-label="Dismiss">✕</button>`;
  el.querySelector('button').onclick = e => { e.stopPropagation(); el.remove(); };
  if (onTap) { el.style.cursor = 'pointer'; el.onclick = () => { el.remove(); onTap(); }; }
  document.body.appendChild(el); setTimeout(() => el.remove(), 15000);
}
setInterval(reminderCheck, 20000);
function icsFor(days) { // calendar file with an alert on each block, so the phone reminds you even when the app is closed
  const lead = +D.settings.remindLead || 0, stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const dt = (k, m) => { const d = fromKey(k); d.setMinutes(Math.round(m)); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`; };
  const escI = t => String(t).replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dincharya//Planner//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Dincharya'];
  for (const k of days) {
    const p = buildDay(k);
    for (const b of p.blocks) {
      if (b.free || b.skipped || (b.fixed && !b.shift)) continue;
      L.push('BEGIN:VEVENT', `UID:${k}-${b.key.replace(/[^\w-]/g, '_')}@dincharya`, `DTSTAMP:${stamp}`, `DTSTART:${dt(k, b.start)}`, `DTEND:${dt(k, b.end)}`, `SUMMARY:${escI(b.name)}`,
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escI(b.name)}`, `TRIGGER:-PT${lead}M`, 'END:VALARM', 'END:VEVENT');
    }
  }
  for (const p of D.people.filter(p => p.bday)) { const d = fromKey(addDays(todayKey(), nextBday(p))), ds = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    L.push('BEGIN:VEVENT', `UID:bday-${p.id}@dincharya`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ds}`, 'RRULE:FREQ=YEARLY', `SUMMARY:${escI('🎂 ' + p.name + "'s birthday")}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escI(p.name + "'s birthday")}`, 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT'); }
  L.push('END:VCALENDAR'); return L.join('\r\n');
}
function downloadIcs() {
  const days = Array.from({ length: 7 }, (_, i) => addDays(todayKey(), i));
  const blob = new Blob([icsFor(days)], { type: 'text/calendar' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `dincharya-${todayKey()}.ics`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Calendar file ready. Open it to add your week with alerts.');
}

/* ================= rendering shell ================= */
let tab = 'today', youTab = 'routine', focusMode = 'meditate', viewDay = null, weekStart = null, jDay = null, editMode = false;
const app = () => $('#app');
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2400); }
function sheet(html, onMount, onClose, stack) {
  if (!stack) closeSheet();
  const s = document.createElement('div'); s.className = 'scrim' + (stack ? ' top' : ''); s.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  s._onClose = onClose;
  s.addEventListener('click', e => { if (e.target === s) closeOne(s); });
  document.body.appendChild(s); onMount && onMount(s.firstElementChild);
  sheetSwipe(s);
  bindTimeBtns(s);
  if (!stack && !s.querySelector('[data-nofocus]')) { const f = s.querySelector('input:not([type=checkbox]):not([type=color]),textarea'); f && f.focus({ preventScroll: true }); }
  return s;
}
function sheetSwipe(s) { // drag a sheet down to close it, like on iPhone (nothing is saved)
  const sh = s.firstElementChild; let y0 = null, dy = 0, t0 = 0, active = false;
  sh.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || e.target.closest('input,textarea,select,.iwheels,[data-nodrag]')) { y0 = null; return; }
    if (sh.scrollTop > 0 && !e.target.closest('.grab')) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0; t0 = Date.now(); active = false;
  }, { passive: true });
  sh.addEventListener('touchmove', e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (!active) { if (dy < 6) { if (dy < -6) y0 = null; return; } if (sh.scrollTop > 0) { y0 = null; return; } active = true; sh.style.transition = 'none'; }
    if (e.cancelable) e.preventDefault();
    const d = Math.max(0, dy);
    sh.style.transform = `translateY(${d}px)`; s.style.backgroundColor = `rgba(15,17,36,${Math.max(.05, .55 - d / 700).toFixed(3)})`;
  }, { passive: false });
  const end = () => {
    if (y0 == null || !active) { y0 = null; return; }
    const v = dy / Math.max(1, Date.now() - t0); y0 = null; active = false;
    if (dy > 120 || (v > .55 && dy > 40)) { sh.style.transition = 'transform .22s cubic-bezier(.4,0,1,1)'; sh.style.transform = 'translateY(110%)'; s.style.transition = 'background-color .22s'; s.style.backgroundColor = 'rgba(15,17,36,0)'; setTimeout(() => s.isConnected && closeOne(s), 210); }
    else { sh.style.transition = 'transform .35s cubic-bezier(.2,.9,.25,1.05)'; sh.style.transform = ''; s.style.backgroundColor = ''; }
  };
  sh.addEventListener('touchend', end); sh.addEventListener('touchcancel', end);
}
const closeOne = s => { const c = s._onClose; s._onClose = null; s.remove(); c && c(); };
const closeSheet = () => $$('.scrim').forEach(closeOne);
addEventListener('keydown', e => { if (e.key === 'Escape') { const all = $$('.scrim'); all.length && closeOne(all[all.length - 1]); } });

function render() {
  if (!U) return renderAuth();
  if (!D.onboarded) return renderOnboarding();
  if (tab !== 'focus' && !timer.running) ambStop();
  applyTheme();
  const tabs = [['today', 'Today'], ['day', 'Day'], ['week', 'Shifts'], ['focus', 'Focus'], ['journal', 'Journal'], ['you', 'You']];
  app().innerHTML = `<main class="shell" id="main"></main>
  <nav class="tabs" aria-label="Main">${tabs.map(([id, l]) => `<button data-tab="${id}" ${tab === id ? 'aria-current="page"' : ''}>${ICON[id]}<span>${l}</span></button>`).join('')}</nav>`;
  $$('nav.tabs button').forEach(b => b.onclick = () => { if (tab !== b.dataset.tab) buzz(8); tab = b.dataset.tab; render(); $('#main').classList.add('enter'); scrollTo(0, 0); });
  ({ today: renderToday, day: renderToday, week: renderWeek, focus: renderFocus, journal: renderJournal, you: renderYou })[tab]();
  bindTimeBtns($('#main'));
}
const avatarColor = n => COLORS[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
function topbar(title, sub, extra = '') {
  return `<header class="topbar"><div style="min-width:0"><div class="date">${esc(sub)}</div><h1>${esc(title)}</h1></div>
  <div class="row" style="flex:none">${extra}<button class="avatar" style="--av:${avatarColor(U)}" data-act="me" aria-label="Your account and settings" title="Your account and settings">${esc(U[0].toUpperCase())}</button></div></header>`;
}
function bindLock(root) { $$('[data-act=me]', root).forEach(b => b.onclick = () => { tab = 'you'; youTab = 'account'; render(); scrollTo(0, 0); }); }

/* ================= AUTH ================= */
function sunriseSvg() {
  return `<svg class="sunrise" viewBox="0 0 400 86" aria-hidden="true">
    <defs><radialGradient id="sun" cx="50%" cy="40%"><stop offset="0" stop-color="#FFD58A"/><stop offset="1" stop-color="#F2A541"/></radialGradient></defs>
    <circle cx="200" cy="62" r="30" fill="url(#sun)"><animate attributeName="cy" from="110" to="62" dur="1.6s" fill="freeze" calcMode="spline" keySplines=".2 .8 .2 1" keyTimes="0;1"/></circle>
    <path d="M0 86 L70 44 L120 62 L165 40 L235 58 L280 36 L340 60 L400 34 L400 86Z" fill="#323766"/>
    <path d="M0 86 L60 64 L130 78 L200 62 L270 76 L330 64 L400 76 L400 86Z" fill="#262A4D"/></svg>`;
}
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
async function restoreFromFile(file, err) {
  try {
    const j = JSON.parse(await file.text()); if (j.app !== 'dincharya' || !j.data || !j.user) throw 0;
    if (!j.account) return err('This backup has no login inside. Make a new backup from version 2 of the app.');
    const all = users(); if (all[j.user] && !confirm(`Replace the profile "${j.user}" on this device with the backup?`)) return;
    const acc = { ...j.account }; delete acc.bio; all[j.user] = acc; saveUsers(all); LS.set('dc:data:' + j.user, j.data);
    toast(`Profile "${j.user}" restored. Sign in with its password.`); renderAuth(j.user, { noAuto: true });
  } catch { err('That file is not a Dincharya backup.'); }
}
function renderAuth(preselect, opt = {}) {
  document.documentElement.dataset.theme = 'dark';
  const all = users(), names = Object.keys(all);
  let mode = names.length ? 'login' : 'signup';
  let sel = preselect && all[preselect] ? preselect : (all[LS.get('dc:last', '')] ? LS.get('dc:last', '') : names[0]);
  const draw = () => {
    const u = all[sel];
    app().innerHTML = `<div class="auth"><div class="panel stack">
      ${langPicker()}
      <h1 class="wordmark">Dincharya<small>दिनचर्या · your day, split around your shifts</small></h1>
      ${sunriseSvg()}
      <div class="card stack">
      ${mode === 'login' ? `
        <h2>Welcome back</h2>
        <div class="profiles" role="group" aria-label="Profiles">${names.map(n => `<button class="profile" data-u="${esc(n)}" aria-pressed="${n === sel}"><span class="avatar sm" style="--av:${avatarColor(n)}">${esc(n[0].toUpperCase())}</span>${esc(n)}</button>`).join('')}</div>
        ${u && u.bio ? `<button class="face-btn" id="bioBtn">${ICON.face}<span><b>Unlock with face or fingerprint</b><br><span class="muted small">Uses your device's own lock</span></span></button><p class="muted small" style="text-align:center;margin:0">or use your password</p>` : ''}
        <form id="loginForm" class="stack" autocomplete="on">
          <input type="text" name="username" value="${esc(sel || '')}" autocomplete="username" hidden>
          <label class="field"><span>Password</span><div class="pw-wrap"><input type="password" id="pw" autocomplete="current-password" required><button type="button" data-show>Show</button></div></label>
          <label class="check-row"><input type="checkbox" id="rem" checked> Keep me signed in on this device</label>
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
        <label class="link-btn">Restore a profile from a backup file<input type="file" id="restore" accept="application/json,.json" hidden></label>
      </div>
      ${standalone() && !names.length ? '<p class="small muted hint">Made a profile in Safari or Chrome before installing? The installed app keeps its own storage. Create your profile here, or restore a backup.</p>' : ''}
      </div></div>`;
    $$('[data-show]').forEach(b => b.onclick = () => { const i = b.previousElementSibling; i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? 'Show' : 'Hide'; });
    $$('.profile').forEach(b => b.onclick = () => { sel = b.dataset.u; draw(); });
    $('#toSignup') && ($('#toSignup').onclick = () => { mode = 'signup'; draw(); });
    $('#toLogin') && ($('#toLogin').onclick = () => { mode = 'login'; draw(); });
    const err = m => { $('#err').textContent = m; };
    $('#restore').onchange = e => e.target.files[0] && restoreFromFile(e.target.files[0], err);
    if (mode === 'login') {
      $('#loginForm').onsubmit = async e => {
        e.preventDefault(); const rec = users()[sel]; if (!rec) return err('Pick a profile first.');
        const wait = (rec.lockUntil || 0) - Date.now(); if (wait > 0) return err(`Too many tries. Wait ${Math.ceil(wait / 1000)} seconds.`);
        const h = await hashPw($('#pw').value, rec.salt, rec.iter);
        const all2 = users();
        if (safeEq(h, rec.hash)) { all2[sel].fails = 0; all2[sel].lockUntil = 0; saveUsers(all2); startSession(sel, $('#rem').checked); render(); }
        else { const f = (all2[sel].fails || 0) + 1; all2[sel].fails = f; if (f >= 5) { all2[sel].lockUntil = Date.now() + 30000 * (f - 4); } saveUsers(all2); err(f >= 5 ? `Wrong password. Locked for ${30 * (f - 4)} seconds.` : `Wrong password. ${5 - f} tries left before a short lock.`); $('#pw').select(); }
      };
      const tryBio = async () => {
        try { await bioVerify(users()[sel].bio); startSession(sel, true); render(); }
        catch (e) { err(e.name === 'NotAllowedError' ? 'Face or fingerprint unlock was cancelled. Use your password.' : (e.message || 'Unlock failed. Use your password.')); }
      };
      $('#bioBtn') && ($('#bioBtn').onclick = tryBio);
      if (opt.autoBio && u && u.bio) { opt.autoBio = false; tryBio(); }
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
        LS.set('dc:data:' + name, defaults()); startSession(name, true); render();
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
        <label class="field"><span>Wake-up on days off</span>${timeBtn('wk', s.wake, 'aria-label="Wake-up time"')}</label>
        <label class="field"><span>Travel to work (min)</span><input type="number" id="cm" min="0" max="120" value="${s.commute}"></label>
        <label class="field"><span>Get ready before leaving (min)</span><input type="number" id="rd" min="0" max="90" value="${s.ready}"></label></div>`,
      () => `<h2>Where do you work?</h2><p class="muted">Add each job, for example Coles, Woolworths or Kraft. Each one gets its own colour.</p>
        <div class="stack" id="jobList">${s.jobs.map((j, i) => `<div class="row"><span class="dot lg" style="background:${j.color}"></span><input type="text" data-jn="${j.id}" value="${esc(j.name)}" maxlength="24" aria-label="Job ${i + 1} name">${s.jobs.length > 1 ? `<button class="chip" data-jdel="${j.id}" aria-label="Remove ${esc(j.name)}">✕</button>` : ''}</div>`).join('')}</div>
        <button class="btn ghost block" id="addJob">Add another job</button>`,
      () => `<h2>Your shift types</h2><p class="muted">Set the usual start and finish for each job. You can pick more than one shift on a day.</p>
        ${presetEditor()}`,
      () => `<h2>Your usual week</h2><p class="muted">Tap the shifts you normally work each day. Leave a day empty for a day off.</p>
        ${weekPatternEditor()}`,
      () => `<h2>What matters to you</h2><p class="muted">Turn routines on and set how long each takes. Ten minutes of daily meditation is enough to start.</p>
        <button class="btn ghost block" id="libBtn">Browse more routines</button>
        ${D.cats.map(c => `<div class="list-row"><span class="emo">${c.icon}</span><div style="flex:1"><b>${esc(c.name)}</b><div class="small muted">${ANCHORS[c.anchor] || 'Spread through the day'}</div></div>
        <input type="number" data-mins="${c.id}" value="${c.mins}" min="5" max="240" step="5" style="width:78px" aria-label="${esc(c.name)} minutes"><label class="toggle"><input type="checkbox" data-on="${c.id}" ${c.on ? 'checked' : ''} aria-label="${esc(c.name)} on"><span></span></label></div>`).join('')}`,
      () => `<h2>Faster unlock</h2>${bio ? `<p class="muted">Use Face ID, Windows Hello or your fingerprint to open Dincharya. Your face never leaves your device; the app only gets a yes or no.</p>
        <button class="face-btn" id="enrol">${ICON.face}<span><b>Turn on face or fingerprint unlock</b></span></button><div class="err" id="err"></div>`
        : `<p class="muted">This browser has no face or fingerprint unlock. You can turn it on later from your phone in You → Account.</p>`}`,
    ];
    app().innerHTML = `<main class="shell narrow"><div class="row between" style="margin:8px 0 14px"><h1 style="font-size:1.5rem">Set up your day</h1><span class="muted">${step + 1} of ${steps.length}</span></div>
      <div class="progress-line" style="margin-bottom:14px"><i style="width:${(step + 1) / steps.length * 100}%"></i></div>
      <div class="card stack">${steps[step]()}</div>
      <div class="row between" style="margin-top:14px">${step ? '<button class="btn ghost" id="back">Back</button>' : '<span></span>'}<button class="btn accent" id="next">${step === steps.length - 1 ? 'Start planning' : 'Next'}</button></div></main>`;
    bindTimeBtns(app());
    const collect = () => {
      if (step === 0) { s.sleepHours = Math.min(10, Math.max(5, +$('#sh').value || 7.5)); s.wake = $('#wk').dataset.time || '06:30'; s.commute = +$('#cm').value || 0; s.ready = +$('#rd').value || 0; }
      if (step === 1) $$('[data-jn]').forEach(x => { jobOf(x.dataset.jn).name = x.value.trim() || 'Work'; });
      if (step === 2) collectPresets(app());
      if (step === 3) collectPattern(app());
      if (step === 4) { $$('[data-mins]').forEach(x => { D.cats.find(c => c.id === x.dataset.mins).mins = Math.max(5, +x.value || 10); }); $$('[data-on]').forEach(x => { D.cats.find(c => c.id === x.dataset.on).on = x.checked; }); }
      save();
    };
    if (step === 1) {
      $('#addJob').onclick = () => { collect(); const used = s.jobs.map(j => j.color); s.jobs.push({ id: uid(), name: '', color: COLORS.find(c => !used.includes(c) && c !== '#5B6177') || COLORS[0] }); draw().then(() => { const i = $$('[data-jn]').pop(); i && i.focus(); }); };
      $$('[data-jdel]').forEach(b => b.onclick = () => { collect(); removeJob(b.dataset.jdel); draw(); });
    }
    if (step === 2) bindPresetEditor(app(), () => { collect(); draw(); });
    if (step === 3) bindPatternEditor(app());
    if (step === 4) $('#libBtn').onclick = () => { collect(); libSheet(() => draw()); };
    $('#back') && ($('#back').onclick = () => { collect(); step--; draw(); });
    $('#next').onclick = () => { collect(); if (step < steps.length - 1) { step++; draw(); scrollTo(0, 0); } else { D.onboarded = true; save(); render(); } };
    $('#enrol') && ($('#enrol').onclick = async () => { try { const info = await bioRegister(U); const all = users(); all[U].bio = info; saveUsers(all); toast('Face or fingerprint unlock is on'); $('#enrol').innerHTML = ICON.face + '<span><b>Unlock is on</b></span>'; $('#enrol').disabled = true; } catch (e) { $('#err').textContent = 'Could not turn it on: ' + (e.message || e.name); } });
  };
  return draw();
}
function removeJob(id) {
  const s = D.settings; if (s.jobs.length < 2) return;
  s.jobs = s.jobs.filter(j => j.id !== id);
  const gone = s.presets.filter(p => p.job === id).map(p => p.id);
  s.presets = s.presets.filter(p => p.job !== id);
  for (const d in s.pattern) s.pattern[d] = s.pattern[d].filter(pid => !gone.includes(pid));
}
/* shared editors: shift types and the usual week */
function presetEditor() {
  const s = D.settings;
  return `<div class="stack" id="presetEd">${s.jobs.map(j => `<div class="job-group"><div class="row"><span class="dot" style="background:${j.color}"></span><b>${esc(j.name)}</b></div>
    ${s.presets.filter(p => p.job === j.id).map(p => `<div class="preset-row"><input type="text" data-n="${p.id}" value="${esc(p.name)}" aria-label="Shift name" maxlength="16">
      ${timeBtnA(`data-s="${p.id}" aria-label="${esc(j.name)} ${esc(p.name)} start"`, p.start)}<span class="muted">to</span>${timeBtnA(`data-e="${p.id}" aria-label="${esc(j.name)} ${esc(p.name)} finish"`, p.end)}
      <button class="chip" data-del="${p.id}" aria-label="Delete ${esc(p.name)}">✕</button></div>`).join('') || '<p class="small muted">No shift types yet.</p>'}
    <button class="chip" data-addp="${j.id}">+ ${esc(j.name)} shift</button></div>`).join('')}</div>`;
}
function collectPresets(root) {
  D.settings.presets.forEach(p => { const n = $(`[data-n="${p.id}"]`, root); if (!n) return; p.name = n.value.trim() || 'Shift'; p.start = $(`[data-s="${p.id}"]`, root).dataset.time; p.end = $(`[data-e="${p.id}"]`, root).dataset.time; });
}
function bindPresetEditor(root, redraw) {
  const s = D.settings;
  $$('[data-addp]', root).forEach(b => b.onclick = () => { collectPresets(root); s.presets.push({ id: uid(), name: 'Shift', job: b.dataset.addp, start: '09:00', end: '17:00' }); redraw(); });
  $$('[data-del]', root).forEach(b => b.onclick = () => { collectPresets(root); s.presets = s.presets.filter(p => p.id !== b.dataset.del); for (const d in s.pattern) s.pattern[d] = s.pattern[d].filter(x => x !== b.dataset.del); redraw(); });
}
function weekPatternEditor() {
  const s = D.settings;
  return `<div class="stack">${[1, 2, 3, 4, 5, 6, 0].map(d => `<div class="pat-row"><b>${DOW[d]}</b><div class="row wrap">${s.presets.map(p => { const j = jobOf(p.job); return `<button class="chip shift-chip" style="--jc:${j.color}" data-pd="${d}" data-pp="${p.id}" aria-pressed="${s.pattern[d].includes(p.id)}">${s.jobs.length > 1 ? esc(j.name) + ' ' : ''}${esc(p.name)} <span class="small">${fmt(toMin(p.start))}–${fmt(toMin(p.end))}</span></button>`; }).join('')}</div></div>`).join('')}</div>`;
}
function bindPatternEditor(root) { $$('[data-pp]', root).forEach(b => b.onclick = () => { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); tick(); }); }
function collectPattern(root) { for (let d = 0; d < 7; d++) D.settings.pattern[d] = $$(`[data-pd="${d}"][aria-pressed=true]`, root).map(b => b.dataset.pp); }

/* ================= TODAY ================= */
function arcPath(r, a0, a1) {
  const ang = m => (m / 1440) * 2 * Math.PI - Math.PI / 2;
  const p = m => [Math.cos(ang(m)) * r, Math.sin(ang(m)) * r];
  const [x0, y0] = p(a0), [x1, y1] = p(a1), large = (a1 - a0) > 720 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
function dialSvg(plan, isToday) {
  const R = 118, sw = 24;
  let s = `<svg viewBox="-160 -160 320 320" role="img" aria-label="24 hour plan for the day">
    <defs><radialGradient id="dialFace" cx="50%" cy="32%" r="70%"><stop offset="0" stop-color="var(--face-hi)"/><stop offset="1" stop-color="var(--face-lo)"/></radialGradient>
    <filter id="lift" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2.5" stdDeviation="2" flood-opacity=".35"/></filter></defs>
    <circle r="148" fill="var(--bezel)"/><circle r="140" fill="url(#dialFace)"/>`;
  s += `<circle r="${R}" fill="none" stroke="var(--track)" stroke-width="${sw + 4}"/>`;
  s += `<path d="${arcPath(R, plan.B, plan.W + 1440)}" fill="none" stroke="var(--sleep)" stroke-width="${sw}" opacity=".7"/>`;
  s += '<g filter="url(#lift)">';
  for (const b of plan.blocks) {
    if (b.free) continue;
    const r = b.inside ? R - 24 : R, w = b.inside ? 9 : sw - 2, end = Math.max(b.end, b.start + 4);
    s += `<path class="arc" data-key="${esc(b.key)}" d="${arcPath(r, b.start + 1, end - 1)}" fill="none" stroke="${b.color}" stroke-width="${w}" stroke-linecap="${b.inside ? 'round' : 'butt'}" opacity="${b.skipped ? .3 : 1}"><title>${esc(b.name)} ${fmt(b.start)}–${fmt(b.end)}</title></path>`;
  }
  s += '</g>';
  for (let h = 0; h < 24; h++) {
    const a = h / 24 * 2 * Math.PI - Math.PI / 2, r1 = R + 16, r2 = R + (h % 6 ? 19 : 23);
    s += `<line x1="${(Math.cos(a) * r1).toFixed(1)}" y1="${(Math.sin(a) * r1).toFixed(1)}" x2="${(Math.cos(a) * r2).toFixed(1)}" y2="${(Math.sin(a) * r2).toFixed(1)}" stroke="var(--muted)" stroke-width="${h % 6 ? 1 : 2}" opacity=".7"/>`;
    if (h % 6 === 0) s += `<text x="${(Math.cos(a) * (R + 32)).toFixed(1)}" y="${(Math.sin(a) * (R + 32) + 4).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="var(--muted)" font-family="var(--body)">${['12 am', '6 am', '12 pm', '6 pm'][h / 6]}</text>`;
  }
  s += `<circle r="${R - 40}" fill="var(--hub)" filter="url(#lift)"/>`;
  if (isToday) {
    const n = nowMin(), a = n / 1440 * 2 * Math.PI - Math.PI / 2;
    s += `<line x1="${(Math.cos(a) * (R - 40)).toFixed(1)}" y1="${(Math.sin(a) * (R - 40)).toFixed(1)}" x2="${(Math.cos(a) * (R + 14)).toFixed(1)}" y2="${(Math.sin(a) * (R + 14)).toFixed(1)}" stroke="var(--text)" stroke-width="3" stroke-linecap="round"/>`;
    s += `<circle cx="${(Math.cos(a) * R).toFixed(1)}" cy="${(Math.sin(a) * R).toFixed(1)}" r="7.5" fill="var(--accent)" stroke="var(--bg)" stroke-width="3" filter="url(#lift)"/>`;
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
  const k = (tab === 'day' && viewDay) || todayKey(), isToday = k === todayKey(), plan = buildDay(k), done = D.done[k] || {}, mlog = D.meals.log[k] || {}, gp = (p => p && p.ex.length ? p : null)(D.gym.plan[fromKey(k).getDay()]);
  const tasks = plan.blocks.filter(b => !b.fixed && !b.free && !b.skipped);
  const nd = tasks.filter(b => done[b.key]).length;
  const cur = isToday ? currentBlock(plan) : null;
  const kindLabel = { off: 'Day off', early: 'Early shift', day: 'Day shift', late: 'Late shift', night: 'Night shift', multi: `${plan.shifts.length} jobs` }[plan.kind];
  const hr = new Date().getHours(), greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const pct = tasks.length ? Math.round(nd / tasks.length * 100) : 0;
  const tiles = [['meditate', '🧘', 'Meditate'], ['study', '📘', 'Study'], ['gym', '🏋️', 'Gym'], ['meals', '🍲', 'Meals'], ['journal', '✍️', 'Journal'], ['add', '➕', 'Add task']];
  const wNext = dayWindow(addDays(k, 1)).W + 1440;
  const onDay = tab === 'day', editing = editMode && !onDay, nowP = isToday ? nowInPlan(plan) : -1;
  const upNext = plan.blocks.filter(b => !b.fixed && !b.free && !b.skipped && !done[b.key] && (!isToday || b.end > nowP));
  const nxt = isToday ? plan.blocks.find(b => !b.free && !b.skipped && !b.inside && b.start >= nowP && (!cur || b.key !== cur.b.key)) : null;
  const lrow = (c, title, sub, chk) => `<div class="line-row" style="--c:${c}"><span class="lr-bar"></span><div class="lr-txt"><b>${title}</b><span class="small muted">${sub}</span></div>${chk || ''}</div>`;
  const t0 = plan.W, wakeN = dayWindow(addDays(k, 1)).W + 1440, span = Math.max(60, wakeN - t0);
  const segs = plan.blocks.filter(b => !b.inside && b.end > b.start).map(b => ({ s: b.start, e: b.end, c: b.free ? 'transparent' : b.color, n: b.free ? 'Free time' : b.name })).concat([{ s: plan.B, e: wakeN, c: 'var(--sleep)', n: 'Sleep' }]);
  const sumBy = f => plan.blocks.filter(b => !b.inside && f(b)).reduce((a, b) => a + b.end - b.start, 0);
  const totals = [['😴', 'Sleep', wakeN - plan.B, 'var(--sleep)'], ['💼', 'Work', sumBy(b => b.work), plan.shifts[0] ? plan.shifts[0].color : '#5B6177'], ['✅', 'Tasks', sumBy(b => !b.fixed && !b.free && !b.skipped), 'var(--accent)'], ['🕊️', 'Free', sumBy(b => b.free), 'var(--hair)']].filter(x => x[2] > 0);
  const groups = (() => { const m = new Map(); for (const b of plan.blocks) { if (b.fixed || b.free || b.skipped || b.inside) continue; const id = b.kind === 'diet' ? 'meals' : b.cat || (b.ptask ? 'p' + b.ptask : b.extra ? 'x' + b.extra : b.key); const g = m.get(id) || { name: b.kind === 'diet' ? 'Meals' : b.name.replace(/ · part \d+$/, ''), icon: b.icon, color: b.color, total: 0, done: 0, first: b.start, key: b.key, next: null }; g.total += b.end - b.start; if (done[b.key]) g.done += b.end - b.start; else if (!g.next) g.next = b.key; m.set(id, g); } return [...m.values()].sort((a, b) => a.first - b.first); })();
  const tickHrs = [0, 6, 12, 18].map(h => t0 + h * 60).filter(m => m < t0 + span);
  const evening = new Date().getHours() >= 18, tk = addDays(k, 1);
  const dayCard = `<div class="card dayglance"><div class="row between"><h3>Your day</h3>${isToday && evening ? `<button class="btn ${D.dayplan[tk] ? 'ghost' : 'accent'} sm" data-plan="${tk}">🌙 ${D.dayplan[tk] ? 'Tomorrow' : 'Plan tomorrow'}</button>` : `<button class="btn ghost sm" data-plan="${k}">🗒️ ${D.dayplan[k] ? 'Change plan' : 'Plan my day'}</button>`}</div>
      <div class="dg-bar" role="img" aria-label="Your day from ${fmt(t0)} to ${fmt(wakeN)}">${segs.map(x => `<i style="left:${((x.s - t0) / span * 100).toFixed(2)}%;width:${((Math.min(x.e, t0 + span) - x.s) / span * 100).toFixed(2)}%;background:${x.c}" title="${esc(x.n)}"></i>`).join('')}${isToday && nowP >= t0 ? `<b class="dg-now" style="left:${((nowP - t0) / span * 100).toFixed(2)}%"></b>` : ''}</div>
      <div class="dg-ticks">${tickHrs.map(m => `<span style="left:${((m - t0) / span * 100).toFixed(2)}%">${fmt(m).replace(':00', '')}</span>`).join('')}</div>
      <div class="dg-tot">${totals.map(([ic, n, m, c]) => `<span><i style="background:${c}"></i>${ic} ${n} <b>${dur(m)}</b></span>`).join('')}</div>
      <div class="dg-list">${groups.map(g => { const pc = Math.round(g.done / g.total * 100); return `<button class="dg-row" data-goto="${esc(g.next || g.key)}" aria-label="${esc(g.name)}: ${dur(g.done)} of ${dur(g.total)} done"><span class="dg-n">${esc(g.icon || '')} ${esc(g.name)}</span><span class="dg-p"><i style="width:${pc}%;background:${g.color}"></i></span><span class="dg-v ${pc === 100 ? 'ok' : ''}">${pc === 100 ? '✓' : `${g.done ? dur(g.done) : 0} / ${dur(g.total)}`}</span></button>`; }).join('') || '<p class="muted small" style="margin:0">Nothing planned yet. Tap Plan my day.</p>'}</div>
      <button class="btn accent block sm" id="seeDay">See the whole day</button></div>`;
  const wb = plan.blocks.filter(b => b.work).sort((a, b) => a.start - b.start), wEnd = wb.length ? Math.max(...wb.map(b => b.end)) : 0;
  const wstep = b => b.shift ? ['💼', esc(b.name), `${fmt(b.start)} – ${fmt(b.end)}`, true] : b.key === 'ready' ? ['👟', 'Get ready', fmt(b.start)] : /^Travel home/.test(b.name) ? ['🏠', `Home by ${fmt(b.end)}`, `${dur(b.end - b.start)} trip, leave ${fmt(b.start)}`] : ['🚗', esc(b.name.replace('Travel to', 'Leave for')), `${fmt(b.start)} · ${dur(b.end - b.start)} trip`];
  const workCard = !wb.length || (isToday && wEnd <= nowP) ? '' : `<div class="card line-card work-card"><div class="row between"><h3>Work ${isToday ? 'today' : 'this day'}</h3><button class="btn ghost sm" id="editShifts">Change</button></div>
      <ol class="wsteps">${wb.map(b => { const [ic, t, sub, main] = wstep(b), past = isToday && b.end <= nowP; return `<li class="${main ? 'main' : ''} ${past ? 'past' : ''}" style="--c:${b.color}"><span class="ws-ic">${ic}</span><span class="ws-t"><b>${t}</b><span class="small muted">${sub}</span></span></li>`; }).join('')}</ol></div>`;
  const nnBox = (lab, b, sub) => `<div class="nn"><span class="nn-l">${lab}</span><b>${b.free ? '' : esc(b.icon || (b.key === 'sleep' ? '😴' : ''))} ${esc(b.name)}</b><span class="small muted">${sub}</span></div>`;
  const nowCard = isToday && (cur || nxt) ? `<div class="card nownext">${cur ? nnBox('Now', cur.b, `${dur(cur.left)} left`) : ''}${nxt ? nnBox('Next', nxt, `at ${fmt(nxt.start)}`) : ''}</div>` : '';
  const tl = `<ol class="timeline ${editing ? 'editing' : ''} ${showPast || editing ? 'show-past' : ''}">
        ${(() => { if (editing) return ''; const nn = isToday ? nowInPlan(plan) : -1, np = plan.blocks.filter(b => (nn >= 0 && b.end <= nn) || (!b.free && !b.fixed && (done[b.key] || b.skipped))).length; return np ? `<li class="past-toggle"><button id="pastBtn" aria-expanded="${showPast}">${showPast ? 'Hide' : 'Show'} done and earlier · ${np}</button></li>` : ''; })()}
        ${onDay ? `<li class="tblock fixed wake-row" style="--c:var(--sleep)" data-key="wake"><span class="t">${fmt(plan.W)}</span><span class="bar"></span><div class="body"><div class="n">☀️ Wake up</div><div class="m">Tap to change last night's sleep</div></div><span></span></li>` : ''}
        ${plan.blocks.map(b => {
          const isNow = cur && cur.b.key === b.key, d = !!done[b.key], editable = editing && !b.free && !b.shift, past = !editing && ((isToday && b.end <= nowInPlan(plan)) || (!b.free && !b.fixed && (d || b.skipped)));
          return `<li class="tblock ${past ? 'is-past' : ''} ${b.fixed ? 'fixed' : ''} ${b.free ? 'free' : ''} ${isNow ? 'is-now' : ''} ${d ? 'is-done' : ''} ${b.skipped ? 'is-skip' : ''}" style="--c:${b.color}" data-key="${esc(b.key)}">
            ${editable ? `<button class="t t-edit" data-mv="${esc(b.key)}" aria-label="Move ${esc(b.name)}">${fmt(b.start)}</button>` : `<span class="t">${fmt(b.start)}</span>`}<span class="bar"></span>
            <div class="body"><div class="n">${b.free ? '' : esc(b.icon) + ' '}${esc(b.name)}</div><div class="m">${fmt(b.start)} – ${fmt(b.end)} · ${dur(b.end - b.start)}${b.inside ? ' · during your shift' : ''}${b.kind === 'diet' && mlog[b.meal] && mlog[b.meal] !== 'Ate' ? ' · ' + esc(mlog[b.meal]) : ''}${b.kind === 'gym' && gp ? ' · ' + esc(gp.name) : ''}${b.moved ? ' · moved' : ''}${b.skipped ? ' · skipped' : ''}${isNow ? ' · now' : ''}</div>
            ${editable ? `<div class="edit-row"><button class="mini wide" data-mv="${esc(b.key)}" aria-label="Change start of ${esc(b.name)}">Start ${fmt(b.start)}</button><button class="mini wide" data-me="${esc(b.key)}" aria-label="Change end of ${esc(b.name)}">End ${fmt(b.end)}</button><button class="mini" data-len="${esc(b.key)}" data-d="-5" aria-label="Shorter">−</button><button class="mini" data-len="${esc(b.key)}" data-d="5" aria-label="Longer">+</button><button class="mini wide" data-sk="${esc(b.key)}">${b.skipped ? 'Bring back' : 'Skip'}</button>${b.moved || b.extra ? `<button class="mini wide" data-rs="${esc(b.key)}">${b.extra ? 'Delete' : 'Reset'}</button>` : ''}</div>` : ''}${!editing && !b.skipped && !d && ['diet', 'reading', 'gym'].includes(b.kind) ? `<div class="edit-row"><button class="mini wide qlog" data-qlog="${esc(b.key)}">${{ diet: 'Log meal', reading: 'Log pages', gym: 'Start workout' }[b.kind]}</button></div>` : ''}</div>
            ${b.fixed || b.free ? '<span></span>' : `<button class="check" role="checkbox" aria-checked="${d}" aria-label="Mark ${esc(b.name)} done" data-check="${esc(b.key)}">${ICON.check}</button>`}
          </li>`; }).join('')}
        <li class="tblock fixed sleep-row" style="--c:var(--sleep)" data-key="sleep"><span class="t">${fmt(plan.B)}</span><span class="bar"></span><div class="body"><div class="n">😴 Sleep</div><div class="m">${fmt(plan.B)} – ${fmt(wNext)} · ${dur(wNext - plan.B)} · tap to change</div></div><span></span></li>
      </ol>`;
  $('#main').innerHTML = onDay ? topbar(isToday ? 'Your day' : niceDate(k), isToday ? niceDate(k) : (k < todayKey() ? 'Looking back' : 'Planning ahead')) + `
  <div class="dayview stack">
  <div class="daysearch" role="search"><span class="tq-ico" aria-hidden="true">🔍</span><input type="search" id="tq" placeholder="Search a time or task, e.g. 6pm, gym" autocomplete="off" enterkeyhint="search" aria-label="Search your day"><ul class="tq-res" id="tqr" hidden></ul></div>
      <div class="row between daynav"><button class="btn ghost sm" data-day="-1" aria-label="Previous day">‹ Prev</button>${isToday ? '' : '<button class="btn ghost sm" data-day="0">Today</button>'}<button class="btn ghost sm" data-day="1" aria-label="Next day">Next ›</button></div>
      ${planCard(k, plan, isToday)}
      ${plan.notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}
      ${bdaysSoon(k, 1).map(p => { const n = nextBday(p, k); return `<div class="note bday-note"><span>🎂 ${n ? 'Tomorrow is' : 'Today is'} ${esc(p.name)}'s birthday</span>${n ? '' : `<span class="ct-row">${contactBtns(p)}</span>`}</div>`; }).join('')}
      ${tl}
      <button class="btn ghost block" id="addTask2">+ Add a task to this day</button>
  </div>` : topbar(isToday ? greet : niceDate(k), isToday ? `${niceDate(k)} · ${U[0].toUpperCase() + U.slice(1)}` : (k < todayKey() ? 'Looking back' : 'Planning ahead'),
    `<button class="pill-btn" id="helpBtn" aria-label="How the app works">?</button><button class="pill-btn" id="remBtn" aria-label="Alerts and reminders">${ICON.bell}<span>Alerts</span></button>`) + `
  <div class="today">
    <section class="dialcol stack">
      <div class="dialwrap" id="dialwrap"><div class="dial3d">${dialSvg(plan, isToday)}
        <div class="dial-center">${cur ? `<span class="now-label">Now</span><span class="now-name">${esc(cur.b.name)}</span><span class="now-left">${dur(cur.left)} left</span>` : `<span class="now-label">${kindLabel}</span><span class="now-name">${fmt(plan.W)}</span><span class="now-left">wake up</span>`}</div></div>
      </div>
      <div class="daykind"><span class="pill">${kindLabel}</span><span class="pill">Wake ${fmt(plan.W)}</span><span class="pill">Bed ${fmt(plan.B)}</span></div>
      ${LS.get('dc:tip:' + U, 0) < 3 ? '<p class="small muted dial-tip">Drag around the clock to see any time. Press and hold a block to move it.</p>' : ''}
    </section>
    <section class="stack">
      <div class="tiles slim">${tiles.map(([id, ic, l]) => `<button class="tile" data-tile="${id}"><span class="tile-ico">${ic}</span>${l}</button>`).join('')}</div>
      ${nowCard}
      ${dayCard}
      ${workCard}
      <div class="card progress-card"><div class="ring">${progressRing(pct)}</div><div style="flex:1"><h3>${nd} of ${tasks.length} done</h3><div class="small muted">${pct === 100 ? 'Everything done. Nice work.' : 'Tick blocks as you go.'}</div></div>
        <button class="btn ${editing ? 'accent' : 'ghost'} sm" id="editToggle" aria-pressed="${editing}">${editing ? 'Done editing' : 'Edit plan'}</button></div>
      ${editing ? '<div class="note">Edit plan is on. Tap a time to move a block, use − and + to change its length, or skip it for today.</div>' : ''}
      ${plan.notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}
      ${bdaysSoon(k, 1).map(p => { const n = nextBday(p, k); return `<div class="note bday-note"><span>🎂 ${n ? 'Tomorrow is' : 'Today is'} ${esc(p.name)}'s birthday</span>${n ? '' : `<span class="ct-row">${contactBtns(p)}</span>`}</div>`; }).join('')}
      ${editing ? tl + '<button class="btn ghost block" id="addTask2">+ Add a task to this day</button>' : ''}
    </section>
  </div>`;
  bindLock($('#main'));
  tilt($('#dialwrap'));
  $$('[data-day]').forEach(b => b.onclick = () => { const n = +b.dataset.day; viewDay = n === 0 ? null : addDays(k, n); if (viewDay === todayKey()) viewDay = null; renderToday(); });
  $$('[data-check]').forEach(b => b.onclick = e => { e.stopPropagation(); const key = b.dataset.check, bl = plan.blocks.find(x => x.key === key); D.done[k] = D.done[k] || {}; if (D.done[k][key]) { delete D.done[k][key]; save(); return renderToday(); } finishWithCheck(k, plan, [key], bl.name, bl.end, renderToday); });
  const open = key => { if (key === 'sleep') return sleepSheet(k); if (key === 'wake') return sleepSheet(addDays(k, -1)); const b = plan.blocks.find(x => x.key === key); if (b && !b.free) blockSheet(k, b); };
  $$('.tblock[data-key]').forEach(el => el.onclick = e => { if (Date.now() - justDragged < 500 || e.target.closest('.mini,.t-edit,.check')) return; open(el.dataset.key); });
  enableDial(k, plan); enableListDrag(k, plan);
  $('#editToggle') && ($('#editToggle').onclick = () => { editMode = !editMode; buzz(10); renderToday(); });
  $('#editShifts') && ($('#editShifts').onclick = () => daySheet(k, renderToday));
  $('#remBtn') && ($('#remBtn').onclick = remindSheet);
  $('#helpBtn') && ($('#helpBtn').onclick = helpSheet);
  $('#seeDay') && ($('#seeDay').onclick = () => { buzz(8); tab = 'day'; viewDay = null; render(); scrollTo(0, 0); });
  $$('[data-goto]').forEach(b => b.onclick = () => { buzz(8); goToBlock(b.dataset.goto); });
  if (!onDay && $('.dial-tip')) LS.set('dc:tip:' + U, LS.get('dc:tip:' + U, 0) + 1);
  $('#addTask2') && ($('#addTask2').onclick = () => extraSheet(k));
  $$('[data-qlog]').forEach(x => x.onclick = e => { e.stopPropagation(); const bl = plan.blocks.find(y => y.key === x.dataset.qlog); if (bl.kind === 'gym') { tab = 'focus'; focusMode = 'gym'; gymDay = null; render(); scrollTo(0, 0); } else (bl.kind === 'diet' ? mealLogSheet : readLogSheet)(k, bl, renderToday); });
  bindContact($('#main'), renderToday);
  bindPlanCard(k, plan); bindDaySearch(k, plan);
  $('#pastBtn') && ($('#pastBtn').onclick = () => { showPast = !showPast; renderToday(); });
  $$('[data-tile]').forEach(b => b.onclick = () => {
    buzz(8); const t = b.dataset.tile;
    if (t === 'meditate') { tab = 'focus'; focusMode = 'meditate'; } else if (t === 'study') { tab = 'focus'; focusMode = 'study'; } else if (t === 'gym') { tab = 'focus'; focusMode = 'gym'; gymDay = null; }
    else if (t === 'meals') { tab = 'you'; youTab = 'meals'; } else if (t === 'journal') { tab = 'journal'; jDay = isToday ? null : k; } else return extraSheet(k);
    render(); scrollTo(0, 0);
  });
  $$('[data-mv]').forEach(b => b.onclick = async e => { e.stopPropagation(); const bl = plan.blocks.find(x => x.key === b.dataset.mv); const v = await pickTime(toHM(bl.start), `${bl.name} starts`); if (!v) return; const def = toHM(toMin(v) + bl.end - bl.start), en = await pickTime(def, `${bl.name} ends`), len = ((toMin(en || def) - toMin(v)) % 1440 + 1440) % 1440 || 5; moveBlock(k, bl, v, Math.max(5, len)); renderToday(); });
  $$('[data-me]').forEach(b => b.onclick = async e => { e.stopPropagation(); const bl = plan.blocks.find(x => x.key === b.dataset.me); const v = await pickTime(toHM(bl.end), `${bl.name} ends`); if (v) { const len = ((toMin(v) - bl.start) % 1440 + 1440) % 1440 || 5; moveBlock(k, bl, toHM(bl.start), Math.max(5, len)); renderToday(); } });
  $$('[data-len]').forEach(b => b.onclick = e => { e.stopPropagation(); const bl = plan.blocks.find(x => x.key === b.dataset.len); const len = Math.max(5, bl.end - bl.start + +b.dataset.d); moveBlock(k, bl, toHM(bl.start), len); tick(); renderToday(); });
  $$('[data-sk]').forEach(b => b.onclick = e => { e.stopPropagation(); D.skip[k] = D.skip[k] || {}; if (D.skip[k][b.dataset.sk]) delete D.skip[k][b.dataset.sk]; else D.skip[k][b.dataset.sk] = true; save(); renderToday(); });
  $$('[data-rs]').forEach(b => b.onclick = e => { e.stopPropagation(); const key = b.dataset.rs; if (key.startsWith('x:')) D.extras[k] = (D.extras[k] || []).filter(x => 'x:' + x.id !== key); else if (key.startsWith('p:')) { const t = ((D.dayplan[k] || {}).tasks || []).find(t => key.startsWith('p:' + t.id)); if (t) delete t.start; } else if (D.moves[k]) { delete D.moves[k][key]; if (key === 'ready' || key === 'go0') { delete D.moves[k].ready; delete D.moves[k].go0; } } save(); renderToday(); });
}
/* ================= move things by hand: turn the dial, press and hold a block to drag it ================= */
let justDragged = 0;
const ptOf = e => { const t = e.touches ? (e.touches[0] || e.changedTouches[0]) : e; return { x: t.clientX, y: t.clientY }; };
function moveLimits(plan, b, len) { // earliest and latest start a block may be dragged to
  const sh = plan.shifts, key = b.key;
  if (!b.work || b.shift || !sh.length) return [b.start - 720, b.start + 720];
  const go0 = plan.blocks.find(x => x.key === 'go0'), gl = go0 ? go0.end - go0.start : 0;
  if (key === 'ready') return [plan.W - 240, sh[0].start - Math.min(5, gl) - len]; // getting ready ends before you leave (travel can shrink to 5 min)
  if (key === 'go0') return [plan.W - 240, sh[0].start - len];              // arrive by the start of the shift
  if (key === 'back') { const e = Math.max(...sh.map(x => x.end)); return [e, e + 600]; } // leave after the last shift
  const i = +key.replace(/\D/g, ''), prev = sh[i - 1], next = sh[i];
  if (prev && next) return [prev.end, next.start - len];                    // travel between two jobs
  return [b.start - 720, b.start + 720];
}
const clampStart = (plan, b, st, len) => { const [lo, hi] = moveLimits(plan, b, len); return Math.max(lo, Math.min(hi, st)); };
function dragTip(b, st, len) {
  let el = $('.drag-tip'); if (!el) { el = document.createElement('div'); el.className = 'drag-tip'; el.setAttribute('aria-live', 'polite'); document.body.appendChild(el); }
  const d = st - b.start;
  el.innerHTML = `<b>${esc(b.icon || '')} ${esc(b.name)}</b><span class="dt-time">${fmt(st)} – ${fmt(st + len)}</span><span class="dt-delta">${d === 0 ? 'No change' : (d > 0 ? '+' : '−') + dur(Math.abs(d)) + (d > 0 ? ' later' : ' earlier')}${(b.key === 'ready' || b.key === 'go0') && d ? ' · travel moves with it' : ''}</span>`;
}
const hideTip = () => $$('.drag-tip').forEach(x => x.remove());
function enableListDrag(k, plan) { // press and hold a block in the list, then slide up or down: 1 minute per 2 px
  const PX = 2;
  $$('.tblock[data-key]').forEach(li => {
    const b = plan.blocks.find(x => x.key === li.dataset.key); if (!b || b.free || b.shift) return;
    const len = b.end - b.start, tEl = li.querySelector('.t');
    const press = e => {
      if (e.target.closest('.mini,.check,.t-edit') || (e.button != null && e.button !== 0 && !e.touches)) return;
      const p0 = ptOf(e); let timer, moved = false;
      const early = ev => { const p = ptOf(ev); if (Math.hypot(p.x - p0.x, p.y - p0.y) > 8) { moved = true; stop(); } };
      const stop = () => { clearTimeout(timer); removeEventListener('touchmove', early); removeEventListener('mousemove', early); removeEventListener('touchend', stop); removeEventListener('mouseup', stop); };
      addEventListener('touchmove', early, { passive: true }); addEventListener('mousemove', early); addEventListener('touchend', stop); addEventListener('mouseup', stop);
      timer = setTimeout(() => {
        stop(); if (moved) return;
        let y0 = p0.y, st = b.start, last = st;
        li.classList.add('dragging'); buzz(25); wheelClick(); dragTip(b, st, len);
        const mv = ev => {
          if (ev.cancelable) ev.preventDefault();
          const p = ptOf(ev);
          if (p.y < 90) { scrollBy(0, -10); y0 += 10; } else if (p.y > innerHeight - 130) { scrollBy(0, 10); y0 -= 10; } // scroll the page near the edges
          st = clampStart(plan, b, b.start + Math.round((p.y - y0) / PX), len);
          li.style.transform = `translateY(${(st - b.start) * PX}px)`;
          if (tEl) tEl.textContent = fmt(st);
          if (Math.floor(st / 15) !== Math.floor(last / 15)) wheelClick(); last = st;
          dragTip(b, st, len);
        };
        const up = () => {
          removeEventListener('touchmove', mv); removeEventListener('mousemove', mv); removeEventListener('touchend', up); removeEventListener('touchcancel', up); removeEventListener('mouseup', up);
          justDragged = Date.now(); hideTip();
          if (st !== b.start) { moveBlock(k, b, toHM(st), len); buzz(15); toast(`${b.name} now ${fmt(st)}–${fmt(st + len)}`); }
          renderToday();
        };
        addEventListener('touchmove', mv, { passive: false }); addEventListener('mousemove', mv); addEventListener('touchend', up); addEventListener('touchcancel', up); addEventListener('mouseup', up);
      }, 380);
    };
    li.addEventListener('touchstart', press, { passive: true });
    li.addEventListener('mousedown', press);
    li.addEventListener('contextmenu', e => e.preventDefault());
  });
}
function enableDial(k, plan) { // drag around the ring to see any time; press and hold a coloured block to move it
  const wrap = $('#dialwrap'), svg = wrap && wrap.querySelector('svg'), center = wrap && wrap.querySelector('.dial-center'); if (!svg || !center) return;
  const orig = center.innerHTML, NS = 'http://www.w3.org/2000/svg';
  const hand = document.createElementNS(NS, 'g'); hand.setAttribute('class', 'scrub-hand'); hand.style.display = 'none'; hand.style.pointerEvents = 'none';
  hand.innerHTML = '<line x1="0" y1="-78" x2="0" y2="-134" stroke="var(--text)" stroke-width="3" stroke-linecap="round"/><circle cx="0" cy="-118" r="11" fill="var(--accent)" stroke="var(--bg)" stroke-width="3"/>';
  svg.appendChild(hand);
  const minAt = p => {
    const r = svg.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let a = Math.atan2(p.y - cy, p.x - cx) + Math.PI / 2; if (a < 0) a += 2 * Math.PI;
    let m = Math.round(a / (2 * Math.PI) * 1440) % 1440; while (m < plan.W) m += 1440; while (m >= plan.W + 1440) m -= 1440; return m;
  };
  const blockAt = m => plan.blocks.find(b => !b.inside && !b.free && m >= b.start && m < b.end) || plan.blocks.find(b => b.inside && m >= b.start && m < b.end)
    || (m >= plan.B ? { name: 'Sleep', icon: '😴', start: plan.B, end: plan.W + 1440 } : plan.blocks.find(b => b.free && m >= b.start && m < b.end));
  let handA = null, targetA = 0, raf = 0;
  const spin = () => { raf = 0; const d = ((targetA - handA) % 360 + 540) % 360 - 180; handA = Math.abs(d) < .08 ? targetA : handA + d * .32; hand.setAttribute('transform', `rotate(${handA.toFixed(2)})`); if (handA !== targetA) raf = requestAnimationFrame(spin); };
  const showAt = m => {
    hand.style.display = ''; targetA = (m % 1440) / 1440 * 360; if (handA == null) handA = targetA; if (!raf) raf = requestAnimationFrame(spin);
    const b = blockAt(m);
    center.innerHTML = `<span class="now-label">${fmt(m)}</span><span class="now-name">${b ? esc(b.free ? 'Free time' : b.name) : 'Free time'}</span><span class="now-left">${b ? `${fmt(b.start)} – ${fmt(b.end)}` : ''}</span>`;
  };
  const reset = () => { hand.style.display = 'none'; handA = null; center.innerHTML = orig; };
  let resetT = 0, lastM = null;
  svg.style.touchAction = 'none';
  svg.addEventListener('contextmenu', e => e.preventDefault());
  svg.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault(); clearTimeout(resetT); wrap.firstElementChild.style.transform = '';
    const p0 = { x: e.clientX, y: e.clientY }, arc = e.target.closest('.arc'), b = arc && plan.blocks.find(x => x.key === arc.dataset.key);
    const len = b ? b.end - b.start : 0, r = b && b.inside ? 94 : 118, m0 = minAt(p0);
    let mode = null, moved = false, st = b ? b.start : 0, last = st;
    try { svg.setPointerCapture(e.pointerId); } catch {}
    const lp = b && !b.free && !b.shift ? setTimeout(() => { if (!moved) { mode = 'block'; buzz(25); wheelClick(); arc.classList.add('dragging'); center.innerHTML = `<span class="now-label">Moving</span><span class="now-name">${esc(b.name)}</span><span class="now-left">${fmt(st)} – ${fmt(st + len)}</span>`; } }, 380) : 0;
    const mv = ev => {
      const p = { x: ev.clientX, y: ev.clientY };
      if (!moved && Math.hypot(p.x - p0.x, p.y - p0.y) > 6) { moved = true; if (!mode) { mode = 'scrub'; clearTimeout(lp); } }
      if (!mode) return;
      const m = minAt(p);
      if (mode === 'scrub') { if (lastM !== null && Math.floor(m / 15) !== Math.floor(lastM / 15)) wheelClick(); lastM = m; showAt(m); return; }
      let d = m - m0; if (d > 720) d -= 1440; if (d < -720) d += 1440;
      st = clampStart(plan, b, b.start + d, len);
      arc.setAttribute('d', arcPath(r, st + 1, Math.max(st + len, st + 4) - 1));
      if (Math.floor(st / 15) !== Math.floor(last / 15)) wheelClick(); last = st;
      center.innerHTML = `<span class="now-label">Moving</span><span class="now-name">${esc(b.name)}</span><span class="now-left">${fmt(st)} – ${fmt(st + len)}</span>`;
      dragTip(b, st, len);
    };
    const up = () => {
      svg.removeEventListener('pointermove', mv); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', up); clearTimeout(lp);
      if (mode === 'block') { hideTip(); if (st !== b.start) { moveBlock(k, b, toHM(st), len); buzz(15); toast(`${b.name} now ${fmt(st)}–${fmt(st + len)}`); } renderToday(); return; }
      if (mode === 'scrub') { lastM = null; resetT = setTimeout(reset, 5000); return; }
      if (b && !b.free) blockSheet(k, b); else reset(); // a plain tap
    };
    svg.addEventListener('pointermove', mv); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  });
}
function moveBlock(k, b, hm, len) {
  if (b.work && !b.shift) { // travel and getting ready: kept in order around the shifts
    const plan = buildDay(k), sh = plan.shifts; let st = toMin(hm);
    st = [st, st + 1440, st - 1440].sort((x, y) => Math.abs(x - b.start) - Math.abs(y - b.start))[0];
    st = clampStart(plan, b, st, len);
    D.moves[k] = D.moves[k] || {};
    if ((b.key === 'ready' || b.key === 'go0') && sh.length) {
      const r = plan.blocks.find(x => x.key === 'ready'), g = plan.blocks.find(x => x.key === 'go0');
      const rl = b.key === 'ready' ? len : r ? r.end - r.start : 0, gl = b.key === 'go0' ? len : g ? g.end - g.start : 0;
      if (b.key === 'ready') { // later: travel starts when you are ready and still arrives on time; earlier: travel moves earlier too
        const gEnd = g ? g.end : sh[0].start, gs = st + rl;
        D.moves[k].ready = { start: toHM(st), len: rl };
        if (g) D.moves[k].go0 = { start: toHM(gs), len: gs + gl <= gEnd ? gl : Math.max(5, gEnd - gs) };
      } else { // travel: getting ready stays right before it, and you arrive by the shift start
        const gs = Math.min(st, sh[0].start - gl);
        if (r) D.moves[k].ready = { start: toHM(gs - rl), len: rl };
        D.moves[k].go0 = { start: toHM(gs), len: gl };
      }
    } else D.moves[k][b.key] = { start: toHM(st), len };
    save(); return;
  }
  if (b.extra) { const x = (D.extras[k] || []).find(x => x.id === b.extra); if (x) { x.start = hm; x.mins = len; } }
  else if (b.ptask) { const t = ((D.dayplan[k] || {}).tasks || []).find(t => t.id === b.ptask); if (t) { t.start = hm; if (!b.key.includes('#')) t.mins = len; } }
  else { D.moves[k] = D.moves[k] || {}; D.moves[k][b.key] = { start: hm, len, ...(b.kind === 'diet' ? { name: b.name.replace(' (on break)', '') } : {}) }; }
  save();
}
function progressRing(p) {
  const r = 20, c = 2 * Math.PI * r;
  return `<svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="${r}" fill="none" stroke="var(--track)" stroke-width="7"/><circle cx="26" cy="26" r="${r}" fill="none" stroke="var(--accent)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${c * p / 100} ${c}" transform="rotate(-90 26 26)"/><text x="26" y="30.5" text-anchor="middle" font-size="12" font-weight="800" fill="var(--text)" font-family="var(--display)">${p}%</text></svg>`;
}
function tilt(el) { // gentle 3D tilt of the dial that follows your finger or mouse
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const inner = el.firstElementChild;
  el.onpointermove = e => { if (e.pointerType === 'touch' || e.buttons) return; const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5; inner.style.transform = `rotateX(${(-y * 10).toFixed(2)}deg) rotateY(${(x * 10).toFixed(2)}deg)`; };
  el.onpointerleave = () => { inner.style.transform = ''; };
}
/* ---------- adding things quickly: suggestions as you type, icons to tap, colours picked for you ---------- */
const ICONS = ['📌', '🏋️', '💪', '🏃', '🚶', '🧘', '🙏', '📘', '📝', '💻', '📖', '🎓', '🍳', '🍲', '🥗', '☕', '🛒', '🧹', '🧺', '🍽️', '💊', '🩺', '🦷', '💈', '🚗', '🚌', '✈️', '📞', '💬', '❤️', '👨‍👩‍👧', '🧒', '🐾', '🎨', '🎸', '🎮', '📺', '⚽', '🏏', '🏊', '🚴', '🌱', '💰', '🧾', '📨', '🗓️', '🛠️', '🧴', '😴', '🎉', '⭐'];
const HABITS = [ // common everyday tasks for students, workers, parents and everyone else: name, icon, minutes, priority (3 must, 2 should, 1 nice)
  ['Doctor appointment', '🩺', 60, 3], ['Dentist', '🦷', 60, 3], ['Take medicine', '💊', 5, 3], ['Pharmacy', '💊', 20, 2], ['Haircut', '💈', 45, 1], ['Bank visit', '💰', 30, 2], ['Post office', '📨', 20, 2],
  ['School pickup', '🧒', 30, 3], ['School drop-off', '🧒', 30, 3], ["Kids' homework", '🧒', 30, 2], ['Walk the dog', '🐾', 30, 2], ['Feed pets', '🐾', 10, 2],
  ['Class or lecture', '🎓', 90, 3], ['Tutorial', '🎓', 60, 3], ['Lab session', '🔬', 120, 3], ['Group project meeting', '👥', 60, 3], ['Exam preparation', '📝', 120, 3], ['Library', '📖', 90, 2], ['Driving lesson', '🚗', 60, 2], ['Language class', '🗣️', 60, 2],
  ['Team meeting', '🗓️', 60, 3], ['Job interview', '💼', 60, 3], ['Update resume', '📄', 45, 2], ['Update LinkedIn', '💻', 20, 1], ['Delivery shift', '🛵', 180, 2],
  ['Breakfast', '🍳', 20, 2], ['Lunch', '🥗', 30, 2], ['Dinner', '🍲', 30, 2], ['Cook dinner', '🍳', 45, 2], ['Coffee with a friend', '☕', 60, 1], ['Date night', '❤️', 120, 2], ['Visit family', '👨‍👩‍👧', 120, 2], ['Call mum', '📞', 20, 2], ['Call dad', '📞', 20, 2], ['Video call family', '📞', 30, 2], ['Birthday party', '🎉', 180, 2],
  ['Temple or church', '🙏', 60, 2], ['Volunteer', '🤝', 120, 1], ['Shower', '🚿', 15, 2], ['Clean bathroom', '🧽', 30, 2], ['Vacuum', '🧹', 20, 2], ['Change bed sheets', '🛏️', 15, 1], ['Take out the bins', '🗑️', 5, 2], ['Water plants', '🌱', 10, 1],
  ['Car wash', '🚗', 30, 1], ['Car service', '🔧', 120, 2], ['Fill up fuel', '⛽', 15, 2], ['Pay rent', '🏠', 10, 3], ['Clothes shopping', '🛍️', 60, 1], ['Morning walk', '🚶', 30, 2], ['Evening walk', '🚶', 30, 2],
  ['Football training', '⚽', 90, 2], ['Football match', '⚽', 120, 2], ['Cricket', '🏏', 120, 1], ['Basketball', '🏀', 60, 1], ['Badminton', '🏸', 60, 1], ['Yoga class', '🧘', 60, 2], ['Podcast', '🎧', 30, 1], ['Watch a movie', '📺', 120, 1], ['Gaming', '🎮', 60, 1], ['Photography', '📷', 60, 1],
];
function allSuggestions() { // the task library plus everyday habits, no duplicates
  const out = [], seen = new Set();
  for (const [, items] of ROUTINE_LIB) for (const [n, ic, , mins, , , , pr] of items) if (!seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); out.push([n, ic, mins, pr || 2]); }
  for (const h of HABITS) if (!seen.has(h[0].toLowerCase())) { seen.add(h[0].toLowerCase()); out.push(h); }
  return out;
}
function bindSuggest(input, box, onPick) { // type one letter and matching tasks pop up
  const list = allSuggestions();
  const show = () => {
    const q = input.value.trim().toLowerCase(); if (!q) { box.innerHTML = ''; box.hidden = true; return; }
    const hits = list.filter(([n]) => n.toLowerCase().startsWith(q)).concat(list.filter(([n]) => !n.toLowerCase().startsWith(q) && n.toLowerCase().includes(q))).slice(0, 7);
    box.hidden = !hits.length;
    box.innerHTML = hits.map(([n, ic, mins], i) => `<li><button type="button" data-sg="${i}"><span>${ic}</span><b>${esc(n)}</b><small>${dur(mins)}</small></button></li>`).join('');
    $$('[data-sg]', box).forEach(b => b.onpointerdown = e => { e.preventDefault(); const h = hits[+b.dataset.sg]; input.value = h[0]; box.hidden = true; box.innerHTML = ''; tick(); onPick && onPick(h); });
  };
  input.addEventListener('input', show);
  input.addEventListener('blur', () => setTimeout(() => { box.hidden = true; }, 150));
}
const iconStrip = (cur, id) => `<div class="icon-strip" id="${id}" role="radiogroup" aria-label="Icon">${(ICONS.includes(cur) ? ICONS : [cur, ...ICONS]).map(ic => `<button type="button" role="radio" data-icon="${ic}" aria-checked="${ic === cur}">${ic}</button>`).join('')}</div>`;
function bindIcons(root, id, onPick) {
  const strip = $('#' + id, root);
  $$('[data-icon]', strip).forEach(b => b.onclick = () => { $$('[data-icon]', strip).forEach(x => x.setAttribute('aria-checked', x === b)); onPick(b.dataset.icon); tick(); });
  const on = $('[aria-checked=true]', strip); on && on.scrollIntoView({ inline: 'center', block: 'nearest' });
}
function autoColor(skipColor) { // the colour used least so far, so every task looks different
  const used = new Map(COLORS.map(c => [c, 0]));
  for (const c of D.cats) if (used.has(c.color)) used.set(c.color, used.get(c.color) + 1);
  for (const k in D.extras) for (const x of D.extras[k] || []) if (used.has(x.color)) used.set(x.color, used.get(x.color) + 1);
  return [...used].filter(([c]) => c !== skipColor).sort((a, b) => a[1] - b[1])[0][0];
}
function finishWithCheck(k, plan, keys, name, end, after) { // ticking before the time is up asks first
  const doIt = () => { const dn = (D.done[k] = D.done[k] || {}); keys.forEach(x => { dn[x] = true; }); buzz(12); tick(); save(); after(); };
  const left = k === todayKey() ? end - nowInPlan(plan) : 0;
  if (left <= 0) return doIt();
  sheet(`<div class="stack" data-nofocus><h2>${esc(name)}</h2><p style="margin:0">There's still <b>${dur(left)}</b> left for this, until ${fmt(end)}. What would you like to do?</p>
    <button class="btn accent block" id="cdDone">✓ I've done it</button><button class="btn ghost block" id="cdSkip">Skip it for today</button><button class="btn ghost block" id="cdNo">Not yet</button></div>`, el => {
    $('#cdDone', el).onclick = () => { closeSheet(); doIt(); };
    $('#cdSkip', el).onclick = () => { closeSheet(); D.skip[k] = D.skip[k] || {}; keys.forEach(x => { D.skip[k][x] = true; }); save(); toast(`${name} skipped for today`); after(); };
    $('#cdNo', el).onclick = closeSheet;
  });
}
function parseTimeQ(q) { // "6", "6pm", "6:30 am", "18:00" → minutes (both am and pm when unclear)
  const m = q.trim().toLowerCase().replace(/\./g, '').match(/^(\d{1,2})(?::?(\d{2}))?\s*(am|pm|a|p)?$/); if (!m) return null;
  let h = +m[1], mi = +(m[2] || 0); if (h > 23 || mi > 59) return null;
  if (m[3]) { const pm = m[3][0] === 'p'; if (h === 12) h = 0; return [(h + (pm ? 12 : 0)) * 60 + mi]; }
  return h >= 13 || h === 0 ? [h * 60 + mi] : [h * 60 + mi, (h % 12 + 12) * 60 + mi];
}
function goToBlock(key) { // open the Day page and point at one block
  tab = 'day'; viewDay = null; render();
  let li = $(`.tblock[data-key="${CSS.escape(key)}"]`);
  if (li && !li.offsetParent) { showPast = true; renderToday(); li = $(`.tblock[data-key="${CSS.escape(key)}"]`); }
  if (li) setTimeout(() => { li.scrollIntoView({ behavior: 'smooth', block: 'center' }); li.classList.add('flash'); }, 60);
}
function whenSheet(t, after) { // who sets the time: the person, or the app
  sheet(`<div class="stack" data-nofocus><h2>${esc(t.name)}</h2><p class="muted small" style="margin:0">Who sets the time?</p>
    <button class="when-opt" id="wPick" aria-pressed="${!!t.start}"><b>🕒 I'll pick the time</b><span class="small muted">${t.start ? `Now ${fmt(toMin(t.start))} – ${fmt(toMin(t.start) + t.mins)}. Tap to change.` : 'Choose when it starts and ends. It stays there.'}</span></button>
    <button class="when-opt" id="wFit" aria-pressed="${!t.start}"><b>✨ Fit it in for me</b><span class="small muted">The app finds the best free time around your shifts.</span></button></div>`, el => {
    $('#wFit', el).onclick = () => { delete t.start; closeOne(el.parentElement); tick(); after(); };
    $('#wPick', el).onclick = async () => { const s = await pickTime(t.start || toHM(Math.ceil(nowMin() / 15) * 15 + 30), `${t.name} starts`); if (!s) return; const def = toHM(toMin(s) + t.mins), e = await pickTime(def, `${t.name} ends`); t.start = s; t.mins = Math.max(5, ((toMin(e || def) - toMin(s)) % 1440 + 1440) % 1440 || 5); closeOne(el.parentElement); tick(); after(); };
  }, null, true);
}
function bindDaySearch(k, plan) {
  const inp = $('#tq'), box = $('#tqr'); if (!inp) return;
  const inDay = m => { while (m < plan.W) m += 1440; while (m >= plan.W + 1440) m -= 1440; return m; };
  inp.addEventListener('input', () => {
    const q = inp.value.trim(); if (!q) { box.hidden = true; box.innerHTML = ''; return; }
    const times = parseTimeQ(q), ql = q.toLowerCase();
    const all = plan.blocks.concat([{ key: 'sleep', name: 'Sleep', icon: '😴', start: plan.B, end: dayWindow(addDays(k, 1)).W + 1440, alias: 'sleep bed bedtime night wake' }]);
    let hits = all.filter(b => !b.free && (times ? times.some(t => { const m = inDay(t); return m >= b.start && m < b.end; }) : (b.name + ' ' + (b.alias || '')).toLowerCase().includes(ql)));
    if (times && !hits.length) hits = plan.blocks.filter(b => b.free && times.some(t => { const m = inDay(t); return m >= b.start && m < b.end; }));
    box.hidden = false;
    box.innerHTML = hits.slice(0, 8).map(b => `<li><button type="button" data-go="${esc(b.key)}"><span>${b.free ? '🕊️' : esc(b.icon || '')}</span><b>${esc(b.free ? 'Free time' : b.name)}</b><small>${fmt(b.start)} – ${fmt(b.end)}</small></button></li>`).join('') || `<li class="tq-none">Nothing found for "${esc(q)}"</li>`;
    $$('[data-go]', box).forEach(b => b.onclick = () => {
      const key = b.dataset.go; let li = $(`.tblock[data-key="${CSS.escape(key)}"]`);
      if (li && !li.offsetParent) { showPast = true; renderToday(); li = $(`.tblock[data-key="${CSS.escape(key)}"]`); }
      else { inp.value = ''; box.hidden = true; inp.blur(); }
      if (li) { li.scrollIntoView({ behavior: 'smooth', block: 'center' }); li.classList.remove('flash'); void li.offsetWidth; li.classList.add('flash'); }
    });
  });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const f = $('[data-go]', box); f && f.click(); } if (e.key === 'Escape') { inp.value = ''; box.hidden = true; } });
}
function addJobSheet(after) {
  sheet(`<div class="stack"><h2>Add a job</h2><label class="field"><span>Job name</span><input type="text" id="jnN" maxlength="24" placeholder="e.g. Bunnings, Kmart, Uber Eats"></label>
    <label class="field"><span>Travel time each way (minutes, optional)</span><input type="number" id="jnT" min="0" max="180" inputmode="numeric" placeholder="${D.settings.commute}"></label>
    <p class="small muted" style="margin:0">A colour is picked for you. Change shift types later in Jobs & shift types.</p>
    <button class="btn accent block" id="jnOk">Add job</button></div>`, el => {
    $('#jnOk', el).onclick = () => {
      const n = $('#jnN', el).value.trim(); if (!n) return $('#jnN', el).focus();
      const usedC = D.settings.jobs.map(j => j.color), color = COLORS.find(c => !usedC.includes(c)) || COLORS[D.settings.jobs.length % COLORS.length], t = $('#jnT', el).value;
      const j = { id: uid(), name: n, color, travel: t === '' ? null : Math.max(0, +t) }; D.settings.jobs.push(j);
      if (!D.settings.presets.some(p => p.job === j.id)) D.settings.presets.push({ id: uid(), job: j.id, name: 'Shift', start: '09:00', end: '17:00' });
      save(); closeSheet(); toast(`${n} added`); after && after();
    };
  });
}

function extraSheet(k, x) {
  if (x) return extraEdit(k, x);
  const t = { id: uid(), name: '', icon: '📌', mins: 30, prio: 2 }; let mode = 'pick', start = toHM(Math.ceil(nowMin() / 15) * 15 + 15);
  sheet(`<div class="stack" data-nofocus><h2>Add a task</h2><p class="muted small" style="margin:0">For ${niceDate(k)}. Your routines move around it.</p>
    <label class="field sugg-wrap"><span>What</span><input type="text" id="xn" maxlength="40" placeholder="Start typing, e.g. Doctor, Gym, Class" autocomplete="off"><ul class="sugg" id="xsg" hidden></ul></label>
    <div><span class="small muted">Icon</span>${iconStrip(t.icon, 'xic')}</div>
    <div><span class="small muted">How important</span><div class="seg" role="group" style="margin-top:6px">${[1, 2, 3].map(l => `<button data-xp="${l}" aria-pressed="${t.prio === l}" style="--c:${PRIO[l].color}">${l} ${PRIO[l].name}</button>`).join('')}</div></div>
    <div><span class="small muted">Who sets the time?</span><div class="seg when-seg" role="group" style="margin-top:6px"><button data-wm="pick" aria-pressed="true">🕒 I'll pick</button><button data-wm="fit" aria-pressed="false">✨ Fit it in for me</button></div></div>
    <div id="wmPick" class="grid2"><label class="field"><span>Starts</span>${timeBtn('xs', start, 'aria-label="Task starts"')}</label><label class="field"><span>Ends</span>${timeBtn('xe', toHM(toMin(start) + t.mins), 'aria-label="Task ends"')}</label></div>
    <label class="field" id="wmFit" hidden><span>How long it takes</span><select id="xl">${[10, 15, 20, 30, 45, 60, 90, 120, 180, 240].map(m => `<option value="${m}" ${m === 30 ? 'selected' : ''}>${dur(m)}</option>`).join('')}</select></label>
    <div class="small muted" id="xlen"></div>
    <button class="btn accent block" id="ok">Add task</button></div>`, el => {
    const len = () => { const m = ((toMin($('#xe', el).dataset.time) - toMin($('#xs', el).dataset.time)) % 1440 + 1440) % 1440; return m || 1440; };
    const show = () => { $('#xlen', el).textContent = mode === 'pick' ? 'Takes ' + dur(len()) + '. It stays at this time.' : 'The app finds the best free time around your shifts and other tasks.'; };
    const setEnd = mins => { const b = $('#xe', el), v = toHM(toMin($('#xs', el).dataset.time) + mins); b.dataset.time = v; b.textContent = fmt(toMin(v)); show(); };
    $('#xs', el).addEventListener('change', async () => { setEnd(t.mins); const v = await pickTime($('#xe', el).dataset.time, 'Task ends'); if (v) { const b = $('#xe', el); b.dataset.time = v; b.textContent = fmt(toMin(v)); t.mins = len(); show(); } });
    $('#xe', el).addEventListener('change', () => { t.mins = len(); show(); });
    $$('[data-xp]', el).forEach(b => b.onclick = () => { t.prio = +b.dataset.xp; $$('[data-xp]', el).forEach(y => y.setAttribute('aria-pressed', y === b)); tick(); });
    $$('[data-wm]', el).forEach(b => b.onclick = () => { mode = b.dataset.wm; $$('[data-wm]', el).forEach(y => y.setAttribute('aria-pressed', y === b)); $('#wmPick', el).hidden = mode !== 'pick'; $('#wmFit', el).hidden = mode !== 'fit'; tick(); show(); });
    $('#xl', el).onchange = () => { t.mins = +$('#xl', el).value; };
    show();
    bindIcons(el, 'xic', ic => { t.icon = ic; });
    bindSuggest($('#xn', el), $('#xsg', el), ([, ic, mins, pr]) => {
      t.icon = ic; t.mins = mins; t.prio = 4 - (pr || 2); setEnd(mins);
      const sel = $('#xl', el); if (![...sel.options].some(o => +o.value === mins)) sel.insertAdjacentHTML('beforeend', `<option value="${mins}">${dur(mins)}</option>`); sel.value = mins;
      $$('[data-xp]', el).forEach(y => y.setAttribute('aria-pressed', +y.dataset.xp === t.prio));
      const strip = $('#xic', el); if (!$(`[data-icon="${ic}"]`, strip)) { strip.insertAdjacentHTML('afterbegin', `<button type="button" role="radio" data-icon="${ic}">${ic}</button>`); bindIcons(el, 'xic', i => { t.icon = i; }); }
      $$('[data-icon]', strip).forEach(b => b.setAttribute('aria-checked', b.dataset.icon === ic)); $(`[data-icon="${ic}"]`, strip).scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    });
    setTimeout(() => $('#xn', el).focus(), 60);
    $('#ok', el).onclick = () => {
      t.name = $('#xn', el).value.trim(); if (!t.name) { $('#xn', el).focus(); return; }
      if (mode === 'pick') { t.start = $('#xs', el).dataset.time; t.mins = Math.max(5, len()); } else { t.mins = +$('#xl', el).value || t.mins; if (k === todayKey()) t.after = Math.ceil((nowInPlan(buildDay(k)) + 5) / 5) * 5; }
      if (t.icon === '📌') t.icon = '';
      D.dayplan[k] = D.dayplan[k] || { tasks: [], at: Date.now(), from: null }; D.dayplan[k].tasks.push(t); save(); closeSheet();
      const pl = buildDay(k), fit = pl.blocks.find(b => b.ptask === t.id);
      toast(fit ? (mode === 'fit' ? `Added at ${fmt(fit.start)}` : 'Task added') : 'Added, but there is no free time for it');
      tab = k === todayKey() && tab !== 'day' ? 'today' : 'day'; viewDay = k === todayKey() ? null : k; render();
    };
  });
}
function extraEdit(k, x) {
  const isNew = false; x = x ? { ...x } : { id: uid(), name: '', icon: '📌', start: toHM(Math.ceil(nowMin() / 15) * 15 + 15), mins: 30, color: autoColor() };
  sheet(`<div class="stack" data-nofocus><h2>${isNew ? 'Add a task' : 'Edit task'}</h2><p class="muted small" style="margin:0">Just for ${niceDate(k)}. Your routines move around it.</p>
    <label class="field sugg-wrap"><span>What</span><input type="text" id="xn" value="${esc(x.name)}" maxlength="40" placeholder="Start typing, e.g. Doctor, Gym, Class" autocomplete="off"><ul class="sugg" id="xsg" hidden></ul></label>
    <div><span class="small muted">Icon</span>${iconStrip(x.icon, 'xic')}</div>
    <div class="grid2"><label class="field"><span>Starts</span>${timeBtn('xs', x.start, 'aria-label="Task starts"')}</label><label class="field"><span>Ends</span>${timeBtn('xe', toHM(toMin(x.start) + x.mins), 'aria-label="Task ends"')}</label></div>
    <div class="small muted" id="xlen"></div>
    <button class="btn accent block" id="ok">${isNew ? 'Add task' : 'Save task'}</button></div>`, el => {
    const len = () => { const m = ((toMin($('#xe', el).dataset.time) - toMin($('#xs', el).dataset.time)) % 1440 + 1440) % 1440; return m || 1440; };
    const show = () => { $('#xlen', el).textContent = 'Takes ' + dur(len()); };
    const setEnd = mins => { const b = $('#xe', el), v = toHM(toMin($('#xs', el).dataset.time) + mins); b.dataset.time = v; b.textContent = fmt(toMin(v)); show(); };
    $('#xs', el).addEventListener('change', async () => { setEnd(x.mins); const v = await pickTime($('#xe', el).dataset.time, 'Task ends'); if (v) { const b = $('#xe', el); b.dataset.time = v; b.textContent = fmt(toMin(v)); x.mins = len(); show(); } }); // pick the start, then the end wheel opens
    $('#xe', el).addEventListener('change', () => { x.mins = len(); show(); });
    show();
    bindIcons(el, 'xic', ic => { x.icon = ic; });
    bindSuggest($('#xn', el), $('#xsg', el), ([, ic, mins]) => {
      x.icon = ic; x.mins = mins; setEnd(mins);
      const strip = $('#xic', el); if (!$(`[data-icon="${ic}"]`, strip)) { strip.insertAdjacentHTML('afterbegin', `<button type="button" role="radio" data-icon="${ic}">${ic}</button>`); bindIcons(el, 'xic', i => { x.icon = i; }); }
      $$('[data-icon]', strip).forEach(b => b.setAttribute('aria-checked', b.dataset.icon === ic)); $(`[data-icon="${ic}"]`, strip).scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    });
    if (isNew) setTimeout(() => $('#xn', el).focus(), 60);
    $('#ok', el).onclick = () => {
      x.name = $('#xn', el).value.trim(); if (!x.name) { $('#xn', el).focus(); return; }
      x.start = $('#xs', el).dataset.time; x.mins = Math.max(5, len());
      D.extras[k] = (D.extras[k] || []).filter(y => y.id !== x.id); D.extras[k].push(x); save(); closeSheet(); toast(isNew ? 'Task added' : 'Task saved');
      tab = k === todayKey() && tab !== 'day' ? 'today' : 'day'; viewDay = k === todayKey() ? null : k; render();
    };
  });
}
function sleepSheet(k) { // the night that starts on day k: bedtime on k, wake-up on k + 1
  const nk = addDays(k, 1), p = buildDay(k), pn = buildDay(nk), s = D.settings, set = (D.sleepAt || {})[k] || {}, setN = (D.sleepAt || {})[nk] || {};
  const tv = x => x.travel != null && x.travel !== '' ? +x.travel : +s.commute || 0;
  const first = pn.shifts.length ? [...pn.shifts].sort((a, b) => a.start - b.start)[0] : null, leave = first ? first.start - tv(first) - (+s.ready || 0) : null, l0 = leave == null ? 0 : ((leave % 1440) + 1440) % 1440;
  sheet(`<div class="stack" data-nofocus><div class="row"><span class="emo lg">😴</span><div><h2>Sleep</h2><div class="muted">Night of ${niceDate(k)}</div></div></div>
    <div class="grid2"><label class="field"><span>Bedtime</span>${timeBtn('slB', toHM(p.B), 'aria-label="Bedtime"')}</label><label class="field"><span>Wake up</span>${timeBtn('slW', toHM(pn.W), 'aria-label="Wake-up time"')}</label></div>
    <div id="slInfo" class="sl-info"></div>
    <label class="field"><span>Sleep I aim for each night</span><select id="slH">${[6, 6.5, 7, 7.5, 8, 8.5, 9].map(h => `<option value="${h}" ${+s.sleepHours === h ? 'selected' : ''}>${h} hours</option>`).join('')}</select></label>
    <button class="btn accent block" id="slOk">Save for this night</button>
    ${set.bed || setN.wake ? '<button class="btn ghost block" id="slReset">Back to automatic</button>' : ''}
    <p class="small muted" style="margin:0">The app picks bedtime and wake-up around your shifts. A time you set here is just for this night.</p></div>`, el => {
    const bed = () => toMin($('#slB', el).dataset.time), wake = () => toMin($('#slW', el).dataset.time);
    const info = () => {
      const len = ((wake() - bed()) % 1440 + 1440) % 1440, warn = [];
      if (len < 360) warn.push(`Only ${dur(len)} of sleep. Try for at least 6 hours.`);
      if (leave != null && (w => w > l0 && w < l0 + 720)(wake())) warn.push(`You need to leave for ${esc(first.jobName)} at ${fmt(leave)}. Wake up before then.`);
      $('#slInfo', el).innerHTML = `<b>${dur(len)}</b> of sleep` + warn.map(w => `<div class="sl-warn">⚠️ ${w}</div>`).join('');
    };
    info();
    $('#slB', el).addEventListener('change', async () => { info(); const v = await pickTime($('#slW', el).dataset.time, 'Wake up'); if (v) { const b = $('#slW', el); b.dataset.time = v; b.textContent = fmt(toMin(v)); } info(); });
    $('#slW', el).addEventListener('change', info);
    $('#slH', el).onchange = () => { s.sleepHours = +$('#slH', el).value; save(); toast('Sleep goal saved'); };
    $('#slOk', el).onclick = () => {
      D.sleepAt = D.sleepAt || {}; D.sleepAt[k] = { ...set, bed: $('#slB', el).dataset.time }; D.sleepAt[nk] = { ...setN, wake: $('#slW', el).dataset.time };
      save(); closeSheet(); toast('Sleep updated'); render();
    };
    $('#slReset', el) && ($('#slReset', el).onclick = () => { if (D.sleepAt[k]) delete D.sleepAt[k].bed; if (D.sleepAt[nk]) delete D.sleepAt[nk].wake; save(); closeSheet(); toast('Back to automatic'); render(); });
  });
}
function blockSheet(k, b) {
  const d = !!(D.done[k] || {})[b.key];
  const go = { meditation: ['Start meditation', () => { tab = 'focus'; focusMode = 'meditate'; }], study: ['Start a focus session', () => { tab = 'focus'; focusMode = 'study'; }],
    journal: ['Open journal', () => { tab = 'journal'; jDay = k; }], reading: ['Log pages', () => readLogSheet(k, b, renderToday)],
    comm: ['See who to contact', () => { tab = 'you'; youTab = 'people'; }], diet: ['Log what you ate', () => mealLogSheet(k, b, renderToday)], gym: ['Start workout', () => { tab = 'focus'; focusMode = 'gym'; gymDay = null; }] }[b.kind];
  const extra = b.kind === 'comm' ? (() => { const due = peopleDue(), bd = bdaysSoon(k, 0), all = [...new Set([...bd, ...due])]; return bd.map(p => `<div class="note">🎂 ${esc(p.name)}'s birthday today</div>`).join('') + (all.length ? all.map(p => `<div class="person"><b>${esc(p.name)}</b><div class="ct-row">${contactBtns(p)}<button class="mini wide" data-ct="${p.id}">Mark done</button></div></div>`).join('') : '<p class="muted">Nobody is due. Add people in You → People.</p>'); })()
    : b.kind === 'diet' ? (() => { const pl = (D.meals.plan[fromKey(k).getDay()] || {})[b.meal]; const ate = (D.meals.log[k] || {})[b.meal]; return (pl ? `<p><b>Planned:</b> ${esc(pl)}</p>` : '') + (ate && ate !== 'Ate' ? `<p><b>You ate:</b> ${esc(ate)}</p>` : ''); })()
    : b.kind === 'gym' ? (() => { const g = D.gym.plan[fromKey(k).getDay()]; return g && g.ex.length ? `<p><b>${esc(g.name)}:</b> ${g.ex.map(e => esc(e.name)).join(', ')}</p>` : '<p class="muted">No workout planned for this day yet. Set up your gym week in Focus → Gym.</p>'; })() : '';
  sheet(`<div class="stack"><div class="row"><span class="emo lg">${esc(b.icon)}</span><div><h2>${esc(b.name)}</h2><div class="muted">${fmt(b.start)} – ${fmt(b.end)} · ${dur(b.end - b.start)}</div></div></div>
    ${(() => { const c = D.cats.find(c => c.id === b.cat); return c && c.desc ? `<p class="muted" style="margin:0">${esc(c.desc)}</p>` : ''; })()}
    ${extra}
    ${b.shift ? '<p class="muted">This block comes from your shift. Change it in Work today.</p><button class="btn block" id="toShift">Change this day\'s shifts</button>' : `
    ${go ? `<button class="btn accent block" id="go">${go[0]}</button>` : ''}
    <div class="grid2"><button class="btn ghost" id="done">${d ? 'Mark not done' : 'Mark done'}</button><button class="btn ghost" id="skip">${b.skipped ? 'Bring back' : 'Skip today'}</button></div>
    <div class="grid2"><label class="field"><span>Starts</span>${timeBtn('bs', toHM(b.start), 'aria-label="New start time"')}</label><label class="field"><span>Ends</span>${timeBtn('be', toHM(b.end), 'aria-label="New end time"')}</label></div>
    ${b.moved ? '<button class="btn ghost block" id="reset">Put back where the planner had it</button>' : ''}
    ${b.work ? '<p class="small muted" style="margin:0">Getting ready and travel stay before your shift. Moving one moves the other with it.</p>' : b.extra ? '<button class="btn danger block" id="delx">Delete this task</button>' : b.ptask ? '<button class="btn ghost block" id="chp">Change this day\'s plan</button>' : '<button class="btn ghost block" id="edit">Edit this routine for every day</button>'}`}</div>`, el => {
    const q = s => $(s, el);
    bindContact(el, () => {}); $$('[data-ct]', el).forEach(x => x.onclick = () => { contacted(x.dataset.ct); x.textContent = 'Done'; x.disabled = true; });
    q('#toShift') && (q('#toShift').onclick = () => { closeSheet(); daySheet(k, renderToday); });
    q('#go') && (q('#go').onclick = () => { closeSheet(); go[1](); render(); });
    q('#done') && (q('#done').onclick = () => { D.done[k] = D.done[k] || {}; closeSheet(); if (d) { delete D.done[k][b.key]; save(); renderToday(); } else finishWithCheck(k, buildDay(k), [b.key], b.name, b.end, renderToday); });
    q('#skip') && (q('#skip').onclick = () => { D.skip[k] = D.skip[k] || {}; if (b.skipped) delete D.skip[k][b.key]; else D.skip[k][b.key] = true; save(); closeSheet(); renderToday(); });
    const apply = useEnd => { const s = q('#bs').dataset.time, len = useEnd ? ((toMin(q('#be').dataset.time) - toMin(s)) % 1440 + 1440) % 1440 || 5 : b.end - b.start; moveBlock(k, b, s, Math.max(5, len)); closeSheet(); renderToday(); toast('Plan updated'); };
    q('#bs') && q('#bs').addEventListener('change', async () => { const s = q('#bs').dataset.time, def = toHM(toMin(s) + b.end - b.start), v = await pickTime(def, `${b.name} ends`); q('#be').dataset.time = v || def; apply(true); }); q('#be') && q('#be').addEventListener('change', () => apply(true));
    q('#reset') && (q('#reset').onclick = () => { if (b.ptask) { const t = D.dayplan[k].tasks.find(t => t.id === b.ptask); if (t) delete t.start; } else { delete D.moves[k][b.key]; if (b.key === 'ready' || b.key === 'go0') { delete D.moves[k].ready; delete D.moves[k].go0; } } save(); closeSheet(); renderToday(); });
    q('#chp') && (q('#chp').onclick = () => { closeSheet(); planSheet(k); });
    q('#delx') && (q('#delx').onclick = () => { D.extras[k] = (D.extras[k] || []).filter(x => x.id !== b.extra); save(); closeSheet(); renderToday(); });
    q('#edit') && (q('#edit').onclick = () => { closeSheet(); catSheet(D.cats.find(c => c.id === b.cat)); });
  });
}
function libSheet(after) {
  const has = n => D.cats.some(c => c.name.toLowerCase() === n.toLowerCase());
  sheet(`<div class="stack" data-nofocus><h2>Add daily tasks</h2><p class="muted small" style="margin:0">Tap to add, tap again to remove. Each one comes with a suggested length and priority, which you can change later.</p>
    <div class="lib-jump">${ROUTINE_LIB.map(([g], gi) => `<button class="chip" data-jump="${gi}">${g}</button>`).join('')}</div>
    ${ROUTINE_LIB.map(([g, items], gi) => `<div class="lib-group" id="lg${gi}"><h3>${g}</h3>${items.map(([n, ic, col, mins, anc, kind, desc, pr], i) => `<button class="lib-row lib-pick" style="--c:${col}" data-lib="${gi}.${i}" aria-pressed="${has(n)}"><span class="lib-ico">${ic}</span><span class="lib-txt"><b>${esc(n)}</b><span class="small muted">${dur(mins)} · <span class="lvl-dot" style="background:${levelOf(pr).color}"></span>${levelOf(pr).name}</span></span><span class="lib-tick" aria-hidden="true">${ICON.check}</span></button>`).join('')}</div>`).join('')}
    <button class="btn ghost block" id="own">Type your own task</button>
    <button class="btn accent block" id="libDone">Done</button></div>`, el => {
    $$('[data-jump]', el).forEach(b => b.onclick = () => { $('#lg' + b.dataset.jump, el).scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    $('#own', el).onclick = () => { closeSheet(); catSheet(null); };
    $('#libDone', el).onclick = () => { closeSheet(); after && after(); };
    $$('[data-lib]', el).forEach(b => b.onclick = () => {
      const [gi, i] = b.dataset.lib.split('.').map(Number), [n, ic, col, mins, anc, kind, desc, pr] = ROUTINE_LIB[gi][1][i];
      if (has(n)) { D.cats = D.cats.filter(c => c.name.toLowerCase() !== n.toLowerCase()); b.setAttribute('aria-pressed', 'false'); toast(`${n} removed`); }
      else { D.cats.push({ id: uid(), name: n, icon: ic, color: col, mins, anchor: anc, prio: pr || 2, kind, days: [0, 1, 2, 3, 4, 5, 6], on: true, split: mins > 60 && kind !== 'gym' && n !== 'Sport or football', desc }); b.setAttribute('aria-pressed', 'true'); buzz(8); toast(`${n} added to every day`); }
      save(); tick(); after && after();
    });
  });
}
function helpSheet() {
  sheet(`<div class="stack"><h2>How Dincharya works</h2>
    <div class="help-row"><span class="help-ico">⭕</span><div><b>The ring is your 24 hours</b><p class="small muted">Midnight is at the top. The blue-grey part is sleep, coloured parts are work and routines, and the dot is the time now. The colour key sits under the ring.</p></div></div>
    <div class="help-row"><span class="help-ico">✅</span><div><b>Tick blocks as you go</b><p class="small muted">Tap the circle on the right of a block when it's done. Tap the block itself for more options.</p></div></div>
    <div class="help-row"><span class="help-ico">👆</span><div><b>Turn the clock and drag blocks</b><p class="small muted">Drag your finger around the clock to see what is planned at any time. Press and hold any block, on the clock or in the list, then slide it to a new time, one minute at a time. Travel and getting ready move together and always stay before your shift.</p></div></div>
    <div class="help-row"><span class="help-ico">✏️</span><div><b>Edit plan</b><p class="small muted">Move a block, make it longer or shorter, or skip it, just for that day.</p></div></div>
    <div class="help-row"><span class="help-ico">📅</span><div><b>Shifts tab</b><p class="small muted">Enter each job's shifts for the week. Everything else moves to fit around work and sleep.</p></div></div>
    <div class="help-row"><span class="help-ico">🔔</span><div><b>Alerts</b><p class="small muted">Sounds when a block starts, and a button to add your week to your phone's calendar.</p></div></div>
    <div class="help-row"><span class="help-ico">🗒️</span><div><b>Plan your day</b><p class="small muted">Today shows your priorities: 1 red Must do, 2 orange Should do, 3 blue Nice to do. Tap Plan to add extra tasks or skip some for that day. After 6 pm you can plan tomorrow.</p></div></div>
    <div class="help-row"><span class="help-ico">🏋️</span><div><b>Gym</b><p class="small muted">Focus → Gym. Pick a plan, tick each set and a rest timer starts. Last time's weights show as hints.</p></div></div>
    <div class="help-row"><span class="help-ico">🍲</span><div><b>Log right from Today</b><p class="small muted">Meal and reading blocks have a Log button, so you don't need to leave the home screen.</p></div></div>
    <div class="help-row"><span class="help-ico">➕</span><div><b>Add routines</b><p class="small muted">You → Routine → Add daily tasks. Tap to pick from about 50 everyday tasks, then set each one's priority. Work, travel and meals go in first, and your tasks fill the free time, must-dos first.</p></div></div>
    <div class="help-row"><span class="help-ico">👤</span><div><b>Your letter, top right</b><p class="small muted">Opens your account: sign-in, face unlock, backup and lock.</p></div></div>
    <button class="btn accent block" id="hOk">Got it</button></div>`, el => { $('#hOk', el).onclick = closeSheet; });
}
function legend(plan) {
  const seen = new Map([['Sleep', 'var(--sleep)']]);
  for (const b of plan.blocks) {
    if (b.free) continue;
    if (b.shift) seen.set(b.name.split(' · ')[0], b.color);
    else if (b.work) seen.set('Travel & get ready', b.color);
    else if (b.kind === 'diet') seen.set('Meals', b.color);
    else if (b.cat) { const c = D.cats.find(x => x.id === b.cat); seen.set(c ? c.name : b.name, b.color); }
    else seen.set(b.name, b.color);
  }
  return `<div class="legend" aria-label="Colour key">${[...seen].map(([n, c]) => `<span><i style="background:${c}"></i>${esc(n)}</span>`).join('')}</div>`;
}
async function remindSheet() {
  const s = D.settings, perm = 'Notification' in window ? Notification.permission : 'unsupported';
  sheet(`<div class="stack"><h2>Reminders</h2>
    <div class="row between"><span>Remind me when a block starts</span><label class="toggle"><input type="checkbox" id="ron" ${s.remindOn ? 'checked' : ''}><span></span></label></div>
    <div class="row between"><span>Include work shifts</span><label class="toggle"><input type="checkbox" id="rsh" ${s.remindShift ? 'checked' : ''}><span></span></label></div>
    <div><span class="small muted">Sound</span><div class="row wrap" style="margin-top:6px">${Object.entries(SOUNDS).map(([id, [l]]) => `<button class="chip" data-snd="${id}" aria-pressed="${s.remindSound === id}">${l}</button>`).join('')}</div></div>
    <div><span class="small muted">When</span><div class="row wrap" style="margin-top:6px">${[[0, 'At the start'], [5, '5 min before'], [10, '10 min before'], [15, '15 min before']].map(([v, l]) => `<button class="chip" data-lead="${v}" aria-pressed="${+s.remindLead === v}">${l}</button>`).join('')}</div></div>
    <div class="note small">In-app reminders ring while Dincharya is open. To get alerts with the app closed, add your week to your phone's calendar below.</div>
    ${perm === 'default' ? '<button class="btn ghost block" id="perm">Allow pop-up notifications</button>' : perm === 'denied' ? '<p class="small muted">Notifications are blocked for this site in your browser settings.</p>' : ''}
    <button class="btn accent block" id="ics">Add next 7 days to my calendar</button>
    <p class="small muted" style="margin:0">iPhone: tap the file, then Add All. Android: open it with Google Calendar. Do this again when your shifts change.</p>
    <button class="btn ghost block" id="test">Play a test reminder</button></div>`, el => {
    $('#ron', el).onchange = e => { s.remindOn = e.target.checked; save(); };
    $('#rsh', el).onchange = e => { s.remindShift = e.target.checked; save(); };
    $$('[data-snd]', el).forEach(b => b.onclick = () => { s.remindSound = b.dataset.snd; save(); playSound(s.remindSound); $$('[data-snd]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    $$('[data-lead]', el).forEach(b => b.onclick = () => { s.remindLead = +b.dataset.lead; save(); $$('[data-lead]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    $('#perm', el) && ($('#perm', el).onclick = async () => { await Notification.requestPermission(); closeSheet(); remindSheet(); });
    $('#ics', el).onclick = downloadIcs;
    $('#test', el).onclick = () => notify({ icon: '🧘', name: 'Morning meditation', start: Math.round(nowMin()), end: Math.round(nowMin()) + 10, key: 'test' + Date.now() }, 0);
  });
}

/* ================= WEEK / SHIFTS ================= */
function mondayOf(k) { const d = fromKey(k), wd = (d.getDay() + 6) % 7; return addDays(k, -wd); }
let rosterJob = 'all'; // 'all' shows every job side by side; a job id shows only that job
function renderWeek() {
  weekStart = weekStart || mondayOf(todayKey());
  const allJobs = D.settings.jobs; if (rosterJob !== 'all' && !allJobs.some(j => j.id === rosterJob)) rosterJob = 'all';
  const one = rosterJob !== 'all', jobs = one ? allJobs.filter(j => j.id === rosterJob) : allJobs, J = one ? jobs[0] : null;
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const mins = {}, count = {}; jobs.forEach(j => { mins[j.id] = 0; count[j.id] = 0; });
  const rows = days.map(k => {
    const sh = shiftsFor(k), d = fromKey(k);
    sh.forEach(x => { mins[x.job] = (mins[x.job] || 0) + x.end - x.start; count[x.job] = (count[x.job] || 0) + 1; });
    const cells = jobs.map(j => {
      const mine = sh.filter(x => x.job === j.id), h = mine.reduce((a, x) => a + x.end - x.start, 0);
      return `<button class="r-cell ${mine.length ? 'on' : ''}" style="--jc:${j.color}" data-cell="${k}|${j.id}" aria-label="${esc(j.name)} on ${niceDate(k)}: ${mine.length ? mine.map(x => fmt(x.start) + ' to ' + fmt(x.end)).join(', ') : 'not working'}">
        ${mine.length ? `${mine.map(x => `${one ? `<span class="r-name">${esc(x.name)}</span>` : ''}<span class="r-time">${one ? fmt(x.start) + ' – ' + fmt(x.end) : shortT(x.start) + '–' + shortT(x.end)}</span>`).join('')}<span class="r-hrs">${hrs(h)}</span>` : '<span class="r-add">+</span>'}</button>`;
    }).join('');
    return `<div class="r-row ${k === todayKey() ? 'is-today' : ''}"><button class="r-day" data-plan="${k}"><b>${DOW[d.getDay()]}</b><small>${d.getDate()} ${MON[d.getMonth()]}</small></button>${cells}</div>`;
  }).join('');
  const s = fromKey(weekStart), e = fromKey(days[6]), all = Object.values(mins).reduce((a, b) => a + b, 0);
  const rel = (fromKey(weekStart) - fromKey(mondayOf(todayKey()))) / 6048e5;
  $('#main').innerHTML = topbar('Roster', `${s.getDate()} ${MON[s.getMonth()]} – ${e.getDate()} ${MON[e.getMonth()]}`) + `
  <div class="stack" style="max-width:760px">
    <div class="row between"><button class="btn ghost sm" id="pw" aria-label="Previous week">‹</button><b class="week-label">${rel === 0 ? 'This week' : rel === 1 ? 'Next week' : rel === -1 ? 'Last week' : `${s.getDate()} ${MON[s.getMonth()]}`}</b><button class="btn ghost sm" id="nw" aria-label="Next week">›</button></div>
    <div class="roster-top">${allJobs.length > 1 ? `<div class="seg roster-filter" role="group" aria-label="Show jobs"><button data-rj="all" aria-pressed="${!one}">All</button>${allJobs.map(j => `<button data-rj="${j.id}" aria-pressed="${rosterJob === j.id}"><span class="dot" style="background:${j.color};display:inline-block;margin-right:6px"></span>${esc(j.name)}</button>`).join('')}</div>` : ''}<button class="btn ghost sm addjob" id="addJobTop">+ Add job</button></div>
    <div class="job-cards" style="--cols:${jobs.length}">${jobs.map(j => `<div class="job-card" style="--jc:${j.color}"><span class="jc-name">${esc(j.name)}</span><b>${hrs(mins[j.id])}</b><span class="small muted">${count[j.id]} shift${count[j.id] === 1 ? '' : 's'}</span></div>`).join('')}
      ${!one && jobs.length > 1 ? `<div class="job-card total"><span class="jc-name">Total</span><b>${hrs(all)}</b><span class="small muted">this week</span></div>` : ''}</div>
    <div class="roster card" style="--cols:${jobs.length}">
      <div class="r-row r-head"><span></span>${jobs.map(j => `<span class="r-job" style="--jc:${j.color}">${esc(j.name)}</span>`).join('')}</div>
      ${rows}
    </div>
    <p class="small muted" style="margin:0">${one ? `Only ${esc(J.name)} is shown. Tap All to see every job side by side.` : 'Tap a box to set that job\'s shift. Tap a day to see its plan.'}</p>
    <div class="grid2"><button class="btn ghost" id="copyLast">Copy last week${one ? ` (${esc(J.name)})` : ''}</button><button class="btn ghost" id="clearWk">Clear ${one ? esc(J.name) : 'this week'}</button></div>
    <div class="grid2"><button class="btn ghost" id="pattern">Usual week</button><button class="btn ghost" id="presets">Jobs & shift types</button></div>
  </div>`;
  bindLock($('#main'));
  $('#pw').onclick = () => { weekStart = addDays(weekStart, -7); renderWeek(); };
  $('#nw').onclick = () => { weekStart = addDays(weekStart, 7); renderWeek(); };
  $$('[data-cell]').forEach(b => b.onclick = () => { const [k, j] = b.dataset.cell.split('|'); cellSheet(k, j); });
  $$('[data-plan]').forEach(b => b.onclick = () => { viewDay = b.dataset.plan === todayKey() ? null : b.dataset.plan; tab = 'today'; render(); scrollTo(0, 0); });
  $$('[data-rj]').forEach(b => b.onclick = () => { rosterJob = b.dataset.rj; renderWeek(); });
  $('#addJobTop').onclick = () => addJobSheet(renderWeek);
  const asSaved = x => ({ job: x.job, name: x.name, start: toHM(x.start), end: toHM(x.end) });
  const keepOthers = k => one ? shiftsFor(k).filter(x => x.job !== J.id).map(asSaved) : []; // in one-job view, other jobs are left alone
  const setDay = (k, list) => { D.overrides[k] = list.length ? { shifts: list } : { off: true }; };
  $('#copyLast').onclick = () => {
    if (days.some(k => shiftsFor(k).some(x => !one || x.job === J.id)) && !confirm(`Replace this week's ${one ? J.name + ' ' : ''}shifts with last week's?`)) return;
    days.forEach(k => { const src = shiftsFor(addDays(k, -7)).filter(x => !one || x.job === J.id).map(asSaved); setDay(k, [...keepOthers(k), ...src]); });
    save(); renderWeek(); toast(`Copied last week${one ? ' for ' + J.name : ''}`);
  };
  $('#clearWk').onclick = () => { if (!confirm(`Clear every ${one ? J.name + ' ' : ''}shift this week?`)) return; days.forEach(k => setDay(k, keepOthers(k))); save(); renderWeek(); toast(one ? `${J.name} cleared this week` : 'Week cleared'); };
  $('#pattern').onclick = patternSheet; $('#presets').onclick = jobsSheet;
}
function shortT(m) { m = ((Math.round(m) % 1440) + 1440) % 1440; const h = Math.floor(m / 60), mm = m % 60; return (h % 12 || 12) + (mm ? ':' + pad(mm) : '') + (h < 12 ? 'a' : 'p'); }
function hrs(m) { const h = Math.round(m / 6) / 10; return (Number.isInteger(h) ? h : h.toFixed(1)) + ' h'; }
function cellSheet(k, jobId) {
  const j = jobOf(jobId), presets = D.settings.presets.filter(p => p.job === j.id);
  let list = shiftsFor(k).filter(x => x.job === j.id).map(x => ({ name: x.name, start: toHM(x.start), end: toHM(x.end) }));
  if (!list.length) { const p = presets[0]; list = [{ name: p ? p.name : 'Shift', start: p ? p.start : '09:00', end: p ? p.end : '17:00', fresh: true }]; }
  const draw = el => {
    const tot = list.reduce((a, x) => { let s = toMin(x.start), e = toMin(x.end); if (e <= s) e += 1440; return a + e - s; }, 0);
    el.innerHTML = `<div class="grab"></div><div class="stack"><div class="row"><span class="dot lg" style="background:${j.color}"></span><div><h2>${esc(j.name)}</h2><div class="muted small">${niceDate(k)}</div></div><b class="cell-hrs">${hrs(tot)}</b></div>
      ${presets.length ? `<div class="row wrap">${presets.map(p => `<button class="chip shift-chip" style="--jc:${j.color}" data-ps="${p.id}">${esc(p.name)} <span class="small">${shortT(toMin(p.start))}–${shortT(toMin(p.end))}</span></button>`).join('')}</div>` : ''}
      ${list.map((x, i) => `<div class="day-shift" style="--jc:${j.color};grid-template-columns:1fr auto 1fr auto">${timeBtnA(`data-cs="${i}" aria-label="${esc(j.name)} start"`, x.start)}<span class="muted">to</span>${timeBtnA(`data-ce="${i}" aria-label="${esc(j.name)} finish"`, x.end)}${list.length > 1 ? `<button class="chip" data-cx="${i}" aria-label="Remove this shift">✕</button>` : '<span></span>'}</div>`).join('')}
      <button class="link-btn" id="another" style="text-decoration:none">+ Second ${esc(j.name)} shift this day</button>
      <div class="grid2"><button class="btn ghost" id="offJ">Not working</button><button class="btn accent" id="saveJ">Save</button></div>
      <button class="btn ghost block" id="nextJ">Save and set ${DOWL[fromKey(addDays(k, 1)).getDay()]} ›</button></div>`;
    bindTimeBtns(el);
    const collect = () => list.forEach((x, i) => { x.start = $(`[data-cs="${i}"]`, el).dataset.time; x.end = $(`[data-ce="${i}"]`, el).dataset.time; });
    $$('[data-cs],[data-ce]', el).forEach(b => b.addEventListener('change', () => { collect(); draw(el); }));
    $$('[data-ps]', el).forEach(b => b.onclick = () => { collect(); const p = presets.find(p => p.id === b.dataset.ps); list[list.length - 1] = { name: p.name, start: p.start, end: p.end }; tick(); draw(el); });
    $$('[data-cx]', el).forEach(b => b.onclick = () => { collect(); list.splice(+b.dataset.cx, 1); draw(el); });
    $('#another', el).onclick = () => { collect(); list.push({ name: 'Shift', start: '17:00', end: '21:00' }); draw(el); };
    const commit = keep => {
      const others = shiftsFor(k).filter(x => x.job !== j.id).map(x => ({ job: x.job, name: x.name, start: toHM(x.start), end: toHM(x.end) }));
      const mine = keep ? list.map(x => ({ job: j.id, name: x.name || 'Shift', start: x.start, end: x.end })) : [];
      const all = others.concat(mine).sort((a, b) => toMin(a.start) - toMin(b.start));
      D.overrides[k] = all.length ? { shifts: all } : { off: true }; save();
    };
    $('#offJ', el).onclick = () => { commit(false); closeSheet(); renderWeek(); toast(`${j.name}: not working`); };
    $('#saveJ', el).onclick = () => { collect(); commit(true); closeSheet(); renderWeek(); toast(`${j.name} saved`); };
    $('#nextJ', el).onclick = () => { collect(); commit(true); const nk = addDays(k, 1); if (nk > addDays(weekStart, 6)) weekStart = addDays(weekStart, 7); renderWeek(); cellSheet(nk, j.id); };
  };
  sheet('', el => draw(el));
}
function daySheet(k, after) {
  const s = D.settings;
  let list = shiftsFor(k).map(x => ({ job: x.job, name: x.name, start: toHM(x.start), end: toHM(x.end) }));
  const draw = el => {
    el.innerHTML = `<div class="grab"></div><div class="stack"><h2>${niceDate(k)}</h2>
      <div class="stack">${list.length ? list.map((x, i) => { const j = jobOf(x.job); return `<div class="day-shift" style="--jc:${j.color}"><select data-sj="${i}" aria-label="Job">${s.jobs.map(o => `<option value="${o.id}" ${o.id === x.job ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>
        ${timeBtnA(`data-ss="${i}" aria-label="${esc(j.name)} start"`, x.start)}<span class="muted">to</span>${timeBtnA(`data-se="${i}" aria-label="${esc(j.name)} finish"`, x.end)}<button class="chip" data-sx="${i}" aria-label="Remove shift">✕</button></div>`; }).join('') : '<div class="empty">Day off</div>'}</div>
      <div><span class="small muted">Add a shift</span><div class="row wrap" style="margin-top:6px">${s.presets.map(p => { const j = jobOf(p.job); return `<button class="chip shift-chip" style="--jc:${j.color}" data-ap="${p.id}">${s.jobs.length > 1 ? esc(j.name) + ' ' : ''}${esc(p.name)} <span class="small">${fmt(toMin(p.start))}</span></button>`; }).join('')}<button class="chip" id="custom">+ Custom</button></div></div>
      <div class="grid2"><button class="btn ghost" id="off">Make it a day off</button><button class="btn ghost" id="reset" ${D.overrides[k] ? '' : 'disabled'}>Use usual week</button></div>
      <button class="btn accent block" id="ok">Save this day</button></div>`;
    bindTimeBtns(el);
    const collect = () => list.forEach((x, i) => { x.job = $(`[data-sj="${i}"]`, el).value; x.start = $(`[data-ss="${i}"]`, el).dataset.time; x.end = $(`[data-se="${i}"]`, el).dataset.time; });
    $$('[data-ap]', el).forEach(b => b.onclick = () => { collect(); const p = s.presets.find(p => p.id === b.dataset.ap); list.push({ job: p.job, name: p.name, start: p.start, end: p.end }); tick(); draw(el); });
    $('#custom', el).onclick = () => { collect(); list.push({ job: s.jobs[0].id, name: 'Shift', start: '09:00', end: '13:00' }); draw(el); };
    $$('[data-sx]', el).forEach(b => b.onclick = () => { collect(); list.splice(+b.dataset.sx, 1); draw(el); });
    $('#off', el).onclick = () => { list = []; draw(el); };
    $('#reset', el).onclick = () => { delete D.overrides[k]; save(); closeSheet(); after && after(); toast('Back to your usual week'); };
    $('#ok', el).onclick = () => { collect(); list.sort((a, b) => toMin(a.start) - toMin(b.start)); D.overrides[k] = list.length ? { shifts: list } : { off: true }; save(); closeSheet(); after && after(); toast('Day saved'); };
  };
  sheet('', el => draw(el));
}
function patternSheet() {
  sheet(`<div class="stack"><h2>Usual week</h2><p class="muted small">Tap the shifts you normally work. Single-day changes win over this.</p>${weekPatternEditor()}
    <button class="btn accent block" id="ok">Save usual week</button></div>`, el => {
    bindPatternEditor(el);
    $('#ok', el).onclick = () => { collectPattern(el); save(); closeSheet(); renderWeek(); toast('Usual week saved'); };
  });
}
function jobsSheet() {
  const s = D.settings;
  const draw = el => {
    el.innerHTML = `<div class="grab"></div><div class="stack"><h2>Jobs</h2><p class="small muted" style="margin:0">Travel is minutes each way. Leave it empty to use your usual travel time.</p>
      ${s.jobs.map(j => `<div class="row"><input type="color" data-jc="${j.id}" value="${j.color}" aria-label="${esc(j.name)} colour" class="color-in"><input type="text" data-jn="${j.id}" value="${esc(j.name)}" maxlength="24" aria-label="Job name"><label class="jt"><input type="number" data-jt="${j.id}" min="0" max="180" value="${j.travel ?? ''}" placeholder="${s.commute}" aria-label="Travel to ${esc(j.name)} in minutes, each way"><span>min travel</span></label>${s.jobs.length > 1 ? `<button class="chip" data-jdel="${j.id}" aria-label="Remove ${esc(j.name)}">✕</button>` : ''}</div>`).join('')}
      <button class="chip" id="addJob">+ Add a job</button>
      <h2 style="margin-top:8px">Shift types</h2>${presetEditor()}
      <button class="btn accent block" id="ok">Save jobs and shifts</button></div>`;
    bindTimeBtns(el);
    const collect = () => { s.jobs.forEach(j => { j.name = $(`[data-jn="${j.id}"]`, el).value.trim() || 'Work'; j.color = $(`[data-jc="${j.id}"]`, el).value; const tv = $(`[data-jt="${j.id}"]`, el).value; j.travel = tv === '' ? null : Math.max(0, +tv); }); collectPresets(el); };
    $('#addJob', el).onclick = () => { collect(); const used = s.jobs.map(j => j.color); const id = uid(); s.jobs.push({ id, name: 'New job', color: COLORS.find(c => !used.includes(c) && c !== '#5B6177') || COLORS[0] }); s.presets.push({ id: uid(), name: 'Shift', job: id, start: '09:00', end: '17:00' }); draw(el); };
    $$('[data-jdel]', el).forEach(b => b.onclick = () => { collect(); if (confirm('Remove this job and its shift types?')) { removeJob(b.dataset.jdel); draw(el); } });
    bindPresetEditor(el, () => draw(el));
    $('#ok', el).onclick = () => { collect(); save(); closeSheet(); renderWeek(); toast('Jobs and shifts saved'); };
  };
  sheet('', el => draw(el));
}

/* ================= FOCUS: meditation + study ================= */
const PATTERNS = {
  box: { name: 'Box 4-4-4-4', steps: [['Breathe in', 4, 1], ['Hold', 4, 1], ['Breathe out', 4, 0], ['Hold', 4, 0]], about: 'Steady and calming. Good before a shift.' },
  calm: { name: '4-7-8', steps: [['Breathe in', 4, 1], ['Hold', 7, 1], ['Breathe out', 8, 0]], about: 'Long out-breath. Good before sleep.' },
  even: { name: 'Even 5.5', steps: [['Breathe in', 5.5, 1], ['Breathe out', 5.5, 0]], about: 'About 5–6 breaths a minute. Easy to keep up.' },
  sigh: { name: 'Calming sigh', steps: [['Breathe in', 2, 1], ['Top up', 1, 1], ['Long breath out', 6, 0]], about: 'Two breaths in through the nose, then one long breath out. Fast calm after a busy shift.' },
  wake: { name: 'Wake-up', steps: [['Breathe in', 3, 1], ['Breathe out', 2, 0]], about: 'A quicker rhythm to wake you up before an early start.' },
  silent: { name: 'Silent timer', steps: [], about: 'Just a timer and a bell. Follow your own breath.' },
};
const GUIDED = {
  reset: { name: 'Quick reset', mins: 3, icon: '⏱️', about: 'Three minutes to settle between tasks.', cues: [
    [0, 'Sit comfortably and let your shoulders drop.'], [12, 'Close your eyes, or rest them on one spot.'], [25, 'Breathe in through your nose, and slowly out.'],
    [45, 'Notice your feet on the floor.'], [70, 'Notice your hands. Let them feel heavy.'], [95, 'If your mind wanders, that is normal. Come back to the breath.'],
    [130, 'Take three slow breaths. In, and out.'], [165, 'Open your eyes when you are ready.']] },
  preshift: { name: 'Before a shift', mins: 5, icon: '🧺', about: 'Arrive calm and clear before work starts.', cues: [
    [0, 'Stand or sit tall. Feel your feet on the ground.'], [15, 'Breathe in for four, and out for six.'], [40, 'Let your jaw and shoulders soften.'],
    [70, 'Think about the shift ahead. Just notice it, without worrying.'], [105, 'Pick one word for today. Steady, kind, or focused.'],
    [140, 'Breathe in that word. Breathe out any rush.'], [185, 'Picture yourself moving through the shift calmly.'], [230, 'One more deep breath. Then begin.']] },
  postwork: { name: 'Let work go', mins: 8, icon: '🌇', about: 'Leave the shift behind before the rest of your day.', cues: [
    [0, 'Sit down and let your body be still.'], [15, 'The shift is finished. You can put it down now.'], [40, 'Breathe out slowly, longer than you breathe in.'],
    [80, 'Notice where you feel tired. Your feet, your back, your arms.'], [125, 'Breathe into that place, and let it loosen.'],
    [175, 'If a moment from work comes back, name it, and let it pass like a car going by.'], [240, 'Think of one thing that went well today.'],
    [300, 'Now think of what you will enjoy this evening.'], [360, 'Breathe in, and slowly out. Work stays at work.'], [440, 'Gently open your eyes.']] },
  body: { name: 'Body scan', mins: 10, icon: '🧍', about: 'Relax your body from head to toe.', cues: [
    [0, 'Lie down or sit back. Close your eyes.'], [20, 'Bring your attention to the top of your head.'], [55, 'Relax your forehead, your eyes, your jaw.'],
    [100, 'Move down to your neck and shoulders. Let them drop.'], [150, 'Feel your arms, all the way to your fingertips.'], [200, 'Notice your chest rising and falling.'],
    [250, 'Let your belly be soft.'], [300, 'Feel your lower back, and let it settle.'], [350, 'Move down through your hips and legs.'],
    [410, 'Feel your knees, your calves, your ankles.'], [460, 'Now your feet, and each toe.'], [520, 'Feel your whole body, resting.'], [580, 'Take a deep breath, and slowly come back.']] },
  kind: { name: 'Kindness', mins: 7, icon: '💛', about: 'Send good wishes to yourself and others.', cues: [
    [0, 'Sit comfortably and breathe gently.'], [20, 'Think of yourself. Silently say: may I be well, may I be happy.'],
    [80, 'Think of someone you love. May you be well, may you be happy.'], [150, 'Think of someone at work. May you be well, may you be happy.'],
    [220, 'Think of family far away. May you be safe, may you be at peace.'], [290, 'Think of someone you find difficult. May you be well too.'],
    [350, 'Now everyone, everywhere. May all beings be happy.'], [400, 'Rest here for a moment, then open your eyes.']] },
  sleep: { name: 'Sleep wind-down', mins: 10, icon: '🌙', about: 'Slow everything down before bed.', cues: [
    [0, 'Lie down and get comfortable.'], [20, 'Let the day go. There is nothing more to do now.'], [50, 'Breathe in for four, and out for eight.'],
    [100, 'Feel the bed holding you. You can let go of your weight.'], [160, 'Relax your face. Let your eyes be heavy.'],
    [220, 'With each breath out, sink a little deeper.'], [300, 'If thoughts come, let them float away.'],
    [380, 'Count your breaths backwards from ten.'], [470, 'Keep breathing slowly. Let sleep come when it is ready.']] },
};
const timer = { running: false, end: 0, left: 0, total: 0, iv: null, breathT: null, mode: null };
function stopTimers() { clearInterval(timer.iv); clearTimeout(timer.breathT); timer.running = false; ambStop(); try { speechSynthesis.cancel(); } catch {} }
let medSel = { type: 'breath', pat: 'box', mins: 10, guided: 'reset', ivBell: 0 }, studySel = { subj: null, mins: 25, brk: 5 };
function speak(t) {
  if (D.settings.voice === false || !('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(t); u.rate = .85; u.pitch = .95;
    const v = speechSynthesis.getVoices().find(v => /^en[-_](AU|GB|IN)/i.test(v.lang)); if (v) u.voice = v;
    speechSynthesis.speak(u);
  } catch {}
}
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
  const sub = { meditate: 'Breathe, then begin', study: 'One subject at a time', gym: 'Your training week' }[focusMode];
  $('#main').innerHTML = topbar('Focus', sub) + `
  <div class="stack" style="max-width:640px;margin:0 auto">
    ${focusMode === 'gym' ? '' : ambientCard()}
    <div class="seg" role="group"><button data-fm="meditate" aria-pressed="${focusMode === 'meditate'}">Meditate</button><button data-fm="study" aria-pressed="${focusMode === 'study'}">Study</button><button data-fm="gym" aria-pressed="${focusMode === 'gym'}">Gym</button></div>
    <div id="focusBody" class="stack"></div></div>`;
  bindLock($('#main'));
  $$('[data-fm]').forEach(b => b.onclick = () => {
    if (b.dataset.fm === focusMode) return;
    if (timer.running && !confirmStop()) return;
    if (!timer.running) { timer.left = 0; timer.total = 0; timer.mode = null; }
    if (!timer.running) ambStop();
    focusMode = b.dataset.fm; renderFocus();
  });
  if (focusMode !== 'gym') bindAmbient();
  ({ meditate: meditateView, study: studyView, gym: gymView })[focusMode]();
}
function confirmStop() { if (confirm('A session is running. Stop it?')) { stopTimers(); timer.mode = null; timer.left = 0; return true; } return false; }
function journeyRing(n) {
  const p = Math.min(1, n / 66), r = 26, c = 2 * Math.PI * r;
  return `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--track)" stroke-width="7"/><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--accent)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${c * p} ${c}" transform="rotate(-90 32 32)"/><text x="32" y="37" text-anchor="middle" font-size="15" font-weight="800" fill="var(--text)" font-family="var(--display)">${n}</text></svg>`;
}
/* ---------- background sounds, made live in the browser (no downloads) ---------- */
const AMBIENT = { off: ['Off', '🔇'], rain: ['Rain', '🌧️'], ocean: ['Ocean', '🌊'], wind: ['Wind', '🍃'], fire: ['Campfire', '🔥'], om: ['Om drone', '🕉️'], brown: ['Soft noise', '☁️'] };
const amb = { stop: null, out: null };
function noiseLoop(c, color) { // seamless 6-second loop of brown (deep) or pink (soft) noise
  const n = Math.floor(c.sampleRate * 6), f = Math.floor(c.sampleRate * .3), tmp = new Float32Array(n + f);
  let last = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n + f; i++) {
    const w = Math.random() * 2 - 1;
    if (color === 'brown') { last = (last + .02 * w) / 1.02; tmp[i] = last * 3.5; }
    else { b0 = .99886 * b0 + w * .0555179; b1 = .99332 * b1 + w * .0750759; b2 = .969 * b2 + w * .153852; b3 = .8665 * b3 + w * .3104856; b4 = .55 * b4 + w * .5329522; b5 = -.7616 * b5 - w * .016898; tmp[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * .5362) * .11; b6 = w * .115926; }
  }
  const buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = i < f ? tmp[i] * (i / f) + tmp[n + i] * (1 - i / f) : tmp[i];
  const s = c.createBufferSource(); s.buffer = buf; s.loop = true; return s;
}
function ambStart(kind) {
  ambStop(); if (!kind || kind === 'off') return;
  try {
    const c = ac(); if (c.state === 'suspended') c.resume();
    const t = c.currentTime, out = c.createGain(), srcs = []; let iv = null;
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(D.settings.ambVol ?? .6, t + 2); out.connect(c.destination);
    const filt = (type, freq, q = .7) => { const x = c.createBiquadFilter(); x.type = type; x.frequency.value = freq; x.Q.value = q; return x; };
    const lfo = (rate, depth, param) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = rate; g.gain.value = depth; o.connect(g).connect(param); o.start(); srcs.push(o); };
    const noise = (color, filters, gain) => { const s = noiseLoop(c, color), g = c.createGain(); g.gain.value = gain; let node = s; for (const x of filters) { node.connect(x); node = x; } node.connect(g).connect(out); s.start(); srcs.push(s); return g; };
    if (kind === 'rain') { noise('pink', [filt('highpass', 500), filt('lowpass', 6500)], .55); noise('brown', [filt('lowpass', 350)], .35); }
    else if (kind === 'ocean') { const g = noise('brown', [filt('lowpass', 650)], .45); lfo(.085, .4, g.gain); const g2 = noise('pink', [filt('bandpass', 1300, .5)], .08); lfo(.085, .07, g2.gain); }
    else if (kind === 'wind') { const f1 = filt('bandpass', 500, 1.2); noise('pink', [f1], 1.1); lfo(.06, 280, f1.frequency); const f2 = filt('bandpass', 950, 3), g = noise('pink', [f2], .3); lfo(.11, 400, f2.frequency); lfo(.05, .25, g.gain); }
    else if (kind === 'fire') {
      noise('brown', [filt('lowpass', 450)], .6);
      const cb = c.createBuffer(1, Math.floor(c.sampleRate * .008), c.sampleRate), cd = cb.getChannelData(0); for (let i = 0; i < cd.length; i++) cd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / cd.length, 3);
      const hp = filt('highpass', 1800); hp.connect(out);
      iv = setInterval(() => { if (Math.random() > .3) return; const s = c.createBufferSource(), g = c.createGain(); s.buffer = cb; g.gain.value = .05 + Math.random() * .35; s.playbackRate.value = .6 + Math.random(); s.connect(g).connect(hp); s.start(c.currentTime + Math.random() * .05); }, 70);
    }
    else if (kind === 'om') { [[136.1, .2], [272.2, .07], [204.15, .045], [408.3, .025]].forEach(([fq, v], i) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = fq; o.detune.value = i * 1.5; g.gain.value = v; o.connect(g).connect(out); o.start(); srcs.push(o); lfo(.06 + i * .025, v * .5, g.gain); }); }
    else noise('brown', [filt('lowpass', 900)], .6);
    amb.out = out;
    amb.stop = () => { const t2 = c.currentTime; out.gain.cancelScheduledValues(t2); out.gain.setValueAtTime(out.gain.value, t2); out.gain.linearRampToValueAtTime(0, t2 + .8); clearInterval(iv); setTimeout(() => { srcs.forEach(s => { try { s.stop(); } catch {} }); out.disconnect(); }, 900); };
  } catch {}
}
function ambStop() { if (amb.stop) { amb.stop(); amb.stop = null; amb.out = null; } }
function ambientCard() { // background sound, kept at the top of Focus
  const cur = D.settings.ambient || 'off';
  return `<div class="card amb-bar"><div class="row between"><b class="small">🎧 Background sound</b><label class="row amb-vol"><span class="small muted">Volume</span><input type="range" id="ambv" min="0.05" max="1" step="0.05" value="${D.settings.ambVol ?? .6}" aria-label="Background sound volume"></label></div>
    <div class="amb-chips">${Object.entries(AMBIENT).map(([id, [n, ic]]) => `<button class="chip" data-amb="${id}" aria-pressed="${cur === id}">${ic} ${n}</button>`).join('')}</div></div>`;
}
function bindAmbient() {
  $$('[data-amb]').forEach(b => b.onclick = () => { D.settings.ambient = b.dataset.amb; save(); ambStart(b.dataset.amb); $$('[data-amb]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $('#ambv') && ($('#ambv').oninput = e => { D.settings.ambVol = +e.target.value; save(); if (amb.out) amb.out.gain.setTargetAtTime(+e.target.value, ac().currentTime, .1); });
}
function meditateView() {
  const n = habitDays('meditation'), wk = D.med.filter(m => m.date >= addDays(todayKey(), -6)).reduce((a, m) => a + m.mins, 0);
  const guided = medSel.type === 'guided', G = GUIDED[medSel.guided], P = PATTERNS[medSel.pat], mins = guided ? G.mins : medSel.mins;
  const busy = timer.mode === 'med' && (timer.running || timer.left > 0);
  if (!busy && timer.mode === 'med') timer.mode = null;
  const showLeft = busy ? (timer.running ? timer.end - Date.now() : timer.left) : mins * 60000;
  $('#focusBody').innerHTML = `
    <div class="seg" role="group"><button data-mt="breath" aria-pressed="${!guided}">Breathing</button><button data-mt="guided" aria-pressed="${guided}">Guided</button></div>
    <div class="orb-stage"><div class="orb-ring"><div class="orb ${guided ? 'drift' : ''} ${busy && timer.running ? 'live' : ''}" id="orb"><div class="orb-text"><div class="phase" id="phase">${busy ? (timer.running ? (guided ? 'Listen' : 'Breathe') : 'Paused') : 'Ready'}</div><div class="count" id="cnt">${busy ? '' : mins + ' min'}</div></div></div></div></div>
    ${guided ? `<p class="cue" id="cue" aria-live="polite">${esc(busy && timer.cue >= 0 ? G.cues[timer.cue][1] : G.about)}</p>` : ''}
    <div class="timer-big" id="tleft">${pad(Math.floor(showLeft / 60000))}:${pad(Math.floor(showLeft / 1000) % 60)}</div>
    <div class="row" style="justify-content:center;gap:12px"><button class="btn accent" id="start" style="min-width:150px">${busy ? (timer.running ? 'Pause' : 'Resume') : 'Begin'}</button><button class="btn ghost" id="stop" ${busy ? '' : 'disabled'}>End</button></div>
    ${guided ? `<div class="card stack"><h3>Guided sessions</h3>${Object.entries(GUIDED).map(([id, g]) => `<button class="g-row" data-gs="${id}" aria-pressed="${medSel.guided === id}"><span class="emo">${g.icon}</span><span style="flex:1;min-width:0"><b>${esc(g.name)}</b><span class="small muted" style="display:block">${esc(g.about)} ${g.mins} min.</span></span></button>`).join('')}
      <div class="row between"><span>Read the guide aloud</span><label class="toggle"><input type="checkbox" id="voice" ${D.settings.voice !== false ? 'checked' : ''}><span></span></label></div></div>`
    : `<div class="card stack"><h3>Breathing pattern</h3><div class="row wrap">${Object.entries(PATTERNS).map(([id, p]) => `<button class="chip" data-pat="${id}" aria-pressed="${medSel.pat === id}">${p.name}</button>`).join('')}</div><p class="muted small" style="margin:0">${P.about}</p>
      <h3>Length</h3><div class="row wrap">${[3, 5, 10, 15, 20, 30].map(m => `<button class="chip" data-min="${m}" aria-pressed="${medSel.mins === m}">${m} min</button>`).join('')}</div>
      <h3>Bell during the session</h3><div class="row wrap">${[[0, 'Off'], [2, 'Every 2 min'], [5, 'Every 5 min']].map(([v, l]) => `<button class="chip" data-ib="${v}" aria-pressed="${medSel.ivBell === v}">${l}</button>`).join('')}</div></div>`}
    <div class="card journey">${journeyRing(n)}<div><b>Day ${n} of your 66-day journey</b><div class="small muted">New habits take about 66 days on average. Missing one day does not reset your progress. ${dur(wk)} this week.</div></div></div>`;
  $$('[data-mt]').forEach(b => b.onclick = () => { if (busy) return toast('End the session first'); medSel.type = b.dataset.mt; meditateView(); });
  $$('[data-pat]').forEach(b => b.onclick = () => { if (busy) return; medSel.pat = b.dataset.pat; meditateView(); });
  $$('[data-min]').forEach(b => b.onclick = () => { if (busy) return; medSel.mins = +b.dataset.min; meditateView(); });
  $$('[data-ib]').forEach(b => b.onclick = () => { if (busy) return; medSel.ivBell = +b.dataset.ib; meditateView(); });
  $$('[data-gs]').forEach(b => b.onclick = () => { if (busy) return toast('End the session first'); medSel.guided = b.dataset.gs; tick(); meditateView(); });
  $('#voice') && ($('#voice').onchange = e => { D.settings.voice = e.target.checked; save(); if (!e.target.checked) try { speechSynthesis.cancel(); } catch {} });
  $('#start').onclick = () => {
    if (timer.running) { // pause
      timer.running = false; timer.left = Math.max(1000, timer.end - Date.now()); clearInterval(timer.iv); clearTimeout(timer.breathT); ambStop(); try { speechSynthesis.cancel(); } catch {}
      $('#start').textContent = 'Resume'; $('#phase').textContent = 'Paused'; $('#orb').classList.remove('live'); return;
    }
    if (timer.mode !== 'med') { timer.left = 0; timer.total = 0; }
    bell(); timer.mode = 'med';
    if (!timer.left) { timer.total = mins * 60000; timer.left = timer.total; timer.cue = -1; timer.nextBell = medSel.ivBell * 60000; timer.sel = { type: medSel.type, id: guided ? medSel.guided : medSel.pat }; }
    timer.end = Date.now() + timer.left; timer.running = true;
    $('#start').textContent = 'Pause'; $('#stop').disabled = false; $('#orb').classList.add('live'); $('#cnt').textContent = '';
    if (D.settings.ambient && D.settings.ambient !== 'off') ambStart(D.settings.ambient);
    const steps = guided ? [] : P.steps, reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, ivMin = medSel.ivBell;
    const showCue = () => { // guided: show and read out every cue whose time has come (first one right away, so phones allow speech)
      const gone = timer.total - (timer.end - Date.now());
      while (timer.cue + 1 < G.cues.length && G.cues[timer.cue + 1][0] * 1000 <= gone) {
        timer.cue++; const txt = G.cues[timer.cue][1], c = $('#cue');
        if (c) { c.textContent = txt; c.classList.remove('in'); void c.offsetWidth; c.classList.add('in'); }
        speak(txt);
      }
    };
    if (guided) { $('#phase').textContent = 'Listen'; showCue(); }
    let si = 0;
    const breathe = () => {
      if (!timer.running || !steps.length) { if (!steps.length && !guided && $('#phase')) $('#phase').textContent = 'Breathe'; return; }
      const [label, sec, big] = steps[si % steps.length]; si++;
      const ph = $('#phase'), cn = $('#cnt'), orb = $('#orb'); let c = Math.ceil(sec);
      if (ph) ph.textContent = label; if (cn) cn.textContent = c; buzz(20);
      if (orb && !reduce) { orb.style.transitionDuration = sec + 's'; orb.style.transform = `scale(${big ? 1 : .62})`; }
      const t = setInterval(() => { c--; const e = $('#cnt'); if (c > 0 && e && timer.running) e.textContent = c; else clearInterval(t); }, 1000);
      timer.breathT = setTimeout(breathe, sec * 1000);
    };
    breathe();
    timer.iv = setInterval(() => {
      const left = timer.end - Date.now();
      if (left <= 0) { finishMed(); return; }
      if (guided) showCue();
      if (ivMin && timer.total - left >= timer.nextBell && left > 20000) { timer.nextBell += ivMin * 60000; chime(); }
      const el = $('#tleft'); if (el) el.textContent = pad(Math.floor(left / 60000)) + ':' + pad(Math.floor(left / 1000) % 60);
    }, 250);
  };
  $('#stop').onclick = () => finishMed(true);
}
function finishMed(early) {
  const left = timer.running ? timer.end - Date.now() : timer.left, spent = Math.round((timer.total - Math.max(0, left)) / 60000), sel = timer.sel || { type: 'breath', id: medSel.pat };
  stopTimers(); timer.left = 0; timer.total = 0; timer.mode = null; bell();
  if (spent >= 1) {
    D.med.push({ date: todayKey(), mins: spent, pat: sel.type === 'guided' ? 'g:' + sel.id : sel.id });
    const plan = buildDay(todayKey()), n = nowMin();
    const b = plan.blocks.filter(b => b.kind === 'meditation').sort((a, c) => Math.abs(a.start - n) - Math.abs(c.start - n))[0];
    if (b) { D.done[todayKey()] = D.done[todayKey()] || {}; D.done[todayKey()][b.key] = true; }
    save(); toast(`${spent} min logged${early ? '' : '. Well done'}`);
  } else toast('Session ended');
  if ($('#focusBody') && tab === 'focus' && focusMode === 'meditate') meditateView();
}
function studyView() {
  const subs = D.study.subjects; studySel.subj = studySel.subj && subs.find(s => s.id === studySel.subj) ? studySel.subj : subs[0] && subs[0].id;
  const wk = addDays(todayKey(), -6), per = subs.map(s => ({ s, m: D.study.log.filter(l => l.subj === s.id && l.date >= wk).reduce((a, l) => a + l.mins, 0) }));
  const busy = timer.running && timer.mode === 'study', left = busy ? timer.end - Date.now() : studySel.mins * 60000;
  $('#focusBody').innerHTML = `
    <div class="card stack" style="text-align:center"><div class="muted" id="sphase">${busy ? (timer.phase === 'focus' ? 'Focus' : 'Break: stand up, drink water') : 'Ready to focus'}</div><div class="timer-big" id="stleft">${pad(Math.floor(left / 60000))}:${pad(Math.floor(left / 1000) % 60)}</div>
      <div class="row" style="justify-content:center;gap:12px"><button class="btn accent" id="sgo" style="min-width:150px" ${busy ? 'disabled' : ''}>${busy ? 'Running' : 'Start focus'}</button><button class="btn ghost" id="sstop" ${busy ? '' : 'disabled'}>End</button></div></div>
    <div class="card stack"><h3>Subject</h3><div class="row wrap">${subs.map(s => `<button class="chip" data-subj="${s.id}" aria-pressed="${studySel.subj === s.id}"><span class="dot" style="background:${s.color};display:inline-block;margin-right:6px"></span>${esc(s.name)}</button>`).join('')}<button class="chip" id="addSub">+ Subject</button></div>
      <h3>Focus length</h3><div class="row wrap">${[15, 25, 45, 60, 90].map(m => `<button class="chip" data-sm="${m}" aria-pressed="${studySel.mins === m}">${m} min</button>`).join('')}</div>
      <h3>Break</h3><div class="row wrap">${[5, 10, 15].map(m => `<button class="chip" data-sb="${m}" aria-pressed="${studySel.brk === m}">${m} min</button>`).join('')}</div></div>
    <div class="card stack"><h3>This week</h3>${per.map(({ s, m }) => `<div class="list-row"><span class="dot" style="background:${s.color}"></span><span style="flex:1">${esc(s.name)}</span><b>${dur(m)}</b><button class="chip" data-delsub="${s.id}" aria-label="Remove ${esc(s.name)}">Remove</button></div>`).join('') || '<div class="empty">Add a subject to track your study time.</div>'}</div>`;
  $$('[data-subj]').forEach(b => b.onclick = () => { if (busy) return; studySel.subj = b.dataset.subj; studyView(); });
  $$('[data-sm]').forEach(b => b.onclick = () => { if (busy) return; studySel.mins = +b.dataset.sm; studyView(); });
  $$('[data-sb]').forEach(b => b.onclick = () => { studySel.brk = +b.dataset.sb; studyView(); });
  $$('[data-delsub]').forEach(b => b.onclick = () => { if (!confirm('Remove this subject? Its logged time is kept.')) return; D.study.subjects = subs.filter(s => s.id !== b.dataset.delsub); save(); studyView(); });
  $('#addSub').onclick = () => sheet(`<div class="stack"><h2>New subject</h2><label class="field"><span>Name</span><input type="text" id="sn" maxlength="40" placeholder="e.g. PRT573 IAM"></label><div class="swatches">${COLORS.map((c, i) => `<button style="background:${c}" data-c="${c}" aria-pressed="${i === 1}" aria-label="Colour ${i + 1}"></button>`).join('')}</div><button class="btn accent block" id="ok">Add subject</button></div>`, el => {
    let col = COLORS[1]; $$('[data-c]', el).forEach(b => b.onclick = () => { col = b.dataset.c; $$('[data-c]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    $('#ok', el).onclick = () => { const n = $('#sn', el).value.trim(); if (!n) return; D.study.subjects.push({ id: uid(), name: n, color: col }); save(); closeSheet(); studyView(); };
  });
  const run = (mins, phase) => {
    clearInterval(timer.iv);
    timer.mode = 'study'; timer.running = true; timer.total = mins * 60000; timer.end = Date.now() + timer.total; timer.phase = phase;
    const p = $('#sphase'); if (p) p.textContent = phase === 'focus' ? 'Focus' : 'Break: stand up, drink water';
    if ($('#sgo')) { $('#sgo').textContent = 'Running'; $('#sgo').disabled = true; $('#sstop').disabled = false; }
    if (phase === 'focus') { if (D.settings.ambient && D.settings.ambient !== 'off') ambStart(D.settings.ambient); } else ambStop();
    timer.iv = setInterval(() => {
      const l = timer.end - Date.now(), el = $('#stleft');
      if (l <= 0) {
        clearInterval(timer.iv); bell(); buzz([200, 100, 200]);
        if (phase === 'focus') { logStudy(mins); toast('Focus done. Take a break.'); run(studySel.brk, 'break'); }
        else { stopTimers(); timer.mode = null; toast('Break over'); if ($('#focusBody') && tab === 'focus' && focusMode === 'study') studyView(); }
        return;
      }
      if (el) el.textContent = pad(Math.floor(l / 60000)) + ':' + pad(Math.floor(l / 1000) % 60);
    }, 250);
  };
  $('#sgo').onclick = () => { if (!studySel.subj) return toast('Add a subject first'); bell(); run(studySel.mins, 'focus'); };
  $('#sstop').onclick = () => { if (timer.mode === 'study' && timer.phase === 'focus') { const m = Math.round((timer.total - (timer.end - Date.now())) / 60000); if (m >= 1) logStudy(m); } stopTimers(); timer.mode = null; studyView(); };
}
function logStudy(m) {
  D.study.log.push({ date: todayKey(), subj: studySel.subj, mins: m });
  const total = D.study.log.filter(l => l.date === todayKey()).reduce((a, l) => a + l.mins, 0);
  const plan = buildDay(todayKey()); let acc = 0; D.done[todayKey()] = D.done[todayKey()] || {};
  for (const b of plan.blocks.filter(b => b.kind === 'study')) { acc += b.end - b.start; if (total >= acc) D.done[todayKey()][b.key] = true; }
  save();
}

/* ================= GYM: weekly timetable, sets and rest timer ================= */
const GYM_TEMPLATES = {
  split: { name: 'Body-part split', about: 'Four days. Each muscle group once a week, trained hard.', plan: [
    ['Chest & triceps', [['Bench press', 4, '6–8'], ['Incline dumbbell press', 3, '8–10'], ['Cable fly', 3, '12'], ['Dips', 3, '8–12'], ['Rope pushdown', 3, '12']]],
    ['Back & biceps', [['Pull-ups', 4, '6–10'], ['Barbell row', 4, '8'], ['Lat pulldown', 3, '10–12'], ['Seated cable row', 3, '12'], ['Barbell curl', 3, '10'], ['Hammer curl', 3, '12']]],
    ['Shoulders & core', [['Overhead press', 4, '6–8'], ['Lateral raise', 4, '12–15'], ['Rear delt fly', 3, '15'], ['Shrugs', 3, '12'], ['Hanging leg raise', 3, '12'], ['Plank', 3, '45 s']]],
    ['Legs', [['Back squat', 4, '6–8'], ['Romanian deadlift', 3, '8–10'], ['Leg press', 3, '12'], ['Walking lunge', 3, '10 each'], ['Calf raise', 4, '15']]],
  ] },
  strength: { name: 'Strength and conditioning', about: 'Four days of heavy lifts, bodyweight work and running, for a strong, athletic build.', plan: [
    ['Lower strength', [['Back squat', 5, '5'], ['Romanian deadlift', 3, '8'], ['Bulgarian split squat', 3, '8 each'], ['Farmer carry', 4, '40 m'], ['Plank', 3, '60 s']]],
    ['Upper strength', [['Bench press', 5, '5'], ['Weighted pull-ups', 4, '5–6'], ['Overhead press', 3, '6–8'], ['Barbell row', 3, '8'], ['Push-ups', 3, 'max']]],
    ['Conditioning', [['Run intervals', 6, '400 m'], ['Burpees', 4, '12'], ['Kettlebell swing', 4, '15'], ['Mountain climbers', 3, '30 s'], ['Hanging leg raise', 3, '12']]],
    ['Full body power', [['Deadlift', 5, '3–5'], ['Push press', 4, '5'], ['Chin-ups', 4, '8'], ['Dips', 3, '10'], ['Hill sprints', 6, '20 s']]],
  ] },
  ppl: { name: 'Push, pull, legs', about: 'Three days. Simple, balanced and easy to fit around shifts.', plan: [
    ['Push', [['Bench press', 4, '6–8'], ['Overhead press', 3, '8'], ['Incline dumbbell press', 3, '10'], ['Lateral raise', 3, '15'], ['Rope pushdown', 3, '12']]],
    ['Pull', [['Deadlift', 3, '5'], ['Pull-ups', 4, '6–10'], ['Seated cable row', 3, '10'], ['Face pull', 3, '15'], ['Barbell curl', 3, '10']]],
    ['Legs', [['Back squat', 4, '6–8'], ['Leg press', 3, '10'], ['Leg curl', 3, '12'], ['Calf raise', 4, '15'], ['Hanging leg raise', 3, '12']]],
  ] },
  full: { name: 'Full body', about: 'Three short sessions. Good for busy weeks or when you are starting out.', plan: [
    ['Full body A', [['Goblet squat', 3, '10'], ['Push-ups', 3, '10–15'], ['Dumbbell row', 3, '10'], ['Plank', 3, '30 s']]],
    ['Full body B', [['Deadlift', 3, '6'], ['Overhead press', 3, '8'], ['Lat pulldown', 3, '10'], ['Walking lunge', 3, '10 each']]],
    ['Full body C', [['Leg press', 3, '12'], ['Dumbbell bench press', 3, '10'], ['Seated cable row', 3, '12'], ['Hanging knee raise', 3, '12']]],
  ] },
};
const GYM_EX = [...new Set([...Object.values(GYM_TEMPLATES).flatMap(t => t.plan.flatMap(p => p[1].map(e => e[0]))), 'Treadmill', 'Rowing machine', 'Cycling', 'Skipping', 'Hip thrust', 'Leg extension', 'Chest press machine', 'Arnold press', 'Preacher curl', 'Skull crusher', 'Cable crunch', 'Russian twist', 'Close-grip bench press', 'T-bar row', 'Upright row'])].sort();
const GYM_DAYS = { 3: [1, 3, 5], 4: [4, 5, 6, 0], 5: [1, 2, 4, 5, 6] };
const WEEK = [1, 2, 3, 4, 5, 6, 0];
let gymDay = null;
const rest = { iv: null, end: 0 };
const gymPlanDays = () => WEEK.filter(d => D.gym.plan[d] && D.gym.plan[d].ex.length);
function gymSync() { // keep the "Gym workout" routine on the same days as the gym week
  const days = gymPlanDays(); let c = D.cats.find(c => c.kind === 'gym');
  if (!c && days.length) { c = { id: uid(), name: 'Gym workout', icon: '🏋️', color: '#C8414B', mins: 60, anchor: 'afternoon', prio: 2, kind: 'gym', days, on: true, split: false, desc: 'Strength training at the gym' }; D.cats.push(c); toast('Gym added to your daily plan'); }
  if (c) c.days = days;
  save();
}
function gymLast(name, before) { // most recent finished sets of an exercise (matched by name)
  const n = name.trim().toLowerCase();
  for (const d of Object.keys(D.gym.log).filter(d => d < before).sort().reverse()) {
    const e = Object.values(D.gym.log[d]).find(e => e && e.name && e.name.toLowerCase() === n && e.sets.some(s => s.done));
    if (e) return { date: d, sets: e.sets.filter(s => s.done) };
  }
  return null;
}
function gymBest(name) { const n = name.toLowerCase(); let b = 0; for (const d in D.gym.log) for (const e of Object.values(D.gym.log[d])) if (e && e.name && e.name.toLowerCase() === n) for (const s of e.sets) if (s.done && +s.w > b) b = +s.w; return b; }
const setTxt = s => (s.w ? `${+s.w} kg × ` : '') + (s.r || '–');
function gymView() {
  const k = todayKey(), dow = new Date().getDay(); if (gymDay == null) gymDay = dow;
  const days = gymPlanDays();
  if (!days.length) {
    $('#focusBody').innerHTML = `<div class="card stack"><h3>Set up your gym week</h3><p class="muted small" style="margin:0">Pick a ready plan and change anything you like, or build your own day by day.</p>
      ${Object.entries(GYM_TEMPLATES).map(([id, t]) => `<button class="g-row" data-tpl="${id}"><span class="emo">🏋️</span><span style="flex:1;min-width:0"><b>${esc(t.name)}</b><span class="small muted" style="display:block">${esc(t.about)}</span></span><span class="muted">›</span></button>`).join('')}
      <button class="btn ghost block" id="gOwn">Build my own</button></div>`;
    $$('[data-tpl]').forEach(b => b.onclick = () => gymTemplateSheet(b.dataset.tpl));
    $('#gOwn').onclick = () => gymEditSheet(dow);
    return;
  }
  const P = D.gym.plan[gymDay] && D.gym.plan[gymDay].ex.length ? D.gym.plan[gymDay] : null, isToday = gymDay === dow, log = D.gym.log[k] || {};
  const doneSets = P ? P.ex.reduce((a, x) => a + ((log[x.id] || {}).sets || []).filter(s => s.done).length, 0) : 0, allSets = P ? P.ex.reduce((a, x) => a + Math.max(+x.sets, ((log[x.id] || {}).sets || []).length), 0) : 0;
  const next = (() => { for (let i = 1; i <= 7; i++) { const d = (dow + i) % 7; if (days.includes(d)) return `${DOWL[d]}, ${D.gym.plan[d].name}`; } return ''; })();
  $('#focusBody').innerHTML = `
    <div class="gym-week">${WEEK.map(d => { const on = D.gym.plan[d] && D.gym.plan[d].ex.length; return `<button class="gym-day ${on ? 'on' : ''} ${d === dow ? 'today' : ''}" data-gd="${d}" aria-pressed="${gymDay === d}"><b>${DOW[d]}</b><span>${on ? esc(D.gym.plan[d].name) : 'Rest'}</span></button>`; }).join('')}</div>
    ${P ? `<div class="card stack"><div class="row between"><div style="min-width:0"><h3>${esc(P.name)}</h3><div class="small muted">${isToday ? `${doneSets} of ${allSets} sets done` : `${DOWL[gymDay]}'s plan. You can log sets on the day.`}</div></div><button class="btn ghost sm" id="gEdit">Edit</button></div>
        ${isToday ? `<div class="book-bar"><i style="width:${allSets ? doneSets / allSets * 100 : 0}%;background:var(--accent)"></i></div>` : ''}</div>
      ${P.ex.map(x => { const e = log[x.id] || { sets: [] }, last = gymLast(x.name, k), best = gymBest(x.name), n = Math.max(+x.sets, e.sets.length);
        return `<div class="card stack ex-card"><div><b>${esc(x.name)}</b><div class="small muted">${x.sets} sets × ${esc(x.reps)}${best ? ` · best ${best} kg` : ''}</div>${last ? `<div class="small muted">Last time: ${last.sets.map(setTxt).join(', ')}</div>` : ''}</div>
        ${isToday ? `<div class="sets">${Array.from({ length: n }, (_, i) => { const s = e.sets[i] || {}, ls = last ? (last.sets[i] || last.sets[last.sets.length - 1]) : {};
          return `<div class="set-row ${s.done ? 'done' : ''}"><span class="set-n">${i + 1}</span><label class="set-in"><input type="number" inputmode="decimal" step="0.5" min="0" data-sw="${x.id}.${i}" value="${s.w ?? ''}" placeholder="${ls.w ?? ''}" aria-label="${esc(x.name)} set ${i + 1} weight"><span>kg</span></label><label class="set-in"><input type="text" inputmode="numeric" maxlength="6" data-sr="${x.id}.${i}" value="${esc(s.r ?? '')}" placeholder="${esc(ls.r || String(x.reps).split(/[–-]/).pop().replace(/\D.*$/, ''))}" aria-label="${esc(x.name)} set ${i + 1} reps"><span>reps</span></label><button class="check" role="checkbox" aria-checked="${!!s.done}" data-sd="${x.id}.${i}" aria-label="${esc(x.name)} set ${i + 1} done">${ICON.check}</button></div>`; }).join('')}</div>
          <button class="mini wide" data-addset="${x.id}" style="align-self:flex-start">+ Add a set</button>` : ''}</div>`; }).join('')}
      ${isToday ? '<button class="btn accent block" id="gDone">Finish workout</button>' : ''}`
    : `<div class="card stack" style="text-align:center"><div style="font-size:2.2rem">🛌</div><h3>${isToday ? 'Rest day today' : `${DOWL[gymDay]} is a rest day`}</h3><p class="muted small" style="margin:0">Muscles grow while you rest.${isToday && next ? ' Next workout: ' + esc(next) + '.' : ''}</p><button class="btn ghost" id="gEdit">Plan a workout for ${DOWL[gymDay]}</button></div>`}
    <div class="card stack"><h3>Rest between sets</h3><div class="row wrap">${[60, 90, 120, 180].map(s => `<button class="chip" data-rest="${s}" aria-pressed="${(D.gym.rest || 90) === s}">${s < 120 ? s + ' s' : s / 60 + ' min'}</button>`).join('')}</div><p class="small muted" style="margin:0">A rest timer starts when you tick a set. Heavy lifts need longer rest.</p>
      <div class="grid2"><button class="btn ghost" id="gWeek">Edit gym week</button><button class="btn ghost" id="gTpl">Start a new plan</button></div></div>`;
  $$('[data-gd]').forEach(b => b.onclick = () => { gymDay = +b.dataset.gd; tick(); gymView(); });
  $('#gEdit').onclick = () => gymEditSheet(gymDay);
  $('#gWeek').onclick = () => gymEditSheet(gymDay);
  $('#gTpl').onclick = gymPickSheet;
  $$('[data-rest]').forEach(b => b.onclick = () => { D.gym.rest = +b.dataset.rest; save(); gymView(); });
  if (!P || !isToday) return;
  const setAt = (id, i) => { const x = P.ex.find(x => x.id === id), L = (D.gym.log[k] = D.gym.log[k] || {}), e = (L[id] = L[id] || { name: x.name, sets: [] }); e.name = x.name; while (e.sets.length <= i) e.sets.push({}); return e.sets[i]; };
  $$('[data-sw]').forEach(inp => inp.onchange = () => { const [id, i] = inp.dataset.sw.split('.'); setAt(id, +i).w = inp.value === '' ? null : +inp.value; save(); });
  $$('[data-sr]').forEach(inp => inp.onchange = () => { const [id, i] = inp.dataset.sr.split('.'); setAt(id, +i).r = inp.value.trim(); save(); });
  $$('[data-sd]').forEach(b => b.onclick = () => {
    const [id, i] = b.dataset.sd.split('.'), s = setAt(id, +i), wi = $(`[data-sw="${id}.${i}"]`), ri = $(`[data-sr="${id}.${i}"]`);
    if (!s.done) { if (wi.value !== '') s.w = +wi.value; else if (wi.placeholder) s.w = +wi.placeholder; s.r = ri.value.trim() || ri.placeholder || ''; }
    s.done = !s.done; save();
    if (s.done) { buzz(15); tick(); restStart(); }
    const y = scrollY; gymView(); scrollTo(0, y);
  });
  $$('[data-addset]').forEach(b => b.onclick = () => { const x = P.ex.find(x => x.id === b.dataset.addset), e = (D.gym.log[k] || {})[x.id] || { sets: [] }; setAt(x.id, Math.max(+x.sets, e.sets.length)); save(); const y = scrollY; gymView(); scrollTo(0, y); });
  $('#gDone').onclick = () => {
    const L = D.gym.log[k] || {}, sets = Object.values(L).reduce((a, e) => a + e.sets.filter(s => s.done).length, 0);
    if (!sets && !confirm('No sets ticked yet. Finish anyway?')) return;
    const vol = Object.values(L).reduce((a, e) => a + e.sets.filter(s => s.done).reduce((b, s) => b + (+s.w || 0) * (parseInt(s.r) || 0), 0), 0);
    restStop(); markKind(k, 'gym'); save(); chime(); buzz([100, 60, 100]);
    toast(`Workout done: ${sets} sets${vol ? `, ${Math.round(vol).toLocaleString()} kg lifted` : ''}`);
  };
}
function restStart() {
  restStop(); rest.end = Date.now() + (D.gym.rest || 90) * 1000;
  const el = document.createElement('div'); el.className = 'rest-bar'; el.setAttribute('role', 'timer');
  el.innerHTML = `<span>Rest</span><b id="restT"></b><button class="mini wide" id="restAdd">+30 s</button><button class="mini wide" id="restSkip">Skip</button>`;
  document.body.appendChild(el);
  $('#restAdd').onclick = () => { rest.end += 30000; tick(); };
  $('#restSkip').onclick = restStop;
  const up = () => { const l = rest.end - Date.now(); if (l <= 0) { restStop(); chime(); buzz([200, 100, 200]); toast('Rest over. Next set.'); return; } const t = $('#restT'); if (t) t.textContent = Math.floor(l / 60000) + ':' + pad(Math.floor(l / 1000) % 60); };
  up(); rest.iv = setInterval(up, 250);
}
function restStop() { clearInterval(rest.iv); $$('.rest-bar').forEach(x => x.remove()); }
function gymPickSheet() {
  sheet(`<div class="stack"><h2>Choose a gym plan</h2><p class="muted small" style="margin:0">This replaces your current gym week. Your logged sets are kept.</p>
    ${Object.entries(GYM_TEMPLATES).map(([id, t]) => `<button class="g-row" data-tpl="${id}"><span class="emo">🏋️</span><span style="flex:1;min-width:0"><b>${esc(t.name)}</b><span class="small muted" style="display:block">${esc(t.about)}</span></span><span class="muted">›</span></button>`).join('')}
    <button class="btn ghost block" id="clr">Clear the week and build my own</button></div>`, el => {
    $$('[data-tpl]', el).forEach(b => b.onclick = () => { closeSheet(); gymTemplateSheet(b.dataset.tpl); });
    $('#clr', el).onclick = () => { if (!confirm('Clear every gym day?')) return; D.gym.plan = {}; gymSync(); closeSheet(); gymEditSheet(new Date().getDay()); };
  });
}
function gymTemplateSheet(id) {
  const t = GYM_TEMPLATES[id], n = t.plan.length; let days = [...(GYM_DAYS[n] || WEEK.slice(0, n))];
  sheet(`<div class="stack" data-nofocus><h2>${esc(t.name)}</h2><p class="muted small" style="margin:0">${esc(t.about)}</p>
    <div><span class="small muted">Pick ${n} training days</span><div class="days7" style="margin-top:6px">${WEEK.map(d => `<button data-td="${d}" aria-pressed="${days.includes(d)}">${DOW[d].slice(0, 2)}</button>`).join('')}</div></div>
    <div id="tplPrev" class="stack"></div>
    <button class="btn accent block" id="ok">Use this plan</button></div>`, el => {
    const prev = () => {
      const ord = WEEK.filter(d => days.includes(d));
      $('#tplPrev', el).innerHTML = t.plan.map(([nm, ex], i) => `<div class="tpl-day"><b>${ord[i] != null ? DOWL[ord[i]] : 'Pick a day'}: ${esc(nm)}</b><div class="small muted">${ex.map(e => esc(e[0])).join(', ')}</div></div>`).join('');
      $('#ok', el).disabled = ord.length !== n;
    };
    prev();
    $$('[data-td]', el).forEach(b => b.onclick = () => { const d = +b.dataset.td; days = days.includes(d) ? days.filter(x => x !== d) : days.length < n ? [...days, d] : [...days.slice(1), d]; $$('[data-td]', el).forEach(x => x.setAttribute('aria-pressed', days.includes(+x.dataset.td))); tick(); prev(); });
    $('#ok', el).onclick = () => {
      const ord = WEEK.filter(d => days.includes(d)); D.gym.plan = {};
      ord.forEach((d, i) => { const [nm, ex] = t.plan[i]; D.gym.plan[d] = { name: nm, ex: ex.map(([name, sets, reps]) => ({ id: uid(), name, sets, reps })) }; });
      gymSync(); closeSheet(); gymDay = null; toast('Your gym week is ready'); tab = 'focus'; focusMode = 'gym'; render(); scrollTo(0, 0);
    };
  });
}
function gymEditSheet(d0) {
  let d = d0;
  sheet(`<div class="stack" data-nofocus><h2>Gym week</h2><div class="days7" id="gdays"></div><div id="gbody" class="stack"></div>
    <datalist id="exList">${GYM_EX.map(n => `<option value="${esc(n)}">`).join('')}</datalist><button class="btn accent block" id="gok">Done</button></div>`, el => {
    const draw = () => {
      $('#gdays', el).innerHTML = WEEK.map(x => `<button data-ed="${x}" aria-pressed="${x === d}" class="${D.gym.plan[x] && D.gym.plan[x].ex.length ? 'has' : ''}">${DOW[x].slice(0, 2)}</button>`).join('');
      const P = D.gym.plan[d];
      $('#gbody', el).innerHTML = P ? `<label class="field"><span>${DOWL[d]}'s workout</span><input type="text" id="gn" value="${esc(P.name)}" maxlength="30" placeholder="e.g. Chest & triceps"></label>
        ${P.ex.length ? '<div class="ex-edit ex-head small muted"><span>Exercise</span><span>Sets</span><span></span><span>Reps</span><span></span><span></span></div>' : ''}
        ${P.ex.map((x, i) => `<div class="ex-edit"><input type="text" data-en="${i}" value="${esc(x.name)}" list="exList" aria-label="Exercise name"><input type="number" data-es="${i}" value="${x.sets}" min="1" max="12" aria-label="Sets"><span class="muted">×</span><input type="text" data-er="${i}" value="${esc(x.reps)}" maxlength="10" aria-label="Reps"><button class="mini" data-eu="${i}" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button><button class="mini" data-ex="${i}" aria-label="Remove ${esc(x.name)}">✕</button></div>`).join('')}
        <div class="row"><input type="text" id="newEx" list="exList" placeholder="Add an exercise" style="flex:1" aria-label="New exercise"><button class="btn ghost sm" id="addEx">Add</button></div>
        <div class="grid2"><button class="btn ghost" id="copyD">Copy to another day</button><button class="btn ghost" id="restD">Make it a rest day</button></div>`
        : `<p class="muted" style="margin:0">${DOWL[d]} is a rest day.</p><button class="btn ghost block" id="mkD">Plan a workout for ${DOWL[d]}</button>`;
      $$('[data-ed]', el).forEach(b => b.onclick = () => { d = +b.dataset.ed; tick(); draw(); });
      if (!P) { $('#mkD', el).onclick = () => { D.gym.plan[d] = { name: 'Workout', ex: [] }; save(); draw(); $('#gn', el).select(); }; return; }
      $('#gn', el).oninput = e => { P.name = e.target.value.trim() || 'Workout'; save(); };
      $$('[data-en]', el).forEach(i => i.onchange = () => { P.ex[+i.dataset.en].name = i.value.trim() || 'Exercise'; save(); });
      $$('[data-es]', el).forEach(i => i.onchange = () => { P.ex[+i.dataset.es].sets = Math.min(12, Math.max(1, +i.value || 3)); save(); });
      $$('[data-er]', el).forEach(i => i.onchange = () => { P.ex[+i.dataset.er].reps = i.value.trim() || '10'; save(); });
      $$('[data-eu]', el).forEach(b => b.onclick = () => { const i = +b.dataset.eu; [P.ex[i - 1], P.ex[i]] = [P.ex[i], P.ex[i - 1]]; save(); tick(); draw(); });
      $$('[data-ex]', el).forEach(b => b.onclick = () => { P.ex.splice(+b.dataset.ex, 1); save(); draw(); });
      const add = () => { const v = $('#newEx', el).value.trim(); if (!v) return $('#newEx', el).focus(); P.ex.push({ id: uid(), name: v, sets: 3, reps: '10' }); save(); tick(); draw(); $('#newEx', el).focus(); };
      $('#addEx', el).onclick = add; $('#newEx', el).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
      $('#restD', el).onclick = () => { if (P.ex.length && !confirm(`Clear ${DOWL[d]}'s workout?`)) return; delete D.gym.plan[d]; save(); draw(); };
      $('#copyD', el).onclick = () => sheet(`<div class="stack"><h2>Copy ${esc(P.name)} to</h2><div class="days7">${WEEK.filter(x => x !== d).map(x => `<button data-cp="${x}">${DOW[x].slice(0, 2)}</button>`).join('')}</div><p class="small muted" style="margin:0">This replaces whatever is planned on that day.</p></div>`, el2 => {
        $$('[data-cp]', el2).forEach(b => b.onclick = () => { const x = +b.dataset.cp; D.gym.plan[x] = { name: P.name, ex: P.ex.map(e => ({ ...e, id: uid() })) }; save(); toast(`Copied to ${DOWL[x]}`); closeOne(el2.parentElement); draw(); });
      }, null, true);
    };
    draw();
    $('#gok', el).onclick = closeSheet;
  }, () => { gymSync(); if (tab === 'focus' && focusMode === 'gym' && $('#focusBody')) gymView(); });
}

/* ================= quick log: meals and reading, right from Today ================= */
function recentMeals() {
  const seen = new Set(), out = [];
  for (const d of Object.keys(D.meals.log).sort().reverse()) for (const v of Object.values(D.meals.log[d])) {
    const t = String(v || '').trim(); if (t && t !== 'Ate' && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); out.push(t); if (out.length >= 6) return out; }
  }
  return out;
}
function mealLogSheet(k, b, after) {
  const dow = fromKey(k).getDay(), planned = (D.meals.plan[dow] || {})[b.meal] || '', cur = (D.meals.log[k] || {})[b.meal] || '', y = (D.meals.log[addDays(k, -1)] || {})[b.meal] || '';
  const chips = [...new Set([planned, y, ...recentMeals()].filter(x => x && x !== 'Ate'))].slice(0, 6), goal = D.settings.waterGoal;
  sheet(`<div class="stack"><div class="row"><span class="emo lg">${esc(b.icon)}</span><div><h2>${esc(b.name)}</h2><div class="muted">${fmt(b.start)}${planned ? ' · planned: ' + esc(planned) : ''}</div></div></div>
    <label class="field"><span>What did you eat?</span><input type="text" id="ml" value="${esc(cur === 'Ate' ? '' : cur || planned)}" maxlength="80" placeholder="e.g. Dal, rice and salad"></label>
    ${chips.length ? `<div class="row wrap">${chips.map(c => `<button class="chip" data-mc="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
    <div class="row between water-quick"><span>💧 Water today: <b id="wv">${D.meals.water[k] || 0}</b> of ${goal} glasses</span><button class="btn ghost sm" id="w1">+ 1 glass</button></div>
    <button class="btn accent block" id="ok">Save meal</button>
    ${cur ? '<button class="btn ghost block" id="clr">Clear this meal</button>' : ''}</div>`, el => {
    $$('[data-mc]', el).forEach(c => c.onclick = () => { $('#ml', el).value = c.dataset.mc; tick(); });
    $('#w1', el).onclick = () => { D.meals.water[k] = Math.min(goal * 2, (D.meals.water[k] || 0) + 1); $('#wv', el).textContent = D.meals.water[k]; buzz(8); tick(); save(); };
    $('#ok', el).onclick = () => { D.meals.log[k] = D.meals.log[k] || {}; D.meals.log[k][b.meal] = $('#ml', el).value.trim() || 'Ate'; D.done[k] = D.done[k] || {}; D.done[k][b.key] = true; save(); closeSheet(); toast('Meal saved'); after && after(); };
    $('#clr', el) && ($('#clr', el).onclick = () => { delete D.meals.log[k][b.meal]; if (D.done[k]) delete D.done[k][b.key]; save(); closeSheet(); after && after(); });
  });
}
function readLogSheet(k, b, after) {
  const books = () => D.books.filter(x => !x.pages || x.current < x.pages);
  let bk = books().find(x => x.id === D.lastBook) || books()[0];
  const today = D.readLog.filter(r => r.date === k).reduce((a, r) => a + r.pages, 0);
  sheet(`<div class="stack" data-nofocus><div class="row"><span class="emo lg">📖</span><div><h2>Reading</h2><div class="muted">${today ? today + ' pages so far today' : 'Nothing logged today yet'}</div></div></div><div id="rb" class="stack"></div></div>`, el => {
    const draw = () => {
      if (!bk) {
        $('#rb', el).innerHTML = `<p class="muted small" style="margin:0">Add the book you are reading now.</p><label class="field"><span>Title</span><input type="text" id="bt" maxlength="80"></label><label class="field"><span>Total pages</span><input type="number" id="bp" min="1" value="250"></label><button class="btn accent block" id="addb">Add book</button>`;
        $('#addb', el).onclick = () => { const t = $('#bt', el).value.trim(); if (!t) return $('#bt', el).focus(); bk = { id: uid(), title: t, author: '', pages: +$('#bp', el).value || 0, current: 0 }; D.books.push(bk); save(); draw(); };
        return;
      }
      const list = books();
      $('#rb', el).innerHTML = `${list.length > 1 ? `<div class="row wrap">${list.map(x => `<button class="chip" data-bk="${x.id}" aria-pressed="${x === bk}">${esc(x.title)}</button>`).join('')}</div>` : `<b>${esc(bk.title)}</b>`}
        <div><div class="book-bar"><i style="width:${bk.pages ? Math.min(100, bk.current / bk.pages * 100) : 0}%"></i></div><div class="small muted" style="margin-top:4px">On page ${bk.current}${bk.pages ? ' of ' + bk.pages : ''}</div></div>
        <div><span class="small muted">Pages you just read</span><div class="row wrap" style="margin-top:6px">${[5, 10, 20, 30, 50].map(n => `<button class="chip" data-pg="${n}">+${n}</button>`).join('')}</div></div>
        <label class="field"><span>Or type the page you are on</span><input type="number" id="pg" min="0" max="${bk.pages || 99999}" value="${bk.current}"></label>
        <button class="btn accent block" id="ok">Save reading</button>`;
      $$('[data-bk]', el).forEach(c => c.onclick = () => { bk = list.find(x => x.id === c.dataset.bk); draw(); });
      $$('[data-pg]', el).forEach(c => c.onclick = () => { const i = $('#pg', el); i.value = Math.min(bk.pages || 99999, (+i.value || 0) + +c.dataset.pg); tick(); });
      $('#ok', el).onclick = () => {
        const v = Math.max(0, +$('#pg', el).value || 0), diff = v - bk.current; bk.current = v; D.lastBook = bk.id;
        if (diff > 0) D.readLog.push({ date: k, pages: diff, book: bk.id });
        if (b) { D.done[k] = D.done[k] || {}; D.done[k][b.key] = true; } else if (diff > 0) markKind(k, 'reading');
        save(); closeSheet(); toast(diff > 0 ? `${diff} pages logged` : 'Reading saved'); after && after();
      };
    };
    draw();
  });
}

/* ================= PLAN YOUR DAY: priorities, extra tasks, skip for a day ================= */
const PRIO = { 1: { name: 'Must do', color: '#D64545', icon: '🔴' }, 2: { name: 'Should do', color: '#E8A33D', icon: '🟠' }, 3: { name: 'Nice to do', color: '#3F86D6', icon: '🔵' } }; // level 1 = most important
const PLAN_LENS = [15, 30, 45, 60, 90, 120, 180, 240];
function prioItems(k, plan) { // one row per task for the day, most important first
  const map = new Map(), dn = D.done[k] || {}, dp = D.dayplan[k];
  for (const b of plan.blocks) {
    if (b.free || b.fixed || b.kind === 'diet' || b.skipped) continue;
    const id = b.ptask ? 'p:' + b.ptask : b.cat ? 'c:' + b.cat : b.extra ? 'x:' + b.extra : null; if (!id) continue;
    const c = b.cat && D.cats.find(c => c.id === b.cat), t = b.ptask && dp && dp.tasks.find(t => t.id === b.ptask);
    if (!map.has(id)) map.set(id, { id, name: t ? t.name : c ? c.name : b.name, lv: t ? t.prio : c ? 4 - c.prio : 2, blocks: [], mins: 0 });
    const it = map.get(id); it.blocks.push(b); it.mins += b.end - b.start;
  }
  const items = [...map.values()].map(it => ({ ...it, start: Math.min(...it.blocks.map(b => b.start)), done: it.blocks.every(b => dn[b.key]) }));
  const out = (plan.unfit || []).map(t => ({ id: 'p:' + t.id, task: t.id, name: t.name, lv: t.prio, mins: t.mins, out: true }))
    .concat((plan.missing || []).map(cid => { const c = D.cats.find(c => c.id === cid); return c && { id: 'c:' + cid, name: c.name, lv: 4 - c.prio, mins: c.mins, out: true }; }).filter(Boolean));
  return items.concat(out.filter(o => !map.has(o.id))).sort((a, b) => a.lv - b.lv || (a.out ? 1 : 0) - (b.out ? 1 : 0) || (a.start || 0) - (b.start || 0));
}
let showDonePrio = false, showPast = false;
function nowInPlan(plan) { let n = nowMin(); if (n < plan.W - 120) n += 1440; return n; }
function planCard(k, plan, isToday) {
  const dp = D.dayplan[k], all = prioItems(k, plan), tk = addDays(todayKey(), 1), evening = new Date().getHours() >= 18, n = isToday ? nowInPlan(plan) : -1;
  const isPast = it => isToday && !it.out && it.blocks && Math.max(...it.blocks.map(b => b.end)) <= n;
  const open = all.filter(it => !it.done && !isPast(it)), closed = all.filter(it => it.done || isPast(it));
  const inPlan = all.filter(i => !i.out), nd = inPlan.filter(i => i.done).length, pct = inPlan.length ? nd / inPlan.length : 0;
  const tom = isToday && evening ? `<button class="btn ${D.dayplan[tk] ? 'ghost' : 'accent'} sm" data-plan="${tk}">🌙 ${D.dayplan[tk] ? "Change tomorrow's plan" : 'Plan tomorrow'}</button>` : '';
  const row = it => `<li class="prow ${it.done ? 'is-done' : ''} ${it.out ? 'is-out' : ''}" style="--c:${PRIO[it.lv].color}">
      <span class="ptime">${it.out ? '—' : fmt(it.start).replace(' ', '<small>') + '</small>'}</span>
      <div class="ptxt"><b>${esc(it.name)}</b><span class="small muted">${it.out ? `Doesn't fit · ${dur(it.mins)}` : `${fmt(it.start)} – ${fmt(Math.max(...it.blocks.map(b => b.end)))} · ${dur(it.mins)}${it.blocks.length > 1 ? ` in ${it.blocks.length} parts` : ''}`}</span></div>
      ${it.out ? (it.task ? `<button class="mini wide" data-pmove="${it.task}">Move to tomorrow</button>` : '<span class="small muted">Not today</span>') : `<button class="check" role="checkbox" aria-checked="${it.done}" data-pdone="${it.id}" aria-label="Mark ${esc(it.name)} done" style="--c:${PRIO[it.lv].color}">${ICON.check}</button>`}</li>`;
  const groups = [1, 2, 3].map(lv => { const its = open.filter(i => i.lv === lv); return its.length ? `<div class="pgroup" style="--c:${PRIO[lv].color}"><div class="pghead"><span class="pnum sm">${lv}</span>${PRIO[lv].name}<span class="pgcount">${its.length}</span></div><ol class="plist">${its.map(row).join('')}</ol></div>` : ''; }).join('');
  return `<div class="card plan-card stack">
    <div class="row between"><div class="pc-head"><svg class="pc-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" fill="none" stroke="var(--track)" stroke-width="4"/><circle cx="18" cy="18" r="15" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(94.2 * pct).toFixed(1)} 94.2" transform="rotate(-90 18 18)"/></svg><div><h3>${isToday ? "Today's priorities" : 'Priorities'}</h3><div class="small muted">${nd} of ${inPlan.length} done${open.length ? ` · ${open.length} to go` : ''}</div></div></div>
      <button class="btn ${dp ? 'ghost' : 'accent'} sm" data-plan="${k}">${dp ? 'Change plan' : '🗒️ Plan ' + (isToday ? 'your day' : 'this day')}</button></div>
    ${dp ? '' : `<p class="small muted" style="margin:0">Your daily tasks are already fitted around ${plan.shifts.length ? 'your shifts' : 'the day'}. Tap Plan to add extra tasks, skip some, or change what comes first.</p>`}
    ${groups || `<div class="pc-empty">${all.length ? '🎉 All done. Nice work.' : 'Nothing planned. Tap Plan to add tasks.'}</div>`}
    ${closed.length ? `<button class="pc-more" id="pcMore" aria-expanded="${showDonePrio}">${showDonePrio ? 'Hide' : 'Show'} done and earlier · ${closed.length}</button>${showDonePrio ? `<ol class="plist faded">${closed.map(row).join('')}</ol>` : ''}` : ''}
    ${tom ? `<div class="row">${tom}</div>` : ''}</div>`;
}
function bindPlanCard(k, plan) {
  $$('[data-plan]').forEach(b => b.onclick = () => planSheet(b.dataset.plan));
  $('#pcMore') && ($('#pcMore').onclick = () => { showDonePrio = !showDonePrio; renderToday(); });
  $$('[data-pdone]').forEach(b => b.onclick = () => {
    const it = prioItems(k, plan).find(i => i.id === b.dataset.pdone); if (!it) return;
    const dn = (D.done[k] = D.done[k] || {});
    if (it.done) { it.blocks.forEach(x => { delete dn[x.key]; }); save(); return renderToday(); }
    finishWithCheck(k, plan, it.blocks.filter(x => !dn[x.key]).map(x => x.key), it.name, Math.max(...it.blocks.map(x => x.end)), renderToday);
  });
  $$('[data-pmove]').forEach(b => b.onclick = () => taskToTomorrow(k, b.dataset.pmove));
}
function taskToTomorrow(k, id) {
  const dp = D.dayplan[k], t = dp && dp.tasks.find(t => t.id === id); if (!t) return;
  dp.tasks = dp.tasks.filter(x => x !== t); const nk = addDays(k, 1);
  D.dayplan[nk] = D.dayplan[nk] || { tasks: [], at: Date.now(), from: null };
  D.dayplan[nk].tasks.push({ id: uid(), name: t.name, icon: t.icon, mins: t.mins, prio: t.prio });
  save(); toast(`${t.name} moved to ${niceDate(nk)}`); renderToday();
}
function planSheet(k) {
  const isT = k === todayKey(), old = D.dayplan[k], dow = fromKey(k).getDay(), base = buildDay(k, { noPlan: true });
  const from = isT ? Math.max(base.W, Math.ceil(nowMin() / 5) * 5 + 10) : base.W;
  const busy = base.blocks.filter(b => (b.fixed || (b.kind === 'diet' && !b.inside)) && b.end > from).reduce((a, b) => a + b.end - Math.max(b.start, from), 0);
  const avail = Math.max(0, base.B - from - busy);
  let tasks = old ? old.tasks.map(t => ({ ...t })) : [];
  const skip = { ...(D.skip[k] || {}) };
  const daily = D.cats.filter(c => c.on && c.days.includes(dow) && c.kind !== 'diet').sort((a, b) => b.prio - a.prio);
  const dailyLeft = c => { if (!isT) return c.mins; const bl = base.blocks.filter(b => b.cat === c.id); return bl.length ? bl.filter(b => b.start >= from).reduce((a, b) => a + b.end - b.start, 0) : c.mins; };
  const carry = (() => { const yk = addDays(k, -1), yp = D.dayplan[yk]; if (!yp || !yp.tasks.length) return []; const pl = buildDay(yk), it = prioItems(yk, pl); return yp.tasks.filter(t => { const x = it.find(i => i.id === 'p:' + t.id); return !x || x.out || !x.done; }); })();
  const tv = x => x.travel != null && x.travel !== '' ? +x.travel : +D.settings.commute || 0;
  sheet(`<div class="stack" data-nofocus><h2>${isT ? 'Plan your day' : 'Plan ' + niceDate(k)}</h2>
    <div class="plan-sum"><div class="small">${base.shifts.length ? base.shifts.map(x => `<div><span class="dot" style="background:${x.color};display:inline-block;margin-right:6px"></span><b>${esc(x.jobName)}</b> ${fmt(x.start)}–${fmt(x.end)}${tv(x) ? ` <span class="muted">· ${tv(x)} min travel each way</span>` : ''}</div>`).join('') : '<b>Day off</b>'}</div>
      <div class="fitbar"><i id="fitI"></i></div><div class="small" id="fitT"></div></div>
    <div><h3>Every-day tasks</h3><p class="small muted" style="margin:2px 0 0">Tap one to skip it just for this day.</p></div><div id="pdaily" class="stack"></div>
    <div><h3>Extra tasks for this day</h3><p class="small muted" style="margin:2px 0 0">Tap the number to change priority and the time to change length.</p></div>
    <ol class="plist edit" id="ptl"></ol>
    <div class="grid2"><button class="btn ghost" id="ppick">＋ Pick from list</button><button class="btn ghost" id="ptype">Type a task</button></div>
    <div class="row" id="ptypeRow" hidden><input type="text" id="pnew" maxlength="50" placeholder="What do you need to do?" style="flex:1" aria-label="New task" enterkeyhint="done"><button class="btn ghost sm" id="padd">Add</button></div>
    ${carry.length ? `<button class="btn ghost block" id="pcarry">Bring over ${carry.length} unfinished from ${niceDate(addDays(k, -1))}</button>` : ''}
    <button class="btn accent block" id="pok">Make my plan</button>
    ${old ? '<button class="btn ghost block" id="pclr">Clear extra tasks and skips</button>' : ''}</div>`, el => {
    const draw = () => {
      $('#pdaily', el).innerHTML = daily.map(c => { const lv = 4 - c.prio, off = !!skip[c.id]; return `<button class="dt-row" data-dk="${c.id}" aria-pressed="${!off}" style="--c:${PRIO[lv].color}"><span class="pnum sm">${lv}</span><span class="dt-name">${c.icon} ${esc(c.name)}</span><span class="small muted">${dur(c.mins)}</span><span class="dt-state">${off ? 'Skip' : 'On'}</span></button>`; }).join('') || '<p class="muted small" style="margin:0">No daily tasks yet. Add them in You → Routine.</p>';
      $('#ptl', el).innerHTML = tasks.map((t, i) => `<li class="prow" style="--c:${PRIO[t.prio].color}"><button class="pnum" data-pp="${i}" aria-label="Priority ${t.prio}, ${PRIO[t.prio].name}. Tap to change">${t.prio}</button><div class="ptxt"><b>${t.icon ? t.icon + ' ' : ''}${esc(t.name)}</b><button class="ptime" data-pt="${i}">${t.start ? `🕒 ${fmt(toMin(t.start))} – ${fmt(toMin(t.start) + t.mins)}` : '✨ App picks the time'}</button></div><button class="mini wide plen" data-pl="${i}" aria-label="Length ${dur(t.mins)}. Tap to change">${dur(t.mins)}</button><button class="mini" data-px="${i}" aria-label="Remove ${esc(t.name)}">✕</button></li>`).join('') || '<li class="empty">None yet.</li>';
      const need = daily.filter(c => !skip[c.id]).reduce((a, c) => a + dailyLeft(c), 0) + tasks.reduce((a, t) => a + t.mins, 0), over = need > avail;
      $('#fitI', el).style.width = Math.min(100, avail ? need / avail * 100 : 100) + '%'; $('#fitI', el).classList.toggle('over', over);
      $('#fitT', el).textContent = `${dur(need)} of tasks · ${dur(avail)} free after work, travel and meals${isT ? ', from now' : ''}.` + (over ? ' Too much: the lowest priorities will not fit.' : '');
      $$('[data-dk]', el).forEach(b => b.onclick = () => { const id = b.dataset.dk; if (skip[id]) delete skip[id]; else skip[id] = true; tick(); draw(); });
      $$('[data-pp]', el).forEach(b => b.onclick = () => { const t = tasks[+b.dataset.pp]; t.prio = t.prio % 3 + 1; tick(); draw(); });
      $$('[data-pl]', el).forEach(b => b.onclick = () => { const t = tasks[+b.dataset.pl], i = PLAN_LENS.findIndex(v => v >= t.mins); t.mins = PLAN_LENS[(i + (PLAN_LENS[i] === t.mins ? 1 : 0)) % PLAN_LENS.length]; tick(); draw(); });
      $$('[data-px]', el).forEach(b => b.onclick = () => { tasks.splice(+b.dataset.px, 1); draw(); });
      $$('[data-pt]', el).forEach(b => b.onclick = () => whenSheet(tasks[+b.dataset.pt], draw));
    };
    const add = (name, mins = 60, prio = 2, icon = '') => { name = name.trim(); if (!name) return; tasks.push({ id: uid(), name, icon, mins, prio }); tick(); draw(); };
    $('#ppick', el).onclick = () => sheet(`<div class="stack" data-nofocus><h2>Pick tasks</h2><p class="muted small" style="margin:0">Tap to add to ${isT ? 'today' : niceDate(k)}. Tap again to remove.</p>
      <div class="lib-jump">${ROUTINE_LIB.map(([g], gi) => `<button class="chip" data-jump="${gi}">${g}</button>`).join('')}</div>
      ${ROUTINE_LIB.map(([g, items], gi) => `<div class="lib-group" id="pg${gi}"><h3>${g}</h3>${items.map(([n, ic, col, mins, anc, kind, desc, pr], i) => `<button class="lib-row lib-pick" style="--c:${PRIO[4 - pr].color}" data-pk="${gi}.${i}" aria-pressed="${tasks.some(t => t.name === n)}"><span class="lib-ico">${ic}</span><span class="lib-txt"><b>${esc(n)}</b><span class="small muted">${dur(mins)} · <span class="lvl-dot" style="background:${PRIO[4 - pr].color}"></span>${PRIO[4 - pr].name}</span></span><span class="lib-tick" aria-hidden="true">${ICON.check}</span></button>`).join('')}</div>`).join('')}
      <button class="btn accent block" id="pkDone">Done</button></div>`, el2 => {
      $$('[data-jump]', el2).forEach(b => b.onclick = () => $('#pg' + b.dataset.jump, el2).scrollIntoView({ behavior: 'smooth', block: 'start' }));
      $$('[data-pk]', el2).forEach(b => b.onclick = () => {
        const [gi, i] = b.dataset.pk.split('.').map(Number), [n, ic, , mins, , , , pr] = ROUTINE_LIB[gi][1][i];
        if (tasks.some(t => t.name === n)) { tasks = tasks.filter(t => t.name !== n); b.setAttribute('aria-pressed', 'false'); tick(); draw(); }
        else { add(n, mins, 4 - pr, ic); b.setAttribute('aria-pressed', 'true'); buzz(8); }
      });
      $('#pkDone', el2).onclick = () => closeOne(el2.parentElement);
    }, null, true);
    $('#ptype', el).onclick = () => { $('#ptypeRow', el).hidden = false; $('#pnew', el).focus(); };
    $('#padd', el).onclick = () => { add($('#pnew', el).value); $('#pnew', el).value = ''; $('#pnew', el).focus(); };
    $('#pnew', el).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#padd', el).click(); } };
    $('#pcarry', el) && ($('#pcarry', el).onclick = e => { carry.forEach(t => tasks.push({ id: uid(), name: t.name, icon: t.icon, mins: t.mins, prio: t.prio })); e.target.remove(); draw(); toast('Brought over'); });
    $('#pclr', el) && ($('#pclr', el).onclick = () => { if (!confirm("Clear this day's extra tasks and skips?")) return; delete D.dayplan[k]; for (const c of daily) if (D.skip[k]) delete D.skip[k][c.id]; save(); closeSheet(); renderToday(); });
    $('#pok', el).onclick = () => {
      if (old && isT) { const cur = buildDay(k), dn = D.done[k] || {}; for (const t of tasks) { const bl = cur.blocks.filter(b => b.ptask === t.id); if (!t.start && bl.some(b => dn[b.key] || b.start < from)) t.start = toHM(Math.min(...bl.map(b => b.start))); } }
      D.skip[k] = skip; D.dayplan[k] = { tasks, at: Date.now(), from: isT ? from : null }; save(); closeSheet();
      viewDay = isT ? null : k; editMode = false; tab = isT && tab !== 'day' ? 'today' : 'day'; render(); scrollTo(0, 0);
      const pl = buildDay(k), n = (pl.unfit || []).length + (pl.missing || []).length; buzz([20, 40, 20]); chime();
      toast(n ? `Planned. ${n} ${n > 1 ? "tasks don't" : "task doesn't"} fit` : (isT ? 'Your day is planned' : `${niceDate(k)} is planned`));
    };
    draw();
  });
}
function planNudge(k, n) { // morning and evening reminders to plan
  if (D.settings.planNudge === false) return;
  const seen = LS.get('dc:plnudge:' + U, ''), W0 = dayWindow(k).W, tk = addDays(k, 1);
  if (!D.dayplan[k] && n >= W0 + 15 && n < W0 + 240 && seen !== 'am' + k) { LS.set('dc:plnudge:' + U, 'am' + k); playSound(D.settings.remindSound); banner('🗒️ Plan your day', "Check today's priorities and add anything extra. Tap to plan.", () => planSheet(k)); }
  else if (!D.dayplan[tk] && n >= 1200 && n < 1380 && seen !== 'pm' + k) { LS.set('dc:plnudge:' + U, 'pm' + k); playSound(D.settings.remindSound); banner('🌙 Plan tomorrow', "See tomorrow's shifts and set your priorities. Tap to plan.", () => planSheet(tk)); }
}

/* ================= JOURNAL ================= */
function renderJournal() {
  const k = jDay || todayKey(), e = D.journal[k] || { mood: null, good: ['', '', ''], text: '' };
  const prompt = PROMPTS[(fromKey(k).getTime() / 864e5 | 0) % PROMPTS.length];
  const past = Object.keys(D.journal).filter(x => x !== k && (D.journal[x].text || D.journal[x].good.some(Boolean))).sort().reverse().slice(0, 14);
  const words = (e.text || '').trim().split(/\s+/).filter(Boolean).length;
  $('#main').innerHTML = topbar('Journal', niceDate(k)) + `
  <div class="stack" style="max-width:680px">
    <div class="row between"><button class="btn ghost sm" id="jp">‹ Day</button>${k !== todayKey() ? '<button class="btn ghost sm" id="jt">Today</button>' : ''}<button class="btn ghost sm" id="jn" ${k >= todayKey() ? 'disabled' : ''}>Day ›</button></div>
    <div class="card stack"><h3>How was today?</h3><div class="moods">${MOODS.map((m, i) => `<button class="mood" data-mood="${i}" aria-pressed="${e.mood === i}">${moodSvg(i)}${m[0]}</button>`).join('')}</div></div>
    <div class="card stack"><h3>Three good things</h3><p class="muted small" style="margin:0">Small is fine. A good coffee counts.</p>${[0, 1, 2].map(i => `<input type="text" data-good="${i}" value="${esc(e.good[i] || '')}" placeholder="${['Something that went well', 'Someone you are grateful for', 'Something you enjoyed'][i]}" aria-label="Good thing ${i + 1}">`).join('')}</div>
    <div class="card stack"><p class="prompt">${esc(prompt)}</p><textarea id="jt2" placeholder="Write freely. Nobody else sees this.">${esc(e.text)}</textarea><div class="row between small muted"><span id="wc">${words} words</span><span id="saved">Saves as you type</span></div></div>
    ${past.length ? `<div class="card stack"><h3>Earlier entries</h3>${past.map(p => { const x = D.journal[p]; return `<button class="list-row plain" data-open="${p}"><span style="width:30px;color:var(--accent)">${x.mood != null ? moodSvg(x.mood) : ''}</span><span style="flex:1"><b>${niceDate(p)}</b><br><span class="small muted">${esc((x.text || x.good.filter(Boolean).join(' · ')).slice(0, 90))}</span></span></button>`; }).join('')}</div>` : ''}
  </div>`;
  bindLock($('#main'));
  const put = () => { D.journal[k] = e; const any = e.mood != null || e.text || e.good.some(Boolean); if (any) markKind(k, 'journal'); save(); };
  $$('[data-mood]').forEach(b => b.onclick = () => { e.mood = +b.dataset.mood; put(); buzz(10); $$('[data-mood]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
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
  const tabsY = [['routine', 'Routine'], ['meals', 'Meals'], ['reading', 'Reading'], ['people', 'People'], ['progress', 'Progress'], ['account', 'Account']];
  $('#main').innerHTML = topbar('You', 'Make it yours') + `<div class="stack" style="max-width:760px">
    <div class="seg" role="group">${tabsY.map(([id, l]) => `<button data-yt="${id}" aria-pressed="${youTab === id}">${l}</button>`).join('')}</div><div id="ybody" class="stack"></div></div>`;
  bindLock($('#main'));
  $$('[data-yt]').forEach(b => b.onclick = () => { youTab = b.dataset.yt; renderYou(); });
  ({ meals: mealsView, reading: readingView, people: peopleView, progress: progressView, routine: routineView, account: accountView })[youTab]();
  bindTimeBtns($('#ybody'));
}
function mealsView() {
  const k = todayKey(), plan = buildDay(k), meals = plan.blocks.filter(b => b.kind === 'diet'), w = D.meals.water[k] || 0, goal = D.settings.waterGoal, dow = new Date().getDay();
  const pl = D.meals.plan[dow] || {};
  $('#ybody').innerHTML = `
    <div class="card stack"><h3>Today's meals</h3>${meals.length ? meals.map(b => `<div class="list-row"><span style="width:72px" class="small muted">${fmt(b.start)}</span><div style="flex:1"><b>${esc(b.name)}</b>${(D.meals.log[k] || {})[b.meal] && D.meals.log[k][b.meal] !== 'Ate' ? `<div class="small">Ate: ${esc(D.meals.log[k][b.meal])}</div>` : pl[b.meal] ? `<div class="small muted">${esc(pl[b.meal])}</div>` : ''}</div><button class="mini wide" data-mlog="${esc(b.key)}">Log</button><button class="check" style="--c:${b.color}" role="checkbox" aria-checked="${!!(D.done[k] || {})[b.key]}" data-mk="${esc(b.key)}" aria-label="Ate ${esc(b.name)}">${ICON.check}</button></div>`).join('') : '<div class="empty">Meals are off. Turn them on in Routine.</div>'}
      ${plan.kind === 'night' ? '<div class="note">Night shift tip: eat your main meal before the shift and keep it light between midnight and 6 am.</div>' : ''}</div>
    <div class="card stack"><div class="row between"><h3>Water</h3><span class="muted">${w} of ${goal} glasses</span></div><div class="water">${Array.from({ length: goal }, (_, i) => `<button data-w="${i + 1}" aria-pressed="${i < w}" aria-label="${i + 1} glasses"></button>`).join('')}</div></div>
    <div class="card stack"><h3>Weekly menu</h3><p class="muted small" style="margin:0">Plan what you eat each day. It shows on your timeline.</p>
      <div class="row wrap">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button class="chip" data-md="${d}" aria-pressed="${d === (mealsView.d ?? dow)}">${DOW[d]}</button>`).join('')}</div>
      ${(() => { const d = mealsView.d ?? dow, p = D.meals.plan[d] || {}; return ['Meal 1 (first meal)', 'Meal 2', 'Meal 3 (last meal)'].map((l, i) => `<label class="field"><span>${l}</span><input type="text" data-mp="${i}" value="${esc(p[i + 1] || '')}" placeholder="${['Oats, banana, eggs', 'Dal, rice, vegetables', 'Chicken curry, roti, salad'][i]}"></label>`).join(''); })()}</div>`;
  $$('[data-mk]').forEach(b => b.onclick = () => { D.done[k] = D.done[k] || {}; D.done[k][b.dataset.mk] = !D.done[k][b.dataset.mk]; save(); mealsView(); });
  $$('[data-mlog]').forEach(x => x.onclick = () => mealLogSheet(k, meals.find(b => b.key === x.dataset.mlog), mealsView));
  $$('[data-w]').forEach(b => b.onclick = () => { const n = +b.dataset.w; D.meals.water[k] = (w === n ? n - 1 : n); buzz(8); save(); mealsView(); });
  $$('[data-md]').forEach(b => b.onclick = () => { mealsView.d = +b.dataset.md; mealsView(); });
  $$('[data-mp]').forEach(i => i.onchange = () => { const d = mealsView.d ?? dow; D.meals.plan[d] = D.meals.plan[d] || {}; D.meals.plan[d][+i.dataset.mp + 1] = i.value; save(); toast('Menu saved'); });
}
function readingView() {
  const k = todayKey(), today = D.readLog.filter(r => r.date === k).reduce((a, r) => a + r.pages, 0);
  const days = Array.from({ length: 7 }, (_, i) => addDays(k, i - 6)), per = days.map(d => D.readLog.filter(r => r.date === d).reduce((a, r) => a + r.pages, 0)), mx = Math.max(10, ...per);
  $('#ybody').innerHTML = `
    <div class="card stack"><div class="row between"><h3>${today} pages today</h3><span class="muted small">${per.reduce((a, b) => a + b, 0)} this week</span></div>
      <div class="bars">${per.map((p, i) => `<div><i style="height:${p / mx * 100}%;background:#B98A5A"></i>${DOW[fromKey(days[i]).getDay()][0]}</div>`).join('')}</div></div>
    <div class="card stack"><h3>Books</h3>${D.books.map(b => `<div class="list-row" style="flex-wrap:wrap"><div style="flex:1;min-width:170px"><b>${esc(b.title)}</b> <span class="muted small">${esc(b.author || '')}</span><div class="book-bar"><i style="width:${b.pages ? Math.min(100, b.current / b.pages * 100) : 0}%"></i></div><div class="small muted">Page ${b.current} of ${b.pages || '?'}</div></div>
      <button class="btn ghost sm" data-log="${b.id}">Log pages</button><button class="chip" data-delb="${b.id}">Remove</button></div>`).join('') || '<div class="empty">Add the book you are reading now.</div>'}
      <button class="btn ghost block" id="addB">Add a book</button></div>`;
  $('#addB').onclick = () => sheet(`<div class="stack"><h2>New book</h2><label class="field"><span>Title</span><input type="text" id="bt" maxlength="80"></label><label class="field"><span>Author</span><input type="text" id="ba" maxlength="60"></label><label class="field"><span>Total pages</span><input type="number" id="bp" min="1" value="250"></label><button class="btn accent block" id="ok">Add book</button></div>`, el => {
    $('#ok', el).onclick = () => { const t = $('#bt', el).value.trim(); if (!t) return; D.books.push({ id: uid(), title: t, author: $('#ba', el).value.trim(), pages: +$('#bp', el).value || 0, current: 0 }); save(); closeSheet(); readingView(); };
  });
  $$('[data-log]').forEach(b => b.onclick = () => { D.lastBook = b.dataset.log; readLogSheet(k, null, readingView); });
  $$('[data-delb]').forEach(b => b.onclick = () => { if (confirm('Remove this book?')) { D.books = D.books.filter(x => x.id !== b.dataset.delb); save(); readingView(); } });
}
const EVERY = [[1, 'day'], [2, '2 days'], [3, '3 days'], [7, 'week'], [14, '2 weeks'], [30, 'month']];
const everyTxt = v => (EVERY.find(e => e[0] === +v) || [0, v + ' days'])[1];
const telOf = p => String(p.phone || '').replace(/[^\d+]/g, '');
function nextBday(p, from = todayKey()) { // days until the next birthday (0 = today)
  if (!p.bday) return null;
  const [m, d] = p.bday.split('-').map(Number), t = fromKey(from);
  let n = new Date(t.getFullYear(), m - 1, d); if (n < t) n = new Date(t.getFullYear() + 1, m - 1, d);
  return Math.round((n - t) / 864e5);
}
const bdayTxt = p => { const [m, d] = p.bday.split('-').map(Number); return `${d} ${MON[m - 1]}`; };
const bdaysSoon = (k, within) => D.people.filter(p => p.bday && nextBday(p, k) <= within);
function contactBtns(p) {
  const t = telOf(p); if (!t) return '';
  return `<a class="mini wide ct" href="tel:${t}" data-ctp="${p.id}">📞 Call</a><a class="mini wide ct" href="sms:${t}" data-ctp="${p.id}">💬 Text</a>${p.wa ? `<a class="mini wide ct" href="https://wa.me/${t.replace(/^\+/, '')}" target="_blank" rel="noopener" data-ctp="${p.id}">WhatsApp</a>` : ''}`;
}
function contacted(id) { const p = D.people.find(p => p.id === id); if (!p) return; p.last = todayKey(); markKind(todayKey(), 'comm'); save(); }
function bindContact(root, after) { $$('[data-ctp]', root).forEach(a => a.addEventListener('click', e => { e.stopPropagation(); contacted(a.dataset.ctp); setTimeout(() => after && after(), 400); })); }
function peopleView() {
  const t = todayKey(), bd = D.people.filter(p => p.bday && nextBday(p) <= 30).sort((a, b) => nextBday(a) - nextBday(b));
  $('#ybody').innerHTML = `
    ${bd.length ? `<div class="card stack"><h3>Birthdays coming up</h3>${bd.map(p => { const n = nextBday(p); return `<div class="person"><div class="row"><span class="emo">🎂</span><div style="flex:1;min-width:0"><b>${esc(p.name)}</b><div class="small muted">${n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`}, ${bdayTxt(p)}</div></div></div>${n <= 1 && telOf(p) ? `<div class="ct-row">${contactBtns(p)}</div>` : ''}</div>`; }).join('')}</div>` : ''}
    <div class="card stack"><h3>Stay in touch</h3><p class="muted small" style="margin:0">Add a phone number to call or text in one tap. Dincharya lists who is due in your calls block.</p>
    ${D.people.map(p => { const due = !p.last || addDays(p.last, +p.every) <= t; return `<div class="person"><button class="person-main" data-ep="${p.id}"><span class="avatar sm" style="--av:${avatarColor(p.name)}">${esc(p.name[0].toUpperCase())}</span><span style="flex:1;min-width:0"><b>${esc(p.name)}</b> ${due ? '<span class="due">Due</span>' : ''}<span class="small muted" style="display:block">Every ${everyTxt(p.every)}${p.last ? ', last ' + niceDate(p.last) : ''}${p.bday ? ' · 🎂 ' + bdayTxt(p) : ''}${p.note ? ' · ' + esc(p.note) : ''}</span></span><span class="muted">›</span></button>
      <div class="ct-row">${contactBtns(p)}<button class="mini wide" data-ct="${p.id}" ${p.last === t ? 'disabled' : ''}>${p.last === t ? 'Done today' : 'Mark done'}</button></div></div>`; }).join('') || '<div class="empty">Add someone you want to keep in touch with.</div>'}
    <button class="btn ghost block" id="addP">Add a person</button></div>`;
  $('#addP').onclick = () => personSheet(null);
  $$('[data-ep]').forEach(b => b.onclick = () => personSheet(D.people.find(p => p.id === b.dataset.ep)));
  $$('[data-ct]').forEach(b => b.onclick = () => { contacted(b.dataset.ct); peopleView(); toast('Logged'); });
  bindContact($('#ybody'), () => tab === 'you' && youTab === 'people' && peopleView());
}
function personSheet(p) {
  const isNew = !p; p = p ? { ...p } : { id: uid(), name: '', every: 7, last: null, note: '', phone: '', bday: '', wa: false };
  const [bm, bdd] = p.bday ? p.bday.split('-').map(Number) : [0, 0];
  sheet(`<div class="stack"><h2>${isNew ? 'New person' : esc(p.name)}</h2>
    <label class="field"><span>Name</span><input type="text" id="pn" maxlength="40" value="${esc(p.name)}"></label>
    <label class="field"><span>Phone (optional)</span><input type="tel" id="pph" maxlength="20" value="${esc(p.phone || '')}" placeholder="+61 4xx xxx xxx" autocomplete="off"></label>
    <div class="row between"><span>They use WhatsApp</span><label class="toggle"><input type="checkbox" id="pwa" ${p.wa ? 'checked' : ''}><span></span></label></div>
    <div><span class="small muted">Birthday (optional)</span><div class="grid2" style="margin-top:6px"><select id="pbd" aria-label="Birthday day"><option value="0">Day</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${bdd === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select><select id="pbm" aria-label="Birthday month"><option value="0">Month</option>${MON.map((m, i) => `<option value="${i + 1}" ${bm === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></div></div>
    <label class="field"><span>Reach out every</span><select id="pe">${EVERY.map(([v, l]) => `<option value="${v}" ${+p.every === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="field"><span>Note (optional)</span><input type="text" id="pnote" maxlength="60" value="${esc(p.note || '')}" placeholder="e.g. video call on Sunday"></label>
    <button class="btn accent block" id="ok">${isNew ? 'Add person' : 'Save'}</button>
    ${isNew ? '' : '<button class="btn danger block" id="del">Remove person</button>'}</div>`, el => {
    $('#ok', el).onclick = () => {
      const n = $('#pn', el).value.trim(); if (!n) return $('#pn', el).focus();
      const d = +$('#pbd', el).value, m = +$('#pbm', el).value;
      Object.assign(p, { name: n, phone: $('#pph', el).value.trim(), wa: $('#pwa', el).checked, every: +$('#pe', el).value, note: $('#pnote', el).value.trim(), bday: d && m ? pad(m) + '-' + pad(d) : '' });
      const i = D.people.findIndex(x => x.id === p.id); if (i >= 0) D.people[i] = p; else D.people.push(p);
      save(); closeSheet(); toast(isNew ? 'Person added' : 'Saved'); peopleView();
    };
    $('#del', el) && ($('#del', el).onclick = () => { if (!confirm(`Remove ${p.name}?`)) return; D.people = D.people.filter(x => x.id !== p.id); save(); closeSheet(); peopleView(); });
  });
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
    <div class="card stack"><h3>Streaks</h3><p class="small muted" style="margin:0">A streak continues if you miss a single day.</p>${D.cats.filter(c => c.on).map(c => `<div class="list-row"><span class="emo">${c.icon}</span><span style="flex:1">${esc(c.name)}</span><b>${catStreak(c)} days</b></div>`).join('')}</div>`;
}
function routineView() {
  const s = D.settings;
  $('#ybody').innerHTML = `
    <div class="card stack"><h3>😴 Sleep</h3><div class="grid2">
      <label class="field"><span>Sleep each night</span><select id="sh">${[6, 6.5, 7, 7.5, 8, 8.5, 9].map(h => `<option value="${h}" ${+s.sleepHours === h ? 'selected' : ''}>${h} hours</option>`).join('')}</select></label>
      <label class="field"><span>Wake-up on days off</span>${timeBtn('wk', s.wake, 'aria-label="Wake-up time"')}</label></div>
      <p class="small muted" style="margin:0">On work days the app moves bedtime and wake-up to fit your shifts. Tap Sleep on the Day page to change one night.</p></div>
    <div class="card stack"><h3>Your daily tasks</h3><p class="muted small" style="margin:0">Every day, work, travel and meals go in first. These tasks then fill your free time, must-dos first. Tap the number to change priority, the time to change length, or the name for more.</p>
      <div class="prio-key small">${[3, 2, 1].map(p => `<span><i style="background:${levelOf(p).color}">${levelOf(p).n}</i>${levelOf(p).name}</span>`).join('')}</div>
      ${[...D.cats].sort((a, b) => b.prio - a.prio).map(c => `<div class="rt-row" style="opacity:${c.on ? 1 : .5}"><button class="pnum" data-rp="${c.id}" style="--c:${levelOf(c.prio).color}" aria-label="${esc(c.name)}: ${levelOf(c.prio).name}. Tap to change">${levelOf(c.prio).n}</button><button class="rt-main" data-cat="${c.id}"><span class="emo">${c.icon}</span><span style="flex:1;min-width:0"><b>${esc(c.name)}</b><span class="small muted" style="display:block">${c.anchor === 'meal' ? 'Spread through the day' : ANCHORS[c.anchor]}${c.days.length < 7 ? ` · ${c.days.length} days a week` : ''}${c.on ? '' : ' · off'}</span></span></button><button class="mini wide plen" data-rl="${c.id}" aria-label="Length ${dur(c.mins)}. Tap to change">${c.kind === 'diet' ? c.mins + ' min each' : dur(c.mins)}</button></div>`).join('')}
      <button class="btn accent block" id="addCat">Add daily tasks</button></div>
    <div class="card stack"><h3>Work and water</h3><div class="grid2">
      <label class="field"><span>Travel to work (min)</span><input type="number" id="cm" min="0" max="120" value="${s.commute}"></label>
      <label class="field"><span>Get ready (min)</span><input type="number" id="rd" min="0" max="90" value="${s.ready}"></label>
      <label class="field"><span>Water goal (glasses)</span><input type="number" id="wg" min="1" max="16" value="${s.waterGoal}"></label></div>
      <div class="row between"><span>Keep food light midnight–6 am</span><label class="toggle"><input type="checkbox" id="an" ${s.avoidNight ? 'checked' : ''}><span></span></label></div>
      <div class="grid2"><button class="btn ghost" id="toJobs">Jobs & shift types</button><button class="btn ghost" id="toRem">Reminders</button></div></div>
    <div class="card stack"><h3>Look</h3><div class="seg" role="group">${[['auto', 'Follow the sun'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button data-th="${v}" aria-pressed="${s.theme === v}">${l}</button>`).join('')}</div>
      <div class="swatches">${ACCENTS.map(c => `<button style="background:${c}" data-ac="${c}" aria-pressed="${s.accent === c}" aria-label="Accent colour"></button>`).join('')}</div></div>`;
  const num = (id, key, f = Number) => $(id).onchange = () => { s[key] = f($(id).value); save(); toast('Saved'); };
  num('#sh', 'sleepHours', v => Math.min(10, Math.max(5, +v || 7.5))); num('#cm', 'commute'); num('#rd', 'ready'); num('#wg', 'waterGoal', v => Math.min(16, Math.max(1, +v || 8)));
  $('#wk').addEventListener('change', () => { s.wake = $('#wk').dataset.time; save(); toast('Saved'); });
  $('#an').onchange = () => { s.avoidNight = $('#an').checked; save(); };
  $('#toJobs').onclick = jobsSheet; $('#toRem').onclick = remindSheet;
  $$('[data-th]').forEach(b => b.onclick = () => { s.theme = b.dataset.th; save(); applyTheme(); routineView(); });
  $$('[data-ac]').forEach(b => b.onclick = () => { s.accent = b.dataset.ac; save(); applyTheme(); routineView(); });
  $$('[data-cat]').forEach(b => b.onclick = () => catSheet(D.cats.find(c => c.id === b.dataset.cat)));
  $('#addCat').onclick = () => libSheet(routineView);
  $$('[data-rp]').forEach(b => b.onclick = () => { const c = D.cats.find(c => c.id === b.dataset.rp); c.prio = c.prio === 3 ? 2 : c.prio === 2 ? 1 : 3; save(); tick(); routineView(); });
  $$('[data-rl]').forEach(b => b.onclick = () => { const c = D.cats.find(c => c.id === b.dataset.rl), i = TASK_LENS.findIndex(v => v >= c.mins); c.mins = TASK_LENS[(i + (TASK_LENS[i] === c.mins ? 1 : 0)) % TASK_LENS.length]; if (c.mins > 60 && c.kind !== 'gym') c.split = true; save(); tick(); routineView(); });
}
function catSheet(c) {
  const isNew = !c; c = c ? JSON.parse(JSON.stringify(c)) : { id: uid(), name: '', icon: '⭐', color: autoColor(), mins: 20, anchor: 'any', prio: 2, kind: 'custom', days: [0, 1, 2, 3, 4, 5, 6], on: true, split: false };
  sheet(`<div class="stack" data-nofocus><h2>${isNew ? 'New routine' : 'Edit routine'}</h2>
    <label class="field sugg-wrap"><span>Name</span><input type="text" id="cn" value="${esc(c.name)}" maxlength="40" placeholder="Start typing, e.g. Gym, Prayer, Walk" autocomplete="off"><ul class="sugg" id="csg" hidden></ul></label>
    <div><span class="small muted">Icon</span>${iconStrip(c.icon, 'cic')}</div>
    <label class="field"><span>What it's for (optional)</span><input type="text" id="cd" value="${esc(c.desc || '')}" maxlength="80" placeholder="e.g. Slow breathing to help me sleep"></label>
    ${c.kind === 'diet' ? '' : `<div><span class="small muted">Who sets the time?</span><div class="seg when-seg" role="group" style="margin-top:6px"><button data-cw="at" aria-pressed="${c.anchor === 'at'}">🕒 I'll pick</button><button data-cw="fit" aria-pressed="${c.anchor !== 'at'}">✨ Fit it in for me</button></div></div>
    <div class="grid2" id="cwAt" ${c.anchor === 'at' ? '' : 'hidden'}><label class="field"><span>Starts</span>${timeBtn('cs', c.at || '07:00', 'aria-label="Routine starts"')}</label><label class="field"><span>Ends</span>${timeBtn('ce', toHM(toMin(c.at || '07:00') + c.mins), 'aria-label="Routine ends"')}</label></div>`}
    <div class="grid2" id="cwFit" ${c.anchor === 'at' ? 'hidden' : ''}><label class="field"><span>${c.kind === 'diet' ? 'Minutes per meal' : 'Minutes'}</span><input type="number" id="cmn" min="5" max="480" step="5" value="${c.mins}"></label>
    ${c.kind === 'diet' ? '<span></span>' : `<label class="field"><span>Part of the day</span><select id="ca">${Object.entries(ANCHORS).filter(([v]) => v !== 'at').map(([v, l]) => `<option value="${v}" ${c.anchor === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`}</div>
    ${c.kind === 'diet' ? '' : `<label class="field"><span>Type (links the routine to a screen)</span><select id="ck">${Object.entries(KINDS).filter(([v]) => v !== 'diet').map(([v, l]) => `<option value="${v}" ${c.kind === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`}
    <div><span class="small muted">Priority when time is short</span><div class="seg" role="group" style="margin-top:6px">${[[3, '1 Must do'], [2, '2 Should do'], [1, '3 Nice to do']].map(([v, l]) => `<button data-pr="${v}" aria-pressed="${c.prio === v}">${l}</button>`).join('')}</div></div>
    <div><span class="small muted">Days</span><div class="days7" style="margin-top:6px">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button data-dd="${d}" aria-pressed="${c.days.includes(d)}">${DOW[d].slice(0, 2)}</button>`).join('')}</div></div>
    ${c.kind === 'diet' ? '' : `<div class="row between"><span>Split long sessions into parts</span><label class="toggle"><input type="checkbox" id="csp" ${c.split ? 'checked' : ''}><span></span></label></div>`}
    <div class="row between"><span>Routine is on</span><label class="toggle"><input type="checkbox" id="con" ${c.on ? 'checked' : ''}><span></span></label></div>
    <button class="btn accent block" id="ok">${isNew ? 'Add routine' : 'Save routine'}</button>
    ${isNew || c.kind === 'diet' ? '' : '<button class="btn danger block" id="del">Delete routine</button>'}</div>`, el => {
    $$('[data-pr]', el).forEach(b => b.onclick = () => { c.prio = +b.dataset.pr; $$('[data-pr]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    $$('[data-dd]', el).forEach(b => b.onclick = () => { const d = +b.dataset.dd; c.days = c.days.includes(d) ? c.days.filter(x => x !== d) : [...c.days, d]; b.setAttribute('aria-pressed', c.days.includes(d)); });
    let cw = c.anchor === 'at' ? 'at' : 'fit';
    const clen = () => (((toMin($('#ce', el).dataset.time) - toMin($('#cs', el).dataset.time)) % 1440 + 1440) % 1440) || 5;
    $$('[data-cw]', el).forEach(b => b.onclick = () => { cw = b.dataset.cw; $$('[data-cw]', el).forEach(y => y.setAttribute('aria-pressed', y === b)); $('#cwAt', el).hidden = cw !== 'at'; $('#cwFit', el).hidden = cw === 'at'; tick(); });
    $('#cs', el) && $('#cs', el).addEventListener('change', async () => { const def = toHM(toMin($('#cs', el).dataset.time) + (+$('#cmn', el).value || c.mins)), v = await pickTime(def, 'Routine ends'), b = $('#ce', el); b.dataset.time = v || def; b.textContent = fmt(toMin(v || def)); $('#cmn', el).value = clen(); });
    $('#ce', el) && $('#ce', el).addEventListener('change', () => { $('#cmn', el).value = clen(); });
    bindIcons(el, 'cic', ic => { c.icon = ic; });
    bindSuggest($('#cn', el), $('#csg', el), ([, ic, mins, pr]) => {
      c.icon = ic; c.prio = pr; $('#cmn', el).value = mins; if ($('#ce', el)) { const b = $('#ce', el), v = toHM(toMin($('#cs', el).dataset.time) + mins); b.dataset.time = v; b.textContent = fmt(toMin(v)); } $$('[data-pr]', el).forEach(x => x.setAttribute('aria-pressed', +x.dataset.pr === pr));
      const strip = $('#cic', el); if (!$(`[data-icon="${ic}"]`, strip)) { strip.insertAdjacentHTML('afterbegin', `<button type="button" role="radio" data-icon="${ic}">${ic}</button>`); bindIcons(el, 'cic', i => { c.icon = i; }); }
      $$('[data-icon]', strip).forEach(b => b.setAttribute('aria-checked', b.dataset.icon === ic)); $(`[data-icon="${ic}"]`, strip).scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    });
    $('#ok', el).onclick = () => {
      c.name = $('#cn', el).value.trim() || 'My routine'; c.desc = $('#cd', el).value.trim();  c.mins = Math.max(5, +$('#cmn', el).value || 20);
      if ($('#ca', el)) { if (cw === 'at') { c.anchor = 'at'; c.at = $('#cs', el).dataset.time; c.mins = clen(); } else { c.anchor = $('#ca', el).value; } } if ($('#ck', el)) c.kind = $('#ck', el).value; if ($('#csp', el)) c.split = $('#csp', el).checked; c.on = $('#con', el).checked;
      const i = D.cats.findIndex(x => x.id === c.id); if (i >= 0) D.cats[i] = c; else D.cats.push(c);
      save(); closeSheet(); toast(isNew ? 'Routine added' : 'Routine saved'); render();
    };
    $('#del', el) && ($('#del', el).onclick = () => { if (!confirm(`Delete "${c.name}"?`)) return; D.cats = D.cats.filter(x => x.id !== c.id); save(); closeSheet(); render(); });
  });
}
async function accountView() {
  const rec = users()[U], bio = await bioSupported(), rem = LS.get('dc:remember', null);
  $('#ybody').innerHTML = `
    <div class="card stack"><h3>Language</h3>${langPicker()}<a class="small" href="https://github.com/manishkat/dincharya/issues/new?title=${encodeURIComponent('Translation (' + LANG + '): ')}" target="_blank" rel="noopener">Suggest a better word</a></div>
    <div class="card stack"><div class="row"><span class="avatar" style="--av:${avatarColor(U)}">${esc(U[0].toUpperCase())}</span><div><b>${esc(U)}</b><div class="small muted">Profile created ${new Date(rec.created).toLocaleDateString()}</div></div></div>
      <div class="note small">Your profile and plans are stored only on this device and browser. Nothing is sent to a server. Use a backup file to move to another device.</div></div>
    <div class="card stack"><h3>Signing in</h3>
      <div class="row between"><span>Keep me signed in on this device</span><label class="toggle"><input type="checkbox" id="remT" ${rem && rem.u === U ? 'checked' : ''}><span></span></label></div>
      ${rec.bio ? `<div class="row between"><span>Ask for face or fingerprint when I open the app</span><label class="toggle"><input type="checkbox" id="fo" ${D.settings.faceOnOpen ? 'checked' : ''}><span></span></label></div>` : ''}
      <label class="field"><span>Lock after I stop using it</span><select id="lk">${[[0, 'Never'], [2, 'After 2 minutes'], [5, 'After 5 minutes'], [10, 'After 10 minutes'], [30, 'After 30 minutes']].map(([v, l]) => `<option value="${v}" ${D.settings.lockMins === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div class="card stack"><h3>Face or fingerprint unlock</h3>
      ${rec.bio ? '<p class="muted small" style="margin:0">On for this device.</p><button class="btn ghost block" id="bioOff">Turn off</button>' : bio ? '<button class="face-btn light" id="bioOn">' + ICON.face + '<span><b>Turn on face or fingerprint unlock</b></span></button>' : '<p class="muted small" style="margin:0">Not available in this browser. Try it on your phone, or in a browser with Windows Hello or Touch ID.</p>'}</div>
    <div class="card stack"><h3>Change password</h3><input type="password" id="op" placeholder="Current password" autocomplete="current-password"><input type="password" id="np" placeholder="New password (8+ characters)" autocomplete="new-password"><div class="err" id="perr" style="color:var(--rhodo)"></div><button class="btn ghost block" id="chpw">Change password</button></div>
    <div class="card stack"><h3>Backup</h3><p class="small muted" style="margin:0">The backup includes your login, so you can restore it on another phone or browser from the sign-in screen.</p><div class="grid2"><button class="btn ghost" id="exp">Download backup</button><label class="btn ghost" style="cursor:pointer">Restore backup<input type="file" id="imp" accept="application/json,.json" hidden></label></div></div>
    <button class="btn ghost block" id="lockNow">Lock now</button>
    <div class="grid2"><button class="btn block" id="out">Sign out</button><button class="btn danger block" id="delAcc">Delete profile</button></div>`;
  $('#remT').onchange = e => { if (e.target.checked) LS.set('dc:remember', { u: U, until: Date.now() + REMEMBER_DAYS * 864e5 }); else LS.del('dc:remember'); toast('Saved'); };
  $('#fo') && ($('#fo').onchange = e => { D.settings.faceOnOpen = e.target.checked; save(); });
  $('#bioOn') && ($('#bioOn').onclick = async () => { try { const info = await bioRegister(U); const all = users(); all[U].bio = info; saveUsers(all); toast('Unlock is on'); accountView(); } catch (e) { toast('Could not turn on: ' + (e.message || e.name)); } });
  $('#bioOff') && ($('#bioOff').onclick = () => { const all = users(); delete all[U].bio; saveUsers(all); toast('Unlock is off'); accountView(); });
  $('#lk').onchange = () => { D.settings.lockMins = +$('#lk').value; save(); toast('Saved'); };
  $('#chpw').onclick = async () => {
    const all = users(), r = all[U];
    if (!safeEq(await hashPw($('#op').value, r.salt, r.iter), r.hash)) return $('#perr').textContent = 'Current password is wrong.';
    if ($('#np').value.length < 8) return $('#perr').textContent = 'New password needs at least 8 characters.';
    r.salt = b64(rand(16)); r.iter = 210000; r.hash = await hashPw($('#np').value, r.salt, r.iter); saveUsers(all); $('#perr').textContent = ''; $('#op').value = $('#np').value = ''; toast('Password changed');
  };
  $('#exp').onclick = () => { const acc = { ...users()[U] }; delete acc.bio; delete acc.fails; delete acc.lockUntil; const blob = new Blob([JSON.stringify({ app: 'dincharya', v: 2, user: U, account: acc, data: D }, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `dincharya-${U}-${todayKey()}.json`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  $('#imp').onchange = async e => { try { const j = JSON.parse(await e.target.files[0].text()); if (j.app !== 'dincharya' || !j.data) throw 0; if (!confirm('Replace this profile\'s plans with the backup?')) return; D = migrate(j.data); save(); toast('Backup restored'); render(); } catch { toast('That file is not a Dincharya backup'); } };
  $('#out').onclick = () => lock(true); $('#lockNow').onclick = () => lock(false);
  $('#delAcc').onclick = () => { if (!confirm(`Delete profile "${U}" and all its plans from this device? This cannot be undone.`)) return; const all = users(); delete all[U]; saveUsers(all); LS.del('dc:data:' + U); LS.del('dc:remember'); U = null; D = null; sessionStorage.removeItem('dc:session'); render(); };
}

/* ================= boot ================= */
function boot() {
  const s = JSON.parse(sessionStorage.getItem('dc:session') || 'null'), rem = LS.get('dc:remember', null), all = users();
  if (s && all[s.u]) startSession(s.u);
  else if (rem && all[rem.u] && rem.until > Date.now()) {
    const data = LS.get('dc:data:' + rem.u, {});
    const wantsFace = all[rem.u].bio && (!data.settings || data.settings.faceOnOpen !== false);
    if (wantsFace) return renderAuth(rem.u, { autoBio: true });
    startSession(rem.u, true);
  }
  render();
  setInterval(() => { if (U && D && D.onboarded && (tab === 'today' || tab === 'day') && !$('.scrim') && !editMode && !document.hidden) { applyTheme(); renderToday(); } }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reminderCheck(); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();

/* keep the app from zooming on phones: no pinch, no double-tap zoom */
['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
