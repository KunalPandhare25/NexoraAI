import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

const { Schema } = mongoose;
const file = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true, immutable: true },
  originalName: { type: String, required: true, maxlength: 124 },
  mimeType: { type: String, required: true },
  size: { type: Number, required: true, min: 1 },
  checksum: { type: String, required: true, select: false },
  sourceKey: { type: String, default: randomUUID, immutable: true },
  status: { type: String, enum: ["pending", "processing", "ready", "failed"], default: "pending" },
  chunkCount: { type: Number, default: 0 },
  errorMessage: { type: String, maxlength: 240, default: "" },
}, { timestamps: true });
file.index({ createdAt: 1 });
file.index({ userId: 1, projectId: 1, checksum: 1 }, { unique: true });
file.index({ userId: 1, projectId: 1, createdAt: -1, _id: -1 });
file.index({ userId: 1, sourceKey: 1 });
export default mongoose.model("ProjectFile", file);
