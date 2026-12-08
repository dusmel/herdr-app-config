// Toggles between the shown layout (mine or sheet) and layouts/zen.json: mine with the
// sidebar, tab bar and right panel hidden. Leaving goes back to where it came from.
import { View, div } from "gpui-kit";
import { props, closeOverlay, run, shared, setShared } from "herdr";

export default class Zen extends View {
  init() {
    const overlay = props()?.overlay;
    if (!overlay) return;
    closeOverlay(overlay);
    if (shared("layout") === "zen") return run("layout.switch", { name: shared("zen.from") ?? "mine" });
    setShared("zen.from", shared("layout"));
    run("layout.switch", { name: "zen" });
    // Toggles made inside Zen are remembered; start it bare each time.
    for (const id of ["sidebar", "tabs", "panel"]) run("layout.hide", { id });
  }
  render() { return div(); }
}
