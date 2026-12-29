import { ref, reactive, computed } from '../core/vue.js';
import { MEAL_TYPES, stripEmoji, formatMealDisplay } from '../core/constants.js';
import { formatLocalDate, addLocalDays, getDayOfWeek, getNextMondayStr } from '../core/date.js';
import { getDb, withSync, extractFunctionError } from '../core/supabase.js';
import { showToast } from '../core/toast.js';
import {
  todayDateStr,
  currentTab,
  weeklyMenu,
  selectedMenuDate,
  configLoaded
} from '../core/sharedState.js';
import { useConfigStore, registerConfigConsumer } from './useConfigStore.js';
import { useIngredientsStore } from './useIngredientsStore.js';
import { useFreezerStore } from './useFreezerStore.js';
import { useMenuStore } from './useMenuStore.js';

const shopDraft = reactive({
  stage: 1,
  startDate: getNextMondayStr(todayDateStr.value),
  days: 7,
  seasonSummary: '',
  roughPreview: [],
  sundayItems: [],
  midweekItems: [],
  prepGuide: { fridgeFirst: [], freezePortions: [], durableLater: [] },
  syncedToFridge: false
});

const shopShowPreview = ref(false);
const shopShowStocked = ref(false);
const shopAddModal = reactive({ show: false, target: 'sunday' });
const usageCatFilter = ref('all');

const aiGenerating = ref(false);
const aiElapsedSec = ref(0);
const aiLastError = ref('');
let aiElapsedTimer = null;
let aiRequestSeq = 0;
let shopDraftSaveTimer = null;

let cachedStore = null;

export const useShopStore = () => {
  if (cachedStore) return cachedStore;

  const {
    vegCounts, babyProfile, aiNote, menuRecipes,
    saveConfigKey, flushVegCountsSave, hasPendingVegSave
  } = useConfigStore();
  const { allIngredientsList, loadIngredients } = useIngredientsStore();
  const {
    freezerItems, freezerList, fridgeStockCounts, fridgePlanModal,
    findFreezerKey, normalizeBatches, applyBatchDelta, isDefaultUnlimitedItem,
    recordFreezerHistory, flushFreezerSave, hasPendingFreezerSave
  } = useFreezerStore();
  const { getMealRecipe, saveMenuDays } = useMenuStore();

  const flushShopDraftSave = async (force = false) => {
    clearTimeout(shopDraftSaveTimer);
    shopDraftSaveTimer = null;
    if (!force && !configLoaded.value) return false;
    return await saveConfigKey('shopping_draft', {
      stage: shopDraft.stage,
      startDate: shopDraft.startDate,
      days: shopDraft.days,
      seasonSummary: shopDraft.seasonSummary,
      roughPreview: shopDraft.roughPreview,
      sundayItems: shopDraft.sundayItems,
      midweekItems: shopDraft.midweekItems,
      prepGuide: shopDraft.prepGuide,
      syncedToFridge: shopDraft.syncedToFridge
    }, '采买排餐三步草稿');
  };

  const scheduleShopDraftSave = () => {
    if (!configLoaded.value) return;
    clearTimeout(shopDraftSaveTimer);
    shopDraftSaveTimer = setTimeout(flushShopDraftSave, 150);
  };

  const hasPendingShopSave = () => Boolean(shopDraftSaveTimer);

  registerConfigConsumer({
    hydrate: (map) => {
      if (map.shopping_draft && typeof map.shopping_draft === 'object') {
        const d = map.shopping_draft;
        const dDays = d.days ? Math.max(1, Math.min(7, Number(d.days) || 7)) : shopDraft.days;
        const hasSavedItems = (Array.isArray(d.sundayItems) && d.sundayItems.length > 0)
          || (Array.isArray(d.midweekItems) && d.midweekItems.length > 0);
        const dEnd = d.startDate ? addLocalDays(d.startDate, dDays - 1) : '';
        shopDraft.stage = [1, 2, 3].includes(Number(d.stage)) ? Number(d.stage) : 1;
        if (d.startDate && (dEnd >= todayDateStr.value || hasSavedItems)) shopDraft.startDate = d.startDate;
        if (d.days) shopDraft.days = dDays;
        shopDraft.seasonSummary = typeof d.seasonSummary === 'string' ? d.seasonSummary : '';
        shopDraft.roughPreview = Array.isArray(d.roughPreview) ? d.roughPreview : [];
        shopDraft.sundayItems = Array.isArray(d.sundayItems) ? d.sundayItems : [];
        shopDraft.midweekItems = Array.isArray(d.midweekItems) ? d.midweekItems : [];
        shopDraft.prepGuide = d.prepGuide && typeof d.prepGuide === 'object'
          ? {
            fridgeFirst: Array.isArray(d.prepGuide.fridgeFirst) ? d.prepGuide.fridgeFirst : [],
            freezePortions: Array.isArray(d.prepGuide.freezePortions) ? d.prepGuide.freezePortions : [],
            durableLater: Array.isArray(d.prepGuide.durableLater) ? d.prepGuide.durableLater : []
          }
          : { fridgeFirst: [], freezePortions: [], durableLater: [] };
        shopDraft.syncedToFridge = Boolean(d.syncedToFridge);
      }
    },
    flushIfPending: async () => {
      if (shopDraftSaveTimer) await flushShopDraftSave();
    }
  });

  const setShopStage = (n) => {
    shopDraft.stage = n;
    scheduleShopDraftSave();
  };

  const tomorrowDateStr = computed(() => addLocalDays(todayDateStr.value, 1));
  const dayAfterTomorrowDateStr = computed(() => addLocalDays(todayDateStr.value, 2));
  const shopEndDate = computed(() =>
    addLocalDays(shopDraft.startDate || todayDateStr.value, Math.max(0, (Number(shopDraft.days) || 1) - 1))
  );

  const midweekReplanWindow = computed(() => {
    const start = shopDraft.startDate;
    const days = Number(shopDraft.days) || 0;
    if (!start || days < 4) return null;
    const baseMidweekStart = addLocalDays(start, 3);
    const planEnd = addLocalDays(start, days - 1);
    const effectiveStart = todayDateStr.value > baseMidweekStart ? todayDateStr.value : baseMidweekStart;
    if (effectiveStart > planEnd) return null;
    const toLocalDate = (s) => {
      const [y, m, d] = s.split('-').map(Number);
      return new Date(y, m - 1, d);
    };
    const remainingDays = Math.round((toLocalDate(planEnd) - toLocalDate(effectiveStart)) / 86400000) + 1;
    const startDayNum = Math.round((toLocalDate(effectiveStart) - toLocalDate(start)) / 86400000) + 1;
    return {
      earlyStart: start,
      midweekStart: effectiveStart,
      remainingDays,
      startDayNum,
      endDayNum: days
    };
  });

  const setShopStartOffset = (offsetDays) => {
    shopDraft.startDate = addLocalDays(todayDateStr.value, offsetDays);
    scheduleShopDraftSave();
  };
  const setShopDays = (n) => {
    shopDraft.days = Math.max(1, Math.min(7, Number(n) || 1));
    scheduleShopDraftSave();
  };
  const setShopNextMonday = () => {
    shopDraft.startDate = getNextMondayStr(todayDateStr.value);
    shopDraft.days = 7;
    scheduleShopDraftSave();
  };

  const sundayShopGroups = computed(() => {
    const defs = [
      { key: 'meats', title: '肉类（周日买齐）' },
      { key: 'cn_fresh', title: '华超鲜菜（前 3 天先吃）' },
      { key: 'cn_durable', title: '耐放菜（后半周开封）' },
      { key: 'fruits', title: '前半周水果' },
      { key: 'pantry_restock', title: '冰箱告急补货' }
    ];
    return defs.map(d => ({
      ...d,
      items: shopDraft.sundayItems
        .filter(it => it.cat === d.key)
        .sort((a, b) => (a.status === 'skipped' ? 1 : 0) - (b.status === 'skipped' ? 1 : 0))
    }));
  });
  const sundayBoughtCount = computed(() => shopDraft.sundayItems.filter(i => i.status === 'bought').length);
  const sundayActiveCount = computed(() => shopDraft.sundayItems.filter(i => i.status !== 'skipped').length);

  const sortedMidweekItems = computed(() =>
    [...shopDraft.midweekItems].sort((a, b) => (a.status === 'skipped' ? 1 : 0) - (b.status === 'skipped' ? 1 : 0))
  );
  const midweekBoughtCount = computed(() => shopDraft.midweekItems.filter(i => i.status === 'bought').length);
  const midweekActiveCount = computed(() => shopDraft.midweekItems.filter(i => i.status !== 'skipped').length);

  // Stage 3: Weekly ingredient usage & dish breakdown
  const weeklyUsageGroups = computed(() => {
    const mealShort = { breakfast: '早', lunch: '午', dinner: '晚', fruit: '果' };
    const ingById = new Map(allIngredientsList.value.map(i => [i.id, i]));
    const ingByName = new Map(allIngredientsList.value.map(i => [i.name, i]));
    const byCat = { vegetables: {}, meats: {}, fruits: {}, staples: {} };

    (weeklyMenu.value || []).forEach(day => {
      MEAL_TYPES.forEach((mt, mealIdx) => {
        const rec = getMealRecipe(day.date, mt);
        const seenInMeal = new Set();
        (day[mt] || []).forEach(rawItem => {
          const ingId = typeof rawItem === 'object' ? (rawItem.ingredient_id || rawItem.id) : null;
          const name = typeof rawItem === 'object' ? rawItem.name : String(rawItem || '');
          if (!name || seenInMeal.has(name)) return;
          seenInMeal.add(name);
          const meta = (ingId && ingById.get(ingId)) || ingByName.get(name);
          const cat = (typeof rawItem === 'object' && rawItem.category)
            || meta?.category
            || (mt === 'fruit' ? 'fruits' : 'vegetables');
          if (!byCat[cat]) return;
          if (!byCat[cat][name]) {
            byCat[cat][name] = { name, category: cat, firstDate: day.date, firstMealIdx: mealIdx, usages: [] };
          }
          byCat[cat][name].usages.push({
            day,
            mealKey: mt,
            when: `${getDayOfWeek(day.date)}${mealShort[mt]}`,
            dish: rec?.dish || '',
            hasRecipe: Boolean(rec)
          });
        });
      });
    });

    const groupDefs = [
      { key: 'vegetables', icon: '🥬', title: '蔬菜' },
      { key: 'meats', icon: '🥩', title: '肉蛋海鲜' },
      { key: 'fruits', icon: '🍎', title: '水果' },
      { key: 'staples', icon: '🌾', title: '主食' }
    ];

    return groupDefs.map(def => {
      const items = Object.values(byCat[def.key] || {})
        .map(it => ({ ...it, count: it.usages.length }))
        .sort((a, b) =>
          a.firstDate.localeCompare(b.firstDate)
          || a.firstMealIdx - b.firstMealIdx
          || b.count - a.count
          || a.name.localeCompare(b.name, 'zh-CN')
        );
      return { ...def, items };
    }).filter(g => g.items.length > 0);
  });

  const weeklyUsageTotalCount = computed(() =>
    weeklyUsageGroups.value.reduce((sum, g) => sum + g.items.length, 0)
  );

  const weeklyUsageFilters = computed(() => [
    { key: 'all', label: `全部 ${weeklyUsageTotalCount.value}` },
    ...weeklyUsageGroups.value.map(g => ({ key: g.key, label: `${g.title} ${g.items.length}` }))
  ]);

  const filteredWeeklyUsageGroups = computed(() => {
    if (usageCatFilter.value === 'all') return weeklyUsageGroups.value;
    const matched = weeklyUsageGroups.value.filter(g => g.key === usageCatFilter.value);
    return matched.length > 0 ? matched : weeklyUsageGroups.value;
  });

  const toggleShopItemBought = (it) => {
    if (it.status === 'skipped') return;
    it.status = it.status === 'bought' ? 'pending' : 'bought';
    scheduleShopDraftSave();
  };

  const toggleShopItemSkip = (it) => {
    if (it.status === 'skipped') {
      it.status = 'bought';
      showToast(`已恢复「${it.name}」`, 'info');
    } else {
      it.status = 'skipped';
      showToast(`已跳过「${it.name}」`, 'info');
    }
    scheduleShopDraftSave();
  };

  const openShopAddModal = (target) => {
    if (allIngredientsList.value.length === 0) loadIngredients();
    shopAddModal.target = target;
    shopAddModal.show = true;
  };

  const isShopItemInList = (name, target) => {
    const list = target === 'midweek' ? shopDraft.midweekItems : shopDraft.sundayItems;
    return list.some(i => i.name === name && i.status !== 'skipped');
  };

  const addShopExtraItem = (ing, cat) => {
    const isMw = shopAddModal.target === 'midweek';
    const list = isMw ? shopDraft.midweekItems : shopDraft.sundayItems;
    const existing = list.find(i => i.name === ing.name);
    if (existing) {
      if (existing.status === 'skipped') {
        existing.status = 'bought';
        showToast(`已恢复：${ing.name}`, 'success');
      } else {
        const idx = list.indexOf(existing);
        if (idx >= 0) list.splice(idx, 1);
        showToast(`已移除：${ing.name}`, 'info');
      }
    } else {
      let shopCat = cat;
      let hint = isMw ? '周中临时加买' : '现场加买';
      if (!isMw) {
        if (cat === 'meats') { shopCat = 'meats'; hint = '现场加买 · 按需冷藏/冷冻'; }
        else if (cat === 'fruits') { shopCat = 'fruits'; hint = '现场加买 · 前半周水果'; }
        else if (cat === 'staples' || ing.storage === 'frozen_pantry') { shopCat = 'pantry_restock'; hint = '现场加买 · 冷冻/常备'; }
        else if (ing.storage === 'durable') { shopCat = 'cn_durable'; hint = '现场加买 · 耐放留后半周'; }
        else { shopCat = 'cn_fresh'; hint = '现场加买 · 前半周先吃'; }
      }
      list.push({ id: ing.id, name: ing.name, cat: shopCat, hint, status: 'bought' });
      showToast(`已加买「${ing.name}」`, 'success');
    }
    scheduleShopDraftSave();
  };

  const persistAIPlanToMenus = async (aiPlan, startBase, expectedDays) => {
    const today = new Date();
    const missingNames = [];
    const resolve = (name) => {
      if (!name || typeof name !== 'string') return null;
      const trimmed = name.trim();
      if (!trimmed) return null;
      const found = allIngredientsList.value.find(ig => ig.name.trim() === trimmed)
        || allIngredientsList.value.find(ig => stripEmoji(ig.name) === stripEmoji(trimmed));
      if (!found) missingNames.push(trimmed);
      return found || null;
    };
    const resolveList = (val) => {
      if (!val) return [];
      const arr = Array.isArray(val)
        ? val
        : (typeof val === 'string' ? val.split(/[,，、]/).map(s => s.trim()).filter(Boolean) : []);
      return arr.map(resolve).filter(Boolean);
    };
    const eggIng = allIngredientsList.value.find(ig => {
      const plain = stripEmoji(ig.name);
      return plain === '鸡蛋' || plain.includes('鸡蛋');
    });
    const isEggAllergic = (babyProfile.allergies || []).some(a => {
      const cleanA = stripEmoji(a);
      return cleanA && ('鸡蛋'.includes(cleanA) || (eggIng && stripEmoji(eggIng.name).includes(cleanA)));
    });
    const makeMeal = (meal, isBreakfast = false) => {
      if (!meal) return [];
      const list = [resolve(meal.meats), ...resolveList(meal.vegetables), resolve(meal.staples)].filter(Boolean);
      if (isBreakfast && eggIng && !isEggAllergic && !list.some(i => i.id === eggIng.id)) {
        list.unshift(eggIng);
      }
      return list;
    };
    const extractRecipe = (meal) => {
      if (!meal || typeof meal !== 'object') return null;
      const dish = typeof meal.dish === 'string' ? meal.dish.trim() : '';
      const method = typeof meal.method === 'string'
        ? meal.method.trim()
        : (typeof meal.recipe === 'string' ? meal.recipe.trim() : '');
      return (dish || method) ? { dish, method } : null;
    };

    const newRecipes = {};
    const menuDays = aiPlan.slice(0, expectedDays).map((day, i) => {
      const dateStr = addLocalDays(startBase, i);
      const dayRec = {};
      ['breakfast', 'lunch', 'dinner'].forEach(mt => {
        const r = extractRecipe(day[mt]);
        if (r) dayRec[mt] = r;
      });
      const fruitTip = typeof day.fruit_tip === 'string' ? day.fruit_tip.trim() : '';
      if (fruitTip) dayRec.fruit = { dish: fruitTip, method: '' };
      if (Object.keys(dayRec).length > 0) newRecipes[dateStr] = dayRec;
      return {
        date: dateStr,
        breakfast: makeMeal(day.breakfast, true),
        lunch: makeMeal(day.lunch),
        dinner: makeMeal(day.dinner),
        fruit: [resolve(day.fruit)].filter(Boolean)
      };
    });

    await saveMenuDays(menuDays);

    const cutoffDate = formatLocalDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 14));
    const mergedRecipes = {};
    Object.entries(menuRecipes.value || {}).forEach(([dt, val]) => {
      if (dt >= cutoffDate && dt < startBase) mergedRecipes[dt] = val;
    });
    Object.entries(newRecipes).forEach(([dt, val]) => {
      mergedRecipes[dt] = val;
    });
    menuRecipes.value = mergedRecipes;
    await saveConfigKey('menu_recipes', mergedRecipes, 'AI 排餐推荐做法');
    return { missingNames, menuDays };
  };

  const cancelAIGeneration = () => {
    if (!aiGenerating.value) return;
    aiRequestSeq++;
    clearInterval(aiElapsedTimer);
    aiElapsedTimer = null;
    aiGenerating.value = false;
    aiElapsedSec.value = 0;
    showToast('已取消', 'info');
  };

  const startAITimer = () => {
    const reqId = ++aiRequestSeq;
    aiLastError.value = '';
    aiGenerating.value = true;
    aiElapsedSec.value = 0;
    clearInterval(aiElapsedTimer);
    aiElapsedTimer = setInterval(() => { aiElapsedSec.value++; }, 1000);
    return reqId;
  };
  const stopAITimer = (reqId) => {
    if (reqId === aiRequestSeq) {
      clearInterval(aiElapsedTimer);
      aiElapsedTimer = null;
      aiGenerating.value = false;
    }
  };

  const generateShoppingDraft = async () => {
    const db = getDb();
    if (!db || aiGenerating.value) return;
    if (shopDraft.sundayItems.some(i => i.status === 'bought')) {
      if (!confirm('当前华超清单已有勾选「已买」的食材，重新生成会覆盖现有清单，确定继续吗？')) return;
    }
    const reqId = startAITimer();
    await withSync(async () => {
      try {
        if (hasPendingVegSave()) await flushVegCountsSave();
        if (hasPendingFreezerSave()) await flushFreezerSave();
        await loadIngredients();
        const cleanedNote = (aiNote.value || '').trim();
        await saveConfigKey('ai_extra_note', { note: cleanedNote }, 'AI 排餐备注');

        const { data, error } = await db.functions.invoke('smooth-action', {
          body: {
            mode: 'shopping_draft',
            days: shopDraft.days,
            startDate: shopDraft.startDate,
            vegCounts: { breakfast: vegCounts.breakfast, lunch: vegCounts.lunch, dinner: vegCounts.dinner },
            extraNote: cleanedNote
          }
        });
        if (reqId !== aiRequestSeq) return;
        if (error || !Array.isArray(data?.sunday_items)) {
          const msg = await extractFunctionError(data, error, '生成参考单失败');
          aiLastError.value = msg;
          showToast(msg, 'error');
          return;
        }
        shopDraft.seasonSummary = data.season_summary || '';
        shopDraft.roughPreview = Array.isArray(data.rough_preview) ? data.rough_preview : [];
        shopDraft.sundayItems = data.sunday_items.map(it => ({
          id: it.id,
          name: it.name,
          cat: it.cat || 'cn_fresh',
          hint: it.hint || '周日华超采买',
          status: 'pending'
        }));
        shopDraft.stage = 2;
        shopShowPreview.value = false;
        configLoaded.value = true;
        await flushShopDraftSave(true);
        showToast('已生成参考单', 'success');
      } catch (e) {
        if (reqId !== aiRequestSeq) return;
        aiLastError.value = e.message || '网络异常';
        showToast('生成失败: ' + (e.message || '网络异常'), 'error');
      } finally {
        stopAITimer(reqId);
      }
    });
  };

  const openFridgePlanModal = () => {
    if (!shopDraft.startDate || shopDraft.startDate < todayDateStr.value) {
      shopDraft.startDate = addLocalDays(todayDateStr.value, 1);
    }
    aiLastError.value = '';
    fridgePlanModal.show = true;
  };

  const saveBoughtItemsToFridge = async (target = 'sunday', silent = false) => {
    const db = getDb();
    const list = target === 'midweek' ? shopDraft.midweekItems : shopDraft.sundayItems;
    const bought = (list || []).filter(i => i.status === 'bought');
    if (bought.length === 0) {
      if (!silent) showToast('请先勾选已买到的食材', 'info');
      return 0;
    }
    if (allIngredientsList.value.length === 0 && db) await loadIngredients();
    const ingByName = new Map(allIngredientsList.value.map(i => [i.name, i]));
    const ingByPlain = new Map(allIngredientsList.value.map(i => [stripEmoji(i.name), i]));
    const today = formatLocalDate();
    const next = { ...freezerItems.value };
    let savedCount = 0;

    bought.forEach(it => {
      const meta = ingByName.get(it.name) || ingByPlain.get(stripEmoji(it.name));
      const canonicalName = meta?.name || it.name;
      const existingKey = findFreezerKey(canonicalName);
      const storeKey = existingKey || canonicalName;
      const category = meta?.category || (
        it.cat === 'meats' ? 'meats'
          : it.cat === 'fruits' ? 'fruits'
            : it.cat === 'staples' ? 'staples'
              : 'vegetables'
      );
      const storage = meta?.storage || (it.cat === 'cn_durable' ? 'durable' : 'fresh');
      const curr = next[storeKey];

      if ((category === 'vegetables' && storage !== 'frozen_pantry') || category === 'fruits') {
        const alreadyToday = Boolean(curr?.freshStock && curr?.stockedAt === today);
        next[storeKey] = {
          category, unlimited: false, freshStock: true, freshBoughtAt: '', lowFlag: false,
          qty: 0, batches: [], threshold: 0, batchSize: 1, stockedAt: today, lastBatchQty: 0
        };
        if (!alreadyToday) {
          recordFreezerHistory({
            name: storeKey, delta: 1, unlimited: true,
            note: target === 'midweek' ? '周中补货入库' : '采买鲜货入库', source: 'shop', date: today
          });
        }
        savedCount++;
      } else if (category === 'vegetables' && storage === 'frozen_pantry') {
        const wasMissingOrLow = !curr || Boolean(curr.lowFlag);
        next[storeKey] = {
          category: 'vegetables', unlimited: true, freshStock: false, freshBoughtAt: '', lowFlag: false,
          qty: 0, batches: [], threshold: 2, batchSize: 6, stockedAt: today, lastBatchQty: 0
        };
        if (wasMissingOrLow) recordFreezerHistory({ name: storeKey, delta: 1, unlimited: true, note: '已补常备', source: 'shop', date: today });
        savedCount++;
      } else if (category === 'meats') {
        if ((curr && curr.unlimited) || (!curr && isDefaultUnlimitedItem(storeKey))) {
          const wasMissingOrLow = !curr || Boolean(curr.lowFlag);
          next[storeKey] = {
            category: 'meats', unlimited: true, freshStock: false, freshBoughtAt: '', lowFlag: false,
            qty: 0, batches: [], threshold: 2, batchSize: 6, stockedAt: today, lastBatchQty: 0
          };
          if (wasMissingOrLow) recordFreezerHistory({ name: storeKey, delta: 1, unlimited: true, note: '已补常备', source: 'shop', date: today });
        } else if (curr && !curr.freshStock && normalizeBatches(curr).reduce((s, b) => s + b.qty, 0) > 0) {
          const alreadyMarked = curr.freshBoughtAt === today;
          next[storeKey] = { ...curr, freshBoughtAt: today };
          if (!alreadyMarked) recordFreezerHistory({ name: storeKey, delta: 1, unlimited: true, note: '新买待分装', source: 'shop', date: today });
        } else {
          const alreadyToday = Boolean(curr?.freshStock && curr?.stockedAt === today);
          next[storeKey] = {
            category: 'meats', unlimited: false, freshStock: true, freshBoughtAt: '', lowFlag: false,
            qty: 0, batches: [], threshold: curr?.threshold ?? 2, batchSize: curr?.batchSize ?? 6, stockedAt: today, lastBatchQty: 0
          };
          if (!alreadyToday) recordFreezerHistory({ name: storeKey, delta: 1, unlimited: true, note: '新买待分装', source: 'shop', date: today });
        }
        savedCount++;
      } else {
        if ((curr && curr.unlimited) || (!curr && isDefaultUnlimitedItem(storeKey))) {
          const wasMissingOrLow = !curr || Boolean(curr.lowFlag);
          next[storeKey] = {
            category: 'staples', unlimited: true, freshStock: false, freshBoughtAt: '', lowFlag: false,
            qty: 0, batches: [], threshold: 2, batchSize: 6, stockedAt: today, lastBatchQty: 0
          };
          if (wasMissingOrLow) recordFreezerHistory({ name: storeKey, delta: 1, unlimited: true, note: '已补常备', source: 'shop', date: today });
        } else if (curr && !curr.freshStock && normalizeBatches(curr).reduce((s, b) => s + b.qty, 0) > 0) {
          const alreadyMarked = curr.freshBoughtAt === today;
          next[storeKey] = { ...curr, freshBoughtAt: today };
          if (!alreadyMarked) recordFreezerHistory({ name: storeKey, delta: 1, unlimited: true, note: '采买补货', source: 'shop', date: today });
        } else {
          const alreadyToday = Boolean(curr?.freshStock && curr?.stockedAt === today);
          next[storeKey] = {
            category: 'staples', unlimited: false, freshStock: true, freshBoughtAt: '', lowFlag: false,
            qty: 0, batches: [], threshold: curr?.threshold ?? 2, batchSize: curr?.batchSize ?? 6, stockedAt: today, lastBatchQty: 0
          };
          if (!alreadyToday) recordFreezerHistory({ name: storeKey, delta: 1, unlimited: true, note: '采买补货', source: 'shop', date: today });
        }
        savedCount++;
      }
    });

    freezerItems.value = next;
    configLoaded.value = true;
    await flushFreezerSave();
    if (!silent) showToast(`已存入冰箱 ${savedCount} 样`, 'success');
    return savedCount;
  };

  const generateMenuFromFridge = async () => {
    const db = getDb();
    if (!db || aiGenerating.value) return;
    const counts = fridgeStockCounts.value;
    if (counts.meats + counts.vegs + counts.fruits + counts.staples === 0) {
      showToast('冰箱里还没有可用食材', 'error');
      return;
    }
    const reqId = startAITimer();
    await withSync(async () => {
      try {
        if (hasPendingVegSave()) await flushVegCountsSave();
        if (hasPendingFreezerSave()) await flushFreezerSave();
        await loadIngredients();
        const cleanedNote = (aiNote.value || '').trim();
        await saveConfigKey('ai_extra_note', { note: cleanedNote }, 'AI 排餐备注');

        const { data, error } = await db.functions.invoke('smooth-action', {
          body: {
            mode: 'plan_from_fridge',
            days: shopDraft.days,
            startDate: shopDraft.startDate,
            vegCounts: { breakfast: vegCounts.breakfast, lunch: vegCounts.lunch, dinner: vegCounts.dinner },
            extraNote: cleanedNote,
            bought_items: []
          }
        });
        if (reqId !== aiRequestSeq) return;
        if (error || !Array.isArray(data?.plan) || data.plan.length === 0) {
          const msg = await extractFunctionError(data, error, '按库存排餐失败');
          aiLastError.value = msg;
          showToast(msg, 'error');
          return;
        }
        const { missingNames } = await persistAIPlanToMenus(data.plan, shopDraft.startDate, shopDraft.days);
        if (data.prep_guide && typeof data.prep_guide === 'object') {
          shopDraft.prepGuide = {
            fridgeFirst: Array.isArray(data.prep_guide.fridge_first) ? data.prep_guide.fridge_first : [],
            freezePortions: Array.isArray(data.prep_guide.freeze_portions) ? data.prep_guide.freeze_portions : [],
            durableLater: Array.isArray(data.prep_guide.durable_later) ? data.prep_guide.durable_later : []
          };
        }
        if (Array.isArray(data.midweek_items) && data.midweek_items.length > 0) {
          shopDraft.midweekItems = data.midweek_items.map(it => ({
            id: it.id, name: it.name, cat: it.cat || 'vegetables',
            hint: it.hint || '周中西超补货', status: 'pending'
          }));
        }
        selectedMenuDate.value = shopDraft.startDate;
        configLoaded.value = true;
        await flushShopDraftSave(true);
        fridgePlanModal.show = false;
        currentTab.value = 'menu';
        if (missingNames.length > 0) {
          const uniqueMissing = Array.from(new Set(missingNames));
          showToast(`排餐完成（${uniqueMissing.length}项未匹配已跳过：${uniqueMissing.slice(0, 3).join('、')}）`, 'info');
        } else {
          showToast(data.season_note ? `已排餐 · ${data.season_note}` : '已按库存生成菜单', 'success');
        }
      } catch (e) {
        if (reqId !== aiRequestSeq) return;
        aiLastError.value = e.message || '网络异常';
        showToast('排餐失败: ' + (e.message || '网络异常'), 'error');
      } finally {
        stopAITimer(reqId);
      }
    });
  };

  const generateMenuFromBought = async () => {
    const db = getDb();
    if (!db || aiGenerating.value) return;
    const boughtItems = shopDraft.sundayItems.filter(i => i.status === 'bought');
    if (boughtItems.length === 0) {
      showToast('请先勾选买到的食材', 'error');
      return;
    }
    const reqId = startAITimer();
    await withSync(async () => {
      try {
        if (hasPendingVegSave()) await flushVegCountsSave();
        await loadIngredients();
        await saveBoughtItemsToFridge('sunday', true);

        const { data, error } = await db.functions.invoke('smooth-action', {
          body: {
            mode: 'plan_from_fridge',
            days: shopDraft.days,
            startDate: shopDraft.startDate,
            vegCounts: { breakfast: vegCounts.breakfast, lunch: vegCounts.lunch, dinner: vegCounts.dinner },
            extraNote: (aiNote.value || '').trim(),
            bought_items: boughtItems.map(i => ({ name: i.name, cat: i.cat }))
          }
        });
        if (reqId !== aiRequestSeq) return;
        if (error || !Array.isArray(data?.plan) || data.plan.length === 0) {
          const msg = await extractFunctionError(data, error, '精排菜单失败');
          aiLastError.value = msg;
          showToast(msg, 'error');
          return;
        }

        const { missingNames } = await persistAIPlanToMenus(data.plan, shopDraft.startDate, shopDraft.days);

        const boughtSet = new Set(boughtItems.map(i => i.name));
        const ingByName = new Map(allIngredientsList.value.map(i => [i.name, i]));
        const planRange = weeklyMenu.value.filter(
          d => d.date >= shopDraft.startDate && d.date < addLocalDays(shopDraft.startDate, shopDraft.days)
        );

        let fridgeFirst = Array.isArray(data.prep_guide?.fridge_first) ? data.prep_guide.fridge_first : [];
        let freezePortions = Array.isArray(data.prep_guide?.freeze_portions) ? data.prep_guide.freeze_portions : [];
        let durableLater = Array.isArray(data.prep_guide?.durable_later) ? data.prep_guide.durable_later : [];

        if (!fridgeFirst.length && !freezePortions.length && !durableLater.length) {
          const ffSet = new Set();
          const dlSet = new Set();
          const fpMap = {};
          boughtItems.forEach(it => {
            const meta = ingByName.get(it.name);
            const st = meta?.storage || (it.cat === 'cn_durable' ? 'durable' : 'fresh');
            if (it.cat === 'cn_durable' || st === 'durable') dlSet.add(it.name);
            else if (it.cat !== 'meats' && st !== 'frozen_pantry') ffSet.add(it.name);
          });
          planRange.forEach((day, idx) => {
            ['lunch', 'dinner'].forEach(mt => {
              (day[mt] || []).forEach(it => {
                if (it?.category === 'meats' && boughtSet.has(it.name)) {
                  if (idx <= 1) ffSet.add(it.name);
                  else fpMap[it.name] = (fpMap[it.name] || 0) + 1;
                }
              });
            });
          });
          fridgeFirst = Array.from(ffSet);
          durableLater = Array.from(dlSet);
          freezePortions = Object.entries(fpMap).map(([name, portions]) => ({ name, portions }));
        }

        let midweekItems = Array.isArray(data.midweek_items)
          ? data.midweek_items.map(it => ({
            id: it.id, name: it.name, cat: it.cat || 'vegetables',
            hint: it.hint || '周中西超补货', status: 'pending'
          }))
          : [];

        if (midweekItems.length === 0 && shopDraft.days >= 5) {
          const seenMw = new Set();
          planRange.slice(3).forEach((day, offset) => {
            const dNum = offset + 4;
            MEAL_TYPES.forEach(mt => {
              (day[mt] || []).forEach(it => {
                const meta = ingByName.get(it.name);
                if (!meta || boughtSet.has(meta.name) || seenMw.has(meta.name)) return;
                if (meta.category === 'vegetables' && meta.channel === 'local' && meta.storage !== 'frozen_pantry') {
                  seenMw.add(meta.name);
                  midweekItems.push({ id: meta.id, name: meta.name, cat: 'vegetables', hint: `Day ${dNum}+ · 周中西超鲜补`, status: 'pending' });
                } else if (meta.category === 'fruits' && meta.channel === 'local') {
                  seenMw.add(meta.name);
                  midweekItems.push({ id: meta.id, name: meta.name, cat: 'fruits', hint: `Day ${dNum}+ · 后半周水果`, status: 'pending' });
                }
              });
            });
          });
        }

        shopDraft.prepGuide = { fridgeFirst, freezePortions, durableLater };
        shopDraft.midweekItems = midweekItems;
        shopDraft.syncedToFridge = false;
        shopDraft.stage = 3;
        selectedMenuDate.value = shopDraft.startDate;
        configLoaded.value = true;
        await flushShopDraftSave(true);

        if (missingNames.length > 0) {
          const uniqueMissing = Array.from(new Set(missingNames));
          showToast(`精排完成（${uniqueMissing.length}项未匹配已跳过：${uniqueMissing.slice(0, 3).join('、')}）`, 'info');
        } else {
          showToast(data.season_note ? `精排完成 · ${data.season_note}` : '已按实买生成详单', 'success');
        }
      } catch (e) {
        if (reqId !== aiRequestSeq) return;
        aiLastError.value = e.message || '网络异常';
        showToast('精排失败: ' + (e.message || '网络异常'), 'error');
      } finally {
        stopAITimer(reqId);
      }
    });
  };

  const syncPrepMeatsToFridge = async () => {
    const portionsList = shopDraft.prepGuide?.freezePortions || [];
    if (!portionsList.length || shopDraft.syncedToFridge) return;
    const today = formatLocalDate();
    const next = { ...freezerItems.value };
    const addedLabels = [];
    portionsList.forEach(p => {
      const count = Math.max(1, Number(p.portions) || 1);
      const existingKey = findFreezerKey(p.name);
      if (existingKey && next[existingKey]) {
        const curr = next[existingKey];
        if (curr.unlimited) {
          next[existingKey] = { ...curr, lowFlag: false, stockedAt: today };
          recordFreezerHistory({ name: existingKey, delta: 1, unlimited: true, note: '已补常备', source: 'prep', date: today });
        } else if (curr.freshStock) {
          next[existingKey] = {
            ...curr, freshStock: false, freshBoughtAt: '', unlimited: false, lowFlag: false,
            qty: count, batches: [{ date: today, qty: count }],
            threshold: curr.threshold || 2, batchSize: Math.max(4, curr.batchSize || count),
            stockedAt: today, lastBatchQty: count
          };
          recordFreezerHistory({ name: existingKey, delta: count, qty: count, source: 'prep', date: today });
        } else {
          const updated = applyBatchDelta(curr, count, today);
          updated.freshBoughtAt = '';
          next[existingKey] = updated;
          recordFreezerHistory({ name: existingKey, delta: count, qty: updated.qty, source: 'prep', date: today });
        }
        addedLabels.push(`${existingKey}+${count}`);
      } else {
        next[p.name] = {
          category: 'meats', unlimited: false, freshStock: false, freshBoughtAt: '', lowFlag: false,
          qty: count, batches: [{ date: today, qty: count }],
          threshold: 2, batchSize: Math.max(4, count), stockedAt: today, lastBatchQty: count
        };
        recordFreezerHistory({ name: p.name, delta: count, qty: count, source: 'prep', date: today });
        addedLabels.push(`${p.name}+${count}`);
      }
    });
    freezerItems.value = next;
    shopDraft.syncedToFridge = true;
    await Promise.all([flushFreezerSave(), flushShopDraftSave()]);
    showToast(`已入冰箱：${addedLabels.join('、')}`, 'success');
  };

  const replanMidweekFromBought = async () => {
    const db = getDb();
    if (!db || aiGenerating.value) return;
    const boughtMw = shopDraft.midweekItems.filter(i => i.status === 'bought');
    if (boughtMw.length === 0) {
      showToast('请先勾选周中买到的菜或水果', 'error');
      return;
    }
    const win = midweekReplanWindow.value;
    if (!win) {
      showToast('当前周期已无后半周可重排', 'info');
      return;
    }
    const { earlyStart, midweekStart, remainingDays, startDayNum, endDayNum } = win;
    const fixedEarly = weeklyMenu.value
      .filter(d => d.date >= earlyStart && d.date < midweekStart)
      .map(d => `${d.date}: 早=${formatMealDisplay(d.breakfast, ', ')} | 午=${formatMealDisplay(d.lunch, ', ')} | 晚=${formatMealDisplay(d.dinner, ', ')} | 果=${formatMealDisplay(d.fruit, ', ')}`);

    const ingByNameMw = new Map(allIngredientsList.value.map(i => [i.name, i]));
    const availMeats = Array.from(new Set([
      ...shopDraft.sundayItems.filter(i => i.status === 'bought' && i.cat === 'meats').map(i => i.name),
      ...freezerList.value.filter(f => f.category === 'meats' && (f.freshStock || f.freshBoughtAt || (!f.unlimited && f.qty > 0))).map(f => f.name)
    ]));
    const durableVegs = Array.from(new Set([
      ...shopDraft.sundayItems.filter(i => i.status === 'bought' && i.cat === 'cn_durable').map(i => i.name),
      ...freezerList.value.filter(f => f.category === 'vegetables' && f.freshStock && ingByNameMw.get(f.name)?.storage === 'durable').map(f => f.name)
    ]));

    const reqId = startAITimer();
    await withSync(async () => {
      try {
        await loadIngredients();
        await saveBoughtItemsToFridge('midweek', true);
        const { data, error } = await db.functions.invoke('smooth-action', {
          body: {
            mode: 'replan_midweek',
            earlyStartDate: earlyStart,
            startDate: midweekStart,
            days: remainingDays,
            vegCounts: { breakfast: vegCounts.breakfast, lunch: vegCounts.lunch, dinner: vegCounts.dinner },
            extraNote: (aiNote.value || '').trim(),
            bought_midweek_items: boughtMw.map(i => ({ name: i.name, cat: i.cat })),
            available_meats: availMeats,
            available_durable_veggies: durableVegs,
            fixed_early_days: fixedEarly
          }
        });
        if (reqId !== aiRequestSeq) return;
        if (error || !Array.isArray(data?.plan) || data.plan.length === 0) {
          const msg = await extractFunctionError(data, error, '重排后半周失败');
          aiLastError.value = msg;
          showToast(msg, 'error');
          return;
        }
        const { missingNames } = await persistAIPlanToMenus(data.plan, midweekStart, remainingDays);
        selectedMenuDate.value = midweekStart;
        if (missingNames.length > 0) {
          const uniqueMissing = Array.from(new Set(missingNames));
          showToast(`重排完成（${uniqueMissing.length}项未匹配已跳过：${uniqueMissing.slice(0, 3).join('、')}）`, 'info');
        } else {
          showToast(`已重排 Day ${startDayNum}–${endDayNum}`, 'success');
        }
      } catch (e) {
        if (reqId !== aiRequestSeq) return;
        aiLastError.value = e.message || '网络异常';
        showToast('重排失败: ' + (e.message || '网络异常'), 'error');
      } finally {
        stopAITimer(reqId);
      }
    });
  };

  const startNewShoppingCycle = async () => {
    if (shopDraft.sundayItems.length > 0 || shopDraft.midweekItems.length > 0) {
      if (!confirm('确定清空本轮采买草稿并开启新一轮采买吗？（已生成的菜单与记录不受影响）')) return;
    }
    shopDraft.stage = 1;
    shopDraft.startDate = getNextMondayStr(todayDateStr.value);
    shopDraft.days = 7;
    shopDraft.seasonSummary = '';
    shopDraft.roughPreview = [];
    shopDraft.sundayItems = [];
    shopDraft.midweekItems = [];
    shopDraft.prepGuide = { fridgeFirst: [], freezePortions: [], durableLater: [] };
    shopDraft.syncedToFridge = false;
    await flushShopDraftSave();
    showToast('已开启新一轮采买', 'info');
  };

  cachedStore = {
    shopDraft,
    shopShowPreview,
    shopShowStocked,
    shopAddModal,
    usageCatFilter,
    aiGenerating,
    aiElapsedSec,
    aiLastError,
    tomorrowDateStr,
    dayAfterTomorrowDateStr,
    shopEndDate,
    midweekReplanWindow,
    sundayShopGroups,
    sundayBoughtCount,
    sundayActiveCount,
    sortedMidweekItems,
    midweekBoughtCount,
    midweekActiveCount,
    weeklyUsageGroups,
    weeklyUsageTotalCount,
    weeklyUsageFilters,
    filteredWeeklyUsageGroups,
    setShopStage,
    setShopStartOffset,
    setShopDays,
    setShopNextMonday,
    scheduleShopDraftSave,
    flushShopDraftSave,
    hasPendingShopSave,
    toggleShopItemBought,
    toggleShopItemSkip,
    openShopAddModal,
    isShopItemInList,
    addShopExtraItem,
    cancelAIGeneration,
    generateShoppingDraft,
    openFridgePlanModal,
    saveBoughtItemsToFridge,
    generateMenuFromFridge,
    generateMenuFromBought,
    syncPrepMeatsToFridge,
    replanMidweekFromBought,
    startNewShoppingCycle
  };
  return cachedStore;
};
