// 依存マップの配置。DOM に依存しない。
// 列は依存の深さ、列の中はタスクの順。存在しない依存先は無視し、循環はたどり直さない。

export const NODE = { width: 160, height: 56 };
const GAP = { x: 40, y: 16 };
const PADDING = 12;

// 線が 1 本も引けなければ null。
export function layoutGraph(tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const depsOf = (task) => [...new Set(task.deps)].filter((id) => id !== task.id && byId.has(id));
  if (!tasks.some((task) => depsOf(task).length)) return null;

  const depths = new Map();
  const visiting = new Set();
  function depth(id) {
    if (depths.has(id)) return depths.get(id);
    visiting.add(id);
    const parents = depsOf(byId.get(id)).filter((dep) => !visiting.has(dep));
    const value = parents.length ? 1 + Math.max(...parents.map(depth)) : 0;
    visiting.delete(id);
    depths.set(id, value);
    return value;
  }

  const columns = [];
  for (const task of tasks) (columns[depth(task.id)] ??= []).push(task);
  // 循環があると、空いた列ができる。
  const used = columns.filter(Boolean);
  const rows = Math.max(...used.map((column) => column.length));

  const nodes = used.flatMap((column, i) =>
    column.map((task, row) => ({
      task,
      x: PADDING + i * (NODE.width + GAP.x),
      y: PADDING + (row + (rows - column.length) / 2) * (NODE.height + GAP.y),
    })),
  );

  const at = new Map(nodes.map((node) => [node.task.id, node]));
  const edges = nodes.flatMap((to) =>
    depsOf(to.task).map((id) => {
      const from = at.get(id);
      const x1 = from.x + NODE.width;
      const y1 = from.y + NODE.height / 2;
      const y2 = to.y + NODE.height / 2;
      const bend = GAP.x / 2;
      return { from: id, to: to.task.id, path: `M${x1} ${y1} C${x1 + bend} ${y1} ${to.x - bend} ${y2} ${to.x} ${y2}` };
    }),
  );

  return {
    width: PADDING * 2 + used.length * (NODE.width + GAP.x) - GAP.x,
    height: PADDING * 2 + rows * (NODE.height + GAP.y) - GAP.y,
    nodes,
    edges,
  };
}
