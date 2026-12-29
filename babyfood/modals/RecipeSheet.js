import { getDayOfWeek } from '../core/date.js';
import { BottomSheet } from '../components/BottomSheet.js';
import { useMenuStore } from '../stores/useMenuStore.js';

export const RecipeSheet = {
  name: 'RecipeSheet',
  components: { BottomSheet },
  setup() {
    const { recipeModal, editDayFromRecipeModal } = useMenuStore();
    const close = () => { recipeModal.show = false; };
    return { recipeModal, getDayOfWeek, editDayFromRecipeModal, close };
  },
  template: `
    <BottomSheet
      :show="recipeModal.show"
      :title="recipeModal.dish || (recipeModal.mealLabel + '推荐做法')"
      :subtitle="recipeModal.date ? (recipeModal.date.slice(5) + ' ' + getDayOfWeek(recipeModal.date) + ' · ' + recipeModal.mealIcon + ' ' + recipeModal.mealLabel) : ''"
      subtitle-first
      :sheet-class="recipeModal.mealKey ? ('m-' + recipeModal.mealKey) : ''"
      subtitle-class="mc"
      @close="close"
    >
      <div v-if="recipeModal.ingredients.length" class="chips">
        <span v-for="ing in recipeModal.ingredients" :key="ing" class="chip sm">{{ ing }}</span>
      </div>
      <div v-if="recipeModal.method && recipeModal.method !== recipeModal.dish" style="margin-top:16px;line-height:1.85;font-size:15px;color:#374151;white-space:pre-line">
        {{ recipeModal.method }}
      </div>
      <div v-else-if="recipeModal.dish" style="margin-top:14px;line-height:1.75;font-size:15px;color:#374151">
        {{ recipeModal.dish }}
      </div>
      <template #footer>
        <button type="button" class="btn btn-g grow" @click="editDayFromRecipeModal">编辑</button>
        <button type="button" class="btn btn-p grow" @click="close">知道了</button>
      </template>
    </BottomSheet>
  `
};
