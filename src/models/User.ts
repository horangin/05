import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const userSchema = new Schema(
  {
    githubId: { type: Number, required: true },
    username: { type: String, required: true },
    avatarUrl: { type: String, default: "" },
  },
  { timestamps: true },
);

userSchema.index({ githubId: 1 }, { unique: true });

export type UserDoc = InferSchemaType<typeof userSchema>;

// Reuse the compiled model across Next.js hot reloads.
export const UserModel: Model<UserDoc> =
  (mongoose.models.User as Model<UserDoc> | undefined) ?? mongoose.model<UserDoc>("User", userSchema);
