export const BottomNav = {
  name: 'BottomNav',
  props: {
    activeTab: { type: String, required: true },
    fridgeBadge: { type: Number, default: 0 }
  },
  emits: ['select'],
  template: `
    <nav class="nav" aria-label="主导航">
      <div class="nav-inner">
        <button type="button" :class="{ on: activeTab === 'shop' }" @click="$emit('select', 'shop')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 4h2l2.4 10.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 7H6"/>
            <circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>
          </svg>
          <span>采买</span>
        </button>
        <button type="button" :class="{ on: activeTab === 'menu' }" @click="$emit('select', 'menu')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3.5" y="5" width="17" height="15" rx="3"/>
            <path d="M8 3v4M16 3v4M3.5 10h17"/>
          </svg>
          <span>菜单</span>
        </button>
        <button type="button" :class="{ on: activeTab === 'record' }" @click="$emit('select', 'record')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4 20h4L19 9l-4-4L4 16v4z"/>
            <path d="M13.5 6.5l4 4"/>
          </svg>
          <span>记录</span>
        </button>
        <button type="button" :class="{ on: activeTab === 'fridge' }" @click="$emit('select', 'fridge')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="6" y="3" width="12" height="18" rx="2.5"/>
            <path d="M6 10h12M9 6v2M9 13v3"/>
          </svg>
          <span>冰箱</span>
          <span v-if="fridgeBadge > 0" class="badge">{{ fridgeBadge }}</span>
        </button>
      </div>
    </nav>
  `
};
