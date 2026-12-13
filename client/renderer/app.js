// Coms – client logic (UI, chat, WebRTC)
'use strict';

/* ============================================================
 * Utilities
 * ============================================================ */
const $ = (sel, root = document) => root.querySelector(sel);

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const SLASH = '<line x1="3" y1="3" x2="21" y2="21" stroke="#e5484d" stroke-width="2.4" stroke-linecap="round"/>';
const P = {
  mic: 'M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z',
  headphones: 'M12 3a9 9 0 0 0-9 9v6a3 3 0 0 0 3 3h2v-8H5v-1a7 7 0 0 1 14 0v1h-3v8h2a3 3 0 0 0 3-3v-6a9 9 0 0 0-9-9z',
  block: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 0 1 6.3 12.9L7.1 5.7A8 8 0 0 1 12 4zM4 12c0-1.8.6-3.5 1.7-4.9l11.2 11.2A8 8 0 0 1 4 12z',
  shield: 'M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5l-8-3zm0 2.2 6 2.2V11c0 3.9-2.5 7.6-6 8.8-3.5-1.2-6-4.9-6-8.8V6.4l6-2.2z',
  bell: 'M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22zm7-6V11a7 7 0 0 0-5.5-6.84V3.5a1.5 1.5 0 0 0-3 0v.66A7 7 0 0 0 5 11v5l-2 2v1h18v-1l-2-2z',
  'bell-off': 'M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22zm7-6V11a7 7 0 0 0-5.5-6.84V3.5a1.5 1.5 0 0 0-3 0v.66a6.9 6.9 0 0 0-2.4 1.1L19 16.1V16zM3.3 2.3 2 3.6l3.3 3.3A7 7 0 0 0 5 9v7l-2 2v1h14.4l3 3 1.3-1.3L3.3 2.3z',
  gear: 'M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3h-4l-.3 2.9a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L4.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1L11 21h4l.3-2.9a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5L19.4 13zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
  phone: 'M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1L6.6 10.8z',
  screen: 'M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-6v2h3v2H7v-2h3v-2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm0 2v11h16V5H4zm8 2 4 4h-3v3h-2v-3H8l4-4z',
  camera: 'M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z',
  speaker: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z',
  users: 'M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 2c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4zm8 0c-.3 0-.7 0-1.1.1A4.2 4.2 0 0 1 17 17v2h7v-2c0-2.7-5.3-4-8-4z',
  fullscreen: 'M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z',
  chat: 'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2z',
  plus: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 9h4v2h-4v4h-2v-4H7v-2h4V7h2v4z',
  download: 'M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm-1 7V3.5L18.5 9H13z'
};
function icon(name, opts = {}) {
  let inner;
  if (name === 'hangup') inner = `<path transform="rotate(135 12 12)" d="${P.phone}"/>`;
  else if (name === 'disconnect') inner = `<path transform="rotate(135 12 12)" d="${P.phone}"/>`;
  else inner = `<path d="${P[name.replace(/-off$/, '')]}"/>`;
  if (name.endsWith('-off') || opts.off) inner += SLASH;
  return `<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd">${inner}</svg>`;
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
}
function avatar(user, size = 'md', withStatus = false) {
  const a = h('div', { class: `avatar ${size}`, style: { background: user?.color || '#0f9b8e' }, dataset: { speakId: user?.id || '' } }, initials(user?.name));
  if (withStatus) {
    const st = user?.id === S.me ? myStatus() : user?.status || 'online';
    a.append(h('span', { class: `status-dot st-${st}`, title: STATUS[st]?.label || '' }));
  }
  return a;
}

function toast(text, type = '') {
  const t = h('div', { class: `toast ${type}` }, text);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 4000);
}

function fmtTime(ts) {
  const d = new Date(ts);
  const now = new Date();
  const hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Today at ${hm}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday at ${hm}`;
  return `${d.toLocaleDateString('en-GB')} ${hm}`;
}
function fmtShort(ts) {
  return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function formatText(text) {
  let s = escapeHtml(text);
  const codes = [];
  s = s.replace(/`([^`\n]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = s.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  s = s.replace(/(^|\s)(@[\p{L}\p{N}_.-]+)/gu, '$1<span class="mention">$2</span>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
  return s;
}

/* ============================================================
 * Settings
 * ============================================================ */
const DEFAULT_SETTINGS = {
  name: '',
  server: location.protocol.startsWith('http') ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}` : 'ws://localhost:3000',
  password: '',
  micId: '',
  speakerId: '',
  camId: '',
  noiseSuppression: true,
  echoCancellation: true,
  turnUrl: '',
  turnUser: '',
  turnPass: '',
  volumes: {},
  localMutes: {},
  // Secret key generated once: proves to the server that the name is yours
  // (needed for direct messages).
  identity: '',
  notify: 'all', // all | mentions | off
  notifySound: true,
  status: 'online', // online | away | dnd
  notifyMuteUntil: 0, // 0 = active, -1 = until turned back on, otherwise a timestamp
  mutedChats: {} // conversation id -> until when (-1 = forever)
};
function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('coms-settings') || '{}') };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
function saveSettings() {
  localStorage.setItem('coms-settings', JSON.stringify(S.settings));
}

const QUALITIES = {
  '720p30': { label: '720p · 30 FPS', w: 1280, h: 720, fps: 30, bitrate: 2_500_000 },
  '1080p30': { label: '1080p · 30 FPS', w: 1920, h: 1080, fps: 30, bitrate: 4_500_000 },
  '1080p60': { label: '1080p · 60 FPS', w: 1920, h: 1080, fps: 60, bitrate: 7_000_000 },
  '1440p30': { label: '1440p · 30 FPS', w: 2560, h: 1440, fps: 30, bitrate: 8_000_000 }
};

/* ============================================================
 * State
 * ============================================================ */
const S = {
  settings: loadSettings(),
  ws: null,
  connected: false,
  welcomed: false,
  manualClose: false,
  reconnectTimer: null,
  me: null,
  serverName: 'Coms',
  textChannels: [],
  voiceChannels: [],
  history: {},
  users: new Map(),
  currentText: null,
  view: 'chat',
  unread: new Set(),
  showMembers: true,

  room: null,
  peers: new Map(),
  micStream: null,
  camStream: null,
  screenStream: null,
  shareBitrate: 4_500_000,
  muted: false,
  deafened: false,
  speaking: new Set(),
  focusKey: null,

  verified: false,
  dms: new Map(), // lowercase name -> { name, messages }

  incoming: null, // {room, from, fromName, close, timer}
  outgoing: new Map() // userId -> timer
};

const isElectron = !!window.coms?.isElectron;

/* ============================================================
 * Sounds (generated with WebAudio, no files)
 * ============================================================ */
let audioCtx = null;
function ctx() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    // Windows/a game can suspend the sound: we start it again right away
    const c = audioCtx;
    c.onstatechange = () => {
      if (c === audioCtx && c.state === 'suspended') c.resume().catch(() => {});
    };
  }
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}
function beep(freqs, dur = 0.09, vol = 0.12, type = 'sine') {
  try {
    const c = ctx();
    let t = c.currentTime;
    for (const f of freqs) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type;
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(c.destination);
      o.start(t);
      o.stop(t + dur + 0.02);
      t += dur * 0.9;
    }
  } catch {}
}
const sounds = {
  join: () => beep([523, 784], 0.12),
  leave: () => beep([784, 523], 0.12),
  mute: () => beep([440], 0.07, 0.08),
  unmute: () => beep([660], 0.07, 0.08),
  message: () => beep([880], 0.06, 0.05)
};
let ringTimer = null;
function startRing(kind) {
  stopRing();
  const play = kind === 'incoming' ? () => beep([660, 880, 660, 880], 0.18, 0.15, 'triangle') : () => beep([440, 440], 0.4, 0.06);
  play();
  ringTimer = setInterval(play, kind === 'incoming' ? 2000 : 3000);
}
function stopRing() {
  clearInterval(ringTimer);
  ringTimer = null;
}

/* ============================================================
 * Server connection
 * ============================================================ */
function normalizeUrl(u) {
  u = String(u || '').trim();
  if (!/^wss?:\/\//i.test(u)) {
    if (/^https:\/\//i.test(u)) u = 'wss://' + u.slice(8);
    else if (/^http:\/\//i.test(u)) u = 'ws://' + u.slice(7);
    else u = 'ws://' + u;
  }
  return u;
}

function send(msg) {
  if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(msg));
}

function connect() {
  clearTimeout(S.reconnectTimer);
  S.manualClose = false;
  let ws;
  try {
    ws = new WebSocket(normalizeUrl(S.settings.server));
  } catch (e) {
    loginError('The server address is not valid.');
    return;
  }
  S.ws = ws;
  ws.onopen = () => {
    ws.send(JSON.stringify({ t: 'hello', name: S.settings.name, password: S.settings.password, identity: myIdentity(), status: myStatus() }));
  };
  ws.onmessage = (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    onMessage(msg);
  };
  ws.onclose = () => {
    if (S.ws !== ws) return;
    S.connected = false;
    if (S.room) {
      // We go back into the same call when the connection returns
      S.rejoinRoom = S.manualClose ? null : S.room;
      leaveCall(false, true);
    }
    closeIncoming();
    if (S.manualClose) return;
    if (!S.welcomed) {
      loginError('Could not connect to the server. Check the address and that the server is running.');
      showLogin();
      return;
    }
    $('#conn-banner').classList.remove('hidden');
    // The first attempt quickly (a short drop), then every 3 seconds
    S.reconnectTimer = setTimeout(connect, S.retried ? 3000 : 500);
    S.retried = true;
  };
}

function disconnect() {
  S.manualClose = true;
  S.rejoinRoom = null;
  S.welcomed = false;
  if (S.room) leaveCall();
  try {
    S.ws?.close();
  } catch {}
  S.ws = null;
}

function onMessage(msg) {
  switch (msg.t) {
    case 'welcome': {
      S.welcomed = true;
      S.connected = true;
      S.me = msg.id;
      S.fileToken = msg.fileToken || null;
      S.maxFileMB = msg.maxFileMB || 0;
      S.serverName = msg.serverName || 'Coms';
      S.textChannels = msg.textChannels;
      S.voiceChannels = msg.voiceChannels;
      S.history = msg.history || {};
      S.verified = !!msg.verified;
      S.admin = !!msg.admin;
      S.adminState = null;
      S.members = msg.members || [];
      S.dms = new Map();
      for (const d of msg.dms || []) S.dms.set(nameKey(d.with), { name: d.with, messages: d.messages || [] });
      S.users = new Map(msg.users.map((u) => [u.id, u]));
      if (!S.currentText || !chatExists(S.currentText)) S.currentText = S.textChannels[0]?.id;
      initRead();
      $('#conn-banner').classList.add('hidden');
      hideLogin();
      renderAll();
      updateUnreadUI();
      sendMedia();
      S.retried = false;
      if (S.rejoinRoom) {
        const room = S.rejoinRoom;
        S.rejoinRoom = null;
        if (room.startsWith('dm-') || S.voiceChannels.some((c) => c.id === room)) {
          joinVoice(room).then(() => toast('The connection came back: you are in the call again.'));
        }
      }
      break;
    }
    case 'auth-failed':
      S.manualClose = true;
      S.welcomed = false;
      loginError(msg.message || 'Sign-in failed.');
      showLogin();
      break;
    case 'users': {
      S.users = new Map(msg.users.map((u) => [u.id, u]));
      renderSidebar();
      renderMembers();
      renderCall();
      break;
    }
    case 'chat': {
      const list = (S.history[msg.channel] = S.history[msg.channel] || []);
      list.push(msg.msg);
      if (msg.channel === S.currentText && S.view === 'chat') appendMessage(msg.msg, list[list.length - 2]);
      onIncomingMessage(msg.channel, msg.msg);
      break;
    }
    case 'dm': {
      const k = nameKey(msg.with);
      if (!S.dms.has(k)) S.dms.set(k, { name: msg.with, messages: [] });
      const list = S.dms.get(k).messages;
      list.push(msg.msg);
      const id = 'dm:' + k;
      if (id === S.currentText && S.view === 'chat') appendMessage(msg.msg, list[list.length - 2]);
      onIncomingMessage(id, msg.msg);
      if (isMine(msg.msg)) markRead(id);
      break;
    }
    case 'channels': {
      S.textChannels = msg.textChannels;
      S.voiceChannels = msg.voiceChannels;
      for (const c of S.textChannels) S.history[c.id] = S.history[c.id] || [];
      if (!chatExists(S.currentText)) {
        S.currentText = S.textChannels[0]?.id;
        if (S.view === 'chat') renderMessages();
      }
      renderSidebar();
      renderHeader();
      renderMembers();
      break;
    }
    case 'files-expired': {
      const ids = new Set(msg.ids || []);
      for (const list of allChatLists()) for (const m of list) if (m.file && ids.has(m.file.id)) m.file.expired = true;
      for (const id of ids) {
        blobCache.get(id)?.then((u) => URL.revokeObjectURL(u)).catch(() => {});
        blobCache.delete(id);
      }
      if (S.view === 'chat') renderMessages();
      break;
    }
    case 'room-joined': {
      if (S.room && S.room !== msg.room) closeAllPeers();
      S.room = msg.room;
      for (const id of msg.peers) getPeer(id); // we open the connections to those already present
      sounds.join();
      setView('call');
      sendMedia();
      renderAll();
      break;
    }
    case 'peer-joined': {
      if (msg.room !== S.room) return;
      sounds.join();
      if (S.outgoing.has(msg.id)) {
        clearTimeout(S.outgoing.get(msg.id));
        S.outgoing.delete(msg.id);
      }
      updateRinging();
      break;
    }
    case 'peer-left': {
      if (msg.room !== S.room) return;
      closePeer(msg.id);
      sounds.leave();
      renderCall();
      break;
    }
    case 'signal':
      queueSignal(msg.from, msg.data);
      break;
    case 'incoming':
      showIncoming(msg);
      break;
    case 'calling': {
      clearTimeout(S.outgoing.get(msg.to));
      S.outgoing.set(
        msg.to,
        setTimeout(() => {
          const u = S.users.get(msg.to);
          send({ t: 'call-cancel', room: msg.room, to: msg.to });
          S.outgoing.delete(msg.to);
          toast(`${u?.name || 'The user'} did not answer.`);
          if (S.outgoing.size === 0 && roomMembers().length <= 1) leaveCall();
          updateRinging();
        }, 35000)
      );
      updateRinging();
      renderCall();
      break;
    }
    case 'call-declined': {
      const u = S.users.get(msg.by);
      clearTimeout(S.outgoing.get(msg.by));
      S.outgoing.delete(msg.by);
      toast(`${u?.name || 'The user'} declined the call.`);
      if (S.outgoing.size === 0 && roomMembers().length <= 1) leaveCall();
      updateRinging();
      break;
    }
    case 'call-cancelled':
      if (S.incoming && S.incoming.room === msg.room) {
        closeIncoming();
        const u = S.users.get(msg.by);
        toast(`Missed call from ${u?.name || 'someone'}.`);
      }
      break;
    case 'call-ended':
      if (msg.room === S.room && S.outgoing.size === 0) {
        toast('The call has ended.');
        leaveCall();
      }
      break;
    case 'error':
      toast(msg.message || 'Error', 'error');
      break;
    case 'members':
      S.members = msg.members || [];
      renderMembers();
      renderDmList();
      break;
    case 'admin-state':
      S.adminState = msg;
      adminModalRender?.();
      break;
    case 'admin-alert':
      onAdminAlert(msg);
      break;
    case 'admin-done':
      toast(msg.message);
      break;
  }
}

/* ============================================================
 * User / room helpers
 * ============================================================ */
const me = () => S.users.get(S.me) || { id: S.me, name: S.settings.name, color: '#0f9b8e', media: {} };

/* ---------- Identity and conversations (channels + direct messages) ---------- */
function myIdentity() {
  if (!/^[a-f0-9]{64}$/.test(S.settings.identity || '')) {
    const b = new Uint8Array(32);
    crypto.getRandomValues(b);
    S.settings.identity = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    saveSettings();
  }
  return S.settings.identity;
}
const nameKey = (n) => String(n || '').trim().toLowerCase();
const isDm = (id) => typeof id === 'string' && id.startsWith('dm:');
function chatExists(id) {
  if (!id) return false;
  return isDm(id) ? S.dms.has(id.slice(3)) : !!S.textChannels.find((c) => c.id === id);
}
function chatList(id) {
  if (isDm(id)) return S.dms.get(id.slice(3))?.messages || [];
  return S.history[id] || [];
}
function chatTitle(id) {
  if (isDm(id)) return S.dms.get(id.slice(3))?.name || id.slice(3);
  return S.textChannels.find((c) => c.id === id)?.name || '';
}
function* allChatLists() {
  yield* Object.values(S.history);
  for (const d of S.dms.values()) yield d.messages;
}
/* ---------- Unread messages (remembered across restarts, per server) ---------- */
S.lastRead = {}; // conversation id -> timestamp of the last read message
S.divider = null; // { id, ts } the "New messages" line
const readKey = () => 'coms-read:' + normalizeUrl(S.settings.server);
function loadRead() {
  try {
    S.lastRead = JSON.parse(localStorage.getItem(readKey()) || '{}');
  } catch {
    S.lastRead = {};
  }
}
let readSaveTimer = null;
function saveRead() {
  clearTimeout(readSaveTimer);
  readSaveTimer = setTimeout(() => localStorage.setItem(readKey(), JSON.stringify(S.lastRead)), 300);
}
const myNameKey = () => nameKey(S.users.get(S.me)?.name || S.settings.name);
const isMine = (m) => m.authorId === S.me || nameKey(m.author) === myNameKey();
function mentionsMe(m) {
  const t = String(m.text || '').toLowerCase();
  if (!t.includes('@')) return false;
  if (/(^|\s)@(toti|toți|everyone|all)\b/.test(t)) return true;
  const n = myNameKey();
  const i = t.indexOf('@' + n);
  return i >= 0 && !/[\p{L}\p{N}_]/u.test(t.charAt(i + 1 + n.length) || ' ');
}
function allChatIds() {
  return [...S.textChannels.map((c) => c.id), ...[...S.dms.keys()].map((k) => 'dm:' + k)];
}
function lastTs(id) {
  const l = chatList(id);
  return l.length ? l[l.length - 1].ts : 0;
}
/** On the first connection to a server, everything already there counts as read */
function initRead() {
  const first = localStorage.getItem(readKey()) === null;
  loadRead();
  // Only on the first connection to this server; conversations that appear later stay unread
  if (first) {
    for (const id of allChatIds()) S.lastRead[id] = lastTs(id);
    localStorage.setItem(readKey(), JSON.stringify(S.lastRead));
  }
}
function unreadInfo(id) {
  const since = S.lastRead[id] ?? 0;
  let count = 0;
  let mentions = 0;
  for (const m of chatList(id)) {
    if (m.ts <= since || isMine(m)) continue;
    count++;
    if (mentionsMe(m)) mentions++;
  }
  return { count, mentions };
}
const appFocused = () => document.hasFocus() && !document.hidden;
const isViewing = (id) => S.view === 'chat' && S.currentText === id && appFocused();
function markRead(id) {
  if (!id || !chatExists(id)) return;
  const t = lastTs(id);
  if ((S.lastRead[id] ?? -1) < t) {
    S.lastRead[id] = t;
    saveRead();
  }
  updateUnreadUI();
}
function unreadBadge(id) {
  const { count, mentions } = unreadInfo(id);
  if (!count || chatMuted(id)) return null;
  // DM: count of all messages; channel: count of mentions (otherwise just bold text)
  const n = isDm(id) ? count : mentions;
  return n ? h('span', { class: 'badge', title: `${count} necitite` }, n > 99 ? '99+' : String(n)) : null;
}
let lastBadge = -1;
function updateUnreadUI() {
  let total = 0;
  let important = 0;
  for (const id of allChatIds()) {
    if (chatMuted(id)) continue;
    const { count, mentions } = unreadInfo(id);
    total += count;
    important += isDm(id) ? count : mentions;
  }
  document.title = total ? `(${total}) Coms` : 'Coms';
  renderTextChannels();
  renderDmList();
  if (important !== lastBadge && window.coms?.setBadge) {
    lastBadge = important;
    window.coms.setBadge(important, important ? badgeImage(important) : '');
  }
}
/** Red badge with a number, for the taskbar icon (Windows) */
function badgeImage(n) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#e5484d';
  g.beginPath();
  g.arc(16, 16, 16, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff';
  g.font = `bold ${n > 9 ? 17 : 21}px sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(n > 99 ? '99+' : String(n), 16, 17);
  return c.toDataURL('image/png');
}

/* ---------- Status (online / away / do not disturb) and mute ---------- */
const STATUS = {
  online: { label: 'Online', color: 'var(--green)' },
  away: { label: 'Away', color: '#f5a524' },
  dnd: { label: 'Do not disturb', color: '#e5484d' }
};
const MUTE_FOR = [
  ['15 minutes', 15 * 60e3],
  ['1 hour', 60 * 60e3],
  ['8 hours', 8 * 60 * 60e3],
  ['24 hours', 24 * 60 * 60e3],
  ['Until I turn it back on', -1]
];
let autoAway = false;
const myStatus = () => (S.settings.status === 'online' && autoAway ? 'away' : S.settings.status || 'online');
const activeUntil = (u) => u === -1 || (u > 0 && u > Date.now());
const notifyMuted = () => activeUntil(S.settings.notifyMuteUntil || 0);
const notificationsSilenced = () => S.settings.status === 'dnd' || notifyMuted();
function chatMuted(id) {
  return activeUntil((S.settings.mutedChats || {})[id] || 0);
}
function untilText(u) {
  if (u === -1) return 'until you turn it back on';
  const d = new Date(u);
  const sameDay = d.toDateString() === new Date().toDateString();
  return 'until ' + (sameDay ? '' : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, `) + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
function sendStatus() {
  send({ t: 'status', status: myStatus() });
  renderUserPanel();
}
function setStatus(st) {
  S.settings.status = st;
  saveSettings();
  sendStatus();
  updateUnreadUI();
}
function muteNotifications(ms) {
  S.settings.notifyMuteUntil = ms === 0 ? 0 : ms === -1 ? -1 : Date.now() + ms;
  saveSettings();
  renderUserPanel();
  toast(ms === 0 ? 'Notifications are back on.' : `Notifications muted ${untilText(S.settings.notifyMuteUntil)}.`);
}
function muteChat(id, ms) {
  const m = (S.settings.mutedChats = { ...(S.settings.mutedChats || {}) });
  if (ms === 0) delete m[id];
  else m[id] = ms === -1 ? -1 : Date.now() + ms;
  saveSettings();
  renderHeader();
  updateUnreadUI();
}
/** Small menu below/next to an element */
function popMenu(anchor, items, { above = false } = {}) {
  closePopover();
  const menu = h(
    'div',
    { class: 'popover menu-pop' },
    ...items.map((it) =>
      it === '-'
        ? h('div', { class: 'p-sep' })
        : it.title
          ? h('div', { class: 'menu-title' }, it.title)
          : h(
              'button',
              {
                class: `menu-item ${it.active ? 'active' : ''}`,
                onclick: () => {
                  closePopover();
                  it.run();
                }
              },
              it.dot ? h('span', { class: 'st-dot', style: { background: it.dot } }) : null,
              h('div', {}, h('div', {}, it.label), it.hint ? h('div', { class: 'menu-hint' }, it.hint) : null)
            )
    )
  );
  $('#popover-root').append(menu);
  const r = anchor.getBoundingClientRect();
  const mr = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - mr.width - 8)) + 'px';
  menu.style.top = (above ? Math.max(8, r.top - mr.height - 8) : Math.min(r.bottom + 6, innerHeight - mr.height - 8)) + 'px';
  const onDoc = (ev) => {
    if (!menu.contains(ev.target)) closePopover();
  };
  setTimeout(() => document.addEventListener('mousedown', onDoc), 0);
  popClose = () => {
    document.removeEventListener('mousedown', onDoc);
    menu.remove();
  };
}
function openStatusMenu(e) {
  const muted = notifyMuted();
  popMenu(
    e.currentTarget,
    [
      { title: 'Status' },
      ...Object.entries(STATUS).map(([k, v]) => ({
        label: v.label,
        dot: v.color,
        active: S.settings.status === k || (!S.settings.status && k === 'online'),
        hint: k === 'away' ? 'You appear away. Also set automatically after 10 minutes of inactivity.' : k === 'dnd' ? 'No notifications, sounds or ringing for calls.' : null,
        run: () => setStatus(k)
      })),
      '-',
      { title: muted ? `Notifications muted ${untilText(S.settings.notifyMuteUntil)}` : 'Mute notifications' },
      ...(muted ? [{ label: 'Turn notifications back on', run: () => muteNotifications(0) }] : MUTE_FOR.map(([l, ms]) => ({ label: l, run: () => muteNotifications(ms) })))
    ],
    { above: true }
  );
}
function openChatMuteMenu(e) {
  const id = S.currentText;
  if (!chatExists(id)) return;
  const name = isDm(id) ? chatTitle(id) : '#' + chatTitle(id);
  popMenu(e.currentTarget, [
    { title: chatMuted(id) ? `${name} is muted ${untilText(S.settings.mutedChats[id])}` : `Mute ${name}` },
    ...(chatMuted(id) ? [{ label: 'Unmute', run: () => muteChat(id, 0) }] : MUTE_FOR.map(([l, ms]) => ({ label: l, run: () => muteChat(id, ms) })))
  ]);
}
// Automatically away after 10 minutes of inactivity (desktop app: the whole computer; browser: the page)
let lastActivity = Date.now();
for (const ev of ['mousemove', 'keydown', 'mousedown', 'wheel']) addEventListener(ev, () => (lastActivity = Date.now()), { passive: true, capture: true });
setInterval(async () => {
  let idle = (Date.now() - lastActivity) / 1000;
  if (window.coms?.idleSeconds) idle = await window.coms.idleSeconds().catch(() => idle);
  const now = idle >= 600;
  if (now !== autoAway) {
    autoAway = now;
    if (S.ws?.readyState === 1) sendStatus();
  }
  // Expire temporary mutes
  const m = S.settings.mutedChats || {};
  let changed = false;
  for (const [k, u] of Object.entries(m)) if (!activeUntil(u)) (delete m[k], (changed = true));
  if (S.settings.notifyMuteUntil && !notifyMuted()) (S.settings.notifyMuteUntil = 0), (changed = true);
  if (changed) {
    saveSettings();
    renderUserPanel();
    renderHeader();
    updateUnreadUI();
  }
}, 30000);

/* ---------- Notifications ---------- */
function askNotifyPermission() {
  if (!('Notification' in window) || Notification.permission !== 'default') return;
  Notification.requestPermission().catch(() => {});
}
function onIncomingMessage(id, m) {
  if (isMine(m)) return;
  if (isViewing(id)) return markRead(id);
  updateUnreadUI();
  const mode = S.settings.notify || 'all';
  if (mode === 'off' || notificationsSilenced() || chatMuted(id)) return;
  if (mode === 'mentions' && !isDm(id) && !mentionsMe(m)) return;
  if (S.settings.notifySound !== false) sounds.message();
  window.coms?.attention?.();
  if (appFocused() || !('Notification' in window) || Notification.permission !== 'granted') return;
  const title = isDm(id) ? m.author : `${m.author} in #${chatTitle(id)}`;
  const body = (m.text || (m.file ? `📎 ${m.file.name}` : '')).slice(0, 200);
  try {
    const n = new Notification(title, { body, tag: id, silent: true });
    n.onclick = () => {
      if (window.coms?.focusWindow) window.coms.focusWindow();
      else window.focus();
      openText(id);
      n.close();
    };
  } catch {}
}
window.addEventListener('focus', () => S.view === 'chat' && markRead(S.currentText));
document.addEventListener('visibilitychange', () => !document.hidden && S.view === 'chat' && markRead(S.currentText));

function openDm(name) {
  if (!S.verified) return toast('This server does not support direct messages yet.', 'error');
  const k = nameKey(name);
  if (!S.dms.has(k)) S.dms.set(k, { name, messages: [] });
  openText('dm:' + k);
}
function roomMembers(room = S.room) {
  if (!room) return [];
  const list = [...S.users.values()].filter((u) => u.room === room);
  if (room === S.room && !list.find((u) => u.id === S.me)) list.unshift(me());
  return list;
}
function roomName(room) {
  if (!room) return '';
  const vc = S.voiceChannels.find((c) => c.id === room);
  if (vc) return vc.name;
  const others = roomMembers(room).filter((u) => u.id !== S.me).map((u) => u.name);
  const pending = [...S.outgoing.keys()].map((id) => S.users.get(id)?.name).filter(Boolean);
  const names = [...new Set([...others, ...pending])];
  return names.length ? `Private call with ${names.join(', ')}` : 'Private call';
}

/* ============================================================
 * Local media
 * ============================================================ */
async function ensureMic(quiet = false) {
  if (S.micStream) return true;
  try {
    S.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: S.settings.micId ? { exact: S.settings.micId } : undefined,
        echoCancellation: S.settings.echoCancellation,
        noiseSuppression: S.settings.noiseSuppression,
        autoGainControl: true
      },
      video: false
    });
  } catch (e) {
    try {
      // The saved device may no longer exist; try the default one
      S.micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (e2) {
      console.warn('mic error', e2);
      if (!quiet) toast('No access to the microphone. Joining the call without a microphone.', 'error');
      S.micStream = null;
      return false;
    }
  }
  // A game (or Windows) can take the microphone away: then we take it again by ourselves.
  // ('ended' does not fire when we stop the track ourselves, only when it is taken away.)
  const micTrack = S.micStream.getAudioTracks()[0];
  if (micTrack) micTrack.onended = () => recoverMic('the microphone stopped');
  applyMicState();
  watchSpeaking(S.me, S.micStream);
  return true;
}

function applyMicState() {
  const enabled = !S.muted && !S.deafened;
  S.micStream?.getAudioTracks().forEach((t) => (t.enabled = enabled));
}

function stopLocalMedia() {
  S.micStream?.getTracks().forEach((t) => t.stop());
  S.micStream = null;
  S.camStream?.getTracks().forEach((t) => t.stop());
  S.camStream = null;
  S.screenStream?.getTracks().forEach((t) => t.stop());
  S.screenStream = null;
  unwatchSpeaking(S.me);
}

function sendMedia() {
  send({
    t: 'media',
    media: {
      muted: S.muted || !S.micStream,
      deafened: S.deafened,
      camera: !!S.camStream,
      screen: !!S.screenStream,
      cameraStreamId: S.camStream?.id || null,
      screenStreamId: S.screenStream?.id || null
    }
  });
}

function toggleMute() {
  if (S.deafened) {
    S.deafened = false;
    S.muted = false;
  } else S.muted = !S.muted;
  applyMicState();
  applyDeafen();
  (S.muted ? sounds.mute : sounds.unmute)();
  sendMedia();
  renderControls();
}
function toggleDeafen() {
  S.deafened = !S.deafened;
  applyMicState();
  applyDeafen();
  (S.deafened ? sounds.mute : sounds.unmute)();
  sendMedia();
  renderControls();
}
function applyDeafen() {
  for (const id of S.peers.keys()) applyUserAudio(id);
}
function releaseAudioEl(a) {
  a.srcObject = null;
  a.remove();
  if (a._keep) a._keep.srcObject = null;
  try {
    a._gain?.disconnect();
  } catch {}
}

async function toggleCamera() {
  if (!S.room) return;
  if (S.camStream) {
    const old = S.camStream;
    S.camStream = null;
    sendMedia();
    for (const p of S.peers.values()) {
      for (const s of p.senders.cam) safe(() => p.pc.removeTrack(s));
      p.senders.cam = [];
    }
    old.getTracks().forEach((t) => t.stop());
  } else {
    try {
      S.camStream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: S.settings.camId ? { exact: S.settings.camId } : undefined,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 }
        },
        audio: false
      });
    } catch (e) {
      console.warn(e);
      toast('Could not start the camera.', 'error');
      return;
    }
    sendMedia();
    for (const p of S.peers.values()) addCamTracks(p);
  }
  renderCall();
  renderControls();
}

function openScreenShare() {
  if (!S.room) return;
  if (S.screenStream) return stopScreenShare();
  openScreenPicker();
}

async function startScreenShare({ sourceId, audio, quality }) {
  const q = QUALITIES[quality] || QUALITIES['1080p30'];
  let stream;
  try {
    if (isElectron) await window.coms.setShareSource(sourceId, audio);
    const constraints = {
      video: { width: { ideal: q.w }, height: { ideal: q.h }, frameRate: { ideal: q.fps, max: q.fps } },
      audio: !!audio
    };
    try {
      stream = await navigator.mediaDevices.getDisplayMedia(constraints);
    } catch (e) {
      if (e.name === 'NotAllowedError' || e.name === 'AbortError') throw e;
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: !!audio });
    }
  } catch (e) {
    if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') {
      console.warn(e);
      toast('Could not start screen sharing.', 'error');
    }
    return;
  }
  if (!S.room) {
    stream.getTracks().forEach((t) => t.stop());
    return;
  }
  const vt = stream.getVideoTracks()[0];
  if (vt) {
    vt.contentHint = q.fps >= 60 ? 'motion' : 'detail';
    vt.addEventListener('ended', () => stopScreenShare());
  }
  S.shareBitrate = q.bitrate;
  S.screenStream = stream;
  sendMedia();
  for (const p of S.peers.values()) addScreenTracks(p);
  renderCall();
  renderControls();
}

function stopScreenShare() {
  if (!S.screenStream) return;
  const old = S.screenStream;
  S.screenStream = null;
  sendMedia();
  for (const p of S.peers.values()) {
    for (const s of p.senders.screen) safe(() => p.pc.removeTrack(s));
    p.senders.screen = [];
  }
  old.getTracks().forEach((t) => t.stop());
  if (S.focusKey === 's:' + S.me) S.focusKey = null;
  renderCall();
  renderControls();
}

/** Takes the microphone again and sends the new track to everyone in the call */
async function replaceMic(quiet = false) {
  const old = S.micStream;
  S.micStream = null;
  if (!(await ensureMic(quiet))) {
    S.micStream = old;
    return false;
  }
  const track = S.micStream.getAudioTracks()[0];
  for (const p of S.peers.values()) {
    if (p.senders.mic) await p.senders.mic.replaceTrack(track).catch(() => {});
    else p.senders.mic = p.pc.addTrack(track, S.micStream);
  }
  old?.getTracks().forEach((t) => t.stop());
  return true;
}

async function switchMic() {
  if (!S.micStream) return;
  await replaceMic();
}

/* ============================================================
 * Recovery: games can take over the audio devices, change the default
 * device or briefly cut the network. The call then repairs itself.
 * ============================================================ */
let micRecovering = false;
async function recoverMic(reason) {
  if (!S.room || micRecovering) return;
  micRecovering = true;
  console.warn('recovering the microphone:', reason);
  try {
    if (await replaceMic(true)) sendMedia();
  } finally {
    micRecovering = false;
  }
}

/** Rebuilds the sound path of everyone in the call on a new AudioContext */
function rebuildAudio(reason) {
  console.warn('rebuilding audio:', reason);
  const old = audioCtx;
  audioCtx = null;
  ctxLastTime = -1;
  ctxStuck = 0;
  for (const p of S.peers.values()) {
    for (const a of p.audioEls.values()) releaseAudioEl(a);
    p.audioEls.clear();
    for (const stream of p.streams.values()) {
      if (stream.getAudioTracks().some((t) => t.readyState === 'live')) attachAudio(p, stream);
    }
    const mic = p.micStreamId && p.streams.get(p.micStreamId);
    if (mic) watchSpeaking(p.id, mic);
  }
  if (S.micStream) watchSpeaking(S.me, S.micStream);
  try {
    old?.close();
  } catch {}
}

/** Sends the sound to the chosen speakers again (or to the default ones if they disappeared) */
async function applySpeakers() {
  let sink = S.settings.speakerId || '';
  if (sink) {
    const devs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    if (!devs.some((d) => d.kind === 'audiooutput' && d.deviceId === sink)) sink = '';
  }
  for (const p of S.peers.values()) {
    for (const a of p.audioEls.values()) {
      if (a.setSinkId) a.setSinkId(sink).catch(() => {});
      a.play().catch(() => {});
    }
  }
}

let devChangeTimer = null;
navigator.mediaDevices?.addEventListener?.('devicechange', () => {
  clearTimeout(devChangeTimer);
  devChangeTimer = setTimeout(async () => {
    if (!S.room) return;
    const devs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    const track = S.micStream?.getAudioTracks()[0];
    const chosenGone = S.settings.micId && !devs.some((d) => d.kind === 'audioinput' && d.deviceId === S.settings.micId);
    // On the default microphone (or if the chosen one disappeared) we follow the system's new default
    if (!S.settings.micId || chosenGone || !track || track.readyState === 'ended') recoverMic('the audio devices changed');
    rebuildAudio('the audio devices changed');
    applySpeakers();
  }, 800);
});

let ctxLastTime = -1;
let ctxStuck = 0;
let lastRebuild = 0;
setInterval(() => {
  if (!S.room) return;
  // 1. Sound: the AudioContext was suspended or is stuck (its device was taken over)
  if (audioCtx) {
    if (audioCtx.state !== 'running' && audioCtx.state !== 'closed') audioCtx.resume().catch(() => {});
    if (audioCtx.state === 'running' && audioCtx.currentTime === ctxLastTime) ctxStuck++;
    else ctxStuck = 0;
    ctxLastTime = audioCtx.currentTime;
    if (ctxStuck >= 2 && Date.now() - lastRebuild > 15000) {
      lastRebuild = Date.now();
      rebuildAudio('the sound device stopped responding');
    }
  }
  // 2. Microphone: the track was taken away
  const track = S.micStream?.getAudioTracks()[0];
  if (S.micStream && (!track || track.readyState === 'ended')) recoverMic('the microphone track ended');
  // 3. Connections: if one stays interrupted, start it again
  const now = Date.now();
  for (const p of S.peers.values()) {
    const st = p.pc.connectionState;
    if (st === 'disconnected' || st === 'failed') {
      p.badSince = p.badSince || now;
      if (now - p.badSince > 4000 && now - (p.lastRestart || 0) > 10000) {
        p.lastRestart = now;
        console.warn('restarting the connection with', p.id);
        safe(() => p.pc.restartIce());
      }
    } else p.badSince = 0;
  }
}, 2000);

function safe(fn) {
  try {
    return fn();
  } catch (e) {
    console.warn(e);
  }
}

/* ============================================================
 * WebRTC – peer-to-peer connections ("perfect negotiation")
 * ============================================================ */
function iceServers() {
  const list = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (S.settings.turnUrl) {
    list.push({
      urls: S.settings.turnUrl.split(',').map((s) => s.trim()).filter(Boolean),
      username: S.settings.turnUser,
      credential: S.settings.turnPass
    });
  }
  return list;
}

function sendSignal(to, data) {
  send({ t: 'signal', to, data });
}

function getPeer(id) {
  let p = S.peers.get(id);
  if (p) return p;
  const pc = new RTCPeerConnection({ iceServers: iceServers() });
  p = {
    id,
    pc,
    polite: S.me > id,
    makingOffer: false,
    ignoreOffer: false,
    queue: Promise.resolve(),
    streams: new Map(),
    micStreamId: null,
    audioEls: new Map(),
    senders: { mic: null, cam: [], screen: [] }
  };
  S.peers.set(id, p);

  pc.onnegotiationneeded = async () => {
    try {
      p.makingOffer = true;
      await pc.setLocalDescription();
      sendSignal(id, { description: pc.localDescription });
    } catch (e) {
      console.warn('negotiation', e);
    } finally {
      p.makingOffer = false;
    }
  };
  pc.onicecandidate = ({ candidate }) => {
    if (candidate) sendSignal(id, { candidate });
  };
  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === 'failed') pc.restartIce();
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') toast(`The connection with ${S.users.get(id)?.name || 'a participant'} failed (NAT). Try a TURN server.`, 'error');
    renderCall();
  };
  pc.ontrack = ({ track, streams }) => {
    const stream = streams[0] || new MediaStream([track]);
    p.streams.set(stream.id, stream);
    if (track.kind === 'audio') {
      const u = S.users.get(id);
      const isScreen = u?.media?.screenStreamId === stream.id;
      if (!isScreen && (!p.micStreamId || p.micStreamId === stream.id)) {
        p.micStreamId = stream.id;
        watchSpeaking(id, stream);
      }
      attachAudio(p, stream);
    }
    stream.onremovetrack = () => {
      if (stream.getTracks().length === 0) {
        p.streams.delete(stream.id);
        const a = p.audioEls.get(stream.id);
        if (a) {
          releaseAudioEl(a);
          p.audioEls.delete(stream.id);
        }
      }
      renderCall();
    };
    track.onunmute = () => renderCall();
    renderCall();
  };

  // Add what we are sending
  if (S.micStream) {
    const t = S.micStream.getAudioTracks()[0];
    if (t) p.senders.mic = pc.addTrack(t, S.micStream);
  }
  addCamTracks(p);
  addScreenTracks(p);
  return p;
}

function addCamTracks(p) {
  if (!S.camStream || p.senders.cam.length) return;
  p.senders.cam = S.camStream.getTracks().map((t) => p.pc.addTrack(t, S.camStream));
}

function addScreenTracks(p) {
  if (!S.screenStream || p.senders.screen.length) return;
  p.senders.screen = S.screenStream.getTracks().map((t) => {
    if (t.kind === 'video') {
      return p.pc.addTransceiver(t, {
        direction: 'sendonly',
        streams: [S.screenStream],
        sendEncodings: [{ maxBitrate: S.shareBitrate }]
      }).sender;
    }
    return p.pc.addTrack(t, S.screenStream);
  });
}

function queueSignal(from, data) {
  if (!S.room) return;
  const p = getPeer(from);
  p.queue = p.queue.then(() => handleSignal(p, data)).catch((e) => console.warn('signal', e));
}

async function handleSignal(p, { description, candidate }) {
  const pc = p.pc;
  if (pc.signalingState === 'closed') return;
  if (description) {
    const collision = description.type === 'offer' && (p.makingOffer || pc.signalingState !== 'stable');
    p.ignoreOffer = !p.polite && collision;
    if (p.ignoreOffer) return;
    await pc.setRemoteDescription(description);
    if (description.type === 'offer') {
      await pc.setLocalDescription();
      sendSignal(p.id, { description: pc.localDescription });
    }
  } else if (candidate) {
    try {
      await pc.addIceCandidate(candidate);
    } catch (e) {
      if (!p.ignoreOffer) console.warn('ice', e);
    }
  }
}

// Each person's audio goes through a GainNode so the volume can
// go above 100% (up to 200%). The <audio> element with the original stream stays
// attached (muted), otherwise Chromium does not start the WebRTC audio flow.
function attachAudio(p, stream) {
  if (p.audioEls.has(stream.id)) return;
  const keep = new Audio();
  keep.muted = true;
  keep.srcObject = stream;
  keep.play().catch(() => {});
  const a = new Audio();
  a.autoplay = true;
  let gain = null;
  try {
    const c = ctx();
    const src = c.createMediaStreamSource(stream);
    gain = c.createGain();
    const dest = c.createMediaStreamDestination();
    src.connect(gain).connect(dest);
    a.srcObject = dest.stream;
  } catch {
    a.srcObject = stream; // fallback: max volume 100%
  }
  a._gain = gain;
  a._keep = keep;
  if (S.settings.speakerId && a.setSinkId) a.setSinkId(S.settings.speakerId).catch(() => {});
  $('#audio-sink').append(a);
  a.play().catch(() => {});
  p.audioEls.set(stream.id, a);
  applyUserAudio(p.id);
}

function userVolume(id) {
  const name = S.users.get(id)?.name;
  const v = name != null ? S.settings.volumes[name] : undefined;
  return typeof v === 'number' ? v : 1;
}
function isLocallyMuted(id) {
  const name = S.users.get(id)?.name;
  return name != null && !!S.settings.localMutes?.[name];
}
function applyUserAudio(id) {
  const p = S.peers.get(id);
  if (!p) return;
  const v = userVolume(id);
  for (const a of p.audioEls.values()) {
    a.muted = S.deafened || isLocallyMuted(id);
    if (a._gain) a._gain.gain.value = v;
    else a.volume = Math.min(1, v);
  }
}
function setUserVolume(id, v) {
  const name = S.users.get(id)?.name;
  if (name == null) return;
  S.settings.volumes[name] = v;
  saveSettings();
  applyUserAudio(id);
}
function setLocalMute(id, muted) {
  const name = S.users.get(id)?.name;
  if (name == null) return;
  S.settings.localMutes = S.settings.localMutes || {};
  if (muted) S.settings.localMutes[name] = true;
  else delete S.settings.localMutes[name];
  saveSettings();
  applyUserAudio(id);
  renderSidebar();
  renderMembers();
}

function closePeer(id) {
  const p = S.peers.get(id);
  if (!p) return;
  safe(() => p.pc.close());
  for (const a of p.audioEls.values()) releaseAudioEl(a);
  unwatchSpeaking(id);
  S.peers.delete(id);
  if (S.focusKey && S.focusKey.endsWith(':' + id)) S.focusKey = null;
}
function closeAllPeers() {
  for (const id of [...S.peers.keys()]) closePeer(id);
}

async function joinVoice(room) {
  if (S.room === room) return setView('call');
  ctx();
  if (S.room) leaveCall(true, true);
  await ensureMic();
  send({ t: 'join', room });
}

function leaveCall(notify = true, silent = false) {
  if (!S.room) return;
  if (notify) {
    for (const [uid, timer] of S.outgoing) {
      clearTimeout(timer);
      send({ t: 'call-cancel', room: S.room, to: uid });
    }
    send({ t: 'leave' });
  } else for (const timer of S.outgoing.values()) clearTimeout(timer);
  S.outgoing.clear();
  closeAllPeers();
  stopLocalMedia();
  S.room = null;
  S.focusKey = null;
  stopRing();
  if (!silent) sounds.leave();
  sendMedia();
  setView('chat');
  renderAll();
}

async function callUser(id) {
  if (id === S.me) return;
  ctx();
  if (!S.room?.startsWith('dm-') && S.room) leaveCall(true, true);
  await ensureMic();
  send({ t: 'call', to: id });
}

function updateRinging() {
  const alone = roomMembers().length <= 1;
  if (S.room && S.outgoing.size > 0 && alone) {
    if (!ringTimer) startRing('outgoing');
  } else if (!S.incoming) stopRing();
  renderCall();
}

/* ============================================================
 * Speech detection (green ring)
 * ============================================================ */
const watchers = new Map();
function watchSpeaking(id, stream) {
  unwatchSpeaking(id);
  try {
    const c = ctx();
    const src = c.createMediaStreamSource(stream);
    const an = c.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    watchers.set(id, { src, an, data: new Uint8Array(an.fftSize), last: 0 });
  } catch (e) {
    console.warn('analyser', e);
  }
}
function unwatchSpeaking(id) {
  const w = watchers.get(id);
  if (w) safe(() => w.src.disconnect());
  watchers.delete(id);
  if (S.speaking.delete(id)) updateSpeakingUI();
}
setInterval(() => {
  const now = performance.now();
  let changed = false;
  for (const [id, w] of watchers) {
    w.an.getByteTimeDomainData(w.data);
    let sum = 0;
    for (let i = 0; i < w.data.length; i++) {
      const v = (w.data[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / w.data.length);
    const blocked = id === S.me ? S.muted || S.deafened : S.users.get(id)?.media?.muted;
    if (rms > 0.025 && !blocked) w.last = now;
    const speaking = now - w.last < 300;
    if (speaking !== S.speaking.has(id)) {
      changed = true;
      speaking ? S.speaking.add(id) : S.speaking.delete(id);
    }
  }
  if (changed) updateSpeakingUI();
}, 80);

function updateSpeakingUI() {
  document.querySelectorAll('[data-speak-id]').forEach((node) => {
    node.classList.toggle('speaking', S.speaking.has(node.dataset.speakId));
  });
}

/* ============================================================
 * UI rendering
 * ============================================================ */
function renderAll() {
  $('#server-name').textContent = S.serverName;
  $('#server-icon').textContent = initials(S.serverName);
  $('#server-icon').title = S.serverName;
  renderSidebar();
  renderMembers();
  renderUserPanel();
  renderHeader();
  if (S.view === 'chat') renderMessages();
  renderCall();
  renderControls();
}

function renderSidebar() {
  renderTextChannels();
  renderVoiceChannels();
  renderDmList();
  renderVoicePanel();
}

function editButton(kind, c) {
  return h('span', {
    class: 'ch-edit',
    title: 'Edit',
    html: icon('gear'),
    onclick: (e) => {
      e.stopPropagation();
      openChannelDialog(kind, c);
    }
  });
}

function renderTextChannels() {
  const box = $('#text-channels');
  box.replaceChildren(
    ...S.textChannels.map((c) =>
      h(
        'div',
        {
          class: `channel ${S.view === 'chat' && S.currentText === c.id ? 'active' : ''} ${chatMuted(c.id) ? 'muted-ch' : unreadInfo(c.id).count ? 'unread' : ''}`,
          onclick: () => openText(c.id),
          oncontextmenu: (e) => (e.preventDefault(), openChannelDialog('text', c))
        },
        h('span', { class: 'ch-icon' }, '#'),
        h('span', { class: 'ch-name' }, c.name),
        unreadBadge(c.id),
        editButton('text', c)
      )
    )
  );
}

function renderDmList() {
  const box = $('#dm-list-section');
  if (!S.verified || !S.dms.size) return box.replaceChildren();
  const online = new Set([...S.users.values()].map((u) => nameKey(u.name)));
  const convs = [...S.dms.entries()].sort((a, b) => (b[1].messages.at(-1)?.ts || 0) - (a[1].messages.at(-1)?.ts || 0));
  box.replaceChildren(
    h('div', { class: 'cat' }, 'Direct messages'),
    ...convs.map(([k, d]) => {
      const id = 'dm:' + k;
      const u = [...S.users.values()].find((x) => nameKey(x.name) === k);
      return h(
        'div',
        {
          class: `channel ${S.view === 'chat' && S.currentText === id ? 'active' : ''} ${chatMuted(id) ? 'muted-ch' : unreadInfo(id).count ? 'unread' : ''}`,
          onclick: () => openText(id),
          title: online.has(k) ? STATUS[u?.status || 'online'].label : 'Offline'
        },
        h(
          'div',
          { class: `avatar dm-avatar`, style: { background: u?.color || '#46525f', opacity: online.has(k) ? 1 : 0.5 } },
          initials(d.name),
          u ? h('span', { class: `status-dot st-${u.status || 'online'}` }) : null
        ),
        h('span', { class: 'ch-name' }, d.name),
        unreadBadge(id)
      );
    })
  );
}

/* ---------- Create / edit channels ---------- */
function openChannelDialog(kind, ch = null) {
  const isVoice = kind === 'voice';
  const nameIn = h('input', { value: ch?.name || '', maxlength: 32, placeholder: isVoice ? 'ex. Jocuri' : 'ex. poze' });
  const limitIn = h('input', { type: 'number', min: 0, max: 99, value: ch?.limit || 0 });
  const err = h('div', { class: 'login-error' });
  const save = () => {
    const name = nameIn.value.trim();
    if (!name) return (err.textContent = 'Enter a name.');
    if (ch) send({ t: 'channel-update', id: ch.id, name, limit: Number(limitIn.value) || 0 });
    else send({ t: 'channel-create', kind, name, limit: Number(limitIn.value) || 0 });
    close();
  };
  const del = () => {
    const what = isVoice ? `the room "${ch.name}"` : `the channel #${ch.name} and all its messages and files`;
    if (!confirm(`Delete ${what}?`)) return;
    send({ t: 'channel-delete', id: ch.id });
    close();
  };
  nameIn.addEventListener('keydown', (e) => e.key === 'Enter' && save());
  const modal = h(
    'div',
    { class: 'modal' },
    h('div', { class: 'modal-head' }, ch ? (isVoice ? 'Edit room' : 'Edit channel') : isVoice ? 'New voice room' : 'New text channel'),
    h(
      'div',
      { class: 'modal-body' },
      h('label', {}, 'Name', nameIn),
      isVoice ? h('label', {}, h('span', {}, 'User limit ', h('span', { class: 'muted' }, '(0 = no limit)')), limitIn) : null,
      err
    ),
    h(
      'div',
      { class: 'modal-foot' },
      ch ? h('button', { class: 'btn danger', onclick: del }, 'Delete') : null,
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn ghost', onclick: () => close() }, 'Cancel'),
      h('button', { class: 'btn primary', onclick: save }, ch ? 'Save' : 'Create')
    )
  );
  const close = openModal(modal);
  setTimeout(() => nameIn.focus(), 0);
}

function voiceUserRow(u) {
  const icons = h('span', { class: 'vu-icons' });
  if (u.media?.screen) icons.append(h('span', { class: 'live-badge' }, 'LIVE'));
  if (u.media?.camera) icons.insertAdjacentHTML('beforeend', icon('camera'));
  if (u.id !== S.me && isLocallyMuted(u.id)) icons.append(h('span', { class: 'local-muted', title: 'Muted for you', html: icon('speaker', { off: true }) }));
  if (u.media?.deafened) icons.insertAdjacentHTML('beforeend', icon('headphones-off'));
  else if (u.media?.muted) icons.insertAdjacentHTML('beforeend', icon('mic-off'));
  const row = h('div', { class: 'voice-user', oncontextmenu: (e) => userPopover(e, u.id), onclick: (e) => userPopover(e, u.id) }, avatar(u, 'sm'), h('span', { class: 'vu-name' }, u.name), icons);
  return row;
}

function renderVoiceChannels() {
  const box = $('#voice-channels');
  box.replaceChildren();
  for (const c of S.voiceChannels) {
    const members = roomMembers(c.id);
    box.append(
      h(
        'div',
        {
          class: `channel ${S.room === c.id && S.view === 'call' ? 'active' : ''}`,
          onclick: () => joinVoice(c.id),
          oncontextmenu: (e) => (e.preventDefault(), openChannelDialog('voice', c))
        },
        h('span', { class: 'ch-icon', html: icon('speaker') }),
        h('span', { class: 'ch-name' }, c.name),
        c.limit ? h('span', { class: 'ch-limit', title: 'People / limit' }, `${members.length}/${c.limit}`) : null,
        editButton('voice', c)
      )
    );
    if (members.length) box.append(h('div', { class: 'voice-users' }, members.map(voiceUserRow)));
  }
  const dm = $('#dm-section');
  dm.replaceChildren();
  if (S.room?.startsWith('dm-')) {
    dm.append(
      h('div', { class: 'cat' }, 'Private call'),
      h(
        'div',
        { class: `channel ${S.view === 'call' ? 'active' : ''}`, onclick: () => setView('call') },
        h('span', { class: 'ch-icon', html: icon('phone') }),
        h('span', { class: 'ch-name' }, roomName(S.room))
      ),
      h('div', { class: 'voice-users' }, roomMembers().map(voiceUserRow))
    );
  }
  updateSpeakingUI();
}

function renderVoicePanel() {
  const vp = $('#voice-panel');
  vp.classList.toggle('hidden', !S.room);
  if (!S.room) return;
  const connecting = [...S.peers.values()].some(
    (p) => p.pc.getTransceivers().length > 0 && ['new', 'connecting'].includes(p.pc.connectionState)
  );
  $('#vp-status').textContent = connecting ? 'Connecting…' : 'Voice connected';
  $('#vp-status').style.color = connecting ? '#f5a524' : '';
  $('#vp-room').textContent = `${roomName(S.room)} / ${S.serverName}`;
  $('#vp-camera').classList.toggle('on', !!S.camStream);
  $('#vp-screen').classList.toggle('on', !!S.screenStream);
}

function renderUserPanel() {
  const m = me();
  $('#me-avatar-wrap').replaceChildren(avatar(m, 'md', true));
  $('#me-name').textContent = m.name || S.settings.name;
  const st = myStatus();
  let text = S.room ? 'In a call' : STATUS[st].label;
  if (st === 'away' && autoAway && S.settings.status === 'online') text = 'Away (idle)';
  if (notifyMuted() && st !== 'dnd') text += ' · 🔕';
  $('#me-status').textContent = text;
  $('#me-status').title = notifyMuted() ? `Notifications muted ${untilText(S.settings.notifyMuteUntil)}` : '';
}

function renderControls() {
  const micOff = S.muted || S.deafened;
  for (const [id, off] of [
    ['#btn-mute', micOff],
    ['#btn-deafen', S.deafened]
  ]) {
    const b = $(id);
    b.classList.toggle('off', off);
  }
  $('#btn-mute').innerHTML = icon(micOff ? 'mic-off' : 'mic');
  $('#btn-deafen').innerHTML = icon(S.deafened ? 'headphones-off' : 'headphones');
  $('#btn-mute').title = micOff ? 'Unmute' : 'Mute';
  $('#btn-deafen').title = S.deafened ? 'Undeafen' : 'Deafen';

  $('#cc-mute').innerHTML = icon(micOff ? 'mic-off' : 'mic');
  $('#cc-mute').className = `cc-btn ${micOff ? 'off' : ''}`;
  $('#cc-deafen').innerHTML = icon(S.deafened ? 'headphones-off' : 'headphones');
  $('#cc-deafen').className = `cc-btn ${S.deafened ? 'off' : ''}`;
  $('#cc-camera').innerHTML = icon(S.camStream ? 'camera' : 'camera-off');
  $('#cc-camera').className = `cc-btn ${S.camStream ? 'on' : ''}`;
  $('#cc-screen').innerHTML = icon('screen');
  $('#cc-screen').className = `cc-btn ${S.screenStream ? 'on' : ''}`;
  $('#cc-screen').title = S.screenStream ? 'Stop sharing' : 'Share your screen';
  renderVoicePanel();
}

function renderHeader() {
  const inCall = S.view === 'call' && S.room;
  if (inCall) {
    $('#mh-icon').innerHTML = icon(S.room.startsWith('dm-') ? 'phone' : 'speaker');
    $('#mh-title').textContent = roomName(S.room);
  } else {
    $('#mh-icon').textContent = isDm(S.currentText) ? '@' : '#';
    $('#mh-title').textContent = chatTitle(S.currentText);
  }
  $('#btn-back-call').classList.toggle('hidden', !(S.room && S.view === 'chat'));
  const mb = $('#btn-chat-mute');
  const muted = chatMuted(S.currentText);
  mb.classList.toggle('hidden', !!inCall || !chatExists(S.currentText));
  mb.classList.toggle('on', muted);
  mb.innerHTML = icon(muted ? 'bell-off' : 'bell');
  mb.title = muted ? `Muted ${untilText(S.settings.mutedChats[S.currentText])}` : 'Mute this conversation';
}

function renderMembers() {
  $('#members').classList.toggle('hidden', !S.showMembers);
  const users = [...S.users.values()].sort((a, b) => a.name.localeCompare(b.name));
  $('#members-title').textContent = `Online · ${users.length}`;
  $('#member-list').replaceChildren(
    ...users.map((u) => {
      let sub = '';
      const st = u.id === S.me ? myStatus() : u.status || 'online';
      if (u.room) sub = S.voiceChannels.find((c) => c.id === u.room) ? `🔊 ${S.voiceChannels.find((c) => c.id === u.room).name}` : '📞 In a private call';
      else if (st !== 'online') sub = STATUS[st].label;
      const callBtn =
        u.id !== S.me
          ? h('button', {
              class: 'icon-btn m-call',
              title: S.room?.startsWith('dm-') ? 'Add to call' : 'Call',
              html: icon('phone'),
              onclick: (e) => {
                e.stopPropagation();
                callUser(u.id);
              }
            })
          : null;
      return h(
        'div',
        { class: 'member', onclick: (e) => userPopover(e, u.id), oncontextmenu: (e) => userPopover(e, u.id) },
        avatar(u, 'md', true),
        h('div', { class: 'm-names' }, h('div', { class: 'm-name', style: { color: u.id === S.me ? 'var(--text-strong)' : '' } }, u.name + (u.id === S.me ? ' (you)' : '')), sub ? h('div', { class: 'm-sub' }, sub) : null),
        callBtn
      );
    }),
    ...offlineSection()
  );
  updateSpeakingUI();
}
function offlineSection() {
  const off = offlineMembers();
  if (!off.length) return [];
  return [
    h('div', { class: 'cat off-title' }, `Offline · ${off.length}`),
    ...off.map((m) =>
      h(
        'div',
        { class: 'member offline', onclick: (e) => offlinePopover(e, m), oncontextmenu: (e) => offlinePopover(e, m) },
        h('div', { class: 'avatar md', style: { background: m.color || '#46525f' } }, initials(m.name), h('span', { class: 'status-dot st-offline', title: 'Offline' })),
        h('div', { class: 'm-names' }, h('div', { class: 'm-name' }, m.name), h('div', { class: 'm-sub' }, `seen ${fmtAgo(m.lastSeen)}`))
      )
    )
  ];
}
// "seen X ago" refreshes by itself
setInterval(() => S.showMembers && S.members?.length && renderMembers(), 60000);

/* ---------- Chat ---------- */
function openText(id) {
  // The "New messages" line goes above the first unread message
  S.divider = unreadInfo(id).count ? { id, ts: S.lastRead[id] ?? 0 } : null;
  S.currentText = id;
  setView('chat');
}

function setView(view) {
  if (view === 'call' && !S.room) view = 'chat';
  S.view = view;
  $('#chat-view').classList.toggle('hidden', view !== 'chat');
  $('#call-view').classList.toggle('hidden', view !== 'call');
  if (view === 'chat') {
    renderMessages();
    setTimeout(() => $('#msg-input').focus(), 0);
  }
  renderHeader();
  renderSidebar();
  renderCall();
}

/* ---------- Files ---------- */
function httpBase() {
  return normalizeUrl(S.settings.server)
    .replace(/^ws/i, 'http')
    .replace(/\/+$/, '');
}
function fmtSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
const blobCache = new Map(); // file id -> Promise<objectURL>
function fileBlobUrl(file) {
  if (!blobCache.has(file.id)) {
    const p = fetch(`${httpBase()}/files/${file.id}`, { headers: { 'X-Coms-Token': S.fileToken || '' } }).then(async (r) => {
      if (!r.ok) throw new Error(r.status === 404 ? 'The file no longer exists on the server.' : 'Could not download the file.');
      return URL.createObjectURL(await r.blob());
    });
    p.catch(() => blobCache.delete(file.id));
    blobCache.set(file.id, p);
  }
  return blobCache.get(file.id);
}
async function downloadFile(file) {
  try {
    toast(`Downloading ${file.name}…`);
    const url = await fileBlobUrl(file);
    const a = h('a', { href: url, download: file.name });
    document.body.append(a);
    a.click();
    a.remove();
  } catch (e) {
    toast(e.message, 'error');
  }
}
function openLightbox(file, url) {
  const box = h(
    'div',
    { class: 'lightbox', onclick: () => box.remove() },
    h('img', { src: url, alt: file.name }),
    h(
      'div',
      { class: 'lb-actions' },
      h('button', { class: 'btn primary', onclick: (e) => (e.stopPropagation(), downloadFile(file)) }, 'Download')
    )
  );
  document.body.append(box);
}
function expiredCard(file) {
  return h(
    'div',
    { class: 'file-card expired', title: 'The file was deleted from the server to make room for newer files.' },
    h('div', { class: 'file-icon', html: icon('file') }),
    h('div', { class: 'file-info' }, h('div', { class: 'file-name' }, file.name), h('div', { class: 'file-size' }, `${fmtSize(file.size)} · expirat`))
  );
}
function attachmentNode(file) {
  if (file.expired) return expiredCard(file);
  if (file.type && file.type.startsWith('image/')) {
    const img = h('img', { class: 'file-img loading', alt: file.name, title: `${file.name} · ${fmtSize(file.size)}` });
    fileBlobUrl(file)
      .then((url) => {
        img.src = url;
        img.classList.remove('loading');
        img.onclick = () => openLightbox(file, url);
        img.onload = () => {
          const box = $('#messages');
          if (box.scrollHeight - box.scrollTop - box.clientHeight < img.height + 140) box.scrollTop = box.scrollHeight;
        };
      })
      .catch(() => img.replaceWith(fileCard(file)));
    return img;
  }
  return fileCard(file);
}
function fileCard(file) {
  return h(
    'div',
    { class: 'file-card' },
    h('div', { class: 'file-icon', html: icon('file') }),
    h(
      'div',
      { class: 'file-info' },
      h('div', { class: 'file-name', title: file.name, onclick: () => downloadFile(file) }, file.name),
      h('div', { class: 'file-size' }, fmtSize(file.size))
    ),
    h('button', { class: 'icon-btn', title: 'Download', html: icon('download'), onclick: () => downloadFile(file) })
  );
}
function messageContent(m) {
  return [m.text ? h('div', { class: 'msg-text', html: formatText(m.text) }) : null, m.file ? attachmentNode(m.file) : null];
}

function uploadFiles(files) {
  if (!S.currentText || !S.fileToken) return toast('This server does not accept files (update the server).', 'error');
  for (const f of files) {
    if (S.maxFileMB && f.size > S.maxFileMB * 1024 * 1024) {
      toast(`${f.name} is too large (max ${S.maxFileMB} MB).`, 'error');
      continue;
    }
    if (!f.size) {
      toast(`${f.name} is empty or is a folder.`, 'error');
      continue;
    }
    uploadOne(f, S.currentText);
  }
}
function uploadOne(file, channel) {
  const bar = h('div');
  const status = h('span', { class: 'muted' }, '0%');
  const xhr = new XMLHttpRequest();
  const cancel = h('button', { type: 'button', onclick: () => xhr.abort() }, 'Cancel');
  const row = h(
    'div',
    { class: 'upload-row' },
    h('div', { class: 'top' }, h('span', { class: 'name' }, `Sending ${file.name} · ${fmtSize(file.size)}`), h('span', {}, status, ' ', cancel)),
    h('div', { class: 'bar' }, bar)
  );
  $('#uploads').append(row);
  const target = isDm(channel) ? { dm: chatTitle(channel) } : { channel };
  const qs = new URLSearchParams({ ...target, name: file.name, type: file.type || '' });
  xhr.open('POST', `${httpBase()}/upload?${qs}`);
  xhr.setRequestHeader('X-Coms-Token', S.fileToken);
  xhr.upload.onprogress = (e) => {
    if (!e.lengthComputable) return;
    const pct = Math.round((e.loaded / e.total) * 100);
    bar.style.width = pct + '%';
    status.textContent = pct + '%';
  };
  const fail = (text) => {
    row.classList.add('error');
    status.textContent = text;
    cancel.textContent = 'Close';
    cancel.onclick = () => row.remove();
  };
  xhr.onload = () => {
    if (xhr.status === 200) return row.remove();
    let err = 'Upload failed.';
    try {
      err = JSON.parse(xhr.responseText).error || err;
    } catch {}
    fail(err);
  };
  xhr.onerror = () => fail('The connection dropped.');
  xhr.onabort = () => row.remove();
  xhr.send(file);
}

function messageNode(m, prev) {
  const grouped = prev && prev.authorId === m.authorId && prev.author === m.author && m.ts - prev.ts < 5 * 60 * 1000;
  const user = { id: m.authorId, name: m.author, color: m.color };
  const mention = !isMine(m) && mentionsMe(m) ? ' mention-me' : '';
  if (grouped) {
    return h('div', { class: 'msg' + mention }, h('div', { class: 'msg-gutter msg-time-hover' }, fmtShort(m.ts)), h('div', { class: 'msg-body' }, messageContent(m)));
  }
  return h(
    'div',
    { class: 'msg head' + mention },
    h('div', { class: 'msg-gutter' }, avatar(user, 'lg')),
    h(
      'div',
      { class: 'msg-body' },
      h('div', { class: 'msg-meta' }, h('span', { class: 'msg-author', style: { color: m.color } }, m.author), h('span', { class: 'msg-time' }, fmtTime(m.ts))),
      messageContent(m)
    )
  );
}

function renderMessages() {
  const box = $('#messages');
  const id = S.currentText;
  if (!chatExists(id)) return box.replaceChildren();
  const title = chatTitle(id);
  const list = chatList(id);
  const nodes = [
    isDm(id)
      ? h('div', { class: 'msg-empty' }, h('h2', {}, title), h('div', { class: 'muted' }, `This is the start of your private conversation with ${title}. Only the two of you can see these messages.`))
      : h('div', { class: 'msg-empty' }, h('h2', {}, `#${title}`), h('div', { class: 'muted' }, `Messages in #${title} show up here. Be the first to write something!`))
  ];
  let dividerEl = null;
  list.forEach((m, i) => {
    if (!dividerEl && S.divider?.id === id && m.ts > S.divider.ts && !isMine(m)) {
      dividerEl = newDivider();
      nodes.push(dividerEl);
      nodes.push(messageNode(m, null));
    } else nodes.push(messageNode(m, list[i - 1]));
  });
  box.replaceChildren(...nodes);
  if (dividerEl) dividerEl.scrollIntoView({ block: 'center' });
  else box.scrollTop = box.scrollHeight;
  $('#msg-input').placeholder = isDm(id) ? `Message ${title}` : `Message #${title}`;
  if (appFocused()) markRead(id);
  else updateUnreadUI();
}

function newDivider() {
  return h('div', { class: 'new-divider' }, h('span', {}, 'New messages'));
}

function appendMessage(m, prev) {
  const box = $('#messages');
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  // The window is not focused: mark where the new messages start
  let startNew = false;
  if (!isMine(m) && !appFocused() && !box.querySelector('.new-divider')) {
    S.divider = { id: S.currentText, ts: S.lastRead[S.currentText] ?? 0 };
    box.append(newDivider());
    startNew = true;
  }
  box.append(messageNode(m, startNew ? null : prev));
  if (nearBottom || isMine(m)) box.scrollTop = box.scrollHeight;
}

/* ---------- Call: video tiles ---------- */
const tileEls = new Map();

function findRemoteStream(uid, streamId) {
  if (!streamId) return null;
  const p = S.peers.get(uid);
  const s = p?.streams.get(streamId);
  return s && s.getVideoTracks().length ? s : null;
}

function desiredTiles() {
  const list = [];
  for (const u of roomMembers()) {
    const isMe = u.id === S.me;
    const camStream = isMe ? S.camStream : u.media?.camera ? findRemoteStream(u.id, u.media.cameraStreamId) : null;
    list.push({ key: 'u:' + u.id, user: u, kind: 'user', stream: camStream, isMe });
    const sharing = isMe ? !!S.screenStream : !!u.media?.screen;
    if (sharing) {
      const scr = isMe ? S.screenStream : findRemoteStream(u.id, u.media.screenStreamId);
      list.push({ key: 's:' + u.id, user: u, kind: 'screen', stream: scr, isMe });
    }
  }
  return list;
}

function makeTile(d) {
  const video = h('video', { autoplay: true, playsinline: true });
  video.muted = true;
  const av = avatar(d.user, 'xl');
  av.classList.add('t-avatar');
  const label = h('div', { class: 't-label' });
  const wait = h('div', { class: 't-wait hidden' }, 'Loading screen…');
  const fs = h('button', { class: 't-fs', title: 'Full screen', html: icon('fullscreen') });
  const el = h('div', { class: `tile ${d.kind === 'user' ? 'cam' : 'screen'}` }, video, av, wait, label, fs);
  el.addEventListener('click', () => {
    S.focusKey = S.focusKey === d.key ? null : d.key;
    renderCall();
  });
  el.addEventListener('dblclick', (e) => {
    e.preventDefault();
    toggleFullscreen(el);
  });
  fs.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleFullscreen(el);
  });
  el.addEventListener('contextmenu', (e) => userPopover(e, d.user.id));
  return { el, video, av, label, wait };
}

function toggleFullscreen(el) {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else el.requestFullscreen().catch(() => {});
}

function updateTile(t, d) {
  const hasVideo = !!d.stream;
  if (t.video.srcObject !== d.stream) {
    t.video.srcObject = d.stream || null;
    if (d.stream) t.video.play().catch(() => {});
  }
  t.video.classList.toggle('hidden', !hasVideo);
  t.video.classList.toggle('mirror', d.isMe && d.kind === 'user');
  t.av.classList.toggle('hidden', hasVideo || d.kind === 'screen');
  t.wait.classList.toggle('hidden', hasVideo || d.kind !== 'screen');
  if (d.kind === 'user') t.el.dataset.speakId = d.user.id;
  const muted = d.isMe ? S.muted || S.deafened : d.user.media?.muted || d.user.media?.deafened;
  const name = d.kind === 'screen' ? `${d.user.name} — screen` : d.user.name + (d.isMe ? ' (you)' : '');
  t.label.innerHTML = '';
  t.label.append(h('span', {}, name));
  if (d.kind === 'user' && muted) t.label.insertAdjacentHTML('beforeend', icon(d.user.media?.deafened || (d.isMe && S.deafened) ? 'headphones-off' : 'mic-off'));
}

function renderCall() {
  renderVoicePanel();
  renderHeader();
  const tilesBox = $('#tiles');
  if (!S.room) {
    for (const t of tileEls.values()) t.el.remove();
    tileEls.clear();
    $('#call-banner').classList.add('hidden');
    return;
  }

  // "Calling..." banner
  const banner = $('#call-banner');
  if (S.outgoing.size && roomMembers().length <= 1) {
    const names = [...S.outgoing.keys()].map((id) => S.users.get(id)?.name || '…').join(', ');
    banner.replaceChildren(h('span', {}, `Calling ${names}…`));
    banner.classList.remove('hidden');
  } else banner.classList.add('hidden');

  const desired = desiredTiles();
  const keys = new Set(desired.map((d) => d.key));
  for (const [k, t] of tileEls) {
    if (!keys.has(k)) {
      t.el.remove();
      tileEls.delete(k);
    }
  }
  if (S.focusKey && !keys.has(S.focusKey)) S.focusKey = null;

  for (const d of desired) {
    let t = tileEls.get(d.key);
    if (!t) {
      t = makeTile(d);
      tileEls.set(d.key, t);
    }
    updateTile(t, d);
  }

  // Layout
  let strip = tilesBox.querySelector('.strip');
  if (S.focusKey) {
    tilesBox.classList.add('focus');
    tilesBox.style.gridTemplateColumns = '';
    if (!strip) strip = h('div', { class: 'strip' });
    const focused = tileEls.get(S.focusKey);
    tilesBox.replaceChildren(focused.el, strip);
    focused.el.classList.add('focused');
    strip.replaceChildren(
      ...desired
        .filter((d) => d.key !== S.focusKey)
        .map((d) => {
          const el = tileEls.get(d.key).el;
          el.classList.remove('focused');
          return el;
        })
    );
  } else {
    tilesBox.classList.remove('focus');
    const n = desired.length;
    const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
    tilesBox.style.gridTemplateColumns = `repeat(${cols}, minmax(0, ${n <= 1 ? '960px' : '1fr'}))`;
    tilesBox.replaceChildren(
      ...desired.map((d) => {
        const el = tileEls.get(d.key).el;
        el.classList.remove('focused');
        return el;
      })
    );
  }
  // videos stop playing when they are moved in the DOM
  for (const t of tileEls.values()) if (t.video.srcObject && t.video.paused) t.video.play().catch(() => {});
  updateSpeakingUI();
}

/* ============================================================
 * User popover (call, volume)
 * ============================================================ */
let popClose = null;
function userPopover(e, uid) {
  e.preventDefault();
  e.stopPropagation();
  closePopover();
  const u = S.users.get(uid);
  if (!u) return;
  const pop = h('div', { class: 'popover' }, h('div', { class: 'p-head' }, avatar(u, 'md'), u.name + (uid === S.me ? ' (you)' : '')));
  if (uid !== S.me && S.admin) pop.append(...adminItems(u.name, true), h('div', { class: 'p-sep' }));
  if (uid !== S.me) {
    if (S.verified && u.verified) {
      pop.append(
        h('button', {
          class: 'p-item',
          html: `${icon('chat')}<span>Send message</span>`,
          onclick: () => {
            closePopover();
            openDm(u.name);
          }
        })
      );
    }
    pop.append(
      h('button', {
        class: 'p-item',
        html: `${icon('phone')}<span>${S.room?.startsWith('dm-') ? 'Add to call' : 'Call'}</span>`,
        onclick: () => {
          closePopover();
          callUser(uid);
        }
      }),
      h('div', { class: 'p-sep' })
    );
    // Volume (up to 200%) and mute just for me; remembered by name
    const val = Math.round(userVolume(uid) * 100);
    const num = h('span', {}, `${val}%`);
    const range = h('input', { type: 'range', min: 0, max: 200, step: 5, value: val });
    range.addEventListener('input', () => {
      num.textContent = `${range.value}%`;
      setUserVolume(uid, range.value / 100);
    });
    range.addEventListener('dblclick', () => {
      range.value = 100;
      num.textContent = '100%';
      setUserVolume(uid, 1);
    });
    const muteChk = h('input', { type: 'checkbox' });
    muteChk.checked = isLocallyMuted(uid);
    muteChk.addEventListener('change', () => setLocalMute(uid, muteChk.checked));
    pop.append(
      h('div', { class: 'p-vol', title: 'Double-click the slider: back to 100%' }, h('div', { class: 'p-vol-row' }, h('span', {}, 'Volume'), num), range),
      h('label', { class: 'p-check' }, muteChk, h('span', {}, 'Mute for me'))
    );
  } else {
    pop.append(h('button', { class: 'p-item', html: `${icon('gear')}<span>Settings</span>`, onclick: () => (closePopover(), openSettings()) }));
  }
  $('#popover-root').append(pop);
  const r = pop.getBoundingClientRect();
  const x = Math.min(e.clientX, window.innerWidth - r.width - 8);
  const y = Math.min(e.clientY, window.innerHeight - r.height - 8);
  pop.style.left = x + 'px';
  pop.style.top = y + 'px';
  const onDoc = (ev) => {
    if (!pop.contains(ev.target)) closePopover();
  };
  setTimeout(() => document.addEventListener('mousedown', onDoc), 0);
  popClose = () => {
    document.removeEventListener('mousedown', onDoc);
    pop.remove();
  };
}
function closePopover() {
  popClose?.();
  popClose = null;
}

/* ============================================================
 * Modals
 * ============================================================ */
/* ============================================================
 * Offline members + server administration
 * ============================================================ */
function fmtAgo(ts) {
  if (!ts) return 'never';
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(ts).toLocaleDateString('en-GB');
}
const fmtDate = (ts) => (ts ? new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
function onlineKeys() {
  return new Set([...S.users.values()].map((u) => nameKey(u.name)));
}
function offlineMembers() {
  const on = onlineKeys();
  return (S.members || []).filter((m) => !on.has(nameKey(m.name))).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
}
function offlinePopover(e, m) {
  e.preventDefault();
  e.stopPropagation();
  closePopover();
  const pop = h(
    'div',
    { class: 'popover' },
    h('div', { class: 'p-head' }, avatar({ name: m.name, color: m.color }, 'md'), h('div', {}, m.name, h('div', { class: 'p-sub' }, `Offline · seen ${fmtAgo(m.lastSeen)}`)))
  );
  if (S.verified && nameKey(m.name) !== myNameKey())
    pop.append(h('button', { class: 'p-item', html: `${icon('chat')}<span>Send message</span>`, onclick: () => (closePopover(), openDm(m.name)) }));
  if (S.admin && nameKey(m.name) !== myNameKey()) pop.append(...adminItems(m.name, false));
  if (pop.children.length === 1) pop.append(h('div', { class: 'p-sub', style: { padding: '4px 8px' } }, 'Not connected right now.'));
  $('#popover-root').append(pop);
  const r = pop.getBoundingClientRect();
  pop.style.left = Math.min(e.clientX, innerWidth - r.width - 8) + 'px';
  pop.style.top = Math.min(e.clientY, innerHeight - r.height - 8) + 'px';
  const onDoc = (ev) => !pop.contains(ev.target) && closePopover();
  setTimeout(() => document.addEventListener('mousedown', onDoc), 0);
  popClose = () => {
    document.removeEventListener('mousedown', onDoc);
    pop.remove();
  };
}
/** The administrator's actions for a person */
function adminItems(name, online) {
  const items = [];
  if (online)
    items.push(
      h('button', {
        class: 'p-item',
        html: `${icon('hangup')}<span>Disconnect</span>`,
        onclick: () => {
          closePopover();
          if (confirm(`Disconnect ${name}? They can connect again if they have the password.`)) send({ t: 'admin-kick', name });
        }
      })
    );
  items.push(
    h('button', {
      class: 'p-item danger',
      html: `${icon('block')}<span>Block access</span>`,
      onclick: () => (closePopover(), openBanDialog(name))
    })
  );
  return items;
}
function openBanDialog(name) {
  const m = S.adminState?.members.find((x) => x.key === nameKey(name));
  const withIp = h('input', { type: 'checkbox', checked: true });
  const box = h(
    'div',
    { class: 'modal small' },
    h('h2', {}, `Block ${name}?`),
    h('p', { class: 'muted' }, 'They will be disconnected right away and cannot connect again with this name or with their app.'),
    m?.lastIp && !/^(127\.|::1)/.test(m.lastIp)
      ? h('label', { class: 'check' }, withIp, `Also block the address ${m.lastIp}`)
      : null,
    h('p', { class: 'hint' }, 'If you do not know how they got the password, also change the server password (Settings → Administration) and give it only to your friends.'),
    h(
      'div',
      { class: 'modal-foot' },
      h('button', { class: 'btn ghost', onclick: () => close() }, 'Cancel'),
      h('button', { class: 'btn danger', onclick: () => (send({ t: 'admin-ban', name, withIp: withIp.checked }), close()) }, 'Block')
    )
  );
  const close = openModal(box);
}
let adminModalRender = null;
function openAdminPanel() {
  const body = h('div', { class: 'admin-body' });
  const pw1 = h('input', { type: 'password', placeholder: 'new password (at least 8 characters)', maxlength: 128 });
  const pw2 = h('input', { type: 'password', placeholder: 'repeat the new password', maxlength: 128 });
  const pwErr = h('div', { class: 'login-error' });
  const changePw = () => {
    pwErr.textContent = '';
    if (pw1.value.length < 8) return (pwErr.textContent = 'The password must have at least 8 characters.');
    if (pw1.value !== pw2.value) return (pwErr.textContent = 'The passwords do not match.');
    if (!confirm('Change the server password? All your friends will need to enter the new password in Settings the next time they connect.')) return;
    send({ t: 'admin-password', password: pw1.value });
    // Your app remembers the new password too
    S.settings.password = pw1.value;
    saveSettings();
    pw1.value = pw2.value = '';
  };
  const render = () => {
    const st = S.adminState;
    if (!st) return body.replaceChildren(h('div', { class: 'muted' }, 'Loading…'));
    const rows = [...st.members].sort((a, b) => (b.online - a.online) || (b.lastSeen || 0) - (a.lastSeen || 0));
    body.replaceChildren(
      h('div', { class: 'section-title' }, `Who has access · ${rows.length}`),
      h(
        'div',
        { class: 'admin-table' },
        h('div', { class: 'at-row at-head' }, h('span', {}, 'Name'), h('span', {}, 'Last seen'), h('span', {}, 'Address'), h('span', {}, '')),
        ...rows.map((m) =>
          h(
            'div',
            { class: `at-row ${m.online ? 'on' : ''}` },
            h(
              'span',
              { class: 'at-name' },
              h('span', { class: `st-dot`, style: { background: m.online ? 'var(--green)' : 'var(--muted)' } }),
              m.name,
              m.admin ? h('span', { class: 'tag' }, 'admin') : null,
              !m.verified ? h('span', { class: 'tag warn', title: 'Old app (1.0.x): the name is not protected' }, 'unprotected name') : null
            ),
            h('span', { title: `First seen: ${fmtDate(m.firstSeen)}\nLast seen: ${fmtDate(m.lastSeen)}` }, m.online ? 'connected now' : fmtAgo(m.lastSeen)),
            h('span', { class: 'at-ip' }, m.lastIp || '—'),
            h(
              'span',
              { class: 'at-actions' },
              m.admin || m.key === myNameKey()
                ? null
                : [
                    m.online ? h('button', { class: 'btn ghost sm', onclick: () => confirm(`Disconnect ${m.name}?`) && send({ t: 'admin-kick', name: m.name }) }, 'Disconnect') : null,
                    h('button', { class: 'btn danger sm', onclick: () => openBanDialog(m.name) }, 'Block'),
                    !m.online
                      ? h('button', { class: 'btn ghost sm', title: 'Remove from the list (the name becomes free)', onclick: () => confirm(`Remove ${m.name} from the list? Their name becomes free.`) && send({ t: 'admin-forget', name: m.name }) }, 'Remove')
                      : null
                  ]
            )
          )
        )
      ),
      h('div', { class: 'section-title' }, `Blocked · ${st.bans.length}`),
      st.bans.length
        ? h(
            'div',
            { class: 'admin-table' },
            ...st.bans.map((b) =>
              h(
                'div',
                { class: 'at-row' },
                h('span', { class: 'at-name' }, b.name),
                h('span', {}, `since ${fmtDate(b.at)}`),
                h('span', { class: 'at-ip' }, b.ip || '—'),
                h('span', { class: 'at-actions' }, h('button', { class: 'btn ghost sm', onclick: () => confirm(`Unblock ${b.name}?`) && send({ t: 'admin-unban', key: b.key }) }, 'Unblock'))
              )
            )
          )
        : h('div', { class: 'muted small' }, 'Nobody is blocked.'),
      h('div', { class: 'section-title' }, 'Server password'),
      st.passwordFromEnv
        ? h('div', { class: 'muted small' }, 'The password is set from the COMS_PASSWORD variable on the server.')
        : h('div', { class: 'opts-row' }, pw1, pw2),
      st.passwordFromEnv ? null : pwErr,
      st.passwordFromEnv ? null : h('div', {}, h('button', { class: 'btn primary', onclick: changePw }, 'Change password'))
    );
  };
  const box = h(
    'div',
    { class: 'modal settings admin-modal' },
    h('h2', {}, 'Server administration'),
    h('p', { class: 'muted' }, 'Everyone who has ever joined the server. If you see someone you do not know, block them and change the password.'),
    body,
    h('div', { class: 'modal-foot' }, h('button', { class: 'btn primary', onclick: () => close() }, 'Done'))
  );
  adminModalRender = render;
  const close = openModal(box, { onClose: () => (adminModalRender = null) });
  render();
}
function onAdminAlert(msg) {
  if (msg.kind !== 'new-member') return;
  const text = `New person on the server: ${msg.name}${msg.ip ? ` (${msg.ip})` : ''}`;
  toast(text);
  // Security alert: shown even on "Do not disturb", but silent
  if ('Notification' in window && Notification.permission === 'granted' && !appFocused()) {
    try {
      const n = new Notification('Coms · new person', { body: `${msg.name} joined the server for the first time.`, tag: 'new-member', silent: true });
      n.onclick = () => {
        window.coms?.focusWindow ? window.coms.focusWindow() : window.focus();
        openAdminPanel();
        n.close();
      };
    } catch {}
  }
}

function openModal(content, { onClose, dismissable = true } = {}) {
  const back = h('div', { class: 'modal-backdrop' }, content);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    back.remove();
    onClose?.();
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && dismissable) close();
  };
  if (dismissable)
    back.addEventListener('mousedown', (e) => {
      if (e.target === back) close();
    });
  document.addEventListener('keydown', onKey);
  $('#modal-root').append(back);
  return close;
}

/* ---------- Screen picker ---------- */
async function openScreenPicker() {
  let selected = null;
  let quality = localStorage.getItem('coms-quality') || '1080p30';
  let withAudio = false;
  let tab = 'screen';
  let sources = [];

  const grid = h('div', { class: 'sources' });
  const tabs = h('div', { class: 'tabs' });
  const goBtn = h('button', { class: 'btn primary' }, 'Share');
  const qualitySel = h('select', {}, Object.entries(QUALITIES).map(([k, q]) => h('option', { value: k, selected: k === quality }, q.label)));
  qualitySel.addEventListener('change', () => (quality = qualitySel.value));

  const canAudio = !isElectron || window.coms.platform === 'win32';
  const audioChk = h('input', { type: 'checkbox' });
  audioChk.addEventListener('change', () => (withAudio = audioChk.checked));

  const body = h('div', { class: 'modal-body' });
  if (isElectron) body.append(tabs, grid);
  else body.append(h('div', { class: 'muted' }, 'Your browser will show its own picker after you press "Share".'));
  body.append(
    h(
      'div',
      { class: 'opts-row' },
      h('label', {}, 'Quality', qualitySel),
      canAudio ? h('label', { class: 'check' }, audioChk, h('span', {}, 'Include audio ', h('span', { class: 'hint' }, '(system sound)'))) : null
    )
  );

  const modal = h(
    'div',
    { class: 'modal wide' },
    h('div', { class: 'modal-head' }, 'Share your screen'),
    body,
    h('div', { class: 'modal-foot' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'Cancel'), goBtn)
  );
  const close = openModal(modal);

  goBtn.addEventListener('click', () => {
    if (isElectron && !selected && sources.length) return toast('Pick a screen or a window.');
    localStorage.setItem('coms-quality', quality);
    close();
    startScreenShare({ sourceId: selected, audio: canAudio && withAudio, quality });
  });

  if (!isElectron) return;

  const drawTabs = () =>
    tabs.replaceChildren(
      ...[
        ['screen', 'Screens'],
        ['window', 'Windows']
      ].map(([k, label]) =>
        h(
          'button',
          {
            class: `tab ${tab === k ? 'active' : ''}`,
            onclick: () => {
              tab = k;
              drawTabs();
              drawGrid();
            }
          },
          label
        )
      )
    );
  const drawGrid = () => {
    const list = sources.filter((s) => s.type === tab);
    if (!list.length) {
      grid.replaceChildren(h('div', { class: 'muted' }, sources.length ? 'Nothing here.' : 'Loading…'));
      return;
    }
    grid.replaceChildren(
      ...list.map((s) =>
        h(
          'div',
          {
            class: `source ${selected === s.id ? 'selected' : ''}`,
            onclick: () => {
              selected = s.id;
              drawGrid();
            },
            ondblclick: () => {
              selected = s.id;
              goBtn.click();
            }
          },
          s.thumb ? h('img', { src: s.thumb }) : h('div', { class: 'noimg' }),
          h('div', { class: 's-name', title: s.name }, s.name)
        )
      )
    );
  };
  drawTabs();
  drawGrid();
  try {
    sources = await window.coms.getSources();
    if (!selected) selected = sources.find((s) => s.type === 'screen')?.id || sources[0]?.id || null;
  } catch (e) {
    console.warn(e);
  }
  drawGrid();
}

/* ---------- Incoming call ---------- */
function showIncoming(msg) {
  closeIncoming();
  const u = S.users.get(msg.from) || { id: msg.from, name: msg.fromName, color: '#0f9b8e' };
  const av = avatar(u, 'xl');
  av.classList.add('ring');
  const box = h(
    'div',
    { class: 'modal incoming' },
    av,
    h('div', { class: 'in-name' }, u.name),
    h('div', { class: 'muted' }, 'is calling you…'),
    h(
      'div',
      { class: 'in-actions' },
      h('button', { class: 'round red', title: 'Decline', html: icon('hangup'), onclick: () => answer(false) }),
      h('button', { class: 'round green', title: 'Accept', html: icon('phone'), onclick: () => answer(true) })
    )
  );
  const close = openModal(box, { dismissable: false });
  const timer = setTimeout(() => answer(false), 35000);
  S.incoming = { room: msg.room, from: msg.from, close, timer };
  // Do not disturb: the call shows up, but without ringing or a notification
  if (notificationsSilenced()) return;
  startRing('incoming');
  window.coms?.attention?.();
  if (document.hidden || !document.hasFocus()) {
    try {
      new Notification('Incoming call', { body: `${u.name} is calling you on Coms` });
    } catch {}
  }

  async function answer(accept) {
    const room = msg.room;
    closeIncoming();
    if (accept) {
      ctx();
      if (S.room) leaveCall(true, true);
      await ensureMic();
      send({ t: 'call-answer', room, accept: true });
    } else send({ t: 'call-answer', room, accept: false });
  }
}
function closeIncoming() {
  if (!S.incoming) return;
  clearTimeout(S.incoming.timer);
  S.incoming.close();
  S.incoming = null;
  stopRing();
  updateRinging();
}

/* ---------- Settings ---------- */
/* ============================================================
 * Automatic updates (desktop app only)
 * ============================================================ */
const UPD = { state: null, version: null, percent: 0, bar: null, needsPassword: false, installing: false };
function updateSection() {
  const status = h('span', { class: 'hint' }, 'Checking…');
  const btn = h('button', { class: 'btn ghost', type: 'button' }, 'Check for updates');
  const box = h('div', { class: 'update-row' }, h('div', {}, h('b', {}, 'Version: '), h('span', { id: 'app-version' }, '…'), ' ', status), btn);
  const show = (r) => {
    $('#app-version', box).textContent = r.current || '?';
    if (r.needsPassword) UPD.needsPassword = true;
    if (!r.supported) status.textContent = '— automatic updates work in the installed Windows version, the AppImage and the .deb package (Flatpak: through Discover / Software).';
    else if (UPD.state === 'ready' || r.ready) {
      UPD.version = UPD.version || r.ready;
      status.textContent = UPD.needsPassword
        ? `— version ${UPD.version} is downloaded: press "Restart now" to install it.`
        : `— version ${UPD.version} is downloaded and installs on restart.`;
      if (!UPD.bar?.isConnected) showUpdateBar();
    }
    else if (UPD.state === 'downloading' || UPD.state === 'progress') status.textContent = `— downloading ${UPD.version || ''}… ${UPD.percent || 0}%`;
    else if (r.error) status.textContent = '— could not check right now, will try again later.';
    else if (r.available === false || (r.latest && r.latest === r.current)) status.textContent = '— you have the latest version.';
    else status.textContent = '';
  };
  const run = async (manual) => {
    btn.disabled = true;
    status.textContent = '— checking…';
    show(await window.coms.checkUpdate(manual));
    btn.disabled = false;
  };
  btn.addEventListener('click', () => run(true));
  window.coms.checkUpdate(false).then(show);
  return h('div', {}, h('div', { class: 'section-title' }, 'App'), box);
}
function showUpdateBar() {
  UPD.bar?.remove();
  UPD.bar = h(
    'div',
    { class: 'update-bar' },
    h(
      'div',
      {},
      h('b', {}, `Version ${UPD.version} is ready.`),
      h(
        'div',
        { class: 'hint' },
        (S.room ? 'Restart after the call — it installs in a few seconds.' : 'It installs in a few seconds.') +
          (UPD.needsPassword ? ' The system will ask for your password to install it.' : '')
      )
    ),
    h('button', { class: 'btn ghost', onclick: () => UPD.bar.remove() }, 'Later'),
    h(
      'button',
      {
        class: 'btn primary',
        onclick: () => {
          UPD.installing = true;
          window.coms.installUpdate();
        }
      },
      'Restart now'
    )
  );
  document.body.append(UPD.bar);
}
if (isElectron && window.coms.onUpdate) {
  window.coms.onUpdate((m) => {
    if (m.version) UPD.version = m.version;
    if (m.needsPassword) UPD.needsPassword = true;
    if (m.state === 'error' && UPD.installing) {
      UPD.installing = false;
      toast('The update was not installed (the password was not entered?). Try again with "Restart now".', 'error');
      UPD.state = 'ready';
      return;
    }
    if (m.state === 'progress') UPD.percent = m.percent;
    else UPD.state = m.state;
    if (m.state === 'ready') showUpdateBar();
  });
}

async function openSettings() {
  const st = S.settings;
  let devices = [];
  try {
    devices = await navigator.mediaDevices.enumerateDevices();
  } catch {}
  const opts = (kind, current, fallback) => [
    h('option', { value: '' }, 'Default'),
    ...devices
      .filter((d) => d.kind === kind && d.deviceId !== 'default' && d.deviceId !== 'communications')
      .map((d, i) => h('option', { value: d.deviceId, selected: d.deviceId === current }, d.label || `${fallback} ${i + 1}`))
  ];

  const f = {
    name: h('input', { value: st.name, maxlength: 32 }),
    server: h('input', { value: st.server }),
    password: h('input', { type: 'password', value: st.password }),
    mic: h('select', {}, opts('audioinput', st.micId, 'Microphone')),
    speaker: h('select', {}, opts('audiooutput', st.speakerId, 'Speaker')),
    cam: h('select', {}, opts('videoinput', st.camId, 'Camera')),
    ns: h('input', { type: 'checkbox', checked: st.noiseSuppression }),
    ec: h('input', { type: 'checkbox', checked: st.echoCancellation }),
    turnUrl: h('input', { value: st.turnUrl, placeholder: 'turn:server.tau:3478' }),
    turnUser: h('input', { value: st.turnUser }),
    turnPass: h('input', { type: 'password', value: st.turnPass }),
    notify: h(
      'select',
      {},
      h('option', { value: 'all' }, 'All messages'),
      h('option', { value: 'mentions' }, 'Only direct messages and mentions (@name)'),
      h('option', { value: 'off' }, 'Off')
    ),
    notifySound: h('input', { type: 'checkbox', checked: st.notifySound !== false })
  };
  f.notify.value = st.notify || 'all';

  // Mic test: level meter + "Hear yourself" (you hear your mic in your headphones).
  // Uses the same settings (noise suppression / echo cancellation) as in a call,
  // so you hear exactly what the others hear.
  const meterFill = h('div');
  const loopChk = h('input', { type: 'checkbox' });
  const loopEl = new Audio();
  loopEl.autoplay = true;
  let testStream = null;
  let testSrc = null;
  let testRaf = 0;
  let testToken = 0;
  const applyLoopback = () => {
    if (loopChk.checked && testStream) {
      if (loopEl.srcObject !== testStream) loopEl.srcObject = testStream;
      if (loopEl.setSinkId) loopEl.setSinkId(f.speaker.value || '').catch(() => {});
      loopEl.play().catch(() => {});
    } else {
      loopEl.pause();
      loopEl.srcObject = null;
    }
  };
  const startTest = async () => {
    stopTest();
    const token = ++testToken;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: f.mic.value ? { exact: f.mic.value } : undefined,
          echoCancellation: f.ec.checked,
          noiseSuppression: f.ns.checked,
          autoGainControl: true
        }
      });
    } catch (e) {
      console.warn('mic test', e);
      meterFill.style.width = '0';
      if (loopChk.checked) toast('No access to the microphone for the test.', 'error');
      return;
    }
    if (token !== testToken) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    testStream = stream;
    const c = ctx();
    testSrc = c.createMediaStreamSource(testStream);
    const an = c.createAnalyser();
    an.fftSize = 512;
    testSrc.connect(an);
    const data = new Uint8Array(an.fftSize);
    const loop = () => {
      an.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      meterFill.style.width = Math.min(100, Math.sqrt(sum / data.length) * 400) + '%';
      testRaf = requestAnimationFrame(loop);
    };
    loop();
    applyLoopback();
  };
  const stopTest = () => {
    testToken++;
    cancelAnimationFrame(testRaf);
    safe(() => testSrc?.disconnect());
    testSrc = null;
    loopEl.pause();
    loopEl.srcObject = null;
    testStream?.getTracks().forEach((t) => t.stop());
    testStream = null;
    meterFill.style.width = '0';
  };
  loopChk.addEventListener('change', () => {
    if (loopChk.checked && !testStream) startTest();
    else applyLoopback();
  });
  for (const el of [f.mic, f.ns, f.ec]) el.addEventListener('change', startTest);
  f.speaker.addEventListener('change', applyLoopback);
  if (!S.room) startTest();

  const save = async () => {
    const accountChanged = f.name.value.trim() !== st.name || f.server.value.trim() !== st.server || f.password.value !== st.password;
    const micChanged = f.mic.value !== st.micId || f.ns.checked !== st.noiseSuppression || f.ec.checked !== st.echoCancellation;
    const speakerChanged = f.speaker.value !== st.speakerId;
    Object.assign(st, {
      name: f.name.value.trim() || st.name,
      server: f.server.value.trim() || st.server,
      password: f.password.value,
      micId: f.mic.value,
      speakerId: f.speaker.value,
      camId: f.cam.value,
      noiseSuppression: f.ns.checked,
      echoCancellation: f.ec.checked,
      turnUrl: f.turnUrl.value.trim(),
      turnUser: f.turnUser.value.trim(),
      turnPass: f.turnPass.value,
      notify: f.notify.value,
      notifySound: f.notifySound.checked
    });
    saveSettings();
    if (st.notify !== 'off') askNotifyPermission();
    updateUnreadUI();
    close();
    if (accountChanged) {
      disconnect();
      connect();
      return;
    }
    if (micChanged && S.room) await switchMic();
    if (speakerChanged) for (const p of S.peers.values()) for (const a of p.audioEls.values()) a.setSinkId?.(st.speakerId).catch(() => {});
    toast('Settings saved.');
  };

  const modal = h(
    'div',
    { class: 'modal' },
    h('div', { class: 'modal-head' }, 'Settings'),
    h(
      'div',
      { class: 'modal-body' },
      h('div', { class: 'section-title' }, 'Account'),
      h('label', {}, 'Display name', f.name),
      h('label', {}, 'Server', f.server),
      h('label', {}, 'Server password', f.password),
      h('div', { class: 'section-title' }, 'Voice and video'),
      h('label', {}, 'Microphone', f.mic),
      h('div', { class: 'meter', title: 'Speak to test your microphone' }, meterFill),
      h(
        'label',
        { class: 'check toggle' },
        h('span', { class: 'switch' }, loopChk, h('span', { class: 'slider' })),
        h('span', {}, 'Hear yourself ', h('span', { class: 'hint' }, '— you hear your mic in your headphones (use headphones, otherwise you get feedback)'))
      ),
      h('label', {}, 'Audio output', f.speaker),
      h('label', {}, 'Camera', f.cam),
      h('label', { class: 'check' }, f.ns, 'Noise suppression'),
      h('label', { class: 'check' }, f.ec, 'Echo cancellation'),
      S.admin
        ? h(
            'div',
            {},
            h('div', { class: 'section-title' }, 'Server administration'),
            h(
              'div',
              { class: 'update-row' },
              h('span', { class: 'hint' }, 'See who has access, disconnect or block someone, change the password.'),
              h('button', { class: 'btn ghost', type: 'button', onclick: () => (close(), openAdminPanel()) }, 'Open')
            )
          )
        : null,
      h('div', { class: 'section-title' }, 'Notifications'),
      h('label', {}, 'Desktop notifications', f.notify),
      h('label', { class: 'check' }, f.notifySound, 'Sound for new messages'),
      h('div', { class: 'section-title' }, 'Network (advanced)'),
      h('div', { class: 'hint' }, 'If calls do not connect across different networks, add a TURN server (e.g. coturn).'),
      h('label', {}, 'TURN URL', f.turnUrl),
      h('div', { class: 'opts-row' }, h('label', {}, 'TURN user', f.turnUser), h('label', {}, 'TURN password', f.turnPass)),
      isElectron && window.coms.checkUpdate ? updateSection() : null
    ),
    h(
      'div',
      { class: 'modal-foot' },
      h(
        'button',
        {
          class: 'btn danger',
          onclick: () => {
            close();
            disconnect();
            showLogin();
          }
        },
        'Sign out'
      ),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn ghost', onclick: () => close() }, 'Cancel'),
      h('button', { class: 'btn primary', onclick: save }, 'Save')
    )
  );
  const close = openModal(modal, { onClose: stopTest });
}

/* ============================================================
 * Login
 * ============================================================ */
function showLogin() {
  $('#login').classList.remove('hidden');
  $('#app').classList.add('hidden');
  $('#login-name').value = S.settings.name;
  $('#login-server').value = S.settings.server;
  $('#login-password').value = S.settings.password;
  $('#login-btn').disabled = false;
  $('#login-btn').textContent = 'Connect';
}
function hideLogin() {
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  loginError('');
}
function loginError(text) {
  $('#login-error').textContent = text;
  $('#login-btn').disabled = false;
  $('#login-btn').textContent = 'Connect';
}

$('#login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  S.settings.name = $('#login-name').value.trim();
  S.settings.server = $('#login-server').value.trim();
  S.settings.password = $('#login-password').value;
  if (!S.settings.name || !S.settings.server) return;
  saveSettings();
  loginError('');
  $('#login-btn').disabled = true;
  $('#login-btn').textContent = 'Connecting…';
  ctx();
  if (S.settings.notify !== 'off') askNotifyPermission();
  disconnect();
  connect();
});

/* ============================================================
 * UI events
 * ============================================================ */
$('#composer').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#msg-input');
  const text = input.value.trim();
  if (!text || !S.currentText) return;
  if (isDm(S.currentText)) send({ t: 'dm', to: chatTitle(S.currentText), text });
  else send({ t: 'chat', channel: S.currentText, text });
  input.value = '';
});

// Files: button, paste (Ctrl+V) and drag into the window
$('#add-text').addEventListener('click', () => openChannelDialog('text'));
$('#add-voice').addEventListener('click', () => openChannelDialog('voice'));
$('#btn-attach').innerHTML = icon('plus');
$('#btn-attach').addEventListener('click', () => $('#file-input').click());
$('#file-input').addEventListener('change', (e) => {
  uploadFiles([...e.target.files]);
  e.target.value = '';
});
$('#msg-input').addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) {
    e.preventDefault();
    uploadFiles(files);
  }
});
{
  const view = $('#chat-view');
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  view.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    $('#drop-overlay').classList.remove('hidden');
  });
  view.addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
  view.addEventListener('dragleave', () => {
    if (--depth <= 0) {
      depth = 0;
      $('#drop-overlay').classList.add('hidden');
    }
  });
  view.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    $('#drop-overlay').classList.add('hidden');
    uploadFiles([...e.dataTransfer.files]);
  });
  // Files dropped outside the chat area must not open a new page
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
}

$('#btn-mute').addEventListener('click', toggleMute);
$('#btn-deafen').addEventListener('click', toggleDeafen);
$('#btn-settings').innerHTML = icon('gear');
$('#btn-settings').addEventListener('click', openSettings);
$('#btn-chat-mute').addEventListener('click', openChatMuteMenu);
// Click on the avatar/name in the bottom-left corner: status and notification mute
for (const sel of ['#me-avatar-wrap', '.up-names']) {
  $(sel).classList.add('clickable');
  $(sel).title = 'Status and notifications';
  $(sel).addEventListener('click', openStatusMenu);
}
$('#btn-members').innerHTML = icon('users');
$('#btn-members').addEventListener('click', () => {
  S.showMembers = !S.showMembers;
  renderMembers();
});
$('#btn-back-call').innerHTML = icon('speaker');
$('#btn-back-call').addEventListener('click', () => setView('call'));

$('#vp-leave').innerHTML = icon('disconnect');
$('#vp-leave').addEventListener('click', () => leaveCall());
$('#vp-info').addEventListener('click', () => setView('call'));
$('#vp-camera').innerHTML = icon('camera');
$('#vp-camera').addEventListener('click', toggleCamera);
$('#vp-screen').innerHTML = icon('screen');
$('#vp-screen').addEventListener('click', openScreenShare);

$('#cc-mute').addEventListener('click', toggleMute);
$('#cc-deafen').addEventListener('click', toggleDeafen);
$('#cc-camera').addEventListener('click', toggleCamera);
$('#cc-screen').addEventListener('click', openScreenShare);
$('#cc-leave').innerHTML = icon('hangup');
$('#cc-leave').addEventListener('click', () => leaveCall());

// Shortcuts: Ctrl+Shift+M = mute, Ctrl+Shift+D = deafen
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'm') {
    e.preventDefault();
    toggleMute();
  } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') {
    e.preventDefault();
    toggleDeafen();
  }
});

window.addEventListener('beforeunload', () => {
  if (S.room) send({ t: 'leave' });
});

if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});

/* ============================================================
 * Start
 * ============================================================ */
renderControls();
showLogin();
if (S.settings.name && S.settings.server) {
  $('#login-btn').disabled = true;
  $('#login-btn').textContent = 'Connecting…';
  connect();
}
