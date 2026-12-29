export const TABS = [
  { id: 'shop', name: '采买' },
  { id: 'menu', name: '菜单' },
  { id: 'record', name: '记录' },
  { id: 'fridge', name: '冰箱' }
];

export const MEAL_CONFIG = [
  { key: 'breakfast', label: '早餐', short: '早', icon: '🍳', field: 'breakfastNames' },
  { key: 'lunch',     label: '午餐', short: '午', icon: '🍲', field: 'lunchNames' },
  { key: 'dinner',    label: '晚餐', short: '晚', icon: '🍚', field: 'dinnerNames' },
  { key: 'fruit',     label: '水果', short: '果', icon: '🍎', field: 'fruitNames' }
];

export const MAIN_MEALS = MEAL_CONFIG.slice(0, 3);
export const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'fruit'];
export const MEAL_LABEL_MAP = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', fruit: '水果' };

export const CATEGORY_NAMES = {
  vegetables: '蔬菜',
  fruits: '水果',
  staples: '主食',
  meats: '肉蛋海鲜'
};
export const CATEGORY_ICONS = {
  vegetables: '🥕',
  fruits: '🍓',
  staples: '🌾',
  meats: '🍗'
};

export const FEEDBACK_OPTIONS = [
  { value: 'like', emoji: '😋', label: '爱吃' },
  { value: 'ok', emoji: '😐', label: '一般' },
  { value: 'dislike', emoji: '🙅', label: '抗拒' }
];
export const RATING_EMOJI_MAP = { like: '😋', ok: '😐', dislike: '🙅' };
export const RATING_CYCLE = ['', 'like', 'ok', 'dislike'];
export const RATING_META = {
  like:    { emoji: '😋', label: '爱吃', y: 22, color: '#10b981' },
  ok:      { emoji: '😐', label: '一般', y: 60, color: '#f59e0b' },
  dislike: { emoji: '🙅', label: '抗拒', y: 98, color: '#f43f5e' }
};

export const VEG_BASKET_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'frozen_pantry', label: '❄️冷冻' },
  { key: 'cn_fresh', label: '🇨🇳华超鲜' },
  { key: 'cn_durable', label: '🛡️耐放' },
  { key: 'local_fresh', label: '🛒西超鲜' }
];

export const CHANNEL_OPTIONS = [
  { value: 'local', label: '西超常驻', desc: '本地超市随时可补' },
  { value: 'cn_only', label: '仅华超', desc: '周日华超采购' }
];

export const STORAGE_OPTIONS = [
  { value: 'fresh', label: '新鲜易坏', desc: '1–3 天内优先吃完' },
  { value: 'medium', label: '中等耐放', desc: '3–5 天内吃完' },
  { value: 'durable', label: '耐放', desc: '5–7 天+，可留后半周' },
  { value: 'frozen_pantry', label: '冷冻 / 干货', desc: '整周任意排，进核对单' }
];

export const QUICK_NOTE_TAGS = ['便秘多纤维', '感冒清淡', '快手早餐', '多补铁'];

export const VEG_COUNTS_KEY = 'babyfood_veg_counts';
export const DEFAULT_BIRTH_DATE = '2025-05-17';

export const stripEmoji = (s) =>
  String(s || '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/gu, '').trim();

export const clampVegCount = (n) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.min(4, Math.round(v))) : 1;
};

export const formatMealDisplay = (items, sep = '、') => {
  if (!items || items.length === 0) return '-';
  return items.map(i => (typeof i === 'object' ? i.name : i)).join(sep);
};
