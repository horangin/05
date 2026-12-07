import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { reuseScopedModel, userScopePlugin } from "./userScope";
import { dateStringValidator, nonEmptyTitle } from "./validators";

const snapshotSchema = new Schema(
  {
    done: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },
    percent: { type: Number, default: null, min: 0, max: 100 },
    capturedAt: { type: Date, required: true },
  },
  { _id: false },
);

const weeklyPlanSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    goalId: { type: Schema.Types.ObjectId, ref: "Goal", required: true },
    title: { type: String, required: true, trim: true, validate: nonEmptyTitle },
    startDate: { type: String, required: true, validate: dateStringValidator },
    endDate: { type: String, required: true, validate: dateStringValidator },
    snapshot: { type: snapshotSchema, required: false },
  },
  { timestamps: true },
);

weeklyPlanSchema.index({ goalId: 1, startDate: 1 });
weeklyPlanSchema.index({ userId: 1, startDate: 1 });
weeklyPlanSchema.plugin(userScopePlugin);

export type WeeklyPlanDoc = InferSchemaType<typeof weeklyPlanSchema>;

// Reuse the compiled model across Next.js hot reloads (only if it was compiled with the owner scope).
export const WeeklyPlanModel: Model<WeeklyPlanDoc> =
  reuseScopedModel<WeeklyPlanDoc>("WeeklyPlan") ?? mongoose.model<WeeklyPlanDoc>("WeeklyPlan", weeklyPlanSchema);
