import api from "./api.js";

const resourcePath = (conversationId) =>
  `/conversations/${encodeURIComponent(conversationId)}`;

export const conversationApi = {
  async search(payload, signal) {
    const { data } = await api.post("/conversations/search", payload, { signal });
    return data.data;
  },

  async getMessage(conversationId, messageId, signal) {
    const path = resourcePath(conversationId) + "/messages/" + encodeURIComponent(messageId);
    const { data } = await api.get(path, { signal });
    return data.data.message;
  },

  async list(params, signal) {
    const { data } = await api.get("/conversations", { params, signal });
    return data.data;
  },

  async create(payload, { signal } = {}) {
    const { data } = await api.post("/conversations", payload, { signal });
    return data.data.conversation;
  },

  async get(conversationId, signal) {
    const { data } = await api.get(resourcePath(conversationId), { signal });
    return data.data.conversation;
  },

  async moveProject(conversationId, projectId, previous) {
    const { data } = await api.patch(resourcePath(conversationId) + "/project", { projectId }, {
      headers: { "X-Previous-Project": previous ?? "general" },
    });
    return data.data.conversation;
  },

  async setArchived(conversationId, isArchived) {
    const { data } = await api.patch(resourcePath(conversationId) + "/archive", { isArchived });
    return data.data.conversation;
  },

  async setPinned(conversationId, isPinned) {
    const { data } = await api.patch(resourcePath(conversationId) + "/pin", { isPinned });
    return data.data.conversation;
  },

  async update(conversationId, changes) {
    const { data } = await api.patch(resourcePath(conversationId), changes);
    return data.data.conversation;
  },

  async remove(conversationId) {
    await api.delete(resourcePath(conversationId));
  },

  async listMessages(conversationId, params, signal) {
    const { data } = await api.get(
      `${resourcePath(conversationId)}/messages`,
      { params, signal },
    );
    return data.data;
  },

  async createMessage(conversationId, content) {
    const { data } = await api.post(
      `${resourcePath(conversationId)}/messages`,
      { content },
    );
    return data.data;
  },

  async updateMessageFeedback(conversationId, messageId, feedback) {
    const { data } = await api.patch(
      `${resourcePath(conversationId)}/messages/${encodeURIComponent(messageId)}/feedback`,
      { feedback },
    );
    return data.data.message;
  },

  async importGuest(payload) {
    const { data } = await api.post("/conversations/import", payload);
    return data.data;
  },
};

export default conversationApi;
