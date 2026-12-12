import "./project-page.css";
import { records, featuredFiles, type ArchiveRecord, type CaseStudyMedia, type CaseStudySection } from "./data";
import { escapeHtml } from "./html";
import { logo } from "./brand";
import { paintArtwork } from "./case-art";
import type { Sound } from "./audio";
import { createGameCover, type CoverSection, type GameCoverView } from "./game-covers";
import { embedUrl, isFile, isWeb, seconds } from "./video";
import { contactIcon } from "./contact-icons";
import { bookMarkup, PhotoBook } from "./photo-book";

/** The address as people say it: no scheme, no "www.", no trailing slash. */
const shortUrl = (url: string) => { try { const u = new URL(url); return `${u.hostname.replace(/^www\./, "")}${u.pathname}`.replace(/\/$/, ""); } catch { return url; } };

const hostOf = (url: string) => { try { return new URL(url).hostname; } catch { return ""; } };
const heroArt = new Map<string, string>();
type ScreenRect = { left: number; top: number; right: number; bottom: number; quad?: [number, number][] };
const LIFT_MS = 1100;
/** CSS matrix3d taking the W×H box (origin top-left) onto quad tl, tr, br, bl. */
function quadMatrix(W: number, H: number, q: [number, number][]) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (dx3 * dy2 - dx2 * dy3) / den, h = (dx1 * dy3 - dx3 * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  return `matrix3d(${[a / W, d / W, 0, g / W, b / H, e / H, 0, h / H, 0, 0, 1, 0, x0, y0, 0, 1].join(",")})`;
}
/** Key art for the cover: the work's own image, or its generated cover art at screen size. */
function heroSource(r: ArchiveRecord) {
  const own = r.hero ?? r.cover ?? (isPhotoSet(r) ? r.gallery?.[0]?.src : undefined);
  if (own) return media(own);
  let url = heroArt.get(r.id);
  if (!url) {
    const canvas = Object.assign(document.createElement("canvas"), { width: 1600, height: 900 });
    paintArtwork(canvas.getContext("2d")!, r, 0, 1600, 900);
    url = canvas.toDataURL("image/jpeg", 0.86);
    heroArt.set(r.id, url);
  }
  return url;
}

/** Photo sets get a page of their own: a booklet to leaf through (src/photo-book.ts), nothing about playing. */
const isPhotoSet = (r: ArchiveRecord) => r.category === "Photography" && Boolean(r.gallery?.length);
/** The photo set's one mark, printed on the booklet's endpaper: contour lines round a summit, each ring a little uneven, the same on every visit. */
function contours() {
  const cx = 520, cy = 330, pts = 72, paths: string[] = [];
  for (let k = 1; k <= 18; k++) {
    const r = 22 + k * 36, p: [number, number][] = [];
    for (let j = 0; j < pts; j++) {
      const a = (j / pts) * Math.PI * 2;
      const wob = 1 + 0.15 * Math.sin(3 * a + k * 0.35) + 0.08 * Math.sin(5 * a - k * 0.6) + 0.04 * Math.sin(9 * a + k);
      p.push([cx + Math.cos(a) * r * wob * 1.4, cy + Math.sin(a) * r * wob * 0.85]);
    }
    const f = (n: number) => n.toFixed(1);
    let d = `M${f(p[0][0])} ${f(p[0][1])}`;
    // A closed Catmull-Rom curve through the points, written as cubic Béziers.
    for (let j = 0; j < pts; j++) {
      const p0 = p[(j - 1 + pts) % pts], p1 = p[j], p2 = p[(j + 1) % pts], p3 = p[(j + 2) % pts];
      d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
    }
    paths.push(`<path${k % 5 === 0 ? ' class="major"' : ""} d="${d}Z"/>`);
  }
  return `<svg class="pg-contours" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${paths.join("")}</svg>`;
}

const media = (value: string) => escapeHtml(isWeb(value) ? value : `${import.meta.env.BASE_URL}${value.replace(/^\//, "")}`);
const pad = (value: number) => String(value).padStart(2, "0");

/* ---- Sections laid out like the pages of a printed work sample (`spread` in content/README.md). ---- */
const mouse = (lit: "left" | "right" | "wheel") => {
  const on = "var(--pp-accent)", off = "#fff";
  return `<svg class="pg-mouse" viewBox="0 0 17 25" aria-hidden="true"><rect x="1" y="1" width="15" height="23" rx="7.5" fill="#fff"/><path d="M1.8 10V8.5A6.7 6.7 0 0 1 8.5 1.8V10Z" fill="${lit === "left" ? on : off}"/><path d="M15.2 10V8.5A6.7 6.7 0 0 0 8.5 1.8V10Z" fill="${lit === "right" ? on : off}"/><path d="M1 10H16M8.5 1V10" stroke="currentColor" stroke-width="1.4" fill="none"/><rect x="7.3" y="3.6" width="2.4" height="4.4" rx="1.2" fill="${lit === "wheel" ? on : "currentColor"}"/><rect x="1" y="1" width="15" height="23" rx="7.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;
};
const MOUSE_SAY: Record<string, string> = { "mouse-left": "Left mouse button", "mouse-right": "Right mouse button", "mouse-wheel": "Mouse wheel" };
const keyCap = (key: string) => key.startsWith("mouse-")
  ? `<span class="pg-key-mouse" role="img" aria-label="${MOUSE_SAY[key] ?? key}">${mouse(key.slice(6) as "left" | "right" | "wheel")}</span>`
  : `<kbd>${escapeHtml(key)}</kbd>`;

function spreadMarkup(s: CaseStudySection) {
  const e = escapeHtml, pics = s.media ?? [], body = s.body;
  const para = (list: string[]) => list.map((p) => `<p>${e(p)}</p>`).join("");
  const fig = (m: CaseStudyMedia | undefined, cls = "", n?: number) => m ? `<figure class="${cls}"><div class="pg-pic"><img src="${media(m.src)}" alt="${e(m.caption ?? m.title ?? s.heading)}" loading="lazy" decoding="async"${m.focus ? ` style="object-position:${e(m.focus)}"` : ""}>${
    (m.marks ?? []).map((p, k) => `<span class="pg-mark" style="left:${p.x}%;top:${p.y}%" aria-hidden="true">${k + 1}</span>`).join("")}</div>${
    m.title ? `<h3>${e(m.title)}</h3>` : ""}${m.caption ? `<figcaption>${n ? `<b>${n}</b>` : m.label ? `<b>${e(m.label)}</b>` : ""}${e(m.caption)}</figcaption>` : ""}${m.note ? `<p class="pg-fignote">${e(m.note)}</p>` : ""}</figure>` : "";
  const head = `<h2>${e(s.heading)}</h2>`;
  const note = s.note ? `<p class="pg-note">${e(s.note)}</p>` : "";
  const numbered = (list: string[]) => `<ol class="pg-numbered">${list.map((p) => {
    const [, lead, rest] = /^([^.:]+[.:])\s(.*)$/.exec(p) ?? [, "", p];
    return `<li>${lead ? `<b>${e(lead)}</b> ` : ""}${e(rest!)}</li>`;
  }).join("")}</ol>`;
  switch (s.spread) {
    case "prints": return `<div class="pg-col">${head}${para(body)}${note}</div><div class="pg-board">${pics.map((m) => fig(m, "pg-print")).join("")}</div>`;
    case "grid": return `<div class="pg-col">${head}${para(body)}</div><div><div class="pg-gridpics${pics.length === 3 ? " pg-three" : ""}">${pics.map((m, i) => fig(m, "", m.label ? undefined : i + 1)).join("")}</div>${note}</div>`;
    case "bleed": return `${fig(pics[0], "pg-bleedpic")}<div class="pg-col">${head}${para(body.slice(0, -1))}${fig(pics[1], "pg-inline")}${para(body.slice(-1))}</div>`;
    case "pair": return `${fig(pics[0])}<div class="pg-col">${head}${para(body.slice(0, -1))}</div><div class="pg-col pg-after">${para(body.slice(-1))}</div>${fig(pics[1])}`;
    case "herd": return `${head}<ul class="pg-species">${(s.herd ?? []).map((a) => `<li><img src="${media(a.src)}" alt="" loading="lazy">${e(a.name)}</li>`).join("")}</ul>
      <div class="pg-col">${para(body.slice(0, -1))}</div><div>${fig(pics[0])}<p class="pg-fignote">${e(body[body.length - 1])}</p></div>`;
    case "trio": return `<div class="pg-col">${head}${para(body)}</div><div class="pg-triopics">${pics.map((m, i) => fig(m, i ? "" : "pg-lead")).join("")}</div>`;
    case "annotated": return `${fig(pics[0], "pg-wide")}<div class="pg-col">${head}${para(body)}</div>${s.points ? numbered(s.points) : "<div></div>"}${fig(pics[1])}`;
    case "cards": return `<div class="pg-col">${head}${para(body.slice(0, 1))}</div><div class="pg-cardrow">${pics.map((m) => fig(m)).join("")}</div>${body.length > 1 ? `<div class="pg-col">${para(body.slice(1))}</div>` : ""}`;
    case "card": return `${fig(pics[0], "pg-backdrop")}<div class="pg-paper">${head}${(s.controls ?? []).map((row) =>
      `<p class="pg-keys">${row.map((c) => `<span class="pg-kp">${c.keys.map(keyCap).join("")}<span>${e(c.say)}</span></span>`).join("")}</p>`).join("")}</div>`;
    case "rows": return `<div class="pg-col">${head}${para(body)}</div><div class="pg-rowpics">${pics.map((m) => fig(m)).join("")}</div>`;
    case "float": return `${fig(pics[0])}<div class="pg-col">${head}${fig(pics[1], "pg-floatpic")}${para(body)}</div><div class="pg-strip">${pics.slice(2).map((m) => fig(m)).join("")}${s.note ? `<p>${e(s.note)}</p>` : ""}</div>`;
    case "banner": return `<div class="pg-wideset">${pics.map((m) => fig(m)).join("")}</div>${head}${para(body.slice(0, 1))}<div>${para(body.slice(1))}</div>`;
    case "tall": return `<div class="pg-tallpics">${pics.map((m) => fig(m)).join("")}</div><div class="pg-col">${head}${para(body)}</div>`;
    case "faces": return `${head}<ul class="pg-portraits">${(s.herd ?? []).map((a) => `<li><img src="${media(a.src)}" alt="" loading="lazy">${e(a.name)}${a.sub ? `<small>${e(a.sub)}</small>` : ""}</li>`).join("")}</ul>${para(body)}${fig(pics[0])}`;
    case "flank": return `${fig(pics[0])}<div class="pg-col">${head}${para(body)}</div>${fig(pics[1])}`;
    case "stack": return `<div class="pg-col">${head}${para(body)}</div><div class="pg-stackpics">${pics.map((m) => fig(m)).join("")}</div>`;
    case "beside": return `<div class="pg-col">${head}${para(body)}</div><div class="pg-sidepics">${pics.slice(0, 2).map((m) => fig(m)).join("")}</div>${pics.slice(2).map((m) => fig(m, "pg-band")).join("")}`;
    case "marked": return `${fig(pics[0])}<div class="pg-col">${head}${para(body.slice(0, 1))}${s.points ? numbered(s.points) : ""}${para(body.slice(1))}</div>`;
    case "edge": return `${fig(pics[0], "pg-bleedpic")}<div class="pg-col">${head}${para(body)}${note}</div>${fig(pics[1])}`;
    case "corner": return `<div class="pg-wideset">${pics.slice(0, -1).map((m) => fig(m)).join("")}</div>${fig(pics.at(-1), "pg-cornerpic")}<div class="pg-col">${head}${para(body.slice(0, 1))}</div><div class="pg-col pg-late">${para(body.slice(1))}</div>`;
    case "columns": {
      // A picture whose label names a point sits in that point's column; the rest run across the top.
      const points = (s.points ?? []).map((p) => /^([^.:]+)[.:]\s(.*)$/.exec(p) ?? [p, "", p]);
      const inColumn = (m: CaseStudyMedia) => points.some(([, lead]) => lead && m.label === lead);
      const top = pics.filter((m) => !inColumn(m));
      return `${top.length ? `<div class="pg-wideset">${top.map((m) => fig(m)).join("")}</div>` : ""}<div class="pg-col">${head}${para(body)}</div>${points.map(([, lead, rest]) => {
        const own = pics.find((m) => lead && m.label === lead);
        return `<div class="pg-col">${lead ? `<h3>${e(lead)}</h3>` : ""}${own ? fig({ ...own, label: undefined }, "pg-colpic") : ""}<p>${e(rest!)}</p></div>`;
      }).join("")}`;
    }
    case "steps": return `<div class="pg-col">${head}${para(body)}</div><div>${s.points ? numbered(s.points) : ""}${pics.map((m) => fig(m)).join("")}</div>`;
    case "list": return `<div class="pg-col">${head}${numbered(body)}</div><div class="pg-stackpics">${pics.map((m) => fig(m)).join("")}</div>`;
    case "side": case "side-right": return `${fig(pics[0], "pg-bleedpic")}<div class="pg-col">${head}${para(body)}${pics.length > 1 ? `<div class="pg-smallrow">${pics.slice(1).map((m) => fig(m)).join("")}</div>` : ""}</div>`;
    case "shots": return `${head}<div class="pg-cardrow">${pics.map((m) => fig(m)).join("")}</div><div class="pg-col">${para(body)}</div>`;
    case "deck": return `<div class="pg-wideset">${pics.slice(0, -1).map((m) => fig(m)).join("")}</div><div class="pg-col">${head}${para(body)}</div>${fig(pics.at(-1), "pg-deckpic")}`;
    default: return `<div class="pg-col">${head}${para(body)}</div>`;
  }
}
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const workHash = (id: string) => `#/work/${id.toLowerCase()}`;
export function workIdFromHash(hash = location.hash) {
  const match = /^#\/work\/(x-\d{3})$/i.exec(hash);
  return match ? match[1].toUpperCase() : null;
}

interface Neighbours { previous: ArchiveRecord; next: ArchiveRecord; position: number; total: number }

/** One block of the page below the cover. */
type Section =
  | { id: string; heading: string; kind: "play" | "trailer" | "playthrough" | "shots" | "about" }
  | { id: string; heading: string; kind: "study"; study: CaseStudySection };

/**
 * The page a work opens on once its disc is read: one scrolling page. The first screen is the
 * cover (the game's own shape for works with a `menu` theme, the key art otherwise) with the
 * title, a pitch and the Play / Trailer / Download buttons; below it, the trailer, one block per
 * case-study section, the screenshots and the links. Dots down the right edge
 * and the cover's own parts jump between blocks; ↑↓ step through them.
 */
export class ProjectPage {
  readonly root = document.createElement("div");
  private record: ArchiveRecord | null = null;
  private sections: Section[] = [];
  private state: "closed" | "opening" | "open" | "closing" = "closed";
  private timer = 0;
  private pushed = false;
  private returnFocus: HTMLElement | null = null;
  private introTimer = 0;
  private lift?: HTMLImageElement;
  private cover: GameCoverView | null = null;
  private watcher: IntersectionObserver | null = null;
  /** The block on screen (-1: the cover) and where the last key press is taking it. */
  private at = -1;
  private aim = -2;
  private aimTimer = 0;
  private shot = 0;
  /** The photo open full screen, -1 when none; it sits on the body so the page's scrolling can't move it. */
  private photo = -1;
  private photoFrom: HTMLElement | null = null;
  private lightbox = document.createElement("div");
  private book: PhotoBook | null = null;

  constructor(private handlers: { close: () => void; navigate: (direction: 1 | -1) => void; save: (id: string) => boolean; sound: (name: Sound) => void }) {
    this.root.id = "project-page";
    this.root.className = "project-page";
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-labelledby", "pp-title");
    this.root.hidden = true;
    document.body.append(this.root);
    this.lightbox.className = "pg-lightbox";
    this.lightbox.hidden = true;
    this.lightbox.setAttribute("role", "dialog");
    this.lightbox.setAttribute("aria-modal", "true");
    this.lightbox.setAttribute("aria-label", "Photo");
    document.body.append(this.lightbox);
    // Arrows step; anywhere else (the photo, the dark surround, Close) puts it away.
    this.lightbox.addEventListener("click", (event) => {
      const step = (event.target as Element).closest<HTMLElement>("[data-step]");
      if (step) this.showPhoto(this.photo + Number(step.dataset.step));
      else this.closePhoto();
    });
    this.root.addEventListener("click", (event) => {
      const target = event.target as Element;
      const button = target.closest<HTMLElement>("[data-page]");
      if (!button) return;
      const action = button.dataset.page;
      if (action === "back") this.handlers.close();
      if (action === "prev") this.handlers.navigate(-1);
      if (action === "next") this.handlers.navigate(1);
      if (action === "unity") this.loadUnity(button);
      if (action === "go") this.goTo(button.dataset.to!);
      if (action === "shot") this.showShot(Number(button.dataset.i));
      if (action === "turn") this.book?.turn(Number(button.dataset.d));
      if (action === "book-go") this.book?.go(Number(button.dataset.to));
      if (action === "photo") { this.photoFrom = button; this.showPhoto(Number(button.dataset.i)); }
      if (action === "chapter") this.seek(Number(button.dataset.at));
      if (action === "save" && this.record) this.setSaved(this.handlers.save(this.record.id));
      if (action === "fullscreen") void this.root.querySelector<HTMLIFrameElement>(".pp-unity iframe")?.requestFullscreen?.().catch(() => {});
    });
    this.root.addEventListener("keydown", (event) => this.trapFocus(event));
    // Pictures in a row share one height: once each loads, its width follows its shape (project-page.css, --r).
    this.root.addEventListener("load", (event) => {
      const img = event.target;
      if (img instanceof HTMLImageElement && img.naturalHeight && img.closest(".pg-wideset, .pg-tallpics, .pg-sidepics"))
        img.closest("figure")?.style.setProperty("--r", String(img.naturalWidth / img.naturalHeight));
    }, true);
  }

  get isOpen() { return this.state === "opening" || this.state === "open"; }
  /** Fully opaque: the 3D scene behind it can stop rendering. */
  get covering() { return this.state === "open"; }
  get currentId() { return this.record?.id ?? null; }

  open(record: ArchiveRecord, neighbours: Neighbours, options: { instant?: boolean; push?: boolean; intro?: boolean; from?: ScreenRect | null; saved?: boolean } = {}) {
    if (this.isOpen) { this.render(record, neighbours, options.saved); return; }
    this.render(record, neighbours, options.saved);
    if (options.push !== false && location.hash !== workHash(record.id)) {
      history.pushState({ work: record.id }, "", workHash(record.id));
      this.pushed = true;
    }
    this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    clearTimeout(this.timer);
    this.root.hidden = false;
    this.root.classList.toggle("instant", Boolean(options.instant));
    // The monitor has shown the loading and ends on this work's key art.
    clearTimeout(this.introTimer);
    this.state = "opening";
    const quad = !options.instant && options.from?.quad;
    this.root.classList.toggle("lifted", Boolean(quad));
    this.root.scrollTop = 0;
    const reveal = () => {
      this.root.classList.toggle("intro", Boolean(options.intro));
      if (options.intro) this.introTimer = window.setTimeout(() => this.root.classList.remove("intro"), 2600);
      this.cover?.begin(Boolean(options.instant));
      // Commit the hidden state first so the fade actually runs.
      void this.root.offsetWidth;
      this.root.classList.add("visible");
    };
    if (quad) this.liftFromScreen(record, quad, reveal);
    else reveal();
    this.root.querySelector<HTMLElement>("#pp-title")?.focus({ preventScroll: true });
    this.timer = window.setTimeout(() => { this.state = "open"; }, options.instant ? 0 : quad ? LIFT_MS + 340 : 340);
  }

  /** Replace the content in place, e.g. for previous/next. */
  render(record: ArchiveRecord, { previous, next, position, total }: Neighbours, saved = false) {
    const changed = this.record?.id !== record.id;
    this.record = record;
    if (changed && this.isOpen && location.hash !== workHash(record.id))
      history.replaceState({ work: record.id }, "", workHash(record.id));
    const e = escapeHtml;
    this.watcher?.disconnect();
    this.cover?.destroy();
    this.at = -1;
    this.aim = -2;
    this.shot = 0;
    this.sections = this.sectionsFor(record);
    const nav: CoverSection[] = this.sections.filter((s) => s.kind === "study").map((s) => ({ id: s.id, heading: s.heading }));
    const intro = this.introMarkup(record);
    this.cover = createGameCover(record, nav, intro, (id) => this.goTo(id));
    this.root.dataset.theme = isPhotoSet(record) ? "photos" : record.menu ?? "";
    this.closePhoto();
    this.book?.destroy();
    this.book = null;
    // Only links set on the work itself; `source` (the GitHub profile for every work) is not shown.
    const links = record.links ?? [];
    this.root.innerHTML = `
      <header class="pp-bar">
        <button type="button" data-page="back">← <span>Back</span><small>Esc</small></button>
        <span class="pp-brand" aria-hidden="true">Shuhang Chen</span>
        <nav aria-label="Switch work"><button type="button" class="pp-save" data-page="save" aria-pressed="${saved}">${saved ? "Saved" : "Save"}</button><button type="button" data-page="prev" aria-label="Previous work: ${e(previous.title)}">← <span>Prev</span></button><span class="pp-count">${pad(position)} / ${pad(total)}</span><button type="button" data-page="next" aria-label="Next work: ${e(next.title)}"><span>Next</span> →</button></nav>
      </header>
      ${isPhotoSet(record) ? `<section class="pg-cover pg-booklet" data-block="cover" aria-label="Photo book"><h1 id="pp-title" class="pg-hidden" tabindex="-1">${e(record.title)}</h1><div class="pg-bk-wrap"></div></section>` :
      `<section class="pg-cover${this.cover ? "" : " pg-plain"}" data-block="cover" aria-label="Cover">${this.cover ? "" : `
        <div class="pp-hub-art"><img src="${heroSource(record)}" alt="" decoding="async"></div>
        <div class="pg-plain-content"><h1 id="pp-title" tabindex="-1">${e(record.title)}</h1>${intro}</div>`}</section>`}
      <main class="pg-body">
        ${this.sections.map((s, i) => this.sectionMarkup(record, s, i)).join("")}
        ${links.length ? `<nav class="pg-end" aria-label="Links">${links.map((link) => `<a href="${e(link.url)}" target="_blank" rel="noopener noreferrer"><span class="pg-end-name">${contactIcon(link.label)}<strong>${e(link.label)}</strong></span><span class="pg-end-url">${e(shortUrl(link.url))}</span><span class="pg-end-go" aria-hidden="true">↗</span></a>`).join("")}</nav>` : ""}
      </main>
      ${this.moreMarkup(record)}
      <footer class="pp-next"><button type="button" data-page="next"><span>Next</span><strong>${e(next.title)} →</strong></button></footer>
      <nav class="pg-dots" aria-label="Sections"><button type="button" data-page="go" data-to="cover" title="Top" aria-label="Top"></button>${this.sections.map((s) => `<button type="button" data-page="go" data-to="${e(s.id)}" title="${e(s.heading)}" aria-label="${e(s.heading)}"></button>`).join("")}</nav>`;
    if (this.cover) {
      this.root.querySelector(".pg-cover")!.append(this.cover.el);
      this.cover.mount();
      // Switched to another work while open: its cover starts straight away.
      if (this.isOpen) this.cover.begin(reduced());
    }
    if (this.sections.some((s) => s.kind === "shots")) this.showShot(0);
    this.watch();
    if (changed) this.root.scrollTop = 0;
    if (isPhotoSet(record)) this.mountBook(record);
  }

  /** The booklet's spreads depend on which photos are tall and which wide, so it is laid out once their sizes are known. */
  private mountBook(record: ArchiveRecord) {
    const sizes = record.gallery!.map((g) => new Promise<number>((done) => {
      const img = new Image();
      img.onload = () => done(img.naturalWidth / (img.naturalHeight || 1));
      img.onerror = () => done(1.5);
      img.src = media(g.src).replace(/&amp;/g, "&");
    }));
    void Promise.all(sizes).then((ratios) => {
      const wrap = this.root.querySelector<HTMLElement>(".pg-bk-wrap");
      if (this.record !== record || !wrap) return;
      const book = bookMarkup(record, ratios, contours());
      wrap.innerHTML = book.html;
      this.book = new PhotoBook(wrap, book.pages, () => this.handlers.sound("tick"));
    });
  }

  /** At the foot of each main game's page: the smaller games, newest first, each opening its own page. */
  private moreMarkup(r: ArchiveRecord) {
    if (!featuredFiles.some((i) => records[i].id === r.id)) return "";
    const games = records.filter((g, i) => !featuredFiles.includes(i) && g.category === "Games")
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
    if (!games.length) return "";
    const e = escapeHtml;
    return `<section class="pg-more" aria-labelledby="pg-more-title"><h2 id="pg-more-title">More games</h2><ul>${games.map((g) => {
      const pic = g.cover ?? g.hero ?? g.gallery?.[0]?.src;
      return `<li><a href="${workHash(g.id)}">${pic ? `<img src="${media(pic)}" alt="" loading="lazy" decoding="async">` : "<span class=\"pg-more-blank\"></span>"}<strong>${e(g.title)}</strong><span>${e(g.en)}</span></a></li>`;
    }).join("")}</ul></section>`;
  }

  /** The blocks below the cover, in reading order. */
  private sectionsFor(r: ArchiveRecord): Section[] {
    const out: Section[] = [];
    if (isPhotoSet(r)) return [];
    if (r.unity) out.push({ id: "play", heading: "Play", kind: "play" });
    // Games with their own cover play the trailer on the cover itself (src/game-covers.ts).
    if ((r.trailer ?? r.video) && !r.menu) out.push({ id: "trailer", heading: "Trailer", kind: "trailer" });
    if (r.playthrough) out.push({ id: "playthrough", heading: "Full playthrough", kind: "playthrough" });
    r.study?.sections.forEach((study, i) => out.push({ id: `s${i + 1}`, heading: study.heading, kind: "study", study }));
    if (!r.study) out.push({ id: "about", heading: "About", kind: "about" });
    if (r.gallery?.length) out.push({ id: "shots", heading: "Screenshots", kind: "shots" });
    return out;
  }

  /** The cover's text block: one line, the pitch, the facts, and the Play / Trailer / Download buttons. */
  private introMarkup(r: ArchiveRecord) {
    const e = escapeHtml;
    const facts = r.study ? r.study.facts.map((f) => f.value) : [r.department, r.lead, r.date];
    // Small projects that live on itch.io: Play goes there, and nothing is shown as "not yet".
    const itch = r.unity ? undefined : r.links?.find((l) => /(^|\.)itch\.io$/.test(hostOf(l.url)))?.url;
    const button = (has: boolean, label: string, inner: string) => has ? inner : itch ? "" : `<span class="pg-off">${label} · not yet</span>`;
    return `<div class="pg-intro">
      <p class="pg-en">${e(r.en)}</p>
      <p class="pg-pitch">${e(r.study?.pitch ?? r.abstract)}</p>
      <p class="pg-facts">${facts.map(e).join(" · ")}</p>
      <div class="pg-actions">
        ${itch ? `<a href="${e(itch)}" target="_blank" rel="noopener noreferrer">Play on itch.io ↗</a>` : button(Boolean(r.unity), "Play", `<button type="button" data-page="go" data-to="play">Play</button>`)}
        ${button(Boolean(r.trailer ?? r.video), "Trailer", `<button type="button" data-page="go" data-to="trailer">Trailer</button>`)}
        ${r.playthrough ? `<button type="button" data-page="go" data-to="playthrough">Full playthrough</button>` : ""}
        ${button(Boolean(r.download), "Download", `<a href="${e(r.download?.url ?? "")}" target="_blank" rel="noopener noreferrer">Download${r.download?.size ? ` · ${e(r.download.size)}` : ""}</a>`)}
      </div></div>`;
  }

  private sectionMarkup(r: ArchiveRecord, s: Section, i: number) {
    const e = escapeHtml, open = `<section class="pg-sec pg-${s.kind}" id="sec-${e(s.id)}" data-block="${e(s.id)}" data-i="${i}" tabindex="-1">`;
    if (s.kind === "study" && s.study.spread) return `${open.replace('class="pg-sec ', `class="pg-sec pg-spread pg-${e(s.study.spread)} `)}${spreadMarkup(s.study)}</section>`;
    if (s.kind === "study") {
      const [big, small] = s.study.media ?? [];
      const figure = (m: { src: string; caption?: string }, cls: string) => `<figure class="${cls}"><img src="${media(m.src)}" alt="${e(m.caption ?? s.heading)}" loading="lazy" decoding="async">${m.caption ? `<figcaption>${e(m.caption)}</figcaption>` : ""}</figure>`;
      return `${open}<div class="pg-text"><h2>${e(s.heading)}</h2><p>${e(s.study.summary ?? s.study.body[0])}</p></div>
        ${big ? `<div class="pg-pics">${figure(big, "pg-big")}${small ? figure(small, "pg-small") : ""}</div>` : ""}</section>`;
    }
    if (s.kind === "play") return `${open}<h2>Play</h2><div class="pp-frame">${this.unityMarkup(r)}</div></section>`;
    if (s.kind === "trailer") return `${open}<h2>Trailer</h2><div class="pp-frame">${this.videoMarkup(r, (r.trailer ?? r.video)!)}</div></section>`;
    if (s.kind === "playthrough") {
      const run = r.playthrough!;
      const chapters = run.chapters?.length ? `<ol class="pg-chapters">${run.chapters.map((c) => `<li><button type="button" data-page="chapter" data-at="${seconds(c.at)}"><span>${e(c.at)}</span>${e(c.label)}</button></li>`).join("")}</ol>` : "";
      return `${open}<h2>Full playthrough</h2><div class="pp-frame">${this.videoMarkup(r, run.src)}</div>${chapters}</section>`;
    }
    if (s.kind === "shots") {
      return `${open}<h2>Screenshots</h2><div class="pg-shots"><figure class="pg-shot"></figure><div class="pg-thumbs">${r.gallery!.map((shot, k) => `<button type="button" data-page="shot" data-i="${k}" aria-label="Screenshot ${k + 1}"><img src="${media(shot.src)}" alt="" loading="lazy"></button>`).join("")}</div></div></section>`;
    }
    return `${open}<h2>About</h2><div class="pg-prose"><p>${e(r.abstract)}</p><ol class="pg-list">${r.findings.map((f) => `<li>${e(f)}</li>`).join("")}</ol>
        ${r.tags?.length ? `<p class="pg-tags">${r.tags.map(e).join(" · ")}</p>` : ""}</div></section>`;
  }

  private showPhoto(i: number) {
    const photos = this.record?.gallery;
    if (!photos?.length) return;
    const first = this.photo < 0;
    this.photo = (i + photos.length) % photos.length;
    const p = photos[this.photo], e = escapeHtml;
    this.lightbox.innerHTML = `<button type="button" class="pg-lb-close">Close <span aria-hidden="true">×</span></button>
      <button type="button" class="pg-lb-step" data-step="-1" aria-label="Previous photo">←</button>
      <figure><img src="${media(p.src)}" alt="${e(p.caption ?? "")}"><figcaption><span>${this.photo + 1} / ${photos.length}</span>${e(p.caption ?? "")}</figcaption></figure>
      <button type="button" class="pg-lb-step" data-step="1" aria-label="Next photo">→</button>`;
    this.lightbox.hidden = false;
    if (first) this.lightbox.querySelector<HTMLElement>(".pg-lb-close")?.focus({ preventScroll: true });
  }

  private closePhoto() {
    if (this.photo < 0) return;
    this.photo = -1;
    this.lightbox.hidden = true;
    this.lightbox.innerHTML = "";
    this.photoFrom?.focus({ preventScroll: true });
    this.photoFrom = null;
  }

  /** Keeps the cover, the dots and the top bar in step with the block on screen. */
  private watch() {
    const blocks = [...this.root.querySelectorAll<HTMLElement>("[data-block]")];
    // A band across the middle of the window: the block inside it is the one being read.
    this.watcher = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target as HTMLElement;
        this.at = el.dataset.block === "cover" ? -1 : Number(el.dataset.i);
      }
      this.sync();
    }, { root: this.root, rootMargin: "-45% 0px -45% 0px", threshold: 0 });
    blocks.forEach((b) => this.watcher!.observe(b));
    this.sync();
  }

  private sync() {
    const current = this.sections[this.at];
    this.root.classList.toggle("scrolled", this.at >= 0);
    this.root.querySelectorAll<HTMLElement>(".pg-dots button").forEach((dot, i) => dot.classList.toggle("on", i === this.at + 1));
    // The cover marks its own sections and keeps the last one when the page comes back up to it,
    // so the hiker, the gears or the paw show where the reader got to.
    const study = this.sections.filter((s) => s.kind === "study");
    if (current?.kind === "study") this.cover?.current(study.indexOf(current));
  }

  /** Scroll to a block by id ("cover" for the top). */
  private goTo(id: string) {
    const behavior: ScrollBehavior = reduced() || this.root.classList.contains("instant") ? "instant" : "smooth";
    if (id === "cover") { this.root.scrollTo({ top: 0, behavior }); return; }
    // A cover with the trailer on it starts it in place.
    if (id === "trailer" && this.cover && !this.sections.some((s) => s.id === "trailer")) { this.root.scrollTo({ top: 0, behavior }); this.cover.play(); return; }
    this.root.querySelector<HTMLElement>(`#sec-${CSS.escape(id)}`)?.scrollIntoView({ behavior, block: "start" });
  }

  /** ↑↓ and Page keys step through the blocks; ←→ turn the screenshots; false when the page has no use for the key. */
  handleKey(event: KeyboardEvent) {
    // A photo open full screen takes the arrows and Esc; Tab stays inside it.
    if (this.photo >= 0) {
      if (event.key === "Escape") this.closePhoto();
      else if (event.key === "ArrowLeft" || event.key === "ArrowRight") this.showPhoto(this.photo + (event.key === "ArrowRight" ? 1 : -1));
      else if (event.key === "Tab") {
        const items = [...this.lightbox.querySelectorAll<HTMLElement>("button")], at = items.indexOf(document.activeElement as HTMLElement);
        items[(at + (event.shiftKey ? -1 : 1) + items.length) % items.length]?.focus();
      }
      return true;
    }
    if (event.target instanceof HTMLElement && event.target.closest("video, iframe, input")) return false;
    const step = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[event.key];
    if (step) {
      // Count from where the last press is headed, so quick presses add up mid-scroll.
      const from = this.aim > -2 ? this.aim : this.at;
      this.aim = Math.max(-1, Math.min(this.sections.length - 1, from + step));
      clearTimeout(this.aimTimer);
      this.aimTimer = window.setTimeout(() => (this.aim = -2), 800);
      this.goTo(this.aim < 0 ? "cover" : this.sections[this.aim].id);
      return true;
    }
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && this.book && this.at < 0) {
      this.book.turn(event.key === "ArrowRight" ? 1 : -1);
      return true;
    }
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && this.sections[this.at]?.kind === "shots") {
      this.showShot(this.shot + (event.key === "ArrowRight" ? 1 : -1));
      return true;
    }
    return false;
  }

  private showShot(i: number) {
    const shots = this.record?.gallery;
    if (!shots?.length) return;
    this.shot = (i + shots.length) % shots.length;
    const shot = shots[this.shot], e = escapeHtml;
    const figure = this.root.querySelector(".pg-shot");
    if (!figure) return;
    figure.innerHTML = `<div class="pp-frame"><img src="${media(shot.src)}" alt="${e(shot.caption ?? this.record!.title)}"></div>
      <figcaption><span>${this.shot + 1} / ${shots.length}</span>${e(shot.caption ?? "")}${shot.note ? `<p>${e(shot.note)}</p>` : ""}</figcaption>`;
    this.root.querySelectorAll("[data-page=shot]").forEach((el, k) => el.classList.toggle("on", k === this.shot));
  }

  setSaved(saved: boolean) {
    const button = this.root.querySelector<HTMLElement>(".pp-save");
    if (!button) return;
    button.textContent = saved ? "Saved" : "Save";
    button.setAttribute("aria-pressed", String(saved));
  }

  /**
   * The key art lifts off the monitor: a 16:9 image pinned to the screen's four
   * projected corners (perspective included) eases out until it sits exactly where
   * the page's cover art will be, cropped the same way, then hands over to the page,
   * whose text rises in around it. The handover itself is invisible.
   */
  private liftFromScreen(record: ArchiveRecord, quad: [number, number][], done: () => void) {
    this.lift?.remove();
    const img = Object.assign(document.createElement("img"), { src: heroSource(record), alt: "", className: "pp-lift" });
    // The cover art's box once the page shows, and the 16:9 frame that covers it as object-fit does.
    const R = this.root.querySelector(".pp-hub-art, .tm-art")?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
    const ew = Math.max(R.width, (R.height * 16) / 9), eh = (ew * 9) / 16;
    const ex = R.left + (R.width - ew) / 2, ey = R.top + (R.height - eh) / 2;
    const target: [number, number][] = [[ex, ey], [ex + ew, ey], [ex + ew, ey + eh], [ex, ey + eh]];
    const crop = [R.top - ey, ex + ew - R.right, ey + eh - R.bottom, R.left - ex];
    Object.assign(img.style, { width: `${ew}px`, height: `${eh}px` });
    document.body.append(img);
    this.lift = img;
    const start = performance.now();
    // Ease out: it leaves the screen at the speed the camera was closing in, then settles.
    const ease = (t: number) => 1 - (1 - t) ** 3;
    const frame = (now: number) => {
      if (this.lift !== img) return;
      const t = Math.min(1, (now - start) / LIFT_MS), k = ease(t);
      const q = quad.map(([x, y], i) => [x + (target[i][0] - x) * k, y + (target[i][1] - y) * k] as [number, number]);
      img.style.transform = quadMatrix(ew, eh, q);
      img.style.clipPath = `inset(${crop.map((v) => `${v * k}px`).join(" ")})`;
      // A touch of screen glow that burns off as it lands.
      img.style.filter = `brightness(${1.12 - 0.12 * k})`;
      if (t < 1) { requestAnimationFrame(frame); return; }
      done();
      // Same picture in the same place underneath: drop it once the page has faded up.
      window.setTimeout(() => { if (this.lift === img) { img.remove(); this.lift = undefined; } }, 380);
    };
    img.style.transform = quadMatrix(ew, eh, quad);
    requestAnimationFrame(frame);
  }

  close(options: { syncHistory?: boolean } = {}) {
    this.lift?.remove();
    this.lift = undefined;
    this.closePhoto();
    if (!this.isOpen) return false;
    clearTimeout(this.timer);
    clearTimeout(this.introTimer);
    this.root.classList.remove("intro");
    this.state = "closing";
    this.root.classList.remove("visible");
    if (options.syncHistory !== false && workIdFromHash()) {
      if (this.pushed) history.back();
      else history.replaceState(null, "", location.pathname + location.search);
    }
    this.pushed = false;
    const instant = this.root.classList.contains("instant");
    this.timer = window.setTimeout(() => {
      this.state = "closed";
      this.root.hidden = true;
      // Stop video and Unity playback.
      this.watcher?.disconnect();
      this.watcher = null;
      this.cover?.destroy();
      this.cover = null;
      this.book?.destroy();
      this.book = null;
      this.root.innerHTML = "";
      this.record = null;
      this.returnFocus?.focus({ preventScroll: true });
    }, instant ? 0 : 240);
    return true;
  }

  setInstant(instant: boolean) { this.root.classList.toggle("instant", instant); }

  private unityMarkup(r: ArchiveRecord) {
    const poster = r.hero ?? r.cover;
    return `<div class="pp-unity" data-src="${media(r.unity!)}">${poster ? `<img src="${media(poster)}" alt="">` : `<div class="pp-mark">${logo}</div>`}<button type="button" class="pp-play" data-page="unity">▶ <span>Load the game</span><small>Unity WebGL, a large download</small></button></div>`;
  }

  private videoMarkup(r: ArchiveRecord, src: string) {
    if (isFile(src)) return `<video controls playsinline preload="metadata"${r.cover ? ` poster="${media(r.cover)}"` : ""} src="${media(src)}"></video>`;
    if (isWeb(src)) return `<iframe src="${escapeHtml(embedUrl(src))}" title="${escapeHtml(r.title)} video" loading="lazy" allow="fullscreen; picture-in-picture; encrypted-media; autoplay" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
    return "";
  }

  /** A playthrough chapter: jump the video there and start it. */
  private seek(at: number) {
    const frame = this.root.querySelector<HTMLElement>(".pg-playthrough .pp-frame > video, .pg-playthrough .pp-frame > iframe");
    if (frame instanceof HTMLVideoElement) { frame.currentTime = at; void frame.play().catch(() => {}); }
    else if (frame instanceof HTMLIFrameElement && this.record?.playthrough) frame.src = embedUrl(this.record.playthrough.src, { start: at });
  }

  private loadUnity(button: HTMLElement) {
    const host = button.closest<HTMLElement>(".pp-unity")!;
    const frame = document.createElement("iframe");
    frame.src = host.dataset.src!;
    frame.title = `${this.record?.title ?? ""}`;
    frame.allow = "fullscreen; autoplay; gamepad; xr-spatial-tracking";
    frame.allowFullscreen = true;
    const full = document.createElement("button");
    full.type = "button";
    full.className = "pp-fullscreen";
    full.dataset.page = "fullscreen";
    full.textContent = "Full screen ⤢";
    host.replaceChildren(frame, full);
    frame.focus();
  }

  private trapFocus(event: KeyboardEvent) {
    if (event.key !== "Tab") return;
    const items = [...this.root.querySelectorAll<HTMLElement>("a[href],button,summary,iframe,video[controls],[tabindex='0']")]
      .filter((el) => el.getClientRects().length > 0);
    const first = items[0], last = items.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement?.id === "pp-title")) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
}
