// Coms – server de semnalizare (WebRTC), prezenta si chat text.
// Ruleaza:  node server.js   (sau npm start)
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

// ---------- Configuratie ----------
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data.json');
const WEB_ROOT = path.join(__dirname, '..', 'client', 'renderer');

const DEFAULT_CONFIG = {
  port: 3000,
  password: '',
  serverName: 'Coms',
  textChannels: [
    { id: 'general', name: 'general' },
    { id: 'random', name: 'random' }
  ],
  voiceChannels: [
    { id: 'lounge', name: 'Lounge' },
    { id: 'gaming', name: 'Gaming' },
    { id: 'meeting', name: 'Meeting' }
  ],
  historyLimit: 300,
  maxFileMB: 100,
  maxStorageMB: 5000
};

if (!fs.existsSync(CONFIG_PATH)) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2));
  console.log('[coms] Am creat config.json implicit.');
}
// Citire JSON tolerant la BOM (Windows PowerShell 5.1 salveaza UTF-8 cu BOM)
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));
const config = { ...DEFAULT_CONFIG, ...readJson(CONFIG_PATH) };
const PORT = Number(process.env.PORT || config.port);
const PASSWORD = process.env.COMS_PASSWORD ?? config.password ?? '';

// ---------- Istoric mesaje ----------
let history = {};
try {
  if (fs.existsSync(DATA_PATH)) history = readJson(DATA_PATH).history || {};
} catch (e) {
  console.warn('[coms] Nu am putut citi data.json:', e.message);
}
for (const c of config.textChannels) history[c.id] = history[c.id] || [];

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFile(DATA_PATH, JSON.stringify({ history }), (err) => {
      if (err) console.warn('[coms] Eroare la salvare:', err.message);
    });
  }, 1000);
}

// ---------- Stare ----------
/** @type {Map<string, {id:string, ws:any, name:string, color:string, room:string|null, media:object, alive:boolean}>} */
const clients = new Map();
/** room id -> Set<client id> */
const rooms = new Map();
/** dm room id -> Set<client id> invitati (au voie sa intre) */
const roomInvites = new Map();

const voiceIds = new Set(config.voiceChannels.map((c) => c.id));
const textIds = new Set(config.textChannels.map((c) => c.id));

const COLORS = ['#5865f2', '#eb459e', '#57f287', '#fee75c', '#ed4245', '#3ba55c', '#faa61a', '#9b59b6', '#1abc9c', '#e67e22'];

const shortId = () => crypto.randomBytes(6).toString('hex');

function send(client, msg) {
  if (client && client.ws.readyState === 1) client.ws.send(JSON.stringify(msg));
}
function broadcast(msg, exceptId) {
  const data = JSON.stringify(msg);
  for (const c of clients.values()) if (c.id !== exceptId && c.ws.readyState === 1) c.ws.send(data);
}
function publicUser(c) {
  return { id: c.id, name: c.name, color: c.color, room: c.room, media: c.media };
}
function broadcastPresence() {
  broadcast({ t: 'users', users: [...clients.values()].map(publicUser) });
}

function leaveRoom(client) {
  const roomId = client.room;
  if (!roomId) return;
  const set = rooms.get(roomId);
  client.room = null;
  client.media = { ...client.media, camera: false, screen: false, cameraStreamId: null, screenStreamId: null };
  if (set) {
    set.delete(client.id);
    for (const pid of set) send(clients.get(pid), { t: 'peer-left', id: client.id, room: roomId });
    if (set.size === 0) {
      rooms.delete(roomId);
      roomInvites.delete(roomId);
    } else if (roomId.startsWith('dm-') && set.size === 1) {
      // A ramas o singura persoana intr-un apel privat: ii spunem ca s-a terminat.
      const [lastId] = set;
      send(clients.get(lastId), { t: 'call-ended', room: roomId, by: client.id });
    }
  }
}

function joinRoom(client, roomId) {
  if (client.room === roomId) return;
  leaveRoom(client);
  if (!rooms.has(roomId)) rooms.set(roomId, new Set());
  const set = rooms.get(roomId);
  const peers = [...set];
  set.add(client.id);
  client.room = roomId;
  send(client, { t: 'room-joined', room: roomId, peers });
  for (const pid of peers) send(clients.get(pid), { t: 'peer-joined', id: client.id, room: roomId });
}

// ---------- Mesaje si fisiere ----------
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const FILE_ID_RE = /^[a-f0-9]{24}$/;
const filePathOf = (id) => path.join(UPLOAD_DIR, id + '.bin');
/** token de fisiere -> client (valabil cat timp clientul e conectat) */
const fileTokens = new Map();

function postMessage(client, channel, extra) {
  const m = { id: shortId(), authorId: client.id, author: client.name, color: client.color, text: '', ts: Date.now(), ...extra };
  const list = history[channel];
  list.push(m);
  if (list.length > config.historyLimit) {
    // Fisierele din mesajele vechi, scoase din istoric, se sterg de pe disc
    for (const old of list.splice(0, list.length - config.historyLimit)) {
      if (old.file) fs.unlink(filePathOf(old.file.id), () => {});
    }
  }
  scheduleSave();
  broadcast({ t: 'chat', channel, msg: m });
}

/** Octeti rezervati de incarcarile in curs (ca doua incarcari simultane sa nu depaseasca limita) */
let pendingBytes = 0;

/** Fisierele salvate, cu marimea si data mesajului lor (cele fara mesaj au data fisierului) */
function storedFiles() {
  const msgTs = new Map();
  for (const list of Object.values(history)) for (const m of list) if (m.file) msgTs.set(m.file.id, m.ts);
  const files = [];
  for (const f of fs.readdirSync(UPLOAD_DIR)) {
    if (!f.endsWith('.bin')) continue;
    const id = f.slice(0, -4);
    try {
      const st = fs.statSync(path.join(UPLOAD_DIR, f));
      files.push({ id, size: st.size, ts: msgTs.get(id) ?? st.mtimeMs });
    } catch {}
  }
  return files;
}

/**
 * Face loc pentru un fisier nou stergand cele mai vechi fisiere, pana incape.
 * Mesajele raman in chat, dar fisierele lor sunt marcate ca expirate.
 */
function makeRoom(needed) {
  const cap = Number(config.maxStorageMB) * 1024 * 1024;
  const files = storedFiles().sort((a, b) => a.ts - b.ts);
  let used = files.reduce((s, f) => s + f.size, 0) + pendingBytes;
  const expired = [];
  for (const f of files) {
    if (used + needed <= cap) break;
    try {
      fs.unlinkSync(filePathOf(f.id));
    } catch {
      continue;
    }
    used -= f.size;
    expired.push(f.id);
  }
  if (expired.length) {
    const set = new Set(expired);
    for (const list of Object.values(history)) for (const m of list) if (m.file && set.has(m.file.id)) m.file.expired = true;
    scheduleSave();
    broadcast({ t: 'files-expired', ids: expired });
    console.log(`[coms] spatiu plin: am sters ${expired.length} fisiere vechi`);
  }
  return used + needed <= cap;
}

function cleanFileName(name) {
  const n = String(name || '')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .replace(/^[.\s]+/, '')
    .trim()
    .slice(0, 180);
  return n || 'fisier';
}

// Tipuri afisate direct in chat; orice altceva se descarca doar ca fisier
const INLINE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

function handleUpload(req, res, client) {
  const q = new URL(req.url, 'http://x').searchParams;
  const channel = q.get('channel');
  if (!textIds.has(channel)) return sendJson(res, 400, { error: 'Canal invalid.' });
  const maxBytes = Number(config.maxFileMB) * 1024 * 1024;
  const declared = Number(req.headers['content-length'] || 0);
  if (!declared) return sendJson(res, 411, { error: 'Fisier gol.' });
  if (declared > maxBytes) return sendJson(res, 413, { error: `Fișierul e prea mare (maxim ${config.maxFileMB} MB).` });
  if ((client.uploads || 0) >= 3) return sendJson(res, 429, { error: 'Prea multe încărcări în același timp.' });
  if (!makeRoom(declared)) {
    return sendJson(res, 507, { error: 'Serverul nu mai are spațiu pentru fișiere.' });
  }
  client.uploads = (client.uploads || 0) + 1;
  pendingBytes += declared;

  const id = crypto.randomBytes(12).toString('hex');
  const tmp = filePathOf(id) + '.part';
  const out = fs.createWriteStream(tmp);
  let size = 0;
  let failed = false;
  const fail = (status, error) => {
    if (failed) return;
    failed = true;
    release();
    out.destroy();
    fs.unlink(tmp, () => {});
    if (!res.headersSent) sendJson(res, status, { error });
    req.destroy();
  };
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > maxBytes) fail(413, `Fișierul e prea mare (maxim ${config.maxFileMB} MB).`);
  });
  req.on('aborted', () => fail(400, 'Încărcare întreruptă.'));
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    pendingBytes = Math.max(0, pendingBytes - declared);
    client.uploads = Math.max(0, (client.uploads || 1) - 1);
  };
  // Rezervarea se elibereaza abia dupa ce fisierul e salvat (sau incarcarea a esuat)
  req.on('close', () => {
    if (!req.complete) fail(400, 'Încărcare întreruptă.');
  });
  req.pipe(out);
  out.on('error', () => fail(500, 'Eroare la salvare.'));
  out.on('finish', () => {
    if (failed) return;
    fs.rename(tmp, filePathOf(id), (err) => {
      release();
      if (err) return fail(500, 'Eroare la salvare.');
      const type = String(q.get('type') || '').toLowerCase();
      const file = { id, name: cleanFileName(q.get('name')), size, type: INLINE_TYPES.has(type) ? type : '' };
      const text = String(q.get('text') || '').slice(0, 4000).trim();
      console.log(`[coms] ${client.name} a trimis ${file.name} (${Math.round(size / 1024)} KB)`);
      postMessage(client, channel, { text, file });
      sendJson(res, 200, { ok: true, id });
    });
  });
}

function handleDownload(req, res, id) {
  const p = filePathOf(id);
  let st;
  try {
    st = fs.statSync(p);
  } catch {
    res.writeHead(404);
    return res.end('Not found');
  }
  // Cautam numele si tipul in istoric
  let meta = null;
  for (const list of Object.values(history)) {
    meta = list.find((m) => m.file?.id === id)?.file;
    if (meta) break;
  }
  const name = meta?.name || 'fisier';
  res.writeHead(200, {
    'Content-Type': meta?.type && INLINE_TYPES.has(meta.type) ? meta.type : 'application/octet-stream',
    'Content-Length': st.size,
    'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, max-age=86400'
  });
  fs.createReadStream(p).pipe(res);
}

// ---------- Handler mesaje ----------
function handle(client, msg) {
  switch (msg.t) {
    case 'chat': {
      if (!textIds.has(msg.channel)) return;
      const text = String(msg.text || '').slice(0, 4000).trim();
      if (!text) return;
      postMessage(client, msg.channel, { text });
      break;
    }
    case 'join': {
      const roomId = String(msg.room || '');
      if (voiceIds.has(roomId)) {
        joinRoom(client, roomId);
      } else if (roomId.startsWith('dm-') && (rooms.get(roomId)?.size || roomInvites.get(roomId)?.has(client.id))) {
        const inv = roomInvites.get(roomId);
        if (inv && !inv.has(client.id)) return send(client, { t: 'error', message: 'Nu esti invitat in acest apel.' });
        joinRoom(client, roomId);
      } else return;
      broadcastPresence();
      break;
    }
    case 'leave': {
      leaveRoom(client);
      broadcastPresence();
      break;
    }
    case 'media': {
      const m = msg.media || {};
      client.media = {
        muted: !!m.muted,
        deafened: !!m.deafened,
        camera: !!m.camera,
        screen: !!m.screen,
        cameraStreamId: m.cameraStreamId || null,
        screenStreamId: m.screenStreamId || null
      };
      broadcastPresence();
      break;
    }
    case 'signal': {
      const target = clients.get(msg.to);
      // Semnalizarea e permisa doar intre persoane din aceeasi camera.
      if (!target || !client.room || target.room !== client.room) return;
      send(target, { t: 'signal', from: client.id, data: msg.data });
      break;
    }
    case 'call': {
      const target = clients.get(msg.to);
      if (!target || target.id === client.id) return;
      let roomId = client.room && client.room.startsWith('dm-') ? client.room : null;
      if (!roomId) {
        roomId = 'dm-' + shortId();
        roomInvites.set(roomId, new Set([client.id]));
        joinRoom(client, roomId);
      }
      roomInvites.get(roomId)?.add(target.id);
      send(target, { t: 'incoming', room: roomId, from: client.id, fromName: client.name });
      send(client, { t: 'calling', room: roomId, to: target.id });
      broadcastPresence();
      break;
    }
    case 'call-answer': {
      const roomId = String(msg.room || '');
      const inv = roomInvites.get(roomId);
      if (!inv || !inv.has(client.id)) return;
      const members = rooms.get(roomId) || new Set();
      if (msg.accept) {
        joinRoom(client, roomId);
        broadcastPresence();
      } else {
        inv.delete(client.id);
        for (const pid of members) send(clients.get(pid), { t: 'call-declined', room: roomId, by: client.id });
      }
      break;
    }
    case 'call-cancel': {
      const roomId = String(msg.room || '');
      const target = clients.get(msg.to);
      if (target) {
        roomInvites.get(roomId)?.delete(target.id);
        send(target, { t: 'call-cancelled', room: roomId, by: client.id });
      }
      break;
    }
    default:
      break;
  }
}

// ---------- HTTP (serveste si clientul web, optional) ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav'
};
const httpServer = http.createServer((req, res) => {
  // Fisiere: autentificare cu tokenul primit la conectare (header, nu cookie),
  // deci CORS deschis e sigur (aplicatia desktop are alta origine decat serverul).
  if (req.url.startsWith('/upload') || req.url.startsWith('/files/')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'X-Coms-Token, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    const client = fileTokens.get(String(req.headers['x-coms-token'] || ''));
    if (!client) return sendJson(res, 401, { error: 'Neautentificat.' });
    if (req.method === 'POST' && req.url.startsWith('/upload?')) return handleUpload(req, res, client);
    const id = req.url.slice('/files/'.length).split('?')[0];
    if (req.method === 'GET' && FILE_ID_RE.test(id)) return handleDownload(req, res, id);
    return sendJson(res, 404, { error: 'Not found' });
  }
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, users: clients.size }));
  }
  let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.normalize(path.join(WEB_ROOT, urlPath));
  if (!filePath.startsWith(WEB_ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    return res.end('Not found');
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer'
  });
  fs.createReadStream(filePath).pipe(res);
});

const wss = new WebSocketServer({ server: httpServer, maxPayload: 256 * 1024 });

// ---------- Protectii ----------
const LIMITS = {
  maxConnections: Number(config.maxConnections || 200),
  maxConnectionsPerIp: Number(config.maxConnectionsPerIp || 20),
  authFailsBeforeBlock: 5,
  authBlockMs: 15 * 60 * 1000,
  helloTimeoutMs: 10 * 1000,
  msgWindowMs: 10 * 1000,
  maxMsgsPerWindow: 400
};
/** ip -> numar conexiuni deschise */
const connsPerIp = new Map();
/** ip -> { fails, blockedUntil } */
const authFails = new Map();

// Adresa reala a clientului. In spatele proxy-ului local (Tailscale Funnel/Serve)
// toate conexiunile vin de la 127.0.0.1, asa ca folosim adresa trimisa de proxy.
// Header-ul e crezut DOAR cand conexiunea vine chiar de pe acest calculator.
function clientIp(req) {
  const direct = String(req.socket.remoteAddress || '').replace('::ffff:', '');
  if (direct === '127.0.0.1' || direct === '::1') {
    const fwd = String(req.headers['x-forwarded-for'] || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (fwd.length) return fwd[fwd.length - 1];
  }
  return direct;
}

function passwordMatches(given) {
  // Comparatie in timp constant (nu dezvaluie cat din parola e corect)
  const a = crypto.createHash('sha256').update(String(given ?? '')).digest();
  const b = crypto.createHash('sha256').update(PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}
function isBlocked(ip) {
  const f = authFails.get(ip);
  return !!(f && f.blockedUntil > Date.now());
}
function registerAuthFail(ip) {
  const f = authFails.get(ip) || { fails: 0, blockedUntil: 0 };
  f.fails += 1;
  if (f.fails >= LIMITS.authFailsBeforeBlock) {
    f.blockedUntil = Date.now() + LIMITS.authBlockMs;
    f.fails = 0;
    console.warn(`[coms] ! ${ip} blocat 15 minute (prea multe parole gresite)`);
  }
  authFails.set(ip, f);
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, f] of authFails) if (f.blockedUntil < now && f.fails === 0) authFails.delete(ip);
}, 60 * 1000);

wss.on('connection', (ws, req) => {
  let client = null;
  const ip = clientIp(req);

  // Limite de conexiuni
  const ipConns = (connsPerIp.get(ip) || 0) + 1;
  if (wss.clients.size > LIMITS.maxConnections || ipConns > LIMITS.maxConnectionsPerIp) {
    return ws.close(1013, 'prea multe conexiuni');
  }
  connsPerIp.set(ip, ipConns);
  ws.on('close', () => {
    const n = (connsPerIp.get(ip) || 1) - 1;
    if (n <= 0) connsPerIp.delete(ip);
    else connsPerIp.set(ip, n);
  });

  if (isBlocked(ip)) {
    ws.send(JSON.stringify({ t: 'auth-failed', message: 'Prea multe încercări greșite. Încearcă din nou peste 15 minute.' }));
    return ws.close();
  }

  // Cine nu se prezinta in 10 secunde e deconectat
  const helloTimer = setTimeout(() => {
    if (!client) ws.terminate();
  }, LIMITS.helloTimeoutMs);

  // Limita de mesaje (anti-spam / anti-flood)
  let windowStart = Date.now();
  let windowCount = 0;

  ws.on('message', (raw) => {
    const now = Date.now();
    if (now - windowStart > LIMITS.msgWindowMs) {
      windowStart = now;
      windowCount = 0;
    }
    if (++windowCount > LIMITS.maxMsgsPerWindow) {
      console.warn(`[coms] ! ${client?.name || ip} deconectat (prea multe mesaje)`);
      return ws.terminate();
    }
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (!client) {
      if (msg.t !== 'hello') return ws.terminate();
      if (PASSWORD && !passwordMatches(msg.password)) {
        registerAuthFail(ip);
        console.warn(`[coms] ! parola gresita de la ${ip}`);
        ws.send(JSON.stringify({ t: 'auth-failed', message: 'Parola serverului este gresita.' }));
        return ws.close();
      }
      clearTimeout(helloTimer);
      authFails.delete(ip);
      const name = String(msg.name || '').trim().slice(0, 32) || 'Anonim';
      client = {
        id: shortId(),
        ws,
        name,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        room: null,
        media: { muted: false, deafened: false, camera: false, screen: false },
        alive: true
      };
      client.fileToken = crypto.randomBytes(24).toString('hex');
      fileTokens.set(client.fileToken, client);
      clients.set(client.id, client);
      console.log(`[coms] + ${name} (${ip})`);
      send(client, {
        t: 'welcome',
        id: client.id,
        fileToken: client.fileToken,
        maxFileMB: Number(config.maxFileMB),
        serverName: config.serverName,
        textChannels: config.textChannels,
        voiceChannels: config.voiceChannels,
        history,
        users: [...clients.values()].map(publicUser)
      });
      broadcastPresence();
      return;
    }
    try {
      handle(client, msg);
    } catch (e) {
      console.error('[coms] Eroare:', e);
    }
  });

  ws.on('pong', () => {
    if (client) client.alive = true;
  });

  ws.on('close', () => {
    if (!client) return;
    console.log(`[coms] - ${client.name}`);
    fileTokens.delete(client.fileToken);
    leaveRoom(client);
    clients.delete(client.id);
    broadcastPresence();
  });
});

// Deconecteaza clientii morti
setInterval(() => {
  for (const c of clients.values()) {
    if (!c.alive) {
      c.ws.terminate();
      continue;
    }
    c.alive = false;
    try {
      c.ws.ping();
    } catch {}
  }
}, 20000);

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`[coms] Server pornit pe portul ${PORT}${PASSWORD ? ' (cu parola)' : ''}`);
  console.log(`[coms] Clientii se conecteaza la: ws://<IP-ul-tau>:${PORT}`);
});
