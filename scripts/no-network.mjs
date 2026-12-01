// CI guard: the program must not go online. Fails if
//  - the window's content security policy allows anything outside the app itself;
//  - UI code uses a network API;
//  - Rust code uses a network client or sockets.
// Tauri itself links an HTTP library; this checks that our code never uses one.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const errors = [];

const csp = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).app?.security?.csp ?? "";
if (!csp.includes("default-src 'self'")) errors.push(`CSP must start from default-src 'self': ${csp}`);
for (const bad of ["http:", "https:", "ws:", "wss:", "*", "connect-src"])
  if (csp.includes(bad)) errors.push(`CSP allows "${bad}": ${csp}`);

function files(dir, ext) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p, ext) : ext.some((e) => p.endsWith(e)) ? [p] : [];
  });
}

const checks = [
  [files("ui/src", [".ts", ".tsx"]), /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|window\.open\s*\(/],
  [[...files("src-tauri/src", [".rs"]), ...files("crates", [".rs"])], /\breqwest\b|\bureq\b|\bhyper\b|TcpStream|UdpSocket|TcpListener|open_url/],
];
for (const [list, re] of checks)
  for (const f of list)
    readFileSync(f, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (re.test(line) && !/^\s*(\/\/|\*)/.test(line)) errors.push(`${f}:${i + 1}: ${line.trim()}`);
      });

if (errors.length) {
  console.error("Network access found:\n" + errors.join("\n"));
  process.exit(1);
}
console.log("no network access: ok");
