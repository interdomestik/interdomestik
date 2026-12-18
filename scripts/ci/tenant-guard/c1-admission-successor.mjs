// Successors keep predecessor bindings except for explicit rebindings, additions and omissions.
// Keep the predecessor active for main while the candidate carries the successor's bundle.
export function successor(base, { id, reason, rebind, add = [], omit, sinkEdges = [] }) {
  const files = base.files
    .filter(entry => entry.file !== omit)
    .map(entry => ({ ...entry, ...rebind[entry.file] }));
  return { id, reason, files: [...files, ...add], sinkEdges: [...base.sinkEdges, ...sinkEdges] };
}
