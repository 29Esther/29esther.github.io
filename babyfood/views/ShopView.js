import { computed } from '../core/vue.js';
import { QUICK_NOTE_TAGS } from '../core/constants.js';
import { syncStatus } from '../core/supabase.js';
import { todayDateStr, weeklyMenu } from '../core/sharedState.js';
import { DateRangePicker } from '../components/DateRangePicker.js';
import { FoldCard } from '../components/FoldCard.js';
import { AiErrorBanner } from '../components/AiErrorBanner.js';
import { useConfigStore } from '../stores/useConfigStore.js';
import { useFreezerStore } from '../stores/useFreezerStore.js';
import { useMenuStore } from '../stores/useMenuStore.js';
import { useShopStore } from '../stores/useShopStore.js';

export const ShopView = {
  name: 'ShopView',
  components: { DateRangePicker, FoldCard, AiErrorBanner },
  emits: ['switch-tab'],
  setup() {
    const { babyAgeLabel, aiNote, appendAiNoteTag } = useConfigStore();
    const { freezerStockedSorted, freezerStockedSummary, freezerLowItems } = useFreezerStore();
    const { openRecipeModal, openMenuEditModal } = useMenuStore();
    const {
      shopDraft,
      shopShowPreview,
      shopShowStocked,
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
      weeklyUsageTotalCount,
      weeklyUsageFilters,
      filteredWeeklyUsageGroups,
      setShopStage,
      setShopStartOffset,
      setShopDays,
      setShopNextMonday,
      scheduleShopDraftSave,
      toggleShopItemBought,
      toggleShopItemSkip,
      openShopAddModal,
      cancelAIGeneration,
      generateShoppingDraft,
      saveBoughtItemsToFridge,
      generateMenuFromBought,
      syncPrepMeatsToFridge,
      replanMidweekFromBought,
      startNewShoppingCycle
    } = useShopStore();

    const stages = [
      { n: 1, label: '计划' },
      { n: 2, label: '采购' },
      { n: 3, label: '整理' }
    ];

    const boughtPercent = computed(() =>
      sundayActiveCount.value > 0 ? Math.round((sundayBoughtCount.value / sundayActiveCount.value) * 100) : 0
    );

    const hasActionBar = computed(() =>
      shopDraft.stage === 1 || (shopDraft.stage === 2 && shopDraft.sundayItems.length > 0)
    );

    const onStartDateChange = (val) => {
      shopDraft.startDate = val;
      scheduleShopDraftSave();
    };

    const hasPrepGuide = computed(() =>
      Boolean(
        shopDraft.prepGuide?.fridgeFirst?.length
        || shopDraft.prepGuide?.freezePortions?.length
        || shopDraft.prepGuide?.durableLater?.length
      )
    );

    return {
      QUICK_NOTE_TAGS,
      syncStatus,
      todayDateStr,
      weeklyMenu,
      babyAgeLabel,
      aiNote,
      appendAiNoteTag,
      freezerStockedSorted,
      freezerStockedSummary,
      freezerLowItems,
      openRecipeModal,
      openMenuEditModal,
      shopDraft,
      shopShowPreview,
      shopShowStocked,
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
      boughtPercent,
      sortedMidweekItems,
      midweekBoughtCount,
      midweekActiveCount,
      weeklyUsageTotalCount,
      weeklyUsageFilters,
      filteredWeeklyUsageGroups,
      stages,
      hasActionBar,
      hasPrepGuide,
      setShopStage,
      setShopStartOffset,
      setShopDays,
      setShopNextMonday,
      onStartDateChange,
      toggleShopItemBought,
      toggleShopItemSkip,
      openShopAddModal,
      cancelAIGeneration,
      generateShoppingDraft,
      saveBoughtItemsToFridge,
      generateMenuFromBought,
      syncPrepMeatsToFridge,
      replanMidweekFromBought,
      startNewShoppingCycle
    };
  },
  template: `
    <section :class="{ 'has-bar': hasActionBar }">
      <div class="top">
        <div class="title">
          <span>采买</span>
          <span :class="['sync-dot', syncStatus]" :title="syncStatus"></span>
        </div>
        <span v-if="shopDraft.stage === 1" class="tag p">👶 {{ babyAgeLabel }}</span>
        <button
          v-else-if="shopDraft.stage === 2 && shopDraft.sundayItems.length > 0"
          type="button"
          class="btn btn-t sm"
          @click="openShopAddModal('sunday')"
        >+ 加买</button>
      </div>

      <div class="content">
        <!-- 3-step stepper -->
        <div class="steps">
          <template v-for="(st, idx) in stages" :key="st.n">
            <button
              type="button"
              :class="['step', { on: shopDraft.stage === st.n, ok: shopDraft.stage > st.n }]"
              @click="setShopStage(st.n)"
            >
              <i>{{ shopDraft.stage > st.n ? '✓' : st.n }}</i>
              <span>{{ st.label }}</span>
            </button>
            <span v-if="idx < stages.length - 1" class="step-line"></span>
          </template>
        </div>

        <!-- ========== STAGE 1: PLAN ========== -->
        <template v-if="shopDraft.stage === 1">
          <DateRangePicker
            :start-date="shopDraft.startDate"
            :days="shopDraft.days"
            :min-date="todayDateStr"
            :tomorrow-date="tomorrowDateStr"
            :day-after-tomorrow-date="dayAfterTomorrowDateStr"
            :end-date="shopEndDate"
            @update:start-date="onStartDateChange"
            @update:days="setShopDays"
            @offset="setShopStartOffset"
            @next-monday="setShopNextMonday"
          />

          <!-- Auto-expanded fridge inventory sorted descending by storage days -->
          <div class="card">
            <div class="card-h" style="margin-bottom:6px">
              <span class="name">冰箱库存</span>
              <button type="button" class="link" style="padding:0" @click="$emit('switch-tab', 'fridge')">管理库存 ›</button>
            </div>
            <div v-if="freezerStockedSorted.length > 0" class="stock-list">
              <b class="ok-t">已有免重买（按存放天数）：</b>
              <template v-for="(it, idx) in freezerStockedSorted" :key="it.name">
                <span v-if="idx > 0"> · </span>
                <span>{{ it.name }}<span :class="it.unlimited ? '' : (it.isOld ? 'old' : 'age')">{{ it.suffix }}</span></span>
              </template>
            </div>
            <div v-else class="sub">冰箱暂无库存记录，可在「冰箱」录入常备肉类和主食</div>
            <div v-if="freezerLowItems.length > 0" class="sub warn-t" style="margin-top:8px">
              {{ freezerLowItems.length }} 样告急（{{ freezerLowItems.map(i => i.name).join('、') }}），会自动并入参考单
            </div>
          </div>

          <!-- Extra note -->
          <div class="card">
            <div class="card-h">
              <span class="name">本周备注</span>
              <span class="sub">可选</span>
            </div>
            <div class="field-wrap">
              <textarea
                v-model="aiNote"
                rows="2"
                class="field"
                style="padding-right:36px"
                placeholder="如：最近偏干多安排汤水、想多吃鱼"
              ></textarea>
              <button v-if="aiNote" type="button" class="field-clear" aria-label="清空" @click="aiNote = ''">&times;</button>
            </div>
            <div class="chips" style="margin-top:10px">
              <button
                v-for="tag in QUICK_NOTE_TAGS"
                :key="tag"
                type="button"
                :class="['chip sm', { on: (aiNote || '').includes(tag) }]"
                @click="appendAiNoteTag(tag)"
              >{{ tag }}</button>
            </div>
          </div>

          <AiErrorBanner :error="aiLastError" @dismiss="aiLastError = ''" />
        </template>

        <!-- ========== STAGE 2: IN-STORE CHECKOFF ========== -->
        <template v-else-if="shopDraft.stage === 2">
          <div v-if="shopDraft.sundayItems.length === 0" class="card empty">
            <div class="big">🛒</div>
            <div class="h">还没有参考采买单</div>
            <div class="sub" style="margin:6px 0 18px">先去计划页生成参考单，或直接手动加买</div>
            <button type="button" class="btn btn-p btn-block" @click="setShopStage(1)">去计划荐单</button>
            <button type="button" class="btn btn-g btn-block" style="margin-top:8px" @click="openShopAddModal('sunday')">+ 手动加买</button>
          </div>

          <template v-else>
            <div class="card">
              <div class="between">
                <span class="name">华超采购</span>
                <span class="sub tab-num"><b class="p-t">{{ sundayBoughtCount }}</b> / {{ sundayActiveCount }} 已买</span>
              </div>
              <div class="bar" style="margin-top:10px"><i :style="{ width: boughtPercent + '%' }"></i></div>
            </div>

            <div v-if="shopDraft.roughPreview.length > 0 || shopDraft.seasonSummary || freezerStockedSummary.length > 0" class="card flat">
              <FoldCard
                v-if="shopDraft.roughPreview.length > 0 || shopDraft.seasonSummary"
                v-model="shopShowPreview"
                :title="shopDraft.days + ' 天粗略菜单'"
                inline
              >
                <div class="sub" style="line-height:1.75;display:flex;flex-direction:column;gap:4px">
                  <div v-if="shopDraft.seasonSummary" style="padding-bottom:6px;border-bottom:1px solid var(--line)">
                    {{ shopDraft.seasonSummary }}
                  </div>
                  <div v-for="r in shopDraft.roughPreview" :key="r.date || r.day">
                    <b class="p-t" style="margin-right:6px">{{ r.day }}</b>
                    <span style="color:var(--ink)">{{ r.text }}</span>
                  </div>
                </div>
              </FoldCard>

              <FoldCard
                v-if="freezerStockedSummary.length > 0"
                v-model="shopShowStocked"
                :title="'冰箱已有 ' + freezerStockedSummary.length + ' 样，不用买'"
                inline
                :style="(shopDraft.roughPreview.length > 0 || shopDraft.seasonSummary) ? 'border-top:1px solid var(--line)' : ''"
              >
                <div class="sub" style="line-height:1.65">{{ freezerStockedSummary.join(' · ') }}</div>
              </FoldCard>
            </div>

            <template v-for="grp in sundayShopGroups" :key="grp.key">
              <template v-if="grp.items.length > 0">
                <div class="sec-t">{{ grp.title }}</div>
                <div class="card flat">
                  <div
                    v-for="it in grp.items"
                    :key="it.name"
                    :class="['row', { done: it.status === 'bought', skipped: it.status === 'skipped' }]"
                  >
                    <button type="button" class="ck" aria-label="勾选已买" @click="toggleShopItemBought(it)">✓</button>
                    <div class="grow" style="cursor:pointer" @click="toggleShopItemBought(it)">
                      <div class="name ell">{{ it.name }}</div>
                      <div class="sub ell">{{ it.status === 'skipped' ? '缺货 / 不买' : it.hint }}</div>
                    </div>
                    <button
                      type="button"
                      :class="['text-btn', { p: it.status === 'skipped' }]"
                      @click="toggleShopItemSkip(it)"
                    >{{ it.status === 'skipped' ? '恢复' : '没买' }}</button>
                  </div>
                </div>
              </template>
            </template>

            <AiErrorBanner :error="aiLastError" @dismiss="aiLastError = ''" />
          </template>
        </template>

        <!-- ========== STAGE 3: PREP & MIDWEEK ========== -->
        <template v-else>
          <!-- Prep guide in compact original style, without menu link -->
          <div class="card">
            <div class="card-h" style="margin-bottom:8px">
              <span class="h">回家分装</span>
            </div>
            <div v-if="hasPrepGuide" class="prep-lines">
              <div v-if="shopDraft.prepGuide?.fridgeFirst?.length">
                ❄️ <b>冷藏先吃（Day 1–2）：</b>{{ shopDraft.prepGuide.fridgeFirst.join('、') }}
              </div>
              <div v-if="shopDraft.prepGuide?.freezePortions?.length">
                🧊 <b>分装冷冻（Day 3+）：</b>{{ shopDraft.prepGuide.freezePortions.map(p => p.name + '×' + p.portions + '份').join('、') }}
              </div>
              <div v-if="shopDraft.prepGuide?.durableLater?.length">
                🛡️ <b>后半周开封（Day 4–6）：</b>{{ shopDraft.prepGuide.durableLater.join('、') }}
              </div>
            </div>
            <div v-else class="sub">
              完成第 2 步「存入冰箱并排详单」后，这里会自动生成冷藏与分装指引。
            </div>
            <button
              v-if="shopDraft.prepGuide?.freezePortions?.length"
              type="button"
              :class="['btn btn-block', shopDraft.syncedToFridge ? 'btn-ok' : 'btn-t']"
              style="margin-top:12px"
              :disabled="shopDraft.syncedToFridge"
              @click="syncPrepMeatsToFridge"
            >{{ shopDraft.syncedToFridge ? '已写入冰箱' : '分装的肉写入冰箱' }}</button>
          </div>

          <!-- Mid-week local top-up -->
          <div v-if="shopDraft.midweekItems.length > 0 || shopDraft.days >= 5" class="card">
            <div class="card-h">
              <div>
                <div class="h">周中补货</div>
                <div class="sub">本地超市 · 已买 {{ midweekBoughtCount }}/{{ midweekActiveCount }} · 不买肉</div>
              </div>
            </div>
            <div class="hstack" style="margin-bottom:6px">
              <button
                v-if="midweekBoughtCount > 0"
                type="button"
                class="btn btn-g sm"
                @click="saveBoughtItemsToFridge('midweek')"
              >存冰箱</button>
              <button type="button" class="btn btn-g sm" @click="openShopAddModal('midweek')">+ 加买</button>
            </div>

            <div v-if="shopDraft.midweekItems.length === 0" class="sub" style="background:var(--ok-soft);color:var(--ok-ink);border-radius:12px;padding:10px 12px">
              周日已买齐本周菜果，周中无需补货（临时加买点上方「+ 加买」）
            </div>
            <div v-else>
              <div
                v-for="it in sortedMidweekItems"
                :key="it.name"
                :class="['row', { done: it.status === 'bought', skipped: it.status === 'skipped' }]"
              >
                <button type="button" class="ck" aria-label="勾选已买" @click="toggleShopItemBought(it)">✓</button>
                <div class="grow" style="cursor:pointer" @click="toggleShopItemBought(it)">
                  <div class="name ell">{{ it.name }}</div>
                  <div class="sub ell">{{ it.status === 'skipped' ? '缺货 / 不买' : it.hint }}</div>
                </div>
                <button
                  type="button"
                  :class="['text-btn', { p: it.status === 'skipped' }]"
                  @click="toggleShopItemSkip(it)"
                >{{ it.status === 'skipped' ? '恢复' : '没买' }}</button>
              </div>
            </div>

            <AiErrorBanner class="blk" :error="aiLastError" @dismiss="aiLastError = ''" />

            <div v-if="shopDraft.midweekItems.length > 0 && midweekReplanWindow && weeklyMenu.length > 0" class="hstack" style="margin-top:10px">
              <button
                type="button"
                class="btn btn-g grow"
                :disabled="aiGenerating || midweekBoughtCount === 0"
                @click="replanMidweekFromBought"
              >
                {{ aiGenerating ? ('重排中 ' + aiElapsedSec + 's…') : ('重排后半周（第 ' + midweekReplanWindow.startDayNum + '–' + midweekReplanWindow.endDayNum + ' 天）') }}
              </button>
              <button v-if="aiGenerating" type="button" class="btn btn-g" @click="cancelAIGeneration">取消</button>
            </div>
          </div>

          <!-- Weekly ingredient usage (collapsed by default) -->
          <FoldCard
            v-if="weeklyMenu.length > 0"
            title="本周食材用量"
            :subtitle="weeklyMenu.length + ' 天 · ' + weeklyUsageTotalCount + ' 样'"
          >
            <div class="filters" style="margin-bottom:10px">
              <button
                v-for="f in weeklyUsageFilters"
                :key="f.key"
                type="button"
                :class="['chip sm', { on: usageCatFilter === f.key }]"
                @click="usageCatFilter = f.key"
              >{{ f.label }}</button>
            </div>

            <div v-for="grp in filteredWeeklyUsageGroups" :key="'wu-' + grp.key" style="margin-top:10px">
              <div class="between" style="margin-bottom:4px">
                <span class="sub" style="font-weight:600">{{ grp.icon }} {{ grp.title }}</span>
                <span class="sub small">{{ grp.items.length }} 样</span>
              </div>
              <div v-for="it in grp.items" :key="grp.key + '-' + it.name" class="row" style="flex-direction:column;align-items:flex-start;gap:6px">
                <div class="between" style="width:100%">
                  <span class="name">{{ it.name }}</span>
                  <span :class="['tag', it.count === 1 ? 'ok' : 'warn']">
                    {{ it.count === 1 ? '1 次 · 可全用' : (it.count + ' 次') }}
                  </span>
                </div>
                <div class="chips">
                  <button
                    v-for="(u, ui) in it.usages"
                    :key="ui"
                    type="button"
                    class="chip sm"
                    @click="u.hasRecipe ? openRecipeModal(u.day, u.mealKey) : openMenuEditModal(u.day)"
                  >
                    <b class="p-t">{{ u.when }}</b>
                    <span v-if="u.dish">{{ u.dish }}</span>
                    <span v-else class="mute">查看</span>
                  </button>
                </div>
              </div>
            </div>
          </FoldCard>

          <button type="button" class="text-btn" style="align-self:center" @click="startNewShoppingCycle">
            开启下一周采买
          </button>
        </template>
      </div>

      <!-- Sticky bottom action bar for Stage 1 & Stage 2 -->
      <div v-if="hasActionBar" class="actionbar">
        <div class="actionbar-inner">
          <template v-if="shopDraft.stage === 1">
            <div class="hstack">
              <button type="button" class="btn btn-p grow" :disabled="aiGenerating" @click="generateShoppingDraft">
                {{ aiGenerating ? ('生成中 ' + aiElapsedSec + 's…') : '生成参考单' }}
              </button>
              <button v-if="aiGenerating" type="button" class="btn btn-g" @click="cancelAIGeneration">取消</button>
            </div>
          </template>
          <template v-else-if="shopDraft.stage === 2 && shopDraft.sundayItems.length > 0">
            <button
              type="button"
              class="link"
              style="padding:0;align-self:center"
              :disabled="sundayBoughtCount === 0"
              @click="saveBoughtItemsToFridge('sunday')"
            >只存入冰箱（{{ sundayBoughtCount }} 样）</button>
            <div class="hstack">
              <button
                type="button"
                class="btn btn-p grow"
                :disabled="aiGenerating || sundayBoughtCount === 0"
                @click="generateMenuFromBought"
              >
                {{ aiGenerating ? ('排餐中 ' + aiElapsedSec + 's…') : ('存入冰箱并排 ' + shopDraft.days + ' 天') }}
              </button>
              <button v-if="aiGenerating" type="button" class="btn btn-g" @click="cancelAIGeneration">取消</button>
            </div>
          </template>
        </div>
      </div>
    </section>
  `
};
