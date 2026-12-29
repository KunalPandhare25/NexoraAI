# Advanced project search

Use **Search project** in a workspace or press Ctrl+K (Cmd+K on macOS).
The shared search dialog defaults to the open project. Select **All
conversations** to return to global chat search. The workspace title filter
remains available for narrowing the current list. Arrow keys move through
matches. Enter opens a result and Escape closes the dialog.

Project search is manual. Neither disabling memory nor excluding a conversation
from AI retrieval removes it from its owner's search. No search is sent to Gemini.

## HTTP API

POST /api/projects/:id/search takes a JSON body. Only q is required.

```json
{
  "q": "authentication",
  "type": "all",
  "filter": "all",
  "sort": "relevance",
  "from": "2026-01-01",
  "to": "2026-12-31",
  "page": 1,
  "limit": 20
}
```

| Option | Accepted values |
| --- | --- |
| q | Nonblank literal text, up to 100 characters |
| type | all, conversations, messages, files, knowledge, bookmarks |
| filter | all, active, archived, pinned. Applies to chats, messages and bookmarks |
| sort | relevance or recent |
| from and to | Optional inclusive UTC dates in YYYY-MM-DD format |
| page and limit | Integers from 1 to 200 and 1 to 20 respectively |

Dates refer to conversation updates, message creation, file upload (including
document passages) or bookmark creation. Results include type, ID, title,
preview, date, score and applicable conversation, message or file references.
Document hits include chunkIndex and available page, section or line details.
Bookmark hits include the owner's note. The data envelope contains results,
category counts, pagination and truncated. Counts cover the top 200 hits.

GET /api/projects/:id/files/:fileId?chunkIndex=7 fetches one authorized passage
by its zero-based position. Omit chunkIndex for the existing file details and
opening preview. The UI renders text and marks with React, including untrusted
file names and personal notes.

## Execution and limits

The existing authenticated project router applies private no-store responses,
origin checks and API rate limits. Search validates the project and owner before
reading candidate content. Text is matched case-insensitively as one literal
string. Exact matches rank above prefixes, followed by substrings. Frequency,
recency and ID break ties. The recent sort uses date and ID alone.

Existing compound indexes bound project reads to 90 active and 90 archived
chats, 1,000 recent messages across those chats, 400 bookmark candidates and
20 files. The service batches older bookmarked message lookups and checks
message membership. Document matching uses an escaped literal over ready file
IDs in the owner/project/file/chunk index and takes up to 400 matching chunks.
No new database fields, indexes or services are required.

Queries share a 3.5-second MongoDB execution budget. The UI debounces input by
300 ms, aborts superseded requests and displays a coverage notice when a window
overflows. Older content and paraphrases can be missed. Pages are computed
from current records, so intervening edits may change ordering.

## Phase 3.6 files

New files

- server/src/services/projectSearch.js
- server/tests/projectSearch.test.js
- client/src/components/chat/Highlight.jsx
- client/src/components/chat/ProjectMatches.jsx
- docs/PROJECT_SEARCH.md

Updated files

- shared/chatSearch.mjs
- server/src/routes/project.routes.js
- server/src/routes/projectFiles.routes.js
- server/src/services/project.service.js
- server/src/services/projectFiles.service.js
- server/tests/projects.test.js
- client/src/components/chat/ChatSearch.jsx
- client/src/components/chat/chatSearch.css
- client/src/components/layout/AppShell.jsx
- client/src/components/projects/ProjectFiles.jsx
- client/src/components/projects/projects.css
- client/src/pages/ProjectPage.jsx
- client/tests/sidebarDrag.browser.test.js
