import { searchProject } from "./projectSearch.js";
import mongoose from "mongoose";
import Project from "../models/Project.js";
import ProjectFile from "../models/ProjectFile.js";
import ProjectChunk from "../models/ProjectChunk.js";
import Conversation from "../models/Conversation.js";
import conversationService, { runMongoTransaction } from "./conversation.service.js";
import { projectError, normalizeName, projectKey, instructionLimit } from "../../../shared/projects.mjs";

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const missing = () => fail(404, "Project not found.");
function owner(userId, id) {
  if (typeof id !== "string" || !/^[a-f0-9]{24}$/i.test(id)) throw fail(400, "Invalid project ID.");
  return { userId, _id: id };
}

function fields(input, partial) {
  const error = projectError(input, partial);
  if (error) throw fail(400, error);
  const values = { ...input };
  if (values.name) {
    values.name = normalizeName(values.name);
    values.nameKey = projectKey(values.name);
  }
  return values;
}

function present({ _id, name, description, icon, color, createdAt, updatedAt }, conversationCount = 0) {
  return { id: String(_id), name, description, icon, color, createdAt, updatedAt, conversationCount };
}

const privateFields = "+customInstructions +instructionsEnabled";
function instructions(record) {
  if (!record) throw missing();
  return {
    customInstructions: record.customInstructions ?? "",
    instructionsEnabled: record.instructionsEnabled ?? true,
  };
}

export function createProjectService({
  Projects = Project, Chats = Conversation, conversations = conversationService,
  Files = ProjectFile, Chunks = ProjectChunk, Messages, Bookmarks,
  transaction = runMongoTransaction,
} = {}) {
  async function details(userId, record) {
    if (!record) throw missing();
    return present(record, await Chats.countDocuments({ userId, projectId: record._id }));
  }

  return {
    search(userId, id, body) {
      return searchProject(userId, id, body, { Projects, Chats, Files, Chunks, Messages, Bookmarks });
    },
    async create(userId, input) {
      return present(await Projects.create({ userId, ...fields(input, false) }));
    },
    async list(userId, { page, limit }) {
      const rows = await Projects.find({ userId }, "name description icon color createdAt updatedAt").sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit).limit(limit + 1).lean();
      const projects = rows.slice(0, limit);
      // Aggregation pipelines do not cast string IDs. Count all chats, including archived.
      const counts = projects.length ? await Chats.aggregate([
        { $match: { userId: new mongoose.Types.ObjectId(userId), projectId: { $in: projects.map(p => p._id) } } },
        { $group: { _id: "$projectId", count: { $sum: 1 } } },
      ]) : [];
      const byId = new Map(counts.map(row => [String(row._id), row.count]));
      return {
        projects: projects.map(p => present(p, byId.get(String(p._id)))),
        pagination: { page, limit, hasNextPage: rows.length > limit },
      };
    },
    async get(userId, id) {
      const project = await Projects.findOne(owner(userId, id), privateFields);
      return { ...await details(userId, project), memoryEnabled: project.memoryEnabled === true, ...instructions(project) };
    },
    async updateMemory(userId, id, input) {
      const filter = owner(userId, id);
      const { memoryEnabled, changes = [] } = input ?? {};
      if (!input || Object.keys(input).some(k => !["memoryEnabled", "changes"].includes(k)) ||
          (Object.hasOwn(input, "memoryEnabled") && typeof memoryEnabled !== "boolean") ||
          !Array.isArray(changes) || changes.length > 100 || (!changes.length && memoryEnabled === undefined) ||
          changes.some(row => !row || typeof row.excluded !== "boolean" || Object.keys(row).length !== 2 ||
            typeof row.id !== "string" || !/^[a-f0-9]{24}$/.test(row.id)) ||
          new Set(changes.map(row => row.id)).size !== changes.length)
        throw fail(400, "Invalid project memory settings.");
      await transaction(async session => {
        const project = memoryEnabled === undefined
          ? await Projects.findOne(filter, "_id", { session })
          : await Projects.findOneAndUpdate(filter, { $set: { memoryEnabled } }, { session });
        if (!project) throw missing();
        for (const excluded of [true, false]) {
          const ids = changes.filter(row => row.excluded === excluded).map(row => row.id);
          if (!ids.length) continue;
          const result = await Chats.updateMany({ userId, projectId: id, _id: { $in: ids } },
            { $set: { excludedFromProjectMemory: excluded } }, { session, timestamps: false });
          if (result.matchedCount !== ids.length) throw fail(404, "Conversation no longer in this project.");
        }
      });
      return { memoryEnabled, changes };
    },
    async updateInstructions(userId, id, input) {
      const filter = owner(userId, id);
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          !Object.keys(input).length || Object.keys(input).some(key =>
            !["customInstructions", "instructionsEnabled"].includes(key)))
        throw fail(400, "Provide project instructions or an enabled setting.");
      if (Object.hasOwn(input, "customInstructions") &&
          (typeof input.customInstructions !== "string" || input.customInstructions.length > instructionLimit))
        throw fail(400, "Instructions must be text up to 4,000 characters.");
      if (Object.hasOwn(input, "instructionsEnabled") && typeof input.instructionsEnabled !== "boolean")
        throw fail(400, "The enabled setting must be a boolean.");
      return instructions(await Projects.findOneAndUpdate(filter, { $set: input }, {
        returnDocument: "after", runValidators: true,
        projection: { customInstructions: 1, instructionsEnabled: 1 },
      }));
    },
    async update(userId, id, input) {
      const updated = await Projects.findOneAndUpdate(owner(userId, id),
        { $set: fields(input, true) }, { new: true, runValidators: true });
      return details(userId, updated);
    },
    async remove(userId, id) {
      const filter = owner(userId, id);
      await transaction(async session => {
        const result = await Projects.deleteOne(filter, { session });
        if (!result.deletedCount) throw missing();
        await Files.deleteMany({ userId, projectId: id }, { session });
        await Chunks.deleteMany({ userId, projectId: id }, { session });
        await Chats.updateMany({ userId, projectId: id }, { $set: { projectId: null } },
          { session, timestamps: false });
      });
    },
    async chats(userId, id, options) {
      if (!await Projects.exists(owner(userId, id))) throw missing();
      return conversations.listConversations(userId, { ...options, projectId: id });
    },
  };
}
