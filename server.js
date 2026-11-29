// Load environment variables from .env file
require('dotenv').config();

const express = require('express');
const compression = require('compression');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const path = require('path');
const bcrypt = require('bcryptjs');
const WebSocket = require('ws');
const http = require('http');
const multer = require('multer');
const AdmZip = require('adm-zip');
const fs = require('fs');
const fsp = require('fs').promises;
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { doubleCsrf } = require('csrf-csrf');
const cookieParser = require('cookie-parser');
const sharp = require('sharp');

const sqlite3 = require('sqlite3');
const db = require('./database');
const KeepImportParser = require('./import-parser');
const BackupParser = require('./backup-parser');
const { isValidImageName, imageOwnerId } = require('./image-names');
const { sanitizeInput, validateColor, sanitizeChecklist } = require('./note-validation');
const BackupGenerator = require('./export-generator');
const mailer = require('./mailer');
const crypto = require('crypto');
const logger = require('./logger');
const commandProcessor = require('./command-processor');

const app = express();
app.use(compression({ threshold: 1024 }));
const server = http.createServer(app);
// The client never sends anything over the socket, so keep inbound frames tiny.
const wss = new WebSocket.Server({ server, maxPayload: 1024 });

const PORT = process.env.PORT || 3000;

// AI command configuration (//list, //ocr) — graceful degradation if not set.
// All persistent state lives under DATA_DIR (default ./data; see database.js).
const DATA_DIR = db.dataDir;
const NOTE_IMAGES_DIR = path.join(DATA_DIR, 'note-images');
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const AI_RATE_LIMIT_HOURLY = parseInt(process.env.AI_RATE_LIMIT_HOURLY || '10', 10);
const AI_RATE_LIMIT_DAILY = parseInt(process.env.AI_RATE_LIMIT_DAILY || '50', 10);
const MAX_IMAGES_PER_NOTE = parseInt(process.env.MAX_IMAGES_PER_NOTE || '30', 10);
let aiCommandsActive = process.env.AI_COMMANDS_ENABLED === 'true';
if (aiCommandsActive && !GEMINI_API_KEY) {
  logger.warn('AI_COMMANDS_ENABLED=true men GEMINI_API_KEY saknas. AI-kommandon avstängda.');
  aiCommandsActive = false;
} else if (aiCommandsActive) {
  logger.info('AI-kommandon aktiva (//list, //ocr).');
}

// ===== SECURITY MIDDLEWARE =====

// Check if running behind HTTPS (e.g., reverse proxy with TLS termination)
const isHttps = process.env.FORCE_HTTPS === 'true';

// Public base URL used in outgoing links (password reset mails). When unset we
// fall back to the request's Host header, which is spoofable — see the warning
// logged at startup and the comment in the password-reset route.
const BASE_URL = (process.env.BASE_URL || '').trim().replace(/\/+$/, '');
if (BASE_URL && !/^https?:\/\/[^/\s]+$/.test(BASE_URL)) {
  logger.error(`BASE_URL must look like http(s)://host[:port] (got "${BASE_URL}")`);
  process.exit(1);
}
function publicBaseUrl(req) {
  if (BASE_URL) return BASE_URL;
  const protocol = req.secure ? 'https' : 'http';
  return `${protocol}://${req.get('host')}`;
}

// Trust the reverse proxy so req.ip / req.secure reflect the real client, not the
// proxy. Without this, every request shares the proxy's IP and the rate limiters
// collapse into a single shared bucket (one attacker locks out everyone). Set
// TRUST_PROXY to the number of proxy hops (usually 1) or 'true'; defaults to 1
// hop when HTTPS is enabled (the documented reverse-proxy setup), off otherwise.
const trustProxy = process.env.TRUST_PROXY !== undefined
  ? (process.env.TRUST_PROXY === 'true' ? true : (parseInt(process.env.TRUST_PROXY, 10) || false))
  : (isHttps ? 1 : false);
app.set('trust proxy', trustProxy);

// Helmet for security headers
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: false, // IMPORTANT: disables Helmet's implicit upgrade-insecure-requests
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        scriptSrcAttr: ["'none'"], // No inline event handlers: everything is wired via data-action (see app.js)
        styleSrc: ["'self'", "'unsafe-inline'"], // Inline styles needed for dynamic colors
        imgSrc: ["'self'", "data:", "blob:"],
        connectSrc: ["'self'", "ws:", "wss:"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        mediaSrc: ["'self'"],
        frameSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'self'"]
        // NO upgrade-insecure-requests over HTTP
      }
    },

    // Enable HSTS ONLY when HTTPS is actually used
    hsts: isHttps
      ? {
          maxAge: 31536000,
          includeSubDomains: true,
          preload: true
        }
      : false,

    // Disable Cross-Origin policies over HTTP (they require "trustworthy" origins)
    crossOriginOpenerPolicy: isHttps ? { policy: "same-origin-allow-popups" } : false,
    crossOriginEmbedderPolicy: false, // Not needed for this app
    crossOriginResourcePolicy: false  // Not needed for this app
  })
);

// Rate limiters
// Development-friendly: More lenient limits for testing
const isDevelopment = process.env.NODE_ENV !== 'production';

const loginLimiter = rateLimit({
  windowMs: isDevelopment ? 1 * 60 * 1000 : 15 * 60 * 1000, // 1 min dev, 15 min prod
  max: isDevelopment ? 50 : 5, // 50 attempts dev, 5 prod
  handler: (req, res) => res.status(429).json({
    error: 'För många inloggningsförsök. Försök igen om 15 minuter.'
  }),
  standardHeaders: true,
  legacyHeaders: false
});

const registerLimiter = rateLimit({
  windowMs: isDevelopment ? 1 * 60 * 1000 : 60 * 60 * 1000, // 1 min dev, 1 hour prod
  max: isDevelopment ? 20 : 3, // 20 registrations dev, 3 prod
  handler: (req, res) => res.status(429).json({
    error: 'För många registreringar. Försök igen senare.'
  }),
  standardHeaders: true,
  legacyHeaders: false
});

const importLimiter = rateLimit({
  windowMs: isDevelopment ? 1 * 60 * 1000 : 60 * 60 * 1000, // 1 min dev, 1 hour prod
  max: isDevelopment ? 50 : 10, // 50 imports dev, 10 prod
  handler: (req, res) => res.status(429).json({
    error: 'För många importer. Försök igen senare.'
  }),
  standardHeaders: true,
  legacyHeaders: false
});

const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: isDevelopment ? 500 : 100, // 500 requests dev, 100 prod
  handler: (req, res) => res.status(429).json({
    error: 'För många förfrågningar. Var god vänta.'
  }),
  standardHeaders: true,
  legacyHeaders: false
});

// Image serving needs a far more generous cap than the JSON API: a single note
// grid can request dozens of images in one burst. Access is still gated by auth
// and an ownership check, so this only stops crude scraping.
const imageLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: isDevelopment ? 2000 : 600,
  handler: (req, res) => res.status(429).json({
    error: 'För många bildförfrågningar. Var god vänta.'
  }),
  standardHeaders: true,
  legacyHeaders: false
});

const passwordResetLimiter = rateLimit({
  windowMs: isDevelopment ? 1 * 60 * 1000 : 60 * 60 * 1000, // 1 min dev, 1 hour prod
  max: isDevelopment ? 20 : 3, // 20 attempts dev, 3 prod
  handler: (req, res) => res.status(429).json({
    error: 'För många återställningsförfrågningar. Försök igen senare.'
  }),
  standardHeaders: true,
  legacyHeaders: false
});

// Static assets and the app shell are served before body parsing, cookies and
// the session middleware: they need none of them, and this keeps every
// stylesheet/script/image request from costing a lookup in sessions.db.
// (Helmet and compression above still apply.)
// Serve the built (fingerprinted) index.html for the app root when present,
// falling back to the source index.html in dev (no build run). index.html itself
// is always revalidated; the hashed bundles it points to are cached immutably.
const builtIndex = path.join(__dirname, 'public', 'dist', 'index.html');
// Build id of the frontend being served (stamped into dist/index.html by
// build.js); null without a build. Open pages poll it via /api/version to
// notice an upgrade and reload themselves.
let APP_BUILD = null;
try {
  const m = fs.readFileSync(builtIndex, 'utf8').match(/<meta name="kreep-build" content="([a-f0-9]+)">/);
  if (m) APP_BUILD = m[1];
} catch (e) { /* no dist build */ }
app.get('/', (req, res, next) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(builtIndex, (err) => {
    if (err) next(); // no dist build -> let express.static serve source index.html
  });
});

// Serve static files. App code, styles and translations are NOT content-hashed,
// so they must always be revalidated (ETag) — otherwise edits never reach a
// browser that cached them. The fingerprinted bundles under /dist/ carry a
// content hash in their name, so they can be cached immutably forever.
app.use(express.static(path.join(__dirname, 'public'), {
  etag: true, // Enable ETag for conditional requests (cheap 304s)
  lastModified: true, // Enable Last-Modified header
  setHeaders: (res, filePath) => {
    if (filePath.includes(`${path.sep}dist${path.sep}`) && !filePath.endsWith('index.html')) {
      // Content-hashed bundles: filename changes when content changes.
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (
      filePath.endsWith('.html') ||
      filePath.endsWith('.js') ||
      filePath.endsWith('.css') ||
      filePath.endsWith('.json')
    ) {
      // Always revalidate: browser checks with the server and gets 304 when
      // unchanged, fresh content when it changed. No stale code/translations.
      res.setHeader('Cache-Control', 'no-cache');
    } else {
      // Images, fonts, icons: safe to cache for a day.
      res.setHeader('Cache-Control', 'public, max-age=86400');
    }
  }
}));

// Body parsing and cookies
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

// The session secret signs every session cookie. With a known/default value
// anyone can forge a cookie for any user id. Resolution order:
//   1. SESSION_SECRET from the environment, if it is a real value (not the
//      .env.example placeholder, at least 16 chars).
//   2. Otherwise a random secret generated once and persisted in
//      DATA_DIR/.session-secret (mode 0600), so an upgrade of an existing
//      installation that never set one keeps starting — users just have to
//      log in again the first time. A warning is logged on every start.
//   3. If that file can't be written, a per-process random secret (sessions
//      won't survive a restart).
const PLACEHOLDER_SECRETS = new Set([
  'change-this-to-a-random-string-in-production',
  'kreep-secret-change-in-production'
]);
const SESSION_SECRET_FILE = path.join(DATA_DIR, '.session-secret');
function resolveSessionSecret() {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (configured && !PLACEHOLDER_SECRETS.has(configured) && configured.length >= 16) {
    return configured;
  }
  const why = configured
    ? (PLACEHOLDER_SECRETS.has(configured) ? 'is still the placeholder from .env.example' : 'is shorter than 16 characters')
    : 'is not set';
  try {
    const existing = fs.readFileSync(SESSION_SECRET_FILE, 'utf8').trim();
    if (existing.length >= 32) {
      logger.warn(`SESSION_SECRET ${why}; using the generated secret in ${SESSION_SECRET_FILE}. ` +
        'Set SESSION_SECRET in .env to silence this.');
      return existing;
    }
  } catch (e) { /* no file yet */ }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(SESSION_SECRET_FILE, generated + '\n', { mode: 0o600 });
    logger.warn(`SESSION_SECRET ${why}; generated a random one and saved it to ${SESSION_SECRET_FILE}. ` +
      'Existing logins are invalidated once. Set SESSION_SECRET in .env to silence this.');
  } catch (e) {
    logger.logSecurity(`SESSION_SECRET ${why} and ${SESSION_SECRET_FILE} is not writable; using a per-process secret (sessions reset on restart)`);
  }
  return generated;
}

// Session configuration (SECURE) with persistent SQLite store
const sessionStore = new SQLiteStore({
  db: 'sessions.db',
  dir: db.dataDir,
  table: 'sessions',
  concurrentDB: true, // Enable WAL mode for better concurrency
  touch: 3600 // Throttle session-table writes (only re-touch every hour)
});

const sessionConfig = {
  store: sessionStore,
  secret: resolveSessionSecret(),
  resave: false, // SQLite store handles persistence - don't save on every request
  saveUninitialized: false,
  cookie: {
    secure: isHttps, // Mark Secure when served over HTTPS (FORCE_HTTPS=true) so the cookie never leaks over plain HTTP
    httpOnly: true, // Prevent JavaScript access
    sameSite: 'lax', // Balance between security and compatibility
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
  },
  name: 'sessionId' // Don't use default name
};

app.use(session(sessionConfig));

// CSRF protection: double-submit cookie (csrf-csrf, replacing the archived
// csurf). The token the client fetches from /api/csrf-token is an HMAC over a
// random value, stored in an httpOnly cookie and echoed back in the CSRF-Token
// header; the two must match. The token is deliberately NOT bound to the
// session id (which changes on login) so one token fetched at page load stays
// valid across login/register, exactly as csurf's cookie mode behaved.
const { generateCsrfToken, doubleCsrfProtection } = doubleCsrf({
  getSecret: () => sessionConfig.secret,
  getSessionIdentifier: () => '',
  cookieName: isHttps ? '__Host-kreep.csrf' : 'kreep.csrf',
  cookieOptions: { sameSite: 'lax', path: '/', secure: isHttps, httpOnly: true },
  getCsrfTokenFromRequest: (req) => req.headers['csrf-token'],
});
const csrfProtection = doubleCsrfProtection;

// Log a user in on a *fresh* session id. Regenerating on login/register is the
// standard defence against session fixation: a session id an attacker managed
// to plant in the victim's browser before login never becomes authenticated.
// `data` is copied onto the new session; `cookieMaxAge` (ms) optionally
// overrides the default cookie lifetime (used for "remember me").
function establishSession(req, data, cb, cookieMaxAge) {
  req.session.regenerate((err) => {
    if (err) return cb(err);
    Object.assign(req.session, data);
    if (cookieMaxAge) req.session.cookie.maxAge = cookieMaxAge;
    req.session.save(cb);
  });
}

// Invalidate every other session belonging to a user (after a password change
// or reset), so a stolen or forgotten login elsewhere stops working. `keepSid`
// is the current session, which stays valid. Best effort: failures are logged,
// never surfaced, since the password change itself already succeeded.
function revokeOtherSessions(userId, keepSid) {
  if (!sessionStore.db) return;
  sessionStore.db.run(
    `DELETE FROM sessions WHERE json_extract(sess, '$.userId') = ? AND sid != ?`,
    [userId, keepSid || ''],
    (err) => {
      if (err) return logger.error('Failed to revoke other sessions:', err);
      closeUserSockets(userId, keepSid || '', true);
    }
  );
}

// Reset tokens are stored hashed: a read of the users table (backup, SQL
// injection elsewhere, a stray log line) must not yield usable reset links.
function hashResetToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

// Auth middleware
const requireAuth = (req, res, next) => {
  if (req.session.userId) {
    next();
  } else {
    res.status(401).json({ error: 'Authentication required' });
  }
};

// Input validation helper
function validatePassword(password) {
  if (!password || password.length < 5) {
    return 'Lösenordet måste vara minst 5 tecken långt';
  }
  return null;
}

// Usernames are shown in many places (cards, share lists, avatar initials) and
// used as the login key, so keep them to letters, digits, space, dot, dash and
// underscore. Existing accounts are unaffected; this only gates new ones.
const USERNAME_RE = /^[\p{L}\p{N} ._-]{3,50}$/u;

// ===== WEBSOCKET WITH SECURE AUTHENTICATION =====

// Use same session config for WebSocket authentication
const sessionParser = session(sessionConfig);

const clients = new Map(); // userId -> Set<WebSocket> (a user may be connected from several tabs/devices)

// Cross-site WebSocket hijacking guard: browsers always send Origin on WebSocket
// handshakes, so a handshake whose Origin host doesn't match the Host header
// comes from another site and is refused before the session is even looked at.
// (SameSite=Lax on the cookie already blocks this; this is the second layer.)
// Non-browser clients that send no Origin are allowed through to the auth check.
function isAllowedWsOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    return originHost === req.headers.host;
  } catch (e) {
    return false;
  }
}

// Apply a presence message. A lookup that finishes after a newer message (or
// after the socket closed) is discarded via the sequence check.
async function handlePresence(ws, userId, wanted, seq, currentSeq) {
  let newNote = null;
  let newOwner = null;
  if (wanted !== null) {
    const row = await db.getAsync(
      `SELECT notes.user_id, (SELECT username FROM users WHERE id = ?) AS username,
              (SELECT avatar_color FROM users WHERE id = ?) AS avatar_color
       FROM notes
       WHERE notes.id = ? AND notes.deleted_at IS NULL
         AND (notes.user_id = ? OR EXISTS (SELECT 1 FROM shares WHERE shares.note_id = notes.id AND shares.shared_with_user_id = ?))`,
      [userId, userId, wanted, userId, userId]
    );
    if (row) {
      newNote = wanted;
      newOwner = row.user_id;
      ws.presenceUser = { id: userId, username: row.username, avatar_color: row.avatar_color };
    }
  }
  if (seq !== currentSeq()) return;
  if (newNote === ws.presenceNoteId) return;
  const oldNote = ws.presenceNoteId;
  const oldOwner = ws.presenceOwnerId;
  ws.presenceNoteId = newNote;
  ws.presenceOwnerId = newOwner;
  if (oldNote !== null) await broadcastPresence(oldNote, oldOwner);
  if (newNote !== null) await broadcastPresence(newNote, newOwner);
}

// Send the distinct users currently present on a note to its audience.
function broadcastPresence(noteId, ownerId) {
  const users = new Map();
  for (const client of wss.clients) {
    if (client.presenceNoteId === noteId && client.presenceUser && !users.has(client.userId)) {
      users.set(client.userId, client.presenceUser);
    }
  }
  const list = [...users.values()].sort((x, y) => x.id - y.id);
  return broadcastToNoteAudience(noteId, ownerId, { type: 'note_presence', noteId, users: list });
}

wss.on('connection', (ws, req) => {
  if (!isAllowedWsOrigin(req)) {
    logger.logSecurity('WebSocket origin mismatch', { origin: req.headers.origin, host: req.headers.host });
    ws.close(1008, 'Origin not allowed');
    return;
  }

  // Create a mock response object for session parsing
  const mockRes = {
    setHeader: () => {},
    getHeader: () => {},
    end: () => {},
    writeHead: () => {}
  };

  // Parse session from cookie
  sessionParser(req, mockRes, () => {
    if (!req.session || !req.session.userId) {
      logger.logWS('Connection rejected', null, { reason: 'No valid session' });
      ws.close(1008, 'Authentication required');
      return;
    }

    const userId = req.session.userId;
    logger.logWS('Connection authenticated', userId);

    // Store connection. Keep a set per user so multiple tabs/devices all get
    // real-time updates instead of only the most recently connected one.
    let userSockets = clients.get(userId);
    if (!userSockets) {
      userSockets = new Set();
      clients.set(userId, userSockets);
    }
    userSockets.add(ws);
    ws.sessionId = req.sessionID; // lets logout / session revocation close this socket

    // Liveness tracking for the heartbeat below: a half-open TCP connection (e.g.
    // a phone that lost signal) never fires 'close', so without this its socket
    // would linger in the user's set forever and leak memory.
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    // Presence: which note this socket's editor has open (null = none).
    ws.userId = userId;
    ws.presenceNoteId = null;
    ws.presenceOwnerId = null;
    let presenceSeq = 0;
    let msgTimes = [];

    ws.on('message', (data) => {
      // Rolling throttle: at most 30 inbound messages per 10 s, rest dropped.
      const now = Date.now();
      msgTimes = msgTimes.filter(t => now - t < 10000);
      if (msgTimes.length >= 30) return;
      msgTimes.push(now);

      let msg;
      try { msg = JSON.parse(data.toString()); } catch (e) { return; }
      if (!msg || typeof msg !== 'object' || msg.type !== 'presence') return;
      const wanted = msg.noteId;
      if (wanted !== null && !(Number.isInteger(wanted) && wanted > 0)) return;
      handlePresence(ws, userId, wanted, ++presenceSeq, () => presenceSeq).catch(err => {
        logger.error('Presence error:', err);
      });
    });

    const cleanup = () => {
      const set = clients.get(userId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) clients.delete(userId);
      }
      // Invalidate in-flight lookups and tell the note's audience we left.
      presenceSeq++;
      if (ws.presenceNoteId !== null) {
        const oldNote = ws.presenceNoteId;
        const oldOwner = ws.presenceOwnerId;
        ws.presenceNoteId = null;
        ws.presenceOwnerId = null;
        broadcastPresence(oldNote, oldOwner);
      }
    };

    ws.on('close', () => {
      logger.logWS('Connection closed', userId);
      cleanup();
    });

    ws.on('error', (error) => {
      logger.logWS('Connection error', userId, { error: error.message });
      cleanup();
    });
  });
});

// Heartbeat: every 30s ping each socket; a socket that didn't answer the previous
// ping is considered dead and terminated (its 'close' handler cleans up the map).
const WS_HEARTBEAT_MS = 30 * 1000;
const heartbeatInterval = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) {
      ws.terminate();
      return;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch (e) { /* socket already closing */ }
  });
}, WS_HEARTBEAT_MS);
wss.on('close', () => clearInterval(heartbeatInterval));

// Close a user's sockets whose session is `sid` (logout), or every socket of the
// user except `keepSid` when `onlyOthers` is set (session revocation).
function closeUserSockets(userId, sid, onlyOthers = false) {
  const userSockets = clients.get(userId);
  if (!userSockets) return;
  for (const ws of [...userSockets]) {
    const match = ws.sessionId === sid;
    if (onlyOthers ? !match : match) {
      try { ws.close(1008, 'Session ended'); } catch (e) { /* already closing */ }
    }
  }
}

function sendToUser(userId, payload) {
  const userSockets = clients.get(userId);
  if (!userSockets) return;
  userSockets.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(payload);
      } catch (error) {
        logger.error('Error broadcasting to user:', error);
      }
    }
  });
}

function broadcastToUser(userId, data) {
  if (!clients.has(userId)) return;
  sendToUser(userId, JSON.stringify(data));
}

// Send `message` to a note's owner and to everyone the note is shared with.
// The JSON is serialised once. Resolves once the shares have been looked up;
// callers needn't await it (failures are logged, never thrown).
async function broadcastToNoteAudience(noteId, ownerId, message) {
  const payload = JSON.stringify(message);
  sendToUser(ownerId, payload);
  try {
    const shares = await db.allAsync('SELECT shared_with_user_id FROM shares WHERE note_id = ?', [noteId]);
    for (const share of shares) sendToUser(share.shared_with_user_id, payload);
  } catch (err) {
    logger.error('Could not look up shares for broadcast:', err);
  }
}

// Parse the JSON columns of a notes row in place (corrupt JSON becomes []),
// leaving empty values untouched. Passes a missing row straight through.
function parseJsonColumn(raw) {
  try { return JSON.parse(raw); } catch (e) { return []; }
}
function parseNoteRow(note) {
  if (!note) return note;
  if (note.checklist_items) note.checklist_items = parseJsonColumn(note.checklist_items);
  if (note.images) note.images = parseJsonColumn(note.images);
  return note;
}

// ===== AI COMMAND TRIGGER =====
//
// Runs asynchronously after a note is saved. Updates the note multiple times
// (pending → done/failed) and broadcasts via WebSocket. Never logs note content,
// images, prompts, or AI output — only metadata in note_ai_log.
function broadcastNoteUpdate(noteId, ownerId) {
  db.get('SELECT * FROM notes WHERE id = ?', [noteId], (err, note) => {
    if (err || !note) return;
    broadcastToNoteAudience(noteId, ownerId, { type: 'note_updated', note: parseNoteRow(note) });
  });
}

async function updateNoteFields(noteId, fields) {
  const cols = Object.keys(fields);
  const setClauses = cols.map(k => `${k} = ?`).join(', ');
  const values = [...cols.map(k => fields[k]), noteId];
  await db.runAsync(`UPDATE notes SET ${setClauses}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, values);
}

function logAiCall(userId, noteId, command, status, fields = {}) {
  db.run(
    `INSERT INTO note_ai_log (user_id, note_id, command, status, result_item_count, result_char_count, error_message, duration_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [userId, noteId, command, status,
     fields.itemCount || null, fields.charCount || null,
     fields.error || null, fields.duration || null],
    err => { if (err) logger.error('Failed to write note_ai_log:', err); }
  );
}

async function checkRaceState(noteId, expected) {
  let row;
  try {
    row = await db.getAsync('SELECT processing_status FROM notes WHERE id = ?', [noteId]);
  } catch (e) { return; }
  if (row && row.processing_status !== expected) {
    logger.warn(`AI race detected: note=${noteId} expected_status=${expected} actual_status=${row.processing_status}`);
  }
}

async function triggerAiCommand(note, cmd, triggeredByUserId) {
  const start = Date.now();
  const command = cmd.command;
  const ownerId = note.user_id;

  const images = note.images ? parseJsonColumn(note.images) : [];

  logger.info(`AI command triggered: command=${command} user=${triggeredByUserId} note=${note.id} images=${Array.isArray(images) ? images.length : 0}`);

  const failWith = async (message, status) => {
    try {
      await updateNoteFields(note.id, { content: message, processing_status: 'failed' });
    } catch (e) {
      logger.error('Failed to write AI error state:', e);
    }
    broadcastNoteUpdate(note.id, ownerId);
    logAiCall(triggeredByUserId, note.id, command, status, { duration: Date.now() - start });
  };

  // Only the owner may spend their API quota.
  if (triggeredByUserId !== ownerId) {
    return failWith('⚠️ Endast notens ägare kan använda AI-kommandon', 'failed');
  }
  if (note.is_archived) {
    return failWith('⚠️ AI-kommandon fungerar inte på arkiverade noter', 'failed');
  }
  if (!Array.isArray(images) || images.length === 0) {
    return failWith(`⚠️ //${command} kräver minst en bifogad bild`, 'no_images');
  }
  if (!GEMINI_API_KEY) {
    return failWith('⚠️ AI-funktioner ej konfigurerade på servern', 'no_api_key');
  }

  const limit = commandProcessor.checkAiLimit(ownerId, AI_RATE_LIMIT_HOURLY, AI_RATE_LIMIT_DAILY);
  if (!limit.allowed) {
    return failWith(`⚠️ AI-anrops-gräns nådd (${limit.reason}). Försök igen senare.`, 'rate_limited');
  }

  try {
    await updateNoteFields(note.id, {
      content: `🔄 Bearbetar //${command}...`,
      processing_status: 'pending',
    });
    broadcastNoteUpdate(note.id, ownerId);
  } catch (e) {
    logger.error('Failed to mark note pending:', e);
    return;
  }

  try {
    if (command === 'list') {
      const items = await commandProcessor.processListCommand(images, NOTE_IMAGES_DIR, GEMINI_API_KEY);
      const checklist = commandProcessor.buildChecklistFromItems(items, cmd.userText);
      await checkRaceState(note.id, 'pending');
      await updateNoteFields(note.id, {
        content: '',
        is_checklist: 1,
        checklist_items: JSON.stringify(checklist),
        processing_status: 'done',
      });
      limit.record();
      const duration = Date.now() - start;
      logger.info(`AI command success: command=list user=${ownerId} note=${note.id} duration=${duration}ms items=${items.length}`);
      logAiCall(ownerId, note.id, command, 'success', { itemCount: items.length, duration });
    } else if (command === 'ocr') {
      const text = await commandProcessor.processOcrCommand(images, NOTE_IMAGES_DIR, GEMINI_API_KEY);
      const newContent = cmd.userText
        ? `${cmd.userText}\n\n--- OCR-transkription ---\n${text}`
        : text;
      await checkRaceState(note.id, 'pending');
      await updateNoteFields(note.id, {
        content: newContent,
        is_checklist: 0,
        checklist_items: null,
        processing_status: 'done',
      });
      limit.record();
      const duration = Date.now() - start;
      logger.info(`AI command success: command=ocr user=${ownerId} note=${note.id} duration=${duration}ms chars=${text.length}`);
      logAiCall(ownerId, note.id, command, 'success', { charCount: text.length, duration });
    }
    broadcastNoteUpdate(note.id, ownerId);
  } catch (err) {
    const duration = Date.now() - start;
    logger.warn(`AI command failed: command=${command} user=${ownerId} note=${note.id} error=${err.message}`);
    try {
      await checkRaceState(note.id, 'pending');
      await updateNoteFields(note.id, {
        content: `⚠️ AI-anrop misslyckades: ${err.message}. Redigera noten och lägg tillbaka //${command} för att försöka igen.`,
        processing_status: 'failed',
      });
    } catch (e) {
      logger.error('Failed to write AI failure state:', e);
    }
    broadcastNoteUpdate(note.id, ownerId);
    logAiCall(ownerId, note.id, command, 'failed', { error: err.message, duration });
  }
}

function maybeTriggerAiCommand(noteId, triggeredByUserId) {
  if (!aiCommandsActive) return;
  db.get('SELECT * FROM notes WHERE id = ?', [noteId], (err, raw) => {
    if (err || !raw || !raw.content) return;
    const cmd = commandProcessor.parseCommand(raw.content);
    if (!cmd) return;
    setImmediate(() => {
      triggerAiCommand(raw, cmd, triggeredByUserId).catch(e => {
        logger.error(`AI command crashed for note ${noteId}: ${e.message}`);
      });
    });
  });
}

// Filter a client-supplied images array down to filenames the user is allowed to
// attach: their own uploads, or images already present on the note (so a shared
// editor can keep the owner's images without being able to inject foreign files).
function filterAttachableImages(images, userId, existingImages = []) {
  if (!Array.isArray(images)) return [];
  const existing = new Set(existingImages);
  return images
    .slice(0, MAX_IMAGES_PER_NOTE)
    .map(img => path.basename(String(img)))
    .filter(img => isValidImageName(img))
    .filter(img => imageOwnerId(img) === userId || existing.has(img));
}

// Does `userId` have access to view `filename`? Yes if they uploaded it, or if it
// is referenced by a note they own or that is shared with them. Answers via a
// callback(err, allowed).
function userCanAccessImage(filename, userId, callback) {
  if (imageOwnerId(filename) === userId) {
    return callback(null, true);
  }
  // Match the filename inside the stored JSON images array. Escape LIKE wildcards
  // (`_` and `%`, both of which appear in filenames) so the match is exact.
  const likePattern = '%' + filename.replace(/[\\%_]/g, '\\$&') + '%';
  db.get(
    `SELECT 1 AS ok
     FROM notes
     LEFT JOIN shares ON notes.id = shares.note_id AND shares.shared_with_user_id = ?
     WHERE notes.images LIKE ? ESCAPE '\\'
       AND (notes.user_id = ? OR shares.shared_with_user_id IS NOT NULL)
     LIMIT 1`,
    [userId, likePattern, userId],
    (err, row) => callback(err, !!row)
  );
}

// Removing an image doesn't unlink it immediately — it's moved to a hidden trash
// folder and only purged after TRASH_GRACE_MS, so an accidental removal (a mis-tap
// on the ✕, or a note deleted by mistake) is recoverable rather than instantly
// destroyed. `.trash` lives inside note-images but is ignored by the orphan sweep
// (its name doesn't match a valid image scheme).
const TRASH_GRACE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const NOTE_IMAGES_TRASH_DIR = path.join(NOTE_IMAGES_DIR, '.trash');

// Is `filename` still referenced by any note (trashed-but-restorable ones
// included)? Callers invoke this after the referencing row has been updated or
// deleted, so the note being edited no longer counts.
function isImageReferenced(filename) {
  // Names are stored inside a JSON array, so match the quoted form; escape the
  // LIKE wildcards (`_` appears in every filename).
  const pattern = '%"' + filename.replace(/[\\%_]/g, '\\$&') + '"%';
  return db.getAsync(`SELECT 1 AS ok FROM notes WHERE images LIKE ? ESCAPE '\\' LIMIT 1`, [pattern])
    .then(row => !!row)
    // On error assume referenced: keeping a file is the safe failure mode.
    .catch(() => true);
}

// Move note image files to the trash folder (was: unlink). Accepts both naming
// schemes (uploads and imports) and leaves files alone that another note, or a
// trashed note that can still be restored, still points at.
async function deleteNoteImageFiles(imageFilenames) {
  if (!imageFilenames || !Array.isArray(imageFilenames)) return;

  const imageDir = NOTE_IMAGES_DIR;

  const valid = [];
  for (const filename of [...new Set(imageFilenames)]) {
    // Validate filename format to prevent path traversal
    if (!isValidImageName(filename)) {
      logger.warn('Invalid image filename format, skipping deletion:', filename);
      continue;
    }
    if (await isImageReferenced(filename)) continue;
    valid.push(filename);
  }
  if (valid.length === 0) return;

  try {
    await fsp.mkdir(NOTE_IMAGES_TRASH_DIR, { recursive: true });
  } catch (e) { /* best effort */ }

  await Promise.allSettled(
    valid.map(filename =>
      fsp.rename(path.join(imageDir, filename), path.join(NOTE_IMAGES_TRASH_DIR, filename))
        .catch(err => {
          // If rename fails (e.g. source already gone), fall back to unlink so we
          // don't leak the file; ignore if it simply no longer exists.
          if (err.code !== 'ENOENT') {
            return fsp.unlink(path.join(imageDir, filename)).catch(() => {});
          }
        })
    )
  );
}

// Permanently delete trashed image files older than the grace period.
async function purgeTrashedImages() {
  let files;
  try {
    files = await fsp.readdir(NOTE_IMAGES_TRASH_DIR);
  } catch (err) {
    if (err.code !== 'ENOENT') logger.error('Trash purge: readdir failed:', err);
    return;
  }
  const now = Date.now();
  let removed = 0;
  for (const file of files) {
    const full = path.join(NOTE_IMAGES_TRASH_DIR, file);
    try {
      const stat = await fsp.stat(full);
      if (now - stat.mtimeMs < TRASH_GRACE_MS) continue;
      await fsp.unlink(full);
      removed++;
    } catch (e) { /* ignore */ }
  }
  if (removed > 0) logger.info(`Trash purge: permanently removed ${removed} old image file(s)`);
}

// Hard-delete notes that have been in the trash past the grace period, moving
// their images to the image trash (which is itself purged above).
async function purgeDeletedNotes() {
  let rows;
  try {
    rows = await db.allAsync(
      `SELECT id, images FROM notes
       WHERE deleted_at IS NOT NULL
         AND (julianday('now') - julianday(deleted_at)) * 86400000 > ?`,
      [TRASH_GRACE_MS]
    );
  } catch (err) {
    logger.error('Note purge: query failed:', err);
    return;
  }
  if (rows.length === 0) return;

  for (const row of rows) {
    const images = row.images ? parseJsonColumn(row.images) : [];
    const deleted = await db.runAsync('DELETE FROM notes WHERE id = ?', [row.id]).then(() => true, (err) => {
      logger.error(`Note purge: failed to delete note ${row.id}:`, err);
      return false;
    });
    // After the row is gone, so images shared with another note are kept.
    if (deleted && images.length > 0) await deleteNoteImageFiles(images);
  }
  logger.info(`Note purge: permanently deleted ${rows.length} expired trashed note(s)`);
}

// Sweep the note-images directory for files no note references any more. This
// reclaims images that were uploaded but never attached (or dropped when a note
// exceeded MAX_IMAGES_PER_NOTE). Files younger than ORPHAN_GRACE_MS are spared so
// an image uploaded but not yet saved onto a note isn't deleted mid-edit.
const ORPHAN_GRACE_MS = 60 * 60 * 1000; // 1 hour
async function cleanupOrphanImages() {
  const imageDir = NOTE_IMAGES_DIR;
  let files;
  try {
    files = await fsp.readdir(imageDir);
  } catch (err) {
    if (err.code !== 'ENOENT') logger.error('Orphan image sweep: readdir failed:', err);
    return;
  }

  // Build the set of filenames still referenced by any note.
  const referenced = new Set();
  try {
    const rows = await db.allAsync('SELECT images FROM notes WHERE images IS NOT NULL');
    for (const row of rows) {
      try {
        for (const name of JSON.parse(row.images)) referenced.add(name);
      } catch (e) { /* ignore malformed row */ }
    }
  } catch (err) {
    // Skip this run rather than risk deleting live files.
    logger.error('Orphan image sweep: query failed:', err);
    return;
  }

  const now = Date.now();
  let removed = 0;
  for (const file of files) {
    if (!isValidImageName(file) || referenced.has(file)) continue;
    const full = path.join(imageDir, file);
    try {
      const stat = await fsp.stat(full);
      if (now - stat.mtimeMs < ORPHAN_GRACE_MS) continue; // too fresh, may be mid-attach
      await fsp.unlink(full);
      removed++;
    } catch (e) { /* file vanished or unreadable; ignore */ }
  }
  if (removed > 0) logger.info(`Orphan image sweep: removed ${removed} unreferenced image file(s)`);
}

async function dedupImagesByHash(imageFilenames) {
  const noteImagesDir = NOTE_IMAGES_DIR;
  const seen = new Map();
  const kept = [];
  const duplicates = [];

  for (const filename of imageFilenames) {
    const filepath = path.join(noteImagesDir, filename);
    try {
      const buf = await fsp.readFile(filepath);
      const hash = crypto.createHash('sha256').update(buf).digest('hex');
      if (seen.has(hash)) {
        duplicates.push(filename);
      } else {
        seen.set(hash, filename);
        kept.push(filename);
      }
    } catch (err) {
      logger.warn(`Image file missing during dedup: ${filename}`);
      duplicates.push(filename);
    }
  }

  return { kept, duplicates };
}

// ===== AUTH ROUTES =====

// Get CSRF token
app.get('/api/csrf-token', (req, res) => {
  res.json({ csrfToken: generateCsrfToken(req, res) });
});

app.post('/api/register', registerLimiter, csrfProtection, async (req, res) => {
  const { username, password, email } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Användarnamn och lösenord krävs' });
  }

  // Sanitize username
  const sanitizedUsername = sanitizeInput(username, 50).trim();
  if (sanitizedUsername.length < 3) {
    return res.status(400).json({ error: 'Användarnamnet måste vara minst 3 tecken' });
  }
  if (!USERNAME_RE.test(sanitizedUsername)) {
    return res.status(400).json({ error: 'Användarnamnet får bara innehålla bokstäver, siffror, mellanslag, punkt, bindestreck och understreck' });
  }

  // Validate and sanitize email (optional)
  let sanitizedEmail = null;
  if (email && email.trim()) {
    sanitizedEmail = sanitizeInput(email, 255).trim().toLowerCase();
    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(sanitizedEmail)) {
      return res.status(400).json({ error: 'Ogiltig e-postadress' });
    }
  }

  // Validate password
  const passwordError = validatePassword(password);
  if (passwordError) {
    return res.status(400).json({ error: passwordError });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 12); // Increased from 10 to 12 rounds

    db.run('INSERT INTO users (username, password, email) VALUES (?, ?, ?)',
      [sanitizedUsername, hashedPassword, sanitizedEmail],
      function(err) {
        if (err) {
          if (err.message.includes('UNIQUE constraint failed')) {
            const field = err.message.includes('users.email') ? 'E-postadressen används redan' : 'Användarnamnet är upptaget';
            return res.status(400).json({ error: field });
          }
          logger.error('Registration error:', err);
          return res.status(500).json({ error: 'Registrering misslyckades' });
        }

        const newUserId = this.lastID;
        establishSession(req, { userId: newUserId, username: sanitizedUsername }, (err) => {
          if (err) {
            logger.error('Session save error:', err);
            return res.status(500).json({ error: 'Registrering misslyckades' });
          }

          logger.logAuth('User registered', sanitizedUsername, { sessionId: req.sessionID });

          res.json({
            id: newUserId,
            username: sanitizedUsername,
            email: sanitizedEmail,
            maxImages: MAX_IMAGES_PER_NOTE,
            message: 'Registrering lyckades'
          });
        });
      }
    );
  } catch (error) {
    logger.error('Registration error:', error);
    res.status(500).json({ error: 'Serverfel' });
  }
});

app.post('/api/login', loginLimiter, csrfProtection, (req, res) => {
  const { username, password, rememberMe } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Användarnamn och lösenord krävs' });
  }

  const sanitizedUsername = sanitizeInput(username, 50).trim();

  db.get('SELECT * FROM users WHERE username = ?', [sanitizedUsername], async (err, user) => {
    if (err) {
      logger.error('Login error:', err);
      return res.status(500).json({ error: 'Serverfel' });
    }

    if (!user) {
      // Generic error to prevent username enumeration
      return res.status(401).json({ error: 'Ogiltiga inloggningsuppgifter' });
    }

    try {
      const validPassword = await bcrypt.compare(password, user.password);
      if (!validPassword) {
        return res.status(401).json({ error: 'Ogiltiga inloggningsuppgifter' });
      }

      // "Fortsätt vara inloggad": extend session to 90 days when requested,
      // otherwise keep the default 7-day cookie lifetime.
      const cookieMaxAge = rememberMe ? 90 * 24 * 60 * 60 * 1000 : undefined;

      establishSession(req, { userId: user.id, username: user.username }, (err) => {
        if (err) {
          logger.error('Session save error:', err);
          return res.status(500).json({ error: 'Inloggning misslyckades' });
        }

        logger.logAuth('User logged in', user.username, { sessionId: req.sessionID });

        // Clear the login attempt counter for this IP on success, so a user
        // who fumbled their password a few times isn't left near the limit.
        loginLimiter.resetKey(req.ip);

        res.json({
          id: user.id,
          username: user.username,
          avatarColor: user.avatar_color || '#1a73e8',
          backgroundTheme: user.background_theme || 'default',
          maxImages: MAX_IMAGES_PER_NOTE,
          message: 'Inloggning lyckades'
        });
      }, cookieMaxAge);
    } catch (error) {
      logger.error('Password comparison error:', error);
      res.status(500).json({ error: 'Serverfel' });
    }
  });
});

app.post('/api/logout', requireAuth, (req, res) => {
  const userId = req.session.userId;
  const sid = req.sessionID;
  req.session.destroy((err) => {
    if (err) {
      logger.error('Logout error:', err);
      return res.status(500).json({ error: 'Utloggning misslyckades' });
    }
    closeUserSockets(userId, sid);
    res.clearCookie('sessionId');
    res.json({ message: 'Utloggad' });
  });
});

// Which frontend build this server serves (see APP_BUILD). An open page asks
// after every WebSocket reconnect and reloads itself when it runs another build.
app.get('/api/version', requireAuth, apiLimiter, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ build: APP_BUILD });
});

app.get('/api/me', requireAuth, (req, res) => {
  db.get('SELECT id, username, profile_picture, avatar_color, email, background_theme FROM users WHERE id = ?', [req.session.userId], (err, user) => {
    if (err || !user) {
      return res.status(500).json({ error: 'Kunde inte hämta användarinfo' });
    }
    // Never cache: a cached 200 after logout (or for the previous user) made the
    // app believe it was still logged in, then fail on the first real request.
    res.set('Cache-Control', 'no-store');
    res.json({
      id: user.id,
      username: user.username,
      profilePicture: user.profile_picture,
      avatarColor: user.avatar_color || '#1a73e8',
      backgroundTheme: user.background_theme || 'default',
      email: user.email,
      maxImages: MAX_IMAGES_PER_NOTE
    });
  });
});

// ===== PASSWORD RESET ROUTES =====

// Check if email is configured (for graceful fallback)
app.get('/api/password-reset/check-config', (req, res) => {
  res.json({
    emailConfigured: mailer.isEmailConfigured()
  });
});

// Request password reset
app.post('/api/password-reset/request', passwordResetLimiter, csrfProtection, async (req, res) => {
  const { usernameOrEmail } = req.body;

  if (!usernameOrEmail || !usernameOrEmail.trim()) {
    return res.status(400).json({ error: 'Användarnamn eller e-post krävs' });
  }

  // Check if email is configured
  if (!mailer.isEmailConfigured()) {
    return res.status(503).json({
      error: 'E-post är inte konfigurerat på servern. Kontakta administratören.',
      emailNotConfigured: true
    });
  }

  const sanitizedInput = sanitizeInput(usernameOrEmail, 255).trim();

  // Find user by username or email
  db.get(
    'SELECT id, username, email FROM users WHERE username = ? OR email = ?',
    [sanitizedInput, sanitizedInput.toLowerCase()],
    async (err, user) => {
      if (err) {
        logger.error('Password reset request error:', err);
        // Generic success message to prevent user enumeration
        return res.json({ message: 'Om kontot finns kommer ett återställningsmail att skickas.' });
      }

      if (!user || !user.email) {
        // Generic success message to prevent user enumeration
        return res.json({ message: 'Om kontot finns kommer ett återställningsmail att skickas.' });
      }

      // Generate secure reset token. Only its hash is stored.
      const resetToken = crypto.randomBytes(32).toString('hex');
      const resetTokenExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour from now

      // Save token to database
      db.run(
        'UPDATE users SET reset_token = ?, reset_token_expires = ? WHERE id = ?',
        [hashResetToken(resetToken), resetTokenExpires.toISOString(), user.id],
        async (err) => {
          if (err) {
            logger.error('Error saving reset token:', err);
            return res.json({ message: 'Om kontot finns kommer ett återställningsmail att skickas.' });
          }

          // Build reset URL. Prefer the configured BASE_URL: deriving it from
          // the request's Host header lets anyone who can reach the server
          // request a reset for another account with a spoofed Host, so the
          // victim's mail links to the attacker's domain and leaks the token.
          const resetUrl = `${publicBaseUrl(req)}/?reset_token=${resetToken}`;

          // Respond immediately so the user gets instant feedback; the SMTP
          // send (a slow network round-trip to Gmail) runs in the background.
          res.json({ message: 'Om kontot finns kommer ett återställningsmail att skickas.' });

          // Send email asynchronously (fire-and-forget)
          mailer.sendPasswordResetEmail(user.email, user.username, resetUrl)
            .then((emailSent) => {
              if (emailSent) {
                // Log by user id, not the email address (PII), so combined logs
                // don't accumulate account email addresses.
                logger.info(`Password reset email sent (userId=${user.id})`);
              } else {
                logger.error('Failed to send password reset email');
              }
            })
            .catch((err) => logger.error('Failed to send password reset email', err));
        }
      );
    }
  );
});

// Verify token and reset password
app.post('/api/password-reset/verify', passwordResetLimiter, csrfProtection, async (req, res) => {
  const { token, newPassword } = req.body;

  if (!token || !newPassword) {
    return res.status(400).json({ error: 'Token och nytt lösenord krävs' });
  }

  // Validate new password
  const passwordError = validatePassword(newPassword);
  if (passwordError) {
    return res.status(400).json({ error: passwordError });
  }

  // Find user with valid token (compared by hash)
  db.get(
    'SELECT id, username, reset_token_expires FROM users WHERE reset_token = ?',
    [hashResetToken(token)],
    async (err, user) => {
      if (err) {
        logger.error('Password reset verify error:', err);
        return res.status(500).json({ error: 'Serverfel' });
      }

      if (!user) {
        return res.status(400).json({ error: 'Ogiltig eller utgången återställningslänk' });
      }

      // Check if token has expired
      const now = new Date();
      const expiresAt = new Date(user.reset_token_expires);
      if (now > expiresAt) {
        // Clear expired token
        db.run('UPDATE users SET reset_token = NULL, reset_token_expires = NULL WHERE id = ?', [user.id]);
        return res.status(400).json({ error: 'Återställningslänken har gått ut. Begär en ny.' });
      }

      try {
        // Hash new password
        const hashedPassword = await bcrypt.hash(newPassword, 12);

        // Update password and clear reset token
        db.run(
          'UPDATE users SET password = ?, reset_token = NULL, reset_token_expires = NULL WHERE id = ?',
          [hashedPassword, user.id],
          (err) => {
            if (err) {
              logger.error('Error updating password:', err);
              return res.status(500).json({ error: 'Kunde inte uppdatera lösenordet' });
            }

            logger.info(`Password successfully reset (userId=${user.id})`);
            // Whoever had the old password may still hold a live session.
            revokeOtherSessions(user.id, null);
            res.json({ message: 'Lösenordet har återställts. Du kan nu logga in.' });
          }
        );
      } catch (error) {
        logger.error('Password hashing error:', error);
        res.status(500).json({ error: 'Serverfel' });
      }
    }
  );
});

// ===== AVATAR COLOR ROUTES =====

app.post('/api/profile/avatar-color', requireAuth, apiLimiter, csrfProtection, (req, res) => {
  const { avatarColor } = req.body;

  // Validate color is a valid hex color
  if (!avatarColor || !/^#[0-9A-Fa-f]{6}$/.test(avatarColor)) {
    return res.status(400).json({ error: 'Ogiltig färg' });
  }

  db.run('UPDATE users SET avatar_color = ? WHERE id = ?', [avatarColor, req.session.userId], (err) => {
    if (err) {
      logger.error('Avatar color update error:', err);
      return res.status(500).json({ error: 'Kunde inte uppdatera avatarfärg' });
    }

    res.json({
      avatarColor,
      message: 'Avatarfärg uppdaterad'
    });
  });
});

app.post('/api/profile/background-theme', requireAuth, apiLimiter, csrfProtection, (req, res) => {
  const { theme } = req.body;

  // Validate theme is one of the allowed values
  const allowedThemes = ['default', 'warm-beige', 'soft-blue', 'mint-green', 'light-lavender', 'dark'];
  if (!theme || !allowedThemes.includes(theme)) {
    return res.status(400).json({ error: 'Ogiltigt tema' });
  }

  db.run('UPDATE users SET background_theme = ? WHERE id = ?', [theme, req.session.userId], (err) => {
    if (err) {
      logger.error('Background theme update error:', err);
      return res.status(500).json({ error: 'Kunde inte uppdatera bakgrundstema' });
    }

    res.json({
      theme,
      message: 'Bakgrundstema uppdaterat'
    });
  });
});

// Change password
app.post('/api/profile/change-password', requireAuth, apiLimiter, csrfProtection, async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Både nuvarande och nytt lösenord krävs' });
  }

  // Validate new password
  const passwordError = validatePassword(newPassword);
  if (passwordError) {
    return res.status(400).json({ error: passwordError });
  }

  try {
    // Get user's current password hash
    db.get('SELECT password FROM users WHERE id = ?', [req.session.userId], async (err, user) => {
      if (err) {
        logger.error('Password fetch error:', err);
        return res.status(500).json({ error: 'Kunde inte byta lösenord' });
      }

      if (!user) {
        return res.status(404).json({ error: 'Användare hittades inte' });
      }

      // Verify current password
      const validPassword = await bcrypt.compare(currentPassword, user.password);
      if (!validPassword) {
        return res.status(400).json({ error: 'Nuvarande lösenord är felaktigt' });
      }

      // Hash new password
      const hashedPassword = await bcrypt.hash(newPassword, 12);

      // Update password
      db.run('UPDATE users SET password = ? WHERE id = ?', [hashedPassword, req.session.userId], (err) => {
        if (err) {
          logger.error('Password update error:', err);
          return res.status(500).json({ error: 'Kunde inte uppdatera lösenord' });
        }

        // Log out every other device/browser; this session stays.
        revokeOtherSessions(req.session.userId, req.sessionID);
        res.json({ message: 'Lösenord uppdaterat' });
      });
    });
  } catch (error) {
    logger.error('Change password error:', error);
    return res.status(500).json({ error: 'Kunde inte byta lösenord' });
  }
});

// ===== NOTE IMAGE ROUTES =====

// Raised by the multer fileFilters for a file type we don't accept: a client
// error (400), not a server fault.
class UploadRejectedError extends Error {}

const noteImageUpload = multer({
  dest: path.join(DATA_DIR, 'uploads', 'temp'),
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB max
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new UploadRejectedError('Endast bilder är tillåtna'));
    }
  }
});

app.post('/api/notes/image', requireAuth, csrfProtection, apiLimiter, noteImageUpload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Ingen bild uppladdad' });
  }

  try {
    const noteImagesDir = NOTE_IMAGES_DIR;
    if (!fs.existsSync(noteImagesDir)) {
      fs.mkdirSync(noteImagesDir, { recursive: true });
    }

    // Generate filename
    const filename = `note_${req.session.userId}_${Date.now()}.webp`;
    const outputPath = path.join(noteImagesDir, filename);

    // Get image metadata to check dimensions
    const metadata = await sharp(req.file.path).metadata();

    // Resize if larger than 1200px width, maintain aspect ratio
    // Use high quality settings to keep text readable.
    // .rotate() (no args) auto-orients from the EXIF Orientation tag and strips
    // it, so phone photos are stored upright instead of sideways.
    let sharpInstance = sharp(req.file.path).rotate();

    if (metadata.width > 1200) {
      sharpInstance = sharpInstance.resize(1200, null, {
        fit: 'inside',
        withoutEnlargement: true
      });
    }

    await sharpInstance
      .webp({
        quality: 88,  // High quality to keep text readable
        effort: 4     // Lower effort to reduce CPU time during upload
      })
      .toFile(outputPath);

    // Delete temp file
    try { await fsp.unlink(req.file.path); } catch (e) { /* file may already be gone */ }

    res.json({
      filename: filename,
      message: 'Bild uppladdad'
    });
  } catch (error) {
    logger.error('Note image processing error:', error);
    // Clean up temp file if exists
    if (req.file) {
      try { await fsp.unlink(req.file.path); } catch (e) { /* file may already be gone */ }
    }
    res.status(500).json({ error: 'Kunde inte bearbeta bilden' });
  }
});

app.get('/api/notes/image/:filename', requireAuth, imageLimiter, (req, res) => {
  const filename = path.basename(req.params.filename); // Prevent path traversal

  // Reject anything that isn't a well-formed image name before touching disk/DB.
  if (!isValidImageName(filename)) {
    return res.status(404).send('Bild hittades inte');
  }

  // Authorization: only serve images the user uploaded or that are referenced by
  // a note they own or that is shared with them. Prevents enumerating other
  // users' private photos by guessing the timestamp in the filename.
  userCanAccessImage(filename, req.session.userId, (err, allowed) => {
    if (err) {
      logger.error('Image access check error:', err);
      return res.status(500).send('Kunde inte hämta bild');
    }
    if (!allowed) {
      // 404 (not 403) so the endpoint doesn't confirm which filenames exist.
      return res.status(404).send('Bild hittades inte');
    }

    const filepath = path.join(NOTE_IMAGES_DIR, filename);
    // Images are immutable (filename encodes a unique timestamp). Private, since
    // access is per-user — never let a shared proxy cache them across users.
    res.set({
      'Cache-Control': 'private, max-age=31536000, immutable',
      'ETag': `"${filename}"`
    });
    res.sendFile(filepath, (sendErr) => {
      if (sendErr && !res.headersSent) {
        res.status(404).send('Bild hittades inte');
      }
    });
  });
});

// ===== USER ROUTES (for sharing) =====

app.get('/api/users', requireAuth, apiLimiter, (req, res) => {
  db.all(
    'SELECT id, username, avatar_color FROM users WHERE id != ? ORDER BY username',
    [req.session.userId],
    (err, users) => {
      if (err) {
        logger.error('Get users error:', err);
        return res.status(500).json({ error: 'Kunde inte hämta användare' });
      }
      res.json(users);
    }
  );
});

// ===== NOTES ROUTES =====

// Default page size for infinite scroll
const DEFAULT_PAGE_SIZE = 20;

app.get('/api/notes', requireAuth, apiLimiter, (req, res) => {
  const showArchived = req.query.archived === 'true';
  const showSharedOnly = req.query.shared === 'true';
  const limit = Math.min(Math.max(parseInt(req.query.limit) || DEFAULT_PAGE_SIZE, 1), 100); // 1..100
  const offset = Math.max(parseInt(req.query.offset) || 0, 0);
  const sortBy = req.query.sortBy === 'created_at' ? 'created_at' : 'updated_at';

  // Optional full-text-ish search over title, body and the text of checklist items
  // (not the raw JSON, which would make words like "text" or "checked" match every list).
  // LIKE wildcards in the user's query are escaped so they match literally.
  const q = typeof req.query.q === 'string' ? req.query.q.trim().substring(0, 200) : '';
  let searchSql = '';
  let searchParams = [];
  if (q) {
    const pattern = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
    searchSql = ` AND (notes.title LIKE ? ESCAPE '\\' OR notes.content LIKE ? ESCAPE '\\' OR (json_valid(notes.checklist_items) AND EXISTS (SELECT 1 FROM json_each(notes.checklist_items) WHERE json_extract(json_each.value, '$.text') LIKE ? ESCAPE '\\')))`;
    searchParams = [pattern, pattern, pattern];
  }

  // Helper to parse JSON fields and prepare notes
  const prepareNotes = (notes, isSharedView = false) => {
    notes.forEach(note => {
      parseNoteRow(note);
      if (isSharedView) {
        note.isShared = true;
      } else if (note.isShared !== undefined) {
        note.isShared = !!note.isShared;
      }
    });
    return notes;
  };

  if (showSharedOnly) {
    // Get ONLY notes shared with this user (exclude archived notes)
    // First get total count
    db.get(
      `SELECT COUNT(*) as total FROM notes
       JOIN shares ON notes.id = shares.note_id
       WHERE shares.shared_with_user_id = ? AND notes.is_archived = 0 AND notes.deleted_at IS NULL${searchSql}`,
      [req.session.userId, ...searchParams],
      (err, countResult) => {
        if (err) {
          logger.error('Count shared notes error:', err);
          return res.status(500).json({ error: 'Kunde inte hämta delade anteckningar' });
        }

        const total = countResult?.total || 0;

        db.all(
          `SELECT
            notes.*,
            shares.is_pinned as is_pinned,
            users.username as owner_username,
            users.avatar_color as owner_avatar_color,
            shares.permission
           FROM notes
           JOIN shares ON notes.id = shares.note_id
           JOIN users ON notes.user_id = users.id
           WHERE shares.shared_with_user_id = ?
             AND notes.is_archived = 0
             AND notes.deleted_at IS NULL${searchSql}
           ORDER BY shares.is_pinned DESC, notes.${sortBy} DESC
           LIMIT ? OFFSET ?`,
          [req.session.userId, ...searchParams, limit, offset],
          (err, notes) => {
            if (err) {
              logger.error('Get shared notes error:', err);
              return res.status(500).json({ error: 'Kunde inte hämta delade anteckningar' });
            }

            prepareNotes(notes, true);
            res.json({
              notes,
              hasMore: offset + notes.length < total,
              total
            });
          }
        );
      }
    );
  } else if (showArchived) {
    // Get user's own archived notes only
    db.get(
      `SELECT COUNT(*) as total FROM notes WHERE user_id = ? AND is_archived = 1 AND deleted_at IS NULL${searchSql}`,
      [req.session.userId, ...searchParams],
      (err, countResult) => {
        if (err) {
          logger.error('Count archived notes error:', err);
          return res.status(500).json({ error: 'Kunde inte hämta arkiverade anteckningar' });
        }

        const total = countResult?.total || 0;

        db.all(
          `SELECT notes.*,
            (SELECT COUNT(*) FROM shares WHERE shares.note_id = notes.id) as share_count
           FROM notes
           WHERE user_id = ? AND is_archived = 1 AND deleted_at IS NULL${searchSql}
           ORDER BY is_pinned DESC, ${sortBy} DESC
           LIMIT ? OFFSET ?`,
          [req.session.userId, ...searchParams, limit, offset],
          (err, notes) => {
            if (err) {
              logger.error('Get archived notes error:', err);
              return res.status(500).json({ error: 'Kunde inte hämta arkiverade anteckningar' });
            }

            prepareNotes(notes);
            res.json({
              notes,
              hasMore: offset + notes.length < total,
              total
            });
          }
        );
      }
    );
  } else {
    // Default: Get user's own notes AND notes shared with them using UNION
    // First get total count from both sources
    db.get(
      `SELECT
        (SELECT COUNT(*) FROM notes WHERE user_id = ? AND is_archived = 0 AND deleted_at IS NULL${searchSql}) +
        (SELECT COUNT(*) FROM notes
         JOIN shares ON notes.id = shares.note_id
         WHERE shares.shared_with_user_id = ? AND notes.is_archived = 0 AND notes.deleted_at IS NULL${searchSql}) as total`,
      [req.session.userId, ...searchParams, req.session.userId, ...searchParams],
      (err, countResult) => {
        if (err) {
          logger.error('Count all notes error:', err);
          return res.status(500).json({ error: 'Kunde inte hämta anteckningar' });
        }

        const total = countResult?.total || 0;

        // Use UNION to combine own and shared notes with pagination
        db.all(
          `SELECT * FROM (
            SELECT
              notes.id, notes.user_id, notes.title, notes.content, notes.color,
              notes.is_checklist, notes.checklist_items, notes.images,
              notes.is_archived, notes.is_pinned, notes.created_at, notes.updated_at, notes.version,
              (SELECT COUNT(*) FROM shares WHERE shares.note_id = notes.id) as share_count,
              NULL as owner_username,
              NULL as owner_avatar_color,
              NULL as permission,
              0 as isShared
            FROM notes
            WHERE user_id = ? AND is_archived = 0 AND deleted_at IS NULL${searchSql}

            UNION ALL

            SELECT
              notes.id, notes.user_id, notes.title, notes.content, notes.color,
              notes.is_checklist, notes.checklist_items, notes.images,
              notes.is_archived, shares.is_pinned, notes.created_at, notes.updated_at, notes.version,
              0 as share_count,
              users.username as owner_username,
              users.avatar_color as owner_avatar_color,
              shares.permission,
              1 as isShared
            FROM notes
            JOIN shares ON notes.id = shares.note_id
            JOIN users ON notes.user_id = users.id
            WHERE shares.shared_with_user_id = ? AND notes.is_archived = 0 AND notes.deleted_at IS NULL${searchSql}
          )
          ORDER BY is_pinned DESC, ${sortBy} DESC
          LIMIT ? OFFSET ?`,
          [req.session.userId, ...searchParams, req.session.userId, ...searchParams, limit, offset],
          (err, notes) => {
            if (err) {
              logger.error('Get all notes error:', err);
              return res.status(500).json({ error: 'Kunde inte hämta anteckningar' });
            }

            prepareNotes(notes);
            res.json({
              notes,
              hasMore: offset + notes.length < total,
              total
            });
          }
        );
      }
    );
  }
});

app.post('/api/notes', requireAuth, apiLimiter, csrfProtection, async (req, res) => {
  const { title, content, color, is_checklist, checklist_items, images } = req.body;

  // Sanitize and validate
  const sanitizedTitle = sanitizeInput(title, 500);
  const sanitizedContent = sanitizeInput(content, 50000);
  const validatedColor = validateColor(color);

  const checklistData = sanitizeChecklist(is_checklist, checklist_items);

  // Validate and sanitize images array
  let imagesData = null;
  let duplicatesSkipped = 0;
  if (images && Array.isArray(images)) {
    // A new note may only reference the user's own freshly uploaded images.
    const sanitizedImages = filterAttachableImages(images, req.session.userId);

    if (sanitizedImages.length > 0) {
      const { kept, duplicates } = await dedupImagesByHash(sanitizedImages);
      if (duplicates.length > 0) {
        deleteNoteImageFiles(duplicates);
        duplicatesSkipped = duplicates.length;
        logger.info(`Dedup: removed ${duplicates.length} duplicate image(s) on note create (user=${req.session.userId})`);
      }
      imagesData = kept.length > 0 ? JSON.stringify(kept) : null;
    }
  }

  db.run(
    `INSERT INTO notes (user_id, title, content, color, is_checklist, checklist_items, images)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [req.session.userId, sanitizedTitle, sanitizedContent, validatedColor, is_checklist ? 1 : 0, checklistData, imagesData],
    function(err) {
      if (err) {
        logger.error('Create note error:', err);
        return res.status(500).json({ error: 'Kunde inte skapa anteckning' });
      }

      const noteId = this.lastID;
      db.get('SELECT * FROM notes WHERE id = ?', [noteId], (err, note) => {
        parseNoteRow(note);

        broadcastToUser(req.session.userId, {
          type: 'note_created',
          note
        });

        res.json({ ...note, duplicatesSkipped });
        maybeTriggerAiCommand(noteId, req.session.userId);
      });
    }
  );
});

// 409 for a stale save: carries the current note so the client can merge.
// Answers 404 instead when the note is gone (deleted in the meantime).
function sendNoteConflict(res, noteId) {
  db.get('SELECT * FROM notes WHERE id = ? AND deleted_at IS NULL', [noteId], (err, cur) => {
    if (err || !cur) {
      return res.status(404).json({ error: 'Anteckning hittades inte eller du saknar rättigheter' });
    }
    parseNoteRow(cur);
    res.status(409).json({
      error: 'Anteckningen har ändrats sedan du öppnade den',
      conflict: true,
      updated_at: cur.updated_at,
      version: cur.version,
      note: cur
    });
  });
}

app.put('/api/notes/:id', requireAuth, apiLimiter, csrfProtection, (req, res) => {
  const { id } = req.params;
  const { title, content, color, is_checklist, checklist_items, is_archived, images, expected_updated_at, expected_version } = req.body;

  // Check permission (owner or shared with edit permission)
  db.get(
    `SELECT notes.*, shares.permission
     FROM notes
     LEFT JOIN shares ON notes.id = shares.note_id AND shares.shared_with_user_id = ?
     WHERE notes.id = ? AND notes.deleted_at IS NULL AND (notes.user_id = ? OR shares.permission = 'edit')`,
    [req.session.userId, id, req.session.userId],
    async (err, note) => {
      if (err) {
        logger.error('Check note permission error:', err);
        return res.status(500).json({ error: 'Kunde inte uppdatera anteckning' });
      }

      if (!note) {
        return res.status(404).json({ error: 'Anteckning hittades inte eller du saknar rättigheter' });
      }

      // Optimistic concurrency: a client that sends the version (preferred; a
      // reliable counter) or the updated_at it loaded only gets to write if
      // nobody saved in between. Otherwise the second editor silently
      // overwrote the first (last write wins). Clients that omit both (or
      // deliberately force) keep the old behaviour. expected_version wins when
      // both are sent.
      const byVersion = Number.isInteger(expected_version);
      const byUpdatedAt = !byVersion && typeof expected_updated_at === 'string' && expected_updated_at !== '';
      if ((byVersion && expected_version !== note.version) || (byUpdatedAt && expected_updated_at !== note.updated_at)) {
        return sendNoteConflict(res, id);
      }

      // Sanitize and validate
      const sanitizedTitle = sanitizeInput(title, 500);
      const sanitizedContent = sanitizeInput(content, 50000);
      const validatedColor = validateColor(color);

      const checklistData = sanitizeChecklist(is_checklist, checklist_items);

      // Parse the note's current images first: a shared editor is allowed to keep
      // (and remove) images already on the note even though they belong to the
      // owner, but may not inject arbitrary foreign filenames.
      const currentImages = note.images ? parseJsonColumn(note.images) : [];

      // Validate and sanitize images array
      let newImages = [];
      let duplicatesSkipped = 0;
      let duplicateImages = [];
      if (images && Array.isArray(images)) {
        const rawImages = filterAttachableImages(images, req.session.userId, currentImages);

        // Only hash when the save actually adds an image. The images already on
        // the note were deduped when they were attached, so a plain text edit
        // (the common case) must not re-read and re-hash up to 30 files.
        const addsImages = rawImages.some(img => !currentImages.includes(img));
        if (rawImages.length > 0 && addsImages) {
          const { kept, duplicates } = await dedupImagesByHash(rawImages);
          if (duplicates.length > 0) {
            duplicateImages = duplicates;
            duplicatesSkipped = duplicates.length;
            logger.info(`Dedup: removed ${duplicates.length} duplicate image(s) on note update (user=${req.session.userId} note=${id})`);
          }
          newImages = kept;
        } else {
          newImages = rawImages;
        }
      }

      const imagesData = newImages.length > 0 ? JSON.stringify(newImages) : null;

      // Removed images (and dedup losers) are only moved to the trash once the
      // UPDATE has succeeded, so a conflict or error never costs the user files.
      const removedImages = currentImages.filter(img => !newImages.includes(img));
      const imagesToTrash = [...removedImages, ...duplicateImages];

      // With an expectation the write is conditional on the row still carrying
      // that version/timestamp, closing the gap between the check above and
      // this statement.
      const guarded = byVersion || byUpdatedAt;

      db.run(
        `UPDATE notes
         SET title = ?, content = ?, color = ?, is_checklist = ?, checklist_items = ?,
             is_archived = ?, images = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?${byVersion ? ' AND version = ?' : byUpdatedAt ? ' AND updated_at = ?' : ''}`,
        [
          sanitizedTitle,
          sanitizedContent,
          validatedColor,
          is_checklist ? 1 : 0,
          checklistData,
          is_archived ? 1 : 0,
          imagesData,
          id,
          ...(byVersion ? [expected_version] : byUpdatedAt ? [expected_updated_at] : [])
        ],
        function(err) {
          if (err) {
            logger.error('Update note error:', err);
            return res.status(500).json({ error: 'Kunde inte uppdatera anteckning' });
          }

          if (guarded && this.changes === 0) {
            // Someone saved between the check and the UPDATE (or the note is gone).
            return sendNoteConflict(res, id);
          }

          if (imagesToTrash.length > 0) {
            deleteNoteImageFiles(imagesToTrash).catch(e => logger.error('Image trash failed:', e));
          }

          db.get('SELECT * FROM notes WHERE id = ?', [id], (err, updatedNote) => {
            parseNoteRow(updatedNote);

            // Owner and everyone the note is shared with
            broadcastToNoteAudience(id, note.user_id, { type: 'note_updated', note: updatedNote });

            res.json({ ...updatedNote, duplicatesSkipped });
            maybeTriggerAiCommand(id, req.session.userId);
          });
        }
      );
    }
  );
});

app.delete('/api/notes/:id', requireAuth, apiLimiter, csrfProtection, (req, res) => {
  const { id } = req.params;

  // Only the owner can delete. Soft-delete: mark deleted_at so the note vanishes
  // from every list but can be restored (see /restore) until the purge sweep
  // hard-deletes it after DELETED_NOTE_GRACE_MS. Images stay on disk meanwhile.
  db.get('SELECT user_id FROM notes WHERE id = ? AND deleted_at IS NULL', [id], (err, note) => {
    if (err) {
      logger.error('Check note owner error:', err);
      return res.status(500).json({ error: 'Kunde inte radera anteckning' });
    }

    if (!note || note.user_id !== req.session.userId) {
      return res.status(404).json({ error: 'Anteckning hittades inte eller du saknar rättigheter' });
    }

    db.run('UPDATE notes SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [id], function(err) {
      if (err) {
        logger.error('Delete note error:', err);
        return res.status(500).json({ error: 'Kunde inte radera anteckning' });
      }

      // Tell the owner and everyone it was shared with (shares survive the
      // soft delete) so their UI removes it. parseInt so the id type matches
      // the numeric note ids the clients hold — otherwise their array filter
      // never removes it.
      const deletedNoteId = parseInt(id);
      broadcastToNoteAudience(id, req.session.userId, { type: 'note_deleted', noteId: deletedNoteId });

      res.json({ message: 'Anteckning raderad', noteId: deletedNoteId });
    });
  });
});

// Restore a soft-deleted note (undo). Owner only, and only while still in the
// grace window (a hard-purged note no longer exists to restore).
app.post('/api/notes/:id/restore', requireAuth, apiLimiter, csrfProtection, (req, res) => {
  const { id } = req.params;

  db.get('SELECT user_id FROM notes WHERE id = ? AND deleted_at IS NOT NULL', [id], (err, note) => {
    if (err) {
      logger.error('Check note owner error (restore):', err);
      return res.status(500).json({ error: 'Kunde inte återställa anteckning' });
    }
    if (!note || note.user_id !== req.session.userId) {
      return res.status(404).json({ error: 'Anteckning hittades inte' });
    }

    db.run('UPDATE notes SET deleted_at = NULL WHERE id = ?', [id], function(err) {
      if (err) {
        logger.error('Restore note error:', err);
        return res.status(500).json({ error: 'Kunde inte återställa anteckning' });
      }

      // Re-fetch the full note and re-broadcast it so it reappears in every UI.
      db.get('SELECT * FROM notes WHERE id = ?', [id], (err, restored) => {
        if (err || !restored) {
          return res.json({ message: 'Anteckning återställd', noteId: parseInt(id) });
        }
        parseNoteRow(restored);

        broadcastToNoteAudience(id, req.session.userId, { type: 'note_created', note: restored });

        res.json({ message: 'Anteckning återställd', note: restored });
      });
    });
  });
});

// Pin/unpin note (toggle)
app.post('/api/notes/:id/pin', requireAuth, apiLimiter, csrfProtection, (req, res) => {
  const { id } = req.params;

  // Pin is per-user: the owner toggles notes.is_pinned, while a recipient
  // toggles their own shares.is_pinned so they can (un)pin independently.
  db.get('SELECT id, user_id, is_pinned FROM notes WHERE id = ? AND deleted_at IS NULL', [id], (err, note) => {
    if (err) {
      logger.error('Check note owner error:', err);
      return res.status(500).json({ error: 'Kunde inte fästa anteckning' });
    }

    if (!note) {
      return res.status(404).json({ error: 'Anteckning hittades inte eller du saknar rättigheter' });
    }

    // Owner path: toggle the note's own pin state.
    if (note.user_id === req.session.userId) {
      const newPinnedState = note.is_pinned ? 0 : 1;
      return db.run('UPDATE notes SET is_pinned = ? WHERE id = ?', [newPinnedState, id], function(err) {
        if (err) {
          logger.error('Pin note error:', err);
          return res.status(500).json({ error: 'Kunde inte fästa anteckning' });
        }
        broadcastToUser(req.session.userId, { type: 'note_pinned', noteId: parseInt(id), is_pinned: newPinnedState });
        res.json({ is_pinned: newPinnedState });
      });
    }

    // Recipient path: toggle the pin on this user's share, if one exists.
    db.get(
      'SELECT is_pinned FROM shares WHERE note_id = ? AND shared_with_user_id = ?',
      [id, req.session.userId],
      (err, share) => {
        if (err) {
          logger.error('Check share for pin error:', err);
          return res.status(500).json({ error: 'Kunde inte fästa anteckning' });
        }

        if (!share) {
          return res.status(404).json({ error: 'Anteckning hittades inte eller du saknar rättigheter' });
        }

        const newPinnedState = share.is_pinned ? 0 : 1;
        db.run(
          'UPDATE shares SET is_pinned = ? WHERE note_id = ? AND shared_with_user_id = ?',
          [newPinnedState, id, req.session.userId],
          function(err) {
            if (err) {
              logger.error('Pin shared note error:', err);
              return res.status(500).json({ error: 'Kunde inte fästa anteckning' });
            }
            broadcastToUser(req.session.userId, { type: 'note_pinned', noteId: parseInt(id), is_pinned: newPinnedState });
            res.json({ is_pinned: newPinnedState });
          }
        );
      }
    );
  });
});

// ===== SHARING ROUTES =====

app.post('/api/notes/:id/share', requireAuth, apiLimiter, csrfProtection, (req, res) => {
  const { id } = req.params;
  const { userId, permission } = req.body;

  // Validate permission
  const validPermissions = ['view', 'edit'];
  const validatedPermission = validPermissions.includes(permission) ? permission : 'view';

  // Check that user owns the note (and it isn't in the trash)
  db.get('SELECT * FROM notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [id, req.session.userId], (err, note) => {
    if (err || !note) {
      return res.status(404).json({ error: 'Anteckning hittades inte' });
    }

    // Can't share with yourself
    if (userId === req.session.userId) {
      return res.status(400).json({ error: 'Du kan inte dela med dig själv' });
    }

    // Check that target user exists
    db.get('SELECT id, username FROM users WHERE id = ?', [userId], (err, targetUser) => {
      if (err || !targetUser) {
        return res.status(404).json({ error: 'Användare hittades inte' });
      }

      // Check if share already exists (to differentiate between new share and permission update)
      db.get(
        'SELECT * FROM shares WHERE note_id = ? AND shared_with_user_id = ?',
        [id, userId],
        (err, existingShare) => {
          if (err) {
            logger.error('Check existing share error:', err);
            return res.status(500).json({ error: 'Kunde inte kontrollera befintlig delning' });
          }

          const isNewShare = !existingShare;
          const isPermissionChange = existingShare && existingShare.permission !== validatedPermission;

          // Create or update share. An upsert (not INSERT OR REPLACE) so a
          // permission change keeps the recipient's own is_pinned on the row.
          db.run(
            `INSERT INTO shares (note_id, shared_by_user_id, shared_with_user_id, permission)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(note_id, shared_with_user_id) DO UPDATE SET permission = excluded.permission`,
            [id, req.session.userId, userId, validatedPermission],
            function(err) {
              if (err) {
                logger.error('Share note error:', err);
                return res.status(500).json({ error: 'Kunde inte dela anteckning' });
              }

              // Parse note data for WebSocket
              const noteData = parseNoteRow({ ...note });

              if (isNewShare) {
                // Notify target user about new share (the sharer's avatar colour
                // is not kept in the session, so read it from the users table)
                db.get('SELECT avatar_color FROM users WHERE id = ?', [req.session.userId], (colorErr, sharer) => {
                  broadcastToUser(userId, {
                    type: 'note_shared',
                    note: {
                      ...noteData,
                      owner_username: req.session.username,
                      owner_avatar_color: (sharer && sharer.avatar_color) || '#1a73e8',
                      permission: validatedPermission,
                      isShared: true
                    }
                  });
                });

                // Notify owner that share count changed
                broadcastToUser(req.session.userId, {
                  type: 'share_count_updated',
                  noteId: parseInt(id)
                });
              } else if (isPermissionChange) {
                // Notify target user about permission change
                broadcastToUser(userId, {
                  type: 'permission_changed',
                  noteId: parseInt(id),
                  permission: validatedPermission
                });
              }

              res.json({
                message: isNewShare ? `Delad med ${targetUser.username}` : 'Behörighet uppdaterad',
                sharedWith: targetUser,
                isNew: isNewShare
              });
            }
          );
        }
      );
    });
  });
});

app.delete('/api/notes/:noteId/share/:userId', requireAuth, apiLimiter, csrfProtection, (req, res) => {
  const { noteId, userId } = req.params;

  // Check that user owns the note
  db.get('SELECT * FROM notes WHERE id = ? AND user_id = ?', [noteId, req.session.userId], (err, note) => {
    if (err || !note) {
      return res.status(404).json({ error: 'Anteckning hittades inte' });
    }

    db.run(
      'DELETE FROM shares WHERE note_id = ? AND shared_with_user_id = ?',
      [noteId, userId],
      function(err) {
        if (err) {
          logger.error('Unshare note error:', err);
          return res.status(500).json({ error: 'Kunde inte ta bort delning' });
        }

        // Notify target user that share was removed
        broadcastToUser(parseInt(userId), {
          type: 'note_unshared',
          noteId: parseInt(noteId)
        });

        // Notify owner that share count changed
        broadcastToUser(req.session.userId, {
          type: 'share_count_updated',
          noteId: parseInt(noteId)
        });

        res.json({ message: 'Delning borttagen' });
      }
    );
  });
});

// Dismiss a share (for recipient to remove from their view)
app.delete('/api/notes/:noteId/dismiss-share', requireAuth, apiLimiter, csrfProtection, (req, res) => {
  const { noteId } = req.params;

  // Check that this note is actually shared with the user
  db.get(
    'SELECT * FROM shares WHERE note_id = ? AND shared_with_user_id = ?',
    [noteId, req.session.userId],
    (err, share) => {
      if (err || !share) {
        return res.status(404).json({ error: 'Delning hittades inte' });
      }

      db.run(
        'DELETE FROM shares WHERE note_id = ? AND shared_with_user_id = ?',
        [noteId, req.session.userId],
        function(err) {
          if (err) {
            logger.error('Dismiss share error:', err);
            return res.status(500).json({ error: 'Kunde inte ta bort delning' });
          }

          // Notify the owner that share count changed
          broadcastToUser(share.shared_by_user_id, {
            type: 'share_count_updated',
            noteId: parseInt(noteId)
          });

          res.json({ message: 'Delning borttagen från din vy' });
        }
      );
    }
  );
});

app.get('/api/notes/:id/shares', requireAuth, apiLimiter, (req, res) => {
  const { id } = req.params;

  // Check that user owns the note
  db.get('SELECT * FROM notes WHERE id = ? AND user_id = ?', [id, req.session.userId], (err, note) => {
    if (err || !note) {
      return res.status(404).json({ error: 'Anteckning hittades inte' });
    }

    db.all(
      `SELECT shares.*, users.username, users.avatar_color
       FROM shares
       JOIN users ON shares.shared_with_user_id = users.id
       WHERE shares.note_id = ?`,
      [id],
      (err, shares) => {
        if (err) {
          logger.error('Get shares error:', err);
          return res.status(500).json({ error: 'Kunde inte hämta delningar' });
        }
        res.json(shares);
      }
    );
  });
});

// ===== IMPORT ROUTES =====

const upload = multer({
  dest: path.join(DATA_DIR, 'uploads'),
  limits: {
    fileSize: 500 * 1024 * 1024 // 500MB max
  },
  fileFilter: (req, file, cb) => {
    // Server-side validation
    if (file.mimetype === 'application/zip' || file.originalname.endsWith('.zip')) {
      cb(null, true);
    } else {
      cb(new UploadRejectedError('Endast ZIP-filer är tillåtna'));
    }
  }
});

const uploadsDir = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });
fs.mkdirSync(NOTE_IMAGES_DIR, { recursive: true }); // imports share the regular note image directory

// csrfProtection runs before multer: the token travels in the CSRF-Token header,
// so it is verified before the (potentially huge) multipart body is consumed.
app.post('/api/import/keep', requireAuth, importLimiter, csrfProtection, upload.single('zipfile'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Ingen fil uppladdad' });
  }

  const zipPath = req.file.path;
  const extractPath = path.join(uploadsDir, `extract_${Date.now()}_${req.session.userId}_${crypto.randomBytes(4).toString('hex')}`);

  // Anything that can fail on bad user input (unzip, manifest, Keep parsing)
  // happens before the transaction opens and is answered with a 4xx.
  class ImportInputError extends Error {}

  try {
    logger.info('Extracting zip file...');
    let zip;
    try {
      zip = new AdmZip(zipPath);
    } catch (e) {
      throw new ImportInputError('Filen är inte ett giltigt ZIP-arkiv.');
    }

    // Guard against zip bombs: refuse to extract if the total uncompressed size
    // exceeds the cap (a small compressed archive can expand to many GB and fill
    // the disk). adm-zip already blocks path traversal (zip-slip) on extract.
    const MAX_UNCOMPRESSED_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
    const totalUncompressed = zip.getEntries().reduce((sum, e) => sum + (e.header.size || 0), 0);
    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
      throw new ImportInputError('Arkivet är för stort när det packas upp.');
    }

    // Async extraction so a large Takeout archive doesn't block the event loop
    // (and every other user's requests) for the duration of the unzip.
    await new Promise((resolve, reject) => {
      zip.extractAllToAsync(extractPath, true, false, (err) => err ? reject(err) : resolve());
    });

    // The same upload endpoint accepts two archive kinds: a Google Takeout
    // export (Takeout/Keep/*.json) and a kreep backup made by /api/backup/export
    // (manifest.json at the root, or one folder down if the user zipped the
    // extracted folder). Detect which one it is.
    const backupRoot = await findBackupRoot(extractPath);
    let imported = 0;
    let failed = 0;
    let stats;
    let keepParsed = null;

    // Validate and parse everything that can throw on bad input BEFORE the
    // transaction, so a bad archive never touches the database.
    if (backupRoot) {
      try {
        await new BackupParser(backupRoot, req.session.userId, null, DATA_DIR).validateBackup();
      } catch (e) {
        throw new ImportInputError(e.message);
      }
    } else {
      logger.info('Parsing Google Keep data...');
      try {
        keepParsed = await new KeepImportParser(extractPath, req.session.userId, NOTE_IMAGES_DIR).parse();
      } catch (e) {
        throw new ImportInputError(e.message);
      }
    }

    // One transaction for the whole batch: without it every INSERT is its own
    // fsync'd commit, which makes a few thousand notes take minutes instead
    // of seconds. A failing note is skipped, not rolled back, so a partially
    // valid export still imports what it can. The transaction runs on its own
    // connection (the shared one would pull other users' concurrent writes into
    // it) and imports are serialised so two never overlap.
    await runExclusiveImport(async () => {
      const conn = new sqlite3.Database(db.dbPath);
      try {
        conn.configure('busyTimeout', 5000);
        await connRun(conn, 'PRAGMA foreign_keys = ON');
        await connRun(conn, 'BEGIN IMMEDIATE');
        try {
          if (backupRoot) {
            logger.info('Restoring kreep backup...');
            const restorer = new BackupParser(backupRoot, req.session.userId, conn, DATA_DIR);
            const result = await restorer.parse();
            imported = result.stats.importedNotes;
            failed = result.stats.skippedNotes;
            // Same shape as the Keep import so the UI can show it unchanged.
            stats = {
              source: 'kreep-backup',
              totalNotes: result.stats.totalNotes,
              importedNotes: result.stats.importedNotes,
              skippedNotes: result.stats.skippedNotes,
              checklistNotes: 0,
              attachments: result.stats.importedImages,
              missingAttachments: Math.max(0, result.stats.totalImages - result.stats.importedImages),
              shares: result.stats.importedShares,
              errors: result.stats.errors
            };
          } else {
            const parsed = keepParsed;
            stats = parsed.stats;
            stats.source = 'google-keep';
            logger.info(`Importing ${parsed.notes.length} notes...`);
            for (const note of parsed.notes) {
              try {
                await importNote(note, conn);
                imported++;
              } catch (error) {
                failed++;
                logger.error('Import note error:', error);
                stats.errors.push({
                  note: note.title || note.source_file,
                  error: error.message
                });
              }
            }
          }
          await connRun(conn, 'COMMIT');
        } catch (error) {
          await connRun(conn, 'ROLLBACK').catch(() => {});
          throw error;
        }
      } finally {
        await new Promise((resolve) => conn.close(() => resolve()));
      }
    });

    // Clean up
    try { await fsp.unlink(zipPath); } catch (e) { /* file may already be gone */ }
    await fsp.rm(extractPath, { recursive: true, force: true });

    res.json({
      success: true,
      imported,
      failed,
      stats
    });

  } catch (error) {
    logger.error('Import error:', error);

    // Clean up on error
    try {
      try { await fsp.unlink(zipPath); } catch (e) { /* file may already be gone */ }
      await fsp.rm(extractPath, { recursive: true, force: true });
    } catch (cleanupError) {
      logger.error('Cleanup error:', cleanupError);
    }

    if (error instanceof ImportInputError) {
      return res.status(400).json({
        error: 'Import misslyckades',
        message: error.message
      });
    }
    res.status(500).json({
      error: 'Import misslyckades',
      message: 'Ett fel uppstod vid import. Kontrollera att filen är en giltig Google Takeout export.'
    });
  }
});

// Locate a kreep backup inside an extracted archive: manifest.json either at the
// root or in exactly one subfolder. Returns the folder path, or null if the
// archive isn't a kreep backup.
async function findBackupRoot(extractPath) {
  const hasManifest = (dir) => fsp.access(path.join(dir, 'manifest.json')).then(() => true, () => false);
  if (await hasManifest(extractPath)) return extractPath;
  let entries = [];
  try { entries = await fsp.readdir(extractPath, { withFileTypes: true }); } catch (e) { return null; }
  for (const entry of entries) {
    if (entry.isDirectory() && await hasManifest(path.join(extractPath, entry.name))) {
      return path.join(extractPath, entry.name);
    }
  }
  return null;
}

function connRun(conn, sql, params = []) {
  return new Promise((resolve, reject) => {
    conn.run(sql, params, function (err) { err ? reject(err) : resolve(this); });
  });
}

// Imports run one at a time: each holds a write transaction on its own
// connection, and a second one would only sit waiting on the lock.
let importQueue = Promise.resolve();
function runExclusiveImport(fn) {
  const result = importQueue.then(fn);
  importQueue = result.catch(() => {});
  return result;
}

function importNote(note, conn = db) {
  return new Promise((resolve, reject) => {
    const checklistData = note.is_checklist && note.checklist_items
      ? JSON.stringify(note.checklist_items)
      : null;

    // Convert attachments to images array (just the filenames)
    const imagesData = note.attachments && note.attachments.length > 0
      ? JSON.stringify(note.attachments.map(att => att.stored_filename))
      : null;

    conn.run(
      `INSERT INTO notes (user_id, title, content, color, is_checklist, checklist_items, is_archived, is_pinned, images, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        note.user_id,
        note.title,
        note.content,
        note.color,
        note.is_checklist,
        checklistData,
        note.is_archived,
        note.is_pinned ? 1 : 0,
        imagesData,
        note.created_at,
        note.updated_at
      ],
      function(err) {
        if (err) {
          reject(err);
        } else {
          resolve(this.lastID);
        }
      }
    );
  });
}

// ===== EXPORT ENDPOINT =====

app.get('/api/backup/export', requireAuth, async (req, res) => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
  const outputFilename = `kreep-backup-${timestamp}.zip`;
  const outputPath = path.join(uploadsDir, outputFilename);

  try {
    logger.info('Generating backup for user:', req.session.userId);

    const generator = new BackupGenerator(req.session.userId, db, DATA_DIR, outputPath);
    const result = await generator.generate();

    if (!result.success) {
      throw new Error('Backup generation failed');
    }

    logger.info('Backup generated:', result.stats);

    // Send file
    res.download(outputPath, outputFilename, async (err) => {
      // Clean up file after sending
      try {
        await fsp.unlink(outputPath);
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') {
          logger.error('Failed to cleanup backup file:', cleanupError);
        }
      }

      if (err) {
        logger.error('Error sending backup:', err);
      }
    });

  } catch (error) {
    logger.error('Export error:', error);

    // Clean up on error
    try {
      await fsp.unlink(outputPath);
    } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') {
        logger.error('Cleanup error:', cleanupError);
      }
    }

    res.status(500).json({
      error: 'Export misslyckades',
      message: 'Ett fel uppstod vid export av backup.'
    });
  }
});

// ===== ERROR HANDLING =====

app.use((err, req, res, next) => {
  logger.error('Error:', err);

  if (err.code === 'EBADCSRFTOKEN') {
    return res.status(403).json({ error: 'Ogiltig förfrågan. Ladda om sidan och försök igen.' });
  }

  if (err instanceof UploadRejectedError) {
    return res.status(400).json({ error: err.message });
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Filen är för stor' });
    }
    return res.status(400).json({ error: 'Filuppladdning misslyckades' });
  }

  // Don't leak error details in production
  const message = process.env.NODE_ENV === 'production'
    ? 'Ett fel uppstod'
    : err.message;

  res.status(500).json({ error: message });
});

// ===== STARTUP & SHUTDOWN =====

// Graceful shutdown on SIGTERM/SIGINT (docker stop, systemctl stop, Ctrl-C):
// stop accepting connections, close WebSockets, finish the SQLite handles and
// exit. Without this, node as PID 1 in a container ignores SIGTERM and docker
// kills it after 10 s, mid-write if unlucky.
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received, shutting down...`);

  // Hard deadline in case a request/handle refuses to close.
  const deadline = setTimeout(() => {
    logger.warn('Shutdown timed out, exiting');
    process.exit(1);
  }, 8000);
  deadline.unref();

  clearInterval(heartbeatInterval);
  if (maintenanceInterval) clearInterval(maintenanceInterval);
  wss.clients.forEach((ws) => { try { ws.close(1001, 'Server shutting down'); } catch (e) { /* ignore */ } });

  server.close(() => {
    const closeSessions = sessionStore.db
      ? new Promise((resolve) => sessionStore.db.close(() => resolve()))
      : Promise.resolve();
    closeSessions.then(() => {
      db.close((err) => {
        if (err) logger.error('Error closing database:', err);
        logger.info('Shutdown complete');
        process.exit(0);
      });
    });
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

let maintenanceInterval = null;

// Start serving only once the schema is in place (see database.js).
db.ready.catch((err) => {
  logger.error('Database initialization failed:', err);
  process.exit(1);
}).then(() => server.listen(PORT, () => {
  logger.info(`Keep Clone running on http://localhost:${PORT}`);
  logger.info(`HTTPS mode: ${isHttps ? 'ENABLED (HSTS active)' : 'DISABLED (HTTP mode)'}`);
  logger.info('Security features enabled:');
  logger.info('  - Helmet security headers');
  logger.info('  - CSRF protection');
  logger.info('  - Rate limiting');
  logger.info('  - Secure WebSocket authentication');
  logger.info('  - Input sanitization');
  logger.info('  - Path traversal protection');
  if (!BASE_URL) {
    logger.warn('BASE_URL is not set: password-reset links will be built from the request Host header. ' +
      'Set BASE_URL (e.g. http://192.168.1.10:3000) in .env if password reset by e-mail is enabled.');
  }

  // Maintenance sweeps: reclaim orphaned images, purge trashed images and
  // expired trashed notes. Run at startup and hourly thereafter.
  const runMaintenance = () => {
    cleanupOrphanImages().catch(e => logger.error('Orphan image sweep failed:', e));
    purgeTrashedImages().catch(e => logger.error('Trash purge failed:', e));
    purgeDeletedNotes().catch(e => logger.error('Note purge failed:', e));
  };
  runMaintenance();
  maintenanceInterval = setInterval(runMaintenance, ORPHAN_GRACE_MS);
}));
