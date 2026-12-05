import { records, experimentFiles, type ArchiveRecord } from "./data";
import { escapeHtml } from "./html";
import { isWeb } from "./video";
import { hudQuadMatrix } from "./hud-projection";
import type { Sound } from "./audio";
import "./game-library.css";

/** Client-pixel corners of the monitor screen (top-left, top-right, bottom-right, bottom-left). */
type Quad = [number, number][];
export type LibraryRect = { left: number; top: number; right: number; bottom: number; quad: Quad };

/** The menu is laid out at this width and mapped onto the screen's four corners. */
const W = 1280;
const COLUMNS = 3;
const e = escapeHtml;
const media = (value: string) => (isWeb(value) ? value : `${import.meta.env.BASE_URL}${value.replace(/^\//, "")}`);
const picture = (r: ArchiveRecord) => r.cover ?? r.hero ?? r.gallery?.[0]?.src;
const itchOf = (r: ArchiveRecord) => r.links?.find((l) => /(^|\.)itch\.io$/i.test(new URL(l.url, location.href).hostname))?.url;
const ease = (from: number, to: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * More games: the smaller works as a game library running on the desk monitor. On a wide screen the
 * camera pushes in on the monitor and this menu is projected onto its screen; on phones and without
 * 3D it fills the window instead. Arrow keys or a controller move the selection, Enter opens a work's
 * page (which grows out of the selected card), Esc goes back to the shelf.
 */
export class GameLibrary {
  private root = document.createElement("div");
  private screen!: HTMLElement;
  private works = experimentFiles
    .map((index) => ({ index, r: records[index] }))
    // Games first, then the rest (photos); newest first within each.
    .sort((a, b) => Number(b.r.category === "Games") - Number(a.r.category === "Games") || b.r.date.localeCompare(a.r.date) || a.r.id.localeCompare(b.r.id));
  private tabs = ["All", ...new Set(this.works.map((w) => w.r.category))];
  private tab = "All";
  private shown = this.works;
  private at = 0;
  private zone: "grid" | "tabs" = "grid";
  private state: "closed" | "open" | "closing" = "closed";
  private projected = false;
  private reveal = 0;
  private height = W / (16 / 9);
  private images = new Map<string, HTMLImageElement>();
  private clockTimer = 0;
  private slideTimer = 0;
  /** Reduced motion: no slideshow. */
  private still = false;
  private returnFocus: HTMLElement | null = null;

  constructor(private handlers: {
    open: (index: number, from: LibraryRect | null) => void;
    close: () => void;
    art: (image: HTMLImageElement | null) => void;
    sound: (name: Sound) => void;
  }) {
    this.root.className = "gl";
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", "More games");
    document.body.append(this.root);
    this.root.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      // Outside the monitor: back to the shelf, as with any dialog backdrop.
      if (target === this.root) { this.handlers.close(); return; }
      const button = target.closest<HTMLElement>("[data-gl]");
      if (!button) return;
      const action = button.dataset.gl;
      if (action === "tab") this.setTab(button.dataset.tab!);
      if (action === "card") {
        const i = Number(button.dataset.i);
        // Without the side panel (narrow windows) a tap opens straight away.
        const panel = this.root.querySelector<HTMLElement>(".gl-detail");
        if (i === this.at || !panel?.offsetParent) { this.select(i, false); this.openSelected(); }
        else this.select(i);
      }
      if (action === "open") this.openSelected();
      if (action === "close") this.handlers.close();
    });
    this.root.addEventListener("pointerover", (event) => {
      if (!this.interactive) return;
      const card = (event.target as HTMLElement).closest<HTMLElement>('[data-gl="card"]');
      if (card && Number(card.dataset.i) !== this.at) this.select(Number(card.dataset.i), false);
    });
  }

  get isOpen() { return this.state !== "closed"; }
  private get interactive() { return this.state === "open" && (!this.projected || this.reveal > .9); }

  open(options: { projected: boolean; aspect: number; instant: boolean }) {
    if (this.state === "open") return;
    this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.projected = options.projected;
    this.still = options.instant;
    this.height = Math.round(W / (options.aspect || 16 / 9));
    this.tab = "All";
    this.shown = this.works;
    this.at = 0;
    this.zone = "grid";
    this.state = "open";
    this.reveal = this.projected ? 0 : 1;
    this.render();
    this.root.hidden = false;
    this.root.classList.toggle("gl-projected", this.projected);
    this.root.classList.toggle("gl-flat", !this.projected);
    this.root.classList.toggle("gl-instant", options.instant);
    this.root.classList.remove("gl-shown", "gl-covered");
    if (!this.projected) requestAnimationFrame(() => this.root.classList.add("gl-shown"));
    this.syncArt();
    this.tick();
    if (!this.projected) this.focusCurrent();
  }

  /** Starts the way back; the scene's camera leaves the monitor while the menu fades. */
  close(instant = false) {
    if (this.state !== "open") return;
    this.state = "closing";
    this.root.classList.remove("gl-shown");
    clearTimeout(this.clockTimer);
    clearTimeout(this.slideTimer);
    if (instant || !this.projected) {
      window.setTimeout(() => this.finishClose(), instant ? 0 : 260);
    }
    this.returnFocus?.focus({ preventScroll: true });
  }
  private finishClose() {
    this.state = "closed";
    this.root.hidden = true;
    this.root.style.removeProperty("--gl-reveal");
    this.handlers.art(null);
  }

  /**
   * Called every frame while open. `progress` is how far the camera is into the desk (0–1), `rect`
   * the screen in client pixels, `covered` whether a work's page is on top.
   */
  update(progress: number, rect: LibraryRect | null, covered: boolean) {
    if (this.state === "closed") return;
    this.root.classList.toggle("gl-covered", covered);
    if (!this.projected) return;
    // The screen wakes first (src/console-setup.ts draws the same backdrop), then the menu comes up on it.
    this.reveal = ease(.5, .8, progress);
    this.root.style.setProperty("--gl-reveal", String(this.reveal));
    this.root.classList.toggle("gl-shown", this.state === "open" && this.reveal > .02);
    this.root.classList.toggle("gl-live", this.interactive);
    if (this.state === "closing" && progress <= .5) this.finishClose();
    if (!rect) return;
    const quad = rect.quad.map(([x, y]) => ({ x, y }));
    this.screen.style.transform = `matrix3d(${hudQuadMatrix(W, this.height, quad).join(",")})`;
    if (this.interactive && !this.root.contains(document.activeElement)) this.focusCurrent();
  }

  /** Keys while the library is up; returns whether it used the key. */
  handleKey(event: KeyboardEvent) {
    if (this.state !== "open") return false;
    const key = event.key;
    if (key === "Escape") { this.handlers.close(); return true; }
    if (!this.interactive) return ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", " "].includes(key);
    if (key === "Tab") { this.trapTab(event); return true; }
    const onLink = (event.target as HTMLElement)?.closest?.("a, [data-gl='open'], [data-gl='close']");
    if (this.zone === "tabs") {
      const i = this.tabs.indexOf(this.tab);
      if (key === "ArrowLeft" || key === "ArrowRight") { this.setTab(this.tabs[Math.max(0, Math.min(this.tabs.length - 1, i + (key === "ArrowLeft" ? -1 : 1)))]); return true; }
      if (key === "ArrowDown" || key === "Enter") { this.zone = "grid"; this.focusCurrent(); return true; }
      return key === "ArrowUp";
    }
    if (onLink && (key === "Enter" || key === " ")) return false;
    const n = this.shown.length;
    if (key === "ArrowLeft" && this.at % COLUMNS > 0) this.select(this.at - 1);
    else if (key === "ArrowRight" && this.at % COLUMNS < COLUMNS - 1 && this.at + 1 < n) this.select(this.at + 1);
    else if (key === "ArrowDown" && this.at + COLUMNS < n) this.select(this.at + COLUMNS);
    else if (key === "ArrowDown" && Math.floor(this.at / COLUMNS) < Math.floor((n - 1) / COLUMNS)) this.select(n - 1);
    else if (key === "ArrowUp" && this.at >= COLUMNS) this.select(this.at - COLUMNS);
    else if (key === "ArrowUp") { this.zone = "tabs"; this.focusCurrent(); this.handlers.sound("ui-tick"); }
    else if (key === "Enter" || key === " ") this.openSelected();
    else return ["ArrowLeft", "ArrowRight", "ArrowDown"].includes(key);
    return true;
  }

  private select(i: number, sound = true) {
    if (i === this.at || i < 0 || i >= this.shown.length) return;
    this.at = i;
    this.zone = "grid";
    this.root.querySelectorAll<HTMLElement>(".gl-card").forEach((card, j) => {
      card.classList.toggle("on", j === i);
      card.setAttribute("aria-selected", String(j === i));
      card.tabIndex = j === i ? 0 : -1;
    });
    this.renderDetail();
    this.syncArt();
    if (sound) this.handlers.sound("tick");
    this.focusCurrent();
    this.root.querySelector(".gl-card.on")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  private setTab(tab: string) {
    if (tab === this.tab) return;
    this.tab = tab;
    this.shown = tab === "All" ? this.works : this.works.filter((w) => w.r.category === tab);
    this.at = 0;
    this.handlers.sound("ui-tick");
    this.renderTabs();
    this.renderGrid();
    this.renderDetail();
    this.syncArt();
    this.focusCurrent();
  }

  private openSelected() {
    const work = this.shown[this.at];
    if (!work || !this.interactive) return;
    const img = this.root.querySelector<HTMLElement>(".gl-card.on .gl-pic");
    const box = img?.getBoundingClientRect();
    const from = box ? { left: box.left, top: box.top, right: box.right, bottom: box.bottom, quad: [[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]] as Quad } : null;
    this.handlers.sound("open");
    this.handlers.open(work.index, from);
  }

  private focusCurrent() {
    const target = this.zone === "tabs"
      ? this.root.querySelector<HTMLElement>(".gl-tab[aria-selected='true']")
      : this.root.querySelector<HTMLElement>(".gl-card.on");
    target?.focus({ preventScroll: true });
    this.root.classList.toggle("gl-in-tabs", this.zone === "tabs");
  }

  private trapTab(event: KeyboardEvent) {
    const items = [...this.root.querySelectorAll<HTMLElement>("button, a[href]")].filter((el) => el.tabIndex >= 0 && el.getClientRects().length);
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = items[(i + (event.shiftKey ? -1 : 1) + items.length) % items.length];
    next?.focus({ preventScroll: true });
    if (next?.classList.contains("gl-tab")) this.zone = "tabs";
    else if (next?.classList.contains("gl-card")) { this.zone = "grid"; this.select(Number(next.dataset.i), false); }
    this.root.classList.toggle("gl-in-tabs", this.zone === "tabs");
  }

  /** The selected picture, for the screen under the menu and the desk light. */
  private syncArt() {
    const r = this.shown[this.at]?.r;
    const src = r && picture(r);
    if (!src) { this.handlers.art(null); return; }
    let image = this.images.get(src);
    if (!image) {
      image = new Image();
      image.decoding = "async";
      image.src = media(src);
      this.images.set(src, image);
    }
    this.handlers.art(image);
    const layers = [...this.root.querySelectorAll<HTMLImageElement>(".gl-backdrop img")];
    const url = media(src);
    if (layers.some((layer) => layer.classList.contains("on") && layer.getAttribute("src") === url)) return;
    const idle = layers.find((layer) => !layer.classList.contains("on")) ?? layers[0];
    idle.src = url;
    layers.forEach((layer) => layer.classList.toggle("on", layer === idle));
  }

  private tick() {
    const clock = this.root.querySelector(".gl-clock");
    if (clock) clock.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    clearTimeout(this.clockTimer);
    if (this.state === "open") this.clockTimer = window.setTimeout(() => this.tick(), 15_000);
  }

  private render() {
    this.root.innerHTML = `
      <button type="button" class="gl-back" data-gl="close"><kbd>Esc</kbd>Back to the shelf</button>
      <div class="gl-screen" style="--gl-w:${W}px;--gl-h:${this.height}px">
        <div class="gl-backdrop" aria-hidden="true"><img alt=""><img alt=""></div>
        <header class="gl-bar">
          <div class="gl-title"><h2>More games</h2><span>${this.works.length} works</span></div>
          <div class="gl-tabs" role="tablist" aria-label="Category"></div>
          <span class="gl-end"><span class="gl-clock" aria-hidden="true"></span><button type="button" class="gl-x" data-gl="close" aria-label="Close">×</button></span>
        </header>
        <div class="gl-main">
          <div class="gl-grid" role="listbox" aria-label="Works"></div>
          <aside class="gl-detail" aria-live="polite"></aside>
        </div>
        <footer class="gl-foot" aria-hidden="true">
          <span><kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd>Choose</span>
          <span><kbd>Enter</kbd>Open</span>
          <span><kbd>Esc</kbd>Back</span>
        </footer>
      </div>`;
    this.screen = this.root.querySelector(".gl-screen")!;
    this.renderTabs();
    this.renderGrid();
    this.renderDetail();
  }

  private renderTabs() {
    const count = (tab: string) => tab === "All" ? this.works.length : this.works.filter((w) => w.r.category === tab).length;
    this.root.querySelector(".gl-tabs")!.innerHTML = this.tabs.map((tab) =>
      `<button type="button" role="tab" class="gl-tab" data-gl="tab" data-tab="${e(tab)}" aria-selected="${tab === this.tab}" tabindex="${tab === this.tab ? 0 : -1}">${e(tab)}<span>${count(tab)}</span></button>`).join("");
  }

  private renderGrid() {
    const grid = this.root.querySelector(".gl-grid")!;
    grid.innerHTML = this.shown.map(({ r }, i) => {
      const pic = picture(r);
      return `<button type="button" role="option" class="gl-card${i === this.at ? " on" : ""}" data-gl="card" data-i="${i}" aria-selected="${i === this.at}" tabindex="${i === this.at ? 0 : -1}" aria-label="${e(r.title)}, ${e(r.department)}, ${e(r.date)}">
        <span class="gl-pic">${pic ? `<img src="${e(media(pic))}" alt="" loading="lazy" decoding="async">` : ""}</span>
        <span class="gl-name"><strong>${e(r.title)}</strong><small>${e(r.department)}</small></span>
      </button>`;
    }).join("");
    grid.classList.remove("gl-enter");
    void (grid as HTMLElement).offsetWidth;
    grid.classList.add("gl-enter");
  }

  /** Next screenshot in the panel, every few seconds while it is up. */
  private slide() {
    clearTimeout(this.slideTimer);
    if (this.state !== "open") return;
    this.slideTimer = window.setTimeout(() => {
      const pics = [...this.root.querySelectorAll<HTMLElement>(".gl-art img")];
      const dots = [...this.root.querySelectorAll<HTMLElement>(".gl-dots i")];
      const at = pics.findIndex((p) => p.classList.contains("on"));
      const next = (at + 1) % pics.length;
      pics.forEach((p, i) => p.classList.toggle("on", i === next));
      dots.forEach((d, i) => d.classList.toggle("on", i === next));
      this.slide();
    }, 3600);
  }

  private renderDetail() {
    const aside = this.root.querySelector(".gl-detail")!;
    const r = this.shown[this.at]?.r;
    if (!r) { aside.innerHTML = ""; return; }
    // The panel plays through the screenshots (the card already shows the cover).
    const shots = [...new Set([...(r.gallery ?? []).map((g) => g.src), picture(r)].filter((src): src is string => Boolean(src)))];
    if (shots.length > 1 && shots[0] === picture(r)) shots.push(shots.shift()!);
    const itch = itchOf(r);
    const tools = r.lead.split(/\s*·\s*/).filter(Boolean);
    aside.innerHTML = `<div class="gl-detail-in">
      <div class="gl-art">${shots.map((src, i) => `<img src="${e(media(src))}" alt="" decoding="async"${i ? ' loading="lazy"' : ' class="on"'}>`).join("")}${shots.length > 1 ? `<span class="gl-dots" aria-hidden="true">${shots.map((_, i) => `<i${i ? "" : ' class="on"'}></i>`).join("")}</span>` : ""}</div>
      <h3>${e(r.title)}</h3>
      <p>${e(r.en)}</p>
      <dl>
        <div><dt>Role</dt><dd>${e(r.department)}</dd></div>
        <div><dt>Year</dt><dd>${e(r.date)}</dd></div>
      </dl>
      <ul class="gl-tools">${tools.map((t) => `<li>${e(t)}</li>`).join("")}</ul>
      <div class="gl-actions">
        <button type="button" class="gl-primary" data-gl="open">Open<span aria-hidden="true">↵</span></button>
        ${itch ? `<a class="gl-secondary" href="${e(itch)}" target="_blank" rel="noopener noreferrer">itch.io <span aria-hidden="true">↗</span></a>` : ""}
      </div>
    </div>`;
    if (shots.length > 1 && !this.still) this.slide();
    else clearTimeout(this.slideTimer);
  }
}
