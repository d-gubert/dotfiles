// Go to a tab. Opens as a centered dialog from the Terminals layout's space
// chip, so the window behind it dims. Spaces with something that needs you
// come first; every space and tab renders. Type to filter, ↑/↓ (ctrl+n/ctrl+p)
// and Enter (ctrl+m) to go, ctrl+h backspace, ctrl+w clears a word backward,
// ctrl+d closes a tab, Esc leaves.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, spaces, panes, terminals, home, run, theme, settings, props, closeOverlay, openOverlay, shared, setShared } from "herdr";

const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// Space colors, kept by space id in shared "space.colors": a theme
// color name ("ansi6") or a picked #rrggbb. A space seen without one gets
// the theme color fewest spaces use, once; every mod does the same in the
// same order, so they agree, and adding or renaming spaces moves nothing.
const PROJECT_COLORS = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
function spaceColors() {
  const ids = new Set(spaces().map((p) => p.id));
  const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
  let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
  for (const p of spaces()) {
    if (kept[p.id] || p.name === "~") continue;
    const uses = (c) => Object.values(kept).filter((v) => v === c).length;
    kept[p.id] = PROJECT_COLORS.reduce((best, c) => (uses(c) < uses(best) ? c : best));
    changed = true;
  }
  if (changed) setShared("space.colors", kept);
  return kept;
}
function spaceColor(t, p) {
  if (p.name === "~") return t.dim;
  const c = spaceColors()[p.id] ?? PROJECT_COLORS[0];
  return c.startsWith("#") ? c : (MARK[c] ?? t[c]);
}

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;
function spaceAvatar(name) {
  return EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?");
}

// A tab's folder as the my-terminals top bar shows it: ~ and ~/... for home.
function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Picker extends View {
  init(_props, cx) {
    this.filter = "";
    this.input = InputState.new({ placeholder: "Go to a tab, space or agent…" });
    this.input.on("change", (_e, cx) => this.syncFilter(cx));
    this.input.on("submit", (_e, cx) => this.go(this.rows().filter(r => r.kind !== "head")[this.at], cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.at = null;
    this.scroll = 0;
    this.handle = cx.focus_handle();
  }

  close() {
    closeOverlay(props().overlay);
  }

  syncFilter(cx) {
    this.filter = this.input.value();
    this.at = this.filter ? Math.max(0, this.rows().filter(r => r.kind !== "head").findIndex(r => r.kind === "ctx")) : 0;
    cx.notify();
  }

  // Delete the selection, else the char before the cursor (ctrl+h). Offsets
  // are UTF-16, as JS string indexes are.
  backspace() {
    const v = this.input.value();
    const { start, end } = this.input.selected_range();
    if (start === end && start === 0) return;
    let del = start;
    if (start === end) del = start - ([...v.slice(0, start)].pop()?.length ?? 1);
    this.input.set_value(v.slice(0, del) + v.slice(end));
    this.input.set_selected_range({ start: del, end: del });
  }

  // Delete the selection, else back over whitespace, then one word: a run of
  // letters, digits and underscores (ctrl+w). A punctuation run goes as one char.
  deleteWordBackwards() {
    const v = this.input.value();
    const { start, end } = this.input.selected_range();
    if (start === end && start === 0) return;
    let del = start;
    if (start === end) {
      const prev = (i) => [...v.slice(0, i)].pop() ?? "";
      let i = start;
      while (i > 0 && /\s/.test(prev(i))) i -= prev(i).length;
      const wordEnd = i;
      while (i > 0 && /[\p{L}\p{N}_]/u.test(prev(i))) i -= prev(i).length;
      if (i === wordEnd && i > 0) i -= prev(i).length;
      del = i;
    }
    this.input.set_value(v.slice(0, del) + v.slice(end));
    this.input.set_selected_range({ start: del, end: del });
  }

  rows() {
    const f = this.filter.toLowerCase();
    const all = agents();
    const live = terminals().filter((x) => x.state === "live");
    const teamOf = (addrs) => {
      let n = 0;
      const walk = (a) => live.filter((x) => x.parent === a).forEach((k) => (n++, walk(k.address)));
      addrs.forEach(walk);
      return n;
    };
    const allPanes = panes();
    const groups = spaces().map((w) => {
      const ctxs = w.tabs
        .map((ctx) => {
          const mine = all.filter((a) => a.tab === ctx.id);
          // The pane whose folder the top bar shows: the focused one, else its agent, else the first.
          const lead = allPanes.filter((p) => p.tab === ctx.id);
          const shown = lead.find((p) => p.focused) ?? lead.find((p) => p.program?.agent) ?? lead[0];
          // The tab's app: an agent pane's program if the tab has one, else the shown pane's.
          const iconPane = lead.find((p) => p.program?.agent) ?? shown;
          return { w, ctx, mine, team: teamOf(mine.map((a) => a.address)), where: folder(shown?.cwd), program: iconPane?.program };
        })
        .filter((c) => !f || [w.name, c.ctx.name, c.where, `[${c.ctx.index}]`, c.program?.name ?? "", ...c.mine.map((a) => a.program?.name ?? "")].join(" ").toLowerCase().includes(f));
      return { w, ctxs };
    });
    const busy = groups.filter((p) => p.w.status && p.ctxs.length);
    const quiet = groups.filter((p) => !p.w.status && p.ctxs.length);
    busy.sort((a, b) => (b.w.status === "blocked") - (a.w.status === "blocked"));
    const out = [];
    const add = (p) => {
      out.push({ kind: "head", w: p.w });
      for (const c of p.ctxs) out.push({ kind: "ctx", ...c });
    };
    busy.forEach(add);
    quiet.forEach(add);
    return out;
  }

  go(r) {
    if (!r) return;
    this.close();
    if (r.kind === "ctx") run("tab.select", { id: r.ctx.id });
  }

  glyph(t, st) {
    if (st === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
    return div().w(12).flex_none().text_color(t[st] ?? t.dim).child(st === "idle" ? "○" : st ? "●" : "·");
  }

  render() {
    const t = theme();
    const rows = this.rows();
    const pickable = rows.filter((r) => r.kind !== "head");
    // Opens on where you are.
    if (this.at === null) this.at = Math.max(0, pickable.findIndex((r) => r.kind === "ctx" && r.w.active && r.ctx.active));
    this.at = Math.min(this.at, pickable.length - 1);
    const sel = pickable[this.at];
    // One continuous strip: each row (and the group title before it) at a fixed
    // y. Scrolling moves the strip only as far as it takes to keep the selected
    // row in view, so the arrows can't run the selection off the list.
    const H = { head: 29, ctx: 32 };
    const tops = [];
    let y = 0;
    rows.forEach((r) => { tops.push(y); y += H[r.kind] ?? 32; });
    const total = y;
    // The list grows to fit every row. The popup frame caps at 80% of the
    // window; past that the measured height drives the strip scroll below.
    const height = this.listHeight ?? total;
    const fixed = total > height;
    const maxScroll = Math.max(0, total - height);
    this.scroll = Math.max(0, Math.min(this.scroll, maxScroll));
    const si = rows.indexOf(sel);
    if (si >= 0) {
      if (tops[si] < this.scroll) this.scroll = tops[si];
      if (tops[si] + (H[sel.kind] ?? 32) > this.scroll + height) this.scroll = tops[si] + (H[sel.kind] ?? 32) - height;
    }
    const place = (el, i) =>
      fixed
        ? el.absolute().left(0).right(0).top(tops[i] - this.scroll).bottom(height - (tops[i] + (H[rows[i].kind] ?? 32) - this.scroll))
        : el;
    const visible = (i) => !fixed || (tops[i] + (H[rows[i].kind] ?? 32) > this.scroll && tops[i] < this.scroll + height);

    const row = (r) => {
      if (r.kind === "head") {
        return h_flex()
          .px(10)
          .pt(10)
          .pb(3)
          .gap(8)
          .items_center()
          .text_size(11)
          .font_semibold()
          .text_color(t.dim)
          .child(h_flex().size(18).rounded(5).bg(spaceColor(t, r.w)).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child(spaceAvatar(r.w.name)))
          .child(r.w.name);
      }
      const on = r === sel;
      const who = r.mine.map((a) => a.program?.name ?? "agent").join(" · ");
      const here = r.w.active && r.ctx.active;
      return h_flex()
        .id(`pk-${r.ctx.id}`)
        .mx(4)
        .px(10)
.h(32)
        .rounded(7)
        .gap(10)
        .items_center()
        .cursor_pointer()
        .when(on, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click(() => this.go(r))
        .child(this.glyph(t, r.ctx.status))
        // The tab's app icon from the program table: a one-color glyph or a picture.
        .when(Boolean(r.program?.icon), (el) =>
          el.child(r.program.tint ? svg(r.program.icon).size(14).flex_none().text_color(r.program.color ?? t.muted) : image(r.program.icon).w(14).h(14).flex_none()),
        )
        // The tab label as the my-terminals top bar renders it: [index], the name when named, then the folder.
        .child(
          h_flex()
            .flex_1()
            .min_w(0)
            .gap(6)
            .truncate()
            // The index never truncates; a long name gives way first.
            .child(div().flex_none().text_color(t.dim).child(`[${r.ctx.index}]`))
            // An unnamed tab's name only repeats its index, so it shows nothing.
            .when(r.ctx.named, (el) => el.child(div().flex_none().text_color(t.foreground).when(here, (d) => d.font_semibold()).child(r.ctx.name)))
            .when(Boolean(r.where), (el) => el.child(div().truncate().text_color(t.dim).child(r.where))),
        )
        .when(r.ctx.status === "blocked", (el) => el.child(div().text_size(11).text_color(t.blocked).child("needs you")))
        .when(r.ctx.status === "done", (el) => el.child(div().text_size(11).text_color(t.done).child("finished")))
        .child(div().text_size(11).text_color(t.dim).child(who + (r.team ? `  +${r.team}` : "")));
    };

    return v_flex()
      .id("picker")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        const ctrl = e.modifiers?.control;
        if (k === "escape") return this.close();
        if (k === "down" || (k === "n" && ctrl)) this.at = pickable.length ? (this.at + 1) % pickable.length : 0;
        else if (k === "up" || (k === "p" && ctrl)) this.at = pickable.length ? (this.at + pickable.length - 1) % pickable.length : 0;
        else if (k === "m" && ctrl) {
          cx.stop_propagation();
          this.go(sel);
          return;
        }
        else if ((k === "h" && ctrl) || (k === "backspace" && ctrl)) {
          this.backspace();
          this.syncFilter(cx);
        }
        else if (k === "w" && ctrl) {
          this.deleteWordBackwards();
          this.syncFilter(cx);
        }
        else if (k === "d" && e.modifiers.control) {
          if (sel?.kind === "ctx") {
            this.close();
            run("tab.close", { id: sel.ctx.id });
          }
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Go to…")).child(div().id("picker-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc")))
      .child(
        h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .child(
        v_flex()
          .id("pk-list")
          .on_size_change((size, cx) => {
            this.listHeight = size.height / settings().zoom;
            cx.notify();
          })
          .h(total)
          .min_h(0)
          .mb(6)
          .when(fixed, (el) =>
            el.overflow_hidden().on_scroll_wheel((e, cx) => {
              this.scroll = Math.max(0, Math.min(this.scroll - e.delta.y, maxScroll));
              // The selection follows the wheel, so the next frame doesn't scroll back to it.
              while (this.at < pickable.length - 1 && tops[rows.indexOf(pickable[this.at])] < this.scroll) this.at++;
              while (this.at > 0 && tops[rows.indexOf(pickable[this.at])] + (H[pickable[this.at].kind] ?? 32) > this.scroll + height) this.at--;
              cx.notify();
            }))
          .children(rows.map((r, i) => (visible(i) ? place(row(r), i) : null)).filter(Boolean)),
      );
  }
}
