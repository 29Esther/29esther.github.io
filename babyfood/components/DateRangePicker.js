import { getDayOfWeek, openNativeDatePicker } from '../core/date.js';
import { StepperInput } from './StepperInput.js';

export const DateRangePicker = {
  name: 'DateRangePicker',
  components: { StepperInput },
  props: {
    startDate: { type: String, required: true },
    days: { type: Number, required: true },
    minDate: { type: String, required: true },
    tomorrowDate: { type: String, required: true },
    dayAfterTomorrowDate: { type: String, required: true },
    endDate: { type: String, required: true },
    flat: { type: Boolean, default: false }
  },
  emits: ['update:startDate', 'update:days', 'offset', 'next-monday'],
  setup() {
    return { getDayOfWeek, openNativeDatePicker };
  },
  template: `
    <div :class="flat ? '' : 'card flat'">
      <div class="kv">
        <span class="k">开始日期</span>
        <input
          type="date"
          class="date-input"
          :value="startDate"
          :min="minDate"
          @input="$emit('update:startDate', $event.target.value)"
          @click="openNativeDatePicker($event)"
        >
      </div>
      <div class="kv" style="border-top:0;padding-top:0;justify-content:flex-end">
        <div class="chips">
          <button type="button" :class="['chip sm', { on: startDate === tomorrowDate }]" @click="$emit('offset', 1)">明天</button>
          <button type="button" :class="['chip sm', { on: startDate === dayAfterTomorrowDate }]" @click="$emit('offset', 2)">后天</button>
          <button type="button" class="chip sm" @click="$emit('next-monday')">下周一</button>
        </div>
      </div>
      <div class="kv">
        <span class="k">排几天</span>
        <StepperInput
          :model-value="days"
          :min="1"
          :max="7"
          @update:model-value="$emit('update:days', $event)"
        />
      </div>
      <div class="kv">
        <span class="sub">
          {{ startDate.slice(5).replace('-', '/') }} {{ getDayOfWeek(startDate) }}<span v-if="days > 1"> → {{ endDate.slice(5).replace('-', '/') }} {{ getDayOfWeek(endDate) }}</span> · 共 {{ days }} 天
        </span>
      </div>
    </div>
  `
};
