/**
 * Deterministic product mapping similarity. Scores are computed from real
 * inventory and listing fields — never fabricated. Name is only a signal;
 * the physical product identity is the inventory hats.id UUID.
 */
export type InventorySignal = { id: string; name: string | null; price: number | null };
export type ListingSignal = { id: string; item_id: string; item_name: string | null; item_sku: string | null; price: number | null };

function tokens(value: string | null) {
  return (value || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
}

function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const token of a) if (b.has(token)) inter++;
  return inter / (a.size + b.size - inter);
}

function levenshtein(a: string, b: string) {
  const dist = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dist[i][0] = i;
  for (let j = 0; j <= b.length; j++) dist[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dist[i][j] = Math.min(dist[i - 1][j] + 1, dist[i][j - 1] + 1, dist[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dist[a.length][b.length];
}

function normalizedName(value: string | null) {
  return tokens(value).join(" ");
}

/** A 0–1 confidence score assembled from independent, explainable signals. */
export function mappingConfidence(inventory: InventorySignal, listing: ListingSignal) {
  const signals: Array<{ name: string; weight: number; score: number }> = [];

  const invSku = normalizedName(inventory.name);
  const listSku = (listing.item_sku || "").toLowerCase().trim();
  const invNameCode = tokens(inventory.name).find((t) => /^[a-z]{1,4}\d{2,}$/.test(t)) || "";
  let skuScore = 0;
  if (listSku && (listSku === invNameCode || listSku === invSku)) skuScore = 1;
  signals.push({ name: "sku", weight: 0.4, score: skuScore });

  const nameScore = jaccard(new Set(tokens(inventory.name)), new Set(tokens(listing.item_name)));
  signals.push({ name: "name", weight: 0.35, score: Math.round(nameScore * 1000) / 1000 });

  const invNorm = normalizedName(inventory.name);
  const listNorm = normalizedName(listing.item_name);
  const edit = invNorm && listNorm ? 1 - levenshtein(invNorm, listNorm) / Math.max(invNorm.length, listNorm.length) : 0;
  signals.push({ name: "name_edit", weight: 0.15, score: Math.max(0, Math.round(edit * 1000) / 1000) });

  let priceScore = 0;
  if (inventory.price !== null && listing.price !== null && inventory.price > 0) {
    const ratio = Math.min(inventory.price, listing.price) / Math.max(inventory.price, listing.price);
    priceScore = Math.max(0, Math.round(ratio * 1000) / 1000);
  }
  signals.push({ name: "price", weight: 0.1, score: priceScore });

  const totalWeight = signals.reduce((sum, s) => sum + s.weight, 0);
  const confidence = Math.round((signals.reduce((sum, s) => sum + s.weight * s.score, 0) / totalWeight) * 1000) / 1000;
  return { confidence, signals };
}

/** Rank inventory products for a listing; highest confidence first. */
export function rankCandidates(inventory: InventorySignal[], listing: ListingSignal, limit = 5) {
  return inventory
    .map((item) => ({ inventory: item, ...mappingConfidence(item, listing) }))
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, limit);
}
