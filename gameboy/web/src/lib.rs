//! Runs the rustboy core in a web page: plain WebAssembly exports, no bindings generator.

use std::cell::RefCell;

use rustboy::Gameboy;
use rustboy::cartridge::Cartridge;
use rustboy::joypad::Button;

struct Player {
    game: Option<Gameboy>,
    rom: Vec<u8>,
    samples: Vec<f32>,
}

thread_local! {
    static PLAYER: RefCell<Player> = const {
        RefCell::new(Player { game: None, rom: Vec::new(), samples: Vec::new() })
    };
}

fn with<T>(f: impl FnOnce(&mut Player) -> T) -> T {
    PLAYER.with_borrow_mut(f)
}

/// Makes room for a ROM of `len` bytes and returns where to write it.
#[unsafe(no_mangle)]
pub extern "C" fn rom_buffer(len: usize) -> *mut u8 {
    with(|p| {
        p.rom = vec![0; len];
        p.rom.as_mut_ptr()
    })
}

/// Powers on with the ROM in the buffer. Returns whether it could be loaded.
#[unsafe(no_mangle)]
pub extern "C" fn start(sample_rate: u32) -> bool {
    with(|p| {
        let rom = std::mem::take(&mut p.rom);
        p.game = Cartridge::from_bytes(&rom).ok().map(|cartridge| {
            let mut game = Gameboy::new(cartridge);
            game.set_sample_rate(sample_rate);
            game
        });
        p.game.is_some()
    })
}

/// Runs one frame and returns its 160 by 144 RGBA pixels.
#[unsafe(no_mangle)]
pub extern "C" fn run_frame() -> *const u8 {
    with(|p| {
        let Some(game) = p.game.as_mut() else {
            return std::ptr::null();
        };
        game.run_frame();
        p.samples = game.take_samples();
        game.frame().as_ptr()
    })
}

/// The interleaved stereo samples of the last frame.
#[unsafe(no_mangle)]
pub extern "C" fn samples() -> *const f32 {
    with(|p| p.samples.as_ptr())
}

/// How many values [`samples`] points to.
#[unsafe(no_mangle)]
pub extern "C" fn samples_len() -> usize {
    with(|p| p.samples.len())
}

/// Presses or releases a button: right, left, up, down, A, B, select, start.
#[unsafe(no_mangle)]
pub extern "C" fn set_button(index: usize, pressed: bool) {
    const BUTTONS: [Button; 8] = [
        Button::Right,
        Button::Left,
        Button::Up,
        Button::Down,
        Button::A,
        Button::B,
        Button::Select,
        Button::Start,
    ];
    with(|p| {
        if let (Some(game), Some(&button)) = (p.game.as_mut(), BUTTONS.get(index)) {
            game.set_button(button, pressed);
        }
    });
}
