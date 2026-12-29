# MongoDB data model

[Architecture](system-architecture.md) · [Model definitions](../../server/src/models) · [Live verification](../testing/integration-report.md)

The verified target was MongoDB 8.0.17 in a single-member replica set. Use a transaction-capable replica set or compatible sharded cluster. Validate multi-document transactions, aggregation facets, date grouping, pipeline lookups and hinted indexes on the target deployment. No lower server version or Atlas configuration is certified here.

## Collections

| Mongoose model | Collection | Responsibility | Schema fields excluding automatic IDs and timestamps |
| --- | --- | --- | --- |
| [SecurityEvent](../../server/src/models/SecurityEvent.js) | securityevents | Categorized security observations | createdAt, type, category, severity, outcome, description, account, route, correlation, source, count, minutes |
| [AdminAction](../../server/src/models/AdminAction.js) | adminactions | Transactional operator history | actor, target, action, reason, createdAt |
| [RefreshSession](../../server/src/models/RefreshSession.js) | refreshsessions | Rotating session family | userId, sessionVersion, familyId, tokenHash, csrfTokenHash, expiresAt, revokedAt, replacedBy |
| [Bookmark](../../server/src/models/Bookmark.js) | bookmarks | Private saved message and note | userId, conversationId, messageId, note |
| [SharedConversation](../../server/src/models/SharedConversation.js) | sharedconversations | Frozen public transcript | userId, conversationId, tokenHash, title, messageSnapshot, createdAt, expiresAt, revokedAt, viewCount |
| [Conversation](../../server/src/models/Conversation.js) | conversations | Chat owner, folder and ordering | excludedFromProjectMemory, projectId, userId, title, titleSource, isPinned, pinnedAt, archivedAt, isArchived, lastMessageAt, guestImportId |
| [Message](../../server/src/models/Message.js) | messages | Turn, branch or response version | conversationId, role, generationMetadata, memorySources, sources, attachments, generationId, branchId, isBranchRoot, parentMessageId, versionGroupId, version, content, selectedReference, feedback, status |
| [Project](../../server/src/models/Project.js) | projects | Workspace and context policy | userId, name, nameKey, description, memoryEnabled, customInstructions, instructionsEnabled, icon, color |
| [ProjectChunk](../../server/src/models/ProjectChunk.js) | projectchunks | Searchable text and source location | userId, projectId, fileId, chunkIndex, content, terms, pageNumber, section, line, offset, overlap |
| [ProjectFile](../../server/src/models/ProjectFile.js) | projectfiles | File lifecycle and duplicate check | userId, projectId, originalName, mimeType, size, checksum, sourceKey, status, chunkCount, errorMessage |
| [ConversationInsight](../../server/src/models/ConversationInsight.js) | conversationinsights | Saved analysis, progress and lease | userId, conversationId, summary, keyTopics, keyDecisions, actionItems, unresolvedQuestions, importantInformation, sourceSnapshotHash, model, generatedAt, branchId, selectedVersions, lease, leaseUntil |
| [SystemSample](../../server/src/models/SystemMetrics.js) | systemsamples | One process interval | run, time, intervalMs, cpuPercent, rss, heapUsed, heapTotal, heapPercent, loopP95Ms, pingMs, requests, completed, cancelled, 1xx, 2xx, 3xx, 4xx, 5xx, serverErrorRate, clientErrorRate, averageMs, medianMs, p95Ms, streamAverageMs, streamMedianMs, streamP95Ms, streamCompleted, normalCompleted |
| [SystemIncident](../../server/src/models/SystemMetrics.js) | systemincidents | Observed service degradation | run, service, startedAt, recoveredAt, severity, category |
| [AIUsageEvent](../../server/src/models/AIUsageEvent.js) | aiusageevents | One measured attempt | requestKey, userId, audience, provider, model, purpose, status, errorCategory, startedAt, completedAt, durationMs, firstTextMs, inputTokens, outputTokens, totalTokens, instructions, knowledge, memory |
| [User](../../server/src/models/User.js) | users | Authentication and authorization | fullName, email, passwordHash, role, isActive, sessionVersion, lastLogin |

## Ownership and references

```mermaid
erDiagram
  User ||--o{ RefreshSession : owns
  User ||--o{ Conversation : owns
  User ||--o{ Project : owns
  Project o|--o{ Conversation : groups
  Conversation ||--o{ Message : contains
  User ||--o{ Bookmark : saves
  Message ||--o{ Bookmark : referenced
  Conversation ||--o{ SharedConversation : snapshots
  Conversation ||--o| ConversationInsight : summarizes
  Project ||--o{ ProjectFile : contains
  ProjectFile ||--o{ ProjectChunk : yields
  User o|--o{ AIUsageEvent : generates
  User o|--o{ SecurityEvent : concerns
  User ||--o{ AdminAction : targeted
  User o|--o{ AdminAction : acts
```

Lines show logical ObjectId references. MongoDB does not enforce relational foreign keys. Messages inherit ownership through the conversation. Services check userId on direct resources, including files, chunks, bookmarks, shares and Insights. A project reference is optional. Message parent IDs, branch roots and version groups represent the visible path. Shares embed a snapshot. Removing a conversation also removes its shares. System samples and incidents correlate by process run and time independently of users.

## Index inventory

64 schema-declared secondary indexes were checked locally, excluding MongoDB's automatic _id indexes. Each line preserves key order. A minus sign denotes descending order. TTL numbers are seconds for the reviewed configuration. Partial expressions scope uniqueness to matching documents.

### securityevents

- `createdAt` TTL 7776000
- `type, -createdAt`
- `category, -createdAt`
- `severity, -createdAt`
- `account, -createdAt`

### adminactions

- `-createdAt`
- `actor, -createdAt`
- `target, -createdAt`
- `action, -createdAt`

### refreshsessions

- `userId`
- `familyId`
- `tokenHash` **unique**
- `expiresAt` TTL 0
- `userId, familyId, revokedAt`

### bookmarks

- `createdAt`
- `userId, messageId` **unique**
- `userId, -createdAt, -_id`
- `conversationId, userId`

### sharedconversations

- `tokenHash` **unique**
- `createdAt`
- `userId, -createdAt, -_id`
- `conversationId, userId`
- `expiresAt`

### conversations

- `createdAt`
- `userId, projectId, isArchived, -lastMessageAt, -_id`
- `userId, projectId, isArchived, -isPinned, -pinnedAt, -lastMessageAt, -updatedAt, -_id`
- `userId, projectId, isArchived, -archivedAt, -_id`
- `userId, isArchived, -isPinned, -pinnedAt, -lastMessageAt, -updatedAt, -_id`
- `userId, -updatedAt, -_id`
- `userId, isArchived, -updatedAt, -_id`
- `userId, isArchived, isPinned, -updatedAt, -_id`
- `userId, isArchived, -archivedAt, -_id`
- `userId, isArchived, title`
- `userId, guestImportId` **unique** for `{"guestImportId":{"$type":"string"}}`

### messages

- `createdAt, role, status`
- `conversationId, createdAt, _id`
- `conversationId, generationId, role` **unique** for `{"generationId":{"$type":"string"}}`
- `conversationId, versionGroupId, version` **unique** for `{"versionGroupId":{"$type":"objectId"},"version":{"$type":"number"}}`
- `conversationId, branchId` **unique** for `{"isBranchRoot":true}`

### projects

- `createdAt`
- `userId, nameKey` **unique**
- `userId, -createdAt, -_id`

### projectchunks

- `userId, projectId, fileId, chunkIndex` **unique**
- `userId, projectId, terms`

### projectfiles

- `createdAt`
- `userId, projectId, checksum` **unique**
- `userId, projectId, -createdAt, -_id`
- `userId, sourceKey`

### conversationinsights

- `userId, conversationId` **unique**

### systemsamples

- `run, -time` **unique**
- `time` TTL 604800

### systemincidents

- `run, -startedAt, service` **unique**
- `startedAt` TTL 604800

### aiusageevents

- `requestKey` **unique**
- `startedAt` TTL 15552000
- `model, startedAt`
- `purpose, startedAt`
- `status, startedAt`
- `audience, startedAt`

### users

- `email` **unique**
- `createdAt, isActive`
- `-createdAt, -_id`
- `fullName, _id`
- `-lastLogin, -_id`

## Transactions and retention

- Deleting a project detaches its conversations and removes project file data. Conversation deletion clears dependent history, saved items, snapshots and analysis. Movement validates the destination and supports a previous-project precondition.
- File publication checks the processing record and commits chunks with status changes. File deletion removes its chunks. Historical source identifiers may remain on messages even when retrieval is no longer available.
- Suspension and session revocation increment the account session version and revoke refresh records. Administrative status changes and promotion record the action in the same transaction. Refresh rotation uses a separate conditional update and replay handling.
- Refresh sessions expire at expiresAt. Default security-event retention is 90 days, AI usage 180 days and system samples/incidents seven days. TTL cleanup is asynchronous. Report code also applies applicable read cutoffs. Share expiry is checked during reads and its date index is ordinary. AdminAction has no TTL. See [security retention](../admin/security-audit.md).
