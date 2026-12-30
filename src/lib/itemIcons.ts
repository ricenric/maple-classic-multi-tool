// Classic MapleStory item search & icon lookup via the free, key-less maplestory.io GMS v62 API.
// If an item isn't found in v62 (e.g., Classic World custom item), callers can fall back
// to a Cozy Market icon URL or a manual icon URL / category icon.

const MAPLESTORY_IO_BASE = 'https://maplestory.io/api/gms/62';

export interface ItemLookupResult {
  id: number;
  name: string;
  iconUrl: string;
  category?: string;
}

export function getMapleIconUrl(itemId: number): string {
  return `${MAPLESTORY_IO_BASE}/item/${itemId}/icon`;
}

export async function searchMapleClassicItems(
  query: string,
  signal?: AbortSignal
): Promise<ItemLookupResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const url = `${MAPLESTORY_IO_BASE}/item?searchFor=${encodeURIComponent(trimmed)}`;
  const res = await fetch(url, { signal });
  if (!res.ok) return [];

  const data = (await res.json()) as Array<{
    id?: number;
    name?: string;
    typeInfo?: { subCategory?: string; category?: string };
  }>;

  if (!Array.isArray(data)) return [];

  return data
    .filter((entry) => typeof entry?.id === 'number' && typeof entry?.name === 'string')
    .slice(0, 8)
    .map((entry) => ({
      id: entry.id!,
      name: entry.name!,
      iconUrl: getMapleIconUrl(entry.id!),
      category: entry.typeInfo?.category,
    }));
}
