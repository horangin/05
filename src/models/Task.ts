import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { TASK_STATUSES } from "@/types";
import { reuseScopedModel, userScopePlugin } from "./userScope";
import { dateStringValidator, nonEmptyTitle } from "./validators";

const taskSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    weeklyPlanId: { type: Schema.Types.ObjectId, ref: "WeeklyPlan", required: true },
    title: { type: String, required: true, trim: true, validate: nonEmptyTitle },
    dueDate: { type: String, required: true, validate: dateStringValidator },
    status: { type: String, enum: TASK_STATUSES, default: "todo", required: true },
    carriedOverFromId: { type: Schema.Types.ObjectId, ref: "Task", required: false },
    order: { type: Number, default: 0 },
  },
  { timestamps: true },
);

taskSchema.index({ weeklyPlanId: 1, status: 1 });
taskSchema.index({ userId: 1, dueDate: 1 });
taskSchema.plugin(userScopePlugin);

export type TaskDoc = InferSchemaType<typeof taskSchema>;

// Reuse the compiled model across Next.js hot reloads (only if it was compiled with the owner scope).
export const TaskModel: Model<TaskDoc> = reuseScopedModel<TaskDoc>("Task") ?? mongoose.model<TaskDoc>("Task", taskSchema);
