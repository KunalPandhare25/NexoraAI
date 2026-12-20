import { ArrowLeft, ShieldCheck, UserRound } from "lucide-react";
import { Link } from "react-router-dom";
import AppShell from "../components/layout/AppShell.jsx";
import useAuth from "../hooks/useAuth.js";

const SettingsPage = () => {
  const { user } = useAuth();

  return (
    <AppShell>
      <main className="app-content settings-content">
        <div className="settings-page">
          <Link className="settings-back-link" to="/chat">
            <ArrowLeft aria-hidden="true" size={15} />
            Back to workspace
          </Link>
          <div className="settings-heading">
            <span className="section-kicker">YOUR ACCOUNT</span>
            <h1>Account settings</h1>
            <p>Review the profile connected to your Nexora AI account.</p>
          </div>
          <section aria-labelledby="profile-heading" className="settings-card">
            <div className="settings-card__icon">
              <UserRound aria-hidden="true" size={19} />
            </div>
            <div className="settings-card__heading">
              <h2 id="profile-heading">Profile</h2>
              <p>Account details are managed securely with your signed-in session.</p>
            </div>
            <dl className="settings-profile">
              <div>
                <dt>Full name</dt>
                <dd>{user.fullName}</dd>
              </div>
              <div>
                <dt>Email address</dt>
                <dd>{user.email}</dd>
              </div>
              <div>
                <dt>Account type</dt>
                <dd>{user.role === "admin" ? "Administrator" : "Personal account"}</dd>
              </div>
            </dl>
          </section>
          <p className="settings-security-note">
            <ShieldCheck aria-hidden="true" size={16} />
            Your account profile is available only while you are signed in.
          </p>
        </div>
      </main>
    </AppShell>
  );
};

export default SettingsPage;
