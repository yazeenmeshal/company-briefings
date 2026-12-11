// Company Briefings — standalone server. No npm packages needed (Node.js 18+).
// Run:  ADMIN_PASSWORD=yourpassword node server.js
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { execFile } = require('child_process');

const PORT = parseInt(process.env.PORT || '3000', 10);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const VIEW_PASSWORD = process.env.VIEW_PASSWORD || '';          // optional: password employees need to watch
const COMPANY_NAME = process.env.COMPANY_NAME || 'Company Briefings';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SERIES_TITLE = process.env.SERIES_TITLE || 'Tiki-Taka Talks!!';
const HOST_A = process.env.HOST_A_NAME || 'Smriti';                // asks the questions
const HOST_B = process.env.HOST_B_NAME || 'Rohit';                 // explains
const FOOTER_TEXT = process.env.FOOTER_TEXT || '';
const MAX_WORDS = 125;                                              // about 55 seconds when spoken
const PUBLIC_DIR = path.join(__dirname, 'public');
const DB_FILE = path.join(DATA_DIR, 'briefings.json');
const MAX_BODY = 1024 * 1024;           // 1 MB per request
const SESSION_DAYS = 14;

if (!ADMIN_PASSWORD) {
  console.error('ADMIN_PASSWORD is not set. Start with: ADMIN_PASSWORD=yourpassword node server.js');
  process.exit(1);
}
fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------- storage (a JSON file, written atomically) ---------- */
let briefings = [];
try { briefings = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { briefings = []; }
// Seed videos: on free hosts (like Render Free) saved files are wiped on restart,
// so videos kept in seed/briefings.json (part of the project) are loaded at start.
const SEED_FILE = path.join(__dirname, 'seed', 'briefings.json');
try {
  const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
  const have = new Set(briefings.map((b) => b.id));
  const added = seed.filter((b) => b && b.id && !have.has(b.id));
  if (added.length) { briefings.push(...added); console.log(`Loaded ${added.length} seed video(s)`); }
} catch {}
let writing = Promise.resolve();
function persist() {
  const snapshot = JSON.stringify(briefings, null, 1);
  writing = writing.then(() => new Promise((res) => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFile(tmp, snapshot, (err) => {
      if (err) { console.error('Save failed', err); return res(); }
      fs.rename(tmp, DB_FILE, (e) => { if (e) console.error('Save failed', e); res(); });
    });
  }));
  return writing;
}

/* ---------- sessions (signed cookie) ---------- */
const sign = (v) => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');
function makeToken(role) {
  const v = `${role}.${Date.now() + SESSION_DAYS * 864e5}`;
  return `${v}.${sign(v)}`;
}
function readRole(req) {
  const m = /(?:^|;\s*)cb_session=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return null;
  const parts = decodeURIComponent(m[1]).split('.');
  if (parts.length !== 3) return null;
  const v = `${parts[0]}.${parts[1]}`;
  const good = Buffer.from(sign(v)), got = Buffer.from(parts[2]);
  if (good.length !== got.length || !crypto.timingSafeEqual(good, got)) return null;
  if (Date.now() > Number(parts[1])) return null;
  return parts[0] === 'admin' || parts[0] === 'viewer' ? parts[0] : null;
}
function samePw(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
const canView = (role) => role === 'admin' || role === 'viewer' || !VIEW_PASSWORD;

/* simple login rate limit: 10 tries per 10 minutes per IP */
const tries = new Map();
function limited(ip) {
  const now = Date.now(), t = (tries.get(ip) || []).filter((x) => now - x < 600000);
  t.push(now); tries.set(ip, t);
  return t.length > 10;
}

/* ---------- helpers ---------- */
function send(res, code, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, {
    'Content-Type': typeof body === 'object' && !Buffer.isBuffer(body) ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    ...headers,
  });
  res.end(data);
}
/* ---------- MP4 export helpers (free tools: macOS `say` or espeak-ng, and FFmpeg) ---------- */
function findBin(names) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    for (const n of names) {
      const f = path.join(dir, n);
      try { fs.accessSync(f, fs.constants.X_OK); return f; } catch {}
    }
  }
  return null;
}
const run = (bin, args, timeout = 120000) => new Promise((res, rej) =>
  execFile(bin, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => (err ? rej(new Error(stderr || err.message)) : res(stdout))));
const SAY = process.platform === 'darwin' ? findBin(['say']) : null;
const ESPEAK = findBin(['espeak-ng', 'espeak']);
const FFMPEG = findBin(['ffmpeg']);
const TTS = SAY ? 'say' : ESPEAK ? 'espeak' : null;
const voiceFor = { A: process.env.EXPORT_VOICE_A || '', B: process.env.EXPORT_VOICE_B || '' };
async function pickSayVoices() {
  if (!SAY || (voiceFor.A && voiceFor.B)) return;
  try {
    const list = (await run(SAY, ['-v', '?'])).split('\n')
      .map((l) => /^(.*?)\s+([a-z]{2,3}_[A-Z0-9]{2,3})\s+#/.exec(l)).filter(Boolean)
      .map((m) => ({ name: m[1].trim(), lang: m[2] }));
    const pick = (prefs) => {
      for (const p of prefs) { const v = list.find((x) => x.name.toLowerCase().startsWith(p.toLowerCase()) && /^en/.test(x.lang)); if (v) return v.name; }
      return '';
    };
    if (!voiceFor.A) voiceFor.A = pick(['Isha', 'Veena', 'Lekha', 'Samantha', 'Karen', 'Moira', 'Tessa', 'Serena', 'Kate', 'Allison', 'Ava', 'Susan', 'Victoria']);
    if (!voiceFor.B) voiceFor.B = pick(['Rishi', 'Daniel', 'Alex', 'Tom', 'Oliver', 'Aaron', 'Arthur', 'Fred', 'Ralph']);
  } catch (e) { console.error('Could not list Mac voices:', e.message); }
}
pickSayVoices();
async function speakToWav(text, speaker, rate) {
  const id = crypto.randomBytes(6).toString('hex');
  const txt = path.join(os.tmpdir(), `tt-${id}.txt`), wav = path.join(os.tmpdir(), `tt-${id}.wav`);
  fs.writeFileSync(txt, text);
  try {
    if (TTS === 'say') {
      const args = ['-r', String(Math.round(175 * rate)), '-o', wav, '--data-format=LEI16@22050', '-f', txt];
      if (voiceFor[speaker]) args.unshift('-v', voiceFor[speaker]);
      await run(SAY, args);
    } else {
      const v = voiceFor[speaker] || (speaker === 'A' ? 'en-gb+f3' : 'en-gb+m3');
      await run(ESPEAK, ['-v', v, '-s', String(Math.round(160 * rate)), '-w', wav, '-f', txt]);
    }
    return fs.readFileSync(wav);
  } finally { fs.rm(txt, () => {}); fs.rm(wav, () => {}); }
}
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too_large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('too_large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('bad_json')); } });
    req.on('error', reject);
  });
}
const str = (v, max) => String(v == null ? '' : v).slice(0, max);
const CATS = ['Policy', 'News', 'Update', 'Announcement', 'Training', 'Reminder'];
const LOOKS = ['asha', 'leo', 'kofi', 'mei'];
const cookie = (val, maxAge, req) =>
  `cb_session=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${(req.headers['x-forwarded-proto'] === 'https' || process.env.HTTPS === '1') ? '; Secure' : ''}`;

/* ---------- conversation script ---------- */
const countWords = (s) => (String(s).match(/\S+/g) || []).length;
function cleanScript(lines) {
  if (!Array.isArray(lines)) return [];
  return lines
    .map((l) => ({ s: (l && (l.s || l.speaker)) === 'B' ? 'B' : 'A', t: str(l && (l.t || l.text), 300).replace(/\s+/g, ' ').trim() }))
    .filter((l) => l.t)
    .slice(0, 16);
}

/* Script writer: picks the most informative sentences and frames them as a chat. */
function basicScript(text, title) {
  // Rebuild prose from lines: skip short headings, start a new chunk at each bullet.
  const chunks = []; let cur = '';
  for (const raw of String(text).replace(/\r/g, '').split('\n')) {
    const bullet = /^\s*([-•*▪●]|\d+[.)])\s+/.test(raw);
    const l = raw.replace(/^\s*([-•*▪●]|\d+[.)])\s+/, '').replace(/\s+/g, ' ').trim();
    if (!l) { if (cur && /[.!?:;]$/.test(cur)) { chunks.push(cur); cur = ''; } continue; }
    const heading = !bullet && countWords(l) <= 7 && !/[.!?:;,]$/.test(l) && !/^[a-z]/.test(l);
    if (!bullet && /^[a-z]/.test(l) && cur) { cur += ' ' + l; continue; }
    if (heading || bullet) { if (cur) chunks.push(cur); cur = heading ? '' : l; continue; }
    cur = cur ? cur + ' ' + l : l;
  }
  if (cur) chunks.push(cur);
  const sents = chunks.map((c) => (/[.!?]$/.test(c) ? c : c + '.')).join(' ')
    .match(/[^.!?]+[.!?]+/g) || [String(text).slice(0, 200)];
  const clean = sents.map((s) => s.trim()).filter((s) => countWords(s) >= 5 && countWords(s) <= 32);
  const score = (s) => (s.match(/\d/g) ? 3 : 0) + (/(must|should|eligible|apply|deadline|by |from |will|can |every|each|award|leave|holiday|reward|points|rupees|₹)/i.test(s) ? 2 : 0) - Math.abs(countWords(s) - 18) / 10;
  const top = clean.map((s, i) => ({ s, i, v: score(s) })).sort((x, y) => y.v - x.v).slice(0, 4).sort((x, y) => x.i - y.i).map((x) => x.s.replace(/₹\s?([\d,]+)/g, '$1 rupees'));
  const topic = (title || 'this update').replace(/\.[a-z0-9]+$/i, '');
  const asks = ['Got it. What else should we know?', 'That is useful. Anything important to remember?', 'Nice! Anything else?'];
  const lines = [{ s: 'A', t: `Hey ${HOST_B}! I heard about ${topic}. Can you tell me more?` }];
  top.forEach((s, i) => { if (i) lines.push({ s: 'A', t: asks[(i - 1) % asks.length] }); lines.push({ s: 'B', t: s }); });
  lines.push({ s: 'A', t: `Thanks, ${HOST_B}! That really helps.` });
  lines.push({ s: 'B', t: `Anytime, ${HOST_A}! Check the full details with HR if you have questions.` });
  while (lines.length > 4 && lines.reduce((n, l) => n + countWords(l.t), 0) > MAX_WORDS) lines.splice(lines.length - 4, 2);
  return { title: title ? topic.slice(0, 60) : '', lines: cleanScript(lines) };
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath).replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found');
    send(res, 200, buf, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  });
}

/* ---------- routes ---------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const role = readRole(req);
  try {
    if (p === '/api/me' && req.method === 'GET') {
      return send(res, 200, {
        company: COMPANY_NAME, series: SERIES_TITLE, hostA: HOST_A, hostB: HOST_B, footer: FOOTER_TEXT,
        maxWords: MAX_WORDS, tts: TTS, ffmpeg: !!FFMPEG, role: role || 'guest', admin: role === 'admin', needLogin: !canView(role),
      });
    }
    if (p === '/api/tts' && req.method === 'POST') {
      if (!canView(role)) return send(res, 401, { error: 'Sign in first.' });
      if (!TTS) return send(res, 501, { error: 'No voice engine on the server. See README: MP4 export.' });
      const b = await readBody(req);
      const text = str(b.text, 400).replace(/₹\s?([\d,]+)/g, '$1 rupees').replace(/\s+/g, ' ').trim();
      if (!text) return send(res, 400, { error: 'Empty line.' });
      const rate = Math.min(1.5, Math.max(0.7, Number(b.rate) || 1));
      const wav = await speakToWav(text, b.speaker === 'B' ? 'B' : 'A', rate);
      return send(res, 200, wav, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' });
    }
    if (p === '/api/convert' && req.method === 'POST') {
      if (!canView(role)) return send(res, 401, { error: 'Sign in first.' });
      if (!FFMPEG) return send(res, 501, { error: 'FFmpeg is not installed on the server.' });
      const id = crypto.randomBytes(6).toString('hex');
      const inF = path.join(os.tmpdir(), `tt-${id}.rec`), outF = path.join(os.tmpdir(), `tt-${id}.mp4`);
      try {
        fs.writeFileSync(inF, await readRaw(req, 300 * 1024 * 1024));
        await run(FFMPEG, ['-y', '-loglevel', 'error', '-i', inF, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
          '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2:out_range=tv,format=yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outF], 300000);
        return send(res, 200, fs.readFileSync(outF), { 'Content-Type': 'video/mp4' });
      } finally { fs.rm(inF, () => {}); fs.rm(outF, () => {}); }
    }
    if (p === '/api/script' && req.method === 'POST') {
      if (role !== 'admin') return send(res, 403, { error: 'Only HR admins can write scripts.' });
      const b = await readBody(req);
      const text = str(b.text, 120000).trim();
      const title = str(b.title, 140).trim();
      if (!text) return send(res, 400, { error: 'Add the file text first.' });
      return send(res, 200, basicScript(text, title));
    }
    if (p === '/api/login' && req.method === 'POST') {
      const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
      if (limited(ip)) return send(res, 429, { error: 'Too many attempts. Wait 10 minutes and try again.' });
      const { password } = await readBody(req);
      let r = null;
      if (samePw(password, ADMIN_PASSWORD)) r = 'admin';
      else if (VIEW_PASSWORD && samePw(password, VIEW_PASSWORD)) r = 'viewer';
      if (!r) return send(res, 401, { error: 'Wrong password.' });
      return send(res, 200, { ok: true, role: r }, { 'Set-Cookie': cookie(encodeURIComponent(makeToken(r)), SESSION_DAYS * 86400, req) });
    }
    if (p === '/api/logout' && req.method === 'POST') {
      return send(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0, req) });
    }
    if (p === '/api/briefings' && req.method === 'GET') {
      if (!canView(role)) return send(res, 401, { error: 'Sign in to watch briefings.' });
      return send(res, 200, [...briefings].sort((a, b) => b.created - a.created));
    }
    if (p === '/api/briefings' && req.method === 'POST') {
      if (role !== 'admin') return send(res, 403, { error: 'Only HR admins can publish.' });
      const b = await readBody(req);
      const script = cleanScript(b.script);
      if (script.length < 2) return send(res, 400, { error: 'The script needs at least two lines.' });
      const item = {
        id: Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        title: str(b.title, 60).trim() || 'Company update',
        category: CATS.includes(b.category) ? b.category : 'Update',
        script,
        voiceA: str(b.voiceA, 200),
        voiceB: str(b.voiceB, 200),
        rate: Math.min(1.5, Math.max(0.7, Number(b.rate) || 1)),
        source: str(b.source, 200),
        created: Date.now(),
      };
      briefings.push(item);
      await persist();
      return send(res, 201, item);
    }
    const m = /^\/api\/briefings\/([\w-]+)$/.exec(p);
    if (m && req.method === 'DELETE') {
      if (role !== 'admin') return send(res, 403, { error: 'Only HR admins can delete.' });
      briefings = briefings.filter((b) => b.id !== m[1]);
      await persist();
      return send(res, 200, { ok: true });
    }
    if (p.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, p);
  } catch (e) {
    if (e.message === 'too_large') return send(res, 413, { error: 'That briefing is too large.' });
    if (e.message === 'bad_json') return send(res, 400, { error: 'Bad request.' });
    console.error(e);
    return send(res, 500, { error: 'Server error.' });
  }
});

server.listen(PORT, () => {
  console.log(`${COMPANY_NAME} running at http://localhost:${PORT}`);
  console.log(`MP4 export voices: ${TTS ? (TTS === 'say' ? 'macOS say' : 'espeak-ng') : 'not available (install espeak-ng)'} · FFmpeg: ${FFMPEG ? 'found' : 'not found (optional)'}`);
});
