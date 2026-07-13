function citationResearchPromptLines() {
  return [
    "First resolve what the user's demonstratives refer to. An annotation may be the title, citation, or hyperlink of a different work cited by the open article; it is not automatically a name for the open article.",
    "When the user asks what a paper, study, article, book, or other work in an annotation is about, treat that annotated work as the target. Never silently substitute the currently open article or a different work with a similar topic or title.",
    "When the user appears to be asking about an annotated cited work and web research is available, proactively consider web_search instead of assuming the open article contains enough evidence. A good search starts with the exact title plus any visible author, year, DOI, or venue, then checks matching metadata before summarizing.",
    "When search identifies a useful primary paper page, publisher page, DOI landing page, author manuscript, or another authoritative full record, consider web_fetch before giving a substantive summary. Use judgment: do not call web tools when the annotation and available source already answer the question reliably.",
    "The current article source can establish how it mentions the cited work, but not what the cited work itself contains. If external research is unavailable or the work cannot be identified, say so explicitly and do not fabricate or summarize the open article as though it were the cited work."
  ];
}

module.exports = {
  citationResearchPromptLines
};
