import React, { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { CalendarDays, Search } from "lucide-react";
import { db } from "../firebase/firebase";

const dateText = (value) => {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString() : "—";
};

export default function Bookings() {
  const sessionAccount = (() => { try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; } })();
  const sessionRole = String(sessionAccount.role || localStorage.getItem("userRole") || "").toLowerCase();
  const sessionHotelId = sessionAccount.hotelId || localStorage.getItem("hotelId") || "";
  const isGlobalAdmin = ["admin", "super_admin"].includes(sessionRole);
  const [bookings, setBookings] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isGlobalAdmin && !sessionHotelId) {
      setError("This account is not linked to a hotel. Contact an administrator.");
      setLoading(false);
      return undefined;
    }
    const bookingsRef = collection(db, "bookings");
    const source = isGlobalAdmin ? bookingsRef : query(bookingsRef, where("hotelId", "==", sessionHotelId));
    return onSnapshot(
    source,
    (snapshot) => {
      const rows = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      rows.sort((a, b) => {
        const time = (value) => value?.toMillis?.() ?? (new Date(value || 0).getTime() || 0);
        return time(b.createdAt) - time(a.createdAt);
      });
      setBookings(rows);
      setError("");
      setLoading(false);
    },
    (listenError) => {
      console.error("Bookings listener error:", listenError);
      setError(`Could not load bookings: ${listenError.message}`);
      setLoading(false);
    }
  );
  }, [isGlobalAdmin, sessionHotelId]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return bookings;
    return bookings.filter((booking) =>
      [
        booking.bookingId, booking.guestName, booking.guestEmail, booking.hotelName,
        booking.roomNumber, booking.status,
      ].some((value) => String(value || "").toLowerCase().includes(term))
    );
  }, [bookings, search]);

  return (
    <section style={{ padding: 24, color: "#172033" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ margin: 0, display: "flex", alignItems: "center", gap: 10 }}>
            <CalendarDays size={24} /> Bookings
          </h1>
          <p style={{ color: "#64748b" }}>All hotel bookings, updated live.</p>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", border: "1px solid #dbe3ee", borderRadius: 10 }}>
          <Search size={16} />
          <input
            aria-label="Search bookings"
            placeholder="Search guest, hotel, room or status"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            style={{ border: 0, outline: 0, minWidth: 240 }}
          />
        </label>
      </header>
      {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
      <div style={{ overflowX: "auto", background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
          <thead>
            <tr>{["Reference", "Guest", "Hotel", "Room", "Stay", "Total", "Status"].map((label) => (
              <th key={label} style={{ textAlign: "left", padding: 12, borderBottom: "1px solid #e2e8f0" }}>{label}</th>
            ))}</tr>
          </thead>
          <tbody>
            {filtered.map((booking) => (
              <tr key={booking.id}>
                <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>{booking.bookingId || booking.id}</td>
                <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                  {booking.guestName || "Guest"}<br /><small>{booking.guestEmail || ""}</small>
                </td>
                <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>{booking.hotelName || "—"}</td>
                <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                  {[booking.roomType, booking.roomNumber].filter(Boolean).join(" · ") || "—"}
                </td>
                <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                  {dateText(booking.checkIn)} – {dateText(booking.checkOut)}
                </td>
                <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                  Rs. {Number(booking.totalAmount ?? booking.totalPrice ?? 0).toLocaleString()}
                </td>
                <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>{booking.status || "Pending"}</td>
              </tr>
            ))}
            {!loading && filtered.length === 0 && (
              <tr><td colSpan={7} style={{ padding: 20, textAlign: "center", color: "#64748b" }}>
                {search ? "No bookings match your search." : "No bookings recorded yet."}
              </td></tr>
            )}
            {loading && <tr><td colSpan={7} style={{ padding: 20 }}>Loading bookings…</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
