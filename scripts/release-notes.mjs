// Release helpers for CI.
//   node scripts/release-notes.mjs check   — versions in package.json and Cargo.toml match, and
//                                            CHANGELOG.md has a section for that version
//   node scripts/release-notes.mjs version — prints the version
//   node scripts/release-notes.mjs notes   — prints the CHANGELOG.md section of the version

import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8")).version;
const cargo = /^\[workspace\.package\][\s\S]*?^version\s*=\s*"([^"]+)"/m.exec(readFileSync("Cargo.toml", "utf8"))?.[1];
const changelog = readFileSync("CHANGELOG.md", "utf8");

function section(version) {
  const lines = changelog.split("\n");
  const start = lines.findIndex((l) => l.startsWith(`## ${version} `) || l === `## ${version}`);
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n").trim();
}

const cmd = process.argv[2];
if (cmd === "version") {
  console.log(pkg);
} else if (cmd === "notes") {
  console.log(section(pkg) ?? "");
} else if (cmd === "check") {
  const errors = [];
  if (pkg !== cargo) errors.push(`package.json ${pkg} ≠ Cargo.toml ${cargo}`);
  if (!section(pkg)) errors.push(`CHANGELOG.md has no section "## ${pkg}"`);
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  console.log(`version ${pkg} ok`);
} else {
  console.error("usage: release-notes.mjs check|version|notes");
  process.exit(2);
}
