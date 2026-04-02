export function parseDuration(text) {
  const match = /^(\d+)(ms|s|m|h)$/.exec(text.trim());
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2];
  const factors = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };
  return value * factors[unit];
}

export function formatDuration(ms, short = false) {
  if (ms < 1000) return short ? `${ms}ms` : `${ms} milliseconds`;
  const seconds = Math.round(ms / 1000);
  return short ? `${seconds}s` : `${seconds} seconds`;
}
