# From a question to a saved answer

[System](system-architecture.md) · [HTTP event contract](../api/README.md#generation-and-streaming) · [Gemini service](../../server/src/services/gemini.service.js)

## Generation workflow

```mermaid
flowchart TD
  Q[Question or attachment] --> V[Validate route input and limits]
  V --> G[Guest history supplied by browser]
  V --> A[Authenticated owner and request ID]
  A --> T[Resolve saved turn and branch]
  T --> R[Completed replay]
  T --> P[Resolve permitted project context]
  G --> N[Normalize bounded message window]
  P --> N
  N --> M[Gemini request]
  M --> J[JSON reply or SSE deltas]
  J --> S[Finalize saved turn when authenticated]
  J --> B[Guest browser state]
  M --> U[Usage recorder]
```

The server reads GEMINI_API_KEY and GEMINI_MODEL. A guest supplies user and assistant messages ending with the new question. A signed-in turn resolves the conversation against the account, uses a request UUID for retries and can replay a completed answer. Editing creates a branch linked to an earlier user message. Regeneration adds an assistant version in the same group. Selected response IDs disambiguate earlier turns. [Shared history functions](../../shared/chatHistory.mjs) also govern export and snapshot selection.

Normal chat uses at most ten normalized context messages and 12,000 history characters. Guest HTTP input has its own 8,000-byte budget. A selected quote is separate untrusted reference text, capped at 2,000 characters. Instructions and retrieval have separate budgets. Normal provider output is capped at 512 tokens. JSON clients wait for a reply. Streaming clients append deltas and handle completion, failure or cancellation. Disconnects and deadlines can leave partial text with a non-complete status.

## Attachments and persistent project knowledge

Use the composer paperclip or drop files, review previews and remove unwanted files before sending. File-only turns ask for acknowledgement and a follow-up question. For example, attach two synthetic PDFs and ask which delivery dates changed. Stop cancels generation. Reattach a file for another analysis. Enlarged local image previews are temporary.

Chat attachments are sent inline to Gemini for the current question. Saved user messages retain validated name, type and size. Guest imports omit attachments. The server releases in-memory buffers. Filenames, content and quoted excerpts may reach the provider or appear in generated text. [Chat formats](../../shared/attachments.mjs) include PDF, common images, UTF-8 text and code. Project files instead create searchable text records.

For example, attach two PDFs and ask which delivery dates changed, or attach source files and ask how a function handles errors. Use only material you are permitted to send. Signature checks cannot guarantee safety. The application does not upload attachments to an object store or the Gemini Files API. New messages can include files alongside a selected quote or a branch follow-up. For an upload retry or revision, reattach the originals in a new message. Let the browser set the multipart boundary and Content-Length. Chunked uploads are rejected.

| Server setting | Chat attachment default and ceiling |
| --- | ---: |
| UPLOAD_MAX_FILES | 3 |
| UPLOAD_FILE_BYTES | 5,242,880 |
| UPLOAD_TOTAL_BYTES | 10,485,760 |

These values can be lowered independently of project file settings. Provider quotas and model input limits still apply.

```mermaid
flowchart LR
  F[Owned upload] --> C[Validate format, size and checksum]
  C --> E[Extract in disposable child]
  E --> N[Normalize text and track locations]
  N --> K[Split overlapping chunks]
  K --> DB[(Project files and chunks)]
  Q[Question terms] --> L[Owner and project filter]
  DB --> L
  L --> R[Rank matching ready passages]
  R --> D[Remove overlap and clip to budget]
  D --> G[Untrusted JSON evidence for Gemini]
  D --> S[Source metadata for message]
```

The [extractor](../../server/src/services/knowledge/extract.js) reads PDF text, DOCX XML and supported text formats. It has no OCR fallback. Default file limits are 20 per project and 10 MiB each. The child has restricted file reads and a 20-second watchdog. Extraction normalizes line endings and NFC text. Chunking prefers paragraph, line, sentence and word boundaries. Defaults are 1,600 characters with 120 overlap, 600,000 extracted characters and 500 chunks per document. Publication and deletion use transactions.

[Lexical ranking](../../server/src/services/knowledge/retrieval.js) lowercases NFKC terms, removes common stop words and considers up to 16 distinct query terms and 96 candidate chunks. Passage score is ten times coverage plus frequency capped at nine. The service trims overlapping ranges, discards duplicates, checks that clipped passages still match and emits up to four within a 6,400-character serialized budget. The UI can follow a source key and chunk index with excerpt and available page, section or line hints. Deletion can leave historical references marked unavailable.

## Cross-conversation retrieval

```mermaid
flowchart TD
  A[Owned project and current chat] --> B{Memory enabled and requested?}
  B -->|No| Z[No memory context]
  B -->|Yes| C[Other eligible chats in project]
  C --> D[Exclude archived, opted-out and ambiguous histories]
  D --> E[Rank complete messages by coverage and recency]
  E --> F[Deduplicate and bound JSON evidence]
  F --> H{Ownership and eligibility still valid?}
  H -->|Yes| M[Passages and source message IDs]
  H -->|No| Z
```

[Memory](../../server/src/services/projectMemory.js) defaults off. Retrieval considers up to 32 chats and 160 candidates. Branches and multiple versions can make the selected history ambiguous. The service rechecks project opt-in and chat membership before returning at most five results within 6,000 characters. Timing out can yield no evidence. Both knowledge and memory use lexical matching. Neither stores vector embeddings. Synonyms, paraphrases and material beyond the scan bounds may be missed.

## Context Lens and Insights

```mermaid
flowchart LR
  A[Start generation recorder] --> B[Observe chunks or final response]
  B --> C[Capture first text and available usage]
  C --> D[Finalize duration and context counts]
  D --> E[Message metadata or guest result]
  E --> F[Context Lens]
  D --> H[Scrubbed AI usage event]
  H --> I[AI reports and passive health check]
```

[Context Lens](../CONTEXT_LENS.md) combines measured duration, first-text timing when available, configured or reported model identity, provider token counts and applied context flags. Usage frames are cumulative. Missing counts stay unknown. The administration event uses a hashed request key and categorical fields. The application does not estimate missing tokens. Selective regeneration can suppress instructions, knowledge or memory for the new version. Previous turns may still contain facts from excluded sources.

[Insights](../NEXORA_INSIGHTS.md) analyzes selected history separately. Snapshot construction filters unsuitable content. The service validates structured results and references, reconciles task progress, and uses a saved snapshot hash to indicate stale analysis. Guest analysis is temporary. The saved path checks ownership before and after generation. See [project memory](../PROJECT_MEMORY.md) and [search](../PROJECT_SEARCH.md) for related controls.

Model output can be incorrect or influenced by untrusted passages. Authorization and resource selection remain server responsibilities.
