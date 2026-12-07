import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { reuseScopedModel, userScopePlugin } from "./userScope";
import { nonEmptyTitle } from "./validators";

const goalSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, required: true, trim: true, validate: nonEmptyTitle },
    year: { type: Number, required: true, min: 1900, max: 9999, validate: Number.isInteger },
  },
  { timestamps: true },
);

goalSchema.index({ userId: 1, year: 1 });
goalSchema.plugin(userScopePlugin);

export type GoalDoc = InferSchemaType<typeof goalSchema>;

// Reuse the compiled model across Next.js hot reloads (only if it was compiled with the owner scope).
export const GoalModel: Model<GoalDoc> = reuseScopedModel<GoalDoc>("Goal") ?? mongoose.model<GoalDoc>("Goal", goalSchema);
