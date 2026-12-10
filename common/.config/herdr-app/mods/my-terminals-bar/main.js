// Terminals layout's draggable top bar: tabs and window controls (spaces live in spaces-bar).
// Click a tab to switch to it. Drag a tab to reorder it.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, agents, run, theme, home, openOverlay, window as win } from "herdr";

const C = {
  tray: "#1d1f22",
  // The shown tab stands out; a hovered one only hints, so the two never look alike.
  tab: "#34373c",
  tabEdge: "#4a4d53",
  hover: "#ffffff07",
  edge: "#383b40",
  chip: "#252628",
  text: "#e8e9eb",
  dim: "#8b8f95",
};

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

// The pane a tab's tab speaks for: the focused one, else its agent, else the first.
function lead(all, id) {
  const mine = all.filter((p) => p.tab === id);
  return mine.find((p) => p.focused) ?? mine.find((p) => p.program?.agent) ?? mine[0];
}

// The program's tile from the app's table: its color, its glyph (or logo) on it.
function tile(t, p) {
  const g = p?.program;
  const dot = p?.status && p.status !== "idle" ? t[p.status] : null;
  return div()
    .relative()
    .flex_none()
    .w(26)
    .h(26)
    .rounded(7)
    .border_1()
    .border_color("#ffffff14")
    .bg(g?.tile ?? C.chip)
    .flex()
    .items_center()
    .justify_center()
    .when(Boolean(g?.icon), (el) =>
      el.child(g.tint ? svg(g.icon).size(15).text_color(g.color ?? C.text) : image(g.icon).w(15).h(15)),
    )
    .when(Boolean(dot), (el) =>
      el.child(div().absolute().top(-4).right(-4).w(11).h(11).rounded_full().border_2().border_color(C.tray).bg(dot)),
    );
}

// A control in the draggable bar: the press is its own, not the window's
// (a right press there would open the system's window menu).
function own(el) {
  return el.on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_mouse_down("right", (_e, cx) => cx.stop_propagation());
}

function windowButton(id, icon, command) {
  return own(
    div()
      .id(id)
      .flex_none()
      .w(24)
      .h(24)
      .rounded_full()
      .flex()
      .items_center()
      .justify_center()
      .bg(C.chip)
      .text_color(C.dim)
      .cursor_pointer()
      .hover((s) => s.bg(C.edge).text_color(C.text))
      .on_click(() => run(command))
      .child(svg(`mods/my-terminals-bar/${icon}.svg`).size(14)),
  );
}

function iconButton(id, icon, onClick) {
  return own(div())
    .id(id)
    .flex_none()
    .p(7)
    .rounded(8)
    .text_color(C.dim)
    .cursor_pointer()
    .hover((s) => s.bg(C.chip).text_color(C.text))
    .on_click(onClick)
    .child(svg(`mods/my-terminals-bar/${icon}.svg`).size(17));
}

// The agent's state, drawn on the corner of its icon: working spins, blocked asks, done dots, idle rings.
// The same marks as spaces-bar.
function badge(t, status) {
  const corner = (el) => el.absolute().bottom(-3).right(-4);
  if (status === "working") return corner(svg("mods/workspace-chrome/spinner.svg").size(10).text_color(t.working).spin(900));
  if (status === "blocked")
    return corner(div().size(11).rounded_full().bg(t.blocked).text_size(8.5).font_bold().text_color(C.tray).flex().items_center().justify_center().child("!"));
  if (status === "done") return corner(div().size(8).rounded_full().border_1().border_color(C.tray).bg(t.done));
  return corner(div().size(7).rounded_full().border(1.5).border_color(t.idle ?? t.dim).bg(C.tray));
}

function agentIcon(t, a) {
  const g = a.program;
  return div()
    .relative()
    .flex_none()
    .size(16)
    .flex()
    .items_center()
    .justify_center()
    .when(Boolean(g?.icon), (el) => el.child(g.tint ? svg(g.icon).size(14).text_color(g.color ?? C.text) : image(g.icon).w(14).h(14)))
    .when(!g?.icon, (el) => el.child(div().size(8).rounded_full().bg(C.dim)))
    .child(badge(t, a.status));
}

export default class TerminalsBar extends View {
  init() {
    this.pressed = null;
    this.over = null;
  }

  render() {
    const t = theme();
    const space = spaces().find((p) => p.active);
    if (!space) return div();
    const all = panes();
    const running = agents();
    const w = win() ?? {};

    const fromIndex = this.pressed === null ? -1 : space.tabs.findIndex((x) => x.id === this.pressed);

    const tab = (c, i) => {
      const p = lead(all, c.id);
      const where = folder(p?.cwd);
      let mine = running.filter((a) => a.tab === c.id);
      // A lone agent in the focused pane already shows in the tile, so the set leaves it out.
      if (mine.length === 1 && p?.focused && mine[0].pane === p.pane) mine = [];
      return h_flex()
        .id(`tm-${c.id}`)
        .relative()
        .flex_shrink(1)
        .w(260)
        .min_w(0)
        .h_full()
        .pl(5)
        .pr(12)
        .gap(9)
        .items_center()
        .rounded(13)
        .border_1()
        .cursor_pointer()
        .text_size(13)
        .when(c.active, (el) => el.bg(C.tab).border_color(C.tabEdge))
        .when(!c.active, (el) => el.border_color("#00000000").hover((s) => s.bg(C.hover)))
        .when(this.pressed === c.id && this.over !== c.id, (el) => el.opacity(0.5))
        .when(this.pressed !== null && this.over === c.id && this.pressed !== c.id, (el) =>
          el.child(
            div()
              .absolute()
              .top(0)
              .bottom(0)
              .w(2)
              .bg(t.accent)
              .when(fromIndex < i, (line) => line.right(0))
              .when(fromIndex > i, (line) => line.left(0)),
          ),
        )
        .on_mouse_down("left", (_e, cx) => {
          cx.stop_propagation();
          this.pressed = c.id;
          this.over = c.id;
          cx.notify();
        })
        .on_mouse_move((_e, cx) => {
          if (this.pressed !== null && this.over !== c.id) {
            this.over = c.id;
            cx.notify();
          }
        })
        .on_mouse_up("left", (_e, cx) => {
          const from = this.pressed;
          const over = this.over;
          this.pressed = null;
          this.over = null;
          if (from !== null && over === c.id && from !== c.id) run("tab.move", { id: from, index: i + 1 });
          else if (from === c.id) run("tab.select", { id: c.id });
          cx.notify();
        })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } });
        })
        .child(tile(t, p))
        .child(
          h_flex()
            .min_w(0)
            .gap(6)
            .truncate()
            // The index never truncates; a long name gives way first.
            .child(div().flex_none().text_color(C.dim).child(`[${c.index}]`))
            // An unnamed tab's name only repeats its index, so it shows nothing.
            .when(c.named, (el) => el.child(div().flex_none().text_color(c.active ? C.text : "#c4c6ca").child(c.name)))
            .when(Boolean(where), (el) => el.child(div().truncate().text_color(C.dim).child(where))),
        )
        // The agents never truncate; the path gives way first.
        .when(mine.length > 0, (el) => el.child(h_flex().flex_none().gap(7).pl(2).children(mine.map((a) => agentIcon(t, a)))));
    };

    return h_flex()
      .size_full()
      .gap(8)
      .items_center()
      .on_window_mouse_move((e, cx) => {
        if (e.pressed_button !== "left" && this.pressed !== null) {
          this.pressed = null;
          this.over = null;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        if (this.pressed !== null) {
          this.pressed = null;
          this.over = null;
          cx.notify();
        }
      })
      // macOS: the window buttons sit here (the layout's traffic_lights).
      .when(w.platform === "macos" && w.titlebar === "none" && !w.fullscreen, (el) => el.pl(72))
      .child(
        h_flex()
          .flex_shrink(1)
          .min_w(0)
          .h(36)
          .p(3)
          .gap(3)
          .rounded(16)
          .bg(C.tray)
          .children(space.tabs.map(tab)),
      )
      .child(div().flex_1())
      .child(iconButton("tm-keys", "command", () => run("app.palette")))
      .child(iconButton("tm-new", "plus", () => run("tab.new", { space: space.id })))
      .when(Boolean(w.buttons), (el) =>
        el.child(
          h_flex()
            .flex_none()
            .pl(6)
            .pr(4)
            .gap(8)
            .child(windowButton("tm-min", "win-min", "window.minimize"))
            .child(windowButton("tm-max", w.maximized ? "win-restore" : "win-max", "window.maximize"))
            .child(windowButton("tm-close", "win-close", "window.close")),
        ),
      );
  }
}
