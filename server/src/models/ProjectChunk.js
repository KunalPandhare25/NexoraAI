import mongoose from "mongoose";

const { Schema } = mongoose;
const chunk = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true, ref: "User" },
  projectId: { type: Schema.Types.ObjectId, required: true, ref: "Project" },
  fileId: { type: Schema.Types.ObjectId, required: true, ref: "ProjectFile" },
  chunkIndex: { type: Number, required: true, min: 0 },
  content: { type: String, required: true, maxlength: 3000 },
  terms: [String],
  pageNumber: Number, section: String, line: Number, offset: Number,
  overlap: Number,
}, { versionKey: false });

chunk.index({ userId: 1, projectId: 1, fileId: 1, chunkIndex: 1 }, { unique: true });
chunk.index({ userId: 1, projectId: 1, terms: 1 });
export default mongoose.model("ProjectChunk", chunk);
