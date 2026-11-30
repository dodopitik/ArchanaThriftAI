/**
 * Derived stock availability for the parallel stock-synchronisation lane. Availability
 * is computed from the append-only stock_movements audit trail — never from hats — so
 * existing sales, profit and HPP logic remain completely untouched. Reservations hold
 * units; a release restores them. Fulfilment consumes the reservation permanently.
 */
export type Movement = { reason: string; change: number };

export function availableStock(movements: Movement[]) {
  let available = 0;
  for (const m of movements) {
    if (m.reason === "reserved") available += m.change; // m.change is negative (hold units)
    else if (m.reason === "released") available += m.change; // positive restore
    else if (m.reason === "adjustment") available += m.change;
    // 'fulfilled' does not change availability: the reservation is already held.
  }
  return available;
}
