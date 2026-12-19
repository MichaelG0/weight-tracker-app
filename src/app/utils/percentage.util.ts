export function isWithinPercentage(value: number, reference: number, percentage: number): boolean {
  if (reference === 0) return value === 0;
  return Math.abs(value / reference) * 100 < percentage;
}
