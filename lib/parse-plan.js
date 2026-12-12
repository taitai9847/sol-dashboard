const FENCE = /^\s*(`{3,}|~{3,})/;
const SECTION = /^(#{1,2})\s+(.*)$/;
const TASK_HEADING = /^###\s+([A-Za-z0-9_]+(?:[.-][A-Za-z0-9_]+)*)\s*[::]\s*(.*?)\s*$/;
const TASK_ID = /[A-Za-z0-9_]+(?:[.-][A-Za-z0-9_]+)*/g;

// コードブロックの中は例示なので、見出しや表として読まない。
function proseLines(text) {
  const lines = [];
  let fence = null;
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const marker = line.match(FENCE)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = null;
    } else if (marker) {
      fence = marker;
    } else {
      lines.push(line);
    }
  }
  return lines;
}

// 見出し(# と ##)ごとに行を分ける。
function splitSections(lines) {
  const sections = [{ heading: '', lines: [] }];
  for (const line of lines) {
    const heading = line.match(SECTION);
    if (heading) sections.push({ heading: heading[2], lines: [] });
    else sections.at(-1).lines.push(line);
  }
  return sections;
}

function cells(row) {
  return row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.replace(/[`*]/g, '').trim());
}

function parseDeps(cell) {
  const ids = cell.replace(/[((][^))]*[))]/g, '').match(TASK_ID) ?? [];
  return [...new Set(ids.filter((id) => id.toLowerCase() !== 'none'))];
}

// 「id」と「依存」の列を持つ表を読む。表がなければ null。
function parseDependencyTable(lines) {
  let columns = null;
  let deps = null;
  for (const line of lines) {
    if (!line.trim().startsWith('|')) {
      columns = null;
      continue;
    }
    const row = cells(line);
    if (!columns) {
      const id = row.findIndex((cell) => cell.toLowerCase() === 'id');
      const dep = row.findIndex((cell) => cell.startsWith('依存'));
      columns = { id, dep };
      if (id >= 0 && dep >= 0) deps ??= new Map();
    } else if (columns.id >= 0 && columns.dep >= 0 && row[columns.id] && !/^:?-+:?$/.test(row[columns.id])) {
      deps.set(row[columns.id], parseDeps(row[columns.dep] ?? ''));
    }
  }
  return deps;
}

export function parsePlan(text) {
  const sections = splitSections(proseLines(text));
  const taskSections = sections.filter((s) => s.heading.startsWith('タスク'));
  const dependencySections = sections.filter((s) => s.heading.startsWith('依存関係'));

  const tasks = new Map();
  const duplicates = [];
  for (const line of (taskSections.length ? taskSections : sections).flatMap((s) => s.lines)) {
    const match = line.match(TASK_HEADING);
    if (!match) continue;
    const [, id, title] = match;
    if (tasks.has(id)) duplicates.push(id);
    else tasks.set(id, title || id);
  }

  return { tasks, duplicates, deps: parseDependencyTable(dependencySections.flatMap((s) => s.lines)) };
}
