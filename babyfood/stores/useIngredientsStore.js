import { ref, reactive, computed } from '../core/vue.js';
import { stripEmoji } from '../core/constants.js';
import { getDb, withSync } from '../core/supabase.js';
import { showToast } from '../core/toast.js';

const ingredients = reactive({ vegetables: [], fruits: [], staples: [], meats: [] });
const allIngredientsList = computed(() => Object.values(ingredients).flat());
const newIngredients = reactive({ vegetables: '', fruits: '', staples: '', meats: '' });

const vegBasketFilter = ref('all');
const ingAttrModal = reactive({
  show: false,
  id: null,
  category: '',
  name: '',
  channel: 'local',
  storage: 'fresh'
});

const matchVegBasket = (item, key) => {
  if (key === 'all') return true;
  const ch = item.channel || 'local';
  const st = item.storage || 'fresh';
  if (key === 'frozen_pantry') return st === 'frozen_pantry';
  if (key === 'cn_fresh') return ch === 'cn_only' && (st === 'fresh' || st === 'medium');
  if (key === 'cn_durable') return ch === 'cn_only' && st === 'durable';
  if (key === 'local_fresh') return ch === 'local' && st !== 'frozen_pantry';
  return true;
};

const getVegBasketCount = (key) =>
  (ingredients.vegetables || []).filter(i => matchVegBasket(i, key)).length;

const getFilteredIngredients = (cat) => {
  const list = ingredients[cat] || [];
  if (cat !== 'vegetables' || vegBasketFilter.value === 'all') return list;
  return list.filter(i => matchVegBasket(i, vegBasketFilter.value));
};

const getIngredientAttrIcon = (item, cat) => {
  const ch = item.channel || 'local';
  const st = item.storage || 'fresh';
  if (st === 'frozen_pantry') return ch === 'cn_only' && cat === 'vegetables' ? '❄️🇨🇳' : '❄️';
  if (ch === 'cn_only' && st === 'durable') return '🛡️';
  if (ch === 'cn_only' && cat !== 'meats') return '🇨🇳';
  return '';
};

const openIngAttrModal = (item, category) => {
  ingAttrModal.id = item.id;
  ingAttrModal.category = category;
  ingAttrModal.name = item.name;
  ingAttrModal.channel = item.channel || 'local';
  ingAttrModal.storage = item.storage || 'fresh';
  ingAttrModal.show = true;
};

const saveIngAttrModal = async () => {
  const db = getDb();
  if (!db || !ingAttrModal.id) return;
  await withSync(async () => {
    const { error } = await db
      .from('baby_ingredients')
      .update({ channel: ingAttrModal.channel, storage: ingAttrModal.storage })
      .eq('id', ingAttrModal.id);
    if (error) {
      console.error('saveIngAttrModal error:', error);
      showToast('保存属性失败', 'error');
      return;
    }
    const target = (ingredients[ingAttrModal.category] || []).find(i => i.id === ingAttrModal.id);
    if (target) {
      target.channel = ingAttrModal.channel;
      target.storage = ingAttrModal.storage;
    }
    ingAttrModal.show = false;
    showToast(`已更新 ${ingAttrModal.name}`, 'success');
  });
};

const loadIngredients = async () => {
  const db = getDb();
  if (!db) return;
  await withSync(async () => {
    const { data, error } = await db.from('baby_ingredients').select('*').order('id');
    if (error) {
      showToast('加载食材失败', 'error');
      return;
    }
    ingredients.vegetables = [];
    ingredients.fruits = [];
    ingredients.staples = [];
    ingredients.meats = [];
    (data || []).forEach(row => {
      if (ingredients[row.category]) {
        ingredients[row.category].push({
          id: row.id,
          name: row.name,
          channel: row.channel || 'local',
          storage: row.storage || 'fresh'
        });
      }
    });
  });
};

const getDefaultAttrForNewIngredient = (cat) => {
  if (cat === 'meats') return { channel: 'cn_only', storage: 'fresh' };
  if (cat === 'staples') return { channel: 'cn_only', storage: 'frozen_pantry' };
  if (cat === 'vegetables') {
    if (vegBasketFilter.value === 'frozen_pantry') return { channel: 'local', storage: 'frozen_pantry' };
    if (vegBasketFilter.value === 'cn_fresh') return { channel: 'cn_only', storage: 'fresh' };
    if (vegBasketFilter.value === 'cn_durable') return { channel: 'cn_only', storage: 'durable' };
    return { channel: 'local', storage: 'fresh' };
  }
  return { channel: 'local', storage: 'fresh' };
};

const addIngredient = async (cat) => {
  const val = (newIngredients[cat] || '').trim();
  if (!val) return;
  const normName = (s) => stripEmoji(s).replace(/\s+/g, '').toLowerCase();
  const targetNorm = normName(val);
  const dup = allIngredientsList.value.find(
    i => i.name.trim() === val || (targetNorm && normName(i.name) === targetNorm)
  );
  if (dup) {
    showToast(`食材「${dup.name}」已存在`, 'error');
    return;
  }
  const db = getDb();
  if (!db) return;
  await withSync(async () => {
    const defaults = getDefaultAttrForNewIngredient(cat);
    let res = await db
      .from('baby_ingredients')
      .insert({ category: cat, name: val, channel: defaults.channel, storage: defaults.storage })
      .select()
      .single();
    if (res.error && /column .* does not exist|schema cache/i.test(res.error.message || '')) {
      res = await db.from('baby_ingredients').insert({ category: cat, name: val }).select().single();
    }
    if (res.error || !res.data) {
      console.error('addIngredient error:', res.error);
      showToast('添加失败: ' + (res.error?.message || '未知错误'), 'error');
      return;
    }
    const data = res.data;
    ingredients[cat].push({
      id: data.id,
      name: data.name,
      channel: data.channel || defaults.channel,
      storage: data.storage || defaults.storage
    });
    newIngredients[cat] = '';
    showToast(`已添加 ${val}`, 'success');
  });
};

const removeIngredient = async (id, cat) => {
  const db = getDb();
  if (!db || !id) return false;
  const target = (ingredients[cat] || []).find(i => i.id === id);
  const name = target?.name || '该食材';
  let removed = false;
  await withSync(async () => {
    const [menuRef, recordRef, groceryRef] = await Promise.all([
      db.from('baby_menu_items').select('id', { count: 'exact', head: true }).eq('ingredient_id', id),
      db.from('baby_record_items').select('id', { count: 'exact', head: true }).eq('ingredient_id', id),
      db.from('baby_grocery').select('id', { count: 'exact', head: true }).eq('ingredient_id', id)
    ]);
    const usedIn = [];
    if ((menuRef.count || 0) > 0) usedIn.push('排餐计划');
    if ((recordRef.count || 0) > 0) usedIn.push('历史记录');
    if ((groceryRef.count || 0) > 0) usedIn.push('采购清单');

    const confirmMsg = usedIn.length > 0
      ? `「${name}」已被${usedIn.join('、')}引用，删除可能失败或导致关联内容丢失，确定要删除吗？`
      : `确定删除食材「${name}」吗？`;
    if (!confirm(confirmMsg)) return;

    const { error } = await db.from('baby_ingredients').delete().eq('id', id);
    if (error) {
      const isFkError = error.code === '23503' || /foreign key/i.test(error.message || '');
      showToast(isFkError ? '该食材已被排餐或记录使用，无法删除' : '删除失败', 'error');
      return;
    }
    ingredients[cat] = ingredients[cat].filter(i => i.id !== id);
    if (ingAttrModal.id === id) ingAttrModal.show = false;
    removed = true;
    showToast(`已删除 ${name}`, 'success');
  });
  return removed;
};

export const useIngredientsStore = () => ({
  ingredients,
  allIngredientsList,
  newIngredients,
  vegBasketFilter,
  ingAttrModal,
  getVegBasketCount,
  getFilteredIngredients,
  getIngredientAttrIcon,
  openIngAttrModal,
  saveIngAttrModal,
  loadIngredients,
  addIngredient,
  removeIngredient
});
