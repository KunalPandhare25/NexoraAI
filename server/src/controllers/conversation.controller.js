import { matchedData } from "express-validator";

export const createConversationController = (service) => ({
  create: async (request, response) => {
    const conversation = await service.createConversation(
      request.authUser.id,
      request.body,
    );
    response.status(201).json({
      status: "success",
      data: { conversation },
    });
  },

  list: async (request, response) => {
    const query = matchedData(request, { locations: ["query"] });
    const result = await service.listConversations(request.authUser.id, {
      search: query.search || "",
      isArchived: query.isArchived === "true",
      page: query.page || 1,
      limit: query.limit || 20,
    });
    response.status(200).json({
      status: "success",
      data: result,
    });
  },

  get: async (request, response) => {
    const conversation = await service.getConversation(
      request.authUser.id,
      request.params.id,
    );
    response.status(200).json({
      status: "success",
      data: { conversation },
    });
  },

  update: async (request, response) => {
    const conversation = await service.updateConversation(
      request.authUser.id,
      request.params.id,
      request.body,
    );
    response.status(200).json({
      status: "success",
      data: { conversation },
    });
  },

  remove: async (request, response) => {
    await service.deleteConversation(request.authUser.id, request.params.id);
    response.status(204).end();
  },

  listMessages: async (request, response) => {
    const query = matchedData(request, { locations: ["query"] });
    const result = await service.listMessages(
      request.authUser.id,
      request.params.id,
      {
        page: query.page || 1,
        limit: query.limit || 50,
      },
    );
    response.status(200).json({
      status: "success",
      data: result,
    });
  },

  createMessage: async (request, response) => {
    const result = await service.addUserMessage(
      request.authUser.id,
      request.params.id,
      request.body.content,
    );
    response.status(201).json({
      status: "success",
      data: result,
    });
  },

  updateMessageFeedback: async (request, response) => {
    const { feedback } = matchedData(request, { locations: ["body"] });
    const message = await service.updateMessageFeedback(
      request.authUser.id,
      request.params.id,
      request.params.messageId,
      feedback,
    );
    response.status(200).json({
      status: "success",
      data: { message },
    });
  },

  importGuestConversation: async (request, response) => {
    const result = await service.importGuestConversation(
      request.authUser.id,
      request.body,
    );
    response.status(result.alreadyImported ? 200 : 201).json({
      status: "success",
      data: result,
    });
  },
});
