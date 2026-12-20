import api from "./api.js";

const resourcePath = (conversationId) =>
  `/conversations/${encodeURIComponent(conversationId)}`;

export const conversationApi = {
  async list(params) {
    const { data } = await api.get("/conversations", { params });
    return data.data;
  },

  async create(payload, { signal } = {}) {
    const { data } = await api.post("/conversations", payload, { signal });
    return data.data.conversation;
  },

  async get(conversationId) {
    const { data } = await api.get(resourcePath(conversationId));
    return data.data.conversation;
  },

  async update(conversationId, changes) {
    const { data } = await api.patch(resourcePath(conversationId), changes);
    return data.data.conversation;
  },

  async remove(conversationId) {
    await api.delete(resourcePath(conversationId));
  },

  async listMessages(conversationId, params) {
    const { data } = await api.get(
      `${resourcePath(conversationId)}/messages`,
      { params },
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
