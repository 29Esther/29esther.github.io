import { createApp, onMounted, onUnmounted } from './core/vue.js';
import { MEAL_TYPES } from './core/constants.js';
import { formatLocalDate } from './core/date.js';
import { initSupabase, getDb } from './core/supabase.js';
import { toast, showToast, runToastAction } from './core/toast.js';
import {
  todayDateStr,
  currentTab,
  fridgeSubTab,
  recordSubTab,
  selectedMenuDate
} from './core/sharedState.js';

import { useConfigStore } from './stores/useConfigStore.js';
import { useIngredientsStore } from './stores/useIngredientsStore.js';
import { useFreezerStore } from './stores/useFreezerStore.js';
import { useMenuStore } from './stores/useMenuStore.js';
import { useShopStore } from './stores/useShopStore.js';
import { useRecordStore } from './stores/useRecordStore.js';

import { BottomNav } from './components/BottomNav.js';
import { ToastBar } from './components/ToastBar.js';

import { MenuView } from './views/MenuView.js';
import { ShopView } from './views/ShopView.js';
import { RecordView } from './views/RecordView.js';
import { FridgeView } from './views/FridgeView.js';

import { DayActionsSheet } from './modals/DayActionsSheet.js';
import { RecipeSheet } from './modals/RecipeSheet.js';
import { MenuEditSheet } from './modals/MenuEditSheet.js';
import { ShopAddSheet } from './modals/ShopAddSheet.js';
import { FridgePlanSheet } from './modals/FridgePlanSheet.js';
import { FreezerAddSheet } from './modals/FreezerAddSheet.js';
import { FreezerEditSheet } from './modals/FreezerEditSheet.js';
import { IngAttrSheet } from './modals/IngAttrSheet.js';

const App = {
  name: 'BabyFoodApp',
  components: {
    BottomNav,
    ToastBar,
    MenuView,
    ShopView,
    RecordView,
    FridgeView,
    DayActionsSheet,
    RecipeSheet,
    MenuEditSheet,
    ShopAddSheet,
    FridgePlanSheet,
    FreezerAddSheet,
    FreezerEditSheet,
    IngAttrSheet
  },
  setup() {
    const configStore = useConfigStore();
    const ingStore = useIngredientsStore();
    const freezerStore = useFreezerStore();
    const menuStore = useMenuStore();
    const shopStore = useShopStore();
    const recordStore = useRecordStore();

    const setFridgeSubTab = async (sub) => {
      if (fridgeSubTab.value === 'stock' && freezerStore.hasPendingFreezerSave()) {
        await freezerStore.flushFreezerSave();
      }
      fridgeSubTab.value = sub;
      if (sub === 'db') ingStore.loadIngredients();
      else await Promise.all([configStore.loadConfig(), menuStore.loadMenus()]);
    };

    const setRecordSubTab = (sub) => {
      recordSubTab.value = sub;
      if (sub === 'trend') {
        recordStore.loadHistory();
        recordStore.loadStats();
        recordStore.loadNeglectedIngredients();
        recordStore.loadTrendData();
      } else {
        recordStore.loadRecordByDate();
      }
    };

    const switchTab = async (id) => {
      if (currentTab.value === 'fridge' && freezerStore.hasPendingFreezerSave()) {
        await freezerStore.flushFreezerSave();
      }
      if (currentTab.value === 'shop' && shopStore.hasPendingShopSave()) {
        await shopStore.flushShopDraftSave();
      }
      currentTab.value = id;
      window.scrollTo({ top: 0 });
      if (id === 'shop') {
        await Promise.all([ingStore.loadIngredients(), configStore.loadConfig(), menuStore.loadMenus()]);
      } else if (id === 'fridge') {
        fridgeSubTab.value = 'stock';
        await Promise.all([ingStore.loadIngredients(), configStore.loadConfig(), menuStore.loadMenus()]);
      } else if (id === 'record') {
        if (recordSubTab.value === 'trend') {
          recordStore.loadHistory();
          recordStore.loadStats();
          recordStore.loadNeglectedIngredients();
          recordStore.loadTrendData();
        } else {
          recordStore.loadRecordByDate();
        }
      } else if (id === 'menu') {
        await menuStore.loadMenus();
      }
    };

    const flushPendingSaves = () => {
      if (configStore.hasPendingVegSave()) configStore.flushVegCountsSave();
      if (freezerStore.hasPendingFreezerSave()) freezerStore.flushFreezerSave();
      if (shopStore.hasPendingShopSave()) shopStore.flushShopDraftSave();
    };

    const checkDayRollover = () => {
      const nowStr = formatLocalDate();
      if (nowStr === todayDateStr.value) return;
      const prevToday = todayDateStr.value;
      todayDateStr.value = nowStr;
      if (
        shopStore.shopDraft.stage === 1
        && shopStore.shopDraft.sundayItems.length === 0
        && shopStore.shopDraft.startDate
        && shopStore.shopDraft.startDate < nowStr
      ) {
        shopStore.shopDraft.startDate = nowStr;
      }
      if (selectedMenuDate.value === prevToday) {
        selectedMenuDate.value = '';
      }
      if (recordStore.recordForm.date === prevToday && !MEAL_TYPES.some(recordStore.hasMealChanged)) {
        recordStore.recordForm.date = nowStr;
        recordStore.loadRecordByDate();
      }
      if (getDb()) menuStore.loadMenus();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushPendingSaves();
      else if (document.visibilityState === 'visible') checkDayRollover();
    };

    onMounted(async () => {
      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('pagehide', flushPendingSaves);
      window.addEventListener('focus', checkDayRollover);
      const ok = initSupabase();
      if (ok) {
        await Promise.all([
          ingStore.loadIngredients(),
          configStore.loadConfig(),
          menuStore.loadMenus()
        ]);
        recordStore.loadRecordByDate({ autoImport: true, silent: true });
      } else {
        menuStore.menusLoaded.value = true;
        showToast('Supabase 未配置', 'error');
      }
    });

    onUnmounted(() => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', flushPendingSaves);
      window.removeEventListener('focus', checkDayRollover);
    });

    return {
      toast,
      runToastAction,
      currentTab,
      freezerLowCount: freezerStore.freezerLowCount,
      switchTab,
      setFridgeSubTab,
      setRecordSubTab
    };
  },
  template: `
    <div class="app-shell">
      <ToastBar :toast="toast" @action="runToastAction" />

      <main>
        <ShopView v-show="currentTab === 'shop'" @switch-tab="switchTab" />
        <MenuView v-show="currentTab === 'menu'" @switch-tab="switchTab" />
        <RecordView v-show="currentTab === 'record'" @sub-tab="setRecordSubTab" />
        <FridgeView v-show="currentTab === 'fridge'" @sub-tab="setFridgeSubTab" />
      </main>

      <!-- Modals -->
      <DayActionsSheet />
      <RecipeSheet />
      <MenuEditSheet />
      <ShopAddSheet />
      <FridgePlanSheet />
      <FreezerAddSheet />
      <FreezerEditSheet />
      <IngAttrSheet />

      <BottomNav
        :active-tab="currentTab"
        :fridge-badge="freezerLowCount"
        @select="switchTab"
      />
    </div>
  `
};

createApp(App).mount('#app');
