export const DEFAULT_CATEGORY_NAME = 'GRIT';

export function isGritCategoryName(name?: string | null): boolean {
  return (name || '').trim().toLowerCase() === 'grit';
}

export function getDefaultCategoryName(categoryNames: string[]): string {
  const match = categoryNames.find((name) => isGritCategoryName(name));
  return match ? match.trim() : DEFAULT_CATEGORY_NAME;
}

export function sortCategoryNamesWithDefaultFirst(
  names: string[],
  includeDefaultFallback = true
): string[] {
  const deduped = new Map<string, string>();
  for (const raw of names) {
    const trimmed = (raw || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!deduped.has(key)) {
      deduped.set(key, trimmed);
    }
  }

  if (includeDefaultFallback && !deduped.has('grit')) {
    deduped.set('grit', DEFAULT_CATEGORY_NAME);
  }

  return Array.from(deduped.values()).sort((a, b) => {
    const aGrit = isGritCategoryName(a);
    const bGrit = isGritCategoryName(b);
    if (aGrit && !bGrit) return -1;
    if (!aGrit && bGrit) return 1;
    return a.localeCompare(b);
  });
}
