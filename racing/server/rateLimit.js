// Token-bucket rate limiter (per socket).
export class RateLimiter {
  constructor({ events = 20, burst = 30 } = {}) {
    this.rate = events; // tokens per second
    this.burst = burst;
    this.tokens = burst;
    this.last = Date.now();
  }

  take(n = 1) {
    const t = Date.now();
    this.tokens = Math.min(this.burst, this.tokens + ((t - this.last) / 1000) * this.rate);
    this.last = t;
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }
}
