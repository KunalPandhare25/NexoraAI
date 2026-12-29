import mongoose from "mongoose";

const schema = new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required() { return this.action !== "promote"; } },
  target: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  action: { type: String, enum: ["suspend", "reactivate", "revoke", "promote"], required: true },
  reason: { type: String, maxlength: 240, default: "" },
  createdAt: { type: Date, default: Date.now, immutable: true },
}, { versionKey: false });

schema.index({ createdAt: -1 });
for (const field of ["actor", "target", "action"]) schema.index({ [field]: 1, createdAt: -1 });
export default mongoose.model("AdminAction", schema);
