import React, { useState, useEffect, useRef } from "react";
import { X, Bell, BellOff } from "lucide-react";
import "./OrderManagement.css";
import { db } from "../firebase/firebase";
import {
  collection,
  query,
  orderBy,
  onSnapshot,
  doc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from "firebase/firestore";

const URGENT_AFTER_SECONDS = 15 * 60;

const LANES = [
  { key: "pending", label: "New Orders", next: "preparing", nextLabel: "Start Cooking" },
  { key: "preparing", label: "In Kitchen (Preparing)", next: "ready", nextLabel: "Mark Ready" },
  { key: "ready", label: "Ready for Delivery", next: "delivered", nextLabel: "Delivered / Served" },
  { key: "delivered", label: "Completed Orders", next: null, nextLabel: null },
];

export default function OrderManagement() {
  const [orders, setOrders] = useState([]);
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(Date.now());
  const [flashIds, setFlashIds] = useState(new Set());
  const [soundOn, setSoundOn] = useState(true);
  const [toasts, setToasts] = useState([]);
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const audioRef = useRef(null);
  const initialLoadRef = useRef(true);
  const knownOrderIdsRef = useRef(new Set());

  // Live timer for urgency counters
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const pushToast = (message, type = "info") => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  };

  const flashOrder = (id) => {
    setFlashIds((prev) => new Set(prev).add(id));
    setTimeout(() => {
      setFlashIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, 4000);
  };

  const playChime = () => {
    if (soundOn) {
      try {
        audioRef.current?.play().catch(() => {});
      } catch (e) {}
    }
  };

  // Listen to Firestore `restaurantOrders` collection in real-time
  useEffect(() => {
    let unsubscribe;
    try {
      const q = query(
        collection(db, "restaurantOrders"),
        orderBy("createdAt", "desc")
      );

      unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const list = snapshot.docs.map((d) => {
            const data = d.data();
            const createdAtMillis =
              data.createdAt?.toMillis?.() ||
              (data.createdAt?.seconds ? data.createdAt.seconds * 1000 : Date.now());

            // Normalize status to lowercase
            let status = (data.status || "pending").toLowerCase();
            if (status === "kitchen preparing" || status === "in progress") status = "preparing";
            if (status === "order received" || status === "received") status = "pending";
            if (status === "served" || status === "completed") status = "delivered";

            return {
              id: d.id,
              orderNumber: data.orderNumber || "",
              // The mobile app writes deliveryType plus a ready-made "Room 101" / "Table 5" label in `table`
              location:
                data.table ||
                `${(data.deliveryType || data.deliveryDestination) === "room" ? "Room" : "Table"} ${data.roomNumber || "—"}`,
              guest: data.guestName || data.guest || "Guest",
              items: Array.isArray(data.items)
                ? data.items
                : [
                    {
                      name: data.foodName || "Food Item",
                      qty: data.quantity || 1,
                      notes: data.spiceLevel ? `Spice: ${data.spiceLevel}` : "",
                      price: data.unitPrice || data.price || 0,
                    },
                  ],
              totalAmount: data.totalAmount || data.totalPrice || 0,
              specialNotes: data.specialNotes || data.notes || "",
              status: status,
              createdAt: createdAtMillis,
            };
          });

          // Give older records without a human order number a readable #001 style
          // ticket number, in chronological order, so the label is stable across refreshes.
          list.sort((a, b) => a.createdAt - b.createdAt);
          list.forEach((order, index) => {
            if (!/^\d+$/.test(String(order.orderNumber || ""))) {
              order.orderNumber = String(index + 1).padStart(3, "0");
            }
          });
          list.sort((a, b) => b.createdAt - a.createdAt);

          // Check if new orders arrived to flash & alert. `orders` in this closure is
          // always the initial empty array, so compare against ids seen so far instead.
          const newOrders = list.filter((o) => !knownOrderIdsRef.current.has(o.id));
          knownOrderIdsRef.current = new Set(list.map((o) => o.id));

          if (!initialLoadRef.current && newOrders.length > 0) {
            const newest = newOrders[0];
            flashOrder(newest.id);
            playChime();
            pushToast(`New Kitchen Order #${newest.orderNumber} for ${newest.location}!`, "new");
          }

          initialLoadRef.current = false;
          setOrders(list);
        },
        (err) => {
          console.error("Firestore restaurant orders error:", err);
          pushToast("Database listener error: " + err.message, "error");
        }
      );
    } catch (e) {
      console.error(e);
    }

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const updateStatus = async (id, newStatus) => {
    try {
      await updateDoc(doc(db, "restaurantOrders", id), {
        status: newStatus,
        updatedAt: serverTimestamp(),
      });
      pushToast(`Order status updated to ${newStatus}`, "info");
    } catch (err) {
      console.error("Error updating order status:", err);
      pushToast("Could not update order status in Firebase", "error");
    }
  };

  const cancelOrder = async (id) => {
    try {
      await updateDoc(doc(db, "restaurantOrders", id), {
        status: "cancelled",
        updatedAt: serverTimestamp(),
      });
      pushToast(`Order #${id} marked as cancelled`, "warn");
    } catch (err) {
      console.error("Error cancelling order:", err);
      pushToast("Could not cancel order", "error");
    }
    setConfirmCancelId(null);
  };

  const timeAgo = (createdAt) => {
    const seconds = Math.floor((now - createdAt) / 1000);
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${minutes % 60}m ago`;
  };

  const isUrgent = (order) =>
    order.status !== "delivered" &&
    order.status !== "cancelled" &&
    Math.floor((now - order.createdAt) / 1000) > URGENT_AFTER_SECONDS;

  const matchesSearch = (o) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return (
      o.id.toLowerCase().includes(term) ||
      o.orderNumber.toLowerCase().includes(term) ||
      o.location.toLowerCase().includes(term) ||
      o.guest.toLowerCase().includes(term) ||
      o.items.some((i) => (i.name || i.title || "").toLowerCase().includes(term))
    );
  };

  return (
    <div className="rail-page">
      <audio
        ref={audioRef}
        src="https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3"
        preload="auto"
      />

      <div className="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.type}`}>
            {t.message}
          </div>
        ))}
      </div>

      <header className="rail-header">
        <div className="rail-brand">
          <span className="brand-dot" />
          <h1>Kitchen & Restaurant Order Rail</h1>
        </div>

        <div className="rail-controls">
          <div className="search-wrap">
            <input
              type="search"
              placeholder="Search by room, ticket #, or item..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="search-input"
            />
            {search && (
              <button
                type="button"
                className="search-clear"
                onClick={() => setSearch("")}
                aria-label="Clear search"
              >
                <X size={16} />
              </button>
            )}
          </div>

          <button
            type="button"
            className={`icon-btn ${soundOn ? "active" : ""}`}
            onClick={() => setSoundOn((s) => !s)}
            title={soundOn ? "Mute chimes" : "Unmute chimes"}
            aria-label={soundOn ? "Mute order chime" : "Enable order chime"}
          >
            {soundOn ? <><Bell size={16} aria-hidden="true" /> Audio On</> : <><BellOff size={16} aria-hidden="true" /> Muted</>}
          </button>
        </div>
      </header>

      <main className="rail-lanes">
        {LANES.map((lane) => {
          const laneOrders = orders.filter(
            (o) => o.status === lane.key && matchesSearch(o)
          );

          return (
            <section key={lane.key} className={`lane lane-${lane.key}`}>
              <div className="lane-header">
                <span className="lane-title">{lane.label}</span>
                <span className="lane-count">{laneOrders.length}</span>
              </div>

              <div className="lane-body">
                {laneOrders.length === 0 ? (
                  <div className="lane-empty">No orders in this state</div>
                ) : (
                  laneOrders.map((order) => {
                    const flashing = flashIds.has(order.id);
                    const urgent = isUrgent(order);

                    return (
                      <article
                        key={order.id}
                        className={`ticket ${flashing ? "ticket-flash" : ""} ${
                          urgent ? "ticket-urgent" : ""
                        }`}
                      >
                        <header className="ticket-header">
                          <div className="ticket-meta">
                            <span className="ticket-id">#{order.orderNumber}</span>
                            <span className="ticket-table">{order.location}</span>
                            <span className="ticket-guest">({order.guest})</span>
                          </div>
                          <time
                            className="ticket-time"
                            dateTime={new Date(order.createdAt).toISOString()}
                            title={new Date(order.createdAt).toLocaleString()}
                          >
                            {urgent && <span className="urgent-tag">URGENT · </span>}
                            {new Date(order.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            {" · "}
                            {timeAgo(order.createdAt)}
                          </time>
                        </header>

                        <ul className="ticket-items">
                          {order.items.map((item, idx) => (
                            <li key={idx} className="ticket-item">
                              <span className="item-qty">{item.qty || item.quantity || 1}×</span>
                              <div className="item-body">
                                <span className="item-name">{item.name || item.title}</span>
                                {item.notes && (
                                  <span className="item-notes">Note: {item.notes}</span>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>

                        {order.specialNotes ? (
                          <div className="ticket-notes">
                            <strong>Guest Note:</strong> {order.specialNotes}
                          </div>
                        ) : null}

                        <div className="ticket-total">
                          Total <strong>Rs. {Number(order.totalAmount).toLocaleString()}</strong>
                        </div>

                        <footer className="ticket-footer">
                          {confirmCancelId === order.id ? (
                            <div className="cancel-confirm">
                              <span>Void order?</span>
                              <button
                                type="button"
                                className="btn-confirm-yes"
                                onClick={() => cancelOrder(order.id)}
                              >
                                Yes
                              </button>
                              <button
                                type="button"
                                className="btn-confirm-no"
                                onClick={() => setConfirmCancelId(null)}
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn-cancel"
                              onClick={() => setConfirmCancelId(order.id)}
                              title="Cancel / Void this order"
                            >
                              Void
                            </button>
                          )}

                          {lane.next && (
                            <button
                              type="button"
                              className="btn-advance"
                              onClick={() => updateStatus(order.id, lane.next)}
                            >
                              {lane.nextLabel} →
                            </button>
                          )}
                        </footer>
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </main>
    </div>
  );
}