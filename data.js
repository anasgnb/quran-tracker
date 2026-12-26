/* ==========================================================================
   data.js — Static reference data (Warsh 60 Ahzab, Hadiths, Asbahani series)
   ZERO page numbers, ZERO verse numbers, ZERO fake user review records.
   ========================================================================== */
(function (global) {
  'use strict';

  const DEFAULT_PLAYLIST_URL =
    'https://youtube.com/playlist?list=PL-g4Ar10U3DG8G7qIqoz00wHYRRKhelna&si=MpL0vpW0Jtttwfv2';

  const DEFAULT_RAMADAN_DATE = '2027-02-08';

  // Exact 60 Ahzab (Warsh) — number, head, surah ONLY
  const AHZAB = [
    { num: 1, head: 'البسملة', surah: 'الفاتحة' },
    { num: 2, head: 'وإذا لقوا', surah: 'البقرة' },
    { num: 3, head: 'سيقول السفهاء', surah: 'البقرة' },
    { num: 4, head: 'واذكروا الله', surah: 'البقرة' },
    { num: 5, head: 'تلك الرسل', surah: 'البقرة' },
    { num: 6, head: 'قل أؤنبئكم', surah: 'آل عمران' },
    { num: 7, head: 'لن تنالوا', surah: 'آل عمران' },
    { num: 8, head: 'يستبشرون', surah: 'آل عمران' },
    { num: 9, head: 'والمحصنات', surah: 'النساء' },
    { num: 10, head: 'الله', surah: 'النساء' },
    { num: 11, head: 'لا يحب', surah: 'النساء' },
    { num: 12, head: 'قال رجلان', surah: 'المائدة' },
    { num: 13, head: 'لتجدن', surah: 'المائدة' },
    { num: 14, head: 'إنما يستجيب', surah: 'الأنعام' },
    { num: 15, head: 'ولو أننا نزلنا', surah: 'الأنعام' },
    { num: 16, head: 'فما كان دعواهم', surah: 'الأعراف' },
    { num: 17, head: 'قال الملأ', surah: 'الأعراف' },
    { num: 18, head: 'وإذ نتقنا', surah: 'الأعراف' },
    { num: 19, head: 'واعلموا', surah: 'الأنفال' },
    { num: 20, head: 'يا أيها الذين آمنوا إن كثيرا', surah: 'التوبة' },
    { num: 21, head: 'إنما السبيل', surah: 'التوبة' },
    { num: 22, head: 'للذين أحسنوا', surah: 'يونس' },
    { num: 23, head: 'وما من دابة', surah: 'هود' },
    { num: 24, head: 'وإلى مدين', surah: 'هود' },
    { num: 25, head: 'وما أبرئ نفسي', surah: 'يوسف' },
    { num: 26, head: 'أفمن يعلم', surah: 'الرعد' },
    { num: 27, head: 'الر', surah: 'الحجر' },
    { num: 28, head: 'وقال الله لا تتخذوا', surah: 'النحل' },
    { num: 29, head: 'سبحان', surah: 'الإسراء' },
    { num: 30, head: 'أولم يروا', surah: 'الإسراء' },
    { num: 31, head: 'قال ألم', surah: 'الكهف' },
    { num: 32, head: 'طه', surah: 'طه' },
    { num: 33, head: 'اقترب للناس', surah: 'الأنبياء' },
    { num: 34, head: 'يا أيها الناس', surah: 'الحج' },
    { num: 35, head: 'قد أفلح', surah: 'المؤمنون' },
    { num: 36, head: 'يا أيها الذين آمنوا لا تتبعوا', surah: 'النور' },
    { num: 37, head: 'وقال الذين لا يرجون', surah: 'الفرقان' },
    { num: 38, head: 'قالوا أنؤمن', surah: 'الشعراء' },
    { num: 39, head: 'فما كان جواب قومه', surah: 'النمل' },
    { num: 40, head: 'ولقد وصلنا', surah: 'القصص' },
    { num: 41, head: 'ولا تجادلوا', surah: 'العنكبوت' },
    { num: 42, head: 'ومن يسلم', surah: 'لقمان' },
    { num: 43, head: 'ومن يقنت', surah: 'الأحزاب' },
    { num: 44, head: 'قل من يرزقكم', surah: 'سبأ' },
    { num: 45, head: 'وما أنزلنا', surah: 'يس' },
    { num: 46, head: 'فنبذناه', surah: 'الصافات' },
    { num: 47, head: 'فمن أظلم', surah: 'الزمر' },
    { num: 48, head: 'ويا قوم', surah: 'غافر' },
    { num: 49, head: 'إليه يرد', surah: 'فصلت' },
    { num: 50, head: 'قل أولو جئتكم', surah: 'الزخرف' },
    { num: 51, head: 'حم', surah: 'الأحقاف' },
    { num: 52, head: 'لقد رضي', surah: 'الفتح' },
    { num: 53, head: 'قال فما خطبكم', surah: 'الذاريات' },
    { num: 54, head: 'الرحمن', surah: 'الرحمن' },
    { num: 55, head: 'قد سمع', surah: 'المجادلة' },
    { num: 56, head: 'يسبح لله', surah: 'الجمعة' },
    { num: 57, head: 'تبارك', surah: 'الملك' },
    { num: 58, head: 'قل أوحي', surah: 'الجن' },
    { num: 59, head: 'عم', surah: 'النبأ' },
    { num: 60, head: 'سبح', surah: 'الأعلى' }
  ];

  // Five daily rotating motivational hadiths
  const HADITHS = [
    'خيركم من تعلّم القرآن وعلّمه',
    'الماهر بالقرآن مع السفرة الكرام البررة',
    'اقرؤوا القرآن فإنه يأتي يوم القيامة شفيعًا لأصحابه',
    'يُقال لصاحب القرآن: اقرأ وارقَ ورتّل',
    'أهل القرآن هم أهل الله وخاصته'
  ];

  // 15 episodes of «شرح المنظومة الأصبهانية» (all unstudied initially)
  const INITIAL_ASBAHANI_EPISODES = [
    { number: 1, title: 'الدرس 01: المقدمة' },
    { number: 2, title: 'الدرس 02: باب البسملة والمد والقصر' },
    { number: 3, title: 'الدرس 03: باب هاء الكناية' },
    { number: 4, title: 'الدرس 04: باب الهمزتان من كلمة واحدة' },
    { number: 5, title: 'الدرس 05: باب الهمزتان من كلمتين' },
    { number: 6, title: 'الدرس 06: باب الهمز المفرد / الجزء الأول' },
    { number: 7, title: 'الدرس 07: باب الهمز المفرد / الجزء الثاني' },
    { number: 8, title: 'الدرس 08: باب النقل' },
    { number: 9, title: 'الدرس 09: باب الإظهار والإدغام' },
    { number: 10, title: 'الدرس 10: باب النون الساكنة والتنوين قبل اللام والراء' },
    { number: 11, title: 'الدرس 11: باب الفتح والإمالة وبين اللفظين' },
    { number: 12, title: 'الدرس 12: باب اللامات والراءات' },
    { number: 13, title: 'الدرس 13: القول في ياءات الإضافة' },
    { number: 14, title: 'الدرس 14: القول في ياءات الزوائد' },
    { number: 15, title: 'الدرس 15 والأخير: الخاتمة' }
  ];

  const RATINGS = {
    0: { label: 'لم يُراجَع', badgeClass: 'badge-rate-0' },
    1: { label: 'يحتاج تكرارًا', badgeClass: 'badge-rate-1' },
    2: { label: 'جيّد', badgeClass: 'badge-rate-2' },
    3: { label: 'متقن', badgeClass: 'badge-rate-3' }
  };

  // Weak thumuns: THREE states ONLY (no "good" state)
  const THUMUN_STATES = {
    1: { label: 'يحتاج تثبيتًا', badgeClass: 'badge-th-1' },
    2: { label: 'تعثّر أحيانًا', badgeClass: 'badge-th-2' },
    3: { label: 'أخطاء كثيرة', badgeClass: 'badge-th-3' }
  };

  const ARABIC_DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const ARABIC_MONTHS = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
  ];

  global.QRTData = {
    DEFAULT_PLAYLIST_URL,
    DEFAULT_RAMADAN_DATE,
    AHZAB,
    HADITHS,
    INITIAL_ASBAHANI_EPISODES,
    RATINGS,
    THUMUN_STATES,
    ARABIC_DAYS,
    ARABIC_MONTHS
  };
})(window);
