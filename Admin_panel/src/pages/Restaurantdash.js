import React, { useState, useEffect, useRef } from "react";
import { auth, db } from "../firebase/firebase";
import { addDoc, collection, doc, getDoc, onSnapshot, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import {
  LayoutDashboard, Utensils, ShoppingCart, Armchair, ChefHat, Package,
  TriangleAlert, Flame, UtensilsCrossed, ChevronLeft, ChevronRight,
} from "lucide-react";
import "./Restaurantdash.css";
import MenuManagement from "./MenuManagement";
import OrderManagement from "./OrderManagement";

const Restaurantdash = () => {
  const [active, setActive] = useState("dashboard");
  const [ownerName, setOwnerName] = useState("Chef");
  const [ownerRole, setOwnerRole] = useState("Restaurant Admin");
  const [greeting, setGreeting] = useState("Good Evening");
  const [isCollapsed, setIsCollapsed] = useState(false);

  // ---- Dynamic Time Greeting ----
  useEffect(() => {
    const hour = new Date().getHours();
    if (hour < 12) setGreeting("Good Morning");
    else if (hour < 18) setGreeting("Good Afternoon");
    else setGreeting("Good Evening");
  }, []);

  // ---- Load Owner Info (Strict Email Prevention) ----
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setOwnerName("Guest");
        return;
      }

      try {
        const userDocRef = doc(db, "users", user.uid);
        const userDocSnap = await getDoc(userDocRef);

        if (userDocSnap.exists()) {
          const data = userDocSnap.data();
          const candidateName = data.name || data.fullName || user.displayName;
          
          // Never use email string even if present in Firestore name fields
          if (candidateName && !candidateName.includes("@")) {
            setOwnerName(candidateName);
          } else {
            setOwnerName("Chef");
          }

          if (data.role) setOwnerRole(data.role);
        } else if (user.displayName && !user.displayName.includes("@")) {
          setOwnerName(user.displayName);
        } else {
          setOwnerName("Chef"); // Fallback to "Chef" instead of email
        }
      } catch (err) {
        console.error("Failed to load user profile:", err);
        setOwnerName("Chef");
      }
    });

    return () => unsubscribe();
  }, []);

  const getInitials = (name) => {
    if (!name || name === "Chef") return "C";
    return name.charAt(0).toUpperCase();
  };

  const navItems = [
    { key: "dashboard", icon: LayoutDashboard, label: "Dashboard" },
    { key: "menu", icon: Utensils, label: "Menu Management" },
    { key: "orders", icon: ShoppingCart, label: "Orders" },
    { key: "tables", icon: Armchair, label: "Table Management" },
    { key: "kitchen", icon: ChefHat, label: "Kitchen Dashboard" },
    { key: "inventory", icon: Package, label: "Inventory" },
  ];

  // ---- All orders (live, same collection as Order Management) ----
  const [restaurantOrders, setRestaurantOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersError, setOrdersError] = useState("");
  const [kitchenNotifications, setKitchenNotifications] = useState([]);
  const [tableNotifications, setTableNotifications] = useState([]);
  const [notificationError, setNotificationError] = useState("");
  const [inventoryItems, setInventoryItems] = useState([]);
  const [inventoryError, setInventoryError] = useState("");
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [inventoryForm, setInventoryForm] = useState({ name: "", category: "", stock: "", unit: "", threshold: "" });
  const [inventorySaving, setInventorySaving] = useState(false);
  const firstOrderSnapshot = useRef(true);
  const seenOrderIds = useRef(new Set());

  useEffect(() => {
    return onSnapshot(
      collection(db, "restaurantOrders"),
      (snapshot) => {
        const nextOrders = snapshot.docs.map((d) => {
            const o = d.data();
            // Same status normalisation as Order Management
            let status = String(o.status || "pending").toLowerCase().replace(/_/g, " ").trim();
            if (status === "kitchen preparing" || status === "in progress") status = "preparing";
            if (status === "order received" || status === "received") status = "pending";
            if (status === "served" || status === "completed") status = "delivered";
            return {
              item: o.item || `${o.quantity || 1}x ${o.foodName || "Food Item"}`,
              table: o.table || `Room ${o.roomNumber || "—"}`,
              deliveryType: o.deliveryType || (String(o.table || "").toLowerCase().startsWith("table") ? "table" : "room"),
              guestName: o.guestName || o.guest || "Guest",
              items: Array.isArray(o.items) ? o.items : [],
              orderNumber: o.orderNumber || d.id.slice(0, 6).toUpperCase(),
              id: d.id,
              status,
              amount: Number(o.totalAmount || o.totalPrice || 0),
              createdAt: o.createdAt?.toDate ? o.createdAt.toDate() : o.createdAt ? new Date(o.createdAt) : new Date(0),
            };
          }).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        if (!firstOrderSnapshot.current) {
          const newOrders = nextOrders.filter((order) => !seenOrderIds.current.has(order.id));
          if (newOrders.length > 0) {
            const newest = newOrders[0];
            setKitchenNotifications((current) => [{
              id: `live-${newest.id}`,
              text: `New order ${newest.item} for ${newest.table}`,
              createdAt: newest.createdAt,
            }, ...current].slice(0, 5));
          }
        }
        firstOrderSnapshot.current = false;
        seenOrderIds.current = new Set(nextOrders.map((order) => order.id));
        setRestaurantOrders(nextOrders);
        setOrdersError("");
        setOrdersLoading(false);
      },
      (err) => {
        console.error("Restaurant orders listener error:", err);
        setOrdersError(`Could not load orders: ${err.message}`);
        setOrdersLoading(false);
      }
    );
  }, []);

  useEffect(() => {
    const listeners = [
      ["kitchen", setKitchenNotifications],
      ["table_management", setTableNotifications],
    ].map(([audience, setNotifications]) => onSnapshot(
      query(collection(db, "notifications"), where("audience", "==", audience)),
      (snapshot) => {
        const rows = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
        rows.sort((a, b) => {
          const time = (value) => value?.toMillis?.() || new Date(value || 0).getTime() || 0;
          return time(b.createdAt) - time(a.createdAt);
        });
        setNotifications(rows.slice(0, 10));
        setNotificationError("");
      },
      (error) => {
        console.error(`${audience} notifications listener error:`, error);
        setNotificationError(`Could not load ${audience} notifications: ${error.message}`);
      }
    ));
    return () => listeners.forEach((unsubscribe) => unsubscribe());
  }, []);

  useEffect(() => {
    const inventoryRows = {};
    const sourceErrors = {};
    const initialSources = new Set();
    const unsubscribers = ["inventory", "supplies"].map((source) => onSnapshot(
      collection(db, source),
      (snapshot) => {
        inventoryRows[source] = snapshot.docs.map((item) => ({
          ...item.data(),
          id: item.id,
          source,
        }));
        setInventoryItems([...(inventoryRows.inventory || []), ...(inventoryRows.supplies || [])]);
        delete sourceErrors[source];
        setInventoryError(Object.entries(sourceErrors).map(([name, error]) => `${name}: ${error}`).join("\n"));
        initialSources.add(source);
        if (initialSources.size === 2) setInventoryLoading(false);
      },
      (error) => {
        console.error(`${source} inventory listener error:`, error);
        sourceErrors[source] = error.message;
        setInventoryError(Object.entries(sourceErrors).map(([name, message]) => `${name}: ${message}`).join("\n"));
        initialSources.add(source);
        if (initialSources.size === 2) setInventoryLoading(false);
      }
    ));
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, []);

  const saveInventoryItem = async (event) => {
    event.preventDefault();
    const stock = Number(inventoryForm.stock);
    const threshold = Number(inventoryForm.threshold || 0);
    if (!inventoryForm.name.trim() || !Number.isFinite(stock) || stock < 0 || threshold < 0) return;
    setInventorySaving(true);
    try {
      await addDoc(collection(db, "inventory"), {
        name: inventoryForm.name.trim(),
        category: inventoryForm.category.trim(),
        stock,
        unit: inventoryForm.unit.trim(),
        threshold,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setInventoryForm({ name: "", category: "", stock: "", unit: "", threshold: "" });
    } catch (error) {
      console.error("Could not save kitchen inventory:", error);
      setInventoryError(`Could not save inventory item: ${error.message}`);
    } finally {
      setInventorySaving(false);
    }
  };

  const adjustInventory = async (item, delta) => {
    const field = item.stock !== undefined ? "stock" : item.quantity !== undefined ? "quantity" : "count";
    const nextStock = Math.max(0, Number(item[field] || 0) + delta);
    try {
      await updateDoc(doc(db, item.source, item.id), { [field]: nextStock, updatedAt: serverTimestamp() });
    } catch (error) {
      console.error("Could not update kitchen inventory:", error);
      setInventoryError(`Could not update inventory: ${error.message}`);
    }
  };

  const startPreparing = async (orderId) => {
    try {
      await updateDoc(doc(db, "restaurantOrders", orderId), {
        status: "preparing",
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      console.error("Could not move order to the kitchen:", error);
      setOrdersError(`Could not move order to the kitchen: ${error.message}`);
    }
  };

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayOrders = restaurantOrders.filter((o) => o.status !== "cancelled" && o.createdAt >= todayStart);
  const kitchen = {
    pending: restaurantOrders.filter((o) => o.status === "pending").length,
    preparing: restaurantOrders.filter((o) => o.status === "preparing").length,
    ready: restaurantOrders.filter((o) => o.status === "ready").length,
  };
  const orders = restaurantOrders.slice(0, 5);
  const show = (value) => (ordersLoading ? "…" : ordersError ? "—" : value);

  const renderContent = () => {
    switch (active) {
      case "dashboard":
        return (
          <div className="dashboard-view">
            <div className="welcome-banner">
              <h1>{greeting}, {ownerName} <ChefHat size={24} aria-hidden="true" /></h1>
              <p>Manage restaurant operations efficiently</p>
            </div>

            {ordersError && <p className="warning"><TriangleAlert size={16} aria-hidden="true" /> {ordersError}</p>}

            {/* KPI Stat Cards (live from restaurantOrders, cancelled orders excluded) */}
            <div className="stats-grid">
              <div className="stat-card border-orange">
                <div className="stat-header">
                  <span className="stat-title">TODAY'S ORDERS</span>
                  <span className="stat-badge positive">Live</span>
                </div>
                <div className="stat-value">{show(todayOrders.length)}</div>
              </div>

              <div className="stat-card border-green">
                <div className="stat-header">
                  <span className="stat-title">READY TO SERVE</span>
                  <span className="stat-badge success">Awaiting delivery</span>
                </div>
                <div className="stat-value">{show(kitchen.ready)}</div>
              </div>

              <div className="stat-card border-amber">
                <div className="stat-header">
                  <span className="stat-title">KITCHEN</span>
                  <span className="stat-badge warning">New + preparing</span>
                </div>
                <div className="stat-value">{show(kitchen.pending + kitchen.preparing)}</div>
              </div>
            </div>

            {/* Panels */}
            <div className="panels-grid">
              <div className="panel">
                <div className="panel-header">
                  <h2><Flame size={18} aria-hidden="true" /> Kitchen Orders</h2>
                  <button className="view-all-btn" onClick={() => setActive("orders")}>View All</button>
                </div>
                <div className="orders-list">
                  {ordersLoading && <p>Loading orders…</p>}
                  {!ordersLoading && !ordersError && orders.length === 0 && <p>No orders have been placed yet.</p>}
                  {orders.map((order) => (
                    <div className="order-item-card" key={order.id}>
                      <div className="order-details">
                        <h4>#{order.orderNumber}</h4>
                        <p>{order.item} <span className="table-tag">({order.table})</span></p>
                      </div>
                      <span className={`status-pill ${order.status.toLowerCase()}`}>
                        {order.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <h2><Package size={18} aria-hidden="true" /> Inventory Alerts</h2>
                  <button className="view-all-btn" onClick={() => setActive("inventory")}>Manage</button>
                </div>
                <div className="inventory-list">
                  {inventoryItems.filter((item) => Number(item.stock ?? item.quantity ?? item.count ?? 0) <= Number(item.threshold ?? 0)).slice(0, 5).map((item) => (
                    <p key={`${item.source}-${item.id}`}>
                      {item.name || item.itemName || item.title || "Inventory item"} · {item.stock ?? item.quantity ?? item.count ?? 0} {item.unit || ""}
                    </p>
                  ))}
                  {inventoryLoading && <p>Loading inventory…</p>}
                  {inventoryItems.length === 0 && !inventoryLoading && !inventoryError && <p>No inventory records are available.</p>}
                  {inventoryItems.length > 0 && !inventoryLoading && inventoryItems.every((item) => Number(item.stock ?? item.quantity ?? item.count ?? 0) > Number(item.threshold ?? 0)) && <p>No low-stock alerts.</p>}
                </div>
              </div>
            </div>
          </div>
        );

      case "menu":
        return <MenuManagement />;

      case "orders":
        return <OrderManagement />;

      case "tables":
        return (
          <div className="panel">
            <h1><Armchair size={22} aria-hidden="true" /> Table Management</h1>
            {ordersError && <p role="alert" className="warning">{ordersError}</p>}
            {notificationError && <p role="alert" className="warning">{notificationError}</p>}
            {tableNotifications.length > 0 && (
              <div role="status" className="warning">
                {tableNotifications[0].text}
              </div>
            )}
            <div className="orders-list">
              {restaurantOrders.filter((order) => order.deliveryType === "table").map((order) => (
                <div className="order-item-card" key={order.id}>
                  <div className="order-details">
                    <h4>#{order.orderNumber} · {order.table}</h4>
                    <p>{order.item} · {order.guestName}</p>
                  </div>
                  <span className={`status-pill ${order.status}`}>{order.status}</span>
                </div>
              ))}
              {restaurantOrders.filter((order) => order.deliveryType === "table").length === 0 && !ordersLoading && (
                <p>No table orders have been placed.</p>
              )}
            </div>
          </div>
        );

      case "kitchen":
        return (
          <div className="panel">
            <h1><ChefHat size={22} aria-hidden="true" /> Kitchen Dashboard</h1>
            {ordersError && <p role="alert" className="warning">{ordersError}</p>}
            {notificationError && <p role="alert" className="warning">{notificationError}</p>}
            {kitchenNotifications.slice(0, 3).map((notification) => (
              <p key={notification.id} role="status" className="warning">{notification.text}</p>
            ))}
            <section aria-labelledby="orders-to-prepare">
              <h3 id="orders-to-prepare">Orders to Prepare ({show(kitchen.pending)})</h3>
              <div className="orders-list">
                {ordersLoading && <p>Loading orders…</p>}
                {restaurantOrders.filter((order) => order.status === "pending").map((order) => (
                  <div className="order-item-card" key={order.id}>
                    <div className="order-details">
                      <h4>#{order.orderNumber} · {order.table}</h4>
                      <p>{order.item}</p>
                      <small>{order.guestName}</small>
                    </div>
                    <button className="view-all-btn" type="button" onClick={() => startPreparing(order.id)}>Start Preparing</button>
                  </div>
                ))}
                {!ordersLoading && kitchen.pending === 0 && <p>No orders waiting to be prepared.</p>}
              </div>
            </section>
            <section aria-labelledby="orders-in-kitchen">
              <h3 id="orders-in-kitchen">Currently Preparing ({show(kitchen.preparing)})</h3>
              <div className="orders-list">
                {restaurantOrders.filter((order) => order.status === "preparing").map((order) => (
                  <div className="order-item-card" key={order.id}>
                    <div className="order-details">
                      <h4>#{order.orderNumber} · {order.table}</h4>
                      <p>{order.item}</p>
                    </div>
                    <span className="status-pill preparing">Preparing</span>
                  </div>
                ))}
                {!ordersLoading && kitchen.preparing === 0 && <p>No orders are currently being prepared.</p>}
              </div>
            </section>
            <section aria-labelledby="orders-ready">
              <h3 id="orders-ready">Ready for Service ({show(kitchen.ready)})</h3>
              <div className="orders-list">
                {restaurantOrders.filter((order) => order.status === "ready").map((order) => (
                  <div className="order-item-card" key={order.id}>
                    <div className="order-details">
                      <h4>#{order.orderNumber} · {order.table}</h4>
                      <p>{order.item}</p>
                    </div>
                    <span className="status-pill ready">Ready</span>
                  </div>
                ))}
                {!ordersLoading && kitchen.ready === 0 && <p>No orders are ready for service.</p>}
              </div>
            </section>
          </div>
        );

      case "inventory":
        return (
          <div className="panel">
            <h1><Package size={22} aria-hidden="true" /> Inventory</h1>
            {inventoryError && <p className="warning">{inventoryError}</p>}
            <form className="inventory-form" onSubmit={saveInventoryItem}>
              <input aria-label="Inventory item" placeholder="Item name" value={inventoryForm.name} onChange={(event) => setInventoryForm((form) => ({ ...form, name: event.target.value }))} required />
              <input aria-label="Inventory category" placeholder="Category" value={inventoryForm.category} onChange={(event) => setInventoryForm((form) => ({ ...form, category: event.target.value }))} />
              <input aria-label="Stock quantity" type="number" min="0" placeholder="Stock" value={inventoryForm.stock} onChange={(event) => setInventoryForm((form) => ({ ...form, stock: event.target.value }))} required />
              <input aria-label="Stock unit" placeholder="Unit" value={inventoryForm.unit} onChange={(event) => setInventoryForm((form) => ({ ...form, unit: event.target.value }))} />
              <input aria-label="Low stock threshold" type="number" min="0" placeholder="Low-stock threshold" value={inventoryForm.threshold} onChange={(event) => setInventoryForm((form) => ({ ...form, threshold: event.target.value }))} />
              <button type="submit" disabled={inventorySaving}>{inventorySaving ? "Saving…" : "Add Inventory"}</button>
            </form>
            <div className="inventory-list">
              {inventoryItems.map((item) => (
                <div className="order-item-card" key={`${item.source}-${item.id}`}>
                  <div className="order-details">
                    <h4>{item.name || item.itemName || item.title || "Inventory item"}</h4>
                    <p>{item.category || item.source}</p>
                  </div>
                  <div className="inventory-stock-control">
                    <button type="button" aria-label="Remove one from stock" onClick={() => adjustInventory(item, -1)} disabled={Number(item.stock ?? item.quantity ?? item.count ?? 0) <= 0}>−</button>
                    <span>{item.stock ?? item.quantity ?? item.count ?? 0} {item.unit || ""}</span>
                    <button type="button" aria-label="Add one to stock" onClick={() => adjustInventory(item, 1)}>+</button>
                  </div>
                </div>
              ))}
              {inventoryLoading && <p>Loading inventory…</p>}
              {inventoryItems.length === 0 && !inventoryLoading && !inventoryError && (
                <p>No inventory records yet. Add an item above to start tracking stock.</p>
              )}
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="restaurant-page">
      {/* Sidebar */}
      <aside className={`sidebar ${isCollapsed ? "collapsed" : ""}`}>
        <div className="sidebar-header">
          <div className="brand">
            <span className="brand-icon"><UtensilsCrossed size={18} /></span>
            {!isCollapsed && <h2>Food<span>Hub</span></h2>}
          </div>
          <button 
            className="toggle-sidebar-btn"
            onClick={() => setIsCollapsed(!isCollapsed)}
            title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
          >
            {isCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </button>
        </div>

        <nav className="nav-menu">
          {navItems.map((item) => (
            <button
              key={item.key}
              className={`nav-btn ${active === item.key ? "active" : ""}`}
              onClick={() => setActive(item.key)}
              title={isCollapsed ? item.label : ""}
            >
              <span className="nav-icon"><item.icon size={18} aria-hidden="true" /></span>
              {!isCollapsed && <span className="nav-text">{item.label}</span>}
            </button>
          ))}
        </nav>

        {/* User Profile Footer */}
        <div className="profile-card">
          <div className="avatar-circle">{getInitials(ownerName)}</div>
          {!isCollapsed && (
            <div className="profile-meta">
              <h4 className="profile-name">{ownerName}</h4>
              <span className="profile-role">{ownerRole}</span>
            </div>
          )}
        </div>
      </aside>

      {/* Main Container */}
      <main className="main-content">{renderContent()}</main>
    </div>
  );
};

export default Restaurantdash;