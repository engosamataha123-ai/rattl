(function () {
  'use strict';
  var D = window.RATTL_DATA;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var view = $('#view'), toastEl = $('#toast');
  // one clock for the whole app; the offset exists so the build's test can move time
  function nowDate() { return new Date(Date.now() + (window.RATTL_TIME_OFFSET || 0) * 1000); }

  /* ---------------- storage helpers ---------------- */
  var store = {
    get: function (k, d) {
      try { var v = localStorage.getItem('rattl:' + k); return v == null ? d : JSON.parse(v); }
      catch (e) { return d; }
    },
    set: function (k, v) { try { localStorage.setItem('rattl:' + k, JSON.stringify(v)); } catch (e) {} }
  };
  var state = {
    tab: store.get('tab', 'times'),
    theme: store.get('theme', 'dark'),
    gov: Math.min(store.get('gov', 0), D.govs.length - 1),
    set: store.get('adhkarSet', 'morning'),
    dhikr: store.get('tasbihDhikr', 0),
    reciter: null,
    playing: null
  };

  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toastEl.classList.remove('show'); }, ms || 2600);
  }
  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }
  function todayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  var fmtTime = function (d) {
    return d.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: true });
  };
  function fmtSize(kb) {
    if (kb < 1024) return Math.round(kb) + ' ك.ب';
    var mb = kb / 1024;
    if (mb < 1024) return (mb < 10 ? mb.toFixed(1) : Math.round(mb)) + ' م.ب';
    return (mb / 1024).toFixed(2) + ' ج.ب';
  }

  /* ---------------- prayer times (on device) ---------------- */
  var PT = (function () {
    var dtr = Math.PI / 180, rtd = 180 / Math.PI;
    function sin(d) { return Math.sin(d * dtr); }
    function cos(d) { return Math.cos(d * dtr); }
    function tan(d) { return Math.tan(d * dtr); }
    function asin(x) { return Math.asin(x) * rtd; }
    function acos(x) { return Math.acos(x) * rtd; }
    function atan2(y, x) { return Math.atan2(y, x) * rtd; }
    function acot(x) { return Math.atan(1 / x) * rtd; }
    function fixAngle(a) { return ((a % 360) + 360) % 360; }
    function fixHour(a) { return ((a % 24) + 24) % 24; }
    function julian(y, m, d) {
      if (m <= 2) { y -= 1; m += 12; }
      var A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
      return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
    }
    function sun(jd) {
      var Dd = jd - 2451545.0;
      var g = fixAngle(357.529 + 0.98560028 * Dd);
      var q = fixAngle(280.459 + 0.98564736 * Dd);
      var L = fixAngle(q + 1.915 * sin(g) + 0.020 * sin(2 * g));
      var e = 23.439 - 0.00000036 * Dd;
      var RA = fixHour(atan2(cos(e) * sin(L), cos(L)) / 15);
      return { decl: asin(sin(e) * sin(L)), eqt: fixHour(q / 15 - RA) };
    }
    // angles in degrees; returns fractional UTC hours for that local date
    function solarHours(date, lat, lng) {
      var jd = julian(date.getFullYear(), date.getMonth() + 1, date.getDate()) - lng / (15 * 24);
      function noon(t) { return fixHour(12 - sun(jd + t).eqt); }
      function angleTime(angle, t, ccw) {
        var decl = sun(jd + t).decl, n = noon(t);
        var x = (-sin(angle) - sin(decl) * sin(lat)) / (cos(decl) * cos(lat));
        if (x > 1 || x < -1) return NaN;
        var T = acos(x) / 15;
        return n + (ccw ? -T : T);
      }
      function asrAngle(t) { return -acot(1 + tan(Math.abs(lat - sun(jd + t).decl))); }
      var f = angleTime(19.5, 5 / 24, true);
      var sr = angleTime(0.833, 6 / 24, true);
      var dh = noon(12 / 24);
      var a = angleTime(asrAngle(13 / 24), 13 / 24, false);
      var mg = angleTime(0.833, 18 / 24, false);
      var is = angleTime(17.5, 18 / 24, false);
      if (!isNaN(f)) f = angleTime(19.5, f / 24, true);
      if (!isNaN(sr)) sr = angleTime(0.833, sr / 24, true);
      if (!isNaN(a)) a = angleTime(asrAngle(a / 24), a / 24, false);
      if (!isNaN(mg)) mg = angleTime(0.833, mg / 24, false);
      if (!isNaN(is)) is = angleTime(17.5, is / 24, false);
      return { fajr: f, sunrise: sr, dhuhr: dh, asr: a, maghrib: mg, isha: is };
    }
    function toDate(date, hours, lng) {
      if (isNaN(hours)) return null;
      var base = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
      // round to the nearest minute, the way printed timetables do
      return new Date(base + (hours - lng / 15) * 3600000 + 30000);
    }
    return {
      for: function (date, lat, lng) {
        var s = solarHours(date, lat, lng);
        return {
          fajr: toDate(date, s.fajr, lng), sunrise: toDate(date, s.sunrise, lng),
          dhuhr: toDate(date, s.dhuhr, lng), asr: toDate(date, s.asr, lng),
          maghrib: toDate(date, s.maghrib, lng), isha: toDate(date, s.isha, lng)
        };
      }
    };
  })();

  var PRAYERS = [
    { key: 'fajr', ar: 'الفجر' }, { key: 'sunrise', ar: 'الشروق' },
    { key: 'dhuhr', ar: 'الظهر' }, { key: 'asr', ar: 'العصر' },
    { key: 'maghrib', ar: 'المغرب' }, { key: 'isha', ar: 'العشاء' }
  ];

  function govCoords() { return D.govs[state.gov]; }

  function timesFor(date) {
    var g = govCoords();
    return PT.for(date, g.lat, g.lon);
  }

  function nextPrayer() {
    var now = nowDate(), t = timesFor(now), i;
    for (i = 0; i < PRAYERS.length; i++) {
      var p = t[PRAYERS[i].key];
      if (p && p > now) return { name: PRAYERS[i].ar, key: PRAYERS[i].key, at: p, today: t };
    }
    var tm = timesFor(new Date(now.getTime() + 86400000));
    return { name: 'الفجر', key: 'fajr', at: tm.fajr, today: t, tomorrow: true };
  }

  function countdownText(ms) {
    if (ms < 0) ms = 0;
    var s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    if (h > 0) return 'باقي ' + h + ' س ' + m + ' د';
    if (m > 0) return 'باقي ' + m + ' د ' + sec + ' ث';
    return 'باقي ' + sec + ' ث';
  }

  /* ---------------- qibla ---------------- */
  var KAABA = { lat: 21.4225, lon: 39.8262 };
  function bearing(lat, lon) {
    var p1 = lat * Math.PI / 180, p2 = KAABA.lat * Math.PI / 180;
    var dl = (KAABA.lon - lon) * Math.PI / 180;
    var y = Math.sin(dl);
    var x = Math.cos(p1) * Math.tan(p2) - Math.sin(p1) * Math.cos(dl);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  var compass = { heading: null, started: false, supported: false };
  function startCompass(onChange) {
    if (compass.started) { compass.onChange = onChange; return; }
    compass.started = true;
    compass.onChange = onChange;
    if (!window.DeviceOrientationEvent) return;
    compass.supported = true;
    var handler = function (e) {
      var h = null;
      if (typeof e.webkitCompassHeading === 'number' && !isNaN(e.webkitCompassHeading)) h = e.webkitCompassHeading;
      else if (typeof e.alpha === 'number' && e.absolute) h = (360 - e.alpha) % 360;
      if (h == null) return;
      compass.heading = h;
      if (compass.onChange) compass.onChange(h);
    };
    var attach = function () {
      window.addEventListener('deviceorientationabsolute', handler, true);
      window.addEventListener('deviceorientation', handler, true);
    };
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission().then(function (r) { if (r === 'granted') attach(); }).catch(function () {});
    } else attach();
  }

  /* ---------------- IndexedDB audio ---------------- */
  var dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      var r = indexedDB.open('rattl-audio', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('files'); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function tx(mode) { return db().then(function (d) { return d.transaction('files', mode).objectStore('files'); }); }
  function idbGet(k) { return tx('readonly').then(function (s) { return new Promise(function (res, rej) { var q = s.get(k); q.onsuccess = function () { res(q.result); }; q.onerror = function () { rej(q.error); }; }); }); }
  function idbPut(k, v) { return tx('readwrite').then(function (s) { return new Promise(function (res, rej) { var q = s.put(v, k); q.onsuccess = function () { res(v); }; q.onerror = function () { rej(q.error); }; }); }); }
  function idbDel(k) { return tx('readwrite').then(function (s) { return new Promise(function (res, rej) { var q = s.delete(k); q.onsuccess = function () { res(); }; q.onerror = function () { rej(q.error); }; }); }); }
  function idbAll() { return tx('readonly').then(function (s) { return new Promise(function (res, rej) { var out = {}; var c = s.openCursor(); c.onsuccess = function (e) { var cur = e.target.result; if (cur) { out[cur.key] = cur.value; cur.continue(); } else res(out); }; c.onerror = function () { rej(c.error); }; }); }); }

  function key(r, s) { return r + ':' + s; }

  var downloads = {}; // in-flight progress by key

  function downloadSurah(rec, surah, onProgress) {
    var url = rec.base + String(surah).padStart(3, '0') + '.mp3';
    var k = key(rec.id, surah);
    downloads[k] = 0;
    return fetch(url, { mode: 'cors' }).then(function (resp) {
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      var total = parseInt(resp.headers.get('content-length') || '0', 10) || rec.kb[surah - 1] * 1024;
      var reader = resp.body.getReader(), chunks = [], got = 0;
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return;
          chunks.push(r.value); got += r.value.length;
          downloads[k] = got / total;
          if (onProgress) onProgress(downloads[k]);
          return pump();
        });
      }
      return pump().then(function () {
        var blob = new Blob(chunks, { type: 'audio/mpeg' });
        return idbPut(k, { blob: blob, size: blob.size, at: Date.now() }).then(function () {
          delete downloads[k];
          return blob.size;
        });
      });
    }).catch(function (e) { delete downloads[k]; throw e; });
  }

  /* ---------------- theme / shell ---------------- */
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', state.theme === 'dark' ? '#0d1411' : '#f4f6f2');
    $('#themeIcon').setAttribute('d', state.theme === 'dark'
      ? 'M12 4.5v2M12 17.5v2M4.5 12h2M17.5 12h2M6.7 6.7l1.4 1.4M15.9 15.9l1.4 1.4M17.3 6.7l-1.4 1.4M8.1 15.9l-1.4 1.4M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z'
      : 'M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a9 9 0 1 0 11 11z');
    $('#themeBtn').setAttribute('aria-label', state.theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي');
  }
  $('#themeBtn').addEventListener('click', function () {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    store.set('theme', state.theme);
    applyTheme();
  });

  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () {
      state.tab = b.getAttribute('data-tab');
      store.set('tab', state.tab);
      render();
      window.scrollTo({ top: 0 });
    });
  });

  function markTab() {
    document.querySelectorAll('.tab').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === state.tab);
    });
  }

  /* ---------------- screens ---------------- */
  function render() {
    markTab();
    view.innerHTML = '';
    if (state.tab === 'times') renderTimes();
    else if (state.tab === 'qibla') renderQibla();
    else if (state.tab === 'adhkar') renderAdhkar();
    else if (state.tab === 'tasbih') renderTasbih();
    else if (state.tab === 'sermon') renderSermons();
    else renderReciters();
  }

  var ticker = null;
  function clearTicker() { if (ticker) { clearInterval(ticker); ticker = null; } }

  /* ---- times ---- */
  function renderTimes() {
    clearTicker();
    view.innerHTML = '';
    var now = nowDate(), t = timesFor(now), np = nextPrayer();

    var card = el('div', 'card next-card');
    card.appendChild(el('div', 'next-name', 'الصلاة القادمة · ' + np.name));
    var tm = el('div', 'next-time', fmtTime(np.at));
    card.appendChild(tm);
    var left = el('div', 'next-left', countdownText(np.at - now));
    card.appendChild(left);
    var note = el('div', 'hint');
    note.style.marginTop = '8px';
    note.textContent = 'مواقيت ' + govCoords().ar + ' — محسوبة على جهازك';
    card.appendChild(note);
    var hint = el('div', 'tiny muted');
    hint.id = 'adhanHint';
    hint.style.marginTop = '6px';
    card.appendChild(hint);
    view.appendChild(card);
    refreshAdhanHint();

    var list = el('div', 'card times-list');
    var currentKey = null;
    PRAYERS.forEach(function (p) {
      var at = t[p.key];
      var row = el('div', 'time-row');
      if (at && at <= now) currentKey = p.key;
      row.appendChild(el('div', 't-name')).appendChild(el('span', 'dot'));
      row.querySelector('.t-name').appendChild(el('span', '', p.ar));
      row.appendChild(el('div', 't-val', at ? fmtTime(at) : '—'));
      list.appendChild(row);
      row.dataset.k = p.key;
    });
    view.appendChild(list);
    if (currentKey) {
      var r = list.querySelector('[data-k="' + currentKey + '"]');
      if (r) r.classList.add('current');
    }

    var govCard = el('div', 'card');
    govCard.appendChild(el('div', 'section-title', 'المحافظة'));
    var sel = el('select', 'gov-select');
    D.govs.forEach(function (g, i) {
      var o = el('option', '', g.ar);
      o.value = i;
      if (i === state.gov) o.selected = true;
      sel.appendChild(o);
    });
    sel.addEventListener('change', function () {
      state.gov = parseInt(sel.value, 10);
      store.set('gov', state.gov);
      render();
    });
    govCard.appendChild(sel);
    view.appendChild(govCard);

    var method = el('div', 'card');
    method.appendChild(el('div', 'section-title', 'طريقة الحساب'));
    method.appendChild(el('div', 'hint', 'الهيئة المصرية العامة للمساحة: الفجر ١٩٫٥°، العشاء ١٧٫٥°، والعصر على مذهب الإمام الشافعي (الظل مثله). الحساب بيتم على الجهاز من غير إنترنت ومن غير أي خدمة خارجية.'));
    method.appendChild(el('div', 'hint', 'الوقت معروض بتوقيت جهازك، فالتوقيت الصيفي بيتظبط لوحده.'));
    view.appendChild(method);

    ticker = setInterval(function () {
      if (state.tab !== 'times') return clearTicker();
      var n2 = nextPrayer();
      tm.textContent = fmtTime(n2.at);
      left.textContent = countdownText(n2.at - nowDate());
    }, 1000);
  }

  /* ---- qibla ---- */
  var lastFix = store.get('lastFix', null);
  function renderQibla() {
    clearTicker();
    view.innerHTML = '';
    var g = govCoords();
    var lat = lastFix ? lastFix.lat : g.lat, lon = lastFix ? lastFix.lon : g.lon;
    var b = bearing(lat, lon);

    var head = el('div', 'card');
    head.appendChild(el('div', 'section-title', 'اتجاه القبلة'));
    var wrap = el('div', 'qibla-wrap');
    var comp = el('div', 'compass');
    ['ش', 'ج', 'غ', 'ق'].forEach(function (c, i) {
      var s = el('span', 'cardinal', c);
      s.style.cssText = 'inset:0;display:grid;place-items:center;transform:rotate(' + (i * 90) + 'deg)';
      var inner = el('span', '', c);
      inner.style.transform = 'rotate(' + (-i * 90) + 'deg)';
      inner.style.position = 'absolute';
      inner.style.top = '10px';
      s.textContent = '';
      s.appendChild(inner);
      comp.appendChild(s);
    });
    var needle = el('div', 'needle');
    needle.appendChild(el('i'));
    needle.style.transform = 'rotate(' + b + 'deg)';
    comp.appendChild(needle);
    comp.appendChild(el('div', 'kaaba'));
    wrap.appendChild(comp);
    head.appendChild(wrap);

    var bd = el('div', 'bearing', Math.round(b) + '°');
    bd.appendChild(el('small', '', 'من الشمال'));
    head.appendChild(bd);

    var src = el('div', 'hint');
    src.style.textAlign = 'center';
    src.textContent = lastFix
      ? 'محسوبة من آخر موقع اتسجل عندك' + (lastFix.at ? ' (' + new Date(lastFix.at).toLocaleDateString('ar-EG-u-nu-latn') + ')' : '')
      : 'محسوبة من مركز ' + g.ar + '. دوس «حدّث موقعي» لحسابها من مكانك.';
    head.appendChild(src);

    var btnRow = el('div', 'row');
    btnRow.style.marginTop = '12px';
    var btnLoc = el('button', 'btn', 'حدّث موقعي');
    btnLoc.type = 'button';
    btnRow.appendChild(btnLoc);
    var btnCompass = el('button', 'btn ghost', 'شغّل البوصلة');
    btnCompass.type = 'button';
    btnRow.appendChild(btnCompass);
    head.appendChild(btnRow);
    view.appendChild(head);

    var status = el('div', 'card');
    status.appendChild(el('div', 'section-title', 'البوصلة'));
    var st = el('div', 'hint', compass.heading != null
      ? 'البوصلة شغالة. لف الموبايل لحد ما السهم يبقى على علامة الكعبة.'
      : 'لو موبايلك فيه بوصلة، دوس «شغّل البوصلة». لو مفيش، استخدم الرقم: ' + Math.round(b) + '° من الشمال.');
    status.appendChild(st);
    view.appendChild(status);

    btnLoc.addEventListener('click', function () {
      if (!navigator.geolocation) return toast('المتصفح مش بيسمح بالموقع');
      btnLoc.textContent = 'بيحدد…';
      navigator.geolocation.getCurrentPosition(function (pos) {
        lastFix = { lat: pos.coords.latitude, lon: pos.coords.longitude, at: Date.now() };
        store.set('lastFix', lastFix);
        render();
      }, function () {
        btnLoc.textContent = 'حدّث موقعي';
        toast('مقدرتش أجيب موقعك. لازم تسمح بالموقع.');
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    });
    btnCompass.addEventListener('click', function () {
      startCompass(function (h) {
        needle.style.transform = 'rotate(' + (b - h) + 'deg)';
        st.textContent = 'اتجاه الموبايل ' + Math.round(h) + '° — القبلة على ' + Math.round(b) + '°.';
      });
      setTimeout(function () {
        if (compass.heading == null) st.textContent = 'مفيش بوصلة متاحة على الجهاز ده، استخدم الرقم: ' + Math.round(b) + '° من الشمال.';
      }, 1500);
    });
    if (compass.heading != null) needle.style.transform = 'rotate(' + (b - compass.heading) + 'deg)';
  }

  /* ---- adhkar ---- */
  var SETS = [
    { id: 'morning', ar: 'الصباح' }, { id: 'evening', ar: 'المساء' },
    { id: 'sleep', ar: 'النوم' }, { id: 'wake', ar: 'الاستيقاظ' }
  ];
  function adhkarProgress(setId) {
    return store.get('adh:' + setId + ':' + todayKey(), {});
  }
  function saveAdhkarProgress(setId, p) { store.set('adh:' + setId + ':' + todayKey(), p); }

  function renderAdhkar() {
    clearTicker();
    view.innerHTML = '';
    var seg = el('div', 'segmented');
    SETS.forEach(function (s) {
      var b = el('button', s.id === state.set ? 'on' : '', s.ar);
      b.type = 'button';
      b.addEventListener('click', function () { state.set = s.id; store.set('adhkarSet', s.id); render(); });
      seg.appendChild(b);
    });
    view.appendChild(seg);

    var data = D.adhkar[state.set];
    var prog = adhkarProgress(state.set);
    function doneCount() {
      var p = adhkarProgress(state.set);
      return data.items.filter(function (it, i) { return (p[i] || 0) >= it.c; }).length;
    }

    var head = el('div', 'card');
    var r = el('div', 'row');
    var titleEl = el('div', 'section-title', data.title);
    titleEl.style.margin = '0';
    r.appendChild(titleEl);
    var pill = el('div', 'pill', doneCount() + ' من ' + data.items.length);
    r.appendChild(pill);
    head.appendChild(r);
    var pr = el('div', 'progress');
    pr.style.marginTop = '12px';
    var fill = el('i');
    fill.style.width = Math.round(doneCount() / data.items.length * 100) + '%';
    pr.appendChild(fill);
    head.appendChild(pr);
    var rr = el('div', 'row');
    var reset = el('button', 'mini warn', 'ابدأ من جديد');
    reset.type = 'button';
    reset.addEventListener('click', function () {
      saveAdhkarProgress(state.set, {});
      render();
    });
    rr.appendChild(el('div', 'tiny muted', 'دوس على العدّاد كل ما تقول الذكر.'));
    rr.appendChild(reset);
    head.appendChild(rr);
    view.appendChild(head);

    data.items.forEach(function (it, i) {
      var n = prog[i] || 0;
      var card = el('div', 'card dhikr' + (n >= it.c ? ' done' : ''));
      card.appendChild(el('div', 'txt', it.t));
      card.appendChild(el('div', 'ref', 'المصدر: ' + it.r));
      var foot = el('div', 'foot');
      foot.appendChild(el('div', 'idx', 'الذكر ' + (i + 1) + ' من ' + data.items.length));
      var cbtn = el('button', 'counter' + (n >= it.c ? ' done' : ''), n >= it.c ? 'تم ✓' : n + ' / ' + it.c);
      cbtn.type = 'button';
      cbtn.addEventListener('click', function () {
        var p = adhkarProgress(state.set);
        var cur = p[i] || 0;
        cur = cur >= it.c ? 0 : cur + 1;
        p[i] = cur;
        saveAdhkarProgress(state.set, p);
        var done = cur >= it.c;
        card.classList.toggle('done', done);
        cbtn.classList.toggle('done', done);
        cbtn.textContent = done ? 'تم ✓' : cur + ' / ' + it.c;
        pill.textContent = doneCount() + ' من ' + data.items.length;
        fill.style.width = Math.round(doneCount() / data.items.length * 100) + '%';
        if (navigator.vibrate && done) navigator.vibrate(18);
      });
      foot.appendChild(cbtn);
      card.appendChild(foot);
      view.appendChild(card);
    });
  }

  /* ---- tasbih ---- */
  function renderTasbih() {
    clearTicker();
    view.innerHTML = '';
    var idx = Math.min(state.dhikr, D.tasbih.length - 1);
    var item = D.tasbih[idx];
    var count = store.get('tb:count', 0), total = store.get('tb:total', 0);

    var card = el('div', 'card');
    var circle = el('div', 'tap-circle');
    var num = el('b', '', count);
    circle.appendChild(num);
    circle.appendChild(el('span', '', 'دوس للتسبيح'));
    card.appendChild(circle);
    card.appendChild(el('div', 'dhikr-now', item.t));

    var stat = el('div', 'stat');
    stat.appendChild(el('span', '', 'العدد الحالي'));
    stat.appendChild(el('b', '', count));
    card.appendChild(stat);
    var stat2 = el('div', 'stat');
    stat2.appendChild(el('span', '', 'المجموع الكلي'));
    stat2.appendChild(el('b', '', total));
    card.appendChild(stat2);
    card.appendChild(el('div', 'tiny muted', 'المصدر: ' + item.r));

    var row = el('div', 'row');
    row.style.marginTop = '12px';
    var rst = el('button', 'btn ghost', 'تصفير');
    rst.type = 'button';
    rst.addEventListener('click', function () {
      store.set('tb:count', 0); store.set('tb:total', 0); render();
    });
    row.appendChild(rst);
    card.appendChild(row);
    view.appendChild(card);

    var pick = el('div', 'card');
    pick.appendChild(el('div', 'section-title', 'اختار الذكر'));
    var box = el('div', 'tasbih-pick');
    D.tasbih.forEach(function (t, i) {
      var b = el('button', i === idx ? 'on' : '', t.t);
      b.type = 'button';
      b.addEventListener('click', function () {
        state.dhikr = i; store.set('tasbihDhikr', i); store.set('tb:count', 0); render();
      });
      box.appendChild(b);
    });
    pick.appendChild(box);
    view.appendChild(pick);

    circle.addEventListener('click', function () {
      var c = store.get('tb:count', 0) + 1;
      var t = store.get('tb:total', 0) + 1;
      store.set('tb:count', c); store.set('tb:total', t);
      num.textContent = c;
      stat.querySelector('b').textContent = c;
      stat2.querySelector('b').textContent = t;
      if (navigator.vibrate) navigator.vibrate(12);
    });
  }


  /* ---------------- Friday sermons ----------------
     Texts are quoted verbatim from the published source named on each card.
     Audio is a prepared slot: no khutbah recording with a clear licence was
     found, so nothing is downloaded and nothing is invented. When a licensed
     recording exists, set `audio` on the sermon in data.js and the controls
     below start working unchanged. */
  function renderSermons() {
    clearTicker();
    view.innerHTML = '';

    var head = el('div', 'card');
    head.appendChild(el('div', 'section-title', 'خطبة الجمعة'));
    head.appendChild(el('div', 'hint', 'نصوص خطب منشورة، منقولة بنصّها مع اسم مصدرها. النص محفوظ جوه التطبيق، فبيتقرأ بدون نت. الصوت لسه مش متاح بمصدر ترخيصه واضح.'));
    view.appendChild(head);

    D.sermons.forEach(function (serm) {
      var card = el('div', 'card khutbah');
      var head2 = el('div', 'head');
      var t = el('div');
      t.appendChild(el('div', 'ttl', serm.title));
      t.appendChild(el('div', 'by', serm.by));
      head2.appendChild(t);
      card.appendChild(head2);

      var det = document.createElement('details');
      det.appendChild(el('summary', '', 'اقرأ الخطبة كاملة'));
      det.appendChild(el('div', 'body', serm.text));
      var src = el('div', 'src');
      src.appendChild(document.createTextNode('المصدر: ' + serm.src + ' — ' + serm.license + ' — '));
      var a = document.createElement('a');
      a.href = serm.url; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = serm.url;
      src.appendChild(a);
      det.appendChild(src);
      card.appendChild(det);

      var slot = el('div', 'audio-slot');
      var info = el('div');
      if (serm.audio) {
        info.appendChild(el('div', 't', 'صوت الخطبة'));
        info.appendChild(el('div', 's', serm.audio.dur + ' · ' + fmtSize(serm.audio.kb)));
      } else {
        info.appendChild(el('div', 't', 'الصوت'));
        info.appendChild(el('div', 's', 'مفيش تسجيل بمصدر ترخيصه واضح، فمكانه فاضي لحد ما يبقى فيه مصدر نضيفه.'));
      }
      slot.appendChild(info);
      if (serm.audio) {
        var playBtn = el('button', 'mini go', '▶');
        playBtn.type = 'button';
        playBtn.addEventListener('click', function () {
          idbGet('sermon:' + serm.id).then(function (rec) {
            if (!rec || !rec.blob) return toast('نزّل الصوت الأول');
            new Audio(URL.createObjectURL(rec.blob)).play().catch(function () {});
          });
        });
        slot.appendChild(playBtn);
        var dlBtn = el('button', 'mini', 'نزّل');
        dlBtn.type = 'button';
        dlBtn.addEventListener('click', function () { toast('التنزيل هيتوصل مع أول تسجيل متاح'); });
        slot.appendChild(dlBtn);
      } else {
        var off = el('button', 'mini', 'مقفول');
        off.type = 'button';
        off.disabled = true;
        off.style.opacity = '.55';
        slot.appendChild(off);
      }
      card.appendChild(slot);
      view.appendChild(card);
    });

    var note = el('div', 'card');
    note.appendChild(el('div', 'section-title', 'عن النصوص'));
    note.appendChild(el('div', 'hint', 'الخطبة الأولى منقولة من نص منشور على ويكي مصدر، والثانية متن حديث في سنن أبي داود. مفيش خطبة مكتوبة أو معاد صياغتها هنا، ومفيش تسجيل صوتي من مصدر مش معروف ترخيصه.'));
    view.appendChild(note);
  }

  /* ---- reciters ---- */
  function renderReciters() {
    clearTicker();
    view.innerHTML = '';
    if (state.reciter) return renderSurahs();

    var head = el('div', 'card');
    head.appendChild(el('div', 'section-title', 'القرّاء'));
    head.appendChild(el('div', 'hint', 'نزّل السورة مرة واحدة، وبعدها تسمعها من غير نت. الصوت من mp3quran.net.'));
    var storeRow = el('div', 'row');
    storeRow.style.marginTop = '12px';
    var storeInfo = el('div', 'tiny muted', 'بجيب المساحة…');
    storeRow.appendChild(storeInfo);
    head.appendChild(storeRow);
    view.appendChild(head);

    idbAll().then(function (all) {
      var used = 0, cnt = 0;
      Object.keys(all).forEach(function (k) { used += all[k].size || 0; cnt++; });
      storeInfo.textContent = 'عندك ' + cnt + ' سورة — ' + fmtSize(used / 1024) + ' من مساحة المتصفح';
      if (cnt) {
        var clear = el('button', 'mini warn', 'امسح الكل');
        clear.type = 'button';
        clear.addEventListener('click', function () {
          if (!confirm('تمسح كل السور المنزلة؟')) return;
          var ps = Object.keys(all).map(function (k) { return idbDel(k); });
          Promise.all(ps).then(function () { toast('اتمسحوا كلهم'); render(); });
        });
        storeRow.appendChild(clear);
      }
    });

    var list = el('div', 'card');
    D.reciters.forEach(function (rec) {
      var row = el('div', 'reciter');
      var info = el('div');
      info.appendChild(el('div', 'nm', rec.ar));
      var tot = rec.kb.reduce(function (a, b) { return a + b; }, 0);
      info.appendChild(el('div', 'sub', '114 سورة · المصحف كامل ' + fmtSize(tot)));
      row.appendChild(info);
      var go = el('button', 'mini go', 'السور');
      go.type = 'button';
      go.addEventListener('click', function () { state.reciter = rec.id; render(); });
      row.appendChild(go);
      list.appendChild(row);
    });
    view.appendChild(list);

    view.appendChild(el('div', 'empty', 'المصحف كامل بالصوت بياخد من ٤٢٨ م.ب لحد ٢٫٣ ج.ب حسب القارئ، وأغلب المتصفحات على الموبايل مش هتسمح بالحجم ده كله. نزّل اللي انت محتاجه سورة سورة.'));
  }

  function renderSurahs() {
    view.innerHTML = '';
    var rec = D.reciters.filter(function (r) { return r.id === state.reciter; })[0];
    var back = el('div', 'card');
    var row = el('div', 'row');
    var b = el('button', 'mini', '→ القرّاء');
    b.type = 'button';
    b.addEventListener('click', function () { state.reciter = null; render(); });
    row.appendChild(b);
    row.appendChild(el('div', 'small', rec.ar));
    back.appendChild(row);
    var used = el('div', 'tiny muted');
    used.style.marginTop = '8px';
    back.appendChild(used);
    view.appendChild(back);

    var list = el('div', 'card');
    view.appendChild(list);

    var playerBox = null;
    var audio = null;

    var seeking = false;
    function fmtDur(sec) {
      if (!isFinite(sec)) return '0:00';
      var m = Math.floor(sec / 60), r = Math.floor(sec % 60);
      return m + ':' + String(r).padStart(2, '0');
    }
    function playBlob(surah, blob) {
      if (!audio) {
        playerBox = el('div', 'card player');
        var t = el('div', 'np-title');
        t.id = 'nowPlaying';
        playerBox.appendChild(t);
        var prow = el('div', 'np-row');
        var btn = el('button', 'np-btn', '▶');
        btn.type = 'button';
        var cur = el('div', 'np-time', '0:00');
        var seek = document.createElement('input');
        seek.type = 'range'; seek.className = 'np-seek'; seek.min = 0; seek.max = 1000; seek.value = 0;
        seek.setAttribute('aria-label', 'مقدار التشغيل');
        var dur = el('div', 'np-time', '0:00');
        prow.appendChild(btn); prow.appendChild(cur); prow.appendChild(seek); prow.appendChild(dur);
        playerBox.appendChild(prow);
        audio = document.createElement('audio');
        audio.preload = 'metadata';
        audio.style.display = 'none';
        playerBox.appendChild(audio);
        view.appendChild(playerBox);

        btn.addEventListener('click', function () {
          if (audio.paused) audio.play().catch(function () {}); else audio.pause();
        });
        audio.addEventListener('play', function () { btn.textContent = '❚❚'; });
        audio.addEventListener('pause', function () { btn.textContent = '▶'; });
        audio.addEventListener('ended', function () { btn.textContent = '▶'; seek.value = 0; });
        audio.addEventListener('loadedmetadata', function () { dur.textContent = fmtDur(audio.duration); });
        audio.addEventListener('timeupdate', function () {
          cur.textContent = fmtDur(audio.currentTime);
          if (!seeking && audio.duration) seek.value = Math.round(audio.currentTime / audio.duration * 1000);
        });
        seek.addEventListener('input', function () {
          seeking = true;
          if (audio.duration) cur.textContent = fmtDur(seek.value / 1000 * audio.duration);
        });
        seek.addEventListener('change', function () {
          if (audio.duration) audio.currentTime = seek.value / 1000 * audio.duration;
          seeking = false;
        });
      }
      if (audio.dataset.url) URL.revokeObjectURL(audio.dataset.url);
      var url = URL.createObjectURL(blob);
      audio.dataset.url = url;
      audio.src = url;
      $('#nowPlaying').textContent = 'بيشتغل: سورة ' + D.surahs[surah - 1].ar + ' — ' + rec.ar;
      audio.play().catch(function () {});
    }

    idbAll().then(function (all) {
      var sum = 0;
      Object.keys(all).forEach(function (k) { sum += all[k].size || 0; });
      used.textContent = 'المساحة المستخدمة: ' + fmtSize(sum / 1024) + ' · ' + Object.keys(all).length + ' سورة';

      D.surahs.forEach(function (s) {
        var k = key(rec.id, s.n);
        var got = all[k];
        var row = el('div', 'surah');
        row.appendChild(el('div', 'num', s.n));
        var meta = el('div', 'meta');
        meta.appendChild(el('div', 'nm', 'سورة ' + s.ar));
        meta.appendChild(el('div', 'sz', s.ay + ' آية · ' + fmtSize(rec.kb[s.n - 1])));
        row.appendChild(meta);
        var act = el('div', 'act');
        if (got) {
          var pb = el('button', 'mini go', '▶');
          pb.type = 'button';
          pb.setAttribute('aria-label', 'تشغيل');
          pb.addEventListener('click', function () { playBlob(s.n, got.blob); });
          act.appendChild(pb);
          var db = el('button', 'mini warn', 'حذف');
          db.type = 'button';
          db.addEventListener('click', function () {
            idbDel(k).then(function () { toast('اتمسحت سورة ' + s.ar); render(); });
          });
          act.appendChild(db);
        } else {
          var dl = el('button', 'mini', 'نزّل');
          dl.type = 'button';
          dl.addEventListener('click', function () {
            dl.disabled = true;
            dl.textContent = '…';
            var bar = el('div', 'dl-bar');
            var bi = el('i');
            bar.appendChild(bi);
            meta.appendChild(bar);
            downloadSurah(rec, s.n, function (p) { bi.style.width = Math.round(p * 100) + '%'; })
              .then(function (size) {
                toast('اتنزلت سورة ' + s.ar + ' — ' + fmtSize(size / 1024));
                render();
              })
              .catch(function (e) {
                dl.disabled = false;
                dl.textContent = 'نزّل';
                if (bar.parentNode) bar.parentNode.removeChild(bar);
                var q = e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || ''));
                toast(q ? 'مساحة المتصفح مليت. امسح سور مش محتاجها.' : 'النزيل فشل: ' + (e.message || e.name), 4000);
              });
          });
          act.appendChild(dl);
        }
        row.appendChild(act);
        list.appendChild(row);
      });
    }).catch(function (e) {
      list.appendChild(el('div', 'empty', 'مشكلة في التخزين: ' + e.message));
    });
  }


  /* debug hook used by the build's verification script */
  window.RATTL_TIMES = function (y, m, d, lat, lon) {
    var t = PT.for(new Date(y, m - 1, d), lat, lon), o = {};
    Object.keys(t).forEach(function (k) { o[k] = t[k] ? t[k].toISOString() : null; });
    return o;
  };


  /* ---------------- adhan ----------------
     Friday sermon: reserved, deliberately not built. The section is asked for
     separately; when its shape is settled it can be added here and in the
     settings sheet without touching the rest. */
  var AD = D.adhan;
  var adhanState = store.get('adhan', {
    on: false, muezzin: AD[0].id,
    prayers: ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], vol: 0.85
  });
  if (!adhanState.prayers) adhanState.prayers = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  var adhanAudio = document.createElement('audio');
  adhanAudio.preload = 'auto';
  adhanAudio.style.display = 'none';
  document.body.appendChild(adhanAudio);
  var adhanUrl = null, previewTimer = null, previewing = false;

  function adhanById(id) {
    return AD.filter(function (a) { return a.id === id; })[0] || AD[0];
  }
  function firedKey() { return 'fired:' + todayKey(nowDate()); }
  function adhanFired() { return store.get(firedKey(), {}); }
  function markFired(k) { var m = adhanFired(); m[k] = 1; store.set(firedKey(), m); }

  function adhanBanner(show, name) {
    var b = $('#adhanBanner');
    if (!b) return;
    if (name) $('#adhanBannerName').textContent = name;
    b.classList.toggle('show', !!show);
  }

  function stopAdhan() {
    adhanAudio.pause();
    adhanAudio.currentTime = 0;
    clearTimeout(previewTimer);
    previewing = false;
    adhanBanner(false);
  }

  function playAdhanSource(id, isPreview) {
    return idbGet('adhan:' + id).catch(function () { return null; }).then(function (rec) {
      var useBlob = !!(rec && rec.blob);
      if (adhanUrl) { URL.revokeObjectURL(adhanUrl); adhanUrl = null; }
      var src = useBlob ? URL.createObjectURL(rec.blob) : adhanById(id).url;
      if (useBlob) adhanUrl = src;
      adhanAudio.src = src;
      adhanAudio.volume = Math.max(0, Math.min(1, adhanState.vol));
      previewing = !!isPreview;
      clearTimeout(previewTimer);
      if (isPreview) previewTimer = setTimeout(stopAdhan, 12000);
      var p = adhanAudio.play();
      if (p && p.catch) p.catch(function () {
        toast(useBlob ? 'المتصفح منع التشغيل التلقائي' : 'صوت الأذان مش منزّل ومفيش نت');
        stopAdhan();
      });
      return useBlob;
    });
  }

  function fireAdhan(prayer) {
    var a = adhanById(adhanState.muezzin);
    adhanBanner(true, 'أذان ' + prayer.ar + ' — ' + a.ar);
    playAdhanSource(adhanState.muezzin, false).then(function (fromDevice) {
      if (!fromDevice) toast('الأذان بيتشغّل من النت — نزّله يشتغل بدون نت');
    });
  }

  function checkAdhan() {
    if (!adhanState.on) return;
    if (!adhanAudio.paused) return;
    var t = timesFor(nowDate()), n = nowDate().getTime(), fired = adhanFired();
    for (var i = 0; i < PRAYERS.length; i++) {
      var p = PRAYERS[i];
      if (p.key === 'sunrise') continue;
      var at = t[p.key];
      if (!at) continue;
      var diff = n - at.getTime();
      if (diff >= 0 && diff < 120000 && !fired[p.key] && adhanState.prayers.indexOf(p.key) >= 0) {
        markFired(p.key);
        fireAdhan(p);
        break;
      }
    }
  }

  adhanAudio.addEventListener('pause', function () { if (!previewing) adhanBanner(false); });
  adhanAudio.addEventListener('ended', function () { adhanBanner(false); });

  function refreshAdhanHint() {
    var h = $('#adhanHint');
    if (!h) return;
    if (adhanState.on) {
      h.textContent = 'الأذان شغال — ' + adhanById(adhanState.muezzin).ar;
    } else {
      h.textContent = 'الأذان مقفول — تظبيطه من الجرس فوق';
    }
  }

  function openSheet() {
    $('#sheetBack').classList.add('show');
    $('#sheet').classList.add('show');
    renderSheet();
  }
  function closeSheet() {
    $('#sheetBack').classList.remove('show');
    $('#sheet').classList.remove('show');
  }
  $('#sheetBack').addEventListener('click', closeSheet);
  $('#adhanBtn').addEventListener('click', openSheet);
  $('#adhanStop').addEventListener('click', stopAdhan);

  function renderSheet() {
    var body = $('#sheetBody');
    body.innerHTML = '';

    var row = el('div', 'sheet-row');
    var lab = el('div');
    lab.appendChild(el('div', 'lab', 'تشغيل الأذان'));
    lab.appendChild(el('div', 'sub', adhanState.on
      ? 'هيشتغل أول ما يدخل وقت الصلاة والتطبيق مفتوح.'
      : 'مقفول. مش هيطلع أي صوت.'));
    row.appendChild(lab);
    var sw = el('button', 'switch' + (adhanState.on ? ' on' : ''));
    sw.type = 'button';
    sw.setAttribute('aria-label', 'تشغيل الأذان');
    sw.appendChild(el('i'));
    sw.addEventListener('click', function () {
      adhanState.on = !adhanState.on;
      store.set('adhan', adhanState);
      if (!adhanState.on) stopAdhan();
      renderSheet();
      refreshAdhanHint();
    });
    row.appendChild(sw);
    body.appendChild(row);

    body.appendChild(el('div', 'section-title', 'الصلوات اللي يأذن لها'));
    var chips = el('div', 'chips');
    PRAYERS.forEach(function (p) {
      if (p.key === 'sunrise') return;
      var on = adhanState.prayers.indexOf(p.key) >= 0;
      var c = el('button', on ? 'on' : '', p.ar);
      c.type = 'button';
      c.addEventListener('click', function () {
        var i = adhanState.prayers.indexOf(p.key);
        if (i >= 0) adhanState.prayers.splice(i, 1); else adhanState.prayers.push(p.key);
        store.set('adhan', adhanState);
        renderSheet();
      });
      chips.appendChild(c);
    });
    body.appendChild(chips);

    body.appendChild(el('div', 'section-title', 'المؤذن'));
    var list = el('div');
    body.appendChild(list);
    idbAll().catch(function () { return {}; }).then(function (all) {
      list.innerHTML = '';
      AD.forEach(function (a) {
        var got = all['adhan:' + a.id];
        var r = el('div', 'muezzin' + (adhanState.muezzin === a.id ? ' pick' : ''));
        var info = el('div', 'info');
        info.appendChild(el('div', 'nm', a.ar));
        info.appendChild(el('div', 'sub', a.dur + ' · ' + fmtSize(a.kb) + (got ? ' · محفوظ على الجهاز' : ' · لازم تنزّله يشتغل بدون نت')));
        r.appendChild(info);
        var pick = el('button', 'mini' + (adhanState.muezzin === a.id ? ' go' : ''), adhanState.muezzin === a.id ? 'مختار' : 'اختار');
        pick.type = 'button';
        pick.addEventListener('click', function () {
          adhanState.muezzin = a.id;
          store.set('adhan', adhanState);
          renderSheet();
          refreshAdhanHint();
        });
        r.appendChild(pick);
        var prev = el('button', 'mini', '▶');
        prev.type = 'button';
        prev.setAttribute('aria-label', 'تجربة الصوت');
        prev.addEventListener('click', function () {
          adhanState.vol = adhanState.vol;
          playAdhanSource(a.id, true).then(function (fromDevice) {
            if (!fromDevice) toast('دي تجربة من النت — نزّل الصوت عشان يشتغل بدون نت');
          });
        });
        r.appendChild(prev);
        if (got) {
          var del = el('button', 'mini warn', 'حذف');
          del.type = 'button';
          del.addEventListener('click', function () {
            idbDel('adhan:' + a.id).then(function () { toast('اتمسح صوت ' + a.ar); renderSheet(); });
          });
          r.appendChild(del);
        } else {
          var dl = el('button', 'mini', 'نزّل');
          dl.type = 'button';
          dl.addEventListener('click', function () {
            dl.disabled = true;
            dl.textContent = '…';
            fetch(a.url, { mode: 'cors' }).then(function (resp) {
              if (!resp.ok) throw new Error('HTTP ' + resp.status);
              var total = parseInt(resp.headers.get('content-length') || '0', 10) || a.kb * 1024;
              var reader = resp.body.getReader(), chunks = [], got = 0;
              function pump() {
                return reader.read().then(function (x) {
                  if (x.done) return;
                  chunks.push(x.value); got += x.value.length;
                  dl.textContent = Math.round(got / total * 100) + '%';
                  return pump();
                });
              }
              return pump().then(function () {
                var blob = new Blob(chunks, { type: 'audio/mpeg' });
                return idbPut('adhan:' + a.id, { blob: blob, size: blob.size, at: Date.now() });
              });
            }).then(function () {
              toast('اتنزّل صوت ' + a.ar + ' — ' + fmtSize(a.kb));
              renderSheet();
            }).catch(function (e) {
              dl.disabled = false;
              dl.textContent = 'نزّل';
              var q = e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || ''));
              toast(q ? 'مساحة المتصفح مليت. امسح صوت مش محتاجه.' : 'النزيل فشل: ' + (e.message || e.name), 4000);
            });
          });
          r.appendChild(dl);
        }
        list.appendChild(r);
      });

      var volRow = el('div');
      volRow.appendChild(el('div', 'section-title', 'الصوت'));
      var vol = document.createElement('input');
      vol.type = 'range'; vol.className = 'vol'; vol.min = 0; vol.max = 100;
      vol.value = Math.round(adhanState.vol * 100);
      vol.setAttribute('aria-label', 'مستوى صوت الأذان');
      vol.addEventListener('input', function () {
        adhanState.vol = parseInt(vol.value, 10) / 100;
        adhanAudio.volume = adhanState.vol;
        store.set('adhan', adhanState);
      });
      volRow.appendChild(vol);
      var testRow = el('div', 'row');
      var test = el('button', 'btn ghost', 'جرّب الصوت ١٢ ثانية');
      test.type = 'button';
      test.addEventListener('click', function () { playAdhanSource(adhanState.muezzin, true); });
      var stop = el('button', 'btn ghost', 'إيقاف');
      stop.type = 'button';
      stop.addEventListener('click', stopAdhan);
      testRow.appendChild(test);
      testRow.appendChild(stop);
      volRow.appendChild(testRow);
      volRow.appendChild(el('div', 'tiny muted', 'الصوت من archive.org — تسجيلات موقوفة للملكية العامة (Public Domain Mark 1.0)، ومنها أذان ناصر القطامي وماجد الحمذاني وأحمد العمادي ومشاري العفاسي ومختار حاج سليمان.'));
      body.appendChild(volRow);
    });
  }

  /* ---------------- boot ---------------- */
  applyTheme();
  render();
  refreshAdhanHint();
  checkAdhan();
  setInterval(checkAdhan, 1000);

  if ('serviceWorker' in navigator && !window.RATTL_SINGLE && location.protocol.indexOf('http') === 0) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    });
  }
})();
