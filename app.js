/* CaseDemo — CS2 cases with real market.csgo.com prices & images */

(function () {
  'use strict';

  const state = {
    user: null,
    token: null,
    serverOnline: false,
    currentCase: null,
    filter: 'all',
    upgradeFrom: null,
    upgradeTo: null,
    isOpening: false,
    isUpgrading: false,
  };

  const STORAGE_USERS = 'casedemo_users';
  const STORAGE_SESSION = 'casedemo_session';
  const STORAGE_TOKEN = 'casedemo_token';

  async function checkServer() {
    try {
      const r = await fetch('/api/status', { signal: AbortSignal.timeout(1500) });
      state.serverOnline = r.ok;
    } catch {
      state.serverOnline = false;
    }
    updateServerBadge();
    return state.serverOnline;
  }

  function updateServerBadge() {
    let el = document.getElementById('serverBadge');
    if (!el) {
      const logo = document.querySelector('.logo');
      if (logo) {
        el = document.createElement('span');
        el.id = 'serverBadge';
        logo.after(el);
      }
    }
    if (!el) return;
    el.className = 'server-badge' + (state.serverOnline ? '' : ' offline');
    el.textContent = state.serverOnline ? 'сервер' : 'локально';
    el.title = state.serverOnline
      ? 'Аккаунты синхронизируются через сервер'
      : 'Режим localStorage — данные только в этом браузере';
  }

  async function api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    const r = await fetch(path, { ...opts, headers });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Ошибка сервера');
    return data;
  }

  async function syncToServer() {
    if (!state.serverOnline || !state.token || !state.user) return;
    try {
      await api('/api/sync', {
        method: 'POST',
        body: JSON.stringify({ balance: state.user.balance, inventory: state.user.inventory }),
      });
    } catch (e) {
      console.warn('sync failed', e);
    }
  }

  function loadUsersLocal() {
    try { return JSON.parse(localStorage.getItem(STORAGE_USERS)) || {}; }
    catch { return {}; }
  }
  function saveUsersLocal(users) {
    localStorage.setItem(STORAGE_USERS, JSON.stringify(users));
  }
  function persistUser() {
    if (!state.user) return;
    if (state.serverOnline && state.token) {
      syncToServer();
      return;
    }
    const users = loadUsersLocal();
    users[state.user.login] = {
      login: state.user.login,
      pass: users[state.user.login]?.pass || '',
      balance: state.user.balance,
      inventory: state.user.inventory,
    };
    saveUsersLocal(users);
  }

  let authMode = 'login';

  function showAuthModal() {
    document.getElementById('authModal').classList.add('show');
    document.getElementById('authTitle').textContent = authMode === 'login' ? 'Вход' : 'Регистрация';
    document.getElementById('authSubmit').textContent = authMode === 'login' ? 'Войти' : 'Зарегистрироваться';
    document.getElementById('toggleAuthMode').textContent =
      authMode === 'login' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти';
  }
  function hideAuthModal() {
    document.getElementById('authModal').classList.remove('show');
    document.getElementById('authForm').reset();
  }

  async function doAuth(login, pass) {
    if (state.serverOnline) {
      try {
        const path = authMode === 'register' ? '/api/register' : '/api/login';
        const data = await api(path, { method: 'POST', body: JSON.stringify({ login, pass }) });
        state.token = data.token;
        state.user = data.user;
        localStorage.setItem(STORAGE_TOKEN, data.token);
        localStorage.setItem(STORAGE_SESSION, login);
        updateAuthUI();
        updateBalanceUI();
        hideAuthModal();
        toast(authMode === 'register' ? 'Аккаунт создан! +1000 ₽' : 'С возвращением, ' + login + '!', 'success');
        return true;
      } catch (e) {
        toast(e.message, 'error');
        return false;
      }
    }

    const users = loadUsersLocal();
    if (authMode === 'register') {
      if (users[login]) { toast('Такой логин уже занят', 'error'); return false; }
      users[login] = { login, pass, balance: 1000, inventory: [], avatar: '', displayName: login };
      saveUsersLocal(users);
      toast('Аккаунт создан! +1000 ₽ (локально)', 'success');
    } else {
      if (!users[login] || users[login].pass !== pass) {
        toast('Неверный логин или пароль', 'error');
        return false;
      }
    }
    state.user = {
      login: users[login].login,
      balance: users[login].balance,
      inventory: users[login].inventory || [],
      avatar: users[login].avatar || '',
      displayName: users[login].displayName || users[login].login,
    };
    localStorage.setItem(STORAGE_SESSION, login);
    updateAuthUI();
    updateBalanceUI();
    hideAuthModal();
    toast('Добро пожаловать, ' + login + '!', 'success');
    return true;
  }

  function logout() {
    state.user = null;
    state.token = null;
    localStorage.removeItem(STORAGE_SESSION);
    localStorage.removeItem(STORAGE_TOKEN);
    updateAuthUI();
    updateBalanceUI();
    renderInventory();
    renderUpgradeLists();
    toast('Вы вышли', 'success');
  }

  async function tryRestoreSession() {
    const token = localStorage.getItem(STORAGE_TOKEN);
    if (state.serverOnline && token) {
      state.token = token;
      try {
        const data = await api('/api/me');
        state.user = data.user;
        return;
      } catch {
        localStorage.removeItem(STORAGE_TOKEN);
        state.token = null;
      }
    }
    const login = localStorage.getItem(STORAGE_SESSION);
    if (!login) return;
    const users = loadUsersLocal();
    if (users[login]) {
      state.user = {
        login: users[login].login,
        balance: users[login].balance,
        inventory: users[login].inventory || [],
        avatar: users[login].avatar || '',
        displayName: users[login].displayName || users[login].login,
      };
    }
  }

  function updateAuthUI() {
    const area = document.getElementById('authArea');
    if (state.user) {
      var av = state.user.avatar
        ? '<img class="user-avatar" id="headerAvatar" src="' + esc(state.user.avatar) + '" alt="" />'
        : '<div class="user-avatar-fallback" id="headerAvatar">' + esc((state.user.displayName || state.user.login).charAt(0).toUpperCase()) + '</div>';
      area.innerHTML = '<div class="user-menu">' + av +
        '<span class="user-name" id="openProfileName">' + esc(state.user.displayName || state.user.login) + '</span>' +
        '<button class="btn btn-ghost btn-sm" id="logoutBtn">Выйти</button></div>';
      document.getElementById('logoutBtn').onclick = logout;
      var openProf = function () { openProfileModal(); };
      document.getElementById('headerAvatar').onclick = openProf;
      document.getElementById('openProfileName').onclick = openProf;
    } else {
      area.innerHTML = '<button class="btn btn-primary" id="loginBtn">Войти</button>';
      document.getElementById('loginBtn').onclick = function () { authMode = 'login'; showAuthModal(); };
    }
    const hint = document.getElementById('caseHint');
    if (hint) {
      hint.textContent = state.user
        ? (state.serverOnline ? 'Выигрыши сохраняются на сервере' : 'Выигрыши сохраняются в этом браузере')
        : 'Войдите, чтобы сохранять выигрыши';
    }
  }

  function updateBalanceUI() {
    document.getElementById('balanceValue').textContent = formatPrice(state.user ? state.user.balance : 0);
  }
  function addDemoBalance() {
    if (!state.user) { toast('Сначала войдите', 'error'); showAuthModal(); return; }
    state.user.balance += 500;
    persistUser();
    updateBalanceUI();
    toast('+500 ₽ демо-баланса', 'success');
  }

  function goPage(page) {
    document.querySelectorAll('.page').forEach(function (p) { p.classList.remove('active'); });
    document.querySelectorAll('.nav-link').forEach(function (l) { l.classList.remove('active'); });
    var pageEl = document.getElementById('page-' + page);
    if (pageEl) pageEl.classList.add('active');
    var nav = document.querySelector('.nav-link[data-page="' + page + '"]');
    if (nav) nav.classList.add('active');
    if (page === 'inventory') renderInventory();
    if (page === 'upgrade') { renderUpgradeLists(); resetUpgradeSlots(); }
    if (page === 'home') renderCases();
    if (page === 'jackpot') {
      startJackpotPoll();
      renderJackpotInventory();
      if (jpState.data) renderJackpot(jpState.data, null);
    } else {
      stopJackpotPoll();
    }
  }

  function renderCases() {
    var grid = document.getElementById('casesGrid');
    var list = CASES.filter(function (c) { return state.filter === 'all' || c.category === state.filter; });
    grid.innerHTML = list.map(function (c) {
      var top = c.items.slice().sort(function (a, b) { return b.price - a.price; })[0];
      var img = skinImg(top || {});
      return '<div class="case-card" data-id="' + c.id + '"><div class="case-card-img">' + img + '</div><div class="case-card-body"><div class="case-card-name">' + esc(c.name) + '</div><div class="case-card-meta"><span>' + c.items.length + ' предметов</span><span class="case-card-price">' + formatPrice(c.price) + '</span></div></div></div>';
    }).join('');
    grid.querySelectorAll('.case-card').forEach(function (card) {
      card.onclick = function () { openCasePage(card.dataset.id); };
    });
  }

  function openCasePage(id) {
    var c = CASES.find(function (x) { return x.id === id; });
    if (!c) return;
    state.currentCase = c;
    var top = c.items.slice().sort(function (a, b) { return b.price - a.price; })[0];
    document.getElementById('casePreview').innerHTML = skinImg(top || {});
    document.getElementById('caseTitle').textContent = c.name;
    document.getElementById('casePrice').textContent = formatPrice(c.price);
    document.getElementById('contentsList').innerHTML = c.items
      .slice()
      .sort(function (a, b) { return b.price - a.price; })
      .map(itemCardHtml)
      .join('');
    goPage('case');
  }

  function volumeClass(v) {
    if (v >= 100) return 'in-stock';
    if (v >= 20) return '';
    return 'low-stock';
  }
  function volumeLabel(v) {
    if (v >= 100) return v + ' на market.csgo';
    if (v >= 20) return v + ' лотов';
    return 'мало (' + v + ')';
  }

  function itemCardHtml(it) {
    var img = skinImg(it);
    var marketUrl = 'https://market.csgo.com/ru/?search=' + encodeURIComponent(it.short || it.name);
    return '<div class="item-card rarity-' + it.rarity + '">' + img +
      '<div class="item-name">' + esc(it.short || it.name) + '</div>' +
      '<div class="item-price">' + formatPrice(it.price) + '</div>' +
      '<div class="item-chance">' + it.chance + '%</div>' +
      '<div class="item-volume ' + volumeClass(it.volume || 0) + '">' + volumeLabel(it.volume || 0) + '</div>' +
      '<a class="market-link" href="' + marketUrl + '" target="_blank" rel="noopener" onclick="event.stopPropagation()">market.csgo.com</a></div>';
  }

  function itemWeight(it) {
    if (typeof it.weight === 'number') return it.weight;
    return (RARITY[it.rarity] && RARITY[it.rarity].weight) || 1;
  }
  function pickWeighted(items) {
    var total = items.reduce(function (s, it) { return s + itemWeight(it); }, 0);
    var r = Math.random() * total;
    for (var i = 0; i < items.length; i++) {
      r -= itemWeight(items[i]);
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }

  function openCase(fast) {
    if (state.isOpening) return;
    if (!state.currentCase) return;
    if (!state.user) { toast('Войдите, чтобы открывать кейсы', 'error'); showAuthModal(); return; }
    if (state.user.balance < state.currentCase.price) {
      toast('Недостаточно баланса. Нажмите «+ Баланс»', 'error');
      return;
    }

    state.user.balance -= state.currentCase.price;
    persistUser();
    updateBalanceUI();

    var won = pickWeighted(state.currentCase.items);
    var invItem = {
      id: 'inv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
      name: won.name,
      short: won.short || won.name,
      rarity: won.rarity,
      price: won.price,
      volume: won.volume,
      image: won.image,
      fromCase: state.currentCase.name,
      openedAt: Date.now(),
    };

    if (fast) {
      state.user.inventory.push(invItem);
      persistUser();
      showResult(invItem);
      return;
    }

    state.isOpening = true;
    var overlay = document.getElementById('openingOverlay');
    var reel = document.getElementById('reel');
    var resultEl = document.getElementById('openingResult');
    resultEl.classList.remove('show');
    resultEl.innerHTML = '';

    var reelItems = [];
    for (var i = 0; i < 40; i++) reelItems.push(pickWeighted(state.currentCase.items));
    var winIndex = 32;
    reelItems[winIndex] = won;

    reel.innerHTML = reelItems.map(function (it) {
      return '<div class="reel-item rarity-' + it.rarity + '">' +
        skinImg(it) +
        '<div class="item-name">' + esc(it.short || it.name) + '</div></div>';
    }).join('');

    overlay.classList.add('show');
    reel.style.transition = 'none';
    reel.style.transform = 'translateX(0)';

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        var itemWidth = 120;
        var containerWidth = reel.parentElement.offsetWidth;
        var offset = winIndex * itemWidth - containerWidth / 2 + itemWidth / 2;
        reel.style.transition = 'transform 4s cubic-bezier(0.15, 0.85, 0.25, 1)';
        reel.style.transform = 'translateX(-' + offset + 'px)';
      });
    });

    setTimeout(function () {
      state.user.inventory.push(invItem);
      persistUser();
      showResult(invItem);
      state.isOpening = false;
    }, 4200);
  }

  function showResult(item) {
    var resultEl = document.getElementById('openingResult');
    var img = skinImg(item, 'item-img');
    resultEl.innerHTML = '<div class="won-item">' + img +
      '<div class="won-name">' + esc(item.short || item.name) + '</div>' +
      '<div class="won-price">' + formatPrice(item.price) + '</div>' +
      '<div class="item-volume">' + volumeLabel(item.volume || 0) + ' · market.csgo.com</div></div>' +
      '<button class="btn btn-primary" id="closeOpening">Забрать</button>';
    resultEl.classList.add('show');
    document.getElementById('openingOverlay').classList.add('show');
    document.getElementById('closeOpening').onclick = function () {
      document.getElementById('openingOverlay').classList.remove('show');
      resultEl.classList.remove('show');
      toast('Получено: ' + (item.short || item.name), 'success');
    };
  }

  function renderInventory() {
    var grid = document.getElementById('inventoryGrid');
    var empty = document.getElementById('invEmpty');
    var inv = state.user && state.user.inventory || [];
    document.getElementById('invCount').textContent = inv.length + ' предметов';
    document.getElementById('invValue').textContent = '~ ' + formatPrice(inv.reduce(function (s, i) { return s + (i.price || 0); }, 0));

    if (!inv.length) {
      empty.style.display = 'block';
      grid.innerHTML = '';
      return;
    }
    empty.style.display = 'none';
    grid.innerHTML = inv.map(function (it) {
      return '<div class="inv-item rarity-' + it.rarity + '" data-id="' + it.id + '">' +
        skinImg(it) +
        '<div class="item-name">' + esc(it.short || it.name) + '</div>' +
        '<div class="item-price">' + formatPrice(it.price) + '</div>' +
        '<button class="btn btn-ghost sell-btn" data-sell="' + it.id + '">Продать</button></div>';
    }).join('');
    grid.querySelectorAll('[data-sell]').forEach(function (btn) {
      btn.onclick = function (e) { e.stopPropagation(); sellItem(btn.dataset.sell); };
    });
  }

  function sellItem(id) {
    if (!state.user) return;
    var idx = state.user.inventory.findIndex(function (i) { return i.id === id; });
    if (idx < 0) return;
    var item = state.user.inventory[idx];
    state.user.balance += item.price;
    state.user.inventory.splice(idx, 1);
    persistUser();
    updateBalanceUI();
    renderInventory();
    toast('Продано: ' + (item.short || item.name) + ' (+' + formatPrice(item.price) + ')', 'success');
  }

  function resetUpgradeSlots() {
    state.upgradeFrom = null;
    state.upgradeTo = null;
    document.getElementById('upgradeFromSlot').innerHTML = '<span class="slot-placeholder">Выберите из инвентаря</span>';
    document.getElementById('upgradeFromSlot').classList.remove('filled');
    document.getElementById('upgradeToSlot').innerHTML = '<span class="slot-placeholder">Выберите цель</span>';
    document.getElementById('upgradeToSlot').classList.remove('filled');
    updateChanceUI();
    document.getElementById('upgradeResult').innerHTML = '';
  }

  function slotHtml(item) {
    return '<div style="text-align:center">' +
      skinImg(item) +
      '<div class="item-name">' + esc(item.short || item.name) + '</div>' +
      '<div class="item-price">' + formatPrice(item.price) + '</div></div>';
  }

  function renderUpgradeLists() {
    var fromList = document.getElementById('upgradeFromList');
    var toList = document.getElementById('upgradeToList');
    var inv = state.user && state.user.inventory || [];

    if (!state.user) {
      fromList.innerHTML = '<p class="hint" style="grid-column:1/-1">Войдите, чтобы использовать апгрейд</p>';
      toList.innerHTML = '';
      return;
    }

    fromList.innerHTML = inv.length
      ? inv.map(function (it) {
          return '<div class="inv-item rarity-' + it.rarity + '" data-from="' + it.id + '" style="cursor:pointer">' +
            skinImg(it) +
            '<div class="item-name">' + esc(it.short || it.name) + '</div>' +
            '<div class="item-price">' + formatPrice(it.price) + '</div></div>';
        }).join('')
      : '<p class="hint" style="grid-column:1/-1">Инвентарь пуст</p>';

    toList.innerHTML = UPGRADE_TARGETS.map(function (t, i) {
      return '<div class="inv-item rarity-' + t.rarity + '" data-to="' + i + '" style="cursor:pointer">' +
        skinImg(t) +
        '<div class="item-name">' + esc(t.short || t.name) + '</div>' +
        '<div class="item-price">' + formatPrice(t.price) + '</div>' +
        '<div class="item-volume ' + volumeClass(t.volume || 0) + '">' + volumeLabel(t.volume || 0) + '</div></div>';
    }).join('');

    fromList.querySelectorAll('[data-from]').forEach(function (el) {
      el.onclick = function () { selectFrom(el.dataset.from); };
    });
    toList.querySelectorAll('[data-to]').forEach(function (el) {
      el.onclick = function () { selectTo(+el.dataset.to); };
    });
  }

  function selectFrom(id) {
    var item = state.user.inventory.find(function (i) { return i.id === id; });
    if (!item) return;
    state.upgradeFrom = item;
    document.getElementById('upgradeFromSlot').innerHTML = slotHtml(item);
    document.getElementById('upgradeFromSlot').classList.add('filled');
    updateChanceUI();
  }
  function selectTo(idx) {
    var item = UPGRADE_TARGETS[idx];
    if (!item) return;
    state.upgradeTo = Object.assign({}, item);
    document.getElementById('upgradeToSlot').innerHTML = slotHtml(item);
    document.getElementById('upgradeToSlot').classList.add('filled');
    updateChanceUI();
  }

  function calcChance(fromPrice, toPrice) {
    if (!fromPrice || !toPrice || toPrice <= fromPrice) return 0;
    var ch = (fromPrice / toPrice) * 85;
    return Math.max(1, Math.min(75, Math.round(ch * 10) / 10));
  }

  function updateChanceUI() {
    var circle = document.getElementById('chanceCircle');
    var val = document.getElementById('chanceValue');
    var btn = document.getElementById('doUpgradeBtn');
    var hint = document.getElementById('upgradeHint');

    if (!state.upgradeFrom || !state.upgradeTo) {
      val.textContent = '0%';
      circle.className = 'chance-circle';
      btn.disabled = true;
      hint.textContent = 'Выберите оба предмета';
      return;
    }
    if (state.upgradeTo.price <= state.upgradeFrom.price) {
      val.textContent = '—';
      circle.className = 'chance-circle';
      btn.disabled = true;
      hint.textContent = 'Цель должна быть дороже';
      return;
    }
    var ch = calcChance(state.upgradeFrom.price, state.upgradeTo.price);
    val.textContent = ch + '%';
    circle.className = 'chance-circle wheel-center ' + (ch >= 40 ? 'good' : ch >= 15 ? 'mid' : 'low');
    btn.disabled = false;
    hint.textContent = 'Шанс ' + ch + '% · при проигрыше предмет сгорает';
    drawUpgradeWheel(ch, 0);
  }

  function ensureUpgradeOverlay() {
    var el = document.getElementById('upgradeAnimOverlay');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'upgradeAnimOverlay';
    el.className = 'upgrade-anim-overlay';
    el.innerHTML = '<div class="upgrade-spinner" id="upgradeSpinner"><span class="upgrade-spinner-inner" id="upgradeSpinnerText">?</span></div><div class="upgrade-anim-result" id="upgradeAnimResult"></div>';
    document.body.appendChild(el);
    return el;
  }

  function doUpgrade() {
    if (!state.user || !state.upgradeFrom || !state.upgradeTo || state.isUpgrading) return;
    if (state.upgradeTo.price <= state.upgradeFrom.price) return;

    var ch = calcChance(state.upgradeFrom.price, state.upgradeTo.price);
    var roll = Math.random() * 100;
    var win = roll < ch;

    var fromCopy = Object.assign({}, state.upgradeFrom);
    var toCopy = Object.assign({}, state.upgradeTo);

    var idx = state.user.inventory.findIndex(function (i) { return i.id === state.upgradeFrom.id; });
    if (idx >= 0) state.user.inventory.splice(idx, 1);

    state.isUpgrading = true;
    document.getElementById('doUpgradeBtn').disabled = true;
    drawUpgradeWheel(ch, 0);

    spinUpgradeWheel(ch, win, function () {
      var resultEl = document.getElementById('upgradeResult');
      if (win) {
        var newItem = {
          id: 'inv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
          name: toCopy.name,
          short: toCopy.short || toCopy.name,
          rarity: toCopy.rarity,
          price: toCopy.price,
          volume: toCopy.volume,
          image: toCopy.image,
          fromCase: 'Апгрейд',
          openedAt: Date.now(),
        };
        state.user.inventory.push(newItem);
        resultEl.className = 'upgrade-result win';
        resultEl.textContent = '🎉 Успех! ' + (toCopy.short || toCopy.name) + ' · ' + formatPrice(toCopy.price);
        toast('Апгрейд успешен!', 'success');
        pushLiveDrop({
          user: state.user.login,
          name: newItem.name,
          short: newItem.short,
          price: newItem.price,
          rarity: newItem.rarity,
          caseName: 'Апгрейд'
        });
      } else {
        resultEl.className = 'upgrade-result lose';
        resultEl.textContent = '💔 Мимо (' + roll.toFixed(1) + '% / ' + ch + '%). Сгорел: ' + (fromCopy.short || fromCopy.name);
        toast('Апгрейд не удался', 'error');
      }
      persistUser();
      updateBalanceUI();
      resetUpgradeSlots();
      renderUpgradeLists();
      state.isUpgrading = false;
      drawUpgradeWheel(0, 0);
    });
  }


  function skinImg(item, sizeClass) {
    if (!item) return '<div class="item-icon" style="font-size:1.5rem">🔫</div>';
    var url = item.image || '';
    if (!url && typeof itemImageUrl === 'function') {
      url = itemImageUrl(item.name || item.short || '');
    }
    if (!url && item.name) {
      url = 'https://cdn2.csgo.com/item/image/width=458/' + encodeURIComponent(String(item.name).toLowerCase()) + '.png';
    }
    var cls = sizeClass || 'item-img';
    if (url) {
      return '<img class="' + cls + '" src="' + url + '" alt="" loading="lazy" onerror="this.style.display=\'none\';var n=this.nextElementSibling;if(n)n.style.display=\'block\'" />' +
        '<div class="item-icon img-fallback" style="display:none;font-size:1.5rem">🔫</div>';
    }
    return '<div class="item-icon" style="font-size:1.5rem">🔫</div>';
  }

  function formatPrice(n) {
    return new Intl.NumberFormat('ru-RU').format(Math.round(n)) + ' ₽';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function toast(msg, type) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.className = 'toast show ' + (type || '');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('show'); }, 2800);
  }



  // ---------- Live feed ----------
  function pushLiveDrop(entry) {
    entry.ts = entry.ts || Date.now();
    var track = document.getElementById('liveFeedTrack');
    if (track) {
      var empty = track.querySelector('.live-feed-empty');
      if (empty) empty.remove();
      var k = feedKey(entry);
      if (!feedSeen[k]) {
        feedSeen[k] = true;
        var el = document.createElement('div');
        el.className = 'live-drop rarity-' + (entry.rarity || 'blue');
        el.setAttribute('data-k', k);
        el.innerHTML = '<span class="live-drop-user">' + esc(entry.user || 'player') + '</span>' +
          '<span class="live-drop-name" title="' + esc(entry.name || '') + '">' + esc(entry.short || entry.name || '') + '</span>' +
          '<span class="live-drop-price">' + formatPrice(entry.price || 0) + '</span>';
        track.insertBefore(el, track.firstChild);
        while (track.children.length > 30) track.removeChild(track.lastChild);
      }
    }
    if (state.serverOnline) {
      api('/api/feed', {
        method: 'POST',
        body: JSON.stringify(entry)
      }).catch(function () {});
    }
  }

  function loadFeed() {
    if (!state.serverOnline) return;
    api('/api/feed').then(function (data) {
      if (!data || !data.items) return;
      mergeFeedItems(data.items);
    }).catch(function () {});
  }

  var feedSeen = Object.create(null);
  function feedKey(entry) {
    return [entry.user || '', entry.name || '', entry.ts || '', entry.price || ''].join('|');
  }

  function mergeFeedItems(items) {
    var track = document.getElementById('liveFeedTrack');
    if (!track) return;
    // newest first from server
    var sorted = items.slice().sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    var added = 0;
    sorted.forEach(function (entry) {
      var k = feedKey(entry);
      if (feedSeen[k]) return;
      feedSeen[k] = true;
      var empty = track.querySelector('.live-feed-empty');
      if (empty) empty.remove();
      var el = document.createElement('div');
      el.className = 'live-drop rarity-' + (entry.rarity || 'blue');
      el.setAttribute('data-k', k);
      el.innerHTML = '<span class="live-drop-user">' + esc(entry.user || 'player') + '</span>' +
        '<span class="live-drop-name" title="' + esc(entry.name || '') + '">' + esc(entry.short || entry.name || '') + '</span>' +
        '<span class="live-drop-price">' + formatPrice(entry.price || 0) + '</span>';
      track.insertBefore(el, track.firstChild);
      added++;
    });
    while (track.children.length > 30) {
      var last = track.lastChild;
      if (last && last.getAttribute) {
        var lk = last.getAttribute('data-k');
        if (lk) delete feedSeen[lk];
      }
      track.removeChild(last);
    }
  }

  function startFeedPolling() {
    loadFeed();
    if (state._feedTimer) clearInterval(state._feedTimer);
    state._feedTimer = setInterval(function () {
      if (state.serverOnline) loadFeed();
    }, 2500);
  }


  function pushLiveDropLocal(entry) {
    var track = document.getElementById('liveFeedTrack');
    if (!track) return;
    var el = document.createElement('div');
    el.className = 'live-drop rarity-' + (entry.rarity || 'blue');
    el.innerHTML = '<span class="live-drop-user">' + esc(entry.user || 'player') + '</span>' +
      '<span class="live-drop-name">' + esc(entry.short || entry.name || '') + '</span>' +
      '<span class="live-drop-price">' + formatPrice(entry.price || 0) + '</span>';
    track.appendChild(el);
  }


  // ---------- Multi open ----------
  function openCaseN(count, fast) {
    if (state.isOpening) return;
    if (!state.currentCase) return;
    if (!state.user) { toast('Войдите, чтобы открывать кейсы', 'error'); showAuthModal(); return; }
    var totalCost = state.currentCase.price * count;
    if (state.user.balance < totalCost) {
      toast('Нужно ' + formatPrice(totalCost), 'error');
      return;
    }
    state.user.balance -= totalCost;
    persistUser();
    updateBalanceUI();

    var wins = [];
    for (var i = 0; i < count; i++) {
      var won = pickWeighted(state.currentCase.items);
      var invItem = {
        id: 'inv_' + Date.now() + '_' + i + '_' + Math.random().toString(36).slice(2, 7),
        name: won.name,
        short: won.short || won.name,
        rarity: won.rarity,
        price: won.price,
        volume: won.volume,
        image: won.image,
        fromCase: state.currentCase.name,
        openedAt: Date.now(),
      };
      wins.push(invItem);
    }

    // Single case with animation (reel)
    if (count === 1 && !fast) {
      state.isOpening = true;
      playReelAnimation(wins[0], function () {
        state.user.inventory.push(wins[0]);
        persistUser();
        pushLiveDrop({
          user: state.user.login,
          name: wins[0].name,
          short: wins[0].short,
          price: wins[0].price,
          rarity: wins[0].rarity,
          caseName: state.currentCase.name
        });
        showResult(wins[0]);
        state.isOpening = false;
      });
      return;
    }

    // Fast or x5: no long reel, show results
    wins.forEach(function (invItem) {
      state.user.inventory.push(invItem);
      pushLiveDrop({
        user: state.user.login,
        name: invItem.name,
        short: invItem.short,
        price: invItem.price,
        rarity: invItem.rarity,
        caseName: state.currentCase.name
      });
    });
    persistUser();
    showMultiResult(wins);
  }

  function playReelAnimation(wonItem, onDone) {
    var overlay = document.getElementById('openingOverlay');
    var reel = document.getElementById('reel');
    var resultEl = document.getElementById('openingResult');
    resultEl.classList.remove('show');
    resultEl.innerHTML = '';

    var reelItems = [];
    for (var i = 0; i < 45; i++) {
      reelItems.push(pickWeighted(state.currentCase.items));
    }
    var winIndex = 35;
    reelItems[winIndex] = wonItem;

    reel.innerHTML = reelItems.map(function (it) {
      var img = skinImg(it);
      return '<div class="reel-item rarity-' + it.rarity + '">' + img +
        '<div class="item-name">' + esc(it.short || it.name) + '</div></div>';
    }).join('');

    overlay.classList.add('show');
    reel.style.transition = 'none';
    reel.style.transform = 'translateX(0)';

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        var itemWidth = 120;
        var containerWidth = reel.parentElement.offsetWidth;
        var offset = winIndex * itemWidth - containerWidth / 2 + itemWidth / 2;
        // slight random jitter so it does not always center perfectly
        offset += (Math.random() - 0.5) * 20;
        reel.style.transition = 'transform 4.2s cubic-bezier(0.12, 0.75, 0.15, 1)';
        reel.style.transform = 'translateX(-' + offset + 'px)';
      });
    });

    setTimeout(function () {
      if (onDone) onDone();
    }, 4400);
  }


  function showMultiResult(wins) {
    var overlay = document.getElementById('openingOverlay');
    var resultEl = document.getElementById('openingResult');
    var reel = document.getElementById('reel');
    if (reel) reel.innerHTML = '';
    resultEl.innerHTML = '<div class="multi-results">' + wins.map(function (item) {
      return '<div class="won-item rarity-' + item.rarity + '" style="border-top:3px solid">' +
        '<div class="won-name">' + esc(item.short || item.name) + '</div>' +
        '<div class="won-price">' + formatPrice(item.price) + '</div></div>';
    }).join('') + '</div><button class="btn btn-primary" id="closeOpening" style="margin-top:16px">Забрать</button>';
    resultEl.classList.add('show');
    overlay.classList.add('show');
    document.getElementById('closeOpening').onclick = function () {
      overlay.classList.remove('show');
      resultEl.classList.remove('show');
      toast('Получено предметов: ' + wins.length, 'success');
    };
  }

  // ---------- Upgrade wheel (canvas) ----------
  function drawUpgradeWheel(chance, rotationDeg) {
    var canvas = document.getElementById('upgradeWheel');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var size = canvas.width;
    var cx = size / 2, cy = size / 2, r = size / 2 - 8;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((rotationDeg || 0) * Math.PI / 180);

    var winAngle = (Math.max(0.5, Math.min(chance, 99)) / 100) * Math.PI * 2;
    // Win arc (green) centered at top for visual, but pointer is at top
    // Draw lose (red) full circle first
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = '#3a1520';
    ctx.fill();

    // Win sector - starts from -90deg (top) going clockwise for 'roll under' style
    // Actually pointer at top: win zone from -winAngle/2 to +winAngle/2 relative to 0 at right...
    // Standard: 0 rad = right. Top = -PI/2.
    // Put win arc centered at top: from -PI/2 - win/2 to -PI/2 + win/2
    var start = -Math.PI / 2 - winAngle / 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, start, start + winAngle);
    ctx.closePath();
    ctx.fillStyle = '#1a5c3a';
    ctx.fill();

    // ticks
    for (var i = 0; i < 40; i++) {
      var a = (i / 40) * Math.PI * 2;
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(255,255,255,0.15)';
      ctx.lineWidth = 1;
      ctx.moveTo(Math.cos(a) * (r - 12), Math.sin(a) * (r - 12));
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
    }

    // outer ring
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#2a3040';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.restore();
  }

  function spinUpgradeWheel(chance, win, onDone) {
    var canvas = document.getElementById('upgradeWheel');
    if (!canvas) { onDone(); return; }
    var wrap = canvas.parentElement;
    // Pointer is at top. Win zone is centered at top of the *drawn* wheel when rotation=0.
    // When we rotate the wheel clockwise by R degrees, the win zone moves.
    // Final rotation: if win, land so win zone is under pointer; if lose, land outside.
    var winAngleDeg = (Math.max(0.5, Math.min(chance, 99)) / 100) * 360;
    var baseSpins = 4 + Math.floor(Math.random() * 3); // full rotations
    var finalOffset;
    if (win) {
      // random position within win arc (arc is centered at 0 relative offset)
      finalOffset = (Math.random() - 0.5) * winAngleDeg * 0.85;
    } else {
      // outside win arc
      var loseSpan = 360 - winAngleDeg;
      finalOffset = winAngleDeg / 2 + 5 + Math.random() * (loseSpan - 10);
      if (Math.random() < 0.5) finalOffset = -finalOffset;
    }
    var totalDeg = baseSpins * 360 + finalOffset;

    wrap.classList.add('spinning');
    canvas.style.transition = 'none';
    canvas.style.transform = 'rotate(0deg)';
    // force reflow
    void canvas.offsetWidth;
    canvas.style.transition = 'transform 4.5s cubic-bezier(0.12, 0.8, 0.2, 1)';
    canvas.style.transform = 'rotate(' + totalDeg + 'deg)';

    setTimeout(function () {
      wrap.classList.remove('spinning');
      onDone();
    }, 4700);
  }



  function openProfileModal() {
    if (!state.user) { showAuthModal(); return; }
    var modal = document.getElementById('profileModal');
    if (!modal) return;
    document.getElementById('profileLogin').textContent = '@' + state.user.login;
    document.getElementById('profileDisplayName').value = state.user.displayName || state.user.login;
    setProfilePreview(state.user.avatar || '');
    renderAvatarGrid(state.user.avatar || '');
    modal.classList.add('show');
  }

  function setProfilePreview(url) {
    var img = document.getElementById('profileAvatarPreview');
    var fb = document.getElementById('profileAvatarFallback');
    if (url) {
      img.src = url;
      img.classList.add('show');
      fb.classList.add('hide');
      img.onerror = function () {
        img.classList.remove('show');
        fb.classList.remove('hide');
        fb.textContent = (state.user && (state.user.displayName || state.user.login) || '?').charAt(0).toUpperCase();
      };
    } else {
      img.classList.remove('show');
      img.removeAttribute('src');
      fb.classList.remove('hide');
      fb.textContent = (state.user && (state.user.displayName || state.user.login) || '?').charAt(0).toUpperCase();
    }
  }

  function renderAvatarGrid(selected) {
    var grid = document.getElementById('avatarGrid');
    if (!grid) return;
    grid.innerHTML = AVATAR_PRESETS.map(function (url) {
      var sel = selected === url ? ' selected' : '';
      return '<button type="button" class="avatar-option' + sel + '" data-url="' + url.replace(/"/g, '') + '">' +
        '<img src="' + url + '" alt="" loading="lazy" /></button>';
    }).join('');
    grid.querySelectorAll('.avatar-option').forEach(function (btn) {
      btn.onclick = function () {
        grid.querySelectorAll('.avatar-option').forEach(function (b) { b.classList.remove('selected'); });
        btn.classList.add('selected');
        setProfilePreview(btn.getAttribute('data-url'));
        state._pendingAvatar = btn.getAttribute('data-url');
      };
    });
  }

  function saveProfile() {
    if (!state.user) return;
    var name = (document.getElementById('profileDisplayName').value || '').trim().slice(0, 32);
    if (name) state.user.displayName = name;
    if (state._pendingAvatar !== undefined) {
      state.user.avatar = state._pendingAvatar || '';
    }
    // read current preview if set via file
    var img = document.getElementById('profileAvatarPreview');
    if (img.classList.contains('show') && img.src && img.src.indexOf('data:') === 0) {
      state.user.avatar = img.src;
    }
    persistUser();
    updateAuthUI();
    updateBalanceUI();
    document.getElementById('profileModal').classList.remove('show');
    toast('Профиль сохранён', 'success');
    state._pendingAvatar = undefined;
  }

  function onAvatarFile(file) {
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      toast('Нужен файл PNG, JPG, WEBP или GIF', 'error');
      return;
    }
    if (file.size > 200 * 1024) {
      toast('Файл слишком большой (макс. 200 КБ)', 'error');
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var dataUrl = reader.result;
      // compress via canvas if still large
      if (dataUrl.length > 350000) {
        toast('Изображение слишком тяжёлое после загрузки', 'error');
        return;
      }
      state._pendingAvatar = dataUrl;
      setProfilePreview(dataUrl);
      var grid = document.getElementById('avatarGrid');
      if (grid) grid.querySelectorAll('.avatar-option').forEach(function (b) { b.classList.remove('selected'); });
    };
    reader.readAsDataURL(file);
  }



  // ---------- Jackpot ----------
  var jpState = { selected: {}, data: null, pollTimer: null, lastSpinId: null };

  function startJackpotPoll() {
    stopJackpotPoll();
    pollJackpot();
    jpState.pollTimer = setInterval(pollJackpot, 1000);
  }
  function stopJackpotPoll() {
    if (jpState.pollTimer) clearInterval(jpState.pollTimer);
    jpState.pollTimer = null;
  }

  function pollJackpot() {
    if (!state.serverOnline) {
      var bar = document.getElementById('jpStatusText');
      if (bar) bar.textContent = 'Нужен сервер (npm start) для джекпота';
      return;
    }
    api('/api/jackpot').then(function (d) {
      var prev = jpState.data && jpState.data.status;
      jpState.data = d.jackpot;
      renderJackpot(d.jackpot, prev);
    }).catch(function () {});
  }

  function renderJackpot(jp, prevStatus) {
    if (!jp) return;
    document.getElementById('jpRoundId').textContent = '#' + jp.id;
    document.getElementById('jpTotal').textContent = formatPrice(jp.totalValue || 0);

    var statusEl = document.getElementById('jpStatusText');
    var timerEl = document.getElementById('jpTimer');
    var now = Date.now();
    if (jp.status === 'waiting') {
      statusEl.textContent = jp.players.length < 2
        ? 'Ожидание игроков (мин. 2)…'
        : 'Готово к старту';
      timerEl.textContent = '';
    } else if (jp.status === 'countdown') {
      var left = Math.max(0, Math.ceil((jp.countdownEndsAt - now) / 1000));
      statusEl.textContent = 'Ставки закрываются…';
      timerEl.textContent = left + 'с';
    } else if (jp.status === 'spinning') {
      statusEl.textContent = 'Рулетка!';
      timerEl.textContent = '🎰';
    } else if (jp.status === 'result') {
      statusEl.textContent = 'Победитель';
      timerEl.textContent = '';
    }

    // players
    var list = document.getElementById('jpPlayersList');
    if (!jp.players.length) {
      list.innerHTML = '<p class="jp-hint">Пока никто не поставил. Будьте первым!</p>';
    } else {
      list.innerHTML = jp.players.map(function (pl) {
        var me = state.user && state.user.login === pl.login;
        var av = pl.avatar
          ? '<img src="' + esc(pl.avatar) + '" alt="" />'
          : '<div class="jp-player-av">' + esc((pl.displayName || pl.login).charAt(0).toUpperCase()) + '</div>';
        return '<div class="jp-player-card' + (me ? ' me' : '') + '">' + av +
          '<div class="jp-player-info">' +
          '<div class="jp-player-name">' + esc(pl.displayName || pl.login) + (me ? ' (вы)' : '') + '</div>' +
          '<div class="jp-player-meta">' + formatPrice(pl.value) + ' · ' + pl.chance + '% · ' + pl.itemCount + ' предм.</div>' +
          '<div class="jp-chance-bar"><div class="jp-chance-fill" style="width:' + pl.chance + '%"></div></div>' +
          '</div></div>';
      }).join('');
    }

    // winner text
    var winEl = document.getElementById('jpWinner');
    if (jp.status === 'result' && jp.winner) {
      var w = jp.players.find(function (x) { return x.login === jp.winner; });
      winEl.textContent = '🏆 Победитель: ' + (w ? (w.displayName || w.login) : jp.winner) +
        ' · банк ' + formatPrice(jp.totalValue);
      if (prevStatus === 'spinning' && state.user && state.token) {
        api('/api/me').then(function (data) {
          state.user = data.user;
          persistUser();
          updateAuthUI();
          updateBalanceUI();
          renderInventory();
          renderJackpotInventory();
        }).catch(function () {});
      }
    } else if (jp.status !== 'spinning') {
      winEl.textContent = '';
    }

    // build static reel segments when not spinning, or start animation on transition
    if (jp.status === 'spinning' && prevStatus !== 'spinning') {
      startJackpotReelSpin(jp);
    } else if (jp.status !== 'spinning' && prevStatus === 'spinning') {
      // finished - leave reel where it is
    } else if (jp.status === 'waiting' || jp.status === 'countdown') {
      buildJackpotReelPreview(jp);
    }

    // inventory for betting
    renderJackpotInventory();
  }

  function playerColor(login) {
    var h = 0;
    for (var i = 0; i < login.length; i++) h = (h * 31 + login.charCodeAt(i)) >>> 0;
    var hue = h % 360;
    return 'hsl(' + hue + ', 55%, 38%)';
  }

  function buildJackpotReelPreview(jp) {
    var reel = document.getElementById('jpReel');
    if (!reel || !jp.players.length) {
      if (reel) reel.innerHTML = '';
      return;
    }
    // strip proportional to chance, repeated a few times
    var segs = buildReelSegments(jp, 3);
    reel.style.transition = 'none';
    reel.style.transform = 'translateX(0)';
    reel.innerHTML = segs.map(segHtml).join('');
  }

  function buildReelSegments(jp, repeats) {
    var segs = [];
    var minW = 70;
    for (var r = 0; r < repeats; r++) {
      jp.players.forEach(function (pl) {
        var w = Math.max(minW, Math.round((pl.chance / 100) * 600));
        segs.push({
          login: pl.login,
          displayName: pl.displayName || pl.login,
          avatar: pl.avatar,
          width: w,
          color: playerColor(pl.login),
        });
      });
    }
    return segs;
  }

  function segHtml(seg) {
    var inner = seg.avatar
      ? '<img src="' + esc(seg.avatar) + '" alt="" />'
      : '<div class="jp-seg-letter">' + esc(seg.displayName.charAt(0).toUpperCase()) + '</div>';
    return '<div class="jp-reel-seg" data-login="' + esc(seg.login) + '" style="width:' + seg.width + 'px;background:' + seg.color + '">' +
      inner + '</div>';
  }

  function startJackpotReelSpin(jp) {
    var reel = document.getElementById('jpReel');
    if (!reel) return;
    var segs = buildReelSegments(jp, 12);
    reel.style.transition = 'none';
    reel.style.transform = 'translateX(0)';
    reel.innerHTML = segs.map(segHtml).join('');

    // Find a target segment of the winner near the end of the strip
    var targetIdx = -1;
    for (var i = segs.length - 1; i >= segs.length / 2; i--) {
      if (segs[i].login === jp.winner) { targetIdx = i; break; }
    }
    if (targetIdx < 0) {
      for (var j = 0; j < segs.length; j++) {
        if (segs[j].login === jp.winner) { targetIdx = j; break; }
      }
    }
    if (targetIdx < 0) targetIdx = segs.length - 1;

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        var wrap = document.getElementById('jpReelWrap');
        var center = wrap.offsetWidth / 2;
        var offset = 0;
        for (var k = 0; k < targetIdx; k++) offset += segs[k].width + 4;
        offset += segs[targetIdx].width / 2;
        var tx = offset - center;
        // small jitter inside segment
        tx += (Math.random() - 0.5) * Math.min(40, segs[targetIdx].width * 0.3);
        reel.style.transition = 'transform 7.5s cubic-bezier(0.12, 0.7, 0.1, 1)';
        reel.style.transform = 'translateX(-' + Math.round(tx) + 'px)';
      });
    });
  }

  function renderJackpotInventory() {
    var grid = document.getElementById('jpInvGrid');
    if (!grid) return;
    if (!state.user) {
      grid.innerHTML = '<p class="jp-hint">Войдите, чтобы ставить предметы</p>';
      return;
    }
    var inv = state.user.inventory || [];
    if (!inv.length) {
      grid.innerHTML = '<p class="jp-hint">Инвентарь пуст — откройте кейсы</p>';
      return;
    }
    // exclude items already selected is just visual
    grid.innerHTML = inv.map(function (it) {
      var sel = jpState.selected[it.id] ? ' selected' : '';
      var img = (typeof skinImg === 'function') ? skinImg(it) : '';
      return '<div class="jp-inv-item' + sel + '" data-id="' + esc(it.id) + '">' +
        img +
        '<div class="name">' + esc(it.short || it.name) + '</div>' +
        '<div class="price">' + formatPrice(it.price) + '</div></div>';
    }).join('');
    grid.querySelectorAll('.jp-inv-item').forEach(function (el) {
      el.onclick = function () {
        var id = el.getAttribute('data-id');
        if (jpState.selected[id]) delete jpState.selected[id];
        else jpState.selected[id] = true;
        renderJackpotInventory();
        updateJpSelectedLabel();
      };
    });
    updateJpSelectedLabel();
  }

  function updateJpSelectedLabel() {
    var el = document.getElementById('jpSelected');
    if (!el || !state.user) return;
    var ids = Object.keys(jpState.selected);
    var items = (state.user.inventory || []).filter(function (it) { return jpState.selected[it.id]; });
    var sum = items.reduce(function (s, it) { return s + (it.price || 0); }, 0);
    el.textContent = items.length
      ? ('Выбрано: ' + items.length + ' · ' + formatPrice(sum))
      : 'Ничего не выбрано';
  }

  function jackpotJoin() {
    if (!state.user) { toast('Войдите', 'error'); showAuthModal(); return; }
    if (!state.serverOnline) { toast('Нужен сервер', 'error'); return; }
    var ids = Object.keys(jpState.selected);
    if (!ids.length) { toast('Выберите предметы', 'error'); return; }
    api('/api/jackpot/join', {
      method: 'POST',
      body: JSON.stringify({ itemIds: ids }),
    }).then(function (d) {
      state.user.inventory = d.inventory;
      if (typeof d.balance === 'number') state.user.balance = d.balance;
      jpState.selected = {};
      persistUser();
      updateBalanceUI();
      renderInventory();
      jpState.data = d.jackpot;
      renderJackpot(d.jackpot, null);
      toast('Ставка принята!', 'success');
    }).catch(function (e) {
      toast(e.message || 'Ошибка', 'error');
      // refresh inventory from server
      if (state.token) {
        api('/api/me').then(function (data) {
          state.user = data.user;
          updateAuthUI();
          updateBalanceUI();
          renderJackpotInventory();
        }).catch(function () {});
      }
    });
  }

  function jackpotLeave() {
    if (!state.user || !state.serverOnline) return;
    api('/api/jackpot/leave', { method: 'POST', body: '{}' }).then(function (d) {
      state.user.inventory = d.inventory;
      persistUser();
      renderInventory();
      jpState.data = d.jackpot;
      renderJackpot(d.jackpot, null);
      toast('Ставка возвращена', 'success');
    }).catch(function (e) {
      toast(e.message || 'Ошибка', 'error');
    });
  }


  async function init() {
    await checkServer();
    await tryRestoreSession();
    updateAuthUI();
    updateBalanceUI();
    renderCases();

    var promo = document.querySelector('.promo-text p');
    if (promo && typeof MARKET_SOURCE !== 'undefined') {
      promo.innerHTML = 'Цены и наличие с <a href="' + MARKET_SOURCE + '" target="_blank" rel="noopener" style="color:var(--primary)">market.csgo.com</a> (на ' + MARKET_UPDATED + '). Открывай кейсы, апгрейди, сохраняй инвентарь.';
    }

    document.querySelectorAll('[data-page]').forEach(function (el) {
      el.addEventListener('click', function (e) { e.preventDefault(); goPage(el.dataset.page); });
    });
    document.querySelectorAll('.filter-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.filter-btn').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        state.filter = btn.dataset.filter;
        renderCases();
      });
    });

    document.getElementById('openCaseBtn').onclick = function () { openCaseN(1, false); };
    var btn5 = document.getElementById('openCase5Btn');
    if (btn5) btn5.onclick = function () { openCaseN(5, true); };
    document.getElementById('openFastBtn').onclick = function () { openCaseN(1, true); };
    drawUpgradeWheel(0, 0);
    startFeedPolling();
    var jpJoin = document.getElementById('jpJoinBtn');
    if (jpJoin) jpJoin.onclick = jackpotJoin;
    var jpLeave = document.getElementById('jpLeaveBtn');
    if (jpLeave) jpLeave.onclick = jackpotLeave;

    var profileSave = document.getElementById('profileSaveBtn');
    if (profileSave) profileSave.onclick = saveProfile;
    var avatarFile = document.getElementById('avatarFileInput');
    if (avatarFile) avatarFile.onchange = function () { onAvatarFile(avatarFile.files && avatarFile.files[0]); avatarFile.value = ''; };
    var avatarReset = document.getElementById('avatarResetBtn');
    if (avatarReset) avatarReset.onclick = function () {
      state._pendingAvatar = '';
      setProfilePreview('');
      var grid = document.getElementById('avatarGrid');
      if (grid) grid.querySelectorAll('.avatar-option').forEach(function (b) { b.classList.remove('selected'); });
    };
    document.querySelectorAll('[data-close="profileModal"]').forEach(function (el) {
      el.onclick = function () { document.getElementById('profileModal').classList.remove('show'); };
    });

    document.getElementById('addBalanceBtn').onclick = addDemoBalance;
    document.getElementById('closeAuth').onclick = hideAuthModal;
    document.getElementById('toggleAuthMode').onclick = function (e) {
      e.preventDefault();
      authMode = authMode === 'login' ? 'register' : 'login';
      showAuthModal();
    };
    document.getElementById('authForm').onsubmit = function (e) {
      e.preventDefault();
      var login = document.getElementById('authLogin').value.trim();
      var pass = document.getElementById('authPass').value;
      if (login && pass) doAuth(login, pass);
    };
    document.getElementById('authModal').addEventListener('click', function (e) {
      if (e.target.id === 'authModal') hideAuthModal();
    });
    var pm = document.getElementById('profileModal');
    if (pm) pm.addEventListener('click', function (e) {
      if (e.target.id === 'profileModal') pm.classList.remove('show');
    });
    document.getElementById('doUpgradeBtn').onclick = doUpgrade;

    var loginBtn = document.getElementById('loginBtn');
    if (loginBtn) loginBtn.onclick = function () { authMode = 'login'; showAuthModal(); };
  }

  document.addEventListener('DOMContentLoaded', init);
})();
