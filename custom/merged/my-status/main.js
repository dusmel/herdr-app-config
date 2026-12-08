import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, focused, shared, setShared, layout, updates, appHome, readTextFile, watchFolder, notify, exec, home, openOverlay, closeOverlay } from "herdr";
import { holders, hoverHeight, current, scan } from "./caffeinate-lib.js";
import { resumeLost } from "./resume.js";

// a toward b by f, for #rrggbb colours.
const mix = (a, b, f) => {
  const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  if (!/^#[0-9a-f]{6}/i.test(a ?? "") || !/^#[0-9a-f]{6}/i.test(b ?? "")) return f < 0.5 ? a : b;
  const [x, y] = [p(a), p(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * f).toString(16).padStart(2, "0")).join("");
};

function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

export default class WorkspaceStatus extends View {
  // The palette key as actually bound, not a hardcoded one; without a
  // binding the hint stays useful ("commands") instead of lying.
  hint(t) {
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const key = formatShortcut(b?.keys, window()?.platform === "macos");
    return key ? `${key}  commands` : "commands";
  }

  // Remembers the last 50 focused panes, newest first, for pane-jump (alt-tab) and the
  // palette's "Go to pane id…". This bar is always on screen, so it sees every focus change.
  track() {
    const f = focused();
    if (!f?.pane) return;
    const recent = shared("pane.recent") ?? [];
    if (recent[0] === f.pane) return;
    setShared("pane.recent", [f.pane, ...recent.filter((p) => p !== f.pane)].slice(0, 50));
  }

  // The space chip stands in for the sidebar while it is hidden.
  chip() {
    const find = (n, id) => n?.id === id ? n : (n?.children ?? []).reduce((f, c) => f ?? find(c, id), null);
    const root = layout();
    const want = Boolean(find(root, "sidebar")?.hidden);
    const chip = find(root, "space-chip");
    if (chip && !chip.hidden !== want) run(want ? "layout.show" : "layout.hide", { id: "space-chip" });
  }

  // What the setup check still owes: after an install until `reclone done`, or
  // for a downloaded update until `reclone prechecked`. Null when nothing is owed.
  owed() {
    const u = updates().app;
    if (this.checked === undefined) return null;
    if (this.checked !== u.version) return { key: u.version, pill: `herdr-app ${u.version}: check my setup`,
      title: `herdr-app ${u.version}: check your setup`, body: "Our copies of stock mods don't get updates. An agent can redo them and suggest changes." };
    if (u.ready && this.prechecked !== u.ready) return { key: `pre-${u.ready}`, pill: `herdr-app ${u.ready} ready: check before restart`,
      title: `herdr-app ${u.ready} is ready: check before restarting`, body: "An agent reads its release notes against our setup and says what will need redoing." };
    return null;
  }

  // The keep-awake chip (mods/caffeinate). Ours running: a hot cup and the time left, yellow
  // under 5 minutes. Off: a dim cup, steaming while an agent works (Claude holds sleep off then).
  // The time left changes once a minute, so one timer waits for that minute, and only while on.
  awake(t, list, cx) {
    // One caffeinate started elsewhere (Raycast) is found with one ps when the window comes
    // back to the front, which is where you started it from; no timer.
    const active = window()?.active;
    if (active && this.wasActive === false) cx.spawn(() => scan());
    this.wasActive = active;
    const s = current();
    const now = Date.now();
    const on = Boolean(s);
    const left = on && s.until ? Math.ceil((s.until - now) / 60000) : null;
    if (left && !this.tick) this.tick = cx.timer.after(s.until - now - (left - 1) * 60000 + 50, (cx) => {
      this.tick = null;
      for (const k of ["caffeinate", "caffeinate.outside"]) if (shared(k)?.until <= Date.now()) setShared(k, null);
      cx.notify();
    });
    const time = left === null ? "∞" : left < 60 ? `${left}m` : `${Math.floor(left / 60)}h${left % 60 ? String(left % 60).padStart(2, "0") : ""}`;
    const tone = left !== null && left <= 5 ? t.ansi3 : t.accent;
    const icon = on ? "cup-hot" : list.some((a) => a.status === "working") ? "cup-steam" : "cup";
    const pop = (spec) => (this.cupAt ? openOverlay({ ...spec, kind: "popup", at: { x: this.cupAt.x, y: Math.max(8, this.cupAt.y - spec.height - 4) } }) : null);
    // Hover: read who holds sleep off first, then open at the rows' exact height. Leaving the
    // cup closes it unless the pointer reached the popup within 300 ms.
    const hover = async () => {
      if (this.reading || shared("caffeinate.pop") || shared("caffeinate.menu")) return;
      this.reading = true;
      await scan();
      const rows = await holders().catch(() => []);
      this.reading = false;
      if (!this.overCup || shared("caffeinate.menu")) return;
      setShared("caffeinate.pop", pop({ mod: "caffeinate", props: { view: "hover", rows }, width: 420, height: hoverHeight(rows.length) }));
    };
    return h_flex().id("caffeinate").h(18).px(6).gap(5).items_center().rounded(5).border_1().cursor_pointer()
      .border_color(on ? mix(t.chrome, tone, 0.5) : t.chrome).when(on, (el) => el.bg(mix(t.chrome, tone, 0.14)))
      .on_mouse_move((e) => { this.cupAt = e.bounds; this.overCup = true; hover(); })
      .on_hover((over, cx) => {
        this.overCup = over;
        if (over) return;
        cx.timer.after(300, () => {
          const id = shared("caffeinate.pop");
          if (this.overCup || !id || shared("caffeinate.in")) return;
          setShared("caffeinate.pop", null);
          closeOverlay(id);
        });
      })
      .on_click(() => {
        const id = shared("caffeinate.pop");
        if (id) { setShared("caffeinate.pop", null); closeOverlay(id); }
        const height = on ? 190 : 150;
        const menu = pop({ mod: "caffeinate", width: 330, height });
        if (menu) setShared("caffeinate.menu", menu); else run("mod.open", { name: "caffeinate" });
      })
      .child(svg(`mods/caffeinate/${icon}.svg`).size(14).text_color(on ? tone : t.dim))
      .when(on, (el) => el.child(div().text_color(left !== null && left <= 5 ? t.ansi3 : t.foreground).child(time)));
  }

  // A pill here and one toast per version, both opening setup-check.
  // custom/CHECK.md is what the agent follows.
  init(_props, cx) {
    // Popups don't outlive a restart, and caffeinate -w ends with the app; clear what says otherwise.
    setShared("caffeinate.pop", null);
    setShared("caffeinate.menu", null);
    setShared("caffeinate.in", null);
    const awake = shared("caffeinate");
    if (awake?.pid) cx.spawn(async () => {
      const r = await exec("ps", ["-p", String(awake.pid), "-o", "comm="]).catch(() => null);
      if (!r?.stdout.includes("caffeinate")) setShared("caffeinate", null);
    });
    cx.spawn(() => scan());
    // Bring back the Claude sessions a reboot or core crash cut off. Once more in 15 s, in
    // case the core is still putting shells back; a second pass finds nothing to redo.
    cx.spawn(() => resumeLost());
    cx.timer.after(15000, (cx) => cx.spawn(() => resumeLost()));
    const dir = `${appHome()}/custom`;
    const load = async () => {
      this.checked = ((await readTextFile(`${dir}/checked`)) ?? "").trim();
      this.prechecked = ((await readTextFile(`${dir}/prechecked`)) ?? "").trim();
      const o = this.owed();
      if (o && shared("setup.notified") !== o.key) {
        setShared("setup.notified", o.key);
        notify({ title: o.title, body: o.body, level: "warning", action: { name: "mod.open", args: { name: "setup-check" } } });
      }
      cx.notify();
    };
    cx.spawn(async () => { await load(); for (;;) { await watchFolder(dir); await load(); } });
  }

  render(cx) {
    this.track();
    this.chip();
    const t = theme();
    const space = spaces().find(s => s.active);
    const list = agents();
    const needs = list.filter(a => a.status === "blocked").length;
    const owed = this.owed();
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    // A thin line between groups; atlas-chip draws the same one on its left.
    const sep = () => div().w(1).h(14).flex_none().bg(t.border);
    return h_flex().size_full().px(14).gap(12).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), el => el.child(sep()).child(label("branch", space.branch)))
      .child(sep())
      .child(h_flex().gap(6).items_center().child(div().size(6).rounded(3).bg(t.dim)).child(`${list.length} ${list.length === 1 ? "agent" : "agents"}`)
        .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`· ${needs} ${needs === 1 ? "needs" : "need"} you`))))
      .child(sep())
      .child(this.awake(t, list, cx))
      .when(Boolean(owed), el => el.child(
        div().id("setup-check").px(8).h(18).flex().items_center().rounded(5).bg(t.accent).text_color(t.chrome).font_semibold()
          .on_click(() => run("mod.open", { name: "setup-check" })).child(owed.pill)))
      .child(div().flex_1())
      // Opens our manual, reusing its browser tab (html-docs' open-doc script).
      .child(h_flex().id("manual").gap(5).items_center().text_color(t.accent).cursor_pointer().hover(el => el.text_color(t.foreground))
        .on_click(() => exec("/opt/homebrew/bin/node", [`${home()}/.agents/skills/html-docs/open-doc.mjs`,
          `${home()}/MEGA/Documents/atlas/repos/herdr/herdr-app/manual.html`])).child(svg("mods/my-status/help.svg").size(13)).child("manual"))
      .child(sep())
      .child(div().id("palette").text_color(t.dim).on_click(() => run("app.palette")).child(this.hint(t)));
  }
}
