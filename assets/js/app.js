/* きょうのICEx — front end app. Hash routing, relative data/*.json, localStorage only. */
(function () {
  'use strict';
  var L = window.ICExDaysLogic;
  var esc = L.escapeHtml;
  var app = document.getElementById('app');

  /* ---------------- storage ---------------- */
  var LS = {
    read: 'icex_read_news', favs: 'icex_favs', notes: 'icex_ticket_notes',
    settings: 'icex_settings', watch: 'icex_watchlist_local',
    trips: 'icex_trips', baseline: 'icex_read_baseline'
  };
  function lsGet(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) { return fallback; }
  }
  function lsSet(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* private mode */ }
  }
  var store = {
    read: lsGet(LS.read, []),
    favs: lsGet(LS.favs, { news: [], schedule: [], tickets: [] }),
    notes: lsGet(LS.notes, {}),
    settings: lsGet(LS.settings, { inAppUnread: true, types: {} }),
    watch: lsGet(LS.watch, []),
    trips: lsGet(LS.trips, []),
    baseline: lsGet(LS.baseline, null)
  };
  ['news', 'schedule', 'tickets'].forEach(function (k) {
    if (!Array.isArray(store.favs[k])) store.favs[k] = [];
  });
  if (!store.settings || typeof store.settings !== 'object') store.settings = { inAppUnread: true, types: {} };
  if (!store.settings.types) store.settings.types = {};
  if (!store.notes || typeof store.notes !== 'object') store.notes = {};
  if (!Array.isArray(store.trips)) store.trips = [];
  store.trips = store.trips.map(function (x) { return L.normalizeTrip(x); });
  if (!store.baseline || !Array.isArray(store.baseline.ids)) store.baseline = null;
  function saveTrips() { lsSet(LS.trips, store.trips); }
  function isFav(kind, id) { return store.favs[kind].indexOf(String(id)) >= 0; }
  function toggleFav(kind, id) {
    id = String(id);
    var arr = store.favs[kind], i = arr.indexOf(id);
    if (i >= 0) arr.splice(i, 1); else arr.push(id);
    lsSet(LS.favs, store.favs);
    return i < 0;
  }
  function isRead(id) { return store.read.indexOf(String(id)) >= 0; }
  function markRead(id) {
    if (!isRead(id)) { store.read.push(String(id)); lsSet(LS.read, store.read); }
    updateBadges();
  }

  /* ---------------- data ---------------- */
  var DATA = { news: [], schedule: [], tickets: [], status: null, meta: null, watchlist: [] };
  var loaded = false;
  function fetchJson(path) {
    return fetch(path, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .catch(function () { return null; });
  }
  function itemsOf(json) {
    if (!json) return [];
    if (Array.isArray(json)) return json;
    if (Array.isArray(json.items)) return json.items;
    return [];
  }
  function loadData() {
    return Promise.all([
      fetchJson('data/news.json'), fetchJson('data/schedule.json'),
      fetchJson('data/tickets.json'),
      fetchJson('data/status.json'), fetchJson('data/meta.json'),
      fetchJson('config/watchlist.json')
    ]).then(function (r) {
      DATA.news = itemsOf(r[0]); DATA.schedule = itemsOf(r[1]);
      DATA.tickets = itemsOf(r[2]);
      DATA.status = r[3]; DATA.meta = r[4];
      var w = r[5];
      DATA.watchlist = Array.isArray(w) ? w : itemsOf(w);
      /* First visit / migration: historical news is not unread. */
      if (!store.baseline) {
        store.baseline = L.makeReadBaseline(DATA.news);
        lsSet(LS.baseline, store.baseline);
      }
      loaded = true;
    });
  }
  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i];
    return null;
  }
  function titleOf(it) { return it.title_zh || it.title_ja || '（无标题）'; }
  /* 官方担当色: 志賀李玖=青 / 中村旺太郎=黄 / 阿久根温世=赤 /
     千田波空斗=緑 / 筒井俊旭=オレンジ / 山本龍人=ピンク /
     竹野世梛=紫 / 八神遼介=白 (白点靠 CSS 细描边显形) */
  var MEMBER_COLORS = {
    '志賀李玖': '#2f7fd0', '中村旺太郎': '#f2c230', '阿久根温世': '#e04a4a',
    '千田波空斗': '#3aa655', '筒井俊旭': '#f28c28', '山本龍人': '#f27fb0',
    '竹野世梛': '#8a5fc0', '八神遼介': '#ffffff'
  };
  /* 笑脸冰块: 纯内联 SVG 装饰 (无图片文件)。color 填充, size px, rot 度 */
  function cube(color, size, rot) {
    var s = size || 30, r = rot == null ? -6 : rot;
    var stroke = color === '#ffffff' || color === '#fff' ? '#c7d8e2' : 'none';
    return '<svg class="cube" width="' + s + '" height="' + s + '" viewBox="0 0 48 48" ' +
      'style="transform:rotate(' + r + 'deg)" aria-hidden="true">' +
      '<rect x="3" y="3" width="42" height="42" rx="10" fill="' + color + '"' +
      (stroke !== 'none' ? ' stroke="' + stroke + '" stroke-width="1.6"' : '') + '/>' +
      '<rect x="3" y="3" width="42" height="42" rx="10" fill="rgba(255,255,255,.14)"/>' +
      '<path d="M8 15 L20 6.5 L26 6.5 L14 15 Z" fill="rgba(255,255,255,.55)"/>' +
      '<circle cx="18" cy="25" r="2.6" fill="#14202e"/>' +
      '<circle cx="30" cy="25" r="2.6" fill="#14202e"/>' +
      '<path d="M18.5 31.5 Q24 36 29.5 31.5" fill="none" stroke="#14202e" ' +
      'stroke-width="2.4" stroke-linecap="round"/></svg>';
  }
  /* 栏目冰块色 (学日语同款糖果色) */
  var SEC_COLORS = {
    'PICK UP': '#ff5da2', 'TODAY': '#ff5da2', 'NEWS': '#00a3e0',
    'SCHEDULE': '#ff8a00', 'TICKET': '#8b5cf6', 'DEADLINE': '#ff2e88',
    'TRIP': '#00b8a9', 'MY PAGE': '#58b368', 'STAGE': '#8b5cf6',
    'RULE': '#00a3e0', 'ARCHIVE': '#7fb3cc', 'SETTING': '#58b368',
    'SOURCE': '#00b8a9'
  };
  function en_norm_local(en) { var e = String(en).toUpperCase(); return e === 'MY TRIP' ? 'TRIP' : e; }
  function secColor(en) { return SEC_COLORS[String(en).toUpperCase()] || '#00a3e0'; }
  /* 栏目头公式: 冰块 + 像素英文 + 粗体中文 (+ 可选 more 链接 html) */
  function secHead(en, zhHtml, moreHtml) {
    return '<div class="section-head">' + cube(secColor(en), 30, -6) +
      '<span class="en">' + esc(en) + '</span><h2>' + zhHtml + '</h2>' +
      (moreHtml || '') + '</div>';
  }
  function membersHtml(members) {
    if (!members || !members.length) return '';
    return '<div class="member-chips">' + members.map(function (m) {
      return '<span><i class="mdot" style="background:' +
        (MEMBER_COLORS[m] || '#c9d6de') + '"></i>' + esc(m) + '</span>';
    }).join('') + '</div>';
  }
  /* EBiDAN-style date block: year / M.D / weekday stacked */
  function dateBlock(dateVal) {
    var k = L.dateKey(dateVal);
    if (!k) return '<div class="date-block tbd"><span class="db-md">--</span></div>';
    var p = k.split('-');
    return '<div class="date-block"><span class="db-y">' + p[0] + '</span>' +
      '<span class="db-md">' + (+p[1]) + '.' + (+p[2]) + '</span>' +
      '<span class="db-w">' + L.weekdayZh(k) + '曜日</span></div>';
  }
  function extLink(url, text, cls) {
    var u = L.safeUrl(url);
    if (!u) return '';
    return '<a class="' + (cls || '') + '" href="' + esc(u) +
      '" target="_blank" rel="noopener noreferrer">' + esc(text) + '</a>';
  }
  function favBtn(kind, id) {
    var on = isFav(kind, id);
    return '<button type="button" class="fav-btn' + (on ? ' on' : '') +
      '" data-action="fav" data-kind="' + kind + '" data-id="' + esc(id) +
      '" aria-label="' + (on ? '取消收藏' : '收藏') + '" title="' +
      (on ? '取消收藏' : '收藏') + '">' + (on ? '♥' : '♡') + '</button>';
  }
  function pageHead(kicker, title, sub) {
    var en = String(kicker).toUpperCase().replace('MY TRIP', 'TRIP');
    return '<div class="page-head"><div class="page-head-row">' +
      cube(secColor(en), 34, -6) +
      '<div><div class="kicker">' + esc(en) + '</div>' +
      '<h1>' + esc(title) + '</h1></div></div>' +
      (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '</div>';
  }
  function emptyBox(en, zh) {
    return '<div class="empty">' + cube('#b9e0f4', 34, -6) +
      '<span class="en">' + esc(String(en).toUpperCase()) + '</span>' + esc(zh) + '</div>';
  }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast._h);
    toast._h = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ---------------- unread badge ---------------- */
  function unreadCount() {
    return L.countUnread(DATA.news, store.read, store.baseline);
  }
  function updateBadges() {
    var n = store.settings.inAppUnread === false ? 0 : unreadCount();
    ['unread-badge-top', 'unread-badge-bottom'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.hidden = n === 0;
      el.textContent = L.badgeText(n);
    });
  }

  /* ---------------- shared row builders ---------------- */
  function scheduleRow(ev, opts) {
    opts = opts || {};
    var cat = L.scheduleCat(ev.category);
    var when;
    if (ev.time_tbd || !ev.start_jst) {
      when = L.formatDateZh(ev.date) + '（周' + L.weekdayZh(L.dateKey(ev.date)) + '）· 时间待定';
    } else {
      var start = L.parseWithDate(ev.date, ev.start_jst);
      when = L.formatDateZh(ev.date) + '（周' + L.weekdayZh(L.dateKey(ev.date)) + '）· ' +
        L.formatDual(start);
      var end = ev.end_jst ? L.parseWithDate(ev.date, ev.end_jst) : null;
      if (end) when += ' – ' + L.formatCST(end, false) + ' 北京时间';
    }
    return '<div class="row">' + dateBlock(ev.date) + '<div class="row-main">' +
      '<div class="row-title"><span class="dot" style="background:' + cat.color + '"></span>' +
      esc(titleOf(ev)) + '</div>' +
      (ev.title_ja && ev.title_zh ? '<div class="row-ja">' + esc(ev.title_ja) + '</div>' : '') +
      '<div class="row-meta"><span>' + esc(when) + '</span>' +
      '<span>' + esc(ev.type_zh || cat.zh) + '</span>' +
      (ev.venue ? '<span>' + esc(ev.venue) + '</span>' : '') + '</div>' +
      membersHtml(ev.members) +
      '<div class="btn-row">' +
      (ev.url ? extLink(ev.url, '查看原文 ↗', 'btn small') : '') +
      '<button type="button" class="btn small ghost" data-action="ics" data-id="' +
      esc(ev.id) + '">下载 ICS</button>' +
      '<button type="button" class="btn small" data-action="join-trip" data-kind="schedule" data-id="' +
      esc(ev.id) + '">加入远征计划</button></div>' +
      '</div>' + favBtn('schedule', ev.id) + '</div>';
  }
  function statusPill(st) {
    var cls = 'status-pill';
    if (['lottery_open', 'presale_open', 'apply_open', 'onsale'].indexOf(st.key) >= 0) cls += ' open';
    else if (st.key === 'upcoming') cls += ' soon';
    else if (st.key === 'waiting_result') cls += ' wait';
    else if (st.key === 'payment') cls += ' pay';
    else if (st.key === 'ended') cls += ' ended';
    return '<span class="' + cls + '">' + esc(st.label) + '</span>';
  }
  function countdownHtml(at, label) {
    if (!at) return '';
    var near = L.isWithin72h(at);
    return '<span class="countdown' + (near ? '' : ' calm') + '" data-countdown-to="' +
      esc(at.toISOString()) + '" data-countdown-label="' + esc(label || '') + '">' +
      esc((label ? label + ' ' : '') + L.formatCountdown(at)) + '</span>';
  }
  function ticketRow(t) {
    var now = new Date();
    var st = L.ticketStatus(t, now);
    var dl = L.nextDeadline(t, now);
    var dates = (t.event_dates && t.event_dates.length ? t.event_dates :
      (t.event_date ? [t.event_date] : [])).map(L.formatDateZh).join('、');
    var firstDate = (t.event_dates && t.event_dates[0]) || t.event_date;
    return '<div class="row">' + dateBlock(firstDate) + '<div class="row-main">' +
      '<div class="row-title"><a href="#/tickets/' + encodeURIComponent(t.id) + '">' +
      esc(titleOf(t)) + '</a> ' + statusPill(st) + '</div>' +
      (t.title_ja && t.title_zh ? '<div class="row-ja">' + esc(t.title_ja) + '</div>' : '') +
      '<div class="row-meta">' +
      (dates ? '<span>' + esc(dates) + '</span>' : '<span class="tbd">日期暂未公布</span>') +
      (t.venue ? '<span>' + esc((t.city ? t.city + ' · ' : '') + t.venue) + '</span>' : '') +
      (dl ? '<span>' + countdownHtml(dl.at, dl.label) + '</span>' : '') +
      '</div></div>' + favBtn('tickets', t.id) + '</div>';
  }
  function newsRow(n, expandable) {
    var cat = L.newsCategoryZh(n);
    var badges = '';
    if (L.isNewItem(n)) badges += '<span class="tag new">NEW</span>';
    if (n.is_update) badges += '<span class="tag update">UPDATE</span>';
    var changed = (n.is_update && n.changed_fields && n.changed_fields.length)
      ? '<div class="changed">更新字段：' + esc(n.changed_fields.join('、')) + '</div>' : '';
    var sources = (n.sources && n.sources.length) ? n.sources
      : (n.url ? [{ name: n.source_name || n.source || '原文', url: n.url }] : []);
    var srcHtml = sources.map(function (s) {
      return extLink(s.url, (s.name || '原文') + ' ↗');
    }).filter(Boolean).join('');
    var detail = '';
    if (expandable) {
      var links = (n.links || []).map(function (lk) {
        return extLink(lk.url, (lk.text || lk.url) + ' ↗');
      }).filter(Boolean).join('');
      detail = '<div class="news-detail" id="news-detail-' + esc(n.id) + '" hidden>' +
        (n.summary_ja ? '<h4>日文摘要</h4>' + esc(n.summary_ja) + '\n\n' : '') +
        (n.body_ja ? '<h4>原文内容</h4>' + esc(n.body_ja) : '') +
        (!n.summary_ja && !n.body_ja ? '暂无更多详情，请查看原文链接。' : '') +
        (links ? '<div class="source-links">' + links + '</div>' : '') +
        '</div>';
    }
    var unread = L.isUnreadItem(n, store.read, store.baseline);
    return '<div class="row' + (isRead(n.id) || !unread ? ' is-read' : ' is-unread') +
      '" data-news-row="' + esc(n.id) + '">' + dateBlock(n.date) +
      '<div class="row-main">' +
      '<div class="row-title">' + badges + '<span class="tag">' + esc(cat) + '</span>' +
      esc(titleOf(n)) + '</div>' +
      (n.title_ja && n.title_zh ? '<div class="row-ja">' + esc(n.title_ja) + '</div>' : '') +
      '<div class="row-meta"><span>' + esc(L.formatDateZh(n.date) || '日期待确认') + '</span>' +
      (n.source_name || n.source ? '<span>来源：' + esc(n.source_name || n.source) + '</span>' : '') +
      (n.translation_status && n.translation_status !== 'done'
        ? '<span>翻译状态：' + esc(n.translation_status) + '</span>' : '') +
      '</div>' +
      (n.summary_zh ? '<div class="row-summary">' + esc(n.summary_zh) + '</div>' : '') +
      changed + membersHtml(n.members) +
      '<div class="btn-row">' +
      (expandable ? '<button type="button" class="btn small ghost" data-action="expand-news" data-id="' +
        esc(n.id) + '">展开详情</button>' : '') +
      (n.url ? extLink(n.url, '原文 ↗', 'btn small') : '') +
      '</div>' +
      (srcHtml ? '<div class="source-links">多来源：' + srcHtml + '</div>' : '') +
      detail +
      '</div>' + favBtn('news', n.id) + '</div>';
  }

  /* ---------------- HOME ---------------- */
  function viewHome() {
    var now = new Date();
    var todayCST = L.todayKeyCST(now);
    var todayJST = L.jstDateKey(now);
    var todayEvents = DATA.schedule.filter(function (ev) {
      var k = L.dateKey(ev.date);
      return k === todayCST || k === todayJST;
    });
    var latest = DATA.news.slice().sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''));
    }).slice(0, 5);
    var openTickets = DATA.tickets.filter(function (t) { return L.isOpenForApply(t, now); });
    var closing = DATA.tickets.map(function (t) {
      return { t: t, dl: L.nextDeadline(t, now) };
    }).filter(function (x) {
      return x.dl && x.dl.at.getTime() - now.getTime() <= 7 * 86400000;
    }).sort(function (a, b) { return a.dl.at - b.dl.at; });

    /* carousel: future important schedule + ticket deadlines */
    var cards = [];
    DATA.schedule.filter(function (ev) {
      var d = L.daysUntil(ev.date, now);
      return d !== null && d >= 0 && ['concert', 'event', 'ticket'].indexOf(ev.category) >= 0;
    }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); })
      .slice(0, 6).forEach(function (ev) {
        cards.push({ kind: 'SCHEDULE · ' + (ev.type_zh || L.scheduleCat(ev.category).zh),
          title: titleOf(ev), ja: ev.title_ja, date: L.formatDateZh(ev.date),
          days: L.daysUntil(ev.date, now), href: '#/schedule' });
      });
    DATA.tickets.forEach(function (t) {
      var dl = L.nextDeadline(t, now);
      var st = L.ticketStatus(t, now);
      if (dl && st.key !== 'ended') {
        cards.push({ kind: 'TICKET · ' + st.label, title: titleOf(t), ja: t.title_ja,
          date: dl.label + ' ' + L.formatCST(dl.at), days: Math.ceil((dl.at - now) / 86400000),
          href: '#/tickets/' + encodeURIComponent(t.id) });
      }
    });
    cards.sort(function (a, b) { return a.days - b.days; });
    cards = cards.slice(0, 8);

    var updated = DATA.meta && DATA.meta.last_updated
      ? L.formatDual(DATA.meta.last_updated) : '暂未更新';
    var unread = unreadCount();

    var html = '<section class="hero">' +
      '<span class="fc-tag">TODAY</span>' +
      '<div class="hero-en">きょうの<em>ICEx</em></div>' +
      '<div class="hero-ja">きみと過ごす、毎日。</div>' +
      '<p class="hero-note">和 ICEx 一起度过的每一天——官方消息、行程与票务抽选，整理成中文陪你追。</p>' +
      '<div class="hero-members" aria-hidden="true">' +
      L.MEMBERS.map(function (m, i) {
        return cube(MEMBER_COLORS[m] || '#fff', 30, i % 2 ? 5 : -6);
      }).join('') + '</div>' +
      '<div class="hero-meta"><span class="hero-pill">最后更新：' + esc(updated) + '</span>' +
      '<a class="hero-pill" href="#/status">来源状态</a>' +
      '<a class="hero-pill" href="#/news">未读消息 <b>' + unread + '</b> 条</a></div>' +
      '</section>';

    if (cards.length) {
      html += '<section class="section">' + secHead('PICK UP', '重点活动') +
        '<div class="carousel">' + cards.map(function (c) {
          return '<article class="carousel-card"><div class="cc-top">' + cube('#ff5da2', 24, -6) +
            '<span class="fc-tag cc-kind">' + esc(c.kind) + '</span></div>' +
            '<h3><a href="' + esc(c.href) + '" style="color:var(--ink)">' + esc(c.title) + '</a></h3>' +
            (c.ja ? '<div class="cc-ja">' + esc(c.ja) + '</div>' : '') +
            '<div class="cc-date">' + esc(c.date) + '</div>' +
            '<div class="cc-count"><span class="num">' + (c.days <= 0 ? '今' : c.days) + '</span>' +
            '<span class="unit">' + (c.days <= 0 ? '就是今天' : '天后') + '</span></div></article>';
        }).join('') + '</div></section>';
    }

    html += '<div class="two-col"><section class="section">' + secHead('TODAY', '今日行程', '<a class="more" href="#/schedule">全部行程 →</a>') +
      (todayEvents.length
        ? '<div class="rows">' + todayEvents.map(function (ev) { return scheduleRow(ev); }).join('') + '</div>'
        : emptyBox('a quiet day', '今天没有公开行程，轻松休息一下，听听歌吧。')) +
      '</section>';

    html += '<section class="section">' + secHead('NEWS', '最新消息', '<a class="more" href="#/news">全部消息 →</a>') +
      (latest.length
        ? '<div class="rows">' + latest.map(function (n) { return newsRow(n, false); }).join('') + '</div>'
        : emptyBox('no news yet', '暂无消息，数据更新后会出现在这里。')) +
      '</section></div>';

    html += '<div class="two-col"><section class="section">' + secHead('TICKET', '正在受付', '<a class="more" href="#/tickets">票务 →</a>') +
      (openTickets.length
        ? '<div class="rows">' + openTickets.map(ticketRow).join('') + '</div>'
        : emptyBox('nothing open', '目前没有正在受付的票务。')) +
      '</section>';

    html += '<section class="section">' + secHead('DEADLINE', '即将截止') +
      (closing.length
        ? '<div class="rows">' + closing.map(function (x) { return ticketRow(x.t); }).join('') + '</div>'
        : emptyBox('all clear', '未来 7 天内没有票务截止节点。')) +
      '</section></div>';

    app.innerHTML = html;
  }

  /* ---------------- NEWS ---------------- */
  var newsState = { q: '', cat: '全部', member: '', range: 'all' };
  function viewNews() {
    var now = new Date();
    var list = DATA.news.filter(function (n) {
      if (newsState.cat !== '全部' && L.newsCategoryZh(n) !== newsState.cat) return false;
      if (newsState.member && !(n.members || []).includes(newsState.member)) return false;
      if (newsState.range !== 'all') {
        var d = L.parseDateTime(n.date);
        if (!d) return false;
        var days = { today: 1, week: 7, month: 31 }[newsState.range];
        if (now - d > days * 86400000) return false;
      }
      if (newsState.q) {
        var hay = [n.title_zh, n.title_ja, n.summary_zh, n.summary_ja, n.source_name]
          .join(' ').toLowerCase();
        if (hay.indexOf(newsState.q.toLowerCase()) < 0) return false;
      }
      return true;
    }).sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });

    var cats = ['全部'].concat(L.NEWS_CATEGORIES);
    var html = pageHead('NEWS', '消息', '官方消息的中文整理，点开可看日文原文与多来源链接。未读 ' + unreadCount() + ' 条。') +
      '<div class="filters">' +
      '<input class="searchbox" type="search" id="news-q" placeholder="搜索标题 / 摘要 / 来源…" value="' + esc(newsState.q) + '">' +
      '<div class="chips">' + cats.map(function (c) {
        return '<button type="button" class="chip' + (newsState.cat === c ? ' on' : '') +
          '" data-action="news-cat" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
      }).join('') + '</div>' +
      '<div class="filter-row"><label>成员 <select id="news-member">' +
      '<option value="">全部成员</option>' + L.MEMBERS.map(function (m) {
        return '<option' + (newsState.member === m ? ' selected' : '') + '>' + esc(m) + '</option>';
      }).join('') + '</select></label>' +
      '<label>时间 <select id="news-range">' +
      [['all', '全部时间'], ['today', '近 1 天'], ['week', '近 7 天'], ['month', '近 31 天']]
        .map(function (o) {
          return '<option value="' + o[0] + '"' + (newsState.range === o[0] ? ' selected' : '') +
            '>' + o[1] + '</option>';
        }).join('') + '</select></label>' +
      '<button type="button" class="btn small ghost" data-action="mark-all-read">全部标为已读</button>' +
      '</div></div>' +
      (list.length
        ? '<div class="rows">' + list.map(function (n) { return newsRow(n, true); }).join('') + '</div>'
        : emptyBox('no results', '没有符合条件的消息，换个筛选试试。'));
    app.innerHTML = html;
    var q = document.getElementById('news-q');
    q.addEventListener('input', function () {
      newsState.q = q.value;
      var pos = q.selectionStart;
      viewNews();
      var q2 = document.getElementById('news-q');
      q2.focus(); q2.setSelectionRange(pos, pos);
    });
    document.getElementById('news-member').addEventListener('change', function (e) {
      newsState.member = e.target.value; viewNews();
    });
    document.getElementById('news-range').addEventListener('change', function (e) {
      newsState.range = e.target.value; viewNews();
    });
  }

  /* ---------------- SCHEDULE ---------------- */
  var schedState = { mode: 'month', cursor: null, selected: null, member: '' };
  function schedFiltered() {
    return DATA.schedule.filter(function (ev) {
      return !schedState.member || (ev.members || []).includes(schedState.member);
    }).sort(function (a, b) {
      return String(a.date || '').localeCompare(String(b.date || '')) ||
        String(a.start_jst || '').localeCompare(String(b.start_jst || ''));
    });
  }
  function eventsOn(key, list) {
    return list.filter(function (ev) { return L.dateKey(ev.date) === key; });
  }
  function keyOf(y, m, d) {
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
  }
  function viewSchedule() {
    if (!schedState.cursor) {
      var t = L.todayKeyCST().split('-');
      schedState.cursor = { y: +t[0], m: +t[1], d: +t[2] };
      schedState.selected = L.todayKeyCST();
    }
    var list = schedFiltered();
    var cur = schedState.cursor;
    var title = '';
    var body = '';

    if (schedState.mode === 'month') {
      title = cur.y + ' 年 ' + cur.m + ' 月';
      var first = new Date(Date.UTC(cur.y, cur.m - 1, 1));
      var startDow = first.getUTCDay();
      var daysInMonth = new Date(Date.UTC(cur.y, cur.m, 0)).getUTCDate();
      var daysPrev = new Date(Date.UTC(cur.y, cur.m - 1, 0)).getUTCDate();
      var cells = '';
      '日一二三四五六'.split('').forEach(function (d) {
        cells += '<div class="dow">' + d + '</div>';
      });
      var total = Math.ceil((startDow + daysInMonth) / 7) * 7;
      for (var i = 0; i < total; i++) {
        var y = cur.y, m = cur.m, d = i - startDow + 1, out = false;
        if (d < 1) { d = daysPrev + d; m--; out = true; }
        if (d > daysInMonth) { d = d - daysInMonth; m++; out = true; }
        if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; }
        var key = keyOf(y, m, d);
        var evs = eventsOn(key, list);
        cells += '<button type="button" class="day-cell' + (out ? ' out' : '') +
          (key === L.todayKeyCST() ? ' today' : '') +
          (key === schedState.selected ? ' selected' : '') +
          '" data-action="pick-day" data-day="' + key + '">' +
          '<span class="dnum">' + d + '</span>' +
          (evs.length ? '<span class="day-dots">' + evs.slice(0, 6).map(function (ev) {
            return '<i style="background:' + L.scheduleCat(ev.category).color + '"></i>';
          }).join('') + '</span>' +
          evs.slice(0, 2).map(function (ev) {
            return '<span class="day-mini">' + esc(titleOf(ev)) + '</span>';
          }).join('') : '') + '</button>';
      }
      body = '<div class="month-grid">' + cells + '</div>' + dayDetail(list);
    } else if (schedState.mode === 'week') {
      var base = new Date(Date.UTC(cur.y, cur.m - 1, cur.d));
      var sunday = new Date(base.getTime() - base.getUTCDay() * 86400000);
      var saturday = new Date(sunday.getTime() + 6 * 86400000);
      title = (sunday.getUTCMonth() + 1) + '月' + sunday.getUTCDate() + '日 – ' +
        (saturday.getUTCMonth() + 1) + '月' + saturday.getUTCDate() + '日';
      body = '<div class="week-list">';
      for (var w = 0; w < 7; w++) {
        var day = new Date(sunday.getTime() + w * 86400000);
        var wkey = keyOf(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate());
        var wevs = eventsOn(wkey, list);
        body += '<div class="day-block"><h3>' + (day.getUTCMonth() + 1) + '月' +
          day.getUTCDate() + '日（周' + L.weekdayZh(wkey) + '）' +
          (wkey === L.todayKeyCST() ? '<span class="tag">今天</span>' : '') + '</h3>' +
          (wevs.length ? '<div class="rows">' + wevs.map(function (ev) { return scheduleRow(ev); }).join('') + '</div>'
            : '<p style="color:var(--ink-3);font-size:13px;margin:4px 0">无行程</p>') + '</div>';
      }
      body += '</div>';
    } else {
      title = '时间线';
      var upcoming = list.filter(function (ev) {
        var d = L.daysUntil(ev.date); return d === null || d >= -1;
      });
      var past = list.filter(function (ev) {
        var d = L.daysUntil(ev.date); return d !== null && d < -1;
      }).reverse();
      function tl(evs) {
        return '<div class="timeline">' + evs.map(function (ev) {
          return '<div class="tl-item"><div class="tl-date">' +
            esc(L.formatDateZh(ev.date)) + '（周' + L.weekdayZh(L.dateKey(ev.date)) + '）</div>' +
            scheduleRow(ev) + '</div>';
        }).join('') + '</div>';
      }
      body = (upcoming.length ? tl(upcoming) : emptyBox('coming soon', '暂无即将到来的行程。')) +
        (past.length ? '<div class="section">' + secHead('ARCHIVE', '已结束') + tl(past) + '</div>' : '');
    }

    var legend = Object.keys(L.SCHEDULE_CATS).map(function (k) {
      var c = L.SCHEDULE_CATS[k];
      return '<span><span class="dot" style="background:' + c.color + '"></span>' + esc(c.zh) + '</span>';
    }).join('');

    app.innerHTML = pageHead('SCHEDULE', '行程', '时间默认显示北京时间（CST），并标注日本时间（JST）。') +
      '<div class="cal-toolbar">' +
      ['month|月', 'week|周', 'timeline|时间线'].map(function (s) {
        var p = s.split('|');
        return '<button type="button" class="chip' + (schedState.mode === p[0] ? ' on' : '') +
          '" data-action="sched-mode" data-mode="' + p[0] + '">' + p[1] + '</button>';
      }).join('') +
      (schedState.mode !== 'timeline'
        ? '<button type="button" class="btn small ghost" data-action="sched-nav" data-dir="-1">‹ 上一' +
          (schedState.mode === 'month' ? '月' : '周') + '</button>' +
          '<span class="cal-title">' + esc(title) + '</span>' +
          '<button type="button" class="btn small ghost" data-action="sched-nav" data-dir="1">下一' +
          (schedState.mode === 'month' ? '月' : '周') + ' ›</button>' +
          '<button type="button" class="btn small" data-action="sched-today">回今天</button>'
        : '<span class="cal-title">' + esc(title) + '</span>') +
      '<span style="flex:1"></span>' +
      '<label style="font-size:13px;color:var(--ink-2)">成员 <select id="sched-member">' +
      '<option value="">全部成员</option>' + L.MEMBERS.map(function (m) {
        return '<option' + (schedState.member === m ? ' selected' : '') + '>' + esc(m) + '</option>';
      }).join('') + '</select></label>' +
      '<button type="button" class="btn small" data-action="copy-ics-url">复制订阅 ICS 地址</button>' +
      '</div>' +
      '<div class="legend">' + legend + '</div>' + body;
    document.getElementById('sched-member').addEventListener('change', function (e) {
      schedState.member = e.target.value; viewSchedule();
    });
  }
  function dayDetail(list) {
    var key = schedState.selected;
    if (!key) return '';
    var evs = eventsOn(key, list);
    return '<section class="section">' +
      secHead('SCHEDULE', esc(L.formatDateZh(key)) + '（周' + L.weekdayZh(key) + '）') +
      (evs.length
        ? '<div class="rows">' + evs.map(function (ev) { return scheduleRow(ev); }).join('') + '</div>'
        : emptyBox('a quiet day', '这一天没有公开行程。')) + '</section>';
  }

  /* ---------------- TICKETS ---------------- */
  var NOTE_STATUSES = ['准备抽票', '已申请', '等待结果', '已中选', '已付款', '未中选'];
  function viewTickets() {
    var now = new Date();
    var order = { lottery_open: 0, presale_open: 0, apply_open: 0, onsale: 0, payment: 1,
      waiting_result: 2, upcoming: 3, tbd: 4, ended: 5 };
    var list = DATA.tickets.slice().sort(function (a, b) {
      var sa = order[L.ticketStatus(a, now).key], sb = order[L.ticketStatus(b, now).key];
      if (sa !== sb) return sa - sb;
      var da = L.nextDeadline(a, now), db = L.nextDeadline(b, now);
      return (da ? da.at : 8e15) - (db ? db.at : 8e15);
    });
    app.innerHTML = pageHead('TICKET', '票务', '抽选、付款、取票节点一目了然；72 小时内的截止会精确倒计时。') +
      (list.length
        ? '<div class="rows">' + list.map(ticketRow).join('') + '</div>'
        : emptyBox('no tickets yet', '暂无票务信息，官方公布受付后会出现在这里。'));
  }
  function kvRow(label, valueHtml) {
    return '<dt>' + esc(label) + '</dt><dd>' +
      (valueHtml ? valueHtml : '<span class="tbd">暂未公布 / 待确认</span>') + '</dd>';
  }
  function dtHtml(v) { return v ? esc(L.formatDual(v)) : ''; }
  function noteBox(t) {
    var note = store.notes[String(t.id)] || {};
    return '<div class="note-box"><h3>我的备注状态</h3>' +
      '<div class="note-status-row">' + NOTE_STATUSES.map(function (s) {
        return '<button type="button" class="chip' + (note.status === s ? ' on' : '') +
          '" data-action="note-status" data-id="' + esc(t.id) + '" data-status="' + esc(s) +
          '">' + esc(s) + '</button>';
      }).join('') + '</div>' +
      '<textarea id="note-text" placeholder="自由备注：申请邮箱、枚数、同行人、付款方式…（只保存在本机浏览器）">' +
      esc(note.note || '') + '</textarea>' +
      '<div class="btn-row"><button type="button" class="btn small solid" data-action="note-save" data-id="' +
      esc(t.id) + '">保存备注</button></div></div>';
  }
  function viewTicketDetail(id) {
    var t = byId(DATA.tickets, id);
    if (!t) {
      app.innerHTML = pageHead('TICKET', '票务', '') +
        emptyBox('not found', '没有找到这条票务，可能已被更新移除。') +
        '<p><a href="#/tickets">← 返回票务列表</a></p>';
      return;
    }
    var now = new Date();
    var st = L.ticketStatus(t, now);
    var dl = L.nextDeadline(t, now);
    var dates = (t.event_dates && t.event_dates.length ? t.event_dates :
      (t.event_date ? [t.event_date] : []));
    var seats = (t.seats || []).map(function (s) {
      return esc(s.name || '席种待确认') + (s.price ? '：' + esc(s.price) : '：价格暂未公布');
    }).join('；');
    var platforms = Array.isArray(t.platforms)
      ? t.platforms.map(function (p) {
          return typeof p === 'string' ? esc(p) : extLink(p.url, p.name || p.url);
        }).filter(Boolean).join('、')
      : esc(t.platforms || '');
    var req = t.requirements || {};
    function reqVal(v) {
      if (v === true) return '需要';
      if (v === false) return '不需要';
      return v ? esc(v) : '';
    }
    var stages = (t.stages || []).map(function (stage) {
      var ss = L.stageStatus(stage, now);
      var cls = ss.key === 'ended' ? 'stage done'
        : (['lottery_open', 'presale_open', 'apply_open', 'onsale', 'payment'].indexOf(ss.key) >= 0
          ? 'stage now' : 'stage');
      return '<div class="' + cls + '"><h3>' + esc(stage.name || '受付阶段') + ' ' +
        statusPill(ss) +
        (ss.nextAt ? countdownHtml(ss.nextAt, ss.nextLabel) : '') + '</h3>' +
        '<dl class="kv">' +
        kvRow('类型', stage.type ? esc(stage.type) : '') +
        kvRow('受付开始', dtHtml(stage.apply_start)) +
        kvRow('受付截止', dtHtml(stage.apply_end)) +
        kvRow('结果公布', dtHtml(stage.result_at)) +
        kvRow('付款截止', dtHtml(stage.payment_deadline)) +
        kvRow('取票开始', dtHtml(stage.ticket_claim_at)) +
        kvRow('备注', stage.notes ? esc(stage.notes) : '') +
        '</dl>' +
        (stage.url ? '<div class="btn-row">' + extLink(stage.url, '前往申请 ↗', 'btn small solid') + '</div>' : '') +
        '</div>';
    }).join('');

    app.innerHTML =
      '<p style="margin:4px 0"><a href="#/tickets">← 返回票务列表</a></p>' +
      '<div class="page-head"><div class="page-head-row">' + cube(secColor('TICKET'), 34, -6) +
      '<div><div class="kicker">TICKET</div>' +
      '<h1>' + esc(titleOf(t)) + ' ' + statusPill(st) + '</h1></div></div>' +
      (t.title_ja && t.title_zh ? '<div class="sub">' + esc(t.title_ja) + '</div>' : '') +
      '</div>' +
      (dl ? '<p>下一个节点：<strong>' + esc(dl.label) + '</strong> ' +
        countdownHtml(dl.at, '') + '（' + esc(L.formatDual(dl.at)) + '）</p>' : '') +
      '<div class="btn-row">' +
      '<button type="button" class="btn small" data-action="fav" data-kind="tickets" data-id="' +
      esc(t.id) + '">' + (isFav('tickets', t.id) ? '♥ 已收藏' : '♡ 收藏') + '</button>' +
      '<button type="button" class="btn small solid" data-action="join-trip" data-kind="tickets" data-id="' +
      esc(t.id) + '">加入远征计划</button>' +
      (t.url ? extLink(t.url, '官方页面 ↗', 'btn small') : '') + '</div>' +
      '<dl class="kv">' +
      kvRow('活动日期', dates.length ? esc(dates.map(function (d) {
        return L.formatDateZh(d) + '（周' + L.weekdayZh(L.dateKey(d)) + '）';
      }).join('、')) : '') +
      kvRow('ICEx 出演日', (t.icex_dates || []).length
        ? esc(t.icex_dates.map(L.formatDateZh).join('、')) : '') +
      kvRow('城市 / 场馆', (t.city || t.venue)
        ? esc([t.city, t.venue].filter(Boolean).join(' · ')) : '') +
      kvRow('开场 / 开演', (t.doors_jst || t.starts_jst)
        ? esc('开场 ' + (t.doors_jst ? L.formatDual(L.parseWithDate(dates[0], t.doors_jst)) : '暂未公布') +
          '；开演 ' + (t.starts_jst ? L.formatDual(L.parseWithDate(dates[0], t.starts_jst)) : '暂未公布')) : '') +
      kvRow('活动类型', t.event_type ? esc(t.event_type) : '') +
      kvRow('其他出演', (t.other_artists || []).length ? esc(t.other_artists.join('、')) : '') +
      kvRow('席种 / 价格', seats) +
      kvRow('售票平台', platforms) +
      kvRow('信息来源', t.source ? esc(t.source) : '') +
      '</dl>' +
      '<section class="section">' + secHead('STAGE', '受付阶段') +
      (stages ? '<div class="stage-timeline">' + stages + '</div>'
        : emptyBox('to be announced', '受付阶段暂未公布，官方公布后会自动更新。')) +
      '</section>' +
      '<section class="section">' + secHead('RULE', '申请要求') +
      '<dl class="kv">' +
      kvRow('会员资格', reqVal(req.membership)) +
      kvRow('日本手机号', reqVal(req.phone_jp)) +
      kvRow('本人确认', reqVal(req.id_check)) +
      kvRow('海外申请', reqVal(req.overseas)) +
      kvRow('同行者', reqVal(req.companion)) +
      kvRow('每人上限', reqVal(req.max_per_person)) +
      '</dl>' +
      (t.notes_ja ? '<div class="news-detail"><h4>官方备注（日文）</h4>' + esc(t.notes_ja) + '</div>' : '') +
      '</section>' +
      '<section class="section">' + secHead('ARCHIVE', '往年参考') +
      emptyBox('no reference yet',
        '暂无往年同活动参考数据。本站只展示官方公布信息，不编造往年价格与中选率；有可靠来源后会在这里补充。') +
      '</section>' + noteBox(t);
  }


  /* ---------------- TRIP （我的远征计划） ----------------
     All trip data lives in localStorage only, never in the repo. */
  var tripDraft = null;
  var tripPrefill = null;
  function money(n, cur) {
    var v = Math.round(n * 100) / 100;
    return (cur === 'JPY' ? '¥' : '￥') + v.toLocaleString('zh-CN');
  }
  function budgetLines(expenses) {
    var s = L.budgetSummary(expenses);
    return ['CNY', 'JPY'].filter(function (c) { return s[c].total !== 0; })
      .map(function (c) {
        return '<span>预算 ' + money(s[c].total, c) + '（已付 ' + money(s[c].paid, c) +
          ' · 待付 ' + money(s[c].unpaid, c) + '）</span>';
      }).join('');
  }
  function viewTrip() {
    var trips = store.trips.slice().sort(function (a, b) {
      return String(a.eventDate || '9999').localeCompare(String(b.eventDate || '9999'));
    });
    var cards = trips.map(function (t) {
      var d = L.daysUntil(t.eventDate);
      var todosDone = t.todos.filter(function (x) { return x.done; }).length;
      return '<article class="trip-card">' + dateBlock(t.eventDate) +
        '<div class="row-main">' +
        '<div class="row-title"><a href="#/trip/' + encodeURIComponent(t.id) + '">' +
        esc(t.name || t.eventName || '未命名远征') + '</a>' +
        '<span class="tag lav">' + esc(t.lottery.status) + '</span></div>' +
        (t.eventName && t.name ? '<div class="row-ja">' + esc(t.eventName) + '</div>' : '') +
        '<div class="row-meta">' +
        (t.eventDate ? '<span>' + esc(L.formatDateZh(t.eventDate)) + '（周' +
          L.weekdayZh(L.dateKey(t.eventDate)) + '）</span>' : '<span class="tbd">演出日期未定</span>') +
        ((t.city || t.venue) ? '<span>' + esc([t.city, t.venue].filter(Boolean).join(' · ')) + '</span>' : '') +
        budgetLines(t.expenses) +
        (t.todos.length ? '<span>待办 ' + todosDone + '/' + t.todos.length + '</span>' : '') +
        '</div>' +
        '<div class="btn-row"><a class="btn small solid" href="#/trip/' +
        encodeURIComponent(t.id) + '">打开计划</a>' +
        '<button type="button" class="btn small ghost" data-action="trip-del" data-id="' +
        esc(t.id) + '">删除</button></div>' +
        '</div>' +
        '<div class="trip-count"><span class="num">' +
        (d === null ? '—' : d === 0 ? '今' : Math.abs(d)) + '</span>' +
        '<span class="unit">' + esc(L.tripCountdownText(t.eventDate)) + '</span></div>' +
        '</article>';
    }).join('');
    app.innerHTML = pageHead('TRIP', '我的远征计划',
      '演出、抽票、机票、酒店、交通、预算放在一起。数据只保存在这台设备上。') +
      '<div class="btn-row" style="margin-bottom:14px">' +
      '<a class="btn solid" href="#/trip/new">＋ 新建远征计划</a></div>' +
      (trips.length ? '<div class="trip-list">' + cards + '</div>'
        : '<div class="empty"><span class="en">My TRiP</span>' +
          '还没有远征计划。下次去日本看 ICEx 时，把抽票进度、机票酒店和预算都记在这里，' +
          '出发前打开这一页就够了。<br><br>' +
          '<a class="btn solid" href="#/trip/new">＋ 新建第一个计划</a></div>');
  }
  function field(label, bind, value, type, placeholder) {
    return '<label class="tf"><span>' + esc(label) + '</span>' +
      '<input type="' + (type || 'text') + '" data-bind="' + bind + '" value="' +
      esc(value || '') + '"' + (placeholder ? ' placeholder="' + esc(placeholder) + '"' : '') +
      '></label>';
  }
  function selectField(label, bind, value, options) {
    return '<label class="tf"><span>' + esc(label) + '</span>' +
      '<select data-bind="' + bind + '">' + options.map(function (o) {
        var v = Array.isArray(o) ? o[0] : o, txt = Array.isArray(o) ? o[1] : o;
        return '<option value="' + esc(v) + '"' + (String(value) === String(v) ? ' selected' : '') +
          '>' + esc(txt) + '</option>';
      }).join('') + '</select></label>';
  }
  function tripSourceOptions(t) {
    var opts = [['', '手动填写（不关联）']];
    DATA.tickets.forEach(function (x) {
      opts.push(['tickets:' + x.id, '票务 · ' + titleOf(x)]);
    });
    DATA.schedule.filter(function (ev) {
      var d = L.daysUntil(ev.date);
      return d !== null && d >= 0 && ['concert', 'event'].indexOf(ev.category) >= 0;
    }).slice(0, 40).forEach(function (ev) {
      opts.push(['schedule:' + ev.id,
        '行程 · ' + L.formatDateZh(ev.date) + ' ' + titleOf(ev)]);
    });
    return opts;
  }
  function viewTripEdit(id) {
    var isNew = id === 'new';
    if (!tripDraft || tripDraft.id !== id) {
      if (isNew) {
        tripDraft = L.emptyTrip(tripPrefill || {});
        tripDraft.id = 'new';
        tripPrefill = null;
      } else {
        var found = null;
        store.trips.forEach(function (x) { if (x.id === id) found = x; });
        if (!found) {
          app.innerHTML = pageHead('TRIP', '我的远征计划', '') +
            emptyBox('not found', '没有找到这个远征计划，可能已被删除。') +
            '<p><a href="#/trip">← 返回远征列表</a></p>';
          return;
        }
        tripDraft = L.normalizeTrip(JSON.parse(JSON.stringify(found)));
      }
    }
    var t = tripDraft;
    var sourceVal = t.sourceType && t.sourceId ? t.sourceType + ':' + t.sourceId : '';
    function flightFields(which, title) {
      var f = t.flights[which];
      return '<h4>' + title + '</h4><div class="tf-grid">' +
        field('日期时间', 'flights.' + which + '.datetime', f.datetime, 'datetime-local') +
        field('航班号', 'flights.' + which + '.flightNo', f.flightNo, 'text', '例如 NH968') +
        field('机场', 'flights.' + which + '.airport', f.airport, 'text', '例如 上海浦东 → 羽田') +
        field('价格', 'flights.' + which + '.price', f.price, 'text', '例如 ￥2,800') +
        field('订单号 / 备注', 'flights.' + which + '.orderNote', f.orderNote) +
        '</div>';
    }
    var transportRows = t.transports.map(function (r, i) {
      return '<div class="dyn-row">' +
        '<input type="date" data-row="transports" data-i="' + i + '" data-field="date" value="' + esc(r.date || '') + '">' +
        '<input type="text" data-row="transports" data-i="' + i + '" data-field="route" placeholder="路线（机场→酒店）" value="' + esc(r.route || '') + '">' +
        '<input type="text" data-row="transports" data-i="' + i + '" data-field="mode" placeholder="方式（电车/巴士）" value="' + esc(r.mode || '') + '">' +
        '<input type="text" inputmode="decimal" data-row="transports" data-i="' + i + '" data-field="cost" placeholder="费用" value="' + esc(r.cost || '') + '">' +
        '<input type="text" data-row="transports" data-i="' + i + '" data-field="note" placeholder="备注" value="' + esc(r.note || '') + '">' +
        '<button type="button" class="btn small ghost" data-action="trip-row-del" data-row="transports" data-i="' + i + '">删</button></div>';
    }).join('');
    var expenseRows = t.expenses.map(function (r, i) {
      return '<div class="dyn-row expense-row">' +
        '<select data-row="expenses" data-i="' + i + '" data-field="category">' +
        L.EXPENSE_CATEGORIES.map(function (c) {
          return '<option' + (r.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
        }).join('') + '</select>' +
        '<input type="text" inputmode="decimal" data-row="expenses" data-i="' + i + '" data-field="amount" placeholder="金额" value="' + esc(r.amount || '') + '">' +
        '<select data-row="expenses" data-i="' + i + '" data-field="currency">' +
        ['CNY', 'JPY'].map(function (c) {
          return '<option' + ((r.currency || 'CNY') === c ? ' selected' : '') + '>' + c + '</option>';
        }).join('') + '</select>' +
        '<select data-row="expenses" data-i="' + i + '" data-field="paid">' +
        [['', '待付'], ['paid', '已付']].map(function (o) {
          var on = (r.paid === true || r.paid === 'paid') ? o[0] === 'paid' : o[0] === '';
          return '<option value="' + o[0] + '"' + (on ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select>' +
        '<button type="button" class="btn small ghost" data-action="trip-row-del" data-row="expenses" data-i="' + i + '">删</button></div>';
    }).join('');
    var todoRows = t.todos.map(function (r, i) {
      return '<div class="todo-row">' +
        '<input type="checkbox" data-todo-i="' + i + '"' + (r.done ? ' checked' : '') + '>' +
        '<input type="text" data-row="todos" data-i="' + i + '" data-field="text" value="' + esc(r.text || '') + '">' +
        '<button type="button" class="btn small ghost" data-action="trip-row-del" data-row="todos" data-i="' + i + '">删</button></div>';
    }).join('');

    app.innerHTML =
      '<p style="margin:4px 0"><a href="#/trip">← 返回远征列表</a></p>' +
      pageHead('TRIP', isNew ? '新建远征计划' : '远征计划',
        '距演出：' + L.tripCountdownText(t.eventDate) + '。填多少算多少，随时回来补。') +
      '<div id="trip-form">' +
      '<section class="panel trip-panel"><h3>演出</h3>' +
      '<label class="tf"><span>关联演出（从票务/行程带入）</span>' +
      '<select id="trip-source">' + tripSourceOptions(t).map(function (o) {
        return '<option value="' + esc(o[0]) + '"' + (sourceVal === o[0] ? ' selected' : '') +
          '>' + esc(o[1]) + '</option>';
      }).join('') + '</select></label>' +
      '<div class="tf-grid">' +
      field('计划名', 'name', t.name, 'text', '例如：2027 东京远征') +
      field('演出名称', 'eventName', t.eventName) +
      field('演出日期', 'eventDate', t.eventDate, 'date') +
      field('城市', 'city', t.city, 'text', '例如：东京') +
      field('场馆', 'venue', t.venue) +
      '</div></section>' +
      '<section class="panel trip-panel"><h3>抽票进度</h3><div class="tf-grid">' +
      selectField('状态', 'lottery.status', t.lottery.status, L.LOTTERY_STATUSES) +
      field('申请截止', 'lottery.applyDeadline', t.lottery.applyDeadline, 'date') +
      field('结果公布', 'lottery.resultAt', t.lottery.resultAt, 'date') +
      field('付款截止', 'lottery.paymentDeadline', t.lottery.paymentDeadline, 'date') +
      field('申请平台', 'lottery.platform', t.lottery.platform, 'text', 'eplus / Lawson / FC…') +
      field('账号 / 申请备注', 'lottery.note', t.lottery.note) +
      '</div></section>' +
      '<section class="panel trip-panel"><h3>机票</h3>' +
      flightFields('out', '去程') + flightFields('back', '返程') + '</section>' +
      '<section class="panel trip-panel"><h3>酒店</h3><div class="tf-grid">' +
      field('酒店名称', 'hotel.name', t.hotel.name) +
      field('入住', 'hotel.checkin', t.hotel.checkin, 'date') +
      field('退房', 'hotel.checkout', t.hotel.checkout, 'date') +
      field('价格', 'hotel.price', t.hotel.price) +
      field('地址 / 备注', 'hotel.addressNote', t.hotel.addressNote) +
      '</div></section>' +
      '<section class="panel trip-panel"><h3>当地交通</h3>' +
      (transportRows || '<p>还没有交通安排。</p>') +
      '<div class="btn-row"><button type="button" class="btn small" data-action="trip-row-add" data-row="transports">＋ 添加交通</button></div></section>' +
      '<section class="panel trip-panel"><h3>预算</h3>' +
      (expenseRows || '<p>还没有支出记录。</p>') +
      '<div id="budget-summary" class="budget-summary">' +
      (budgetLines(t.expenses) || '<span>暂无预算汇总</span>') + '</div>' +
      '<div class="btn-row"><button type="button" class="btn small" data-action="trip-row-add" data-row="expenses">＋ 添加支出</button></div></section>' +
      '<section class="panel trip-panel"><h3>待办清单</h3>' + todoRows +
      '<div class="btn-row"><button type="button" class="btn small" data-action="trip-row-add" data-row="todos">＋ 添加待办</button></div></section>' +
      '<section class="panel trip-panel"><h3>自由备注</h3>' +
      '<textarea data-bind="note" placeholder="同行人、想吃的店、应援计划…">' + esc(t.note || '') + '</textarea></section>' +
      '<div class="btn-row trip-actions">' +
      '<button type="button" class="btn solid" data-action="trip-save">保存计划</button>' +
      (isNew ? '' : '<button type="button" class="btn ghost" data-action="trip-del" data-id="' +
        esc(t.id) + '">删除计划</button>') +
      '</div></div>';

    document.getElementById('trip-source').addEventListener('change', function (e) {
      syncTripDraft();
      var v = e.target.value;
      if (!v) { tripDraft.sourceType = ''; tripDraft.sourceId = ''; return; }
      var kind = v.split(':')[0], sid = v.slice(kind.length + 1);
      var item = byId(kind === 'tickets' ? DATA.tickets : DATA.schedule, sid);
      if (!item) return;
      tripDraft.sourceType = kind; tripDraft.sourceId = sid;
      tripDraft.eventName = titleOf(item);
      if (!tripDraft.name) tripDraft.name = titleOf(item) + ' 远征';
      if (kind === 'tickets') {
        tripDraft.eventDate = L.dateKey((item.icex_dates && item.icex_dates[0]) ||
          (item.event_dates && item.event_dates[0]) || item.event_date);
        tripDraft.city = item.city || tripDraft.city;
        tripDraft.venue = item.venue || tripDraft.venue;
        var dl = L.nextDeadline(item);
        if (dl && dl.label === '受付截止') tripDraft.lottery.applyDeadline = L.dateKey(dl.at.toISOString());
      } else {
        tripDraft.eventDate = L.dateKey(item.date);
        tripDraft.venue = item.venue || tripDraft.venue;
      }
      var keepId = tripDraft.id;
      var draft = tripDraft; tripDraft = null;
      tripDraft = draft; tripDraft.id = keepId;
      viewTripEdit(keepId);
    });
    document.getElementById('trip-form').addEventListener('change', function () {
      syncTripDraft();
      var el = document.getElementById('budget-summary');
      if (el) el.innerHTML = budgetLines(tripDraft.expenses) || '<span>暂无预算汇总</span>';
    });
  }
  function setPath(obj, path, value) {
    var parts = path.split('.'), cur = obj;
    for (var i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
    cur[parts[parts.length - 1]] = value;
  }
  function syncTripDraft() {
    if (!tripDraft) return;
    app.querySelectorAll('[data-bind]').forEach(function (el) {
      setPath(tripDraft, el.getAttribute('data-bind'), el.value);
    });
    app.querySelectorAll('[data-row]').forEach(function (el) {
      var row = el.getAttribute('data-row'), i = +el.getAttribute('data-i');
      if (tripDraft[row] && tripDraft[row][i]) {
        tripDraft[row][i][el.getAttribute('data-field')] = el.value;
      }
    });
    app.querySelectorAll('[data-todo-i]').forEach(function (el) {
      var i = +el.getAttribute('data-todo-i');
      if (tripDraft.todos[i]) tripDraft.todos[i].done = el.checked;
    });
  }
  function prefillFromItem(kind, item) {
    var pre = { sourceType: kind, sourceId: String(item.id),
      eventName: titleOf(item), name: titleOf(item) + ' 远征' };
    if (kind === 'tickets') {
      pre.eventDate = L.dateKey((item.icex_dates && item.icex_dates[0]) ||
        (item.event_dates && item.event_dates[0]) || item.event_date);
      pre.city = item.city || ''; pre.venue = item.venue || '';
      var st = L.ticketStatus(item);
      pre.lottery = { status: st.key === 'waiting_result' ? '等待结果' : '准备抽票',
        platform: Array.isArray(item.platforms)
          ? item.platforms.map(function (p) { return typeof p === 'string' ? p : p.name; })
              .filter(Boolean).join(' / ') : '' };
      var dl = L.nextDeadline(item);
      if (dl && dl.label === '受付截止') pre.lottery.applyDeadline = L.dateKey(dl.at.toISOString());
    } else {
      pre.eventDate = L.dateKey(item.date);
      pre.venue = item.venue || '';
    }
    return pre;
  }


  /* ---------------- STATUS ---------------- */
  function statusListHtml() {
    var sources = (DATA.status && DATA.status.sources) || [];
    if (!sources.length) return emptyBox('no status yet', '暂无来源状态数据，抓取运行后会显示每个来源的健康情况。');
    return '<div class="rows">' + sources.map(function (s) {
      var st = String(s.status || '');
      var cls = /ok|success|healthy/i.test(st) ? 'status-ok'
        : /error|fail/i.test(st) ? 'status-err' : 'status-warn';
      return '<div class="row"><div class="row-main">' +
        '<div class="row-title">' + esc(s.name || s.id || '来源') +
        ' <span class="' + cls + '" style="font-size:12.5px">● ' + esc(st || '未知') + '</span></div>' +
        '<div class="row-meta">' +
        (s.count !== undefined && s.count !== null ? '<span>条目 ' + esc(s.count) + '</span>' : '') +
        (s.last_success ? '<span>上次成功 ' + esc(L.formatDual(s.last_success)) + '</span>' : '') +
        (s.last_attempt ? '<span>上次尝试 ' + esc(L.formatDual(s.last_attempt)) + '</span>' : '') +
        '</div>' +
        (s.error ? '<div class="changed">错误：' + esc(s.error) + '</div>' : '') +
        (s.note ? '<div class="row-summary">' + esc(s.note) + '</div>' : '') +
        (s.url ? '<div class="source-links">' + extLink(s.url, '来源页面 ↗') + '</div>' : '') +
        '</div></div>';
    }).join('') + '</div>';
  }
  function viewStatus() {
    var updated = DATA.meta && DATA.meta.last_updated ? L.formatDual(DATA.meta.last_updated) : '暂未更新';
    var counts = DATA.meta && DATA.meta.counts
      ? Object.keys(DATA.meta.counts).map(function (k) {
          return k + ' ' + DATA.meta.counts[k];
        }).join(' · ') : '';
    app.innerHTML = pageHead('SOURCE', '来源状态',
      '最后更新：' + updated + (counts ? '；数据量：' + counts : '')) + statusListHtml();
  }

  /* ---------------- ME ---------------- */
  var REMIND_TYPES = [
    ['news', '新消息', '官方发布新消息时在站内提示'],
    ['schedule', '行程更新', '新增或变更行程'],
    ['ticket_open', '票务开始受付', '抽选 / 一般发售开始'],
    ['ticket_deadline', '票务截止临近', '截止前 72 小时内重点提示']
  ];
  function watchLabel(w) {
    if (typeof w === 'string') return w;
    return w.name_zh || w.keyword || w.name || w.title || JSON.stringify(w);
  }
  function viewMe() {
    var favNews = DATA.news.filter(function (n) { return isFav('news', n.id); });
    var favSched = DATA.schedule.filter(function (ev) { return isFav('schedule', ev.id); });
    var favTickets = DATA.tickets.filter(function (t) { return isFav('tickets', t.id); });
    var notedTickets = DATA.tickets.filter(function (t) {
      var n = store.notes[String(t.id)];
      return n && (n.status || n.note);
    });

    function favSection(title, en, rowsHtml, emptyZh) {
      return '<section class="section">' + secHead(en_norm_local(en), esc(title)) +
        (rowsHtml ? '<div class="rows">' + rowsHtml + '</div>' : emptyBox('empty', emptyZh)) +
        '</section>';
    }

    var remind = '<div class="panel"><h3>提醒设置</h3>' +
      '<div class="switch-row"><div class="grow">站内未读提示<div class="desc">在导航与首页显示未读消息数</div></div>' +
      '<label class="switch"><input type="checkbox" id="set-unread"' +
      (store.settings.inAppUnread === false ? '' : ' checked') + '><i></i></label></div>' +
      REMIND_TYPES.map(function (r) {
        var on = store.settings.types[r[0]] !== false;
        return '<div class="switch-row"><div class="grow">关注：' + esc(r[1]) +
          '<div class="desc">' + esc(r[2]) + '</div></div>' +
          '<label class="switch"><input type="checkbox" data-remind="' + r[0] + '"' +
          (on ? ' checked' : '') + '><i></i></label></div>';
      }).join('') +
      '<p><strong>外部推送：未启用。</strong>本站是静态站点，尚未配置推送服务（如 Web Push / 邮件 / 机器人），' +
      '以上开关只影响站内提示与未读统计，不会向手机发送通知。如需启用，需要另行配置推送服务与订阅流程，' +
      '配置完成后会在这里说明。</p></div>';

    var watch = '<div class="panel"><h3>重点关注</h3>' +
      '<p>本地关键词保存在本机浏览器，用于个人标记；要让抓取任务同步关注，需要把关键词写入仓库的 ' +
      '<code>config/watchlist.json</code> 并提交（本站前端不会直接改仓库）。</p>' +
      (DATA.watchlist.length
        ? '<p>仓库 watchlist 当前：' + DATA.watchlist.map(function (w) {
            return '<span class="tag lav">' + esc(watchLabel(w)) + '</span>';
          }).join('') + '</p>' : '<p>仓库 watchlist 暂无数据或尚未配置。</p>') +
      '<div id="watch-list">' + (store.watch.length
        ? store.watch.map(function (w, i) {
            return '<div class="watch-row"><span class="grow">' + esc(w) + '</span>' +
              '<button type="button" class="btn small ghost" data-action="watch-del" data-i="' + i +
              '">删除</button></div>';
          }).join('')
        : '<p>还没有本地关注关键词。</p>') + '</div>' +
      '<div class="filter-row" style="margin-top:10px">' +
      '<input type="text" id="watch-input" placeholder="例如：志賀李玖 / 抽選 / ライブ" style="flex:1;min-width:180px">' +
      '<button type="button" class="btn small solid" data-action="watch-add">添加</button></div></div>';

    var backup = '<div class="panel"><h3>收藏与备注备份</h3>' +
      '<p>收藏、已读、票务备注、远征计划与设置都只保存在本机浏览器（localStorage）。换设备前请导出 JSON，再在新设备导入。</p>' +
      '<div class="btn-row"><button type="button" class="btn small solid" data-action="export">导出 JSON</button>' +
      '<label class="btn small" for="import-file">导入 JSON</label>' +
      '<input type="file" id="import-file" accept="application/json,.json" hidden></div></div>';

    app.innerHTML = pageHead('MY PAGE', '我的', '收藏、票务备注与提醒设置，都只保存在这台设备上。') +
      favSection('收藏的票务', 'TiCKET', favTickets.map(ticketRow).join(''), '还没有收藏票务，去票务页点 ♡ 收藏。') +
      favSection('票务备注状态', 'My NOTE', notedTickets.map(function (t) {
        var n = store.notes[String(t.id)];
        return '<div class="row"><div class="row-main"><div class="row-title">' +
          '<a href="#/tickets/' + encodeURIComponent(t.id) + '">' + esc(titleOf(t)) + '</a>' +
          (n.status ? ' <span class="tag lav">' + esc(n.status) + '</span>' : '') + '</div>' +
          (n.note ? '<div class="row-summary">' + esc(n.note) + '</div>' : '') +
          '</div></div>';
      }).join(''), '还没有票务备注，在票务详情页可以设置状态与备注。') +
      favSection('收藏的行程', 'SCHEDULE', favSched.map(function (ev) { return scheduleRow(ev); }).join(''), '还没有收藏行程。') +
      favSection('收藏的消息', 'NeWS', favNews.map(function (n) { return newsRow(n, false); }).join(''), '还没有收藏消息。') +
      '<section class="section">' + secHead('TRIP', '我的远征计划', '<a class="more" href="#/trip">打开 →</a>') +
      '<div class="panel"><p>' + (store.trips.length
        ? '已有 ' + store.trips.length + ' 个远征计划，抽票、机票、酒店、预算都在那里管理。'
        : '还没有远征计划，去日本看 ICEx 前把抽票、机票、酒店和预算记在一起。') +
      '</p><div class="btn-row"><a class="btn small solid" href="#/trip">我的远征计划</a>' +
      '<a class="btn small" href="#/trip/new">＋ 新建计划</a></div></div></section>' +
      '<section class="section">' + secHead('SETTING', '设置') +
      remind + watch + backup + '</section>' +
      '<section class="section">' + secHead('SOURCE', '来源状态', '<a class="more" href="#/status">详情 →</a>') + statusListHtml() + '</section>';

    document.getElementById('set-unread').addEventListener('change', function (e) {
      store.settings.inAppUnread = e.target.checked;
      lsSet(LS.settings, store.settings); updateBadges();
    });
    app.querySelectorAll('[data-remind]').forEach(function (el) {
      el.addEventListener('change', function () {
        store.settings.types[el.getAttribute('data-remind')] = el.checked;
        lsSet(LS.settings, store.settings);
      });
    });
    document.getElementById('import-file').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (!file) return;
      file.text().then(function (text) {
        var data = L.normalizeBackup(JSON.parse(text));
        store.favs = data.favs; lsSet(LS.favs, store.favs);
        store.notes = data.notes; lsSet(LS.notes, store.notes);
        store.read = data.read; lsSet(LS.read, store.read);
        store.settings = data.settings; lsSet(LS.settings, store.settings);
        store.watch = data.watch; lsSet(LS.watch, store.watch);
        store.trips = data.trips; saveTrips();
        if (data.readBaseline) {
          store.baseline = data.readBaseline; lsSet(LS.baseline, store.baseline);
        }
        toast('导入成功');
        updateBadges(); viewMe();
      }).catch(function () { toast('导入失败：文件不是有效的备份 JSON'); });
    });
  }

  /* ---------------- router ---------------- */
  function currentRoute() {
    var h = location.hash.replace(/^#/, '') || '/';
    var parts = h.split('/').filter(Boolean);
    return parts;
  }
  function render(keepScroll) {
    if (!loaded) return;
    var scrollY = window.scrollY;
    var parts = currentRoute();
    var page = parts[0] || 'home';
    if (page === 'materials') {
      /* materials page removed: old links land on home */
      if (window.history && history.replaceState) history.replaceState(null, '', '#/');
      page = 'home';
    }
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-nav') === page);
    });
    window.scrollTo(0, keepScroll ? scrollY : 0);
    if (page === 'home') viewHome();
    else if (page === 'news') viewNews();
    else if (page === 'schedule') viewSchedule();
    else if (page === 'tickets' && parts[1]) viewTicketDetail(decodeURIComponent(parts[1]));
    else if (page === 'tickets') viewTickets();
    else if (page === 'trip' && parts[1]) viewTripEdit(decodeURIComponent(parts[1]));
    else if (page === 'trip') { tripDraft = null; viewTrip(); }
    else if (page === 'me') viewMe();
    else if (page === 'status') viewStatus();
    else viewHome();
    updateBadges();
  }
  window.addEventListener('hashchange', function () { render(false); });

  /* ---------------- global actions ---------------- */
  document.addEventListener('click', function (e) {
    var newsLink = e.target.closest('[data-news-row] a');
    if (newsLink) markRead(newsLink.closest('[data-news-row]').getAttribute('data-news-row'));
    var el = e.target.closest('[data-action]');
    if (!el) return;
    var action = el.getAttribute('data-action');
    var id = el.getAttribute('data-id');
    if (action === 'fav') {
      var noteEl = document.getElementById('note-text');
      if (noteEl && el.getAttribute('data-kind') === 'tickets') {
        store.notes[String(id)] = store.notes[String(id)] || {};
        store.notes[String(id)].note = noteEl.value;
        lsSet(LS.notes, store.notes);
      }
      var on = toggleFav(el.getAttribute('data-kind'), id);
      toast(on ? '已收藏' : '已取消收藏');
      render(true);
    } else if (action === 'expand-news') {
      markRead(id);
      var detail = document.getElementById('news-detail-' + id);
      if (detail) {
        detail.hidden = !detail.hidden;
        el.textContent = detail.hidden ? '展开详情' : '收起详情';
      }
      var row = document.querySelector('[data-news-row="' + CSS.escape(String(id)) + '"]');
      if (row) row.classList.add('is-read');
    } else if (action === 'mark-all-read') {
      DATA.news.forEach(function (n) {
        if (!isRead(n.id)) store.read.push(String(n.id));
      });
      store.baseline = L.makeReadBaseline(DATA.news);
      lsSet(LS.baseline, store.baseline);
      lsSet(LS.read, store.read); updateBadges(); viewNews();
      toast('已全部标为已读');
    } else if (action === 'news-cat') {
      newsState.cat = el.getAttribute('data-cat'); viewNews();
    } else if (action === 'sched-mode') {
      schedState.mode = el.getAttribute('data-mode'); viewSchedule();
    } else if (action === 'sched-nav') {
      var dir = +el.getAttribute('data-dir'), cur = schedState.cursor;
      if (schedState.mode === 'month') {
        cur.m += dir;
        if (cur.m < 1) { cur.m = 12; cur.y--; }
        if (cur.m > 12) { cur.m = 1; cur.y++; }
      } else {
        var d = new Date(Date.UTC(cur.y, cur.m - 1, cur.d + dir * 7));
        cur.y = d.getUTCFullYear(); cur.m = d.getUTCMonth() + 1; cur.d = d.getUTCDate();
      }
      viewSchedule();
    } else if (action === 'sched-today') {
      var t = L.todayKeyCST().split('-');
      schedState.cursor = { y: +t[0], m: +t[1], d: +t[2] };
      schedState.selected = L.todayKeyCST();
      viewSchedule();
    } else if (action === 'pick-day') {
      schedState.selected = el.getAttribute('data-day');
      var p = schedState.selected.split('-');
      schedState.cursor = { y: +p[0], m: +p[1], d: +p[2] };
      viewSchedule();
    } else if (action === 'ics') {
      var ev = byId(DATA.schedule, id);
      if (!ev) return;
      var blob = new Blob([L.buildICS(ev)], { type: 'text/calendar;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'icex-' + String(ev.id).replace(/[^\w-]/g, '') + '.ics';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      toast('ICS 已下载');
    } else if (action === 'copy-ics-url') {
      var url = new URL('data/calendar.ics', location.href).href;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () {
          toast('订阅地址已复制：' + url);
        }, function () { toast(url); });
      } else { toast(url); }
    } else if (action === 'note-status') {
      var key = String(id);
      var nt = document.getElementById('note-text');
      if (nt) {
        store.notes[key] = store.notes[key] || {};
        store.notes[key].note = nt.value;
      }
      store.notes[key] = store.notes[key] || {};
      store.notes[key].status = store.notes[key].status === el.getAttribute('data-status')
        ? '' : el.getAttribute('data-status');
      lsSet(LS.notes, store.notes);
      viewTicketDetail(id);
    } else if (action === 'note-save') {
      var k2 = String(id);
      store.notes[k2] = store.notes[k2] || {};
      store.notes[k2].note = document.getElementById('note-text').value;
      lsSet(LS.notes, store.notes);
      toast('备注已保存到本机');
    } else if (action === 'watch-add') {
      var input = document.getElementById('watch-input');
      var v = input.value.trim();
      if (v && store.watch.indexOf(v) < 0) {
        store.watch.push(v); lsSet(LS.watch, store.watch); viewMe();
      }
    } else if (action === 'watch-del') {
      store.watch.splice(+el.getAttribute('data-i'), 1);
      lsSet(LS.watch, store.watch); viewMe();
    } else if (action === 'join-trip') {
      var kind = el.getAttribute('data-kind');
      var item = byId(kind === 'tickets' ? DATA.tickets : DATA.schedule, id);
      if (!item) return;
      tripDraft = null;
      tripPrefill = prefillFromItem(kind, item);
      location.hash = '#/trip/new';
      if (currentRoute()[0] === 'trip') render(false);
    } else if (action === 'trip-row-add') {
      syncTripDraft();
      var rowName = el.getAttribute('data-row');
      if (rowName === 'transports') tripDraft.transports.push({ date: '', route: '', mode: '', cost: '', note: '' });
      else if (rowName === 'expenses') tripDraft.expenses.push({ category: '门票', amount: '', currency: 'CNY', paid: '' });
      else if (rowName === 'todos') tripDraft.todos.push({ text: '', done: false });
      viewTripEdit(tripDraft.id);
    } else if (action === 'trip-row-del') {
      syncTripDraft();
      tripDraft[el.getAttribute('data-row')].splice(+el.getAttribute('data-i'), 1);
      viewTripEdit(tripDraft.id);
    } else if (action === 'trip-save') {
      syncTripDraft();
      var saving = L.normalizeTrip(tripDraft);
      if (!saving.name && !saving.eventName) { toast('先填计划名或演出名称吧'); return; }
      saving.updatedAt = new Date().toISOString();
      if (saving.id === 'new') {
        saving.id = L.emptyTrip().id;
        store.trips.push(saving);
      } else {
        var replaced = false;
        store.trips = store.trips.map(function (x) {
          if (x.id === saving.id) { replaced = true; return saving; }
          return x;
        });
        if (!replaced) store.trips.push(saving);
      }
      saveTrips();
      tripDraft = null;
      toast('远征计划已保存到本机');
      location.hash = '#/trip';
    } else if (action === 'trip-del') {
      var target = null;
      store.trips.forEach(function (x) { if (x.id === String(id)) target = x; });
      var label = target ? (target.name || target.eventName || '这个计划') : '这个计划';
      if (!window.confirm('确定删除「' + label + '」吗？删除后无法恢复（除非有导出的备份）。')) return;
      store.trips = store.trips.filter(function (x) { return x.id !== String(id); });
      saveTrips();
      tripDraft = null;
      toast('已删除远征计划');
      location.hash = '#/trip';
      if (currentRoute()[0] === 'trip' && !currentRoute()[1]) render(false);
    } else if (action === 'export') {
      var payload = JSON.stringify({
        app: 'icex-days', version: 2, exported_at: new Date().toISOString(),
        favs: store.favs, notes: store.notes, read: store.read,
        settings: store.settings, watch: store.watch,
        trips: store.trips, readBaseline: store.baseline
      }, null, 2);
      var blob2 = new Blob([payload], { type: 'application/json' });
      var a2 = document.createElement('a');
      a2.href = URL.createObjectURL(blob2);
      a2.download = 'icex-days-backup.json';
      document.body.appendChild(a2); a2.click(); a2.remove();
      setTimeout(function () { URL.revokeObjectURL(a2.href); }, 4000);
    }
  });

  /* countdown ticker: 1s so <72h deadlines tick precisely */
  setInterval(function () {
    var now = new Date();
    document.querySelectorAll('[data-countdown-to]').forEach(function (el) {
      var label = el.getAttribute('data-countdown-label');
      el.textContent = (label ? label + ' ' : '') +
        L.formatCountdown(el.getAttribute('data-countdown-to'), now);
      el.classList.toggle('calm', !L.isWithin72h(el.getAttribute('data-countdown-to'), now));
    });
  }, 1000);

  /* ---------------- boot ---------------- */
  loadData().then(render);
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* optional */ });
    });
  }
})();
