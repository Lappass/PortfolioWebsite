import type { ArchiveRecord } from "./data";
import { escapeHtml } from "./html";

/**
 * A photo set as a small printed booklet: one spread on screen at a time, turned page by page.
 * The cover holds the first photo; the spreads after it are laid out from the photos' shapes
 * (a tall photo fills a page, a wide one runs across both or sits small on white); the last
 * spread lists every photo with its page. On narrow screens the pages lie in a row you swipe.
 */

type Pic = { i: number; src: string; caption: string; ratio: number };
type Spread =
  | { kind: "open"; pic?: Pic }
  | { kind: "across" | "bleed" | "quiet"; pic: Pic }
  | { kind: "pair" | "duo"; pics: [Pic, Pic] }
  | { kind: "end" };

const pad = (n: number) => String(n).padStart(2, "0");
const tall = (p: Pic) => p.ratio < 1;

/** Which spreads the photos go on, in order. */
function plan(pics: Pic[]) {
  const [cover, ...rest] = pics;
  const spreads: Spread[] = [];
  // The opening faces the text with a page-filling photo, the first tall one if there is one.
  const lead = rest.findIndex(tall);
  spreads.push({ kind: "open", pic: rest.splice(lead >= 0 ? lead : 0, 1)[0] });
  let wide = 0;
  while (rest.length) {
    const p = rest.shift()!;
    if (tall(p)) {
      spreads.push(rest[0] && tall(rest[0]) ? { kind: "duo", pics: [p, rest.shift()!] } : { kind: "bleed", pic: p });
      continue;
    }
    // Wide photos take turns: across both pages, a pair facing each other, one small on white.
    const turn = (["across", "pair", "quiet"] as const)[wide++ % 3];
    if (turn === "pair" && rest[0] && !tall(rest[0])) spreads.push({ kind: "pair", pics: [p, rest.shift()!] });
    else spreads.push({ kind: turn === "across" ? "across" : "quiet", pic: p });
  }
  spreads.push({ kind: "end" });
  return { cover, spreads };
}

export function bookMarkup(r: ArchiveRecord, ratios: number[], contours: string) {
  const e = escapeHtml;
  const media = (v: string) => e(/^https?:/.test(v) ? v : `${import.meta.env.BASE_URL}${v.replace(/^\//, "")}`);
  const pics: Pic[] = (r.gallery ?? []).map((g, i) => ({ i, src: g.src, caption: g.caption ?? "", ratio: ratios[i] || 1.5 }));
  const { cover, spreads } = plan(pics);
  const total = pics.length;

  // Where each photo is printed, for the list at the back.
  const where = new Map<number, string>([[cover.i, "Cover"]]);
  spreads.forEach((s, j) => {
    const left = 2 * j + 1, right = left + 1;
    if (s.kind === "open" && s.pic) where.set(s.pic.i, String(right));
    if (s.kind === "across") where.set(s.pic.i, `${left}–${right}`);
    if (s.kind === "bleed") where.set(s.pic.i, String(left));
    if (s.kind === "quiet") where.set(s.pic.i, String(right));
    if (s.kind === "pair" || s.kind === "duo") { where.set(s.pics[0].i, String(left)); where.set(s.pics[1].i, String(right)); }
  });

  const photo = (p: Pic, cls = "") => `<button type="button" class="pg-bk-pic ${cls}" data-page="photo" data-i="${p.i}" aria-label="Open photo ${p.i + 1}${p.caption ? `: ${e(p.caption)}` : ""}"><img src="${media(p.src)}" alt="${e(p.caption)}" decoding="async" draggable="false"></button>`;
  const cap = (p: Pic) => `<p class="pg-bk-cap"><b>${pad(p.i + 1)}</b>${e(p.caption)}</p>`;
  const folio = (n: number) => `<span class="pg-bk-folio">${n}</span>`;
  const page = (cls: string, inner: string) => `<div class="pg-bk-page ${cls}">${inner}</div>`;

  const coverPage = page("pg-bk-cover", `<p class="pg-bk-title">${e(r.title)}</p><p class="pg-bk-by">Photographs by Shuhang Chen</p>${photo(cover, "pg-bk-coverpic")}<p class="pg-bk-year">${e(r.date)}</p>`);
  const backPage = page("pg-bk-back", `<p class="pg-bk-en">${e(r.en)}</p><p>Shuhang Chen · ${e(r.date)}</p>`);

  /** A spread's two pages, left then right; numbered from the first page inside. */
  const sides = (s: Spread, j: number): [string, string] => {
    const L = 2 * j + 1, R = L + 1;
    switch (s.kind) {
      case "open": return [
        page("pg-bk-text", `<p class="pg-bk-en">${e(r.en)}</p><p class="pg-bk-head">${e(r.title)}</p><p class="pg-bk-body">${e(r.abstract)}</p><p class="pg-bk-facts">${total} photos · ${e(r.date)}</p>${s.pic ? cap(s.pic) : ""}${folio(L)}`),
        s.pic ? page("pg-bk-bleed", photo(s.pic)) : page("pg-bk-blank", folio(R))];
      case "across": return [
        page("pg-bk-across pg-bk-half-l", photo(s.pic)),
        page("pg-bk-across pg-bk-half-r", `${photo(s.pic)}${cap(s.pic)}${folio(R)}`)];
      case "pair": return [
        page("pg-bk-framed", `<figure>${photo(s.pics[0])}${cap(s.pics[0])}</figure>${folio(L)}`),
        page("pg-bk-framed pg-bk-low", `<figure>${photo(s.pics[1])}${cap(s.pics[1])}</figure>${folio(R)}`)];
      case "duo": return [page("pg-bk-bleed", photo(s.pics[0])), page("pg-bk-bleed", photo(s.pics[1]))];
      case "bleed": return [page("pg-bk-bleed", photo(s.pic)), page("pg-bk-note", `${cap(s.pic)}${folio(R)}`)];
      case "quiet": return [page("pg-bk-note", `${cap(s.pic)}${folio(L)}`), page("pg-bk-small", `${photo(s.pic)}${folio(R)}`)];
      case "end": return [
        page("pg-bk-index", `<p class="pg-bk-head">The photos</p><ol>${pics.map((p) => `<li><b>${pad(p.i + 1)}</b><span>${e(p.caption)}</span><i>${where.get(p.i) ?? ""}</i></li>`).join("")}</ol>${folio(L)}`),
        page("pg-bk-endpaper", contours)];
    }
  };
  const pages = [coverPage, ...spreads.flatMap(sides), backPage];

  // Wide screens: leaves hinged at the spine, the front of each a right-hand page, the back the next left-hand one.
  const leaves = [];
  for (let k = 0; k < pages.length / 2; k++) {
    const edge = (d: 1 | -1) => `<button type="button" class="pg-bk-edge" data-page="turn" data-d="${d}" tabindex="-1" aria-hidden="true"></button>`;
    leaves.push(`<div class="pg-bk-leaf" data-k="${k}"><div class="pg-bk-face pg-bk-front">${pages[2 * k]}${edge(1)}</div><div class="pg-bk-face pg-bk-backface">${pages[2 * k + 1]}${edge(-1)}</div></div>`);
  }
  // Narrow screens: one page at a time in a row; a photo across two pages becomes one wide page.
  const flat = [coverPage, ...spreads.flatMap((s, j) => s.kind === "across"
    ? [page("pg-bk-wide", `${photo(s.pic)}${cap(s.pic)}${folio(2 * j + 1)}`)]
    : sides(s, j)), backPage];

  return {
    leaves: leaves.length,
    pages: pages.length,
    html: `<div class="pg-bk-amb" aria-hidden="true"><img alt=""><img alt=""></div>
      <div class="pg-bk-stage"><div class="pg-bk" style="--leaves:${leaves.length}">${leaves.join("")}</div></div>
      <div class="pg-bk-bar"><button type="button" class="pg-bk-step" data-page="turn" data-d="-1" aria-label="Previous page">←</button><span class="pg-bk-map">${Array.from({ length: leaves.length + 1 }, (_, k) =>
        `<button type="button" data-page="book-go" data-to="${k}" class="${k === 0 || k === leaves.length ? "one" : ""}" aria-label="${k === 0 ? "Cover" : k === leaves.length ? "Back cover" : `Pages ${2 * k - 1}–${2 * k}`}"></button>`).join("")}</span><button type="button" class="pg-bk-step" data-page="turn" data-d="1" aria-label="Next page">→</button><span class="pg-bk-at" aria-live="polite"></span></div>
      <div class="pg-bk-row" tabindex="0" aria-label="Pages, swipe sideways">${flat.map((p) => `<div class="pg-bk-slot">${p}</div>`).join("")}</div>`,
  };
}

/** Turning the leaves: `at` is how many have been turned (0 = closed on the cover, all = closed on the back). */
export class PhotoBook {
  private at = 0;
  private leaves: HTMLElement[];
  private flipping = new Map<HTMLElement, number>();
  private label: HTMLElement | null;

  constructor(private root: HTMLElement, private pages: number, private onTurn: () => void) {
    this.leaves = [...root.querySelectorAll<HTMLElement>(".pg-bk-leaf")];
    this.label = root.querySelector(".pg-bk-at");
    // A drag sideways across the book turns it too.
    let x = 0;
    const book = root.querySelector<HTMLElement>(".pg-bk");
    book?.addEventListener("pointerdown", (event) => { x = event.clientX; });
    book?.addEventListener("pointerup", (event) => {
      const dx = event.clientX - x;
      if (Math.abs(dx) > 50) this.turn(dx < 0 ? 1 : -1);
    });
    // Narrow screens: the blurred photo behind follows the page swiped into view.
    const row = root.querySelector<HTMLElement>(".pg-bk-row");
    row?.addEventListener("scroll", () => {
      const slots = [...row.children] as HTMLElement[];
      const box = row.getBoundingClientRect(), mid = box.left + box.width / 2;
      const slot = slots.find((el) => el.getBoundingClientRect().right > mid);
      this.show([...(slot?.querySelectorAll("img") ?? [])].map((img) => img.src).find((u) => !u.endsWith(".svg")));
    }, { passive: true });
    this.sync(false);
  }

  turn(d: number) { return this.go(this.at + Math.sign(d)); }

  /** Turns to `target` (0 = cover); several leaves go over one after another. */
  go(target: number) {
    const to = Math.max(0, Math.min(this.leaves.length, target));
    if (to === this.at) return false;
    const n = this.leaves.length;
    // The leaves on the move ride above the rest until they land, the last to go on top.
    const moving = to > this.at ? [...Array(to - this.at).keys()].map((j) => this.at + j) : [...Array(this.at - to).keys()].map((j) => this.at - 1 - j);
    moving.forEach((k, j) => {
      const leaf = this.leaves[k];
      clearTimeout(this.flipping.get(leaf));
      leaf.style.zIndex = String(n + 1 + j);
      leaf.style.transitionDelay = `${j * 90}ms`;
      this.flipping.set(leaf, window.setTimeout(() => { this.flipping.delete(leaf); leaf.style.transitionDelay = ""; this.stack(); }, 760 + j * 90));
    });
    this.at = to;
    this.sync(true);
    this.onTurn();
    return true;
  }

  private stack() {
    const n = this.leaves.length;
    this.leaves.forEach((leaf, k) => { if (!this.flipping.has(leaf)) leaf.style.zIndex = String(k < this.at ? k + 1 : n - k); });
  }

  private sync(_animated: boolean) {
    const n = this.leaves.length;
    this.leaves.forEach((leaf, k) => {
      leaf.classList.toggle("turned", k < this.at);
      // Only the two pages in view take clicks and focus.
      leaf.querySelector<HTMLElement>(".pg-bk-front")!.inert = k !== this.at;
      leaf.querySelector<HTMLElement>(".pg-bk-backface")!.inert = k !== this.at - 1;
    });
    this.stack();
    const book = this.root.querySelector<HTMLElement>(".pg-bk");
    book?.classList.toggle("closed-front", this.at === 0);
    book?.classList.toggle("closed-back", this.at === n);
    book?.style.setProperty("--lt", String(this.at));
    book?.style.setProperty("--rt", String(n - this.at));
    this.root.querySelectorAll<HTMLElement>(".pg-bk-map button").forEach((b, k) => b.classList.toggle("on", k === this.at));
    this.ambient();
    const [prev, next] = this.root.querySelectorAll<HTMLButtonElement>(".pg-bk-step");
    if (prev) prev.disabled = this.at === 0;
    if (next) next.disabled = this.at === n;
    if (this.label) this.label.textContent = this.at === 0 ? "Cover" : this.at === n ? "Back cover" : `${2 * this.at - 1}–${2 * this.at} of ${this.pages - 2}`;
  }

  /** Behind the book, the photo now open, blurred; it fades over when the page turns. */
  private ambient() {
    const faces = [this.leaves[this.at - 1]?.querySelector(".pg-bk-backface"), this.leaves[this.at]?.querySelector(".pg-bk-front")];
    this.show(faces.flatMap((f) => [...(f?.querySelectorAll<HTMLImageElement>("img") ?? [])]).map((img) => img.src).find((u) => !u.endsWith(".svg")));
  }

  private show(src?: string) {
    const [a, b] = this.root.querySelectorAll<HTMLImageElement>(".pg-bk-amb img");
    if (!a || !src) return;
    const shown = a.classList.contains("on") ? a : b.classList.contains("on") ? b : null;
    if (shown?.src === src) return;
    const next = shown === a ? b : a;
    next.src = src;
    next.classList.add("on");
    shown?.classList.remove("on");
  }

  destroy() { this.flipping.forEach((t) => clearTimeout(t)); this.flipping.clear(); }
}
