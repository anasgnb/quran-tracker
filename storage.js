/* ==========================================================================
   storage.js — Persistent localStorage store + safe JSON backup export/import
   Starts with an EMPTY revision log (no fake user data).
   ========================================================================== */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'quran_revision_tracker_state_v1';
  const THEME_KEY = 'quran_revision_tracker_theme_v1';
  const SCHEMA_VERSION = 1;

  function createEmptyState() {
    const D = global.QRTData;
    return {
      version: SCHEMA_VERSION,
      nextSessionSeq: 1,
      sessions: [],
      manualRatings: {},
      hizbNotes: {},
      weakThumuns: [],
      asbahaniEpisodes: D.INITIAL_ASBAHANI_EPISODES.map((ep, idx) => ({
        id: 'ep_' + (idx + 1),
        number: ep.number,
        title: ep.title,
        url: '',
        studied: false,
        studiedDate: null
      })),
      settings: {
        dailyMin: 1,
        startDate: null,
        ramadanDate: D.DEFAULT_RAMADAN_DATE,
        khatmahStartDate: null,
        khatmahCutoffSeq: 0,
        playlistUrl: D.DEFAULT_PLAYLIST_URL,
        asbahaniNotes: ''
      }
    };
  }

  function isValidDateStr(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  // Migrate legacy weak-thumun states (old Arabic labels or label fields)
  // to numeric severity: 1 = يحتاج تثبيتًا (yellow), 2 = تعثّر أحيانًا (orange),
  // 3 = أخطاء كثيرة (red). Old labels map by matching severity/color.
  const THUMUN_LABEL_TO_STATUS = {
    'تحتاج مراجعة': 1,
    'يجب مراجعتها جيدًا': 2,
    'يجب مراجعتها جيدا': 2,
    'يجب مراجعتها أكثر': 3,
    'يجب مراجعتها اكثر': 3,
    'يحتاج تثبيتًا': 1,
    'يحتاج تثبيتا': 1,
    'تعثّر أحيانًا': 2,
    'تعثر أحيانا': 2,
    'أخطاء كثيرة': 3,
    'اخطاء كثيرة': 3
  };

  function migrateThumunStatus(t) {
    const candidates = [t && t.status, t && t.state, t && t.label, t && t.statusLabel];
    for (const c of candidates) {
      if (typeof c === 'string' && THUMUN_LABEL_TO_STATUS[c.trim()] != null) {
        return THUMUN_LABEL_TO_STATUS[c.trim()];
      }
    }
    return clampInt(t && t.status, 1, 3, 1);
  }

  function findInvalidDate(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (Array.isArray(raw.sessions)) {
      for (const s of raw.sessions) {
        if (s && s.date != null && s.date !== '' && !isValidDateStr(s.date)) return s.date;
      }
    }
    if (Array.isArray(raw.asbahaniEpisodes)) {
      for (const e of raw.asbahaniEpisodes) {
        if (e && e.studiedDate != null && e.studiedDate !== '' && !isValidDateStr(e.studiedDate)) return e.studiedDate;
      }
    }
    const rs = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    for (const key of ['startDate', 'ramadanDate', 'khatmahStartDate']) {
      if (rs[key] != null && rs[key] !== '' && !isValidDateStr(rs[key])) return rs[key];
    }
    return null;
  }

  function sanitizeUrl(u) {
    if (typeof u !== 'string') return '';
    const trimmed = u.trim();
    if (!trimmed) return '';
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
      return '';
    } catch (_) {
      return '';
    }
  }

  function clampInt(n, min, max, fallback) {
    if (n === null || n === undefined || n === '' || typeof n === 'boolean') return fallback;
    const v = Number(n);
    if (!Number.isFinite(v)) return fallback;
    return Math.min(max, Math.max(min, Math.round(v)));
  }


  // Strict import validation: wrong types / out-of-range values reject the
  // whole file instead of being silently clamped into different data.
  // Missing fields stay allowed (legacy backups); present fields must be valid.
  function validateImport(inner) {
    const bad = (msg) => msg;
    const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
    const today = (() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })();
    if (inner.version !== undefined && !isInt(inner.version)) return bad('رقم إصدار النسخة غير صالح.');
    if (inner.sessions !== undefined && !Array.isArray(inner.sessions)) return bad('قائمة الجلسات غير صالحة.');
    const sessIds = new Set(); const sessSeqs = new Set(); let maxSeq = 0;
    for (const s of inner.sessions || []) {
      if (!s || typeof s !== 'object' || Array.isArray(s)) return bad('جلسة مراجعة غير صالحة في النسخة.');
      if (!isValidDateStr(s.date)) return bad('جلسة بتاريخ غير صالح (' + s.date + ').');
      if (s.date > today) return bad('جلسة بتاريخ مستقبلي (' + s.date + ') لا يمكن استيرادها.');
      if (!isInt(s.fromHizb) || s.fromHizb < 1 || s.fromHizb > 60) return bad('رقم حزب بداية خارج 1-60.');
      if (!isInt(s.toHizb) || s.toHizb < 1 || s.toHizb > 60) return bad('رقم حزب نهاية خارج 1-60.');
      if (s.toHizb < s.fromHizb) return bad('نطاق أحزاب معكوس في إحدى الجلسات.');
      if (!isInt(s.rating) || s.rating < 1 || s.rating > 3) return bad('تقييم جلسة خارج 1-3.');
      if (s.note !== undefined && typeof s.note !== 'string') return bad('ملاحظة جلسة غير نصية.');
      if (s.id !== undefined) {
        if (typeof s.id !== 'string' || !s.id) return bad('معرّف جلسة غير صالح.');
        if (sessIds.has(s.id)) return bad('معرّفات جلسات مكررة في النسخة.');
        sessIds.add(s.id);
      }
      if (s.seq !== undefined) {
        if (!isInt(s.seq) || s.seq < 1) return bad('تسلسل جلسة غير صالح.');
        if (sessSeqs.has(s.seq)) return bad('تسلسل جلسات مكرر في النسخة.');
        sessSeqs.add(s.seq); if (s.seq > maxSeq) maxSeq = s.seq;
      }
    }
    if (inner.nextSessionSeq !== undefined && (!isInt(inner.nextSessionSeq) || inner.nextSessionSeq < 1 || inner.nextSessionSeq <= maxSeq)) {
      return bad('تسلسل الجلسة التالية غير متسق مع الجلسات.');
    }
    for (const [field, isRating] of [['manualRatings', true], ['hizbNotes', false]]) {
      const obj = inner[field];
      if (obj === undefined) continue;
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return bad('حقل ' + field + ' غير صالح.');
      for (const k of Object.keys(obj)) {
        const h = Number(k);
        if (!Number.isInteger(h) || h < 1 || h > 60 || String(h) !== k) return bad('رقم حزب خارج 1-60 في ' + field + '.');
        if (isRating && (!isInt(obj[k]) || obj[k] < 1 || obj[k] > 3)) return bad('تقييم يدوي خارج 1-3.');
        if (!isRating && typeof obj[k] !== 'string') return bad('ملاحظة حزب غير نصية.');
      }
    }
    if (inner.weakThumuns !== undefined && !Array.isArray(inner.weakThumuns)) return bad('قائمة الأثمان غير صالحة.');
    const thIds = new Set();
    for (const t of inner.weakThumuns || []) {
      if (!t || typeof t !== 'object' || Array.isArray(t)) return bad('ثمن ضعيف غير صالح في النسخة.');
      if (!isInt(t.hizb) || t.hizb < 1 || t.hizb > 60) return bad('حزب ثمن خارج 1-60.');
      if (typeof t.head !== 'string' || !t.head.trim()) return bad('رأس ثمن فارغ في النسخة.');
      if (t.head.trim().length > 200) return bad('رأس ثمن أطول من 200 حرف.');
      const st = t.status !== undefined ? t.status : (t.state !== undefined ? t.state : t.label);
      const stOk = (isInt(st) && st >= 1 && st <= 3) ||
        (typeof st === 'string' && THUMUN_LABEL_TO_STATUS[st.trim()] != null);
      if (!stOk) return bad('حالة ثمن خارج الحالات الثلاث.');
      if (t.createdAt !== undefined && t.createdAt !== '' && !isValidDateStr(t.createdAt)) return bad('تاريخ إنشاء ثمن غير صالح.');
      if (t.id !== undefined) {
        if (typeof t.id !== 'string' || !t.id || thIds.has(t.id)) return bad('معرّف ثمن مكرر أو غير صالح.');
        thIds.add(t.id);
      }
    }
    if (inner.asbahaniEpisodes !== undefined && !Array.isArray(inner.asbahaniEpisodes)) return bad('قائمة الحلقات غير صالحة.');
    const epIds = new Set();
    for (const e of inner.asbahaniEpisodes || []) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return bad('حلقة غير صالحة في النسخة.');
      if (e.title !== undefined && typeof e.title !== 'string') return bad('عنوان حلقة غير نصي.');
      if (e.url !== undefined && e.url !== '' && !sanitizeUrl(e.url)) return bad('رابط حلقة غير صالح.');
      if (e.studied !== undefined && typeof e.studied !== 'boolean') return bad('حالة دراسة حلقة غير صالحة.');
      if (e.studiedDate != null && e.studiedDate !== '') {
        if (!isValidDateStr(e.studiedDate)) return bad('تاريخ دراسة حلقة غير صالح.');
        if (e.studiedDate > today) return bad('تاريخ دراسة حلقة في المستقبل.');
      }
      if (e.id !== undefined) {
        if (typeof e.id !== 'string' || !e.id || epIds.has(e.id)) return bad('معرّف حلقة مكرر أو غير صالح.');
        epIds.add(e.id);
      }
    }
    const rs = inner.settings;
    if (rs !== undefined) {
      if (!rs || typeof rs !== 'object' || Array.isArray(rs)) return bad('الإعدادات غير صالحة.');
      if (rs.dailyMin !== undefined && (!isInt(rs.dailyMin) || rs.dailyMin < 1 || rs.dailyMin > 20)) return bad('الحد الأدنى اليومي خارج 1-20.');
      if (rs.khatmahCutoffSeq !== undefined && (!isInt(rs.khatmahCutoffSeq) || rs.khatmahCutoffSeq < 0 || rs.khatmahCutoffSeq > (isInt(inner.nextSessionSeq) ? inner.nextSessionSeq - 1 : 10000000))) return bad('حد الختمة غير متسق مع الجلسات.');
      if (rs.khatmahStartDate != null && rs.khatmahStartDate !== '' && rs.khatmahStartDate > today) return bad('تاريخ بدء الختمة في المستقبل.');
      if (rs.playlistUrl !== undefined && rs.playlistUrl !== '' && !sanitizeUrl(rs.playlistUrl)) return bad('رابط قائمة التشغيل غير صالح.');
      if (rs.asbahaniNotes !== undefined && typeof rs.asbahaniNotes !== 'string') return bad('ملاحظات الأصبهاني غير نصية.');
    }
    return null;
  }

  function normalizeState(raw) {
    const base = createEmptyState();
    if (!raw || typeof raw !== 'object') return base;

    // Sessions
    const sessions = [];
    let maxSeq = 0;
    if (Array.isArray(raw.sessions)) {
      raw.sessions.forEach((s, i) => {
        if (!s || typeof s !== 'object') return;
        const from = clampInt(s.fromHizb, 1, 60, null);
        const to = clampInt(s.toHizb, 1, 60, from);
        if (from === null || to === null) return;
        const lo = Math.min(from, to);
        const hi = Math.max(from, to);
        const seq = Number.isFinite(Number(s.seq)) && Number(s.seq) > 0 ? Math.floor(Number(s.seq)) : (i + 1);
        if (seq > maxSeq) maxSeq = seq;
        if (!isValidDateStr(s.date)) return;
        sessions.push({
          id: typeof s.id === 'string' && s.id ? s.id : ('sess_' + seq + '_' + i),
          seq,
          date: s.date,
          fromHizb: lo,
          toHizb: hi,
          rating: clampInt(s.rating, 1, 3, 2),
          note: typeof s.note === 'string' ? s.note.slice(0, 2000) : ''
        });
      });
    }

    // Manual ratings
    const manualRatings = {};
    if (raw.manualRatings && typeof raw.manualRatings === 'object') {
      Object.keys(raw.manualRatings).forEach((k) => {
        const h = clampInt(k, 1, 60, null);
        const r = clampInt(raw.manualRatings[k], 1, 3, null);
        if (h !== null && r !== null) manualRatings[String(h)] = r;
      });
    }

    // Hizb notes
    const hizbNotes = {};
    if (raw.hizbNotes && typeof raw.hizbNotes === 'object') {
      Object.keys(raw.hizbNotes).forEach((k) => {
        const h = clampInt(k, 1, 60, null);
        const txt = typeof raw.hizbNotes[k] === 'string' ? raw.hizbNotes[k].slice(0, 4000) : '';
        if (h !== null && txt.trim()) hizbNotes[String(h)] = txt;
      });
    }

    // Weak thumuns (strictly states 1..3)
    const weakThumuns = [];
    if (Array.isArray(raw.weakThumuns)) {
      raw.weakThumuns.forEach((t, i) => {
        if (!t || typeof t !== 'object') return;
        const h = clampInt(t.hizb, 1, 60, null);
        const head = typeof t.head === 'string' ? t.head.trim().slice(0, 200) : '';
        if (h === null || !head) return;
        weakThumuns.push({
          id: typeof t.id === 'string' && t.id ? t.id : ('th_' + i + '_' + Date.now()),
          hizb: h,
          head,
          status: migrateThumunStatus(t),
          createdAt: typeof t.createdAt === 'string' ? t.createdAt : ''
        });
      });
    }

    // Asbahani episodes
    let episodes = [];
    if (Array.isArray(raw.asbahaniEpisodes)) {
      episodes = raw.asbahaniEpisodes
        .filter((e) => e && typeof e === 'object')
        .map((e, i) => ({
          id: typeof e.id === 'string' && e.id ? e.id : ('ep_' + (i + 1) + '_' + Date.now()),
          number: i + 1,
          title: typeof e.title === 'string' && e.title.trim() ? e.title.trim().slice(0, 200) : ('الحلقة ' + (i + 1)),
          url: sanitizeUrl(e.url),
          studied: Boolean(e.studied),
          studiedDate: e.studied && isValidDateStr(e.studiedDate) ? e.studiedDate : null
        }));
    } else {
      episodes = base.asbahaniEpisodes;
    }

    // Settings
    const rs = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    const nextSeq = Math.max(maxSeq + 1, clampInt(raw.nextSessionSeq, 1, 10000000, maxSeq + 1));
    const cutoffSeq = clampInt(rs.khatmahCutoffSeq, 0, nextSeq - 1, 0);

    return {
      version: SCHEMA_VERSION,
      nextSessionSeq: nextSeq,
      sessions,
      manualRatings,
      hizbNotes,
      weakThumuns,
      asbahaniEpisodes: episodes,
      settings: {
        dailyMin: clampInt(rs.dailyMin, 1, 20, 1),
        startDate: isValidDateStr(rs.startDate) ? rs.startDate : null,
        ramadanDate: isValidDateStr(rs.ramadanDate) ? rs.ramadanDate : base.settings.ramadanDate,
        khatmahStartDate: isValidDateStr(rs.khatmahStartDate) ? rs.khatmahStartDate : null,
        khatmahCutoffSeq: cutoffSeq,
        playlistUrl: rs.playlistUrl === undefined ? base.settings.playlistUrl : sanitizeUrl(rs.playlistUrl),
        asbahaniNotes: typeof rs.asbahaniNotes === 'string' ? rs.asbahaniNotes.slice(0, 12000) : ''
      }
    };
  }

  function loadState() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return { state: createEmptyState(), error: null };
      }
      const parsed = JSON.parse(raw);
      return { state: normalizeState(parsed), error: null };
    } catch (err) {
      return {
        state: createEmptyState(),
        error: 'تعذّر قراءة البيانات المحفوظة على الجهاز. يمكنك استيراد نسخة احتياطية أو إعادة المحاولة.'
      };
    }
  }

  function saveState(state) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return { ok: true, error: null };
    } catch (err) {
      return {
        ok: false,
        error: 'تعذّر حفظ البيانات على جهازك (قد تكون مساحة التخزين ممتلئة أو الحفظ مقيّدًا).'
      };
    }
  }

  function loadTheme() {
    try {
      const t = global.localStorage.getItem(THEME_KEY);
      return t === 'dark' ? 'dark' : 'light'; // Default is ALWAYS light; never follows system
    } catch (_) {
      return 'light';
    }
  }

  function saveTheme(theme) {
    const val = theme === 'dark' ? 'dark' : 'light';
    try {
      global.localStorage.setItem(THEME_KEY, val);
    } catch (_) {
      // ignore storage failure for theme preference
    }
    return val;
  }

  function buildExportPayload(state) {
    return {
      app: 'quran-revision-tracker',
      exportedAt: new Date().toISOString(),
      version: SCHEMA_VERSION,
      data: state
    };
  }

  function parseImportPayload(text) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (_) {
      return { ok: false, error: 'ملف JSON غير صالح أو تالف.' };
    }
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'بنية الملف غير متوافقة.' };
    }
    const inner = parsed.app === 'quran-revision-tracker' && parsed.data ? parsed.data : parsed;
    if (!inner || (!Array.isArray(inner.sessions) && !Array.isArray(inner.asbahaniEpisodes) && !inner.settings)) {
      return { ok: false, error: 'هذا الملف لا يبدو نسخة احتياطية من متتبّع مراجعة القرآن.' };
    }
    const badDate = findInvalidDate(inner);
    if (badDate) {
      return { ok: false, error: 'النسخة الاحتياطية تحتوي تاريخًا مستحيلًا (' + badDate + ')، فلم يتم الاستيراد.' };
    }
    const invalid = validateImport(inner);
    if (invalid) {
      return { ok: false, error: 'لم يتم الاستيراد: ' + invalid };
    }
    return { ok: true, state: normalizeState(inner), meta: { exportedAt: parsed.exportedAt || null } };
  }

  global.QRTStorage = {
    STORAGE_KEY,
    THEME_KEY,
    createEmptyState,
    normalizeState,
    loadState,
    saveState,
    loadTheme,
    saveTheme,
    buildExportPayload,
    parseImportPayload,
    sanitizeUrl,
    isValidDateStr,
    migrateThumunStatus,
    findInvalidDate,
    validateImport,
    clampInt
  };
})(window);
