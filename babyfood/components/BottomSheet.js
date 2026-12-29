export const BottomSheet = {
  name: 'BottomSheet',
  props: {
    show: { type: Boolean, default: false },
    title: { type: String, default: '' },
    subtitle: { type: String, default: '' },
    subtitleFirst: { type: Boolean, default: false },
    sheetClass: { type: String, default: '' },
    subtitleClass: { type: String, default: '' },
    stickyFooter: { type: Boolean, default: false }
  },
  emits: ['close'],
  template: `
    <div v-if="show" class="mask" @click.self="$emit('close')">
      <div :class="['sheet', sheetClass]">
        <div class="grab"></div>
        <div class="sheet-h">
          <div class="grow">
            <div v-if="subtitle && subtitleFirst" :class="['sub', subtitleClass]">{{ subtitle }}</div>
            <div class="h">{{ title }}</div>
            <div v-if="subtitle && !subtitleFirst" :class="['sub', subtitleClass]">{{ subtitle }}</div>
          </div>
          <button type="button" class="icon-btn" aria-label="关闭" @click="$emit('close')">&times;</button>
        </div>
        <slot></slot>
        <div v-if="$slots.footer" :class="['sheet-f', stickyFooter ? 'sticky' : '']">
          <slot name="footer"></slot>
        </div>
      </div>
    </div>
  `
};
