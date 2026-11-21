// cmd-m: WezTerm's pane select. Each pane in the shown tab gets a letter in its
// header (my-pane draws it from shared pane.pick); press it to focus and zoom that pane.
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { panes, focused, props, closeOverlay, run, theme, setShared, checking } from "herdr";

const KEYS = "asdfghjklqwertyuiop";

export default class PanePick extends View {
  init(_props, cx) {
    const tab = focused()?.tab;
    this.list = panes().filter((p) => p.tab === tab);
    this.letters = Object.fromEntries(this.list.map((p, i) => [KEYS[i], p.pane]));
    setShared("pane.pick", Object.fromEntries(this.list.map((p, i) => [p.pane, KEYS[i]])));
    // A zoom hides the other headers and their letters: unzoom while picking.
    this.zoomed = this.list.find((p) => p.zoomed)?.pane;
    if (this.zoomed && !checking()) run("pane.zoom", { pane: this.zoomed });
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  // Herdr calls this when the popup goes. Without a pick (Esc, a click elsewhere) the old zoom comes back.
  close() {
    setShared("pane.pick", null);
    if (!this.picked && this.zoomed && !checking()) run("pane.zoom", { pane: this.zoomed });
  }

  pick(pane) {
    this.picked = true;
    closeOverlay(props().overlay);
    // pane.zoom focuses the pane too. A lone pane has nothing to hide.
    run(this.list.length > 1 ? "pane.zoom" : "pane.focus", { pane });
  }

  render() {
    const t = theme();
    return v_flex()
      .id("pane-pick")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const pane = this.letters[e.key];
        if (pane) this.pick(pane);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.stop_propagation();
      })
      .w_full()
      .p(12)
      .gap(4)
      .bg(t.popover)
      .text_size(12)
      .text_color(t.dim)
      .child(div().text_color(t.foreground).child("Press a pane's letter to zoom it"))
      .child(`${KEYS[0]}–${KEYS[Math.max(0, this.list.length - 1)]}, Esc to cancel`);
  }
}
