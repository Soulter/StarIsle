const acorn = require("acorn");
const walk = require("acorn-walk");

const FORBIDDEN_IDENTIFIERS = new Set([
  "window", "globalThis", "self", "top", "parent", "opener",
  "fetch", "XMLHttpRequest", "WebSocket", "EventSource", "navigator",
  "localStorage", "sessionStorage", "indexedDB", "caches",
  "eval", "Function", "require", "process", "module", "electron"
]);
const FORBIDDEN_PROPERTIES = new Set([
  "cookie", "innerHTML", "outerHTML", "srcdoc", "constructor", "__proto__",
  "write", "writeln", "location", "localStorage", "sessionStorage", "defaultView"
]);
const FORBIDDEN_METHODS = new Set([
  "click", "submit", "focus", "blur", "remove", "append", "appendChild",
  "prepend", "replaceChildren", "insertBefore", "setAttribute", "removeAttribute",
  "dispatchEvent", "insertAdjacentHTML", "replaceWith", "before", "after",
  "assign", "defineProperty", "setPrototypeOf", "open", "send", "postMessage"
]);
const FORBIDDEN_NODE_TYPES = new Set([
  "ImportExpression", "AwaitExpression", "YieldExpression", "ThisExpression",
  "WithStatement", "DebuggerStatement", "ForStatement", "ForInStatement",
  "ForOfStatement", "WhileStatement", "DoWhileStatement", "ClassDeclaration",
  "ClassExpression"
]);
const ALLOWED_CONSTRUCTORS = new Set(["URL", "Date", "Set", "Map", "RegExp"]);

function staticPropertyName(member) {
  if (!member?.computed && member?.property?.type === "Identifier") return member.property.name;
  if (member?.computed && member?.property?.type === "Literal") return String(member.property.value);
  return "";
}

function validateWatchExtractorScript(source) {
  const script = String(source || "").trim();
  if (!script || script.length > 12000) throw new Error("WATCH_SCRIPT_SIZE_INVALID");
  const ast = acorn.parse(script, { ecmaVersion: "latest", sourceType: "script" });
  if (ast.body.length !== 1 || ast.body[0].type !== "FunctionDeclaration" || ast.body[0].id?.name !== "extract") {
    throw new Error("WATCH_SCRIPT_MUST_DEFINE_EXTRACT");
  }
  const extract = ast.body[0];
  if (extract.async || extract.generator || extract.params.length !== 2 || extract.params[0]?.name !== "document" || extract.params[1]?.name !== "location") {
    throw new Error("WATCH_SCRIPT_SIGNATURE_INVALID");
  }

  walk.full(ast, (node) => {
    if (FORBIDDEN_NODE_TYPES.has(node.type)) throw new Error(`WATCH_SCRIPT_NODE_FORBIDDEN:${node.type}`);
    if (node.type === "Identifier" && FORBIDDEN_IDENTIFIERS.has(node.name)) {
      throw new Error(`WATCH_SCRIPT_IDENTIFIER_FORBIDDEN:${node.name}`);
    }
    if (node.type === "MemberExpression") {
      const property = staticPropertyName(node);
      if (!property && node.computed) throw new Error("WATCH_SCRIPT_DYNAMIC_PROPERTY_FORBIDDEN");
      if (FORBIDDEN_PROPERTIES.has(property)) throw new Error(`WATCH_SCRIPT_PROPERTY_FORBIDDEN:${property}`);
    }
    if ((node.type === "AssignmentExpression" || node.type === "UpdateExpression") && node.left?.type === "MemberExpression") {
      throw new Error("WATCH_SCRIPT_DOM_MUTATION_FORBIDDEN");
    }
    if (node.type === "CallExpression" && node.callee?.type === "Identifier" && node.callee.name === "extract") {
      throw new Error("WATCH_SCRIPT_RECURSION_FORBIDDEN");
    }
    if (node.type === "CallExpression" && node.callee?.type === "MemberExpression") {
      const method = staticPropertyName(node.callee);
      if (!method && node.callee.computed) throw new Error("WATCH_SCRIPT_DYNAMIC_CALL_FORBIDDEN");
      if (FORBIDDEN_METHODS.has(method)) throw new Error(`WATCH_SCRIPT_METHOD_FORBIDDEN:${method}`);
    }
    if (node.type === "NewExpression") {
      if (node.callee?.type !== "Identifier" || !ALLOWED_CONSTRUCTORS.has(node.callee.name)) {
        throw new Error("WATCH_SCRIPT_CONSTRUCTOR_FORBIDDEN");
      }
    }
  });

  return script;
}

function wrapWatchExtractorScript(source) {
  const script = validateWatchExtractorScript(source);
  return `(() => {
    "use strict";
    ${script}
    const result = extract(document, Object.freeze({
      href: location.href,
      origin: location.origin,
      hostname: location.hostname,
      pathname: location.pathname
    }));
    if (!Array.isArray(result)) throw new Error("WATCH_SCRIPT_RESULT_NOT_ARRAY");
    return JSON.parse(JSON.stringify(result.slice(0, 100)));
  })()`;
}

function parsePublishedDate(value, now = Date.now()) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value === "number" && Number.isFinite(value)) {
    const milliseconds = value < 10_000_000_000 ? value * 1000 : value;
    const timestamp = new Date(milliseconds).getTime();
    const earliest = Date.UTC(1990, 0, 1);
    const latest = now + 7 * 86_400_000;
    return Number.isFinite(timestamp) && timestamp >= earliest && timestamp <= latest
      ? new Date(timestamp).toISOString()
      : "";
  }

  const raw = String(value).replace(/\s+/g, " ").trim();
  if (!raw) return "";
  const relative = raw.match(/^(\d+)\s*(minute|hour|day|week|month)s?\s+ago$/i);
  const relativeZh = raw.match(/^(\d+)\s*(分钟|小时|天|周|个月)前$/);
  const exactUtcDate = (year, month, day) => {
    const timestamp = Date.UTC(year, month, day);
    const date = new Date(timestamp);
    return date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day
      ? timestamp
      : Number.NaN;
  };
  let timestamp;

  if (relative || relativeZh) {
    const amount = Number((relative || relativeZh)[1]);
    const unit = (relative || relativeZh)[2].toLowerCase();
    const millisecondsByUnit = {
      minute: 60_000, "分钟": 60_000,
      hour: 3_600_000, "小时": 3_600_000,
      day: 86_400_000, "天": 86_400_000,
      week: 604_800_000, "周": 604_800_000,
      month: 2_592_000_000, "个月": 2_592_000_000
    };
    timestamp = now - amount * millisecondsByUnit[unit];
  } else {
    const normalized = raw
      .replace(/(\d{4})年(\d{1,2})月(\d{1,2})日?/, "$1-$2-$3")
      .replace(/^(\d{4})[./](\d{1,2})[./](\d{1,2})$/, "$1-$2-$3");
    const numericDate = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    const monthNames = {
      jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
      apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
      aug: 7, august: 7, sep: 8, sept: 8, september: 8,
      oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
    };
    const namedDate = normalized.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
    const reversedNamedDate = normalized.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);

    if (numericDate) {
      timestamp = exactUtcDate(Number(numericDate[1]), Number(numericDate[2]) - 1, Number(numericDate[3]));
    } else if (namedDate && Object.prototype.hasOwnProperty.call(monthNames, namedDate[1].toLowerCase())) {
      timestamp = exactUtcDate(Number(namedDate[3]), monthNames[namedDate[1].toLowerCase()], Number(namedDate[2]));
    } else if (reversedNamedDate && Object.prototype.hasOwnProperty.call(monthNames, reversedNamedDate[2].toLowerCase())) {
      timestamp = exactUtcDate(Number(reversedNamedDate[3]), monthNames[reversedNamedDate[2].toLowerCase()], Number(reversedNamedDate[1]));
    } else {
      timestamp = Date.parse(normalized);
    }
  }

  const earliest = Date.UTC(1990, 0, 1);
  const latest = now + 7 * 86_400_000;
  return Number.isFinite(timestamp) && timestamp >= earliest && timestamp <= latest
    ? new Date(timestamp).toISOString()
    : "";
}

function canonicalWatchUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    url.hash = "";
    if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/+$/, "");
    return url.toString();
  } catch {
    return "";
  }
}

function watchSiteKey(value) {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function watchSourceKey(watch) {
  const mode = watch?.mode === "rss" ? "rss" : "agent";
  const sourceUrl = mode === "rss" ? watch?.feedUrl : watch?.url;
  const canonical = canonicalWatchUrl(sourceUrl);
  return canonical ? `${mode}:${canonical}` : "";
}

function sameSiteUrl(candidateUrl, sourceUrl) {
  const candidate = watchSiteKey(candidateUrl);
  const source = watchSiteKey(sourceUrl);
  return Boolean(candidate && source && (candidate === source || candidate.endsWith(`.${source}`) || source.endsWith(`.${candidate}`)));
}

function watchSourceCoversUrl(sourceUrl, candidateUrl) {
  try {
    const source = new URL(sourceUrl);
    const candidate = new URL(candidateUrl);
    if (source.origin !== candidate.origin) return false;

    const sourcePath = source.pathname.replace(/\/+$/, "") || "/";
    const candidatePath = candidate.pathname.replace(/\/+$/, "") || "/";
    if (sourcePath === candidatePath) return true;
    return sourcePath !== "/" && candidatePath.startsWith(`${sourcePath}/`);
  } catch {
    return false;
  }
}

function assessWatchEntries(rawEntries, { sourceUrl, expectDates = false, now = Date.now() } = {}) {
  const source = String(sourceUrl || "");
  const normalized = (Array.isArray(rawEntries) ? rawEntries : []).slice(0, 100).map((entry) => {
    let url = "";
    try {
      const parsed = new URL(String(entry?.url || ""), source);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") url = parsed.toString();
    } catch {}
    const title = String(entry?.title || "").replace(/\s+/g, " ").trim().slice(0, 300);
    const publishedText = String(entry?.publishedText ?? entry?.publishedAt ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
    let imageUrl = "";
    try {
      const rawImageUrl = String(entry?.imageUrl || "").trim();
      const parsedImage = rawImageUrl ? new URL(rawImageUrl, url || source) : null;
      if (parsedImage.protocol === "http:" || parsedImage.protocol === "https:") imageUrl = parsedImage.toString();
    } catch {}
    return {
      id: String(entry?.id || "").slice(0, 500),
      title,
      url,
      summary: String(entry?.summary || "").replace(/\s+/g, " ").trim().slice(0, 1200),
      imageUrl,
      publishedText,
      publishedAt: parsePublishedDate(publishedText, now)
    };
  }).filter((entry) => entry.title && entry.url);
  const unique = Array.from(new Map(normalized.map((entry) => [entry.url, entry])).values());
  const sameSite = unique.filter((entry) => sameSiteUrl(entry.url, source));
  const dated = sameSite.filter((entry) => entry.publishedText);
  const parsedDates = dated.filter((entry) => entry.publishedAt);
  const validCount = sameSite.length;
  const dateCoverage = validCount ? dated.length / validCount : 0;
  const dateParseRate = dated.length ? parsedDates.length / dated.length : 0;
  const uniqueRatio = normalized.length ? unique.length / normalized.length : 0;
  const sameSiteRatio = unique.length ? sameSite.length / unique.length : 0;
  const errors = [];

  if (validCount < 2) errors.push("fewer than two same-site article entries");
  if (uniqueRatio < 0.8) errors.push(`duplicate URL ratio is too high (${uniqueRatio.toFixed(2)})`);
  if (sameSiteRatio < 0.8) errors.push(`same-site URL ratio is too low (${sameSiteRatio.toFixed(2)})`);
  if (expectDates && dateCoverage < 0.6) errors.push(`publication date coverage is too low (${dateCoverage.toFixed(2)})`);
  if (dated.length > 0 && dateParseRate < 0.8) errors.push(`publication date parse rate is too low (${dateParseRate.toFixed(2)})`);

  return {
    valid: errors.length === 0,
    errors,
    entries: sameSite,
    metrics: {
      rawCount: Array.isArray(rawEntries) ? rawEntries.length : 0,
      validCount,
      uniqueRatio,
      sameSiteRatio,
      dateCoverage,
      dateParseRate
    },
    sample: sameSite.slice(0, 6)
  };
}

module.exports = {
  assessWatchEntries,
  canonicalWatchUrl,
  parsePublishedDate,
  sameSiteUrl,
  validateWatchExtractorScript,
  watchSiteKey,
  watchSourceCoversUrl,
  watchSourceKey,
  wrapWatchExtractorScript
};
