# Context Lens

Open the layers button in the toolbar of a completed assistant response.
The dialog describes that response version. The overview stays historical
when project settings change. The regeneration controls use current settings.
Opening the dialog never calls Gemini.

## What is recorded

Message.generationMetadata is an optional embedded object with no new index
or migration. Each completed generation records its own measurements.
Retries of an already completed request return the saved version. A stopped
or failed stream does not receive completed generation metadata. Older answers
remain readable and show that historical measurements are unavailable.

- model uses the provider-reported Gemini version when present and otherwise
  the configured request model. generatedAt is server completion time.
- durationMs measures the provider request through completion with a monotonic
  clock. It excludes project retrieval and database persistence.
- timeToFirstTokenMs measures the first nonempty streamed text chunk arriving
  at the server. This is not browser rendering time or a provider-internal
  token timestamp. Nonstreamed replies omit it.
- inputTokens, outputTokens and totalTokens come independently from Gemini
  promptTokenCount, candidatesTokenCount and totalTokenCount. The last valid
  value for each is used, including usage-only frames. Nothing is estimated.
- conversationMessageCount counts prior provider messages after selection
  and limits. It excludes the current request. attachmentCount counts files
  supplied on this request.
- projectInstructionsApplied indicates that instructions were supplied.
  documentPassageCount and memoryPassageCount count the evidence parts sent.
  contextOptions stores the effective project switches for the request.
  An enabled retrieval service can return zero matches.
- contextTruncated records known history or combined evidence budget cuts.
  Retrieval is already bounded. This flag does not imply an exhaustive search.

The application reuses sources and memorySources on the response. New file
references include chunkIndex for exact passage navigation. Earlier references
can open the file's initial preview when no chunk index was recorded. The app
does not have verified statement-level citation data. Supplying evidence does
not prove it affected a particular claim. No model reasoning, confidence
scores, system text, raw attachment data or passage copies are stored in the
metadata object.

## API and regeneration

GET /api/conversations/:id/context-options verifies ownership and returns the
current project ID, applicable settings and ready file key/ID mappings. It
does not return instructions or file bodies. Availability is checked separately
from the historical overview. Removed files and inaccessible or moved source
conversations cannot be opened through the panel.

POST /api/ai/chat/stream accepts contextOptions only for authenticated
regeneration. The existing request ID, conversation ID, parent message ID
and selected response fields retain their normal meaning.

```json
{
  "action": "regenerate",
  "conversationId": "aaaaaaaaaaaaaaaaaaaaaaaa",
  "parentMessageId": "bbbbbbbbbbbbbbbbbbbbbbbb",
  "requestId": "1d9e26db-a2d5-48c7-8abc-58b8a5e8bc13",
  "contextOptions": {
    "useProjectInstructions": true,
    "useProjectKnowledge": true,
    "useProjectMemory": false
  }
}
```

Only the three boolean switches are accepted. Omitted switches inherit saved
policy. The server resolves the owned conversation's current project, ignores
unavailable sources and skips disabled retrieval services. History selection
and platform rules remain in effect. The new answer uses the existing version
limit. It cannot overwrite prior answers or change saved project preferences.
File attachment bytes expire after the request. Reattach them in a new turn.

Authenticated answers expose metadata on the saved assistant message. Guest
replies include temporary generationMetadata in the response or completed
stream event. The browser accounts for guest history trimmed before transmission.
Guest context is never saved by this feature. Ordinary exports and public
shares omit generation metadata. Existing authentication, origin checks and
AI rate limits still apply.

## Phase 4.2 files

Created

- server/src/services/generationMetadata.js
- server/tests/generationMetadata.test.js
- client/src/components/chat/ContextLens.jsx
- client/src/components/chat/contextLens.css
- docs/CONTEXT_LENS.md

Updated

- server/src/models/Message.js
- server/src/services/conversation.service.js
- server/src/services/gemini.service.js
- server/src/services/knowledge/retrieval.js
- server/src/middleware/ai.validation.middleware.js
- server/src/controllers/ai.controller.js
- server/src/routes/ai.routes.js
- server/src/routes/conversation.routes.js
- server/tests/ai.routes.test.js
- server/tests/conversation.routes.test.js
- server/tests/conversation.service.test.js
- server/tests/gemini.service.test.js
- client/src/pages/DashboardPage.jsx
- client/src/components/chat/ProjectSources.jsx
- client/src/components/chat/MemorySources.jsx
- client/tests/exportChat.test.js
- client/tests/sidebarDrag.browser.test.js
