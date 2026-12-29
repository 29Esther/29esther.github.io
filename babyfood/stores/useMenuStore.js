import { ref, reactive, computed } from '../core/vue.js';
import { MEAL_CONFIG, MEAL_TYPES } from '../core/constants.js';
import { formatLocalDate, addLocalDays, getDayOfWeek } from '../core/date.js';
import { getDb, withSync, extractFunctionError } from '../core/supabase.js';
import { showToast } from '../core/toast.js';
import { todayDateStr, weeklyMenu, pastMenus, selectedMenuDate } from '../core/sharedState.js';
import { useConfigStore } from './useConfigStore.js';
import { useIngredientsStore } from './useIngredientsStore.js';

export const formatMenuRows = (data) => {
  const catOrder = { meats: 0, vegetables: 1, staples: 2, fruits: 3 };
  const sortMeal = (arr) => arr.sort((a, b) => (catOrder[a.category] ?? 99) - (catOrder[b.category] ?? 99));
  return (data || []).map(m => {
    const grouped = { breakfast: [], lunch: [], dinner: [], fruit: [] };
    (m.baby_menu_items || []).forEach(item => {
      const ingName = item.baby_ingredients?.name;
      if (grouped[item.meal_type] && ingName) {
        grouped[item.meal_type].push({
          name: ingName,
          ingredient_id: item.ingredient_id,
          category: item.baby_ingredients?.category || ''
        });
      }
    });
    return {
      id: m.id,
      date: m.date,
      breakfast: sortMeal(grouped.breakfast),
      lunch: sortMeal(grouped.lunch),
      dinner: sortMeal(grouped.dinner),
      fruit: grouped.fruit
    };
  });
};

const showPastMenus = ref(false);
const pastMenusLoaded = ref(false);
const menusLoaded = ref(false);
const menuViewMode = ref('day');

const recipeModal = reactive({
  show: false,
  date: '',
  mealKey: '',
  mealLabel: '',
  mealIcon: '',
  ingredients: [],
  dish: '',
  method: ''
});

const dayActionsModal = reactive({
  show: false,
  day: null
});

const menuEditModal = reactive({
  show: false,
  saving: false,
  refreshingMeal: '',
  autoRefreshRecipes: false, // 默认关闭
  id: null,
  date: '',
  openMeals: { breakfast: false, lunch: false, dinner: false, fruit: false },
  swapTargetDate: '',
  meals: { breakfast: [], lunch: [], dinner: [], fruit: [] },
  dishes: { breakfast: '', lunch: '', dinner: '', fruit: '' },
  methods: { breakfast: '', lunch: '', dinner: '', fruit: '' },
  origSigs: { breakfast: '', lunch: '', dinner: '', fruit: '' },
  origDishes: { breakfast: '', lunch: '', dinner: '', fruit: '' },
  origMethods: { breakfast: '', lunch: '', dinner: '', fruit: '' }
});

const mealIngredientSig = (list) => (list || [])
  .map(i => i.id || i.ingredient_id)
  .filter(Boolean)
  .sort((a, b) => a - b)
  .join(',');

let cachedStore = null;

export const useMenuStore = () => {
  if (cachedStore) return cachedStore;
  const { menuRecipes, saveConfigKey } = useConfigStore();
  const { allIngredientsList, loadIngredients } = useIngredientsStore();

  const displayedMenus = computed(() =>
    showPastMenus.value ? [...pastMenus.value, ...weeklyMenu.value] : weeklyMenu.value
  );

  const selectedMenuDay = computed(() => {
    const list = displayedMenus.value;
    if (!list.length) return null;
    if (selectedMenuDate.value) {
      const hit = list.find(d => d.date === selectedMenuDate.value);
      if (hit) return hit;
    }
    return list.find(d => d.date === todayDateStr.value) || weeklyMenu.value[0] || list[list.length - 1];
  });

  const selectedDayDefrostText = computed(() => {
    const curr = selectedMenuDay.value;
    if (!curr) return '';
    const nextDate = addLocalDays(curr.date, 1);
    const nextDay = weeklyMenu.value.find(d => d.date === nextDate);
    if (!nextDay) return '';
    const meats = new Set();
    ['lunch', 'dinner'].forEach(mt => {
      (nextDay[mt] || []).forEach(it => {
        if (it?.category === 'meats' && it.name && !it.name.includes('鸡蛋')) {
          meats.add(it.name);
        }
      });
    });
    if (meats.size === 0) return '';
    return `今晚解冻：${Array.from(meats).join('、')}（明天吃）`;
  });

  const getMealRecipe = (date, mealKey) => {
    const entry = menuRecipes.value?.[date]?.[mealKey];
    if (!entry) return null;
    if (typeof entry === 'string') return { dish: entry, method: '' };
    if (!entry.dish && !entry.method) return null;
    return entry;
  };

  const openRecipeModal = (day, mealKey) => {
    const rec = getMealRecipe(day.date, mealKey);
    if (!rec) return;
    const cfg = MEAL_CONFIG.find(m => m.key === mealKey);
    recipeModal.date = day.date;
    recipeModal.mealKey = mealKey;
    recipeModal.mealLabel = cfg?.label || '';
    recipeModal.mealIcon = cfg?.icon || '👩‍🍳';
    recipeModal.ingredients = (day[mealKey] || []).map(i => (typeof i === 'object' ? i.name : i));
    recipeModal.dish = rec.dish || '';
    recipeModal.method = rec.method || rec.dish || '';
    recipeModal.show = true;
  };

  const openDayActionsModal = (day) => {
    dayActionsModal.day = day;
    dayActionsModal.show = true;
  };

  const loadPastMenus = async () => {
    const db = getDb();
    if (!db) return;
    await withSync(async () => {
      const today = formatLocalDate();
      const threeDaysAgo = addLocalDays(today, -3);
      const { data, error } = await db
        .from('baby_menus')
        .select('*, baby_menu_items(meal_type, ingredient_id, baby_ingredients(name, category))')
        .gte('date', threeDaysAgo)
        .lt('date', today)
        .order('date');
      if (error) { showToast('加载近3天菜单失败', 'error'); return; }
      pastMenus.value = formatMenuRows(data);
      pastMenusLoaded.value = true;
    });
  };

  const togglePastMenus = async () => {
    showPastMenus.value = !showPastMenus.value;
    if (showPastMenus.value) {
      await loadPastMenus();
      if (pastMenus.value.length === 0) {
        showToast('近 3 天没有历史排餐', 'info');
      } else {
        selectedMenuDate.value = pastMenus.value[pastMenus.value.length - 1].date;
      }
    } else if (selectedMenuDate.value && selectedMenuDate.value < todayDateStr.value) {
      selectedMenuDate.value = weeklyMenu.value.find(d => d.date === todayDateStr.value)?.date
        || weeklyMenu.value[0]?.date || '';
    }
  };

  const loadMenus = async () => {
    const db = getDb();
    if (!db) { menusLoaded.value = true; return; }
    await withSync(async () => {
      try {
        const today = formatLocalDate();
        const { data, error } = await db
          .from('baby_menus')
          .select('*, baby_menu_items(meal_type, ingredient_id, baby_ingredients(name, category))')
          .gte('date', today)
          .order('date');
        if (error) { showToast('加载菜单失败', 'error'); return; }
        weeklyMenu.value = formatMenuRows(data);
      } finally {
        menusLoaded.value = true;
      }
    });
  };

  const saveMenuDays = async (menuDays) => {
    const db = getDb();
    if (!db || !menuDays.length) return false;
    const dates = menuDays.map(m => m.date);
    const { error: delError } = await db.from('baby_menus').delete().gte('date', dates[0]);
    if (delError) throw delError;

    for (const day of menuDays) {
      const { data: menu, error: menuErr } = await db.from('baby_menus').insert({ date: day.date }).select().single();
      if (menuErr || !menu) throw (menuErr || new Error('创建菜单失败'));
      const items = [];
      MEAL_TYPES.forEach(mt => {
        const seenIds = new Set();
        (day[mt] || []).forEach(ing => {
          if (ing?.id && !seenIds.has(ing.id)) {
            seenIds.add(ing.id);
            items.push({ menu_id: menu.id, meal_type: mt, ingredient_id: ing.id });
          }
        });
      });
      if (items.length) {
        const { error: itemErr } = await db.from('baby_menu_items').insert(items);
        if (itemErr) throw itemErr;
      }
    }
    await loadMenus();
    return true;
  };

  const deleteMenuDay = async (day) => {
    const db = getDb();
    if (!db || !day?.id) return;
    if (!confirm(`确定删除 ${day.date}（${getDayOfWeek(day.date)}）的排餐吗？`)) return;
    await withSync(async () => {
      const { error } = await db.from('baby_menus').delete().eq('id', day.id);
      if (error) { showToast('删除排餐失败', 'error'); return; }

      if (menuRecipes.value?.[day.date]) {
        const nextRec = { ...menuRecipes.value };
        delete nextRec[day.date];
        menuRecipes.value = nextRec;
        await saveConfigKey('menu_recipes', nextRec, 'AI 排餐推荐做法');
      }
      await loadMenus();
      if (showPastMenus.value) await loadPastMenus();
      showToast(`已删除 ${day.date.slice(5)} 排餐`, 'success');
    });
  };

  const swapLunchDinner = async (day) => {
    const db = getDb();
    if (!db || !day?.id) return;
    await withSync(async () => {
      const { data: rows, error: fetchErr } = await db
        .from('baby_menu_items')
        .select('meal_type, ingredient_id')
        .eq('menu_id', day.id)
        .in('meal_type', ['lunch', 'dinner']);
      if (fetchErr) { showToast('对调失败', 'error'); return; }

      const prevRows = (rows || []).map(r => ({
        menu_id: day.id, meal_type: r.meal_type, ingredient_id: r.ingredient_id
      }));
      const swappedRows = prevRows.map(r => ({
        menu_id: day.id,
        meal_type: r.meal_type === 'lunch' ? 'dinner' : 'lunch',
        ingredient_id: r.ingredient_id
      }));

      const { error: delErr } = await db
        .from('baby_menu_items')
        .delete()
        .eq('menu_id', day.id)
        .in('meal_type', ['lunch', 'dinner']);
      if (delErr) { showToast('对调失败', 'error'); return; }

      if (swappedRows.length > 0) {
        const { error: insErr } = await db.from('baby_menu_items').insert(swappedRows);
        if (insErr) {
          if (prevRows.length > 0) await db.from('baby_menu_items').insert(prevRows);
          showToast('对调失败', 'error');
          return;
        }
      }

      const dayRec = menuRecipes.value?.[day.date];
      if (dayRec && (dayRec.lunch || dayRec.dinner)) {
        const nextDayRec = { ...dayRec };
        const tmp = nextDayRec.lunch;
        if (nextDayRec.dinner) nextDayRec.lunch = nextDayRec.dinner;
        else delete nextDayRec.lunch;
        if (tmp) nextDayRec.dinner = tmp;
        else delete nextDayRec.dinner;
        const nextAll = { ...(menuRecipes.value || {}), [day.date]: nextDayRec };
        menuRecipes.value = nextAll;
        await saveConfigKey('menu_recipes', nextAll, 'AI 排餐推荐做法');
      }

      await loadMenus();
      if (showPastMenus.value) await loadPastMenus();
      showToast(`已对调 ${getDayOfWeek(day.date)} 午晚`, 'success');
    });
  };

  const refreshRecipesWithAI = async (mealsToRefresh) => {
    const db = getDb();
    if (!db || !Array.isArray(mealsToRefresh) || mealsToRefresh.length === 0) return { ok: false, count: 0 };
    try {
      const { data, error } = await db.functions.invoke('smooth-action', {
        body: { mode: 'recipes_only', meals: mealsToRefresh }
      });
      if (error || !Array.isArray(data?.recipes) || data.recipes.length === 0) {
        console.warn('refreshRecipesWithAI fallback:', error, data);
        return { ok: false, count: 0 };
      }
      const nextAll = { ...(menuRecipes.value || {}) };
      let count = 0;
      data.recipes.forEach(r => {
        if (!r?.date || !r?.meal_type) return;
        const dayObj = { ...(nextAll[r.date] || {}) };
        dayObj[r.meal_type] = {
          dish: r.dish || '',
          method: r.meal_type === 'fruit' ? '' : (r.method || '')
        };
        nextAll[r.date] = dayObj;
        count++;
      });
      if (count > 0) {
        menuRecipes.value = nextAll;
        await saveConfigKey('menu_recipes', nextAll, 'AI 排餐推荐做法');
      }
      return { ok: count > 0, count };
    } catch (e) {
      console.warn('refreshRecipesWithAI error:', e);
      return { ok: false, count: 0 };
    }
  };

  const menuSwapDayOptions = computed(() =>
    weeklyMenu.value.filter(d => d.date !== menuEditModal.date)
  );

  const allEditPickersExpanded = computed(() =>
    MEAL_TYPES.every(mt => Boolean(menuEditModal.openMeals[mt]))
  );

  const toggleAllEditPickers = () => {
    const next = !allEditPickersExpanded.value;
    MEAL_TYPES.forEach(mt => { menuEditModal.openMeals[mt] = next; });
  };

  const openMenuEditModal = (day) => {
    if (!day) return;
    if (allIngredientsList.value.length === 0) loadIngredients();
    menuEditModal.id = day.id;
    menuEditModal.date = day.date;
    menuEditModal.saving = false;
    menuEditModal.refreshingMeal = '';
    menuEditModal.autoRefreshRecipes = false;
    menuEditModal.swapTargetDate = '';
    MEAL_TYPES.forEach(mt => {
      menuEditModal.openMeals[mt] = false;
      const mapped = (day[mt] || []).map(it => ({
        id: it.ingredient_id || it.id,
        name: it.name
      })).filter(it => it.id);
      menuEditModal.meals[mt] = mapped;
      const rec = getMealRecipe(day.date, mt);
      menuEditModal.dishes[mt] = rec?.dish || '';
      menuEditModal.methods[mt] = rec?.method || '';
      menuEditModal.origSigs[mt] = mealIngredientSig(mapped);
      menuEditModal.origDishes[mt] = rec?.dish || '';
      menuEditModal.origMethods[mt] = rec?.method || '';
    });
    menuEditModal.show = true;
  };

  const refreshSingleEditMealRecipe = async (mealKey) => {
    const db = getDb();
    if (!db || !menuEditModal.date || menuEditModal.refreshingMeal) return;
    const list = menuEditModal.meals[mealKey] || [];
    if (list.length === 0) {
      showToast('请先选择食材', 'info');
      return;
    }
    menuEditModal.refreshingMeal = mealKey;
    try {
      const { data, error } = await db.functions.invoke('smooth-action', {
        body: {
          mode: 'recipes_only',
          meals: [{ date: menuEditModal.date, meal_type: mealKey, ingredients: list.map(i => i.name) }]
        }
      });
      const hit = Array.isArray(data?.recipes)
        ? data.recipes.find(r => r.meal_type === mealKey) || data.recipes[0]
        : null;
      if (error || !hit) {
        const msg = await extractFunctionError(data, error, 'AI 生成做法失败');
        showToast(msg, 'error');
        return;
      }
      menuEditModal.dishes[mealKey] = hit.dish || '';
      menuEditModal.methods[mealKey] = mealKey === 'fruit' ? '' : (hit.method || '');
      showToast(mealKey === 'fruit' ? '已生成水果贴士' : '已生成做法', 'success');
    } catch (e) {
      showToast('AI 生成失败: ' + (e.message || '网络异常'), 'error');
    } finally {
      menuEditModal.refreshingMeal = '';
    }
  };

  const editDayFromRecipeModal = () => {
    const target = displayedMenus.value.find(d => d.date === recipeModal.date);
    recipeModal.show = false;
    if (target) openMenuEditModal(target);
  };

  const swapMenuEditLunchDinner = () => {
    ['meals', 'dishes', 'methods', 'origSigs', 'origDishes', 'origMethods'].forEach(field => {
      const tmp = menuEditModal[field].lunch;
      menuEditModal[field].lunch = menuEditModal[field].dinner;
      menuEditModal[field].dinner = tmp;
    });
    showToast('已对调午晚，点保存生效', 'info');
  };

  const toggleMenuEditIngredient = (mealKey, ing) => {
    const list = menuEditModal.meals[mealKey];
    const idx = list.findIndex(i => i.id === ing.id);
    if (idx >= 0) list.splice(idx, 1);
    else list.push({ id: ing.id, name: ing.name });
  };

  const confirmSwapMenuDays = async () => {
    const db = getDb();
    if (!db || !menuEditModal.id || !menuEditModal.swapTargetDate) return;
    const dayA = displayedMenus.value.find(d => d.id === menuEditModal.id);
    const dayB = weeklyMenu.value.find(d => d.date === menuEditModal.swapTargetDate);
    if (!dayA || !dayB) return;

    await withSync(async () => {
      const { data: rows, error: fetchErr } = await db
        .from('baby_menu_items')
        .select('menu_id, meal_type, ingredient_id')
        .in('menu_id', [dayA.id, dayB.id]);
      if (fetchErr) { showToast('对调失败', 'error'); return; }

      const prevRows = (rows || []).map(r => ({
        menu_id: r.menu_id, meal_type: r.meal_type, ingredient_id: r.ingredient_id
      }));
      const swappedRows = prevRows.map(r => ({
        menu_id: r.menu_id === dayA.id ? dayB.id : dayA.id,
        meal_type: r.meal_type,
        ingredient_id: r.ingredient_id
      }));

      const { error: delErr } = await db
        .from('baby_menu_items')
        .delete()
        .in('menu_id', [dayA.id, dayB.id]);
      if (delErr) { showToast('对调失败', 'error'); return; }

      if (swappedRows.length > 0) {
        const { error: insErr } = await db.from('baby_menu_items').insert(swappedRows);
        if (insErr) {
          if (prevRows.length > 0) await db.from('baby_menu_items').insert(prevRows);
          showToast('对调失败', 'error');
          return;
        }
      }

      const nextAll = { ...(menuRecipes.value || {}) };
      const recA = nextAll[dayA.date];
      const recB = nextAll[dayB.date];
      if (recB) nextAll[dayA.date] = recB;
      else delete nextAll[dayA.date];
      if (recA) nextAll[dayB.date] = recA;
      else delete nextAll[dayB.date];
      menuRecipes.value = nextAll;
      await saveConfigKey('menu_recipes', nextAll, 'AI 排餐推荐做法');

      menuEditModal.show = false;
      await loadMenus();
      if (showPastMenus.value) await loadPastMenus();
      showToast(`已对调 ${dayA.date.slice(5)} 与 ${dayB.date.slice(5)}`, 'success');
    });
  };

  const saveMenuEditModal = async () => {
    const db = getDb();
    if (!db || !menuEditModal.id || menuEditModal.saving) return;
    menuEditModal.saving = true;
    await withSync(async () => {
      try {
        const { data: prevData, error: fetchErr } = await db
          .from('baby_menu_items')
          .select('menu_id, meal_type, ingredient_id')
          .eq('menu_id', menuEditModal.id);
        if (fetchErr) { showToast('保存失败', 'error'); return; }

        const prevRows = (prevData || []).map(r => ({
          menu_id: r.menu_id, meal_type: r.meal_type, ingredient_id: r.ingredient_id
        }));

        const nextRows = [];
        const changedMealsForAI = [];
        MEAL_TYPES.forEach(mt => {
          const seenIds = new Set();
          const uniqueMealIngs = [];
          (menuEditModal.meals[mt] || []).forEach(ing => {
            if (ing?.id && !seenIds.has(ing.id)) {
              seenIds.add(ing.id);
              uniqueMealIngs.push(ing);
              nextRows.push({ menu_id: menuEditModal.id, meal_type: mt, ingredient_id: ing.id });
            }
          });
          const nextSig = mealIngredientSig(uniqueMealIngs);
          const ingChanged = nextSig !== menuEditModal.origSigs[mt];
          const dishManuallyEdited = (menuEditModal.dishes[mt] || '').trim() !== (menuEditModal.origDishes[mt] || '').trim();
          const methodManuallyEdited = mt !== 'fruit' && (menuEditModal.methods[mt] || '').trim() !== (menuEditModal.origMethods[mt] || '').trim();
          if (ingChanged && uniqueMealIngs.length > 0 && !dishManuallyEdited && !methodManuallyEdited) {
            changedMealsForAI.push({
              date: menuEditModal.date,
              meal_type: mt,
              ingredients: uniqueMealIngs.map(i => i.name)
            });
          }
        });

        const { error: delErr } = await db
          .from('baby_menu_items')
          .delete()
          .eq('menu_id', menuEditModal.id);
        if (delErr) { showToast('保存失败', 'error'); return; }

        if (nextRows.length > 0) {
          const { error: insErr } = await db.from('baby_menu_items').insert(nextRows);
          if (insErr) {
            if (prevRows.length > 0) await db.from('baby_menu_items').insert(prevRows);
            showToast('保存失败', 'error');
            return;
          }
        }

        const dayRec = {};
        MEAL_TYPES.forEach(mt => {
          if ((menuEditModal.meals[mt] || []).length === 0) return;
          const dish = (menuEditModal.dishes[mt] || '').trim();
          const method = (menuEditModal.methods[mt] || '').trim();
          if (dish || method) {
            dayRec[mt] = { dish, method: mt === 'fruit' ? '' : method };
          }
        });
        const nextAll = { ...(menuRecipes.value || {}) };
        if (Object.keys(dayRec).length > 0) nextAll[menuEditModal.date] = dayRec;
        else delete nextAll[menuEditModal.date];
        menuRecipes.value = nextAll;
        await saveConfigKey('menu_recipes', nextAll, 'AI 排餐推荐做法');

        await loadMenus();
        if (showPastMenus.value) await loadPastMenus();

        let aiMsg = '';
        if (menuEditModal.autoRefreshRecipes && changedMealsForAI.length > 0) {
          const aiRes = await refreshRecipesWithAI(changedMealsForAI);
          aiMsg = aiRes.ok ? '，已更新做法' : '（AI 做法更新未生效）';
        }

        menuEditModal.show = false;
        showToast(`已保存 ${menuEditModal.date.slice(5)} 排餐${aiMsg}`, 'success');
      } finally {
        menuEditModal.saving = false;
      }
    });
  };

  cachedStore = {
    weeklyMenu,
    pastMenus,
    showPastMenus,
    pastMenusLoaded,
    menusLoaded,
    menuViewMode,
    selectedMenuDate,
    displayedMenus,
    selectedMenuDay,
    selectedDayDefrostText,
    recipeModal,
    dayActionsModal,
    menuEditModal,
    menuSwapDayOptions,
    allEditPickersExpanded,
    toggleAllEditPickers,
    getMealRecipe,
    openRecipeModal,
    openDayActionsModal,
    loadMenus,
    loadPastMenus,
    togglePastMenus,
    saveMenuDays,
    deleteMenuDay,
    swapLunchDinner,
    openMenuEditModal,
    refreshSingleEditMealRecipe,
    editDayFromRecipeModal,
    swapMenuEditLunchDinner,
    toggleMenuEditIngredient,
    confirmSwapMenuDays,
    saveMenuEditModal
  };
  return cachedStore;
};
