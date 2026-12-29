import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      index: true,
      maxlength: 254,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ["user", "admin"],
      default: "user",
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    sessionVersion: { type: Number, default: 0, min: 0 },
    lastLogin: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

userSchema.index({ createdAt: 1, isActive: 1 });
userSchema.index({ createdAt: -1, _id: -1 });
userSchema.index({ fullName: 1, _id: 1 });
userSchema.index({ lastLogin: -1, _id: -1 });
const User = mongoose.models.User || mongoose.model("User", userSchema);

export default User;
