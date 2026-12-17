(() => {
  'use strict';

  const IMG_CDN = 'https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/exercises/';
  const ART_CDN = 'https://raw.githubusercontent.com/AlexMollard/Open-Exercise-Art/main/png/';

  // Personal baseline is encrypted with PBKDF2-SHA256 (310,000 iter) + AES-256-GCM.
  // No plaintext password or personal health measurements are stored in source code.
  const ENCRYPTED_BASELINE_VAULT = {
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iter: 310000,
    salt: 'PPPWmBH6akApN76kViI0fA==',
    iv: 'JBov2Im0400H2L5K',
    ct: 'tnRKL6mh+ZOHQKqoJ1QyI1SVetfFgBQGYwK/L2uP8DmsAbDOUqcCaZStLLDE4Pv4LVPpQSjO9nLGn97yJFtzw6FNOApKRld/UZnKbmh8EL1Qs/UMduQjA7aTKfq8XqUIr3gKOFi1sgMUMydKnSoV+V39h4qPR9dtx1mWi9+Mq23y3BjIJVt3hj8Bz4Z7+G9he3TWlLx0lsnzQw/ikLs/eKEKZrWeIRE3qyjB0iYRJ76Tvogz0z+ZU05aIYWS/mgjkzDdiq6yKAbSPMbDeh9vqG6D1HTnvw5LUbrVQchR4izzkx4yA9ajRRTWgQYZDZ88Y3AAZo4C4wvveQXuTCrZZN1BCLkKUhQKhkIakmP5XssFQ0RQi7EpRFDyA7TMldAb1pZ5y6tIKQJjG4NZEJibtvIf1Y4MqBIt4NhEPtE1noQGWbxyCxhXnzkZ+tA5xYH112IkNAAcsfixdyriu+xWHs8NMig4GwElZYQSzzheXgCqIF7+C9Z82MPDEV5i6WJSrwCjj6ee3e7x9F6HfNPSCJGt4LtP/t9v3l0kaYIjFvTl8sqIpphRCdZMZgCURMHxPXaS3Pl2zTzqA1xg4QQttk0MPRKOwusOMs0WimphU7RHumkBq/m5drIFlSjFInFofpRJsvOqAvepSpbQ0KmR+h3uvDYgRCG/xpAgDhUMI9kQrwlxfytDBY5Fye91eXFrIvtbghD6e6T9llo6EMVOui4jd3A7qDB7fq1xDUQlopnhFwW35UE8tffjsVGxIGzQA22HOgMRfLXC9wfovGJo/jBglKpdEwE='
  };

  const MARCO_BASELINE_HOWBODY = null;
  const MARCO_DEFAULT_GOAL = { weight: 70.0, pbf: 18.0, smm: 35.0 };

  const MUSCLE_GROUPS = [
    { id: 'chest', name: '胸大肌', en: 'Chest', category: 'chest', view: ['front'], weeklyTarget: 10, howbodyNote: '大肌群推舉核心，保持力量與胸型線條' },
    { id: 'front_delts', name: '前／中三角肌', en: 'Front & Side Delts', category: 'shoulders', view: ['front', 'back'], weeklyTarget: 8, howbodyNote: '著重側平舉與肩推，拉寬肩線' },
    { id: 'rear_delts', name: '後三角肌', en: 'Rear Delts', category: 'shoulders', view: ['back'], weeklyTarget: 6, howbodyNote: '平衡推拉體態，防圓肩' },
    { id: 'traps', name: '斜方肌', en: 'Traps', category: 'back', view: ['front', 'back'], weeklyTarget: 6, howbodyNote: '輔助背部與穩定' },
    { id: 'lats', name: '背闊肌／中背', en: 'Lats & Mid Back', category: 'back', view: ['back'], weeklyTarget: 12, howbodyNote: '大肌群高耗能，有助減脂與拉寬背型' },
    { id: 'lower_back', name: '下背／豎脊肌', en: 'Lower Back', category: 'back', view: ['back'], weeklyTarget: 6, howbodyNote: '支撐深蹲與核心穩定' },
    { id: 'biceps', name: '二頭肌', en: 'Biceps', category: 'arms', view: ['front'], weeklyTarget: 6, howbodyNote: '留意左右手臂發力均衡' },
    { id: 'triceps', name: '三頭肌', en: 'Triceps', category: 'arms', view: ['back'], weeklyTarget: 6, howbodyNote: '輔助推舉力量' },
    { id: 'abs', name: '腹肌／核心', en: 'Abs & Core', category: 'core', view: ['front'], weeklyTarget: 8, howbodyNote: '配合飲食熱量赤字收緊核心' },
    { id: 'quads', name: '股四頭肌', en: 'Quads', category: 'legs', view: ['front'], weeklyTarget: 12, priority: true, howbodyNote: '下肢重點補強大肌群，有助提升基礎代謝' },
    { id: 'hamstrings', name: '膕繩肌', en: 'Hamstrings', category: 'legs', view: ['back'], weeklyTarget: 10, priority: true, howbodyNote: '下肢後鏈大肌群，拉高基礎代謝關鍵' },
    { id: 'glutes', name: '臀大肌', en: 'Glutes', category: 'legs', view: ['back'], weeklyTarget: 8, priority: true, howbodyNote: '強化髖伸力量與下肢穩定' },
    { id: 'adductors', name: '大腿內外側', en: 'Adductors / Abductors', category: 'legs', view: ['front'], weeklyTarget: 4, howbodyNote: '穩定膝關節與髖關節' },
    { id: 'calves', name: '小腿肌群', en: 'Calves', category: 'legs', view: ['front', 'back'], weeklyTarget: 6, howbodyNote: '下肢完整度補強' }
  ];

  const CATEGORY_META = {
    chest: { label: '胸部', color: '#1B365D' },
    back: { label: '背部', color: '#0D9488' },
    legs: { label: '臀腿', color: '#E05A47' },
    shoulders: { label: '肩部', color: '#6366F1' },
    arms: { label: '手臂', color: '#DB2777' },
    core: { label: '核心', color: '#D97706' },
    cardio: { label: '有氧', color: '#16A34A' }
  };

  const EQUIP_META = {
    all: { label: '全部' },
    machine: { label: '機械' },
    dumbbell: { label: '啞鈴' },
    barbell: { label: '槓鈴' },
    cable: { label: 'Cable' },
    bodyweight: { label: '徒手' },
    other: { label: '其他' }
  };

  function mapFreeDbEquip(raw) {
    const e = String(raw || '').toLowerCase().trim();
    if (e === 'machine') return 'machine';
    if (e === 'dumbbell') return 'dumbbell';
    if (e === 'barbell' || e === 'e-z curl bar') return 'barbell';
    if (e === 'cable') return 'cable';
    if (e === 'body only' || e === '') return 'bodyweight';
    return 'other';
  }

  // Complete 24/7 FITNESS 沙田第三分店（富豪花園）Equipment with verified Open-Exercise-Art anatomical illustrations
  const SHATIN3_EXERCISES = [
    // Chest
    { id: 'st3_nt_incline1', name: 'NEWTECH 上斜推胸（掛片式）', brand: 'NEWTECH', category: 'chest', equipType: 'machine', primary: ['chest'], secondary: ['front_delts', 'triceps'], art: 'incline-bench-press', img: 'Leverage_Incline_Chest_Press/0.jpg', img2: 'Leverage_Incline_Chest_Press/1.jpg' },
    { id: 'st3_nt_incline2', name: 'NEWTECH 上斜推胸（獨立臂）', brand: 'NEWTECH', category: 'chest', equipType: 'machine', primary: ['chest'], secondary: ['front_delts', 'triceps'], art: 'machine-chest-press', img: 'Leverage_Incline_Chest_Press/1.jpg', img2: 'Leverage_Incline_Chest_Press/0.jpg' },
    { id: 'st3_nt_decline', name: 'NEWTECH 下斜推胸', brand: 'NEWTECH', category: 'chest', equipType: 'machine', primary: ['chest'], secondary: ['triceps'], art: 'decline-chest-press', img: 'Leverage_Decline_Chest_Press/0.jpg', img2: 'Leverage_Decline_Chest_Press/1.jpg' },
    { id: 'st3_nt_pecfly', name: 'NEWTECH 蝴蝶式夾胸機', brand: 'NEWTECH', category: 'chest', equipType: 'machine', primary: ['chest'], secondary: ['front_delts'], art: 'pec-deck', img: 'Butterfly/0.jpg', img2: 'Butterfly/1.jpg' },
    { id: 'st3_nt_flatbench', name: 'NEWTECH 平板槓鈴臥推', brand: 'NEWTECH', category: 'chest', equipType: 'barbell', primary: ['chest'], secondary: ['front_delts', 'triceps'], art: 'bench-press', img: 'Barbell_Bench_Press_-_Medium_Grip/0.jpg', img2: 'Barbell_Bench_Press_-_Medium_Grip/1.jpg' },
    { id: 'st3_nau_chest', name: 'NAUTILUS 諾德士胸部推舉機', brand: 'NAUTILUS', category: 'chest', equipType: 'machine', primary: ['chest'], secondary: ['front_delts', 'triceps'], art: 'machine-chest-press', img: 'Leverage_Chest_Press/0.jpg', img2: 'Leverage_Chest_Press/1.jpg' },
    { id: 'st3_xm_multibench', name: 'XMASTER 多角度啞鈴上胸推', brand: 'XMASTER', category: 'chest', equipType: 'dumbbell', primary: ['chest'], secondary: ['front_delts', 'triceps'], art: null, img: 'Incline_Dumbbell_Press/0.jpg', img2: 'Incline_Dumbbell_Press/1.jpg' },
    { id: 'st3_nt_cablefly', name: 'NEWTECH 雙滑輪繩索夾胸', brand: 'NEWTECH', category: 'chest', equipType: 'cable', primary: ['chest'], secondary: ['front_delts'], art: 'cable-fly', img: 'Cable_Crossover/0.jpg', img2: 'Cable_Crossover/1.jpg' },

    // Back
    { id: 'st3_nt_tbar', name: 'NEWTECH T 型軌道划船', brand: 'NEWTECH', category: 'back', equipType: 'machine', primary: ['lats'], secondary: ['traps', 'rear_delts', 'biceps'], art: 't-bar-row', img: 'Lying_T-Bar_Row/0.jpg', img2: 'Lying_T-Bar_Row/1.jpg' },
    { id: 'st3_nt_csrow', name: 'NEWTECH 胸部支撐划船', brand: 'NEWTECH', category: 'back', equipType: 'machine', primary: ['lats', 'traps'], secondary: ['rear_delts', 'biceps'], art: 'chest-supported-row', img: 'Leverage_Iso_Row/0.jpg', img2: 'Leverage_Iso_Row/1.jpg' },
    { id: 'st3_nt_narrowpull', name: 'NEWTECH 單臂窄握下拉機', brand: 'NEWTECH', category: 'back', equipType: 'machine', primary: ['lats'], secondary: ['biceps'], art: 'close-grip-lat-pulldown', img: 'Close-Grip_Front_Lat_Pulldown/0.jpg', img2: 'Close-Grip_Front_Lat_Pulldown/1.jpg' },
    { id: 'st3_nt_highpull', name: 'NEWTECH 高位剪刀式下拉', brand: 'NEWTECH', category: 'back', equipType: 'machine', primary: ['lats'], secondary: ['traps', 'biceps'], art: 'lat-pulldown', img: 'Leverage_High_Row/0.jpg', img2: 'Leverage_High_Row/1.jpg' },
    { id: 'st3_rog_3wayrow', name: 'ROGERS 擺動式三向划船機', brand: 'ROGERS', category: 'back', equipType: 'machine', primary: ['lats', 'traps'], secondary: ['rear_delts', 'biceps'], art: 'chest-supported-row', img: 'Leverage_Iso_Row/1.jpg', img2: 'Leverage_Iso_Row/0.jpg' },
    { id: 'st3_xm_backext', name: 'XMASTER 山羊挺身（羅馬椅）', brand: 'XMASTER', category: 'back', equipType: 'bodyweight', primary: ['lower_back', 'glutes'], secondary: ['hamstrings'], art: 'back-extension', img: 'Hyperextensions_Back_Extensions/0.jpg', img2: 'Hyperextensions_Back_Extensions/1.jpg' },
    { id: 'st3_nt_8st_lat', name: 'NEWTECH 8人站高位下拉', brand: 'NEWTECH', category: 'back', equipType: 'cable', primary: ['lats'], secondary: ['biceps', 'traps'], art: 'lat-pulldown', img: 'Wide-Grip_Lat_Pulldown/0.jpg', img2: 'Wide-Grip_Lat_Pulldown/1.jpg' },

    // Legs & Glutes
    { id: 'st3_bb_hack', name: 'BOOTY BUILDER 哈克深蹲機', brand: 'BOOTY BUILDER', category: 'legs', equipType: 'machine', primary: ['quads', 'glutes'], secondary: ['hamstrings'], art: 'hack-squat', img: 'Hack_Squat/0.jpg', img2: 'Hack_Squat/1.jpg' },
    { id: 'st3_nt_legpress45', name: 'NEWTECH 45° 倒蹬機新品', brand: 'NEWTECH', category: 'legs', equipType: 'machine', primary: ['quads', 'glutes'], secondary: ['hamstrings', 'calves'], art: 'leg-press', img: 'Leg_Press/0.jpg', img2: 'Leg_Press/1.jpg' },
    { id: 'st3_nt_legpress', name: 'NEWTECH 蹬腿機', brand: 'NEWTECH', category: 'legs', equipType: 'machine', primary: ['quads'], secondary: ['glutes'], art: 'narrow-stance-leg-press', img: 'Narrow_Stance_Leg_Press/0.jpg', img2: 'Narrow_Stance_Leg_Press/1.jpg' },
    { id: 'st3_nt_hipthrust', name: 'NEWTECH 臀推機 (Hip Thrust)', brand: 'NEWTECH', category: 'legs', equipType: 'machine', primary: ['glutes'], secondary: ['hamstrings'], art: 'hip-thrust', img: 'Barbell_Hip_Thrust/0.jpg', img2: 'Barbell_Hip_Thrust/1.jpg' },
    { id: 'st3_nt_legext', name: 'NEWTECH 坐姿腿屈伸', brand: 'NEWTECH', category: 'legs', equipType: 'machine', primary: ['quads'], secondary: [], art: 'leg-extension', img: 'Leg_Extensions/0.jpg', img2: 'Leg_Extensions/1.jpg' },
    { id: 'st3_nt_adductor', name: 'NEWTECH 大腿內外側機', brand: 'NEWTECH', category: 'legs', equipType: 'machine', primary: ['adductors'], secondary: ['glutes'], art: 'hip-adduction', img: 'Thigh_Adductor/0.jpg', img2: 'Thigh_Adductor/1.jpg' },
    { id: 'st3_nau_lyingcurl', name: 'NAUTILUS 臥式腿肌彎曲機', brand: 'NAUTILUS', category: 'legs', equipType: 'machine', primary: ['hamstrings'], secondary: ['calves'], art: 'lying-leg-curl', img: 'Lying_Leg_Curls/0.jpg', img2: 'Lying_Leg_Curls/1.jpg' },
    { id: 'st3_nau_seatedcurl', name: 'NAUTILUS 坐式腿肌彎曲機', brand: 'NAUTILUS', category: 'legs', equipType: 'machine', primary: ['hamstrings'], secondary: [], art: 'seated-leg-curl', img: 'Seated_Leg_Curl/0.jpg', img2: 'Seated_Leg_Curl/1.jpg' },
    { id: 'st3_xm_squat', name: 'XMASTER 槓鈴深蹲（深蹲架）', brand: 'XMASTER', category: 'legs', equipType: 'barbell', primary: ['quads', 'glutes'], secondary: ['hamstrings', 'lower_back', 'abs'], art: 'back-squat', img: 'Barbell_Squat/0.jpg', img2: 'Barbell_Squat/1.jpg' },
    { id: 'st3_xm_rdl', name: 'XMASTER 羅馬尼亞硬拉 (RDL)', brand: 'XMASTER', category: 'legs', equipType: 'barbell', primary: ['hamstrings', 'glutes'], secondary: ['lower_back'], art: 'dumbbell-romanian-deadlift', img: 'Romanian_Deadlift/0.jpg', img2: 'Romanian_Deadlift/1.jpg' },
    { id: 'st3_xm_smith_squat', name: 'XMASTER 垂直史密斯深蹲', brand: 'XMASTER', category: 'legs', equipType: 'machine', primary: ['quads', 'glutes'], secondary: ['hamstrings'], art: null, img: 'Smith_Machine_Squat/0.jpg', img2: 'Smith_Machine_Squat/1.jpg' },
    { id: 'st3_xm_smith_calf', name: 'XMASTER 史密斯站姿提踵', brand: 'XMASTER', category: 'legs', equipType: 'machine', primary: ['calves'], secondary: [], art: 'barbell-standing-calf-raise', img: 'Smith_Machine_Calf_Raise/0.jpg', img2: 'Smith_Machine_Calf_Raise/1.jpg' },

    // Shoulders
    { id: 'st3_nt_shpress', name: 'NEWTECH 臂式坐姿肩推', brand: 'NEWTECH', category: 'shoulders', equipType: 'machine', primary: ['front_delts'], secondary: ['triceps'], art: 'dumbbell-shoulder-press', img: 'Leverage_Shoulder_Press/0.jpg', img2: 'Leverage_Shoulder_Press/1.jpg' },
    { id: 'st3_nt_latraise', name: 'NEWTECH 坐姿側平舉機', brand: 'NEWTECH', category: 'shoulders', equipType: 'machine', primary: ['front_delts'], secondary: ['traps'], art: 'lateral-raise', img: 'Seated_Side_Lateral_Raise/0.jpg', img2: 'Seated_Side_Lateral_Raise/1.jpg' },
    { id: 'st3_nau_shpress', name: 'NAUTILUS 諾德士肩部推舉機', brand: 'NAUTILUS', category: 'shoulders', equipType: 'machine', primary: ['front_delts'], secondary: ['triceps'], art: 'incline-dumbbell-shoulder-press', img: 'Machine_Shoulder_Military_Press/0.jpg', img2: 'Machine_Shoulder_Military_Press/1.jpg' },
    { id: 'st3_nt_reardelt', name: 'NEWTECH 蝴蝶機反向飛鳥', brand: 'NEWTECH', category: 'shoulders', equipType: 'machine', primary: ['rear_delts'], secondary: ['traps'], art: 'reverse-pec-deck', img: 'Reverse_Machine_Flyes/0.jpg', img2: 'Reverse_Machine_Flyes/1.jpg' },

    // Arms
    { id: 'st3_nau_bicep', name: 'NAUTILUS 諾德士二頭肌機', brand: 'NAUTILUS', category: 'arms', equipType: 'machine', primary: ['biceps'], secondary: [], art: 'machine-bicep-curl', img: 'Machine_Bicep_Curl/0.jpg', img2: 'Machine_Bicep_Curl/1.jpg' },
    { id: 'st3_nau_tricep', name: 'NAUTILUS 諾德士三頭肌機', brand: 'NAUTILUS', category: 'arms', equipType: 'machine', primary: ['triceps'], secondary: [], art: 'dumbbell-overhead-triceps-extension', img: 'Machine_Triceps_Extension/0.jpg', img2: 'Machine_Triceps_Extension/1.jpg' },
    { id: 'st3_nau_tridip', name: 'NAUTILUS 三頭肌下壓機', brand: 'NAUTILUS', category: 'arms', equipType: 'machine', primary: ['triceps'], secondary: ['chest'], art: 'chest-dip', img: 'Dip_Machine/0.jpg', img2: 'Dip_Machine/1.jpg' },
    { id: 'st3_nt_preacher', name: 'NEWTECH 牧師凳二頭彎舉', brand: 'NEWTECH', category: 'arms', equipType: 'barbell', primary: ['biceps'], secondary: [], art: 'barbell-preacher-curl', img: 'Machine_Preacher_Curls/0.jpg', img2: 'Machine_Preacher_Curls/1.jpg' },
    { id: 'st3_nt_cable_tri', name: 'NEWTECH 繩索三頭下壓', brand: 'NEWTECH', category: 'arms', equipType: 'cable', primary: ['triceps'], secondary: [], art: 'rope-triceps-pushdown', img: 'Triceps_Pushdown/0.jpg', img2: 'Triceps_Pushdown/1.jpg' },

    // Core
    { id: 'st3_nau_ab', name: 'NAUTILUS 卷腹訓練機 Gen3', brand: 'NAUTILUS', category: 'core', equipType: 'machine', primary: ['abs'], secondary: [], art: 'cable-crunch', img: 'Ab_Crunch_Machine/0.jpg', img2: 'Ab_Crunch_Machine/1.jpg' },
    { id: 'st3_xm_abbench', name: 'XMASTER 腹肌訓練凳捲腹', brand: 'XMASTER', category: 'core', equipType: 'bodyweight', primary: ['abs'], secondary: [], art: 'bicycle-crunch', img: 'Decline_Crunch/0.jpg', img2: 'Decline_Crunch/1.jpg' },
    { id: 'st3_cable_crunch', name: 'NEWTECH 繩索跪姿捲腹', brand: 'NEWTECH', category: 'core', equipType: 'cable', primary: ['abs'], secondary: [], art: 'cable-crunch', img: 'Cable_Crunch/0.jpg', img2: 'Cable_Crunch/1.jpg' },

    // Cardio
    { id: 'st3_sm_10g', name: 'StairMaster 10G 樓梯機', brand: 'StairMaster', category: 'cardio', equipType: 'machine', primary: ['quads', 'glutes', 'calves'], secondary: [], art: 'stair-climbing', img: 'Stairmaster/0.jpg', img2: 'Stairmaster/1.jpg', isCardio: true },
    { id: 'st3_c2_row', name: 'Concept 2 划船機 PM5', brand: 'Concept 2', category: 'cardio', equipType: 'machine', primary: ['lats', 'quads'], secondary: ['abs', 'biceps'], art: 'rowing', img: 'Rowing_Stationary/0.jpg', img2: 'Rowing_Stationary/1.jpg', isCardio: true },
    { id: 'st3_c2_ski', name: 'Concept 2 滑雪機 (SkiErg)', brand: 'Concept 2', category: 'cardio', equipType: 'machine', primary: ['lats', 'abs', 'triceps'], secondary: [], art: 'ski-erg', img: 'Elliptical_Trainer/0.jpg', img2: 'Elliptical_Trainer/1.jpg', isCardio: true },
    { id: 'st3_mx_treadmill', name: 'MATRIX 跑步機（坡度快走）', brand: 'MATRIX', category: 'cardio', equipType: 'machine', primary: ['calves', 'quads'], secondary: [], art: 'treadmill-incline-walk', img: 'Jogging_Treadmill/0.jpg', img2: 'Jogging_Treadmill/1.jpg', isCardio: true },
    { id: 'st3_mx_climb', name: 'MATRIX 登山機', brand: 'MATRIX', category: 'cardio', equipType: 'machine', primary: ['quads', 'glutes'], secondary: ['calves'], art: 'stair-climbing', img: 'Elliptical_Trainer/0.jpg', img2: 'Elliptical_Trainer/1.jpg', isCardio: true },
    { id: 'st3_mx_bike_up', name: 'MATRIX 立式健身車', brand: 'MATRIX', category: 'cardio', equipType: 'machine', primary: ['quads'], secondary: ['calves'], art: 'assault-bike', img: 'Bicycling_Stationary/0.jpg', img2: 'Bicycling_Stationary/1.jpg', isCardio: true },
    { id: 'st3_mx_bike_rec', name: 'MATRIX 臥式健身車', brand: 'MATRIX', category: 'cardio', equipType: 'machine', primary: ['quads'], secondary: [], art: 'assault-bike', img: 'Recumbent_Bike/0.jpg', img2: 'Recumbent_Bike/1.jpg', isCardio: true }
  ].map((ex) => ({
    ...ex,
    isLineArt: Boolean(ex.art),
    thumb: ex.art ? `${ART_CDN}${ex.art}.png` : (ex.img ? `${IMG_CDN}${ex.img}` : null),
    thumb2: ex.img ? `${IMG_CDN}${ex.img}` : null
  }));

  const PRESET_TEMPLATES = [
    {
      id: 'tpl_legs_focus',
      name: '下肢補強＋燃脂（富豪花園）',
      remark: '針對 HOWBODY 下肢標準補強，拉高基礎代謝',
      exerciseIds: ['st3_bb_hack', 'st3_nt_legpress45', 'st3_nau_seatedcurl', 'st3_nt_hipthrust', 'st3_nt_legext', 'st3_xm_smith_calf']
    },
    {
      id: 'tpl_push',
      name: '上肢推日 Push（胸／肩／三頭）',
      remark: '保持胸肩力量，減脂期防肌肉流失',
      exerciseIds: ['st3_nt_incline1', 'st3_nau_chest', 'st3_nt_pecfly', 'st3_nt_shpress', 'st3_nt_latraise', 'st3_nau_tridip']
    },
    {
      id: 'tpl_pull',
      name: '上肢拉日 Pull（背／後束／二頭）',
      remark: '強化背闊與後三角肌改善體態',
      exerciseIds: ['st3_nt_highpull', 'st3_rog_3wayrow', 'st3_nt_csrow', 'st3_nt_reardelt', 'st3_nau_bicep', 'st3_nau_ab']
    }
  ];

  const FREE_DB_MUSCLE_MAP = {
    chest: 'chest', shoulders: 'front_delts', traps: 'traps',
    lats: 'lats', 'middle back': 'lats', 'lower back': 'lower_back',
    biceps: 'biceps', forearms: 'biceps', triceps: 'triceps',
    abdominals: 'abs', quadriceps: 'quads', hamstrings: 'hamstrings',
    glutes: 'glutes', adductors: 'adductors', abductors: 'adductors',
    calves: 'calves', neck: 'traps'
  };

  window.FIT_DATA = {
    IMG_CDN,
    ART_CDN,
    ENCRYPTED_BASELINE_VAULT,
    MARCO_BASELINE_HOWBODY,
    MARCO_DEFAULT_GOAL,
    MUSCLE_GROUPS,
    CATEGORY_META,
    EQUIP_META,
    mapFreeDbEquip,
    SHATIN3_EXERCISES,
    PRESET_TEMPLATES,
    FREE_DB_MUSCLE_MAP
  };
})();
