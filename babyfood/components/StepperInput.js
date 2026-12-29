export const StepperInput = {
  name: 'StepperInput',
  props: {
    modelValue: { type: Number, required: true },
    min: { type: Number, default: 0 },
    max: { type: Number, default: 30 },
    lowThreshold: { type: Number, default: null },
    compact: { type: Boolean, default: false },
    white: { type: Boolean, default: false },
    unit: { type: String, default: '' }
  },
  emits: ['update:modelValue', 'delta'],
  computed: {
    valueClass() {
      if (this.lowThreshold === null) return '';
      if (this.modelValue <= 0) return 'zero';
      if (this.modelValue <= this.lowThreshold) return 'low';
      return '';
    }
  },
  methods: {
    step(d) {
      const next = Math.max(this.min, Math.min(this.max, this.modelValue + d));
      if (next === this.modelValue) return;
      this.$emit('update:modelValue', next);
      this.$emit('delta', d);
    }
  },
  template: `
    <div :class="['stepper', compact ? 'compact' : '', white ? 'bg-white' : '']">
      <button type="button" :disabled="modelValue <= min" aria-label="减少" @click="step(-1)">−</button>
      <span :class="valueClass">{{ modelValue }}{{ unit }}</span>
      <button type="button" :disabled="modelValue >= max" aria-label="增加" @click="step(1)">+</button>
    </div>
  `
};
