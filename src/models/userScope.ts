import mongoose, { type Aggregate, type Document, type Model, type PipelineStage, type Query, type Schema } from "mongoose";
import { currentScope, type UserScope } from "@/lib/auth/context";

/** Thrown when a scoped model is used without a user scope, or when a write tries to escape the scope. */
export class UserScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserScopeError";
  }
}

const OWNER = "userId";

/** Marks schemas the plugin was applied to (global symbol, so it survives module re-evaluation on hot reload). */
const SCOPED = Symbol.for("goal-planner.userScope");

const FILTERED_QUERIES = [
  "find",
  "findOne",
  "findOneAndUpdate",
  "findOneAndDelete",
  "findOneAndReplace",
  "replaceOne",
  "updateOne",
  "updateMany",
  "deleteOne",
  "deleteMany",
  "countDocuments",
  "distinct",
] as const;

const UPDATE_QUERIES = new Set(["findOneAndUpdate", "updateOne", "updateMany"]);
const REPLACE_QUERIES = new Set(["findOneAndReplace", "replaceOne"]);

/** Stages that read or write another collection (or the whole server) and would escape the leading $match. */
const FORBIDDEN_STAGES = new Set([
  "$lookup",
  "$unionWith",
  "$graphLookup",
  "$out",
  "$merge",
  "$collStats",
  "$indexStats",
  "$currentOp",
  "$listSessions",
  "$listLocalSessions",
  "$documents",
  "$changeStream",
  "$search",
  "$searchMeta",
  "$vectorSearch",
  "$geoNear",
]);

function requireScope(operation: string): UserScope {
  const scope = currentScope();
  if (!scope) {
    throw new UserScopeError(`사용자 컨텍스트 없이 ${operation} 를 실행할 수 없습니다 (runWithUser 필요).`);
  }
  return scope;
}

function touchesOwner(path: string): boolean {
  return path === OWNER || path.startsWith(`${OWNER}.`);
}

/** Rejects any update that sets, unsets, renames or otherwise changes the owner field (including upserts). */
function assertUpdateKeepsOwner(update: unknown): void {
  if (update == null) return;
  if (Array.isArray(update)) throw new UserScopeError("사용자 범위 모델에는 파이프라인 업데이트를 사용할 수 없습니다.");
  for (const [key, value] of Object.entries(update as Record<string, unknown>)) {
    if (!key.startsWith("$")) {
      if (touchesOwner(key)) throw new UserScopeError("userId 는 변경할 수 없습니다.");
      continue;
    }
    if (value == null || typeof value !== "object") continue;
    for (const [path, target] of Object.entries(value as Record<string, unknown>)) {
      if (touchesOwner(path)) throw new UserScopeError("userId 는 변경할 수 없습니다.");
      if (key === "$rename" && typeof target === "string" && touchesOwner(target)) {
        throw new UserScopeError("userId 는 변경할 수 없습니다.");
      }
    }
  }
}

function scopeQuery(this: Query<unknown, unknown>): void {
  // Query#op is set at runtime but not part of the public typings.
  const operation = (this as unknown as { op?: string }).op ?? "query";
  const scope = requireScope(operation);
  if (scope.kind === "unscoped") return;

  // Top-level equality overrides any userId the caller put in the filter; everything else is ANDed with it.
  this.setQuery({ ...this.getFilter(), [OWNER]: scope.userId });

  if (UPDATE_QUERIES.has(operation)) assertUpdateKeepsOwner(this.getUpdate());
  if (REPLACE_QUERIES.has(operation)) {
    const replacement = this.getUpdate();
    if (Array.isArray(replacement)) throw new UserScopeError("사용자 범위 모델에는 파이프라인 업데이트를 사용할 수 없습니다.");
    this.setUpdate({ ...(replacement ?? {}), [OWNER]: scope.userId });
  }
}

function assertStagesStayInCollection(stages: readonly unknown[]): void {
  for (const stage of stages) {
    if (stage == null || typeof stage !== "object") continue;
    for (const [name, body] of Object.entries(stage as Record<string, unknown>)) {
      if (FORBIDDEN_STAGES.has(name)) {
        throw new UserScopeError(`사용자 범위 모델의 aggregate 에서는 ${name} 를 사용할 수 없습니다.`);
      }
      if (name === "$facet" && body && typeof body === "object") {
        for (const sub of Object.values(body as Record<string, unknown>)) {
          if (Array.isArray(sub)) assertStagesStayInCollection(sub);
        }
      }
    }
  }
}

function scopeAggregate(this: Aggregate<unknown>): void {
  const scope = requireScope("aggregate");
  if (scope.kind === "unscoped") return;
  const pipeline: PipelineStage[] = this.pipeline();
  assertStagesStayInCollection(pipeline);
  pipeline.unshift({ $match: { [OWNER]: scope.userId } });
}

/** New documents get the scope's userId (overriding any given one); existing ones may only be written by their owner. */
function scopeDocument(doc: Document<unknown>, operation: string): void {
  const scope = requireScope(operation);
  if (scope.kind === "unscoped") return;
  if (doc.isNew) {
    doc.set(OWNER, scope.userId);
    return;
  }
  if (!scope.userId.equals(doc.get(OWNER))) throw new UserScopeError("다른 사용자의 문서는 저장할 수 없습니다.");
  // Mongoose adds $where to the save filter, so a hydrated foreign document can never match the stored one.
  doc.$where = { ...(doc.$where ?? {}), [OWNER]: scope.userId };
}

function scopeInsertMany(docs: unknown): void {
  const scope = requireScope("insertMany");
  if (scope.kind === "unscoped") return;
  for (const doc of Array.isArray(docs) ? docs : [docs]) {
    if (doc == null || typeof doc !== "object") continue;
    if (typeof (doc as { set?: unknown }).set === "function" && "$isNew" in doc) {
      (doc as Document).set(OWNER, scope.userId);
    } else {
      (doc as Record<string, unknown>)[OWNER] = scope.userId;
    }
  }
}

/**
 * Owner isolation for Goal / WeeklyPlan / Task. Every query, aggregate and write is limited to the userId of the
 * current runWithUser() scope; without a scope it throws (fail closed). See src/lib/auth/context.ts.
 * Expects the schema to declare `userId` (ObjectId, ref User, required, indexed).
 */
export function userScopePlugin(schema: Schema): void {
  if (!schema.path(OWNER)) throw new Error("userScopePlugin: 스키마에 userId 필드가 필요합니다.");
  (schema as unknown as Record<symbol, boolean>)[SCOPED] = true;

  schema.pre([...FILTERED_QUERIES], { document: false, query: true }, scopeQuery);
  schema.pre("estimatedDocumentCount", function () {
    const scope = requireScope("estimatedDocumentCount");
    if (scope.kind === "user") throw new UserScopeError("사용자 범위 모델에는 estimatedDocumentCount 대신 countDocuments 를 사용하세요.");
  });
  schema.pre("aggregate", scopeAggregate);
  schema.pre("validate", function () {
    scopeDocument(this, "validate");
  });
  schema.pre("save", function () {
    scopeDocument(this, "save");
  });
  schema.pre("insertMany", function (docs: unknown) {
    scopeInsertMany(docs);
  });
  schema.pre("bulkWrite", function () {
    const scope = requireScope("bulkWrite");
    if (scope.kind === "user") throw new UserScopeError("사용자 범위 모델에는 bulkWrite/bulkSave 를 사용할 수 없습니다.");
  });
}

/**
 * Returns the model already compiled under `name` when it carries this plugin (Next.js hot reload reuse). A stale
 * model compiled before the plugin existed is removed so the caller recompiles it with the owner scope.
 */
export function reuseScopedModel<T>(name: string): Model<T> | undefined {
  const cached = mongoose.models[name] as Model<T> | undefined;
  if (!cached) return undefined;
  if ((cached.schema as unknown as Record<symbol, boolean>)[SCOPED]) return cached;
  mongoose.deleteModel(name);
  return undefined;
}
