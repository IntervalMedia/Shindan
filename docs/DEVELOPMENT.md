# Development

## Rules

1. **Allow-list only.** The program sends only the requests on the allow-lists in `docs/protocol.md`
   §5 (OBD-II) and §11 (Consult II). All of them read, except clearing codes (mode 04), which the
   owner approved with a confirmation step in the UI (O-6). On-board tests, actuator control,
   writing, programming and security access are not implemented. Adding anything to a list needs
   its own written specification first (exact bytes, source, confirmation step in the UI) and the
   owner's approval.
2. **No guessing.** Every formula, address, timing and reference value has a source in
   `docs/protocol.md`. What is not confirmed is marked so in the code and in the UI, together with
   the way to check it. Reference values come only from the service manual, with the page.
3. **Every rule in `docs/protocol.md` has a test** against the simulator (`crates/*/tests`).
4. **Sessions on the car go into the diary.** `docs/DIARY.md` gets the conditions, what the car
   answered and what changed; the rules in `docs/protocol.md` cite it, the simulator reproduces it,
   and a test checks it. Raw logs and recordings stay with the owner; `fixtures/` holds only what a
   test reads.
5. **No network.** The program never goes online; `scripts/no-network.mjs` checks this on every build.
6. **Own code only.** Other projects (for example GPL-licensed tools) may be read for facts about
   the protocol; their code is not copied.

## Layout

| Path | What |
|---|---|
| `crates/kline` | K-line transport: wake-ups, framing, timing, echo, exchange log |
| `crates/obd` | Allow-listed SAE J1979 requests, client, PID and DTC decoding, recording format, simulator |
| `src-tauri` | Desktop app backend: COM port, demo simulator, worker thread, files |
| `ui` | Interface (React + TypeScript), Russian, English and Japanese |
| `assets` | Emblem (source and transparent version used for the icons) |
| `fixtures/` | The one car recording the tests read |
| `docs/` | Protocol specification, recording format, development diary, these notes |

## Commands

The Windows app is an exe. The macOS branch also builds an unsigned `.app` bundle. These commands
are for working on the code:

```
npm ci                       # install the interface's packages
npx tauri dev                # run the desktop app from source
npx tauri build --no-bundle  # build the exe
cargo test                   # protocol tests
npm run dev                  # interface only, in a browser, with a fake backend and fake data —
                             # for layout work and screenshots; it never talks to a car
```

On macOS, with Xcode command-line tools, Rust and Node installed, run
`npx tauri build --bundles app --config '{"bundle":{"active":true}}'`. The bundle is in
`target/release/bundle/macos/`. The macOS CI job builds and uploads an unsigned zip; it is not
notarized. USB K-line adapters and wake-up timing still need testing on actual macOS hardware.

## Checks

```
cargo fmt --all --check
cargo clippy --all-targets -- -D warnings
cargo test
node scripts/no-network.mjs
node scripts/release-notes.mjs check
```

GitHub Actions runs them on Windows and Linux for every push.

## Releases

1. Raise the version in `package.json` and `Cargo.toml` (`[workspace.package]`) — they must match.
2. Add a section `## <version> — <date>` to `CHANGELOG.md` (what was added, changed, fixed).
3. Push to `main`. CI checks that the versions and the changelog agree, builds `Shindan <version>.exe`
   and, for a version not released yet, publishes a GitHub release `v<version>` with the exe, its
   SHA-256 and a build attestation.
