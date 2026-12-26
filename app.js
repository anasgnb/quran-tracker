/* ==========================================================================
   app.js — Full UI controller for «متتبّع مراجعة القرآن»
   Pure Vanilla JS, safe escaping, strict adherence to all prompt rules.
   ========================================================================== */
(function () {
  'use strict';

  const D = window.QRTData;
  const S = window.QRTStorage;
  const L = window.QRTLogic;

  // App Runtime State
  let appState = null;
  let lastSavedState = null; // deep copy of last successfully persisted state
  let loadError = null;
  let currentTheme = 'light';
  let currentPage = 'home';
  let ahzabFilter = 'all'; // 'all' | '3' | '2' | '1' | '0'
  let bonusShownCount = 0;

  // Inline confirmation states
  let confirmCancelSessionId = null; // Ahzab log & Detail sheet
  let confirmDeleteThumunId = null;  // Ahzab weak thumun list & Detail sheet
  let confirmDeleteEpId = null;      // Asbahani episode delete
  let confirmNewKhatmah = false;     // Settings reset khatmah
  let pendingImportState = null;     // Settings JSON import confirm
  let pendingImportMeta = null;

  // Active modals
  let detailCtx = null; // { hizbNum, source: 'home' | 'ahzab', newThumunStatus: 1 }
  let logCtx = null;    // { mode: 'wird' | 'free', selectedHizbs: number[], makeupSet: Set<number>, fromHizb, toHizb, date, rating, note, error }

  let toastTimer = null;

  // Utilities
  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function genId(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function celebrate(message) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const old = document.querySelector('.celebration');
    if (old) old.remove();
    const el = document.createElement('div');
    el.className = 'celebration';
    el.setAttribute('aria-hidden', 'true');
    let stars = '';
    for (let i = 0; i < 18; i++) {
      const left = 6 + Math.random() * 88;
      const delay = (Math.random() * 0.35).toFixed(2);
      const size = (10 + Math.random() * 12).toFixed(0);
      stars += '<span class="celebration-star" style="left:' + left + '%;animation-delay:' + delay + 's;font-size:' + size + 'px">✦</span>';
    }
    el.innerHTML = stars + '<div class="celebration-msg">' + esc(message) + '</div>';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function showToast(msg, isError) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('is-error', Boolean(isError));
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, 3400);
  }

  function setStorageError(msg) {
    const el = document.getElementById('storageErrorBanner');
    if (!el) return;
    if (!msg) {
      el.style.display = 'none';
      el.innerHTML = '';
      return;
    }
    el.style.display = 'block';
    el.innerHTML =
      '<div>' + esc(msg) + '</div>' +
      '<button type="button" class="btn btn-sm btn-secondary mt-8" id="retryLoadBtn">إعادة المحاولة</button>';
    const btn = document.getElementById('retryLoadBtn');
    if (btn) btn.addEventListener('click', initDataAndRender);
  }

  function cloneState(st) {
    return st ? JSON.parse(JSON.stringify(st)) : null;
  }

  // Persist with rollback: if saving fails (storage full/blocked), restore
  // the last saved state so the UI never shows unsaved data as saved and a
  // retry cannot duplicate the change. While saved data is unreadable
  // (loadError), refuse to overwrite it except via explicit backup import.
  function persist(force) {
    if (loadError && !force) {
      if (lastSavedState) appState = cloneState(lastSavedState);
      setStorageError(loadError);
      showToast('بياناتك المحفوظة غير مقروءة حاليًا، فلن نستبدلها. جرّب إعادة المحاولة أو استورد نسخة احتياطية من الإعدادات.', true);
      renderCurrentPage();
      if (detailCtx) renderDetailSheet();
      return false;
    }
    const res = S.saveState(appState);
    if (!res.ok) {
      if (lastSavedState) appState = cloneState(lastSavedState);
      setStorageError(res.error);
      showToast(res.error, true);
      // Re-render from the rolled-back state, preserving typed form values
      const typed = {};
      document.querySelectorAll('input[id], textarea[id], select[id]').forEach((el) => {
        if (el.type !== 'file' && el.type !== 'hidden') typed[el.id] = el.value;
      });
      renderCurrentPage();
      Object.keys(typed).forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = typed[id];
      });
      if (detailCtx) renderDetailSheet();
      return false;
    }
    lastSavedState = cloneState(appState);
    loadError = null;
    setStorageError(null);
    return true;
  }

  function applyTheme(theme) {
    currentTheme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', currentTheme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', currentTheme === 'dark' ? '#050F1F' : '#0B2A5B');
    }
    const lightBtn = document.getElementById('themeLightBtn');
    const darkBtn = document.getElementById('themeDarkBtn');
    if (lightBtn && darkBtn) {
      lightBtn.classList.toggle('active', currentTheme === 'light');
      lightBtn.setAttribute('aria-pressed', String(currentTheme === 'light'));
      darkBtn.classList.toggle('active', currentTheme === 'dark');
      darkBtn.setAttribute('aria-pressed', String(currentTheme === 'dark'));
    }
  }

  function switchPage(page) {
    if (!['home', 'ahzab', 'asbahani', 'settings'].includes(page)) return;
    currentPage = page;
    confirmCancelSessionId = null;
    confirmDeleteThumunId = null;
    confirmDeleteEpId = null;
    confirmNewKhatmah = false;

    document.querySelectorAll('.page').forEach((sec) => {
      sec.classList.toggle('active', sec.id === 'page-' + page);
    });
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      const isAct = btn.dataset.page === page;
      btn.classList.toggle('active', isAct);
      if (isAct) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    renderCurrentPage();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function getDash() {
    return L.computeDashboard(appState);
  }

  function renderCurrentPage() {
    const dash = getDash();
    if (currentPage === 'home') renderHome(dash);
    else if (currentPage === 'ahzab') renderAhzab(dash);
    else if (currentPage === 'asbahani') renderAsbahani(dash);
    else if (currentPage === 'settings') renderSettings(dash);
  }

  // Group sorted integer hizb numbers into minimal contiguous ranges
  function groupIntoRanges(nums) {
    const sorted = Array.from(new Set(nums)).sort((a, b) => a - b);
    const ranges = [];
    for (let i = 0; i < sorted.length; i++) {
      const start = sorted[i];
      let end = start;
      while (i + 1 < sorted.length && sorted[i + 1] === end + 1) {
        end = sorted[++i];
      }
      ranges.push([start, end]);
    }
    return ranges;
  }

  function addSessionRange(date, fromHizb, toHizb, rating, note) {
    const lo = Math.min(fromHizb, toHizb);
    const hi = Math.max(fromHizb, toHizb);
    const seq = appState.nextSessionSeq || 1;
    appState.nextSessionSeq = seq + 1;
    if (!appState.settings.khatmahStartDate) {
      appState.settings.khatmahStartDate = date;
    }
    appState.sessions.push({
      id: genId('sess'),
      seq,
      date,
      fromHizb: lo,
      toHizb: hi,
      rating,
      note: (note || '').trim()
    });
  }

  // =========================================================================
  // SIGNATURE VISUAL: 60-Segment Celestial Khatmah Astrolabe Ring SVG
  // =========================================================================
  function buildCelestialRingSvg(dash) {
    const cx = 110;
    const cy = 110;
    const mainR = 72;
    const circ = 2 * Math.PI * mainR;
    const offset = circ * (1 - dash.khatmahPct / 100);

    // 60 radial ticks clockwise from 12 o'clock (-90deg)
    let ticks = '';
    for (let h = 1; h <= 60; h++) {
      const entry = dash.hizbMap[h];
      const deg = -90 + (h - 1) * 6;
      const rad = (deg * Math.PI) / 180;
      const isDecade = h % 10 === 1;
      const rIn = isDecade ? 84 : 86;
      const rOut = entry.reviewedInKhatmah ? 99 : 94;
      const x1 = (cx + Math.cos(rad) * rIn).toFixed(2);
      const y1 = (cy + Math.sin(rad) * rIn).toFixed(2);
      const x2 = (cx + Math.cos(rad) * rOut).toFixed(2);
      const y2 = (cy + Math.sin(rad) * rOut).toFixed(2);

      // Rating colors: متقن green, جيّد yellow, يحتاج تكرارًا red.
      // Makeup ahzab get a distinct orange tick + outer marker below.
      const isMakeupTick = (dash.makeupHizbNums || []).includes(h);
      const isWirdTick = (dash.wirdHizbNums || [])[0] === h && !dash.wirdDone;
      let stroke = 'rgba(255,255,255,0.28)';
      let opacity = '0.68';
      let width = isDecade ? '2.8' : '2.2';
      if (entry.effectiveRating === 3) {
        stroke = '#22C55E';
        opacity = '1';
        width = '3.3';
      } else if (entry.effectiveRating === 2) {
        stroke = '#FACC15';
        opacity = '0.95';
        width = '2.9';
      } else if (entry.effectiveRating === 1) {
        stroke = '#EF4444';
        opacity = '0.98';
        width = '3.1';
      }
      if (isDecade && entry.effectiveRating === 0) {
        stroke = '#E5C662';
        opacity = '0.9';
      }
      if (isMakeupTick) {
        stroke = '#F97316';
        opacity = '1';
        width = '3.8';
      }

      ticks +=
        '<line class="hizb-tick' + (isMakeupTick ? ' is-makeup-tick' : '') + '" tabindex="0" role="button"' +
        ' style="animation-delay:' + ((h - 1) * 8) + 'ms"' +
        ' data-tick-hizb="' + h + '"' +
        ' aria-label="الحزب ' + h + ' · ' + esc(entry.head) + ' · ' + esc(entry.surah) + (isMakeupTick ? ' · تعويض' : '') + (isWirdTick ? ' · ورد اليوم' : '') + '"' +
        ' x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"' +
        ' stroke="' + stroke + '" stroke-opacity="' + opacity + '" stroke-width="' + width + '"' +
        ' stroke-linecap="round"/>';

      if (isMakeupTick) {
        const mx = (cx + Math.cos(rad) * 104).toFixed(2);
        const my = (cy + Math.sin(rad) * 104).toFixed(2);
        ticks += '<circle class="ring-makeup-marker" cx="' + mx + '" cy="' + my + '" r="3.1" pointer-events="none"/>';
      }
      if (isWirdTick) {
        const wx = (cx + Math.cos(rad) * 104).toFixed(2);
        const wy = (cy + Math.sin(rad) * 104).toFixed(2);
        ticks += '<circle class="ring-wird-marker" cx="' + wx + '" cy="' + wy + '" r="4" pointer-events="none"/>';
      }

      // Tiny gold dot outside every 10th hizb boundary
      if (h === 1 || h === 11 || h === 21 || h === 31 || h === 41 || h === 51) {
        const dx = (cx + Math.cos(rad) * 105).toFixed(2);
        const dy = (cy + Math.sin(rad) * 105).toFixed(2);
        ticks += '<circle cx="' + dx + '" cy="' + dy + '" r="1.9" fill="#E5C662" opacity="0.88" pointer-events="none"/>';
      }
    }

    return (
      '<div class="celestial-ring-wrap">' +
        '<svg class="celestial-ring-svg" viewBox="0 0 220 220" aria-label="خريطة الأحزاب الستين التفاعلية">' +
          '<defs>' +
            '<linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%">' +
              '<stop offset="0%" stop-color="#7DD3FC"/>' +
              '<stop offset="55%" stop-color="#FFFFFF"/>' +
              '<stop offset="100%" stop-color="#E5C662"/>' +
            '</linearGradient>' +
          '</defs>' +
          '<circle cx="110" cy="110" r="82" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="1"/>' +
          ticks +
          '<circle class="ring-track-circle" cx="110" cy="110" r="' + mainR + '"/>' +
          '<circle class="ring-progress-circle" cx="110" cy="110" r="' + mainR + '"' +
            ' style="--ring-circ:' + circ.toFixed(2) + ';--ring-offset:' + offset.toFixed(2) + '"' +
            ' stroke-dasharray="' + circ.toFixed(2) + '"' +
            ' stroke-dashoffset="' + offset.toFixed(2) + '"/>' +
        '</svg>' +
        '<div class="ring-center">' +
          '<span class="ring-pct num">' + dash.khatmahPct + '%</span>' +
          '<span class="ring-sub"><span class="num">' + dash.counts.khatmahReviewed + '</span> من <span class="num">60</span> حزبًا</span>' +
        '</div>' +
      '</div>' +
      '<div class="ring-preview" id="ringPreview">اضغط على أي شرطة في الحلقة لاستعراض الحزب</div>'
    );
  }

  // =========================================================================
  // PAGE 1: HOME (الرئيسية)
  // =========================================================================
  function renderHome(dash) {
    const container = document.getElementById('page-home');
    const todayFormatted = L.formatArabicDate(dash.todayStr, true);
    const hadith = L.getDailyHadith(dash.todayStr);

    // Status cards (Start prompt / Future / Missed / Credit)
    let statusCardHtml = '';
    if (dash.startStatus === 'unset') {
      statusCardHtml =
        '<div class="status-card status-prompt">' +
          '<h3>من أي يوم يبدأ حساب الحد الأدنى؟</h3>' +
          '<p>اختر اليوم الذي ترغب أن يبدأ منه احتساب وِردك اليومي (<span class="num">' + dash.dailyMin + '</span> ' + (dash.dailyMin === 1 ? 'حزب' : 'أحزاب') + ' على الأقل). يمكنك تغييره لاحقًا من الإعدادات.</p>' +
          '<div class="status-prompt-actions">' +
            '<button type="button" class="btn btn-primary" id="startTodayBtn">يبدأ اليوم</button>' +
            '<button type="button" class="btn btn-secondary" id="startTomorrowBtn">يبدأ غدًا</button>' +
          '</div>' +
        '</div>';
    } else if (dash.startStatus === 'future') {
      statusCardHtml =
        '<div class="status-card status-info">' +
          '<h3>سيبدأ حساب الحد الأدنى قريبًا</h3>' +
          '<p>موعد البدء المحدد: <strong>' + esc(L.formatArabicDate(dash.startDate, true)) + '</strong>. لن يُحتسب أي يوم فائت قبل ذلك، ويمكنك المراجعة مبكرًا لبناء رصيد تقدم.</p>' +
        '</div>';
    } else if (dash.isMakeupDue) {
      statusCardHtml =
        '<div class="status-card status-missed" role="alert">' +
          '<h3>تنبيه تعويض · أحزاب فائتة</h3>' +
          '<p>فاتك قبل اليوم <strong>' + esc(L.hizbCountWord(dash.missedTotal)) + '</strong> فوق رصيدك' +
          (dash.reviewedTodayCount > dash.todayBase
            ? '، وتبقّى للتعويض الآن <strong>' + esc(L.hizbCountWord(dash.remainingMakeup)) + '</strong>.'
            : '. أضفناها إلى وِرد اليوم بوسم <span class="badge badge-makeup">تعويض</span>.') +
          ' اليوم الحالي لا يُحسب فائتًا حتى ينتهي.</p>' +
        '</div>';
    } else if (dash.creditBalance > 0) {
      statusCardHtml =
        '<div class="status-card status-credit">' +
          '<h3>رصيد تقدمك: <span class="num">' + dash.creditBalance + '</span> فوق الحد الأدنى، يغطيك إن فاتك يوم</h3>' +
          '<p>ما راجعته فوق حدك اليومي محفوظ لك تلقائيًا ليغطي الأيام التي قد تفوتك لاحقًا.</p>' +
        '</div>';
    } else if (dash.bankedBeforeToday > 0) {
      statusCardHtml =
        '<div class="status-card status-credit">' +
          '<h3>رصيد تقدمك من الأيام السابقة: <span class="num">' + dash.bankedBeforeToday + '</span></h3>' +
          '<p>رصيدك يغطي وِرد اليوم كاملًا إن تعذّرت المراجعة، ومع قراءة وِرد اليوم يبقى لك الرصيد للأيام القادمة.</p>' +
        '</div>';
    }

    // Reviewed today note
    let reviewedTodayHtml = '';
    if (dash.todayReviewedAhzab.length > 0) {
      const listTxt = dash.todayReviewedAhzab.length <= 6
        ? dash.todayReviewedAhzab.map((n) => 'الحزب ' + n).join('، ')
        : 'الحزب ' + dash.todayReviewedAhzab[0] + ' إلى الحزب ' + dash.todayReviewedAhzab[dash.todayReviewedAhzab.length - 1] + ' (' + dash.todayReviewedAhzab.length + ' أحزاب)';
      reviewedTodayHtml =
        '<div class="wird-reviewed-note">' +
          '<span aria-hidden="true">✓</span>' +
          '<span>راجعت اليوم: <strong>' + esc(listTxt) + '</strong>. تقبّل الله منك.</span>' +
        '</div>';
    }

    // Wird Cards
    let wirdCardsHtml = '';
    if (dash.wirdItems.length > 0) {
      wirdCardsHtml = '<div class="wird-list">';
      dash.wirdItems.forEach((item) => {
        const h = item.hizb;
        wirdCardsHtml +=
          '<button type="button" class="wird-card' + (item.isMakeup ? ' is-makeup' : '') + '" data-open-hizb="' + h.num + '" data-source="home">' +
            '<div class="wird-num-box num">' + h.num + '</div>' +
            '<div class="wird-info">' +
              '<div class="wird-title-row">' +
                '<span class="wird-hizb-label">الحزب <span class="num">' + h.num + '</span></span>' +
                (item.isMakeup ? '<span class="badge badge-makeup">تعويض</span>' : '') +
                (item.isPreview ? '<span class="badge badge-sky">معاينة اختيارية</span>' : '') +
              '</div>' +
              '<div class="wird-head">' + esc(h.head) + '</div>' +
              '<div class="wird-surah">سورة ' + esc(h.surah) + '</div>' +
            '</div>' +
            '<span aria-hidden="true" style="color:var(--text-muted);font-size:1.2rem;">‹</span>' +
          '</button>';
      });
      wirdCardsHtml += '</div>';
    }

    // Bonus cards revealed by "+ إضافة حزب آخر إن استطعت"
    let bonusCardsHtml = '';
    if (bonusShownCount > 0 && dash.bonusCandidates.length > 0) {
      const shown = dash.bonusCandidates.slice(0, bonusShownCount);
      bonusCardsHtml = '<div class="wird-list">';
      shown.forEach((h) => {
        bonusCardsHtml +=
          '<button type="button" class="wird-card is-bonus" data-open-hizb="' + h.num + '" data-source="home">' +
            '<div class="wird-num-box num">' + h.num + '</div>' +
            '<div class="wird-info">' +
              '<div class="wird-title-row">' +
                '<span class="wird-hizb-label">الحزب <span class="num">' + h.num + '</span></span>' +
                '<span class="badge badge-gold">حزب إضافي</span>' +
              '</div>' +
              '<div class="wird-head">' + esc(h.head) + '</div>' +
              '<div class="wird-surah">سورة ' + esc(h.surah) + '</div>' +
            '</div>' +
            '<span aria-hidden="true" style="color:var(--text-muted);font-size:1.2rem;">‹</span>' +
          '</button>';
      });
      bonusCardsHtml += '</div>';
    }

    // Wird completion & CTA buttons
    let wirdFooterHtml = '';
    if (dash.wirdDone) {
      const doneTitle = dash.khatmahCompleted ? 'أتممت ختمة المراجعة كاملة' : 'أنجزت وِرد اليوم';
      const doneSub = dash.khatmahCompleted
        ? 'بارك الله فيك! يمكنك مواصلة التثبيت من الأحزاب الأضعف والأقدم.'
        : 'مراجعة مباركة! يمكنك الزيادة لبناء رصيد تقدم يغطيك لاحقًا.';
      wirdFooterHtml =
        '<div class="wird-done-banner">' +
          '<div class="check-circle-blue" aria-hidden="true">✓</div>' +
          '<div><strong>' + doneTitle + '</strong><span>' + doneSub + '</span></div>' +
        '</div>' +
        bonusCardsHtml +
        '<div class="wird-actions">' +
          (dash.bonusCandidates.length > bonusShownCount
            ? '<button type="button" class="btn-dashed" id="addBonusHizbBtn">+ إضافة حزب آخر إن استطعت</button>'
            : '') +
          (bonusShownCount > 0 && dash.bonusCandidates.length > 0
            ? '<button type="button" class="btn btn-primary btn-block" id="logBonusBtn">تسجيل الحزب الإضافي</button>'
            : '') +
          '<button type="button" class="btn-link" id="openFreeLogHomeBtn">تسجيل مراجعة أخرى</button>' +
        '</div>';
    } else {
      const ctaLabel = dash.startStatus === 'future'
        ? 'تسجيل مراجعة مبكرة'
        : 'أتممت مراجعة وِرد اليوم';
      wirdFooterHtml =
        bonusCardsHtml +
        '<div class="wird-actions">' +
          '<button type="button" class="btn btn-primary btn-block" id="completeWirdBtn">' + ctaLabel + '</button>' +
          (dash.bonusCandidates.length > bonusShownCount
            ? '<button type="button" class="btn-dashed" id="addBonusHizbBtn">+ إضافة حزب آخر إن استطعت</button>'
            : '') +
          '<button type="button" class="btn-link" id="openFreeLogHomeBtn">تسجيل مراجعة أخرى</button>' +
        '</div>';
    }

    // Asbahani Daily Section
    let asbBodyHtml = '';
    const nextEp = dash.asbahani.nextEp;
    const playlistUrl = appState.settings.playlistUrl || '';
    if (dash.asbahani.total === 0) {
      asbBodyHtml =
        '<div class="empty-state"><div class="empty-state-icon">▶</div><p>لا توجد حلقات مضافة بعد. أضف حلقات السلسلة من صفحة الأصبهاني.</p></div>';
    } else if (dash.asbahani.completed) {
      asbBodyHtml =
        '<div class="wird-done-banner">' +
          '<div class="check-circle-blue" aria-hidden="true">✓</div>' +
          '<div><strong>أتممت سلسلة الأصبهاني كاملة</strong><span>درست <span class="num">' + dash.asbahani.studied + '</span> من <span class="num">' + dash.asbahani.total + '</span> حلقة. تقبّل الله سعيك.</span></div>' +
        '</div>' +
        (playlistUrl
          ? '<a class="btn btn-youtube btn-block" href="' + esc(playlistUrl) + '" target="_blank" rel="noopener noreferrer">فتح قائمة التشغيل في يوتيوب</a>'
          : '');
    } else if (nextEp) {
      const targetUrl = nextEp.url || playlistUrl;
      asbBodyHtml =
        '<div class="asb-daily">' +
          '<div class="wird-num-box num">' + nextEp.number + '</div>' +
          '<div class="wird-info">' +
            '<h3 class="asb-ep-title">' + esc(nextEp.title) + '</h3>' +
            '<div class="asb-ep-meta">درست <strong class="num">' + dash.asbahani.studied + '</strong> من <strong class="num">' + dash.asbahani.total + '</strong> · سلسلة الدراسة: <strong class="num">' + dash.asbahani.streak + '</strong> ' + (dash.asbahani.streak === 1 ? 'يوم' : 'أيام') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="btn-row">' +
          (targetUrl
            ? '<a class="btn btn-youtube" href="' + esc(targetUrl) + '" target="_blank" rel="noopener noreferrer">فتح حلقة اليوم في يوتيوب</a>'
            : '<button type="button" class="btn btn-secondary" disabled>لا يوجد رابط محفوظ بعد</button>') +
          '<button type="button" class="btn btn-primary" id="markTodayAsbBtn" data-ep-id="' + esc(nextEp.id) + '">درست حلقة اليوم ✓</button>' +
        '</div>';
    }

    // Needs Repeat Section (only shown if any exist)
    let repeatSectionHtml = '';
    if (dash.needsRepeatList.length > 0) {
      let rows = '';
      dash.needsRepeatList.forEach((h) => {
        const lastTxt = h.lastDate ? L.formatArabicDate(h.lastDate, false) : 'دون جلسة مسجلة';
        rows +=
          '<button type="button" class="repeat-item" data-open-hizb="' + h.num + '" data-source="home">' +
            '<div>' +
              '<div class="fw-700">الحزب <span class="num">' + h.num + '</span> · <span class="mushaf">' + esc(h.head) + '</span></div>' +
              '<div class="text-sm text-muted">سورة ' + esc(h.surah) + ' · آخر مراجعة: ' + esc(lastTxt) + '</div>' +
            '</div>' +
            '<span class="badge badge-rate-1">يحتاج تكرارًا</span>' +
          '</button>';
      });
      repeatSectionHtml =
        '<div class="section-head">' +
          '<h2 class="section-title">أحزاب تحتاج إلى تكرار</h2>' +
          '<span class="section-meta num">' + dash.needsRepeatList.length + '</span>' +
        '</div>' +
        '<div class="card card-tight"><div class="repeat-list">' + rows + '</div></div>';
    }

    const minLabel = dash.dailyMin === 1 ? 'حزب واحد على الأقل' : L.hizbCountWord(dash.dailyMin) + ' على الأقل';

    // «بصيرة المراجعة» insight card (suggestions only)
    const ins = dash.insight || {};
    const paceTxt = ins.pace14 > 0
      ? '<span class="num">' + ins.pace14.toFixed(1) + '</span> حزب/يوم'
      : 'لا وتيرة بعد';
    const expectedTxt = dash.khatmahCompleted
      ? 'أتممت الختمة الحالية، بارك الله فيك'
      : ins.expectedKhatmahDate
        ? esc(L.formatArabicDate(ins.expectedKhatmahDate, true))
        : 'سجّل مراجعات ليتضح التوقع';
    const weakestTxt = ins.weakestHizb
      ? 'الحزب <span class="num">' + ins.weakestHizb.num + '</span> · ' + esc(ins.weakestHizb.head) + ' (' + esc(D.RATINGS[ins.weakestHizb.effectiveRating].label) + ')'
      : 'لا حزب مقيّم بعد';
    const topThTxt = ins.topWeakThumun
      ? '<span class="mushaf">' + esc(ins.topWeakThumun.head) + '</span> · الحزب <span class="num">' + ins.topWeakThumun.hizb + '</span> (' + esc(D.THUMUN_STATES[ins.topWeakThumun.status].label) + ')'
      : 'لا أثمان ضعيفة مسجلة';
    const insightHtml =
      '<div class="section-head">' +
        '<h2 class="section-title">بصيرة المراجعة</h2>' +
        '<span class="section-meta">اقتراحات فقط</span>' +
      '</div>' +
      '<div class="card card-tight insight-card">' +
        '<div class="insight-row"><span class="insight-label">إتمام الختمة المتوقع</span><strong>' + expectedTxt + '</strong><span class="insight-sub">بوتيرة آخر 14 يومًا: ' + paceTxt + '</span></div>' +
        '<div class="insight-row"><span class="insight-label">أضعف حزب</span><strong>' + weakestTxt + '</strong></div>' +
        '<div class="insight-row"><span class="insight-label">أهم ثمن تكرره اليوم</span><strong>' + topThTxt + '</strong></div>' +
      '</div>';

    container.innerHTML =
      // HERO CARD
      '<div class="hero">' +
        // Delicate 8-pointed Islamic star geometric watermark
        '<svg class="hero-geo" viewBox="0 0 200 200" fill="none" aria-hidden="true">' +
          '<rect x="42" y="42" width="116" height="116" stroke="#FFFFFF" stroke-width="1.3"/>' +
          '<rect x="42" y="42" width="116" height="116" transform="rotate(45 100 100)" stroke="#E5C662" stroke-width="1.3"/>' +
          '<circle cx="100" cy="100" r="88" stroke="#7DD3FC" stroke-width="0.9" stroke-dasharray="4 6"/>' +
          '<circle cx="100" cy="100" r="56" stroke="#FFFFFF" stroke-width="0.8"/>' +
        '</svg>' +
        '<svg class="hero-stars" viewBox="0 0 400 260" fill="none" aria-hidden="true">' +
          '<circle cx="38" cy="40" r="1.4" fill="#F2D77D"/>' +
          '<circle cx="362" cy="52" r="1.2" fill="#FFFFFF"/>' +
          '<circle cx="320" cy="24" r="1.1" fill="#BAE6FD"/>' +
          '<circle cx="84" cy="212" r="1.3" fill="#FFFFFF"/>' +
          '<circle cx="354" cy="196" r="1.5" fill="#F2D77D"/>' +
          '<circle cx="26" cy="148" r="1.1" fill="#BAE6FD"/>' +
        '</svg>' +

        '<div class="hero-top">' +
          '<span class="hero-date">' + esc(todayFormatted) + '</span>' +
          (dash.khatmahCompleted
            ? '<span class="badge badge-gold">✓ أتممت الختمة</span>'
            : '<span class="badge" style="background:rgba(255,255,255,0.14);color:#FFF;border-color:rgba(255,255,255,0.2);">الختمة الحالية</span>') +
        '</div>' +

        '<div class="hero-hadith-wrap">' +
          '<span class="hero-hadith-label">حديث اليوم</span>' +
          '<p class="hero-hadith">«' + esc(hadith) + '»</p>' +
        '</div>' +

        '<div class="hero-ring-grid">' +
          '<div>' + buildCelestialRingSvg(dash) + '</div>' +
          '<div class="hero-summary">' +
            '<p class="hero-khatmah-text">راجعت <span class="num">' + dash.counts.khatmahReviewed + '</span> من <span class="num">60</span> حزبًا في هذه الختمة</p>' +
            '<p class="hero-astrolabe-hint">خريطة الأحزاب الستين: كل شرطة تمثل حزبًا بلون إتقانه</p>' +
            '<div class="hero-mini-bar">' +
              '<div class="hero-mini-head">' +
                '<span>سلسلة الأصبهاني</span>' +
                '<strong><span class="num">' + dash.asbahani.studied + '</span> من <span class="num">' + dash.asbahani.total + '</span> (<span class="num">' + dash.asbahani.pct + '%</span>)</strong>' +
              '</div>' +
              '<div class="progress-track"><div class="progress-fill" style="width:' + dash.asbahani.pct + '%"></div></div>' +
            '</div>' +
            '<div class="hero-ramadan">' +
              '<div>' +
                '<strong>رمضان: ' + esc(dash.ramadan.dateFormatted) + '</strong>' +
                '<small>تقدير فلكي بانتظار رؤية الهلال</small>' +
              '</div>' +
              '<span class="badge" style="background:rgba(201,162,39,0.24);color:#FFF;border-color:rgba(201,162,39,0.5);"><span class="num">' + dash.ramadan.daysLeft + '</span> يومًا</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // 3 STAT TILES
      '<div class="stats-row">' +
        '<div class="stat-tile">' +
          '<span class="stat-value num">' + dash.ramadan.daysLeft + '</span>' +
          '<span class="stat-label">أيام على رمضان</span>' +
        '</div>' +
        '<div class="stat-tile">' +
          '<span class="stat-value num">' + dash.reviewStreak + '</span>' +
          '<span class="stat-label">أيام سلسلة المراجعة</span>' +
        '</div>' +
        '<div class="stat-tile">' +
          '<span class="stat-value num">' + dash.counts.mastered + '<small style="font-size:0.75em;opacity:0.7;">/60</small></span>' +
          '<span class="stat-label">أحزاب متقنة</span>' +
        '</div>' +
      '</div>' +

      // CONDITIONAL STATUS CARD
      statusCardHtml +

      // DAILY WIRD
      '<div class="section-head">' +
        '<h2 class="section-title">وِرد اليوم · ' + esc(minLabel) + '</h2>' +
        '<span class="section-meta">' + (dash.wirdDone ? 'مكتمل' : '<span class="num">' + dash.wirdItems.length + '</span> ' + (dash.wirdItems.length === 1 ? 'حزب' : 'أحزاب')) + '</span>' +
      '</div>' +
      '<div class="card">' +
        reviewedTodayHtml +
        wirdCardsHtml +
        wirdFooterHtml +
      '</div>' +

      // REVIEW INSIGHT
      insightHtml +

      // DAILY ASBAHANI
      '<div class="section-head">' +
        '<h2 class="section-title">حلقة الأصبهاني اليومية</h2>' +
        '<span class="section-meta">حلقة يوميًا</span>' +
      '</div>' +
      '<div class="card">' + asbBodyHtml + '</div>' +

      // WEEK IN BRIEF
      '<div class="section-head">' +
        '<h2 class="section-title">أسبوعك في سطور</h2>' +
        '<span class="section-meta">آخر 7 أيام</span>' +
      '</div>' +
      '<div class="card card-tight">' +
        '<div class="week-grid">' +
          '<div class="week-item">' +
            '<div class="week-num num">' + dash.week.ahzab + '</div>' +
            '<div class="week-label">أحزاب آخر 7 أيام</div>' +
          '</div>' +
          '<div class="week-item">' +
            '<div class="week-num num">' + dash.week.episodes + '</div>' +
            '<div class="week-label">حلقات الأصبهاني</div>' +
          '</div>' +
          '<div class="week-item">' +
            '<div class="week-num num' + (dash.week.weakThumuns > 0 ? ' is-alert' : '') + '">' + dash.week.weakThumuns + '</div>' +
            '<div class="week-label">أثمان ضعيفة قيد المراجعة</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // NEEDS REPEAT
      repeatSectionHtml;

    // Bind interactive 60-hizb celestial ring ticks
    const preview = document.getElementById('ringPreview');
    container.querySelectorAll('.hizb-tick').forEach((tick) => {
      const hNum = Number(tick.dataset.tickHizb);
      const h = dash.hizbMap[hNum];
      const showInfo = () => {
        container.querySelectorAll('.hizb-tick.is-active').forEach((el) => el.classList.remove('is-active'));
        tick.classList.add('is-active');
        if (preview && h) {
          preview.textContent = 'الحزب ' + h.num + ' · ' + h.head + ' · سورة ' + h.surah + ' (' + D.RATINGS[h.effectiveRating].label + ')';
        }
      };
      tick.addEventListener('mouseenter', showInfo);
      tick.addEventListener('focus', showInfo);
      tick.addEventListener('click', () => {
        showInfo();
        openDetailSheet(hNum, 'home');
      });
      tick.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openDetailSheet(hNum, 'home');
        }
      });
    });

    // Bind Start Date quick buttons
    const startTodayBtn = document.getElementById('startTodayBtn');
    if (startTodayBtn) {
      startTodayBtn.addEventListener('click', () => {
        appState.settings.startDate = L.getTodayStr();
        if (persist()) {
          showToast('بدأ حساب الحد الأدنى من اليوم');
          renderCurrentPage();
        }
      });
    }
    const startTomorrowBtn = document.getElementById('startTomorrowBtn');
    if (startTomorrowBtn) {
      startTomorrowBtn.addEventListener('click', () => {
        appState.settings.startDate = L.addDaysStr(L.getTodayStr(), 1);
        if (persist()) {
          showToast('سيبدأ حساب الحد الأدنى من غدٍ إن شاء الله');
          renderCurrentPage();
        }
      });
    }

    // Bind Wird CTA buttons
    const completeWirdBtn = document.getElementById('completeWirdBtn');
    if (completeWirdBtn) {
      completeWirdBtn.addEventListener('click', () => {
        const nums = dash.wirdItems.map((it) => it.hizb.num);
        const makeupSet = new Set(dash.wirdItems.filter((it) => it.isMakeup).map((it) => it.hizb.num));
        openLogSheetWird(nums, makeupSet);
      });
    }
    const addBonusBtn = document.getElementById('addBonusHizbBtn');
    if (addBonusBtn) {
      addBonusBtn.addEventListener('click', () => {
        bonusShownCount += 1;
        renderHome(getDash());
      });
    }
    const logBonusBtn = document.getElementById('logBonusBtn');
    if (logBonusBtn) {
      logBonusBtn.addEventListener('click', () => {
        const shown = dash.bonusCandidates.slice(0, bonusShownCount).map((h) => h.num);
        openLogSheetWird(shown, new Set());
      });
    }
    const freeLogBtn = document.getElementById('openFreeLogHomeBtn');
    if (freeLogBtn) {
      freeLogBtn.addEventListener('click', () => {
        const defaultNum = dash.nextBonusHizb ? dash.nextBonusHizb.num : 1;
        openLogSheetFree(defaultNum, defaultNum);
      });
    }

    // Bind Mark Today's Asbahani Episode
    const markAsbBtn = document.getElementById('markTodayAsbBtn');
    if (markAsbBtn) {
      markAsbBtn.addEventListener('click', () => {
        const id = markAsbBtn.dataset.epId;
        const ep = appState.asbahaniEpisodes.find((e) => e.id === id);
        if (!ep) return;
        ep.studied = true;
        ep.studiedDate = L.getTodayStr();
        if (persist()) {
          showToast('تقبّل الله منك، سُجّلت دراسة الحلقة ' + ep.number);
          renderCurrentPage();
        }
      });
    }

    // Bind opening hizb detail from Home (source = 'home' -> HIDE delete buttons!)
    container.querySelectorAll('[data-open-hizb]').forEach((el) => {
      el.addEventListener('click', () => {
        openDetailSheet(Number(el.dataset.openHizb), el.dataset.source || 'home');
      });
    });
  }

  // =========================================================================
  // PAGE 2: AHZAB (الأحزاب)
  // =========================================================================
  function renderAhzab(dash) {
    const container = document.getElementById('page-ahzab');

    const filters = [
      { key: 'all', label: 'الكل', count: dash.counts.all },
      { key: '3', label: 'متقن', count: dash.counts.mastered },
      { key: '2', label: 'جيّد', count: dash.counts.good },
      { key: '1', label: 'يحتاج تكرارًا', count: dash.counts.repeat },
      { key: '0', label: 'لم يُراجَع', count: dash.counts.unreviewed }
    ];

    let chipsHtml = '';
    filters.forEach((f) => {
      chipsHtml +=
        '<button type="button" class="chip chip-rate-' + f.key + (ahzabFilter === f.key ? ' active' : '') + '" data-filter="' + f.key + '" aria-pressed="' + (ahzabFilter === f.key) + '">' +
          (f.key !== 'all' ? '<span class="chip-dot" aria-hidden="true"></span>' : '') +
          '<span>' + f.label + '</span>' +
          '<span class="chip-count num">' + f.count + '</span>' +
        '</button>';
    });

    // Grid of 60 Ahzab
    let gridHtml = '';
    let visibleCount = 0;
    for (let h = 1; h <= 60; h++) {
      const entry = dash.hizbMap[h];
      if (ahzabFilter !== 'all' && String(entry.effectiveRating) !== ahzabFilter) continue;
      visibleCount += 1;
      gridHtml +=
        '<button type="button" class="hizb-tile rate-' + entry.effectiveRating + '" data-open-hizb="' + entry.num + '" data-source="ahzab"' +
          ' aria-label="الحزب ' + entry.num + ' · ' + esc(entry.head) + ' · سورة ' + esc(entry.surah) + ' · ' + esc(D.RATINGS[entry.effectiveRating].label) + '">' +
          (entry.reviewedInKhatmah ? '<span class="hizb-check-badge" title="رُوجع في الختمة الحالية" aria-label="مرجَع">✓</span>' : '') +
          (entry.weakThumuns.length > 0 ? '<span class="hizb-weak-badge" title="عدد الأثمان الضعيفة"><span class="num">' + entry.weakThumuns.length + '</span></span>' : '') +
          '<span class="hizb-tile-word">حزب</span>' +
          '<span class="hizb-tile-num num">' + entry.num + '</span>' +
          '<span class="hizb-tile-head">' + esc(entry.head) + '</span>' +
          '<span class="hizb-tile-surah">' + esc(entry.surah) + '</span>' +
        '</button>';
    }

    const gridBlock = visibleCount > 0
      ? '<div class="ahzab-grid">' + gridHtml + '</div>'
      : '<div class="empty-state"><p>لا توجد أحزاب تطابق هذا الفلتر حاليًا.</p></div>';

    // Weak Thumuns across the whole Mushaf (worst status first)
    let weakHtml = '';
    if (dash.sortedWeakThumuns.length === 0) {
      weakHtml =
        '<div class="empty-state">' +
          '<div class="empty-state-icon">◇</div>' +
          '<p>لا توجد أثمان ضعيفة مسجلة حاليًا. افتح أي حزب لإضافة رأس ثمن يحتاج إلى تثبيت.</p>' +
        '</div>';
    } else {
      weakHtml = '<div class="stack-list">';
      dash.sortedWeakThumuns.forEach((t) => {
        const h = dash.hizbMap[t.hizb];
        const st = D.THUMUN_STATES[t.status] || D.THUMUN_STATES[1];
        const isConfirming = confirmDeleteThumunId === t.id;
        weakHtml +=
          '<div class="item-card">' +
            '<div class="item-card-top">' +
              '<div>' +
                '<div class="mushaf" style="font-size:1.18rem;font-weight:700;color:var(--text);">' + esc(t.head) + '</div>' +
                '<div class="text-sm text-muted">الحزب <span class="num">' + h.num + '</span> · ' + esc(h.head) + ' · سورة ' + esc(h.surah) + '</div>' +
              '</div>' +
              '<span class="badge ' + st.badgeClass + '">' + esc(st.label) + '</span>' +
            '</div>' +
            '<div class="item-card-footer">' +
              '<button type="button" class="btn-link" style="padding:0;" data-open-hizb="' + h.num + '" data-source="ahzab">فتح الحزب</button>' +
              '<button type="button" class="btn-link btn-link-danger" style="padding:0;" data-ask-del-thumun="' + esc(t.id) + '">تحسّن هذا الثمن، احذفه من القائمة</button>' +
            '</div>' +
            (isConfirming
              ? '<div class="inline-confirm">' +
                  '<p>هل تريد حذف هذا الثمن من قائمة الأثمان الضعيفة؟</p>' +
                  '<div class="btn-row">' +
                    '<button type="button" class="btn btn-sm btn-danger" data-confirm-del-thumun="' + esc(t.id) + '">نعم، احذف الثمن</button>' +
                    '<button type="button" class="btn btn-sm btn-secondary" data-cancel-inline="1">تراجع</button>' +
                  '</div>' +
                '</div>'
              : '') +
          '</div>';
      });
      weakHtml += '</div>';
    }

    // Revision Log (سجل المراجعة)
    let logHtml = '';
    if (dash.sortedSessions.length === 0) {
      logHtml =
        '<div class="empty-state">' +
          '<div class="empty-state-icon">📖</div>' +
          '<p>سجل المراجعة فارغ الآن. يبدأ التطبيق نظيفًا دون بيانات وهمية — سجّل أول مراجعة لك لتظهر هنا.</p>' +
        '</div>';
    } else {
      logHtml = '<div class="stack-list">';
      dash.sortedSessions.forEach((s) => {
        const rate = D.RATINGS[s.rating] || D.RATINGS[2];
        const isConfirming = confirmCancelSessionId === s.id;
        const isRange = s.fromHizb !== s.toHizb;
        logHtml +=
          '<div class="item-card">' +
            '<div class="item-card-top">' +
              '<div>' +
                '<div class="fw-700" style="font-size:0.96rem;">' + esc(L.formatSessionRange(s)) + '</div>' +
                '<div class="text-sm text-muted">' + esc(L.formatArabicDate(s.date, true)) + '</div>' +
              '</div>' +
              '<span class="badge ' + rate.badgeClass + '">' + esc(rate.label) + '</span>' +
            '</div>' +
            (s.note ? '<div class="item-card-note">' + esc(s.note) + '</div>' : '') +
            '<div class="item-card-footer">' +
              '<span class="text-sm text-muted">' + (isRange ? 'نطاق: <span class="num">' + L.sessionAhzabCount(s) + '</span> أحزاب' : 'حزب واحد') + '</span>' +
              '<button type="button" class="btn-link btn-link-danger" style="padding:0;" data-ask-cancel-sess="' + esc(s.id) + '">إلغاء هذه المراجعة</button>' +
            '</div>' +
            (isConfirming
              ? '<div class="inline-confirm">' +
                  '<p>' + (isRange ? 'تنبيه: هذه الجلسة تشمل النطاق من الحزب ' + s.fromHizb + ' إلى ' + s.toHizb + ' وسيُحذف النطاق كله.' : 'هل أنت متأكد من إلغاء هذه المراجعة؟ سيعود الحزب إلى الوِرد كأنه لم يُراجَع.') + '</p>' +
                  '<div class="btn-row">' +
                    '<button type="button" class="btn btn-sm btn-danger" data-confirm-cancel-sess="' + esc(s.id) + '">نعم، إلغاء هذه المراجعة</button>' +
                    '<button type="button" class="btn btn-sm btn-secondary" data-cancel-inline="1">تراجع</button>' +
                  '</div>' +
                '</div>'
              : '') +
          '</div>';
      });
      logHtml += '</div>';
    }

    container.innerHTML =
      '<div class="page-header">' +
        '<h1 class="page-title">تقييم الأحزاب الستين</h1>' +
        '<p class="page-desc">اللون يدل على الإتقان، و<strong>✓</strong> تعني رُوجع في الختمة الحالية، والشارة الحمراء تعني وجود أثمان ضعيفة.</p>' +
      '</div>' +

      '<div class="filter-chips" role="tablist" aria-label="تصفية الأحزاب">' + chipsHtml + '</div>' +
      gridBlock +

      '<div class="legend" aria-label="دليل الألوان">' +
        '<span class="legend-item"><span class="legend-swatch r3"></span> متقن</span>' +
        '<span class="legend-item"><span class="legend-swatch r2"></span> جيّد</span>' +
        '<span class="legend-item"><span class="legend-swatch r1"></span> يحتاج تكرارًا</span>' +
        '<span class="legend-item"><span class="legend-swatch r0"></span> لم يُراجَع</span>' +
        '<span class="legend-item"><strong style="color:var(--royal);">✓</strong> رُوجع في الختمة</span>' +
        '<span class="legend-item"><span class="badge badge-makeup" style="padding:1px 6px;font-size:0.68rem;">1</span> أثمان ضعيفة</span>' +
      '</div>' +

      '<div class="section-head">' +
        '<h2 class="section-title">الأثمان الضعيفة في المصحف</h2>' +
        '<span class="section-meta num">' + dash.sortedWeakThumuns.length + '</span>' +
      '</div>' +
      '<div class="card card-tight">' + weakHtml + '</div>' +

      '<div class="section-head">' +
        '<h2 class="section-title">سجل المراجعة</h2>' +
        '<button type="button" class="btn btn-sm btn-primary" id="ahzabAddLogBtn">+ تسجيل مراجعة</button>' +
      '</div>' +
      '<div class="card card-tight">' + logHtml + '</div>';

    // Bindings
    container.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ahzabFilter = btn.dataset.filter;
        renderAhzab(getDash());
      });
    });

    container.querySelectorAll('[data-open-hizb]').forEach((el) => {
      el.addEventListener('click', () => {
        openDetailSheet(Number(el.dataset.openHizb), 'ahzab');
      });
    });

    const addLogBtn = document.getElementById('ahzabAddLogBtn');
    if (addLogBtn) {
      addLogBtn.addEventListener('click', () => {
        const nextNum = dash.nextBonusHizb ? dash.nextBonusHizb.num : 1;
        openLogSheetFree(nextNum, nextNum);
      });
    }

    container.querySelectorAll('[data-ask-del-thumun]').forEach((btn) => {
      btn.addEventListener('click', () => {
        confirmDeleteThumunId = btn.dataset.askDelThumun;
        confirmCancelSessionId = null;
        renderAhzab(getDash());
      });
    });
    container.querySelectorAll('[data-confirm-del-thumun]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.confirmDelThumun;
        appState.weakThumuns = appState.weakThumuns.filter((t) => t.id !== id);
        confirmDeleteThumunId = null;
        if (persist()) {
          showToast('حُذف الثمن من القائمة، نسأل الله لك الثبات');
          renderCurrentPage();
        }
      });
    });

    container.querySelectorAll('[data-ask-cancel-sess]').forEach((btn) => {
      btn.addEventListener('click', () => {
        confirmCancelSessionId = btn.dataset.askCancelSess;
        confirmDeleteThumunId = null;
        renderAhzab(getDash());
      });
    });
    container.querySelectorAll('[data-confirm-cancel-sess]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.confirmCancelSess;
        appState.sessions = appState.sessions.filter((s) => s.id !== id);
        confirmCancelSessionId = null;
        if (persist()) {
          showToast('أُلغيت المراجعة وعاد الحزب إلى الوِرد');
          renderCurrentPage();
        }
      });
    });
    container.querySelectorAll('[data-cancel-inline]').forEach((btn) => {
      btn.addEventListener('click', () => {
        confirmCancelSessionId = null;
        confirmDeleteThumunId = null;
        renderAhzab(getDash());
      });
    });
  }

  // =========================================================================
  // PAGE 3: ASBAHANI (الأصبهاني)
  // =========================================================================
  function renderAsbahani(dash) {
    const container = document.getElementById('page-asbahani');
    const a = dash.asbahani;
    const playlistUrl = appState.settings.playlistUrl || '';

    const whereText = a.total === 0
      ? 'لم تُضف أي حلقات بعد.'
      : a.completed
        ? 'أتممت السلسلة كاملة بفضل الله!'
        : 'أين توقفت: الحلقة التالية هي ' + a.nextEp.number + ' — ' + a.nextEp.title;

    const lastText = a.lastStudiedEp
      ? 'آخر حلقة درستها: الحلقة ' + a.lastStudiedEp.number + (a.lastStudiedEp.studiedDate ? ' · ' + L.formatArabicDate(a.lastStudiedEp.studiedDate, false) : '')
      : 'لم تسجّل دراسة أي حلقة بعد.';

    let epsHtml = '';
    if (appState.asbahaniEpisodes.length === 0) {
      epsHtml = '<div class="empty-state"><div class="empty-state-icon">▶</div><p>القائمة فارغة. استخدم نموذج إضافة الحلقات بالأسفل لإنشاء سلسلتك.</p></div>';
    } else {
      epsHtml = '<div class="ep-list">';
      appState.asbahaniEpisodes.forEach((ep) => {
        const isNext = a.nextEp && a.nextEp.id === ep.id;
        const isConfirming = confirmDeleteEpId === ep.id;
        epsHtml +=
          '<div class="ep-card' + (isNext ? ' is-next' : '') + '">' +
            '<div class="ep-main">' +
              '<button type="button" class="ep-toggle' + (ep.studied ? ' is-studied' : '') + '" data-toggle-ep="' + esc(ep.id) + '" aria-label="' + (ep.studied ? 'إلغاء تأشير' : 'تأشير دراسة') + ' الحلقة ' + ep.number + '" aria-pressed="' + ep.studied + '">' +
                (ep.studied ? '✓' : '<span class="num">' + ep.number + '</span>') +
              '</button>' +
              '<div class="ep-info">' +
                '<div class="ep-title-row">' +
                  '<span class="ep-title">' + esc(ep.title) + '</span>' +
                  (isNext ? '<span class="badge badge-blue">حلقة اليوم</span>' : '') +
                '</div>' +
                '<div class="ep-status">' +
                  (ep.studied
                    ? 'درستها · ' + esc(ep.studiedDate ? L.formatArabicDate(ep.studiedDate, false) : 'اليوم')
                    : 'لم تدرسها بعد') +
                '</div>' +
              '</div>' +
              '<div class="ep-actions">' +
                (ep.url
                  ? '<a class="btn btn-sm btn-youtube" href="' + esc(ep.url) + '" target="_blank" rel="noopener noreferrer">يوتيوب</a>'
                  : '') +
                '<button type="button" class="btn btn-sm btn-danger-outline" data-ask-del-ep="' + esc(ep.id) + '" aria-label="حذف الحلقة ' + ep.number + '">حذف</button>' +
              '</div>' +
            '</div>' +
            (isConfirming
              ? '<div class="inline-confirm">' +
                  '<p>هل تريد حذف «' + esc(ep.title) + '»؟ سيُعاد ترقيم الحلقات المتبقية تلقائيًا.</p>' +
                  '<div class="btn-row">' +
                    '<button type="button" class="btn btn-sm btn-danger" data-confirm-del-ep="' + esc(ep.id) + '">نعم، احذف الحلقة</button>' +
                    '<button type="button" class="btn btn-sm btn-secondary" data-cancel-ep="1">تراجع</button>' +
                  '</div>' +
                '</div>'
              : '') +
          '</div>';
      });
      epsHtml += '</div>';
    }

    container.innerHTML =
      '<div class="page-header">' +
        '<h1 class="page-title">سلسلة الأصبهاني</h1>' +
        '<p class="page-desc">شرح المنظومة الأصبهانية · هدف يومي: حلقة واحدة (دون مؤقّت دراسة).</p>' +
      '</div>' +

      // Progress Card
      '<div class="card">' +
        '<div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:8px;">' +
          '<strong style="font-size:1.08rem;">درست <span class="num">' + a.studied + '</span> من <span class="num">' + a.total + '</span> حلقة</strong>' +
          '<span class="badge badge-sky num">' + a.pct + '%</span>' +
        '</div>' +
        '<div class="progress-track" style="height:11px;margin-bottom:12px;">' +
          '<div class="progress-fill" style="width:' + a.pct + '%;"></div>' +
        '</div>' +
        '<p class="mb-8 fw-700" style="font-size:0.9rem;color:var(--text);">' + esc(whereText) + '</p>' +
        '<p class="text-sm text-muted mb-12">' + esc(lastText) + ' · سلسلة الدراسة: <strong class="num">' + a.streak + '</strong> ' + (a.streak === 1 ? 'يوم' : 'أيام') + '</p>' +
        (playlistUrl
          ? '<a class="btn btn-youtube btn-block" href="' + esc(playlistUrl) + '" target="_blank" rel="noopener noreferrer">فتح البلاي ليست في يوتيوب</a>'
          : '') +
      '</div>' +

      // Episodes List
      '<div class="section-head">' +
        '<h2 class="section-title">قائمة الحلقات</h2>' +
        '<span class="section-meta num">' + a.total + '</span>' +
      '</div>' +
      epsHtml +

      // Add Episodes Section
      '<div class="section-head">' +
        '<h2 class="section-title">إضافة الحلقات</h2>' +
      '</div>' +
      '<div class="card">' +
        '<form id="addSingleEpForm">' +
          '<div class="field">' +
            '<label for="newEpTitle">عنوان الحلقة <span class="num">' + (appState.asbahaniEpisodes.length + 1) + '</span> (اختياري)</label>' +
            '<input id="newEpTitle" class="input" type="text" placeholder="مثال: مراجعة الأصول" maxlength="200" />' +
          '</div>' +
          '<div class="field">' +
            '<label for="newEpUrl">رابط يوتيوب للحلقة (اختياري)</label>' +
            '<input id="newEpUrl" class="input" type="url" dir="ltr" placeholder="https://youtube.com/watch?v=..." />' +
          '</div>' +
          '<button type="submit" class="btn btn-primary btn-block">+ إضافة الحلقة التالية</button>' +
        '</form>' +

        '<div class="divider"></div>' +

        '<form id="bulkEpForm">' +
          '<div class="field">' +
            '<label for="bulkEpCount">إنشاء حلقات مرقمة دفعة واحدة (1 إلى 500)</label>' +
            '<div class="btn-row">' +
              '<input id="bulkEpCount" class="input" type="number" min="1" max="500" value="5" style="flex:1 1 110px;" />' +
              '<button type="submit" class="btn btn-secondary" style="flex:1 1 160px;">إنشاء الحلقات</button>' +
            '</div>' +
          '</div>' +
        '</form>' +

        '<div class="divider"></div>' +

        '<form id="playlistForm">' +
          '<div class="field">' +
            '<label for="playlistUrlInput">رابط قائمة التشغيل (البلاي ليست)</label>' +
            '<input id="playlistUrlInput" class="input" type="url" dir="ltr" value="' + esc(playlistUrl) + '" placeholder="https://youtube.com/playlist?list=..." />' +
          '</div>' +
          '<button type="submit" class="btn btn-sky btn-block">حفظ رابط قائمة التشغيل</button>' +
        '</form>' +
      '</div>' +

      // SINGLE General Asbahani Notes Box (strictly ONE box for ALL episodes)
      '<div class="section-head">' +
        '<h2 class="section-title">ملاحظات الأصبهاني العامة</h2>' +
      '</div>' +
      '<div class="card">' +
        '<form id="asbahaniNotesForm">' +
          '<div class="field">' +
            '<label for="asbahaniNotesInput">الفروق التي يقع فيها الخلط بين الأزرق والأصبهاني</label>' +
            '<textarea id="asbahaniNotesInput" class="textarea" style="min-height:140px;" placeholder="سجّل هنا القواعد والفروق التي تريد الانتباه إليها عبر السلسلة كلها...">' + esc(appState.settings.asbahaniNotes || '') + '</textarea>' +
            '<span class="field-hint">خانة واحدة جامعة لكل الحلقات معًا لسهولة المراجعة قبل القراءة.</span>' +
          '</div>' +
          '<button type="submit" class="btn btn-primary btn-block">حفظ الملاحظات العامة</button>' +
        '</form>' +
      '</div>';

    // Bindings
    container.querySelectorAll('[data-toggle-ep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ep = appState.asbahaniEpisodes.find((e) => e.id === btn.dataset.toggleEp);
        if (!ep) return;
        ep.studied = !ep.studied;
        ep.studiedDate = ep.studied ? L.getTodayStr() : null;
        if (persist()) {
          showToast(ep.studied ? 'تقبّل الله منك، دُرست الحلقة ' + ep.number : 'أُعيدت الحلقة ' + ep.number + ' إلى غير المدروسة');
          renderCurrentPage();
        }
      });
    });

    container.querySelectorAll('[data-ask-del-ep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        confirmDeleteEpId = btn.dataset.askDelEp;
        renderAsbahani(getDash());
      });
    });
    container.querySelectorAll('[data-confirm-del-ep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.confirmDelEp;
        appState.asbahaniEpisodes = appState.asbahaniEpisodes
          .filter((e) => e.id !== id)
          .map((e, idx) => ({ ...e, number: idx + 1 }));
        confirmDeleteEpId = null;
        if (persist()) {
          showToast('حُذفت الحلقة وأُعيد ترقيم الباقي');
          renderCurrentPage();
        }
      });
    });
    container.querySelectorAll('[data-cancel-ep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        confirmDeleteEpId = null;
        renderAsbahani(getDash());
      });
    });

    document.getElementById('addSingleEpForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const nextNum = appState.asbahaniEpisodes.length + 1;
      const rawTitle = document.getElementById('newEpTitle').value.trim();
      const rawUrl = document.getElementById('newEpUrl').value.trim();
      const safeUrl = rawUrl ? S.sanitizeUrl(rawUrl) : '';
      if (rawUrl && !safeUrl) {
        showToast('الرابط المدخل غير صالح. استخدم رابطًا يبدأ بـ https://', true);
        return;
      }
      appState.asbahaniEpisodes.push({
        id: genId('ep'),
        number: nextNum,
        title: rawTitle || ('الحلقة ' + nextNum),
        url: safeUrl,
        studied: false,
        studiedDate: null
      });
      if (persist()) {
        showToast('أُضيفت الحلقة ' + nextNum);
        renderCurrentPage();
      }
    });

    document.getElementById('bulkEpForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const rawCount = document.getElementById('bulkEpCount').value.trim();
      const count = /^\d+$/.test(rawCount) ? Number(rawCount) : 0;
      if (!count || count < 1 || count > 500) {
        showToast('اختر عددًا بين 1 و500', true);
        return;
      }
      for (let i = 0; i < count; i++) {
        const num = appState.asbahaniEpisodes.length + 1;
        appState.asbahaniEpisodes.push({
          id: genId('ep'),
          number: num,
          title: 'الحلقة ' + num,
          url: '',
          studied: false,
          studiedDate: null
        });
      }
      if (persist()) {
        showToast('أُنشئت ' + L.episodeCountWord(count) + ' مرقمة');
        renderCurrentPage();
      }
    });

    document.getElementById('playlistForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = document.getElementById('playlistUrlInput').value.trim();
      const safe = raw ? S.sanitizeUrl(raw) : '';
      if (raw && !safe) {
        showToast('رابط قائمة التشغيل غير صالح', true);
        return;
      }
      appState.settings.playlistUrl = safe;
      if (persist()) {
        showToast('حُفظ رابط قائمة التشغيل');
        renderCurrentPage();
      }
    });

    document.getElementById('asbahaniNotesForm').addEventListener('submit', (e) => {
      e.preventDefault();
      appState.settings.asbahaniNotes = document.getElementById('asbahaniNotesInput').value;
      if (persist()) {
        showToast('حُفظت ملاحظات الأصبهاني العامة');
      }
    });
  }

  // =========================================================================
  // PAGE 4: SETTINGS (الإعدادات)
  // =========================================================================
  function renderSettings(dash) {
    const container = document.getElementById('page-settings');
    const st = appState.settings;
    const paceStr = dash.ramadan.daysLeft > 0
      ? dash.ramadan.pacePerDay.toFixed(1)
      : String(dash.ramadan.remainingAhzab);

    const wirdSummary = dash.wirdDone
      ? 'أنجزت وِرد اليوم'
      : (dash.wirdItems.length > 0 ? 'الحزب ' + dash.wirdItems[0].hizb.num + ' · ' + dash.wirdItems[0].hizb.head : '—');

    container.innerHTML =
      '<div class="page-header">' +
        '<h1 class="page-title">الإعدادات</h1>' +
        '<p class="page-desc">اضبط حدك اليومي وتاريخ البدء وتاريخ رمضان والنسخ الاحتياطي.</p>' +
      '</div>' +

      // Core Settings Form
      '<div class="card">' +
        '<form id="settingsForm">' +
          '<div class="field">' +
            '<label for="dailyMinInput">الحد الأدنى اليومي بالأحزاب (1 إلى 20)</label>' +
            '<div class="stepper">' +
              '<button type="button" class="stepper-btn" id="minDecBtn" aria-label="إنقاص الحد الأدنى">−</button>' +
              '<div class="stepper-value num" id="minDisplay">' + st.dailyMin + '</div>' +
              '<button type="button" class="stepper-btn" id="minIncBtn" aria-label="زيادة الحد الأدنى">+</button>' +
            '</div>' +
            '<input type="hidden" id="dailyMinInput" value="' + st.dailyMin + '" />' +
            '<span class="field-hint">ما تراجعه فوق الحد الأدنى يُحسب <strong>رصيد تقدم</strong> يغطيك تلقائيًا إذا فاتك يوم، وما يفوتك فوق رصيدك يظهر تنبيهًا أحمر ويُضاف للتعويض. اليوم الحالي لا يُحسب فائتًا حتى ينتهي.</span>' +
          '</div>' +

          '<div class="field">' +
            '<label for="startDateInput">تاريخ بدء حساب الحد الأدنى</label>' +
            '<input id="startDateInput" class="input input-date" type="date" value="' + esc(st.startDate || '') + '" />' +
            '<span class="field-hint">يمكنك اختيار اليوم أو أي تاريخ مناسب، أو تركه فارغًا لإظهار بطاقة الاختيار في الرئيسية.</span>' +
            (st.startDate ? '<button type="button" class="btn-link" id="clearStartDateBtn" style="padding:0;margin-top:4px;">مسح تاريخ البدء</button>' : '') +
          '</div>' +

          '<div class="field">' +
            '<label for="ramadanDateInput">تاريخ بداية رمضان 1448</label>' +
            '<input id="ramadanDateInput" class="input input-date" type="date" value="' + esc(st.ramadanDate) + '" />' +
            '<span class="field-hint">الافتراضي تقدير فلكي: <strong>الإثنين 8 فبراير 2027</strong>. يتأكد بدخول الشهر برؤية الهلال، ويمكنك تعديله إن اختلف إعلان بلدك.</span>' +
          '</div>' +

          '<button type="submit" class="btn btn-primary btn-block">حفظ الإعدادات</button>' +
        '</form>' +
      '</div>' +

      // Khatmah section
      '<div class="section-head">' +
        '<h2 class="section-title">ختمة المراجعة</h2>' +
      '</div>' +
      '<div class="card">' +
        '<p class="mb-8"><strong>راجعت <span class="num">' + dash.counts.khatmahReviewed + '</span> من <span class="num">60</span> حزبًا</strong> (<span class="num">' + dash.khatmahPct + '%</span>)</p>' +
        '<p class="text-sm text-muted mb-12">' +
          (dash.khatmahStartDisplayDate
            ? 'بدأت هذه الختمة في: <strong>' + esc(L.formatArabicDate(dash.khatmahStartDisplayDate, true)) + '</strong>'
            : 'لم تبدأ جلسة في هذه الختمة بعد.') +
        '</p>' +
        '<button type="button" class="btn btn-danger-outline btn-block" id="askNewKhatmahBtn">بدء ختمة مراجعة جديدة</button>' +
        (confirmNewKhatmah
          ? '<div class="inline-confirm">' +
              '<p>سيُصفَّر تقدّم الختمة الحالية فقط إلى 0 من 60، بينما سيبقى سجل المراجعة وتقييمات الأحزاب والأثمان الضعيفة والملاحظات محفوظة كاملة دون حذف.</p>' +
              '<div class="btn-row">' +
                '<button type="button" class="btn btn-sm btn-danger" id="confirmNewKhatmahBtn">نعم، بدء ختمة جديدة</button>' +
                '<button type="button" class="btn btn-sm btn-secondary" id="cancelNewKhatmahBtn">تراجع</button>' +
              '</div>' +
            '</div>'
          : '') +
      '</div>' +

      // Backup JSON Export / Import
      '<div class="section-head">' +
        '<h2 class="section-title">النسخ الاحتياطي</h2>' +
      '</div>' +
      '<div class="card">' +
        '<p class="text-sm text-muted mb-12">تُحفظ بياناتك تلقائيًا على هذا الجهاز. صدّر نسخة JSON للاحتفاظ بها أو نقلها إلى هاتف آخر.</p>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-primary" id="exportJsonBtn">تصدير نسخة احتياطية JSON</button>' +
          '<label class="btn btn-secondary" for="importJsonInput" style="cursor:pointer;">استيراد نسخة سابقة</label>' +
          '<input type="file" id="importJsonInput" accept=".json,application/json" class="sr-only" />' +
        '</div>' +
        (pendingImportState
          ? '<div class="inline-confirm" style="margin-top:14px;">' +
              '<p>تم التحقق من ملف النسخة الاحتياطية' +
                (pendingImportMeta && pendingImportMeta.exportedAt ? ' (' + esc(pendingImportMeta.exportedAt.slice(0, 10)) + ')' : '') +
                '. يحتوي على <span class="num">' + pendingImportState.sessions.length + '</span> جلسة مراجعة و<span class="num">' + pendingImportState.weakThumuns.length + '</span> ثمنًا ضعيفًا و<span class="num">' + pendingImportState.asbahaniEpisodes.length + '</span> حلقة. هل تريد استبدال البيانات الحالية؟</p>' +
              '<div class="btn-row">' +
                '<button type="button" class="btn btn-sm btn-danger" id="confirmImportBtn">نعم، استبدل البيانات</button>' +
                '<button type="button" class="btn btn-sm btn-secondary" id="cancelImportBtn">تراجع</button>' +
              '</div>' +
            '</div>'
          : '') +
      '</div>' +

      // Reminders & Widgets (Honest capability disclosure + live preview cards)
      '<div class="section-head">' +
        '<h2 class="section-title">التذكير اليومي والويدجت</h2>' +
      '</div>' +
      '<div class="card">' +
        '<p class="text-sm mb-8"><strong>الشفافية التقنية حول تطبيق الويب (PWA):</strong></p>' +
        '<ul class="text-sm text-muted" style="margin:0 0 12px;padding-inline-start:18px;line-height:1.8;">' +
          '<li><strong>التثبيت والعمل دون إنترنت:</strong> مدعومان عند استضافة ملفات التطبيق على رابط HTTPS وفتحها في Safari على iPhone ← مشاركة ← «إضافة إلى الشاشة الرئيسية».</li>' +
          '<li><strong>التذكير اليومي:</strong> متصفحات الهاتف لا تسمح لتطبيق ويب محلي بجدولة إشعارات دورية مضمونة في الخلفية دون خادم إشعارات (Push Server). البديل الحقيقي والموثوق على iPhone هو ضبط تذكير يومي في تطبيق <strong>التذكيرات</strong> أو <strong>التقويم</strong>، أو إنشاء اختصار سريع في <strong>الاختصارات (Shortcuts)</strong> يفتح رابط التطبيق في الوقت الذي تختاره.</li>' +
          '<li><strong>ويدجتات الشاشة الرئيسية على iOS:</strong> تطبيقات الويب (PWA) لا تستطيع إنشاء ويدجتات أصلية على شاشة iPhone الرئيسية تلقائيًا؛ يتطلب ذلك غلافًا أصليًا (مثل Swift أو Capacitor أو Scriptable).</li>' +
        '</ul>' +
        '<p class="text-sm fw-700 mb-0">معاينة حيّة لتصاميم الويدجتات الثلاثة (تتحدث من بياناتك الآن):</p>' +
        '<div class="widget-preview-grid">' +
          '<div class="widget-mock">' +
            '<span class="widget-mock-title">وِرد اليوم</span>' +
            '<div style="font-weight:700;font-size:0.9rem;">' + esc(wirdSummary) + '</div>' +
            (dash.isMakeupDue ? '<span class="badge badge-makeup" style="width:fit-content;">تعويض: <span class="num">' + dash.remainingMakeup + '</span></span>' : '') +
            '<div style="opacity:0.88;">الأصبهاني: ' + (dash.asbahani.nextEp ? 'حلقة <span class="num">' + dash.asbahani.nextEp.number + '</span>' : 'مكتمل') + '</div>' +
            '<div style="opacity:0.88;">السلسلة: <span class="num">' + dash.reviewStreak + '</span> · تكرار: <span class="num">' + dash.counts.repeat + '</span></div>' +
          '</div>' +
          '<div class="widget-mock">' +
            '<span class="widget-mock-title">تقدّم ختمة المراجعة</span>' +
            '<div class="widget-mock-big"><span class="num">' + dash.counts.khatmahReviewed + '</span><span style="font-size:0.85rem;opacity:0.8;"> / 60</span></div>' +
            '<div class="widget-mock-bar"><div style="width:' + dash.khatmahPct + '%;"></div></div>' +
            '<div style="opacity:0.88;">متقنة للتراويح: <span class="num">' + dash.counts.mastered + '</span></div>' +
            '<div style="opacity:0.88;">السلسلة: <span class="num">' + dash.reviewStreak + '</span> · تكرار: <span class="num">' + dash.counts.repeat + '</span></div>' +
          '</div>' +
          '<div class="widget-mock">' +
            '<span class="widget-mock-title">العدّ التنازلي لرمضان</span>' +
            '<div class="widget-mock-big"><span class="num">' + dash.ramadan.daysLeft + '</span><span style="font-size:0.82rem;opacity:0.8;"> يومًا</span></div>' +
            '<div style="opacity:0.9;">' + esc(L.formatArabicDate(dash.ramadan.date, false)) + ' (تقديري)</div>' +
            '<div style="opacity:0.88;">الوتيرة اللازمة: <span class="num">' + paceStr + '</span> حزب/يوم</div>' +
            '<div style="opacity:0.88;">المتقنة: <span class="num">' + dash.counts.mastered + '</span> من 60</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    // Stepper logic
    let tempMin = st.dailyMin;
    const minDisp = document.getElementById('minDisplay');
    const minHidden = document.getElementById('dailyMinInput');
    document.getElementById('minDecBtn').addEventListener('click', () => {
      tempMin = Math.max(1, tempMin - 1);
      minDisp.textContent = String(tempMin);
      minHidden.value = String(tempMin);
    });
    document.getElementById('minIncBtn').addEventListener('click', () => {
      tempMin = Math.min(20, tempMin + 1);
      minDisp.textContent = String(tempMin);
      minHidden.value = String(tempMin);
    });

    const clearStartBtn = document.getElementById('clearStartDateBtn');
    if (clearStartBtn) {
      clearStartBtn.addEventListener('click', () => {
        document.getElementById('startDateInput').value = '';
      });
    }

    document.getElementById('settingsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const newMin = S.clampInt(document.getElementById('dailyMinInput').value, 1, 20, 1);
      const newStart = document.getElementById('startDateInput').value.trim();
      const newRam = document.getElementById('ramadanDateInput').value.trim();
      if (!S.isValidDateStr(newRam)) {
        showToast('يرجى اختيار تاريخ صحيح لبداية رمضان', true);
        return;
      }
      if (newStart && !S.isValidDateStr(newStart)) {
        showToast('تاريخ البدء غير صالح', true);
        return;
      }
      appState.settings.dailyMin = newMin;
      appState.settings.startDate = newStart || null;
      appState.settings.ramadanDate = newRam;
      if (persist()) {
        showToast('حُفظت الإعدادات بنجاح');
        renderCurrentPage();
      }
    });

    // New Khatmah
    document.getElementById('askNewKhatmahBtn').addEventListener('click', () => {
      confirmNewKhatmah = true;
      renderSettings(getDash());
    });
    const confirmNk = document.getElementById('confirmNewKhatmahBtn');
    if (confirmNk) {
      confirmNk.addEventListener('click', () => {
        // Cutoff current session seq so log stays 100% intact while khatmah progress resets to 0/60
        appState.settings.khatmahCutoffSeq = (appState.nextSessionSeq || 1) - 1;
        appState.settings.khatmahStartDate = L.getTodayStr();
        confirmNewKhatmah = false;
        bonusShownCount = 0;
        if (persist()) {
          showToast('بدأت ختمة مراجعة جديدة، وبقي سجلك محفوظًا كاملًا');
          renderCurrentPage();
        }
      });
    }
    const cancelNk = document.getElementById('cancelNewKhatmahBtn');
    if (cancelNk) {
      cancelNk.addEventListener('click', () => {
        confirmNewKhatmah = false;
        renderSettings(getDash());
      });
    }

    // Export JSON
    document.getElementById('exportJsonBtn').addEventListener('click', () => {
      const payload = S.buildExportPayload(appState);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'quran-revision-backup-' + L.getTodayStr() + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('تم تصدير النسخة الاحتياطية JSON');
    });

    // Import JSON
    document.getElementById('importJsonInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const res = S.parseImportPayload(String(reader.result || ''));
        if (!res.ok) {
          showToast(res.error, true);
          pendingImportState = null;
          pendingImportMeta = null;
        } else {
          pendingImportState = res.state;
          pendingImportMeta = res.meta;
        }
        renderSettings(getDash());
      };
      reader.onerror = () => {
        showToast('تعذّر قراءة الملف المحدد', true);
      };
      reader.readAsText(file, 'utf-8');
    });

    const confirmImp = document.getElementById('confirmImportBtn');
    if (confirmImp) {
      confirmImp.addEventListener('click', () => {
        if (!pendingImportState) return;
        appState = pendingImportState;
        if (persist(true)) {
          pendingImportState = null;
          pendingImportMeta = null;
          showToast('تم استيراد النسخة الاحتياطية واستبدال البيانات بنجاح');
          renderCurrentPage();
        } else {
          renderSettings(getDash());
        }
      });
    }
    const cancelImp = document.getElementById('cancelImportBtn');
    if (cancelImp) {
      cancelImp.addEventListener('click', () => {
        pendingImportState = null;
        pendingImportMeta = null;
        renderSettings(getDash());
      });
    }
  }

  // =========================================================================
  // BOTTOM SHEET 1: LOG REVIEW (نافذة تسجيل المراجعة)
  // =========================================================================
  function openLogSheetWird(hizbNums, makeupSet) {
    logCtx = {
      mode: 'wird',
      allWirdNums: [...hizbNums],
      selectedSet: new Set(hizbNums),
      makeupSet: makeupSet || new Set(),
      fromHizb: hizbNums[0] || 1,
      toHizb: hizbNums[hizbNums.length - 1] || 1,
      date: L.getTodayStr(),
      rating: 2, // Default: «جيّد» (yellow)
      note: '',
      error: ''
    };
    renderLogSheet();
    document.getElementById('logSheetBackdrop').classList.add('open');
  }

  function openLogSheetFree(fromHizb, toHizb) {
    const f = fromHizb || 1;
    const t = toHizb || f;
    logCtx = {
      mode: 'free',
      allWirdNums: [],
      selectedSet: new Set(),
      makeupSet: new Set(),
      fromHizb: f,
      toHizb: t,
      date: L.getTodayStr(),
      rating: 2, // Default: «جيّد» (yellow)
      note: '',
      error: ''
    };
    renderLogSheet();
    document.getElementById('logSheetBackdrop').classList.add('open');
  }

  function closeLogSheet() {
    document.getElementById('logSheetBackdrop').classList.remove('open');
    logCtx = null;
  }

  function hizbOptionsHtml(selectedNum) {
    return D.AHZAB.map((h) =>
      '<option value="' + h.num + '"' + (h.num === selectedNum ? ' selected' : '') + '>' +
        h.num + ' · ' + esc(h.head) + ' · ' + esc(h.surah) +
      '</option>'
    ).join('');
  }

  function renderLogSheet() {
    if (!logCtx) return;
    const body = document.getElementById('logSheetBody');
    const title = document.getElementById('logSheetTitle');
    title.textContent = logCtx.mode === 'wird' ? 'تسجيل مراجعة وِرد اليوم' : 'تسجيل مراجعة';
    const todayStr = L.getTodayStr();

    let selectionHtml = '';
    if (logCtx.mode === 'wird') {
      let chips = '';
      logCtx.allWirdNums.forEach((n) => {
        const h = L.getHizbByNum(n);
        const sel = logCtx.selectedSet.has(n);
        const isMk = logCtx.makeupSet.has(n);
        chips +=
          '<button type="button" class="sel-chip' + (isMk ? ' is-makeup' : '') + (sel ? '' : ' unselected') + '" data-toggle-wird-chip="' + n + '" aria-pressed="' + sel + '">' +
            '<span>' + (sel ? '✓ ' : '') + 'الحزب ' + n + ' · ' + esc(h.head) + '</span>' +
            (isMk ? '<span class="badge badge-makeup" style="padding:1px 6px;font-size:0.66rem;">تعويض</span>' : '') +
          '</button>';
      });
      selectionHtml =
        '<div class="field">' +
          '<span class="field-label">أحزاب الوِرد المختارة</span>' +
          '<div class="selected-chips">' + chips + '</div>' +
          '<button type="button" class="btn-link" id="switchToFreeBtn" style="padding:0;">أو اختر نطاق أحزاب حرًا</button>' +
        '</div>';
    } else {
      selectionHtml =
        '<div class="form-grid-2">' +
          '<div class="field">' +
            '<label for="logFromSelect">من الحزب</label>' +
            '<select id="logFromSelect" class="select">' + hizbOptionsHtml(logCtx.fromHizb) + '</select>' +
          '</div>' +
          '<div class="field">' +
            '<label for="logToSelect">إلى الحزب</label>' +
            '<select id="logToSelect" class="select">' + hizbOptionsHtml(logCtx.toHizb) + '</select>' +
          '</div>' +
        '</div>';
    }

    body.innerHTML =
      '<form id="logReviewForm">' +
        (logCtx.error ? '<div class="form-error" role="alert">' + esc(logCtx.error) + '</div>' : '') +
        selectionHtml +
        '<div class="field">' +
          '<label for="logDateInput">تاريخ المراجعة</label>' +
          '<input id="logDateInput" class="input input-date" type="date" max="' + todayStr + '" value="' + esc(logCtx.date) + '" required />' +
          '<span class="field-hint">لا يُقبل تسجيل تاريخ مستقبلي.</span>' +
        '</div>' +
        '<div class="field">' +
          '<span class="field-label">تقييم الإتقان</span>' +
          '<div class="rating-group">' +
            '<button type="button" class="rating-btn r1' + (logCtx.rating === 1 ? ' selected' : '') + '" data-log-rate="1" aria-pressed="' + (logCtx.rating === 1) + '">يحتاج تكرارًا</button>' +
            '<button type="button" class="rating-btn r2' + (logCtx.rating === 2 ? ' selected' : '') + '" data-log-rate="2" aria-pressed="' + (logCtx.rating === 2) + '">جيّد</button>' +
            '<button type="button" class="rating-btn r3' + (logCtx.rating === 3 ? ' selected' : '') + '" data-log-rate="3" aria-pressed="' + (logCtx.rating === 3) + '">متقن</button>' +
          '</div>' +
        '</div>' +
        '<div class="field">' +
          '<label for="logNoteInput">مواضع التعثّر والملاحظات (اختياري)</label>' +
          '<textarea id="logNoteInput" class="textarea" placeholder="سجّل إن رغبت الموضع الذي توقفت عنده أو الملاحظة...">' + esc(logCtx.note) + '</textarea>' +
        '</div>' +
        '<div class="sheet-save-bar"><button type="submit" class="btn btn-primary btn-block">حفظ المراجعة</button></div>' +
      '</form>';

    body.querySelectorAll('[data-toggle-wird-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncLogDraftInputs();
        const n = Number(btn.dataset.toggleWirdChip);
        if (logCtx.selectedSet.has(n)) logCtx.selectedSet.delete(n);
        else logCtx.selectedSet.add(n);
        logCtx.error = '';
        renderLogSheet();
      });
    });

    const switchBtn = document.getElementById('switchToFreeBtn');
    if (switchBtn) {
      switchBtn.addEventListener('click', () => {
        syncLogDraftInputs();
        logCtx.mode = 'free';
        logCtx.error = '';
        renderLogSheet();
      });
    }

    body.querySelectorAll('[data-log-rate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncLogDraftInputs();
        logCtx.rating = Number(btn.dataset.logRate);
        renderLogSheet();
      });
    });

    const fromSel = document.getElementById('logFromSelect');
    const toSel = document.getElementById('logToSelect');
    if (fromSel) {
      fromSel.addEventListener('change', () => {
        logCtx.fromHizb = Number(fromSel.value);
        if (logCtx.toHizb < logCtx.fromHizb) {
          logCtx.toHizb = logCtx.fromHizb;
          if (toSel) toSel.value = String(logCtx.toHizb);
        }
      });
    }
    if (toSel) {
      toSel.addEventListener('change', () => {
        logCtx.toHizb = Number(toSel.value);
      });
    }

    document.getElementById('logReviewForm').addEventListener('submit', (e) => {
      e.preventDefault();
      syncLogDraftInputs();
      const date = logCtx.date;
      if (!S.isValidDateStr(date)) {
        logCtx.error = 'يرجى اختيار تاريخ مراجعة صحيح.';
        renderLogSheet();
        return;
      }
      if (date > L.getTodayStr()) {
        logCtx.error = 'لا يمكن تسجيل مراجعة بتاريخ مستقبلي.';
        renderLogSheet();
        return;
      }

      const beforeDash = getDash();
      if (logCtx.mode === 'wird') {
        const chosen = Array.from(logCtx.selectedSet);
        if (chosen.length === 0) {
          logCtx.error = 'اختر حزبًا واحدًا على الأقل من الوِرد.';
          renderLogSheet();
          return;
        }
        const ranges = groupIntoRanges(chosen);
        ranges.forEach(([lo, hi]) => addSessionRange(date, lo, hi, logCtx.rating, logCtx.note));
      } else {
        const lo = Math.min(logCtx.fromHizb, logCtx.toHizb);
        const hi = Math.max(logCtx.fromHizb, logCtx.toHizb);
        addSessionRange(date, lo, hi, logCtx.rating, logCtx.note);
      }

      if (persist()) {
        bonusShownCount = 0;
        closeLogSheet();
        showToast('بارك الله فيك، سُجّلت مراجعتك');
        renderCurrentPage();
        const afterDash = getDash();
        const crossedTen = Math.floor(afterDash.counts.khatmahReviewed / 10) >
          Math.floor(beforeDash.counts.khatmahReviewed / 10);
        if (crossedTen && afterDash.counts.khatmahReviewed > 0) {
          celebrate('بلغت ' + afterDash.counts.khatmahReviewed + ' حزبًا في الختمة، تقبّل الله');
        } else if (!beforeDash.wirdDone && afterDash.wirdDone) {
          celebrate('أنجزت وِرد اليوم، تقبّل الله منك');
        }
      }
    });
  }

  function syncLogDraftInputs() {
    if (!logCtx) return;
    const dEl = document.getElementById('logDateInput');
    const nEl = document.getElementById('logNoteInput');
    const fEl = document.getElementById('logFromSelect');
    const tEl = document.getElementById('logToSelect');
    if (dEl) logCtx.date = dEl.value;
    if (nEl) logCtx.note = nEl.value;
    if (fEl) logCtx.fromHizb = Number(fEl.value);
    if (tEl) logCtx.toHizb = Number(tEl.value);
  }

  // =========================================================================
  // BOTTOM SHEET 2: HIZB DETAIL (نافذة تفاصيل الحزب)
  // STRICT RULE: Delete / remove rating / delete weak thumun buttons appear
  // ONLY when opened from the «الأحزاب» page (source === 'ahzab')!
  // =========================================================================
  function openDetailSheet(hizbNum, source) {
    detailCtx = {
      hizbNum,
      source: source === 'ahzab' ? 'ahzab' : 'home',
      newThumunStatus: 1,
      newThumunHead: '',
      thumunError: ''
    };
    confirmCancelSessionId = null;
    confirmDeleteThumunId = null;
    renderDetailSheet();
    document.getElementById('detailSheetBackdrop').classList.add('open');
  }

  function closeDetailSheet() {
    document.getElementById('detailSheetBackdrop').classList.remove('open');
    detailCtx = null;
    confirmCancelSessionId = null;
    confirmDeleteThumunId = null;
  }

  function renderDetailSheet() {
    if (!detailCtx) return;
    const dash = getDash();
    const h = dash.hizbMap[detailCtx.hizbNum];
    if (!h) return;

    const allowDelete = detailCtx.source === 'ahzab'; // STRICT RULE!
    document.getElementById('detailSheetTitle').textContent = 'الحزب ' + h.num;
    const body = document.getElementById('detailSheetBody');

    const lastTxt = h.lastDate ? L.formatArabicDate(h.lastDate, false) : 'لم يُراجَع بعد';
    const khatmahTxt = h.reviewedInKhatmah ? 'رُوجع في الختمة الحالية ✓' : 'لم يُراجَع في الختمة الحالية';

    // Rating origin notice & remove manual rating button (Ahzab ONLY)
    let ratingMetaHtml = '';
    if (h.ratingSource === 'manual') {
      ratingMetaHtml =
        '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:8px;">' +
          '<span class="text-sm text-muted">هذا تقييم وضعتَه بنفسك (يغلب تقييم آخر جلسة).</span>' +
          (allowDelete
            ? '<button type="button" class="btn-link btn-link-danger" id="removeManualRatingBtn" style="padding:0;">إزالة التقييم</button>'
            : '') +
        '</div>';
    } else if (h.ratingSource === 'session') {
      ratingMetaHtml =
        '<p class="field-hint">مشتق من آخر جلسة مراجعة. إلغاؤه يكون بإلغاء تلك المراجعة' + (allowDelete ? '.' : ' من صفحة الأحزاب.') + '</p>';
    } else {
      ratingMetaHtml = '<p class="field-hint">اختر تقييمًا يدويًا أو سجّل جلسة مراجعة لهذا الحزب.</p>';
    }

    // Guidance notice when opened from HOME
    const homeOnlyNotice = !allowDelete
      ? '<div class="notice-home-only">لإلغاء مراجعة مسجلة أو إزالة تقييم يدوي أو حذف ثمن متحسّن، افتح هذا الحزب من صفحة <strong>الأحزاب</strong>.</div>'
      : '';

    // Sessions list for this hizb
    let sessionsHtml = '';
    if (h.sessions.length === 0) {
      sessionsHtml = '<div class="empty-state" style="padding:14px;"><p>لا توجد جلسات مراجعة مسجلة لهذا الحزب بعد.</p></div>';
    } else {
      sessionsHtml = '<div class="stack-list">';
      h.sessions.forEach((s) => {
        const rate = D.RATINGS[s.rating] || D.RATINGS[2];
        const isRange = s.fromHizb !== s.toHizb;
        const isConfirming = allowDelete && confirmCancelSessionId === s.id;
        sessionsHtml +=
          '<div class="item-card" style="padding:12px;">' +
            '<div class="item-card-top">' +
              '<div>' +
                '<div class="fw-700 text-sm">' + esc(L.formatArabicDate(s.date, true)) + '</div>' +
                (isRange ? '<div class="text-sm text-muted">ضمن نطاق: من الحزب <span class="num">' + s.fromHizb + '</span> إلى <span class="num">' + s.toHizb + '</span></div>' : '') +
              '</div>' +
              '<span class="badge ' + rate.badgeClass + '">' + esc(rate.label) + '</span>' +
            '</div>' +
            (allowDelete
              ? '<div class="item-card-footer" style="margin-top:8px;">' +
                  '<span></span>' +
                  '<button type="button" class="btn-link btn-link-danger" style="padding:0;" data-det-ask-sess="' + esc(s.id) + '">إلغاء هذه المراجعة</button>' +
                '</div>'
              : '') +
            (isConfirming
              ? '<div class="inline-confirm">' +
                  '<p>' + (isRange ? 'تحذير: هذه المراجعة ضمن النطاق (' + s.fromHizb + '–' + s.toHizb + ')، وسيُحذف النطاق كله!' : 'سيُحذف هذا السجل ويعود الحزب إلى الوِرد كأنه لم يُراجَع.') + '</p>' +
                  '<div class="btn-row">' +
                    '<button type="button" class="btn btn-sm btn-danger" data-det-confirm-sess="' + esc(s.id) + '">نعم، إلغاء هذه المراجعة</button>' +
                    '<button type="button" class="btn btn-sm btn-secondary" data-det-cancel-inline="1">تراجع</button>' +
                  '</div>' +
                '</div>'
              : '') +
          '</div>';
      });
      sessionsHtml += '</div>';
    }

    // Weak thumuns inside this hizb (3 states ONLY — no "good" state!)
    let weakHtml = '';
    if (h.weakThumuns.length === 0) {
      weakHtml = '<p class="text-sm text-muted mb-12">لا توجد أثمان ضعيفة مسجلة لهذا الحزب.</p>';
    } else {
      weakHtml = '<div class="stack-list mb-12">';
      h.weakThumuns.forEach((t) => {
        const isConfirming = allowDelete && confirmDeleteThumunId === t.id;
        weakHtml +=
          '<div class="item-card" style="padding:12px;">' +
            '<div class="mushaf" style="font-size:1.15rem;font-weight:700;margin-bottom:8px;">' + esc(t.head) + '</div>' +
            '<div class="thumun-state-group">' +
              [3, 2, 1].map((stNum) =>
                '<button type="button" class="th-state-btn s' + stNum + (t.status === stNum ? ' selected' : '') + '" data-upd-th-id="' + esc(t.id) + '" data-upd-th-status="' + stNum + '" aria-pressed="' + (t.status === stNum) + '">' +
                  esc(D.THUMUN_STATES[stNum].label) +
                '</button>'
              ).join('') +
            '</div>' +
            (allowDelete
              ? '<div class="item-card-footer" style="margin-top:8px;">' +
                  '<span></span>' +
                  '<button type="button" class="btn-link btn-link-danger" style="padding:0;" data-det-ask-th="' + esc(t.id) + '">تحسّن هذا الثمن، احذفه</button>' +
                '</div>'
              : '') +
            (isConfirming
              ? '<div class="inline-confirm">' +
                  '<p>حذف هذا الثمن من قائمة الأثمان الضعيفة؟</p>' +
                  '<div class="btn-row">' +
                    '<button type="button" class="btn btn-sm btn-danger" data-det-confirm-th="' + esc(t.id) + '">نعم، احذف</button>' +
                    '<button type="button" class="btn btn-sm btn-secondary" data-det-cancel-inline="1">تراجع</button>' +
                  '</div>' +
                '</div>'
              : '') +
          '</div>';
      });
      weakHtml += '</div>';
    }

    // Session notes
    const sessionNotes = h.sessions.filter((s) => s.note && s.note.trim());
    let sessionNotesHtml = '';
    if (sessionNotes.length > 0) {
      sessionNotesHtml =
        '<div class="divider"></div>' +
        '<h3 class="section-title mb-8" style="font-size:0.98rem;">ملاحظات من جلسات المراجعة</h3>' +
        '<div class="stack-list">' +
        sessionNotes.map((s) =>
          '<div class="item-card" style="padding:11px;">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px;">' +
              '<span class="text-sm text-muted">' + esc(L.formatArabicDate(s.date, false)) + '</span>' +
              '<span class="badge ' + D.RATINGS[s.rating].badgeClass + '">' + esc(D.RATINGS[s.rating].label) + '</span>' +
            '</div>' +
            '<div class="text-sm" style="white-space:pre-wrap;">' + esc(s.note) + '</div>' +
          '</div>'
        ).join('') +
        '</div>';
    }

    body.innerHTML =
      // Signature Mushaf Illumination Cartouche
      '<div class="mushaf-cartouche">' +
        '<span class="mushaf-cartouche-surah">سورة ' + esc(h.surah) + '</span>' +
        '<p class="mushaf-cartouche-head">' + esc(h.head) + '</p>' +
      '</div>' +

      '<p class="text-sm text-muted" style="text-align:center;margin:0 0 14px;">' +
        'رُوجع <strong class="num">' + h.reviewCount + '</strong> ' + (h.reviewCount === 1 ? 'مرة' : 'مرات') +
        ' · آخر مراجعة: <strong>' + esc(lastTxt) + '</strong>' +
        ' · <strong>' + esc(khatmahTxt) + '</strong>' +
      '</p>' +

      homeOnlyNotice +

      // Rate this Hizb
      '<div class="field">' +
        '<span class="field-label">تقييم هذا الحزب</span>' +
        '<div class="rating-group">' +
          '<button type="button" class="rating-btn r1' + (h.effectiveRating === 1 ? ' selected' : '') + '" data-manual-rate="1" aria-pressed="' + (h.effectiveRating === 1) + '">يحتاج تكرارًا</button>' +
          '<button type="button" class="rating-btn r2' + (h.effectiveRating === 2 ? ' selected' : '') + '" data-manual-rate="2" aria-pressed="' + (h.effectiveRating === 2) + '">جيّد</button>' +
          '<button type="button" class="rating-btn r3' + (h.effectiveRating === 3 ? ' selected' : '') + '" data-manual-rate="3" aria-pressed="' + (h.effectiveRating === 3) + '">متقن</button>' +
        '</div>' +
        ratingMetaHtml +
      '</div>' +

      '<button type="button" class="btn btn-primary btn-block mb-12" id="detailLogReviewBtn">تسجيل مراجعة هذا الحزب</button>' +

      '<div class="divider"></div>' +

      // Recorded Sessions
      '<h3 class="section-title mb-8" style="font-size:0.98rem;">مراجعات هذا الحزب المسجلة</h3>' +
      sessionsHtml +

      '<div class="divider"></div>' +

      // Hizb Notes
      '<form id="hizbNoteForm">' +
        '<div class="field">' +
          '<label for="hizbNoteInput">ملاحظات الحزب وأماكن التعثّر</label>' +
          '<textarea id="hizbNoteInput" class="textarea" placeholder="اكتب المتشابهات أو مواضع التعثّر الخاصة بهذا الحزب...">' + esc(h.note) + '</textarea>' +
        '</div>' +
        '<button type="submit" class="btn btn-secondary btn-block">حفظ ملاحظات الحزب</button>' +
      '</form>' +

      '<div class="divider"></div>' +

      // Weak Thumuns inside this hizb
      '<h3 class="section-title mb-8" style="font-size:0.98rem;">الأثمان الضعيفة في هذا الحزب</h3>' +
      weakHtml +
      '<form id="addThumunForm" class="item-card" style="padding:12px;">' +
        (detailCtx.thumunError ? '<div class="form-error">' + esc(detailCtx.thumunError) + '</div>' : '') +
        '<div class="field mb-8">' +
          '<label for="newThumunHead">إضافة ثمن ضعيف (اكتب رأس الثمن بنفسك)</label>' +
          '<input id="newThumunHead" class="input" type="text" value="' + esc(detailCtx.newThumunHead) + '" placeholder="رأس الثمن كما تقرؤه..." maxlength="200" />' +
        '</div>' +
        '<div class="thumun-state-group mb-12">' +
          [3, 2, 1].map((stNum) =>
            '<button type="button" class="th-state-btn s' + stNum + (detailCtx.newThumunStatus === stNum ? ' selected' : '') + '" data-new-th-status="' + stNum + '" aria-pressed="' + (detailCtx.newThumunStatus === stNum) + '">' +
              esc(D.THUMUN_STATES[stNum].label) +
            '</button>'
          ).join('') +
        '</div>' +
        '<button type="submit" class="btn btn-sky btn-block">+ إضافة هذا الثمن</button>' +
      '</form>' +

      sessionNotesHtml;

    // Bindings
    body.querySelectorAll('[data-manual-rate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.manualRatings[String(h.num)] = Number(btn.dataset.manualRate);
        if (persist()) {
          showToast('تم تحديث تقييم الحزب ' + h.num);
          renderDetailSheet();
          renderCurrentPage();
        }
      });
    });

    const remBtn = document.getElementById('removeManualRatingBtn');
    if (remBtn && allowDelete) {
      remBtn.addEventListener('click', () => {
        delete appState.manualRatings[String(h.num)];
        if (persist()) {
          showToast('أُزيل التقييم اليدوي');
          renderDetailSheet();
          renderCurrentPage();
        }
      });
    }

    document.getElementById('detailLogReviewBtn').addEventListener('click', () => {
      const n = h.num;
      closeDetailSheet();
      openLogSheetFree(n, n);
    });

    if (allowDelete) {
      body.querySelectorAll('[data-det-ask-sess]').forEach((btn) => {
        btn.addEventListener('click', () => {
          confirmCancelSessionId = btn.dataset.detAskSess;
          confirmDeleteThumunId = null;
          renderDetailSheet();
        });
      });
      body.querySelectorAll('[data-det-confirm-sess]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.detConfirmSess;
          appState.sessions = appState.sessions.filter((s) => s.id !== id);
          confirmCancelSessionId = null;
          if (persist()) {
            showToast('أُلغيت المراجعة وعاد الحزب إلى الوِرد');
            renderDetailSheet();
            renderCurrentPage();
          }
        });
      });
      body.querySelectorAll('[data-det-ask-th]').forEach((btn) => {
        btn.addEventListener('click', () => {
          confirmDeleteThumunId = btn.dataset.detAskTh;
          confirmCancelSessionId = null;
          renderDetailSheet();
        });
      });
      body.querySelectorAll('[data-det-confirm-th]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.detConfirmTh;
          appState.weakThumuns = appState.weakThumuns.filter((t) => t.id !== id);
          confirmDeleteThumunId = null;
          if (persist()) {
            showToast('حُذف الثمن من قائمة الأثمان الضعيفة');
            renderDetailSheet();
            renderCurrentPage();
          }
        });
      });
      body.querySelectorAll('[data-det-cancel-inline]').forEach((btn) => {
        btn.addEventListener('click', () => {
          confirmCancelSessionId = null;
          confirmDeleteThumunId = null;
          renderDetailSheet();
        });
      });
    }

    document.getElementById('hizbNoteForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('hizbNoteInput').value;
      if (val.trim()) appState.hizbNotes[String(h.num)] = val;
      else delete appState.hizbNotes[String(h.num)];
      if (persist()) {
        showToast('حُفظت ملاحظات الحزب ' + h.num);
        renderCurrentPage();
      }
    });

    body.querySelectorAll('[data-upd-th-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const th = appState.weakThumuns.find((t) => t.id === btn.dataset.updThId);
        if (!th) return;
        th.status = Number(btn.dataset.updThStatus);
        if (persist()) {
          renderDetailSheet();
          renderCurrentPage();
        }
      });
    });

    body.querySelectorAll('[data-new-th-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inputEl = document.getElementById('newThumunHead');
        if (inputEl) detailCtx.newThumunHead = inputEl.value;
        detailCtx.newThumunStatus = Number(btn.dataset.newThStatus);
        detailCtx.thumunError = '';
        renderDetailSheet();
      });
    });

    document.getElementById('addThumunForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const inputEl = document.getElementById('newThumunHead');
      const head = (inputEl ? inputEl.value : '').trim();
      if (!head) {
        detailCtx.thumunError = 'يرجى كتابة رأس الثمن قبل الإضافة.';
        renderDetailSheet();
        return;
      }
      appState.weakThumuns.push({
        id: genId('th'),
        hizb: h.num,
        head,
        status: detailCtx.newThumunStatus || 1,
        createdAt: L.getTodayStr()
      });
      detailCtx.newThumunHead = '';
      detailCtx.newThumunStatus = 1;
      detailCtx.thumunError = '';
      if (persist()) {
        showToast('أُضيف الثمن الضعيف إلى الحزب ' + h.num);
        renderDetailSheet();
        renderCurrentPage();
      }
    });
  }

  // =========================================================================
  // INITIALIZATION
  // =========================================================================
  function initDataAndRender() {
    const loaded = S.loadState();
    appState = loaded.state;
    loadError = loaded.error;
    lastSavedState = loadError ? null : cloneState(appState);
    setStorageError(loadError);
    renderCurrentPage();
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Silent fallback when running from file:// or restricted hosts
      });
    }
  }

  function bindSheetSwipe(backdropId, closeFn) {
    const backdrop = document.getElementById(backdropId);
    if (!backdrop) return;
    const sheet = backdrop.querySelector('.sheet');
    const handle = backdrop.querySelector('.sheet-handle');
    const header = backdrop.querySelector('.sheet-header');
    if (!sheet) return;
    let startY = null;
    let deltaY = 0;
    function onStart(e) {
      startY = e.touches ? e.touches[0].clientY : e.clientY;
      deltaY = 0;
      sheet.style.transition = 'none';
    }
    function onMove(e) {
      if (startY === null) return;
      const y = e.touches ? e.touches[0].clientY : e.clientY;
      deltaY = Math.max(0, y - startY);
      sheet.style.transform = 'translateY(' + deltaY + 'px)';
      if (e.cancelable) e.preventDefault();
    }
    function onEnd() {
      if (startY === null) return;
      sheet.style.transition = 'transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)';
      sheet.style.transform = '';
      const shouldClose = deltaY > 90;
      startY = null;
      deltaY = 0;
      if (shouldClose) closeFn();
    }
    [handle, header].forEach((el) => {
      if (!el) return;
      el.classList.add('sheet-drag-zone');
      el.addEventListener('touchstart', onStart, { passive: true });
      el.addEventListener('touchmove', onMove, { passive: false });
      el.addEventListener('touchend', onEnd);
      el.addEventListener('touchcancel', onEnd);
      el.addEventListener('pointerdown', onStart);
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onEnd);
      el.addEventListener('pointercancel', onEnd);
    });
  }

  function bindGlobalListeners() {
    // Theme toggle buttons
    document.querySelectorAll('[data-theme-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = S.saveTheme(btn.dataset.themeSet);
        applyTheme(chosen);
      });
    });

    // Bottom navigation
    document.querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchPage(btn.dataset.page);
      });
    });

    // Close modals
    document.getElementById('closeLogSheetBtn').addEventListener('click', closeLogSheet);
    document.getElementById('closeDetailSheetBtn').addEventListener('click', closeDetailSheet);
    document.getElementById('logSheetBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'logSheetBackdrop') closeLogSheet();
    });
    document.getElementById('detailSheetBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'detailSheetBackdrop') closeDetailSheet();
    });
    bindSheetSwipe('logSheetBackdrop', closeLogSheet);
    bindSheetSwipe('detailSheetBackdrop', closeDetailSheet);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (logCtx) closeLogSheet();
        else if (detailCtx) closeDetailSheet();
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    applyTheme(S.loadTheme()); // Always defaults to Light unless user chose Dark!
    bindGlobalListeners();
    initDataAndRender();
    registerServiceWorker();
  });
})();
