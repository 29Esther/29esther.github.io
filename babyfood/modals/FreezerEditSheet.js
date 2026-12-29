import { computed } from '../core/vue.js';
import { openNativeDatePicker } from '../core/date.js';
import { BottomSheet } from '../components/BottomSheet.js';
import { SegmentedControl } from '../components/SegmentedControl.js';
import { StepperInput } from '../components/StepperInput.js';
import { useFreezerStore } from '../stores/useFreezerStore.js';

export const FreezerEditSheet = {
  name: 'FreezerEditSheet',
  components: { BottomSheet, SegmentedControl, StepperInput },
  setup() {
    const {
      freezerEditModal,
      freezerEditTotalQty,
      addFreezerEditBatch,
      removeFreezerEditBatch,
      saveFreezerEditModal,
      removeFreezerItem
    } = useFreezerStore();

    const modeOptions = [
      { value: 'fresh', label: '鲜货' },
      { value: 'count', label: '按份' },
      { value: 'unl', label: '常备' }
    ];

    const currentMode = computed({
      get() {
        if (freezerEditModal.freshStock) return 'fresh';
        if (freezerEditModal.unlimited) return 'unl';
        return 'count';
      },
      set(val) {
        freezerEditModal.freshStock = val === 'fresh';
        freezerEditModal.unlimited = val === 'unl';
      }
    });

    const close = () => { freezerEditModal.show = false; };

    return {
      freezerEditModal,
      freezerEditTotalQty,
      modeOptions,
      currentMode,
      addFreezerEditBatch,
      removeFreezerEditBatch,
      saveFreezerEditModal,
      removeFreezerItem,
      openNativeDatePicker,
      close
    };
  },
  template: `
    <BottomSheet :show="freezerEditModal.show" :title="freezerEditModal.name" @close="close">
      <SegmentedControl v-model="currentMode" :options="modeOptions" />

      <div v-if="currentMode === 'fresh'" class="blk">
        <div class="kv">
          <span class="k">购买日期</span>
          <input
            v-model="freezerEditModal.stockedAt"
            type="date"
            class="date-input"
            @click="openNativeDatePicker($event)"
          >
        </div>
        <div class="sub">吃完可在列表点「吃完了」划掉；若分装冷冻，切到「按份」即可。</div>
      </div>

      <div v-else-if="currentMode === 'count'" class="blk">
        <div class="card flat" style="background:#f6f7f9">
          <div class="kv">
            <span>告急线（≤ 几份）</span>
            <StepperInput v-model="freezerEditModal.threshold" :min="0" :max="15" white />
          </div>
          <div class="kv">
            <span>补货量</span>
            <StepperInput v-model="freezerEditModal.batchSize" :min="1" :max="20" white />
          </div>
        </div>

        <div v-if="freezerEditModal.freshBoughtAt" class="between blk" style="background:var(--sky-soft);border-radius:12px;padding:8px 12px">
          <span class="small" style="color:var(--sky);font-weight:600">
            {{ freezerEditModal.freshBoughtAt.slice(5).replace('-', '/') }} 新买，待分装
          </span>
          <button type="button" class="text-btn small" style="color:var(--sky)" @click="freezerEditModal.freshBoughtAt = ''">清除</button>
        </div>

        <div class="between blk">
          <div>
            <div class="name">分批 · 共 {{ freezerEditTotalQty }} 份</div>
            <div class="sub">先扣最早批次</div>
          </div>
          <button type="button" class="btn btn-g sm" @click="addFreezerEditBatch">+ 批次</button>
        </div>

        <div v-if="freezerEditModal.batches.length === 0" class="sub" style="text-align:center;padding:16px 0">
          当前 0 份，点「+ 批次」补录
        </div>
        <div v-else style="margin-top:6px">
          <div v-for="(b, idx) in freezerEditModal.batches" :key="b.uid" class="row">
            <span v-if="idx === 0 && freezerEditModal.batches.length > 1" class="tag warn">先吃</span>
            <input
              v-model="b.date"
              type="date"
              class="date-input"
              style="height:34px;padding:0 8px;font-size:13px"
              @click="openNativeDatePicker($event)"
            >
            <span class="grow"></span>
            <StepperInput v-model="b.qty" :min="0" :max="30" compact />
            <button type="button" class="text-btn" aria-label="删除批次" @click="removeFreezerEditBatch(idx)">&times;</button>
          </div>
        </div>
      </div>

      <div v-else class="blk sub" style="line-height:1.6">
        不扣减、不报警，采买单自动免重买；快见底时在列表里点一下切为「快没了」。
      </div>

      <template #footer>
        <button type="button" class="btn btn-d" @click="removeFreezerItem(freezerEditModal.name)">移出冰箱</button>
        <button type="button" class="btn btn-p grow" @click="saveFreezerEditModal">保存</button>
      </template>
    </BottomSheet>
  `
};
