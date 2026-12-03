import { EdgeChangeset, NodeChangeset, type Edge, type EdgeChange, type Node, type NodeChange } from "@xyflow/react";

/**
 * React Flow 13 removed `applyNodeChanges` / `applyEdgeChanges`: `onNodesChange` and
 * `onEdgesChange` receive a `NodeChangeset` / `EdgeChangeset` instead of an array. The
 * canvas helpers (`snapPositionChanges`, `noteChanges`, …) take and return change arrays,
 * so handlers read `changeset.toArray()` before the state updater runs (see GOTCHAS.md)
 * and apply the result with these.
 */
export function applyNodeChanges<N extends Node>(changes: NodeChange<N>[], nodes: N[]): N[] {
  return new NodeChangeset<N>(changes).applyTo(nodes);
}

export function applyEdgeChanges<E extends Edge>(changes: EdgeChange<E>[], edges: E[]): E[] {
  return new EdgeChangeset<E>(changes).applyTo(edges);
}
