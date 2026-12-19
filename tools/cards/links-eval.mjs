// Mirrors src/engine/links.ts for the card tools (counts, active tags). Used by build-cards.mjs and check-cards.mjs.
export function evaluate(deckSorties, rigsById, opsById, links) {
  const n = {};
  const cards = deckSorties.map((s) => ({ rig: rigsById[s.rig], op: opsById[s.operator] }));
  for (const c of cards) for (const card of [c.rig, c.op]) for (const t of new Set(card.links)) n[t] = (n[t] ?? 0) + 1;
  const active = [];
  for (const [id, cnt] of Object.entries(n)) {
    const def = links.tags[id];
    if (def && cnt >= def.threshold) active.push({ id, name: def.name, count: cnt, threshold: def.threshold, kind: 'tag' });
  }
  for (const c of links.counts) {
    let have = 0;
    for (const s of cards) {
      if (c.when.doctrine && s.op.doctrine === c.when.doctrine) have++;
      else if (c.when.class && s.rig.class === c.when.class) have++;
    }
    if (have >= c.when.min) active.push({ id: c.id, name: c.name, count: have, threshold: c.when.min, kind: 'count' });
  }
  const signatures = cards.filter((s) => s.rig.signature === s.op.character || s.op.signature === s.rig.chassis).map((s) => `${s.rig.name} + ${s.op.name}`);
  return { active, signatures };
}
