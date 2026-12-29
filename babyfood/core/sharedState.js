import { ref } from './vue.js';
import { formatLocalDate } from './date.js';

// Shared primitive reactive refs to prevent circular dependencies between domain stores
export const todayDateStr = ref(formatLocalDate());
export const currentTab = ref('menu');
export const fridgeSubTab = ref('stock');
export const recordSubTab = ref('check');

export const weeklyMenu = ref([]);
export const pastMenus = ref([]);
export const selectedMenuDate = ref('');
export const configLoaded = ref(false);
