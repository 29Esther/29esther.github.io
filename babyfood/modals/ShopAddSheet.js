import { CATEGORY_NAMES, CATEGORY_ICONS } from '../core/constants.js';
import { BottomSheet } from '../components/BottomSheet.js';
import { useIngredientsStore } from '../stores/useIngredientsStore.js';
import { useShopStore } from '../stores/useShopStore.js';

export const ShopAddSheet = {
  name: 'ShopAddSheet',
  components: { BottomSheet },
  setup() {
    const { ingredients } = useIngredientsStore();
    const { shopAddModal, isShopItemInList, addShopExtraItem } = useShopStore();
    const close = () => { shopAddModal.show = false; };
    return { CATEGORY_NAMES, CATEGORY_ICONS, ingredients, shopAddModal, isShopItemInList, addShopExtraItem, close };
  },
  template: `
    <BottomSheet
      :show="shopAddModal.show"
      :title="shopAddModal.target === 'midweek' ? '周中临时加买' : '临时加买'"
      @close="close"
    >
      <div
        v-for="(cat, idx) in (shopAddModal.target === 'midweek' ? ['vegetables', 'fruits'] : ['meats', 'vegetables', 'fruits', 'staples'])"
        :key="'sadd-' + cat"
        :class="idx > 0 ? 'blk' : ''"
      >
        <div class="lbl">{{ CATEGORY_ICONS[cat] }} {{ CATEGORY_NAMES[cat] }}</div>
        <div class="chips">
          <button
            v-for="ing in (ingredients[cat] || [])"
            :key="ing.id"
            type="button"
            :class="['chip', { on: isShopItemInList(ing.name, shopAddModal.target) }]"
            @click="addShopExtraItem(ing, cat)"
          >{{ ing.name }}</button>
        </div>
      </div>
      <template #footer>
        <button type="button" class="btn btn-p grow" @click="close">完成</button>
      </template>
    </BottomSheet>
  `
};
