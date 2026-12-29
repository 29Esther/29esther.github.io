import { MEAL_CONFIG } from '../core/constants.js';
import { getDayOfWeek } from '../core/date.js';
import { BottomSheet } from '../components/BottomSheet.js';
import { InlineIngPicker } from '../components/InlineIngPicker.js';
import { useIngredientsStore } from '../stores/useIngredientsStore.js';
import { useMenuStore } from '../stores/useMenuStore.js';

export const MenuEditSheet = {
  name: 'MenuEditSheet',
  components: { BottomSheet, InlineIngPicker },
  setup() {
    const { ingredients } = useIngredientsStore();
    const {
      menuEditModal,
      menuSwapDayOptions,
      allEditPickersExpanded,
      toggleAllEditPickers,
      refreshSingleEditMealRecipe,
      swapMenuEditLunchDinner,
      toggleMenuEditIngredient,
      confirmSwapMenuDays,
      saveMenuEditModal
    } = useMenuStore();

    const close = () => {
      if (!menuEditModal.saving) menuEditModal.show = false;
    };
    const toggleMealPicker = (key) => {
      menuEditModal.openMeals[key] = !menuEditModal.openMeals[key];
    };

    return {
      MEAL_CONFIG,
      ingredients,
      menuEditModal,
      menuSwapDayOptions,
      allEditPickersExpanded,
      toggleAllEditPickers,
      toggleMealPicker,
      refreshSingleEditMealRecipe,
      swapMenuEditLunchDinner,
      toggleMenuEditIngredient,
      confirmSwapMenuDays,
      saveMenuEditModal,
      getDayOfWeek,
      close
    };
  },
  template: `
    <BottomSheet
      :show="menuEditModal.show"
      :title="menuEditModal.date ? ('编辑 ' + menuEditModal.date.slice(5).replace('-', '/') + ' ' + getDayOfWeek(menuEditModal.date)) : '编辑排餐'"
      sticky-footer
      @close="close"
    >
      <div class="hstack">
        <button type="button" class="btn btn-g sm" @click="swapMenuEditLunchDinner">午晚对调</button>
        <template v-if="menuSwapDayOptions.length > 0">
          <select v-model="menuEditModal.swapTargetDate" class="sel grow">
            <option value="">和某天对调</option>
            <option v-for="d in menuSwapDayOptions" :key="d.date" :value="d.date">
              {{ d.date.slice(5) }} {{ getDayOfWeek(d.date) }}
            </option>
          </select>
          <button type="button" class="btn btn-p sm" :disabled="!menuEditModal.swapTargetDate" @click="confirmSwapMenuDays">对调</button>
        </template>
      </div>

      <div class="between" style="margin-top:10px">
        <span class="sub">点「+ 食材」在当前页展开勾选</span>
        <button type="button" class="link" style="padding:2px 0" @click="toggleAllEditPickers">
          {{ allEditPickersExpanded ? '全部收起' : '全部展开' }}
        </button>
      </div>

      <div
        v-for="meal in MEAL_CONFIG"
        :key="'medit-' + meal.key"
        :class="['meal-box blk', 'm-' + meal.key]"
      >
        <div class="between" style="margin-bottom:8px">
          <span class="name mc">{{ meal.icon }} {{ meal.label }}</span>
          <button
            type="button"
            class="text-btn small"
            style="padding:4px 0;color:var(--mc)"
            :disabled="menuEditModal.meals[meal.key].length === 0 || Boolean(menuEditModal.refreshingMeal) || menuEditModal.saving"
            @click="refreshSingleEditMealRecipe(meal.key)"
          >
            {{ menuEditModal.refreshingMeal === meal.key ? '生成中…' : (meal.key === 'fruit' ? 'AI 写贴士' : 'AI 写做法') }}
          </button>
        </div>

        <div class="chips">
          <span
            v-for="ing in menuEditModal.meals[meal.key]"
            :key="ing.id"
            class="chip sm sel-chip"
          >
            <span>{{ ing.name }}</span>
            <button type="button" class="x" aria-label="移除" @click="toggleMenuEditIngredient(meal.key, ing)">&times;</button>
          </span>
          <button type="button" class="pk-toggle" @click="toggleMealPicker(meal.key)">
            {{ menuEditModal.openMeals[meal.key] ? '收起' : '+ 食材' }}
          </button>
        </div>

        <InlineIngPicker
          :open="menuEditModal.openMeals[meal.key]"
          :categories="meal.key === 'fruit' ? ['fruits'] : ['meats', 'vegetables', 'staples']"
          :ingredients-map="ingredients"
          :selected-list="menuEditModal.meals[meal.key]"
          @toggle="toggleMenuEditIngredient(meal.key, $event)"
        />

        <template v-if="meal.key === 'fruit'">
          <input
            v-model="menuEditModal.dishes.fruit"
            type="text"
            class="field"
            style="margin-top:8px"
            placeholder="切配贴士（可选）"
          >
        </template>
        <template v-else>
          <input
            v-model="menuEditModal.dishes[meal.key]"
            type="text"
            class="field"
            style="margin-top:8px;font-weight:600"
            placeholder="菜名（可选）"
          >
          <textarea
            v-model="menuEditModal.methods[meal.key]"
            rows="2"
            class="field"
            style="margin-top:6px"
            placeholder="做法（可选）"
          ></textarea>
        </template>
      </div>

      <div class="between blk">
        <span>改食材后用 AI 更新做法</span>
        <button
          type="button"
          role="switch"
          :aria-checked="menuEditModal.autoRefreshRecipes"
          :class="['sw', { on: menuEditModal.autoRefreshRecipes }]"
          @click="menuEditModal.autoRefreshRecipes = !menuEditModal.autoRefreshRecipes"
        ></button>
      </div>

      <template #footer>
        <button type="button" class="btn btn-g" :disabled="menuEditModal.saving" @click="close">取消</button>
        <button type="button" class="btn btn-p grow" :disabled="menuEditModal.saving" @click="saveMenuEditModal">
          {{ menuEditModal.saving ? '保存中…' : '保存' }}
        </button>
      </template>
    </BottomSheet>
  `
};
