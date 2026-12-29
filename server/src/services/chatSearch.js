import mongoose from "mongoose";
import { SEARCH_LIMITS, searchGroups } from "../../../shared/chatSearch.mjs";

export async function searchOwnedChats(Conversation, Message, userId, options) {
  const { q, filter, from, to } = options;
  const owner = { userId: new mongoose.Types.ObjectId(userId) };
  if (filter !== "all") owner.isArchived = filter === "archived";
  if (filter === "pinned") owner.isPinned = true;
  if (from || to) {
    owner.updatedAt = {};
    if (from) owner.updatedAt.$gte = new Date(from);
    if (to) owner.updatedAt.$lt = new Date(Date.parse(to) + 86400000);
  }
  // Both index ranges are bounded before any content comparison. Only
  // projected hits leave MongoDB. No caller-supplied expression is executed.
  const literal = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
  const rows = await Conversation.aggregate([
    { $match: owner },
    { $sort: { updatedAt: -1, _id: -1 } },
    { $limit: SEARCH_LIMITS.chats + 1 },
    { $project: { title: 1, updatedAt: 1, isArchived: 1, isPinned: 1 } },
    { $lookup: {
      from: Message.collection.name, localField: "_id", foreignField: "conversationId",
      pipeline: [
        { $sort: { createdAt: -1, _id: -1 } },
        { $limit: SEARCH_LIMITS.messages + 1 },
        { $facet: {
          extra: [{ $skip: SEARCH_LIMITS.messages }, { $project: { _id: 1 } }],
          hits: [
            { $limit: SEARCH_LIMITS.messages },
            { $match: { $or: [{ content: literal }, { "attachments.name": literal }] } },
            { $limit: SEARCH_LIMITS.matches + 1 },
            { $project: { role: 1, content: 1, "attachments.name": 1 } },
          ],
        } },
      ], as: "window",
    } },
  ]).option({ maxTimeMS: 4000, allowDiskUse: false });
  return searchGroups(rows.map(({ window, ...chat }) => ({
    ...chat, messages: window[0]?.hits || [], moreMessages: Boolean(window[0]?.extra.length),
  })), options);
}
