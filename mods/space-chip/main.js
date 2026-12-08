// The shown space's avatar and name, left of the tabs. my-status shows this
// block only while the sidebar is hidden; the avatar matches the sidebar's.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, theme, shared, run, props, layoutOptions, layout } from "herdr";

// Copied from the spaces mod: how a stored colour name looks on an avatar.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// A colour emoji anywhere in a space's name sets its colour, a softer version of it.
// Same table in my-side/spaces.js.
const EMOJI_HUE = [
  [/🔴|🟥|❤️?|♥️?/u, "#e0403a"], [/🟠|🟧|🧡/u, "#f4900c"], [/🟡|🟨|💛/u, "#fdcb58"],
  [/🟢|🟩|💚/u, "#78b159"], [/🔵|🟦|💙/u, "#55acee"], [/🟣|🟪|💜/u, "#aa8ed6"],
  [/🟤|🟫|🤎/u, "#c1694f"], [/⚫|⬛|🖤/u, "#5c6370"], [/⚪|⬜|🤍/u, "#c8ccd4"],
];
const soften = (hex, under, keep = 0.72) => "#" + [1, 3, 5].map(i => {
  const a = parseInt(hex.slice(i, i + 2), 16), b = parseInt(under.slice(i, i + 2), 16);
  return Math.round(b + (a - b) * keep).toString(16).padStart(2, "0");
}).join("");

const find = (n, id) => !n ? null : n.id === id ? n : (n.children ?? []).reduce((hit, c) => hit ?? find(c, id), null);

export default class SpaceChip extends View {
  render() {
    const t = theme();
    const s = spaces().find((x) => x.active);
    if (!s) return div();
    const color = (shared("space.colors") ?? {})[s.id] ?? "ansi6";
    const hit = EMOJI_HUE.find(([re]) => re.test(s.name));
    // Sheet's sidebar draws plain dots in theme colours unless its Space marks option says letters;
    // the chip draws the same mark so a space looks alike with the sidebar open or closed.
    const plain = props()?.flat && layoutOptions().space_marks !== "letter";
    const fill = hit ? soften(hit[1], t.background) : color.startsWith("#") ? color.slice(0, 7) : ((plain ? null : MARK[color]) ?? t[color]);
    // The block is as wide as the name needs, within reason.
    const px = Math.min(240, 70 + [...s.name].length * 9);
    if (this.px !== px) { this.px = px; run("layout.resize", { id: "space-chip", px }); }
    // props.flat: the sheet layout's tab strip has no bottom line to continue, and sheet-tabs puts its
    // tabs in the bottom 35px of the row, so the chip drops by the rest to share their centre line.
    const row = find(layout(), "tabs-row")?.size?.px ?? 46;
    return h_flex().size_full().pl(12).pr(8).gap(8).items_center().bg(t.chrome)
      .when(Boolean(props()?.flat), el => el.pt(Math.max(0, row - 35))).when(!props()?.flat, el => el.border_b(1).border_color(t.border))
      .child(plain ? div().size(10).flex_none().rounded(3).bg(fill)
        : h_flex().size(20).flex_none().rounded(5).bg(fill).items_center().justify_center()
          .text_size(11).font_bold().text_color("#ffffff").child([...s.name][0]?.toUpperCase() ?? "?"))
      .child(div().flex_1().min_w(0).truncate().text_size(13.5).font_semibold().text_color(t.foreground).child(s.name))
      .child(div().w(1).h(18).flex_none().bg(t.border));
  }
}
