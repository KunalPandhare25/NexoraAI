import {
  Archive,
  AlignLeft,
  Check,
  ChevronDown,
  LoaderCircle,
  MessageSquareText,
  MoreHorizontal,
  Pin,
  Plus,
  RotateCw,
  Search,
  Settings2,
  Trash2,
  X,
  Pencil,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import Button from "../common/Button.jsx";
import BrandLogo from "../common/BrandLogo.jsx";
import Modal from "../common/Modal.jsx";
import ThemeToggle from "../common/ThemeToggle.jsx";
import useAuth from "../../hooks/useAuth.js";
import useConversations from "../../hooks/useConversations.js";
import useToast from "../../hooks/useToast.js";
import ProfileMenu from "./ProfileMenu.jsx";

const AppShell = ({ children, className = "" }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const { user, isAuthenticated, logout, getErrorMessage } = useAuth();
  const {
    conversations,
    historyConversationIds,
    historyLoading,
    historyError,
    historyPagination,
    activeConversationId,
    createConversation,
    selectConversation,
    updateConversation,
    deleteConversation,
    loadConversationHistory,
    clearConversations,
  } = useConversations();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [showArchived, setShowArchived] = useState(false);
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [actionMenuId, setActionMenuId] = useState(null);
  const [editingConversation, setEditingConversation] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [deletingConversation, setDeletingConversation] = useState(null);
  const [savingAction, setSavingAction] = useState(false);

  const filteredConversations = useMemo(() => {
    const query = search.trim().toLowerCase();
    const savedConversations = historyConversationIds
      .map((id) => conversations.find((conversation) => conversation.id === id))
      .filter(Boolean);
    const guestConversations = conversations.filter(
      (conversation) =>
        conversation.source === "guest" &&
        conversation.isArchived === showArchived,
    );
    return [...guestConversations, ...savedConversations].filter(
      ({ title }) => !query || title.toLowerCase().includes(query),
    );
  }, [
    conversations,
    historyConversationIds,
    search,
    showArchived,
  ]);

  const closeSidebar = () => setSidebarOpen(false);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const timeout = window.setTimeout(() => {
      void loadConversationHistory({
        search: search.trim(),
        isArchived: showArchived,
        page: 1,
      });
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [isAuthenticated, loadConversationHistory, search, showArchived]);

  const startConversation = async () => {
    setCreatingConversation(true);
    try {
      await createConversation();
      closeSidebar();
      navigate("/chat");
    } catch (error) {
      notify({
        title: "Conversation could not be created",
        message: getErrorMessage(error, "Please try again."),
        tone: "error",
      });
    } finally {
      setCreatingConversation(false);
    }
  };

  const openConversation = (conversationId) => {
    selectConversation(conversationId);
    closeSidebar();
    navigate("/chat");
  };

  const beginRename = (conversation) => {
    setEditingConversation(conversation);
    setRenameValue(conversation.title);
    setActionMenuId(null);
  };

  const saveRename = async (event) => {
    event.preventDefault();
    if (!editingConversation || !renameValue.trim()) return;
    setSavingAction(true);
    try {
      await updateConversation(editingConversation.id, {
        title: renameValue.trim(),
      });
      notify({
        title: "Conversation renamed",
        message: "Your conversation title has been updated.",
        tone: "success",
      });
      setEditingConversation(null);
    } catch (error) {
      notify({
        title: "Rename failed",
        message: getErrorMessage(error, "Please try again."),
        tone: "error",
      });
    } finally {
      setSavingAction(false);
    }
  };

  const toggleConversationSetting = async (conversation, field) => {
    const nextValue = !conversation[field];
    setActionMenuId(null);
    try {
      await updateConversation(conversation.id, { [field]: nextValue });
    } catch (error) {
      notify({
        title: "Conversation could not be updated",
        message: getErrorMessage(error, "Please try again."),
        tone: "error",
      });
    }
  };

  const confirmDelete = async () => {
    if (!deletingConversation) return;
    setSavingAction(true);
    try {
      await deleteConversation(deletingConversation.id);
      notify({
        title: "Conversation deleted",
        message: "The conversation and its messages have been removed.",
        tone: "success",
      });
      setDeletingConversation(null);
      setActionMenuId(null);
    } catch (error) {
      notify({
        title: "Delete failed",
        message: getErrorMessage(error, "Please try again."),
        tone: "error",
      });
    } finally {
      setSavingAction(false);
    }
  };

  const loadMoreConversations = () => {
    void loadConversationHistory({
      search: search.trim(),
      isArchived: showArchived,
      page: historyPagination.page + 1,
      append: true,
    });
  };

  const retryHistory = () => {
    void loadConversationHistory({
      search: search.trim(),
      isArchived: showArchived,
      page: 1,
    });
  };

  const signOut = async () => {
    setLoggingOut(true);
    try {
      await logout();
      notify({
        title: "Signed out",
        message: "Your session has been securely closed.",
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Signed out on this device",
        message: getErrorMessage(
          error,
          "Your local session ended. Please sign in again.",
        ),
        tone: "error",
      });
    } finally {
      clearConversations();
      setLoggingOut(false);
      setConfirmingLogout(false);
      closeSidebar();
      navigate("/chat", { replace: true });
    }
  };

  return (
    <div className={`app-shell ${className}`.trim()}>
      {sidebarOpen ? (
        <button
          aria-label="Close navigation"
          className="sidebar-backdrop"
          onClick={closeSidebar}
          type="button"
        />
      ) : null}
      <aside className={`app-sidebar ${sidebarOpen ? "app-sidebar--open" : ""}`}>
        <div className="app-sidebar__brand">
          <BrandLogo />
          <button
            aria-label="Close navigation"
            className="icon-button sidebar-close"
            onClick={closeSidebar}
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        <nav aria-label="Main navigation" className="sidebar-nav">
          <NavLink
            className={({ isActive }) =>
              `sidebar-link ${isActive ? "sidebar-link--active" : ""}`
            }
            onClick={closeSidebar}
            to="/chat"
          >
            <MessageSquareText aria-hidden="true" size={18} />
            <span>Workspace</span>
          </NavLink>
          {isAuthenticated ? (
            <NavLink
              className={({ isActive }) =>
                `sidebar-link ${isActive ? "sidebar-link--active" : ""}`
              }
              onClick={closeSidebar}
              to="/settings"
            >
              <Settings2 aria-hidden="true" size={18} />
              <span>Account settings</span>
            </NavLink>
          ) : null}
        </nav>

        <button
          className="sidebar-new-chat"
          onClick={startConversation}
          disabled={creatingConversation}
          type="button"
        >
          {creatingConversation ? (
            <LoaderCircle aria-hidden="true" className="spin" size={17} />
          ) : (
            <Plus aria-hidden="true" size={17} />
          )}
          {creatingConversation ? "Creating…" : "New conversation"}
        </button>

        <label className="conversation-search">
          <Search aria-hidden="true" size={15} />
          <input
            aria-label="Search conversations"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search conversations"
            type="search"
            value={search}
          />
        </label>

        <section
          aria-label="Conversation history"
          className="conversation-history"
        >
          <div className="conversation-history__heading">
            <div className="sidebar-section-label">
              {showArchived ? "ARCHIVED" : "RECENT"}
            </div>
            {isAuthenticated ? (
              <button
                aria-label={showArchived ? "Show active chats" : "Show archived chats"}
                className="conversation-filter-button"
                onClick={() => setShowArchived((current) => !current)}
                type="button"
              >
                {showArchived ? "Active" : "Archived"}
                <ChevronDown
                  aria-hidden="true"
                  className={showArchived ? "conversation-filter-button__icon--open" : ""}
                  size={13}
                />
              </button>
            ) : null}
          </div>
          {historyLoading && !filteredConversations.length ? (
            <p className="conversation-empty conversation-empty--loading">
              <LoaderCircle aria-hidden="true" className="spin" size={14} />
              Loading conversations…
            </p>
          ) : null}
          {historyError ? (
            <div className="conversation-history-error" role="alert">
              <p>{historyError}</p>
              <button onClick={retryHistory} type="button">
                <RotateCw aria-hidden="true" size={13} />
                Retry
              </button>
            </div>
          ) : null}
          {filteredConversations.length ? (
            <div className="conversation-list">
              {filteredConversations.map((conversation) => (
                <div className="conversation-row" key={conversation.id}>
                  <button
                    aria-current={
                      conversation.id === activeConversationId ? "page" : undefined
                    }
                    className={`conversation-list__item ${
                      conversation.id === activeConversationId
                        ? "conversation-list__item--active"
                        : ""
                    }`}
                    onClick={() => openConversation(conversation.id)}
                    title={conversation.title}
                    type="button"
                  >
                    {conversation.isPinned ? (
                      <Pin aria-hidden="true" size={14} />
                    ) : (
                      <MessageSquareText aria-hidden="true" size={15} />
                    )}
                    <span>{conversation.title}</span>
                  </button>
                  <button
                    aria-expanded={actionMenuId === conversation.id}
                    aria-label={`Actions for ${conversation.title}`}
                    className="conversation-row__actions"
                    onClick={() =>
                      setActionMenuId((current) =>
                        current === conversation.id ? null : conversation.id,
                      )
                    }
                    type="button"
                  >
                    <MoreHorizontal aria-hidden="true" size={17} />
                  </button>
                  {actionMenuId === conversation.id ? (
                    <div className="conversation-action-menu" role="menu">
                      <button
                        onClick={() => beginRename(conversation)}
                        role="menuitem"
                        type="button"
                      >
                        <Pencil aria-hidden="true" size={14} />
                        Rename
                      </button>
                      <button
                        onClick={() =>
                          void toggleConversationSetting(conversation, "isPinned")
                        }
                        role="menuitem"
                        type="button"
                      >
                        <Pin aria-hidden="true" size={14} />
                        {conversation.isPinned ? "Unpin" : "Pin"}
                      </button>
                      <button
                        onClick={() =>
                          void toggleConversationSetting(conversation, "isArchived")
                        }
                        role="menuitem"
                        type="button"
                      >
                        <Archive aria-hidden="true" size={14} />
                        {conversation.isArchived ? "Unarchive" : "Archive"}
                      </button>
                      <button
                        className="conversation-action-menu__danger"
                        onClick={() => {
                          setDeletingConversation(conversation);
                          setActionMenuId(null);
                        }}
                        role="menuitem"
                        type="button"
                      >
                        <Trash2 aria-hidden="true" size={14} />
                        Delete
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="conversation-empty">
              {historyLoading
                ? ""
                : search
                ? "No matching conversations."
                : showArchived
                  ? "Archived conversations will appear here."
                  : "Your conversations will appear here."}
            </p>
          )}
          {historyPagination.hasNextPage ? (
            <button
              className="conversation-load-more"
              disabled={historyLoading}
              onClick={loadMoreConversations}
              type="button"
            >
              {historyLoading ? "Loading…" : "Load more"}
            </button>
          ) : null}
        </section>

        <div className="sidebar-lower">
          <div className="sidebar-version">
            <span className="sidebar-version__mark">N</span>
            <span>Nexora AI</span>
          </div>
        </div>
      </aside>

      <section className="app-main">
        <header className="app-topbar">
          <div className="app-topbar__left">
            <button
              aria-expanded={sidebarOpen}
              aria-label={sidebarOpen ? "Close navigation" : "Open navigation"}
              className="icon-button mobile-menu-button"
              onClick={() => setSidebarOpen((current) => !current)}
              type="button"
            >
              <AlignLeft aria-hidden="true" size={19} />
            </button>
            <div className="app-topbar__brand-mobile">
              <BrandLogo />
            </div>
          </div>
          <div className="app-topbar__actions">
            {!isAuthenticated ? (
              <div className="app-topbar__guest-actions">
                <Link className="topbar-auth-link" to="/login">
                  Log in
                </Link>
                <Link className="topbar-signup-link" to="/register">
                  Sign up
                </Link>
              </div>
            ) : null}
            <ThemeToggle />
            {isAuthenticated && user ? (
              <ProfileMenu
                onLogout={() => setConfirmingLogout(true)}
                user={user}
              />
            ) : null}
          </div>
        </header>
        {children}
      </section>

      <Modal
        description="You can return to your workspace as a guest at any time."
        onClose={() => setConfirmingLogout(false)}
        open={confirmingLogout}
        title="Sign out of Nexora AI?"
      >
        <div className="modal__actions">
          <Button
            onClick={() => setConfirmingLogout(false)}
            variant="secondary"
          >
            Stay signed in
          </Button>
          <Button loading={loggingOut} onClick={signOut} variant="danger">
            Sign out
          </Button>
        </div>
      </Modal>
      <Modal
        description="This updates the title only. Your conversation messages stay unchanged."
        onClose={() => setEditingConversation(null)}
        open={Boolean(editingConversation)}
        title="Rename conversation"
      >
        <form className="conversation-modal-form" onSubmit={saveRename}>
          <label htmlFor="conversation-rename">Conversation title</label>
          <input
            autoFocus
            id="conversation-rename"
            maxLength={120}
            onChange={(event) => setRenameValue(event.target.value)}
            value={renameValue}
          />
          <div className="modal__actions">
            <Button
              onClick={() => setEditingConversation(null)}
              variant="secondary"
            >
              Cancel
            </Button>
            <Button
              disabled={!renameValue.trim()}
              loading={savingAction}
              type="submit"
            >
              <Check aria-hidden="true" size={15} />
              Save title
            </Button>
          </div>
        </form>
      </Modal>
      <Modal
        description="This permanently removes the conversation and all of its messages."
        onClose={() => setDeletingConversation(null)}
        open={Boolean(deletingConversation)}
        title="Delete conversation?"
      >
        <div className="modal__actions">
          <Button
            onClick={() => setDeletingConversation(null)}
            variant="secondary"
          >
            Cancel
          </Button>
          <Button
            loading={savingAction}
            onClick={confirmDelete}
            variant="danger"
          >
            <Trash2 aria-hidden="true" size={15} />
            Delete
          </Button>
        </div>
      </Modal>
    </div>
  );
};

export default AppShell;
