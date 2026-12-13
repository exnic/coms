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
  historyLimit: 300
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

// ---------- Handler mesaje ----------
function handle(client, msg) {
  switch (msg.t) {
    case 'chat': {
      if (!textIds.has(msg.channel)) return;
      const text = String(msg.text || '').slice(0, 4000).trim();
      if (!text) return;
      const m = { id: shortId(), authorId: client.id, author: client.name, color: client.color, text, ts: Date.now() };
      const list = history[msg.channel];
      list.push(m);
      if (list.length > config.historyLimit) list.splice(0, list.length - config.historyLimit);
      scheduleSave();
      broadcast({ t: 'chat', channel: msg.channel, msg: m });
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
  const ip = String(req.socket.remoteAddress || '').replace('::ffff:', '');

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
      clients.set(client.id, client);
      console.log(`[coms] + ${name} (${ip})`);
      send(client, {
        t: 'welcome',
        id: client.id,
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
