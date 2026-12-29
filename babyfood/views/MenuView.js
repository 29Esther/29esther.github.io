import { MEAL_CONFIG, formatMealDisplay } from '../core/constants.js';
import { getDayOfWeek } from '../core/date.js';
import { syncStatus } from '../core/supabase.js';
import { todayDateStr } from '../core/sharedState.js';
import { SegmentedControl } from '../components/SegmentedControl.js';
import { useMenuStore } from '../stores/useMenuStore.js';
import { useRecordStore } from '../stores/useRecordStore.js';

export const MenuView = {
  name: 'MenuView',
  components: { SegmentedControl },
  emits: ['switch-tab'],
  setup() {
    const {
      menusLoaded,
      menuViewMode,
      selectedMenuDate,
      displayedMenus,
      selectedMenuDay,
      selectedDayDefrostText,
      showPastMenus,
      togglePastMenus,
      getMealRecipe,
      openRecipeModal,
      openMenuEditModal,
      openDayActionsModal
    } = useMenuStore();

    const { goRecordForDate } = useRecordStore();

    const viewOptions = [
      { value: 'day', label: '单日' },
      { value: 'all', label: '7天' }
    ];

    const onMealTap = (day, mealKey) => {
      if (getMealRecipe(day.date, mealKey)) openRecipeModal(day, mealKey);
      else openMenuEditModal(day);
    };

    const formatFullDate = (dateStr) => {
      if (!dateStr) return '';
      const [, m, d] = dateStr.split('-').map(Number);
      return `${m}月${d}日 ${getDayOfWeek(dateStr)}`;
    };

    return {
      MEAL_CONFIG,
      syncStatus,
      todayDateStr,
      viewOptions,
      menusLoaded,
      menuViewMode,
      selectedMenuDate,
      displayedMenus,
      selectedMenuDay,
      selectedDayDefrostText,
      showPastMenus,
      togglePastMenus,
      getMealRecipe,
      openDayActionsModal,
      goRecordForDate,
      onMealTap,
      formatMealDisplay,
      formatFullDate,
      getDayOfWeek
    };
  },
  template: `
    <section>
      <div class="top">
        <div class="title">
          <span>菜单</span>
          <span :class="['sync-dot', syncStatus]" :title="syncStatus"></span>
        </div>
        <div v-if="displayedMenus.length > 0" style="width:132px">
          <SegmentedControl v-model="menuViewMode" :options="viewOptions" size="sm" />
        </div>
      </div>

      <div class="content">
        <!-- Loading state -->
        <div v-if="!menusLoaded" class="card empty">
          <svg style="width:72px;height:72px;margin:0 auto 12px;display:block" viewBox="0 0 80 80" fill="none" aria-hidden="true">
            <circle cx="40" cy="40" r="36" fill="#e6f4f2"/>
            <path d="M29 27C29 24.5 31 23 31 20.5" stroke="#5eead4" stroke-width="2.5" stroke-linecap="round"/>
            <path d="M40 25C40 22.5 42 21 42 18.5" stroke="#2dd4bf" stroke-width="2.5" stroke-linecap="round"/>
            <path d="M51 27C51 24.5 53 23 53 20.5" stroke="#5eead4" stroke-width="2.5" stroke-linecap="round"/>
            <path d="M18 37H62C62 49.5 52.5 57 40 57C27.5 57 18 49.5 18 37Z" fill="#99f6e4" stroke="#0d9488" stroke-width="2.5" stroke-linejoin="round"/>
            <path d="M26 57L29 61H51L54 57" stroke="#0d9488" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M16 37H64" stroke="#0d9488" stroke-width="2.5" stroke-linecap="round"/>
          </svg>
          <div class="skel" style="width:55%;margin:0 auto 8px"></div>
          <div class="skel" style="width:36%;margin:0 auto 10px"></div>
          <div class="sub">正在加载排餐…</div>
        </div>

        <!-- Empty state -->
        <div v-else-if="displayedMenus.length === 0" class="card empty">
          <div class="big">📅</div>
          <div class="h">还没有排餐</div>
          <div class="sub" style="margin:6px 0 18px">按冰箱库存直接排，或先去采买</div>
          <button type="button" class="btn btn-p btn-block" @click="$emit('switch-tab', 'fridge')">按库存排餐</button>
          <button type="button" class="btn btn-g btn-block" style="margin-top:8px" @click="$emit('switch-tab', 'shop')">去采买</button>
        </div>

        <!-- VIEW A: Single-day focus -->
        <template v-else-if="menuViewMode === 'day' && selectedMenuDay">
          <div class="week">
            <button
              type="button"
              :class="['day ghost', { active: showPastMenus }]"
              @click="togglePastMenus"
            >
              <template v-if="showPastMenus">收起</template>
              <template v-else>近<br>3天</template>
            </button>
            <button
              v-for="day in displayedMenus"
              :key="'pill-' + day.date"
              type="button"
              :class="['day', { past: day.date < todayDateStr, on: selectedMenuDay.date === day.date }]"
              @click="selectedMenuDate = day.date"
            >
              <span>{{ getDayOfWeek(day.date) }}</span>
              <small>{{ day.date.slice(5).replace('-', '/') }}</small>
              <i v-if="day.date === todayDateStr" class="dot"></i>
            </button>
          </div>

          <div v-if="selectedDayDefrostText" class="notice">
            <span>❄️</span>
            <span class="grow">{{ selectedDayDefrostText }}</span>
          </div>

          <div class="card">
            <div class="between" style="margin-bottom:2px">
              <div class="hstack">
                <span class="h">{{ formatFullDate(selectedMenuDay.date) }}</span>
                <span v-if="selectedMenuDay.date === todayDateStr" class="tag p">今天</span>
                <span v-else-if="selectedMenuDay.date < todayDateStr" class="tag warn">往日 · 可补录</span>
              </div>
              <button type="button" class="icon-btn" aria-label="更多操作" @click="openDayActionsModal(selectedMenuDay)">⋯</button>
            </div>

            <div
              v-for="m in MEAL_CONFIG"
              :key="'focus-' + m.key"
              :class="['row tap meal-row', 'm-' + m.key]"
              @click="onMealTap(selectedMenuDay, m.key)"
            >
              <div class="meal-ic">{{ m.icon }}</div>
              <div class="grow">
                <div class="lbl-m">{{ m.label }}</div>
                <div class="name">{{ formatMealDisplay(selectedMenuDay[m.key], ' · ') }}</div>
                <div v-if="getMealRecipe(selectedMenuDay.date, m.key)?.dish" class="sub ell">
                  {{ getMealRecipe(selectedMenuDay.date, m.key).dish }}
                </div>
              </div>
              <span class="hint">
                {{ getMealRecipe(selectedMenuDay.date, m.key) ? (m.key === 'fruit' ? '贴士 ›' : '做法 ›') : '编辑 ›' }}
              </span>
            </div>

            <button
              type="button"
              class="btn btn-t btn-block"
              style="margin-top:8px"
              @click="goRecordForDate(selectedMenuDay.date)"
            >记一笔</button>
          </div>
        </template>

        <!-- VIEW B: 7-day overview (ingredients + colored row background per meal) -->
        <template v-else>
          <button
            type="button"
            class="link"
            style="align-self:flex-start"
            @click="togglePastMenus"
          >{{ showPastMenus ? '隐藏近 3 天' : '显示近 3 天' }}</button>

          <div v-for="day in displayedMenus" :key="day.date" class="card">
            <div class="between" style="margin-bottom:4px">
              <div class="hstack">
                <span class="name">{{ day.date.slice(5).replace('-', '/') }} {{ getDayOfWeek(day.date) }}</span>
                <span v-if="day.date === todayDateStr" class="tag p">今天</span>
                <span v-else-if="day.date < todayDateStr" class="tag warn">往日</span>
              </div>
              <button type="button" class="icon-btn" aria-label="更多操作" @click="openDayActionsModal(day)">⋯</button>
            </div>

            <div
              v-for="m in MEAL_CONFIG"
              :key="day.date + '-' + m.key"
              :class="['mini-meal', 'm-' + m.key]"
              @click="onMealTap(day, m.key)"
            >
              <b>{{ m.short }}</b>
              <span class="grow">{{ formatMealDisplay(day[m.key], '、') }}</span>
              <span class="chev">›</span>
            </div>
          </div>
        </template>
      </div>
    </section>
  `
};
