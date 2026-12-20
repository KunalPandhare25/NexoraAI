import { ChevronDown, LogOut, Settings2, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

const initialsFor = (name = "") =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "N";

const ProfileMenu = ({ user, onLogout }) => {
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    const closeOnOutsideClick = (event) => {
      if (!menuRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  return (
    <div className="profile-menu" ref={menuRef}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        className="profile-trigger"
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <span className="avatar">{initialsFor(user.fullName)}</span>
        <span className="profile-trigger__name">{user.fullName}</span>
        <ChevronDown aria-hidden="true" size={15} />
      </button>
      {open ? (
        <div className="profile-dropdown" role="menu">
          <div className="profile-dropdown__identity">
            <span className="profile-dropdown__name">{user.fullName}</span>
            <span className="profile-dropdown__email">{user.email}</span>
            <span className="profile-dropdown__role">
              <UserRound aria-hidden="true" size={12} />
              {user.role === "admin" ? "Administrator" : "Personal account"}
            </span>
          </div>
          <Link
            className="profile-dropdown__link"
            onClick={() => setOpen(false)}
            role="menuitem"
            to="/settings"
          >
            <Settings2 aria-hidden="true" size={16} />
            Account settings
          </Link>
          <button
            className="profile-dropdown__action"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            role="menuitem"
            type="button"
          >
            <LogOut aria-hidden="true" size={16} />
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
};

export default ProfileMenu;
