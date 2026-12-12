import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { layoutGraph } from '../public/graph.js';

const task = (id, ...deps) => ({ id, deps });
const columns = (graph) => Object.fromEntries(graph.nodes.map(({ task, x }) => [task.id, x]));
const links = (graph) => graph.edges.map(({ from, to }) => `${from}>${to}`);

describe('layoutGraph', () => {
  test('依存の深さが大きいタスクほど右に置き、同じ深さは縦に並べる', () => {
    const graph = layoutGraph([task('a'), task('b', 'a'), task('c', 'a'), task('d', 'a', 'c')]);
    const x = columns(graph);
    assert.ok(x.a < x.b && x.b === x.c && x.c < x.d);
    assert.equal(new Set(graph.nodes.map((node) => `${node.x},${node.y}`)).size, 4);
    assert.deepEqual(links(graph), ['a>b', 'a>c', 'a>d', 'c>d']);
  });

  test('依存がなければ null', () => {
    assert.equal(layoutGraph([]), null);
    assert.equal(layoutGraph([task('a'), task('b', 'x'), task('c', 'c')]), null);
  });

  test('存在しない依存先は線を引かない', () => {
    assert.deepEqual(links(layoutGraph([task('a'), task('b', 'a', 'x', 'a')])), ['a>b']);
  });

  test('循環があっても全タスクを枠内に置く', () => {
    const graph = layoutGraph([task('a', 'c'), task('b', 'a'), task('c', 'b'), task('d', 'c')]);
    assert.equal(graph.nodes.length, 4);
    for (const { x, y } of graph.nodes) assert.ok(x >= 0 && x < graph.width && y >= 0 && y < graph.height);
  });
});
