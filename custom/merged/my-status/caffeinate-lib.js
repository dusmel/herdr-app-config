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
export async function stop(theirs = false) {
  const kill = (pid) => exec("/bin/sh", ["-c", 'ps -p "$1" -o comm= | grep -q caffeinate && kill "$1"', "sh", String(pid)]).catch(() => null);
  const s = shared("caffeinate");
  if (s?.pid) await kill(s.pid);
  setShared("caffeinate", null);
  const o = shared("caffeinate.outside");
  if (theirs && o?.pid) { await kill(o.pid); setShared("caffeinate.outside", null); }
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
  const proc = new Map(ps.trim().split("\n").map((l) => l.trim().split(/\s+/)).map(([pid, ppid, ...c]) => [pid, { ppid, name: appName(c.join(" ")) }]));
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
      const out = shared("caffeinate.outside");
      const until = by === "claude" ? "while working" : String(out?.pid) === r.pid ? (out.until ? clock(out.until) : "until off") : "";
      return { who: place && place !== "/" ? `${by} · ${place}` : by, holds: [...r.holds], until };
    }
    return { who: r.name, holds: [...r.holds], until: "" };
  }).sort((a, b) => (b.ours ? 1 : 0) - (a.ours ? 1 : 0)).slice(0, 8);
}

// Seconds in a ps etime: [[dd-]hh:]mm:ss.
const age = (et) => {
  const [d, rest] = et.includes("-") ? et.split("-") : ["0", et];
  return rest.split(":").map(Number).reduce((a, n) => a * 60 + n, 0) + Number(d) * 86400;
};
// Raycast's process is "Raycast Helper (Extensions)".
const appName = (comm) => (comm ?? "").split("/").pop().replace(/ Helper.*$/, "");

const OUTSIDE = String.raw`ps -A -o pid=,ppid=,etime=,args= | awk '$4 ~ /(^|\/)caffeinate$/' | while read -r pid ppid et cmd; do w=$(echo "$cmd" | sed -n 's/.* -w \([0-9]*\).*/\1/p'); printf '%s|%s|%s|%s|%s\n' "$pid" "$et" "$cmd" "$(ps -o comm= -p "$ppid")" "$([ -n "$w" ] && ps -o comm= -p "$w")"; done`;

// A caffeinate someone else started (Raycast, a terminal): the one that lasts longest, or null.
// Claude's own are left out: it renews `-i -t 300` while it works, which the steaming cup shows.
// One with -w is named by the process it waits on, so /mel's hold reads "claude", not "launchd".
export async function outside() {
  const r = await exec("/bin/sh", ["-c", OUTSIDE]);
  const now = Date.now();
  const ours = shared("caffeinate")?.pid;
  const runs = r.stdout.trim().split("\n").filter(Boolean).map((l) => {
    const [pid, et, cmd, parent, waits] = l.split("|");
    const t = /(?:^|\s)-t\s+(\d+)/.exec(cmd);
    return { pid: Number(pid), until: t ? now - age(et) * 1000 + Number(t[1]) * 1000 : null, screen: /(?:^|\s)-[a-z]*d/.test(cmd), by: appName(waits || parent), claudes: appName(parent) === "claude" };
  }).filter((x) => x.pid !== ours && !x.claudes && (!x.until || x.until > now)).map(({ claudes, ...x }) => x);
  return runs.sort((a, b) => (b.until ?? Infinity) - (a.until ?? Infinity))[0] ?? null;
}

// Stores outside() in shared "caffeinate.outside", writing only on a real change: every write re-renders every mod.
export async function scan() {
  const o = await outside().catch(() => null);
  const was = shared("caffeinate.outside") ?? null;
  const same = o?.pid === was?.pid && o?.screen === was?.screen && Math.abs((o?.until ?? 0) - (was?.until ?? 0)) < 2000;
  if (!same) setShared("caffeinate.outside", o);
}

// The run the chip shows: ours, else someone else's that hasn't ended.
export function current() {
  const o = shared("caffeinate.outside");
  return running() ?? (o && (!o.until || o.until > Date.now()) ? o : null);
}

// The hover popup's height for n rows: padding, title, table (or the empty line), rule, warning.
export const hoverHeight = (n) => 2 + 24 + 18 + 8 + (n ? 18 + 24 * n : 16) + 8 + 1 + 8 + 16;
