export function normalizeInputToUrl(input) {
  const text = input.trim();

  if (!text) {
    return null;
  }

  try {
    const parsed = new URL(text);

    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    // Fall through to the domain-shaped input check below.
  }

  const maybeDomain = /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+([/:?#].*)?$/.test(text);

  if (maybeDomain) {
    return `https://${text}`;
  }

  return null;
}
