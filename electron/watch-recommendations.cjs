const ANTHROPIC_RESEARCH_EXTRACTOR = `function extract(document, location) {
  const clean = (value) => String(value || "").replace(/\\s+/g, " ").trim();
  return Array.from(document.querySelectorAll("a[href]"))
    .map((anchor) => {
      const url = new URL(anchor.getAttribute("href") || "", location.href);
      if (url.origin !== location.origin || !url.pathname.startsWith("/research/") || url.pathname.startsWith("/research/team/")) return null;
      const title = clean(anchor.querySelector("h2, h3, h4, [class*=title]")?.textContent);
      const publishedText = clean(anchor.querySelector("time, [class*=date]")?.textContent);
      const summary = clean(anchor.querySelector("p")?.textContent);
      const image = anchor.querySelector("img");
      return title ? {
        id: url.pathname,
        title,
        url: url.href,
        summary,
        publishedText,
        imageUrl: image ? image.currentSrc || image.src || "" : ""
      } : null;
    })
    .filter(Boolean)
    .slice(0, 80);
}`;

const ANTHROPIC_ENGINEERING_EXTRACTOR = `function extract(document, location) {
  const clean = (value) => String(value || "").replace(/\\s+/g, " ").trim();
  return Array.from(document.querySelectorAll("a[href]"))
    .map((anchor) => {
      const url = new URL(anchor.getAttribute("href") || "", location.href);
      if (url.origin !== location.origin || !url.pathname.startsWith("/engineering/")) return null;
      const title = clean(anchor.querySelector("h2, h3, h4, [class*=title]")?.textContent);
      const publishedText = clean(anchor.querySelector("time, [class*=date]")?.textContent);
      const summary = clean(anchor.querySelector("p")?.textContent);
      const image = anchor.querySelector("img");
      return title ? {
        id: url.pathname,
        title,
        url: url.href,
        summary,
        publishedText,
        imageUrl: image ? image.currentSrc || image.src || "" : ""
      } : null;
    })
    .filter(Boolean)
    .slice(0, 80);
}`;

const WATCH_RECOMMENDATION_LISTS = [
  {
    id: "ai-essentials",
    title: "AI Essentials",
    description: "High-signal research, engineering, interpretability, and independent analysis.",
    sources: [
      {
        id: "interconnects",
        title: "Interconnects",
        url: "https://www.interconnects.ai/",
        iconUrl: "https://substackcdn.com/image/fetch/$s_!wipI!,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2F6f0da424-dc5e-43bf-ae0d-56b947e43c23%2Ffavicon-48x48.png",
        description: "Frontier models, training, and the open AI ecosystem.",
        mode: "rss",
        feedUrl: "https://www.interconnects.ai/feed"
      },
      {
        id: "simon-willison",
        title: "Simon Willison",
        url: "https://simonwillison.net/",
        iconUrl: "https://simonwillison.net/favicon.ico",
        description: "Fast, hands-on notes on new models, tools, and APIs.",
        mode: "rss",
        feedUrl: "https://simonwillison.net/atom/everything/"
      },
      {
        id: "hugging-face-blog",
        title: "Hugging Face Blog",
        url: "https://huggingface.co/blog",
        iconUrl: "https://huggingface.co/favicon.ico",
        description: "Open-source models, datasets, training, and inference.",
        mode: "rss",
        feedUrl: "https://huggingface.co/blog/feed.xml"
      },
      {
        id: "bair-blog",
        title: "BAIR Blog",
        url: "https://bair.berkeley.edu/blog/",
        iconUrl: "https://bair.berkeley.edu/blog/assets/BAIR_Logo.png",
        description: "Original AI research from Berkeley labs.",
        mode: "rss",
        feedUrl: "https://bair.berkeley.edu/blog/feed.xml"
      },
      {
        id: "lilian-weng",
        title: "Lil'Log",
        url: "https://lilianweng.github.io/",
        iconUrl: "https://lilianweng.github.io/favicon_wine.ico",
        description: "Careful long-form explanations of modern AI research.",
        mode: "rss",
        feedUrl: "https://lilianweng.github.io/index.xml"
      },
      {
        id: "lesswrong",
        title: "LessWrong",
        url: "https://www.lesswrong.com/",
        iconUrl: "https://res.cloudinary.com/lesswrong-2-0/image/upload/v1497915096/favicon_lncumn.ico",
        description: "Alignment, rationality, and broad AI discussion.",
        mode: "rss",
        feedUrl: "https://www.lesswrong.com/feed.xml"
      },
      {
        id: "transformer-circuits",
        title: "Transformer Circuits",
        url: "https://transformer-circuits.pub/",
        iconUrl: "https://transformer-circuits.pub/interp.png",
        description: "Mechanistic interpretability research and updates.",
        mode: "rss",
        feedUrl: "https://transformer-circuits.pub/feed.xml"
      },
      {
        id: "raft-blog",
        title: "Raft Blog",
        url: "https://raft.build/resources/blog/",
        iconUrl: "https://raft.build/apple-touch-icon.png?v=20260511",
        description: "Agent-native workspaces and human-agent collaboration.",
        mode: "rss",
        feedUrl: "https://raft.build/resources/blog/feed.xml"
      },
      {
        id: "anthropic-research",
        title: "Anthropic Research",
        url: "https://www.anthropic.com/research",
        iconUrl: "https://www.anthropic.com/images/icons/favicon-32x32.png",
        description: "Interpretability, alignment, safety, and frontier research.",
        mode: "agent",
        extractor: ANTHROPIC_RESEARCH_EXTRACTOR
      },
      {
        id: "anthropic-engineering",
        title: "Anthropic Engineering",
        url: "https://www.anthropic.com/engineering",
        iconUrl: "https://www.anthropic.com/images/icons/favicon-32x32.png",
        description: "Production systems, agents, evaluations, and infrastructure.",
        mode: "agent",
        extractor: ANTHROPIC_ENGINEERING_EXTRACTOR
      },
      {
        id: "openai-engineering",
        title: "OpenAI Engineering",
        url: "https://openai.com/news/engineering/",
        iconUrl: "https://openai.com/favicon.svg",
        description: "Infrastructure and engineering behind frontier AI products.",
        mode: "rss",
        feedUrl: "https://openai.com/news/engineering/rss.xml"
      }
    ]
  }
];

function findWatchRecommendation(sourceId) {
  const normalizedId = String(sourceId || "").trim();
  for (const list of WATCH_RECOMMENDATION_LISTS) {
    const source = list.sources.find((candidate) => candidate.id === normalizedId);
    if (source) return source;
  }
  return null;
}

function publicWatchRecommendationLists(isWatched = () => false) {
  return WATCH_RECOMMENDATION_LISTS.map((list) => ({
    id: list.id,
    title: list.title,
    description: list.description,
    sources: list.sources.map((source) => ({
      id: source.id,
      title: source.title,
      url: source.url,
      iconUrl: source.iconUrl,
      description: source.description,
      method: source.mode === "rss" ? "rss" : "page",
      watched: Boolean(isWatched(source))
    }))
  }));
}

module.exports = {
  WATCH_RECOMMENDATION_LISTS,
  findWatchRecommendation,
  publicWatchRecommendationLists
};
