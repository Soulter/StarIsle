const ENTITY_PROPOSAL_PATTERN = /<entity_proposal>\s*([\s\S]*?)\s*<\/entity_proposal>/gi;
const ENTITY_TYPES = new Set(["concept", "method", "system", "paper", "person", "organization", "dataset", "model", "tool", "other"]);

function boundedText(value, maxLength) {
  return String(value || "").trim().slice(0, maxLength);
}

function uniqueStrings(values, limit = 16) {
  const seen = new Set();
  return (Array.isArray(values) ? values : []).flatMap((value) => {
    const text = boundedText(value, 160);
    const key = text.normalize("NFKC").toLocaleLowerCase("en-US");
    if (!text || seen.has(key)) return [];
    seen.add(key);
    return [text];
  }).slice(0, limit);
}

function normalizeProposal(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const term = boundedText(value.term, 160);
  const markdownBody = boundedText(value.markdown_body, 12000);
  const role = boundedText(value.role, 1000);

  if (!term || !markdownBody || !role) return null;
  return {
    term,
    type: ENTITY_TYPES.has(value.type) ? value.type : "concept",
    aliases: uniqueStrings(value.aliases).filter((alias) => alias.toLocaleLowerCase("en-US") !== term.toLocaleLowerCase("en-US")),
    markdownBody,
    role
  };
}

function extractAssistantEntityProposal(value) {
  const source = String(value || "");
  let proposal = null;
  const content = source.replace(ENTITY_PROPOSAL_PATTERN, (_match, payload) => {
    try {
      proposal = normalizeProposal(JSON.parse(payload));
    } catch {
      proposal = null;
    }
    return "";
  }).replace(/<entity_proposal>[\s\S]*$/i, "").trim();

  return { content, proposal };
}

module.exports = { extractAssistantEntityProposal };
