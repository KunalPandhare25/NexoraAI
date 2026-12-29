import mongoose from "mongoose";

const reference = ref => ({ type: mongoose.Schema.Types.ObjectId, ref, required: true, immutable: true });
const schema = new mongoose.Schema({
  userId: reference("User"),
  conversationId: reference("Conversation"),
  messageId: reference("Message"),
  note: { type: String, trim: true, maxlength: 500, default: "" },
}, { timestamps: true });

schema.index({ createdAt: 1 });
schema.index({ userId: 1, messageId: 1 }, { unique: true });
schema.index({ userId: 1, createdAt: -1, _id: -1 });
schema.index({ conversationId: 1, userId: 1 });

export default mongoose.models.Bookmark || mongoose.model("Bookmark", schema);
