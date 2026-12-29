import { ref, reactive, computed } from '../core/vue.js';
import {
  MEAL_CONFIG,
  MEAL_TYPES,
  MEAL_LABEL_MAP,
  RATING_EMOJI_MAP,
  RATING_CYCLE,
  RATING_META,
  stripEmoji
} from '../core/constants.js';
import { formatLocalDate } from '../core/date.js';
import { getDb, withSync } from '../core/supabase.js';
import { showToast } from '../core/toast.js';
import {
  todayDateStr,
  currentTab,
  recordSubTab,
  weeklyMenu,
  pastMenus
} from '../core/sharedState.js';
import { useConfigStore } from './useConfigStore.js';
import { useIngredientsStore } from './useIngredientsStore.js';
import { useFreezerStore } from './useFreezerStore.js';
import { useMenuStore, formatMenuRows } from './useMenuStore.js';

const emptyFeedbackDay = () => ({
  breakfast: { rating: '', note: '', items: {} },
  lunch: { rating: '', note: '', items: {} },
  dinner: { rating: '', note: '', items: {} },
  fruit: { rating: '', note: '', items: {} }
});

const recordForm = reactive({
  date: formatLocalDate(),
  breakfast: [],
  lunch: [],
  dinner: [],
  fruit: []
});
const recordFeedback = reactive(emptyFeedbackDay());
const lastSavedRecord = ref(null);
const lastSavedFeedback = ref(emptyFeedbackDay());

// Inline collapsible ingredient picker & optional note row per meal
const openMealPicker = reactive({ breakfast: false, lunch: false, dinner: false, fruit: false });
const openNoteMeal = reactive({ breakfast: false, lunch: false, dinner: false, fruit: false });

const historyRecords = ref([]);
const historyLoading = ref(false);
const hasMoreHistory = ref(true);
const historyPageSize = 5;

const statsRange = ref('week');
const ingredientStats = ref([]);
const statsVisibleCount = ref(5);
const statsLoading = ref(false);

const eatenLast14Days = ref(new Set());
const neglectedLoaded = ref(false);

const trendRecordsRaw = ref([]);
const trendIngredient = ref('');
const selectedTrendIdx = ref(-1);

const serializeItemRatings = (itemsObj) => Object.entries(itemsObj || {})
  .filter(([, v]) => Boolean(v))
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([k, v]) => `${k}:${v}`)
  .join('|');

let cachedStore = null;

export const useRecordStore = () => {
  if (cachedStore) return cachedStore;

  const { babyProfile, mealFeedback, saveConfigKey } = useConfigStore();
  const { ingredients, allIngredientsList } = useIngredientsStore();
  const { syncFreezerFromRecord, restoreFreezerForDeletedRecord } = useFreezerStore();
  const { displayedMenus } = useMenuStore();

  const toggleMealRating = (mealKey, val) => {
    if (recordForm[mealKey].length === 0) return;
    const next = recordFeedback[mealKey].rating === val ? '' : val;
    recordFeedback[mealKey].rating = next;
    recordFeedback[mealKey].items = {};
  };

  const getEffectiveItemRating = (mealKey, ingName) =>
    recordFeedback[mealKey].items[ingName] || recordFeedback[mealKey].rating || '';

  const cycleItemRating = (mealKey, ingName) => {
    const items = recordFeedback[mealKey].items;
    const mealRating = recordFeedback[mealKey].rating || '';
    const curr = items[ingName] || mealRating || '';
    const cycle = mealRating ? ['like', 'ok', 'dislike'] : RATING_CYCLE;
    const idx = cycle.indexOf(curr);
    const next = cycle[(idx + 1) % cycle.length];
    if (!next || next === mealRating) delete items[ingName];
    else items[ingName] = next;
  };

  const getItemRatingClass = (mealKey, ingName) => {
    const r = getEffectiveItemRating(mealKey, ingName);
    if (r === 'like') return 'r-like';
    if (r === 'ok') return 'r-ok';
    if (r === 'dislike') return 'r-dislike';
    return 'sel-chip';
  };

  const getHistoryFeedback = (date, mealKey) => {
    const entry = mealFeedback.value?.[date]?.[mealKey];
    if (!entry) return null;
    const hasItems = entry.items && Object.keys(entry.items).length > 0;
    if (!entry.rating && !entry.note && !hasItems) return null;
    return { emoji: RATING_EMOJI_MAP[entry.rating] || '', note: entry.note || '', items: entry.items || {} };
  };

  const formatHistoryMealWithItems = (date, mealKey, namesStr) => {
    if (!namesStr) return '';
    const itemMap = mealFeedback.value?.[date]?.[mealKey]?.items || {};
    if (Object.keys(itemMap).length === 0) return namesStr;
    return namesStr.split(', ').map(n => {
      const emoji = RATING_EMOJI_MAP[itemMap[n]];
      return emoji ? `${emoji}${n}` : n;
    }).join(', ');
  };

  const persistMealFeedback = async (date, keys) => {
    const cutoff = formatLocalDate(new Date(Date.now() - 180 * 86400000));
    const nextAll = {};
    Object.entries(mealFeedback.value || {}).forEach(([dt, val]) => {
      if (dt >= cutoff && val && typeof val === 'object') nextAll[dt] = { ...val };
    });
    const dayObj = { ...(nextAll[date] || {}) };
    keys.forEach(mk => {
      const selectedNames = new Set((recordForm[mk] || []).map(i => i.name));
      if (selectedNames.size === 0) {
        delete dayObj[mk];
        return;
      }
      const rating = recordFeedback[mk]?.rating || '';
      const note = (recordFeedback[mk]?.note || '').trim();
      const cleanItems = {};
      Object.entries(recordFeedback[mk]?.items || {}).forEach(([name, r]) => {
        if (r && selectedNames.has(name)) cleanItems[name] = r;
      });
      if (rating || note || Object.keys(cleanItems).length > 0) {
        const entry = { rating, note };
        if (Object.keys(cleanItems).length > 0) entry.items = cleanItems;
        dayObj[mk] = entry;
      } else {
        delete dayObj[mk];
      }
    });
    if (Object.keys(dayObj).length > 0) nextAll[date] = dayObj;
    else delete nextAll[date];
    mealFeedback.value = nextAll;
    await saveConfigKey('meal_feedback', nextAll, '每餐进食反馈与备注');
  };

  const loadRecordByDate = async ({ autoImport = true, silent = false } = {}) => {
    const db = getDb();
    if (!db) return;
    let isEmptyRecord = false;
    await withSync(async () => {
      const { data: rec, error } = await db
        .from('baby_records')
        .select('*, baby_record_items(meal_type, ingredient_id, baby_ingredients(id, name))')
        .eq('date', recordForm.date)
        .maybeSingle();
      if (error) { showToast('加载记录失败', 'error'); return; }

      MEAL_TYPES.forEach(mt => {
        recordForm[mt] = [];
        openMealPicker[mt] = false;
        const savedFb = mealFeedback.value?.[recordForm.date]?.[mt];
        recordFeedback[mt] = {
          rating: savedFb?.rating || '',
          note: savedFb?.note || '',
          items: savedFb?.items && typeof savedFb.items === 'object' ? { ...savedFb.items } : {}
        };
        openNoteMeal[mt] = Boolean(recordFeedback[mt].note);
      });
      lastSavedFeedback.value = {
        breakfast: { rating: recordFeedback.breakfast.rating, note: recordFeedback.breakfast.note, items: { ...recordFeedback.breakfast.items } },
        lunch: { rating: recordFeedback.lunch.rating, note: recordFeedback.lunch.note, items: { ...recordFeedback.lunch.items } },
        dinner: { rating: recordFeedback.dinner.rating, note: recordFeedback.dinner.note, items: { ...recordFeedback.dinner.items } },
        fruit: { rating: recordFeedback.fruit.rating, note: recordFeedback.fruit.note, items: { ...recordFeedback.fruit.items } }
      };

      if (rec) {
        (rec.baby_record_items || []).forEach(item => {
          if (recordForm[item.meal_type] && item.baby_ingredients?.id) {
            recordForm[item.meal_type].push({
              id: item.baby_ingredients.id,
              name: item.baby_ingredients.name
            });
          }
        });
        lastSavedRecord.value = {
          id: rec.id,
          breakfast: [...recordForm.breakfast],
          lunch: [...recordForm.lunch],
          dinner: [...recordForm.dinner],
          fruit: [...recordForm.fruit]
        };
        isEmptyRecord = MEAL_TYPES.every(mt => recordForm[mt].length === 0);
      } else {
        lastSavedRecord.value = { id: null, breakfast: [], lunch: [], dinner: [], fruit: [] };
        isEmptyRecord = true;
      }
    });
    if (autoImport && isEmptyRecord) {
      const imported = await importFromMenu({ silent: true });
      if (imported && !silent && currentTab.value === 'record' && recordSubTab.value === 'check') {
        showToast('已自动导入当天菜单', 'info');
      }
    }
  };

  const toggleRecordIngredient = (mealKey, ing) => {
    const list = recordForm[mealKey];
    const idx = list.findIndex(i => i.id === ing.id);
    if (idx >= 0) {
      list.splice(idx, 1);
      delete recordFeedback[mealKey].items[ing.name];
      if (list.length === 0) {
        recordFeedback[mealKey].rating = '';
        recordFeedback[mealKey].note = '';
        recordFeedback[mealKey].items = {};
        openNoteMeal[mealKey] = false;
      }
    } else {
      list.push({ id: ing.id, name: ing.name });
    }
  };

  const hasMealChanged = (mealKey) => {
    if (!lastSavedRecord.value) return false;
    const currList = recordForm[mealKey];
    const savedList = lastSavedRecord.value[mealKey] || [];
    if (currList.length === 0 && savedList.length === 0) return false;
    const curr = currList.map(i => i.id).sort((a, b) => a - b).join(',');
    const saved = savedList.map(i => i.id).sort((a, b) => a - b).join(',');
    if (curr !== saved) return true;
    const currFb = recordFeedback[mealKey];
    const savedFb = lastSavedFeedback.value?.[mealKey] || { rating: '', note: '', items: {} };
    return (currFb.rating || '') !== (savedFb.rating || '')
      || (currFb.note || '').trim() !== (savedFb.note || '').trim()
      || serializeItemRatings(currFb.items) !== serializeItemRatings(savedFb.items);
  };

  const saveSingleMeal = async (mealKey) => {
    const db = getDb();
    if (!hasMealChanged(mealKey) || !db) return;
    await withSync(async () => {
      let recordId = lastSavedRecord.value?.id;
      if (!recordId) {
        const { data, error } = await db
          .from('baby_records')
          .upsert({ date: recordForm.date }, { onConflict: 'date' })
          .select()
          .single();
        if (error || !data) { showToast('保存失败', 'error'); return; }
        recordId = data.id;
        lastSavedRecord.value.id = recordId;
      }

      const prevItems = (lastSavedRecord.value?.[mealKey] || []).map(ing => ({
        record_id: recordId, meal_type: mealKey, ingredient_id: ing.id
      }));

      const { error: delError } = await db
        .from('baby_record_items')
        .delete()
        .eq('record_id', recordId)
        .eq('meal_type', mealKey);
      if (delError) { showToast('保存失败', 'error'); return; }

      const items = recordForm[mealKey].map(ing => ({
        record_id: recordId, meal_type: mealKey, ingredient_id: ing.id
      }));
      if (items.length) {
        const { error: insError } = await db.from('baby_record_items').insert(items);
        if (insError) {
          if (prevItems.length) await db.from('baby_record_items').insert(prevItems);
          showToast('保存失败', 'error');
          return;
        }
      }

      const prevMealSnapshot = [...(lastSavedRecord.value?.[mealKey] || [])];
      lastSavedRecord.value[mealKey] = [...recordForm[mealKey]];
      await persistMealFeedback(recordForm.date, [mealKey]);
      lastSavedFeedback.value[mealKey] = {
        rating: recordFeedback[mealKey].rating || '',
        note: (recordFeedback[mealKey].note || '').trim(),
        items: { ...recordFeedback[mealKey].items }
      };
      const freezerDelta = await syncFreezerFromRecord(
        recordForm.date,
        [mealKey],
        { [mealKey]: recordForm[mealKey] },
        { [mealKey]: prevMealSnapshot }
      );
      const mealLabel = MEAL_CONFIG.find(m => m.key === mealKey)?.label || '';
      const suffix = freezerDelta.length ? `（冰箱：${freezerDelta.join('、')}）` : '';
      showToast(mealLabel + '已保存' + suffix, 'success');
    });
  };

  const saveRecord = async () => {
    const db = getDb();
    if (!db) return;
    await withSync(async () => {
      let recordId = lastSavedRecord.value?.id;
      if (!recordId) {
        const { data, error } = await db
          .from('baby_records')
          .upsert({ date: recordForm.date }, { onConflict: 'date' })
          .select()
          .single();
        if (error || !data) { showToast('保存失败', 'error'); return; }
        recordId = data.id;
      }

      const prevItems = [];
      if (lastSavedRecord.value?.id === recordId) {
        MEAL_TYPES.forEach(mt => {
          (lastSavedRecord.value[mt] || []).forEach(ing => {
            prevItems.push({ record_id: recordId, meal_type: mt, ingredient_id: ing.id });
          });
        });
      }

      const { error: delError } = await db.from('baby_record_items').delete().eq('record_id', recordId);
      if (delError) { showToast('保存失败', 'error'); return; }

      const items = [];
      MEAL_TYPES.forEach(mt => {
        recordForm[mt].forEach(ing => {
          items.push({ record_id: recordId, meal_type: mt, ingredient_id: ing.id });
        });
      });
      if (items.length) {
        const { error: insError } = await db.from('baby_record_items').insert(items);
        if (insError) {
          if (prevItems.length) await db.from('baby_record_items').insert(prevItems);
          showToast('保存失败', 'error');
          return;
        }
      }

      const prevDaySnapshot = {
        breakfast: [...(lastSavedRecord.value?.breakfast || [])],
        lunch: [...(lastSavedRecord.value?.lunch || [])],
        dinner: [...(lastSavedRecord.value?.dinner || [])]
      };
      lastSavedRecord.value = {
        id: recordId,
        breakfast: [...recordForm.breakfast],
        lunch: [...recordForm.lunch],
        dinner: [...recordForm.dinner],
        fruit: [...recordForm.fruit]
      };
      await persistMealFeedback(recordForm.date, MEAL_TYPES);
      lastSavedFeedback.value = {
        breakfast: { rating: recordFeedback.breakfast.rating || '', note: (recordFeedback.breakfast.note || '').trim(), items: { ...recordFeedback.breakfast.items } },
        lunch: { rating: recordFeedback.lunch.rating || '', note: (recordFeedback.lunch.note || '').trim(), items: { ...recordFeedback.lunch.items } },
        dinner: { rating: recordFeedback.dinner.rating || '', note: (recordFeedback.dinner.note || '').trim(), items: { ...recordFeedback.dinner.items } },
        fruit: { rating: recordFeedback.fruit.rating || '', note: (recordFeedback.fruit.note || '').trim(), items: { ...recordFeedback.fruit.items } }
      };
      const freezerDelta = await syncFreezerFromRecord(
        recordForm.date,
        ['breakfast', 'lunch', 'dinner'],
        { breakfast: recordForm.breakfast, lunch: recordForm.lunch, dinner: recordForm.dinner },
        prevDaySnapshot
      );
      const suffix = freezerDelta.length ? `（冰箱：${freezerDelta.join('、')}）` : '';
      const datePrefix = recordForm.date === todayDateStr.value ? '今日' : `${recordForm.date.slice(5).replace('-', '/')} `;
      showToast(`${datePrefix}全天记录已保存${suffix}`, 'success');
    });
  };

  const importFromMenu = async ({ silent = false } = {}) => {
    const db = getDb();
    let plan = displayedMenus.value.find(m => m.date === recordForm.date)
      || weeklyMenu.value.find(m => m.date === recordForm.date)
      || pastMenus.value.find(m => m.date === recordForm.date);
    if (!plan && db && recordForm.date) {
      const { data, error } = await db
        .from('baby_menus')
        .select('*, baby_menu_items(meal_type, ingredient_id, baby_ingredients(name, category))')
        .eq('date', recordForm.date)
        .maybeSingle();
      if (!error && data) plan = formatMenuRows([data])[0];
    }
    if (!plan) {
      if (!silent) showToast('未找到当日排餐', 'error');
      return false;
    }
    let totalImported = 0;
    MEAL_TYPES.forEach(mt => {
      const items = (plan[mt] || []).map(item => {
        const name = typeof item === 'object' ? item.name : item;
        const found = allIngredientsList.value.find(i => i.name === name);
        return found ? { id: found.id, name: found.name } : null;
      }).filter(Boolean);
      recordForm[mt] = items;
      totalImported += items.length;
    });
    if (totalImported === 0) {
      if (!silent) showToast('当日排餐暂无食材', 'info');
      return false;
    }
    if (!silent) showToast('已导入当天菜单', 'success');
    return true;
  };

  const goRecordForDate = async (dateStr) => {
    recordForm.date = dateStr;
    currentTab.value = 'record';
    recordSubTab.value = 'check';
    await loadRecordByDate({ autoImport: true, silent: false });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // History
  const parseRecords = (data) => (data || []).map(rec => {
    const grouped = { breakfast: [], lunch: [], dinner: [], fruit: [] };
    (rec.baby_record_items || []).forEach(item => {
      const ingName = item.baby_ingredients?.name;
      if (grouped[item.meal_type] && ingName) grouped[item.meal_type].push(ingName);
    });
    return {
      id: rec.id,
      date: rec.date,
      breakfastNames: grouped.breakfast.join(', '),
      lunchNames: grouped.lunch.join(', '),
      dinnerNames: grouped.dinner.join(', '),
      fruitNames: grouped.fruit.join(', ')
    };
  });

  const loadHistory = async () => {
    const db = getDb();
    if (!db) return;
    historyLoading.value = true;
    await withSync(async () => {
      try {
        historyRecords.value = [];
        const { data, error } = await db
          .from('baby_records')
          .select('*, baby_record_items(meal_type, baby_ingredients(name))')
          .order('date', { ascending: false })
          .range(0, historyPageSize - 1);
        if (error) { showToast('加载历史失败', 'error'); return; }
        historyRecords.value = parseRecords(data);
        hasMoreHistory.value = (data || []).length >= historyPageSize;
      } finally {
        historyLoading.value = false;
      }
    });
  };

  const loadMoreHistory = async () => {
    const db = getDb();
    if (!db || historyLoading.value) return;
    historyLoading.value = true;
    await withSync(async () => {
      try {
        const from = historyRecords.value.length;
        const { data, error } = await db
          .from('baby_records')
          .select('*, baby_record_items(meal_type, baby_ingredients(name))')
          .order('date', { ascending: false })
          .range(from, from + historyPageSize - 1);
        if (error) { showToast('加载失败', 'error'); return; }
        const newRecords = parseRecords(data);
        historyRecords.value.push(...newRecords);
        hasMoreHistory.value = (data || []).length >= historyPageSize;
      } finally {
        historyLoading.value = false;
      }
    });
  };

  const editHistoryRecord = (record) => {
    recordForm.date = record.date;
    currentTab.value = 'record';
    recordSubTab.value = 'check';
    loadRecordByDate();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteRecord = async (record) => {
    const db = getDb();
    if (!confirm('确定删除这条记录？') || !db) return;
    await withSync(async () => {
      const { error } = await db.from('baby_records').delete().eq('id', record.id);
      if (error) { showToast('删除失败', 'error'); return; }
      historyRecords.value = historyRecords.value.filter(h => h.id !== record.id);
      if (mealFeedback.value?.[record.date]) {
        const nextFb = { ...mealFeedback.value };
        delete nextFb[record.date];
        mealFeedback.value = nextFb;
        saveConfigKey('meal_feedback', nextFb, '每餐进食反馈与备注');
      }
      await restoreFreezerForDeletedRecord(record.date);
      showToast('已删除', 'success');
      loadStats();
      loadNeglectedIngredients();
      loadTrendData();
    });
  };

  // Stats & Trend
  const visibleStats = computed(() => ingredientStats.value.slice(0, statsVisibleCount.value));
  const maxStatCount = computed(() => {
    if (!ingredientStats.value.length) return 1;
    return Math.max(...ingredientStats.value.map(s => Number(s.count) || 0), 1);
  });
  const hasMoreStats = computed(() => statsVisibleCount.value < ingredientStats.value.length);
  const showMoreStats = () => { statsVisibleCount.value += 5; };

  const loadStats = async () => {
    const db = getDb();
    if (!db) return;
    statsLoading.value = true;
    statsVisibleCount.value = 5;
    try {
      const now = new Date();
      let dateFrom;
      if (statsRange.value === 'week') {
        dateFrom = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
      } else if (statsRange.value === 'month') {
        dateFrom = new Date(now.getFullYear(), now.getMonth(), 1);
      } else {
        dateFrom = new Date(now.getFullYear(), 0, 1);
      }
      const { data, error } = await db.rpc('get_ingredient_stats', {
        date_from: formatLocalDate(dateFrom),
        date_to: formatLocalDate(now)
      });
      ingredientStats.value = error ? [] : (data || []);
    } finally {
      statsLoading.value = false;
    }
  };

  const neglectedByCategory = computed(() => {
    const eaten = eatenLast14Days.value;
    const allergies = babyProfile.allergies || [];
    const result = {};
    ['meats', 'vegetables', 'staples', 'fruits'].forEach(cat => {
      const items = (ingredients[cat] || []).filter(
        ing => !eaten.has(ing.name) && !allergies.some(a => {
          const cleanA = stripEmoji(a);
          return cleanA && stripEmoji(ing.name).includes(cleanA);
        })
      );
      if (items.length > 0) result[cat] = items;
    });
    return result;
  });
  const neglectedTotalCount = computed(() =>
    Object.values(neglectedByCategory.value).reduce((sum, arr) => sum + arr.length, 0)
  );

  const loadNeglectedIngredients = async () => {
    const db = getDb();
    if (!db) return;
    const now = new Date();
    const twoWeeksAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 14);
    const { data, error } = await db.rpc('get_ingredient_stats', {
      date_from: formatLocalDate(twoWeeksAgo),
      date_to: formatLocalDate(now)
    });
    if (!error) {
      eatenLast14Days.value = new Set(
        (data || []).filter(s => Number(s.count) > 0).map(s => s.name)
      );
      neglectedLoaded.value = true;
    }
  };

  const trendSeriesMap = computed(() => {
    const map = {};
    const seen = new Set();
    const pushPoint = (ingName, date, mealKey, rating, note) => {
      if (!ingName || !RATING_META[rating]) return;
      const k = `${date}_${mealKey}_${ingName}`;
      if (seen.has(k)) return;
      seen.add(k);
      if (!map[ingName]) map[ingName] = [];
      map[ingName].push({
        date, mealKey, mealLabel: MEAL_LABEL_MAP[mealKey] || mealKey, rating, note: note || ''
      });
    };

    (trendRecordsRaw.value || []).forEach(rec => {
      const dayFb = mealFeedback.value?.[rec.date];
      if (!dayFb) return;
      MEAL_TYPES.forEach(mt => {
        const fb = dayFb[mt];
        if (!fb) return;
        (rec[mt] || []).forEach(name => {
          const r = fb.items?.[name] || fb.rating || '';
          if (r) pushPoint(name, rec.date, mt, r, fb.note || '');
        });
      });
    });

    Object.keys(mealFeedback.value || {}).sort().forEach(date => {
      const dayFb = mealFeedback.value[date];
      MEAL_TYPES.forEach(mt => {
        const fb = dayFb?.[mt];
        if (fb?.items && typeof fb.items === 'object') {
          Object.entries(fb.items).forEach(([name, r]) => {
            pushPoint(name, date, mt, r, fb.note || '');
          });
        }
      });
    });

    Object.values(map).forEach(arr => {
      arr.sort((a, b) => a.date.localeCompare(b.date) || MEAL_TYPES.indexOf(a.mealKey) - MEAL_TYPES.indexOf(b.mealKey));
    });
    return map;
  });

  const trendIngredientOptions = computed(() => {
    const nameSet = new Set(allIngredientsList.value.map(i => i.name));
    Object.keys(trendSeriesMap.value).forEach(n => nameSet.add(n));
    return Array.from(nameSet)
      .map(name => ({ name, count: (trendSeriesMap.value[name] || []).length }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
  });

  const trendChartPoints = computed(() => {
    const raw = (trendSeriesMap.value[trendIngredient.value] || []).slice(-15);
    const n = raw.length;
    if (n === 0) return [];
    return raw.map((pt, i) => {
      const meta = RATING_META[pt.rating];
      const x = n === 1 ? 171 : 36 + (i / (n - 1)) * 270;
      return { ...pt, x, y: meta.y, color: meta.color, emoji: meta.emoji, ratingLabel: meta.label };
    });
  });

  const trendPolylinePoints = computed(() =>
    trendChartPoints.value.map(p => `${p.x.toFixed(1)},${p.y}`).join(' ')
  );

  const trendXLabels = computed(() => {
    const pts = trendChartPoints.value;
    const n = pts.length;
    if (n === 0) return [];
    const idxs = n <= 5
      ? pts.map((_, i) => i)
      : [...new Set([0, Math.round((n - 1) / 3), Math.round((2 * (n - 1)) / 3), n - 1])];
    return idxs.map(idx => ({ idx, x: pts[idx].x, text: pts[idx].date.slice(5) }));
  });

  const trendSummary = computed(() => {
    const res = { like: 0, ok: 0, dislike: 0 };
    (trendSeriesMap.value[trendIngredient.value] || []).forEach(p => {
      if (res[p.rating] !== undefined) res[p.rating]++;
    });
    return res;
  });

  const selectedTrendPoint = computed(() => {
    const pts = trendChartPoints.value;
    if (!pts.length) return null;
    const idx = (selectedTrendIdx.value >= 0 && selectedTrendIdx.value < pts.length)
      ? selectedTrendIdx.value
      : pts.length - 1;
    return pts[idx];
  });

  const loadTrendData = async () => {
    const db = getDb();
    if (!db) return;
    const cutoff = formatLocalDate(new Date(Date.now() - 180 * 86400000));
    const { data, error } = await db
      .from('baby_records')
      .select('date, baby_record_items(meal_type, baby_ingredients(name))')
      .gte('date', cutoff)
      .order('date', { ascending: true });
    if (error) return;
    trendRecordsRaw.value = (data || []).map(rec => {
      const grouped = { date: rec.date, breakfast: [], lunch: [], dinner: [], fruit: [] };
      (rec.baby_record_items || []).forEach(item => {
        const n = item.baby_ingredients?.name;
        if (grouped[item.meal_type] && n) grouped[item.meal_type].push(n);
      });
      return grouped;
    });
    selectedTrendIdx.value = -1;
    const opts = trendIngredientOptions.value;
    if (!trendIngredient.value && opts.length > 0) {
      trendIngredient.value = opts[0].name;
    } else if (trendIngredient.value && (trendSeriesMap.value[trendIngredient.value] || []).length === 0 && opts[0]?.count > 0) {
      trendIngredient.value = opts[0].name;
    }
  };

  cachedStore = {
    recordForm,
    recordFeedback,
    openMealPicker,
    openNoteMeal,
    historyRecords,
    historyLoading,
    hasMoreHistory,
    statsRange,
    ingredientStats,
    statsLoading,
    visibleStats,
    maxStatCount,
    hasMoreStats,
    showMoreStats,
    neglectedLoaded,
    neglectedByCategory,
    neglectedTotalCount,
    trendIngredient,
    trendIngredientOptions,
    trendChartPoints,
    trendPolylinePoints,
    trendXLabels,
    trendSummary,
    selectedTrendIdx,
    selectedTrendPoint,
    toggleMealRating,
    getEffectiveItemRating,
    cycleItemRating,
    getItemRatingClass,
    getHistoryFeedback,
    formatHistoryMealWithItems,
    loadRecordByDate,
    toggleRecordIngredient,
    hasMealChanged,
    saveSingleMeal,
    saveRecord,
    importFromMenu,
    goRecordForDate,
    loadHistory,
    loadMoreHistory,
    editHistoryRecord,
    deleteRecord,
    loadStats,
    loadNeglectedIngredients,
    loadTrendData
  };
  return cachedStore;
};
