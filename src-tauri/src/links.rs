//! The two byte pipes the app can talk through: a K-K-L cable on a COM port, or the simulator.

use std::collections::VecDeque;
use std::io::{self, Read};
use std::time::{Duration, Instant};

use kline::bus::BAUD;
use kline::Link;
use obd::SimEcu;
use serialport::{DataBits, FlowControl, Parity, SerialPort, StopBits};

/// A K-K-L cable (FTDI or similar USB serial chip): 10400 baud, 8N1; the line level is driven
/// with the serial "break" signal for wake-ups.
pub struct SerialLink {
    port: Box<dyn SerialPort>,
    buf: VecDeque<u8>,
    timeout: Duration,
}

impl SerialLink {
    pub fn open(name: &str) -> io::Result<Self> {
        let timeout = Duration::from_millis(50);
        let port = serialport::new(name, BAUD)
            .data_bits(DataBits::Eight)
            .parity(Parity::None)
            .stop_bits(StopBits::One)
            .flow_control(FlowControl::None)
            .timeout(timeout)
            .open()
            .map_err(io::Error::from)?;
        Ok(SerialLink {
            port,
            buf: VecDeque::new(),
            timeout,
        })
    }
}

impl Link for SerialLink {
    fn write(&mut self, bytes: &[u8]) -> io::Result<()> {
        io::Write::write_all(&mut self.port, bytes)?;
        io::Write::flush(&mut self.port)
    }

    fn read(&mut self, timeout: Duration) -> io::Result<Option<u8>> {
        if let Some(b) = self.buf.pop_front() {
            return Ok(Some(b));
        }
        if timeout != self.timeout {
            self.port
                .set_timeout(timeout.max(Duration::from_millis(1)))
                .map_err(io::Error::from)?;
            self.timeout = timeout;
        }
        let mut chunk = [0u8; 256];
        match self.port.read(&mut chunk) {
            Ok(0) => Ok(None),
            Ok(n) => {
                self.buf.extend(&chunk[..n]);
                Ok(self.buf.pop_front())
            }
            Err(e) if e.kind() == io::ErrorKind::TimedOut => Ok(None),
            Err(e) => Err(e),
        }
    }

    fn discard_input(&mut self) -> io::Result<()> {
        self.buf.clear();
        self.port
            .clear(serialport::ClearBuffer::Input)
            .map_err(io::Error::from)
    }

    fn set_break(&mut self, on: bool) -> io::Result<()> {
        if on {
            self.port.set_break().map_err(io::Error::from)
        } else {
            self.port.clear_break().map_err(io::Error::from)
        }
    }

    fn set_baud(&mut self, baud: u32) -> io::Result<()> {
        self.port.set_baud_rate(baud).map_err(io::Error::from)
    }
}

/// The simulator at real speed: its own clock runs ahead, and the link waits for the wall clock
/// to catch up, so the demo feels like a car (about 10 answers per second).
pub struct DemoLink {
    sim: SimEcu,
    start: Instant,
}

impl DemoLink {
    pub fn new() -> Self {
        DemoLink {
            sim: SimEcu::demo(),
            start: Instant::now(),
        }
    }

    fn pace(&self) {
        let ahead = self.sim.now().saturating_sub(self.start.elapsed());
        if ahead > Duration::from_millis(10) {
            std::thread::sleep(ahead);
        }
    }
}

impl Link for DemoLink {
    fn write(&mut self, bytes: &[u8]) -> io::Result<()> {
        let r = self.sim.write(bytes);
        self.pace();
        r
    }

    fn read(&mut self, timeout: Duration) -> io::Result<Option<u8>> {
        let r = self.sim.read(timeout);
        self.pace();
        r
    }

    fn discard_input(&mut self) -> io::Result<()> {
        self.sim.discard_input()
    }

    fn set_break(&mut self, on: bool) -> io::Result<()> {
        self.sim.set_break(on)
    }

    fn set_baud(&mut self, baud: u32) -> io::Result<()> {
        self.sim.set_baud(baud)
    }

    fn sleep(&mut self, d: Duration) {
        self.sim.sleep(d);
        self.pace();
    }
}
