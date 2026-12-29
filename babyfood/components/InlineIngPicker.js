import { CATEGORY_NAMES, CATEGORY_ICONS } from '../core/constants.js';

export const InlineIngPicker = {
  name: 'InlineIngPicker',
  props: {
    open: { type: Boolean, default: false },
    categories: { type: Array, required: true },
    ingredientsMap: { type: Object, required: true },
    selectedList: { type: Array, required: true }
  },
  emits: ['toggle'],
  setup(props) {
    const isSelected = (id) => (props.selectedList || []).some(i => i.id === id);
    return { CATEGORY_NAMES, CATEGORY_ICONS, isSelected };
  },
  template: `
    <div v-show="open" class="picker">
      <div v-for="catKey in categories" :key="catKey">
        <div class="pk-t">{{ CATEGORY_ICONS[catKey] }} {{ CATEGORY_NAMES[catKey] }}</div>
        <div class="chips">
          <button
            v-for="ing in (ingredientsMap[catKey] || [])"
            :key="ing.id"
            type="button"
            :class="['chip sm pk', { on: isSelected(ing.id) }]"
            @click="$emit('toggle', ing)"
          >{{ ing.name }}</button>
        </div>
      </div>
    </div>
  `
};
