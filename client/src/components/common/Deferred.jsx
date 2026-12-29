import { Component, Suspense, useEffect, useState } from "react";

function Loading({ inline }) {
  const [visible, show] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => show(true), 150);
    return () => clearTimeout(timer);
  }, []);
  return visible ? <div className={inline ? "visually-hidden" : "route-loading"} role="status">Loading…</div> : null;
}

// Keep failures local to the requested feature and never render exception details.
export default class Deferred extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    const { children, inline, fallback } = this.props;
    if (this.state.failed) return fallback ?? <div role="alert" className={inline ? "chat-inline-error" : "route-loading"}>
      Could not load this view. <button type="button" onClick={() => location.reload()}>Reload page</button>
    </div>;
    return <Suspense fallback={fallback ?? <Loading inline={inline} />}>{children}</Suspense>;
  }
}
