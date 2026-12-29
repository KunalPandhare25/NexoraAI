import mongoose from "mongoose";

const { Schema } = mongoose;
const sources = { type: [Schema.Types.ObjectId], ref: "Message", default: [] };
const entry = new Schema({
  text: { type: String, required: true, maxlength: 800 },
  sourceMessageIds: sources,
}, { _id: false });
const task = new Schema({
  title: { type: String, required: true, maxlength: 180 },
  description: { type: String, maxlength: 800 },
  status: { type: String, enum: ["pending", "completed", "dismissed"], default: "pending" },
  priority: { type: String, enum: ["low", "medium", "high", "unspecified"], default: "unspecified" },
  sourceMessageIds: sources,
  completedAt: { type: Date, default: null },
  manuallyUpdated: Boolean,
  retained: Boolean,
});
const schema = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true, ref: "User", immutable: true },
  conversationId: { type: Schema.Types.ObjectId, required: true, ref: "Conversation", immutable: true },
  summary: { type: String, maxlength: 3000 },
  keyTopics: [String],
  keyDecisions: [entry],
  actionItems: [task],
  unresolvedQuestions: [String],
  importantInformation: [entry],
  sourceSnapshotHash: String,
  model: String,
  generatedAt: Date,
  branchId: String,
  selectedVersions: { type: Map, of: String },
  lease: String,
  leaseUntil: Date,
}, { timestamps: true });
schema.index({ userId: 1, conversationId: 1 }, { unique: true });
export default mongoose.models.ConversationInsight || mongoose.model("ConversationInsight", schema);
