export const SegmentedControl = {
  name: 'SegmentedControl',
  props: {
    modelValue: { type: [String, Number], required: true },
    options: { type: Array, required: true },
    size: { type: String, default: 'md' }
  },
  emits: ['update:modelValue'],
  template: `
    <div :class="['seg', size === 'sm' ? 'sm' : '']">
      <button
        v-for="opt in options"
        :key="opt.value"
        type="button"
        :class="{ on: modelValue === opt.value }"
        @click="$emit('update:modelValue', opt.value)"
      >
        <span>{{ opt.label }}</span>
        <span v-if="opt.badge > 0" class="tag danger" style="padding:0 6px">{{ opt.badge }}</span>
      </button>
    </div>
  `
};
