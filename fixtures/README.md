# Data from the car

Only what the tests need: one short live data recording of the Infiniti FX35 S50 2003 (VQ35DE)
at idle, 2026-12-02 (`fx35/idle-2026-12-02.shrec`, read by `crates/obd/tests/fixtures.rs`).

Exchange logs, program logs, probe reports and other recordings stay with the car's owner and are
not published. What they showed is written down in `docs/protocol.md` §10 and §11.3, and the
simulator profile `SimConfig::fx35_2003` reproduces it for the tests.
