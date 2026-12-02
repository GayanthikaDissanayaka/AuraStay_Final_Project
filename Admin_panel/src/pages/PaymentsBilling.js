import React, { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { CreditCard } from "lucide-react";
import { db } from "../firebase/firebase";

const toMillis = (value) => value?.toMillis?.() ?? (value ? new Date(value).getTime() || 0 : 0);
const toDateText = (value) => {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : "—";
};

export default function PaymentsBilling() {
  const sessionAccount = (() => { try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; } })();
  const sessionRole = String(sessionAccount.role || localStorage.getItem("userRole") || "").toLowerCase();
  const sessionHotelId = sessionAccount.hotelId || localStorage.getItem("hotelId") || "";
  const isGlobalAdmin = ["admin", "super_admin"].includes(sessionRole);
  const [data, setData] = useState({ payments: [], bookings: [], orders: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isGlobalAdmin && !sessionHotelId) {
      setError("This staff account is not linked to a hotel. Contact an administrator.");
      setLoading(false);
      return undefined;
    }

    const remaining = new Set(["payments", "bookings", "orders"]);
    const sources = [
      ["payments", "payments"],
      ["bookings", "bookings"],
      ["restaurantOrders", "orders"],
    ];
    const unsubscribers = sources.map(([collectionName, key]) => {
      const source = collection(db, collectionName);
      const scopedSource = isGlobalAdmin ? source : query(source, where("hotelId", "==", sessionHotelId));
      return onSnapshot(
      scopedSource,
      (snapshot) => {
        setData((current) => ({
          ...current,
          [key]: snapshot.docs.map((item) => ({ id: item.id, ...item.data() })),
        }));
        remaining.delete(key);
        if (remaining.size === 0) setLoading(false);
      },
      (listenError) => {
        console.error(`${collectionName} billing listener error:`, listenError);
        setError((current) => current ? `${current}\n${collectionName}: ${listenError.message}` : `${collectionName}: ${listenError.message}`);
        remaining.delete(key);
        if (remaining.size === 0) setLoading(false);
      }
    );
    });
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [isGlobalAdmin, sessionHotelId]);

  const rows = useMemo(() => [
    ...data.payments.map((item) => ({
      id: `payment-${item.id}`,
      source: "Payment",
      reference: item.paymentId || item.transactionId || item.id,
      guest: item.guestName || item.guest || "—",
      detail: item.room ? `Room ${item.room}` : item.description || item.method || "—",
      amount: Number(item.amount ?? item.totalAmount ?? 0),
      status: item.status || "Recorded",
      createdAt: item.createdAt,
    })),
    ...data.bookings.map((item) => ({
      id: `booking-${item.id}`,
      source: "Booking charge",
      reference: item.bookingId || item.id,
      guest: item.guestName || "Guest",
      detail: `${item.hotelName || "Hotel"}${item.roomNumber ? ` · Room ${item.roomNumber}` : ""}`,
      amount: Number(item.totalAmount ?? item.totalPrice ?? 0),
      status: item.paymentStatus || item.status || "Booking recorded",
      createdAt: item.createdAt,
    })),
    ...data.orders.map((item) => ({
      id: `order-${item.id}`,
      source: "Restaurant bill",
      reference: item.orderNumber || item.id,
      guest: item.guestName || item.guest || "Guest",
      detail: item.table || `${item.deliveryType === "room" ? "Room" : "Table"} ${item.roomNumber || "—"}`,
      amount: Number(item.totalAmount ?? item.totalPrice ?? item.price ?? 0),
      status: item.status || "Order recorded",
      createdAt: item.createdAt,
    })),
  ].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)), [data]);

  const recordedPayments = data.payments.reduce(
    (sum, payment) => sum + Number(payment.amount ?? payment.totalAmount ?? 0), 0
  );
  const billableOrders = data.orders
    .filter((order) => !["cancelled"].includes(String(order.status || "").toLowerCase()))
    .reduce((sum, order) => sum + Number(order.totalAmount ?? order.totalPrice ?? order.price ?? 0), 0);
  const billableBookings = data.bookings
    .filter((booking) => !["cancelled"].includes(String(booking.status || "").toLowerCase()))
    .reduce((sum, booking) => sum + Number(booking.totalAmount ?? booking.totalPrice ?? 0), 0);

  return (
    <section style={{ padding: 24, color: "#172033" }}>
      <header>
        <h1 style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <CreditCard size={24} /> Payments &amp; Billing
        </h1>
        <p style={{ color: "#64748b" }}>Central ledger for recorded payments and hotel/restaurant billing.</p>
      </header>
      {error && <p role="alert" style={{ color: "#b91c1c", whiteSpace: "pre-line" }}>{error}</p>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 14, marginBottom: 20 }}>
        {[
          ["Recorded payments", recordedPayments],
          ["Hotel booking charges", billableBookings],
          ["Restaurant bills", billableOrders],
        ].map(([label, amount]) => (
          <article key={label} style={{ padding: 16, background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12 }}>
            <small style={{ color: "#64748b" }}>{label}</small>
            <h2 style={{ margin: "8px 0 0" }}>Rs. {Number(amount).toLocaleString()}</h2>
          </article>
        ))}
      </div>
      <div style={{ overflowX: "auto", background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
          <thead><tr>{["Type", "Reference", "Guest", "Room / Detail", "Amount", "Status", "Date"].map((label) => (
            <th key={label} style={{ textAlign: "left", padding: 12, borderBottom: "1px solid #e2e8f0" }}>{label}</th>
          ))}</tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                {[row.source, row.reference, row.guest, row.detail, `Rs. ${row.amount.toLocaleString()}`, row.status, toDateText(row.createdAt)]
                  .map((value, index) => <td key={index} style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>{value}</td>)}
              </tr>
            ))}
            {!loading && rows.length === 0 && <tr><td colSpan={7} style={{ padding: 20, textAlign: "center", color: "#64748b" }}>No payment or billing records are available.</td></tr>}
            {loading && <tr><td colSpan={7} style={{ padding: 20 }}>Loading billing records…</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
