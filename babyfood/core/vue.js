// Re-export Vue 3 reactivity & lifecycle primitives from global Vue bundle
// (avoids importmap compatibility issues on older mobile Safari / WebViews)
const V = window.Vue;
export const createApp = V.createApp;
export const ref = V.ref;
export const reactive = V.reactive;
export const computed = V.computed;
export const watch = V.watch;
export const onMounted = V.onMounted;
export const onUnmounted = V.onUnmounted;
