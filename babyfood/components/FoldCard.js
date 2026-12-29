import { ref, watch } from '../core/vue.js';

export const FoldCard = {
  name: 'FoldCard',
  props: {
    title: { type: String, required: true },
    subtitle: { type: String, default: '' },
    modelValue: { type: Boolean, default: undefined },
    defaultOpen: { type: Boolean, default: false },
    inline: { type: Boolean, default: false }
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const innerOpen = ref(props.modelValue !== undefined ? props.modelValue : props.defaultOpen);
    watch(() => props.modelValue, (v) => {
      if (v !== undefined) innerOpen.value = v;
    });
    const toggle = () => {
      const next = !innerOpen.value;
      innerOpen.value = next;
      emit('update:modelValue', next);
    };
    return { innerOpen, toggle };
  },
  template: `
    <div :class="[inline ? 'fold' : 'card fold', { open: innerOpen }]" :style="inline ? 'padding:12px 0' : ''">
      <button type="button" class="fold-h" @click="toggle">
        <div class="grow">
          <div :class="inline ? '' : 'h'">{{ title }}</div>
          <div v-if="subtitle" class="sub">{{ subtitle }}</div>
        </div>
        <span class="chev">›</span>
      </button>
      <div v-show="innerOpen" class="fold-b">
        <slot></slot>
      </div>
    </div>
  `
};
