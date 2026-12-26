// Keeps an open editor in step with saves made by other people.
// Three-way merge: "base" is the last server copy this editor saw, "local" is what is on
// screen and "remote" is the newest server copy. Nothing overlapping is overwritten silently.
export class MergeConflict extends Error {}
const isRecord = v => !!v && typeof v === "object" && !Array.isArray(v);
const isEmpty = v => v === undefined || (!!v && typeof v === "object" && !Object.keys(v).length);
export function canonical(v) {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (isRecord(v)) return "{" + Object.keys(v).filter(k => !isEmpty(v[k])).sort().map(k => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
  return JSON.stringify(v) ?? "null";
}
export const same = (a, b) => canonical(a) === canonical(b);

// Changed ranges of `base` needed to produce `next` (longest common subsequence).
function hunks(base, next) {
  const n = base.length, m = next.length, table = Array.from({length: n + 1}, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    table[i][j] = base[i] === next[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const out = [];
  let i = 0, j = 0, open = null;
  while (i < n || j < m) {
    if (i < n && j < m && base[i] === next[j]) { if (open) out.push(open); open = null; i++; j++; continue; }
    open ??= {start: i, end: i, add: []};
    if (j < m && (i >= n || table[i][j + 1] >= table[i + 1][j])) open.add.push(next[j++]);
    else open.end = ++i;
  }
  if (open) out.push(open);
  return out;
}
export function mergeBlocks(base, local, remote) {
  const mine = hunks(base, local), all = [...mine];
  for (const theirs of hunks(base, remote)) {
    let duplicate = false;
    for (const ours of mine) {
      if (same(ours, theirs)) duplicate = true;
      else if (ours.start === theirs.start || (ours.start < theirs.end && theirs.start < ours.end)) throw new MergeConflict();
    }
    if (!duplicate) all.push(theirs);
  }
  const out = [...base];
  for (const h of all.sort((a, b) => b.start - a.start || b.end - a.end)) out.splice(h.start, h.end - h.start, ...h.add);
  return out;
}

export function merge3(base, local, remote, special = {}, key = "") {
  if (same(local, remote) || same(base, remote)) return local;
  if (same(base, local)) return remote;
  if (special[key]) return special[key](base, local, remote);
  if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remote) && base.length === local.length && base.length === remote.length) {
    const tag = v => isRecord(v) ? v.id ?? v.name : undefined;
    return base.map((v, i) => {
      // Matching ids/names: merge inside the item. Otherwise only one side may have touched it.
      if (tag(v) !== undefined && tag(v) === tag(local[i]) && tag(v) === tag(remote[i])) return merge3(v, local[i], remote[i], special);
      if (same(v, local[i])) return remote[i];
      if (same(v, remote[i]) || same(local[i], remote[i])) return local[i];
      throw new MergeConflict();
    });
  }
  if (isRecord(base) && isRecord(local) && isRecord(remote)) {
    const result = {};
    for (const k of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
      if (["__proto__", "constructor", "prototype"].includes(k)) continue;
      const value = merge3(base[k], local[k], remote[k], special, k);
      if (value !== undefined) result[k] = value;
    }
    return result;
  }
  throw new MergeConflict();
}

function chooseVersion() {
  return new Promise(resolve => {
    const dialog = document.createElement("dialog"), heading = document.createElement("h2"), text = document.createElement("p");
    dialog.className = "office-action-dialog";
    heading.textContent = "Someone else changed the same part";
    text.textContent = "Choose which version to keep. The other person's version stays in the owner's version history.";
    dialog.append(heading, text);
    let choice = null;
    for (const [value, label] of [["mine", "Keep my changes"], ["theirs", "Use their changes"]]) {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = label;
      b.onclick = () => { choice = value; dialog.close(); };
      dialog.append(b);
    }
    dialog.addEventListener("close", () => { dialog.remove(); resolve(choice); }, {once: true});
    document.body.append(dialog);
    dialog.showModal();
  });
}

export function collaborator({id, api, read, normalize, special}) {
  let base = structuredClone(read()), busy = false;
  return {
    saved(state) { base = structuredClone(state); },
    // Returns {revision, state, dirty} to apply, or null if there is nothing to do yet.
    async pull(revision, idle = () => true) {
      if (busy) return null;
      busy = true;
      try {
        const {document: latest} = await api("open", null, "?id=" + encodeURIComponent(id));
        if (!(latest.revision > revision) || !idle()) return null;
        const remote = {title: latest.title, content: normalize(latest.content)};
        let state;
        try { state = merge3(base, read(), remote, special); }
        catch (error) {
          if (!(error instanceof MergeConflict)) throw error;
          const choice = await chooseVersion();
          if (!choice) return null;
          state = choice === "mine" ? read() : remote;
        }
        state = structuredClone(state);
        base = structuredClone(remote);
        return {revision: latest.revision, state, dirty: !same(state, remote)};
      } finally { busy = false; }
    },
  };
}
