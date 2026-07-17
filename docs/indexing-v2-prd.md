# StarIsle Agentic Indexing V2 PRD

- 状态：Draft
- 日期：2026-07-10
- 范围：Collection 文件存储、文章 Indexing、Entity 知识层、跨文章关联
- 不包含：旧数据迁移与兼容

## 1. 背景

StarIsle 当前已经能够收集文章、保存原文、生成总结、抽取 Entity，并以块编辑器展示生成内容。但现有数据主要保存在应用数据库结构中，Agent 难以使用文件搜索和文本编辑工具直接理解、检索与维护 Collection；文章内容同时存在 Markdown 与持久化 Block Nodes，也产生了双重事实源和格式往返问题。

V2 将 Collection 改为文件原生的知识库：原文、文章笔记和 Entity 都是用户可以直接查看与编辑的文件。应用负责提供阅读、块编辑、Graph 和索引体验；Agent 则通过 `rg` 风格搜索、文件读取和补丁写入完成有边界的 Agentic Indexing。

## 2. 产品目标

1. 每篇文章形成一组清晰、可移植、可被终端工具理解的文件。
2. Indexing Agent 能搜索 Collection，识别已有 Entity，并在确有帮助时参考相关旧文章。
3. 每篇文章抽取少量高信息量 Entity；跨文章 Entity Resolution 与自动合并延后实现。
4. 每篇文章都生成一段忠实原文、信息充分的自然段总结，以及适合该文章的知识笔记。
5. Article Note 与 Entity Note 是平级的一等知识文档，共用 Notion 式块编辑、内部链接、搜索和 Backlink 能力，同时 Markdown 文件仍是唯一正文事实源。
6. Indexing 新文章不会改写已经 Indexing 的旧文章笔记。

## 3. 核心原则

### 3.1 文件是唯一事实源

- 文章知识内容以 `note.md` 为准。
- Entity 知识内容以 `entities/<entityId>/note.md` 为准。
- 块节点只用于编辑器运行时，不持久化为第二套内容。
- 不再保存 `contentNodes`，不再使用 `reading-artifacts.json` 作为主存储。

### 3.2 原文与知识笔记分离

- `source.txt` 保存抽取后的可读原文，Indexing 后保持只读。
- `note.md` 保存 AI 生成并允许用户继续编辑的知识笔记。
- Agent 必须忠实于 `source.txt`，不得把标题翻译成章节总结，也不得臆造原文没有表达的事实。

### 3.3 旧文章是上下文，不是写入目标

- Agent 可以搜索和读取旧文章。
- Agent 在普通 Indexing 中只写当前文章的文件。
- Agent 不得修改旧文章的 `note.md`。
- 若发现旧文章需要修正，记录维护建议，不在当前任务中自动改写。
- V1 通过 System Prompt 和工具说明约束该行为，不增加文件权限或沙箱系统。

### 3.4 关联自然出现，不写成论文

- 只有当旧文章与当前内容存在直接延伸、对照、依赖或互补关系时，才在正文中自然提及。
- 默认可以没有跨文章链接，通常最多引用 2 篇旧文章。
- 不自动生成 `Related Work`、参考文献列表或论文式引用编号。
- 仅仅主题相似，不足以建立正文引用。

## 4. 用户故事

### 4.1 收集与 Indexing

作为用户，我点击 `Collect` 后，希望 StarIsle 保存原文并在后台完成 Indexing；切换页面或关闭详情面板不会中断任务。

### 4.2 编辑文章知识

作为用户，我希望像编辑 Notion 页面一样直接修改 AI 生成的内容，包括标题、段落、列表、引用、代码和公式；重新打开应用后内容保持一致。

### 4.3 浏览 Entity

作为用户，我希望从文章中的 Entity Chip 或 Graph 节点打开 Entity 页面，看到简洁解释、别名及关联文章，并能够直接编辑 Entity 说明。

### 4.4 发现跨文章联系

作为用户，我希望 Agent 在确实相关时提醒我 Collection 中已有的知识，但不希望每篇文章都被改写成论文综述。

## 5. Library 文件结构

```text
StarIsle Library/
  articles/
    <articleId>/
      meta.json
      source.txt
      note.md
      qa.md
      artifacts.json
  entities/
    <entityId>/
      meta.json
      note.md
  trajectories/
    <trajectoryId>.json
  media/
    ...
  wordbook.json
  relations.json
  indexing-log.jsonl
```

Library 默认位于 Electron `userData` 下。设置页提供 `Open Library Folder`，便于用户和外部 Agent 直接访问。自定义 Library 路径不属于首版必需项。

### 5.1 `meta.json`

保存文章身份、来源与任务状态，不保存知识正文。

```json
{
  "id": "article_01",
  "url": "https://example.com/post",
  "title": "Example Post",
  "siteName": "Example",
  "favicon": "../../media/article_01-favicon.png",
  "cover": "../../media/article_01-cover.jpg",
  "createdAt": "2026-07-10T04:00:00.000Z",
  "updatedAt": "2026-07-10T04:06:00.000Z",
  "indexedAt": "2026-07-10T04:06:00.000Z",
  "indexStatus": "ready",
  "sourceChars": 14754
}
```

`indexStatus` 可取：

- `collected`：文件已创建，尚未开始 Indexing。
- `indexing`：任务进行中。
- `ready`：最后一次 Indexing 已完整提交。
- `failed`：任务失败，可以重试；保留失败原因供 UI 展示。

### 5.2 `source.txt`

- 保存从页面 DOM 抽取的主要可读文本。
- 使用 UTF-8 纯文本。
- 不混入翻译、总结、Entity 标记或页面脚本。
- 成功收集后视为原始证据，不由普通编辑器或 Indexing Agent 修改。

### 5.3 `note.md`

`note.md` 是文章知识内容的 Canonical Document。

内容要求：

1. 不生成 H1；最高层级为 H2，因为应用已经单独展示文章标题。
2. 所有文章必须以 `## 一段话总结` 开始，下面是一段信息充分、允许包含多个句子的自然段，不写成一句口号或列表。
3. 学术论文使用研究笔记结构：`研究背景与动机`、`方法详解`、`实验关键数据`、`关键发现`、`亮点与洞察`、`局限与展望`、`相关工作与启发`；其中方法可按需细分为 `整体框架`、`关键设计`、`实现细节`。
4. 非论文在总结之后按原文内容自由组织，不强制套用论文模板。
5. 专业术语在有必要时保留原语言。
6. 支持 `$...$` 与 `$$...$$` 数学公式。
7. 可以使用普通 Markdown 链接链接 Entity 或相关文章。
8. 仅在真正有帮助时自然提及 Collection 中的相关文章，不生成论文式参考文献列表。

内部链接使用稳定 ID 路径，而不是标题：

```md
[Harness Engineering](../../entities/ent_01/note.md)
[另一篇相关文章](../article_02/note.md)
```

### 5.4 `qa.md`

- 保存与当前文章配套的 3–6 组具体问题与回答。
- 必须以 `## 相关问题与回答` 开始，问题使用 H3，回答使用普通 Markdown 正文。
- 问题避免“文章讲了什么”一类泛问；回答必须忠实于 `source.txt`，不补充原文没有支持的事实。
- 与 `note.md` 一样支持公式渲染，并可在文章详情中直接编辑。

### 5.5 `artifacts.json`

保存只属于当前文章的结构化产物。

```json
{
  "entityMentions": [
    {
      "entityId": "ent_01",
      "role": "本文将其作为 Agent 可靠性的核心工程边界",
      "importance": 0.92
    }
  ],
  "excerpts": [],
  "wordOccurrences": []
}
```

约束：

- Entity 本体不放在这里，只保存当前文章对 Entity 的提及。
- `role` 描述 Entity 在当前文章中的具体作用，不重复 Entity 的通用定义。
- Entity Mention 不保存 `exact/prefix/suffix` 证据。
- 用户摘录和单词来源仍可保留 TextQuoteSelector 风格的 `exact/prefix/suffix`，用于页面变化后的重新定位。

### 5.6 `wordbook.json`

保存全局去重后的单词信息，例如标准词形、音标和中文释义。文章中的原句、URL、标题与定位信息放在该文章的 `artifacts.json.wordOccurrences` 中。

### 5.7 `relations.json`

保存无法从 Markdown 链接或 Entity Mention 直接推导的显式关系。首版保持最小化，避免提前构建复杂 Claim Graph。

### 5.8 `indexing-log.jsonl`

每行记录一次 Indexing 任务的轻量摘要，包括 Trajectory ID、文章 ID、开始/结束时间、模型、工具调用次数、读取过的相关文章、Entity 决策、状态与错误摘要。它用于快速检索，不承载完整运行历史。

### 5.9 `trajectories/<trajectoryId>.json`

- 使用 Harbor Agent Trajectory Interchange Format `ATIF-v1.7`。
- 保存 System/User Step，以及每次 LLM 推理对应的 Agent Step。
- Agent Step 将 Assistant Message、Tool Calls、Observation Results 和该轮 Token Metrics 保存在同一 Step 中。
- 根级 `final_metrics` 汇总 Token、Step 与 Tool Call 数量。
- 轨迹在运行开始时创建，每轮完成后原子更新；失败任务仍保留已发生的完整步骤。
- Observation 保存实际发送回模型的有界工具输出，保证可重放且避免无界日志增长。
- 设置页提供简洁的 Trajectory Viewer，可查看运行状态、步骤、工具参数、结果和 Token。

## 6. Entity 知识层

### 6.1 Entity Note

Entity Note 与 Article Note 是平级知识文档。每个 Canonical Entity 使用一个目录，身份元数据与 Markdown 正文分离：

```text
entities/
  ent_01/
    meta.json
    note.md
```

`meta.json` 保存稳定身份、类型、标题与别名；`note.md` 只保存可编辑的知识正文：

```md
Harness Engineering 是围绕模型运行环境、工具、状态与验证机制构建可靠 Agent 系统的工程方法。

它强调的不只是 Prompt，还包括工作流、权限、持久状态、评估与恢复机制。
```

规则：

- 目录名使用稳定 `entityId`，修改标题不会改变路径。
- `title` 是当前 Canonical Name，`aliases` 保存别名、缩写与跨语言名称。
- `note.md` 使用与 Article Note 相同的 Markdown 编辑器、Parser、Serializer 与内部链接语义，正文不要求固定章节。
- 第一段作为 Entity 简介，也可用于 Graph 预览。

### 6.2 Entity 质量标准

每篇文章通常抽取 5–12 个高信息量 Entity；文章简单时可以更少，甚至为零。

应保留：

- 文章的核心概念、方法、系统、模型、论文、人物、机构或数据集。
- 对理解文章论证有持续价值、可在其他文章中复用的对象。
- 在当前文章中承担明确作用的 Entity。

应排除：

- 泛化词，如“系统”“数据”“结果”“方法”。
- 只在例子中偶然出现、与文章主旨无关的名称。
- 可以由原文推测但没有被实际表达的 Entity。
- 仅仅是一个短语、却没有稳定身份或复用价值的内容。

### 6.3 复用与合并（延后）

首版 Indexing 不搜索 Entity Registry，不自动复用或合并 Entity。Agent 只根据当前原文创建高信息量 Entity，避免在 Indexing 主流程中过早引入复杂消歧。

后续 Entity Resolution 阶段再实现以下规则：

创建新 Entity 前，Agent 必须搜索现有 Entity 的 `title`、`aliases` 和正文候选，并做以下决策之一：

- `reuse`：确认是同一个 Entity，复用已有 ID。
- `create`：没有同一 Entity，创建新文件。
- `merge`：发现两个文件实际表示同一 Entity，保留一个 Canonical Entity。

“相似”本身不能触发合并。Agent 必须区分：

- `same_as`：同一对象，可以合并。
- `related_to`：相关但不同。
- `broader_than` / `narrower_than`：上下位关系。
- 名称接近但语义不同：保持独立。

被合并的旧目录保留 Redirect Stub，避免已有链接失效。Redirect 信息写入该目录的 `meta.json`：

```json
{
  "id": "ent_09",
  "type": "redirect",
  "redirectTo": "ent_01"
}
```

Graph、搜索和内部链接解析时必须先解析 Redirect，最终只展示 Canonical Entity。

### 6.4 Agent 对 Entity 的写入

- Agent 可以创建当前文章需要的新 Entity。
- Agent 可以对本次确实涉及的 Entity 做有边界的别名或说明补充。
- 更新必须基于当前原文提供的新信息，不为了“写得更完整”而臆造。
- 不批量重写与当前文章无关的 Entity。

## 7. Agentic Indexing 工作流

### 7.1 总体流程

1. **Collect**：创建文章目录，写入 `meta.json` 与 `source.txt`，下载封面和 favicon。
2. **Inspect**：读取当前原文，识别主题、论证结构与候选 Entity。
3. **Extract Entities**：只根据当前原文创建少量高信息量 Entity，不搜索或合并已有 Entity。
4. **Search Collection**：搜索与当前文章高度相关的旧文章候选。
5. **Read Selectively**：最多读取 3–5 篇最相关旧文章的 `note.md`，可以不读取任何旧文章。
6. **Compose**：生成当前文章 `note.md`，确保以 `## 一段话总结` 和一个完整自然段开头；论文使用研究笔记框架，必要时自然加入不超过 2 个相关文章链接。
7. **Write Artifacts**：写入当前文章 `artifacts.json`，并创建或更新本次涉及的 Entity 文件。
8. **Validate**：检查元数据、Markdown、内部链接与必需文件。
9. **Commit Result**：原子替换目标文件，将 `meta.indexStatus` 更新为 `ready`，追加 Indexing Log。

### 7.2 Agent 工具

首版提供少量文件型工具，底层可以直接使用 `rg` 与 Node.js 文件 API：

- `grep(pattern, path?, glob?, options?)`：使用 `ripgrep` 搜索 Library 内文本文件。
- `read_file(path, range?)`：最多返回 800 行正文，并在结尾以纯文本提示当前行范围、总行数和继续读取所需的 `start_line`；不返回 JSON 包装。
- `write_current_note(markdown, qa_markdown)`：一次写入当前文章的 `note.md` 与 `qa.md` 草稿。
- `edit_current_note(old_text, new_text)`：通过唯一的精确文本替换修改当前文章笔记。
- `create_entity(payload)`：根据当前文章创建一个 Entity Note；首版不负责复用和合并。
- `submit_index(payload)`：提交 Entity Mention、任务摘要与最终状态。

工具是稳定接口，具体实现可调用 `rg`。Agent 不直接依赖数据库 Schema，也不要求将所有运行状态变成 Markdown。

### 7.3 运行限制

- 使用现有 BYOK、API Base 和默认模型设置。
- 通过 OpenAI-compatible Chat Completions 执行，不使用 Responses API。
- 单次 Indexing 最多 32 轮 Agent 循环；完成 `submit_index` 后立即结束，不要求跑满。
- 最多精读 3–5 篇旧文章。
- 默认不联网搜索；Collection 与当前原文是主要知识边界。
- 页面切换不取消后台任务。
- 同一文章同一时间只运行一个 Indexing Job。

### 7.4 核心 Prompt 约束

System Prompt 必须明确：

1. 当前 `source.txt` 是当前文章事实依据。
2. 必须忠实原文，不补写、推断或总结原文没有表达的内容。
3. 标题按标题翻译和理解，不能替换成该章节内容摘要。
4. 不生成 H1；每篇文章的 `note.md` 必须以 `## 一段话总结` 和一个完整自然段开头。
5. 学术论文按研究背景与动机、方法详解、实验关键数据、关键发现、亮点与洞察、局限与展望、相关工作与启发组织；只写原文明确支持的实验设置、指标、数值、消融与局限。
6. 非论文在总结之后根据原文自由组织。
7. 可以搜索旧文章，但只在确实相关且有助于理解时自然提及。
8. 不生成引用编号、论文式参考文献列表或为凑结构而写的虚假相关工作。
9. 普通 Indexing 不得修改旧文章 `note.md`。
10. 首版不搜索或合并已有 Entity；只创建原文明确支持的高信息量 Entity。
11. Entity 宁缺毋滥，不抽取平凡词或偶然提及。
12. 专业术语可保留原文，并在必要时补充目标语言解释。

## 8. 跨文章引用与反向链接

### 8.1 允许引用的情况

- 当前文章直接延伸另一篇文章讨论的问题。
- 两篇文章对同一具体问题给出明显不同的方法或结论。
- 当前文章依赖另一篇文章已经解释的模型、论文、数据集或机制。
- 另一篇文章能显著减少重复解释，并帮助用户理解当前内容。

### 8.2 不允许引用的情况

- 只是共享宽泛主题或几个相同关键词。
- 为了展示 Collection 很丰富而硬加链接。
- Agent 没有实际读取被引用文章。
- 被引用文章不能支持当前句子的表达。

### 8.3 Backlink

旧文章无需被改写。应用扫描 `note.md` 中的稳定内部链接，动态生成 `Referenced by`。当链接删除或文章被删除时，Backlink 自动更新。

## 9. 编辑器与 Markdown 往返

### 9.1 编辑器职责

- 打开文章时：读取 `note.md`，解析为 BlockNote Blocks。
- 编辑时：在内存中维护块节点和选区。
- 保存时：通过受控 Serializer 将 Blocks 写回 `note.md`。
- 打开 Entity Note 时：使用相同机制读取和编辑 `entities/<entityId>/note.md`。
- Article Note 和 Entity Note 共用一个 Knowledge Document Editor；编辑器根据文档类型解析相对路径，但不分叉两套 Markdown 实现。

### 9.2 支持范围

首版必须稳定往返：

- Paragraph
- Heading 1–3
- Ordered / unordered list
- Blockquote
- Code block
- Divider
- Inline link
- Internal article / Entity link
- Inline math `$...$`
- Block math `$$...$$`

不能直接依赖 `blocksToMarkdownLossy` 作为持久化实现。需要自定义 Serializer 和 Parser，确保公式、内部链接与受支持节点不会在保存后丢失。

Block ID 是编辑器临时状态，不写入文件，也不作为 Excerpt、Entity 或 Graph 的稳定引用。

## 10. Collection 与 Graph 行为

### 10.1 Collection

- Article Notes 列表从 `articles/*/meta.json` 与 `note.md` 聚合。
- Entity Note 通过文章中的 Entity Chip 或 Graph 节点打开，不新增独立导航 Tab；Collection 使用 Andy Matuschak Notes 式横向 Pane Stack：Article Note 与 Entity Note 按点击路径等宽向右追加，第三张及后续文档通过横向滚动浏览；从中间 Pane 打开新链接时截断其右侧旧分支，关闭 Pane 时同时关闭它右侧的分支。
- 详情页正文来自 `note.md`。
- Entity Chip 来自 `artifacts.json.entityMentions`，显示 Canonical Entity 标题。
- Source Text 对话框读取 `source.txt`。
- 删除文章时删除整个文章目录及关联媒体；不自动删除 Entity。

### 10.2 Graph

- Article 节点来自文章元数据。
- Entity 节点来自 Canonical Entity Note。
- Article–Entity 边来自 `entityMentions`。
- Article–Article 边来自 `note.md` 的内部文章链接。
- Redirect Entity 不单独显示。
- Entity 第一段作为节点详情预览。
- 删除文章或修改链接后，Graph 从文件重新推导，不维护重复边表。

### 10.3 文件监听与缓存

Main Process 维护 Library 索引缓存，并监听文件变化。外部工具修改 Markdown 后，应用应增量刷新对应文章、Entity、Backlink 和 Graph；Renderer 不在每次渲染时全量扫描磁盘。

## 11. 可靠性与失败处理

- 所有 JSON 和 Markdown 写入采用临时文件加原子替换，避免半写状态。
- `meta.indexStatus` 只在全部校验通过后变为 `ready`。
- Indexing 失败时保留 `source.txt` 与最后一个可用的 `note.md`。
- 失败信息记录在 `meta.json` 和 `indexing-log.jsonl`，UI 提供重试。
- 应用重启时，处于 `indexing` 且没有活跃 Job 的文章标记为可恢复失败，而不是让所有文章显示全局的 Indexing 提示。
- 删除文章时先二次确认，并明确会删除 Excerpts、Word Occurrences 和该文章产生的本地信息。

## 12. 非目标

首版不做：

- 旧数据库数据迁移或向后兼容。
- Embedding、向量数据库或语义检索服务。
- GraphRAG Community、自动 Claim Graph 或复杂本体系统。
- 自动生成论文式 Related Work、引文编号或参考文献管理。
- Indexing 时联网研究和补充外部事实。
- 自动批量改写所有旧文章。
- 文件级权限、沙箱或 Agent 写入授权系统。
- 将每个编辑器 Block 保存为独立数据库记录。

## 13. 验收标准

### 13.1 文件与重启

- Collect 一篇文章后会创建完整的四个文章文件。
- 应用重启后，Collection 能仅从 Library 文件恢复文章、详情、Entity、Graph 与任务状态。
- 不读取或依赖旧 `reading-artifacts.json` 和持久化 `contentNodes`。

### 13.2 文章笔记

- 所有成功 Indexing 的文章都以 `## 一段话总结` 和一个完整自然段开头，且不包含 H1。
- 所有成功 Indexing 的文章都有 `qa.md`，包含 3–6 组忠实原文的具体问题与回答。
- 编辑并保存标题、列表、引用、公式和内部链接后，重新打开内容不丢失。
- Indexing 新文章不会改变任何旧文章的 `note.md` 修改时间或内容。

### 13.3 Entity

- Agent 不会为了 Entity Resolution 预先搜索 Entity Registry。
- 自动合并与 Redirect 不属于首版验收范围。
- 已由用户编辑的 Entity Note 不被 Agent 无边界重写。
- 平凡词和偶然提及不会被大量抽取为 Entity。

### 13.4 跨文章关联

- Agent 可以使用 Collection 搜索找到相关文章。
- 默认不强制加入链接；有链接时通常不超过 2 篇，并自然出现在正文语境中。
- 被引用文章无需改写，详情页能够动态显示 Backlink。

### 13.5 任务可靠性

- 切换 Read、Collection、Explore 或关闭文章详情不会中断后台 Indexing。
- 失败任务不会留下 `ready` 状态或损坏现有文件。
- 重试同一文章不会创建重复文章；Entity 去重延后处理。

## 14. 实施顺序

### Phase 1：文件仓库

- 建立 Library 路径与文件读写服务。
- 用新文件结构替换旧文章持久化。
- 实现缓存、文件监听、原子写入与文章删除。

### Phase 2：Markdown 编辑器

- 实现 `note.md` 与 BlockNote 的 Parser / Serializer。
- 覆盖公式、内部链接和基础块类型。
- 移除 `contentNodes` 持久化。

### Phase 3：Agentic Indexing

- 接入文件搜索、读取、当前笔记写入与提交工具。
- 实现有界工具循环和后台 Job 恢复。
- 更新 Prompt，强化忠实原文、Entity 质量和克制引用。

### Phase 4：Entity 与 Graph

- 实现 Entity `meta.json + note.md` 文档；Alias 搜索、消歧和 Redirect 延后。
- Graph 改为从 Canonical Entity 与内部链接推导。
- 增加 Entity 详情编辑与动态 Backlink。

## 15. 参考方向

- Karpathy 的 LLM Wiki：借鉴不可变 Source、生成式 Markdown、全文搜索、Lint 和持续积累的文件知识库思路。
- Google Open Knowledge Format：借鉴 Markdown + YAML Frontmatter 与可链接知识对象的表达方式，不完整照搬其 Schema。
- Microsoft GraphRAG：仅借鉴 Entity 抽取、合并与来源关联思路，不在首版引入向量检索、Community 或完整 GraphRAG Pipeline。
