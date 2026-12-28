import { createRng, deriveSeed, weightedPick } from "./rng";
import type { ActMap, MapNode, MapNodeType } from "./types";

const ACT_TITLES: Record<number, string> = {
  1: "Act I · The Shattered Nave",
  2: "Act II · The Molten Foundry",
  3: "Act III · The Singularity Spire",
};

export const ROWS_PER_ACT = 6;

function pickNodeTypeForRow(
  row: number,
  act: number,
  rng: ReturnType<typeof createRng>,
  dailyModifierId: string | null,
): MapNodeType {
  if (row === 0) return "combat";
  if (row === ROWS_PER_ACT - 1) return "boss";

  // Pre-boss row strictly guarantees a rest/prep beat (forge/vault/event — never elite)
  if (row === ROWS_PER_ACT - 2) {
    return weightedPick<MapNodeType>(
      [
        { item: "forge", weight: 50 },
        { item: "vault", weight: 25 },
        { item: "event", weight: 25 },
      ],
      rng,
    );
  }

  const vaultBoost = dailyModifierId === "gilded_vault" ? 10 : 0;

  if (row === 1) {
    return weightedPick<MapNodeType>(
      [
        { item: "combat", weight: 52 },
        { item: "event", weight: 28 },
        { item: "vault", weight: 12 + vaultBoost },
        { item: "forge", weight: 8 },
      ],
      rng,
    );
  }

  return weightedPick<MapNodeType>(
    [
      { item: "combat", weight: 32 },
      { item: "elite", weight: 16 + act * 4 },
      { item: "event", weight: 22 },
      { item: "forge", weight: 16 },
      { item: "vault", weight: 14 + vaultBoost },
    ],
    rng,
  );
}

/**
 * Generate a deterministic branching 6-row DAG map for one Act.
 * Guarantees:
 * - Row 0 has 2 starting combat nodes.
 * - Rows 1..4 have 2..3 branching nodes with a mix of combat/elite/forge/vault/event.
 * - Row 5 has 1 boss node.
 * - Every node is reachable from row 0 AND reaches the row 5 boss node.
 */
export function generateActMap(
  runSeed: number,
  act: number,
  dailyModifierId: string | null = null,
): ActMap {
  const rng = createRng(deriveSeed(runSeed, `act_${act}_map`));
  const rows: MapNode[][] = [];

  for (let row = 0; row < ROWS_PER_ACT; row += 1) {
    let count: number;
    if (row === 0) {
      count = 2;
    } else if (row === ROWS_PER_ACT - 1) {
      count = 1;
    } else if (row === 2 || row === 3) {
      count = rng.int(2, 3);
    } else {
      count = rng.int(2, 3);
    }

    const rowNodes: MapNode[] = [];
    for (let col = 0; col < count; col += 1) {
      const id = `a${act}_r${row}_c${col}`;
      const type = pickNodeTypeForRow(row, act, rng, dailyModifierId);
      const x = count === 1 ? 0.5 : (col + 0.5) / count;
      const y = row / (ROWS_PER_ACT - 1);
      // Slight deterministic jitter for organic map layout
      const jitterX = row === 0 || row === ROWS_PER_ACT - 1 ? 0 : rng.range(-0.04, 0.04);
      const jitterY = row === 0 || row === ROWS_PER_ACT - 1 ? 0 : rng.range(-0.02, 0.02);
      rowNodes.push({
        id,
        act,
        row,
        col,
        type,
        x: Math.max(0.12, Math.min(0.88, x + jitterX)),
        y: Math.max(0.0, Math.min(1.0, y + jitterY)),
        nextIds: [],
        prevIds: [],
        completed: false,
      });
    }

    // Ensure at least one forge exists in the pre-boss row for pacing (level-design rule)
    if (row === ROWS_PER_ACT - 2 && !rowNodes.some((n) => n.type === "forge")) {
      const chosen = rowNodes[rng.int(0, rowNodes.length - 1)];
      if (chosen) chosen.type = "forge";
    }

    // Ensure at least one elite exists on rows 2..3 for build acceleration
    if (row === 2 && !rowNodes.some((n) => n.type === "elite")) {
      const chosen = rowNodes[rng.int(0, rowNodes.length - 1)];
      if (chosen) chosen.type = "elite";
    }

    rows.push(rowNodes);
  }

  // Connect adjacent rows cleanly (no crossings skipped, every node connected in & out)
  const link = (from: MapNode, to: MapNode): void => {
    if (!from.nextIds.includes(to.id)) from.nextIds.push(to.id);
    if (!to.prevIds.includes(from.id)) to.prevIds.push(from.id);
  };

  for (let r = 0; r < ROWS_PER_ACT - 1; r += 1) {
    const curr = rows[r] as MapNode[];
    const next = rows[r + 1] as MapNode[];

    // 1) Forward pass: each node in curr links to its closest column neighbor(s) in next
    for (let i = 0; i < curr.length; i += 1) {
      const from = curr[i] as MapNode;
      const ratio = curr.length === 1 ? 0.5 : i / (curr.length - 1);
      const primaryIdx = Math.round(ratio * (next.length - 1));
      link(from, next[primaryIdx] as MapNode);

      // Optional branch edge to adjacent column
      if (next.length > 1 && rng.next() < 0.65) {
        const dir = rng.next() < 0.5 ? -1 : 1;
        const altIdx = primaryIdx + dir;
        if (altIdx >= 0 && altIdx < next.length) {
          link(from, next[altIdx] as MapNode);
        }
      }
    }

    // 2) Reverse guarantee: every node in next must have at least one incoming edge from curr
    for (let j = 0; j < next.length; j += 1) {
      const to = next[j] as MapNode;
      if (to.prevIds.length === 0) {
        const ratio = next.length === 1 ? 0.5 : j / (next.length - 1);
        const parentIdx = Math.round(ratio * (curr.length - 1));
        link(curr[parentIdx] as MapNode, to);
      }
    }

    // 3) Sort edge arrays for deterministic serialization/traversal
    for (const node of curr) {
      node.nextIds.sort();
    }
    for (const node of next) {
      node.prevIds.sort();
    }

    // 4) Prevent consecutive elite -> elite edges on rows 2..3 for smooth pacing
    if (r + 1 < ROWS_PER_ACT - 2) {
      for (const node of next) {
        if (node.type === "elite") {
          const hasEliteParent = node.prevIds.some(
            (pid) => curr.find((c) => c.id === pid)?.type === "elite",
          );
          if (hasEliteParent) {
            node.type = rng.next() < 0.6 ? "combat" : "event";
          }
        }
      }
    }
  }

  const nodes = rows.flat();
  const map: ActMap = {
    act,
    title: ACT_TITLES[act] ?? `Act ${act}`,
    rows: ROWS_PER_ACT,
    nodes,
  };

  if (!validateActMap(map)) {
    throw new Error(`Generated invalid ActMap for seed=${runSeed} act=${act}`);
  }

  return map;
}

export function generateAllActMaps(
  runSeed: number,
  dailyModifierId: string | null = null,
): ActMap[] {
  return [
    generateActMap(runSeed, 1, dailyModifierId),
    generateActMap(runSeed, 2, dailyModifierId),
    generateActMap(runSeed, 3, dailyModifierId),
  ];
}

export function getNodeById(map: ActMap, nodeId: string): MapNode | undefined {
  return map.nodes.find((n) => n.id === nodeId);
}

/**
 * Returns the node IDs the player is currently allowed to select on the map.
 */
export function getSelectableNodeIds(
  map: ActMap,
  currentNodeId: string | null,
  visitedNodeIds: readonly string[],
): string[] {
  if (!currentNodeId) {
    return map.nodes.filter((n) => n.row === 0).map((n) => n.id);
  }
  const current = getNodeById(map, currentNodeId);
  if (!current) {
    return map.nodes.filter((n) => n.row === 0).map((n) => n.id);
  }
  // If current node is completed, allow moving to any of its forward edges
  return current.nextIds.filter((id) => !visitedNodeIds.includes(id));
}

/**
 * Flood-fill validation ensuring every node is reachable from row 0
 * AND can reach a boss node on the final row.
 */
export function validateActMap(map: ActMap): boolean {
  const byId = new Map<string, MapNode>();
  for (const node of map.nodes) {
    byId.set(node.id, node);
  }

  const starts = map.nodes.filter((n) => n.row === 0);
  const bosses = map.nodes.filter((n) => n.type === "boss" && n.row === map.rows - 1);
  if (starts.length === 0 || bosses.length === 0) return false;

  // Forward reachability from row 0
  const forwardReach = new Set<string>();
  const stack: string[] = starts.map((s) => s.id);
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (forwardReach.has(id)) continue;
    forwardReach.add(id);
    const node = byId.get(id);
    if (!node) return false;
    for (const nextId of node.nextIds) {
      if (!byId.has(nextId)) return false;
      if (!forwardReach.has(nextId)) stack.push(nextId);
    }
  }
  if (forwardReach.size !== map.nodes.length) return false;

  // Backward reachability from bosses
  const backwardReach = new Set<string>();
  const revStack: string[] = bosses.map((b) => b.id);
  while (revStack.length > 0) {
    const id = revStack.pop() as string;
    if (backwardReach.has(id)) continue;
    backwardReach.add(id);
    const node = byId.get(id);
    if (!node) return false;
    for (const prevId of node.prevIds) {
      if (!byId.has(prevId)) return false;
      if (!backwardReach.has(prevId)) revStack.push(prevId);
    }
  }
  if (backwardReach.size !== map.nodes.length) return false;

  return true;
}

/**
 * Acceptance check enforcing Stage 1 level-design pacing guarantees:
 * 1) Graph is valid & fully connected to row 0 and boss.
 * 2) Row 0 nodes are all combat.
 * 3) Pre-boss row (rows - 2) contains strictly forge/vault/event (no elite or combat).
 * 4) Pre-boss row includes at least 1 forge.
 * 5) No edge directly connects an elite node to another elite node.
 */
export function checkMapPacing(map: ActMap): { ok: boolean; reason?: string } {
  if (!validateActMap(map)) {
    return { ok: false, reason: "Map graph failed reachability validation" };
  }
  const byId = new Map<string, MapNode>();
  for (const node of map.nodes) {
    byId.set(node.id, node);
  }
  const row0 = map.nodes.filter((n) => n.row === 0);
  if (row0.some((n) => n.type !== "combat")) {
    return { ok: false, reason: "Row 0 must contain only combat nodes" };
  }
  const preBossRow = map.nodes.filter((n) => n.row === map.rows - 2);
  if (preBossRow.length === 0) {
    return { ok: false, reason: "Missing pre-boss row" };
  }
  for (const node of preBossRow) {
    if (node.type !== "forge" && node.type !== "vault" && node.type !== "event") {
      return {
        ok: false,
        reason: `Pre-boss node ${node.id} must be forge/vault/event, got ${node.type}`,
      };
    }
  }
  if (!preBossRow.some((n) => n.type === "forge")) {
    return { ok: false, reason: "Pre-boss row must contain at least 1 forge" };
  }
  for (const node of map.nodes) {
    if (node.type !== "elite") continue;
    for (const nextId of node.nextIds) {
      const next = byId.get(nextId);
      if (next?.type === "elite") {
        return { ok: false, reason: `Back-to-back elite edge ${node.id} -> ${next.id}` };
      }
    }
  }
  return { ok: true };
}
