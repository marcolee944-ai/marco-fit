(() => {
  'use strict';

  const DATA = window.FIT_DATA;
  const ANAT = window.ANATOMY_SVG;
  const KEYS = {
    snapshot: 'marco_fit_snapshot_v4',
    auth: 'marco_fit_auth_v1',
    // Legacy v2/v3 keys (read-only migration fallback)
    body: 'marco_fit_body_v2',
    goal: 'marco_fit_goal_v2',
    workouts: 'marco_fit_workouts_v2',
    remarks: 'marco_fit_remarks_v2',
    draft: 'marco_fit_draft_v2',
    restPref: 'marco_fit_rest_pref_v2',
    theme: 'marco_fit_theme_v3'
  };

  const SERIES_META = {
    weight: { label: '體重', unit: 'kg', color: '#3B82F6', digits: 1 },
    smm: { label: '骨骼肌', unit: 'kg', color: '#00D1C1', digits: 1 },
    pbf: { label: '體脂率', unit: '%', color: '#FF6B4A', digits: 1 },
    mf: { label: '肌肉脂肪比 (M:F)', unit: 'x', color: '#A855F7', digits: 2 },
    visceral: { label: '內臟脂肪等級', unit: '級', color: '#F59E0B', digits: 0, isBar: true },
    bmr: { label: '基礎代謝 (BMR)', unit: 'kcal', color: '#6366F1', digits: 0 },
    score: { label: '綜合評分', unit: '分', color: '#10B981', digits: 0 }
  };

  const state = {
    tab: 'home',
    bodyRecords: [],
    goal: { ...DATA.MARCO_DEFAULT_GOAL },
    workouts: [],
    dayRemarks: {},

    // Home heatmap
    heatMetric: 'sets',
    heatDays: 14, // 7 | 14 | 30 | 'all'
    selectedMuscleId: null,

    // Calendar
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),
    selectedDate: getTodayISO(),

    // Active Workout Focus Sheet
    activeWorkout: null,
    elapsedTimer: null,
    restPresetSec: 90,
    restEndsAt: null,
    restTimer: null,

    // Exercise Picker & Inline Explorer
    pickerMode: 'add',
    pickerSrc: 'all',
    pickerCat: 'all',
    pickerEquip: 'all',
    pickerMuscle: null,
    pickerSearch: '',
    pickerLimit: 40,
    inlineSrc: 'all',
    inlineCat: 'all',
    inlineEquip: 'all',
    inlineSearch: '',
    inlineLimit: 40,
    freeDb: [],
    freeDbLoaded: false,
    freeDbLoading: false,
    infoEx: null,

    // Body tab
    bodySeries: 'weight',
    segBodyMode: 'muscle',
    tdeeMult: 1.375,
    currentPhoto: null,
    bodyFormToken: 0,
    theme: 'light',
    userProfile: null
  };

  function applyTheme(theme) {
    state.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', state.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', state.theme === 'dark' ? '#0A0D12' : '#1B365D');
    const lbl = $('themeToggleLabel');
    if (lbl) lbl.textContent = state.theme === 'dark' ? '白光 Navy' : '黑夜模式';
    try { localStorage.setItem(KEYS.theme, state.theme); } catch { /* ignore */ }
  }

  const $ = (id) => document.getElementById(id);

  // ---------- Utility & Security Helpers ----------
  function getTodayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function daysAgoISO(n) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function isISODate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  function isSafeHttpUrl(s) {
    return typeof s === 'string' && /^https?:\/\/[^\s<>"]+$/i.test(s.trim());
  }

  function numOrNull(v) {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function clampNum(v, min, max) {
    const n = numOrNull(v);
    return n !== null && n >= min && n <= max ? n : null;
  }

  function fmt(v, d = 1) {
    return v === null || v === undefined || !Number.isFinite(v) ? '--' : v.toFixed(d);
  }

  function escapeHTML(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function csvCell(val) {
    let s = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  function calcE1RM(kg, reps) {
    const w = Number(kg) || 0, r = Number(reps) || 0;
    if (w <= 0 || r <= 0) return 0;
    return r === 1 ? w : w * (1 + r / 30);
  }

  function getBFM(r) {
    if (r.bfm !== null && r.bfm !== undefined) return r.bfm;
    return r.weight && r.pbf !== null ? (r.weight * r.pbf) / 100 : null;
  }

  function getMuscleMeta(id) {
    return DATA.MUSCLE_GROUPS.find((m) => m.id === id);
  }

  function getMuscleName(id) {
    return getMuscleMeta(id)?.name || id;
  }

  function setAlert(id, msg) {
    const el = $(id);
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ''; }
    else { el.textContent = msg; el.hidden = false; }
  }

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { el.hidden = true; }, 2600);
  }

  function playBeep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.value = 880;
      g.gain.value = 0.12;
      osc.connect(g); g.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.22);
    } catch { /* ignore */ }
  }

  function compressImageToDataUrl(file, maxW = 900, quality = 0.68) {
    return new Promise((resolve, reject) => {
      if (file.size > 15 * 1024 * 1024) return reject(new Error('圖片超過 15MB 上限'));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('無法讀取相片'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('無效的圖片格式'));
        img.onload = () => {
          const scale = Math.min(1, maxW / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------- Strict Schema Sanitization (SEC-01 & STORE-01) ----------
  const VALID_MUSCLE_IDS = new Set(DATA.MUSCLE_GROUPS.map((m) => m.id));
  const VALID_CATS = new Set(Object.keys(DATA.CATEGORY_META));

  function sanitizeSegObj(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const cleanNum = (v) => {
      const n = clampNum(v, 0, 150);
      return n !== null ? n : null;
    };
    const out = {
      leftArm: cleanNum(obj.leftArm),
      rightArm: cleanNum(obj.rightArm),
      trunk: cleanNum(obj.trunk),
      leftLeg: cleanNum(obj.leftLeg),
      rightLeg: cleanNum(obj.rightLeg)
    };
    return Object.values(out).some((v) => v !== null) ? out : null;
  }

  function sanitizeBodyRecord(r, idx = 0) {
    if (!r || typeof r !== 'object') return null;
    const date = isISODate(r.date) ? r.date : null;
    const weight = clampNum(r.weight, 20, 300);
    if (!date || weight === null) return null;

    let pbf = clampNum(r.pbf, 2, 70);
    let bfm = clampNum(r.bfm, 0.5, 180);
    // BODY-02: Enforce physical consistency (bfm < weight, smm < weight, lbm > 0)
    if (bfm !== null && bfm >= weight) bfm = null;
    if (bfm === null && pbf !== null) bfm = Number(((weight * pbf) / 100).toFixed(1));
    if (pbf === null && bfm !== null) {
      const derivedPbf = Number(((bfm / weight) * 100).toFixed(1));
      pbf = derivedPbf >= 2 && derivedPbf <= 70 ? derivedPbf : null;
    }
    let smm = clampNum(r.smm, 5, 150);
    if (smm !== null && smm >= weight) smm = null;
    let lbm = clampNum(r.lbm, 15, 200);
    if (lbm !== null && lbm > weight) lbm = null;
    if (lbm === null && bfm !== null && weight - bfm >= 15) lbm = Number((weight - bfm).toFixed(1));

    const safePhoto = typeof r.photoDataUrl === 'string' && /^data:image\/(jpeg|png|webp);base64,/i.test(r.photoDataUrl)
      ? r.photoDataUrl : null;

    return {
      id: typeof r.id === 'string' && r.id.trim() ? r.id.slice(0, 64) : `body_${Date.now()}_${idx}`,
      date,
      weight,
      smm,
      pbf,
      bfm,
      lbm,
      bmi: clampNum(r.bmi, 10, 65),
      whr: clampNum(r.whr, 0.5, 1.5),
      visceral: clampNum(r.visceral, 1, 30),
      bmr: clampNum(r.bmr, 500, 5000),
      score: clampNum(r.score, 1, 120),
      water: clampNum(r.water, 10, 120),
      protein: clampNum(r.protein, 2, 40),
      minerals: clampNum(r.minerals, 0.5, 15),
      metabolicAge: clampNum(r.metabolicAge, 10, 100),
      segFat: sanitizeSegObj(r.segFat),
      segMuscle: sanitizeSegObj(r.segMuscle),
      reportLink: isSafeHttpUrl(r.reportLink) ? r.reportLink.trim().slice(0, 500) : '',
      note: typeof r.note === 'string' ? r.note.trim().slice(0, 200) : '',
      photoDataUrl: safePhoto
    };
  }

  function sanitizeWorkout(w, idx = 0) {
    if (!w || typeof w !== 'object') return null;
    if (!isISODate(w.date) || !Array.isArray(w.exercises)) return null;

    const exercises = [];
    for (const ex of w.exercises) {
      if (!ex || typeof ex !== 'object' || !Array.isArray(ex.sets)) continue;
      const isCardio = Boolean(ex.isCardio) || ex.category === 'cardio';
      const sets = [];
      for (const s of ex.sets) {
        if (!s || typeof s !== 'object') continue;
        const type = ['N', 'W', 'F'].includes(s.type) ? s.type : 'N';
        if (isCardio) {
          const durationMin = clampNum(s.durationMin ?? s.kg, 1, 600);
          if (durationMin !== null) sets.push({ type, durationMin: Math.round(durationMin), kg: 0, reps: 1, done: Boolean(s.done) });
        } else {
          const kg = clampNum(s.kg, 0, 1000);
          const reps = clampNum(s.reps, 1, 500);
          if (kg !== null && reps !== null) sets.push({ type, kg, reps: Math.round(reps), done: Boolean(s.done) });
        }
      }
      if (!sets.length) continue;
      const primary = Array.isArray(ex.primary) ? ex.primary.filter((m) => VALID_MUSCLE_IDS.has(m)) : [];
      const secondary = Array.isArray(ex.secondary) ? ex.secondary.filter((m) => VALID_MUSCLE_IDS.has(m)) : [];
      exercises.push({
        exId: typeof ex.exId === 'string' && ex.exId.trim() ? ex.exId.slice(0, 80) : `ex_${idx}_${exercises.length}`,
        name: typeof ex.name === 'string' ? ex.name.trim().slice(0, 120) : '未命名動作',
        brand: typeof ex.brand === 'string' ? ex.brand.trim().slice(0, 40) : '',
        category: VALID_CATS.has(ex.category) ? ex.category : (isCardio ? 'cardio' : 'chest'),
        primary,
        secondary,
        isCardio,
        sets
      });
    }
    if (!exercises.length) return null;

    const createdAt = clampNum(w.createdAt, 1, 9e15) ?? (idx + 1);
    return {
      id: typeof w.id === 'string' && w.id.trim() ? w.id.slice(0, 64) : `wk_${Date.now()}_${idx}`,
      date: w.date,
      createdAt,
      title: typeof w.title === 'string' && w.title.trim() ? w.title.trim().slice(0, 80) : '富豪花園重訓',
      remark: typeof w.remark === 'string' ? w.remark.trim().slice(0, 200) : '',
      durationMin: clampNum(w.durationMin, 1, 600) ?? 45,
      exercises
    };
  }

  function sanitizeGoal(g) {
    if (!g || typeof g !== 'object') return { ...DATA.MARCO_DEFAULT_GOAL };
    return {
      weight: clampNum(g.weight, 30, 250) ?? DATA.MARCO_DEFAULT_GOAL.weight,
      pbf: clampNum(g.pbf, 4, 55) ?? DATA.MARCO_DEFAULT_GOAL.pbf,
      smm: clampNum(g.smm, 10, 120) ?? DATA.MARCO_DEFAULT_GOAL.smm
    };
  }

  function sanitizeRemarks(obj) {
    const out = {};
    if (!obj || typeof obj !== 'object') return out;
    for (const [k, v] of Object.entries(obj)) {
      if (isISODate(k) && typeof v === 'string' && v.trim()) {
        out[k] = v.trim().slice(0, 200);
      }
    }
    return out;
  }

  // ---------- Single-Key Atomic Storage (STORE-01) ----------
  function safeWriteKey(key, val) {
    const serialized = JSON.stringify(val);
    localStorage.setItem(key, serialized);
  }

  function compareWorkoutsOrder(a, b) {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
  }

  function commitSnapshot({ bodyRecords = state.bodyRecords, workouts = state.workouts, goal = state.goal, dayRemarks = state.dayRemarks } = {}) {
    const sortedBody = [...bodyRecords].sort((a, b) => a.date.localeCompare(b.date));
    const sortedWorkouts = [...workouts].sort(compareWorkoutsOrder);
    const snap = { version: 4, updatedAt: Date.now(), bodyRecords: sortedBody, workouts: sortedWorkouts, goal, dayRemarks };
    safeWriteKey(KEYS.snapshot, snap); // Single atomic localStorage write; throws BEFORE mutating state
    state.bodyRecords = sortedBody;
    state.workouts = sortedWorkouts;
    state.goal = goal;
    state.dayRemarks = dayRemarks;
  }

  function loadState() {
    let loadedSnap = null;
    try {
      const rawSnap = localStorage.getItem(KEYS.snapshot);
      if (rawSnap) loadedSnap = JSON.parse(rawSnap);
    } catch { loadedSnap = null; }

    if (loadedSnap && typeof loadedSnap === 'object') {
      state.bodyRecords = Array.isArray(loadedSnap.bodyRecords) ? loadedSnap.bodyRecords.map(sanitizeBodyRecord).filter(Boolean) : [];
      state.workouts = Array.isArray(loadedSnap.workouts) ? loadedSnap.workouts.map(sanitizeWorkout).filter(Boolean) : [];
      state.goal = sanitizeGoal(loadedSnap.goal);
      state.dayRemarks = sanitizeRemarks(loadedSnap.dayRemarks);
    } else {
      // One-time read-only migration from legacy v2/v3 split keys
      try {
        const rawBody = JSON.parse(localStorage.getItem(KEYS.body) || '[]');
        state.bodyRecords = Array.isArray(rawBody) ? rawBody.map(sanitizeBodyRecord).filter(Boolean) : [];
      } catch { state.bodyRecords = []; }
      try { state.goal = sanitizeGoal(JSON.parse(localStorage.getItem(KEYS.goal) || 'null')); }
      catch { state.goal = { ...DATA.MARCO_DEFAULT_GOAL }; }
      try {
        const rawW = JSON.parse(localStorage.getItem(KEYS.workouts) || '[]');
        state.workouts = Array.isArray(rawW) ? rawW.map(sanitizeWorkout).filter(Boolean) : [];
      } catch { state.workouts = []; }
      try { state.dayRemarks = sanitizeRemarks(JSON.parse(localStorage.getItem(KEYS.remarks) || '{}')); }
      catch { state.dayRemarks = {}; }
    }

    if (!state.bodyRecords.length && DATA.MARCO_BASELINE_HOWBODY) {
      state.bodyRecords = [structuredClone(DATA.MARCO_BASELINE_HOWBODY)];
      try { commitSnapshot(); } catch { /* ignore */ }
    } else if (DATA.MARCO_BASELINE_HOWBODY) {
      // Auto-hydrate extended HOWBODY fields for Marco's baseline if saved by an earlier schema version
      const base = DATA.MARCO_BASELINE_HOWBODY;
      let patched = false;
      state.bodyRecords.forEach((rec) => {
        if (rec.id === base.id) {
          ['lbm', 'water', 'protein', 'minerals', 'metabolicAge'].forEach((k) => {
            if (rec[k] === null || rec[k] === undefined) { rec[k] = base[k]; patched = true; }
          });
        }
      });
      if (patched || !loadedSnap) { try { commitSnapshot(); } catch { /* ignore */ } }
    } else if (!loadedSnap) {
      try { commitSnapshot(); } catch { /* ignore */ }
    }

    try {
      const pref = Number(localStorage.getItem(KEYS.restPref));
      if ([60, 90, 120].includes(pref)) state.restPresetSec = pref;
    } catch { /* ignore */ }

    try {
      const savedTheme = localStorage.getItem(KEYS.theme);
      applyTheme(savedTheme === 'dark' ? 'dark' : 'light');
    } catch { applyTheme('light'); }

    // Restore persisted workout draft & rest timer (WORK-01)
    try {
      const d = JSON.parse(localStorage.getItem(KEYS.draft) || 'null');
      if (d && typeof d === 'object' && Array.isArray(d.exercises)) {
        state.activeWorkout = d;
        $('btnResumeBanner').hidden = false;
        startElapsedClock();
        if (d.restEndsAt && Number(d.restEndsAt) > Date.now()) {
          state.restEndsAt = Number(d.restEndsAt);
          syncRestPresetButtons();
          $('restTimerBar').hidden = false;
          tickRestTimer();
          clearInterval(state.restTimer);
          state.restTimer = setInterval(tickRestTimer, 500);
        }
      } else {
        state.activeWorkout = null;
        $('btnResumeBanner').hidden = true;
      }
    } catch { state.activeWorkout = null; }

    sortAll();
  }

  function sortAll() {
    state.bodyRecords.sort((a, b) => a.date.localeCompare(b.date));
    state.workouts.sort(compareWorkoutsOrder);
  }

  function persistDraft() {
    try {
      if (state.activeWorkout) {
        state.activeWorkout.rev = Date.now();
        state.activeWorkout.restEndsAt = state.restEndsAt || null;
        safeWriteKey(KEYS.draft, state.activeWorkout);
      } else {
        localStorage.removeItem(KEYS.draft);
      }
      state.draftSaveError = false;
    } catch {
      state.draftSaveError = true;
      setAlert('activeWorkoutAlert', '⚠️ 儲存空間不足，目前訓練草稿尚未寫入本機，請勿關閉分頁並盡快完成或先匯出備份。');
    }
  }

  function saveBodyChecked(nextRecords) { commitSnapshot({ bodyRecords: nextRecords }); }
  function saveWorkoutsChecked(nextWorkouts) { commitSnapshot({ workouts: nextWorkouts }); }
  function saveGoalChecked(nextGoal) { commitSnapshot({ goal: nextGoal }); }
  function saveRemarksChecked(nextRemarks) { commitSnapshot({ dayRemarks: nextRemarks }); }

  // ---------- Navigation ----------
  function switchTab(tabId) {
    state.tab = tabId;
    document.querySelectorAll('.bnav-btn').forEach((b) => {
      const on = b.dataset.tab === tabId;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    document.querySelectorAll('.screen').forEach((s) => {
      s.hidden = s.id !== `tab-${tabId}`;
    });
    if (tabId === 'home') renderHome();
    if (tabId === 'workout') renderWorkoutScreen();
    if (tabId === 'history') renderHistoryScreen();
    if (tabId === 'body') renderBodyScreen();
    if (tabId === 'profile') renderProfileScreen();
  }

  // ---------- Analytics Engine ----------
  function getWorkoutStats(w) {
    let sets = 0, vol = 0, cardioMin = 0;
    for (const ex of w.exercises || []) {
      for (const s of ex.sets || []) {
        sets++;
        if (ex.isCardio) cardioMin += Number(s.durationMin ?? s.kg) || 0;
        else vol += (Number(s.kg) || 0) * (Number(s.reps) || 0);
      }
    }
    return { sets, vol, cardioMin };
  }

  function computeMuscleMap(days, metric) {
    const out = {};
    DATA.MUSCLE_GROUPS.forEach((m) => { out[m.id] = 0; });
    const todayISO = getTodayISO();
    const startISO = days === 'all' ? null : daysAgoISO(Number(days) - 1);

    for (const w of state.workouts) {
      if (startISO && (w.date < startISO || w.date > todayISO)) continue;
      for (const ex of w.exercises || []) {
        const sets = ex.sets || [];
        if (!sets.length) continue;
        if (metric === 'volume' && ex.isCardio) continue;
        const val = metric === 'volume'
          ? sets.reduce((sum, s) => sum + (Number(s.kg) || 0) * (Number(s.reps) || 0), 0)
          : sets.length;
        (ex.primary || []).forEach((m) => { if (out[m] !== undefined) out[m] += val; });
        (ex.secondary || []).forEach((m) => { if (out[m] !== undefined) out[m] += val * 0.5; });
      }
    }
    return out;
  }

  function getPeriodTargetMap(days) {
    const weeks = days === 'all' ? 4 : Math.max(1, Number(days) / 7);
    const map = {};
    DATA.MUSCLE_GROUPS.forEach((m) => { map[m.id] = m.weeklyTarget * weeks; });
    return map;
  }

  function isStrictlyBeforeWorkout(a, refDate, refCreatedAt) {
    if (a.date < refDate) return true;
    if (a.date > refDate) return false;
    if (refCreatedAt == null) return false;
    return (Number(a.createdAt) || 0) < refCreatedAt;
  }

  function getLastExerciseLog(exId, beforeDate = null, excludeWorkoutId = null, beforeCreatedAt = null) {
    for (let i = state.workouts.length - 1; i >= 0; i--) {
      const w = state.workouts[i];
      if (excludeWorkoutId && w.id === excludeWorkoutId) continue;
      if (beforeDate && !isStrictlyBeforeWorkout(w, beforeDate, beforeCreatedAt)) continue;
      const matched = (w.exercises || []).filter((e) => e.exId === exId);
      if (matched.length) {
        const mergedSets = matched.flatMap((e) => e.sets || []);
        if (mergedSets.length) return { date: w.date, sets: mergedSets };
      }
    }
    return null;
  }

  function countWorkoutPRs(workout) {
    let prs = 0;
    const byEx = new Map();
    for (const ex of workout.exercises || []) {
      if (ex.isCardio) continue;
      const best = Math.max(0, ...(ex.sets || []).map((s) => calcE1RM(s.kg, s.reps)));
      if (best > (byEx.get(ex.exId) || 0)) byEx.set(ex.exId, best);
    }
    for (const [exId, curBest] of byEx.entries()) {
      if (curBest <= 0) continue;
      let prevBest = 0;
      for (const older of state.workouts) {
        if (older.id === workout.id) continue;
        if (!isStrictlyBeforeWorkout(older, workout.date, Number(workout.createdAt) || 0)) continue;
        for (const f of (older.exercises || []).filter((e) => e.exId === exId)) {
          prevBest = Math.max(prevBest, ...(f.sets || []).map((s) => calcE1RM(s.kg, s.reps)));
        }
      }
      if (prevBest > 0 && curBest > prevBest) prs++;
    }
    return prs;
  }

  // ---------- SCREEN 1: HOME ----------
  function renderHome() {
    renderWeekStrip();
    renderHomeGoalCard();
    renderHomeHeatmap();
    $('homeOnboardingCard').hidden = state.workouts.length > 0;
  }

  function renderWeekStrip() {
    const today = new Date();
    const dow = today.getDay();
    const monday = new Date(today);
    monday.setDate(today.getDate() + (dow === 0 ? -6 : 1 - dow));
    const todayISO = getTodayISO();
    const labels = ['一', '二', '三', '四', '五', '六', '日'];
    const workoutDates = new Set(state.workouts.map((w) => w.date));

    let count = 0;
    const html = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const done = workoutDates.has(iso);
      if (done) count++;
      html.push(`
        <div class="wday ${done ? 'done' : ''} ${iso === todayISO ? 'today' : ''}">
          <span>${labels[i]}</span>
          <div class="wday-dot">${done ? '✓' : d.getDate()}</div>
        </div>
      `);
    }
    $('weekStrip').innerHTML = html.join('');
    $('weekCountBadge').textContent = `${count} / 4 次`;
  }

  function renderHomeGoalCard() {
    const latest = state.bodyRecords[state.bodyRecords.length - 1];
    if (!latest) {
      $('homeWeightVal').textContent = '--';
      $('homeSmmPill').textContent = '骨骼肌 -- kg';
      $('homeGoalText').textContent = '請新增體測紀錄';
      $('homeGoalBar').style.width = '0%';
      return;
    }
    $('homeWeightVal').textContent = fmt(latest.weight);
    $('homeSmmPill').textContent = `骨骼肌 ${fmt(latest.smm)} kg`;
    const target = state.goal.weight || latest.weight;
    const diff = latest.weight - target;
    $('homeGoalText').textContent = diff > 0
      ? `目標 ${target.toFixed(1)} kg (-${diff.toFixed(1)} kg)`
      : `已達目標 ${target.toFixed(1)} kg`;

    const baselineW = state.bodyRecords[0]?.weight || latest.weight;
    const totalToLose = Math.max(0.5, baselineW - target);
    const lost = Math.max(0, baselineW - latest.weight);
    const pct = Math.min(100, Math.max(6, (lost / totalToLose) * 100));
    $('homeGoalBar').style.width = `${pct.toFixed(0)}%`;
  }

  function renderHomeHeatmap() {
    const stats = computeMuscleMap(state.heatDays, state.heatMetric);
    const targets = getPeriodTargetMap(state.heatDays);
    ANAT.renderAnatomicalSvg($('svgAnterior'), 'front', stats, state.heatMetric, state.selectedMuscleId, getMuscleName, targets);
    ANAT.renderAnatomicalSvg($('svgPosterior'), 'back', stats, state.heatMetric, state.selectedMuscleId, getMuscleName, targets);

    const ranked = DATA.MUSCLE_GROUPS.map((m) => ({ ...m, val: stats[m.id] || 0, target: targets[m.id] }))
      .sort((a, b) => b.val - a.val);

    const fmtVal = (v) => state.heatMetric === 'volume'
      ? (v >= 1000 ? `${(v / 1000).toFixed(1)}t` : `${Math.round(v)}kg`)
      : `${v.toFixed(1).replace(/\.0$/, '')}組`;

    const freq = ranked.filter((m) => m.val > 0).slice(0, 5);
    const neglected = ranked.filter((m) => state.heatMetric === 'sets' ? m.val < m.target * 0.35 : m.val <= 200);

    $('homeFrequentList').innerHTML = freq.length
      ? freq.map((m) => `<button type="button" class="m-chip" data-open-muscle="${escapeHTML(m.id)}">${escapeHTML(m.name)} · ${fmtVal(m.val)}</button>`).join('')
      : '<span class="section-sub">記錄第一次訓練後自動亮燈</span>';

    $('homeNeglectedList').innerHTML = neglected.length
      ? neglected.slice(0, 8).map((m) => `<button type="button" class="m-chip ${m.priority ? 'prio' : ''}" data-open-muscle="${escapeHTML(m.id)}">${escapeHTML(m.name)}${m.priority ? ' ★' : ''}</button>`).join('')
      : '<span class="section-sub">全部主要肌群皆達標！</span>';
  }

  function openMuscleSheet(muscleId) {
    const meta = getMuscleMeta(muscleId);
    if (!meta) return;
    state.selectedMuscleId = muscleId;
    renderHomeHeatmap();

    const setsMap = computeMuscleMap(state.heatDays, 'sets');
    const volMap = computeMuscleMap(state.heatDays, 'volume');
    const periodTxt = state.heatDays === 'all' ? '全部' : `近 ${state.heatDays} 日`;
    $('mdTitle').textContent = `${meta.name}（${meta.en}）`;
    $('mdSubtitle').textContent = `${periodTxt}：${(setsMap[muscleId] || 0).toFixed(1).replace(/\.0$/, '')} 組 · ${Math.round(volMap[muscleId] || 0).toLocaleString()} kg`;
    $('mdHowbodyTip').textContent = `HOWBODY 建議：${meta.howbodyNote}（每週建議 ${meta.weeklyTarget} 組）`;

    const matches = DATA.SHATIN3_EXERCISES.filter((ex) => ex.primary.includes(muscleId) || ex.secondary.includes(muscleId));
    $('mdMachineList').innerHTML = matches.map((ex) => `
      <div class="ex-pick-card">
        ${ex.thumb ? `<img class="ex-thumb ${ex.isLineArt ? 'is-lineart' : ''}" src="${escapeHTML(ex.thumb)}" loading="lazy" alt="${escapeHTML(ex.name)}" />` : `<div class="ex-thumb">${escapeHTML(ex.brand.slice(0, 8))}</div>`}
        <div class="ex-pick-info">
          <div class="ex-pick-name">${escapeHTML(ex.name)}</div>
          <div class="ex-pick-tags">
            <span class="tag-xs brand">${escapeHTML(ex.brand)}</span>
            <span class="tag-xs">${escapeHTML(DATA.EQUIP_META[ex.equipType]?.label || '機械')}</span>
            <span class="tag-xs">${ex.primary.includes(muscleId) ? '主目標肌' : '輔助肌'}</span>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-xs" data-start-with-ex="${escapeHTML(ex.id)}">開練</button>
      </div>
    `).join('');

    $('muscleDetailSheet').showModal();
  }

  // ---------- SCREEN 2: GYMIE VISUAL WORKOUT LIBRARY & ROUTINES ----------
  function getPoolBySource(src) {
    if (src === 'shatin3') return DATA.SHATIN3_EXERCISES;
    if (src === 'freedb') return state.freeDb;
    return [...DATA.SHATIN3_EXERCISES, ...state.freeDb];
  }

  function findExerciseById(id) {
    return DATA.SHATIN3_EXERCISES.find((x) => x.id === id) || state.freeDb.find((x) => x.id === id) || null;
  }

  function renderVisualExerciseGrid(containerEl, opts) {
    const pool = getPoolBySource(opts.src);
    const q = (opts.search || '').trim().toLowerCase();

    if (opts.src === 'freedb' && !state.freeDbLoaded) {
      containerEl.innerHTML = `<div class="section-sub grid-full-span" style="padding:24px;text-align:center">${state.freeDbLoading ? '正在載入 887 個開源動作與示範圖...' : '尚未載入開源動作庫，請檢查網絡或點「重新載入」。'}</div>`;
      return;
    }

    const filtered = pool.filter((ex) => {
      if (opts.muscle) {
        if (!ex.primary.includes(opts.muscle) && !ex.secondary.includes(opts.muscle)) return false;
      } else if (opts.cat && opts.cat !== 'all' && ex.category !== opts.cat) {
        return false;
      }
      if (opts.equip && opts.equip !== 'all' && ex.equipType !== opts.equip) return false;
      if (q) {
        const eqLbl = DATA.EQUIP_META[ex.equipType]?.label || '';
        const catLbl = DATA.CATEGORY_META[ex.category]?.label || '';
        const hay = `${ex.name} ${ex.brand} ${eqLbl} ${catLbl} ${ex.primary.map(getMuscleName).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      containerEl.innerHTML = '<div class="section-sub grid-full-span" style="padding:24px;text-align:center">找不到符合條件的動作或器材。</div>';
      return;
    }

    const visible = filtered.slice(0, opts.limit);
    containerEl.innerHTML = visible.map((ex) => {
      const catLbl = DATA.CATEGORY_META[ex.category]?.label || '';
      const eqLbl = DATA.EQUIP_META[ex.equipType]?.label || '';
      const isShatin = ex.id.startsWith('st3_');
      const badgeText = isShatin ? ex.brand : eqLbl;
      const imgHtml = ex.thumb
        ? `<img class="vcard-img ${ex.isLineArt ? 'is-lineart' : 'is-photo'}" src="${escapeHTML(ex.thumb)}" loading="lazy" alt="${escapeHTML(ex.name)}" />`
        : `<span class="section-sub">${escapeHTML(ex.brand)}</span>`;
      return `
        <div class="vcard" role="button" tabindex="0" data-pick-ex="${escapeHTML(ex.id)}">
          <div class="vcard-img-box">
            ${imgHtml}
            <span class="vcard-brand-badge">${escapeHTML(badgeText)}</span>
            <button type="button" class="vcard-info-btn" data-info-ex="${escapeHTML(ex.id)}" aria-label="查看動作詳情">i</button>
          </div>
          <div class="vcard-caption">
            <div class="vcard-title">${escapeHTML(ex.name)}</div>
            <div class="vcard-sub">${escapeHTML(catLbl)} · ${escapeHTML(eqLbl)}</div>
          </div>
        </div>
      `;
    }).join('') + (filtered.length > opts.limit
      ? `<button type="button" class="btn btn-outline btn-xs grid-full-span" data-load-more="${escapeHTML(opts.moreKey)}">顯示更多動作（已顯示 ${visible.length} / ${filtered.length}）</button>`
      : '');
  }

  function openExerciseInfo(exId) {
    const ex = findExerciseById(exId);
    if (!ex) return;
    state.infoEx = ex;
    const catLbl = DATA.CATEGORY_META[ex.category]?.label || '';
    const eqLbl = DATA.EQUIP_META[ex.equipType]?.label || '';
    $('exInfoTitle').textContent = ex.name;
    $('exInfoSub').textContent = `${catLbl} · ${eqLbl}${ex.id.startsWith('st3_') ? ` · 24/7 富豪花園 (${ex.brand})` : ' · 開源動作庫'}`;

    const photos = [];
    if (ex.thumb) photos.push(`<img class="${ex.isLineArt ? 'is-lineart' : 'is-photo'}" src="${escapeHTML(ex.thumb)}" alt="動作插畫" />`);
    if (ex.thumb2) photos.push(`<img class="is-photo" src="${escapeHTML(ex.thumb2)}" alt="實景姿勢示範" />`);
    $('exInfoPhotos').innerHTML = photos.join('') || '<span class="section-sub">暫無示範圖</span>';

    const tags = [
      ...ex.primary.map((m) => `<span class="pill-badge teal">主肌群：${escapeHTML(getMuscleName(m))}</span>`),
      ...ex.secondary.map((m) => `<span class="pill-badge purple">輔助：${escapeHTML(getMuscleName(m))}</span>`)
    ];
    $('exInfoTags').innerHTML = tags.join('');

    const steps = Array.isArray(ex.instructions) && ex.instructions.length
      ? ex.instructions.map((s) => `<li>${escapeHTML(s)}</li>`).join('')
      : `<li>調整至合適座椅高度與負重，保持核心收緊並專注目標肌群收縮。</li>`;
    $('exInfoSteps').innerHTML = steps;
    const alreadyInActive = Boolean(state.activeWorkout && state.activeWorkout.exercises.some((e) => e.exId === ex.id));
    $('btnExInfoStart').hidden = alreadyInActive;
    $('btnExInfoStart').textContent = state.activeWorkout ? '+ 加入進行中的訓練' : '用此動作開始訓練';
    $('exerciseInfoDialog').showModal();
  }

  function renderWorkoutScreen() {
    $('routineCardsGrid').innerHTML = DATA.PRESET_TEMPLATES.map((tpl) => `
      <button type="button" class="routine-chip" data-start-routine="${escapeHTML(tpl.id)}">${escapeHTML(tpl.name.split('（')[0])}</button>
    `).join('');

    renderVisualExerciseGrid($('inlineLibraryGrid'), {
      src: state.inlineSrc,
      cat: state.inlineCat,
      equip: state.inlineEquip,
      search: state.inlineSearch,
      limit: state.inlineLimit,
      moreKey: 'inline'
    });
  }

  function startWorkout({ id = null, date = getTodayISO(), title = '', remark = '', exercises = [], originalDurationMin = null, originalCreatedAt = null, force = false } = {}) {
    if (state.activeWorkout && !force) {
      if (!confirm('目前有進行中的訓練草稿，要放棄舊草稿並開啟新訓練嗎？（按「取消」可點擊頂部「訓練中」返回草稿）')) {
        return;
      }
    }
    clearRestTimer(false);
    state.activeWorkout = {
      id,
      date,
      title: title || '富豪花園重訓',
      remark,
      startedAt: Date.now(),
      originalDurationMin,
      originalCreatedAt,
      exercises: structuredClone(exercises)
    };
    persistDraft();
    setAlert('activeWorkoutAlert', '');
    $('activeTitleInput').value = state.activeWorkout.title;
    $('activeDateInput').value = state.activeWorkout.date;
    $('activeRemarkInput').value = state.activeWorkout.remark;

    openFocusSheet();
    startElapsedClock();
    renderActiveWorkout();
  }

  function openFocusSheet() {
    if (!state.activeWorkout) return;
    $('activeTitleInput').value = state.activeWorkout.title || '';
    $('activeDateInput').value = state.activeWorkout.date || getTodayISO();
    $('activeRemarkInput').value = state.activeWorkout.remark || '';
    $('activeWorkoutSheet').hidden = false;
    $('bottomNav').style.display = 'none';
    $('btnResumeBanner').hidden = true;
    renderActiveWorkout();
  }

  function minimizeFocusSheet() {
    $('activeWorkoutSheet').hidden = true;
    $('bottomNav').style.display = '';
    if (state.activeWorkout) $('btnResumeBanner').hidden = false;
  }

  function startElapsedClock() {
    clearInterval(state.elapsedTimer);
    const tick = () => {
      if (!state.activeWorkout) return;
      if (state.activeWorkout.id && state.activeWorkout.originalDurationMin) {
        $('activeElapsedText').textContent = `編輯中 · ${state.activeWorkout.originalDurationMin}m`;
        $('resumeTimerText').textContent = state.draftSaveError ? '編輯草稿（未存）' : '編輯訓練草稿';
        return;
      }
      const sec = Math.max(0, Math.floor((Date.now() - state.activeWorkout.startedAt) / 1000));
      const m = String(Math.floor(sec / 60)).padStart(2, '0');
      const s = String(sec % 60).padStart(2, '0');
      $('activeElapsedText').textContent = `${m}:${s}`;
      $('resumeTimerText').textContent = state.draftSaveError ? `未存草稿 ${m}:${s}` : `訓練中 ${m}:${s}`;
    };
    tick();
    state.elapsedTimer = setInterval(tick, 1000);
  }

  function makeExerciseItem(ex, beforeDate = null, excludeId = null, beforeCreatedAt = null) {
    const last = getLastExerciseLog(ex.id, beforeDate, excludeId, beforeCreatedAt);
    const isBodyweight = ex.equipType === 'bodyweight';
    const defaultKg = isBodyweight ? 0 : '';
    const defaultSets = last
      ? last.sets.map((s) => ex.isCardio
          ? { type: 'N', durationMin: s.durationMin ?? s.kg ?? 15, kg: 0, reps: 1, done: false }
          : { type: s.type || 'N', kg: s.kg, reps: s.reps, done: false })
      : (ex.isCardio
          ? [{ type: 'N', durationMin: 15, kg: 0, reps: 1, done: false }]
          : [{ type: 'N', kg: defaultKg, reps: 10, done: false }, { type: 'N', kg: defaultKg, reps: 10, done: false }, { type: 'N', kg: defaultKg, reps: 10, done: false }]);
    return {
      exId: ex.id,
      name: ex.name,
      brand: ex.brand || '開源動作庫',
      equipType: ex.equipType || 'machine',
      category: ex.category,
      primary: ex.primary || [],
      secondary: ex.secondary || [],
      thumb: ex.thumb || null,
      isLineArt: Boolean(ex.isLineArt),
      isCardio: Boolean(ex.isCardio),
      sets: defaultSets
    };
  }

  function renderActiveWorkout() {
    const wk = state.activeWorkout;
    if (!wk) return;

    let doneSets = 0, doneVol = 0, cardioMin = 0;
    wk.exercises.forEach((ex) => ex.sets.forEach((s) => {
      if (!s.done) return;
      doneSets++;
      if (ex.isCardio) cardioMin += Number(s.durationMin) || 0;
      else doneVol += (Number(s.kg) || 0) * (Number(s.reps) || 0);
    }));
    $('activeLiveStats').textContent = `已完成 ${doneSets} 組 · ${Math.round(doneVol).toLocaleString()} kg${cardioMin ? ` · 有氧 ${cardioMin}分` : ''}`;

    const wrap = $('activeExerciseList');
    if (!wk.exercises.length) {
      wrap.innerHTML = '<div class="card" style="text-align:center;color:var(--ink-2)">按下方「+ 新增動作」揀選富豪花園器材或 800+ 開源動作。</div>';
      return;
    }

    wrap.innerHTML = wk.exercises.map((ex, ei) => {
      const refCreated = wk.originalCreatedAt ?? wk.startedAt ?? Date.now();
      const last = getLastExerciseLog(ex.exId, wk.date, wk.id, refCreated);
      let normalCounter = 0;
      const rows = ex.sets.map((s, si) => {
        const badgeLabel = s.type === 'W' ? 'W' : s.type === 'F' ? 'F' : String(++normalCounter);
        const prevSet = last?.sets?.[si];
        const prevTxt = prevSet
          ? (ex.isCardio ? `${prevSet.durationMin ?? prevSet.kg}分` : `${prevSet.kg}×${prevSet.reps}`)
          : '--';
        const firstVal = ex.isCardio ? (s.durationMin ?? '') : (s.kg ?? '');
        const secondVal = ex.isCardio ? 1 : (s.reps ?? '');
        return `
          <div class="hevy-set-row ${s.done ? 'done' : ''}">
            <button type="button" class="set-type-btn type-${escapeHTML(s.type || 'N')}" data-cycle-type="${ei}:${si}" title="切換組別：正式 / 熱身 W / 力竭 F">${badgeLabel}</button>
            <span class="prev-col">${escapeHTML(prevTxt)}</span>
            <input type="number" step="${ex.isCardio ? '1' : '0.5'}" min="0" class="hevy-num-input" data-inp="${ex.isCardio ? 'durationMin' : 'kg'}" data-ei="${ei}" data-si="${si}" value="${escapeHTML(firstVal)}" />
            <input type="number" step="1" min="1" class="hevy-num-input" data-inp="reps" data-ei="${ei}" data-si="${si}" value="${escapeHTML(secondVal)}" ${ex.isCardio ? 'disabled' : ''} />
            <button type="button" class="hevy-check-btn" data-toggle-done="${ei}:${si}" aria-label="勾選完成此組">✓</button>
          </div>
        `;
      }).join('');

      const libEx = findExerciseById(ex.exId);
      const thumbUrl = ex.thumb || libEx?.thumb || null;
      const isLineArt = ex.thumb ? Boolean(ex.isLineArt) : Boolean(libEx?.isLineArt);
      const equipType = ex.equipType || libEx?.equipType || 'machine';
      const equipLabel = DATA.EQUIP_META[equipType]?.label || '機械';
      const thumbHtml = thumbUrl
        ? `<img class="hevy-ex-thumb-img ${isLineArt ? 'is-lineart' : 'is-photo'}" src="${escapeHTML(thumbUrl)}" alt="${escapeHTML(ex.name)}" /><span class="hevy-thumb-zoom" aria-hidden="true">i</span>`
        : `<span class="tag-xs brand">${escapeHTML((ex.brand || 'GYM').slice(0, 6))}</span>`;

      return `
        <article class="hevy-ex-card">
          <div class="hevy-ex-head">
            <div class="hevy-ex-lead">
              <button type="button" class="hevy-ex-thumb-btn" data-active-info="${escapeHTML(ex.exId)}" title="點擊查看大圖與動作步驟" aria-label="查看動作示圖與說明">
                ${thumbHtml}
              </button>
              <div class="hevy-ex-info">
                <div class="hevy-ex-name">${escapeHTML(ex.name)}</div>
                <div class="hevy-ex-tags">
                  <span class="tag-xs brand">器材：${escapeHTML(equipLabel)}</span>
                  ${ex.brand ? `<span class="tag-xs">${escapeHTML(ex.brand)}</span>` : ''}
                </div>
                <div class="hevy-ex-sub">${ex.primary.map(getMuscleName).map(escapeHTML).join(' / ')}</div>
              </div>
            </div>
            <button type="button" class="icon-sm-btn text-danger" data-del-active-ex="${ei}" aria-label="移除動作">✕</button>
          </div>
          <div class="hevy-sets-head">
            <span>組</span><span>上次</span><span>${ex.isCardio ? '分鐘' : 'kg'}</span><span>${ex.isCardio ? '節' : '次'}</span><span>完成</span>
          </div>
          ${rows}
          <button type="button" class="btn btn-ghost btn-xs full-width" data-add-active-set="${ei}" style="margin-top:6px">+ 加一組</button>
        </article>
      `;
    }).join('');
  }

  // ---------- Drift-Free Persisted Rest Timer (WORK-01) ----------
  function syncRestPresetButtons() {
    document.querySelectorAll('#restPresets .rest-preset-btn').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.restPreset) === state.restPresetSec);
    });
  }

  function clearRestTimer(save = true) {
    clearInterval(state.restTimer);
    state.restEndsAt = null;
    $('restTimerBar').hidden = true;
    if (save && state.activeWorkout) persistDraft();
  }

  function startRestTimer(seconds = state.restPresetSec) {
    clearInterval(state.restTimer);
    state.restEndsAt = Date.now() + seconds * 1000;
    syncRestPresetButtons();
    $('restTimerBar').hidden = false;
    if (state.activeWorkout) persistDraft();
    tickRestTimer();
    state.restTimer = setInterval(tickRestTimer, 500);
  }

  function tickRestTimer() {
    if (!state.restEndsAt) return;
    const rem = Math.ceil((state.restEndsAt - Date.now()) / 1000);
    if (rem <= 0) {
      clearRestTimer(true);
      playBeep();
      showToast('休息完畢！開始下一組');
      return;
    }
    const m = String(Math.floor(rem / 60)).padStart(2, '0');
    const s = String(rem % 60).padStart(2, '0');
    $('restCountdownVal').textContent = `${m}:${s}`;
  }

  function finishAndSaveWorkout() {
    const wk = state.activeWorkout;
    setAlert('activeWorkoutAlert', '');
    if (!wk || !wk.exercises.length) return setAlert('activeWorkoutAlert', '請先加入最少 1 個動作。');

    const date = $('activeDateInput').value;
    if (!isISODate(date)) return setAlert('activeWorkoutAlert', '請選擇有效日期。');
    wk.date = date;
    wk.title = $('activeTitleInput').value.trim() || '富豪花園重訓';
    wk.remark = $('activeRemarkInput').value.trim();

    // WORK-02: Only save explicitly checked (`done === true`) and validated sets
    const cleanedExercises = [];
    for (const ex of wk.exercises) {
      const validSets = [];
      for (const s of ex.sets) {
        if (!s.done) continue;
        if (ex.isCardio) {
          const dm = clampNum(s.durationMin, 1, 600);
          if (dm === null) return setAlert('activeWorkoutAlert', `「${ex.name}」的已勾選組數分鐘必須為 1–600。`);
          validSets.push({ type: 'N', durationMin: Math.round(dm), kg: 0, reps: 1 });
        } else {
          const kg = clampNum(s.kg, 0, 1000);
          const reps = clampNum(s.reps, 1, 500);
          if (kg === null || reps === null || !Number.isInteger(reps)) {
            return setAlert('activeWorkoutAlert', `「${ex.name}」的已勾選組數需要重量 ≥ 0 且次數為正整數。`);
          }
          validSets.push({ type: s.type || 'N', kg, reps });
        }
      }
      if (validSets.length) cleanedExercises.push({ ...ex, sets: validSets });
    }

    if (!cleanedExercises.length) {
      return setAlert('activeWorkoutAlert', '請先按右邊「✓」勾選已完成的組數，才會計入訓練紀錄。');
    }

    const durationMin = (wk.id && wk.originalDurationMin)
      ? wk.originalDurationMin
      : Math.max(1, Math.round((Date.now() - wk.startedAt) / 60000));

    let nextWorkouts = [...state.workouts];
    let targetId = wk.id || `wk_${Date.now()}`;
    const createdAt = (wk.id && wk.originalCreatedAt) ? wk.originalCreatedAt : Date.now();

    if (wk.id) {
      const idx = nextWorkouts.findIndex((x) => x.id === wk.id);
      if (idx === -1) {
        if (!confirm('原本的歷史訓練已被刪除，是否改存為一筆新紀錄？')) return;
        targetId = `wk_${Date.now()}`;
        nextWorkouts.push({ id: targetId, date: wk.date, createdAt: Date.now(), title: wk.title, remark: wk.remark, durationMin, exercises: cleanedExercises });
      } else {
        nextWorkouts[idx] = { id: targetId, date: wk.date, createdAt, title: wk.title, remark: wk.remark, durationMin, exercises: cleanedExercises };
      }
    } else {
      nextWorkouts.push({ id: targetId, date: wk.date, createdAt, title: wk.title, remark: wk.remark, durationMin, exercises: cleanedExercises });
    }

    try {
      saveWorkoutsChecked(nextWorkouts);
    } catch {
      return setAlert('activeWorkoutAlert', '本機儲存空間不足，無法儲存訓練，請先匯出 JSON 備份。');
    }

    clearInterval(state.elapsedTimer);
    clearRestTimer(false);
    state.activeWorkout = null;
    persistDraft();
    state.selectedDate = wk.date;
    minimizeFocusSheet();
    $('btnResumeBanner').hidden = true;
    showToast('訓練已儲存！人體熱圖與日曆已更新');
    switchTab('history');
  }

  // ---------- 24/7 x GYMIE EXERCISE PICKER SHEET ----------
  function openExercisePicker(mode = 'add', muscleFilter = null, source = null) {
    state.pickerMode = mode;
    state.pickerMuscle = muscleFilter;
    state.pickerLimit = 40;
    if (source) {
      state.pickerSrc = source;
      document.querySelectorAll('[data-picker-src]').forEach((b) => b.classList.toggle('active', b.dataset.pickerSrc === source));
    }
    setAlert('pickerAlert', '');
    $('pickerSheetTitle').textContent = mode === 'add' ? '新增動作' : '動作與器材庫';
    renderPickerList();
    $('exercisePickerSheet').showModal();
  }

  async function fetchFreeExerciseDb(silent = false) {
    if (state.freeDbLoading || state.freeDbLoaded) return;
    state.freeDbLoading = true;
    const btn = $('btnLoadFreeDb');
    if (btn) { btn.disabled = true; btn.textContent = '載入中...'; }
    if (!silent) setAlert('pickerAlert', '');

    const urls = [
      'https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/dist/exercises.json',
      'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json'
    ];
    let raw = null;
    for (const u of urls) {
      try { const r = await fetch(u); if (r.ok) { raw = await r.json(); break; } } catch { /* next */ }
    }
    state.freeDbLoading = false;

    if (!Array.isArray(raw)) {
      if (btn) { btn.disabled = false; btn.textContent = '重試載入'; }
      if (!silent) setAlert('pickerAlert', '未能連線讀取開源動作庫，請先使用 24/7 富豪花園器材。');
      return;
    }

    const mapCat = (m) => {
      if (m === 'chest') return 'chest';
      if (['lats', 'traps', 'lower_back'].includes(m)) return 'back';
      if (['quads', 'hamstrings', 'glutes', 'adductors', 'calves'].includes(m)) return 'legs';
      if (['front_delts', 'rear_delts'].includes(m)) return 'shoulders';
      if (['biceps', 'triceps'].includes(m)) return 'arms';
      if (m === 'abs') return 'core';
      return 'chest';
    };

    // Fetch Open-Exercise-Art catalogue in parallel for clean white-background anatomical illustrations
    const artSlugSet = new Set();
    try {
      const artRes = await fetch('https://raw.githubusercontent.com/AlexMollard/Open-Exercise-Art/main/catalogue.json');
      if (artRes.ok) {
        const artJson = await artRes.json();
        const artArr = Array.isArray(artJson) ? artJson : (artJson.exercises || []);
        artArr.forEach((a) => { if (a?.id) artSlugSet.add(a.id.toLowerCase()); });
      }
    } catch { /* fallback to free-exercise-db photos */ }

    const toSlug = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

    state.freeDb = raw.map((it) => {
      const prim = [...new Set((it.primaryMuscles || []).map((m) => DATA.FREE_DB_MUSCLE_MAP[m.toLowerCase()]).filter(Boolean))];
      const sec = [...new Set((it.secondaryMuscles || []).map((m) => DATA.FREE_DB_MUSCLE_MAP[m.toLowerCase()]).filter((x) => x && !prim.includes(x)))];
      const eqType = DATA.mapFreeDbEquip(it.equipment);
      const slug = toSlug(it.name);
      const hasLineArt = artSlugSet.has(slug);
      const photo0 = it.images?.[0] ? `${DATA.IMG_CDN}${it.images[0]}` : null;
      const photo1 = it.images?.[1] ? `${DATA.IMG_CDN}${it.images[1]}` : null;
      return {
        id: `freedb_${it.id}`,
        name: it.name,
        brand: DATA.EQUIP_META[eqType]?.label || '其他',
        equipType: eqType,
        category: it.category === 'cardio' ? 'cardio' : mapCat(prim[0]),
        primary: prim,
        secondary: sec,
        isLineArt: hasLineArt,
        thumb: hasLineArt ? `${DATA.ART_CDN}${slug}.png` : photo0,
        thumb2: hasLineArt ? photo0 : photo1,
        instructions: Array.isArray(it.instructions) ? it.instructions : [],
        isCardio: it.category === 'cardio'
      };
    });

    state.freeDbLoaded = true;
    if (btn) { btn.disabled = false; btn.textContent = `已載入 ${state.freeDb.length} 動作`; }
    if ($('freeDbStatusText')) $('freeDbStatusText').textContent = `已載入 ${state.freeDb.length} 個開源動作（含機械／啞鈴／槓鈴／Cable／徒手）`;
    if (state.tab === 'workout') renderWorkoutScreen();
    renderPickerList();
  }

  function renderPickerList() {
    $('pickerFreeDbRow').hidden = state.pickerSrc !== 'freedb' || state.freeDbLoaded;
    $('pickerMuscleBanner').hidden = !state.pickerMuscle;
    if (state.pickerMuscle) $('pickerMuscleName').textContent = getMuscleName(state.pickerMuscle);

    renderVisualExerciseGrid($('pickerResultsList'), {
      src: state.pickerSrc,
      cat: state.pickerCat,
      equip: state.pickerEquip,
      muscle: state.pickerMuscle,
      search: state.pickerSearch,
      limit: state.pickerLimit,
      moreKey: 'picker'
    });
  }

  // ---------- SCREEN 3: HISTORY & CALENDAR ----------
  function renderHistoryScreen() {
    renderCalendarGrid();
    renderSelectedDayBar();
    renderWorkoutFeed();
  }

  function renderCalendarGrid() {
    const y = state.calYear, m = state.calMonth;
    $('calMonthTitle').textContent = `${y} 年 ${m + 1} 月`;

    const prefix = `${y}-${String(m + 1).padStart(2, '0')}`;
    const monthSessions = state.workouts.filter((w) => w.date.startsWith(prefix));
    const uniqueDays = new Set(monthSessions.map((w) => w.date)).size;
    $('calMonthStats').textContent = `本月出勤 ${uniqueDays} 日 · 共 ${monthSessions.length} 節訓練`;

    const byDate = {};
    for (const w of state.workouts) {
      if (!byDate[w.date]) byDate[w.date] = [];
      byDate[w.date].push(w);
    }

    const firstDay = new Date(y, m, 1).getDay();
    const totalDays = new Date(y, m + 1, 0).getDate();
    const today = getTodayISO();

    const cells = [];
    for (let i = 0; i < firstDay; i++) cells.push('<div class="cal-cell empty"></div>');

    for (let d = 1; d <= totalDays; d++) {
      const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const list = byDate[iso] || [];
      const cats = new Set();
      list.forEach((w) => (w.exercises || []).forEach((e) => cats.add(e.category)));
      const dots = [...cats].slice(0, 3).map((c) => `<i class="cal-dot" style="background:${DATA.CATEGORY_META[c]?.color || '#00D1C1'}"></i>`).join('');
      const cls = ['cal-cell', list.length ? 'trained' : '', iso === today ? 'today' : '', iso === state.selectedDate ? 'selected' : ''].filter(Boolean).join(' ');
      cells.push(`<button type="button" class="${cls}" data-cal-day="${iso}"><span>${d}</span><span class="cal-dots">${dots}</span></button>`);
    }
    $('calendarGrid').innerHTML = cells.join('');
  }

  function renderSelectedDayBar() {
    $('selectedDateLabel').textContent = state.selectedDate;
    // HIST-01: Keep standalone dayRemark distinct from workout.remark
    $('dayRemarkInput').value = state.dayRemarks[state.selectedDate] || '';
  }

  function renderWorkoutFeed() {
    $('feedCountText').textContent = `共 ${state.workouts.length} 節訓練`;
    const wrap = $('workoutFeedList');
    if (!state.workouts.length) {
      wrap.innerHTML = '<div class="card" style="text-align:center;color:var(--ink-2)">未有訓練日誌，去「訓練」頁開練或喺設定載入示範訓練！</div>';
      return;
    }

    wrap.innerHTML = [...state.workouts].reverse().map((w) => {
      const st = getWorkoutStats(w);
      const prs = countWorkoutPRs(w);
      const trainedMuscles = [...new Set((w.exercises || []).flatMap((ex) => ex.primary || []))];
      return `
        <article class="feed-card">
          <div class="feed-head">
            <div>
              <div class="feed-title">${escapeHTML(w.title)}</div>
              <div class="feed-date">${escapeHTML(w.date)}${w.durationMin ? ` · ${Number(w.durationMin)} 分鐘` : ''}</div>
            </div>
            <div class="row-gap">
              <button type="button" class="btn btn-ghost btn-xs" data-feed-edit="${escapeHTML(w.id)}">編輯</button>
              <button type="button" class="btn btn-ghost btn-xs text-danger" data-feed-del="${escapeHTML(w.id)}">刪除</button>
            </div>
          </div>
          <div class="feed-metrics">
            <div><span>負重訓練量</span><strong>${Math.round(st.vol).toLocaleString()} kg</strong></div>
            <div><span>有效組數</span><strong>${st.sets} 組</strong></div>
            ${st.cardioMin ? `<div><span>有氧時長</span><strong class="teal-txt">${st.cardioMin} 分鐘</strong></div>` : ''}
            <div><span>破紀錄 PR</span><strong class="${prs ? 'teal-txt' : ''}">${prs ? `${prs} 項` : '—'}</strong></div>
          </div>
          ${trainedMuscles.length ? `<div class="feed-muscles">${trainedMuscles.map((m) => `<span class="tag-xs brand">${escapeHTML(getMuscleName(m))}</span>`).join('')}</div>` : ''}
          <div class="feed-ex-list">
            ${(w.exercises || []).map((ex) => {
              if (ex.isCardio) {
                const mins = (ex.sets || []).reduce((sum, s) => sum + (Number(s.durationMin ?? s.kg) || 0), 0);
                return `<div class="feed-ex-row"><span>${escapeHTML(ex.name)}</span><span>有氧 ${mins} 分鐘</span></div>`;
              }
              const best = (ex.sets || []).reduce((a, b) => (calcE1RM(b.kg, b.reps) > calcE1RM(a.kg, a.reps) ? b : a), { kg: 0, reps: 0 });
              return `<div class="feed-ex-row"><span>${escapeHTML(ex.name)}</span><span>${ex.sets.length} 組 · 最佳 ${Number(best.kg)}×${Number(best.reps)}</span></div>`;
            }).join('')}
          </div>
          ${w.remark ? `<p class="feed-remark">訓練備註：${escapeHTML(w.remark)}</p>` : ''}
        </article>
      `;
    }).join('');
  }

  // ---------- SCREEN 4: HOWBODY & PROGRESS ANALYTICS ----------
  function renderBodyScreen() {
    const latest = state.bodyRecords[state.bodyRecords.length - 1] || null;
    if (!latest) {
      $('hbScoreVal').textContent = '--';
      $('hbDateLabel').textContent = '尚無體測紀錄';
      $('hbVisceralPill').textContent = '未記錄';
      $('hbSubSummary').textContent = '請點「+ 新增體測紀錄」或從設定還原個人 JSON 備份';
      ['hbWeight','hbSmm','hbPbf','hbMF','hbFFMI','hbLBM','hbWPM','lblBarMuscle','lblBarLean','lblBarFat'].forEach((id) => { $(id).textContent = '--'; });
      $('hbFFMITag').textContent = '--';
      $('hbBmiSmall').textContent = '--';
      $('hbMetaAgeSmall').textContent = '--';
      ['segBarMuscle','segBarLean','segBarFat'].forEach((id) => { $(id).style.width = '0%'; });
      renderSegmentalBodyDiagram(null);
      renderBodyTrendChart();
      renderE1RMAnalytics();
      renderTDEE();
      renderBodyHistoryList();
      return;
    }
    const bfm = getBFM(latest);
    const mf = latest.smm && bfm ? latest.smm / bfm : null;

    $('hbScoreVal').textContent = latest.score !== null ? String(Math.round(latest.score)) : '--';
    $('hbDateLabel').textContent = latest.date;
    $('hbVisceralPill').textContent = latest.visceral !== null ? `內臟脂肪 ${Math.round(latest.visceral)} 級` : '未記內臟脂肪';
    const profPrefix = state.userProfile?.heightCm && state.userProfile?.age
      ? `${state.userProfile.heightCm}cm · ${state.userProfile.age}歲 · `
      : '';
    $('hbSubSummary').textContent = `${profPrefix}BMR ${latest.bmr !== null ? Math.round(latest.bmr) : '--'} kcal${latest.whr !== null ? ` · WHR ${latest.whr}` : ''}`;
    $('hbWeight').textContent = fmt(latest.weight);
    $('hbSmm').textContent = fmt(latest.smm);
    $('hbPbf').textContent = fmt(latest.pbf);
    $('hbMF').textContent = mf ? `${mf.toFixed(2)}x` : '--';

    // Extended InBody-Analytics Metrics (FFMI, LBM, BMI, Water/Protein/Minerals, Metabolic Age)
    const lbm = latest.lbm ?? (latest.weight && bfm !== null ? Number((latest.weight - bfm).toFixed(1)) : null);
    const heightM = (state.userProfile?.heightCm || 170) / 100;
    const ffmi = lbm ? lbm / (heightM * heightM) : null;
    const ffmiTag = !ffmi ? '--' : ffmi >= 22 ? '進階肌肉型' : ffmi >= 20 ? '結實運動型' : ffmi >= 18 ? '標準體格' : '偏瘦';
    $('hbFFMI').textContent = ffmi ? `${ffmi.toFixed(1)} kg/m²` : '--';
    $('hbFFMITag').textContent = `${ffmiTag}（比 BMI 更準）`;
    $('hbLBM').textContent = lbm !== null ? `${lbm.toFixed(1)} kg` : '--';
    const bmi = latest.bmi ?? (latest.weight ? Number((latest.weight / (heightM * heightM)).toFixed(1)) : null);
    $('hbBmiSmall').textContent = bmi !== null ? `BMI ${bmi.toFixed(1)}` : '--';
    const hasWpm = latest.water != null || latest.protein != null || latest.minerals != null;
    $('hbWPM').textContent = hasWpm
      ? `${fmt(latest.water)} / ${fmt(latest.protein)} / ${fmt(latest.minerals)}`
      : '--';
    $('hbMetaAgeSmall').textContent = latest.metabolicAge != null ? `代謝年齡 ${latest.metabolicAge} 歲` : '未記代謝年齡';

    // BODY-02: Always clear or populate composition bar cleanly
    if (latest.weight && latest.smm !== null && bfm !== null) {
      const other = Math.max(0, latest.weight - latest.smm - bfm);
      const sum = latest.smm + other + bfm || 1;
      const pM = (latest.smm / sum) * 100, pL = (other / sum) * 100, pF = (bfm / sum) * 100;
      $('segBarMuscle').style.width = `${pM.toFixed(1)}%`;
      $('segBarLean').style.width = `${pL.toFixed(1)}%`;
      $('segBarFat').style.width = `${pF.toFixed(1)}%`;
      $('lblBarMuscle').textContent = `${latest.smm.toFixed(1)}kg (${pM.toFixed(0)}%)`;
      $('lblBarLean').textContent = `${other.toFixed(1)}kg (${pL.toFixed(0)}%)`;
      $('lblBarFat').textContent = `${bfm.toFixed(1)}kg (${pF.toFixed(0)}%)`;
    } else {
      $('segBarMuscle').style.width = '0%';
      $('segBarLean').style.width = '0%';
      $('segBarFat').style.width = '0%';
      $('lblBarMuscle').textContent = '--';
      $('lblBarLean').textContent = '--';
      $('lblBarFat').textContent = '--';
    }

    renderSegmentalBodyDiagram(latest);

    renderBodyTrendChart();
    renderE1RMAnalytics();
    renderTDEE();
    renderBodyHistoryList();
  }

  function renderSegmentalBodyDiagram(latest) {
    const mode = state.segBodyMode; // 'muscle' | 'fat'
    const data = latest ? (mode === 'muscle' ? latest.segMuscle : latest.segFat) : null;
    const thresholds = mode === 'muscle'
      ? { leftArm: 3.4, rightArm: 3.4, trunk: 26.0, leftLeg: 9.5, rightLeg: 9.5 }
      : { leftArm: 0.9, rightArm: 0.9, trunk: 8.5, leftLeg: 2.2, rightLeg: 2.2 };

    const statusMap = {};
    const zones = [
      { key: 'leftArm', id: 'segCallLeftArm', label: '左上肢' },
      { key: 'rightArm', id: 'segCallRightArm', label: '右上肢' },
      { key: 'trunk', id: 'segCallTrunk', label: '軀幹' },
      { key: 'leftLeg', id: 'segCallLeftLeg', label: '左下肢' },
      { key: 'rightLeg', id: 'segCallRightLeg', label: '右下肢' }
    ];

    zones.forEach(({ key, id, label }) => {
      const el = $(id);
      if (!el) return;
      const val = data?.[key];
      const hasVal = val !== null && val !== undefined && Number.isFinite(Number(val));
      const n = hasVal ? Number(val) : null;
      const isOver = hasVal && n >= thresholds[key];

      statusMap[key] = !hasVal ? 'none' : (isOver ? 'high' : 'normal');
      const badgeText = !hasVal
        ? '未記錄'
        : mode === 'muscle'
          ? (isOver ? '超標準' : '標準 · 補強')
          : (isOver ? '超標準' : '標準');
      const badgeCls = !hasVal
        ? ''
        : mode === 'muscle'
          ? (isOver ? 'good' : 'norm')
          : (isOver ? 'warn' : 'good');

      el.classList.remove('is-high', 'is-warn');
      if (hasVal) {
        if (mode === 'muscle' && isOver) el.classList.add('is-high');
        if (mode === 'fat' && isOver) el.classList.add('is-warn');
      }

      el.innerHTML = `
        <span class="seg-c-lbl">${label}</span>
        <strong class="seg-c-val">${hasVal ? `${n.toFixed(1)}` : '--'}<small style="font-size:0.68rem;font-weight:600;margin-left:2px">${hasVal ? 'kg' : ''}</small></strong>
        <span class="seg-c-badge ${badgeCls}">${badgeText}</span>
      `;
    });

    ANAT.renderSegmentalBodySvg($('svgSegmentalBody'), mode, statusMap);

    const bar = $('segInsightBar');
    bar.classList.toggle('warn', mode === 'fat');
    if (!data) {
      $('segBodySub').textContent = '此筆體測尚未填入五區節段數據';
      bar.textContent = '提示：點上方「+ 新增體測紀錄」可更新你的 HOWBODY / InBody 節段數值。';
      return;
    }

    if (mode === 'muscle') {
      const symParts = [];
      if (data.leftArm && data.rightArm) {
        const armSym = (100 - (Math.abs(data.leftArm - data.rightArm) / Math.max(data.leftArm, data.rightArm)) * 100).toFixed(1);
        symParts.push(`上肢對稱 ${armSym}%`);
      }
      if (data.leftLeg && data.rightLeg) {
        const legSym = (100 - (Math.abs(data.leftLeg - data.rightLeg) / Math.max(data.leftLeg, data.rightLeg)) * 100).toFixed(1);
        symParts.push(`下肢對稱 ${legSym}%`);
      }
      $('segBodySub').textContent = `${latest.date} · 節段肌肉分佈${symParts.length ? `（${symParts.join(' · ')}）` : ''}`;
      const strongZones = zones.filter((z) => statusMap[z.key] === 'high').map((z) => z.label);
      const focusZones = zones.filter((z) => statusMap[z.key] === 'normal').map((z) => z.label);
      const parts = [];
      if (strongZones.length) parts.push(`${strongZones.join('、')}達超標準`);
      if (focusZones.length) parts.push(`${focusZones.join('、')}屬標準，可列為優先補強重點`);
      bar.textContent = parts.length
        ? `肌肉洞察：${parts.join('；')}。`
        : '提示：尚未有足夠節段肌肉數值可供對比分析。';
    } else {
      const sumEnteredFat = ['leftArm', 'rightArm', 'trunk', 'leftLeg', 'rightLeg'].reduce((a, k) => a + (Number(data[k]) || 0), 0);
      const totalFat = getBFM(latest) || (sumEnteredFat > 0 ? sumEnteredFat : null);
      const trunkPct = (data.trunk && totalFat && totalFat >= data.trunk) ? ((data.trunk / totalFat) * 100).toFixed(0) : null;
      $('segBodySub').textContent = `${latest.date} · 節段脂肪分佈${trunkPct ? `（軀幹佔總脂肪約 ${trunkPct}%）` : ''}`;
      const overZones = zones.filter((z) => statusMap[z.key] === 'high').map((z) => `${z.label} ${Number(data[z.key]).toFixed(1)} kg`);
      const okZones = zones.filter((z) => statusMap[z.key] === 'normal').map((z) => z.label);
      bar.classList.toggle('warn', overZones.length > 0);
      if (overZones.length) {
        bar.textContent = `減脂重點：超標準區域為 ${overZones.join('、')}${trunkPct && statusMap.trunk === 'high' ? `（軀幹佔總體脂約 ${trunkPct}%）` : ''}${latest.visceral != null ? `，配合內臟脂肪 ${latest.visceral} 級` : ''}，建議維持溫和熱量赤字與規律重訓。`;
      } else if (okZones.length) {
        bar.textContent = `脂肪洞察：已記錄部位（${okZones.join('、')}）均落於標準範圍，繼續保持現有飲食與訓練節奏即可。`;
      } else {
        bar.textContent = '提示：尚未有足夠節段脂肪數值可供分析。';
      }
    }
  }

  // BODY-01: Single honest Y-axis + real date-proportional X spacing (supports all 7 InBody-Analytics metrics)
  function renderBodyTrendChart() {
    const svg = $('bodyTrendSvg');
    svg.innerHTML = '';
    const key = state.bodySeries;
    const meta = SERIES_META[key] || SERIES_META.weight;

    const extractVal = (r) => {
      if (key === 'mf') {
        const b = getBFM(r);
        return (r.smm && b && b > 0) ? r.smm / b : null;
      }
      return r[key] !== null && r[key] !== undefined ? Number(r[key]) : null;
    };

    const pts = state.bodyRecords
      .map((r) => ({ date: r.date, ts: isISODate(r.date) ? new Date(`${r.date}T00:00:00Z`).getTime() : NaN, val: extractVal(r) }))
      .filter((p) => Number.isFinite(p.ts) && p.val !== null && Number.isFinite(p.val));

    $('bodyTrendSub').textContent = key === 'visceral'
      ? '內臟脂肪等級（≤4 理想綠 · ≤7 注意黃 · >7 偏高紅）'
      : `${meta.label} (${meta.unit}) · 按真實日期比例繪製`;

    if (!pts.length) {
      svg.innerHTML = `<text x="300" y="110" text-anchor="middle" fill="#94A3B8" font-size="12">尚無${meta.label}數據</text>`;
      return;
    }

    const ns = 'http://www.w3.org/2000/svg';
    const W = 600, H = 220, pad = { t: 24, r: 28, b: 30, l: 48 };
    const pW = W - pad.l - pad.r, pH = H - pad.t - pad.b;

    let min = meta.isBar ? 0 : Math.min(...pts.map((p) => p.val));
    let max = Math.max(meta.isBar ? 12 : -Infinity, ...pts.map((p) => p.val));
    const goalVal = state.goal[key];
    if (goalVal != null) { min = Math.min(min, goalVal); max = Math.max(max, goalVal); }
    const sp = max - min || Math.max(2, max * 0.1);
    if (!meta.isBar) min -= sp * 0.15;
    max += sp * 0.15;

    const minTs = pts[0].ts, maxTs = pts[pts.length - 1].ts;
    const tsSpan = maxTs - minTs || 1;
    const xAt = (p) => (pts.length === 1 ? pad.l + pW / 2 : pad.l + ((p.ts - minTs) / tsSpan) * pW);
    const yAt = (v) => pad.t + pH - ((v - min) / (max - min || 1)) * pH;

    const add = (tag, attrs) => {
      const el = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      svg.appendChild(el);
      return el;
    };

    const isDark = state.theme === 'dark';
    const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(27,54,93,0.1)';
    const axisFill = isDark ? '#94A3B8' : '#52637A';
    const valFill = isDark ? '#F8FAFC' : '#0F172A';
    const dotBg = isDark ? '#0C1018' : '#FFFFFF';
    const digits = meta.digits ?? 1;

    for (let i = 0; i <= 3; i++) {
      const y = pad.t + (pH * i) / 3;
      add('line', { x1: pad.l, y1: y, x2: W - pad.r, y2: y, stroke: gridStroke });
      const t = add('text', { x: pad.l - 6, y: y + 4, 'text-anchor': 'end', fill: axisFill, 'font-size': '10' });
      t.textContent = `${(max - ((max - min) * i) / 3).toFixed(digits === 0 ? 0 : 1)}`;
    }

    if (goalVal != null) {
      const gy = yAt(goalVal);
      add('line', { x1: pad.l, y1: gy, x2: W - pad.r, y2: gy, stroke: '#10B981', 'stroke-dasharray': '4 4' });
      const gt = add('text', { x: W - pad.r, y: gy - 5, 'text-anchor': 'end', fill: '#0F766E', 'font-size': '10', 'font-weight': '700' });
      gt.textContent = `目標 ${goalVal} ${meta.unit}`;
    }

    const coords = pts.map((p) => ({ ...p, x: xAt(p), y: yAt(p.val) }));
    if (meta.isBar) {
      const bw = Math.min(34, Math.max(18, pW / Math.max(4, coords.length * 2)));
      coords.forEach((c) => {
        const barColor = c.val <= 4 ? '#10B981' : c.val <= 7 ? '#F59E0B' : '#E05A47';
        const bh = Math.max(6, (pad.t + pH) - c.y);
        add('rect', { x: (c.x - bw / 2).toFixed(1), y: c.y.toFixed(1), width: bw.toFixed(1), height: bh.toFixed(1), rx: 6, fill: barColor });
        const valLbl = add('text', { x: c.x, y: c.y - 7, 'text-anchor': 'middle', fill: valFill, 'font-size': '10', 'font-weight': '700' });
        valLbl.textContent = `Lv ${c.val.toFixed(0)}`;
        const dLbl = add('text', { x: c.x, y: H - 8, 'text-anchor': 'middle', fill: axisFill, 'font-size': '10' });
        dLbl.textContent = c.date.slice(5);
      });
      return;
    }

    if (coords.length >= 2) {
      add('path', {
        d: coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' '),
        fill: 'none', stroke: meta.color, 'stroke-width': 2.6
      });
    }
    coords.forEach((c) => {
      add('circle', { cx: c.x, cy: c.y, r: 4.5, fill: dotBg, stroke: meta.color, 'stroke-width': 2.4 });
      const valLbl = add('text', { x: c.x, y: c.y - 9, 'text-anchor': 'middle', fill: valFill, 'font-size': '10', 'font-weight': '700' });
      valLbl.textContent = `${c.val.toFixed(digits)}${meta.unit}`;
      const dLbl = add('text', { x: c.x, y: H - 8, 'text-anchor': 'middle', fill: axisFill, 'font-size': '10' });
      dLbl.textContent = c.date.slice(5);
    });
  }

  function renderE1RMAnalytics() {
    const sel = $('e1rmSelect');
    const prev = sel.value;
    const exMap = new Map();
    for (const w of state.workouts) {
      for (const ex of w.exercises || []) {
        if (!ex.isCardio) exMap.set(ex.exId, ex.name);
      }
    }
    const entries = [...exMap.entries()];
    sel.innerHTML = entries.length
      ? entries.map(([id, name]) => `<option value="${escapeHTML(id)}">${escapeHTML(name)}</option>`).join('')
      : '<option value="">尚無重訓紀錄</option>';
    if (prev && exMap.has(prev)) sel.value = prev;

    const svg = $('e1rmSvg');
    svg.innerHTML = '';
    const sumRow = $('e1rmSummaryRow');
    sumRow.innerHTML = ''; // BODY-02: always clear stale summary first
    const exId = sel.value;

    if (!exId) {
      svg.innerHTML = '<text x="300" y="102" text-anchor="middle" fill="#94A3B8" font-size="12">完成重訓紀錄後即自動繪製 E1RM 力量成長曲線</text>';
      return;
    }

    const pts = [];
    for (const w of state.workouts) {
      const matched = (w.exercises || []).filter((e) => e.exId === exId);
      if (!matched.length) continue;
      const allSets = matched.flatMap((e) => e.sets || []);
      const best = Math.max(0, ...allSets.map((s) => calcE1RM(s.kg, s.reps)));
      if (best > 0) pts.push({ date: w.date, e1rm: best });
    }
    if (!pts.length) {
      svg.innerHTML = '<text x="300" y="102" text-anchor="middle" fill="#94A3B8" font-size="12">此動作目前為徒手 0 kg，暫無負重 E1RM 數據</text>';
      return;
    }

    const pr = Math.max(...pts.map((p) => p.e1rm));
    const latest = pts[pts.length - 1].e1rm;
    const diff = pts.length >= 2 ? latest - pts[0].e1rm : 0;

    sumRow.innerHTML = `
      <div class="mini-kpi"><span>最佳 PR</span><strong class="teal-txt">${pr.toFixed(1)}</strong><small>kg</small></div>
      <div class="mini-kpi"><span>最近一次</span><strong>${latest.toFixed(1)}</strong><small>kg</small></div>
      <div class="mini-kpi"><span>累積成長</span><strong class="${diff >= 0 ? 'teal-txt' : 'coral-txt'}">${diff >= 0 ? '+' : ''}${diff.toFixed(1)}</strong><small>kg</small></div>
    `;

    const ns = 'http://www.w3.org/2000/svg';
    const W = 600, H = 200, pad = { t: 22, r: 22, b: 28, l: 44 };
    const pW = W - pad.l - pad.r, pH = H - pad.t - pad.b;
    const min = Math.min(...pts.map((p) => p.e1rm)) * 0.92;
    const max = Math.max(...pts.map((p) => p.e1rm)) * 1.06;
    const span = max - min || 10;

    const coords = pts.map((p, i) => ({
      ...p,
      x: pts.length === 1 ? pad.l + pW / 2 : pad.l + (pW * i) / (pts.length - 1),
      y: pad.t + pH - ((p.e1rm - min) / span) * pH
    }));

    const add = (tag, attrs) => {
      const el = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      svg.appendChild(el);
      return el;
    };

    const isDark = state.theme === 'dark';
    const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(27,54,93,0.1)';
    const axisFill = isDark ? '#94A3B8' : '#52637A';
    const valFill = isDark ? '#F8FAFC' : '#0F172A';
    const dotBg = isDark ? '#0C1018' : '#FFFFFF';
    const lineCol = isDark ? '#A855F7' : '#1B365D';

    for (let i = 0; i <= 3; i++) {
      const y = pad.t + (pH * i) / 3;
      add('line', { x1: pad.l, y1: y, x2: W - pad.r, y2: y, stroke: gridStroke });
      const t = add('text', { x: pad.l - 6, y: y + 4, 'text-anchor': 'end', fill: axisFill, 'font-size': '10' });
      t.textContent = (max - (span * i) / 3).toFixed(0);
    }
    if (coords.length >= 2) {
      add('path', { d: coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' '), fill: 'none', stroke: lineCol, 'stroke-width': 2.6 });
    }
    coords.forEach((c) => {
      add('circle', { cx: c.x, cy: c.y, r: 4.5, fill: dotBg, stroke: lineCol, 'stroke-width': 2.4 });
      const vl = add('text', { x: c.x, y: c.y - 8, 'text-anchor': 'middle', fill: valFill, 'font-size': '10', 'font-weight': '700' });
      vl.textContent = `${c.e1rm.toFixed(1)}`;
      const lbl = add('text', { x: c.x, y: H - 8, 'text-anchor': 'middle', fill: axisFill, 'font-size': '10' });
      lbl.textContent = c.date.slice(5);
    });
  }

  function renderTDEE() {
    const bmrRec = [...state.bodyRecords].reverse().find((r) => r.bmr !== null && r.bmr !== undefined);
    const latest = state.bodyRecords[state.bodyRecords.length - 1];
    const bfm = latest ? getBFM(latest) : null;
    const lbm = latest?.lbm ?? (latest?.weight && bfm !== null ? latest.weight - bfm : null);

    // Protein guidance based on Lean Body Mass (2.0-2.3g/kg LBM) or Target Weight (1.8-2.0g/kg)
    if (lbm) {
      const pLow = Math.round(lbm * 2.0);
      const pHigh = Math.round(lbm * 2.3);
      $('tdeeProteinVal').textContent = `${pLow} – ${pHigh} g / 日`;
    } else if (state.goal.weight) {
      $('tdeeProteinVal').textContent = `${Math.round(state.goal.weight * 1.8)} – ${Math.round(state.goal.weight * 2.0)} g / 日`;
    } else {
      $('tdeeProteinVal').textContent = '--';
    }

    const floorEl = $('tdeeFloorNote');
    if (!bmrRec) {
      $('tdeeSubText').textContent = '請新增含 BMR 數值的體測紀錄以計算熱量';
      $('tdeeCutVal').textContent = '--';
      $('tdeeMaintVal').textContent = '--';
      $('tdeeBulkVal').textContent = '--';
      floorEl.textContent = '需有 BMR 數據以顯示安全攝取底線。';
      floorEl.classList.remove('warn');
      return;
    }

    const bmr = Math.round(bmrRec.bmr);
    const maint = Math.round(bmr * state.tdeeMult);
    const rawCut = maint - 500;
    const displayCut = Math.max(1200, rawCut);
    const delta = displayCut - maint;
    $('tdeeSubText').textContent = `按 ${bmrRec.date} 實測 BMR（${bmr} kcal）推算 · 上班族 3 練建議先選「輕度」`;
    $('tdeeMaintVal').textContent = String(maint);
    $('tdeeBulkVal').textContent = String(maint + 300);

    if (displayCut >= maint) {
      $('tdeeCutLabel').textContent = '減脂參考';
      $('tdeeCutVal').textContent = '--';
      floorEl.classList.add('warn');
      floorEl.textContent = `⚠️ 此活動等級維持熱量僅 ${maint} kcal，不建議再設額外減脂赤字（請勿長期低於 1200 kcal 或 BMR ${bmr} kcal）。`;
      return;
    }

    $('tdeeCutLabel').textContent = `減脂 (${delta})`;
    $('tdeeCutVal').textContent = String(displayCut);

    if (displayCut < bmr) {
      floorEl.classList.add('warn');
      floorEl.textContent = `⚠️ 注意：此活動等級減脂值（${displayCut} kcal）低於你 BMR 底線（${bmr} kcal），建議最少攝取 ${bmr}–${bmr + 150} kcal 以免流失骨骼肌！`;
    } else {
      floorEl.classList.remove('warn');
      floorEl.textContent = `✓ 安全範圍：高於 BMR 底線（${bmr} kcal）。建議連跟 2 週，若體重每週穩跌 0.4–0.6 kg 即為理想赤字。`;
    }
  }

  function renderBodyHistoryList() {
    $('bodyHistoryCount').textContent = `${state.bodyRecords.length} 筆`;
    $('bodyHistoryList').innerHTML = [...state.bodyRecords].reverse().map((r) => {
      const links = [];
      if (r.photoDataUrl) links.push(`<button type="button" class="btn btn-outline btn-xs" data-view-body-photo="${escapeHTML(r.id)}">查看相片</button>`);
      if (isSafeHttpUrl(r.reportLink)) links.push(`<a class="btn btn-outline btn-xs" href="${escapeHTML(r.reportLink)}" target="_blank" rel="noopener noreferrer">報告連結</a>`);
      return `
        <div class="bh-row">
          <div>
            <strong>${escapeHTML(r.date)}</strong> · ${fmt(r.weight)} kg · SMM ${fmt(r.smm)} kg · 體脂 ${fmt(r.pbf)}%
            ${r.note ? `<div class="section-sub">${escapeHTML(r.note)}</div>` : ''}
          </div>
          <div class="row-gap">
            ${links.join('')}
            <button type="button" class="btn btn-ghost btn-xs text-danger" data-del-body="${escapeHTML(r.id)}">刪除</button>
          </div>
        </div>
      `;
    }).join('');
  }

  // ---------- SCREEN 5: APPLE-STYLE USER PROFILE ----------
  function setRingProgress(elId, ratio) {
    const el = $(elId);
    if (!el) return;
    const C = 219.9;
    const clamped = Math.max(0.04, Math.min(1, ratio));
    el.setAttribute('stroke-dashoffset', (C * (1 - clamped)).toFixed(1));
  }

  function renderProfileScreen() {
    const latest = state.bodyRecords[state.bodyRecords.length - 1];
    const base = state.bodyRecords[0];
    const targetW = state.goal.weight || latest?.weight || 70;

    if (latest) {
      $('profScoreBadge').textContent = `HOWBODY ${latest.score ?? '--'} 分`;
      $('profLatestWeight').textContent = fmt(latest.weight);
      const rem = latest.weight - targetW;
      $('profGoalStatus').textContent = rem > 0 ? `距目標 -${rem.toFixed(1)} kg` : '已達成體重目標';
    } else {
      $('profScoreBadge').textContent = 'HOWBODY -- 分';
      $('profLatestWeight').textContent = '--';
      $('profGoalStatus').textContent = '尚未記錄體測';
    }
    $('profGoalDetailText').textContent = `目標體重 ${fmt(state.goal.weight)} kg · 骨骼肌 ≥ ${fmt(state.goal.smm)} kg · 體脂 ${fmt(state.goal.pbf)}%`;

    // Weekly attendance & sets rings
    const today = new Date();
    const dow = today.getDay();
    const mon = new Date(today);
    mon.setDate(today.getDate() + (dow === 0 ? -6 : 1 - dow));
    const monISO = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, '0')}-${String(mon.getDate()).padStart(2, '0')}`;

    const weekWorkouts = state.workouts.filter((w) => w.date >= monISO && w.date <= getTodayISO());
    const weekDays = new Set(weekWorkouts.map((w) => w.date)).size;
    let weekSets = 0;
    weekWorkouts.forEach((w) => { weekSets += getWorkoutStats(w).sets; });

    $('ringAttendVal').textContent = `${weekDays}/4`;
    $('ringSetsVal').textContent = String(weekSets);

    const baseW = base?.weight ?? latest?.weight ?? targetW;
    const curW = latest?.weight ?? baseW;
    const totalToLose = Math.max(0.5, baseW - targetW);
    const lost = Math.max(0, baseW - curW);
    const cutPct = latest ? Math.min(100, Math.round((lost / totalToLose) * 100)) : 0;
    $('ringCutVal').textContent = `${cutPct}%`;

    requestAnimationFrame(() => {
      setRingProgress('ringAttendFg', weekDays / 4);
      setRingProgress('ringSetsFg', weekSets / 50);
      setRingProgress('ringCutFg', cutPct / 100);
    });

    // Lifetime milestones
    let totalVol = 0, bestE1 = 0;
    state.workouts.forEach((w) => {
      totalVol += getWorkoutStats(w).vol;
      (w.exercises || []).forEach((ex) => {
        if (ex.isCardio) return;
        (ex.sets || []).forEach((s) => { bestE1 = Math.max(bestE1, calcE1RM(s.kg, s.reps)); });
      });
    });
    $('profTotalWorkouts').textContent = String(state.workouts.length);
    $('profTotalTons').textContent = `${(totalVol / 1000).toFixed(1)}t`;
    $('profBestPR').textContent = bestE1 > 0 ? `${bestE1.toFixed(0)}kg` : '--';

    // Sync iOS controls
    const sw = $('appleDarkSwitch');
    if (sw) {
      const isDark = state.theme === 'dark';
      sw.classList.toggle('on', isDark);
      sw.setAttribute('aria-checked', String(isDark));
    }
    document.querySelectorAll('#profRestSeg .apple-seg-btn').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.profRest) === state.restPresetSec);
    });
  }

  // ---------- Demo Workouts (with Overwrite Protection STORE-02) ----------
  function loadDemoWorkouts() {
    if (state.workouts.length > 0) {
      if (!confirm(`目前已有 ${state.workouts.length} 節訓練紀錄，確定要用 4 節示範訓練覆蓋現有紀錄嗎？`)) return;
    }
    const demo = [
      {
        id: 'demo_w1', date: daysAgoISO(10), title: '富豪花園：上肢推日 Push', durationMin: 52,
        remark: 'NEWTECH 上斜推胸感覺極佳，狀態飽滿',
        exercises: [
          { exId: 'st3_nt_incline1', name: 'NEWTECH 上斜推胸（掛片式）', brand: 'NEWTECH', category: 'chest', primary: ['chest'], secondary: ['front_delts', 'triceps'], sets: [{ type: 'W', kg: 30, reps: 12 }, { type: 'N', kg: 50, reps: 10 }, { type: 'N', kg: 55, reps: 8 }, { type: 'N', kg: 55, reps: 8 }] },
          { exId: 'st3_nau_chest', name: 'NAUTILUS 美國諾德士胸部推舉機', brand: 'NAUTILUS', category: 'chest', primary: ['chest'], secondary: ['front_delts', 'triceps'], sets: [{ type: 'N', kg: 54, reps: 12 }, { type: 'N', kg: 59, reps: 10 }, { type: 'N', kg: 59, reps: 10 }] },
          { exId: 'st3_nt_shpress', name: 'NEWTECH 臂式坐姿肩推', brand: 'NEWTECH', category: 'shoulders', primary: ['front_delts'], secondary: ['triceps'], sets: [{ type: 'N', kg: 35, reps: 10 }, { type: 'N', kg: 40, reps: 8 }, { type: 'N', kg: 40, reps: 8 }] },
          { exId: 'st3_nau_tridip', name: 'NAUTILUS 美國諾德士三頭肌下壓訓練機', brand: 'NAUTILUS', category: 'arms', primary: ['triceps'], secondary: ['chest'], sets: [{ type: 'N', kg: 50, reps: 12 }, { type: 'N', kg: 54, reps: 10 }] }
        ]
      },
      {
        id: 'demo_w2', date: daysAgoISO(7), title: '富豪花園：上肢拉日 Pull', durationMin: 48,
        remark: '試咗 ROGERS 三向划船機，背闊泵感好強',
        exercises: [
          { exId: 'st3_nt_highpull', name: 'NEWTECH 高位剪刀式下拉訓練器', brand: 'NEWTECH', category: 'back', primary: ['lats'], secondary: ['traps', 'biceps'], sets: [{ type: 'N', kg: 50, reps: 10 }, { type: 'N', kg: 55, reps: 10 }, { type: 'N', kg: 60, reps: 8 }, { type: 'F', kg: 60, reps: 8 }] },
          { exId: 'st3_rog_3wayrow', name: 'ROGERS 擺動式三向划船機', brand: 'ROGERS', category: 'back', primary: ['lats', 'traps'], secondary: ['rear_delts', 'biceps'], sets: [{ type: 'N', kg: 45, reps: 10 }, { type: 'N', kg: 50, reps: 10 }, { type: 'N', kg: 50, reps: 10 }] },
          { exId: 'st3_nau_bicep', name: 'NAUTILUS 美國諾德士二頭肌訓練機', brand: 'NAUTILUS', category: 'arms', primary: ['biceps'], secondary: [], sets: [{ type: 'N', kg: 32, reps: 12 }, { type: 'N', kg: 36, reps: 10 }] },
          { exId: 'st3_nau_ab', name: 'NAUTILUS 美國諾德士卷腹訓練機 Gen3', brand: 'NAUTILUS', category: 'core', primary: ['abs'], secondary: [], sets: [{ type: 'N', kg: 40, reps: 15 }, { type: 'N', kg: 45, reps: 15 }] }
        ]
      },
      {
        id: 'demo_w3', date: daysAgoISO(3), title: '富豪花園：胸肩推日 #2', durationMin: 46,
        remark: '上斜推胸成功加咗 5kg 破 PR！',
        exercises: [
          { exId: 'st3_nt_incline1', name: 'NEWTECH 上斜推胸（掛片式）', brand: 'NEWTECH', category: 'chest', primary: ['chest'], secondary: ['front_delts', 'triceps'], sets: [{ type: 'W', kg: 35, reps: 10 }, { type: 'N', kg: 55, reps: 10 }, { type: 'N', kg: 60, reps: 8 }, { type: 'F', kg: 60, reps: 8 }] },
          { exId: 'st3_nt_pecfly', name: 'NEWTECH 蝴蝶式夾胸訓練器', brand: 'NEWTECH', category: 'chest', primary: ['chest'], secondary: ['front_delts'], sets: [{ type: 'N', kg: 45, reps: 12 }, { type: 'N', kg: 50, reps: 12 }] },
          { exId: 'st3_nt_latraise', name: 'NEWTECH 坐姿側平舉機', brand: 'NEWTECH', category: 'shoulders', primary: ['front_delts'], secondary: ['traps'], sets: [{ type: 'N', kg: 25, reps: 14 }, { type: 'N', kg: 30, reps: 12 }] }
        ]
      },
      {
        id: 'demo_w4', date: daysAgoISO(1), title: '富豪花園：下肢初啟動＋有氧', durationMin: 55,
        remark: '按 HOWBODY 報告補強下肢，哈克深蹲後行 15 分鐘樓梯機',
        exercises: [
          { exId: 'st3_bb_hack', name: 'BOOTY BUILDER 哈克深蹲機', brand: 'BOOTY BUILDER', category: 'legs', primary: ['quads', 'glutes'], secondary: ['hamstrings'], sets: [{ type: 'N', kg: 60, reps: 10 }, { type: 'N', kg: 70, reps: 10 }, { type: 'N', kg: 70, reps: 8 }] },
          { exId: 'st3_nt_legext', name: 'NEWTECH 坐姿腿屈伸 (Leg Extension)', brand: 'NEWTECH', category: 'legs', primary: ['quads'], secondary: [], sets: [{ type: 'N', kg: 45, reps: 12 }, { type: 'N', kg: 50, reps: 12 }] },
          { exId: 'st3_sm_10g', name: 'StairMaster 10G 樓梯機', brand: 'StairMaster', category: 'cardio', primary: ['quads', 'glutes', 'calves'], secondary: [], isCardio: true, sets: [{ type: 'N', durationMin: 15, kg: 0, reps: 1 }] }
        ]
      }
    ];
    saveWorkoutsChecked(demo);
    state.selectedDate = demo[demo.length - 1].date;
    renderHome();
    if (state.tab === 'history') renderHistoryScreen();
    if (state.tab === 'body') renderBodyScreen();
    showToast('已載入 4 節富豪花園示範訓練');
  }

  // ---------- Body Text Parser & Form Reset ----------
  function parseBodyText(raw) {
    if (!raw) return {};
    const m = (res) => {
      for (const re of res) {
        const hit = raw.match(re);
        if (hit && hit[1] && Number.isFinite(parseFloat(hit[1]))) return parseFloat(hit[1]);
      }
      return null;
    };
    const out = {};
    const dm = raw.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (dm) out.date = `${dm[1]}-${dm[2].padStart(2, '0')}-${dm[3].padStart(2, '0')}`;
    out.weight = m([/(?:體重|Weight)\s*[:：]?\s*(\d{2,3}(?:\.\d+)?)/i]);
    out.smm = m([/(?:骨骼肌重?|SMM)\s*[:：]?\s*(\d{1,3}(?:\.\d+)?)/i]);
    out.pbf = m([/(?:體脂率|體脂肪率|PBF)\s*[:：]?\s*(\d{1,2}(?:\.\d+)?)/i]);
    out.bfm = m([/(?:體脂肪量?|BFM)\s*[:：]?\s*(\d{1,3}(?:\.\d+)?)/i]);
    out.visceral = m([/(?:內臟脂肪等級?|Visceral\s*Fat)\s*[:：]?\s*(\d{1,2})/i]);
    out.bmr = m([/(?:基礎代謝率?|BMR)\s*[:：]?\s*(\d{3,4})/i]);
    out.score = m([/(?:綜合得分|InBody\s*評分|Score)\s*[:：]?\s*(\d{2,3})/i]);
    out.whr = m([/(?:腰臀比|WHR)\s*[:：]?\s*(0\.\d{2}|1\.\d{2})/i]);
    out.water = m([/(?:身體總?水分|Total\s*Body\s*Water)\s*[:：]?\s*(\d{2,3}(?:\.\d+)?)/i]);
    out.protein = m([/(?:蛋白質|Protein)\s*[:：]?\s*(\d{1,2}(?:\.\d+)?)/i]);
    out.minerals = m([/(?:無機鹽|礦物質|Minerals)\s*[:：]?\s*(\d{1,2}(?:\.\d+)?)/i]);
    out.metabolicAge = m([/(?:代謝年齡|身體年齡|Metabolic\s*Age)\s*[:：]?\s*(\d{2})/i]);
    out.lbm = m([/(?:去脂體重|瘦體重|LBM|FFM)\s*[:：]?\s*(\d{2,3}(?:\.\d+)?)/i]);
    return out;
  }

  function fillBodyForm(p) {
    let c = 0;
    const pairs = [
      ['date','bfDate'],['weight','bfWeight'],['smm','bfSmm'],['pbf','bfPbf'],['bfm','bfBfm'],
      ['visceral','bfVisceral'],['bmr','bfBmr'],['score','bfScore'],['whr','bfWhr'],
      ['water','bfWater'],['protein','bfProtein'],['minerals','bfMinerals'],['metabolicAge','bfMetaAge'],['lbm','bfLbm']
    ];
    pairs.forEach(([k, id]) => { if (p[k] != null && $(id)) { $(id).value = p[k]; c++; } });
    return c;
  }

  function resetBodyEntrySheet() {
    state.bodyFormToken++;
    state.currentPhoto = null;
    $('bodyEntryForm').reset();
    $('bfDate').value = getTodayISO();
    $('photoInput').value = '';
    $('photoPreviewWrap').hidden = true;
    $('photoPreviewImg').removeAttribute('src');
    $('ocrStatus').textContent = '';
    $('reportLinkInput').value = '';
    $('rawTextInput').value = '';
    setAlert('bodyFormAlert', '');
  }

  // ---------- Event Wiring ----------
  function bindEvents() {
    // Cross-tab localStorage sync with draft conflict detection (STORE-03)
    window.addEventListener('storage', (e) => {
      if (e.key === KEYS.draft) {
        const remote = (() => { try { return JSON.parse(e.newValue || 'null'); } catch { return null; } })();
        if (!remote && state.activeWorkout) {
          clearInterval(state.elapsedTimer);
          clearRestTimer(false);
          state.activeWorkout = null;
          minimizeFocusSheet();
          $('btnResumeBanner').hidden = true;
          showToast('另一分頁已結束或放棄訓練草稿，已同步關閉。');
        } else if (remote && (!state.activeWorkout || (remote.rev || 0) > (state.activeWorkout.rev || 0))) {
          state.activeWorkout = remote;
          $('btnResumeBanner').hidden = !$('activeWorkoutSheet').hidden;
          startElapsedClock();
          if (!$('activeWorkoutSheet').hidden) renderActiveWorkout();
        }
        return;
      }
      if (Object.values(KEYS).includes(e.key)) {
        const localDraft = state.activeWorkout;
        loadState();
        if (localDraft && (!state.activeWorkout || (localDraft.rev || 0) > (state.activeWorkout.rev || 0))) {
          state.activeWorkout = localDraft;
          $('btnResumeBanner').hidden = !$('activeWorkoutSheet').hidden;
        }
        switchTab(state.tab);
      }
    });

    // Recalculate rest timer immediately on returning from mobile lock screen
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.restEndsAt) tickRestTimer();
    });

    document.querySelectorAll('.bnav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    $('btnToggleTheme').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      if (state.tab === 'body') renderBodyScreen();
      if (state.tab === 'profile') renderProfileScreen();
    });

    // Screen 5: Apple Profile Page Controls
    $('appleDarkSwitch').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      renderProfileScreen();
    });
    $('profRestSeg').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-prof-rest]');
      if (!btn) return;
      state.restPresetSec = Number(btn.dataset.profRest);
      try { localStorage.setItem(KEYS.restPref, String(state.restPresetSec)); } catch { /* ignore */ }
      syncRestPresetButtons();
      renderProfileScreen();
      showToast(`預設組間休息已設為 ${state.restPresetSec} 秒`);
    });
    $('btnProfQuickWorkout').addEventListener('click', () => startWorkout({ title: '富豪花園重訓' }));
    $('btnProfQuickBody').addEventListener('click', () => {
      resetBodyEntrySheet();
      $('bodyEntrySheet').showModal();
    });
    $('btnProfEditGoals').addEventListener('click', () => $('btnOpenSettings').click());
    $('btnProfOpenSettings').addEventListener('click', () => $('btnOpenSettings').click());
    $('btnProfDemo').addEventListener('click', () => {
      loadDemoWorkouts();
      renderProfileScreen();
    });
    $('btnProfExportJson').addEventListener('click', () => $('btnExportJSON').click());
    $('btnProfExportCsv').addEventListener('click', () => $('btnExportCSV').click());
    $('btnResumeBanner').addEventListener('click', openFocusSheet);

    // Home heatmap controls
    document.querySelectorAll('[data-heat-metric]').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('[data-heat-metric]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        state.heatMetric = b.dataset.heatMetric;
        renderHomeHeatmap();
      });
    });

    document.querySelectorAll('[data-heat-days]').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('[data-heat-days]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        state.heatDays = b.dataset.heatDays === 'all' ? 'all' : Number(b.dataset.heatDays);
        renderHomeHeatmap();
      });
    });

    $('tab-home').addEventListener('click', (e) => {
      const mGroup = e.target.closest('.anat-muscle-group');
      if (mGroup) return openMuscleSheet(mGroup.dataset.muscle);
      const chip = e.target.closest('[data-open-muscle]');
      if (chip) return openMuscleSheet(chip.dataset.openMuscle);
    });

    // A11Y-01: Keyboard activation for SVG muscle groups
    $('tab-home').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const mGroup = e.target.closest('.anat-muscle-group');
      if (mGroup) {
        e.preventDefault();
        openMuscleSheet(mGroup.dataset.muscle);
      }
    });

    $('btnQuickDemo').addEventListener('click', loadDemoWorkouts);

    // Muscle Detail Sheet
    $('btnCloseMuscleSheet').addEventListener('click', () => $('muscleDetailSheet').close());
    $('btnMdOpenFullLib').addEventListener('click', () => {
      $('muscleDetailSheet').close();
      openExercisePicker(state.activeWorkout ? 'add' : 'browse', state.selectedMuscleId, 'freedb');
    });
    $('mdMachineList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-start-with-ex]');
      if (!btn) return;
      const ex = DATA.SHATIN3_EXERCISES.find((x) => x.id === btn.dataset.startWithEx);
      if (!ex) return;
      $('muscleDetailSheet').close();
      if (state.activeWorkout) {
        state.activeWorkout.exercises.push(makeExerciseItem(ex, state.activeWorkout.date, state.activeWorkout.id));
        persistDraft();
        openFocusSheet();
      } else {
        startWorkout({ title: `${getMuscleName(state.selectedMuscleId)}強化訓練`, exercises: [makeExerciseItem(ex)] });
      }
    });

    // Workout Launcher & Inline Visual Explorer
    $('btnStartEmpty').addEventListener('click', () => startWorkout({ title: '富豪花園重訓' }));
    $('routineCardsGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-start-routine]');
      if (!btn) return;
      const tpl = DATA.PRESET_TEMPLATES.find((t) => t.id === btn.dataset.startRoutine);
      if (!tpl) return;
      const exs = tpl.exerciseIds.map((id) => DATA.SHATIN3_EXERCISES.find((x) => x.id === id)).filter(Boolean).map((ex) => makeExerciseItem(ex));
      startWorkout({ title: tpl.name, remark: tpl.remark, exercises: exs });
    });

    // Inline Explorer Controls
    document.querySelectorAll('[data-inline-src]').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('[data-inline-src]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        state.inlineSrc = b.dataset.inlineSrc;
        state.inlineLimit = 40;
        renderWorkoutScreen();
      });
    });
    $('inlineSearchInput').addEventListener('input', (e) => { state.inlineSearch = e.target.value; state.inlineLimit = 40; renderWorkoutScreen(); });
    $('inlineCatSidebar').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      document.querySelectorAll('#inlineCatSidebar .cat-tab').forEach((x) => x.classList.remove('active'));
      btn.classList.add('active');
      state.inlineCat = btn.dataset.cat;
      state.inlineLimit = 40;
      renderWorkoutScreen();
    });
    $('inlineEquipPills').addEventListener('click', (e) => {
      const pill = e.target.closest('[data-eq]');
      if (!pill) return;
      document.querySelectorAll('#inlineEquipPills .eq-pill').forEach((x) => x.classList.remove('active'));
      pill.classList.add('active');
      state.inlineEquip = pill.dataset.eq;
      state.inlineLimit = 40;
      renderWorkoutScreen();
    });

    const handleCardGridClick = (e, fromSheet) => {
      const infoBtn = e.target.closest('[data-info-ex]');
      if (infoBtn) {
        e.stopPropagation();
        openExerciseInfo(infoBtn.dataset.infoEx);
        return;
      }
      const moreBtn = e.target.closest('[data-load-more]');
      if (moreBtn) {
        if (moreBtn.dataset.loadMore === 'inline') { state.inlineLimit += 40; renderWorkoutScreen(); }
        else { state.pickerLimit += 40; renderPickerList(); }
        return;
      }
      const card = e.target.closest('[data-pick-ex]');
      if (!card) return;
      const ex = findExerciseById(card.dataset.pickEx);
      if (!ex) return;
      if (fromSheet) $('exercisePickerSheet').close();
      if (state.activeWorkout) {
        state.activeWorkout.exercises.push(makeExerciseItem(ex, state.activeWorkout.date, state.activeWorkout.id));
        persistDraft();
        renderActiveWorkout();
        if (!fromSheet) openFocusSheet();
        showToast(`已加入：${ex.name}`);
      } else {
        startWorkout({ title: `${ex.name.slice(0, 16)}`, exercises: [makeExerciseItem(ex)] });
      }
    };

    const handleCardGridKeydown = (e, fromSheet) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest('button')) return; // native button handles its own click
      const card = e.target.closest('[data-pick-ex]');
      if (!card) return;
      e.preventDefault();
      handleCardGridClick({ target: card, stopPropagation() {} }, fromSheet);
    };

    $('inlineLibraryGrid').addEventListener('click', (e) => handleCardGridClick(e, false));
    $('inlineLibraryGrid').addEventListener('keydown', (e) => handleCardGridKeydown(e, false));

    // Exercise Info Dialog
    $('btnCloseExInfo').addEventListener('click', () => $('exerciseInfoDialog').close());
    $('btnExInfoStart').addEventListener('click', () => {
      const ex = state.infoEx;
      if (!ex) return;
      $('exerciseInfoDialog').close();
      if ($('exercisePickerSheet').open) $('exercisePickerSheet').close();
      if (state.activeWorkout) {
        state.activeWorkout.exercises.push(makeExerciseItem(ex, state.activeWorkout.date, state.activeWorkout.id));
        persistDraft();
        openFocusSheet();
        showToast(`已加入：${ex.name}`);
      } else {
        startWorkout({ title: `${ex.name.slice(0, 16)}`, exercises: [makeExerciseItem(ex)] });
      }
    });

    // Active Workout Focus Sheet
    $('btnMinimizeWorkout').addEventListener('click', minimizeFocusSheet);
    $('btnFinishWorkout').addEventListener('click', finishAndSaveWorkout);
    $('btnAddExInWorkout').addEventListener('click', () => openExercisePicker('add', null));
    $('btnDiscardWorkout').addEventListener('click', () => {
      if (!confirm('確定放棄此次未儲存的訓練？')) return;
      clearInterval(state.elapsedTimer);
      clearRestTimer(false);
      state.activeWorkout = null;
      persistDraft();
      minimizeFocusSheet();
      $('btnResumeBanner').hidden = true;
    });

    ['activeTitleInput', 'activeDateInput', 'activeRemarkInput'].forEach((id) => {
      $(id).addEventListener('input', () => {
        if (!state.activeWorkout) return;
        state.activeWorkout.title = $('activeTitleInput').value;
        state.activeWorkout.date = $('activeDateInput').value;
        state.activeWorkout.remark = $('activeRemarkInput').value;
        persistDraft();
      });
    });

    $('activeExerciseList').addEventListener('input', (e) => {
      const inp = e.target.closest('[data-inp]');
      if (!inp || !state.activeWorkout) return;
      const ei = Number(inp.dataset.ei), si = Number(inp.dataset.si);
      const val = inp.value === '' ? '' : Number(inp.value);
      state.activeWorkout.exercises[ei].sets[si][inp.dataset.inp] = val;
      persistDraft();
    });

    $('activeExerciseList').addEventListener('click', (e) => {
      if (!state.activeWorkout) return;
      const infoBtn = e.target.closest('[data-active-info]');
      if (infoBtn) {
        openExerciseInfo(infoBtn.dataset.activeInfo);
        return;
      }
      const doneBtn = e.target.closest('[data-toggle-done]');
      if (doneBtn) {
        const [ei, si] = doneBtn.dataset.toggleDone.split(':').map(Number);
        const ex = state.activeWorkout.exercises[ei];
        const s = ex.sets[si];
        if (!s.done) {
          if (ex.isCardio) {
            if (clampNum(s.durationMin, 1, 600) === null) return setAlert('activeWorkoutAlert', '請先輸入有效分鐘數 (1–600) 再勾選。');
          } else {
            const kg = clampNum(s.kg, 0, 1000);
            const reps = clampNum(s.reps, 1, 500);
            if (kg === null || reps === null || !Number.isInteger(reps)) {
              return setAlert('activeWorkoutAlert', '請輸入有效重量 (≥0) 與正整數次數再勾選。');
            }
          }
          setAlert('activeWorkoutAlert', '');
        }
        s.done = !s.done;
        persistDraft();
        renderActiveWorkout();
        if (s.done) startRestTimer(state.restPresetSec);
        return;
      }
      const typeBtn = e.target.closest('[data-cycle-type]');
      if (typeBtn) {
        const [ei, si] = typeBtn.dataset.cycleType.split(':').map(Number);
        const order = ['N', 'W', 'F'];
        const cur = state.activeWorkout.exercises[ei].sets[si].type || 'N';
        state.activeWorkout.exercises[ei].sets[si].type = order[(order.indexOf(cur) + 1) % order.length];
        persistDraft();
        renderActiveWorkout();
        return;
      }
      const addSet = e.target.closest('[data-add-active-set]');
      if (addSet) {
        const ex = state.activeWorkout.exercises[Number(addSet.dataset.addActiveSet)];
        const fallbackKg = ex.equipType === 'bodyweight' ? 0 : '';
        const last = ex.sets[ex.sets.length - 1] || (ex.isCardio ? { durationMin: 15, kg: 0, reps: 1 } : { kg: fallbackKg, reps: 10 });
        ex.sets.push(ex.isCardio ? { type: 'N', durationMin: last.durationMin, kg: 0, reps: 1, done: false } : { type: 'N', kg: last.kg, reps: last.reps, done: false });
        persistDraft();
        renderActiveWorkout();
        return;
      }
      const delEx = e.target.closest('[data-del-active-ex]');
      if (delEx) {
        state.activeWorkout.exercises.splice(Number(delEx.dataset.delActiveEx), 1);
        persistDraft();
        renderActiveWorkout();
      }
    });

    // Global Rest Timer Controls
    $('restPresets').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rest-preset]');
      if (!btn) return;
      state.restPresetSec = Number(btn.dataset.restPreset);
      try { localStorage.setItem(KEYS.restPref, String(state.restPresetSec)); } catch { /* ignore */ }
      startRestTimer(state.restPresetSec);
    });
    $('btnRestMinus').addEventListener('click', () => {
      if (state.restEndsAt) { state.restEndsAt = Math.max(Date.now() + 3000, state.restEndsAt - 15000); if (state.activeWorkout) persistDraft(); tickRestTimer(); }
    });
    $('btnRestPlus').addEventListener('click', () => {
      if (state.restEndsAt) { state.restEndsAt += 15000; if (state.activeWorkout) persistDraft(); tickRestTimer(); }
    });
    $('btnRestSkip').addEventListener('click', () => clearRestTimer(true));

    // Exercise Picker Sheet
    $('btnClosePicker').addEventListener('click', () => $('exercisePickerSheet').close());
    document.querySelectorAll('[data-picker-src]').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('[data-picker-src]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        state.pickerSrc = b.dataset.pickerSrc;
        state.pickerLimit = 40;
        renderPickerList();
      });
    });
    $('btnLoadFreeDb').addEventListener('click', () => fetchFreeExerciseDb(false));
    $('pickerSearchInput').addEventListener('input', (e) => { state.pickerSearch = e.target.value; state.pickerLimit = 40; renderPickerList(); });
    $('pickerCatSidebar').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      document.querySelectorAll('#pickerCatSidebar .cat-tab').forEach((x) => x.classList.remove('active'));
      btn.classList.add('active');
      state.pickerCat = btn.dataset.cat;
      state.pickerMuscle = null;
      state.pickerLimit = 40;
      renderPickerList();
    });
    $('pickerEquipPills').addEventListener('click', (e) => {
      const pill = e.target.closest('[data-eq]');
      if (!pill) return;
      document.querySelectorAll('#pickerEquipPills .eq-pill').forEach((x) => x.classList.remove('active'));
      pill.classList.add('active');
      state.pickerEquip = pill.dataset.eq;
      state.pickerLimit = 40;
      renderPickerList();
    });
    $('btnClearPickerMuscle').addEventListener('click', () => { state.pickerMuscle = null; renderPickerList(); });
    $('pickerResultsList').addEventListener('click', (e) => handleCardGridClick(e, true));
    $('pickerResultsList').addEventListener('keydown', (e) => handleCardGridKeydown(e, true));

    // Calendar & History Feed
    $('btnCalPrev').addEventListener('click', () => { state.calMonth--; if (state.calMonth < 0) { state.calMonth = 11; state.calYear--; } renderCalendarGrid(); });
    $('btnCalNext').addEventListener('click', () => { state.calMonth++; if (state.calMonth > 11) { state.calMonth = 0; state.calYear++; } renderCalendarGrid(); });
    $('calendarGrid').addEventListener('click', (e) => {
      const c = e.target.closest('[data-cal-day]');
      if (!c) return;
      state.selectedDate = c.dataset.calDay;
      renderCalendarGrid();
      renderSelectedDayBar();
    });
    $('btnSaveRemark').addEventListener('click', () => {
      const next = { ...state.dayRemarks };
      const txt = $('dayRemarkInput').value.trim();
      if (txt) next[state.selectedDate] = txt.slice(0, 200);
      else delete next[state.selectedDate];
      saveRemarksChecked(next);
      showToast(txt ? `已儲存 ${state.selectedDate} Remark` : `已清除 ${state.selectedDate} Remark`);
    });
    $('btnLogSelectedDate').addEventListener('click', () => startWorkout({ date: state.selectedDate, title: '富豪花園重訓' }));

    $('workoutFeedList').addEventListener('click', (e) => {
      const edit = e.target.closest('[data-feed-edit]');
      if (edit) {
        const w = state.workouts.find((x) => x.id === edit.dataset.feedEdit);
        if (w) {
          startWorkout({
            id: w.id, date: w.date, title: w.title, remark: w.remark,
            originalDurationMin: w.durationMin,
            originalCreatedAt: w.createdAt || null,
            exercises: w.exercises.map((ex) => ({ ...ex, sets: ex.sets.map((s) => ({ ...s, done: true })) }))
          });
        }
        return;
      }
      const del = e.target.closest('[data-feed-del]');
      if (del) {
        if (!confirm('確定刪除此筆訓練紀錄？')) return;
        saveWorkoutsChecked(state.workouts.filter((x) => x.id !== del.dataset.feedDel));
        renderHistoryScreen();
        renderHome();
        showToast('已刪除訓練');
      }
    });

    // Body Screen & Intake Sheet
    $('btnOpenBodyForm').addEventListener('click', () => {
      resetBodyEntrySheet();
      $('bodyEntrySheet').showModal();
    });
    $('btnCloseBodySheet').addEventListener('click', () => {
      resetBodyEntrySheet();
      $('bodyEntrySheet').close();
    });
    $('bodyEntrySheet').addEventListener('close', () => {
      state.bodyFormToken++;
    });
    $('btnClosePhotoView').addEventListener('click', () => $('photoViewDialog').close());

    document.querySelectorAll('[data-bmode]').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('[data-bmode]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        $('bHelperPhoto').hidden = b.dataset.bmode !== 'photo';
        $('bHelperText').hidden = b.dataset.bmode !== 'text';
      });
    });

    $('photoInput').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      // BODY-06: Bump token on every photo change so stale compress/OCR jobs never overwrite newer photo
      const token = ++state.bodyFormToken;
      setAlert('bodyFormAlert', '');
      $('ocrStatus').textContent = '';
      try {
        const compressed = await compressImageToDataUrl(f);
        if (token !== state.bodyFormToken) return;
        state.currentPhoto = compressed;
        $('photoPreviewImg').src = compressed;
        $('photoPreviewWrap').hidden = false;
      } catch (err) {
        if (token === state.bodyFormToken) setAlert('bodyFormAlert', err.message || '圖片處理失敗');
      }
    });
    $('btnRemovePhoto').addEventListener('click', () => {
      state.bodyFormToken++;
      state.currentPhoto = null;
      $('photoPreviewWrap').hidden = true;
      $('photoPreviewImg').removeAttribute('src');
      $('photoInput').value = '';
      $('ocrStatus').textContent = '';
    });
    $('btnRunOCR').addEventListener('click', async () => {
      if (!state.currentPhoto) return;
      const photoSnap = state.currentPhoto;
      const token = ++state.bodyFormToken;
      $('ocrStatus').textContent = '載入 OCR 中（需連線）...';
      try {
        if (!window.Tesseract) {
          await new Promise((res, rej) => {
            const s = document.createElement('script');
            s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
            s.crossOrigin = 'anonymous';
            s.onload = res; s.onerror = rej;
            document.head.appendChild(s);
          });
        }
        const out = await window.Tesseract.recognize(photoSnap, 'eng+chi_tra');
        if (token !== state.bodyFormToken || state.currentPhoto !== photoSnap) return;
        const c = fillBodyForm(parseBodyText(out?.data?.text || ''));
        $('ocrStatus').textContent = `已填入 ${c} 個欄位，請核對確認。`;
      } catch {
        if (token === state.bodyFormToken) $('ocrStatus').textContent = 'OCR 失敗（請確認網絡連線）或改用手動輸入。';
      }
    });
    $('btnParseBodyText').addEventListener('click', () => {
      const c = fillBodyForm(parseBodyText($('rawTextInput').value));
      setAlert('bodyFormAlert', c ? '' : '未能從文字中辨識出數值，請手動輸入。');
      if (c) showToast(`已填入 ${c} 個欄位`);
    });

    $('bodyEntryForm').addEventListener('submit', (e) => {
      e.preventDefault();
      setAlert('bodyFormAlert', '');
      const date = $('bfDate').value;
      const weight = clampNum($('bfWeight').value, 20, 300);
      if (!isISODate(date) || weight === null) {
        return setAlert('bodyFormAlert', '請填寫有效日期與合理體重 (20–300 kg)。');
      }
      const rawPbf = $('bfPbf').value !== '' ? clampNum($('bfPbf').value, 2, 70) : null;
      if ($('bfPbf').value !== '' && rawPbf === null) return setAlert('bodyFormAlert', '體脂率需介乎 2–70%。');
      let pbf = rawPbf;
      const rawBfm = $('bfBfm').value !== '' ? clampNum($('bfBfm').value, 0.5, 180) : null;
      if ($('bfBfm').value !== '' && (rawBfm === null || rawBfm >= weight)) {
        return setAlert('bodyFormAlert', '體脂肪量必須小於體重且介乎 0.5–180 kg。');
      }
      let bfm = rawBfm;
      if (pbf !== null && bfm === null) bfm = Number(((weight * pbf) / 100).toFixed(1));
      if (bfm !== null && pbf === null) {
        const derivedPbf = Number(((bfm / weight) * 100).toFixed(1));
        if (derivedPbf < 2 || derivedPbf > 70) {
          return setAlert('bodyFormAlert', '依體重與體脂肪推算之體脂率超出合理範圍 (2–70%)，請檢查輸入。');
        }
        pbf = derivedPbf;
      }
      const smmVal = $('bfSmm').value !== '' ? clampNum($('bfSmm').value, 5, 150) : null;
      if ($('bfSmm').value !== '' && (smmVal === null || smmVal >= weight)) {
        return setAlert('bodyFormAlert', '骨骼肌重必須小於體重且介乎 5–150 kg。');
      }
      const lbmVal = $('bfLbm').value !== '' ? clampNum($('bfLbm').value, 15, 200) : null;
      if ($('bfLbm').value !== '' && (lbmVal === null || lbmVal > weight)) {
        return setAlert('bodyFormAlert', '去脂體重 (LBM) 不能大於體重。');
      }

      const rawLink = $('reportLinkInput').value.trim();
      if (rawLink && !isSafeHttpUrl(rawLink)) return setAlert('bodyFormAlert', '報告連結必須為 http:// 或 https:// 網址。');

      const segFat = sanitizeSegObj({
        leftArm: numOrNull($('bfSegFLa').value),
        rightArm: numOrNull($('bfSegFRa').value),
        trunk: numOrNull($('bfTrunkFat').value),
        leftLeg: numOrNull($('bfSegFLl').value),
        rightLeg: numOrNull($('bfSegFRl').value)
      });
      const segMuscle = sanitizeSegObj({
        leftArm: numOrNull($('bfSegMLa').value),
        rightArm: numOrNull($('bfSegMRa').value),
        trunk: numOrNull($('bfSegMTr').value),
        leftLeg: numOrNull($('bfSegMLl').value),
        rightLeg: numOrNull($('bfSegMRl').value)
      });

      const nextRecord = sanitizeBodyRecord({
        id: `body_${Date.now()}`, date, weight,
        smm: smmVal, pbf, bfm, lbm: lbmVal,
        visceral: numOrNull($('bfVisceral').value), bmr: numOrNull($('bfBmr').value),
        score: numOrNull($('bfScore').value), whr: numOrNull($('bfWhr').value),
        water: numOrNull($('bfWater').value), protein: numOrNull($('bfProtein').value),
        minerals: numOrNull($('bfMinerals').value), metabolicAge: numOrNull($('bfMetaAge').value),
        segFat, segMuscle,
        reportLink: rawLink,
        note: $('bfNote').value.trim(),
        photoDataUrl: state.currentPhoto
      });

      try {
        saveBodyChecked([...state.bodyRecords, nextRecord]);
      } catch {
        return setAlert('bodyFormAlert', '儲存空間已滿（相片過大或紀錄過多），請移除相片或先備份舊資料後重試。');
      }

      resetBodyEntrySheet();
      $('bodyEntrySheet').close();
      renderBodyScreen();
      renderHome();
      showToast('已儲存新體測紀錄');
    });

    document.querySelectorAll('[data-seg-mode]').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('[data-seg-mode]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        state.segBodyMode = b.dataset.segMode;
        const latest = state.bodyRecords[state.bodyRecords.length - 1];
        if (latest) renderSegmentalBodyDiagram(latest);
      });
    });

    document.querySelectorAll('[data-bseries]').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('[data-bseries]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        state.bodySeries = b.dataset.bseries;
        renderBodyTrendChart();
      });
    });

    $('e1rmSelect').addEventListener('change', renderE1RMAnalytics);
    $('tdeeActivityPills').addEventListener('click', (e) => {
      const p = e.target.closest('[data-mult]');
      if (!p) return;
      document.querySelectorAll('#tdeeActivityPills .t-pill').forEach((x) => x.classList.remove('active'));
      p.classList.add('active');
      state.tdeeMult = Number(p.dataset.mult);
      renderTDEE();
    });

    $('bodyHistoryList').addEventListener('click', (e) => {
      const viewPhoto = e.target.closest('[data-view-body-photo]');
      if (viewPhoto) {
        const r = state.bodyRecords.find((x) => x.id === viewPhoto.dataset.viewBodyPhoto);
        if (r?.photoDataUrl) {
          $('photoViewTitle').textContent = `體測報告相片（${r.date}）`;
          $('photoViewImg').src = r.photoDataUrl;
          $('photoViewDialog').showModal();
        }
        return;
      }
      const del = e.target.closest('[data-del-body]');
      if (!del) return;
      if (state.bodyRecords.length <= 1) return showToast('最少需保留 1 筆基線體測紀錄');
      if (!confirm('確定刪除此筆體測紀錄？')) return;
      saveBodyChecked(state.bodyRecords.filter((x) => x.id !== del.dataset.delBody));
      renderBodyScreen();
      renderHome();
    });

    // Settings Sheet
    $('btnOpenSettings').addEventListener('click', () => {
      setAlert('settingsAlert', '');
      $('setGoalWeight').value = state.goal.weight ?? '';
      $('setGoalSmm').value = state.goal.smm ?? '';
      $('setGoalPbf').value = state.goal.pbf ?? '';
      $('settingsSheet').showModal();
    });
    $('btnCloseSettings').addEventListener('click', () => $('settingsSheet').close());
    $('btnSaveGoals').addEventListener('click', () => {
      const g = sanitizeGoal({ weight: $('setGoalWeight').value, smm: $('setGoalSmm').value, pbf: $('setGoalPbf').value });
      saveGoalChecked(g);
      $('settingsSheet').close();
      renderHome();
      if (state.tab === 'body') renderBodyScreen();
      showToast('已更新目標');
    });
    $('btnSettingsDemo').addEventListener('click', () => { $('settingsSheet').close(); loadDemoWorkouts(); });
    $('btnExportJSON').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify({ version: 3, exportedAt: new Date().toISOString(), goal: state.goal, bodyRecords: state.bodyRecords, workouts: state.workouts, dayRemarks: state.dayRemarks }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `marco_fit_backup_${getTodayISO()}.json`; a.click();
      showToast('已下載完整 JSON 備份');
    });
    $('btnExportCSV').addEventListener('click', () => {
      const h = ['date','weight','smm','pbf','bfm','visceral','bmr','score','whr','note'];
      const rows = [h.join(','), ...state.bodyRecords.map((r) => h.map((k) => csvCell(r[k] ?? '')).join(','))];
      const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `howbody_${getTodayISO()}.csv`; a.click();
      showToast('已匯出 CSV');
    });
    $('importFileInput').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      setAlert('settingsAlert', '');
      try {
        const d = JSON.parse(await f.text());
        if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('JSON 根結構無效');

        // STORE-02: Strict validation for v3/v4 (bodyRecords/workouts) & legacy v1 (records) without silent drops
        const hasBody = Object.prototype.hasOwnProperty.call(d, 'bodyRecords') || Object.prototype.hasOwnProperty.call(d, 'records');
        const hasWorkouts = Object.prototype.hasOwnProperty.call(d, 'workouts');
        if (!hasBody && !hasWorkouts) throw new Error('備份檔缺少 bodyRecords / records 或 workouts 陣列');

        const rawBodyArr = Object.prototype.hasOwnProperty.call(d, 'bodyRecords') ? d.bodyRecords : (Object.prototype.hasOwnProperty.call(d, 'records') ? d.records : null);
        const rawWorkoutsArr = hasWorkouts ? d.workouts : null;
        if (rawBodyArr !== null && !Array.isArray(rawBodyArr)) throw new Error('bodyRecords / records 必須是陣列');
        if (rawWorkoutsArr !== null && !Array.isArray(rawWorkoutsArr)) throw new Error('workouts 必須是陣列');

        const nextBody = [];
        if (rawBodyArr) {
          const seenBodyIds = new Set();
          rawBodyArr.forEach((item, i) => {
            const clean = sanitizeBodyRecord(item, i);
            if (!clean) throw new Error(`第 ${i + 1} 筆體測紀錄無效（缺少有效日期或體重）`);
            if (seenBodyIds.has(clean.id)) throw new Error(`體測紀錄出現重複 ID：${clean.id}`);
            seenBodyIds.add(clean.id);
            nextBody.push(clean);
          });
        } else {
          nextBody.push(...state.bodyRecords);
        }

        const nextWorkouts = [];
        if (rawWorkoutsArr) {
          const seenWkIds = new Set();
          rawWorkoutsArr.forEach((item, i) => {
            const clean = sanitizeWorkout(item, i);
            if (!clean) throw new Error(`第 ${i + 1} 筆訓練紀錄無效（缺少有效日期或動作組數）`);
            if (seenWkIds.has(clean.id)) throw new Error(`訓練紀錄出現重複 ID：${clean.id}`);
            seenWkIds.add(clean.id);
            nextWorkouts.push(clean);
          });
        } else {
          nextWorkouts.push(...state.workouts);
        }

        const nextGoal = d.goal ? sanitizeGoal(d.goal) : { ...state.goal };
        const nextRemarks = d.dayRemarks ? sanitizeRemarks(d.dayRemarks) : { ...state.dayRemarks };

        const summary = `確定還原此備份？將覆蓋為：\n• 體測紀錄：${nextBody.length} 筆\n• 訓練紀錄：${nextWorkouts.length} 節\n• 每日備註：${Object.keys(nextRemarks).length} 筆`;
        if (!confirm(summary)) return;

        // STORE-01: Single-key atomic snapshot commit (never leaves partial state on QuotaExceeded)
        commitSnapshot({ bodyRecords: nextBody, workouts: nextWorkouts, goal: nextGoal, dayRemarks: nextRemarks });

        // STORE-03: Discard any stale active draft editing an overwritten workout ID
        if (state.activeWorkout && state.activeWorkout.id) {
          clearInterval(state.elapsedTimer);
          clearRestTimer(false);
          state.activeWorkout = null;
          persistDraft();
          minimizeFocusSheet();
          $('btnResumeBanner').hidden = true;
        }

        $('settingsSheet').close();
        switchTab(state.tab);
        showToast(`還原成功：${nextBody.length} 筆體測、${nextWorkouts.length} 節訓練`);
      } catch (err) {
        setAlert('settingsAlert', `還原失敗：${err.message || '無效的 JSON 備份檔'}`);
      } finally {
        e.target.value = '';
      }
    });
    $('btnResetWorkouts').addEventListener('click', () => {
      if (!confirm('確定清空全部訓練紀錄？（會保留你的 HOWBODY 基線）')) return;
      saveWorkoutsChecked([]);
      saveRemarksChecked({});
      $('settingsSheet').close();
      switchTab(state.tab);
      showToast('已清空訓練紀錄');
    });
    $('btnLockApp').addEventListener('click', lockApp);
  }

  // ---------- AES-256-GCM Password Gate (PBKDF2-SHA256 via Web Crypto API) ----------
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function decryptBaselineVault(password) {
    const vault = DATA.ENCRYPTED_BASELINE_VAULT;
    if (!vault) throw new Error('加密資料不存在');
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('請使用 HTTPS 網址（例如 GitHub Pages）以啟用 AES-256 加密解鎖');
    }
    const enc = new TextEncoder();
    const baseKey = await window.crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    const aesKey = await window.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: b64ToBytes(vault.salt), iterations: vault.iter, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(vault.iv) },
      aesKey,
      b64ToBytes(vault.ct)
    );
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  function readStoredAuth() {
    const salt = DATA.ENCRYPTED_BASELINE_VAULT?.salt;
    for (const store of [sessionStorage, localStorage]) {
      try {
        const parsed = JSON.parse(store.getItem(KEYS.auth) || 'null');
        if (parsed && parsed.unlocked && parsed.salt === salt) return parsed;
      } catch { /* ignore */ }
    }
    return null;
  }

  function revealUnlockedApp(profile) {
    if (profile && typeof profile === 'object') state.userProfile = profile;
    const ov = $('authLockOverlay');
    ov.hidden = true;
    ov.style.display = 'none';
    $('appFrame').hidden = false;
    loadState();
    switchTab(state.tab);
    fetchFreeExerciseDb(true);
  }

  function lockApp() {
    try { localStorage.removeItem(KEYS.auth); } catch { /* ignore */ }
    try { sessionStorage.removeItem(KEYS.auth); } catch { /* ignore */ }
    $('appFrame').hidden = true;
    const ov = $('authLockOverlay');
    ov.style.display = '';
    ov.hidden = false;
    $('authPassInput').value = '';
    $('authErrorMsg').hidden = true;
    $('authPassInput').focus();
  }

  function initAuthGate() {
    // Apply saved theme immediately so the lock screen matches user preference
    try { applyTheme(localStorage.getItem(KEYS.theme) === 'dark' ? 'dark' : 'light'); } catch { applyTheme('light'); }

    bindEvents();

    $('authLockForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = $('authPassInput').value.trim();
      const errEl = $('authErrorMsg');
      const btn = $('btnAuthUnlock');
      if (!pw) return;
      errEl.hidden = true;
      btn.disabled = true;
      btn.textContent = '解密驗證中...';
      try {
        const payload = await decryptBaselineVault(pw);
        const token = { unlocked: true, salt: DATA.ENCRYPTED_BASELINE_VAULT.salt, profile: payload.profile || null, at: Date.now() };
        try { sessionStorage.setItem(KEYS.auth, JSON.stringify(token)); } catch { /* ignore */ }
        if ($('authRememberChk').checked) {
          try { localStorage.setItem(KEYS.auth, JSON.stringify(token)); } catch { /* ignore */ }
        }
        // Load existing device state first, then auto-seed or hydrate Marco's decrypted baseline
        loadState();
        if (payload.baseline) {
          const cleanBase = sanitizeBodyRecord(payload.baseline);
          if (cleanBase) {
            if (!state.bodyRecords.length) {
              const nextGoal = payload.goal ? sanitizeGoal(payload.goal) : state.goal;
              try { commitSnapshot({ bodyRecords: [cleanBase], goal: nextGoal }); } catch { /* ignore */ }
            } else {
              let patched = false;
              const nextRecs = state.bodyRecords.map((r) => {
                if (r.id !== cleanBase.id) return r;
                const copy = { ...r };
                ['lbm', 'water', 'protein', 'minerals', 'metabolicAge', 'segFat', 'segMuscle'].forEach((k) => {
                  if (copy[k] == null && cleanBase[k] != null) { copy[k] = cleanBase[k]; patched = true; }
                });
                return copy;
              });
              if (patched) { try { commitSnapshot({ bodyRecords: nextRecs }); } catch { /* ignore */ } }
            }
          }
        }
        $('authPassInput').value = '';
        revealUnlockedApp(payload.profile || null);
        showToast('解鎖成功 · 歡迎回來！');
      } catch (err) {
        const card = $('authLockCard');
        card.classList.remove('shake');
        void card.offsetWidth;
        card.classList.add('shake');
        errEl.textContent = (err && err.message && err.message.includes('HTTPS'))
          ? err.message
          : '密碼錯誤，請重新輸入。';
        errEl.hidden = false;
        $('authPassInput').select();
      } finally {
        btn.disabled = false;
        btn.textContent = '解鎖進入';
      }
    });

    const existingAuth = readStoredAuth();
    if (existingAuth) {
      revealUnlockedApp(existingAuth.profile || null);
    } else {
      $('appFrame').hidden = true;
      $('authLockOverlay').hidden = false;
      setTimeout(() => $('authPassInput').focus(), 80);
    }
  }

  // ---------- Init ----------
  initAuthGate();
})();
