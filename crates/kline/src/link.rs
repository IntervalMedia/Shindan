//! The byte pipe between the program and the K-line.
//!
//! The desktop app implements [`Link`] over a KKL cable (a USB serial port); tests and the demo
//! mode use the simulator in the `obd` crate.

use std::io;
use std::time::{Duration, Instant};

/// A blocking, byte-oriented link to the K-line with control of the line level.
pub trait Link {
    /// Writes all bytes at the current baud rate.
    fn write(&mut self, bytes: &[u8]) -> io::Result<()>;

    /// Returns the next received byte, or `None` if nothing arrived within `timeout`.
    fn read(&mut self, timeout: Duration) -> io::Result<Option<u8>>;

    /// Throws away everything received but not yet read.
    fn discard_input(&mut self) -> io::Result<()>;

    /// Holds the line low (`true`) or releases it (`false`). Used only for wake-up patterns.
    fn set_break(&mut self, on: bool) -> io::Result<()>;

    /// Changes the baud rate (10400 for messages; 360 for the zero-byte wake-up).
    fn set_baud(&mut self, baud: u32) -> io::Result<()>;

    /// Waits. Wake-up patterns need millisecond accuracy, so the real link spins; the simulator
    /// only moves its own clock.
    fn sleep(&mut self, d: Duration) {
        precise_sleep(d);
    }
}

/// Sleeps for `d` with about 0.1 ms accuracy: the OS sleep for all but the last 3 ms, then a
/// spin. A plain sleep on Windows may overshoot by up to 15.6 ms, which breaks the 25 ms wake-up.
pub fn precise_sleep(d: Duration) {
    let end = Instant::now() + d;
    let coarse = Duration::from_millis(3);
    if d > coarse * 2 {
        std::thread::sleep(d - coarse * 2);
    }
    while Instant::now() < end {
        std::hint::spin_loop();
    }
}

impl<L: Link + ?Sized> Link for &mut L {
    fn write(&mut self, bytes: &[u8]) -> io::Result<()> {
        (**self).write(bytes)
    }
    fn read(&mut self, timeout: Duration) -> io::Result<Option<u8>> {
        (**self).read(timeout)
    }
    fn discard_input(&mut self) -> io::Result<()> {
        (**self).discard_input()
    }
    fn set_break(&mut self, on: bool) -> io::Result<()> {
        (**self).set_break(on)
    }
    fn set_baud(&mut self, baud: u32) -> io::Result<()> {
        (**self).set_baud(baud)
    }
    fn sleep(&mut self, d: Duration) {
        (**self).sleep(d)
    }
}

impl<L: Link + ?Sized> Link for Box<L> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<()> {
        (**self).write(bytes)
    }
    fn read(&mut self, timeout: Duration) -> io::Result<Option<u8>> {
        (**self).read(timeout)
    }
    fn discard_input(&mut self) -> io::Result<()> {
        (**self).discard_input()
    }
    fn set_break(&mut self, on: bool) -> io::Result<()> {
        (**self).set_break(on)
    }
    fn set_baud(&mut self, baud: u32) -> io::Result<()> {
        (**self).set_baud(baud)
    }
    fn sleep(&mut self, d: Duration) {
        (**self).sleep(d)
    }
}
