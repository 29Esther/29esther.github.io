import {
  MEAL_CONFIG,
  FEEDBACK_OPTIONS,
  RATING_EMOJI_MAP,
  CATEGORY_ICONS,
  CATEGORY_NAMES
} from '../core/constants.js';
import { getDayOfWeek, openNativeDatePicker } from '../core/date.js';
import { syncStatus } from '../core/supabase.js';
import { todayDateStr, recordSubTab } from '../core/sharedState.js';
import { SegmentedControl } from '../components/SegmentedControl.js';
import { InlineIngPicker } from '../components/InlineIngPicker.js';
import { useIngredientsStore } from '../stores/useIngredientsStore.js';
import { useFreezerStore } from '../stores/useFreezerStore.js';
import { useRecordStore } from '../stores/useRecordStore.js';

export const RecordView = {
  name: 'RecordView',
  components: { SegmentedControl, InlineIngPicker },
  emits: ['sub-tab'],
  setup(props, { emit }) {
    const { ingredients } = useIngredientsStore();
    const { freezerList, autoDeductFreezer } = useFreezerStore();
    const record = useRecordStore();

    const subOptions = [
      { value: 'check', label: '打卡' },
      { value: 'trend', label: '趋势' }
    ];

    const onSubChange = (val) => emit('sub-tab', val);
    const togglePicker = (mealKey) => {
      record.openMealPicker[mealKey] = !record.openMealPicker[mealKey];
    };

    return {
      MEAL_CONFIG,
      FEEDBACK_OPTIONS,
      RATING_EMOJI_MAP,
      CATEGORY_ICONS,
      CATEGORY_NAMES,
      syncStatus,
      todayDateStr,
      recordSubTab,
      subOptions,
      onSubChange,
      togglePicker,
      ingredients,
      freezerList,
      autoDeductFreezer,
      getDayOfWeek,
      openNativeDatePicker,
      ...record
    };
  },
  template: `
    <section :class="{ 'has-bar': recordSubTab === 'check' }">
      <div class="top">
        <div class="title">
          <span>记录</span>
          <span :class="['sync-dot', syncStatus]" :title="syncStatus"></span>
        </div>
      </div>

      <div class="content">
        <SegmentedControl :model-value="recordSubTab" :options="subOptions" @update:model-value="onSubChange" />

        <!-- ========== SUB TAB 1: DAILY CHECK-IN ========== -->
        <template v-if="recordSubTab === 'check'">
          <div class="between" style="padding:2px">
            <input
              v-model="recordForm.date"
              type="date"
              class="date-input"
              @change="loadRecordByDate()"
              @click="openNativeDatePicker($event)"
            >
            <button type="button" class="link" @click="importFromMenu()">导入菜单</button>
          </div>

          <div
            v-for="meal in MEAL_CONFIG"
            :key="meal.key"
            :class="['card meal-card', 'm-' + meal.key]"
          >
            <div class="card-h">
              <span class="hstack">
                <span style="font-size:20px">{{ meal.icon }}</span>
                <span class="h mc">{{ meal.label }}</span>
              </span>
              <button
                v-if="hasMealChanged(meal.key)"
                type="button"
                class="btn btn-p xs"
                @click="saveSingleMeal(meal.key)"
              >保存</button>
              <span v-else-if="recordForm[meal.key].length > 0" class="saved">已保存 ✓</span>
            </div>

            <!-- Selected ingredient chips (tap chip to cycle rating) -->
            <div class="chips">
              <span
                v-for="ing in recordForm[meal.key]"
                :key="ing.id"
                :class="['chip', getItemRatingClass(meal.key, ing.name)]"
                style="cursor:pointer"
                @click="cycleItemRating(meal.key, ing.name)"
              >
                <span v-if="getEffectiveItemRating(meal.key, ing.name)">
                  {{ RATING_EMOJI_MAP[getEffectiveItemRating(meal.key, ing.name)] }}
                </span>
                <span>{{ ing.name }}</span>
                <button
                  type="button"
                  class="x"
                  aria-label="移除"
                  @click.stop="toggleRecordIngredient(meal.key, ing)"
                >&times;</button>
              </span>
              <button type="button" class="pk-toggle" @click="togglePicker(meal.key)">
                {{ openMealPicker[meal.key] ? '收起' : '+ 食材' }}
              </button>
            </div>

            <InlineIngPicker
              :open="openMealPicker[meal.key]"
              :categories="meal.key === 'fruit' ? ['fruits'] : ['vegetables', 'staples', 'meats']"
              :ingredients-map="ingredients"
              :selected-list="recordForm[meal.key]"
              @toggle="toggleRecordIngredient(meal.key, $event)"
            />

            <!-- Meal feedback buttons -->
            <div class="rate" style="margin-top:12px">
              <button
                v-for="opt in FEEDBACK_OPTIONS"
                :key="opt.value"
                type="button"
                :disabled="recordForm[meal.key].length === 0"
                :class="{ on: recordFeedback[meal.key].rating === opt.value }"
                @click="toggleMealRating(meal.key, opt.value)"
              >{{ opt.emoji }} {{ opt.label }}</button>
            </div>

            <!-- Optional note -->
            <div v-if="openNoteMeal[meal.key] || recordFeedback[meal.key].note" style="margin-top:10px">
              <input
                v-model="recordFeedback[meal.key].note"
                type="text"
                class="field"
                style="font-size:14px;padding:9px 12px"
                :disabled="recordForm[meal.key].length === 0"
                placeholder="备注（做法 / 进食情况）"
              >
            </div>
            <button
              v-else-if="recordForm[meal.key].length > 0"
              type="button"
              class="link"
              style="margin-top:4px;padding-bottom:0"
              @click="openNoteMeal[meal.key] = true"
            >+ 备注</button>
          </div>
        </template>

        <!-- ========== SUB TAB 2: TRENDS & HISTORY ========== -->
        <template v-else>
          <!-- Frequency leaderboard -->
          <div class="card">
            <div class="card-h">
              <span class="h">吃得最多</span>
              <select v-model="statsRange" class="sel" @change="loadStats">
                <option value="week">本周</option>
                <option value="month">本月</option>
                <option value="year">今年</option>
              </select>
            </div>
            <div v-if="visibleStats.length === 0 && !statsLoading" class="sub" style="text-align:center;padding:20px 0">暂无数据</div>
            <div v-for="stat in visibleStats" :key="stat.name" class="freq">
              <span class="n">{{ stat.name }}</span>
              <div class="bar"><i :style="{ width: Math.max(Math.round((stat.count / maxStatCount) * 100), 6) + '%' }"></i></div>
              <span class="c">{{ stat.count }}次</span>
            </div>
            <button
              v-if="hasMoreStats"
              type="button"
              class="link"
              style="display:block;margin:6px auto 0"
              @click="showMoreStats"
            >更多</button>
          </div>

          <!-- Neglected 14 days -->
          <div class="card">
            <div class="card-h">
              <span class="h">两周没吃过</span>
              <span v-if="neglectedLoaded" class="tag warn">{{ neglectedTotalCount }} 种</span>
            </div>
            <div v-if="neglectedLoaded && neglectedTotalCount === 0" class="sub" style="text-align:center;padding:12px 0">
              近两周食材库全部轮换过一遍啦
            </div>
            <div v-else-if="neglectedLoaded">
              <div
                v-for="(items, cat) in neglectedByCategory"
                :key="cat"
                class="kv"
                style="align-items:flex-start"
              >
                <span style="width:24px" :title="CATEGORY_NAMES[cat]">{{ CATEGORY_ICONS[cat] }}</span>
                <div class="chips grow">
                  <span v-for="ing in items" :key="ing.id" class="chip sm">{{ ing.name }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Ingredient preference trend chart (placed ABOVE history!) -->
          <div class="card">
            <div class="card-h">
              <span class="h">喜好趋势</span>
              <select
                v-model="trendIngredient"
                class="sel"
                style="max-width:165px"
                @change="selectedTrendIdx = -1"
              >
                <option value="" disabled>选择食材</option>
                <option v-for="opt in trendIngredientOptions" :key="opt.name" :value="opt.name">
                  {{ opt.name }}{{ opt.count > 0 ? (' (' + opt.count + '次)') : '' }}
                </option>
              </select>
            </div>

            <div v-if="trendChartPoints.length === 0" class="sub" style="text-align:center;padding:20px 0">
              该食材暂无喜好记录，打卡时轻点食材可标记 😋 / 😐 / 🙅
            </div>
            <template v-else>
              <div class="between sub small">
                <span>近 {{ trendChartPoints.length }} 次</span>
                <span>
                  <b class="ok-t">😋 {{ trendSummary.like }}</b> ·
                  <b class="warn-t">😐 {{ trendSummary.ok }}</b> ·
                  <b class="danger-t">🙅 {{ trendSummary.dislike }}</b>
                </span>
              </div>
              <svg viewBox="0 0 320 132" style="width:100%;height:140px;margin-top:4px;overflow:visible">
                <line x1="36" y1="22" x2="306" y2="22" stroke="#eef0f2" stroke-dasharray="3 3"/>
                <line x1="36" y1="60" x2="306" y2="60" stroke="#eef0f2" stroke-dasharray="3 3"/>
                <line x1="36" y1="98" x2="306" y2="98" stroke="#eef0f2" stroke-dasharray="3 3"/>
                <text x="16" y="26" text-anchor="middle" font-size="13">😋</text>
                <text x="16" y="64" text-anchor="middle" font-size="13">😐</text>
                <text x="16" y="102" text-anchor="middle" font-size="13">🙅</text>
                <polyline
                  v-if="trendChartPoints.length > 1"
                  :points="trendPolylinePoints"
                  fill="none"
                  stroke="#14b8a6"
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <g
                  v-for="(pt, idx) in trendChartPoints"
                  :key="idx"
                  style="cursor:pointer"
                  @click="selectedTrendIdx = idx"
                >
                  <circle
                    v-if="(selectedTrendIdx >= 0 ? selectedTrendIdx : trendChartPoints.length - 1) === idx"
                    :cx="pt.x"
                    :cy="pt.y"
                    r="9"
                    :fill="pt.color"
                    opacity="0.2"
                  />
                  <circle :cx="pt.x" :cy="pt.y" r="5" :fill="pt.color" stroke="#ffffff" stroke-width="2"/>
                </g>
                <text
                  v-for="lbl in trendXLabels"
                  :key="lbl.idx"
                  :x="lbl.x"
                  y="124"
                  text-anchor="middle"
                  font-size="10"
                  fill="#9ca3af"
                >{{ lbl.text }}</text>
              </svg>
              <div
                v-if="selectedTrendPoint"
                class="between"
                style="background:#f6f7f9;border-radius:10px;padding:8px 12px;font-size:14px"
              >
                <b style="flex-shrink:0">{{ selectedTrendPoint.date.slice(5) }} {{ selectedTrendPoint.mealLabel }}</b>
                <span class="sub ell">
                  {{ selectedTrendPoint.emoji }} {{ selectedTrendPoint.ratingLabel }}
                  <span v-if="selectedTrendPoint.note"> · {{ selectedTrendPoint.note }}</span>
                </span>
              </div>
            </template>
          </div>

          <!-- History records -->
          <div class="sec-t">历史</div>
          <div v-if="historyRecords.length === 0 && !historyLoading" class="sub" style="text-align:center;padding:24px 0">暂无记录</div>
          <div v-else class="card flat">
            <div
              v-for="record in historyRecords"
              :key="record.id"
              class="row tap"
              style="display:block"
              @click="editHistoryRecord(record)"
            >
              <div class="between">
                <div class="hstack">
                  <span class="name">{{ record.date }}</span>
                  <span class="tag">{{ getDayOfWeek(record.date) }}</span>
                </div>
                <span class="hstack">
                  <span class="link small" style="padding:0">编辑</span>
                  <button type="button" class="text-btn" style="padding:0 4px" aria-label="删除记录" @click.stop="deleteRecord(record)">&times;</button>
                </span>
              </div>
              <div class="hist-meal">
                <template v-for="m in MEAL_CONFIG" :key="m.key">
                  <b :class="'m-' + m.key">{{ m.short }}</b>
                  <span v-if="record[m.field] || getHistoryFeedback(record.date, m.key)">
                    <span v-if="getHistoryFeedback(record.date, m.key)?.emoji" style="margin-right:4px">{{ getHistoryFeedback(record.date, m.key).emoji }}</span>
                    <span>{{ formatHistoryMealWithItems(record.date, m.key, record[m.field]) || '-' }}</span>
                    <span v-if="getHistoryFeedback(record.date, m.key)?.note" class="sub">（{{ getHistoryFeedback(record.date, m.key).note }}）</span>
                  </span>
                  <span v-else class="mute">未录入</span>
                </template>
              </div>
            </div>
          </div>

          <button
            v-if="hasMoreHistory"
            type="button"
            class="btn btn-g"
            style="align-self:center"
            :disabled="historyLoading"
            @click="loadMoreHistory"
          >{{ historyLoading ? '加载中…' : '更多' }}</button>
        </template>
      </div>

      <!-- Sticky bottom bar on check-in sub-tab -->
      <div v-if="recordSubTab === 'check'" class="actionbar">
        <div class="actionbar-inner">
          <div v-if="freezerList.length > 0" class="between" style="padding:0 2px">
            <span class="sub">扣减冰箱库存</span>
            <button
              type="button"
              role="switch"
              :aria-checked="autoDeductFreezer"
              :class="['sw', { on: autoDeductFreezer }]"
              @click="autoDeductFreezer = !autoDeductFreezer"
            ></button>
          </div>
          <button type="button" class="btn btn-p btn-block" @click="saveRecord">
            保存{{ recordForm.date === todayDateStr ? '今日' : (recordForm.date.slice(5).replace('-', '/') + ' ') }}全天
          </button>
        </div>
      </div>
    </section>
  `
};
