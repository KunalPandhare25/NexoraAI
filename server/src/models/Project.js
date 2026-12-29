import mongoose from "mongoose";
import { projectIcons, projectColors, normalizeName, projectKey, instructionLimit } from "../../../shared/projects.mjs";

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  name: { type: String, required: true, maxlength: 80 },
  nameKey: { type: String, required: true, select: false },
  description: { type: String, trim: true, maxlength: 500, default: "" },
  memoryEnabled: { type: Boolean, default: false },
  customInstructions: { type: String, default: "", maxlength: instructionLimit, select: false },
  instructionsEnabled: { type: Boolean, default: true, select: false },
  icon: { type: String, enum: projectIcons, default: "folder", required: true },
  color: { type: String, enum: projectColors, default: "violet", required: true },
}, { timestamps: true });

schema.pre("validate", function () {
  if (this.isModified("name") && this.name) {
    this.name = normalizeName(this.name);
    this.nameKey = projectKey(this.name);
  }
});
schema.index({ createdAt: 1 });
schema.index({ userId: 1, nameKey: 1 }, { unique: true });
schema.index({ userId: 1, createdAt: -1, _id: -1 });
export default mongoose.model("Project", schema);
