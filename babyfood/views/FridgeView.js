import { computed } from '../core/vue.js';
import {
  MAIN_MEALS,
  CATEGORY_NAMES,
  CATEGORY_ICONS,
  VEG_BASKET_FILTERS
} from '../core/constants.js';
import { syncStatus } from '../core/supabase.js';
import { fridgeSubTab } from '../core/sharedState.js';
import { SegmentedControl } from '../components/SegmentedControl.js';
import { StepperInput } from '../components/StepperInput.js';
import { FoldCard } from '../components/FoldCard.js';
import { useConfigStore } from '../stores/useConfigStore.js';
import { useIngredientsStore } from '../stores/useIngredientsStore.js';
import { useFreezerStore } from '../stores/useFreezerStore.js';
import { useShopStore } from '../stores/useShopStore.js';

export const FridgeView = {
  name: 'FridgeView',
  components: { SegmentedControl, StepperInput, FoldCard },
  emits: ['sub-tab'],
  setup(props, { emit }) {
    const { vegCounts, updateVegCount } = useConfigStore();
    const {
      ingredients,
      newIngredients,
      vegBasketFilter,
      getVegBasketCount,
      getFilteredIngredients,
      getIngredientAttrIcon,
      openIngAttrModal,
      addIngredient
    } = useIngredientsStore();
    const freezer = useFreezerStore();
    const { openFridgePlanModal } = useShopStore();

    const subOptions = computed(() => [
      { value: 'stock', label: '库存', badge: freezer.freezerLowCount.value },
      { value: 'db', label: '食材库' }
    ]);

    const historyOptions = [
      { value: 'all', label: '全部' },
      { value: 'in', label: '仅入库' }
    ];

    const onSubChange = (val) => emit('sub-tab', val);

    const progressClass = (item) => {
      if (item.qty <= 0) return 'zero';
      if (item.isLow) return 'low';
      return 'ok';
    };

    const progressWidth = (item) => {
      const pct = Math.round((item.qty / Math.max(item.batchSize || 6, 1)) * 100);
      return Math.max(Math.min(100, pct), item.qty > 0 ? 12 : 4) + '%';
    };

    return {
      MAIN_MEALS,
      CATEGORY_NAMES,
      CATEGORY_ICONS,
      VEG_BASKET_FILTERS,
      syncStatus,
      fridgeSubTab,
      subOptions,
      historyOptions,
      onSubChange,
      vegCounts,
      updateVegCount,
      ingredients,
      newIngredients,
      vegBasketFilter,
      getVegBasketCount,
      getFilteredIngredients,
      getIngredientAttrIcon,
      openIngAttrModal,
      addIngredient,
      openFridgePlanModal,
      progressClass,
      progressWidth,
      ...freezer
    };
  },
  template: `
    <section>
      <div class="top">
        <div class="title">
          <span>冰箱</span>
          <span :class="['sync-dot', syncStatus]" :title="syncStatus"></span>
        </div>
        <div v-if="fridgeSubTab === 'stock'" class="hstack">
          <button
            type="button"
            class="btn btn-t sm"
            :disabled="freezerList.length === 0"
            @click="openFridgePlanModal"
          >按库存排餐</button>
          <button
            type="button"
            class="icon-btn solid"
            aria-label="添加到冰箱"
            @click="openFreezerAddModal"
          >＋</button>
        </div>
      </div>

      <div class="content">
        <SegmentedControl :model-value="fridgeSubTab" :options="subOptions" @update:model-value="onSubChange" />

        <!-- ========== SUB TAB 1: FRIDGE INVENTORY ========== -->
        <template v-if="fridgeSubTab === 'stock'">
          <div v-if="freezerList.length === 0" class="card empty">
            <div class="big">🧊</div>
            <div class="h">还没有录入冰箱库存</div>
            <div class="sub" style="margin:6px 0 18px">把肉类、鲜菜和常备主食加进来，打卡会自动扣减</div>
            <button type="button" class="btn btn-p btn-block" @click="openFreezerAddModal">从食材库添加</button>
          </div>

          <template v-else>
            <!-- Weekend restock alert -->
            <div v-if="freezerLowItems.length > 0" class="card" style="background:var(--warn-soft)">
              <div class="card-h" style="margin-bottom:4px">
                <span class="name" style="color:#7c4a03">周末要补 {{ freezerLowItems.length }} 样</span>
                <button type="button" class="link" style="padding:0" @click="restockAllFreezerLow">全部补好</button>
              </div>
              <div
                v-for="item in freezerLowItems"
                :key="'low-' + item.name"
                class="row"
                style="border-color:#f5e3c2"
              >
                <div class="grow" style="cursor:pointer" @click="openFreezerEditModal(item)">
                  <div class="hstack" style="gap:6px;flex-wrap:wrap">
                    <span class="name">{{ item.name }}</span>
                    <span :class="['tag', (item.unlimited || item.qty === 0) ? 'danger' : 'warn']">
                      {{ item.unlimited ? '快没了' : (item.qty === 0 ? '已空' : ('剩 ' + item.qty + ' 份')) }}
                    </span>
                  </div>
                  <div class="sub">{{ getFreezerShortageReason(item) }}</div>
                </div>
                <button type="button" class="btn btn-p sm" @click="restockFreezerItem(item)">
                  {{ item.unlimited ? '补好了' : ('做好 +' + item.batchSize) }}
                </button>
              </div>
            </div>
            <div v-else class="card between" style="background:var(--ok-soft)">
              <span class="name ok-t">冰箱储备充足</span>
              <span class="sub ok-t">{{ freezerList.length }} 种</span>
            </div>

            <!-- Category filter pills -->
            <div class="filters">
              <button
                v-for="f in freezerCatFilters"
                :key="f.key"
                type="button"
                :class="['chip sm', { on: freezerCatFilter === f.key }]"
                @click="freezerCatFilter = f.key"
              >{{ f.label }}</button>
            </div>

            <!-- Inventory groups -->
            <template v-for="grp in filteredFreezerGroups" :key="grp.key">
              <template v-if="grp.items.length > 0">
                <div class="sec-t">
                  <span>{{ grp.icon }} {{ grp.title }}</span>
                  <span class="small mute">
                    {{ grp.isFreshGroup ? (grp.items.length + ' 样') : (grp.totalQty > 0 ? ('共 ' + grp.totalQty + ' 份') : (grp.items.length + ' 样')) }}
                  </span>
                </div>
                <div class="card flat">
                  <template v-for="item in grp.items" :key="item.name">
                    <!-- Fresh item -->
                    <div v-if="item.freshStock" class="row">
                      <div class="grow" style="cursor:pointer" @click="openFreezerEditModal(item)">
                        <div class="hstack" style="gap:6px;flex-wrap:wrap">
                          <span class="name">{{ item.name }}</span>
                          <span v-if="item.freshUrgent" class="tag warn">尽快吃</span>
                          <span v-else-if="item.category === 'meats'" class="tag sky">待分装</span>
                        </div>
                        <div class="sub">{{ formatFreshAge(item.stockedAt) }}</div>
                      </div>
                      <button type="button" class="pill-ok" @click="markFreshItemFinished(item.name)">吃完了</button>
                    </div>

                    <!-- Unlimited pantry item -->
                    <div v-else-if="item.unlimited" class="row">
                      <div class="grow" style="cursor:pointer" @click="openFreezerEditModal(item)">
                        <div class="name">{{ item.name }}</div>
                        <div class="sub">常备不扣减</div>
                      </div>
                      <button
                        type="button"
                        class="chip sm"
                        :style="item.lowFlag ? 'background:var(--danger-soft);color:var(--danger);font-weight:600' : 'background:var(--ok-soft);color:var(--ok-ink);font-weight:600'"
                        @click="toggleUnlimitedLow(item.name)"
                      >{{ item.lowFlag ? '快没了' : '∞ 常备' }}</button>
                    </div>

                    <!-- Portion-counted item (WITH progress bar!) -->
                    <div v-else class="row-col">
                      <div class="hstack">
                        <div class="grow" style="cursor:pointer" @click="openFreezerEditModal(item)">
                          <div class="hstack" style="gap:6px;flex-wrap:wrap">
                            <span class="name">{{ item.name }}</span>
                            <span v-if="item.freshBoughtAt" class="tag sky">{{ item.freshBoughtAt.slice(5).replace('-', '/') }} 新买</span>
                          </div>
                          <div class="sub">
                            <span>{{ formatFreezerBatches(item) }}</span>
                            <template v-if="item.planned > 0">
                              <span> · </span>
                              <span :class="item.qty < item.planned ? 'danger-t' : ''" style="font-weight:500">排餐需 {{ item.planned }} 顿</span>
                            </template>
                          </div>
                        </div>
                        <StepperInput
                          :model-value="item.qty"
                          :min="0"
                          :max="99"
                          :low-threshold="item.threshold"
                          @delta="adjustFreezerQty(item.name, $event)"
                        />
                      </div>
                      <div :class="['bar', progressClass(item)]">
                        <i :style="{ width: progressWidth(item) }"></i>
                      </div>
                    </div>
                  </template>
                </div>
              </template>
            </template>

            <!-- Update history (collapsed by default) -->
            <FoldCard
              title="更新记录"
              :subtitle="filteredFreezerHistory.length > 0 ? ('共 ' + filteredFreezerHistory.length + ' 条') : '暂无记录'"
            >
              <div style="width:150px;margin-bottom:6px">
                <SegmentedControl v-model="freezerHistoryFilter" :options="historyOptions" size="sm" />
              </div>
              <div v-if="visibleFreezerHistory.length === 0" class="sub" style="text-align:center;padding:12px 0">
                {{ freezerHistoryFilter === 'in' ? '暂无入库记录' : '暂无更新记录' }}
              </div>
              <div v-else>
                <div v-for="rec in visibleFreezerHistory" :key="rec.id" class="row small">
                  <span class="mute tab-num" style="width:40px;flex-shrink:0">{{ (rec.date || '').slice(5) }}</span>
                  <span class="grow ell">
                    <b>{{ rec.name }}</b>
                    <span v-if="rec.note" :class="['tag', rec.delta > 0 ? 'ok' : 'warn']" style="margin-left:6px">{{ rec.note }}</span>
                    <span v-else :class="['tag', rec.delta > 0 ? 'ok' : '']" style="margin-left:6px">
                      {{ rec.delta > 0 ? ('+' + rec.delta + ' 份') : (rec.delta + ' 份') }}
                    </span>
                  </span>
                  <button
                    v-if="rec.note === '吃完了' && !isTrackedInFreezer(rec.name)"
                    type="button"
                    class="text-btn p small"
                    @click="restoreFinishedFreezerItem(rec.name, rec.snapshot, rec.id)"
                  >恢复</button>
                  <span v-if="!rec.unlimited && rec.qty !== undefined" class="mute tab-num">剩 {{ rec.qty }}</span>
                  <button type="button" class="text-btn small" aria-label="删除记录" @click="deleteFreezerHistoryEntry(rec.id)">&times;</button>
                </div>
              </div>
              <button
                v-if="filteredFreezerHistory.length > freezerHistoryLimit"
                type="button"
                class="link"
                style="display:block;margin:6px auto 0"
                @click="freezerHistoryLimit += 10"
              >更多（{{ filteredFreezerHistory.length - freezerHistoryLimit }}）</button>
            </FoldCard>
          </template>
        </template>

        <!-- ========== SUB TAB 2: INGREDIENTS DB (compact cards + 3-col vertical meal settings) ========== -->
        <template v-else>
          <div v-for="(list, category) in ingredients" :key="category" class="card">
            <div class="card-h">
              <span class="h">{{ CATEGORY_ICONS[category] }} {{ CATEGORY_NAMES[category] }}</span>
              <span v-if="category === 'vegetables'" class="sub">点食材可设置</span>
            </div>

            <!-- Wrapped 4-basket quick filter for vegetables -->
            <div v-if="category === 'vegetables'" class="db-filters">
              <button
                v-for="f in VEG_BASKET_FILTERS"
                :key="f.key"
                type="button"
                :class="['chip sm', { on: vegBasketFilter === f.key }]"
                @click="vegBasketFilter = f.key"
              >{{ f.label }} {{ getVegBasketCount(f.key) }}</button>
            </div>

            <!-- Compact rounded-rect ingredient cards (delete is inside attribute sheet) -->
            <div class="db-chips">
              <button
                v-for="item in getFilteredIngredients(category)"
                :key="item.id"
                type="button"
                class="db-chip"
                @click="openIngAttrModal(item, category)"
              >
                <span>{{ item.name }}</span>
                <span v-if="getIngredientAttrIcon(item, category)" class="ic">{{ getIngredientAttrIcon(item, category) }}</span>
              </button>
            </div>

            <div class="hstack" style="margin-top:10px">
              <input
                v-model="newIngredients[category]"
                type="text"
                class="field"
                style="padding:9px 12px;font-size:14px"
                :placeholder="'新增' + CATEGORY_NAMES[category]"
                @keyup.enter="addIngredient(category)"
              >
              <button type="button" class="btn btn-g sm" @click="addIngredient(category)">添加</button>
            </div>
          </div>

          <!-- Meal veg count settings: compact 3-column vertical mini-cards -->
          <div class="card">
            <div class="card-h">
              <span class="h">排餐设置</span>
              <span class="sub">每餐几样蔬菜</span>
            </div>
            <div class="db-grid">
              <div
                v-for="meal in MAIN_MEALS"
                :key="meal.key"
                :class="['db-cell', 'm-' + meal.key]"
              >
                <span class="mc small" style="font-weight:600">{{ meal.icon }} {{ meal.label }}</span>
                <StepperInput
                  :model-value="vegCounts[meal.key]"
                  :min="0"
                  :max="4"
                  compact
                  white
                  @delta="updateVegCount(meal.key, $event)"
                />
              </div>
            </div>
          </div>
        </template>
      </div>
    </section>
  `
};
