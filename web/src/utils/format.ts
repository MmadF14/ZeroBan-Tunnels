export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const val = parseFloat((bytes / Math.pow(k, i)).toFixed(2));
  return `${val} ${sizes[i]}`;
}

export function formatRestartInterval(minutes?: number): string {
  if (!minutes || minutes <= 0) return 'غیرفعال';
  if (minutes < 60) return `هر ${minutes} دقیقه`;
  const hours = Math.round(minutes / 60);
  if (hours % 24 === 0) {
    const days = hours / 24;
    return days === 1 ? 'روزانه (هر ۲۴ ساعت)' : `هر ${days} روز`;
  }
  return `هر ${hours} ساعت`;
}
