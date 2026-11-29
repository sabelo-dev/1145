import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../node_modules/@capacitor/cli/bin/capacitor", import.meta.url));
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, CAP_APP: "xixlv" },
});
if (result.error) console.error(result.error.message);
if (result.status === 0 && process.platform === "win32" && process.argv.includes("ios")) {
  // The Windows CLI generates backslashes in SwiftPM local dependency paths.
  const manifest = new URL("../ios-xixlv/App/CapApp-SPM/Package.swift", import.meta.url);
  if (existsSync(manifest)) {
    const source = readFileSync(manifest, "utf8");
    const portable = source.replace(/path: "([^"]+)"/g, (_, path) => `path: "${path.replaceAll("\\", "/")}"`);
    if (portable !== source) writeFileSync(manifest, portable);
  }
}
process.exit(result.status ?? 1);
