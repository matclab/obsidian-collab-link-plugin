import type { PeerID, VersionVector } from "loro-crdt";

/** An operation on `content` something waits for: the server must have
 * acknowledged it (docs/protocol/04-obligations.md, O-44). */
export interface Wait {
  peer: string;
  counter: number;
}

/** Whether what waits for `waits` may leave: every one of its operations
 * that is this client's own (`ownPeers`) acknowledged, `acked` past its
 * counter. Another's operation is never waited for: this client got it
 * from the server. */
export function released(
  waits: readonly Wait[],
  ownPeers: ReadonlySet<PeerID>,
  acked: VersionVector,
): boolean {
  return waits.every(
    ({ peer, counter }) =>
      !ownPeers.has(peer as PeerID) ||
      (acked.get(peer as PeerID) ?? 0) > counter,
  );
}
