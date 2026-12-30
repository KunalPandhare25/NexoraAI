import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import ConversationInsight from "../models/ConversationInsight.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import { runMongoTransaction } from "./conversation.service.js";
import gemini from "./gemini.service.js";
import { analyzeSnapshot, bounds, InsightError, parseAnalysis, selection, validId } from "./insightAnalysis.js";

const missing = () => new InsightError(404, "Conversation or insight unavailable.");
const busy = () => new InsightError(409, "Insights are being generated. Try again shortly.");
const key = task => JSON.stringify([task.title.toLowerCase().replace(/\s+/g, " ").trim(),
  task.sourceMessageIds.map(String).sort()]);

export function reconcileTasks(previous, incoming) {
  const old = new Map(previous.map(item => [key(item), item]));
  const unique = new Map(incoming.map(item => [key(item), item]));
  const tasks = [];
  for (const [identity, item] of unique) {
    const match = old.get(identity);
    old.delete(identity);
    tasks.push({ ...item, _id: match?._id || new mongoose.Types.ObjectId(),
      status: match?.status || "pending", completedAt: match?.completedAt || null,
      manuallyUpdated: Boolean(match?.manuallyUpdated), retained: false });
  }
  for (const item of old.values()) {
    if (item.manuallyUpdated) tasks.push({ ...item, retained: true });
  }
  if (tasks.length > 100) throw new InsightError(409, "Too many retained tasks. Your saved progress is unchanged.");
  return tasks;
}

function present(record, outdated, available) {
  const { summary, keyTopics, unresolvedQuestions, generatedAt } = record;
  const refs = item => item.sourceMessageIds.map(String).filter(id => available.has(id));
  const entry = item => ({ text: item.text, sourceMessageIds: refs(item) });
  return { summary, keyTopics, unresolvedQuestions, generatedAt, outdated,
    keyDecisions: record.keyDecisions.map(entry),
    importantInformation: record.importantInformation.map(entry),
    actionItems: record.actionItems.map(item => ({
      id: String(item._id), title: item.title, description: item.description,
      priority: item.priority, status: item.status, completedAt: item.completedAt,
      retained: Boolean(item.retained), sourceMessageIds: refs(item),
    })) };
}

export function createInsightService({
  Chats = Conversation, Messages = Message, Insights = ConversationInsight,
  ai = gemini, transaction = runMongoTransaction,
} = {}) {
  async function authorize(userId, conversationId) {
    if (!validId(conversationId)) throw new InsightError(400, "Invalid conversation.");
    if (!await Chats.exists({ userId, _id: conversationId })) throw missing();
    return { userId, conversationId };
  }

  const history = conversationId => Messages.find({ conversationId },
    "role content branchId parentMessageId versionGroupId version status")
    .sort({ createdAt: 1, _id: 1 }).limit(bounds.messages + 1).maxTimeMS(2500).lean();

  async function get(userId, conversationId, input) {
    const owner = await authorize(userId, conversationId);
    const record = await Insights.findOne(owner).lean();
    if (!record?.generatedAt) return null;
    return readSnapshot(record, conversationId, input);
  }

  async function readSnapshot(record, conversationId, input) {
    const rows = await history(conversationId);
    let outdated = true;
    try {
      const choice = input ?? { branchId: record.branchId, selectedVersions: record.selectedVersions || {} };
      outdated = analyzeSnapshot(rows, choice).hash !== record.sourceSnapshotHash;
    } catch (error) {
      // A deleted branch or newly oversized history must not hide saved progress.
      if (!(error instanceof InsightError)) throw error;
    }
    return present(record, outdated, new Set(rows.filter(row => row.status === "complete").map(row => String(row._id))));
  }

  return {
    get,
    async generate(userId, conversationId, input, timeZone) {
      const choice = selection(input);
      const owner = await authorize(userId, conversationId);
      const snapshot = analyzeSnapshot(await history(conversationId), choice);
      const lease = randomUUID();
      // Serialize acquisition with conversation deletion. Never hold a DB transaction across Gemini.
      const previous = await transaction(async session => {
        if (!await Chats.findOneAndUpdate({ userId, _id: conversationId },
          { $inc: { __v: 1 } }, { session, timestamps: false })) throw missing();
        const old = await Insights.findOne(owner, null, { session }).lean();
        if (old?.leaseUntil > new Date()) throw busy();
        await Insights.updateOne(owner, { $set: { lease, leaseUntil: new Date(Date.now() + 180000) } },
          { upsert: true, session });
        return old;
      });
      try {
        let response;
        try { response = await ai.generateInsights(snapshot.text, { userId, requestId: lease, messages: snapshot.messages, timeZone }); }
        catch { throw new InsightError(502, "Insights generation failed. Please try again."); }
        const data = response.analysis ?? parseAnalysis(response.text, snapshot.messages);
        data.actionItems = reconcileTasks(previous?.actionItems || [], data.actionItems);
        const record = await Insights.findOneAndUpdate({ ...owner, lease }, {
          $set: { ...data, ...choice, model: response.model, generatedAt: new Date(), sourceSnapshotHash: snapshot.hash },
          $unset: { lease: 1, leaseUntil: 1 },
        }, { returnDocument: "after", runValidators: true }).lean();
        if (!record) throw missing();
        // The write returned the new record. Recheck ownership and history after the provider call.
        await authorize(userId, conversationId);
        return readSnapshot(record, conversationId, choice);
      } catch (error) {
        if (previous?.generatedAt)
          await Insights.updateOne({ ...owner, lease }, { $unset: { lease: 1, leaseUntil: 1 } });
        else await Insights.deleteOne({ ...owner, lease });
        throw error;
      }
    },
    async update(userId, conversationId, itemId, input) {
      const owner = await authorize(userId, conversationId);
      if (!validId(itemId) || !input || Object.keys(input).length !== 1 ||
          !["pending", "completed", "dismissed"].includes(input.status))
        throw new InsightError(400, "Invalid action item status.");
      const completedAt = input.status === "completed" ? new Date() : null;
      const result = await Insights.updateOne({ ...owner, "actionItems._id": itemId,
        $or: [{ leaseUntil: null }, { leaseUntil: { $lte: new Date() } }] }, {
        $set: { "actionItems.$.status": input.status, "actionItems.$.completedAt": completedAt,
          "actionItems.$.manuallyUpdated": true },
      }, { runValidators: true });
      if (!result.matchedCount) {
        if (await Insights.exists({ ...owner, leaseUntil: { $gt: new Date() } })) throw busy();
        throw missing();
      }
      return { id: itemId, status: input.status, completedAt };
    },
    async remove(userId, conversationId) {
      const owner = await authorize(userId, conversationId);
      const result = await Insights.deleteOne({ ...owner,
        $or: [{ leaseUntil: null }, { leaseUntil: { $lte: new Date() } }] });
      if (!result.deletedCount && await Insights.exists(owner)) throw busy();
    },
  };
}
