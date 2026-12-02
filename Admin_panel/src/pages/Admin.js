// Admin.jsx - Full Layout with Dropdown Popovers
import React, { useState, useEffect } from "react";
import { Link, Outlet, useNavigate, useLocation } from "react-router-dom";
import { auth, db } from "../firebase/firebase";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { collection, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import {
  LayoutDashboard, Hotel, Users, ConciergeBell, Sparkles, Wrench, UtensilsCrossed,
  ClipboardList, Waves, TrendingUp, Bot, Search, CircleHelp, Bell, LogOut, Menu,
  X, BookOpen, Mail, Zap, Wallet, UserRoundPlus,
  CalendarDays,
} from "lucide-react";
import "./Admin.css";

// ---- Header bell: live feed of guest bookings and food orders ----
const NOTIF_LIMIT = 15;
const NOTIF_SEEN_KEY = "adminNotifLastSeen";

// First visit (or after logout clears storage): the last day's activity counts as new
const readLastSeen = () => {
  try {
    const stored = Number(localStorage.getItem(NOTIF_SEEN_KEY));
    if (stored) return stored;
  } catch (e) {}
  return Date.now() - 24 * 60 * 60 * 1000;
};

// Pending server timestamps are still null locally, so treat them as "now"
const toMillis = (value) => value?.toMillis?.() ?? Date.now();

const timeAgo = (millis) => {
  const seconds = Math.max(0, Math.floor((Date.now() - millis) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(millis).toLocaleDateString();
};

const bookingNotif = (snap) => {
  const b = snap.data();
  const amount = Number(b.totalAmount ?? b.amount ?? 0);
  return {
    id: `booking_${snap.id}`,
    icon: ConciergeBell,
    guest: b.guestName || "Guest",
    detail: `booked Room ${b.roomNumber || "—"}${b.roomType ? ` (${b.roomType})` : ""}`,
    price: `Rs. ${amount.toLocaleString()}`,
    status: b.status || "Pending",
    createdAt: toMillis(b.createdAt),
    path: "/admin/frontdesk",
  };
};

const orderNotif = (snap) => {
  const o = snap.data();
  const items = Array.isArray(o.items)
    ? o.items.map((i) => `${i.qty || i.quantity || 1}x ${i.name || i.title}`).join(", ")
    : o.item || `${o.quantity || 1}x ${o.foodName || "Food Item"}`;
  const amount = Number(o.totalAmount ?? o.totalPrice ?? o.price ?? 0);
  return {
    id: `order_${snap.id}`,
    icon: UtensilsCrossed,
    guest: o.guestName || o.guest || "Guest",
    detail: `ordered ${items}${o.table ? ` · ${o.table}` : ""}`,
    price: `Rs. ${amount.toLocaleString()}`,
    status: o.status || "Pending",
    createdAt: toMillis(o.createdAt),
    path: "/admin/ordermanagement",
  };
};

// ---- Home quick stats: computed live from Firestore ----
const lower = (value) => String(value || "").toLowerCase();
const CLOSED_REQUEST = ["completed", "resolved", "cancelled"];
const CLOSED_ORDER = ["delivered", "served", "completed", "cancelled"];

const useHomeStats = () => {
  const [data, setData] = useState({ bookings: [], requests: [], orders: [] });

  useEffect(() => {
    const listen = (name, key) =>
      onSnapshot(
        collection(db, name),
        (snap) => setData((prev) => ({ ...prev, [key]: snap.docs.map((d) => ({ ...d.data(), id: d.id })) })),
        (err) => console.error(`Home stats (${name}) listener error:`, err)
      );
    const unsubs = [
      listen("bookings", "bookings"),
      listen("serviceRequests", "requests"),
      listen("restaurantOrders", "orders"),
    ];
    return () => unsubs.forEach((unsub) => unsub());
  }, []);

  const now = new Date();
  const inThisMonth = (value) => {
    const date = value?.toDate?.();
    return date && date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
  };

  const roomRevenue = data.bookings
    .filter((b) => inThisMonth(b.createdAt) && lower(b.status) !== "cancelled")
    .reduce((sum, b) => sum + (Number(b.totalAmount ?? b.amount) || 0), 0);
  const foodRevenue = data.orders
    .filter((o) => inThisMonth(o.createdAt) && lower(o.status) !== "cancelled")
    .reduce((sum, o) => sum + (Number(o.totalAmount ?? o.total) || 0), 0);

  return {
    monthlyRevenue: `Rs. ${(roomRevenue + foodRevenue).toLocaleString()}`,
    openRequests: data.requests.filter((r) => !CLOSED_REQUEST.includes(lower(r.status))).length,
    activeOrders: data.orders.filter((o) => !CLOSED_ORDER.includes(lower(o.status))).length,
  };
};

const HomeQuickStats = () => {
  const stats = useHomeStats();
  return (
    <div className="clay-quick-stats-bar">
      <div className="stat-pill">
        <span className="stat-icon"><Wallet size={22} /></span>
        <div>
          <strong>{stats.monthlyRevenue}</strong>
          <span>Monthly Revenue</span>
        </div>
      </div>
      <div className="stat-pill">
        <span className="stat-icon"><ClipboardList size={22} /></span>
        <div>
          <strong>{stats.openRequests}</strong>
          <span>Open Service Requests</span>
        </div>
      </div>
      <div className="stat-pill">
        <span className="stat-icon"><UtensilsCrossed size={22} /></span>
        <div>
          <strong>{stats.activeOrders}</strong>
          <span>Active Food Orders</span>
        </div>
      </div>
    </div>
  );
};

// Hero Carousel Slides using uploaded public images
const heroSlides = [
  {
    id: 1,
    title: "AuraStay Operations Hub",
    subtitle: "Real-time property monitoring & guest management",
    bgImage: "/0cd70f09a5b1fad7ee9f29f12dbd1c5e.jpg",
    tag: "OVERVIEW"
  },
  {
    id: 2,
    title: "Tropical Luxury & Waterfront Comfort",
    subtitle: "Instant updates across front desk, kitchen, housekeeping & maintenance",
    bgImage: "/2b567d694b741f9625cf0b24581fe605.jpg",
    tag: "OPERATIONS"
  },
  {
    id: 3,
    title: "Forest Lodge & Waterfall Retreat",
    subtitle: "Eco-resort sanctuary monitoring and guest experience tracking",
    bgImage: "/ecf429bf2372aa64d47fe2abc065abe8.jpg",
    tag: "RETREAT"
  },
  {
    id: 4,
    title: "Sunset Villa & Beachfront Estates",
    subtitle: "Manage exclusive coastal properties and private dining reservations",
    bgImage: "/1542faf121dde687021f3758064ec44b.jpg",
    tag: "LUXURY"
  },
  {
    id: 5,
    title: "Island Resort & Sunset Lounge",
    subtitle: "Automated facility bookings, pool access & live event coordination",
    bgImage: "/2fc6b619bb0af3dc94971c099d25bbae.jpg",
    tag: "FACILITIES"
  }
];

const Admin = ({ user }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);

  // Modals / Dropdowns Toggles
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showNotifModal, setShowNotifModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);

  // Bell feed
  const [bookingNotifs, setBookingNotifs] = useState([]);
  const [orderNotifs, setOrderNotifs] = useState([]);
  const [lastSeen, setLastSeen] = useState(readLastSeen);

  // Live listeners, started once the admin's session is restored (rules require sign-in)
  useEffect(() => {
    let feeds = [];
    const stopFeeds = () => {
      feeds.forEach((unsub) => unsub());
      feeds = [];
    };

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      stopFeeds();
      if (!user) {
        setBookingNotifs([]);
        setOrderNotifs([]);
        return;
      }
      feeds.push(
        onSnapshot(
          query(collection(db, "bookings"), orderBy("createdAt", "desc"), limit(NOTIF_LIMIT)),
          (snap) => setBookingNotifs(snap.docs.map(bookingNotif)),
          (err) => console.error("Booking alerts listener error:", err)
        ),
        onSnapshot(
          query(collection(db, "restaurantOrders"), orderBy("createdAt", "desc"), limit(NOTIF_LIMIT)),
          (snap) => setOrderNotifs(snap.docs.map(orderNotif)),
          (err) => console.error("Order alerts listener error:", err)
        )
      );
    });

    return () => {
      unsubAuth();
      stopFeeds();
    };
  }, []);

  const notifications = [...bookingNotifs, ...orderNotifs]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, NOTIF_LIMIT);
  const unreadCount = notifications.filter((n) => n.createdAt > lastSeen).length;

  const markAllRead = () => {
    const now = Date.now();
    setLastSeen(now);
    try {
      localStorage.setItem(NOTIF_SEEN_KEY, String(now));
    } catch (e) {}
  };

  // Auto-rotating Hero Slides
  useEffect(() => {
    const slideTimer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % heroSlides.length);
    }, 5000);
    return () => clearInterval(slideTimer);
  }, []);

  const sidebarCoreItems = [
    { path: "/admin", icon: LayoutDashboard, label: "Dashboard" },
    { path: "/admin/hotel", icon: Hotel, label: "Hotel Management" },
    { path: "/admin/staffaccounts", icon: UserRoundPlus, label: "Staff Accounts" },
    { path: "/admin/guest", icon: Users, label: "Guest Management" },
    { path: "/admin/bookings", icon: CalendarDays, label: "Bookings" }
  ];

  const sidebarOtherItems = [
    { path: "/admin/servicerequest", icon: ClipboardList, label: "Service Requests" },
    { path: "/admin/facilities", icon: Waves, label: "Facilities" },
    { path: "/admin/analytics", icon: TrendingUp, label: "Analytics" },
    { path: "/admin/payments", icon: Wallet, label: "Payments & Billing" },
    { path: "/admin/frontdesk", icon: ConciergeBell, label: "Front Desk" },
    { path: "/admin/housekeeping", icon: Sparkles, label: "Housekeeping" },
    { path: "/admin/maintenance", icon: Wrench, label: "Maintenance" },
    { path: "/admin/restaurant", icon: UtensilsCrossed, label: "Restaurant" },
    { path: "/admin/chatbot", icon: Bot, label: "AI Chatbot" }
  ];

  const handleLogout = async () => {
    try {
      setLoggingOut(true);
      await signOut(auth);
      localStorage.clear();
      sessionStorage.clear();
      navigate("/login", { replace: true });
    } catch (error) {
      console.error("Logout error:", error);
      navigate("/login", { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  const isActivePath = (path) => {
    if (path === "/admin") return location.pathname === "/admin";
    return location.pathname === path;
  };

  const sessionUser = (() => { try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; } })();
  const role = String(user?.role || sessionUser.role || localStorage.getItem("userRole") || "").toLowerCase();
  const departmentPath = { front_desk: "/admin/frontdesk", frontdesk: "/admin/frontdesk", housekeeping: "/admin/housekeeping", maintenance: "/admin/maintenance", restaurant: "/admin/restaurant" }[role];
  const visibleCoreItems = departmentPath ? [] : sidebarCoreItems;
  const visibleOtherItems = departmentPath
    ? sidebarOtherItems.filter((item) => item.path === departmentPath)
    : sidebarOtherItems;
  const userName = user?.name || sessionUser.name || user?.displayName || "Admin";
  const userEmail = user?.email || sessionUser.email || "admin@aurastay.com";

  const closeAllModals = () => {
    setShowHelpModal(false);
    setShowNotifModal(false);
    setShowProfileModal(false);
  };

  return (
    <div className="clay-root-viewport">
      {/* Phone drawer backdrop */}
      {showMobileMenu && (
        <div className="rail-backdrop" onClick={() => setShowMobileMenu(false)} />
      )}

      {/* PERSISTENT SIDEBAR RAIL */}
      <aside className={`clay-sidebar-rail ${showMobileMenu ? "mobile-open" : ""}`}>
        <div className="rail-brand-logo">
          <span>A</span>
        </div>

        <nav className="rail-nav">
          <div className="rail-group">
            {visibleCoreItems.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                className={`rail-icon-btn ${isActivePath(item.path) ? "active" : ""}`}
                title={item.label}
                onClick={() => { setShowMobileMenu(false); closeAllModals(); }}
              >
                <span className="icon"><item.icon size={20} aria-hidden="true" /></span>
                <span className="rail-label">{item.label}</span>
              </Link>
            ))}
          </div>

          <hr className="rail-divider-line" />

          <div className="rail-group">
            {visibleOtherItems.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                className={`rail-icon-btn ${isActivePath(item.path) ? "active" : ""}`}
                title={item.label}
                onClick={() => { setShowMobileMenu(false); closeAllModals(); }}
              >
                <span className="icon"><item.icon size={20} aria-hidden="true" /></span>
                <span className="rail-label">{item.label}</span>
              </Link>
            ))}
          </div>
        </nav>
      </aside>

      {/* MAIN CONTAINER FRAME */}
      <div className="clay-app-canvas">
        {/* TOP BAR HEADER */}
        <header className="clay-topbar">
          <button
            type="button"
            className="action-circle-btn topbar-menu-btn"
            onClick={() => setShowMobileMenu(true)}
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>

          <div className="user-welcome">
            <h2>Welcome back, {userName.split(" ")[0]}</h2>
            <p>Property Command & Operations Center</p>
          </div>

          <div className="topbar-search-group">
            <div className="search-pill">
              <Search size={16} className="search-pill-icon" aria-hidden="true" />
              <input type="text" placeholder="Search guests, rooms, requests..." />
            </div>

            {/* HELP POPUP WRAPPER */}
            <div className="topbar-action-wrapper">
              <button 
                className={`action-circle-btn ${showHelpModal ? "active" : ""}`}
                onClick={() => {
                  setShowHelpModal(!showHelpModal);
                  setShowNotifModal(false);
                  setShowProfileModal(false);
                }}
                title="Help & Support"
              >
                <CircleHelp size={20} />
              </button>

              {showHelpModal && (
                <div className="popover-dropdown help-popover">
                  <div className="popover-header">
                    <h4>Help & Support</h4>
                    <button className="close-btn" onClick={() => setShowHelpModal(false)} aria-label="Close"><X size={18} /></button>
                  </div>
                  <div className="popover-body">
                    <ul className="help-links-list">
                      <li>
                        <span className="link-icon"><BookOpen size={18} /></span>
                        <div>
                          <strong>Operations Manual</strong>
                          <p>System documentation v2.4</p>
                        </div>
                      </li>
                      <li>
                        <span className="link-icon"><Mail size={18} /></span>
                        <div>
                          <strong>Support Email</strong>
                          <p>support@aurastay.com</p>
                        </div>
                      </li>
                      <li>
                        <span className="link-icon"><Zap size={18} /></span>
                        <div>
                          <strong>Emergency Hotline</strong>
                          <p>Front Desk Ext. 0</p>
                        </div>
                      </li>
                    </ul>
                  </div>
                </div>
              )}
            </div>

            {/* NOTIFICATION POPUP WRAPPER */}
            <div className="topbar-action-wrapper">
              <button 
                className={`action-circle-btn notif-btn ${showNotifModal ? "active" : ""}`}
                onClick={() => {
                  setShowNotifModal(!showNotifModal);
                  setShowHelpModal(false);
                  setShowProfileModal(false);
                }}
                title="System Alerts"
              >
                <Bell size={20} />
                {unreadCount > 0 && (
                  <span className="notif-badge-count">{unreadCount > 9 ? "9+" : unreadCount}</span>
                )}
              </button>

              {showNotifModal && (
                <div className="popover-dropdown notif-popover">
                  <div className="popover-header">
                    <h4>Bookings & Orders</h4>
                    <button className="close-btn" onClick={() => setShowNotifModal(false)} aria-label="Close"><X size={18} /></button>
                  </div>
                  <div className="popover-body notif-list">
                    {notifications.length === 0 && (
                      <p className="notif-time">No bookings or food orders yet.</p>
                    )}
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`notif-item clickable ${n.createdAt > lastSeen ? "unread" : ""}`}
                        onClick={() => { navigate(n.path); closeAllModals(); }}
                      >
                        <span className="notif-type-icon"><n.icon size={16} aria-hidden="true" /></span>
                        <div className="notif-content">
                          <p><strong>{n.guest}</strong> {n.detail}</p>
                          <span className="notif-time">
                            {n.price} · {timeAgo(n.createdAt)} · <span className="notif-status">{n.status}</span>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="popover-footer">
                    <button className="footer-action-btn" onClick={markAllRead}>
                      Mark all as read
                    </button>
                  </div>
                </div>
              )}
            </div>
            
            {/* PROFILE POPUP WRAPPER */}
            <div className="topbar-action-wrapper">
              <div 
                className="user-avatar-small clickable-avatar" 
                onClick={() => {
                  setShowProfileModal(!showProfileModal);
                  setShowNotifModal(false);
                  setShowHelpModal(false);
                }}
                title="View Profile"
              >
                {userName.charAt(0).toUpperCase()}
              </div>

              {showProfileModal && (
                <div className="popover-dropdown profile-popover">
                  <div className="profile-card-header">
                    <div className="profile-avatar-large">
                      {userName.charAt(0).toUpperCase()}
                    </div>
                    <div className="profile-card-info">
                      <h4>{userName}</h4>
                      <p className="profile-email">{userEmail}</p>
                      <span className="profile-role-badge">Admin / Owner</span>
                    </div>
                  </div>

                  <div className="profile-card-divider"></div>

                  <div className="profile-card-actions">
                    <button 
                      className="profile-action-item" 
                      onClick={() => { navigate("/admin/frontdesk"); closeAllModals(); }}
                    >
                      <ConciergeBell size={16} aria-hidden="true" /> Front Desk Management
                    </button>
                    <button
                      className="profile-action-item danger"
                      onClick={handleLogout}
                      disabled={loggingOut}
                    >
                      <LogOut size={16} aria-hidden="true" /> {loggingOut ? "Signing out..." : "Sign Out"}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Logout Header Button */}
            <button 
              className="topbar-logout-btn"
              onClick={handleLogout}
              disabled={loggingOut}
            >
              <LogOut size={16} aria-hidden="true" />
              <span className="topbar-logout-text">{loggingOut ? "Signing out..." : "Logout"}</span>
            </button>

          </div>
        </header>

        {/* MAIN ROUTE CONTENT CONTAINER */}
        {location.pathname === "/admin" ? (
          <div className="clay-dashboard-content">
            {(["super_admin", "admin", "hotel_admin"].includes(role)) && (
              <Link to="/admin/staffaccounts" className="clay-staff-shortcut">
                <UserRoundPlus size={18} aria-hidden="true" /> Add or manage department staff
              </Link>
            )}
            {/* HERO CAROUSEL */}
            <div className="clay-hero-carousel">
              {heroSlides.map((slide, idx) => (
                <div
                  key={slide.id}
                  className={`hero-slide ${idx === activeSlide ? "active" : ""}`}
                  style={{ backgroundImage: `url(${slide.bgImage})` }}
                >
                  <div className="hero-slide-badge">{slide.tag}</div>
                  <h1 className="hero-slide-title">{slide.title}</h1>
                  <p className="hero-slide-sub">{slide.subtitle}</p>
                </div>
              ))}

              <div className="carousel-dots">
                {heroSlides.map((_, idx) => (
                  <span
                    key={idx}
                    className={`dot ${idx === activeSlide ? "active" : ""}`}
                    onClick={() => setActiveSlide(idx)}
                  />
                ))}
              </div>
            </div>

            {/* QUICK STATS BAR (live) */}
            <HomeQuickStats />

          </div>
        ) : (
          <div className="clay-route-container">
            <Outlet />
          </div>
        )}

      </div>
    </div>
  );
};

export default Admin;