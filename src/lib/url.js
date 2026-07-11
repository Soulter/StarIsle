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

export function restoreOriginalPageUrl(value) {
  try {
    const parsed = new URL(value);
    const source = parsed.searchParams.get("source");
    const isPdfViewer = parsed.pathname.endsWith("/pdf.html") && (
      parsed.protocol === "starisle-pdf:"
      || parsed.hostname === "127.0.0.1"
      || parsed.hostname === "localhost"
      || parsed.hostname === "[::1]"
    );

    if (isPdfViewer && source) {
      const sourceUrl = new URL(source);

      if (sourceUrl.protocol === "http:" || sourceUrl.protocol === "https:") {
        return sourceUrl.toString();
      }
    }

    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}
