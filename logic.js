/* ==========================================================================
   logic.js — Pure derived calculations (single source of truth)
   Never duplicates derived state in storage.
   ========================================================================== */
(function (global) {
  'use strict';

  function getTodayStr() {
    const d = new Date();
    return toDateStr(d);
  }

  function toDateStr(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function parseDateStr(str) {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0, 0);
  }

  function addDaysStr(str, delta) {
    const d = parseDateStr(str);
    d.setDate(d.getDate() + delta);
    return toDateStr(d);
  }

  function diffDays(fromStr, toStr) {
    const a = parseDateStr(fromStr);
    const b = parseDateStr(toStr);
    const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utcB - utcA) / 86400000);
  }

  function formatArabicDate(str, withWeekday) {
    const D = global.QRTData;
    const d = parseDateStr(str);
    const dayName = D.ARABIC_DAYS[d.getDay()];
    const dayNum = String(d.getDate());
    const monthName = D.ARABIC_MONTHS[d.getMonth()];
    const yearNum = String(d.getFullYear());
    return withWeekday
      ? dayName + ' ' + dayNum + ' ' + monthName + ' ' + yearNum
      : dayNum + ' ' + monthName + ' ' + yearNum;
  }

  function getDailyHadith(todayStr) {
    const D = global.QRTData;
    const idx = Math.abs(diffDays('2026-01-01', todayStr)) % D.HADITHS.length;
    return D.HADITHS[idx];
  }

  function getHizbByNum(num) {
    return global.QRTData.AHZAB[num - 1] || null;
  }

  function hizbCountWord(n) {
    if (n === 0) return '0 حزب';
    if (n === 1) return 'حزب واحد';
    if (n === 2) return 'حزبان';
    if (n >= 3 && n <= 10) return n + ' أحزاب';
    return n + ' حزبًا';
  }

  function episodeCountWord(n) {
    if (n === 1) return 'حلقة واحدة';
    if (n === 2) return 'حلقتان';
    if (n >= 3 && n <= 10) return n + ' حلقات';
    return n + ' حلقة';
  }

  function sessionAhzabCount(s) {
    return Math.max(0, s.toHizb - s.fromHizb + 1);
  }

  function sessionContainsHizb(s, h) {
    return h >= s.fromHizb && h <= s.toHizb;
  }

  function formatSessionRange(s) {
    const first = getHizbByNum(s.fromHizb);
    if (s.fromHizb === s.toHizb) {
      return 'الحزب ' + s.fromHizb + (first ? ' · ' + first.head : '');
    }
    const last = getHizbByNum(s.toHizb);
    return 'من الحزب ' + s.fromHizb + ' إلى ' + s.toHizb + (first && last ? ' (' + first.head + ' ← ' + last.head + ')' : '');
  }

  // Sort sessions newest first (by date desc, then seq desc)
  function sortSessionsDesc(sessions) {
    return [...sessions].sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.seq || 0) - (a.seq || 0);
    });
  }

  // Compute consecutive day streak ending today or yesterday
  function computeStreak(dateSet, todayStr) {
    if (!dateSet || dateSet.size === 0) return 0;
    let cursor = todayStr;
    if (!dateSet.has(cursor)) {
      const yesterday = addDaysStr(todayStr, -1);
      if (!dateSet.has(yesterday)) return 0;
      cursor = yesterday;
    }
    let streak = 0;
    while (dateSet.has(cursor)) {
      streak += 1;
      cursor = addDaysStr(cursor, -1);
    }
    return streak;
  }

  function computeDashboard(state, todayStrOverride) {
    const todayStr = todayStrOverride || getTodayStr();
    const D = global.QRTData;
    const settings = state.settings;
    const dailyMin = settings.dailyMin || 1;
    const startDate = settings.startDate || null;
    const cutoffSeq = settings.khatmahCutoffSeq || 0;

    const sortedSessions = sortSessionsDesc(state.sessions);

    // Per-hizb map
    const hizbMap = {};
    for (let h = 1; h <= 60; h++) {
      hizbMap[h] = {
        num: h,
        head: D.AHZAB[h - 1].head,
        surah: D.AHZAB[h - 1].surah,
        sessions: [],
        reviewCount: 0,
        lastSession: null,
        lastDate: null,
        reviewedInKhatmah: false,
        manualRating: state.manualRatings[String(h)] || null,
        effectiveRating: 0,
        ratingSource: 'none', // 'manual' | 'session' | 'none'
        note: state.hizbNotes[String(h)] || '',
        weakThumuns: []
      };
    }

    // Populate sessions per hizb (sortedSessions is newest first)
    sortedSessions.forEach((s) => {
      if (s.date > todayStr) return; // future-dated records never count
      for (let h = s.fromHizb; h <= s.toHizb; h++) {
        const entry = hizbMap[h];
        entry.sessions.push(s);
        entry.reviewCount += 1;
        if (!entry.lastSession) {
          entry.lastSession = s;
          entry.lastDate = s.date;
        }
        if ((s.seq || 0) > cutoffSeq) {
          entry.reviewedInKhatmah = true;
        }
      }
    });

    // Populate weak thumuns sorted worst status first (3 -> 2 -> 1)
    const sortedWeakThumuns = [...state.weakThumuns].sort((a, b) => {
      if (b.status !== a.status) return b.status - a.status;
      if (a.hizb !== b.hizb) return a.hizb - b.hizb;
      return a.head.localeCompare(b.head, 'ar');
    });
    sortedWeakThumuns.forEach((t) => {
      if (hizbMap[t.hizb]) {
        hizbMap[t.hizb].weakThumuns.push(t);
      }
    });

    // Effective ratings (manual overrides last session!) & counts
    const counts = { all: 60, mastered: 0, good: 0, repeat: 0, unreviewed: 0, khatmahReviewed: 0 };
    const needsRepeatList = [];
    const unreviewedInKhatmah = [];

    for (let h = 1; h <= 60; h++) {
      const e = hizbMap[h];
      if (e.manualRating) {
        e.effectiveRating = e.manualRating;
        e.ratingSource = 'manual';
      } else if (e.lastSession) {
        e.effectiveRating = e.lastSession.rating;
        e.ratingSource = 'session';
      } else {
        e.effectiveRating = 0;
        e.ratingSource = 'none';
      }

      if (e.effectiveRating === 3) counts.mastered += 1;
      else if (e.effectiveRating === 2) counts.good += 1;
      else if (e.effectiveRating === 1) {
        counts.repeat += 1;
        needsRepeatList.push(e);
      } else counts.unreviewed += 1;

      if (e.reviewedInKhatmah) counts.khatmahReviewed += 1;
      else unreviewedInKhatmah.push(e);
    }

    // Sort "needs repeat": oldest last review date first (never-reviewed oldest)
    needsRepeatList.sort((a, b) => {
      if (!a.lastDate && b.lastDate) return -1;
      if (a.lastDate && !b.lastDate) return 1;
      if (a.lastDate && b.lastDate && a.lastDate !== b.lastDate) {
        return a.lastDate.localeCompare(b.lastDate);
      }
      return a.num - b.num;
    });

    const khatmahCompleted = counts.khatmahReviewed >= 60;
    const khatmahPct = Math.round((counts.khatmahReviewed / 60) * 100);

    // Current khatmah start date (derived from earliest session in current khatmah or stored date)
    let earliestKhatmahDate = null;
    state.sessions.forEach((s) => {
      if ((s.seq || 0) > cutoffSeq && s.date <= todayStr) {
        if (!earliestKhatmahDate || s.date < earliestKhatmahDate) earliestKhatmahDate = s.date;
      }
    });
    const khatmahStartDisplayDate = settings.khatmahStartDate || earliestKhatmahDate;

    // Review date sets & Today reviewed ahzab.
    // Distinct ahzab per calendar day: duplicate/overlapping sessions on the
    // same day count once (union), while the same hizb on different days
    // still counts on each day.
    const reviewDates = new Set();
    const ahzabByDate = new Map(); // date -> Set of distinct ahzab that day
    const sevenDaysAgo = addDaysStr(todayStr, -6);
    const fourteenDaysAgo = addDaysStr(todayStr, -13);

    state.sessions.forEach((s) => {
      if (s.date > todayStr) return; // guard against future
      reviewDates.add(s.date);
      if (!ahzabByDate.has(s.date)) ahzabByDate.set(s.date, new Set());
      const daySet = ahzabByDate.get(s.date);
      for (let h = s.fromHizb; h <= s.toHizb; h++) daySet.add(h);
    });

    const todayHizbSet = ahzabByDate.get(todayStr) || new Set();
    const reviewedTodayCount = todayHizbSet.size;
    let reviewedBeforeTodaySinceStart = 0;
    let reviewedLast7Days = 0;
    let reviewedLast14Days = 0;
    ahzabByDate.forEach((daySet, date) => {
      if (startDate && date >= startDate && date < todayStr) {
        reviewedBeforeTodaySinceStart += daySet.size;
      }
      if (date >= sevenDaysAgo && date <= todayStr) reviewedLast7Days += daySet.size;
      if (date >= fourteenDaysAgo && date <= todayStr) reviewedLast14Days += daySet.size;
    });

    const todayReviewedAhzab = Array.from(todayHizbSet).sort((a, b) => a - b);
    const reviewStreak = computeStreak(reviewDates, todayStr);

    // =========================================================================
    // EXACT WIRD, CREDIT SURPLUS & MISSED/MAKEUP MATH
    // Rule: Today is NEVER counted as missed until it ends!
    // =========================================================================
    let startStatus = 'unset'; // 'unset' | 'future' | 'active'
    let daysElapsedBeforeToday = 0;
    let requiredBeforeToday = 0;
    let todayBase = 0;
    let pastNet = 0; // reviewedBeforeToday - requiredBeforeToday
    let pastDeficit = 0;
    let remainingBase = dailyMin;
    let remainingMakeup = 0;
    let creditBalance = 0; // net surplus beyond today's minimum
    let bankedBeforeToday = 0; // surplus from prior days covering missed days

    if (!startDate) {
      startStatus = 'unset';
      todayBase = dailyMin;
      remainingBase = Math.max(0, dailyMin - reviewedTodayCount);
      remainingMakeup = 0;
      creditBalance = Math.max(0, reviewedTodayCount - dailyMin);
    } else if (todayStr < startDate) {
      startStatus = 'future';
      todayBase = 0;
      remainingBase = 0;
      remainingMakeup = 0;
      creditBalance = reviewedTodayCount; // optional early review
    } else {
      startStatus = 'active';
      daysElapsedBeforeToday = Math.max(0, diffDays(startDate, todayStr));
      requiredBeforeToday = daysElapsedBeforeToday * dailyMin;
      todayBase = dailyMin;

      pastNet = reviewedBeforeTodaySinceStart - requiredBeforeToday;
      pastDeficit = Math.max(0, -pastNet);
      bankedBeforeToday = Math.max(0, pastNet);

      const extraReviewedToday = Math.max(0, reviewedTodayCount - todayBase);
      remainingBase = Math.max(0, todayBase - reviewedTodayCount);
      remainingMakeup = Math.max(0, pastDeficit - extraReviewedToday);

      const totalSinceStart = reviewedBeforeTodaySinceStart + reviewedTodayCount;
      const totalRequiredIncludingToday = requiredBeforeToday + todayBase;
      creditBalance = Math.max(0, totalSinceStart - totalRequiredIncludingToday);
    }

    // Check if there is a true missed-days alert (ONLY when pastDeficit > 0 and still unpaid)
    const missedTotal = pastDeficit;
    const isMakeupDue = startStatus === 'active' && remainingMakeup > 0;
    const totalDueToday = startStatus === 'future'
      ? 0
      : remainingBase + remainingMakeup;

    // Candidate queue for wird:
    // - If current khatmah NOT complete: unreviewed in current khatmah in Mushaf order
    // - If complete: weakest effective rating first (1 -> 2 -> 3), then oldest last review date, then hizb number
    let wirdQueue;
    if (!khatmahCompleted) {
      wirdQueue = [...unreviewedInKhatmah];
    } else {
      wirdQueue = Object.values(hizbMap)
        .filter((e) => !todayHizbSet.has(e.num))
        .sort((a, b) => {
        if (a.effectiveRating !== b.effectiveRating) return a.effectiveRating - b.effectiveRating;
        if (!a.lastDate && b.lastDate) return -1;
        if (a.lastDate && !b.lastDate) return 1;
        if (a.lastDate && b.lastDate && a.lastDate !== b.lastDate) {
          return a.lastDate.localeCompare(b.lastDate);
        }
        return a.num - b.num;
      });
    }

    // Build today's wird items: base items first, then makeup items tagged "تعويض"
    const wirdItems = [];
    const displayCount = startStatus === 'future' ? dailyMin : totalDueToday;
    const queueCap = Math.min(displayCount, wirdQueue.length);
    for (let i = 0; i < queueCap; i++) {
      const isMakeup = startStatus === 'active' && i >= remainingBase;
      wirdItems.push({
        hizb: wirdQueue[i],
        isMakeup,
        isPreview: startStatus === 'future'
      });
    }

    const wirdDone = startStatus !== 'future' && totalDueToday === 0;

    // Extra ahzab beyond current display (for "+ إضافة حزب آخر إن استطعت").
    // If every hizb was already reviewed today (completed khatmah), fall back
    // to weakest-first so an extra consolidation hizb is still offered.
    let bonusCandidates = wirdQueue.slice(queueCap);
    if (bonusCandidates.length === 0 && khatmahCompleted) {
      bonusCandidates = Object.values(hizbMap).sort((a, b) => {
        if (a.effectiveRating !== b.effectiveRating) return a.effectiveRating - b.effectiveRating;
        if (!a.lastDate && b.lastDate) return -1;
        if (a.lastDate && !b.lastDate) return 1;
        if (a.lastDate && b.lastDate && a.lastDate !== b.lastDate) return a.lastDate.localeCompare(b.lastDate);
        return a.num - b.num;
      });
    }
    const nextBonusHizb = bonusCandidates[0] || wirdQueue[queueCap] || (wirdQueue[0] || null);

    // Asbahani stats
    const episodes = state.asbahaniEpisodes;
    const asbTotal = episodes.length;
    const asbStudiedDates = new Set();
    let asbStudiedCount = 0;
    let asbLastStudiedEp = null;
    let asbNextEp = null;
    let asbLast7Days = 0;

    episodes.forEach((ep) => {
      if (ep.studied) {
        asbStudiedCount += 1;
        if (ep.studiedDate) {
          asbStudiedDates.add(ep.studiedDate);
          if (ep.studiedDate >= sevenDaysAgo && ep.studiedDate <= todayStr) {
            asbLast7Days += 1;
          }
        }
        if (
          !asbLastStudiedEp ||
          (ep.studiedDate || '') > (asbLastStudiedEp.studiedDate || '') ||
          ((ep.studiedDate || '') === (asbLastStudiedEp.studiedDate || '') && ep.number > asbLastStudiedEp.number)
        ) {
          asbLastStudiedEp = ep;
        }
      } else if (!asbNextEp) {
        asbNextEp = ep;
      }
    });

    const asbPct = asbTotal > 0 ? Math.round((asbStudiedCount / asbTotal) * 100) : 0;
    const asbStreak = computeStreak(asbStudiedDates, todayStr);
    const asbCompleted = asbTotal > 0 && asbStudiedCount === asbTotal;

    // Ramadan countdown & required pace
    const daysUntilRamadan = Math.max(0, diffDays(todayStr, settings.ramadanDate));
    const remainingKhatmahAhzab = Math.max(0, 60 - counts.khatmahReviewed);
    const paceNeeded = daysUntilRamadan > 0
      ? (remainingKhatmahAhzab / daysUntilRamadan)
      : remainingKhatmahAhzab;

    // «بصيرة المراجعة» insight (suggestions only; never alters wird rules)
    const pace14 = reviewedLast14Days / 14;
    let expectedKhatmahDate = null;
    if (remainingKhatmahAhzab === 0) expectedKhatmahDate = todayStr;
    else if (pace14 > 0) {
      expectedKhatmahDate = addDaysStr(todayStr, Math.ceil(remainingKhatmahAhzab / pace14));
    }
    let weakestHizb = needsRepeatList[0] || null;
    if (!weakestHizb) {
      const rated = Object.values(hizbMap)
        .filter((e) => e.effectiveRating > 0)
        .sort((a, b) => {
          if (a.effectiveRating !== b.effectiveRating) return a.effectiveRating - b.effectiveRating;
          if (!a.lastDate && b.lastDate) return -1;
          if (a.lastDate && !b.lastDate) return 1;
          if (a.lastDate && b.lastDate && a.lastDate !== b.lastDate) return a.lastDate.localeCompare(b.lastDate);
          return a.num - b.num;
        });
      weakestHizb = rated[0] || null;
    }
    const insight = {
      pace14,
      reviewedLast14Days,
      expectedKhatmahDate,
      weakestHizb,
      topWeakThumun: sortedWeakThumuns[0] || null
    };
    const wirdHizbNums = wirdItems.map((it) => it.hizb.num);
    const makeupHizbNums = wirdItems.filter((it) => it.isMakeup).map((it) => it.hizb.num);

    return {
      todayStr,
      dailyMin,
      startDate,
      startStatus,
      daysElapsedBeforeToday,
      requiredBeforeToday,
      reviewedBeforeTodaySinceStart,
      reviewedTodayCount,
      todayReviewedAhzab,
      todayBase,
      remainingBase,
      remainingMakeup,
      missedTotal,
      isMakeupDue,
      totalDueToday,
      bankedBeforeToday,
      creditBalance,
      wirdDone,
      wirdItems,
      wirdHizbNums,
      makeupHizbNums,
      insight,
      bonusCandidates,
      nextBonusHizb,
      hizbMap,
      counts,
      khatmahCompleted,
      khatmahPct,
      khatmahStartDisplayDate,
      sortedSessions,
      sortedWeakThumuns,
      needsRepeatList,
      reviewStreak,
      week: {
        ahzab: reviewedLast7Days,
        episodes: asbLast7Days,
        weakThumuns: sortedWeakThumuns.length
      },
      asbahani: {
        total: asbTotal,
        studied: asbStudiedCount,
        pct: asbPct,
        streak: asbStreak,
        nextEp: asbNextEp,
        lastStudiedEp: asbLastStudiedEp,
        completed: asbCompleted
      },
      ramadan: {
        date: settings.ramadanDate,
        dateFormatted: formatArabicDate(settings.ramadanDate, true),
        daysLeft: daysUntilRamadan,
        remainingAhzab: remainingKhatmahAhzab,
        pacePerDay: paceNeeded
      }
    };
  }

  global.QRTLogic = {
    getTodayStr,
    toDateStr,
    parseDateStr,
    addDaysStr,
    diffDays,
    formatArabicDate,
    getDailyHadith,
    getHizbByNum,
    hizbCountWord,
    episodeCountWord,
    sessionAhzabCount,
    sessionContainsHizb,
    formatSessionRange,
    sortSessionsDesc,
    computeStreak,
    computeDashboard
  };
})(window);
