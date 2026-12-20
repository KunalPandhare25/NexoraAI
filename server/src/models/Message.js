import mongoose from "mongoose";

const selectedReferenceSchema = new mongoose.Schema(
  {
    messageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      required: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
  },
  { _id: false },
);

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
    },
    role: {
      type: String,
      enum: ["user", "assistant"],
      required: true,
    },
    generationId: {
      type: String,
      immutable: true,
      match:
        /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
    },
    branchId: {
      type: String,
      match:
        /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
    },
    isBranchRoot: {
      type: Boolean,
      default: false,
    },
    parentMessageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
    },
    versionGroupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
    },
    version: {
      type: Number,
      min: 1,
      max: 5,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 8000,
    },
    selectedReference: {
      type: selectedReferenceSchema,
      default: undefined,
    },
    feedback: {
      type: String,
      enum: ["up", "down"],
    },
    status: {
      type: String,
      enum: ["pending", "complete", "failed", "partial", "stopped"],
      default: "complete",
      required: true,
    },
  },
  { timestamps: true },
);

messageSchema.index({ conversationId: 1, createdAt: 1, _id: 1 });
messageSchema.index(
  { conversationId: 1, generationId: 1, role: 1 },
  {
    unique: true,
    partialFilterExpression: { generationId: { $type: "string" } },
  },
);
messageSchema.index(
  { conversationId: 1, versionGroupId: 1, version: 1 },
  {
    unique: true,
    partialFilterExpression: {
      versionGroupId: { $type: "objectId" },
      version: { $type: "number" },
    },
  },
);
messageSchema.index(
  { conversationId: 1, branchId: 1 },
  {
    unique: true,
    partialFilterExpression: { isBranchRoot: true },
  },
);

const Message =
  mongoose.models.Message || mongoose.model("Message", messageSchema);

export default Message;
