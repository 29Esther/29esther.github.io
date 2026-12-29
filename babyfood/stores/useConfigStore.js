import { ref, reactive, computed } from '../core/vue.js';
import { VEG_COUNTS_KEY, DEFAULT_BIRTH_DATE, clampVegCount } from '../core/constants.js';
import { getDb, withSync } from '../core/supabase.js';
import { showToast } from '../core/toast.js';
import { todayDateStr, configLoaded } from '../core/sharedState.js';

const loadLocalVegCounts = () => {
  try {
    const raw = localStorage.getItem(VEG_COUNTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        breakfast: clampVegCount(parsed.breakfast),
        lunch: clampVegCount(parsed.lunch),
        dinner: clampVegCount(parsed.dinner)
      };
    }
  } catch {}
  return { breakfast: 1, lunch: 1, dinner: 1 };
};

const vegCounts = reactive(loadLocalVegCounts());
const babyProfile = reactive({ birth_date: DEFAULT_BIRTH_DATE, allergies: [] });
const aiNote = ref('');
const menuRecipes = ref({});
const mealFeedback = ref({});

const babyAgeLabel = computed(() => {
  const raw = babyProfile.birth_date || DEFAULT_BIRTH_DATE;
  const parts = raw.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '宝宝';
  const [by, bm, bd] = parts;
  const [cy, cm, cd] = todayDateStr.value.split('-').map(Number);
  let months = (cy - by) * 12 + (cm - bm);
  if (cd < bd) months -= 1;
  months = Math.max(0, months);
  if (months >= 24) {
    const y = Math.floor(months / 12);
    const rem = months % 12;
    return rem ? `${y}岁${rem}个月` : `${y}岁`;
  }
  return `${months}个月`;
});

const consumers = [];
export const registerConfigConsumer = (consumer) => {
  consumers.push(consumer);
};

export const saveConfigKey = async (key, value, description = '') => {
  const db = getDb();
  if (!db) return false;
  let ok = false;
  await withSync(async () => {
    const payload = { key, value };
    if (description) payload.description = description;
    const { error } = await db.from('baby_config').upsert(payload, { onConflict: 'key' });
    if (error) {
      console.error('saveConfigKey error:', key, error);
      showToast('保存配置失败', 'error');
      return;
    }
    ok = true;
  });
  return ok;
};

let vegSaveTimer = null;
const flushVegCountsSave = async () => {
  clearTimeout(vegSaveTimer);
  vegSaveTimer = null;
  await saveConfigKey('veg_counts', {
    breakfast: vegCounts.breakfast,
    lunch: vegCounts.lunch,
    dinner: vegCounts.dinner
  }, '早/午/晚每餐蔬菜数量');
};

const hasPendingVegSave = () => Boolean(vegSaveTimer);

const updateVegCount = (mealKey, delta) => {
  const next = clampVegCount(vegCounts[mealKey] + delta);
  if (next === vegCounts[mealKey]) return;
  vegCounts[mealKey] = next;
  try {
    localStorage.setItem(VEG_COUNTS_KEY, JSON.stringify({
      breakfast: vegCounts.breakfast,
      lunch: vegCounts.lunch,
      dinner: vegCounts.dinner
    }));
  } catch {}
  clearTimeout(vegSaveTimer);
  vegSaveTimer = setTimeout(flushVegCountsSave, 300);
};

const appendAiNoteTag = (tag) => {
  const curr = (aiNote.value || '').trim();
  if (curr.includes(tag)) return;
  aiNote.value = curr ? `${curr}，${tag}` : tag;
};

const loadConfig = async () => {
  const db = getDb();
  if (!db) return;
  if (configLoaded.value) {
    for (const c of consumers) {
      if (c.flushIfPending) await c.flushIfPending();
    }
  }
  await withSync(async () => {
    const { data, error } = await db.from('baby_config').select('key, value');
    if (error) {
      console.warn('loadConfig error:', error);
      return;
    }
    const map = {};
    (data || []).forEach(row => { map[row.key] = row.value; });

    if (map.veg_counts && typeof map.veg_counts === 'object') {
      vegCounts.breakfast = clampVegCount(map.veg_counts.breakfast);
      vegCounts.lunch = clampVegCount(map.veg_counts.lunch);
      vegCounts.dinner = clampVegCount(map.veg_counts.dinner);
      try {
        localStorage.setItem(VEG_COUNTS_KEY, JSON.stringify({
          breakfast: vegCounts.breakfast,
          lunch: vegCounts.lunch,
          dinner: vegCounts.dinner
        }));
      } catch {}
    }

    if (map.baby_profile && typeof map.baby_profile === 'object') {
      babyProfile.birth_date = map.baby_profile.birth_date || DEFAULT_BIRTH_DATE;
      babyProfile.allergies = Array.isArray(map.baby_profile.allergies)
        ? map.baby_profile.allergies.map(s => String(s).trim()).filter(Boolean)
        : [];
    } else {
      await db.from('baby_config').upsert({
        key: 'baby_profile',
        value: { birth_date: DEFAULT_BIRTH_DATE, allergies: [] },
        description: '宝宝出生日期与过敏忌口食材'
      }, { onConflict: 'key', ignoreDuplicates: true });
    }

    if (map.ai_extra_note && typeof map.ai_extra_note === 'object') {
      const raw = map.ai_extra_note;
      if (typeof raw.note === 'string') {
        aiNote.value = raw.note;
      } else {
        aiNote.value = [raw.default_note, raw.temp_note]
          .filter(s => typeof s === 'string' && s.trim())
          .map(s => s.trim())
          .join('，');
      }
    } else {
      await db.from('baby_config').upsert({
        key: 'ai_extra_note',
        value: { note: '' },
        description: 'AI 排餐备注'
      }, { onConflict: 'key', ignoreDuplicates: true });
    }

    if (map.menu_recipes && typeof map.menu_recipes === 'object') {
      menuRecipes.value = map.menu_recipes;
    }

    if (map.meal_feedback && typeof map.meal_feedback === 'object') {
      mealFeedback.value = map.meal_feedback;
    }

    for (const c of consumers) {
      if (c.hydrate) c.hydrate(map);
    }

    configLoaded.value = true;
  });
};

export const useConfigStore = () => ({
  vegCounts,
  babyProfile,
  babyAgeLabel,
  aiNote,
  menuRecipes,
  mealFeedback,
  saveConfigKey,
  loadConfig,
  updateVegCount,
  flushVegCountsSave,
  hasPendingVegSave,
  appendAiNoteTag
});
