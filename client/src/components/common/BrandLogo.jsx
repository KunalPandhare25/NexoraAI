import { Link } from "react-router-dom";
import mark from "../../assets/nexora-mark.svg";

const BrandLogo = ({ light = false, linkTo = "/", onClick }) => (
  <Link
    aria-label="Nexora AI home"
    className={`brand-logo ${light ? "brand-logo--light" : ""}`}
    to={linkTo}
    onClick={onClick}
  >
    <img alt="" className="brand-logo__mark" height="42" src={mark} width="42" />
    <span className="brand-logo__wordmark">
      <strong>Nexora</strong>
      <span>AI</span>
    </span>
  </Link>
);

export default BrandLogo;
