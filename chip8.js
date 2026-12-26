// The hero is a real CHIP-8 machine: a small assembler, an interpreter, and a
// breakout program (below) whose bricks spell out my name.
//
// Program registers
//   V6,V7 ball position    V8,V9 ball direction (1 or 255, i.e. -1)
//   VA    ball is drawn    VB    ball is in play
//   VC    paddle x         VE    frame counter, the ball moves every 3rd frame
// Keys: 4 left, 6 right, 5 serve
const PROGRAM = `
        cls
        ld v1 2
        ld v0 3
        ld i J
        call letter
        ld v0 14
        ld i U
        call letter
        ld v0 25
        ld i S
        call letter
        ld v0 36
        ld i T
        call letter
        ld v0 47
        ld i I
        call letter
        ld v0 52
        ld i N
        call letter
        ld v1 12
        ld v0 3
        ld i W
        call letter
        ld v0 14
        ld i O
        call letter
        ld v0 25
        ld i N
        call letter
        ld v0 36
        ld i G
        call letter

        ld vc 26
        call paddle
serve:  ld vb 0
        ld v8 1
        ld v9 255
        call rest
        call ball
        ld va 1

frame:  ld v0 dt
        se v0 0
        jp frame
        ld v0 1
        ld dt v0
        ld v0 4
        sknp v0
        call left
        ld v0 6
        sknp v0
        call right
        sne vb 1
        jp play
        ld v0 5
        sknp v0
        ld vb 1
        jp frame

play:   add ve 1
        se ve 3
        jp frame
        ld ve 0
        sne va 1
        call ball
        add6
        add7
        sne v7 31
        jp serve
        sne v7 30
        call bounce
        call walls
        ld va 1
        call ball
        se vf 1
        jp frame
        ; hit a brick: XOR already cleared it, so leave it cleared and turn round
        ld va 0
        ld v0 0
        sub v0 v9
        ld v9 v0
        jp frame

bounce: ld v0 v6
        sub v0 vc
        se vf 1
        ret
        ld v1 12
        ld v2 v0
        sub v2 v1
        se vf 0
        ret
        ld v9 255
        ld v8 1
        ld v1 6
        sub v0 v1
        se vf 1
        ld v8 255
        ; A diagonal ball only ever meets every other brick. One extra step
        ; sideways per rally puts it on the other set.
        call walls
        add6
        ret

walls:  sne v6 0
        ld v8 1
        sne v6 63
        ld v8 255
        sne v7 0
        ld v9 1
        ret

left:   sne vc 0
        ret
        call lift
        add vc 255
        jp drop
right:  sne vc 52
        ret
        call lift
        add vc 1
drop:   call paddle
        se vb 0
        ret
        call rest
        jp ball
lift:   se vb 0
        jp paddle
        call ball
        jp paddle

rest:   ld v6 vc
        add v6 6
        ld v7 30
        ret

ball:   ld i dot
        drw v6 v7 1
        ret

paddle: ld v0 vc
        ld v1 31
        ld i bar
        drw v0 v1 1
        add v0 8
        ld i end
        drw v0 v1 1
        ret

letter: drw v0 v1 8
        ld v0 5
        ld dt v0
pause:  ld v0 dt
        se v0 0
        jp pause
        ret

dot:    db 80
bar:    db FF
end:    db F0
J:      db 03 03 03 03 C3 C3 FF 7E
U:      db C3 C3 C3 C3 C3 C3 FF 7E
S:      db 7F FF C0 FE 7F 03 FF FE
T:      db FF FF 18 18 18 18 18 18
I:      db C0 C0 C0 C0 C0 C0 C0 C0
N:      db C3 E3 F3 FB DF CF C7 C3
W:      db C3 C3 C3 DB DB DB FF 66
O:      db 7E FF C3 C3 C3 C3 FF 7E
G:      db 7F FF C0 CF CF C3 FF 7F
`;

const WIDTH = 64;
const HEIGHT = 32;
const START = 0x200;
const KEY = { left: 4, serve: 5, right: 6 };
const BRICK_ROWS = 20;

function assemble(source) {
  const labels = {};
  const lines = [];
  let address = START;
  for (const raw of source.split("\n")) {
    let line = raw.split(";")[0].trim();
    const label = line.match(/^(\w+):\s*/);
    if (label) {
      labels[label[1]] = address;
      line = line.slice(label[0].length);
    }
    if (!line) continue;
    const words = line.split(/\s+/);
    lines.push(words);
    address += words[0] === "db" ? words.length - 1 : 2;
  }

  const reg = (w) => (/^v[0-9a-f]$/.test(w) ? parseInt(w[1], 16) : null);
  const encode = ([op, a, b, c]) => {
    const x = reg(a) << 8;
    const y = reg(b) << 4;
    const n = Number(b);
    switch (op) {
      case "cls": return 0x00e0;
      case "ret": return 0x00ee;
      case "jp": return 0x1000 | labels[a];
      case "call": return 0x2000 | labels[a];
      case "se": return 0x3000 | x | n;
      case "sne": return 0x4000 | x | n;
      case "add": return 0x7000 | x | n;
      case "add6": return 0x8684; // v6 += v8
      case "add7": return 0x8794; // v7 += v9
      case "sub": return 0x8005 | x | y;
      case "drw": return 0xd000 | x | y | Number(c);
      case "sknp": return 0xe0a1 | x;
      case "ld":
        if (a === "i") return 0xa000 | labels[b];
        if (a === "dt") return 0xf015 | (reg(b) << 8);
        if (b === "dt") return 0xf007 | x;
        return reg(b) === null ? 0x6000 | x | n : 0x8000 | x | y;
    }
    throw new Error(`Unknown instruction: ${op}`);
  };

  return lines.flatMap((words) => {
    if (words[0] === "db") return words.slice(1).map((h) => parseInt(h, 16));
    const code = encode(words);
    return [code >> 8, code & 0xff];
  });
}

// Implements the instructions the program above uses, not the full set of 35.
class Chip8 {
  constructor(rom) {
    this.rom = rom;
    this.keys = new Array(16).fill(false);
    this.reset();
  }

  reset() {
    this.memory = new Uint8Array(4096);
    this.memory.set(this.rom, START);
    this.v = new Uint8Array(16);
    this.pixels = new Uint8Array(WIDTH * HEIGHT);
    this.stack = [];
    this.i = 0;
    this.pc = START;
    this.delay = 0;
  }

  frame() {
    for (let n = 0; n < 24; n++) this.step();
    if (this.delay > 0) this.delay--;
  }

  step() {
    const { v, memory } = this;
    const op = (memory[this.pc] << 8) | memory[this.pc + 1];
    const x = (op >> 8) & 15;
    const y = (op >> 4) & 15;
    const nn = op & 0xff;
    const nnn = op & 0xfff;
    this.pc += 2;
    switch (op >> 12) {
      case 0x0:
        if (op === 0x00e0) this.pixels.fill(0);
        else this.pc = this.stack.pop();
        break;
      case 0x1: this.pc = nnn; break;
      case 0x2: this.stack.push(this.pc); this.pc = nnn; break;
      case 0x3: if (v[x] === nn) this.pc += 2; break;
      case 0x4: if (v[x] !== nn) this.pc += 2; break;
      case 0x6: v[x] = nn; break;
      case 0x7: v[x] += nn; break;
      case 0x8: {
        const a = v[x];
        const b = v[y];
        if ((op & 15) === 0) v[x] = b;
        if ((op & 15) === 4) { v[x] = a + b; v[15] = a + b > 255 ? 1 : 0; }
        if ((op & 15) === 5) { v[x] = a - b; v[15] = a >= b ? 1 : 0; }
        break;
      }
      case 0xa: this.i = nnn; break;
      case 0xd: this.draw(v[x] % WIDTH, v[y] % HEIGHT, op & 15); break;
      case 0xe: if (!this.keys[v[x] & 15]) this.pc += 2; break;
      case 0xf:
        if (nn === 0x07) v[x] = this.delay;
        else this.delay = v[x];
        break;
    }
  }

  draw(left, top, rows) {
    this.v[15] = 0;
    for (let r = 0; r < rows && top + r < HEIGHT; r++) {
      const bits = this.memory[this.i + r];
      for (let c = 0; c < 8 && left + c < WIDTH; c++) {
        if (!(bits & (0x80 >> c))) continue;
        const at = (top + r) * WIDTH + left + c;
        if (this.pixels[at]) this.v[15] = 1;
        this.pixels[at] ^= 1;
      }
    }
  }

  get inPlay() { return this.v[0xb] === 1; }
  get paddleCentre() { return this.v[0xc] + 6; }
  get bricks() {
    let count = 0;
    for (let p = 0; p < BRICK_ROWS * WIDTH; p++) count += this.pixels[p];
    // The ball is not a brick.
    if (this.v[0xa] && this.v[7] < BRICK_ROWS) count--;
    return count;
  }
}

function start() {
  const canvas = document.querySelector("#screen");
  const play = document.querySelector("#play");
  const redraw = document.querySelector("#redraw");
  const status = document.querySelector("#status");
  const context = canvas.getContext("2d");
  const styles = getComputedStyle(canvas);
  const colour = {
    lit: styles.getPropertyValue("--lcd-lit"),
    unlit: styles.getPropertyValue("--lcd-unlit"),
  };
  const machine = new Chip8(assemble(PROGRAM));
  const glow = new Float32Array(WIDTH * HEIGHT);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const held = { left: false, right: false };
  let target = null; // column the pointer is steering the paddle towards
  let serveFrames = 0;
  let fullName = Infinity;
  let booting = true;

  function boot() {
    machine.reset();
    booting = true;
    fullName = Infinity;
    serveFrames = 0;
    redraw.hidden = true;
    status.textContent = "";
    if (calm.matches) for (let n = 0; n < 120; n++) machine.frame();
  }

  function serve() {
    canvas.closest(".lcd").classList.add("playing");
    if (!booting && !machine.inPlay) serveFrames = 3;
  }

  function tick() {
    const gap = target === null ? 0 : target - machine.paddleCentre;
    machine.keys[KEY.left] = held.left || gap <= -1;
    machine.keys[KEY.right] = held.right || gap >= 1;
    machine.keys[KEY.serve] = serveFrames > 0;
    if (serveFrames > 0) serveFrames--;
    machine.frame();

    // VA is first set once the name, paddle and ball are all on screen.
    if (booting && machine.v[0xa]) {
      booting = false;
      fullName = machine.bricks;
    }
    if (!booting) {
      const left = machine.bricks;
      if (redraw.hidden && left < fullName) redraw.hidden = false;
      if (left === 0 && !status.textContent) status.textContent = "You cleared my name. Thank you.";
    }
  }

  // Old LCDs were slow to fade, which also hides the flicker of XOR drawing.
  function paint(force) {
    const cell = canvas.width / WIDTH;
    const inset = cell > 8 ? Math.max(1, Math.round(cell * 0.06)) : 0;
    for (let p = 0; p < glow.length; p++) {
      const before = glow[p];
      const now = machine.pixels[p] ? 1 : before < 0.05 ? 0 : before * 0.72;
      if (now === before && !force) continue;
      glow[p] = now;
      const x = Math.round((p % WIDTH) * cell);
      const y = Math.round(Math.floor(p / WIDTH) * cell);
      const w = Math.round(((p % WIDTH) + 1) * cell) - x - inset;
      const h = Math.round((Math.floor(p / WIDTH) + 1) * cell) - y - inset;
      context.clearRect(x, y, w + inset, h + inset);
      context.globalAlpha = 1;
      context.fillStyle = colour.unlit;
      context.fillRect(x, y, w, h);
      if (now) {
        context.globalAlpha = now;
        context.fillStyle = colour.lit;
        context.fillRect(x, y, w, h);
      }
    }
  }

  let request = 0;
  let last = 0;
  let owed = 0;
  function loop(time) {
    owed = Math.min(owed + time - last, 100);
    last = time;
    while (owed >= 1000 / 60) {
      tick();
      owed -= 1000 / 60;
    }
    paint(false);
    request = requestAnimationFrame(loop);
  }

  new ResizeObserver(() => {
    const width = Math.round(canvas.clientWidth * devicePixelRatio);
    if (!width) return;
    canvas.width = width;
    canvas.height = Math.round(width / 2);
    paint(true);
  }).observe(canvas);

  // Only run while the screen is visible.
  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(request);
    if (!entry.isIntersecting) return;
    last = performance.now();
    request = requestAnimationFrame(loop);
  }).observe(canvas);

  play.addEventListener("click", () => {
    serve();
    canvas.focus({ preventScroll: true });
  });
  redraw.addEventListener("click", () => {
    boot();
    play.focus({ preventScroll: true });
  });

  const steer = (event) => {
    const box = canvas.getBoundingClientRect();
    target = ((event.clientX - box.left) / box.width) * WIDTH;
  };
  canvas.addEventListener("pointermove", steer);
  canvas.addEventListener("pointerdown", (event) => {
    steer(event);
    serve();
  });
  canvas.addEventListener("pointerleave", () => { target = null; });

  const arrows = { ArrowLeft: "left", ArrowRight: "right" };
  canvas.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (arrows[event.key]) {
      held[arrows[event.key]] = true;
      target = null;
    } else if (event.key === " " || event.key === "Enter") {
      serve();
    } else {
      return;
    }
    event.preventDefault();
  });
  canvas.addEventListener("keyup", (event) => {
    if (arrows[event.key]) held[arrows[event.key]] = false;
  });
  canvas.addEventListener("blur", () => { held.left = held.right = false; });

  boot();
}

start();
