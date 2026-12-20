import { Sparkles } from "lucide-react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useLayoutEffect, useRef } from "react";
import BrandLogo from "../common/BrandLogo.jsx";
import ThemeToggle from "../common/ThemeToggle.jsx";

const AuthLayout = () => {
  const { pathname } = useLocation();
  const authPaneRef = useRef(null);

  useLayoutEffect(() => {
    if (authPaneRef.current) authPaneRef.current.scrollTop = 0;
  }, [pathname]);

  return (
    <main className="auth-page">
      <div className="auth-layout">
        <aside aria-label="About Nexora AI" className="auth-story">
          <BrandLogo light linkTo="/chat" />
          <div className="auth-story__body">
            <span className="auth-story__eyebrow">
              A THOUGHTFUL SPACE TO THINK
            </span>
            <h1>
              Make room for
              <span>the next idea.</span>
            </h1>
            <p>
              Bring questions, ideas, and everyday work into one calm,
              considered workspace.
            </p>
            <div aria-hidden="true" className="auth-story__preview">
              <div className="auth-story__preview-header">
                <span>YOUR NEXORA WORKSPACE</span>
                <span className="auth-story__preview-dot" />
              </div>
              <div className="auth-story__preview-prompt">
                <span className="auth-story__preview-avatar">Y</span>
                <div>
                  <i />
                  <i />
                </div>
              </div>
              <div className="auth-story__preview-answer">
                <span className="auth-story__preview-mark">
                  <Sparkles size={14} />
                </span>
                <div>
                  <i />
                  <i />
                  <i />
                  <span className="auth-story__preview-highlight" />
                </div>
              </div>
            </div>
          </div>
        </aside>
        <section className="auth-pane" ref={authPaneRef}>
          <div className="auth-pane__top">
            <div className="auth-pane__actions">
              <Link className="auth-layout__guest-link" to="/chat">
                Continue as guest
              </Link>
              <ThemeToggle />
            </div>
          </div>
          <section className="auth-form-wrap">
            <Outlet />
          </section>
        </section>
      </div>
    </main>
  );
};

export default AuthLayout;
