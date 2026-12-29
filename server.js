/**
 * CaseDemo server — auth, inventory, feed, admin panel
 * Local:  npm start  →  http://localhost:3000
 * Admin:  /admin  password from ADMIN_PASSWORD (default admin123)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || ROOT;
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const LOGS_FILE = path.join(DATA_DIR, 'logs.json');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

try {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
} catch (e) {
  console.warn('Could not create DATA_DIR:', e.message);
}

function loadUsers() {
  try {
    return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function saveUsers(users) {
  const tmp = USERS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(users, null, 2), 'utf8');
  fs.renameSync(tmp, USERS_FILE);
}

function loadLogs() {
  try {
    return JSON.parse(fs.readFileSync(LOGS_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function saveLogs(logs) {
  const tmp = LOGS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(logs.slice(0, 500), null, 2), 'utf8');
  fs.renameSync(tmp, LOGS_FILE);
}

function addLog(entry) {
  const logs = loadLogs();
  logs.unshift({
    id: crypto.randomBytes(6).toString('hex'),
    ts: Date.now(),
    ...entry,
  });
  if (logs.length > 500) logs.length = 500;
  saveLogs(logs);
  return logs[0];
}

function hashPass(pass, salt) {
  return crypto.createHash('sha256').update(String(pass) + salt).digest('hex');
}

function makeToken() {
  return crypto.randomBytes(24).toString('hex');
}

const tokens = Object.create(null);
const adminTokens = Object.create(null);

const dropFeed = [];
const MAX_FEED = 50;

// ---------- Jackpot roulette ----------
let jackpot = {
  id: 1,
  status: 'waiting', // waiting | countdown | spinning | result
  players: [],
  totalValue: 0,
  countdownEndsAt: null,
  spinEndsAt: null,
  resultUntil: null,
  winner: null,
  winRoll: null,
};

function jackpotPublic() {
  const total = jackpot.totalValue || 0;
  return {
    id: jackpot.id,
    status: jackpot.status,
    totalValue: total,
    countdownEndsAt: jackpot.countdownEndsAt,
    spinEndsAt: jackpot.spinEndsAt,
    resultUntil: jackpot.resultUntil,
    winner: jackpot.winner,
    winRoll: jackpot.winRoll,
    players: jackpot.players.map((p) => ({
      login: p.login,
      avatar: p.avatar || '',
      displayName: p.displayName || p.login,
      value: p.value,
      chance: total > 0 ? Math.round((p.value / total) * 10000) / 100 : 0,
      items: p.items,
      itemCount: p.items.length,
    })),
  };
}

function jackpotFindPlayer(login) {
  return jackpot.players.find((p) => p.login === login);
}

function jackpotStartCountdown() {
  if (jackpot.status !== 'waiting') return;
  if (jackpot.players.length < 2) return;
  jackpot.status = 'countdown';
  jackpot.countdownEndsAt = Date.now() + 20000;
  console.log('[jackpot] countdown started, players:', jackpot.players.length);
}

function jackpotPickWinner() {
  const total = jackpot.totalValue;
  if (total <= 0 || !jackpot.players.length) return null;
  const roll = Math.random() * total;
  jackpot.winRoll = roll;
  let acc = 0;
  for (const p of jackpot.players) {
    acc += p.value;
    if (roll <= acc) return p.login;
  }
  return jackpot.players[jackpot.players.length - 1].login;
}

function jackpotBeginSpin() {
  if (jackpot.status !== 'countdown') return;
  if (jackpot.players.length < 2) {
    jackpot.status = 'waiting';
    jackpot.countdownEndsAt = null;
    return;
  }
  const winLogin = jackpotPickWinner();
  jackpot.winner = winLogin;
  jackpot.status = 'spinning';
  jackpot.spinEndsAt = Date.now() + 8000;
  jackpot.countdownEndsAt = null;
  console.log('[jackpot] spinning, winner will be', winLogin);
}

function jackpotFinish() {
  if (jackpot.status !== 'spinning') return;
  const winLogin = jackpot.winner;
  const allItems = [];
  jackpot.players.forEach((p) => {
    p.items.forEach((it) => allItems.push({ ...it }));
  });

  const users = loadUsers();
  if (winLogin && users[winLogin]) {
    if (!Array.isArray(users[winLogin].inventory)) users[winLogin].inventory = [];
    allItems.forEach((it) => {
      users[winLogin].inventory.push({
        ...it,
        id: 'inv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
        fromCase: 'Джекпот #' + jackpot.id,
        openedAt: Date.now(),
      });
    });
    users[winLogin].updatedAt = Date.now();
    saveUsers(users);
    addLog({
      type: 'jackpot',
      user: winLogin,
      detail: 'Выигрыш джекпота #' + jackpot.id + ' · предметов: ' + allItems.length,
      price: jackpot.totalValue,
    });
  }

  jackpot.status = 'result';
  jackpot.resultUntil = Date.now() + 6000;
  jackpot.spinEndsAt = null;
  console.log('[jackpot] result', winLogin, 'items', allItems.length);
}

function jackpotReset() {
  jackpot = {
    id: jackpot.id + 1,
    status: 'waiting',
    players: [],
    totalValue: 0,
    countdownEndsAt: null,
    spinEndsAt: null,
    resultUntil: null,
    winner: null,
    winRoll: null,
  };
  console.log('[jackpot] new round', jackpot.id);
}

function jackpotTick() {
  const now = Date.now();
  if (jackpot.status === 'countdown' && jackpot.countdownEndsAt && now >= jackpot.countdownEndsAt) {
    jackpotBeginSpin();
  } else if (jackpot.status === 'spinning' && jackpot.spinEndsAt && now >= jackpot.spinEndsAt) {
    jackpotFinish();
  } else if (jackpot.status === 'result' && jackpot.resultUntil && now >= jackpot.resultUntil) {
    jackpotReset();
  }
}

setInterval(jackpotTick, 400);


function pushDrop(entry) {
  dropFeed.unshift(entry);
  if (dropFeed.length > MAX_FEED) dropFeed.length = MAX_FEED;
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 2e6) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function getLoginFromAuth(req) {
  const h = req.headers.authorization || '';
  const token = h.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  return tokens[token] || null;
}

function getAdminToken(req) {
  return (req.headers['x-admin-token'] || '').trim() || null;
}

function isAdmin(req) {
  const t = getAdminToken(req);
  return t && adminTokens[t];
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.md': 'text/plain; charset=utf-8',
};

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    });
    return res.end();
  }

  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = url.pathname;

  try {
    if (pathname === '/api/feed' && req.method === 'GET') {
      return json(res, 200, { items: dropFeed.slice(0, 30) });
    }

    if (pathname === '/api/feed' && req.method === 'POST') {
      const body = await parseBody(req);
      if (body && body.name) {
        const entry = {
          user: String(body.user || 'player').slice(0, 24),
          name: String(body.name).slice(0, 120),
          short: String(body.short || body.name).slice(0, 80),
          price: Number(body.price) || 0,
          rarity: String(body.rarity || 'blue').slice(0, 16),
          caseName: String(body.caseName || '').slice(0, 60),
          ts: Date.now(),
        };
        pushDrop(entry);
        addLog({
          type: 'drop',
          user: entry.user,
          detail: entry.short || entry.name,
          price: entry.price,
          caseName: entry.caseName,
        });
      }
      return json(res, 200, { ok: true });
    }

    if (pathname === '/api/status' && req.method === 'GET') {
      return json(res, 200, { ok: true, server: true, time: Date.now() });
    }

    if (pathname === '/api/register' && req.method === 'POST') {
      const body = await parseBody(req);
      const name = String(body.login || '').trim();
      const password = String(body.pass || '');
      if (name.length < 2 || password.length < 3) {
        return json(res, 400, { error: 'Логин (мин. 2) и пароль (мин. 3) обязательны' });
      }
      if (!/^[a-zA-Z0-9_\-.а-яА-ЯёЁ]+$/.test(name)) {
        return json(res, 400, { error: 'Логин: только буквы, цифры, _ - .' });
      }
      const users = loadUsers();
      if (users[name]) {
        return json(res, 400, { error: 'Логин уже занят' });
      }
      const salt = crypto.randomBytes(8).toString('hex');
      users[name] = {
        login: name,
        salt,
        passHash: hashPass(password, salt),
        balance: 1000,
        inventory: [],
        createdAt: Date.now(),
      };
      saveUsers(users);
      const token = makeToken();
      tokens[token] = name;
      addLog({ type: 'register', user: name, detail: 'Регистрация' });
      console.log('[register]', name);
      return json(res, 200, {
        token,
        user: { login: name, balance: 1000, inventory: [], avatar: '', displayName: name },
      });
    }

    if (pathname === '/api/login' && req.method === 'POST') {
      const body = await parseBody(req);
      const name = String(body.login || '').trim();
      const password = String(body.pass || '');
      const users = loadUsers();
      const u = users[name];
      if (!u || u.passHash !== hashPass(password, u.salt)) {
        return json(res, 401, { error: 'Неверный логин или пароль' });
      }
      const token = makeToken();
      tokens[token] = name;
      addLog({ type: 'login', user: name, detail: 'Вход' });
      console.log('[login]', name);
      return json(res, 200, {
        token,
        user: {
          login: u.login,
          balance: u.balance,
          inventory: u.inventory || [],
          avatar: u.avatar || '',
          displayName: u.displayName || u.login,
        },
      });
    }

    if (pathname === '/api/me' && req.method === 'GET') {
      const login = getLoginFromAuth(req);
      if (!login) return json(res, 401, { error: 'not authorized' });
      const u = loadUsers()[login];
      if (!u) return json(res, 401, { error: 'user not found' });
      return json(res, 200, {
        user: {
          login: u.login,
          balance: u.balance,
          inventory: u.inventory || [],
          avatar: u.avatar || '',
          displayName: u.displayName || u.login,
        },
      });
    }

    if (pathname === '/api/sync' && req.method === 'POST') {
      const login = getLoginFromAuth(req);
      if (!login) return json(res, 401, { error: 'not authorized' });
      const body = await parseBody(req);
      const users = loadUsers();
      if (!users[login]) return json(res, 401, { error: 'user not found' });
      if (typeof body.balance === 'number' && body.balance >= 0 && body.balance < 1e12) {
        users[login].balance = Math.round(body.balance);
      }
      if (Array.isArray(body.inventory) && body.inventory.length < 5000) {
        users[login].inventory = body.inventory;
      }
      if (typeof body.avatar === 'string' && body.avatar.length < 400000) {
        // data URL or https URL
        const a = body.avatar.trim();
        if (a.startsWith('data:image/') || a.startsWith('https://') || a.startsWith('http://') || a === '') {
          users[login].avatar = a;
        }
      }
      if (typeof body.displayName === 'string' && body.displayName.length <= 32) {
        users[login].displayName = body.displayName.trim().slice(0, 32);
      }
      users[login].updatedAt = Date.now();
      saveUsers(users);
      return json(res, 200, { ok: true, avatar: users[login].avatar || '', displayName: users[login].displayName || '' });
    }

    // ---------- Admin ----------
    
    if (pathname === '/api/jackpot' && req.method === 'GET') {
      jackpotTick();
      return json(res, 200, { jackpot: jackpotPublic() });
    }

    if (pathname === '/api/jackpot/join' && req.method === 'POST') {
      jackpotTick();
      const login = getLoginFromAuth(req);
      if (!login) return json(res, 401, { error: 'Войдите в аккаунт' });
      if (jackpot.status === 'spinning' || jackpot.status === 'result') {
        return json(res, 400, { error: 'Раунд уже идёт, подождите следующий' });
      }
      const body = await parseBody(req);
      const itemIds = Array.isArray(body.itemIds) ? body.itemIds : [];
      if (!itemIds.length) return json(res, 400, { error: 'Выберите предметы из инвентаря' });
      if (itemIds.length > 20) return json(res, 400, { error: 'Максимум 20 предметов за раз' });

      const users = loadUsers();
      const u = users[login];
      if (!u) return json(res, 401, { error: 'user not found' });
      const inv = Array.isArray(u.inventory) ? u.inventory : [];

      // If already in game, can only add during waiting/countdown
      let player = jackpotFindPlayer(login);
      const selected = [];
      const used = new Set();
      for (const id of itemIds) {
        if (used.has(id)) continue;
        used.add(id);
        const it = inv.find((x) => x.id === id);
        if (!it) return json(res, 400, { error: 'Предмет не найден в инвентаре: ' + id });
        selected.push({ ...it });
      }
      if (!selected.length) return json(res, 400, { error: 'Нет валидных предметов' });

      // Remove from inventory
      const removeSet = new Set(selected.map((x) => x.id));
      u.inventory = inv.filter((x) => !removeSet.has(x.id));
      u.updatedAt = Date.now();
      saveUsers(users);

      const addValue = selected.reduce((s, it) => s + (Number(it.price) || 0), 0);
      if (player) {
        player.items = player.items.concat(selected);
        player.value += addValue;
        player.avatar = u.avatar || player.avatar;
        player.displayName = u.displayName || login;
      } else {
        jackpot.players.push({
          login,
          avatar: u.avatar || '',
          displayName: u.displayName || login,
          items: selected,
          value: addValue,
        });
      }
      jackpot.totalValue = jackpot.players.reduce((s, p) => s + p.value, 0);

      addLog({
        type: 'jackpot',
        user: login,
        detail: 'Ставка в джекпот #' + jackpot.id + ' · ' + selected.length + ' шт.',
        price: addValue,
      });

      if (jackpot.status === 'waiting' && jackpot.players.length >= 2) {
        jackpotStartCountdown();
      }

      return json(res, 200, {
        jackpot: jackpotPublic(),
        inventory: u.inventory,
        balance: u.balance,
      });
    }

    if (pathname === '/api/jackpot/leave' && req.method === 'POST') {
      jackpotTick();
      const login = getLoginFromAuth(req);
      if (!login) return json(res, 401, { error: 'Войдите в аккаунт' });
      if (jackpot.status !== 'waiting') {
        return json(res, 400, { error: 'Выйти можно только до старта таймера' });
      }
      const idx = jackpot.players.findIndex((p) => p.login === login);
      if (idx < 0) return json(res, 400, { error: 'Вы не в игре' });
      const player = jackpot.players[idx];
      const users = loadUsers();
      if (users[login]) {
        if (!Array.isArray(users[login].inventory)) users[login].inventory = [];
        player.items.forEach((it) => users[login].inventory.push(it));
        users[login].updatedAt = Date.now();
        saveUsers(users);
      }
      jackpot.players.splice(idx, 1);
      jackpot.totalValue = jackpot.players.reduce((s, p) => s + p.value, 0);
      return json(res, 200, {
        jackpot: jackpotPublic(),
        inventory: users[login] ? users[login].inventory : [],
      });
    }


    if (pathname === '/api/admin/login' && req.method === 'POST') {
      const body = await parseBody(req);
      if (String(body.password || '') !== ADMIN_PASSWORD) {
        return json(res, 401, { error: 'Неверный пароль администратора' });
      }
      const token = makeToken();
      adminTokens[token] = true;
      addLog({ type: 'admin', user: 'admin', detail: 'Вход в админ-панель' });
      return json(res, 200, { token });
    }

    if (pathname === '/api/admin/users' && req.method === 'GET') {
      if (!isAdmin(req)) return json(res, 401, { error: 'admin required' });
      const users = loadUsers();
      const list = Object.values(users).map((u) => ({
        login: u.login,
        balance: u.balance,
        inventoryCount: (u.inventory || []).length,
        inventory: (u.inventory || []).map((it) => ({
          name: it.name,
          short: it.short || it.name,
          price: it.price,
          rarity: it.rarity,
          fromCase: it.fromCase,
          openedAt: it.openedAt,
          image: it.image,
        })),
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
      }));
      list.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
      return json(res, 200, { users: list });
    }

    
    if (pathname === '/api/admin/balance' && req.method === 'POST') {
      if (!isAdmin(req)) return json(res, 401, { error: 'admin required' });
      const body = await parseBody(req);
      const login = String(body.login || '').trim();
      const amount = Number(body.amount);
      const mode = String(body.mode || 'add'); // add | set
      if (!login) return json(res, 400, { error: 'Укажите логин' });
      if (!Number.isFinite(amount) || amount < 0 || amount > 1e12) {
        return json(res, 400, { error: 'Некорректная сумма' });
      }
      const users = loadUsers();
      if (!users[login]) return json(res, 404, { error: 'Пользователь не найден' });
      const prev = users[login].balance || 0;
      if (mode === 'set') {
        users[login].balance = Math.round(amount);
      } else {
        users[login].balance = Math.round(prev + amount);
      }
      users[login].updatedAt = Date.now();
      saveUsers(users);
      addLog({
        type: 'balance',
        user: login,
        detail: mode === 'set'
          ? ('Баланс установлен: ' + users[login].balance)
          : ('+' + Math.round(amount) + ' (было ' + prev + ')'),
        price: users[login].balance,
      });
      return json(res, 200, {
        ok: true,
        login,
        balance: users[login].balance,
        previous: prev,
      });
    }

    if (pathname === '/api/admin/logs' && req.method === 'GET') {
      if (!isAdmin(req)) return json(res, 401, { error: 'admin required' });
      const logs = loadLogs();
      return json(res, 200, { logs: logs.slice(0, 200) });
    }
  } catch (e) {
    console.error('[api error]', e.message);
    return json(res, 500, { error: 'Server error' });
  }

  let rel = pathname === '/' ? '/index.html' : pathname;
  if (pathname === '/admin') rel = '/admin.html';
  if (rel.includes('..')) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  const filePath = path.join(ROOT, rel);
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('  CaseDemo server running');
  console.log('  → http://localhost:' + PORT);
  console.log('  Admin → http://localhost:' + PORT + '/admin');
  console.log('  Admin password:', ADMIN_PASSWORD === 'admin123' ? 'admin123 (change via ADMIN_PASSWORD)' : '(custom)');
  console.log('  Users file:', USERS_FILE);
  console.log('');
});
