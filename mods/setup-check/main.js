// Opens (or reuses) a Claude tab in the configs space that checks our setup against herdr-app,
// following custom/CHECK.md. Opened from my-status's pill or toast.
import { View, div } from "gpui-kit";
import { spaces, panes, props, closeOverlay, run, hc, shared, setShared, updates, appHome, home, readTextFile, writeTextFile } from "herdr";

// The tracked conversation's id, kept in shared.json (this machine only).
const KEY = "setup-check.session";
const uuid = () => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
  const r = Math.floor(Math.random() * 16);
  return (c === "x" ? r : (r & 3) | 8).toString(16);
});
const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

export default class SetupCheck extends View {
  init(_props, cx) {
    const overlay = props()?.overlay;
    if (!overlay) return;
    // The overlay closes last: closing it first could drop this view and its task.
    cx.spawn(async () => { await this.open(); closeOverlay(overlay); });
  }

  async open() {
    const dir = `${appHome()}/custom`;
    const u = updates();
    const checked = ((await readTextFile(`${dir}/checked`)) ?? "").trim();
    let task = `herdr-app was updated to ${u.app.version}. Read custom/CHECK.md and follow it.`;
    if (checked === u.app.version && u.app.ready) {
      // Before the restart: the new stock files don't exist yet, only the release notes do.
      const path = `${dir}/waiting-notes.json`;
      await writeTextFile(path, JSON.stringify({ installed: u.app.version, waiting: u.app.ready, notes: u.notes }, null, 2) + "\n", await readTextFile(path));
      task = `herdr-app ${u.app.ready} is downloaded but not installed. Read custom/CHECK.md, section "Before the restart", and follow it.`;
    }
    if (await this.reuse(task)) return;
    // No tab left: resume the tracked conversation in a new tab, or start one whose id we pick, so
    // a later check can find it again.
    let id = shared(KEY);
    const flag = id ? `--resume ${id}` : `--session-id ${(id = uuid())}`;
    setShared(KEY, id);
    const space = spaces().find((s) => s.folder === `${home()}/.config`)?.id;
    // Through a login shell: herdr-core's PATH lacks ~/.local/bin, where claude lives.
    run("tab.new", { ...(space ? { space } : {}), name: "setup check", folder: appHome(),
      argv: ["/bin/zsh", "-lic", `claude ${flag} ${quote(task)}; exec /bin/zsh -l`] });
  }

  // A "setup check" tab on this computer, in any space, keeps the conversation: the task goes to its
  // Claude, or resumes its session if Claude has exited there.
  async reuse(task) {
    const found = [];
    for (const s of spaces().filter((s) => !s.machine)) for (const t of s.tabs) {
      const pane = t.name === "setup check" && panes().find((p) => p.tab === t.id && p.terminal);
      if (!pane) continue;
      const rec = JSON.parse((await readTextFile(`${home()}/.local/state/herdr-resume/${pane.terminal}.json`)) ?? "null");
      found.push({ pane, id: /^[\w-]{8,}$/.test(rec?.session_id ?? "") ? rec.session_id : null });
    }
    const hit = found.find((f) => f.id && f.id === shared(KEY)) ?? found[0];
    if (!hit) return false;
    const { pane } = hit, id = hit.id ?? shared(KEY);
    if (id) setShared(KEY, id);
    run("tab.select", { id: pane.tab });
    run("pane.focus", { pane: pane.pane });
    await hc(["send", pane.terminal, /^claude/.test(pane.app ?? "") ? task
      : `cd ${quote(appHome())} && claude ${id ? `--resume ${id}` : "--continue"} ${quote(task)}`]);
    return true;
  }

  render() {
    return div();
  }
}
