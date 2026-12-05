import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { profile } from "./profile";
import { drawIdentity, prepareIdentity } from "./profile-particles";
import type { ArchiveRecord } from "./data";
import { loaderFor } from "./game-loaders";
import { drawCover, workImage } from "./case-art";
import { disposeThreeTree } from "./three-resources";

/**
 * Shared terminal: open case at left, monitor at centre, upright drive at right,
 * with a continuous base beneath the assembly.
 */
const SETUP_ORIGIN = new THREE.Vector3(4.2, 0, -1);
/** Shared cue: the pickup completes, then light and camera wake together. */
export const PLAYER_WAKE_START = .38;

/**
 * The console and monitor beside the open case (art/console_setup.py). The disc
 * goes into the console slot, then the camera travels to the monitor, whose
 * screen shows the loading progress.
 */
export class ConsoleSetup {
  readonly group = new THREE.Group();
  /** Slot mouth and screen centre, in case-local units. */
  readonly slotLocal = new THREE.Vector3(8.675, 2.4, 0.05);
  readonly screenLocal = new THREE.Vector3(4.2, 2.75, -3.035);
  screenHeight = 3.6;
  /** What the workspace shows: the profile's particle portrait, or the game library's backdrop. */
  workspaceKind: "profile" | "library" = "profile";
  libraryArt: HTMLImageElement | null = null;
  private monitor = new THREE.Group();
  private controller = new THREE.Group();
  private controllerPivot = new THREE.Vector3(-.2, .36, .75);
  private playerLights: THREE.MeshStandardMaterial[] = [];
  get playerLightIntensity() { return this.playerLights[0]?.emissiveIntensity ?? 0; }
  private lamp = new THREE.PointLight("#ffe2bd", 0, 24, 0);
  /** The picture on the screen lights the desk in its own average colour. */
  private glow = new THREE.PointLight("#000000", 0, 13, 1.1);
  private probe = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
  private glowLevel = 0;
  /** Live input mirrored on the desk controller: axes in -1..1 (up is +1), buttons 0..1. */
  readonly pad = { lx: 0, ly: 0, rx: 0, ry: 0, dx: 0, dy: 0, a: 0, b: 0, x: 0, y: 0, home: 0 };
  private padShown = { ...this.pad };
  private parts = new Map<string, THREE.Group>();
  private confirm?: THREE.MeshStandardMaterial;
  /** The controller's RGB band and well rings: a rainbow that flows along each loop (u runs round it). */
  private rgb?: THREE.MeshStandardMaterial;
  private rainbow = (() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 256, height: 1 });
    const context = canvas.getContext("2d")!;
    for (let x = 0; x < 256; x++) {
      context.fillStyle = `hsl(${x / 256 * 360} 100% 55%)`;
      context.fillRect(x, 0, 1, 1);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  })();
  /** Where the figure stands on the desk, in case-local units: front-left of the monitor. */
  static readonly FIGURE_SPOT = SETUP_ORIGIN.clone().add(new THREE.Vector3(-2.15, .02, -.85));
  /** How present the desk is: 0 hidden, 1 fully there. */
  presence = 0;
  private last = 0;
  private screenGeometry?: THREE.BufferGeometry;
  /** Monitor foot centre in setup units (art/console_setup.py: MX, foot y). */
  private monitorPivot = new THREE.Vector3(0, 0, -2.35);
  private light?: THREE.MeshStandardMaterial;
  private surfaces: THREE.Material[] = [];
  private canvas = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 });
  private texture = new THREE.CanvasTexture(this.canvas);
  private drawn = "";
  loaded = false;
  private disposed = false;
  /**
   * The desk's two lights live outside `group` and stay in the scene, dark while the desk is
   * hidden: three.js builds every material's shader for a fixed number of lights, so lights
   * that come and go with the desk would recompile the whole scene the first time it appears.
   */
  readonly lights = new THREE.Group();

  constructor() {
    void prepareIdentity(profile.name);
    this.group.matrixAutoUpdate = false;
    this.group.visible = false;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    // glTF UVs run top-down.
    this.texture.flipY = false;
    this.monitor.position.copy(this.monitorPivot);
    this.group.add(this.monitor);
    this.controller.position.copy(this.controllerPivot);
    this.group.add(this.controller);
    // A local warm key light, lit only while the camera is at the console (decay 0, range 24).
    this.lights.matrixAutoUpdate = false;
    this.lamp.position.set(-2, 6.5, 5);
    this.lights.add(this.lamp);
    this.glow.position.set(0, 2.5, -.7);
    this.lights.add(this.glow);
  }

  async load(url: string) {
    // The asset is meshopt-compressed with WebP textures (see art/console_setup.py).
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
    if (this.disposed) { disposeThreeTree(gltf.scene); return; }
    gltf.scene.updateMatrixWorld(true);
    const slot = gltf.scene.getObjectByName("Console_Slot");
    if (slot) this.slotLocal.copy(slot.getWorldPosition(new THREE.Vector3())).add(SETUP_ORIGIN);
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const source = o.material as THREE.MeshStandardMaterial;
      let material: THREE.Material;
      if (o.name === "Monitor_Screen") {
        material = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false });
        this.screenGeometry = o.geometry;
        const box = new THREE.Box3().setFromObject(o);
        this.screenLocal.copy(box.getCenter(new THREE.Vector3())).add(SETUP_ORIGIN);
        this.screenHeight = box.max.y - box.min.y;
      } else {
        const standard = o.name.startsWith('Controller_') ? source.clone() : new THREE.MeshStandardMaterial({ color: source.color, roughness: source.roughness, metalness: source.metalness });
        if (o.name === "Slot_Light") {
          standard.emissive.set("#ffd9a0");
          this.light = standard;
        }
        if (o.name.startsWith("Controller_Player_Light")) {
          // The home mark (crescent and eye) is its own mesh on the dark button, so it glows whole.
          standard.emissive.set("#ffb43b");
          standard.toneMapped = false;
          standard.emissiveIntensity = 0;
          this.playerLights.push(standard);
        }
        if (o.name === "Controller_Light_RGB") {
          standard.emissive.set("#ffffff");
          standard.emissiveMap = this.rainbow;
          standard.toneMapped = false;
          standard.emissiveIntensity = 1.4;
          this.rgb = standard;
        }
        if (o.name === "Controller_Button_A_Ring") {
          // The confirm button answers a press through its amber ring.
          standard.emissive.set("#ffb43b");
          standard.emissiveIntensity = 0;
          this.confirm = standard;
        }
        material = standard;
      }
      const mesh = new THREE.Mesh(o.geometry, material);
      // Hashed coverage keeps depth ordering correct while the whole assembly
      // fades in; transparent shells would expose parts through each other.
      material.alphaHash = true;
      this.surfaces.push(material);
      mesh.applyMatrix4(o.matrixWorld);
      mesh.castShadow = o.name !== "Stand" && o.name !== "Monitor_Screen";
      mesh.receiveShadow = true;
      if (o.name.startsWith("Monitor_")) {
        // The monitor turns on its foot; keep its pieces relative to that pivot.
        mesh.position.sub(this.monitorPivot);
        this.monitor.add(mesh);
      } else if (o.name.startsWith("Controller_")) {
        mesh.position.sub(this.controllerPivot);
        const part = /^Controller_(Stick_[LR]|Dpad|Button_[ABXY])/.exec(o.name)?.[1];
        if (part) {
          // Each moving part hangs from its own centre; sticks pivot below the cap. Pieces that
          // ride on a part (the confirm ring on A) join its node.
          let node = this.parts.get(part);
          if (!node) {
            const centre = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).sub(this.controllerPivot);
            if (part.startsWith("Stick")) centre.y -= .12;
            node = new THREE.Group();
            node.position.copy(centre);
            node.userData.rest = centre.y;
            this.controller.add(node);
            this.parts.set(part, node);
          }
          mesh.position.sub(node.position);
          node.add(mesh);
        } else this.controller.add(mesh);
      } else this.group.add(mesh);
    });
    this.draw(0);
    this.loaded = true;
  }

  dispose() { this.disposed = true; }

  /**
   * Build the desk's shaders and upload its textures ahead of the first insert, so the
   * first time the desk appears does not stall on a slower machine.
   */
  async warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, target: THREE.WebGLRenderTarget | null) {
    if (!this.loaded) return;
    for (const material of this.surfaces) {
      const { map, emissiveMap } = material as THREE.MeshStandardMaterial;
      if (map) renderer.initTexture(map);
      if (emissiveMap) renderer.initTexture(emissiveMap);
    }
    renderer.initTexture(this.texture);
    // compile() only looks at visible objects; it runs synchronously, so the desk is never drawn here.
    // A shader also depends on where it draws (tone mapping is left to the output pass when the
    // scene goes through the composer), so compile for the target the frame really uses.
    const shown = this.group.visible, previous = renderer.getRenderTarget();
    this.group.visible = true;
    renderer.setRenderTarget(target);
    const ready = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(previous);
    this.group.visible = shown;
    await ready;
  }

  private animateDesk(time: number, lift: number) {
    const dt = THREE.MathUtils.clamp(time - this.last, 0, .1);
    this.last = time;
    const shown = this.padShown, follow = 1 - Math.exp(-dt * 24);
    for (const key of Object.keys(shown) as (keyof typeof shown)[]) shown[key] += (this.pad[key] - shown[key]) * follow;
    const tilt = (name: string, x: number, y: number, amount: number) => this.parts.get(name)?.rotation.set(-y * amount, 0, -x * amount);
    tilt("Stick_L", shown.lx, shown.ly, .34);
    tilt("Stick_R", shown.rx, shown.ry, .34);
    tilt("Dpad", shown.dx, shown.dy, .075);
    for (const key of ["a", "b", "x", "y"] as const) {
      const node = this.parts.get(`Button_${key.toUpperCase()}`);
      if (node) node.position.y = node.userData.rest - shown[key] * .022;
    }
    if (this.confirm) this.confirm.emissiveIntensity = shown.a * 3;
    // The rainbow flows round the loops, and brightens with any input.
    this.rainbow.offset.x = (this.rainbow.offset.x - dt * .18) % 1;
    if (this.rgb) this.rgb.emissiveIntensity = 1.4 + 1.2 * Math.max(shown.a, shown.b, shown.x, shown.y, Math.abs(shown.dx), Math.abs(shown.dy));
    for (const light of this.playerLights) light.emissiveIntensity = Math.max(light.emissiveIntensity, 1.6 * shown.home * (1 - lift));
  }

  /** Follow the case; `insert` drives the slot light and the loading screen. */
  update(caseMatrix: THREE.Matrix4, camera: THREE.Vector3, visible: boolean, insert: number, time: number, record: ArchiveRecord, workspace = 0, viewportAspect = 16 / 9) {
    // Solid by the time the figure hops onto it for the disc.
    const presence = Math.max(THREE.MathUtils.smoothstep(insert, 0.06, 0.16), THREE.MathUtils.smoothstep(workspace, .02, .18));
    this.group.visible = visible && this.loaded && presence > 0;
    this.presence = this.group.visible ? presence : 0;
    if (!this.group.visible) { this.lamp.intensity = this.glow.intensity = 0; return; }
    for (const surface of this.surfaces) {
      surface.opacity = presence;
    }
    this.group.matrix.copy(caseMatrix).multiply(new THREE.Matrix4().makeTranslation(SETUP_ORIGIN));
    this.group.matrixWorldNeedsUpdate = true;
    this.lights.matrix.copy(this.group.matrix);
    this.lights.matrixWorldNeedsUpdate = true;
    // One assembled terminal: screen and drive share a fixed forward direction.
    this.monitor.rotation.y = 0;
    // Put the controller back after acknowledgement, before the screen close-up.
    // Keeping it raised leaves it between the camera and the profile display.
    const lift = THREE.MathUtils.smoothstep(workspace, .18, .36) * (1 - THREE.MathUtils.smoothstep(workspace, .48, .64));
    this.controller.position.copy(this.controllerPivot);
    this.controller.position.y += lift * .78;
    this.controller.position.z += lift * .30;
    this.controller.rotation.x = lift * .95;
    // One acknowledgement pulse after the controller is fully lifted.
    for (const light of this.playerLights) light.emissiveIntensity = 4 * THREE.MathUtils.smoothstep(workspace, PLAYER_WAKE_START, PLAYER_WAKE_START + .03) * (1 - THREE.MathUtils.smoothstep(workspace, .48, .53));
    const power = THREE.MathUtils.smoothstep(insert, 0.06, 0.18);
    const reading = THREE.MathUtils.smoothstep(insert, 0.46, 0.55) * (1 - THREE.MathUtils.smoothstep(insert, 0.94, 0.99));
    if (this.light) this.light.emissiveIntensity = power * (0.7 + reading * (1.5 + 1.2 * Math.sin(insert * 110)));
    this.animateDesk(time, lift);
    this.lamp.intensity = Math.max(2.4 * THREE.MathUtils.smoothstep(insert, 0.02, 0.2) * (1 - THREE.MathUtils.smoothstep(insert, 0.85, 1)), 1.6 * presence * lift);
    if (workspace > .001 && this.workspaceKind === "library") this.drawLibrary(workspace);
    else if (workspace > .001) this.drawPlayer(workspace, viewportAspect);
    else this.draw(insert, record);
    this.glow.intensity = this.glowLevel * presence;
  }

  /** Sample the finished frame once; the light follows what the screen shows. */
  private readGlow() {
    this.probe.drawImage(this.canvas, 0, 0, 1, 1);
    const [r, g, b] = this.probe.getImageData(0, 0, 1, 1).data;
    const peak = Math.max(r, g, b, 1);
    // Keep the hue, lift dim pictures a little so a dark cover still tints the desk.
    this.glow.color.setRGB(r / peak, g / peak, b / peak, THREE.SRGBColorSpace);
    this.glowLevel = 7 * Math.pow((r + g + b) / 765, .6);
    this.texture.needsUpdate = true;
  }

  /** World-space corners of the screen, for handing over to the page. */
  screenCorners() {
    const screen = this.monitor.children.find((child) => (child as THREE.Mesh).geometry === this.screenGeometry);
    if (!screen || !this.screenGeometry) return [];
    screen.updateWorldMatrix(true, false);
    const position = this.screenGeometry.getAttribute("position");
    return Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(screen.matrixWorld));
  }

  private draw(progress: number, record?: ArchiveRecord) {
    const title = record?.title ?? "";
    // Every visual follows the insertion timeline, including interrupted ejection.
    // Quantise uploads to ~30 fps during the sequence; idle screens reuse pixels. The read
    // itself runs slower, so it steps finer to stay smooth there.
    progress = progress >= 0.75 ? Math.round(progress * 900) / 900 : Math.round(progress * 180) / 180;
    const key = `${progress}|${title}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const c = this.canvas.getContext("2d")!, w = this.canvas.width, h = this.canvas.height;
    c.fillStyle = "#020305";
    c.fillRect(0, 0, w, h);
    const ease = THREE.MathUtils.smoothstep;
    const wake = ease(progress, 0.54, 0.62);
    if (!wake) {
      this.readGlow();
      return;
    }
    c.save();
    c.globalAlpha = wake;
    const bg = c.createRadialGradient(w / 2, h * 0.43, 0, w / 2, h / 2, w * 0.65);
    bg.addColorStop(0, "#26231e");
    bg.addColorStop(1, "#07080b");
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    // A narrow backlight line opens into the screen before the logo resolves.
    const flash = ease(progress, 0.54, 0.57) * (1 - ease(progress, 0.58, 0.64));
    c.fillStyle = `rgba(255,232,192,${flash * 0.8})`;
    c.fillRect(w * 0.18, h / 2 - 1, w * 0.64, 2);

    const logo = ease(progress, 0.63, 0.75);
    c.save();
    c.globalAlpha *= logo;
    const scale = 0.91 + 0.09 * logo;
    c.translate(w / 2, h * 0.42 + (1 - logo) * 18);
    c.scale(scale, scale);
    c.fillStyle = "#eef3ff";
    c.textAlign = "center";
    c.font = "700 64px MiSans, sans-serif";
    c.fillText("Shuhang Chen", 0, 0);
    c.restore();

    const art = record && workImage(record.id, record.hero ? "hero" : "cover");
    const loader = record && loaderFor(record);
    if (loader && progress >= 0.75) {
      // The game's own loading screen takes over the monitor once the system wakes; it may
      // end on the key art itself so the handoff below is seamless.
      c.globalAlpha = ease(progress, 0.75, 0.8);
      loader(c, w, h, THREE.MathUtils.clamp((progress - 0.76) / 0.22, 0, 1), art);
    } else if (progress >= 0.75) {
      const system = ease(progress, 0.75, 0.83);
      const read = ease(progress, 0.85, 0.98);
      c.globalAlpha *= system;
      c.textAlign = "center";
      c.font = "500 34px MiSans, sans-serif";
      c.fillStyle = "rgba(238, 243, 255, 0.85)";
      c.fillText(progress < 0.85 ? "Starting up" : title, w / 2, h * 0.57);
      c.fillStyle = "rgba(238, 243, 255, 0.18)";
      c.fillRect(w * 0.3, h * 0.65, w * 0.4, 4);
      c.fillStyle = "#e0b878";
      c.fillRect(w * 0.3, h * 0.65, w * 0.4 * (progress < 0.85 ? system * 0.12 : 0.12 + read * 0.88), 4);
      c.font = "500 22px MiSans, sans-serif";
      c.fillStyle = "rgba(238, 243, 255, 0.55)";
      c.fillText(progress < 0.85 ? "Starting" : progress < 0.98 ? "Reading the disc" : "Ready", w / 2, h * 0.73);
    }
    // Last beat: the project's key art, so the page grows out of the same picture.
    const handoff = ease(progress, 0.95, 0.995);
    if (art && handoff) {
      c.globalAlpha = handoff;
      drawCover(c, art, 0, 0, w, h);
    }
    c.restore();
    this.readGlow();
  }

  /**
   * For More games (src/game-library.ts): the page's dark ground with the chosen game's art glowing
   * at the top, as the page itself opens, so the screen hands over to it.
   */
  private drawLibrary(progress: number) {
    progress = Math.round(progress * 120) / 120;
    const art = this.libraryArt;
    const key = `library|${progress}|${art?.src ?? ""}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const c = this.canvas.getContext("2d")!, w = this.canvas.width, h = this.canvas.height;
    c.fillStyle = "#07090c";
    c.fillRect(0, 0, w, h);
    const wake = THREE.MathUtils.smoothstep(progress, PLAYER_WAKE_START, .52);
    c.save();
    c.globalAlpha = wake;
    c.fillStyle = "#0b0d12";
    c.fillRect(0, 0, w, h);
    if (art?.complete && art.naturalWidth) {
      c.globalAlpha = wake * .5;
      c.filter = "blur(40px) saturate(1.3)";
      drawCover(c, art, -60, -60, w + 120, h * .75);
      c.filter = "none";
      c.globalAlpha = wake;
      const fade = c.createLinearGradient(0, 0, 0, h);
      fade.addColorStop(0, "rgba(11,13,18,.25)");
      fade.addColorStop(.7, "#0b0d12");
      c.fillStyle = fade;
      c.fillRect(0, 0, w, h);
    }
    c.restore();
    this.readGlow();
  }

  private drawPlayer(progress: number, viewportAspect: number) {
    progress = Math.round(progress * 120) / 120;
    const key = `player|${progress}|${profile.name}|${viewportAspect}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const c = this.canvas.getContext("2d")!, w = this.canvas.width, h = this.canvas.height;
    c.fillStyle = "#07090c";
    c.fillRect(0, 0, w, h);
    c.save();
    c.globalAlpha = THREE.MathUtils.smoothstep(progress, PLAYER_WAKE_START, .50);
    const wake = c.globalAlpha;
    drawIdentity(c, { x:w/2, y:h*.46, size:h*.8*Math.min(1, viewportAspect*.88), morph:0 });
    // drawIdentity resets alpha; retain screen wake and fade labels before entering.
    c.globalAlpha = wake * (1 - THREE.MathUtils.smoothstep(progress,.67,.80));
    c.textAlign = "center";
    c.fillStyle = "#dac39b"; c.font = "500 20px MiSans, sans-serif";
    c.fillStyle = "#edeae4"; c.font = "600 34px MiSans, sans-serif";
    c.fillText(profile.name, w / 2, h * .82);
    c.restore();
    this.readGlow();
  }
}
