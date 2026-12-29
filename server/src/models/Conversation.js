import mongoose from "mongoose";

const conversationSchema = new mongoose.Schema(
  {
    excludedFromProjectMemory: { type: Boolean, default: false },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", default: null },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      default: "New conversation",
    },
    titleSource: {
      type: String,
      enum: ["default", "provisional", "automatic", "manual"],
    },
    isPinned: {
      type: Boolean,
      default: false,
      required: true,
    },
    pinnedAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
    isArchived: {
      type: Boolean,
      default: false,
      required: true,
    },
    lastMessageAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    guestImportId: {
      type: String,
      immutable: true,
      match:
        /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
    },
  },
  { timestamps: true },
);

conversationSchema.index({ createdAt: 1 });
conversationSchema.index({ userId: 1, projectId: 1, isArchived: 1, lastMessageAt: -1, _id: -1 });
conversationSchema.index({ userId: 1, projectId: 1, isArchived: 1, isPinned: -1,
  pinnedAt: -1, lastMessageAt: -1, updatedAt: -1, _id: -1 });
conversationSchema.index({ userId: 1, projectId: 1, isArchived: 1, archivedAt: -1, _id: -1 });
conversationSchema.index({
  userId: 1,
  isArchived: 1,
  isPinned: -1,
  pinnedAt: -1,
  lastMessageAt: -1,
  updatedAt: -1,
  _id: -1,
});
conversationSchema.index({ userId: 1, updatedAt: -1, _id: -1 });
conversationSchema.index({ userId: 1, isArchived: 1, updatedAt: -1, _id: -1 });
conversationSchema.index({ userId: 1, isArchived: 1, isPinned: 1, updatedAt: -1, _id: -1 });
conversationSchema.index({ userId: 1, isArchived: 1, archivedAt: -1, _id: -1 });
conversationSchema.index({ userId: 1, isArchived: 1, title: 1 });
conversationSchema.index(
  { userId: 1, guestImportId: 1 },
  {
    unique: true,
    partialFilterExpression: { guestImportId: { $type: "string" } },
  },
);

const Conversation =
  mongoose.models.Conversation ||
  mongoose.model("Conversation", conversationSchema);

export default Conversation;
