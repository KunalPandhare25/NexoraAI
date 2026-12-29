import mongoose from "mongoose";
import Bookmark from "../models/Bookmark.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";

const summary = row => row && ({
  id: String(row._id), conversationId: String(row.conversationId),
  messageId: String(row.messageId), note: row.note,
  createdAt: row.createdAt, updatedAt: row.updatedAt,
});

export const createBookmarkService = ({
  bookmarks = Bookmark, chats = Conversation, messages = Message,
  transaction = work => mongoose.connection.transaction(work),
} = {}) => ({
  async save(userId, { conversationId, messageId, note }) {
    const key = { userId, conversationId, messageId };
    return transaction(async session => {
      if (!await chats.exists({ _id: conversationId, userId }).session(session)) return null;
      // Serialize against concurrent permanent deletion without changing message text or dates.
      const match = await messages.updateOne({
        _id: messageId, conversationId,
        $or: [{ role: "user" }, { role: "assistant", status: "complete" }],
      }, { $inc: { __v: 1 } }, { session, timestamps: false });
      if (!match.matchedCount) return null;
      const existing = await bookmarks.findOne(key).session(session);
      if (existing) return summary(existing);
      const [created] = await bookmarks.create([{ ...key, note }], { session });
      return summary(created);
    });
  },

  async list(userId, { id, q, role, sort, page = 1, limit = 1 }) {
    const owner = new mongoose.Types.ObjectId(userId);
    const direction = sort === "oldest" ? 1 : -1;
    const pattern = q && new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const [result] = await bookmarks.aggregate([
      { $match: { userId: owner, ...(id && { _id: new mongoose.Types.ObjectId(id) }) } },
      { $sort: { createdAt: direction, _id: direction } },
      { $lookup: { from: chats.collection.name, localField: "conversationId", foreignField: "_id", as: "chat" } },
      { $unwind: "$chat" },
      { $match: { "chat.userId": owner } },
      { $lookup: { from: messages.collection.name, localField: "messageId", foreignField: "_id", as: "message" } },
      { $unwind: "$message" },
      { $match: {
        $expr: { $eq: ["$message.conversationId", "$conversationId"] },
        ...(role && { "message.role": role }),
        ...(pattern && { $or: [{ note: pattern }, { "chat.title": pattern }, { "message.content": pattern }] }),
      } },
      { $facet: {
        count: [{ $count: "total" }],
        items: [
          { $skip: (page - 1) * limit }, { $limit: limit },
          { $project: {
            _id: 0, id: "$_id", conversationId: 1, messageId: 1, note: 1,
            createdAt: 1, updatedAt: 1, title: "$chat.title", isArchived: "$chat.isArchived",
            role: "$message.role", content: "$message.content",
          } },
        ],
      } },
    ]).option({ maxTimeMS: 5000, allowDiskUse: false });
    return { items: result.items, total: result.count[0]?.total || 0, page, limit };
  },

  async edit(userId, id, note) {
    return summary(await bookmarks.findOneAndUpdate({ _id: id, userId },
      { $set: { note } }, { returnDocument: "after", runValidators: true }));
  },

  async remove(userId, id) {
    return (await bookmarks.deleteOne({ _id: id, userId })).deletedCount === 1;
  },
});

export default createBookmarkService();
