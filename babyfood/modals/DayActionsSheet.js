import { getDayOfWeek } from '../core/date.js';
import { BottomSheet } from '../components/BottomSheet.js';
import { useMenuStore } from '../stores/useMenuStore.js';

export const DayActionsSheet = {
  name: 'DayActionsSheet',
  components: { BottomSheet },
  setup() {
    const { dayActionsModal, openMenuEditModal, swapLunchDinner, deleteMenuDay } = useMenuStore();
    const close = () => { dayActionsModal.show = false; };
    const onEdit = () => {
      const day = dayActionsModal.day;
      close();
      if (day) openMenuEditModal(day);
    };
    const onSwap = () => {
      const day = dayActionsModal.day;
      close();
      if (day) swapLunchDinner(day);
    };
    const onDelete = () => {
      const day = dayActionsModal.day;
      close();
      if (day) deleteMenuDay(day);
    };
    return { dayActionsModal, getDayOfWeek, close, onEdit, onSwap, onDelete };
  },
  template: `
    <BottomSheet
      :show="dayActionsModal.show && Boolean(dayActionsModal.day)"
      title="当天操作"
      :subtitle="dayActionsModal.day ? (dayActionsModal.day.date + ' ' + getDayOfWeek(dayActionsModal.day.date)) : ''"
      subtitle-first
      @close="close"
    >
      <div class="action-list">
        <button type="button" @click="onEdit">编辑</button>
        <button type="button" @click="onSwap">午晚对调</button>
        <button type="button" class="danger-t" @click="onDelete">删除当天</button>
      </div>
    </BottomSheet>
  `
};
