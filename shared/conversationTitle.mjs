export const DEFAULT_CONVERSATION_TITLE = "New conversation";
export const MAX_AUTOMATIC_TITLE_LENGTH = 60;

const isGreeting = (message) =>
  /^(?:hi|hello|hey|greetings|good morning|good afternoon|good evening|how are you|how's it going|what's up)(?:\s+(?:there|everyone|all))?[.!?,\s]*$/i.test(
    message.trim(),
  );

const titleCase = (value) =>
  value.replace(/\b[a-z]/gi, (letter) => letter.toLocaleUpperCase());

const limitTitle = (title) => {
  if (title.length <= MAX_AUTOMATIC_TITLE_LENGTH) return title;

  const clipped = title.slice(0, MAX_AUTOMATIC_TITLE_LENGTH - 1);
  const lastSpace = clipped.lastIndexOf(" ");
  const boundary =
    lastSpace >= MAX_AUTOMATIC_TITLE_LENGTH - 16 ? lastSpace : clipped.length;
  return `${clipped.slice(0, boundary).trimEnd()}…`;
};

const cleanPhrase = (phrase) =>
  phrase
    .replace(/^[\s"'`]+|[\s"'`]+$/g, "")
    .replace(/[.!?;:,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

const meaningfulTitle = (message) => {
  if (/\b(?:dsa|data structures and algorithms?)\b/i.test(message)) {
    return "DSA Discussion";
  }

  if (
    /\breact\b/i.test(message) &&
    /\bhooks?\b/i.test(message) &&
    /\b(?:explain|describe|teach|what|how)\b/i.test(message)
  ) {
    return "React Hooks Explained";
  }

  if (
    /\binterview\b/i.test(message) &&
    /\b(?:prepare|preparation|prep|practice|ready)\b/i.test(message)
  ) {
    return "Interview Preparation";
  }

  const discussion = message.match(
    /^(?:let['’]?s\s+talk about|talk about|discuss)\s+(.+)$/i,
  );
  if (discussion) {
    return `${titleCase(cleanPhrase(discussion[1]))} Discussion`;
  }

  const explanation = message.match(
    /^(?:please\s+)?(?:explain|describe)\s+(.+)$/i,
  );
  if (explanation) {
    return `${titleCase(cleanPhrase(explanation[1]))} Explained`;
  }

  return null;
};

export const proposeConversationTitle = (messages) => {
  const userMessages = messages
    .map((message) =>
      typeof message === "string" ? message : message?.content,
    )
    .filter(
      (message) => typeof message === "string" && message.trim().length > 0,
    )
    .map(cleanPhrase);

  const substantiveMessage = userMessages.find((message) => !isGreeting(message));
  if (substantiveMessage) {
    const title =
      meaningfulTitle(substantiveMessage) || titleCase(substantiveMessage);
    return {
      title: limitTitle(title),
      titleSource: "automatic",
    };
  }

  if (userMessages.length) {
    return {
      title: "General Conversation",
      titleSource: "provisional",
    };
  }

  return {
    title: DEFAULT_CONVERSATION_TITLE,
    titleSource: "default",
  };
};

export const getConversationTitleSource = (conversation) =>
  conversation.titleSource ||
  (conversation.title === DEFAULT_CONVERSATION_TITLE ? "default" : "manual");

export const canApplyConversationTitle = (conversation, proposal) => {
  const currentSource = getConversationTitleSource(conversation);
  if (currentSource === "default") {
    return proposal.titleSource === "automatic" ||
      proposal.titleSource === "provisional";
  }
  return currentSource === "provisional" && proposal.titleSource === "automatic";
};

export const getAutomaticConversationTitleFields = (conversation, messages) => {
  const proposal = proposeConversationTitle(messages);
  return canApplyConversationTitle(conversation, proposal) ? proposal : {};
};
