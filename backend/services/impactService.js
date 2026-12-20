const getChangeImpact = (graph, selectedFile) => {
  const knownFiles = new Set(graph.nodes.map((node) => node.id));
  if (!knownFiles.has(selectedFile)) return null;

  const reverseEdges = new Map(graph.nodes.map((node) => [node.id, []]));
  for (const edge of graph.edges) {
    reverseEdges.get(edge.target).push(edge.source);
  }

  const directDependents = [...new Set(reverseEdges.get(selectedFile))].sort();
  const visited = new Set([selectedFile]);
  const queue = directDependents.map((file) => ({ file, depth: 1 }));
  const dependents = [];

  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    if (visited.has(current.file)) continue;
    visited.add(current.file);
    dependents.push({ file: current.file, depth: current.depth });

    for (const dependent of reverseEdges.get(current.file)) {
      if (!visited.has(dependent)) {
        queue.push({ file: dependent, depth: current.depth + 1 });
      }
    }
  }

  return {
    selectedFile,
    directDependents,
    transitiveDependents: dependents
      .filter((dependent) => dependent.depth > 1)
      .map((dependent) => dependent.file)
      .sort(),
    allDependents: dependents.map((dependent) => dependent.file).sort(),
    explanation:
      "Estimated static impact from reverse local-import edges; runtime loading and dynamic imports may not be represented.",
  };
};

module.exports = { getChangeImpact };
