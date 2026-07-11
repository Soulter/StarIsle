# StarIsle Proactive Discovery Design

- 状态：Proposal
- 日期：2026-07-12
- 范围：基于用户 Collection 与知识图谱，主动发现高质量博客和论文
- 不包含：本轮代码实现、社交推荐、广告或商业排序

## 1. 目标

StarIsle 应当定期发现“用户大概率真正想读、且能为现有知识增加新信息”的内容，而不是生成一个主题关键词列表，也不是让 LLM 无限制上网浏览。

系统需要同时满足：

1. 相关：候选与用户近期或长期兴趣存在可解释联系。
2. 高质量：优先原始论文、作者博客、项目文档与有证据的技术文章。
3. 新颖：避免重复推荐 Collection 已有内容及其近似改写。
4. 多样：一次推送不要被同一主题、同一作者或同一来源占满。
5. 可控：搜索次数、抓取页面数、LLM Token 和外部 API 数据暴露都有硬预算。
6. 可学习：打开、停留、Collect、摘录和明确忽略会逐渐改变排序。

## 2. 产品边界

主动发现与 Watch 是两条不同通道：

- Watch 是确定性订阅。用户指定来源，StarIsle 负责检查更新。
- Discovery 是个性化探索。系统根据知识图谱提出新的候选来源和文章。

Explore timeline 可以统一展示两类内容，但每条内容必须标注来源：`Watched` 或 `Discovered`。用户可以关闭 Discovery，而不影响 Watch。

## 3. 总体架构

```text
Collection events + Entity graph + Watch history
                    |
                    v
             Interest Profiler
                    |
        +-----------+------------+
        |           |            |
        v           v            v
   Academic      Web search   Graph expansion
   retrieval     retrieval    and source lane
        +-----------+------------+
                    |
                    v
        Canonicalize and deduplicate
                    |
                    v
       Quality and relevance scoring
                    |
                    v
          MMR diversified selection
                    |
                    v
       Optional LLM verification pass
                    |
                    v
             Explore timeline
                    |
                    v
              Feedback learner
```

LLM 不是最终排序器。LLM 只用于：

- 将兴趣图谱压缩成少量检索任务。
- 对信息不足但分数接近的候选做小规模语义判断。
- 给最终推荐生成一句可验证的“为什么推荐”。

## 4. 兴趣画像

### 4.1 正反馈

信号从弱到强：

| 事件 | 建议权重 | 说明 |
| --- | ---: | --- |
| 打开候选 | 0.5 | 很弱，可能只是误点 |
| 有效停留 | 1.0-2.0 | 对数缩放，避免长页面垄断 |
| Assistant 提问 | 2.5 | 表示主动理解 |
| Collect | 4.0 | 强兴趣 |
| 摘录 | 5.0 | 最强的内容级兴趣 |
| 加入单词本 | 1.0 | 只对语言或术语兴趣有弱贡献 |

每个事件通过文章的 Entity Mention 将权重传播到 Entity。传播权重为：

```text
entity_weight += event_weight * mention_importance * exp(-age_days / tau)
```

- 短期画像 `tau = 14` 天，用于追踪当前阅读任务。
- 长期画像 `tau = 180` 天，用于保持稳定兴趣。
- 最终查询同时使用短期与长期 Top Entities，不能只看最近一次阅读。

### 4.2 负反馈

- 明确点击 `Not interested`：强负反馈。
- 删除推荐但未 Collect：中等负反馈。
- 取消关注来源：只降低来源偏好，不自动否定该主题。
- 未点击：不作为负反馈。用户可能没有看到，或当时没有时间。

### 4.3 图谱扩散

兴趣可以沿 Entity Relation 扩散一跳，但必须衰减：

```text
neighbor_weight = source_weight * relation_strength * 0.35
```

只扩散一跳，避免热门通用 Entity 将画像污染成宽泛主题。

## 5. 候选召回

每次 Discovery Run 使用多个独立 lane。每个 lane 返回带 provenance 的候选，之后统一去重。

### 5.1 Watch lane

直接复用 `watches.json` 与 `explore.json`。它保证用户指定来源的更新不会被推荐算法压掉。

### 5.2 Academic graph lane

优先接入：

1. Semantic Scholar Recommendations API：输入正向和负向论文 ID，直接获得论文候选。官方接口支持 `positivePaperIds` 与 `negativePaperIds`，适合将已 Collect 和明确忽略的论文作为种子。  
   https://api.semanticscholar.org/api-docs/recommendations
2. OpenAlex Works API：按 Entity、作者、Topic、时间与 Open Access 条件检索，并用 DOI、OpenAlex ID、作者和引用图补全元数据。  
   https://developers.openalex.org/api-reference/introduction
3. arXiv API：用于近期预印本召回，不承担质量排序。  
   https://info.arxiv.org/help/api/user-manual.html

召回任务示例：

```json
{
  "lane": "academic",
  "query": "single-rollout asynchronous reinforcement learning",
  "seedEntityIds": ["entity_sao", "entity_agentic_rl"],
  "freshnessDays": 45,
  "limit": 40
}
```

### 5.3 Citation and author lane

从高权重论文扩展：

- 被其引用的关键基础论文。
- 引用它的近期论文。
- 同一作者近期论文。
- 与多个 Collection 论文共同引用或共同被引的论文。

该 lane 适合发现真正的后续工作，优先级高于只共享关键词的论文。

### 5.4 Web lane

网页召回需要外部 Search BYOK。建议首个 provider 使用 Brave Web Search API，因为它提供 freshness filter、语言、站点查询和额外 snippets。  
https://api-dashboard.search.brave.com/app/documentation/web-search/get-started

查询应由 Entity 组合生成，而不是把整篇笔记发送给搜索服务：

```text
"agent memory" "latent memory" technical blog
site:github.io "contextual bandit" recommendation
"MemGen" implementation OR code
```

每个 run 最多 6 个 Web Query，每个 Query 最多取 10 条。外部 API 只看到查询词，不看到用户原文、摘录和完整 Collection。

### 5.5 Adjacent exploration lane

从一跳邻居、共同作者、共同引用和相邻 OpenAlex Topic 中取少量候选。此 lane 固定占最终列表的 10%，避免系统只重复用户已经熟悉的主题。

## 6. 去重与 Canonicalization

候选进入排序前按以下顺序合并：

1. DOI 完全相同。
2. arXiv ID 完全相同，忽略版本号差异。
3. Semantic Scholar/OpenAlex 外部 ID 指向同一工作。
4. URL 规范化后相同。
5. 标题规范化 + 第一作者 + 年份相同。
6. 标题语义高度相似时，交给小模型判断是否为预印本、会议版、博客解读或真正不同的工作。

论文、项目页和作者博客解读不能一律合并。它们可以共享一个 `workClusterId`，但在 UI 中保留不同资源类型。

## 7. 排序

### 7.1 第一阶段：确定性评分

```text
score =
  0.34 * interest_relevance
  + 0.16 * graph_proximity
  + 0.14 * source_quality
  + 0.12 * evidence_quality
  + 0.10 * freshness
  + 0.08 * novelty
  + 0.06 * accessibility
  - duplicate_penalty
  - spam_penalty
```

分项说明：

- `interest_relevance`：候选与短期/长期 Entity 画像的相似度。
- `graph_proximity`：引用、作者、Entity Relation 等可解释路径。
- `source_quality`：用户已信任来源、作者主页、官方项目文档、论文索引来源优先。
- `evidence_quality`：是否有摘要、作者、日期、引用关系、原始链接等完整元数据。
- `freshness`：按 lane 使用不同衰减，基础论文不因旧而被淘汰。
- `novelty`：与 Collection 的最大相似度越高，得分越低。
- `accessibility`：公开全文或可直接阅读略加分，但不能压倒相关性。

引用数只能做年龄归一化后的弱质量信号，不能直接当质量真值。新论文与小领域论文不应因引用少被系统性压低。

### 7.2 第二阶段：MMR 去冗余

从高分候选中逐个选择：

```text
MMR(candidate) = lambda * relevance
  - (1 - lambda) * max_similarity(candidate, selected)
```

建议 `lambda = 0.72`。同时增加硬约束：

- 同一来源最多 2 条。
- 同一作者组最多 2 条。
- 同一 Entity Cluster 最多占 40%。
- 至少 1 条来自 adjacent exploration lane。

MMR 的原始工作用于在相关性与新颖性之间取舍：  
https://doi.org/10.1145/290941.291025

### 7.3 第三阶段：LLM verification

只把最终候选的标题、摘要、来源、日期、图谱路径和评分特征交给 LLM，不发送完整用户 Library。LLM 可以：

- 判定候选是否真的解决用户画像中的问题。
- 识别标题党、摘要与推荐理由不一致。
- 生成一句基于 metadata 的推荐理由。

LLM 不得新增候选，不得改写确定性的 DOI/URL/作者字段，也不得绕过质量阈值。

## 8. 探索与反馈学习

首版使用固定配额：

- 70% exploitation：当前高权重兴趣。
- 20% adjacent：图谱一跳邻居与近期相关作者。
- 10% serendipity：低相似但高质量的相邻主题。

有足够反馈后，再用 contextual bandit 调整“lane 配额”，而不是直接让 bandit 排每篇文章。每个 lane/topic 维护 Beta-Bernoulli Thompson Sampling 参数，奖励由 Collect、摘录和有效停留组合而成。

这种做法比一开始训练复杂排序模型更稳：动作空间小、可解释、冷启动成本低。Contextual bandit 在个性化新闻推荐中已有经典实践，离线评估可以使用 replay 方法。  
https://arxiv.org/abs/1003.5956

每次曝光必须记录 propensity，后续才能做无偏或近似无偏的离线比较。

## 9. Discovery Agent 工具

建议工具边界：

```text
get_interest_profile()
get_collection_neighbors(entity_ids, limit)
search_papers(query, filters, limit)
recommend_papers(positive_ids, negative_ids, limit)
search_web(query, freshness, limit)
read_candidate(candidate_id)
submit_candidates(candidates, rationale)
```

约束：

- 每次 run 最多 8 次搜索，最多读取 20 个候选详情。
- Agent 只能提交召回结果中已存在的 Candidate ID。
- `read_candidate` 只读取 metadata、abstract 或受限正文片段。
- Agent 输出进入确定性评分器，不能直接发布到 Explore。
- 所有 query、tool call、候选淘汰原因写入 ATIF trajectory。

## 10. 文件结构

```text
StarIsle Library/
  discovery/
    profile.json
    feedback.jsonl
    runs/
      <runId>.json
  explore.json
  watches.json
```

`profile.json` 是可重建缓存；事实源仍是文章、Entity、关系与用户事件。删除 profile 后可以从 Library 重算。

`runs/<runId>.json` 保存：

- 输入兴趣摘要与权重版本。
- 每个 lane 的查询与候选。
- 去重、过滤、评分和 MMR 过程。
- 最终曝光与 propensity。
- 使用的外部 API、模型和成本。

## 11. 实施阶段

### Phase 1：无 LLM 的学术发现

- 从 Collection 论文解析 DOI、arXiv ID、Semantic Scholar ID。
- 接 Semantic Scholar Recommendations 与 OpenAlex。
- 实现 canonicalization、确定性评分和 MMR。
- 每日生成最多 10 条候选。

验收：重复率低于 3%，每条推荐都有可解释图谱路径。

### Phase 2：Web discovery

- Settings 增加 Search BYOK。
- 接 Brave Web Search freshness 查询。
- 建立来源质量先验与域名级负反馈。
- 对 Top 20 候选做受限页面 metadata/readability 抽取。

验收：不会把聚合页、搜索页和明显 SEO 页面作为主要推荐。

### Phase 3：Discovery Agent

- Agent 生成检索任务与候选理由。
- 使用现有 Chat Completions、tool call 和 ATIF 轨迹框架。
- LLM 只处理有界 metadata，不直接控制发布。

验收：同一兴趣画像重复运行时结果稳定，工具预算不会越界。

### Phase 4：反馈与 bandit

- 记录曝光、点击、停留、Collect、摘录、忽略与 propensity。
- 先用 replay 做离线评估，再小流量启用 lane-level Thompson Sampling。
- UI 提供 `More like this`、`Less like this`、`Mute source`。

## 12. 推荐的首个实现切口

先做 Phase 1，不先做通用 Web Agent：

1. 从已 Collect 论文中提取外部 ID。
2. Semantic Scholar 正向种子取最近 5 篇高权重论文，负向种子取明确忽略论文。
3. OpenAlex 补元数据与近期 works。
4. 本地去重、评分、MMR 后写入现有 `explore.json`。
5. Explore 标记 `Discovered`，并展示“由哪篇文章/哪个 Entity 发现”。

这个切口数据结构清晰、质量较可控，也能复用已经完成的 Entity Graph、Watch scheduler、Explore timeline 和 ATIF 日志。
