import { CATEGORY_NAMES, CATEGORY_ICONS } from '../core/constants.js';
import { BottomSheet } from '../components/BottomSheet.js';
import { useIngredientsStore } from '../stores/useIngredientsStore.js';
import { useFreezerStore } from '../stores/useFreezerStore.js';

export const FreezerAddSheet = {
  name: 'FreezerAddSheet',
  components: { BottomSheet },
  setup() {
    const { ingredients } = useIngredientsStore();
    const {
      freezerAddModal,
      freshRefrigeratedVeggies,
      frozenPantryVeggies,
      isTrackedInFreezer,
      toggleFreezerTrack
    } = useFreezerStore();

    const close = () => { freezerAddModal.show = false; };
    return {
      CATEGORY_NAMES,
      CATEGORY_ICONS,
      ingredients,
      freezerAddModal,
      freshRefrigeratedVeggies,
      frozenPantryVeggies,
      isTrackedInFreezer,
      toggleFreezerTrack,
      close
    };
  },
  template: `
    <BottomSheet :show="freezerAddModal.show" title="加到冰箱" @close="close">
      <div v-if="freshRefrigeratedVeggies.length > 0">
        <div class="lbl">🥬 冷藏鲜菜 / 耐放菜</div>
        <div class="chips">
          <button
            v-for="ing in freshRefrigeratedVeggies"
            :key="ing.id"
            type="button"
            :class="['chip', { on: isTrackedInFreezer(ing.name) }]"
            @click="toggleFreezerTrack(ing.name, 'vegetables', true)"
          >{{ ing.name }}</button>
        </div>
      </div>

      <div v-if="(ingredients.fruits || []).length > 0" class="blk">
        <div class="lbl">🍎 水果</div>
        <div class="chips">
          <button
            v-for="ing in ingredients.fruits"
            :key="ing.id"
            type="button"
            :class="['chip', { on: isTrackedInFreezer(ing.name) }]"
            @click="toggleFreezerTrack(ing.name, 'fruits', true)"
          >{{ ing.name }}</button>
        </div>
      </div>

      <div v-for="cat in ['meats', 'staples']" :key="'fadd-' + cat" class="blk">
        <div class="lbl">{{ CATEGORY_ICONS[cat] }} {{ CATEGORY_NAMES[cat] }}</div>
        <div class="chips">
          <button
            v-for="ing in (ingredients[cat] || [])"
            :key="ing.id"
            type="button"
            :class="['chip', { on: isTrackedInFreezer(ing.name) }]"
            @click="toggleFreezerTrack(ing.name, cat, false)"
          >{{ ing.name }}</button>
        </div>
      </div>

      <div v-if="frozenPantryVeggies.length > 0" class="blk">
        <div class="lbl">❄️ 冷冻常备菜</div>
        <div class="chips">
          <button
            v-for="ing in frozenPantryVeggies"
            :key="ing.id"
            type="button"
            :class="['chip', { on: isTrackedInFreezer(ing.name) }]"
            @click="toggleFreezerTrack(ing.name, 'vegetables', false)"
          >{{ ing.name }}</button>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-p grow" @click="close">完成</button>
      </template>
    </BottomSheet>
  `
};
