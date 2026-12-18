// Clicking herdr-pane://<id> shows that pane, in any space. <id> is a terminal address as `herdr-app ls`
// prints it (t12, intel/t2) or a pane id (p0088...). Print links with `pane-link <id>`.
import { run } from "herdr";

export async function handleLink({ link }) {
	if (link.kind !== "url") return "pass";
	const id = decodeURIComponent(link.url.slice("herdr-pane://".length)).replace(/\/+$/, "");
	await run("pane.focus", /^p[0-9a-f]{8,}$/.test(id) ? { pane: id } : { terminal: id });
	return "handled";
}
