# Nexora Insights

Open a conversation and select **Insights** in the header. Choose **Generate
Insights** to analyze the selected branch and response versions. The panel
appears beside the conversation on wide screens and uses the shared modal at
1050 pixels or less. It shows the summary and populated categories, plus links
to the original messages. A source may become unavailable after deletion.

Tasks support pending, completed and dismissed states. Dismissed tasks remain
in All, can be restored and are excluded from the progress denominator. No
action is executed. The copy button copies the summary. Markdown, plain text
and JSON downloads include task status and omit source IDs and provider fields.
Review generated text and exported files before sharing.

## Persistent API

The common prefix is `/api/conversations/:id/insights`. All methods require
authentication and ownership. They use the existing trusted-origin checks,
API limiter and private no-store responses.

| Method | Path relative to prefix | Behavior |
| --- | --- | --- |
| POST | / | Generate or regenerate using the selected history |
| GET | / | Return data.insight, or null when no analysis exists |
| PATCH | /items/:itemId | Set status to pending, completed or dismissed |
| DELETE | / | Delete only the analysis and its checklist |

POST accepts an empty object for the original branch and default versions,
or a branchId and selectedVersions mapping prompt IDs to assistant IDs. GET
accepts the same selection as a JSON-encoded selection query parameter to
compare against the current UI. Without this parameter it uses the stored
selection. PATCH accepts only a status field. An active generation can return
409. Oversized history returns 413. Provider or validation failure returns 502.

## Analysis and freshness

The server queries a bounded projection of the owned history, orders turns,
selects the branch and versions with shared chat helpers and sends only
completed user and assistant text with local sequence numbers. Instructions,
attachment bytes, project files, project memory, notes and infrastructure
metadata are excluded. Attachment-only messages supply no text for analysis.
A SHA-256 digest covers the selected message IDs, roles and original text.
A different digest shows the outdated notice. Only a manual request calls Gemini.

Gemini uses the existing configured model, request timeout and AI limits with
a separate system prompt and JSON response schema. Server validation rejects
malformed fields, excessive output, invalid priorities, unknown citations and
decisions or tasks without user evidence. The service maps numbered sources
back to message IDs. A valid reference establishes membership in the selected
history. It cannot prove the model interpreted the cited text correctly.

| Environment setting | Default | Ceiling |
| --- | ---: | ---: |
| INSIGHT_MAX_MESSAGES | 500 | 1500 |
| INSIGHT_INPUT_CHARS | 48000 | 200000 |
| INSIGHT_OUTPUT_CHARS | 20000 | 60000 |
| INSIGHT_OUTPUT_TOKENS | 4096 | 8192 |

The row limit applies before branch filtering. The input character limit
applies to serialized selected evidence. Up to 150 explicit version choices
are accepted. Each generated list is limited to 12 entries with at most five
sources per cited item. Oversized chats are rejected to avoid silently
analyzing partial history.

## Storage and lifecycle

ConversationInsight has one unique compound index on userId and conversationId.
It stores the six output fields, generatedAt, model, sourceSnapshotHash,
branch and version selection, timestamps and a short-lived generation lease.
Acquisition runs in a MongoDB transaction serialized with permanent deletion.
The model request runs outside the transaction. A three-minute lease expires
after an interrupted generation. Only its holder can publish the result.
Failed attempts leave previous insights intact.

Action items have MongoDB subdocument IDs, title, description, priority,
sourceMessageIds, status, completedAt and manual progress flags. Regeneration
matches a normalized title and identical source set. Unmatched manually
updated tasks remain visible as retained items. More than 100 combined tasks
blocks regeneration to preserve saved work. Archive and project moves do not
change ownership or delete insights. Permanent conversation deletion removes
its insight record within the existing transaction. Public shares omit insights.

## Guests

POST /api/ai/guest/insights uses guest AI validation, guest and global quotas,
and no database storage. Up to nine recent text messages and one final user
request fit within the guest ten-message, 8000-byte context limit. The final
request is excluded from evidence. Guest tasks and citations exist only in the
open panel. Closing it clears them.

## Files

Created

- server/src/models/ConversationInsight.js
- server/src/routes/insight.routes.js
- server/src/services/insightAnalysis.js
- server/src/services/insight.service.js
- server/tests/insights.test.js
- client/src/components/chat/InsightsPanel.jsx
- client/src/components/chat/insights.css
- client/src/services/insightExport.js
- client/tests/insightExport.test.js
- docs/NEXORA_INSIGHTS.md

Updated

- server/src/app.js
- server/src/routes/ai.routes.js
- server/src/services/gemini.service.js
- server/src/services/conversation.service.js
- server/tests/conversation.service.test.js
- client/src/components/layout/AppShell.jsx
- client/src/pages/DashboardPage.jsx
- client/tests/sidebarDrag.browser.test.js
