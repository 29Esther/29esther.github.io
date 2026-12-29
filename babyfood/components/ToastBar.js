export const ToastBar = {
  name: 'ToastBar',
  props: {
    toast: { type: Object, required: true }
  },
  emits: ['action'],
  template: `
    <div v-if="toast.show" :class="['toast', 'toast-' + toast.type, { interactive: Boolean(toast.actionLabel) }]">
      <span>{{ toast.msg }}</span>
      <button v-if="toast.actionLabel" type="button" @click="$emit('action')">{{ toast.actionLabel }}</button>
    </div>
  `
};
