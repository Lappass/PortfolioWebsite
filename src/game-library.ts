import { records, experimentFiles, type ArchiveRecord } from "./data";
import { escapeHtml } from "./html";
import { isWeb } from "./video";
import type { Sound } from "./audio";
import "./game-library.css";

/** Client-pixel corners of a box (top-left, top-right, bottom-right, bottom-left), for a page to grow from. */
type Quad = [number, number][];
export type LibraryRect = { left: number; top: number; right: number; bottom: number; quad: Quad };

const e = escapeHtml;
const media = (value: string) => (isWeb(value) ? value : `${import.meta.env.BASE_URL}${value.replace(/^\//, "")}`);
const picture = (r: ArchiveRecord) => r.cover ?? r.hero ?? r.gallery?.[0]?.src;
/** Screenshots to play through on the chosen cover: the gallery, without the cover itself or placeholders. */
const shotsOf = (r: ArchiveRecord) => [...new Set((r.gallery ?? []).map((g) => g.src))].filter((src) => src !== picture(r) && !/placeholders\//.test(src)).slice(0, 4);
/** A light, readable accent from a picture's average colour. */
function accentOf(image: HTMLImageElement) {
  const c = Object.assign(document.createElement("canvas"), { width: 8, height: 8 }).getContext("2d", { willReadFrequently: true })!;
  c.drawImage(image, 0, 0, 8, 8);
  const d = c.getImageData(0, 0, 8, 8).data;
  let r = 0, g = 0, b = 0, w = 0;
  for (let i = 0; i < d.length; i += 4) {
    // Favour coloured pixels over greys, so a dark cover with one bright colour keeps it.
    const max = Math.max(d[i], d[i + 1], d[i + 2]), min = Math.min(d[i], d[i + 1], d[i + 2]);
    const weight = 0.15 + (max - min) / 255;
    r += d[i] * weight; g += d[i + 1] * weight; b += d[i + 2] * weight; w += weight;
  }
  r /= w * 255; g /= w * 255; b /= w * 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0;
  const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
  if (max !== min) h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
  return `hsl(${Math.round(((h * 60) + 360) % 360)} ${Math.round(Math.min(.72, Math.max(.28, sat)) * 100)}% 72%)`;
}
const ease = (from: number, to: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * More games: the smaller works as a wall of covers. On a wide screen the camera first goes into the
 * desk monitor, as for About me, and the page takes over once the screen fills the window; on phones
 * and without 3D it simply opens. Arrow keys, the mouse or a controller choose, Enter or a click opens a
 * work's page (which grows out of its cover), Esc goes back to the shelf.
 */
export class GameLibrary {
  private root = document.createElement("div");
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
  /** Waits for the camera to reach the screen before showing. */
  private throughScreen = false;
  private reveal = 0;
  private returnFocus: HTMLElement | null = null;
  /** Reduced motion: the chosen cover stays still. */
  private still = false;
  private shotTimer = 0;
  private accents = new Map<string, string>();

  constructor(private handlers: {
    open: (index: number, from: LibraryRect | null) => void;
    close: () => void;
    /** The chosen game's art, which the monitor shows as the camera goes in. */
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
      const button = (event.target as HTMLElement).closest<HTMLElement>("[data-gl]");
      if (!button || !this.interactive) return;
      const action = button.dataset.gl;
      if (action === "tab") this.setTab(button.dataset.tab!);
      if (action === "card") { this.select(Number(button.dataset.i), false); this.openSelected(); }
      if (action === "close") this.handlers.close();
    });
    this.root.addEventListener("pointerover", (event) => {
      if (!this.interactive || matchMedia("(hover: none)").matches) return;
      const card = (event.target as HTMLElement).closest<HTMLElement>('[data-gl="card"]');
      if (card) this.select(Number(card.dataset.i), false, false);
    });
  }

  get isOpen() { return this.state !== "closed"; }
  private get interactive() { return this.state === "open" && this.reveal > .9; }

  open(options: { throughScreen: boolean; instant: boolean }) {
    if (this.state === "open") return;
    this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.throughScreen = options.throughScreen && !options.instant;
    this.still = options.instant;
    this.tab = "All";
    this.shown = this.works;
    this.at = 0;
    this.zone = "grid";
    this.state = "open";
    this.reveal = this.throughScreen ? 0 : 1;
    this.render();
    this.root.hidden = false;
    this.root.scrollTop = 0;
    this.root.classList.toggle("gl-instant", options.instant);
    this.root.classList.remove("gl-shown", "gl-covered");
    this.light();
    if (!this.throughScreen) requestAnimationFrame(() => { this.root.classList.add("gl-shown"); this.focusCurrent(); });
  }

  /** Starts the way back: the page fades, then the camera leaves the monitor. */
  close(instant = false) {
    if (this.state !== "open") return;
    this.state = "closing";
    clearTimeout(this.shotTimer);
    this.root.classList.remove("gl-shown");
    window.setTimeout(() => this.finishClose(), instant ? 0 : 280);
    this.returnFocus?.focus({ preventScroll: true });
  }
  private finishClose() {
    if (this.state !== "closing") return;
    this.state = "closed";
    this.root.hidden = true;
    this.handlers.art(null);
  }

  /**
   * Called every frame while open: `progress` is how far the camera is into the monitor (0–1),
   * `covered` whether a work's page is on top.
   */
  update(progress: number, covered: boolean) {
    if (this.state === "closed") return;
    this.root.classList.toggle("gl-covered", covered);
    if (!this.throughScreen || this.state !== "open") return;
    // The screen has filled the window by the end; the page takes over from it.
    this.reveal = ease(.84, .98, progress);
    if (this.reveal > .02 && !this.root.classList.contains("gl-shown")) this.root.classList.add("gl-shown");
    if (this.interactive && !this.root.contains(document.activeElement)) this.focusCurrent();
  }

  /** Keys while the page is up; returns whether it used the key. */
  handleKey(event: KeyboardEvent) {
    if (this.state !== "open") return false;
    const key = event.key;
    if (key === "Escape") { this.handlers.close(); return true; }
    if (!this.interactive) return ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", " "].includes(key);
    if (key === "Tab") { this.trapTab(event); return true; }
    if (this.zone === "tabs") {
      const i = this.tabs.indexOf(this.tab);
      if (key === "ArrowLeft" || key === "ArrowRight") { this.setTab(this.tabs[Math.max(0, Math.min(this.tabs.length - 1, i + (key === "ArrowLeft" ? -1 : 1)))]); return true; }
      if (key === "ArrowDown" || key === "Enter" || key === " ") { this.zone = "grid"; this.focusCurrent(); return true; }
      return key === "ArrowUp";
    }
    if ((event.target as HTMLElement)?.closest?.("[data-gl='close']") && (key === "Enter" || key === " ")) return false;
    const n = this.shown.length, columns = this.columns();
    if (key === "ArrowLeft" && this.at % columns > 0) this.select(this.at - 1);
    else if (key === "ArrowRight" && this.at % columns < columns - 1 && this.at + 1 < n) this.select(this.at + 1);
    else if (key === "ArrowDown" && this.at + columns < n) this.select(this.at + columns);
    else if (key === "ArrowDown" && Math.floor(this.at / columns) < Math.floor((n - 1) / columns)) this.select(n - 1);
    else if (key === "ArrowUp" && this.at >= columns) this.select(this.at - columns);
    else if (key === "ArrowUp") { this.zone = "tabs"; this.focusCurrent(); this.handlers.sound("ui-tick"); }
    else if (key === "Enter" || key === " ") this.openSelected();
    else return ["ArrowLeft", "ArrowRight", "ArrowDown"].includes(key);
    return true;
  }

  /** Columns as laid out now (the grid narrows on small screens). */
  private columns() {
    const grid = this.root.querySelector<HTMLElement>(".gl-grid");
    return grid ? Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(" ").length) : 3;
  }

  private select(i: number, sound = true, scroll = true) {
    if (i < 0 || i >= this.shown.length) return;
    const changed = i !== this.at || this.zone !== "grid";
    this.at = i;
    this.zone = "grid";
    this.root.querySelectorAll<HTMLElement>(".gl-card").forEach((card, j) => {
      card.classList.toggle("on", j === i);
      card.setAttribute("aria-selected", String(j === i));
      card.tabIndex = j === i ? 0 : -1;
    });
    if (changed && sound) this.handlers.sound("tick");
    if (changed) this.light();
    this.focusCurrent();
    if (scroll) this.root.querySelector(".gl-card.on")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  private setTab(tab: string) {
    if (tab === this.tab) return;
    this.tab = tab;
    this.shown = tab === "All" ? this.works : this.works.filter((w) => w.r.category === tab);
    this.at = 0;
    this.handlers.sound("ui-tick");
    this.renderTabs();
    this.renderGrid();
    this.light();
    this.focusCurrent();
  }

  /**
   * The chosen game sets the page's light: its art glows large and soft behind the heading, its own
   * colour frames the cover and its title, and the cover plays through the game's screenshots.
   */
  private light() {
    const r = this.shown[this.at]?.r;
    const src = r && picture(r);
    if (!r || !src) return;
    const url = media(src);
    const layers = [...this.root.querySelectorAll<HTMLImageElement>(".gl-glow img")];
    if (!layers.some((layer) => layer.classList.contains("on") && layer.getAttribute("src") === url)) {
      const idle = layers.find((layer) => !layer.classList.contains("on")) ?? layers[0];
      idle.src = url;
      layers.forEach((layer) => layer.classList.toggle("on", layer === idle));
    }
    this.handlers.art(Object.assign(new Image(), { src: url }));
    const known = this.accents.get(src);
    if (known) this.root.style.setProperty("--gl-accent", known);
    else {
      const image = new Image();
      image.src = url;
      image.decode().then(() => {
        const accent = accentOf(image);
        this.accents.set(src, accent);
        if (this.shown[this.at]?.r === r) this.root.style.setProperty("--gl-accent", accent);
      }).catch(() => {});
    }
    this.playShots();
  }

  /** Screenshots fade in turn on the chosen cover; the others show their cover. */
  private playShots() {
    clearTimeout(this.shotTimer);
    this.root.querySelectorAll<HTMLElement>(".gl-card:not(.on) .gl-pic img.on").forEach((img) => img.classList.remove("on"));
    const card = this.root.querySelector<HTMLElement>(".gl-card.on");
    const r = this.shown[this.at]?.r;
    if (!card || !r || this.still) return;
    const shots = shotsOf(r);
    if (!shots.length) return;
    const pic = card.querySelector<HTMLElement>(".gl-pic")!;
    if (!pic.querySelector(".gl-shot")) pic.insertAdjacentHTML("beforeend", shots.map((src) => `<img class="gl-shot" src="${e(media(src))}" alt="" decoding="async">`).join(""));
    const frames = [...pic.querySelectorAll<HTMLElement>(".gl-shot")];
    let at = -1;
    const next = (delay: number) => {
      this.shotTimer = window.setTimeout(() => {
        frames.forEach((f) => f.classList.remove("on"));
        at = at + 1 < frames.length ? at + 1 : -1;
        if (at >= 0) frames[at].classList.add("on");
        next(at < 0 ? 2600 : 2400);
      }, delay);
    };
    next(1400);
  }

  private openSelected() {
    const work = this.shown[this.at];
    if (!work || !this.interactive) return;
    const box = this.root.querySelector<HTMLElement>(".gl-card.on .gl-pic")?.getBoundingClientRect();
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
    const items = [...this.root.querySelectorAll<HTMLElement>("button")].filter((el) => el.tabIndex >= 0 && el.getClientRects().length);
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = items[(i + (event.shiftKey ? -1 : 1) + items.length) % items.length];
    next?.focus({ preventScroll: true });
    if (next?.classList.contains("gl-tab")) this.zone = "tabs";
    else if (next?.classList.contains("gl-card")) this.select(Number(next.dataset.i), false);
    this.root.classList.toggle("gl-in-tabs", this.zone === "tabs");
  }

  private render() {
    this.root.innerHTML = `
      <div class="gl-glow" aria-hidden="true"><img alt=""><img alt=""></div>
      <div class="gl-page">
        <header class="gl-top"><span><strong>Shuhang Chen</strong> · Works</span><button type="button" class="gl-x" data-gl="close"><kbd>Esc</kbd> Close</button></header>
        <div class="gl-head"><h2>More games</h2><div class="gl-tabs" role="tablist" aria-label="Category"></div></div>
        <div class="gl-grid" role="listbox" aria-label="Works"></div>
      </div>`;
    this.renderTabs();
    this.renderGrid();
  }

  private renderTabs() {
    const count = (tab: string) => tab === "All" ? this.works.length : this.works.filter((w) => w.r.category === tab).length;
    this.root.querySelector(".gl-tabs")!.innerHTML = this.tabs.map((tab) =>
      `<button type="button" role="tab" class="gl-tab" data-gl="tab" data-tab="${e(tab)}" aria-selected="${tab === this.tab}" tabindex="${tab === this.tab ? 0 : -1}">${e(tab)} ${count(tab)}</button>`).join("");
  }

  private renderGrid() {
    const grid = this.root.querySelector(".gl-grid")!;
    grid.innerHTML = this.shown.map(({ r }, i) => {
      const pic = picture(r);
      return `<button type="button" role="option" class="gl-card${i === this.at ? " on" : ""}" data-gl="card" data-i="${i}" aria-selected="${i === this.at}" tabindex="${i === this.at ? 0 : -1}" aria-label="${e(r.title)}, ${e(r.date)}: ${e(r.en)}">
        <span class="gl-pic">${pic ? `<img src="${e(media(pic))}" alt="" decoding="async">` : ""}</span>
        <span class="gl-meta"><strong>${e(r.title)}</strong><span>${e(r.date)}</span></span>
        <span class="gl-line">${e(r.en)}</span>
      </button>`;
    }).join("");
    grid.classList.remove("gl-enter");
    void (grid as HTMLElement).offsetWidth;
    grid.classList.add("gl-enter");
  }
}
