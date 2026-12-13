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
const PASSWORD_FROM_ENV = process.env.COMS_PASSWORD !== undefined;
let PASSWORD = process.env.COMS_PASSWORD ?? config.password ?? '';
/** Administratorii: nume din config.json ("admins": ["Leo"]). Conteaza doar daca numele e revendicat (cheie secreta). */
const adminKeys = () => (Array.isArray(config.admins) ? config.admins : []).map((n) => String(n).trim().toLowerCase());

// ---------- Istoric mesaje ----------
let history = {};
/** Conversatii private: cheie (vezi dmKey) -> mesaje */
let dms = {};
/** Nume revendicate: nume mic -> { name, hash } (hash = sha256 al cheii secrete a persoanei) */
let identities = {};
/** Toti cei care au intrat vreodata: nume mic -> { name, color, firstSeen, lastSeen, lastIp, verified } */
let members = {};
/** Accese blocate: [{ key, name, hash, ip, at, by }] */
let bans = [];
try {
  if (fs.existsSync(DATA_PATH)) {
    const d = readJson(DATA_PATH);
    history = d.history || {};
    dms = d.dms || {};
    identities = d.identities || {};
    members = d.members || {};
    bans = Array.isArray(d.bans) ? d.bans : [];
  }
} catch (e) {
  console.warn('[coms] Nu am putut citi data.json:', e.message);
}
for (const c of config.textChannels) history[c.id] = history[c.id] || [];
// Cei care si-au revendicat numele inainte de lista de membri apar si ei in lista
for (const [k, idn] of Object.entries(identities)) if (!members[k]) members[k] = { name: idn.name, verified: true, firstSeen: null, lastSeen: null };

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFile(DATA_PATH, JSON.stringify({ history, dms, identities, members, bans }), (err) => {
      if (err) console.warn('[coms] Eroare la salvare:', err.message);
    });
  }, 1000);
}

// Canalele create din aplicatie se salveaza in config.json
let configTimer = null;
function saveConfig() {
  clearTimeout(configTimer);
  configTimer = setTimeout(() => {
    let onDisk = {};
    try {
      onDisk = readJson(CONFIG_PATH);
    } catch {}
    onDisk.textChannels = config.textChannels;
    onDisk.voiceChannels = config.voiceChannels;
    fs.writeFile(CONFIG_PATH, JSON.stringify(onDisk, null, 2), (err) => {
      if (err) console.warn('[coms] Nu am putut salva config.json:', err.message);
    });
  }, 500);
}

const nameKey = (n) => String(n).trim().toLowerCase();
const dmKey = (a, b) => JSON.stringify([nameKey(a), nameKey(b)].sort());
const dmMembers = (key) => JSON.parse(key);
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// ---------- Stare ----------
/** @type {Map<string, {id:string, ws:any, name:string, color:string, room:string|null, media:object, alive:boolean}>} */
const clients = new Map();
/** room id -> Set<client id> */
const rooms = new Map();
/** dm room id -> Set<client id> invitati (au voie sa intre) */
const roomInvites = new Map();

const voiceIds = new Set(config.voiceChannels.map((c) => c.id));
const textIds = new Set(config.textChannels.map((c) => c.id));

const STATUSES = ['online', 'away', 'dnd'];
const COLORS = ['#0f9b8e', '#e5484d', '#f5a524', '#3b82f6', '#a855f7', '#ec4899', '#22c55e', '#f97316', '#06b6d4', '#84cc16'];

const shortId = () => crypto.randomBytes(6).toString('hex');

function send(client, msg) {
  if (client && client.ws.readyState === 1) client.ws.send(JSON.stringify(msg));
}
function broadcast(msg, exceptId) {
  const data = JSON.stringify(msg);
  for (const c of clients.values()) if (c.id !== exceptId && c.ws.readyState === 1) c.ws.send(data);
}
function publicUser(c) {
  return { id: c.id, name: c.name, color: c.color, room: c.room, media: c.media, verified: !!c.verified, status: c.status || 'online' };
}
function broadcastPresence() {
  broadcast({ t: 'users', users: [...clients.values()].map(publicUser) });
}

/* ---------- Membri (si offline) + administrare ---------- */
const isAdmin = (c) => !!(c && c.verified && adminKeys().includes(nameKey(c.name)));
const isLocalIp = (ip) => !ip || ip === '127.0.0.1' || ip === '::1';
function publicMembers() {
  const banned = new Set(bans.map((b) => b.key));
  return Object.entries(members)
    .filter(([k]) => !banned.has(k))
    .map(([, m]) => ({ name: m.name, color: m.color, lastSeen: m.lastSeen }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
function adminState() {
  const admins = adminKeys();
  return {
    t: 'admin-state',
    members: Object.entries(members).map(([k, m]) => ({
      key: k,
      name: m.name,
      firstSeen: m.firstSeen,
      lastSeen: m.lastSeen,
      lastIp: m.lastIp,
      verified: !!m.verified,
      admin: admins.includes(k),
      online: [...clients.values()].some((c) => nameKey(c.name) === k)
    })),
    bans: bans.map((b) => ({ key: b.key, name: b.name, ip: b.ip || null, at: b.at, by: b.by })),
    passwordFromEnv: PASSWORD_FROM_ENV,
    hasPassword: !!PASSWORD
  };
}
function broadcastMembers() {
  broadcast({ t: 'members', members: publicMembers() });
  const st = adminState();
  for (const c of clients.values()) if (isAdmin(c)) send(c, st);
}
function toAdmins(msg) {
  for (const c of clients.values()) if (isAdmin(c)) send(c, msg);
}
/** Deconecteaza pe cineva cu un mesaj (si clientii vechi nu se mai reconecteaza singuri) */
function dropClient(c, message) {
  try {
    c.ws.send(JSON.stringify({ t: 'auth-failed', reason: 'kicked', message }));
  } catch {}
  setTimeout(() => c.ws.terminate(), 200);
}
function findBan(key, secret, ip) {
  const hash = secret ? sha256(secret) : null;
  return bans.find((b) => b.key === key || (hash && b.hash === hash) || (b.ip && b.ip === ip));
}
function handleAdmin(client, msg) {
  if (!isAdmin(client)) return send(client, { t: 'error', message: 'Doar administratorul serverului poate face asta.' });
  const key = nameKey(msg.name || '');
  const target = members[key];
  const done = (text) => {
    send(client, { t: 'admin-done', message: text });
    scheduleSave();
    broadcastMembers();
  };
  switch (msg.t) {
    case 'admin-kick': {
      const conns = [...clients.values()].filter((c) => nameKey(c.name) === key);
      if (!conns.length) return send(client, { t: 'error', message: 'Persoana nu e conectată.' });
      if (key === nameKey(client.name)) return send(client, { t: 'error', message: 'Nu te poți deconecta singur de aici.' });
      for (const c of conns) dropClient(c, 'Ai fost deconectat de administratorul serverului.');
      console.warn(`[coms] ! ${client.name} l-a deconectat pe ${target?.name || key}`);
      return done(`${target?.name || key} a fost deconectat.`);
    }
    case 'admin-ban': {
      if (!target) return send(client, { t: 'error', message: 'Persoana nu există în listă.' });
      if (key === nameKey(client.name) || adminKeys().includes(key)) return send(client, { t: 'error', message: 'Nu poți bloca un administrator.' });
      if (bans.some((b) => b.key === key)) return send(client, { t: 'error', message: 'Persoana e deja blocată.' });
      const ip = msg.withIp && !isLocalIp(target.lastIp) ? target.lastIp : null;
      bans.push({ key, name: target.name, hash: identities[key]?.hash || null, ip, at: Date.now(), by: client.name });
      for (const c of clients.values()) {
        if (nameKey(c.name) === key || (ip && c.ip === ip)) dropClient(c, 'Accesul tău pe acest server a fost blocat.');
      }
      console.warn(`[coms] ! ${client.name} l-a blocat pe ${target.name}${ip ? ` (si adresa ${ip})` : ''}`);
      return done(`${target.name} a fost blocat${ip ? ' (și adresa lui)' : ''}.`);
    }
    case 'admin-unban': {
      const i = bans.findIndex((b) => b.key === nameKey(msg.key || ''));
      if (i < 0) return;
      const [b] = bans.splice(i, 1);
      console.log(`[coms] ${client.name} l-a deblocat pe ${b.name}`);
      return done(`${b.name} a fost deblocat.`);
    }
    case 'admin-forget': {
      if (!target) return;
      if ([...clients.values()].some((c) => nameKey(c.name) === key)) return send(client, { t: 'error', message: 'Persoana e conectată. Deconecteaz-o întâi.' });
      if (adminKeys().includes(key)) return send(client, { t: 'error', message: 'Nu poți șterge un administrator.' });
      delete members[key];
      // Numele devine liber doar daca persoana nu e blocata (altfel ramane rezervat)
      if (!bans.some((b) => b.key === key)) delete identities[key];
      console.log(`[coms] ${client.name} l-a sters din lista pe ${target.name}`);
      return done(`${target.name} a fost șters din listă.`);
    }
    case 'admin-password': {
      if (PASSWORD_FROM_ENV) return send(client, { t: 'error', message: 'Parola e setată din variabila COMS_PASSWORD; schimb-o acolo.' });
      const pw = String(msg.password || '');
      if (pw.length < 8 || pw.length > 128) return send(client, { t: 'error', message: 'Parola trebuie să aibă între 8 și 128 de caractere.' });
      PASSWORD = pw;
      config.password = pw;
      let onDisk = {};
      try {
        onDisk = readJson(CONFIG_PATH);
      } catch {}
      onDisk.password = pw;
      fs.writeFile(CONFIG_PATH, JSON.stringify(onDisk, null, 2), (err) => err && console.warn('[coms] Nu am putut salva parola:', err.message));
      console.warn(`[coms] ! ${client.name} a schimbat parola serverului`);
      return done('Parola serverului a fost schimbată. Cei conectați acum rămân conectați; data viitoare le trebuie parola nouă.');
    }
  }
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

/** Toate listele de mesaje (canale + conversatii private) */
function* allLists() {
  yield* Object.values(history);
  yield* Object.values(dms);
}

function newMessage(client, extra) {
  return { id: shortId(), authorId: client.id, author: client.name, color: client.color, text: '', ts: Date.now(), ...extra };
}
function pushLimited(list, m) {
  list.push(m);
  if (list.length > config.historyLimit) {
    // Fisierele din mesajele vechi, scoase din istoric, se sterg de pe disc
    for (const old of list.splice(0, list.length - config.historyLimit)) {
      if (old.file) fs.unlink(filePathOf(old.file.id), () => {});
    }
  }
  scheduleSave();
}

function postMessage(client, channel, extra) {
  const m = newMessage(client, extra);
  pushLimited(history[channel], m);
  broadcast({ t: 'chat', channel, msg: m });
}

/** Clientii conectati si verificati care poarta numele dat */
function clientsNamed(name) {
  const k = nameKey(name);
  return [...clients.values()].filter((c) => c.verified && nameKey(c.name) === k);
}

function postDm(client, toName, extra) {
  const key = dmKey(client.name, toName);
  const m = newMessage(client, extra);
  pushLimited((dms[key] = dms[key] || []), m);
  const display = identities[nameKey(toName)]?.name || toName;
  for (const c of clientsNamed(client.name)) send(c, { t: 'dm', with: display, msg: m });
  if (nameKey(toName) !== nameKey(client.name)) for (const c of clientsNamed(toName)) send(c, { t: 'dm', with: client.name, msg: m });
}

/** Conversatiile private ale unei persoane, pentru mesajul de bun venit */
function dmsFor(name) {
  const k = nameKey(name);
  const out = [];
  for (const [key, messages] of Object.entries(dms)) {
    const [a, b] = dmMembers(key);
    if (a !== k && b !== k) continue;
    const other = a === k ? b : a;
    out.push({ with: identities[other]?.name || other, messages });
  }
  return out;
}

/** Unde e postat un fisier: { file, channel } sau { file, dm: cheie } */
function findFile(id) {
  for (const [channel, list] of Object.entries(history)) {
    const m = list.find((x) => x.file?.id === id);
    if (m) return { file: m.file, channel };
  }
  for (const [key, list] of Object.entries(dms)) {
    const m = list.find((x) => x.file?.id === id);
    if (m) return { file: m.file, dm: key };
  }
  return null;
}

/** Octeti rezervati de incarcarile in curs (ca doua incarcari simultane sa nu depaseasca limita) */
let pendingBytes = 0;

/** Fisierele salvate, cu marimea si data mesajului lor (cele fara mesaj au data fisierului) */
function storedFiles() {
  const msgTs = new Map();
  for (const list of allLists()) for (const m of list) if (m.file) msgTs.set(m.file.id, m.ts);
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
    for (const list of allLists()) for (const m of list) if (m.file && set.has(m.file.id)) m.file.expired = true;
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
  const dmTo = q.get('dm');
  if (dmTo != null) {
    if (!client.verified) return sendJson(res, 403, { error: 'Actualizează aplicația ca să trimiți mesaje private.' });
    if (!identities[nameKey(dmTo)]) return sendJson(res, 400, { error: 'Persoana nu există pe server.' });
  } else if (!textIds.has(channel)) return sendJson(res, 400, { error: 'Canal invalid.' });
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
      if (dmTo != null) {
        console.log(`[coms] ${client.name} a trimis privat un fisier (${Math.round(size / 1024)} KB)`);
        postDm(client, dmTo, { text, file });
      } else {
        if (!textIds.has(channel)) {
          fs.unlink(filePathOf(id), () => {});
          return sendJson(res, 410, { error: 'Canalul a fost șters.' });
        }
        console.log(`[coms] ${client.name} a trimis ${file.name} (${Math.round(size / 1024)} KB)`);
        postMessage(client, channel, { text, file });
      }
      sendJson(res, 200, { ok: true, id });
    });
  });
}

function handleDownload(req, res, id, client) {
  const p = filePathOf(id);
  const found = findFile(id);
  // Fisierele din conversatii private: doar pentru cei doi participanti
  if (!found || (found.dm && !(client.verified && dmMembers(found.dm).includes(nameKey(client.name))))) {
    res.writeHead(404);
    return res.end('Not found');
  }
  let st;
  try {
    st = fs.statSync(p);
  } catch {
    res.writeHead(404);
    return res.end('Not found');
  }
  const meta = found.file;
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

// ---------- Canale create din aplicatie ----------
const MAX_CHANNELS = 30;
function cleanChannelName(name, kind) {
  let n = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 32);
  if (kind === 'text') n = n.toLowerCase().replace(/\s/g, '-');
  return n;
}
function broadcastChannels() {
  broadcast({ t: 'channels', textChannels: config.textChannels, voiceChannels: config.voiceChannels });
}
function handleChannelEdit(client, msg) {
  const fail = (message) => send(client, { t: 'error', message });
  const kind = msg.kind === 'voice' ? 'voice' : 'text';
  if (msg.t === 'channel-create') {
    const list = kind === 'voice' ? config.voiceChannels : config.textChannels;
    if (list.length >= MAX_CHANNELS) return fail(`Pot exista maxim ${MAX_CHANNELS} canale de acest tip.`);
    const name = cleanChannelName(msg.name, kind);
    if (!name) return fail('Numele canalului nu poate fi gol.');
    if (list.some((c) => c.name.toLowerCase() === name.toLowerCase())) return fail('Există deja un canal cu acest nume.');
    const ch = { id: (kind === 'voice' ? 'v-' : 't-') + shortId(), name };
    if (kind === 'voice') {
      const limit = Math.max(0, Math.min(99, Math.floor(Number(msg.limit) || 0)));
      if (limit) ch.limit = limit;
      voiceIds.add(ch.id);
    } else {
      textIds.add(ch.id);
      history[ch.id] = [];
    }
    list.push(ch);
    console.log(`[coms] ${client.name} a creat canalul ${kind} "${name}"`);
  } else {
    const id = String(msg.id || '');
    const isVoice = voiceIds.has(id);
    if (!isVoice && !textIds.has(id)) return fail('Canalul nu există.');
    const list = isVoice ? config.voiceChannels : config.textChannels;
    const ch = list.find((c) => c.id === id);
    if (msg.t === 'channel-update') {
      const name = cleanChannelName(msg.name, isVoice ? 'voice' : 'text');
      if (!name) return fail('Numele canalului nu poate fi gol.');
      if (list.some((c) => c.id !== id && c.name.toLowerCase() === name.toLowerCase())) return fail('Există deja un canal cu acest nume.');
      ch.name = name;
      if (isVoice) {
        const limit = Math.max(0, Math.min(99, Math.floor(Number(msg.limit) || 0)));
        if (limit) ch.limit = limit;
        else delete ch.limit;
      }
    } else {
      if (list.length <= 1) return fail('Trebuie să rămână cel puțin un canal de acest tip.');
      if (isVoice && rooms.get(id)?.size) return fail('Nu poți șterge o cameră în care sunt oameni.');
      list.splice(list.indexOf(ch), 1);
      if (isVoice) voiceIds.delete(id);
      else {
        textIds.delete(id);
        for (const m of history[id] || []) if (m.file) fs.unlink(filePathOf(m.file.id), () => {});
        delete history[id];
        scheduleSave();
      }
      console.log(`[coms] ${client.name} a sters canalul "${ch.name}"`);
    }
  }
  saveConfig();
  broadcastChannels();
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
    case 'dm': {
      if (!client.verified) return send(client, { t: 'error', message: 'Actualizează aplicația ca să trimiți mesaje private.' });
      const to = String(msg.to || '');
      if (!identities[nameKey(to)]) return send(client, { t: 'error', message: 'Persoana nu există pe server.' });
      const text = String(msg.text || '').slice(0, 4000).trim();
      if (!text) return;
      postDm(client, to, { text });
      break;
    }
    case 'channel-create':
    case 'channel-update':
    case 'channel-delete':
      handleChannelEdit(client, msg);
      break;
    case 'join': {
      const roomId = String(msg.room || '');
      if (voiceIds.has(roomId)) {
        const ch = config.voiceChannels.find((c) => c.id === roomId);
        const inside = rooms.get(roomId)?.size || 0;
        if (ch?.limit && inside >= ch.limit && client.room !== roomId) {
          return send(client, { t: 'error', message: `Camera „${ch.name}” e plină (maxim ${ch.limit}).` });
        }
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
    case 'admin-kick':
    case 'admin-ban':
    case 'admin-unban':
    case 'admin-forget':
    case 'admin-password':
      handleAdmin(client, msg);
      break;
    case 'status': {
      const st = STATUSES.includes(msg.status) ? msg.status : 'online';
      if (client.status === st) return;
      client.status = st;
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
    if (req.method === 'GET' && FILE_ID_RE.test(id)) return handleDownload(req, res, id, client);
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
      let name = String(msg.name || '').trim().slice(0, 32) || 'Anonim';
      // Numele revendicate se pot folosi doar cu cheia lor secreta
      const claim = identities[nameKey(name)];
      const secret = typeof msg.identity === 'string' && /^[a-f0-9]{64}$/.test(msg.identity) ? msg.identity : null;
      // Acces blocat de administrator (dupa nume, cheia aplicatiei sau adresa)
      const ban = findBan(nameKey(name), secret, ip);
      if (ban) {
        console.warn(`[coms] ! acces refuzat (blocat): "${name}" de la ${ip}`);
        ws.send(JSON.stringify({ t: 'auth-failed', reason: 'banned', message: 'Accesul tău pe acest server a fost blocat.' }));
        return ws.close();
      }
      if (claim && claim.hash !== (secret && sha256(secret))) {
        ws.send(JSON.stringify({ t: 'auth-failed', reason: 'name-taken', message: `Numele „${claim.name}” e deja folosit de altcineva pe acest server. Alege alt nume.` }));
        return ws.close();
      }
      let verified = false;
      if (secret) {
        if (!claim) {
          identities[nameKey(name)] = { name, hash: sha256(secret) };
          scheduleSave();
          console.log(`[coms] numele "${name}" a fost revendicat`);
        } else name = claim.name; // aceeasi scriere ca la prima revendicare
        verified = true;
      }
      clearTimeout(helloTimer);
      authFails.delete(ip);
      const mk = nameKey(name);
      const isNew = !members[mk];
      const color = members[mk]?.color || COLORS[Math.floor(Math.random() * COLORS.length)];
      members[mk] = { ...members[mk], name, color, firstSeen: members[mk]?.firstSeen || Date.now(), lastSeen: Date.now(), lastIp: ip, verified };
      scheduleSave();
      client = {
        id: shortId(),
        ws,
        ip,
        name,
        color,
        room: null,
        status: STATUSES.includes(msg.status) ? msg.status : 'online',
        media: { muted: false, deafened: false, camera: false, screen: false },
        alive: true
      };
      client.verified = verified;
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
        verified,
        admin: isAdmin(client),
        dms: verified ? dmsFor(name) : [],
        users: [...clients.values()].map(publicUser),
        members: publicMembers()
      });
      if (isNew) {
        console.warn(`[coms] * persoana noua pe server: "${name}" (${ip})`);
        toAdmins({ t: 'admin-alert', kind: 'new-member', name, ip, verified });
      }
      broadcastPresence();
      broadcastMembers();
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
    const m = members[nameKey(client.name)];
    if (m) {
      m.lastSeen = Date.now();
      scheduleSave();
    }
    broadcastPresence();
    broadcastMembers();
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
