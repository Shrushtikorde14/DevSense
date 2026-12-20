const { builtinModules } = require("node:module");
const {
  packageNameFromSpecifier,
  resolveLocalImport,
} = require("./importResolver");

const builtins = new Set(
  builtinModules.flatMap((name) => [name, `node:${name}`])
);

const findCircularComponents = (nodeIds, edges) => {
  const adjacency = new Map(nodeIds.map((id) => [id, []]));
  for (const edge of edges) adjacency.get(edge.source).push(edge.target);

  let nextIndex = 0;
  const indexes = new Map();
  const lowLinks = new Map();
  const stack = [];
  const onStack = new Set();
  const cycles = [];

  const visit = (nodeId) => {
    indexes.set(nodeId, nextIndex);
    lowLinks.set(nodeId, nextIndex);
    nextIndex += 1;
    stack.push(nodeId);
    onStack.add(nodeId);

    for (const target of adjacency.get(nodeId)) {
      if (!indexes.has(target)) {
        visit(target);
        lowLinks.set(
          nodeId,
          Math.min(lowLinks.get(nodeId), lowLinks.get(target))
        );
      } else if (onStack.has(target)) {
        lowLinks.set(
          nodeId,
          Math.min(lowLinks.get(nodeId), indexes.get(target))
        );
      }
    }

    if (lowLinks.get(nodeId) !== indexes.get(nodeId)) return;

    const component = [];
    let member;
    do {
      member = stack.pop();
      onStack.delete(member);
      component.push(member);
    } while (member !== nodeId);

    const hasSelfLoop = adjacency.get(nodeId).includes(nodeId);
    if (component.length > 1 || hasSelfLoop) {
      cycles.push(component.sort());
    }
  };

  for (const nodeId of nodeIds) {
    if (!indexes.has(nodeId)) visit(nodeId);
  }

  return cycles;
};

const findCircularPaths = (components, edges) => {
  const adjacency = new Map();
  for (const edge of edges) {
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, []);
    adjacency.get(edge.source).push(edge.target);
  }
  for (const targets of adjacency.values()) targets.sort();

  return components.map((component) => {
    const members = new Set(component);
    for (const source of component) {
      for (const target of adjacency.get(source) || []) {
        if (!members.has(target)) continue;
        if (target === source) return [source, source];

        const parents = new Map([[target, null]]);
        const queue = [target];
        for (let cursor = 0; cursor < queue.length && !parents.has(source); cursor += 1) {
          for (const next of adjacency.get(queue[cursor]) || []) {
            if (members.has(next) && !parents.has(next)) {
              parents.set(next, queue[cursor]);
              queue.push(next);
            }
          }
        }
        if (!parents.has(source)) continue;

        const returnPath = [];
        for (let node = source; node !== null; node = parents.get(node)) {
          returnPath.push(node);
        }
        returnPath.reverse();
        return [source, ...returnPath];
      }
    }
    return [];
  });
};

const dependencyAnalysis = (files, parsedByPath, configs = [], knownPaths) => {
  const knownFiles = new Set(files.map((file) => file.path));
  const repositoryPaths = knownPaths || knownFiles;
  const edgeKeys = new Set();
  const edges = [];
  const unresolvedImports = [];
  const externalDependencies = new Set();
  const fanIn = new Map(files.map((file) => [file.path, 0]));
  const fanOut = new Map(files.map((file) => [file.path, 0]));

  for (const file of files) {
    const parsed = parsedByPath.get(file.path);
    for (const specifier of parsed.imports) {
      const resolved = resolveLocalImport(
        file.path,
        specifier,
        knownFiles,
        configs,
        repositoryPaths
      );

      if (resolved.kind === "local") {
        const key = `${file.path}\0${resolved.target}`;
        if (!edgeKeys.has(key)) {
          edgeKeys.add(key);
          edges.push({ source: file.path, target: resolved.target });
          fanOut.set(file.path, fanOut.get(file.path) + 1);
          fanIn.set(resolved.target, fanIn.get(resolved.target) + 1);
        }
        continue;
      }

      if (resolved.kind === "unresolved") {
        unresolvedImports.push({ path: file.path, source: specifier });
        continue;
      }

      if (resolved.kind !== "external") continue;
      const packageName = packageNameFromSpecifier(specifier);
      if (packageName && !builtins.has(packageName)) {
        externalDependencies.add(packageName);
      }
    }
  }

  const nodeIds = files.map((file) => file.path);
  const circularDependencies = findCircularComponents(nodeIds, edges);
  const circularComponentByNode = new Map();
  circularDependencies.forEach((component, componentIndex) => {
    component.forEach((nodeId) =>
      circularComponentByNode.set(nodeId, componentIndex)
    );
  });
  const circularEdges = edges.filter(
    (edge) =>
      circularComponentByNode.has(edge.source) &&
      circularComponentByNode.get(edge.source) ===
        circularComponentByNode.get(edge.target)
  );
  const circularDependencyPaths = findCircularPaths(
    circularDependencies,
    circularEdges
  );
  const metricsByFile = files.map((file) => {
    const parsed = parsedByPath.get(file.path);
    return {
      path: file.path,
      extension: file.extension,
      bytes: file.bytes,
      lines: file.lines,
      imports: parsed.imports.length,
      fanIn: fanIn.get(file.path),
      fanOut: fanOut.get(file.path),
      functions: parsed.functions,
      todoCount: parsed.todoCount,
      parseError: Boolean(parsed.parseError),
    };
  });

  return {
    nodes: files.map((file) => ({ id: file.path, fileName: file.path })),
    edges,
    circularDependencies,
    circularDependencyPaths,
    circularEdges,
    unresolvedImports,
    externalDependencies: [...externalDependencies].sort(),
    metricsByFile,
  };
};

module.exports = {
  dependencyAnalysis,
  findCircularComponents,
  findCircularPaths,
};
