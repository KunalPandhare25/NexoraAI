import { ArrowLeft, Database, Link2, LogOut, Minus, Palette, Plus, RotateCcw, ShieldCheck, UserRound } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import AppShell from "../components/layout/AppShell.jsx";
import SharedLinks from "../components/chat/SharedLinks.jsx";
import Button from "../components/common/Button.jsx";
import useAuth from "../hooks/useAuth.js";
import useTheme from "../hooks/useTheme.js";
import { interfaceScales, textSizes } from "../services/appearance.js";
import "../styles/settings.css";

const categories = [
  ["account", "Account", UserRound],
  ["appearance", "Appearance", Palette],
  ["security", "Security", ShieldCheck],
  ["links", "Shared Links", Link2],
  ["privacy", "Privacy and Data", Database],
];

function Appearance() {
  const { appearance, updateAppearance, resetAppearance } = useTheme();
  const index = interfaceScales.indexOf(appearance.scale);
  return (
    <div className="appearance">
      <fieldset className="theme-options">
        <legend>Theme</legend>
        {["Light", "Dark", "System"].map(label => {
          const value = label.toLowerCase();
          return (
            <label key={value}>
              <span aria-hidden="true" className={"theme-sample theme-sample--" + value} />
              <input type="radio" name="theme" checked={appearance.theme === value}
                onChange={() => updateAppearance({ theme: value })} />
              {label}
            </label>
          );
        })}
      </fieldset>
      <div className="settings-row">
        <label htmlFor="interface-scale">Interface scale</label>
        <div className="scale-controls">
          <button type="button" aria-label="Decrease interface scale" disabled={index === 0}
            onClick={() => updateAppearance({ scale: interfaceScales[index - 1] })}>
            <Minus size={16} aria-hidden="true" />
          </button>
          <select id="interface-scale" value={appearance.scale}
            onChange={event => updateAppearance({ scale: Number(event.target.value) })}>
            {interfaceScales.map(scale => <option key={scale} value={scale}>{scale}%</option>)}
          </select>
          <button type="button" aria-label="Increase interface scale" disabled={index === interfaceScales.length - 1}
            onClick={() => updateAppearance({ scale: interfaceScales[index + 1] })}>
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="settings-row">
        <label htmlFor="conversation-text">Conversation text</label>
        <select id="conversation-text" value={appearance.text}
          onChange={event => updateAppearance({ text: Number(event.target.value) })}>
          {textSizes.map((size, i) => <option key={size} value={size}>
            {["Small", "Default", "Large"][i]} ({size}px)
          </option>)}
        </select>
      </div>
      <p>Preview how messages will look in your conversations.</p>
      <Button variant="secondary" size="small" onClick={resetAppearance}>
        <RotateCcw size={14} aria-hidden="true" /> Reset to defaults
      </Button>
    </div>
  );
}

function Account({ user }) {
  return (
    <dl className="settings-profile">
      <div className="settings-row"><dt>Full name</dt><dd>{user.fullName}</dd></div>
      <div className="settings-row"><dt>Email address</dt><dd>{user.email}</dd></div>
      <div className="settings-row"><dt>Account type</dt>
        <dd>{user.role === "admin" ? "Administrator" : "Personal account"}</dd>
      </div>
    </dl>
  );
}

function Privacy() {
  return (
    <div className="settings-info">
      <h3>Conversation history</h3>
      <p>Use a chat’s menu to export a copy, archive it or delete it. Archived chats stay in your account.</p>
      <Link to="/chat">Open workspace</Link>
      <h3>Project memory</h3>
      <p>To leave a conversation out of project memory, open its menu and choose “Exclude from project memory”.</p>
      <h3>Shared snapshots</h3>
      <p>Anyone with an active link can read the snapshot. Revoke a link to stop access through it.</p>
      <Link to="?section=links">Manage shared links</Link>
      <h3>Saved messages</h3>
      <p>Remove bookmarks and manage your notes in Saved Messages.</p>
      <Link to="/saved">Open saved messages</Link>
    </div>
  );
}

export default function SettingsPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [active, title] = categories.find(([id]) => id === params.get("section")) || categories[0];
  return (
    <AppShell chatTitle="Settings">
      {({ requestSignOut }) => (
        <main className="app-content settings-content">
          <div className="settings-page">
            <nav aria-label="Settings categories" className="settings-nav">
              {categories.map(([id, label, Icon]) => (
                <Link key={id} to={"?section=" + id} aria-current={id === active ? "page" : undefined}>
                  <Icon size={17} aria-hidden="true" /> {label}
                </Link>
              ))}
              <select aria-label="Settings category" value={active}
                onChange={event => setParams({ section: event.target.value })}>
                {categories.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
              <Link className="settings-back" to="/chat" aria-label="Back to workspace">
                <ArrowLeft size={16} aria-hidden="true" /><span>Back to workspace</span>
              </Link>
            </nav>
            <section className="settings-panel" aria-labelledby="settings-title">
              <h2 id="settings-title">{title}</h2>
              {active === "account" && <Account user={user} />}
              {active === "appearance" && <Appearance />}
              {active === "security" && (
                <div className="settings-info">
                  <h3>Current session</h3>
                  <p>Signed in as {user.email}. Sign out when you finish using a shared device.</p>
                  <h3>Access to shared chats</h3>
                  <p>Signing out leaves shared links active. You can revoke them individually.</p>
                  <Link to="?section=links">Review shared links</Link>
                </div>
              )}
              {active === "links" && <SharedLinks key={user.id} />}
              {active === "privacy" && <Privacy />}
              {(active === "account" || active === "security") && (
                <Button className="settings-signout" variant="secondary" size="small" onClick={requestSignOut}>
                  <LogOut size={15} aria-hidden="true" /> Sign out
                </Button>
              )}
            </section>
          </div>
        </main>
      )}
    </AppShell>
  );
}
