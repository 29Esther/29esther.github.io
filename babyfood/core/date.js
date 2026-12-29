export const formatLocalDate = (d = new Date()) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const addLocalDays = (dateStr, offset) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return formatLocalDate(new Date(y, m - 1, d + offset));
};

export const getDayOfWeek = (dateStr) => {
  if (!dateStr) return '';
  const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const [y, m, d] = dateStr.split('-').map(Number);
  return days[new Date(y, m - 1, d).getDay()];
};

export const getNextMondayStr = (baseDateStr) => {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const day = new Date(y, m - 1, d).getDay();
  const offset = day === 0 ? 1 : (8 - day);
  return addLocalDays(baseDateStr, offset);
};

export const calcAgeDays = (dateStr, todayStr) => {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return 0;
  const [y1, m1, d1] = dateStr.split('-').map(Number);
  const [y2, m2, d2] = todayStr.split('-').map(Number);
  return Math.max(0, Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / 86400000));
};

export const openNativeDatePicker = (evt) => {
  try {
    if (evt?.target && typeof evt.target.showPicker === 'function') evt.target.showPicker();
  } catch {}
};
