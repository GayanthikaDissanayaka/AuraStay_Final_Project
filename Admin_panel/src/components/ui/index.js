// Shared admin UI building blocks. Styling lives in src/styles/components.css.
import React from "react";
import { X, Inbox } from "lucide-react";

const cx = (...parts) => parts.filter(Boolean).join(" ");

export const PageHeader = ({ icon: Icon, title, subtitle, actions, className }) => (
  <div className={cx("ui-page-header", className)}>
    <div>
      <h2 className="ui-page-header__title">
        {Icon && <Icon size={22} aria-hidden="true" />}
        {title}
      </h2>
      {subtitle && <p className="ui-page-header__subtitle">{subtitle}</p>}
    </div>
    {actions && <div className="ui-page-header__actions">{actions}</div>}
  </div>
);

export const Card = ({ title, icon: Icon, className, children, ...rest }) => (
  <div className={cx("ui-card", className)} {...rest}>
    {title && (
      <h3 className="ui-card__title">
        {Icon && <Icon size={18} aria-hidden="true" />}
        {title}
      </h3>
    )}
    {children}
  </div>
);

export const Button = ({ variant = "primary", size, icon: Icon, className, children, ...rest }) => (
  <button
    type="button"
    className={cx("ui-btn", `ui-btn--${variant}`, size && `ui-btn--${size}`, className)}
    {...rest}
  >
    {Icon && <Icon size={size === "sm" ? 14 : 16} aria-hidden="true" />}
    {children}
  </button>
);

// Maps a free-text status to one of the pastel badge tones
const TONES = {
  success: ["available", "clean", "completed", "complete", "confirmed", "paid", "resolved", "delivered", "served", "operational", "open", "active", "in stock", "done", "checked in", "checked-in"],
  warning: ["pending", "upcoming", "medium", "awaiting parts", "cleaning", "preparing", "in progress", "in-progress", "maintenance", "low stock", "assigned", "acknowledged"],
  danger: ["cancelled", "canceled", "high", "emergency", "critical", "offline", "out", "dirty", "closed", "urgent", "overdue", "failed"],
  info: ["new", "ready", "occupied", "low", "scheduled", "checked out", "checked-out"],
};

export const toneFor = (status) => {
  const s = String(status || "").trim().toLowerCase();
  return Object.keys(TONES).find((tone) => TONES[tone].includes(s)) || "neutral";
};

export const StatusBadge = ({ status, tone, className, children }) => {
  const t = tone || toneFor(status);
  return (
    <span className={cx("ui-badge", t !== "neutral" && `ui-badge--${t}`, className)}>
      {children ?? status}
    </span>
  );
};

export const Table = ({ className, children }) => (
  <div className="ui-table-wrap">
    <table className={cx("ui-table", className)}>{children}</table>
  </div>
);

export const FormField = ({ label, htmlFor, className, children }) => (
  <div className={cx("ui-field", className)}>
    {label && (
      <label className="ui-field__label" htmlFor={htmlFor}>
        {label}
      </label>
    )}
    {children}
  </div>
);

export const Modal = ({ title, onClose, closeOnOverlay = true, footer, className, children }) => (
  <div className="ui-modal-overlay" onClick={closeOnOverlay ? onClose : undefined}>
    <div className={cx("ui-modal", className)} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
      <div className="ui-modal__header">
        <h3 className="ui-modal__title">{title}</h3>
        <Button variant="ghost" className="ui-btn--icon" icon={X} onClick={onClose} aria-label="Close" />
      </div>
      <div className="ui-modal__body">{children}</div>
      {footer && <div className="ui-modal__footer">{footer}</div>}
    </div>
  </div>
);

export const EmptyState = ({ icon: Icon = Inbox, title, children, action }) => (
  <div className="ui-empty">
    <span className="ui-empty__icon">
      <Icon size={22} aria-hidden="true" />
    </span>
    {title && <p className="ui-empty__title">{title}</p>}
    {children && <div>{children}</div>}
    {action}
  </div>
);
