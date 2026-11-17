export class DailyLimit {
  constructor(limit = 3000, now = () => new Date(), initial = {}, onChange = () => {}, message = '1日のeBay API上限に達しました') { this.limit = limit; this.now = now; this.day = initial.day || ''; this.used = Number(initial.used || 0); this.onChange = onChange; this.message = message; }
  refresh() { const day = this.now().toISOString().slice(0, 10); if (day !== this.day) { this.day = day; this.used = 0; this.onChange({ day: this.day, used: this.used }); } }
  consume() { this.refresh(); if (this.used >= this.limit) { const e = new Error(this.message); e.status = 429; throw e; } this.used += 1; this.onChange({ day: this.day, used: this.used }); }
  status() { this.refresh(); return { usedToday: this.used, dailyLimit: this.limit }; }
}
