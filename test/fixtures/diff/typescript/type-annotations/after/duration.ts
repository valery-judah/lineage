type Unit = 'ms' | 's' | 'm' | 'h';

const factors: Record<Unit, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };

export function parseDuration(text: string): number | null {
  const match = /^(\d+)(ms|s|m|h)$/.exec(text.trim());
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2] as Unit;
  return value * factors[unit];
}

export function formatDuration(ms: number, short = false): string {
  if (ms < 1000) return short ? `${ms}ms` : `${ms} milliseconds`;
  const seconds = Math.round(ms / 1000);
  return short ? `${seconds}s` : `${seconds} seconds`;
}
