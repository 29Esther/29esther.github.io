import { ref, reactive, computed } from '../core/vue.js';
import { stripEmoji } from '../core/constants.js';
import { formatLocalDate, calcAgeDays } from '../core/date.js';
import { showToast } from '../core/toast.js';
import { todayDateStr, weeklyMenu, configLoaded } from '../core/sharedState.js';
import { saveConfigKey, registerConfigConsumer } from './useConfigStore.js';
import { useIngredientsStore } from './useIngredientsStore.js';

const freezerItems = ref({});
const freezerLog = ref({});
const freezerHistory = ref([]);
const freezerHistoryFilter = ref('all');
const freezerHistoryLimit = ref(6);
const autoDeductFreezer = ref(true);
const freezerAddModal = reactive({ show: false });
const freezerEditModal = reactive({
  show: false,
  name: '',
  threshold: 2,
  batchSize: 6,
  stockedAt: '',
  unlimited: false,
  freshStock: false,
  freshBoughtAt: '',
  batches: []
});
const fridgePlanModal = reactive({ show: false });
const freezerCatFilter = ref('all');
let freezerSaveTimer = null;

export const isDefaultUnlimitedItem = (name) =>
  /米饭|小米|粥|面条|意面|燕麦|豆子饭|藜麦|鸡蛋/.test(stripEmoji(name));

export const normalizeBatches = (meta) => {
  if (!meta || meta.unlimited) return [];
  const fallbackDate = meta.stockedAt || formatLocalDate();
  let raw = [];
  if (Array.isArray(meta.batches)) {
    raw = meta.batches;
  } else if ((Number(meta.qty) || 0) > 0) {
    raw = [{ date: fallbackDate, qty: Number(meta.qty) || 0 }];
  }
  const merged = {};
  raw.forEach(b => {
    const q = Math.max(0, Math.round(Number(b?.qty) || 0));
    if (q <= 0) return;
    const dt = (typeof b?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date)) ? b.date : fallbackDate;
    merged[dt] = (merged[dt] || 0) + q;
  });
  return Object.entries(merged)
    .map(([date, qty]) => ({ date, qty }))
    .sort((a, b) => a.date.localeCompare(b.date));
};

export const applyBatchDelta = (curr, delta, dateStr = '') => {
  const dt = dateStr || formatLocalDate();
  const batches = normalizeBatches(curr).map(b => ({ ...b }));
  if (delta > 0) {
    const hit = batches.find(b => b.date === dt);
    if (hit) hit.qty += delta;
    else batches.push({ date: dt, qty: delta });
    batches.sort((a, b) => a.date.localeCompare(b.date));
  } else if (delta < 0) {
    let rem = Math.abs(delta);
    for (let i = 0; i < batches.length && rem > 0; i++) {
      const take = Math.min(batches[i].qty, rem);
      batches[i].qty -= take;
      rem -= take;
    }
  }
  const cleaned = batches.filter(b => b.qty > 0);
  const qty = cleaned.reduce((s, b) => s + b.qty, 0);
  const latest = cleaned.length > 0 ? cleaned[cleaned.length - 1] : null;
  return {
    ...curr,
    qty,
    batches: cleaned,
    stockedAt: latest ? latest.date : (curr.stockedAt || ''),
    lastBatchQty: latest ? latest.qty : 0
  };
};

export const recordFreezerHistory = ({
  name,
  delta = 0,
  qty,
  unlimited = false,
  note = '',
  source = 'manual',
  date = '',
  snapshot = null
}) => {
  if (!name) return null;
  const dt = date || formatLocalDate();
  const list = [...(freezerHistory.value || [])];
  if (!unlimited && !note && source === 'manual') {
    const existingIdx = list.findIndex(e =>
      e.date === dt && e.name === name && !e.unlimited && !e.note && e.source === 'manual'
    );
    if (existingIdx >= 0) {
      const mergedDelta = (Number(list[existingIdx].delta) || 0) + delta;
      if (mergedDelta === 0) {
        list.splice(existingIdx, 1);
      } else {
        const updated = { ...list[existingIdx], delta: mergedDelta, qty };
        list.splice(existingIdx, 1);
        list.unshift(updated);
      }
      freezerHistory.value = list.slice(0, 60);
      return list[0]?.id || null;
    }
  }
  if (!unlimited && !note && delta === 0) return null;
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const entry = { id, date: dt, name, delta, qty, unlimited: Boolean(unlimited), note: note || '', source };
  if (snapshot && typeof snapshot === 'object') entry.snapshot = snapshot;
  list.unshift(entry);
  freezerHistory.value = list.slice(0, 60);
  return id;
};

export const findFreezerKey = (name) => {
  if (!name) return null;
  if (freezerItems.value[name]) return name;
  const plain = stripEmoji(name);
  if (!plain) return null;
  return Object.keys(freezerItems.value).find(k => stripEmoji(k) === plain) || null;
};

const isTrackedInFreezer = (name) => Boolean(findFreezerKey(name));

const getFreezerPlannedCount = (name) => {
  const plain = stripEmoji(name);
  let count = 0;
  weeklyMenu.value.forEach(day => {
    ['breakfast', 'lunch', 'dinner'].forEach(mt => {
      const logged = freezerLog.value?.[day.date]?.[mt] || [];
      if (logged.some(n => n === name || stripEmoji(n) === plain)) return;
      const list = day[mt] || [];
      if (list.some(it => {
        const itName = typeof it === 'object' ? it.name : it;
        return itName === name || stripEmoji(itName) === plain;
      })) {
        count++;
      }
    });
  });
  return count;
};

export const formatFreshAge = (dateStr) => {
  if (!dateStr) return '冷藏有货';
  const age = calcAgeDays(dateStr, todayDateStr.value);
  const shortDate = dateStr.slice(5).replace('-', '/');
  if (age === 0) return '今天买';
  return `${shortDate} 买 · 已放 ${age} 天`;
};

const flushFreezerSave = async () => {
  clearTimeout(freezerSaveTimer);
  freezerSaveTimer = null;
  if (!configLoaded.value) return false;
  const cutoff = formatLocalDate(new Date(Date.now() - 60 * 86400000));
  const historyCutoff = formatLocalDate(new Date(Date.now() - 90 * 86400000));
  const cleanLog = {};
  Object.entries(freezerLog.value || {}).forEach(([dt, val]) => {
    if (dt >= cutoff && val && typeof val === 'object' && Object.keys(val).length > 0) {
      cleanLog[dt] = val;
    }
  });
  const cleanHistory = (freezerHistory.value || [])
    .filter(e => e && e.date && e.name && e.date >= historyCutoff)
    .slice(0, 60);
  freezerLog.value = cleanLog;
  freezerHistory.value = cleanHistory;
  return await saveConfigKey('freezer_stock', {
    items: freezerItems.value,
    deductionLog: cleanLog,
    history: cleanHistory
  }, '冰箱肉类与主食库存');
};

const scheduleFreezerSave = () => {
  clearTimeout(freezerSaveTimer);
  freezerSaveTimer = setTimeout(flushFreezerSave, 350);
};

const hasPendingFreezerSave = () => Boolean(freezerSaveTimer);

registerConfigConsumer({
  hydrate: (map) => {
    if (map.freezer_stock && typeof map.freezer_stock === 'object') {
      freezerItems.value = (map.freezer_stock.items && typeof map.freezer_stock.items === 'object')
        ? { ...map.freezer_stock.items } : {};
      freezerLog.value = (map.freezer_stock.deductionLog && typeof map.freezer_stock.deductionLog === 'object')
        ? { ...map.freezer_stock.deductionLog } : {};
      freezerHistory.value = Array.isArray(map.freezer_stock.history)
        ? map.freezer_stock.history.filter(e => e && e.date && e.name) : [];
    }
  },
  flushIfPending: async () => {
    if (freezerSaveTimer) await flushFreezerSave();
  }
});

let cachedStore = null;

export const useFreezerStore = () => {
  if (cachedStore) return cachedStore;
  const { ingredients, allIngredientsList, loadIngredients } = useIngredientsStore();

  const frozenPantryVeggies = computed(() =>
    (ingredients.vegetables || []).filter(v => v.storage === 'frozen_pantry')
  );
  const freshRefrigeratedVeggies = computed(() =>
    (ingredients.vegetables || []).filter(v => v.storage !== 'frozen_pantry')
  );

  const freezerList = computed(() => {
    const ingByName = new Map(allIngredientsList.value.map(i => [i.name, i]));
    return Object.entries(freezerItems.value || {}).map(([name, meta]) => {
      const unlimited = Boolean(meta?.unlimited);
      const freshStock = Boolean(meta?.freshStock);
      const lowFlag = Boolean(meta?.lowFlag);
      const freshBoughtAt = typeof meta?.freshBoughtAt === 'string' ? meta.freshBoughtAt : '';
      const batches = (unlimited || freshStock) ? [] : normalizeBatches(meta);
      const qty = (unlimited || freshStock) ? 0 : batches.reduce((s, b) => s + b.qty, 0);
      const threshold = Math.max(0, Number(meta?.threshold ?? 2));
      const batchSize = Math.max(1, Number(meta?.batchSize ?? 6));
      const ingMeta = ingByName.get(name);
      const category = meta?.category === 'staples'
        ? 'staples'
        : (meta?.category === 'vegetables'
          ? 'vegetables'
          : (meta?.category === 'fruits' ? 'fruits' : 'meats'));
      const planned = (unlimited || freshStock) ? 0 : getFreezerPlannedCount(name);
      const isLow = freshStock
        ? false
        : (unlimited ? lowFlag : (!freshBoughtAt && (qty <= threshold || (planned > 0 && qty < planned))));
      const latest = batches.length > 0 ? batches[batches.length - 1] : null;
      const oldest = batches.length > 0 ? batches[0] : null;
      const stockedAt = freshStock ? (meta?.stockedAt || '') : (latest ? latest.date : (meta?.stockedAt || ''));
      const oldestAt = freshStock ? (meta?.stockedAt || '') : (oldest ? oldest.date : (meta?.stockedAt || ''));
      const ageDays = calcAgeDays(stockedAt, todayDateStr.value);
      const oldestAgeDays = calcAgeDays(oldestAt, todayDateStr.value);
      const freshUrgent = freshStock && (
        (category === 'vegetables' && (ingMeta?.storage || 'fresh') === 'fresh' && ageDays >= 3)
        || (category === 'fruits' && (ingMeta?.storage || 'fresh') === 'fresh' && ageDays >= 3)
        || (category === 'meats' && ageDays >= 2)
      );
      return {
        name,
        category,
        unlimited,
        freshStock,
        freshBoughtAt,
        lowFlag,
        qty,
        batches,
        threshold,
        batchSize,
        stockedAt,
        oldestAt,
        ageDays,
        oldestAgeDays,
        freshUrgent,
        lastBatchQty: latest ? latest.qty : (Number(meta?.lastBatchQty) || 0),
        planned,
        isLow
      };
    });
  });

  // Sorted descending by storage days (for Shop Stage 1 auto-expanded card & Stage 2 strip)
  const freezerStockedSorted = computed(() => {
    return freezerList.value
      .filter(i => i.freshStock || i.freshBoughtAt || (!i.isLow && (i.unlimited || i.qty > 0)))
      .map(i => {
        if (i.unlimited) {
          return { name: i.name, suffix: '(∞)', sortDays: -1, isOld: false, unlimited: true };
        }
        if (i.freshStock) {
          const days = i.ageDays;
          const suffix = !i.stockedAt ? '(有货)' : (days === 0 ? '(今天)' : `(${days}天)`);
          return { name: i.name, suffix, sortDays: i.stockedAt ? days : 0, isOld: i.freshUrgent || days >= 3, unlimited: false };
        }
        const days = i.oldestAgeDays;
        const hasDate = Boolean(i.oldestAt);
        const agePrefix = hasDate ? (days === 0 ? '今天·' : `${days}天·`) : '';
        const suffix = i.freshBoughtAt
          ? `(${agePrefix}${i.qty}份+新买)`
          : `(${agePrefix}${i.qty}份)`;
        return { name: i.name, suffix, sortDays: hasDate ? days : 0, isOld: hasDate && days >= 7, unlimited: false };
      })
      .sort((a, b) => b.sortDays - a.sortDays || a.name.localeCompare(b.name, 'zh-CN'));
  });

  const freezerStockedSummary = computed(() =>
    freezerStockedSorted.value.map(i => `${i.name}${i.suffix}`)
  );

  const freezerLowItems = computed(() =>
    freezerList.value
      .filter(i => i.isLow)
      .sort((a, b) =>
        (a.unlimited ? 1 : 0) - (b.unlimited ? 1 : 0)
        || a.qty - b.qty
        || b.planned - a.planned
        || a.name.localeCompare(b.name, 'zh-CN')
      )
  );
  const freezerLowCount = computed(() => freezerLowItems.value.length);

  const freezerGroups = computed(() => {
    const orderMap = {};
    ['meats', 'staples', 'vegetables', 'fruits'].forEach(cat => {
      (ingredients[cat] || []).forEach((ing, idx) => { orderMap[ing.name] = idx; });
    });
    const sortStable = (arr) => [...arr].sort((a, b) =>
      (a.unlimited ? 1 : 0) - (b.unlimited ? 1 : 0)
      || (a.freshStock ? -1 : 0) - (b.freshStock ? -1 : 0)
      || (orderMap[a.name] ?? 999) - (orderMap[b.name] ?? 999)
      || a.name.localeCompare(b.name, 'zh-CN')
    );
    const sortFresh = (arr) => [...arr].sort((a, b) =>
      (b.ageDays || 0) - (a.ageDays || 0) || a.name.localeCompare(b.name, 'zh-CN')
    );

    const freshVegs = sortFresh(freezerList.value.filter(i => i.category === 'vegetables' && i.freshStock));
    const freshFruits = sortFresh(freezerList.value.filter(i => i.category === 'fruits'));
    const meats = sortStable(freezerList.value.filter(i => i.category === 'meats'));
    const staples = sortStable(freezerList.value.filter(i => i.category === 'staples'));
    const frozenVegs = sortStable(freezerList.value.filter(i => i.category === 'vegetables' && !i.freshStock));

    return [
      { key: 'fresh_vegs', filterKey: 'vegetables', icon: '🥬', title: '冷藏蔬菜', isFreshGroup: true, items: freshVegs, totalQty: 0 },
      { key: 'fresh_fruits', filterKey: 'fruits', icon: '🍎', title: '冷藏水果', isFreshGroup: true, items: freshFruits, totalQty: 0 },
      { key: 'meats', filterKey: 'meats', icon: '🥩', title: '肉蛋海鲜', isFreshGroup: false, items: meats, totalQty: meats.filter(i => !i.unlimited && !i.freshStock).reduce((s, i) => s + i.qty, 0) },
      { key: 'staples', filterKey: 'staples', icon: '🌾', title: '主食', isFreshGroup: false, items: staples, totalQty: staples.filter(i => !i.unlimited && !i.freshStock).reduce((s, i) => s + i.qty, 0) },
      { key: 'frozen_vegs', filterKey: 'vegetables', icon: '❄️', title: '冷冻常备菜', isFreshGroup: false, items: frozenVegs, totalQty: frozenVegs.filter(i => !i.unlimited && !i.freshStock).reduce((s, i) => s + i.qty, 0) }
    ];
  });

  const freezerCatFilters = computed(() => {
    const vegCnt = freezerList.value.filter(i => i.category === 'vegetables').length;
    const fruitCnt = freezerList.value.filter(i => i.category === 'fruits').length;
    const meatCnt = freezerList.value.filter(i => i.category === 'meats').length;
    const stapleCnt = freezerList.value.filter(i => i.category === 'staples').length;
    return [
      { key: 'all', label: `全部 ${freezerList.value.length}` },
      { key: 'vegetables', label: `🥬菜 ${vegCnt}` },
      { key: 'fruits', label: `🍎果 ${fruitCnt}` },
      { key: 'meats', label: `🥩肉 ${meatCnt}` },
      { key: 'staples', label: `🌾主食 ${stapleCnt}` }
    ].filter(f => f.key === 'all' || !f.label.endsWith(' 0'));
  });

  const filteredFreezerGroups = computed(() => {
    if (freezerCatFilter.value === 'all') return freezerGroups.value;
    return freezerGroups.value.filter(g => g.filterKey === freezerCatFilter.value);
  });

  const fridgeStockCounts = computed(() => {
    const active = freezerList.value.filter(i =>
      i.freshStock || i.freshBoughtAt || (i.unlimited ? !i.lowFlag : i.qty > 0)
    );
    return {
      meats: active.filter(i => i.category === 'meats').length,
      vegs: active.filter(i => i.category === 'vegetables').length,
      fruits: active.filter(i => i.category === 'fruits').length,
      staples: active.filter(i => i.category === 'staples').length
    };
  });

  const filteredFreezerHistory = computed(() => {
    const list = freezerHistory.value || [];
    if (freezerHistoryFilter.value === 'in') return list.filter(e => (Number(e.delta) || 0) > 0);
    return list;
  });
  const visibleFreezerHistory = computed(() =>
    filteredFreezerHistory.value.slice(0, freezerHistoryLimit.value)
  );

  const deleteFreezerHistoryEntry = async (id) => {
    freezerHistory.value = (freezerHistory.value || []).filter(e => e.id !== id);
    await flushFreezerSave();
  };

  const formatFreezerDate = (dateStr, batchQty = 0) => {
    if (!dateStr) return '未记录入库日期';
    const qtySuffix = batchQty > 0 ? ` ${batchQty}份` : '';
    if (dateStr === todayDateStr.value) return `今天备${qtySuffix || '菜'}`;
    return `${dateStr.slice(5).replace('-', '/')} 备${qtySuffix}`;
  };

  const formatFreezerBatches = (item) => {
    const batches = item?.batches || [];
    if (batches.length === 0) return item?.stockedAt ? `上次 ${item.stockedAt.slice(5).replace('-', '/')} 备` : '暂无库存';
    if (batches.length === 1) return formatFreezerDate(batches[0].date, batches[0].qty);
    const shown = batches.slice(0, 2).map(b => `${b.date.slice(5).replace('-', '/')} ×${b.qty}`).join(' · ');
    return batches.length > 2 ? `${shown} 等${batches.length}批` : shown;
  };

  const getFreezerShortageReason = (item) => {
    if (item.unlimited) return '常备快没了';
    if (item.planned > 0 && item.qty < item.planned) {
      return `排餐需 ${item.planned} 顿，差 ${item.planned - item.qty} 份`;
    }
    if (item.qty === 0) return '库存已空';
    return `低于预警线（≤ ${item.threshold} 份）`;
  };

  const openFreezerAddModal = () => {
    if (allIngredientsList.value.length === 0) loadIngredients();
    freezerAddModal.show = true;
  };

  const toggleFreezerTrack = async (name, category, asFresh = false) => {
    const existingKey = findFreezerKey(name);
    const next = { ...freezerItems.value };
    if (existingKey) {
      delete next[existingKey];
      freezerItems.value = next;
      showToast(`已将 ${name} 移出冰箱`, 'info');
    } else {
      const today = formatLocalDate();
      if (asFresh) {
        next[name] = {
          category, unlimited: false, freshStock: true, freshBoughtAt: '', lowFlag: false,
          qty: 0, batches: [], threshold: 0, batchSize: 1, stockedAt: today, lastBatchQty: 0
        };
        freezerItems.value = next;
        recordFreezerHistory({ name, delta: 1, unlimited: true, note: '新买入库', source: 'add', date: today });
        showToast(`已入冰箱 ${name}`, 'success');
      } else {
        const unlimited = category === 'vegetables' || isDefaultUnlimitedItem(name);
        const initQty = unlimited ? 0 : 4;
        next[name] = {
          category, unlimited, freshStock: false, freshBoughtAt: '', lowFlag: false,
          qty: initQty, batches: unlimited ? [] : [{ date: today, qty: initQty }],
          threshold: 2, batchSize: 6, stockedAt: today, lastBatchQty: initQty
        };
        freezerItems.value = next;
        if (unlimited) {
          recordFreezerHistory({ name, delta: 1, unlimited: true, note: '加入常备', source: 'add', date: today });
        } else {
          recordFreezerHistory({ name, delta: initQty, qty: initQty, source: 'manual', date: today });
        }
        showToast(unlimited ? `已标为常备 ${name}` : `已入库 ${name}（4 份）`, 'success');
      }
    }
    await flushFreezerSave();
  };

  const restoreFinishedFreezerItem = async (name, snapshot = null, historyId = null) => {
    if (!name) return;
    const existingKey = findFreezerKey(name);
    if (existingKey) {
      showToast(`${existingKey} 已经在冰箱里啦`, 'info');
      return;
    }
    const today = formatLocalDate();
    let restored;
    if (snapshot && typeof snapshot === 'object') {
      restored = { ...snapshot };
    } else {
      const ingMeta = allIngredientsList.value.find(i => i.name === name || stripEmoji(i.name) === stripEmoji(name));
      restored = {
        category: ingMeta?.category || 'vegetables', unlimited: false, freshStock: true,
        freshBoughtAt: '', lowFlag: false, qty: 0, batches: [], threshold: 0,
        batchSize: 1, stockedAt: today, lastBatchQty: 0
      };
    }
    freezerItems.value = { ...freezerItems.value, [name]: restored };
    if (historyId) {
      freezerHistory.value = (freezerHistory.value || []).filter(e => e.id !== historyId);
    }
    await flushFreezerSave();
    showToast(`已恢复 ${name} 到冰箱`, 'success');
  };

  const markFreshItemFinished = async (name) => {
    const key = findFreezerKey(name);
    if (!key) return;
    const today = formatLocalDate();
    const prevItem = freezerItems.value[key] ? { ...freezerItems.value[key] } : null;
    const next = { ...freezerItems.value };
    delete next[key];
    freezerItems.value = next;
    const histId = recordFreezerHistory({
      name: key, delta: -1, unlimited: true, note: '吃完了', source: 'manual', date: today, snapshot: prevItem
    });
    showToast(`已划掉 ${key}`, 'success', {
      actionLabel: '撤销',
      onAction: () => restoreFinishedFreezerItem(key, prevItem, histId)
    });
    await flushFreezerSave();
  };

  const toggleUnlimitedLow = async (name) => {
    const key = findFreezerKey(name);
    if (!key) return;
    const curr = freezerItems.value[key];
    const nextLow = !curr.lowFlag;
    const today = formatLocalDate();
    freezerItems.value = {
      ...freezerItems.value,
      [key]: { ...curr, lowFlag: nextLow, stockedAt: nextLow ? curr.stockedAt : today }
    };
    recordFreezerHistory({
      name: key, delta: nextLow ? -1 : 1, unlimited: true,
      note: nextLow ? '快没了' : '已补常备', source: 'manual', date: today
    });
    await flushFreezerSave();
    showToast(nextLow ? `已标记 ${key} 快没了` : `${key} 已恢复常备`, nextLow ? 'info' : 'success');
  };

  const adjustFreezerQty = (name, delta) => {
    const key = findFreezerKey(name);
    if (!key) return;
    const curr = freezerItems.value[key];
    const oldQty = normalizeBatches(curr).reduce((s, b) => s + b.qty, 0);
    const today = formatLocalDate();
    const updated = applyBatchDelta(curr, delta, today);
    const actualDelta = updated.qty - oldQty;
    if (actualDelta === 0) return;
    freezerItems.value = { ...freezerItems.value, [key]: updated };
    recordFreezerHistory({ name: key, delta: actualDelta, qty: updated.qty, source: 'manual', date: today });
    scheduleFreezerSave();
  };

  const restockFreezerItem = async (item) => {
    const key = findFreezerKey(item.name);
    if (!key) return;
    const curr = freezerItems.value[key];
    const today = formatLocalDate();
    if (curr.unlimited) {
      freezerItems.value = { ...freezerItems.value, [key]: { ...curr, lowFlag: false, stockedAt: today } };
      recordFreezerHistory({ name: key, delta: 1, unlimited: true, note: '已补常备', source: 'restock', date: today });
      await flushFreezerSave();
      showToast(`${item.name} 已恢复常备`, 'success');
      return;
    }
    const addQty = Math.max(1, Number(curr.batchSize) || 6);
    const updated = applyBatchDelta(curr, addQty, today);
    freezerItems.value = { ...freezerItems.value, [key]: updated };
    recordFreezerHistory({ name: key, delta: addQty, qty: updated.qty, source: 'restock', date: today });
    await flushFreezerSave();
    showToast(`${item.name} +${addQty} 份（现 ${updated.qty} 份）`, 'success');
  };

  const restockAllFreezerLow = async () => {
    const lows = freezerLowItems.value;
    if (!lows.length) return;
    const today = formatLocalDate();
    const next = { ...freezerItems.value };
    lows.forEach(item => {
      const key = findFreezerKey(item.name);
      if (!key) return;
      const curr = next[key];
      if (curr.unlimited) {
        next[key] = { ...curr, lowFlag: false, stockedAt: today };
        recordFreezerHistory({ name: key, delta: 1, unlimited: true, note: '已补常备', source: 'restock', date: today });
      } else {
        const addQty = Math.max(1, Number(curr.batchSize) || 6);
        const updated = applyBatchDelta(curr, addQty, today);
        next[key] = updated;
        recordFreezerHistory({ name: key, delta: addQty, qty: updated.qty, source: 'restock', date: today });
      }
    });
    freezerItems.value = next;
    await flushFreezerSave();
    showToast(`已补齐 ${lows.length} 项库存`, 'success');
  };

  const freezerEditTotalQty = computed(() =>
    (freezerEditModal.batches || []).reduce((s, b) => s + Math.max(0, Number(b.qty) || 0), 0)
  );

  const addFreezerEditBatch = () => {
    freezerEditModal.batches.push({
      uid: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: formatLocalDate(),
      qty: 1
    });
  };

  const removeFreezerEditBatch = (idx) => {
    freezerEditModal.batches.splice(idx, 1);
  };

  const openFreezerEditModal = (item) => {
    freezerEditModal.name = item.name;
    freezerEditModal.threshold = item.threshold;
    freezerEditModal.batchSize = item.batchSize;
    freezerEditModal.stockedAt = item.stockedAt || formatLocalDate();
    freezerEditModal.unlimited = Boolean(item.unlimited);
    freezerEditModal.freshStock = Boolean(item.freshStock);
    freezerEditModal.freshBoughtAt = item.freshBoughtAt || '';
    const rawBatches = (item.unlimited || item.freshStock) ? [] : normalizeBatches(freezerItems.value[item.name] || item);
    freezerEditModal.batches = rawBatches.map((b, i) => ({
      uid: `${b.date}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      date: b.date,
      qty: b.qty
    }));
    freezerEditModal.show = true;
  };

  const saveFreezerEditModal = async () => {
    const key = findFreezerKey(freezerEditModal.name);
    if (!key) { freezerEditModal.show = false; return; }
    const curr = freezerItems.value[key];
    const nextFresh = Boolean(freezerEditModal.freshStock);
    const nextUnlimited = nextFresh ? false : Boolean(freezerEditModal.unlimited);
    const prevQty = (curr.unlimited || curr.freshStock) ? 0 : normalizeBatches(curr).reduce((s, b) => s + b.qty, 0);
    const today = formatLocalDate();

    let cleanedBatches = [];
    if (!nextFresh && !nextUnlimited) {
      const rawInput = (freezerEditModal.batches || []).length > 0
        ? freezerEditModal.batches
        : ((curr.unlimited || curr.freshStock) ? [{ date: today, qty: 4 }] : []);
      cleanedBatches = normalizeBatches({ batches: rawInput, stockedAt: today });
    }
    const nextQty = (nextFresh || nextUnlimited) ? 0 : cleanedBatches.reduce((s, b) => s + b.qty, 0);
    const latest = cleanedBatches.length > 0 ? cleanedBatches[cleanedBatches.length - 1] : null;
    const nextFreshBoughtAt = (!nextFresh && !nextUnlimited) ? (freezerEditModal.freshBoughtAt || '') : '';
    const nextStockedAt = nextFresh
      ? (freezerEditModal.stockedAt || today)
      : (latest ? latest.date : (curr.stockedAt || ''));

    freezerItems.value = {
      ...freezerItems.value,
      [key]: {
        ...curr,
        freshStock: nextFresh,
        freshBoughtAt: nextFreshBoughtAt,
        unlimited: nextUnlimited,
        lowFlag: nextUnlimited ? Boolean(curr.lowFlag) : false,
        qty: nextQty,
        batches: cleanedBatches,
        threshold: Math.max(0, Math.min(15, Number(freezerEditModal.threshold) || 0)),
        batchSize: Math.max(1, Math.min(20, Number(freezerEditModal.batchSize) || 6)),
        stockedAt: nextStockedAt,
        lastBatchQty: latest ? latest.qty : 0
      }
    };
    if (!nextFresh && !nextUnlimited && nextQty !== prevQty) {
      recordFreezerHistory({ name: key, delta: nextQty - prevQty, qty: nextQty, source: 'manual', date: today });
    } else if (nextFresh && !curr.freshStock) {
      recordFreezerHistory({ name: key, delta: 1, unlimited: true, note: '切换鲜货有货', source: 'manual', date: today });
    }
    freezerEditModal.show = false;
    await flushFreezerSave();
    showToast(`已保存 ${key}`, 'success');
  };

  const removeFreezerItem = async (name) => {
    const key = findFreezerKey(name);
    if (!key) { freezerEditModal.show = false; return; }
    const next = { ...freezerItems.value };
    delete next[key];
    freezerItems.value = next;
    freezerEditModal.show = false;
    await flushFreezerSave();
    showToast(`已将 ${key} 移出冰箱`, 'info');
  };

  const syncFreezerFromRecord = async (date, keys, currMealsMap, prevMealsMap) => {
    if (!autoDeductFreezer.value || Object.keys(freezerItems.value).length === 0) return [];
    const validKeys = keys.filter(k => k !== 'fruit');
    if (validKeys.length === 0) return [];

    const nextItems = { ...freezerItems.value };
    const nextLog = { ...(freezerLog.value || {}) };
    const dayLog = { ...(nextLog[date] || {}) };
    const deltas = {};
    let logChanged = false;

    validKeys.forEach(mk => {
      const currTracked = new Set();
      (currMealsMap[mk] || []).forEach(ing => {
        const key = findFreezerKey(ing.name);
        if (key && !nextItems[key]?.unlimited && !nextItems[key]?.freshStock) currTracked.add(key);
      });

      let prevTracked;
      if (Array.isArray(dayLog[mk])) {
        prevTracked = new Set(dayLog[mk].map(findFreezerKey).filter(Boolean));
      } else if ((prevMealsMap?.[mk] || []).length > 0) {
        prevTracked = new Set((prevMealsMap[mk] || []).map(ing => findFreezerKey(ing.name)).filter(Boolean));
      } else {
        prevTracked = new Set();
      }

      const loggedNext = [];
      currTracked.forEach(key => {
        if (prevTracked.has(key)) {
          loggedNext.push(key);
        } else if (nextItems[key]) {
          const oldQty = normalizeBatches(nextItems[key]).reduce((s, b) => s + b.qty, 0);
          if (oldQty > 0) {
            nextItems[key] = applyBatchDelta(nextItems[key], -1, date);
            deltas[key] = (deltas[key] || 0) - 1;
            loggedNext.push(key);
          }
        }
      });
      prevTracked.forEach(key => {
        if (!currTracked.has(key) && nextItems[key]) {
          nextItems[key] = applyBatchDelta(nextItems[key], 1, date);
          deltas[key] = (deltas[key] || 0) + 1;
        }
      });

      const prevArr = Array.isArray(dayLog[mk]) ? dayLog[mk] : [];
      if (loggedNext.join('|') !== prevArr.join('|')) {
        logChanged = true;
        if (loggedNext.length > 0) dayLog[mk] = loggedNext;
        else delete dayLog[mk];
      }
    });

    const summary = Object.entries(deltas)
      .filter(([, d]) => d !== 0)
      .map(([k, d]) => `${k}${d > 0 ? `+${d}` : d}`);

    if (summary.length > 0 || logChanged) {
      if (Object.keys(dayLog).length > 0) nextLog[date] = dayLog;
      else delete nextLog[date];
      freezerItems.value = nextItems;
      freezerLog.value = nextLog;
      Object.entries(deltas).forEach(([k, d]) => {
        if (d !== 0) {
          recordFreezerHistory({ name: k, delta: d, qty: Number(nextItems[k]?.qty) || 0, source: 'record', date });
        }
      });
      await flushFreezerSave();
    }
    return summary;
  };

  const restoreFreezerForDeletedRecord = async (date) => {
    const dayLog = freezerLog.value?.[date];
    if (!dayLog || typeof dayLog !== 'object') return;
    const nextItems = { ...freezerItems.value };
    let restored = false;
    Object.values(dayLog).forEach(arr => {
      if (!Array.isArray(arr)) return;
      arr.forEach(name => {
        const key = findFreezerKey(name);
        if (key && nextItems[key] && !nextItems[key].unlimited && !nextItems[key].freshStock) {
          nextItems[key] = applyBatchDelta(nextItems[key], 1, date);
          restored = true;
        }
      });
    });
    const nextLog = { ...freezerLog.value };
    delete nextLog[date];
    freezerItems.value = nextItems;
    freezerLog.value = nextLog;
    if (restored || dayLog) await flushFreezerSave();
  };

  cachedStore = {
    freezerItems,
    freezerLog,
    freezerHistory,
    freezerHistoryFilter,
    freezerHistoryLimit,
    autoDeductFreezer,
    freezerAddModal,
    freezerEditModal,
    fridgePlanModal,
    freezerCatFilter,
    frozenPantryVeggies,
    freshRefrigeratedVeggies,
    freezerList,
    freezerStockedSorted,
    freezerStockedSummary,
    freezerLowItems,
    freezerLowCount,
    freezerGroups,
    freezerCatFilters,
    filteredFreezerGroups,
    fridgeStockCounts,
    filteredFreezerHistory,
    visibleFreezerHistory,
    freezerEditTotalQty,
    isTrackedInFreezer,
    findFreezerKey,
    normalizeBatches,
    applyBatchDelta,
    isDefaultUnlimitedItem,
    recordFreezerHistory,
    deleteFreezerHistoryEntry,
    formatFreezerDate,
    formatFreezerBatches,
    formatFreshAge,
    getFreezerShortageReason,
    flushFreezerSave,
    scheduleFreezerSave,
    hasPendingFreezerSave,
    openFreezerAddModal,
    toggleFreezerTrack,
    restoreFinishedFreezerItem,
    markFreshItemFinished,
    toggleUnlimitedLow,
    adjustFreezerQty,
    restockFreezerItem,
    restockAllFreezerLow,
    addFreezerEditBatch,
    removeFreezerEditBatch,
    openFreezerEditModal,
    saveFreezerEditModal,
    removeFreezerItem,
    syncFreezerFromRecord,
    restoreFreezerForDeletedRecord
  };
  return cachedStore;
};
