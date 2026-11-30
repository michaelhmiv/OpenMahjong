import type { VariantId } from "@openmahjong/engine";

/** Distance to seven pairs, spending any unmatched copy on a future pair. */
function pairDeficit(counts: readonly number[], pairs: number): number {
  const complete = counts.reduce((sum, count) => sum + Math.floor(count / 2), 0);
  if (complete >= pairs) return 0;
  const singles = counts.filter((count) => count % 2).length;
  return 2 * (pairs - complete) - Math.min(singles, pairs - complete);
}

function britishDistance(counts: readonly number[]): number {
  let best = 13;
  for (const [a, b, c] of [[0, 9, 18], [0, 18, 9], [9, 18, 0]] as const) {
    let paired = 0, single = 0;
    for (let rank = 0; rank < 9; rank++) {
      const x = counts[a + rank]!, y = counts[b + rank]!;
      paired += Math.min(x, y);
      single += Math.abs(x - y);
    }
    best = Math.min(best, 2 * Math.max(0, 7 - paired) - Math.min(single, Math.max(0, 7 - paired)) - 1);
    for (let pair = 0; pair < 9; pair++) {
      const left = counts.slice();
      const pairDeficit = Number(left[a + pair]! === 0) + Number(left[b + pair]! === 0);
      left[a + pair] = Math.max(0, left[a + pair]! - 1);
      left[b + pair] = Math.max(0, left[b + pair]! - 1);
      const usefulGroups: number[] = [];
      for (let rank = 0; rank < 9; rank++) {
        for (let copy = 1; copy <= 4; copy++) {
          usefulGroups.push(Number(left[a + rank]! >= copy) + Number(left[b + rank]! >= copy) + Number(left[c + rank]! >= copy));
        }
      }
      const useful = usefulGroups.sort((x, y) => y - x).slice(0, 4).reduce((sum, count) => sum + count, 0);
      best = Math.min(best, 11 - useful + pairDeficit);
    }
  }
  return best;
}

function filipinoDistance(counts: readonly number[]): number {
  let best = 16;
  function consider(group: readonly number[]): void {
    const available = counts.slice(0, 27);
    let missing = 0;
    for (const tile of group) {
      if (available[tile]! > 0) available[tile]!--;
      else missing++;
    }
    best = Math.min(best, pairDeficit(available, 7) + missing - 1);
  }
  for (let type = 0; type < 27; type++) {
    if (counts[type]! > 0) consider([type, type, type]);
    if (type % 9 < 7 && (counts[type]! + counts[type + 1]! + counts[type + 2]!) > 0) {
      consider([type, type + 1, type + 2]);
    }
  }
  return best;
}

export function regionalDistance(variant: VariantId, counts: readonly number[]): number {
  switch (variant) {
    case "british": return britishDistance(counts);
    case "panama": return pairDeficit(counts, 7) - 1;
    case "filipino": return filipinoDistance(counts);
    default: return Infinity;
  }
}
