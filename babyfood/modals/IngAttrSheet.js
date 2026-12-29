import { CHANNEL_OPTIONS, STORAGE_OPTIONS } from '../core/constants.js';
import { BottomSheet } from '../components/BottomSheet.js';
import { useIngredientsStore } from '../stores/useIngredientsStore.js';

export const IngAttrSheet = {
  name: 'IngAttrSheet',
  components: { BottomSheet },
  setup() {
    const { ingAttrModal, saveIngAttrModal, removeIngredient } = useIngredientsStore();
    const close = () => { ingAttrModal.show = false; };
    const onDelete = () => {
      if (ingAttrModal.id) removeIngredient(ingAttrModal.id, ingAttrModal.category);
    };
    return { CHANNEL_OPTIONS, STORAGE_OPTIONS, ingAttrModal, saveIngAttrModal, onDelete, close };
  },
  template: `
    <BottomSheet :show="ingAttrModal.show" :title="ingAttrModal.name" @close="close">
      <div class="lbl">购买渠道</div>
      <div>
        <button
          v-for="opt in CHANNEL_OPTIONS"
          :key="opt.value"
          type="button"
          :class="['opt', { on: ingAttrModal.channel === opt.value }]"
          @click="ingAttrModal.channel = opt.value"
        >
          <span class="radio"></span>
          <div>
            <div class="name">{{ opt.label }}</div>
            <div class="sub">{{ opt.desc }}</div>
          </div>
        </button>
      </div>

      <div class="lbl blk">储存节奏</div>
      <div>
        <button
          v-for="opt in STORAGE_OPTIONS"
          :key="opt.value"
          type="button"
          :class="['opt', { on: ingAttrModal.storage === opt.value }]"
          @click="ingAttrModal.storage = opt.value"
        >
          <span class="radio"></span>
          <div>
            <div class="name">{{ opt.label }}</div>
            <div class="sub">{{ opt.desc }}</div>
          </div>
        </button>
      </div>

      <template #footer>
        <button type="button" class="btn btn-d" @click="onDelete">删除</button>
        <button type="button" class="btn btn-p grow" @click="saveIngAttrModal">保存</button>
      </template>
    </BottomSheet>
  `
};
