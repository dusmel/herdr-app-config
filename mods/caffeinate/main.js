// Keeps the Mac awake with caffeinate. Two popups: the preset menu (the chip's click, or
// mod.open:caffeinate from the palette) and, with props.view "hover", who holds sleep off
// (props.rows, read by the chip first so the popup opens at its exact height).
// shared "caffeinate" is { pid, until (ms, null = until off), screen } while ours runs;
// my-status draws the chip from it.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, shared, setShared, props, closeOverlay } from "herdr";
import { PRESETS, label, clock, running, current, start, stop } from "./lib.js";

// 41:23, or 1:41:23 past an hour.
const countdown = (ms) => {
  const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
  const two = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
};

export default class Caffeinate extends View {
  init(_props, cx) {
    this.hover = props()?.view === "hover";
    this.handle = cx.focus_handle();
    // Seconds tick only while this popup is open and ours has an end; it closes when the pointer leaves.
    if (this.hover) { if (current()?.until) cx.timer.every(1000, (cx) => cx.notify()); return; }
    this.screen = shared("caffeinate.screen") ?? true;
    this.handle.focus();
  }

  // Also runs when the popup closes any other way (Esc, a click beside it).
  close() {
    if (this.hover) setShared("caffeinate.in", null);
    setShared(this.hover ? "caffeinate.pop" : "caffeinate.menu", null);
    closeOverlay(props().overlay);
  }

  // The work comes before close(): closing ends the mod.
  async pick(i) {
    const s = running();
    const m = PRESETS[i];
    if (m === undefined) return;
    const plus = i === 0 && s?.until;
    await start(plus ? s.until + 30 * 60000 : m ? Date.now() + m * 60000 : null, this.screen);
    this.close();
  }

  async toggleScreen(cx) {
    this.screen = !this.screen;
    setShared("caffeinate.screen", this.screen);
    const s = running();
    if (s) await start(s.until, this.screen);
    cx.notify();
  }

  async off() {
    await stop(true);
    this.close();
  }

  render() {
    return this.hover ? this.renderHover() : this.renderMenu();
  }

  renderMenu() {
    const t = theme();
    const s = current();
    const theirs = s && !running() ? ` · ${s.by}` : "";
    const left = s?.until ? Math.ceil((s.until - Date.now()) / 60000) : null;
    const chosen = s && !theirs && (s.until ? -1 : 4);
    const pill = (text, i) => div().id(`cf-${i}`).h(26).px(10).flex().items_center().rounded(6).border_1().text_size(12).cursor_pointer()
      .border_color(i === chosen ? t.accent : t.border).text_color(i === chosen ? t.accent : t.foreground)
      .hover((el) => el.bg(t.hover))
      .on_click(() => this.pick(i))
      .child(text);
    const names = PRESETS.map((m, i) => (i === 0 && running()?.until ? "+30m" : label(m)));
    return v_flex().id("caffeinate").track_focus(this.handle).size_full().p(12).gap(12).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") return this.close();
        if (/^[1-5]$/.test(e.key)) return this.pick(Number(e.key) - 1);
        if (e.key === "s") return this.toggleScreen(cx);
        if (e.key === "x" && s) return this.off();
      })
      .child(h_flex().gap(8).items_center()
        .child(svg(s ? "mods/caffeinate/cup-hot.svg" : "mods/caffeinate/cup.svg").size(16).text_color(s ? t.accent : t.dim))
        .child(div().flex_1().child(!s ? "Keep this Mac awake" : (left ? `On · ${left} min left` : "On until you turn it off") + theirs))
        .when(Boolean(s?.until), (el) => el.child(div().text_size(12).text_color(t.muted).child(`ends ${clock(s.until)}`))))
      .child(h_flex().gap(6).children(names.map(pill)))
      .child(h_flex().id("cf-screen").gap(10).items_center().cursor_pointer().on_click((_e, cx) => this.toggleScreen(cx))
        .child(div().size(14).flex_none().rounded(3).border_1().border_color(this.screen ? t.accent : t.border).bg(this.screen ? t.accent : t.popover)
          .flex().items_center().justify_center().text_size(10).font_bold().text_color(t.popover).child(this.screen ? "✓" : ""))
        .child("Keep the screen on"))
      .when(Boolean(s), (el) => el.child(div().id("cf-off").h(30).flex().items_center().justify_center().rounded(6).border_1().border_color(t.ansi1)
        .text_size(12).text_color(t.ansi1).cursor_pointer().hover((el) => el.bg(t.hover)).on_click(() => this.off()).child("Turn off")))
      .child(div().text_size(11).text_color(t.dim).child(s ? "1–5 pick · s screen · x off · Esc" : "1–5 pick · s screen · Esc"));
  }

  renderHover() {
    const t = theme();
    const rows = props()?.rows ?? [];
    const ours = current();
    const row = (r, i) => h_flex().id(`cfh-${i}`).h(20).flex_none().gap(12).items_center()
      .child(div().flex_1().min_w(0).truncate().child(r.who))
      .child(div().w(110).flex_none().text_color(r.ours ? t.accent : t.foreground).child(["screen", "system"].filter((h) => r.holds.includes(h)).join(", ")))
      .child(div().w(96).flex_none().text_color(t.muted).child(r.until));
    const head = h_flex().h(18).flex_none().gap(12).items_center().text_color(t.muted)
      .child(div().flex_1().child("Who")).child(div().w(110).flex_none().child("Holds")).child(div().w(96).flex_none().child("Until"));
    // Heights are fixed so lib.js hoverHeight matches. "caffeinate.in" tells the chip the
    // pointer made it here, so leaving the cup doesn't close us.
    return v_flex().id("caffeinate-hover").size_full().p(12).gap(8).bg(t.popover).text_size(12).text_color(t.foreground)
      .on_hover((on) => { if (on) setShared("caffeinate.in", true); else this.close(); })
      .child(h_flex().h(18).flex_none().items_center()
        .child(div().flex_1().text_size(13).font_semibold().child("Keeping this Mac awake"))
        .when(Boolean(ours), (el) => el.child(div().text_size(13).font_semibold().text_color(t.accent).child(ours.until ? `${countdown(ours.until - Date.now())} left` : "until off"))))
      .when(!rows.length, (el) => el.child(div().h(16).flex_none().text_color(t.muted).child("Nothing. The Mac sleeps on its usual timers.")))
      .when(rows.length > 0, (el) => el.child(v_flex().flex_none().gap(4).child(head).children(rows.map(row))))
      .child(div().h(1).flex_none().bg(t.border))
      .child(div().h(16).flex_none().text_color(t.ansi3).child("Closing the lid sleeps the Mac anyway."));
  }
}
