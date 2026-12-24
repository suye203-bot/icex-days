/* ICEx Days — pure logic: ticket status, countdown, timezone, ICS.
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
    concert: { zh: '演出', color: '#5b9bc4' },
    event: { zh: '活动', color: '#8a86b8' },
    tv_radio: { zh: '电视广播', color: '#7fb069' },
    magazine: { zh: '杂志', color: '#d9a05b' },
    release: { zh: '发行', color: '#c47ba0' },
    video: { zh: '视频', color: '#6bb3a7' },
    ticket: { zh: '票务', color: '#c45b5b' },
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
      var k2 = kind === 'general' ? 'onsale' : kind === 'lottery' ? 'lottery_open' : 'apply_open';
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
  /* Overall: first stage that is not ended decides; else ended / tbd. */
  function ticketStatus(ticket, now) {
    now = now || new Date();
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
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ICEx Days//CN Fan Site//ZH',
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
    stageKind: stageKind, stageStatus: stageStatus, ticketStatus: ticketStatus,
    nextDeadline: nextDeadline, isOpenForApply: isOpenForApply,
    buildICS: buildICS, icsEscape: icsEscape
  };
});
