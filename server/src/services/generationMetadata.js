const switches = ["useProjectInstructions", "useProjectKnowledge", "useProjectMemory"];

export function validContextOptions(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(key => switches.includes(key) && typeof value[key] === "boolean"));
}

export function resolveContextOptions(project, options = {}) {
  return {
    useProjectInstructions: project.instructionsEnabled !== false &&
      Boolean(project.customInstructions?.trim()) && options.useProjectInstructions !== false,
    useProjectKnowledge: options.useProjectKnowledge !== false,
    useProjectMemory: project.memoryEnabled === true && options.useProjectMemory !== false,
  };
}

// One recorder per provider call. Stream usage frames are cumulative, including
// the final frame which may have no text. Never estimate or sum token counts.
export function generationRecorder(model, messages, context = {}, clock = () => performance.now()) {
  const start = clock();
  const elapsed = () => Math.max(0, Math.round(clock() - start));
  let first;
  let reportedModel;
  const tokens = {};
  return {
    observe(response, delta) {
      if (delta && first === undefined) first = elapsed();
      if (typeof response?.modelVersion === "string" && /^gemini-[a-z0-9._-]{1,140}$/i.test(response.modelVersion))
        reportedModel = response.modelVersion;
      const usage = response?.usageMetadata;
      for (const [field, value] of [
        ["inputTokens", usage?.promptTokenCount],
        ["outputTokens", usage?.candidatesTokenCount],
        ["totalTokens", usage?.totalTokenCount],
      ]) {
        if (Number.isSafeInteger(value) && value >= 0) tokens[field] = value;
      }
    },
    finish() {
      const truncated = Boolean(context.contextTruncated || context.messages?.length > messages.length);
      return {
        model: reportedModel || model, generatedAt: new Date(), durationMs: elapsed(),
        ...(first !== undefined && { timeToFirstTokenMs: first }),
        ...tokens,
        conversationMessageCount: Math.max(0, messages.length - 1),
        projectInstructionsApplied: Boolean(context.projectInstructions?.trim()),
        documentPassageCount: context.knowledge?.length || 0,
        memoryPassageCount: context.memory?.length || 0,
        attachmentCount: context.attachments?.length || 0,
        ...(context.contextOptions && { contextOptions: context.contextOptions }),
        // Only the browser knows which earlier guest turns it omitted.
        ...((!context.guest || truncated) && { contextTruncated: truncated }),
      };
    },
  };
}
