import { reactive } from './vue.js';

export const toast = reactive({
  show: false,
  msg: '',
  type: 'info',
  actionLabel: ''
});

let toastTimer = null;
let toastActionFn = null;

export const showToast = (msg, type = 'info', opts = null) => {
  clearTimeout(toastTimer);
  toast.show = true;
  toast.msg = msg;
  toast.type = type;
  toast.actionLabel = opts?.actionLabel || '';
  toastActionFn = typeof opts?.onAction === 'function' ? opts.onAction : null;
  const ms = opts?.duration || (toastActionFn ? 5500 : (type === 'error' ? 6000 : 2500));
  toastTimer = setTimeout(() => {
    toast.show = false;
    toast.actionLabel = '';
    toastActionFn = null;
  }, ms);
};

export const runToastAction = () => {
  const fn = toastActionFn;
  clearTimeout(toastTimer);
  toast.show = false;
  toast.actionLabel = '';
  toastActionFn = null;
  if (fn) fn();
};
