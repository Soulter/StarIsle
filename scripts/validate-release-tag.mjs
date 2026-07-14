import { readFile } from "node:fs/promises";

const tag = String(process.argv[2] || process.env.GITHUB_REF_NAME || "").trim();
const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8")
);
const expectedTag = `v${packageJson.version}`;

if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
  console.error(`Release tag must use semantic versioning (for example ${expectedTag}); received: ${tag || "<empty>"}`);
  process.exit(1);
}

if (tag !== expectedTag) {
  console.error(`Release tag ${tag} does not match package.json version ${packageJson.version}; expected ${expectedTag}`);
  process.exit(1);
}

console.log(`Release tag ${tag} matches package.json version ${packageJson.version}.`);
