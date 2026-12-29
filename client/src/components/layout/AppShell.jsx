import api from "../../services/api.js";
import { projectPath } from "../../services/projects.js";
import ExportDialog from "../chat/ExportDialog.jsx";
import Deferred from "../common/Deferred.jsx";
import ProjectSidebar from "../projects/ProjectSidebar.jsx";
import { ChatActivator, ConversationDrag, Destination, MoveDialog } from "../projects/ConversationDrag.jsx";
import { groupChats, visibleChats } from "../../services/sidebarChats.js";
import {
  Archive,
  Download,
  FolderInput,
  Share2,
  Bookmark,
  ArchiveRestore,
  AlignLeft,
  Check,
  ChevronDown,
  LoaderCircle,
  PanelLeftClose,
  PanelLeftOpen,
  MoreHorizontal,
  Pin,
  Plus,
  RotateCw,
  Search,
  Settings,
  Trash2,
  X,
  Pencil,
} from "lucide-react";
import { lazy, useEffect, useMemo, useState } from "react";
import { Link, NavLink, useNavigate, useParams } from "react-router-dom";
import Button from "../common/Button.jsx";
import BrandLogo from "../common/BrandLogo.jsx";
import Modal from "../common/Modal.jsx";
import ThemeToggle from "../common/ThemeToggle.jsx";
import useAuth from "../../hooks/useAuth.js";
import useConversations from "../../hooks/useConversations.js";
import useToast from "../../hooks/useToast.js";
import ProfileMenu from "./ProfileMenu.jsx";

const ChatSearch = lazy(() => import("../chat/ChatSearch.jsx"));

const ShareDialog = lazy(() => import("../chat/ShareDialog.jsx"));
const SearchFile = lazy(() => import("../projects/ProjectFiles.jsx").then(m => ({ default: m.SearchFile })));

const AppShell = ({ children, chatAction, chatTitle, className = "" }) => {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("nexora-sidebar-collapsed") === "true";
    } catch {
      return false;
    }
  });
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { projectId } = useParams();
  const [searchFile, setSearchFile] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [exporting, setExporting] = useState(null);
  const [sharing, setSharing] = useState(null);
  const [relocating, setRelocating] = useState(null);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const { user, isAuthenticated, logout, getErrorMessage } = useAuth();
  const {
    conversations,
    exportSelections,
    historyConversationIds,
    historyLoading,
    historyError,
    historyPagination,
    activeConversationId,
    createConversation,
    moveConversation, mergeProjectChats,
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

  const [pinsOpen, setPinsOpen] = useState(true);
  const [pendingPins, setPendingPins] = useState(() => new Map());

  const [pendingMoves, setPendingMoves] = useState(() => new Set());
  const filteredConversations = useMemo(() => {
    const byId = new Map(conversations.map(chat => [chat.id, chat]));
    const saved = historyConversationIds.map(id => byId.get(id)).filter(Boolean);
    const guests = conversations.filter(chat => chat.source === "guest");
    return visibleChats([...guests, ...saved], showArchived, pendingMoves, "");
  }, [conversations, historyConversationIds, pendingMoves, showArchived]);

  const { pinned, recent } = useMemo(
    () => showArchived ? { pinned: [], recent: filteredConversations }
      : groupChats(filteredConversations, pendingPins),
    [filteredConversations, pendingPins, showArchived],
  );

  const closeSidebar = () => {
    setActionMenuId(null);
    setSidebarOpen(false);
  };

  const toggleSidebar = () => {
    setActionMenuId(null);
    setCollapsed(!collapsed);
    try {
      localStorage.setItem("nexora-sidebar-collapsed", String(!collapsed));
    } catch {
      // The current view still works when browser storage is unavailable.
    }
  };

  const handleSidebarKey = event => {
    if (event.key !== "Escape" || !actionMenuId) return;
    const trigger = event.currentTarget.querySelector(
      '.conversation-row__actions[aria-expanded="true"], .project-actions[aria-expanded="true"]',
    );
    setActionMenuId(null);
    trigger?.focus();
  };

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const timeout = window.setTimeout(() => {
      void loadConversationHistory({
        reusePending: true,
        search: "",
        isArchived: showArchived,
        page: 1,
      });
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [isAuthenticated, loadConversationHistory, showArchived]);

  useEffect(() => {
    const shortcut = event => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      if (!editingConversation && !deletingConversation && !confirmingLogout &&
          !document.querySelector('dialog[open], [role="dialog"]')) setSearchOpen(true);
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [editingConversation, deletingConversation, confirmingLogout]);

  const startConversation = async projectId => {
    setCreatingConversation(true);
    try {
      await createConversation({ projectId });
      setShowArchived(false);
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

  const moveChat = async conversation => {
    const { id } = conversation;
    if (pendingMoves.has(id)) return;
    const isArchived = !conversation.isArchived;
    setActionMenuId(null);
    setPendingMoves(previous => new Set(previous).add(id));
    try {
      const { closedActive } = await updateConversation(id, { isArchived });
      if (closedActive) {
        closeSidebar();
        navigate("/chat");
      }
      notify({ title: isArchived ? "Chat archived" : "Chat unarchived", tone: "success" });
    } catch (error) {
      notify({
        title: "Operation failed",
        message: getErrorMessage(error, "Please try again."),
        tone: "error",
      });
    } finally {
      setPendingMoves(previous => {
        const next = new Set(previous);
        next.delete(id);
        return next;
      });
    }
  };

  const togglePin = async conversation => {
    const nextValue = !conversation.isPinned;
    if (pendingPins.has(conversation.id)) return;
    if (nextValue) setPinsOpen(true);
    setPendingPins(previous => new Map(previous).set(conversation.id, {
      isPinned: nextValue, pinnedAt: nextValue ? new Date() : null,
    }));
    setActionMenuId(null);
    try {
      await updateConversation(conversation.id, { isPinned: nextValue });
    } catch (error) {
      notify({
        title: "Conversation could not be updated",
        message: getErrorMessage(error, "Please try again."),
        tone: "error",
      });
    } finally {
      setPendingPins(previous => {
        const next = new Map(previous);
        next.delete(conversation.id);
        return next;
      });
    }
  };

  const relocate = async (chat, target) => {
    try {
      const result = await moveConversation(chat.id, target.projectId);
      if (!result) return;
      notify({
        title: "Moved to " + target.name,
        action: async () => {
          try {
            await result.undo();
            notify({ title: "Move undone" });
          } catch {
            notify({ title: "Could not undo this move", tone: "error" });
          }
        },
      });
    } catch (error) {
      notify({ title: "Conversation move failed", tone: "error",
        message: getErrorMessage(error, "Your chat stayed in its previous location.") });
    }
  };

  const moveOption = (chat, menu = false) => isAuthenticated && chat.source === "persistent" && (
    <button type="button" role={menu ? "menuitem" : undefined} disabled={chat.moving}
      onClick={() => { setActionMenuId(null); setRelocating(chat); }}>
      <FolderInput size={14} aria-hidden="true" /> Move to Project
    </button>
  );

  const renderConversation = (conversation) => (
    <div className="conversation-row" key={conversation.id}>
      <ChatActivator chat={conversation}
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
        {conversation.isPinned && <Pin aria-hidden="true" size={13} />}
        <span>{conversation.title}</span>
      </ChatActivator>
      <button
        aria-expanded={actionMenuId === (conversation.menuKey || conversation.id)}
        aria-label={`Actions for ${conversation.title}`}
        className="conversation-row__actions"
        disabled={conversation.pinning || conversation.moving}
        aria-busy={Boolean(conversation.pinning)}
        onClick={() =>
          setActionMenuId((current) =>
            current === (conversation.menuKey || conversation.id) ? null : conversation.menuKey || conversation.id,
          )
        }
        type="button"
      >
        {conversation.pinning ? (
          <LoaderCircle aria-label="Updating pin" className="spin" size={15} />
        ) : <MoreHorizontal aria-hidden="true" size={17} />}
      </button>
      {actionMenuId === (conversation.menuKey || conversation.id) ? (
        <div className="conversation-action-menu" role="menu">
          {isAuthenticated && conversation.source === "persistent" && (
            <button role="menuitem" type="button" onClick={() => {
              setActionMenuId(null);
              setSharing(conversation.id);
            }}>
              <Share2 size={14} aria-hidden="true" /> Share Chat
            </button>
          )}
          <button
            onClick={() => beginRename(conversation)}
            role="menuitem"
            type="button"
          >
            <Pencil aria-hidden="true" size={14} />
            Rename
          </button>
          {conversation.projectId && <button type="button" role="menuitem" disabled={conversation.moving}
            onClick={async () => {
              setActionMenuId(null);
              const excluded = !conversation.excludedFromProjectMemory;
              try {
                await api.patch(projectPath(conversation.projectId) + "/memory", {
                  changes: [{ id: conversation.id, excluded }],
                });
                mergeProjectChats([{ id: conversation.id, excludedFromProjectMemory: excluded }]);
                notify({ title: excluded ? "Excluded from project memory" : "Included in project memory" });
              } catch {
                notify({ title: "Could not update project memory", tone: "error" });
              }
            }}>
            {conversation.excludedFromProjectMemory ? "Include in project memory" : "Exclude from project memory"}
          </button>}
          {moveOption(conversation, true)}
          <button
            onClick={() =>
              void togglePin(conversation)
            }
            role="menuitem"
            type="button"
          >
            <Pin aria-hidden="true" size={14} />
            {conversation.isPinned ? "Unpin Chat" : "Pin Chat"}
          </button>
          <button
            onClick={() =>
              void moveChat(conversation)
            }
            role="menuitem"
            type="button"
          >
            <Archive aria-hidden="true" size={14} />
            Archive Chat
          </button>
          <button
            onClick={() => { setActionMenuId(null); setExporting(conversation); }}
            role="menuitem" type="button"
          >
            <Download aria-hidden="true" size={14} /> Export Chat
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
  );

  const renderArchived = (conversation, sidebar = false) => (
    <article key={conversation.id} className="archive-entry">
      {sidebar === true && conversation.source === "persistent"
        ? <ChatActivator chat={conversation} className="archive-drag" onClick={() => setRelocating(conversation)}>
            {conversation.title}
          </ChatActivator>
        : <strong>{conversation.title}</strong>}
      <small>{conversation.archivedAt
        ? "Archived " + new Date(conversation.archivedAt).toLocaleDateString(undefined, { dateStyle: "medium" })
        : "Archive date unavailable"}</small>
      <div>
        <button type="button" onClick={() => void moveChat(conversation)}>
          <ArchiveRestore size={14} aria-hidden="true" /> Unarchive
        </button>
        {moveOption(conversation)}
        <button type="button" onClick={() => setExporting(conversation)}>
          <Download size={14} aria-hidden="true" /> Export Chat
        </button>
        {isAuthenticated && conversation.source === "persistent" && (
          <button type="button" onClick={() => setSharing(conversation.id)}>
            <Share2 size={14} aria-hidden="true" /> Share Chat
          </button>
        )}
        <button type="button" onClick={() => setDeletingConversation(conversation)}>
          <Trash2 size={13} aria-hidden="true" /> Delete
        </button>
      </div>
    </article>
  );

  const confirmDelete = async () => {
    if (!deletingConversation || savingAction) return;
    setSavingAction(true);
    try {
      await deleteConversation(deletingConversation.id);
      window.dispatchEvent(new Event("shares-changed"));
      notify({
        title: "Conversation deleted",
        message: "The conversation and its messages have been removed.",
        tone: "success",
      });
      setDeletingConversation(null);
      setActionMenuId(null);
    } catch (error) {
      notify({
        title: "Operation failed",
        message: getErrorMessage(error, "Please try again."),
        tone: "error",
      });
    } finally {
      setSavingAction(false);
    }
  };

  const loadMoreConversations = () => {
    void loadConversationHistory({
      search: "",
      isArchived: showArchived,
      page: historyPagination.page + 1,
      append: true,
    });
  };

  const retryHistory = () => {
    void loadConversationHistory({
      search: "",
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
    <div className={`app-shell ${collapsed ? "app-shell--compact" : ""} ${className}`.trim()}>
      {sidebarOpen ? (
        <button
          aria-label="Close navigation"
          className="sidebar-backdrop"
          onClick={closeSidebar}
          type="button"
        />
      ) : null}
      <aside onKeyDown={handleSidebarKey} className={`app-sidebar ${sidebarOpen ? "app-sidebar--open" : ""}`}>
        <div className="app-sidebar__brand">
          <BrandLogo linkTo="/chat" onClick={() => { setShowArchived(false); closeSidebar(); }} />
          <button className="sidebar-toggle" type="button" aria-label={toggleLabel}
            title={toggleLabel} aria-expanded={!collapsed} onClick={toggleSidebar}>
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
          <button
            aria-label="Close navigation"
            className="icon-button sidebar-close"
            onClick={closeSidebar}
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        <button
          className="sidebar-new-chat"
          aria-label={creatingConversation ? "Creating chat" : "New chat"}
          title="New chat"
          onClick={() => startConversation()}
          disabled={creatingConversation}
          type="button"
        >
          {creatingConversation ? (
            <LoaderCircle aria-hidden="true" className="spin" size={17} />
          ) : (
            <Plus aria-hidden="true" size={17} />
          )}
          <span>{creatingConversation ? "Creating..." : "New chat"}</span>
        </button>

        <button type="button" className="conversation-search" aria-haspopup="dialog"
          aria-label={showArchived ? "Search archived chats" : "Search chats"}
          title={showArchived ? "Search archived chats" : "Search chats"}
          aria-keyshortcuts="Control+k Meta+k" onClick={() => setSearchOpen(true)}>
          <Search aria-hidden="true" size={15} />
          <span>{showArchived ? "Search archived chats" : "Search chats"}</span>
          <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? "Cmd" : "Ctrl"} K</kbd>
        </button>

        <ConversationDrag onMove={relocate} closeMenu={() => setActionMenuId(null)}>
          {pinned.length > 0 && (
            <section className="sidebar-pins" aria-label="Pinned">
              <button className="sidebar-section-label sidebar-pins__toggle"
                type="button" aria-expanded={pinsOpen} aria-controls="pinned-chat-list"
                onClick={() => setPinsOpen(open => !open)}>
                Pinned
                <ChevronDown aria-hidden="true" size={13} />
              </button>
              <div id="pinned-chat-list" hidden={!pinsOpen}>
                <div className="conversation-list">{pinned.map(renderConversation)}</div>
              </div>
            </section>
          )}
          <ProjectSidebar key={user?.id || "guest"} closeSidebar={closeSidebar}
            startConversation={startConversation} creating={creatingConversation}
            pinned={pinned} renderConversation={renderConversation} menu={actionMenuId} setMenu={setActionMenuId} />
          <Destination>
          <div className="conversation-history__heading">
            <div className="sidebar-section-label">
              {showArchived ? "Archived" : "Recent"}
            </div>
            <button
                aria-label={showArchived ? "Show active chats" : "Show archived chats"}
                className="conversation-filter-button"
                onClick={() => {
                  setActionMenuId(null);
                  setShowArchived(current => !current);
                }}
                type="button"
              >
                {showArchived ? "Recent" : "Archived"}
                <ChevronDown
                  aria-hidden="true"
                  className={showArchived ? "conversation-filter-button__icon--open" : ""}
                  size={13}
                />
              </button>
          </div>
          {pendingMoves.size > 0 && (
            <p className="conversation-empty conversation-empty--loading" role="status">
              <LoaderCircle className="spin" size={14} aria-hidden="true" /> Updating chats...
            </p>
          )}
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
          {recent.length ? (
            <div className="conversation-list">
              {recent.map(showArchived ? chat => renderArchived(chat, true) : renderConversation)}
            </div>
          ) : (
            <p className="conversation-empty">
              {historyLoading || pendingMoves.size || historyError
                ? ""
                : pinned.length
                ? "No recent chats"
                : showArchived
                  ? "No archived chats"
                  : "No recent chats"}
            </p>
          )}
          {isAuthenticated && historyPagination.hasNextPage ? (
            <button
              className="conversation-load-more"
              disabled={historyLoading || pendingMoves.size > 0}
              onClick={loadMoreConversations}
              type="button"
            >
              {historyLoading ? "Loading…" : "Load more"}
            </button>
          ) : null}
          </Destination>
        </ConversationDrag>

        <footer className="sidebar-footer">
          <div className="sidebar-version">
            <span className="sidebar-version__mark" aria-hidden="true">N</span>
            <span>Nexora AI</span>
          </div>
          <NavLink
            aria-label="Saved Messages"
            className="sidebar-footer__action"
            onClick={closeSidebar}
            to={isAuthenticated ? "/saved" : "/saved/temporary"}
          >
            <Bookmark aria-hidden="true" size={18} />
          </NavLink>
          {isAuthenticated ? (
            <NavLink
              aria-label="Settings"
              className="sidebar-footer__action"
              onClick={closeSidebar}
              to="/settings"
            >
              <Settings aria-hidden="true" size={18} />
            </NavLink>
          ) : null}
        </footer>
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
            {chatTitle ? <h1 className="chat-title" title={chatTitle}>{chatTitle}</h1> : (
              <div className="app-topbar__brand-mobile"><BrandLogo /></div>
            )}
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
            {chatAction}
            {!isAuthenticated && !chatAction && <ThemeToggle />}
            {isAuthenticated && user ? (
              <ProfileMenu
                onLogout={() => setConfirmingLogout(true)}
                user={user}
              />
            ) : null}
          </div>
        </header>
        {typeof children === "function"
          ? children({
              requestSignOut: () => setConfirmingLogout(true),
              openProjectSearch: () => setSearchOpen(true),
              renderArchived, startConversation, creatingConversation,
            })
          : children}
      </section>

      {relocating && isAuthenticated && conversations.some(chat => chat.id === relocating.id) && (
        <MoveDialog chat={relocating} onClose={() => setRelocating(null)} onMove={relocate} />
      )}
      <Deferred inline>
        {sharing && isAuthenticated && conversations.some(chat => chat.id === sharing) && (
          <ShareDialog conversationId={sharing} selection={exportSelections.current.get(sharing)}
            onClose={() => setSharing(null)} />
        )}
        {exporting && conversations.some(chat => chat.id === exporting.id) && (
          <ExportDialog chat={exporting} selection={exportSelections.current.get(exporting.id)}
            onClose={() => setExporting(null)} />
        )}
        {searchFile && isAuthenticated && <SearchFile target={searchFile} onClose={() => setSearchFile(null)} />}
        {searchOpen && (
          <ChatSearch key={user?.id || "guest"} authenticated={isAuthenticated}
            currentProject={projectId} onFile={target => {
              setSearchOpen(false);
              closeSidebar();
              setSearchFile(target);
            }}
            archived={showArchived} onClose={() => setSearchOpen(false)}
            onOpen={archived => {
              setSearchOpen(false);
              setShowArchived(archived);
              closeSidebar();
              navigate("/chat");
            }} />
        )}
      </Deferred>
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
          <Button className="auth-signout" loading={loggingOut} onClick={signOut} variant="danger">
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
        description={'Permanently delete "' + deletingConversation?.title + '" and all its messages? This cannot be undone.'}
        onClose={() => { if (!savingAction) setDeletingConversation(null); }}
        open={Boolean(deletingConversation)}
        title="Delete conversation?"
      >
        <div className="modal__actions">
          <Button
            disabled={savingAction}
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
