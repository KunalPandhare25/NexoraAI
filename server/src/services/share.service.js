import { createHash, randomBytes } from "node:crypto";
import Conversation from "../models/Conversation.js";
import SharedConversation from "../models/SharedConversation.js";
import Message from "../models/Message.js";
import { runMongoTransaction } from "./conversation.service.js";
import { clean } from "../../../shared/snapshotText.mjs";
import { attachmentType, fileError } from "../../../shared/attachments.mjs";
import { getMessagesForBranch, getMessagesWithSelectedVersions, orderTurns } from "../../../shared/chatHistory.mjs";

export class ShareError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const invalid = () => new ShareError(400, "Invalid sharing options or message selection.");
const unavailable = () => new ShareError(404, "Shared chat unavailable.");
const tooLarge = () => new ShareError(413, "This chat is too large to share.");
const hash = value => createHash("sha256").update(value).digest("hex");
const validId = id => typeof id === "string" && /^[a-f0-9]{24}$/.test(id);
const text = value => clean(value)
  .replace(/\b(?:https?|mongodb(?:\+srv)?|postgres(?:ql)?):\/\/[^\s/]+@[^\s)]+/gi, "[removed]")
  .replace(/\b(?:password|client[_-]?secret|authorization|cookie|csrf[_-]?token)(?:["']?\s*[:=]\s*)[^\r\n]+/gi, "[redacted]")
  .replace(/\/share\/[\w-]{43}\b/g, "/share/[removed]")
  .replace(/(?:file:\/\/|blob:|data:[\w.+/-]+;base64,|\/(?:var\/)?tmp\/|[a-z]:\\[^\r\n]*?\\Temp\\)[^\s)]+/gi, "[removed]")
  .replace(/\bhttps?:\/\/[^\s)]*[?&](?:x-amz-signature|sig|signature)=[^\s)]+/gi, "[removed]");

function visibleMessage({ role, content, attachments }) {
  const files = attachments?.filter(f => typeof f.name === "string" &&
    Number.isSafeInteger(f.size) && !fileError([f]) && attachmentType(f.name) === f.mimeType)
    .map(({ name, size, mimeType }) => ({ name: text(name), size, mimeType }));
  return { role, content: text(content), ...(files?.length && { attachments: files }) };
}

export function snapshot(title, rows, branchId, selectedVersions = {}) {
  if (rows.length > 5000) throw tooLarge();
  const history = rows.filter(m => ["user", "assistant"].includes(m.role)).map(m => ({
    ...m, id: String(m._id), versionGroupId: m.versionGroupId?.toString(),
    parentMessageId: m.parentMessageId?.toString(),
  }));
  if (branchId != null && (typeof branchId !== "string" || !branchId ||
      !history.some(m => m.branchId === branchId))) throw invalid();
  if (!selectedVersions || typeof selectedVersions !== "object" || Array.isArray(selectedVersions)) throw invalid();
  const byId = new Map(history.map(m => [m.id, m]));
  for (const [group, id] of Object.entries(selectedVersions)) {
    const response = byId.get(id);
    if (!validId(group) || !validId(id) || response?.role !== "assistant" ||
        response.versionGroupId !== group || byId.get(group)?.role !== "user") throw invalid();
  }
  const branch = getMessagesForBranch(orderTurns(history), branchId);
  const messages = getMessagesWithSelectedVersions(branch, selectedVersions);
  if (!messages.length) throw new ShareError(400, "Add a message before sharing this chat.");
  const result = { title: text(title), messages: [] };
  let bytes = Buffer.byteLength(JSON.stringify(result));
  for (const message of messages) {
    const visible = visibleMessage(message);
    bytes += Buffer.byteLength(JSON.stringify(visible)) + 1;
    if (bytes > 1024 * 1024) throw tooLarge();
    result.messages.push(visible);
  }
  return result;
}

export function createShareService({
  Chats = Conversation, Shares = SharedConversation, Messages = Message,
  transaction = runMongoTransaction,
} = {}) {
  async function review(userId, input, session) {
    const { conversationId, branchId, selectedVersions } = input;
    if (!validId(conversationId)) throw invalid();
    const owner = { _id: conversationId, userId };
    // A write in the publishing transaction serializes creation with permanent deletion.
    const chat = session
      ? await Chats.findOneAndUpdate(owner, { $inc: { __v: 1 } }, { session, timestamps: false })
      : await Chats.findOne(owner);
    if (!chat) throw unavailable();
    const rows = await Messages.find({ conversationId },
      "role content attachments branchId parentMessageId versionGroupId version",
      { session, sort: { createdAt: 1, _id: 1 }, limit: 5001 }).lean();
    const data = snapshot(chat.title, rows, branchId, selectedVersions);
    return { ...data, digest: hash(JSON.stringify(data)) };
  }

  return {
    preview: (userId, input) => review(userId, input),
    async create(userId, input) {
      const { days, digest, confirmed, conversationId } = input;
      if (![1, 7, 30, null].includes(days) || confirmed !== true || typeof digest !== "string") throw invalid();
      const token = randomBytes(32).toString("base64url");
      await transaction(async session => {
        const reviewed = await review(userId, input, session);
        if (digest !== reviewed.digest) throw new ShareError(409, "Chat changed. Review the updated preview.");
        await Shares.create([{
          userId, conversationId, tokenHash: hash(token), title: reviewed.title,
          messageSnapshot: reviewed.messages, expiresAt: days ? new Date(Date.now() + days * 86400000) : null,
        }], { session });
      });
      return { token };
    },
    async list(userId, page = 1) {
      if (!Number.isSafeInteger(page) || page < 1 || page > 100000) throw invalid();
      const limit = 5;
      const records = await Shares.find({ userId }, "title conversationId createdAt expiresAt revokedAt viewCount",
        { sort: { createdAt: -1, _id: -1 }, skip: (page - 1) * limit, limit: limit + 1 }).lean();
      return {
        hasNextPage: records.length > limit,
        links: records.slice(0, limit).map(({ _id, title, conversationId, createdAt, expiresAt, revokedAt, viewCount }) => ({
          id: String(_id), title, conversationId: String(conversationId), createdAt, expiresAt, viewCount,
          status: revokedAt ? "Revoked" : expiresAt && expiresAt <= new Date() ? "Expired" : "Active",
        })),
      };
    },
    async revoke(userId, id) {
      if (!validId(id)) throw unavailable();
      const result = await Shares.updateOne({ _id: id, userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
      if (!result.matchedCount) throw unavailable();
    },
    async read(token) {
      if (typeof token !== "string" || !/^[\w-]{43}$/.test(token)) throw unavailable();
      const record = await Shares.findOneAndUpdate({
        tokenHash: hash(token), revokedAt: null,
        $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
      }, { $inc: { viewCount: 1 } }, { projection: { title: 1, messageSnapshot: 1, createdAt: 1, _id: 0 } });
      if (!record) throw unavailable();
      return { title: record.title, createdAt: record.createdAt, messages: record.messageSnapshot.map(visibleMessage) };
    },
  };
}
