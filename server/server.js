// Coms – signaling server (WebRTC), presence and text chat.
// Run:  node server.js   (or npm start)
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

// ---------- Configuration ----------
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
  console.log('[coms] Created a default config.json.');
}
// BOM-tolerant JSON reading (Windows PowerShell 5.1 saves UTF-8 with a BOM)
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));
const config = { ...DEFAULT_CONFIG, ...readJson(CONFIG_PATH) };
const PORT = Number(process.env.PORT || config.port);
const PASSWORD_FROM_ENV = process.env.COMS_PASSWORD !== undefined;
let PASSWORD = process.env.COMS_PASSWORD ?? config.password ?? '';
/** Administrators: names from config.json ("admins": ["Leo"]). Only counts if the name is claimed (secret key). */
const adminKeys = () => (Array.isArray(config.admins) ? config.admins : []).map((n) => String(n).trim().toLowerCase());

// ---------- Message history ----------
let history = {};
/** Direct conversations: key (see dmKey) -> messages */
let dms = {};
/** Claimed names: lowercase name -> { name, hash } (hash = sha256 of the person's secret key) */
let identities = {};
/** Everyone who has ever joined: lowercase name -> { name, color, firstSeen, lastSeen, lastIp, verified } */
let members = {};
/** Blocked access: [{ key, name, hash, ip, at, by }] */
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
  console.warn('[coms] Could not read data.json:', e.message);
}
for (const c of config.textChannels) history[c.id] = history[c.id] || [];
// People who claimed their name before the member list existed show up in it too
for (const [k, idn] of Object.entries(identities)) if (!members[k]) members[k] = { name: idn.name, verified: true, firstSeen: null, lastSeen: null };

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFile(DATA_PATH, JSON.stringify({ history, dms, identities, members, bans }), (err) => {
      if (err) console.warn('[coms] Error while saving:', err.message);
    });
  }, 1000);
}

// Channels created from the app are saved in config.json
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
      if (err) console.warn('[coms] Could not save config.json:', err.message);
    });
  }, 500);
}

const nameKey = (n) => String(n).trim().toLowerCase();
const dmKey = (a, b) => JSON.stringify([nameKey(a), nameKey(b)].sort());
const dmMembers = (key) => JSON.parse(key);
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// ---------- State ----------
/** @type {Map<string, {id:string, ws:any, name:string, color:string, room:string|null, media:object, alive:boolean}>} */
const clients = new Map();
/** room id -> Set<client id> */
const rooms = new Map();
/** dm room id -> Set<client id> of invited people (allowed to join) */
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

/* ---------- Members (including offline) + administration ---------- */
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
/** Disconnects someone with a message (old clients do not reconnect by themselves either) */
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
  if (!isAdmin(client)) return send(client, { t: 'error', message: 'Only the server administrator can do that.' });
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
      if (!conns.length) return send(client, { t: 'error', message: 'That person is not connected.' });
      if (key === nameKey(client.name)) return send(client, { t: 'error', message: 'You cannot disconnect yourself from here.' });
      for (const c of conns) dropClient(c, 'You were disconnected by the server administrator.');
      console.warn(`[coms] ! ${client.name} disconnected ${target?.name || key}`);
      return done(`${target?.name || key} was disconnected.`);
    }
    case 'admin-ban': {
      if (!target) return send(client, { t: 'error', message: 'That person is not in the list.' });
      if (key === nameKey(client.name) || adminKeys().includes(key)) return send(client, { t: 'error', message: 'You cannot block an administrator.' });
      if (bans.some((b) => b.key === key)) return send(client, { t: 'error', message: 'That person is already blocked.' });
      const ip = msg.withIp && !isLocalIp(target.lastIp) ? target.lastIp : null;
      bans.push({ key, name: target.name, hash: identities[key]?.hash || null, ip, at: Date.now(), by: client.name });
      for (const c of clients.values()) {
        if (nameKey(c.name) === key || (ip && c.ip === ip)) dropClient(c, 'Your access to this server has been blocked.');
      }
      console.warn(`[coms] ! ${client.name} blocked ${target.name}${ip ? ` (and the address ${ip})` : ''}`);
      return done(`${target.name} was blocked${ip ? ' (and their address)' : ''}.`);
    }
    case 'admin-unban': {
      const i = bans.findIndex((b) => b.key === nameKey(msg.key || ''));
      if (i < 0) return;
      const [b] = bans.splice(i, 1);
      console.log(`[coms] ${client.name} unblocked ${b.name}`);
      return done(`${b.name} was unblocked.`);
    }
    case 'admin-forget': {
      if (!target) return;
      if ([...clients.values()].some((c) => nameKey(c.name) === key)) return send(client, { t: 'error', message: 'That person is connected. Disconnect them first.' });
      if (adminKeys().includes(key)) return send(client, { t: 'error', message: 'You cannot remove an administrator.' });
      delete members[key];
      // The name only becomes free if the person is not blocked (otherwise it stays reserved)
      if (!bans.some((b) => b.key === key)) delete identities[key];
      console.log(`[coms] ${client.name} removed ${target.name} from the list`);
      return done(`${target.name} was removed from the list.`);
    }
    case 'admin-password': {
      if (PASSWORD_FROM_ENV) return send(client, { t: 'error', message: 'The password is set from the COMS_PASSWORD variable; change it there.' });
      const pw = String(msg.password || '');
      if (pw.length < 8 || pw.length > 128) return send(client, { t: 'error', message: 'The password must have between 8 and 128 characters.' });
      PASSWORD = pw;
      config.password = pw;
      let onDisk = {};
      try {
        onDisk = readJson(CONFIG_PATH);
      } catch {}
      onDisk.password = pw;
      fs.writeFile(CONFIG_PATH, JSON.stringify(onDisk, null, 2), (err) => err && console.warn('[coms] Could not save the password:', err.message));
      console.warn(`[coms] ! ${client.name} changed the server password`);
      return done('The server password was changed. People connected now stay connected; next time they need the new password.');
    }
  }
}

/** dm room id -> Map(name key -> until when) of people who lost the connection and may come back */
const dmRejoin = new Map();
const DM_REJOIN_MS = 30000;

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
      // Only one person is left in a private call: tell them it is over.
      // If the other one only lost the connection, we wait for them a little first.
      const end = () => {
        const left = rooms.get(roomId);
        if (left?.size !== 1) return;
        const [lastId] = left;
        send(clients.get(lastId), { t: 'call-ended', room: roomId, by: client.id });
      };
      if (client.dropped) setTimeout(end, DM_REJOIN_MS);
      else end();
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

// ---------- Messages and files ----------
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const FILE_ID_RE = /^[a-f0-9]{24}$/;
const filePathOf = (id) => path.join(UPLOAD_DIR, id + '.bin');
/** file token -> client (valid while the client is connected) */
const fileTokens = new Map();

/** All message lists (channels + direct conversations) */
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
    // Files from old messages that drop out of the history are deleted from disk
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

/** Connected, verified clients with the given name */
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

/** A person's direct conversations, for the welcome message */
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

/** Where a file is posted: { file, channel } or { file, dm: key } */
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

/** Bytes reserved by uploads in progress (so two simultaneous uploads cannot exceed the limit) */
let pendingBytes = 0;

/** Saved files, with their size and message date (files without a message use the file date) */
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
 * Makes room for a new file by deleting the oldest files until it fits.
 * The messages stay in the chat, but their files are marked as expired.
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
    console.log(`[coms] storage full: deleted ${expired.length} old files`);
  }
  return used + needed <= cap;
}

function cleanFileName(name) {
  const n = String(name || '')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .replace(/^[.\s]+/, '')
    .trim()
    .slice(0, 180);
  return n || 'file';
}

// Types shown directly in the chat; anything else is only downloaded as a file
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
    if (!client.verified) return sendJson(res, 403, { error: 'Update the app to send direct messages.' });
    if (!identities[nameKey(dmTo)]) return sendJson(res, 400, { error: 'That person does not exist on this server.' });
  } else if (!textIds.has(channel)) return sendJson(res, 400, { error: 'Invalid channel.' });
  const maxBytes = Number(config.maxFileMB) * 1024 * 1024;
  const declared = Number(req.headers['content-length'] || 0);
  if (!declared) return sendJson(res, 411, { error: 'Empty file.' });
  if (declared > maxBytes) return sendJson(res, 413, { error: `The file is too large (max ${config.maxFileMB} MB).` });
  if ((client.uploads || 0) >= 3) return sendJson(res, 429, { error: 'Too many uploads at the same time.' });
  if (!makeRoom(declared)) {
    return sendJson(res, 507, { error: 'The server has no space left for files.' });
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
    if (size > maxBytes) fail(413, `The file is too large (max ${config.maxFileMB} MB).`);
  });
  req.on('aborted', () => fail(400, 'Upload interrupted.'));
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    pendingBytes = Math.max(0, pendingBytes - declared);
    client.uploads = Math.max(0, (client.uploads || 1) - 1);
  };
  // The reservation is only released after the file is saved (or the upload failed)
  req.on('close', () => {
    if (!req.complete) fail(400, 'Upload interrupted.');
  });
  req.pipe(out);
  out.on('error', () => fail(500, 'Error while saving.'));
  out.on('finish', () => {
    if (failed) return;
    fs.rename(tmp, filePathOf(id), (err) => {
      release();
      if (err) return fail(500, 'Error while saving.');
      const type = String(q.get('type') || '').toLowerCase();
      const file = { id, name: cleanFileName(q.get('name')), size, type: INLINE_TYPES.has(type) ? type : '' };
      const text = String(q.get('text') || '').slice(0, 4000).trim();
      if (dmTo != null) {
        console.log(`[coms] ${client.name} sent a private file (${Math.round(size / 1024)} KB)`);
        postDm(client, dmTo, { text, file });
      } else {
        if (!textIds.has(channel)) {
          fs.unlink(filePathOf(id), () => {});
          return sendJson(res, 410, { error: 'The channel was deleted.' });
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
  // Files from direct conversations: only for the two participants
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
  const name = meta?.name || 'file';
  res.writeHead(200, {
    'Content-Type': meta?.type && INLINE_TYPES.has(meta.type) ? meta.type : 'application/octet-stream',
    'Content-Length': st.size,
    'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, max-age=86400'
  });
  fs.createReadStream(p).pipe(res);
}

// ---------- Channels created from the app ----------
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
    if (list.length >= MAX_CHANNELS) return fail(`There can be at most ${MAX_CHANNELS} channels of this type.`);
    const name = cleanChannelName(msg.name, kind);
    if (!name) return fail('The channel name cannot be empty.');
    if (list.some((c) => c.name.toLowerCase() === name.toLowerCase())) return fail('A channel with this name already exists.');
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
    console.log(`[coms] ${client.name} created the ${kind} channel "${name}"`);
  } else {
    const id = String(msg.id || '');
    const isVoice = voiceIds.has(id);
    if (!isVoice && !textIds.has(id)) return fail('The channel does not exist.');
    const list = isVoice ? config.voiceChannels : config.textChannels;
    const ch = list.find((c) => c.id === id);
    if (msg.t === 'channel-update') {
      const name = cleanChannelName(msg.name, isVoice ? 'voice' : 'text');
      if (!name) return fail('The channel name cannot be empty.');
      if (list.some((c) => c.id !== id && c.name.toLowerCase() === name.toLowerCase())) return fail('A channel with this name already exists.');
      ch.name = name;
      if (isVoice) {
        const limit = Math.max(0, Math.min(99, Math.floor(Number(msg.limit) || 0)));
        if (limit) ch.limit = limit;
        else delete ch.limit;
      }
    } else {
      if (list.length <= 1) return fail('At least one channel of this type must remain.');
      if (isVoice && rooms.get(id)?.size) return fail('You cannot delete a room that has people in it.');
      list.splice(list.indexOf(ch), 1);
      if (isVoice) voiceIds.delete(id);
      else {
        textIds.delete(id);
        for (const m of history[id] || []) if (m.file) fs.unlink(filePathOf(m.file.id), () => {});
        delete history[id];
        scheduleSave();
      }
      console.log(`[coms] ${client.name} deleted the channel "${ch.name}"`);
    }
  }
  saveConfig();
  broadcastChannels();
}

// ---------- Message handler ----------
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
      if (!client.verified) return send(client, { t: 'error', message: 'Update the app to send direct messages.' });
      const to = String(msg.to || '');
      if (!identities[nameKey(to)]) return send(client, { t: 'error', message: 'That person does not exist on this server.' });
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
          return send(client, { t: 'error', message: `The room "${ch.name}" is full (max ${ch.limit}).` });
        }
        joinRoom(client, roomId);
      } else if (roomId.startsWith('dm-') && (rooms.get(roomId)?.size || roomInvites.get(roomId)?.has(client.id))) {
        const inv = roomInvites.get(roomId);
        // Someone who was in this call and lost the connection may come back (with the same name)
        const back = dmRejoin.get(roomId)?.get(nameKey(client.name));
        if (inv && back && back > Date.now()) {
          inv.add(client.id);
          dmRejoin.get(roomId).delete(nameKey(client.name));
        }
        if (inv && !inv.has(client.id)) return send(client, { t: 'error', message: 'You are not invited to this call.' });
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
      // Signaling is only allowed between people in the same room.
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

// ---------- HTTP (also serves the web client, optional) ----------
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
  // Files: authenticated with the token received on connect (header, not cookie),
  // so open CORS is safe (the desktop app has a different origin than the server).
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

// ---------- Protections ----------
const LIMITS = {
  maxConnections: Number(config.maxConnections || 200),
  maxConnectionsPerIp: Number(config.maxConnectionsPerIp || 20),
  authFailsBeforeBlock: 5,
  authBlockMs: 15 * 60 * 1000,
  helloTimeoutMs: 10 * 1000,
  msgWindowMs: 10 * 1000,
  maxMsgsPerWindow: 400
};
/** ip -> number of open connections */
const connsPerIp = new Map();
/** ip -> { fails, blockedUntil } */
const authFails = new Map();

// The client's real address. Behind a local proxy (Tailscale Funnel/Serve)
// all connections come from 127.0.0.1, so we use the address sent by the proxy.
// The header is ONLY trusted when the connection comes from this very computer.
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
  // Constant-time comparison (does not reveal how much of the password is right)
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
    console.warn(`[coms] ! ${ip} blocked for 15 minutes (too many wrong passwords)`);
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

  // Connection limits
  const ipConns = (connsPerIp.get(ip) || 0) + 1;
  if (wss.clients.size > LIMITS.maxConnections || ipConns > LIMITS.maxConnectionsPerIp) {
    return ws.close(1013, 'too many connections');
  }
  connsPerIp.set(ip, ipConns);
  ws.on('close', () => {
    const n = (connsPerIp.get(ip) || 1) - 1;
    if (n <= 0) connsPerIp.delete(ip);
    else connsPerIp.set(ip, n);
  });

  if (isBlocked(ip)) {
    ws.send(JSON.stringify({ t: 'auth-failed', message: 'Too many failed attempts. Try again in 15 minutes.' }));
    return ws.close();
  }

  // Anyone who does not say hello within 10 seconds is disconnected
  const helloTimer = setTimeout(() => {
    if (!client) ws.terminate();
  }, LIMITS.helloTimeoutMs);

  // Message limit (anti-spam / anti-flood)
  let windowStart = Date.now();
  let windowCount = 0;

  ws.on('message', (raw) => {
    const now = Date.now();
    if (now - windowStart > LIMITS.msgWindowMs) {
      windowStart = now;
      windowCount = 0;
    }
    if (++windowCount > LIMITS.maxMsgsPerWindow) {
      console.warn(`[coms] ! ${client?.name || ip} disconnected (too many messages)`);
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
        console.warn(`[coms] ! wrong password from ${ip}`);
        ws.send(JSON.stringify({ t: 'auth-failed', message: 'The server password is wrong.' }));
        return ws.close();
      }
      let name = String(msg.name || '').trim().slice(0, 32) || 'Anonymous';
      // Claimed names can only be used with their secret key
      const claim = identities[nameKey(name)];
      const secret = typeof msg.identity === 'string' && /^[a-f0-9]{64}$/.test(msg.identity) ? msg.identity : null;
      // Access blocked by the administrator (by name, app key or address)
      const ban = findBan(nameKey(name), secret, ip);
      if (ban) {
        console.warn(`[coms] ! access refused (blocked): "${name}" from ${ip}`);
        ws.send(JSON.stringify({ t: 'auth-failed', reason: 'banned', message: 'Your access to this server has been blocked.' }));
        return ws.close();
      }
      if (claim && claim.hash !== (secret && sha256(secret))) {
        ws.send(JSON.stringify({ t: 'auth-failed', reason: 'name-taken', message: `The name "${claim.name}" is already used by someone else on this server. Pick another name.` }));
        return ws.close();
      }
      let verified = false;
      if (secret) {
        if (!claim) {
          identities[nameKey(name)] = { name, hash: sha256(secret) };
          scheduleSave();
          console.log(`[coms] the name "${name}" was claimed`);
        } else name = claim.name; // same spelling as when first claimed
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
        console.warn(`[coms] * new person on the server: "${name}" (${ip})`);
        toAdmins({ t: 'admin-alert', kind: 'new-member', name, ip, verified });
      }
      broadcastPresence();
      broadcastMembers();
      return;
    }
    try {
      handle(client, msg);
    } catch (e) {
      console.error('[coms] Error:', e);
    }
  });

  ws.on('pong', () => {
    if (client) client.alive = true;
  });

  ws.on('close', () => {
    if (!client) return;
    console.log(`[coms] - ${client.name}`);
    fileTokens.delete(client.fileToken);
    if (client.room?.startsWith('dm-')) {
      // The connection dropped during a private call: they may come back
      client.dropped = true;
      if (!dmRejoin.has(client.room)) dmRejoin.set(client.room, new Map());
      dmRejoin.get(client.room).set(nameKey(client.name), Date.now() + DM_REJOIN_MS);
      const roomId = client.room;
      setTimeout(() => {
        const m = dmRejoin.get(roomId);
        if (!m) return;
        for (const [k, until] of m) if (until <= Date.now()) m.delete(k);
        if (!m.size) dmRejoin.delete(roomId);
      }, DM_REJOIN_MS + 1000);
    }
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

// Disconnect dead clients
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
  console.log(`[coms] Server started on port ${PORT}${PASSWORD ? ' (with password)' : ''}`);
  console.log(`[coms] Clients connect to: ws://<your-IP>:${PORT}`);
});
