/* ICEx Days — front end app. Hash routing, relative data/*.json, localStorage only. */
(function () {
  'use strict';
  var L = window.ICExDaysLogic;
  var esc = L.escapeHtml;
  var app = document.getElementById('app');

  /* ---------------- storage ---------------- */
  var LS = {
    read: 'icex_read_news', favs: 'icex_favs', notes: 'icex_ticket_notes',
    settings: 'icex_settings', watch: 'icex_watchlist_local'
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
    watch: lsGet(LS.watch, [])
  };
  ['news', 'schedule', 'tickets'].forEach(function (k) {
    if (!Array.isArray(store.favs[k])) store.favs[k] = [];
  });
  if (!store.settings || typeof store.settings !== 'object') store.settings = { inAppUnread: true, types: {} };
  if (!store.settings.types) store.settings.types = {};
  if (!store.notes || typeof store.notes !== 'object') store.notes = {};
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
      loaded = true;
    });
  }
  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i];
    return null;
  }
  function titleOf(it) { return it.title_zh || it.title_ja || '（无标题）'; }
  function membersHtml(members) {
    if (!members || !members.length) return '';
    return '<div class="member-chips">' + members.map(function (m) {
      return '<span>' + esc(m) + '</span>';
    }).join('') + '</div>';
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
  function squiggle() {
    return '<svg class="squiggle" viewBox="0 0 118 7" aria-hidden="true">' +
      '<path d="M1 4 Q 10 1, 19 4 T 37 4 T 55 4 T 73 4 T 91 4 T 109 4" fill="none" ' +
      'stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  }
  function pageHead(kicker, title, sub) {
    return '<div class="page-head"><div class="kicker">' + esc(kicker) + '</div>' +
      '<h1>' + esc(title) + '</h1>' + (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') +
      squiggle() + '</div>';
  }
  function emptyBox(en, zh) {
    return '<div class="empty"><span class="en">' + esc(en) + '</span>' + esc(zh) + '</div>';
  }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast._h);
    toast._h = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ---------------- unread badge ---------------- */
  function unreadCount() {
    return DATA.news.filter(function (n) { return !isRead(n.id); }).length;
  }
  function updateBadges() {
    var n = store.settings.inAppUnread === false ? 0 : unreadCount();
    ['unread-badge-top', 'unread-badge-bottom'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.hidden = n === 0;
      el.textContent = n > 99 ? '99+' : String(n);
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
    return '<div class="row"><div class="row-main">' +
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
      esc(ev.id) + '">下载 ICS</button></div>' +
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
    return '<div class="row"><div class="row-main">' +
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
    if (n.is_new) badges += '<span class="tag new">NEW</span>';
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
    return '<div class="row' + (isRead(n.id) ? ' is-read' : '') + '" data-news-row="' + esc(n.id) + '">' +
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
      '<svg class="hero-flake" viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"><path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17"/><path d="M12 2l-2.4 2.6M12 2l2.4 2.6M12 22l-2.4-2.6M12 22l2.4-2.6M3.3 7l3.5.4M3.3 7l.7 3.4M20.7 17l-3.5-.4M20.7 17l-.7-3.4M20.7 7l-3.5.4M20.7 7l-.7 3.4M3.3 17l3.5-.4M3.3 17l.7-3.4"/></g></svg>' +
      '<div class="hero-en">ICEx <em>Days</em></div>' +
      '<div class="hero-ja">きみと過ごす、毎日。</div>' +
      '<p class="hero-note">和 ICEx 一起度过的每一天——官方消息、行程与票务抽选，整理成中文陪你追。</p>' +
      '<div class="hero-meta"><span>最后更新：' + esc(updated) + '</span>' +
      '<a href="#/status">来源状态</a>' +
      '<a href="#/news">未读消息 ' + unread + ' 条</a></div>' +
      '</section>';

    if (cards.length) {
      html += '<section class="section"><div class="section-head"><h2>重点活动</h2>' +
        '<span class="en">highlight</span><span class="rule"></span></div>' +
        '<div class="carousel">' + cards.map(function (c) {
          return '<article class="carousel-card"><div class="cc-kind">' + esc(c.kind) + '</div>' +
            '<h3><a href="' + esc(c.href) + '" style="color:var(--ink)">' + esc(c.title) + '</a></h3>' +
            (c.ja ? '<div class="cc-ja">' + esc(c.ja) + '</div>' : '') +
            '<div class="cc-date">' + esc(c.date) + '</div>' +
            '<div class="cc-count"><span class="num">' + (c.days <= 0 ? '今' : c.days) + '</span>' +
            '<span class="unit">' + (c.days <= 0 ? '就是今天' : '天后') + '</span></div></article>';
        }).join('') + '</div></section>';
    }

    html += '<div class="two-col"><section class="section"><div class="section-head">' +
      '<h2>今日行程</h2><span class="en">today</span><span class="rule"></span>' +
      '<a class="more" href="#/schedule">全部行程 →</a></div>' +
      (todayEvents.length
        ? '<div class="rows">' + todayEvents.map(function (ev) { return scheduleRow(ev); }).join('') + '</div>'
        : emptyBox('a quiet day', '今天没有公开行程，轻松休息一下，听听歌吧。')) +
      '</section>';

    html += '<section class="section"><div class="section-head"><h2>最新消息</h2>' +
      '<span class="en">news</span><span class="rule"></span>' +
      '<a class="more" href="#/news">全部消息 →</a></div>' +
      (latest.length
        ? '<div class="rows">' + latest.map(function (n) { return newsRow(n, false); }).join('') + '</div>'
        : emptyBox('no news yet', '暂无消息，数据更新后会出现在这里。')) +
      '</section></div>';

    html += '<div class="two-col"><section class="section"><div class="section-head">' +
      '<h2>正在受付</h2><span class="en">on sale / lottery</span><span class="rule"></span>' +
      '<a class="more" href="#/tickets">票务 →</a></div>' +
      (openTickets.length
        ? '<div class="rows">' + openTickets.map(ticketRow).join('') + '</div>'
        : emptyBox('nothing open', '目前没有正在受付的票务。')) +
      '</section>';

    html += '<section class="section"><div class="section-head"><h2>即将截止</h2>' +
      '<span class="en">closing soon</span><span class="rule"></span></div>' +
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
    var html = pageHead('News', '消息', '官方消息的中文整理，点开可看日文原文与多来源链接。未读 ' + unreadCount() + ' 条。') +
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
        (past.length ? '<div class="section"><div class="section-head"><h2>已结束</h2>' +
          '<span class="en">past</span><span class="rule"></span></div>' + tl(past) + '</div>' : '');
    }

    var legend = Object.keys(L.SCHEDULE_CATS).map(function (k) {
      var c = L.SCHEDULE_CATS[k];
      return '<span><span class="dot" style="background:' + c.color + '"></span>' + esc(c.zh) + '</span>';
    }).join('');

    app.innerHTML = pageHead('Schedule', '行程', '时间默认显示北京时间（CST），并标注日本时间（JST）。') +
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
    return '<section class="section"><div class="section-head"><h2>' +
      esc(L.formatDateZh(key)) + '（周' + L.weekdayZh(key) + '）</h2>' +
      '<span class="en">day detail</span><span class="rule"></span></div>' +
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
    app.innerHTML = pageHead('Tickets', '票务', '抽选、付款、取票节点一目了然；72 小时内的截止会精确倒计时。') +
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
      app.innerHTML = pageHead('Tickets', '票务', '') +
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
      '<div class="page-head"><div class="kicker">Ticket Detail</div>' +
      '<h1>' + esc(titleOf(t)) + ' ' + statusPill(st) + '</h1>' +
      (t.title_ja && t.title_zh ? '<div class="sub">' + esc(t.title_ja) + '</div>' : '') +
      squiggle() + '</div>' +
      (dl ? '<p>下一个节点：<strong>' + esc(dl.label) + '</strong> ' +
        countdownHtml(dl.at, '') + '（' + esc(L.formatDual(dl.at)) + '）</p>' : '') +
      '<div class="btn-row">' +
      '<button type="button" class="btn small" data-action="fav" data-kind="tickets" data-id="' +
      esc(t.id) + '">' + (isFav('tickets', t.id) ? '♥ 已收藏' : '♡ 收藏') + '</button>' +
      (t.url ? extLink(t.url, '官方页面 ↗', 'btn small solid') : '') + '</div>' +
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
      '<section class="section"><div class="section-head"><h2>受付阶段</h2>' +
      '<span class="en">stages</span><span class="rule"></span></div>' +
      (stages ? '<div class="stage-timeline">' + stages + '</div>'
        : emptyBox('to be announced', '受付阶段暂未公布，官方公布后会自动更新。')) +
      '</section>' +
      '<section class="section"><div class="section-head"><h2>申请要求</h2>' +
      '<span class="en">requirements</span><span class="rule"></span></div>' +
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
      '<section class="section"><div class="section-head"><h2>往年参考</h2>' +
      '<span class="en">past editions</span><span class="rule"></span></div>' +
      emptyBox('no reference yet',
        '暂无往年同活动参考数据。本站只展示官方公布信息，不编造往年价格与中选率；有可靠来源后会在这里补充。') +
      '</section>' + noteBox(t);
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
    app.innerHTML = pageHead('Source Status', '来源状态',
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
      return '<section class="section"><div class="section-head"><h2>' + esc(title) + '</h2>' +
        '<span class="en">' + esc(en) + '</span><span class="rule"></span></div>' +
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
      '<p>收藏、已读、票务备注与设置都只保存在本机浏览器（localStorage）。换设备前请导出 JSON，再在新设备导入。</p>' +
      '<div class="btn-row"><button type="button" class="btn small solid" data-action="export">导出 JSON</button>' +
      '<label class="btn small" for="import-file">导入 JSON</label>' +
      '<input type="file" id="import-file" accept="application/json,.json" hidden></div></div>';

    app.innerHTML = pageHead('My Page', '我的', '收藏、票务备注与提醒设置，都只保存在这台设备上。') +
      favSection('收藏的票务', 'tickets', favTickets.map(ticketRow).join(''), '还没有收藏票务，去票务页点 ♡ 收藏。') +
      favSection('票务备注状态', 'my notes', notedTickets.map(function (t) {
        var n = store.notes[String(t.id)];
        return '<div class="row"><div class="row-main"><div class="row-title">' +
          '<a href="#/tickets/' + encodeURIComponent(t.id) + '">' + esc(titleOf(t)) + '</a>' +
          (n.status ? ' <span class="tag lav">' + esc(n.status) + '</span>' : '') + '</div>' +
          (n.note ? '<div class="row-summary">' + esc(n.note) + '</div>' : '') +
          '</div></div>';
      }).join(''), '还没有票务备注，在票务详情页可以设置状态与备注。') +
      favSection('收藏的行程', 'schedule', favSched.map(function (ev) { return scheduleRow(ev); }).join(''), '还没有收藏行程。') +
      favSection('收藏的消息', 'news', favNews.map(function (n) { return newsRow(n, false); }).join(''), '还没有收藏消息。') +
      '<section class="section"><div class="section-head"><h2>设置</h2>' +
      '<span class="en">settings</span><span class="rule"></span></div>' +
      remind + watch + backup + '</section>' +
      '<section class="section"><div class="section-head"><h2>来源状态</h2>' +
      '<span class="en">sources</span><span class="rule"></span>' +
      '<a class="more" href="#/status">详情 →</a></div>' + statusListHtml() + '</section>';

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
        var data = JSON.parse(text);
        if (data.favs) { store.favs = data.favs; lsSet(LS.favs, store.favs); }
        if (data.notes) { store.notes = data.notes; lsSet(LS.notes, store.notes); }
        if (data.read) { store.read = data.read; lsSet(LS.read, store.read); }
        if (data.settings) { store.settings = data.settings; lsSet(LS.settings, store.settings); }
        if (data.watch) { store.watch = data.watch; lsSet(LS.watch, store.watch); }
        ['news', 'schedule', 'tickets'].forEach(function (k) {
          if (!Array.isArray(store.favs[k])) store.favs[k] = [];
        });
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
    } else if (action === 'export') {
      var payload = JSON.stringify({
        app: 'icex-days', version: 1, exported_at: new Date().toISOString(),
        favs: store.favs, notes: store.notes, read: store.read,
        settings: store.settings, watch: store.watch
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
