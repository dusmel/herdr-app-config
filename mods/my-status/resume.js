// Resumes the agent session each terminal lost to a reboot or core crash, by its id.
// Records live in ~/.local/state/herdr-resume/<terminal>.json (the session) and .end (how it
// ended), written off the agents' hot path:
// - Claude: two hooks in ~/.claude/settings.json, SessionStart async; both skip `claude -p`.
// - opencode: ~/.config/opencode/plugins/herdr-resume.js, in process; skips `opencode run`.
// - Any agent: a zsh prompt hook in ~/.zshrc renames the record to .done when you're back
//   at a prompt after it, since a quit returns to the shell and a shutdown doesn't.
import { hc, exec, home, readTextFile, focused } from "herdr";

const SHELL = /^-?(zsh|bash|fish|sh)$/;
// A deliberate end: nothing to bring back.
const ENDED = ["prompt_input_exit", "logout", "clear"];
// Claude's hook input has no app field.
const RESUME = { claude: (id) => `claude --resume ${id}`, opencode: (id) => `opencode -s ${id}` };
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
// Seconds in a ps etime: [[dd-]hh:]mm:ss.
const age = (et) => {
  const [d, rest] = et.includes("-") ? et.split("-") : ["0", et];
  return rest.split(":").map(Number).reduce((a, n) => a * 60 + n, 0) + Number(d) * 86400;
};

// Terminals with a shell in front that started after the agent last wrote the record: the
// core put the shell there when it lost the program. A shell you ran an agent from is older.
export async function lost() {
  const dir = `${home()}/.local/state/herdr-resume`;
  const live = (json((await hc(["ls", "--json"])).stdout)?.terminals ?? []).filter((t) => t.state === "live" && SHELL.test(t.agent ?? ""));
  const out = [];
  for (const t of live) {
    const file = `${dir}/${t.address}.json`;
    const rec = json(await readTextFile(file));
    const app = rec?.app ?? "claude";
    if (!/^[\w-]{8,}$/.test(rec?.session_id ?? "") || !rec.cwd || !RESUME[app]) continue;
    const end = json(await readTextFile(`${dir}/${t.address}.end`));
    if (end?.session_id === rec.session_id && ENDED.includes(end.reason)) continue;
    const pid = json((await hc(["get", t.address, "--json"])).stdout)?.pid;
    if (!pid) continue;
    const r = await exec("/bin/sh", ["-c", 'ps -o etime= -p "$1"; stat -f %m "$2"', "sh", String(pid), file]).catch(() => null);
    const [et, mtime] = (r?.stdout ?? "").trim().split(/\s+/);
    if (!et || !mtime) continue;
    if (Date.now() - age(et) * 1000 > Number(mtime) * 1000 - 1000) out.push({ terminal: t.address, id: rec.session_id, cwd: rec.cwd, app });
  }
  return out;
}

// One at a time, the focused terminal first, each after the one before is ready, so a
// restart doesn't start every agent at once.
export async function resumeLost() {
  if (resumeLost.busy) return;
  resumeLost.busy = true;
  try {
    const here = focused()?.terminal;
    const todo = (await lost()).sort((a, b) => (b.terminal === here) - (a.terminal === here));
    for (const x of todo) {
      await hc(["send", x.terminal, `cd ${quote(x.cwd)} && ${RESUME[x.app](x.id)}`]);
      await hc(["wait", x.terminal, "--timeout", "25"]).catch(() => null);
    }
  } finally {
    resumeLost.busy = false;
  }
}
