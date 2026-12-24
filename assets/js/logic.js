/* きょうのICEx — pure logic: ticket status, countdown, timezone, ICS.
   Works in browser (window.ICExDaysLogic) and Node (module.exports). */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ICExDaysLogic = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  var MEMBERS = ['志賀李玖', '中村旺太郎', '阿久根温世', '千田波空斗',
    '筒井俊旭', '山本龍人', '竹野世梛', '八神遼介'];

  /* ---------- escaping ---------- */
  function escapeHtml(v) {
    if (v === null || v === undefined) return '';
    return String(v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function safeUrl(u) {
    if (!u) return '';
    var s = String(u).trim();
    if (/^(https?:\/\/|mailto:)/i.test(s)) return s;
    if (/^(\/|\.\/|\.\.\/|#)/.test(s)) return s;
    return '';
  }

  /* ---------- datetime parsing ----------
     Accepts: "2027-03-20", "2027-03-20T18:00", "2027-03-20 18:00",
     ISO with offset/Z, or a bare "18:00" combined with a date via parseWithDate.
     Naive datetimes are treated as JST (UTC+9), matching source data. */
  function parseDateTime(v) {
    if (v === null || v === undefined || v === '') return null;
    if (v instanceof Date) return isNaN(v) ? null : v;
    if (typeof v === 'number') { var d0 = new Date(v); return isNaN(d0) ? null : d0; }
    var s = String(v).trim();
    var m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*(Z|[+-]\d{2}:?\d{2})?$/);
    if (m) {
      var y = +m[1], mo = +m[2] - 1, da = +m[3];
      var hh = m[4] !== undefined ? +m[4] : 0;
      var mm = m[5] !== undefined ? +m[5] : 0;
      var ss = m[6] !== undefined ? +m[6] : 0;
      var off = m[7];
      if (off) {
        var offMin = 0;
        if (off !== 'Z') {
          var sign = off[0] === '-' ? -1 : 1;
          var digits = off.slice(1).replace(':', '');
          offMin = sign * (parseInt(digits.slice(0, 2), 10) * 60 + parseInt(digits.slice(2), 10));
        }
        return new Date(Date.UTC(y, mo, da, hh, mm, ss) - offMin * 60000);
      }
      /* naive -> JST */
      return new Date(Date.UTC(y, mo, da, hh, mm, ss) - 9 * 3600000);
    }
    var d = new Date(s);
    return isNaN(d) ? null : d;
  }
  function parseWithDate(dateStr, timeStr) {
    if (!timeStr) return parseDateTime(dateStr);
    var t = String(timeStr).trim();
    if (/^\d{1,2}:\d{2}/.test(t) && dateStr) {
      return parseDateTime(String(dateStr).slice(0, 10) + 'T' + t);
    }
    return parseDateTime(t) || parseDateTime(dateStr);
  }
  function dateKey(v) { /* YYYY-MM-DD as written / JST calendar day */
    if (!v) return '';
    var s = String(v);
    var m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (m) return m[1] + '-' + pad2(+m[2]) + '-' + pad2(+m[3]);
    var d = parseDateTime(v);
    return d ? jstDateKey(d) : '';
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function jstDateKey(d) {
    var j = new Date(d.getTime() + 9 * 3600000);
    return j.getUTCFullYear() + '-' + pad2(j.getUTCMonth() + 1) + '-' + pad2(j.getUTCDate());
  }
  function cstDateKey(d) {
    var j = new Date(d.getTime() + 8 * 3600000);
    return j.getUTCFullYear() + '-' + pad2(j.getUTCMonth() + 1) + '-' + pad2(j.getUTCDate());
  }
  function todayKeyCST(now) { return cstDateKey(now || new Date()); }

  /* ---------- formatting (JST / CST) ---------- */
  function fmtInZone(d, offsetH, withDate) {
    if (!d) return '';
    var z = new Date(d.getTime() + offsetH * 3600000);
    var time = pad2(z.getUTCHours()) + ':' + pad2(z.getUTCMinutes());
    if (!withDate) return time;
    return (z.getUTCMonth() + 1) + '月' + z.getUTCDate() + '日 ' + time;
  }
  function formatJST(v, withDate) { return fmtInZone(parseDateTime(v), 9, withDate !== false); }
  function formatCST(v, withDate) { return fmtInZone(parseDateTime(v), 8, withDate !== false); }
  /* "3月20日 17:00（北京时间） / 18:00 JST" — CST first by default */
  function formatDual(v) {
    var d = parseDateTime(v);
    if (!d) return '';
    return fmtInZone(d, 8, true) + ' 北京时间 · ' + fmtInZone(d, 9, false) + ' JST';
  }
  function formatDateZh(v) {
    var k = dateKey(v);
    if (!k) return '';
    var p = k.split('-');
    return p[0] + '年' + (+p[1]) + '月' + (+p[2]) + '日';
  }
  function weekdayZh(key) {
    var m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return '日一二三四五六'[d.getUTCDay()];
  }

  /* ---------- countdown ---------- */
  function countdownTo(target, now) {
    var t = parseDateTime(target);
    if (!t) return null;
    var diff = t.getTime() - (now || new Date()).getTime();
    var past = diff < 0;
    var abs = Math.abs(diff);
    return {
      totalMs: diff, past: past,
      days: Math.floor(abs / 86400000),
      hours: Math.floor(abs % 86400000 / 3600000),
      minutes: Math.floor(abs % 3600000 / 60000),
      seconds: Math.floor(abs % 60000 / 1000)
    };
  }
  function formatCountdown(target, now) {
    var c = countdownTo(target, now);
    if (!c) return '';
    if (c.past) return '已截止';
    if (c.totalMs <= 72 * 3600000) {
      /* precise ticking countdown inside 72h, hours may exceed 24 */
      var totalHours = Math.floor(c.totalMs / 3600000);
      return '还剩 ' + pad2(totalHours) + ':' + pad2(c.minutes) + ':' + pad2(c.seconds);
    }
    return '还剩 ' + c.days + ' 天 ' + c.hours + ' 小时';
  }
  function daysUntil(v, now) {
    var k = dateKey(v);
    if (!k) return null;
    var t = parseDateTime(k + 'T00:00');
    var n = now || new Date();
    var startOfTodayJST = parseDateTime(jstDateKey(n) + 'T00:00');
    return Math.round((t.getTime() - startOfTodayJST.getTime()) / 86400000);
  }
  function isWithin72h(target, now) {
    var c = countdownTo(target, now);
    return !!c && !c.past && c.totalMs <= 72 * 3600000;
  }

  /* ---------- categories ---------- */
  var NEWS_CATEGORIES = ['演出活动', '票务抽选', '电视广播', '杂志采访',
    '音乐发行', '视频物料', '粉丝俱乐部', '周边商品', '其他'];
  var NEWS_CAT_MAP = [
    [/concert|live|event|stage|festival|演出|公演|イベント|ライブ/i, '演出活动'],
    [/ticket|lottery|抽選|抽选|票务|チケット|受付/i, '票务抽选'],
    [/tv|radio|broadcast|テレビ|ラジオ|电视|广播|出演/i, '电视广播'],
    [/magazine|interview|雑誌|杂志|采访|インタビュー/i, '杂志采访'],
    [/release|music|single|album|cd|发行|リリース|楽曲/i, '音乐发行'],
    [/video|youtube|movie|映像|视频|動画/i, '视频物料'],
    [/fan\s?club|fc\b|ファンクラブ|粉丝俱乐部|会员/i, '粉丝俱乐部'],
    [/goods|merch|shop|グッズ|周边|商品/i, '周边商品']
  ];
  function newsCategoryZh(item) {
    if (!item) return '其他';
    if (item.category_zh && NEWS_CATEGORIES.indexOf(item.category_zh) >= 0) return item.category_zh;
    var raw = String(item.category || item.category_zh || '');
    for (var i = 0; i < NEWS_CAT_MAP.length; i++) {
      if (NEWS_CAT_MAP[i][0].test(raw)) return NEWS_CAT_MAP[i][1];
    }
    return item.category_zh || '其他';
  }
  var SCHEDULE_CATS = {
    concert: { zh: '演出', color: '#4a9fd8' },
    event: { zh: '活动', color: '#8a86b8' },
    tv_radio: { zh: '电视广播', color: '#7fb069' },
    magazine: { zh: '杂志', color: '#d9a05b' },
    release: { zh: '发行', color: '#c47ba0' },
    video: { zh: '视频', color: '#6bb3a7' },
    ticket: { zh: '票务', color: '#c24e5d' },
    other: { zh: '其他', color: '#9aa5ad' }
  };
  function scheduleCat(cat) {
    return SCHEDULE_CATS[cat] || SCHEDULE_CATS.other;
  }

  /* ---------- ticket status ----------
     Stage fields: apply_start, apply_end, result_at, payment_deadline, ticket_claim_at.
     type hints: lottery/抽選 -> 抽选; general/一般 -> 一般发售; fc/先行 -> 先行受付. */
  function stageKind(stage) {
    var t = String(((stage && stage.type) || '') + ' ' + ((stage && stage.name) || ''));
    if (/general|一般|通常/i.test(t)) return 'general';
    if (/lottery|抽選|抽选/i.test(t)) return 'lottery';
    if (/presale|pre-sale|first|先着|先行|fc|ファンクラブ/i.test(t)) return 'presale';
    return 'apply';
  }
  /* 标题清洗: 去掉官网偶尔带出的「タイトル:」前缀 */
  function cleanTitle(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/^\s*タイトル\s*[:：]\s*/, '');
  }
  var STATUS_LABELS = {
    upcoming: '即将开始', lottery_open: '正在抽选', presale_open: '先行受付中',
    apply_open: '正在受付', waiting_result: '等待结果', payment: '正在付款',
    onsale: '一般发售中', ended: '受付结束', tbd: '暂未公布'
  };
  function stageStatus(stage, now) {
    now = now || new Date();
    if (!stage) return { key: 'tbd', label: STATUS_LABELS.tbd, nextAt: null, nextLabel: '' };
    var start = parseDateTime(stage.apply_start);
    var end = parseDateTime(stage.apply_end);
    var result = parseDateTime(stage.result_at);
    var pay = parseDateTime(stage.payment_deadline);
    var kind = stageKind(stage);
    if (!start && !end && !result && !pay) {
      return { key: 'tbd', label: STATUS_LABELS.tbd, nextAt: null, nextLabel: '' };
    }
    if (start && now < start) {
      return { key: 'upcoming', label: STATUS_LABELS.upcoming, nextAt: start, nextLabel: '受付开始' };
    }
    if (end && now <= end) {
      var key = kind === 'general' ? 'onsale'
        : kind === 'lottery' ? 'lottery_open'
        : kind === 'presale' ? 'presale_open' : 'apply_open';
      return { key: key, label: STATUS_LABELS[key], nextAt: end, nextLabel: '受付截止' };
    }
    if (!end && start && now >= start && !result && !pay) {
      /* 无截止/结果/付款节点的抽选·先行: 开始超过 90 天视为已结束,
         避免永远「正在抽选」; 一般发售不受此限 (演出已过由 ticketStatus 兜底) */
      if (kind !== 'general' && now.getTime() - start.getTime() > 90 * 86400000) {
        return { key: 'ended', label: STATUS_LABELS.ended, nextAt: null, nextLabel: '' };
      }
      var k2 = kind === 'general' ? 'onsale'
        : kind === 'lottery' ? 'lottery_open'
        : kind === 'presale' ? 'presale_open' : 'apply_open';
      return { key: k2, label: STATUS_LABELS[k2], nextAt: null, nextLabel: '' };
    }
    if (result && now < result) {
      return { key: 'waiting_result', label: STATUS_LABELS.waiting_result, nextAt: result, nextLabel: '结果公布' };
    }
    if (pay && now <= pay) {
      return { key: 'payment', label: STATUS_LABELS.payment, nextAt: pay, nextLabel: '付款截止' };
    }
    return { key: 'ended', label: STATUS_LABELS.ended, nextAt: null, nextLabel: '' };
  }
  /* 演出日期 (YYYY-MM-DD, JST 日历日): event_dates / event_date / icex_dates */
  function ticketEventDates(ticket) {
    var out = [];
    if (!ticket) return out;
    [ticket.event_dates, ticket.icex_dates].forEach(function (arr) {
      (Array.isArray(arr) ? arr : []).forEach(function (d) {
        var k = dateKey(d);
        if (k && out.indexOf(k) < 0) out.push(k);
      });
    });
    var single = dateKey(ticket.event_date);
    if (single && out.indexOf(single) < 0) out.push(single);
    return out.sort();
  }
  /* Overall: 演出已过 (最晚演出日早于今天 JST) 一律已结束;
     否则 first stage that is not ended decides; else ended / tbd. */
  function ticketStatus(ticket, now) {
    now = now || new Date();
    var dates = ticketEventDates(ticket);
    if (dates.length && dates[dates.length - 1] < jstDateKey(now)) {
      return { key: 'ended', label: '已结束', nextAt: null, nextLabel: '', stage: null };
    }
    var stages = (ticket && ticket.stages) || [];
    if (!stages.length) return { key: 'tbd', label: STATUS_LABELS.tbd, nextAt: null, nextLabel: '', stage: null };
    var firstUpcoming = null, anyDated = false;
    for (var i = 0; i < stages.length; i++) {
      var st = stageStatus(stages[i], now);
      if (st.key !== 'tbd') anyDated = true;
      if (['lottery_open', 'presale_open', 'apply_open', 'onsale', 'payment', 'waiting_result'].indexOf(st.key) >= 0) {
        st.stage = stages[i];
        return st;
      }
      if (st.key === 'upcoming' && !firstUpcoming) { st.stage = stages[i]; firstUpcoming = st; }
    }
    if (firstUpcoming) return firstUpcoming;
    if (!anyDated) return { key: 'tbd', label: STATUS_LABELS.tbd, nextAt: null, nextLabel: '', stage: null };
    return { key: 'ended', label: STATUS_LABELS.ended, nextAt: null, nextLabel: '', stage: null };
  }
  function nextDeadline(ticket, now) {
    now = now || new Date();
    if (ticketStatus(ticket, now).key === 'ended') return null;
    var best = null;
    var fields = [['apply_start', '受付开始'], ['apply_end', '受付截止'],
      ['result_at', '结果公布'], ['payment_deadline', '付款截止'],
      ['ticket_claim_at', '取票开始']];
    ((ticket && ticket.stages) || []).forEach(function (stage) {
      fields.forEach(function (f) {
        var d = parseDateTime(stage[f[0]]);
        if (d && d > now && (!best || d < best.at)) {
          best = { at: d, label: f[1], stageName: stage.name || '' };
        }
      });
    });
    return best;
  }
  /* 票务列表排序: 未结束在前 (演出日期升序, 无日期靠后但在已结束之前),
     已结束沉底 (演出日期降序)。 */
  function sortTickets(tickets, now) {
    now = now || new Date();
    function firstDate(t) { var d = ticketEventDates(t); return d.length ? d[0] : ''; }
    function lastDate(t) { var d = ticketEventDates(t); return d.length ? d[d.length - 1] : ''; }
    return (tickets || []).slice().sort(function (a, b) {
      var ea = ticketStatus(a, now).label === '已结束' ? 1 : 0; /* only sink shows already held; 受付结束 future shows stay in date order */
      var eb = ticketStatus(b, now).label === '已结束' ? 1 : 0;
      if (ea !== eb) return ea - eb;
      if (!ea) {
        var fa = firstDate(a), fb = firstDate(b);
        if (!!fa !== !!fb) return fa ? -1 : 1;
        if (fa !== fb) return fa < fb ? -1 : 1;
        var da = nextDeadline(a, now), db = nextDeadline(b, now);
        return (da ? da.at.getTime() : 8e15) - (db ? db.at.getTime() : 8e15);
      }
      var la = lastDate(a), lb = lastDate(b);
      if (!!la !== !!lb) return la ? -1 : 1;
      if (la !== lb) return la > lb ? -1 : 1;
      return 0;
    });
  }
  function isOpenForApply(ticket, now) {
    var k = ticketStatus(ticket, now).key;
    return ['lottery_open', 'presale_open', 'apply_open', 'onsale'].indexOf(k) >= 0;
  }

  /* ---------- ICS ---------- */
  function icsEscape(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;')
      .replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }
  function icsUtc(d) {
    return d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) +
      'T' + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds()) + 'Z';
  }
  function buildICS(ev) {
    ev = ev || {};
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//きょうのICEx//CN Fan Site//ZH',
      'BEGIN:VEVENT'];
    lines.push('UID:' + icsEscape(ev.id || ('icex-' + Date.now())) + '@icex-days');
    lines.push('DTSTAMP:' + icsUtc(new Date()));
    var start = ev.time_tbd ? null : parseWithDate(ev.date, ev.start_jst);
    if (start) {
      var end = parseWithDate(ev.date, ev.end_jst);
      if (!end || end <= start) end = new Date(start.getTime() + 2 * 3600000);
      lines.push('DTSTART:' + icsUtc(start));
      lines.push('DTEND:' + icsUtc(end));
    } else {
      var k = dateKey(ev.date) || jstDateKey(new Date());
      var p = k.split('-');
      var next = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + 1));
      lines.push('DTSTART;VALUE=DATE:' + k.replace(/-/g, ''));
      lines.push('DTEND;VALUE=DATE:' + next.getUTCFullYear() +
        pad2(next.getUTCMonth() + 1) + pad2(next.getUTCDate()));
    }
    lines.push('SUMMARY:' + icsEscape(ev.title_zh || ev.title_ja || 'ICEx 行程'));
    if (ev.venue) lines.push('LOCATION:' + icsEscape(ev.venue));
    var desc = [ev.title_ja, ev.description_ja, ev.url].filter(Boolean).join('\n');
    if (desc) lines.push('DESCRIPTION:' + icsEscape(desc));
    if (ev.url && safeUrl(ev.url)) lines.push('URL:' + ev.url);
    lines.push('END:VEVENT', 'END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }


  /* ---------- unread baseline / NEW ----------
     Baseline = snapshot of news ids known at first visit (or migration).
     Historical items never count as unread; only items that appear after
     the baseline (new id, date not older than baseline date) and are not
     yet opened count. */
  function makeReadBaseline(news, now) {
    var ids = [], maxDate = '';
    (news || []).forEach(function (n) {
      ids.push(String(n.id));
      var k = dateKey(n.date);
      if (k > maxDate) maxDate = k;
    });
    return { at: (now || new Date()).toISOString(), date: maxDate, ids: ids };
  }
  function isUnreadItem(item, readIds, baseline) {
    if (!item || !baseline || !Array.isArray(baseline.ids)) return false;
    var id = String(item.id);
    if ((readIds || []).map(String).indexOf(id) >= 0) return false;
    if (baseline.ids.map(String).indexOf(id) >= 0) return false;
    var k = dateKey(item.date);
    if (baseline.date && k && k < baseline.date) return false;
    return true;
  }
  function countUnread(news, readIds, baseline) {
    return (news || []).filter(function (n) {
      return isUnreadItem(n, readIds, baseline);
    }).length;
  }
  function badgeText(n) { return n > 99 ? '99+' : String(n); }
  /* NEW tag only within 72 hours of the item date. */
  function isNewItem(item, now) {
    if (!item) return false;
    var d = parseDateTime(item.date);
    if (!d) return false;
    var diff = (now || new Date()).getTime() - d.getTime();
    return diff >= -86400000 && diff <= 72 * 3600000;
  }

  /* ---------- trip (远征计划) ---------- */
  var LOTTERY_STATUSES = ['未开始', '准备抽票', '已申请', '等待结果',
    '已中选', '已付款', '未中选', '已出票'];
  var EXPENSE_CATEGORIES = ['门票', '机票', '酒店', '交通', '餐饮', '周边', '其他'];
  var TRIP_TODO_TEMPLATE = ['护照（有效期确认）', '签证 / 入境手续', '兑换日元',
    '流量卡 / eSIM', '应援棒电池', '充电宝与转换插头', '电子票 App 登录确认'];
  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' +
      Math.random().toString(36).slice(2, 8);
  }
  function emptyTrip(prefill) {
    var t = {
      id: uid('trip'), name: '', eventName: '', eventDate: '', city: '',
      venue: '', sourceType: '', sourceId: '',
      lottery: { status: '未开始', applyDeadline: '', resultAt: '',
        paymentDeadline: '', platform: '', note: '' },
      flights: {
        out: { datetime: '', flightNo: '', airport: '', price: '', orderNote: '' },
        back: { datetime: '', flightNo: '', airport: '', price: '', orderNote: '' }
      },
      hotel: { name: '', checkin: '', checkout: '', price: '', addressNote: '' },
      transports: [], expenses: [],
      todos: TRIP_TODO_TEMPLATE.map(function (x) { return { text: x, done: false }; }),
      note: '', createdAt: new Date().toISOString(), updatedAt: ''
    };
    if (prefill) {
      ['name', 'eventName', 'eventDate', 'city', 'venue', 'sourceType', 'sourceId']
        .forEach(function (k) { if (prefill[k]) t[k] = prefill[k]; });
      if (prefill.lottery) Object.assign(t.lottery, prefill.lottery);
    }
    return t;
  }
  function normalizeTrip(raw) {
    var base = emptyTrip();
    if (!raw || typeof raw !== 'object') return base;
    var t = Object.assign(base, raw);
    t.id = String(raw.id || base.id);
    t.lottery = Object.assign(base.lottery, raw.lottery || {});
    if (LOTTERY_STATUSES.indexOf(t.lottery.status) < 0) t.lottery.status = '未开始';
    t.flights = {
      out: Object.assign(base.flights.out, (raw.flights || {}).out || {}),
      back: Object.assign(base.flights.back, (raw.flights || {}).back || {})
    };
    t.hotel = Object.assign(base.hotel, raw.hotel || {});
    t.transports = Array.isArray(raw.transports) ? raw.transports : [];
    t.expenses = Array.isArray(raw.expenses) ? raw.expenses : [];
    t.todos = Array.isArray(raw.todos) ? raw.todos : base.todos;
    return t;
  }
  /* Budget summary split by currency, paid vs unpaid. Amounts may be
     strings from form inputs; invalid amounts count as 0. */
  function budgetSummary(expenses) {
    var out = {
      CNY: { total: 0, paid: 0, unpaid: 0 },
      JPY: { total: 0, paid: 0, unpaid: 0 }
    };
    (expenses || []).forEach(function (e) {
      var cur = e && e.currency === 'JPY' ? 'JPY' : 'CNY';
      var amt = parseFloat(String((e && e.amount) || '').replace(/[^0-9.\-]/g, ''));
      if (isNaN(amt)) amt = 0;
      out[cur].total += amt;
      if (e && (e.paid === true || e.paid === 'paid' || e.paid === '已付')) out[cur].paid += amt;
      else out[cur].unpaid += amt;
    });
    ['CNY', 'JPY'].forEach(function (c) {
      ['total', 'paid', 'unpaid'].forEach(function (k) {
        out[c][k] = Math.round(out[c][k] * 100) / 100;
      });
    });
    return out;
  }
  function tripCountdownText(eventDate, now) {
    var d = daysUntil(eventDate, now);
    if (d === null) return '日期未定';
    if (d > 0) return '还有 ' + d + ' 天';
    if (d === 0) return '就是今天';
    return '已结束 ' + (-d) + ' 天';
  }

  /* ---------- backup export/import (backward compatible) ---------- */
  function normalizeBackup(data) {
    data = (data && typeof data === 'object') ? data : {};
    var favs = (data.favs && typeof data.favs === 'object') ? data.favs : {};
    ['news', 'schedule', 'tickets'].forEach(function (k) {
      if (!Array.isArray(favs[k])) favs[k] = [];
    });
    return {
      favs: favs,
      notes: (data.notes && typeof data.notes === 'object') ? data.notes : {},
      read: Array.isArray(data.read) ? data.read.map(String) : [],
      settings: (data.settings && typeof data.settings === 'object')
        ? data.settings : { inAppUnread: true, types: {} },
      watch: Array.isArray(data.watch) ? data.watch : [],
      trips: Array.isArray(data.trips) ? data.trips.map(normalizeTrip) : [],
      readBaseline: (data.readBaseline && Array.isArray(data.readBaseline.ids))
        ? data.readBaseline : null
    };
  }

  return {
    MEMBERS: MEMBERS, NEWS_CATEGORIES: NEWS_CATEGORIES, SCHEDULE_CATS: SCHEDULE_CATS,
    STATUS_LABELS: STATUS_LABELS,
    escapeHtml: escapeHtml, safeUrl: safeUrl,
    parseDateTime: parseDateTime, parseWithDate: parseWithDate,
    dateKey: dateKey, jstDateKey: jstDateKey, cstDateKey: cstDateKey,
    todayKeyCST: todayKeyCST, weekdayZh: weekdayZh,
    formatJST: formatJST, formatCST: formatCST, formatDual: formatDual,
    formatDateZh: formatDateZh,
    countdownTo: countdownTo, formatCountdown: formatCountdown,
    daysUntil: daysUntil, isWithin72h: isWithin72h,
    newsCategoryZh: newsCategoryZh, scheduleCat: scheduleCat,
    cleanTitle: cleanTitle, ticketEventDates: ticketEventDates,
    stageKind: stageKind, stageStatus: stageStatus, ticketStatus: ticketStatus,
    nextDeadline: nextDeadline, isOpenForApply: isOpenForApply, sortTickets: sortTickets,
    buildICS: buildICS, icsEscape: icsEscape,
    makeReadBaseline: makeReadBaseline, isUnreadItem: isUnreadItem,
    countUnread: countUnread, badgeText: badgeText, isNewItem: isNewItem,
    LOTTERY_STATUSES: LOTTERY_STATUSES, EXPENSE_CATEGORIES: EXPENSE_CATEGORIES,
    TRIP_TODO_TEMPLATE: TRIP_TODO_TEMPLATE, emptyTrip: emptyTrip,
    normalizeTrip: normalizeTrip, budgetSummary: budgetSummary,
    tripCountdownText: tripCountdownText, normalizeBackup: normalizeBackup
  };
});
