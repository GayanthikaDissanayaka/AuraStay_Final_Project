import React, { useState, useEffect } from "react";
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Sparkles, LogOut, ChartColumn, Hotel, ListChecks, Smartphone, WashingMachine,
  Package, Search,
} from "lucide-react";
import "./Housekeepingdash.css";
import { updateGuestRequestStatus } from "../services/requestSync";

// Firebase imports
import { db } from "../firebase/firebase";
import {
  addDoc, collection, doc, onSnapshot, query, serverTimestamp, updateDoc, where,
} from "firebase/firestore";

/*
  ---- Firestore schema this component expects ----
  (rename collections/fields below to match your real DB)

  rooms/{roomId}            { number, status, type }
  tasks/{autoId}            { title, priority, done, due, source, createdAt }
  laundry/{autoId}          { name, status, icon, createdAt }
  supplies/{autoId}         { name, stock, unit, threshold }
  lostItems/{autoId}        { name, desc, date, status, createdAt }

  ---- Guest mobile app integration ----
  guestRequests/{autoId}    { text, room, resolved, createdAt }
  This collection is written to by the guest-facing mobile app (e.g. "Extra
  towels", "Do not disturb", "Room needs cleaning"). This dashboard listens to
  it in real time and lets housekeeping staff convert a request into a task
  (writes into the `tasks` collection) and mark it resolved.
*/

// ─── Helper functions ───
const getStatusLabel = (status) => {
  const map = { dirty: "Dirty", cleaning: "Cleaning", clean: "Clean", out: "Out of Service", occupied: "Occupied" };
  return map[status] || status;
};

// Front Desk and Housekeeping share the hotel's bookable room records.
const fromFrontDesk = { available: "clean", maintenance: "out" };
const housekeepingStatus = (status) => {
  const normalized = String(status || "clean").toLowerCase();
  return fromFrontDesk[normalized] || normalized;
};

const getStatusDot = (status) => (
  <span className={`hk-status-dot ${status}`} aria-hidden="true" />
);

const dateText = (value) => {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString() : "—";
};

const isLaundryRequest = (request) =>
  /laundry/i.test(String(request.serviceName || request.text || request.title || ""));

const roomCycle = ["clean", "dirty", "cleaning", "out"];

// ─── Main Component ───
const Housekeepingdash = () => {
  const navigate = useNavigate();

  // ── UI state ──
  const [activeSection, setActiveSection] = useState("dashboard");
  const [currentDate, setCurrentDate] = useState("");
  const [greeting, setGreeting] = useState("");

  // ── Live Firestore-backed state ──
  const [rooms, setRooms] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [laundry, setLaundry] = useState([]);
  const [supplies, setSupplies] = useState([]);
  const [lostItems, setLostItems] = useState([]);
  const [guestRequests, setGuestRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [inventoryForm, setInventoryForm] = useState({ name: "", stock: "", unit: "", threshold: "" });
  const [laundryForm, setLaundryForm] = useState({ name: "", roomNumber: "" });
  const [lostItemForm, setLostItemForm] = useState({ name: "", desc: "", date: "", status: "Found" });
  const sessionAccount = (() => { try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; } })();
  const sessionHotelId = sessionAccount.hotelId || localStorage.getItem("hotelId") || "";

  // ── Date / greeting ──
  useEffect(() => {
    const now = new Date();
    setCurrentDate(now.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }));

    const hours = now.getHours();
    if (hours < 12) setGreeting("Good Morning");
    else if (hours < 18) setGreeting("Good Afternoon");
    else setGreeting("Good Evening");
  }, []);

  // ── Real-time Firestore listeners ──
  useEffect(() => {
    const unsubscribers = [];
    let pending = 7; // two room sources, tasks, laundry, supplies, lost items, guest requests
    const loadedSources = new Set();
    let hotelRoomRows = [];
    let legacyRoomRows = [];

    const markLoaded = (source) => {
      if (loadedSources.has(source)) return;
      loadedSources.add(source);
      pending -= 1;
      if (pending <= 0) setLoading(false);
    };

    const handleError = (label) => (err) => {
      console.error(`Error listening to ${label}:`, err);
      setErrorMsg(`Couldn't load ${label} from Firestore: ${err.message}`);
      markLoaded(label);
    };

    const applyRoomRows = () => {
      const merged = hotelRoomRows.map((room) => {
        const legacyRoom = legacyRoomRows.find((item) =>
          String(item.number || item.id) === String(room.number || room.id) &&
          (!room.hotelId || !item.hotelId || item.hotelId === room.hotelId)
        );
        return { ...room, status: housekeepingStatus(room.status || legacyRoom?.status) };
      });
      merged.sort((a, b) => String(a.number || a.id).localeCompare(String(b.number || b.id), undefined, { numeric: true }));
      setRooms(merged);
    };

    // Hotel Management owns bookable room records. Legacy `rooms` statuses fill
    // only rooms that do not yet have a status on their canonical record.
    const roomSource = sessionHotelId
      ? query(collection(db, "hotelRooms"), where("hotelId", "==", sessionHotelId))
      : collection(db, "hotelRooms");
    unsubscribers.push(
      onSnapshot(
        roomSource,
        (snap) => {
          hotelRoomRows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          applyRoomRows();
          markLoaded("hotel rooms");
        },
        handleError("hotel rooms")
      )
    );
    const legacyRoomSource = sessionHotelId
      ? query(collection(db, "rooms"), where("hotelId", "==", sessionHotelId))
      : collection(db, "rooms");
    unsubscribers.push(
      onSnapshot(
        legacyRoomSource,
        (snap) => {
          legacyRoomRows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          applyRoomRows();
          markLoaded("legacy room statuses");
        },
        handleError("legacy room statuses")
      )
    );

    // Tasks
    unsubscribers.push(
      onSnapshot(
        collection(db, "tasks"),
        (snap) => {
          setTasks(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          markLoaded("tasks");
        },
        handleError("tasks")
      )
    );

    // Laundry
    unsubscribers.push(
      onSnapshot(
        collection(db, "laundry"),
        (snap) => {
          setLaundry(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          markLoaded("laundry");
        },
        handleError("laundry")
      )
    );

    // Housekeeping tracks its own supplies; Restaurant inventory is separate.
    unsubscribers.push(
      onSnapshot(
        collection(db, "supplies"),
        (snap) => {
          setSupplies(snap.docs.map((d) => ({ ...d.data(), id: d.id, source: "supplies" })));
          markLoaded("supplies");
        },
        handleError("supplies")
      )
    );

    // Lost & Found
    unsubscribers.push(
      onSnapshot(
        collection(db, "lostItems"),
        (snap) => {
          setLostItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          markLoaded("lostItems");
        },
        handleError("lostItems")
      )
    );

    // Guest requests (written by the guest mobile app)
    unsubscribers.push(
      onSnapshot(
        collection(db, "guestRequests"),
        (snap) => {
          setGuestRequests(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          markLoaded("guestRequests");
        },
        handleError("guestRequests")
      )
    );

    return () => unsubscribers.forEach((unsub) => unsub());
  }, [sessionHotelId]);

  const handleLogout = () => {
    localStorage.removeItem("isAuthenticated");
    localStorage.removeItem("userEmail");
    localStorage.removeItem("userRole");
    localStorage.removeItem("user");
    navigate("/", { replace: true });
  };

  // ── Handlers (writing to Firestore) ──
  const toggleTask = async (id) => {
    try {
      const current = tasks.find((t) => t.id === id);
      await updateDoc(doc(db, "tasks", id), { done: !current?.done });
      // Tasks made from a guest request report back to the guest's "My Requests"
      await updateGuestRequestStatus(current?.serviceRequestId, current?.done ? "In Progress" : "Completed");
    } catch (err) {
      console.error("Error updating task:", err);
      setErrorMsg("Could not update task.");
    }
  };

  const cycleRoomStatus = async (roomId) => {
    try {
      const current = rooms.find((r) => r.id === roomId);
      const currentStatus = current?.status || "clean";
      const currentIndex = roomCycle.indexOf(currentStatus);
      if (!current || currentIndex < 0) throw new Error("This room has an unsupported status.");
      const nextIndex = (currentIndex + 1) % roomCycle.length;
      await updateDoc(doc(db, "hotelRooms", current.id), {
        status: roomCycle[nextIndex],
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error("Error updating room status:", err);
      setErrorMsg(`Could not update room status: ${err.message}`);
    }
  };

  const addLaundryItem = async (event) => {
    event.preventDefault();
    if (!laundryForm.name.trim()) return;
    try {
      await addDoc(collection(db, "laundry"), {
        name: laundryForm.name.trim(),
        roomNumber: laundryForm.roomNumber.trim(),
        status: "Pending",
        createdAt: serverTimestamp(),
      });
      setLaundryForm({ name: "", roomNumber: "" });
    } catch (err) {
      console.error("Could not add laundry item:", err);
      setErrorMsg(`Could not add laundry item: ${err.message}`);
    }
  };

  const updateLaundryStatus = async (item, status) => {
    try {
      if (item.source === "guestRequests") {
        await updateDoc(doc(db, "guestRequests", item.id), {
          status,
          resolved: ["Completed", "Cancelled"].includes(status),
          updatedAt: serverTimestamp(),
        });
        await updateGuestRequestStatus(item.serviceRequestId, status);
      } else {
        await updateDoc(doc(db, "laundry", item.id), { status, updatedAt: serverTimestamp() });
      }
    } catch (err) {
      console.error("Could not update laundry status:", err);
      setErrorMsg(`Could not update laundry status: ${err.message}`);
    }
  };

  const addInventoryItem = async (event) => {
    event.preventDefault();
    const stock = Number(inventoryForm.stock);
    const threshold = Number(inventoryForm.threshold || 0);
    if (!inventoryForm.name.trim() || !Number.isFinite(stock) || stock < 0 || threshold < 0) return;
    try {
      await addDoc(collection(db, "supplies"), {
        name: inventoryForm.name.trim(),
        stock,
        unit: inventoryForm.unit.trim(),
        threshold,
        updatedAt: serverTimestamp(),
      });
      setInventoryForm({ name: "", stock: "", unit: "", threshold: "" });
    } catch (err) {
      console.error("Could not add inventory item:", err);
      setErrorMsg(`Could not add inventory item: ${err.message}`);
    }
  };

  const adjustInventory = async (item, delta) => {
    const field = item.stock !== undefined ? "stock" : item.quantity !== undefined ? "quantity" : "count";
    const nextValue = Math.max(0, Number(item[field] || 0) + delta);
    try {
      await updateDoc(doc(db, item.source || "supplies", item.id), {
        [field]: nextValue,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error("Could not update inventory:", err);
      setErrorMsg(`Could not update inventory: ${err.message}`);
    }
  };

  const addLostItem = async (event) => {
    event.preventDefault();
    if (!lostItemForm.name.trim()) return;
    try {
      await addDoc(collection(db, "lostItems"), {
        name: lostItemForm.name.trim(),
        desc: lostItemForm.desc.trim(),
        date: lostItemForm.date || new Date().toISOString().slice(0, 10),
        status: lostItemForm.status,
        createdAt: serverTimestamp(),
      });
      setLostItemForm({ name: "", desc: "", date: "", status: "Found" });
    } catch (err) {
      console.error("Could not add lost item:", err);
      setErrorMsg(`Could not add lost item: ${err.message}`);
    }
  };

  const updateLostItemStatus = async (id, status) => {
    try {
      await updateDoc(doc(db, "lostItems", id), { status, updatedAt: serverTimestamp() });
    } catch (err) {
      console.error("Could not update lost item:", err);
      setErrorMsg(`Could not update lost item: ${err.message}`);
    }
  };

  // Convert a guest request into a housekeeping task, then mark it resolved
  const convertGuestRequestToTask = async (request) => {
    try {
      await addDoc(collection(db, "tasks"), {
        title: `${request.text}${request.room ? ` — Room ${request.room}` : ""}`,
        priority: "high",
        done: false,
        due: "ASAP",
        source: "guest",
        serviceRequestId: request.serviceRequestId || null,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "guestRequests", request.id), { resolved: true });
      await updateGuestRequestStatus(request.serviceRequestId, "In Progress");
    } catch (err) {
      console.error("Error converting guest request:", err);
      setErrorMsg("Could not convert guest request into a task.");
    }
  };

  const cleanCount = rooms.filter((r) => r.status === "clean").length;
  const dirtyCount = rooms.filter((r) => r.status === "dirty").length;
  const cleaningCount = rooms.filter((r) => r.status === "cleaning").length;
  const laundryGuestRequests = guestRequests.filter(isLaundryRequest).map((request) => ({
    ...request,
    source: "guestRequests",
    name: request.serviceName || request.text,
    roomNumber: request.roomNumber || request.room,
    status: request.status || (request.resolved ? "Completed" : "Pending"),
  }));
  const laundryItems = [
    ...laundry.map((item) => ({ ...item, source: "laundry" })),
    ...laundryGuestRequests,
  ];
  const generalGuestRequests = guestRequests.filter((request) => !isLaundryRequest(request));
  const openGuestRequests = generalGuestRequests.filter((request) =>
    !request.resolved && !["completed", "cancelled"].includes(String(request.status || "").toLowerCase())
  );

  return (
    <div className="hk-shell">
      {/* Topbar Header */}
      <header className="hk-topbar">
        <div className="hk-topbar-left">
          <button className="hk-icon-btn" onClick={() => navigate(-1)} title="Go back" aria-label="Go back">
            <ArrowLeft size={18} />
          </button>
          <span className="hk-logo"><Sparkles size={18} /></span>
          <span className="hk-title">Housekeeping Dashboard</span>
        </div>
        <div className="hk-topbar-right">
          <span className="hk-greeting">{greeting}, Staff</span>
          <button className="hk-icon-btn" onClick={handleLogout} title="Log out" aria-label="Log out">
            <LogOut size={18} />
          </button>
        </div>
      </header>

      {errorMsg && (
        <div className="hk-error">
          {errorMsg}
        </div>
      )}

      <div className="hk-body">
        {/* Sidebar */}
        <aside className="hk-sidebar">
          <nav className="hk-nav">
            <button
              className={`hk-nav-item ${activeSection === "dashboard" ? "is-active" : ""}`}
              onClick={() => setActiveSection("dashboard")}
            >
              <ChartColumn size={18} aria-hidden="true" /> Overview
            </button>
            <button
              className={`hk-nav-item ${activeSection === "rooms" ? "is-active" : ""}`}
              onClick={() => setActiveSection("rooms")}
            >
              <Hotel size={18} aria-hidden="true" /> Room Status
            </button>
            <button
              className={`hk-nav-item ${activeSection === "tasks" ? "is-active" : ""}`}
              onClick={() => setActiveSection("tasks")}
            >
              <ListChecks size={18} aria-hidden="true" /> Tasks
            </button>
            <button
              className={`hk-nav-item ${activeSection === "requests" ? "is-active" : ""}`}
              onClick={() => setActiveSection("requests")}
            >
              <Smartphone size={18} aria-hidden="true" /> Guest Requests
              {openGuestRequests.length > 0 && (
                <span className="hk-nav-count">{openGuestRequests.length}</span>
              )}
            </button>
            <button
              className={`hk-nav-item ${activeSection === "laundry" ? "is-active" : ""}`}
              onClick={() => setActiveSection("laundry")}
            >
              <WashingMachine size={18} aria-hidden="true" /> Laundry
            </button>
            <button
              className={`hk-nav-item ${activeSection === "supplies" ? "is-active" : ""}`}
              onClick={() => setActiveSection("supplies")}
            >
              <Package size={18} aria-hidden="true" /> Inventory
            </button>
            <button
              className={`hk-nav-item ${activeSection === "lost" ? "is-active" : ""}`}
              onClick={() => setActiveSection("lost")}
            >
              <Search size={18} aria-hidden="true" /> Lost & Found
            </button>
          </nav>
        </aside>

        {/* Main Content Area */}
        <main className="hk-main">
          {loading && (
            <p className="hk-subtitle" style={{ marginBottom: 20 }}>
              Loading live data from Firestore…
            </p>
          )}

          {activeSection === "dashboard" && (
            <>
              <h2 className="hk-section-title">Overview ({currentDate})</h2>
              <div className="hk-kpi-grid">
                <div className="hk-kpi-card">
                  <h3>Clean Rooms</h3>
                  <p className="hk-kpi-val green">{cleanCount}</p>
                </div>
                <div className="hk-kpi-card">
                  <h3>Dirty Rooms</h3>
                  <p className="hk-kpi-val red">{dirtyCount}</p>
                </div>
                <div className="hk-kpi-card">
                  <h3>In Cleaning</h3>
                  <p className="hk-kpi-val yellow">{cleaningCount}</p>
                </div>
                <div className="hk-kpi-card">
                  <h3>Open Guest Requests</h3>
                  <p className="hk-kpi-val red">{openGuestRequests.length}</p>
                </div>
              </div>
            </>
          )}

          {activeSection === "rooms" && (
            <>
              <h2 className="hk-section-title">Room Management</h2>
              <p className="hk-subtitle">Click on any room to toggle its current cleaning state.</p>
              <div className="hk-room-grid">
                {rooms.map((room) => (
                  <button
                    key={room.id}
                    className={`hk-room-card ${room.status}`}
                    onClick={() => cycleRoomStatus(room.id)}
                    disabled={room.status === "occupied"}
                  >
                    <span className="hk-room-no">Room {room.number ?? room.id}</span>
                    <span className="hk-room-type">{room.type}</span>
                    <span className="hk-room-status">
                      {getStatusDot(room.status)} {getStatusLabel(room.status)}
                      {room.status === "occupied" && <span> · Managed by Front Desk</span>}
                    </span>
                  </button>
                ))}
                {rooms.length === 0 && !loading && (
                  <p className="hk-subtitle">No rooms found in Firestore.</p>
                )}
              </div>
            </>
          )}

          {activeSection === "tasks" && (
            <>
              <h2 className="hk-section-title">Daily Operations & Tasks</h2>
              <ul className="hk-task-list">
                {tasks.map((task) => (
                  <li key={task.id} className={`hk-task-item ${task.done ? "done" : ""}`}>
                    <input
                      type="checkbox"
                      checked={!!task.done}
                      onChange={() => toggleTask(task.id)}
                    />
                    <span className="hk-task-title">
                      {task.title}
                      {task.source === "guest" && <span className="hk-guest-tag"> · Guest App</span>}
                    </span>
                    <span className={`hk-priority-badge ${task.priority}`}>{task.priority}</span>
                    <span className="hk-task-due">{task.due}</span>
                  </li>
                ))}
                {tasks.length === 0 && !loading && (
                  <p className="hk-subtitle">No tasks yet.</p>
                )}
              </ul>
            </>
          )}

          {activeSection === "requests" && (
            <>
              <h2 className="hk-section-title">Guest Requests</h2>
              <p className="hk-subtitle">
                Live requests submitted through the guest mobile app. Convert a request into a task
                to assign it to staff.
              </p>
              <ul className="hk-task-list">
                {generalGuestRequests.map((req) => (
                  <li key={req.id} className={`hk-task-item ${req.resolved ? "done" : ""}`}>
                    <span className="hk-task-title">
                      {req.text} {req.room && <span className="hk-task-due">Room {req.room}</span>}
                    </span>
                    {!req.resolved && (
                      <button
                        className="hk-icon-btn"
                        style={{ width: "auto", padding: "0 12px" }}
                        onClick={() => convertGuestRequestToTask(req)}
                      >
                        Convert to task
                      </button>
                    )}
                    {req.resolved && <span className="hk-badge ok">Resolved</span>}
                  </li>
                ))}
                {generalGuestRequests.length === 0 && !loading && (
                  <p className="hk-subtitle">No guest requests yet.</p>
                )}
              </ul>
            </>
          )}

          {activeSection === "laundry" && (
            <>
              <h2 className="hk-section-title">Laundry Services</h2>
              <form className="hk-form" onSubmit={addLaundryItem}>
                <input
                  aria-label="Laundry item"
                  placeholder="Laundry item or service"
                  value={laundryForm.name}
                  onChange={(event) => setLaundryForm((form) => ({ ...form, name: event.target.value }))}
                  required
                />
                <input
                  aria-label="Room number"
                  placeholder="Room number (optional)"
                  value={laundryForm.roomNumber}
                  onChange={(event) => setLaundryForm((form) => ({ ...form, roomNumber: event.target.value }))}
                />
                <button type="submit">Add Laundry</button>
              </form>
              <div className="hk-laundry-grid">
                {laundryItems.map((item) => (
                  <div key={`${item.source}-${item.id}`} className="hk-laundry-card">
                    <span className="hk-laundry-icon" aria-hidden="true">🧺</span>
                    <div className="hk-laundry-info">
                      <h4>{item.name || item.itemName || item.service || item.serviceName || "Laundry item"}</h4>
                      <p>{item.roomNumber ? `Room ${item.roomNumber}` : "General laundry"}</p>
                    </div>
                    <select aria-label={`Laundry status for ${item.name || item.serviceName || "item"}`} value={item.status || "Pending"} onChange={(event) => updateLaundryStatus(item, event.target.value)}>
                      {item.status && !["Pending", "In Progress", "Completed"].includes(item.status) && <option value={item.status}>{item.status}</option>}
                      {["Pending", "In Progress", "Completed"].map((status) => <option key={status}>{status}</option>)}
                    </select>
                  </div>
                ))}
                {laundryItems.length === 0 && !loading && (
                  <p className="hk-subtitle">No laundry items tracked.</p>
                )}
              </div>
            </>
          )}

          {activeSection === "supplies" && (
            <>
              <h2 className="hk-section-title">Supplies & Inventory</h2>
              <form className="hk-form" onSubmit={addInventoryItem}>
                <input
                  aria-label="Inventory item name"
                  placeholder="Item name"
                  value={inventoryForm.name}
                  onChange={(event) => setInventoryForm((form) => ({ ...form, name: event.target.value }))}
                  required
                />
                <input
                  aria-label="Stock quantity"
                  type="number"
                  min="0"
                  placeholder="Stock"
                  value={inventoryForm.stock}
                  onChange={(event) => setInventoryForm((form) => ({ ...form, stock: event.target.value }))}
                  required
                />
                <input
                  aria-label="Stock unit"
                  placeholder="Unit"
                  value={inventoryForm.unit}
                  onChange={(event) => setInventoryForm((form) => ({ ...form, unit: event.target.value }))}
                />
                <input
                  aria-label="Low stock threshold"
                  type="number"
                  min="0"
                  placeholder="Low-stock threshold"
                  value={inventoryForm.threshold}
                  onChange={(event) => setInventoryForm((form) => ({ ...form, threshold: event.target.value }))}
                />
                <button type="submit">Add Inventory</button>
              </form>
              <table className="hk-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Stock Level</th>
                    <th>Status</th>
                    <th>Adjust</th>
                  </tr>
                </thead>
                <tbody>
                  {supplies.map((item) => (
                    <tr key={item.id}>
                      <td>{item.name || item.itemName || item.title || "Inventory item"}</td>
                      <td>{item.stock ?? item.quantity ?? item.count ?? 0} {item.unit || ""}</td>
                      <td>
                        {Number(item.stock ?? item.quantity ?? item.count ?? 0) <= Number(item.threshold ?? 0) ? (
                          <span className="hk-badge warning">Low Stock</span>
                        ) : (
                          <span className="hk-badge ok">In Stock</span>
                        )}
                      </td>
                      <td>
                        <button type="button" className="hk-stock-btn" aria-label="Remove one from stock" onClick={() => adjustInventory(item, -1)} disabled={Number(item.stock ?? item.quantity ?? item.count ?? 0) <= 0}>−</button>
                        <button type="button" className="hk-stock-btn" aria-label="Add one to stock" onClick={() => adjustInventory(item, 1)}>+</button>
                      </td>
                    </tr>
                  ))}
                  {supplies.length === 0 && !loading && (
                    <tr><td colSpan={4} className="hk-subtitle">No inventory records yet. Add an item above to start tracking stock.</td></tr>
                  )}
                </tbody>
              </table>
            </>
          )}

          {activeSection === "lost" && (
            <>
              <h2 className="hk-section-title">Lost & Found Log</h2>
              <form className="hk-form" onSubmit={addLostItem}>
                <input
                  aria-label="Item name"
                  placeholder="Item name"
                  value={lostItemForm.name}
                  onChange={(event) => setLostItemForm((form) => ({ ...form, name: event.target.value }))}
                  required
                />
                <input
                  aria-label="Description"
                  placeholder="Description / where found"
                  value={lostItemForm.desc}
                  onChange={(event) => setLostItemForm((form) => ({ ...form, desc: event.target.value }))}
                />
                <input
                  aria-label="Date found"
                  type="date"
                  value={lostItemForm.date}
                  onChange={(event) => setLostItemForm((form) => ({ ...form, date: event.target.value }))}
                />
                <button type="submit">Log Item</button>
              </form>
              <table className="hk-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Description</th>
                    <th>Date Found</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {lostItems.map((item) => (
                    <tr key={item.id}>
                      <td>{item.name || item.itemName || "Unlabeled item"}</td>
                      <td>{item.desc || item.description || "—"}</td>
                      <td>{dateText(item.date || item.dateFound || item.createdAt)}</td>
                      <td>
                        <select aria-label={`Lost item status for ${item.name}`} value={item.status || "Found"} onChange={(event) => updateLostItemStatus(item.id, event.target.value)}>
                          {item.status && !["Found", "Claimed", "Returned", "Disposed"].includes(item.status) && <option value={item.status}>{item.status}</option>}
                          {["Found", "Claimed", "Returned", "Disposed"].map((status) => <option key={status}>{status}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                  {lostItems.length === 0 && !loading && (
                    <tr><td colSpan={4} className="hk-subtitle">No lost & found items logged.</td></tr>
                  )}
                </tbody>
              </table>
            </>
          )}
        </main>
      </div>
    </div>
  );
};

export default Housekeepingdash;