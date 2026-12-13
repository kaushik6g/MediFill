// Separate key spaces for every account, including the primary "auth" profile.
export function profileKey(uid: string, id: string) {
  return 'account:' + encodeURIComponent(uid) + ':' + encodeURIComponent(id);
}

export function selectProfile<T extends { id: string; isActive: boolean }>(users: T[], id: string) {
  const selected = users.some(user => user.id === id) ? id : 'auth';
  return users.map(user => ({ ...user, isActive: user.id === selected }));
}

export function doseIsDue(day: Date, time: string, now = new Date()) {
  if (!/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(time)) return false;
  if (day.toDateString() !== now.toDateString()) return false;
  const [hour, minute] = time.split(':').map(Number);
  const slot = new Date(day);
  slot.setHours(hour, minute, 0, 0);
  return slot.getTime() <= now.getTime();
}
