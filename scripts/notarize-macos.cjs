"use strict";

const { randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const { mkdir, readdir, rm, writeFile } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const POLL_INTERVAL_MS = 60_000;
const DEFAULT_MAX_WAIT_MINUTES = 45;
const SUBMIT_ATTEMPTS = 5;
const STAPLE_ATTEMPTS = 10;
const UUID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const TRANSIENT_ERROR_PATTERN = new RegExp(
  [
    "NSURLErrorDomain",
    "HTTPError\\(statusCode: nil",
    "HTTP status code: 5[0-9]{2}",
    "connection.*(?:closed|lost|reset|failed)",
    "internet connection appears to be offline",
    "network route",
    "could not resolve",
    "temporary failure",
    "timed? out",
    "timeout",
    "socket hang up",
    "ECONN",
    "EAI_AGAIN",
    "EOF",
  ].join("|"),
  "i"
);

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function redact(value) {
  let result = String(value || "");
  for (const secret of [
    process.env.APPLE_ID,
    process.env.APPLE_APP_SPECIFIC_PASSWORD,
    process.env.APPLE_TEAM_ID,
  ]) {
    if (secret) {
      result = result.split(secret).join("***");
    }
  }
  return result;
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      resolve({ code: code ?? 1, signal, stdout, stderr });
    });
  });
}

function combinedOutput(result) {
  return [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
}

function parseJson(output) {
  const text = String(output || "").trim();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function submissionIdFrom(output) {
  const text = String(output || "");
  const pathMatch = text.match(new RegExp(`/submissions/(${UUID_PATTERN})`, "i"));
  if (pathMatch) return pathMatch[1];
  const idMatch = text.match(new RegExp(`(?:\\"id\\"\\s*:\\s*\\"|id\\s*:\\s*)(${UUID_PATTERN})`, "i"));
  return idMatch ? idMatch[1] : null;
}

function isTransient(output) {
  return TRANSIENT_ERROR_PATTERN.test(String(output || ""));
}

function authenticationArgs() {
  return [
    "--apple-id",
    process.env.APPLE_ID,
    "--password",
    process.env.APPLE_APP_SPECIFIC_PASSWORD,
    "--team-id",
    process.env.APPLE_TEAM_ID,
  ];
}

function validateCredentials() {
  const credentials = [
    process.env.APPLE_ID,
    process.env.APPLE_APP_SPECIFIC_PASSWORD,
    process.env.APPLE_TEAM_ID,
  ];
  const configured = credentials.filter(Boolean).length;
  if (configured === 0) return false;
  if (configured !== credentials.length) {
    throw new Error("APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, and APPLE_TEAM_ID must be configured together.");
  }
  return true;
}

function maxWaitMilliseconds() {
  const rawValue = process.env.MAC_NOTARIZATION_MAX_WAIT_MINUTES || String(DEFAULT_MAX_WAIT_MINUTES);
  const minutes = Number(rawValue);
  if (!Number.isFinite(minutes) || minutes <= 0) {
    throw new Error("MAC_NOTARIZATION_MAX_WAIT_MINUTES must be a positive number.");
  }
  return minutes * 60_000;
}

async function findApp(appOutDir, productFilename) {
  const expected = path.join(appOutDir, `${productFilename}.app`);
  const entries = await readdir(appOutDir, { withFileTypes: true });
  const apps = entries
    .filter((entry) => entry.isDirectory() && entry.name.endsWith(".app"))
    .map((entry) => path.join(appOutDir, entry.name));

  if (apps.includes(expected)) return expected;
  if (apps.length === 1) return apps[0];
  throw new Error(`Unable to identify the signed .app in ${appOutDir}.`);
}

async function createArchive(appPath, archivePath) {
  const result = await run(
    "ditto",
    ["-c", "-k", "--sequesterRsrc", "--keepParent", path.basename(appPath), archivePath],
    { cwd: path.dirname(appPath) }
  );
  if (result.code !== 0) {
    throw new Error(`Failed to create notarization archive:\n${redact(combinedOutput(result))}`);
  }
}

async function submitArchive(archivePath, authArgs) {
  for (let attempt = 1; attempt <= SUBMIT_ATTEMPTS; attempt += 1) {
    console.log(`Submitting macOS app for notarization (attempt ${attempt}/${SUBMIT_ATTEMPTS})...`);
    const result = await run("xcrun", [
      "notarytool",
      "submit",
      archivePath,
      ...authArgs,
      "--no-wait",
      "--no-progress",
      "--output-format",
      "json",
    ]);
    const output = combinedOutput(result);
    const parsed = parseJson(output);
    const submissionId = parsed?.id || submissionIdFrom(output);

    if (submissionId) {
      console.log(`Notarization submission created: ${submissionId}`);
      return submissionId;
    }
    if (!isTransient(output) || attempt === SUBMIT_ATTEMPTS) {
      throw new Error(`Unable to submit app for notarization:\n${redact(output)}`);
    }

    const delay = Math.min(attempt * 30_000, 120_000);
    console.warn(`Transient notarization upload error; retrying in ${delay / 1000}s.`);
    await sleep(delay);
  }

  throw new Error("Unable to create a notarization submission.");
}

async function fetchNotarizationLog(submissionId, authArgs) {
  const result = await run("xcrun", ["notarytool", "log", submissionId, ...authArgs]);
  return redact(combinedOutput(result));
}

async function waitForAcceptance(submissionId, authArgs) {
  const maxWaitMs = maxWaitMilliseconds();
  const deadline = Date.now() + maxWaitMs;
  let transientFailures = 0;

  while (Date.now() < deadline) {
    const result = await run("xcrun", [
      "notarytool",
      "info",
      submissionId,
      ...authArgs,
      "--output-format",
      "json",
    ]);
    const output = combinedOutput(result);
    const parsed = parseJson(output);

    if (result.code !== 0 || !parsed) {
      if (!isTransient(output)) {
        throw new Error(`Unable to read notarization status:\n${redact(output)}`);
      }
      transientFailures += 1;
      const delay = Math.min(transientFailures * 30_000, 120_000);
      console.warn(`Transient notarization status error; retrying submission ${submissionId} in ${delay / 1000}s.`);
      await sleep(delay);
      continue;
    }

    transientFailures = 0;
    const status = String(parsed.status || "Unknown");
    console.log(`Notarization submission ${submissionId}: ${status}`);
    if (status === "Accepted") return;
    if (["Invalid", "Rejected"].includes(status)) {
      const log = await fetchNotarizationLog(submissionId, authArgs);
      throw new Error(`Apple rejected notarization submission ${submissionId}:\n${log}`);
    }
    await sleep(POLL_INTERVAL_MS);
  }

  throw new Error(`Notarization submission ${submissionId} did not finish within ${maxWaitMs / 60_000} minutes.`);
}

async function stapleApp(appPath) {
  for (let attempt = 1; attempt <= STAPLE_ATTEMPTS; attempt += 1) {
    const result = await run("xcrun", ["stapler", "staple", "-v", appPath]);
    if (result.code === 0) {
      const validation = await run("xcrun", ["stapler", "validate", "-v", appPath]);
      if (validation.code !== 0) {
        throw new Error(`Stapled app validation failed:\n${redact(combinedOutput(validation))}`);
      }
      console.log("Apple notarization ticket stapled and validated.");
      return;
    }

    const output = combinedOutput(result);
    const retryable = isTransient(output) || /record not found|ticket.*not found|could not find/i.test(output);
    if (!retryable || attempt === STAPLE_ATTEMPTS) {
      throw new Error(`Unable to staple notarization ticket:\n${redact(output)}`);
    }
    console.warn(`Notarization ticket is not available for stapling yet; retrying in 30s (${attempt}/${STAPLE_ATTEMPTS}).`);
    await sleep(30_000);
  }
}

module.exports = async function notarizeMacos(context) {
  if (process.platform !== "darwin") return;

  if (!validateCredentials()) {
    console.log("Skipping macOS notarization because Apple credentials are not configured.");
    return;
  }

  const mode = process.env.MAC_NOTARIZATION_MODE || "wait";
  if (!["submit", "wait"].includes(mode)) {
    throw new Error("MAC_NOTARIZATION_MODE must be either submit or wait.");
  }

  const appPath = await findApp(context.appOutDir, context.packager.appInfo.productFilename);
  const temporaryDirectory = path.join(os.tmpdir(), `knowledge-browser-notary-${randomUUID()}`);
  const archivePath = path.join(temporaryDirectory, `${path.basename(appPath, ".app")}.zip`);
  const authArgs = authenticationArgs();

  await mkdir(temporaryDirectory, { recursive: true });
  try {
    console.log(`Preparing signed app for Apple notarization: ${path.basename(appPath)}`);
    await createArchive(appPath, archivePath);
    const submissionId = await submitArchive(archivePath, authArgs);
    if (process.env.MAC_NOTARIZATION_RESULT) {
      const resultPath = path.resolve(process.env.MAC_NOTARIZATION_RESULT);
      await mkdir(path.dirname(resultPath), { recursive: true });
      await writeFile(
        resultPath,
        `${JSON.stringify({
          submissionId,
          appName: path.basename(appPath),
          sourceCommit: process.env.GITHUB_SHA || null,
          releaseTag: process.env.GITHUB_REF_NAME || null,
        }, null, 2)}\n`,
        { mode: 0o600 }
      );
      console.log(`Saved notarization submission metadata to ${resultPath}.`);
    }
    if (mode === "submit") {
      console.log(`Submission ${submissionId} will be completed by the macOS finalize job.`);
      return;
    }
    await waitForAcceptance(submissionId, authArgs);
    await stapleApp(appPath);
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
};

async function finishFromCommandLine() {
  const [command, appPathValue, submissionId] = process.argv.slice(2);
  if (command !== "finish" || !appPathValue || !submissionId) {
    throw new Error("Usage: node scripts/notarize-macos.cjs finish <app-path> <submission-id>");
  }
  if (process.platform !== "darwin") {
    throw new Error("Finishing Apple notarization requires macOS.");
  }
  if (!validateCredentials()) {
    throw new Error("Apple notarization credentials are required.");
  }
  if (!new RegExp(`^${UUID_PATTERN}$`, "i").test(submissionId)) {
    throw new Error("The notarization submission ID is invalid.");
  }

  const appPath = path.resolve(appPathValue);
  await waitForAcceptance(submissionId, authenticationArgs());
  await stapleApp(appPath);
}

if (require.main === module) {
  finishFromCommandLine().catch((error) => {
    console.error(redact(error?.stack || error));
    process.exitCode = 1;
  });
}

module.exports._internal = {
  isTransient,
  maxWaitMilliseconds,
  parseJson,
  submissionIdFrom,
  validateCredentials,
};
