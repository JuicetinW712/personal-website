// The Game Boy in the projects section. The emulator is rustboy compiled to WebAssembly.
// Nothing is downloaded until someone presses Play.
(() => {
  const root = document.querySelector("#gameboy");
  const canvas = root.querySelector("canvas");
  const poster = root.querySelector(".gb-screen img");
  const play = root.querySelector("#gb-play");
  const status = root.querySelector("#gb-status");

  const WIDTH = 160;
  const HEIGHT = 144;
  const FRAME = 1000 * 70224 / 4194304; // the real console's frame, about 59.7 a second
  const RATE = 48000;
  const BUTTONS = ["right", "left", "up", "down", "a", "b", "select", "start"];
  const KEYS = {
    arrowright: "right", arrowleft: "left", arrowup: "up", arrowdown: "down",
    d: "right", a: "left", w: "up", s: "down",
    z: "a", x: "b", shift: "select", enter: "start",
  };

  const screen = canvas.getContext("2d");
  let emulator = null;
  let visible = true;
  let request = 0;
  let last = 0;
  let owed = 0;

  // Sound: each frame's samples are queued right after the previous frame's.
  let audio = null;
  let volume = null;
  let queued = 0;
  let audible = false;

  const load = async () => {
    const files = ["gameboy/rustboy.wasm", "gameboy/potion-panic.gbc"].map(async (path) => {
      const response = await fetch(path);
      if (!response.ok) throw new Error(`${path}: ${response.status}`);
      return response.arrayBuffer();
    });
    const [code, rom] = await Promise.all(files);
    const { instance } = await WebAssembly.instantiate(code);
    const core = instance.exports;
    const at = core.rom_buffer(rom.byteLength);
    new Uint8Array(core.memory.buffer).set(new Uint8Array(rom), at);
    if (!core.start(RATE)) throw new Error("The emulator rejected the game.");
    return core;
  };

  const queueSound = () => {
    const length = emulator.samples_len() / 2;
    if (!audible || !length || audio.state !== "running") return;
    const now = audio.currentTime;
    if (queued > now + 0.15) return; // running ahead: skip a frame instead of adding delay
    if (queued < now) queued = now + 0.04;
    const samples = new Float32Array(emulator.memory.buffer, emulator.samples(), length * 2);
    const buffer = audio.createBuffer(2, length, RATE);
    for (const side of [0, 1]) {
      const channel = buffer.getChannelData(side);
      for (let i = 0; i < length; i++) channel[i] = samples[2 * i + side];
    }
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(volume);
    source.start(queued);
    queued += length / RATE;
  };

  const loop = (now) => {
    request = requestAnimationFrame(loop);
    owed = Math.min(owed + now - last, 3 * FRAME);
    last = now;
    let pixels = 0;
    while (owed >= FRAME) {
      owed -= FRAME;
      pixels = emulator.run_frame();
      queueSound();
    }
    if (!pixels) return;
    const frame = new Uint8ClampedArray(emulator.memory.buffer, pixels, WIDTH * HEIGHT * 4);
    screen.putImageData(new ImageData(frame, WIDTH, HEIGHT), 0, 0);
  };

  const update = () => {
    cancelAnimationFrame(request);
    if (!emulator || !visible) return;
    last = performance.now();
    request = requestAnimationFrame(loop);
  };

  const toggleSound = () => {
    if (!audio) {
      audio = new AudioContext();
      volume = audio.createGain();
      volume.gain.value = 0.35;
      volume.connect(audio.destination);
    }
    audible = !audible;
    if (audible) audio.resume();
    else audio.suspend();
  };

  const press = (name, down) => emulator?.set_button(BUTTONS.indexOf(name), down);
  const releaseAll = () => BUTTONS.forEach((name) => press(name, false));

  play.addEventListener("click", async () => {
    play.disabled = true;
    play.textContent = "Loading";
    status.textContent = "";
    try {
      emulator = await load();
    } catch {
      play.disabled = false;
      play.textContent = "Play";
      status.textContent = "The game didn't load. Check your connection, then press Play again.";
      return;
    }
    play.hidden = true;
    poster.hidden = true;
    canvas.hidden = false;
    canvas.focus({ preventScroll: true });
    update();
  });

  // Keys only reach the game while its screen has focus.
  canvas.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "m") {
      if (!event.repeat) toggleSound();
    } else if (KEYS[key]) {
      press(KEYS[key], true);
    } else {
      return;
    }
    event.preventDefault();
  });
  canvas.addEventListener("keyup", (event) => {
    const name = KEYS[event.key.toLowerCase()];
    if (name) press(name, false);
  });
  canvas.addEventListener("blur", releaseAll);

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible) releaseAll();
    update();
  }).observe(root);
})();
