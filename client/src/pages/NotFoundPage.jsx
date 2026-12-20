import { ArrowLeft, Compass } from "lucide-react";
import { Link } from "react-router-dom";
import BrandLogo from "../components/common/BrandLogo.jsx";
import Button from "../components/common/Button.jsx";
import ThemeToggle from "../components/common/ThemeToggle.jsx";

const NotFoundPage = () => (
  <main className="not-found-page">
    <header className="not-found-page__header">
      <BrandLogo />
      <ThemeToggle />
    </header>
    <section className="not-found-card">
      <span className="not-found-card__icon">
        <Compass aria-hidden="true" size={23} />
      </span>
      <span className="section-kicker">OFF THE MAP</span>
      <h1>We can&apos;t find that space.</h1>
      <p>The page you&apos;re looking for may have moved or never existed.</p>
      <Button as={Link} to="/" variant="secondary">
        <ArrowLeft aria-hidden="true" size={16} />
        Back to the start
      </Button>
    </section>
  </main>
);

export default NotFoundPage;
