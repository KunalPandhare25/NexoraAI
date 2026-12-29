import { Bookmark } from "lucide-react";
import { useState } from "react";
import useConversations from "../../hooks/useConversations.js";
import useToast from "../../hooks/useToast.js";
import api from "../../services/api.js";
import { toggleBookmark } from "../../services/bookmarks.js";

export default function BookmarkButton({ chat, message, showLabel = false }) {
  const [pending, setPending] = useState(null);
  const { setMessageBookmark } = useConversations();
  const { notify } = useToast();
  if (!chat || (chat.source !== "guest" && !/^[a-f\d]{24}$/i.test(message.id))) return null;
  const saved = pending ?? Boolean(message.bookmarkId);
  const label = saved ? "Remove bookmark" : "Save message";
  async function toggle() {
    try {
      await toggleBookmark(chat, message, api, setPending, setMessageBookmark);
      notify({ title: message.bookmarkId ? "Bookmark removed" :
        chat.source === "guest" ? "Saved for this session" : "Message saved" });
    } catch {
      notify({ title: "Could not update bookmark", tone: "error" });
    }
  }
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={saved}
      disabled={pending !== null} onClick={toggle}>
      <Bookmark aria-hidden="true" size={15} fill={saved ? "currentColor" : "none"} />
      {showLabel && label}
    </button>
  );
}
