import { todayDateStr } from '../core/sharedState.js';
import { BottomSheet } from '../components/BottomSheet.js';
import { DateRangePicker } from '../components/DateRangePicker.js';
import { AiErrorBanner } from '../components/AiErrorBanner.js';
import { useConfigStore } from '../stores/useConfigStore.js';
import { useFreezerStore } from '../stores/useFreezerStore.js';
import { useShopStore } from '../stores/useShopStore.js';

export const FridgePlanSheet = {
  name: 'FridgePlanSheet',
  components: { BottomSheet, DateRangePicker, AiErrorBanner },
  setup() {
    const { aiNote } = useConfigStore();
    const { fridgePlanModal, fridgeStockCounts } = useFreezerStore();
    const {
      shopDraft,
      tomorrowDateStr,
      dayAfterTomorrowDateStr,
      shopEndDate,
      aiGenerating,
      aiElapsedSec,
      aiLastError,
      setShopStartOffset,
      setShopDays,
      setShopNextMonday,
      scheduleShopDraftSave,
      generateMenuFromFridge,
      cancelAIGeneration
    } = useShopStore();

    const close = () => { fridgePlanModal.show = false; };
    const onDateChange = (val) => {
      shopDraft.startDate = val;
      scheduleShopDraftSave();
    };

    return {
      todayDateStr,
      aiNote,
      fridgePlanModal,
      fridgeStockCounts,
      shopDraft,
      tomorrowDateStr,
      dayAfterTomorrowDateStr,
      shopEndDate,
      aiGenerating,
      aiElapsedSec,
      aiLastError,
      setShopStartOffset,
      setShopDays,
      setShopNextMonday,
      onDateChange,
      generateMenuFromFridge,
      cancelAIGeneration,
      close
    };
  },
  template: `
    <BottomSheet
      :show="fridgePlanModal.show"
      title="按库存排餐"
      :subtitle="'可用：肉 ' + fridgeStockCounts.meats + ' · 菜 ' + fridgeStockCounts.vegs + ' · 果 ' + fridgeStockCounts.fruits + ' · 主食 ' + fridgeStockCounts.staples"
      @close="close"
    >
      <DateRangePicker
        flat
        :start-date="shopDraft.startDate"
        :days="shopDraft.days"
        :min-date="todayDateStr"
        :tomorrow-date="tomorrowDateStr"
        :day-after-tomorrow-date="dayAfterTomorrowDateStr"
        :end-date="shopEndDate"
        @update:start-date="onDateChange"
        @update:days="setShopDays"
        @offset="setShopStartOffset"
        @next-monday="setShopNextMonday"
      />

      <div class="field-wrap blk">
        <textarea
          v-model="aiNote"
          rows="2"
          class="field"
          style="padding-right:36px"
          placeholder="备注（可选）：如优先吃放久的菜、多汤水"
        ></textarea>
        <button v-if="aiNote" type="button" class="field-clear" aria-label="清空" @click="aiNote = ''">&times;</button>
      </div>

      <AiErrorBanner class="blk" :error="aiLastError" @dismiss="aiLastError = ''" />

      <template #footer>
        <button type="button" class="btn btn-p grow" :disabled="aiGenerating" @click="generateMenuFromFridge">
          {{ aiGenerating ? ('生成中 ' + aiElapsedSec + 's…') : ('排 ' + shopDraft.days + ' 天菜单') }}
        </button>
        <button v-if="aiGenerating" type="button" class="btn btn-g" @click="cancelAIGeneration">取消</button>
      </template>
    </BottomSheet>
  `
};
