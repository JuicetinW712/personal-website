# Playable Game Boy

- `rustboy.wasm`: the [rustboy](https://github.com/JuicetinW712/rustboy) emulator core, built from `web/`. `../gameboy.js` draws its frames and passes it button presses.
- `potion-panic.gbc`: the GB Compo 2025 demo of Potion Panic by DevEd, unchanged. See `potion-panic-license.txt`.

To rebuild the emulator, clone rustboy next to this repository, then run this in `gameboy/web`:

```bash
cargo build --release --target wasm32-unknown-unknown && cp target/wasm32-unknown-unknown/release/rustboy_web.wasm ../rustboy.wasm
```
