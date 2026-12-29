export const AiErrorBanner = {
  name: 'AiErrorBanner',
  props: {
    error: { type: String, default: '' }
  },
  emits: ['dismiss'],
  template: `
    <div v-if="error" class="err">
      <span>{{ error }}</span>
      <button type="button" class="text-btn small" style="padding:0 4px;color:inherit" aria-label="关闭提示" @click="$emit('dismiss')">&times;</button>
    </div>
  `
};
