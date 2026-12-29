import mongoose from "mongoose";

const { Schema } = mongoose;
const attachment = new Schema({ name: String, size: Number, mimeType: String }, { _id: false });
const message = new Schema({
  role: { type: String, enum: ["user", "assistant"], required: true },
  content: String,
  attachments: { type: [attachment], default: undefined },
}, { _id: false });

const schema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true, immutable: true },
  tokenHash: { type: String, required: true, unique: true, immutable: true, select: false },
  title: { type: String, required: true, immutable: true },
  messageSnapshot: { type: [message], required: true, immutable: true },
  createdAt: { type: Date, default: Date.now, immutable: true },
  expiresAt: { type: Date, default: null, immutable: true },
  revokedAt: { type: Date, default: null },
  viewCount: { type: Number, default: 0 },
});

schema.index({ createdAt: 1 });
schema.index({ userId: 1, createdAt: -1, _id: -1 });
schema.index({ conversationId: 1, userId: 1 });
schema.index({ expiresAt: 1 });
export default mongoose.model("SharedConversation", schema);
