export const getConversationBranchIds = (messages) =>
  [...new Set(messages.map(({ branchId }) => branchId).filter(Boolean))];

export const getMessagesForBranch = (messages, branchId, visited = new Set()) => {
  if (!branchId) return messages.filter(({ branchId: id }) => !id);
  if (visited.has(branchId)) return [];

  const nextVisited = new Set(visited).add(branchId);
  const branchMessages = messages.filter(
    (message) => message.branchId === branchId,
  );
  const branchRoot = branchMessages.find(
    (message) => message.role === "user" && message.parentMessageId,
  );
  if (!branchRoot) return branchMessages;

  const parent = messages.find(
    ({ id }) => id === branchRoot.parentMessageId,
  );
  if (!parent) return branchMessages;

  const parentPath = getMessagesForBranch(
    messages,
    parent.branchId || null,
    nextVisited,
  );
  const parentIndex = parentPath.findIndex(({ id }) => id === parent.id);
  return [
    ...(parentIndex < 0 ? [] : parentPath.slice(0, parentIndex)),
    ...branchMessages,
  ];
};

export const getResponseVersions = (message, messages) => {
  if (message.role !== "assistant" || !message.versionGroupId) {
    return [message];
  }
  return messages
    .filter(
      (candidate) =>
        candidate.role === "assistant" &&
        candidate.versionGroupId === message.versionGroupId,
    )
    .sort((left, right) => (left.version || 0) - (right.version || 0));
};

export const getMessagesWithSelectedVersions = (
  messages,
  selectedVersions = {},
) => {
  const groups = new Map();
  for (const message of messages) {
    if (message.role !== "assistant" || !message.versionGroupId) continue;
    const versions = groups.get(message.versionGroupId) || [];
    versions.push(message);
    groups.set(message.versionGroupId, versions);
  }

  const selectedIds = new Map();
  for (const [groupId, versions] of groups) {
    const selected = versions.find(
      ({ id }) => id === selectedVersions[groupId],
    );
    selectedIds.set(groupId, (selected || versions[versions.length - 1]).id);
  }

  return orderTurns(messages).filter(
    (message) =>
      !message.versionGroupId ||
      message.role !== "assistant" ||
      selectedIds.get(message.versionGroupId) === message.id,
  );
};

// Regenerated answers are stored at creation time but belong beside their prompt.
export function orderTurns(messages) {
  const prompts = new Map(messages.filter(m => m.role === "user").map(m => [m.id, m]));
  const replies = new Map();
  const remaining = [];
  for (const message of messages) {
    const prompt = prompts.get(message.versionGroupId);
    if (message.role === "assistant" && prompt && prompt.branchId === message.branchId) {
      if (!replies.has(prompt)) replies.set(prompt, []);
      replies.get(prompt).push(message);
    } else {
      remaining.push(message);
    }
  }
  return remaining.flatMap(message => [message, ...(replies.get(message) || [])]);
}
