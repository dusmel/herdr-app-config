// Shared by the caffeinate mod and the chip in my-status. mods/my-status/caffeinate-lib.js is a copy
// (a mod cannot import outside its folder): change both.
import { shared, setShared, exec, notify, spaces, home } from "herdr";

export const PRESETS = [30, 60, 120, 240, 0];
export const label = (m) => (m === 0 ? "∞" : m < 60 ? `${m}m` : `${m / 60}h`);
export const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);

export function running() {
  const s = shared("caffeinate");
  return s?.pid && (!s.until || s.until > Date.now()) ? s : null;
}

// Checks the pid is still caffeinate before killing it: a pid can be reused.
export async function stop() {
  const s = shared("caffeinate");
  if (s?.pid) await exec("/bin/sh", ["-c", 'ps -p "$1" -o comm= | grep -q caffeinate && kill "$1"', "sh", String(s.pid)]).catch(() => null);
  setShared("caffeinate", null);
}

// -w ties it to the herdr-app process ($PPID of this shell), so quitting the app ends it.
export async function start(until, screen) {
  await stop();
  const args = ["-i", ...(screen ? ["-d"] : []), ...(until ? ["-t", String(Math.max(60, Math.round((until - Date.now()) / 1000)))] : [])];
  const r = await exec("/bin/sh", ["-c", 'caffeinate "$@" -w "$PPID" </dev/null >/dev/null 2>&1 & echo $!', "sh", ...args]).catch((e) => ({ stdout: "", stderr: String(e) }));
  const pid = Number(r.stdout.trim());
  if (pid) setShared("caffeinate", { pid, until, screen });
  else notify({ title: "caffeinate did not start", body: r.stderr.slice(0, 200), level: "error", timeout: 4000 });
}

const HOLDS = { PreventUserIdleSystemSleep: "system", PreventSystemSleep: "system", PreventUserIdleDisplaySleep: "screen", NoDisplaySleepAssertion: "screen", NoIdleSleepAssertion: "system" };

// One row per process holding sleep off. A caffeinate is named by its parent (claude) and
// the space its folder belongs to. Runs pmset, ps and lsof once, when the popup opens.
export async function holders() {
  const r = await exec("/bin/sh", ["-c", "pmset -g assertions; echo @@; ps -A -o pid=,ppid=,comm="]);
  const [pm, ps] = r.stdout.split("\n@@\n");
  const proc = new Map(ps.trim().split("\n").map((l) => l.trim().split(/\s+/)).map(([pid, ppid, ...c]) => [pid, { ppid, name: c.join(" ").split("/").pop() }]));
  const byPid = new Map();
  for (const m of pm.slice(pm.indexOf("Listed by owning process")).matchAll(/pid (\d+)\(([^)]+)\): \[[^\]]+\] \S+ (\w+) named: "([^"]*)"/g)) {
    const [, pid, name, type, what] = m;
    if (!HOLDS[type] || name === "powerd") continue;
    const row = byPid.get(pid) ?? { pid, name, what, holds: new Set() };
    row.holds.add(HOLDS[type]);
    byPid.set(pid, row);
  }
  const rows = [...byPid.values()];
  const parents = rows.filter((r) => r.name === "caffeinate").map((r) => proc.get(r.pid)?.ppid).filter(Boolean);
  const cwd = new Map();
  if (parents.length) {
    const l = await exec("lsof", ["-a", "-d", "cwd", "-Fn", "-p", parents.join(",")]).catch(() => ({ stdout: "" }));
    let p = null;
    for (const line of l.stdout.split("\n")) { if (line[0] === "p") p = line.slice(1); if (line[0] === "n" && p) cwd.set(p, line.slice(1)); }
  }
  const where = (dir) => {
    if (!dir) return "";
    const s = spaces().filter((s) => !s.machine && s.folder && (dir === s.folder || dir.startsWith(s.folder + "/"))).sort((a, b) => b.folder.length - a.folder.length)[0];
    return s?.name ?? (dir === home() ? "~" : dir.split("/").pop());
  };
  const ours = running();
  return rows.map((r) => {
    if (String(ours?.pid) === r.pid) return { who: "herdr", holds: [...r.holds], until: ours.until ? clock(ours.until) : "until off", ours: true };
    if (r.name === "caffeinate") {
      const parent = proc.get(proc.get(r.pid)?.ppid);
      const by = parent?.name ?? "caffeinate";
      const place = where(cwd.get(proc.get(r.pid)?.ppid));
      return { who: place ? `${by} · ${place}` : by, holds: [...r.holds], until: by === "claude" ? "while working" : "" };
    }
    return { who: r.name, holds: [...r.holds], until: "" };
  }).sort((a, b) => (b.ours ? 1 : 0) - (a.ours ? 1 : 0)).slice(0, 8);
}

// The hover popup's height for n rows: padding, title, table (or the empty line), rule, warning.
export const hoverHeight = (n) => 2 + 24 + 18 + 8 + (n ? 18 + 24 * n : 16) + 8 + 1 + 8 + 16;
