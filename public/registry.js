// 登録したアプリと選択中のアプリ。DOM に依存しない。
// registry = { paths, selected }。selected は paths のどれか。登録がなければ null。

const KEY = 'sol-dashboard.apps';

export function normalizePath(value) {
  return value.trim().replace(/\/{2,}/g, '/').replace(/(?<=.)\/$/, '');
}

const isAbsolute = (value) => typeof value === 'string' && value.trim().startsWith('/');

// 同じパスは増やさず、選択だけする。絶対パスでなければ何も変えない。
export function addApp(registry, value) {
  if (!isAbsolute(value)) return registry;
  const path = normalizePath(value);
  const paths = registry.paths.includes(path) ? registry.paths : [...registry.paths, path];
  return { paths, selected: path };
}

export function selectApp(registry, path) {
  return registry.paths.includes(path) ? { ...registry, selected: path } : registry;
}

// 選択中のアプリを削除したら、同じ位置(末尾なら 1 つ前)を選ぶ。
export function removeApp(registry, path) {
  const index = registry.paths.indexOf(path);
  if (index < 0) return registry;
  const paths = registry.paths.toSpliced(index, 1);
  const selected = registry.selected === path ? (paths[index] ?? paths.at(-1) ?? null) : registry.selected;
  return { paths, selected };
}

// 保存値が壊れていれば、読める登録だけを復元する。
export function loadRegistry(storage) {
  let saved = null;
  try {
    saved = JSON.parse(storage.getItem(KEY));
  } catch {
    // 読めない保存値は、登録なしとして扱う。
  }
  const stored = Array.isArray(saved?.paths) ? saved.paths : [];
  const paths = [...new Set(stored.filter(isAbsolute).map(normalizePath))];
  const selected = isAbsolute(saved?.selected) ? normalizePath(saved.selected) : null;
  return { paths, selected: paths.includes(selected) ? selected : (paths[0] ?? null) };
}

export function saveRegistry(storage, registry) {
  try {
    storage.setItem(KEY, JSON.stringify(registry));
  } catch {
    // 保存できなくても、開いている間は使える。
  }
}

// フォルダ名。同じ名前があれば、区別できるところまで親フォルダ名を添える。
export function appLabels(paths) {
  const parts = paths.map((path) => path.split('/').filter(Boolean));
  const nameOf = (segments) => segments.at(-1) ?? '/';
  return paths.map((path, i) => {
    const name = nameOf(parts[i]);
    const others = parts.filter((segments, j) => j !== i && nameOf(segments) === name);
    if (others.length === 0) return name;
    const parents = parts[i].slice(0, -1);
    for (let depth = 1; depth <= parents.length; depth++) {
      const suffix = parents.slice(-depth).join('/');
      if (others.every((segments) => segments.slice(0, -1).slice(-depth).join('/') !== suffix)) {
        return `${name} (${suffix})`;
      }
    }
    return `${name} (${path})`;
  });
}
