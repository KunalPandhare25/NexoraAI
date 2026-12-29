# Phase 3.5 project memory

Open a project and choose **Memory**. Enable retrieval, check the chats that may
supply context and save. Changes apply to subsequent requests. The chat menu
can also exclude or include an individual source. Exclusion follows the chat
when it moves. The destination controls whether its chats can use memory.

## Storage and privacy

Existing records need no backfill. Project.memoryEnabled and
Conversation.excludedFromProjectMemory default to false. Message.memorySources
is optional and contains up to five historical citations with the project,
conversation and message IDs, original title, role, timestamp and a matching
excerpt of up to 220 characters. These stay with the original answer even when
a source becomes unavailable. Deleting a source removes it from future retrieval.
No summaries, cached passages, new collections or secondary indexes are created.
There is no separate derived memory store to clear. Disabling memory preserves
the original chats and previously generated answers.

References are private. Share snapshots and ordinary exports omit memory
metadata. Review the visible answer before sharing because it may quote or
paraphrase project information. The source list records evidence supplied to
Gemini and cannot establish which evidence influenced its answer.

## Authenticated API

All paths use the existing project router with authentication, origin checks,
rate limits and private no-store responses.

| Method and path | Behavior |
| --- | --- |
| GET /api/projects/:id | Returns project.memoryEnabled with private settings |
| GET /api/projects/:id/conversations | Pages through chats with excludedFromProjectMemory |
| PATCH /api/projects/:id/memory | Atomically changes the toggle, exclusions or both |
| POST /api/projects/:id/memory/status | Checks up to five conversationId and messageId pairs in references. Returns available message IDs |

Example PATCH body

```json
{
  "memoryEnabled": true,
  "changes": [{ "id": "aaaaaaaaaaaaaaaaaaaaaaaa", "excluded": true }]
}
```

Either field may be omitted. Changes must use distinct chat IDs belonging to the
owner and project. Up to 100 chats may be changed per save. The client checks
availability when expanding references and again before opening a search target.

## Retrieval and limits

The turn builder verifies the owner and rereads project preferences. Empty
queries bypass memory. Documents and memory share 12,400 characters of
serialized evidence, with files first. History and request use the existing
12,000-character limit, and project preferences allow 4,000 characters.
System instructions, formatting and attachment data are separate.

The memory service queries recent active chats via existing project and message
indexes. It excludes the current chat and checks for forks and multiple response
versions across candidate histories. Since selections are client-local, it
conservatively omits the entire ambiguous conversation. Only completed user
and assistant text is ranked by distinct matching query terms and recency.
Matching windows are deduplicated and source eligibility and project opt-in
are rechecked. Database execution timeouts return no memory for that request.
Retrieved text is untrusted JSON in the final user turn, after document passages
and before the current request. The injected memorySearch function returns
text and source pairs so ranking can change independently of Gemini.

| Server setting | Default | Maximum |
| --- | ---: | ---: |
| PROJECT_MEMORY_CHATS | 32 | 32 |
| PROJECT_MEMORY_CANDIDATES | 160 | 160 |
| PROJECT_MEMORY_TIMEOUT_MS | 900 | 2000 |
| PROJECT_MEMORY_RESULTS | 5 | 5 |
| PROJECT_MEMORY_CHARS | 6000 | 6000 |

Values are positive integers. The search window can miss old messages and
paraphrases. No global memory, autonomous summaries or vector service is used.

## Implementation files

- Server models under server/src/models include Project.js, Conversation.js and Message.js.
- Server configuration and routes use config/knowledge.js and routes/project.routes.js.
- Server services include project.service.js, projectMemory.js, conversation.service.js and gemini.service.js.
- Client pages include ProjectPage.jsx and DashboardPage.jsx.
- Client components include projects/MemoryDialog.jsx, projects/projects.css, layout/AppShell.jsx and chat/MemorySources.jsx.
- Server tests include projects.test.js, projectMemory.test.js and conversation.service.test.js.
- Client tests include exportChat.test.js and sidebarDrag.browser.test.js.
