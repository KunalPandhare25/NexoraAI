import { attachmentType, fileError } from "../../../shared/attachments.mjs";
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
    generationMetadata: {
      type: new mongoose.Schema({
        model: { type: String, maxlength: 150 },
        generatedAt: Date,
        durationMs: { type: Number, min: 0 },
        timeToFirstTokenMs: { type: Number, min: 0 },
        conversationMessageCount: { type: Number, min: 0 },
        inputTokens: { type: Number, min: 0 },
        outputTokens: { type: Number, min: 0 },
        totalTokens: { type: Number, min: 0 },
        projectInstructionsApplied: Boolean,
        documentPassageCount: { type: Number, min: 0 },
        memoryPassageCount: { type: Number, min: 0 },
        attachmentCount: { type: Number, min: 0 },
        contextTruncated: Boolean,
        contextOptions: {
          type: new mongoose.Schema({
            useProjectInstructions: Boolean, useProjectKnowledge: Boolean, useProjectMemory: Boolean,
          }, { _id: false }), default: undefined,
        },
      }, { _id: false }),
      default: undefined,
    },
    memorySources: {
      type: [new mongoose.Schema({
        projectId: { type: mongoose.Schema.Types.ObjectId, required: true },
        conversationId: { type: mongoose.Schema.Types.ObjectId, required: true },
        messageId: { type: mongoose.Schema.Types.ObjectId, required: true },
        title: { type: String, required: true, maxlength: 120 },
        role: { type: String, enum: ["user", "assistant"], required: true },
        date: { type: Date, required: true },
        excerpt: { type: String, required: true, maxlength: 220 },
      }, { _id: false })],
      default: undefined,
      validate: rows => rows.length <= 5,
    },
    sources: {
      type: [new mongoose.Schema({
        chunkIndex: { type: Number, min: 0 },
        sourceKey: { type: String, required: true, maxlength: 36 },
        name: { type: String, required: true, maxlength: 124 },
        excerpt: { type: String, required: true, maxlength: 220 },
        pageNumber: { type: Number, min: 1 },
        section: { type: String, maxlength: 120 },
        line: { type: Number, min: 1 },
      }, { _id: false })],
      default: undefined,
      validate: sources => sources.length <= 6,
    },
    attachments: {
      type: [new mongoose.Schema({
        name: { type: String, maxlength: 124, required: true },
        size: { type: Number, min: 1, max: 5242880, required: true },
        mimeType: { type: String, enum: ["image/png", "image/jpeg", "image/webp", "application/pdf", "text/plain"], required: true },
      }, { _id: false })],
      default: undefined,
      validate: files => !fileError(files) &&
        files.every(file => attachmentType(file.name) === file.mimeType && Number.isInteger(file.size)),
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
      default: "",
      required() {
        return this.role !== "user" || !this.attachments?.length;
      },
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

messageSchema.index({ createdAt: 1, role: 1, status: 1 });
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
