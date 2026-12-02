import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from "../firebase/firebase";
import {
  collection,
  query,
  where,
  onSnapshot,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp,
} from "firebase/firestore";
import {
  House, CalendarDays, ConciergeBell, DoorOpen, Hotel, Users, ClipboardList, ChartColumn,
} from 'lucide-react';
import './Frontdeskdas.css';
import { updateGuestRequestStatus } from '../services/requestSync';

const timestampMillis = (value) => value?.toMillis?.() ?? (value ? new Date(value).getTime() || 0 : 0);
const newestFirst = (a, b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt);

/*
  ---- Firestore schema this component expects ----
  (adjust the collection/field names below to match your real DB)

  reservations/{autoId}   { guest, room, status, checkIn, checkOut, createdAt }
  hotelRooms/{roomId}     { hotelId, number, status }
  guests/{autoId}         { name, email, phone, room, createdAt }
  requests/{autoId}       { text, room, resolved, createdAt }
*/

const navItems = [
  { key: 'dashboard', icon: House, label: 'Dashboard' },
  { key: 'reservations', icon: CalendarDays, label: 'Reservations' },
  { key: 'checkin', icon: ConciergeBell, label: 'Check-In' },
  { key: 'checkout', icon: DoorOpen, label: 'Check-Out' },
  { key: 'rooms', icon: Hotel, label: 'Room Status' },
  { key: 'guests', icon: Users, label: 'Guests' },
  { key: 'requests', icon: ClipboardList, label: 'Guest Requests' },
];

const statusMeta = {
  available: { label: 'Available', dot: 'dot-green' },
  occupied: { label: 'Occupied', dot: 'dot-blue' },
  cleaning: { label: 'Cleaning', dot: 'dot-yellow' },
  maintenance: { label: 'Maintenance', dot: 'dot-red' },
};

const reservationStatusClass = {
  Confirmed: 'badge-blue',
  confirmed: 'badge-blue', // written by the mobile app
  'Checked In': 'badge-green',
  Pending: 'badge-yellow',
  Cancelled: 'badge-red',
};

const reservationStatuses = ['Pending', 'Confirmed', 'Checked In', 'Cancelled'];

// Status written to the matching `bookings` doc, in the values the mobile app's
// availability check and the admin Dashboard already understand
const bookingStatusFor = {
  Pending: 'Pending',
  Confirmed: 'Confirmed',
  'Checked In': 'checked_in',
  Cancelled: 'cancelled',
};

// The mobile app writes lowercase statuses ("confirmed")
const canonicalReservationStatus = (status) =>
  reservationStatuses.find((s) => s.toLowerCase() === String(status || '').toLowerCase()) || 'Pending';

const roomCycle = ['available', 'occupied', 'cleaning', 'maintenance'];

// Housekeeping writes clean/dirty/cleaning/out into the same `rooms` docs
const fromHousekeeping = { clean: 'available', dirty: 'cleaning', out: 'maintenance' };
const frontDeskStatus = (status) => {
  const normalized = String(status || 'available').toLowerCase();
  return fromHousekeeping[normalized] || normalized;
};

// Local calendar day; toISOString() is UTC and is still "yesterday" before 05:30 in Sri Lanka
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Mobile bookings store checkIn as "YYYY-MM-DD"; older docs may hold a Timestamp
const dayString = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value.slice(0, 10);
  const d = value.toDate ? value.toDate() : value;
  return d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
};

const isOpenReservation = (r) =>
  !['checked in', 'cancelled'].includes(String(r.status || '').toLowerCase().replace(/_/g, ' '));

const Frontdeskdas = () => {
  const navigate = useNavigate();
  const [activeView, setActiveView] = useState('dashboard');
  const [menuOpen, setMenuOpen] = useState(false);

  // ---- Live Firestore-backed state ----
  const [reservations, setReservations] = useState([]);
  const [hotels, setHotels] = useState([]);
  const [selectedHotelFilter, setSelectedHotelFilter] = useState('');
  const [rooms, setRooms] = useState([]);
  const [guests, setGuests] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const sessionAccount = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
  const sessionRole = String(sessionAccount.role || localStorage.getItem('userRole') || '').toLowerCase();
  const sessionHotelId = sessionAccount.hotelId || localStorage.getItem('hotelId') || '';
  const globalHotelAccess = ['admin', 'super_admin'].includes(sessionRole);
  const scopedCollectionQuery = useCallback((name, ...constraints) => query(
    collection(db, name),
    ...((globalHotelAccess ? selectedHotelFilter : sessionHotelId) ? [where('hotelId', '==', globalHotelAccess ? selectedHotelFilter : sessionHotelId)] : []),
    ...constraints
  ), [globalHotelAccess, selectedHotelFilter, sessionHotelId]);

  // ---- Form state ----
  const [newReservation, setNewReservation] = useState({ guest: '', room: '', checkIn: '', checkOut: '' });
  const [checkInRoom, setCheckInRoom] = useState('');
  const [checkOutRoom, setCheckOutRoom] = useState('');
  const [newGuest, setNewGuest] = useState({ name: '', email: '', phone: '', room: '' });
  const [newRequest, setNewRequest] = useState({ text: '', room: '' });

  const handleLogout = () => {
    localStorage.removeItem('isAuthenticated');
    localStorage.removeItem('userEmail');
    localStorage.removeItem('userRole');
    localStorage.removeItem('user');
    navigate('/', { replace: true });
  };

  // ---- Real-time Firestore listeners ----
  useEffect(() => {
    const unsubscribers = [];
    let pending = 6; // hotels, reservations, bookable rooms, legacy rooms, guests, requests
    const loadedSources = new Set();
    let hotelRoomRows = [];
    let legacyRoomRows = [];

    const markLoaded = (source) => {
      if (loadedSources.has(source)) return;
      loadedSources.add(source);
      pending -= 1;
      if (pending <= 0) setLoading(false);
    };
    const applyRoomRows = () => {
      const merged = hotelRoomRows.map((room) => {
        const legacyRoom = legacyRoomRows.find((item) =>
          String(item.number || item.id) === String(room.number || room.id) &&
          (!room.hotelId || !item.hotelId || item.hotelId === room.hotelId)
        );
        return { ...room, status: frontDeskStatus(room.status || legacyRoom?.status) };
      });
      merged.sort((a, b) => String(a.number || '').localeCompare(String(b.number || ''), undefined, { numeric: true }));
      setRooms(merged);
    };

    const handleError = (label) => (err) => {
      console.error(`Error listening to ${label}:`, err);
      setErrorMsg(`Couldn't load ${label} (${err.code || 'Firestore error'}): ${err.message || 'Check Firestore access.'}`);
      markLoaded(label);
    };

    // Hotel names are joined client-side for legacy reservation records.
    unsubscribers.push(globalHotelAccess
      ? onSnapshot(collection(db, 'hotels'), (snap) => {
          setHotels(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          markLoaded('hotels');
        }, handleError('hotels'))
      : sessionHotelId
        ? onSnapshot(doc(db, 'hotels', sessionHotelId), (snap) => {
            setHotels(snap.exists() ? [{ id: snap.id, ...snap.data() }] : []);
            markLoaded('hotel');
          }, handleError('hotel'))
        : onSnapshot(collection(db, 'hotels'), () => {
            setHotels([]);
            markLoaded('hotels');
          }, handleError('hotels')));

    // Reservations
    unsubscribers.push(
      onSnapshot(
        scopedCollectionQuery('reservations'),
        (snap) => {
          setReservations(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(newestFirst));
          markLoaded('reservations');
        },
        handleError('reservations')
      )
    );

    // Hotel Management owns bookable room records. Legacy `rooms` statuses are used
    // only when a bookable room has not yet been assigned a current status.
    unsubscribers.push(
      onSnapshot(
        scopedCollectionQuery('hotelRooms'),
        (snap) => {
          hotelRoomRows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          applyRoomRows();
          markLoaded('hotel rooms');
        },
        handleError('hotel rooms')
      )
    );
    unsubscribers.push(
      onSnapshot(
        scopedCollectionQuery('rooms'),
        (snap) => {
          legacyRoomRows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          applyRoomRows();
          markLoaded('legacy room statuses');
        },
        handleError('legacy room statuses')
      )
    );

    // Guests
    unsubscribers.push(
      onSnapshot(
        scopedCollectionQuery('guests'),
        (snap) => {
          setGuests(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(newestFirst));
          markLoaded('guests');
        },
        handleError('guests')
      )
    );

    // Guest requests
    unsubscribers.push(
      onSnapshot(
        scopedCollectionQuery('requests'),
        (snap) => {
          setRequests(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(newestFirst));
          markLoaded('requests');
        },
        handleError('requests')
      )
    );

    return () => unsubscribers.forEach((unsub) => unsub());
  }, [globalHotelAccess, scopedCollectionQuery, selectedHotelFilter, sessionHotelId]);

  const hotelLabel = (reservation) => reservation.hotelName || hotels.find((hotel) => hotel.id === reservation.hotelId)?.name || 'Hotel not recorded';

  // ---- Handlers (writing to Firestore) ----
  const addReservation = async (e) => {
    e.preventDefault();
    if (!newReservation.guest || !newReservation.room) return;
    try {
      const currentUser = JSON.parse(localStorage.getItem('user') || '{}');
      const hotelId = currentUser.hotelId || localStorage.getItem('hotelId') || selectedHotelFilter || '';
      const hotel = hotels.find((item) => item.id === hotelId);
      await addDoc(collection(db, 'reservations'), {
        ...newReservation,
        hotelId,
        hotelName: hotel?.name || '',
        status: 'Pending',
        createdAt: serverTimestamp(),
      });
      setNewReservation({ guest: '', room: '', checkIn: '', checkOut: '' });
    } catch (err) {
      console.error('Error adding reservation:', err);
      setErrorMsg('Could not add reservation.');
    }
  };

  const handleCheckIn = async (e) => {
    e.preventDefault();
    if (!checkInRoom) return;
    try {
      // The open reservation for this room, not a cancelled or already checked-in one
      const match = reservations.find((r) => String(r.room) === checkInRoom && isOpenReservation(r));
      if (match) {
        // Also moves the linked booking to checked_in, so the guest app and Dashboard agree
        await updateReservationStatus(match, 'Checked In');
      }
      const room = rooms.find((item) => String(item.number || item.id) === checkInRoom);
      if (!room) throw new Error(`Room ${checkInRoom} was not found.`);
      await updateDoc(doc(db, 'hotelRooms', room.id), { status: 'occupied', updatedAt: serverTimestamp() });
      setCheckInRoom('');
    } catch (err) {
      console.error('Error checking in:', err);
      setErrorMsg('Could not check in guest.');
    }
  };

  const handleCheckOut = async (e) => {
    e.preventDefault();
    if (!checkOutRoom) return;
    try {
      const match =
        reservations.find((r) => String(r.room) === checkOutRoom && String(r.status).toLowerCase() === 'checked in') ||
        reservations.find((r) => String(r.room) === checkOutRoom && isOpenReservation(r));
      if (match) {
        // Close the linked booking first: its bookedRooms record would otherwise keep
        // the room blocked in the guest app until the original check-out date
        if (match.bookingNumber) {
          const linked = await getDocs(
            query(collection(db, 'bookings'), where('bookingId', '==', match.bookingNumber))
          );
          await Promise.all(
            linked.docs.flatMap((d) => [
              updateDoc(d.ref, { status: 'checked_out', updatedAt: serverTimestamp() }),
              updateDoc(doc(db, 'bookedRooms', d.id), { status: 'checked_out' }).catch((e) => {
                if (e.code !== 'not-found') throw e;
              }),
            ])
          );
        }
        await deleteDoc(doc(db, 'reservations', match.id));
      }
      const room = rooms.find((item) => String(item.number || item.id) === checkOutRoom);
      if (!room) throw new Error(`Room ${checkOutRoom} was not found.`);
      await updateDoc(doc(db, 'hotelRooms', room.id), { status: 'cleaning', updatedAt: serverTimestamp() });
      setCheckOutRoom('');
    } catch (err) {
      console.error('Error checking out:', err);
      setErrorMsg('Could not check out guest.');
    }
  };

  const updateReservationStatus = async (reservation, status) => {
    try {
      await updateDoc(doc(db, 'reservations', reservation.id), { status, updatedAt: serverTimestamp() });
      // Mobile bookings store the same code as bookings.bookingId
      if (reservation.bookingNumber) {
        const linked = await getDocs(
          query(collection(db, 'bookings'), where('bookingId', '==', reservation.bookingNumber))
        );
        await Promise.all(
          linked.docs.flatMap((d) => [
            updateDoc(d.ref, { status: bookingStatusFor[status], updatedAt: serverTimestamp() }),
            // Availability record (same id); bookings made before it existed have none
            updateDoc(doc(db, 'bookedRooms', d.id), { status: bookingStatusFor[status] }).catch((e) => {
              if (e.code !== 'not-found') throw e;
            }),
          ])
        );
      }
    } catch (err) {
      console.error('Error updating reservation status:', err);
      setErrorMsg('Could not update reservation status.');
    }
  };

  const cycleRoomStatus = async (roomNumber) => {
    try {
      const current = rooms.find((r) => r.number === roomNumber || r.id === roomNumber);
      const currentStatus = frontDeskStatus(current?.status);
      const nextIndex = (roomCycle.indexOf(currentStatus) + 1) % roomCycle.length;
      if (!current) throw new Error(`Room ${roomNumber} was not found.`);
      await updateDoc(doc(db, 'hotelRooms', current.id), {
        status: roomCycle[nextIndex],
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error('Error updating room status:', err);
      setErrorMsg('Could not update room status.');
    }
  };

  const addGuest = async (e) => {
    e.preventDefault();
    if (!newGuest.name) return;
    try {
      await addDoc(collection(db, 'guests'), { ...newGuest, createdAt: serverTimestamp() });
      setNewGuest({ name: '', email: '', phone: '', room: '' });
    } catch (err) {
      console.error('Error adding guest:', err);
      setErrorMsg('Could not add guest.');
    }
  };

  const addRequest = async (e) => {
    e.preventDefault();
    if (!newRequest.text) return;
    try {
      await addDoc(collection(db, 'requests'), {
        ...newRequest,
        resolved: false,
        createdAt: serverTimestamp(),
      });
      setNewRequest({ text: '', room: '' });
    } catch (err) {
      console.error('Error adding request:', err);
      setErrorMsg('Could not add request.');
    }
  };

  const toggleRequest = async (id) => {
    try {
      const current = requests.find((r) => r.id === id);
      await updateDoc(doc(db, 'requests', id), { resolved: !current?.resolved });
      await updateGuestRequestStatus(current?.serviceRequestId, current?.resolved ? 'Pending' : 'Completed');
    } catch (err) {
      console.error('Error updating request:', err);
      setErrorMsg('Could not update request.');
    }
  };

  // ---- Derived stats for Dashboard / Reports ----
  const checkinsToday = reservations.filter((r) => dayString(r.checkIn) === todayStr() && isOpenReservation(r)).length;
  const checkoutsToday = reservations.filter((r) => dayString(r.checkOut) === todayStr()).length;
  const availableRooms = rooms.filter((r) => r.status === 'available').length;
  const occupancyRate = rooms.length
    ? Math.round((rooms.filter((r) => r.status === 'occupied').length / rooms.length) * 100)
    : 0;

  return (
    <div className="fd-shell">
      {/* Top bar */}
      <header className="fd-topbar">
        <div className="fd-topbar-left">
          <span className="fd-logo">H</span>
          <span className="fd-title">Front Desk Dashboard</span>
        </div>
        <div className="fd-topbar-right">
          <div className="fd-profile" onClick={() => setMenuOpen((o) => !o)}>
            <span className="fd-avatar">FD</span>
            {menuOpen && (
              <div className="fd-profile-menu">
                <button onClick={handleLogout}>Log out</button>
              </div>
            )}
          </div>
        </div>
      </header>

      {errorMsg && (
        <div className="fd-error">
          {errorMsg}
        </div>
      )}

      <div className="fd-body">
        {/* Sidebar */}
        <aside className="fd-sidebar">
          <nav className="fd-nav">
            {navItems.map((item) => (
              <button
                key={item.key}
                className={`fd-nav-item ${activeView === item.key ? 'is-active' : ''}`}
                onClick={() => setActiveView(item.key)}
              >
                <span className="fd-nav-icon"><item.icon size={18} aria-hidden="true" /></span>
                {item.label}
              </button>
            ))}
          </nav>
        </aside>

        {/* Main content */}
        <main className="fd-main">
          {loading && (
            <p className="fd-placeholder" style={{ marginBottom: 20 }}>
              Loading live data from Firestore…
            </p>
          )}

          {globalHotelAccess ? (
            <div className="fd-hotel-filter">
              <label htmlFor="fd-hotel-filter">Hotel</label>
              <select id="fd-hotel-filter" value={selectedHotelFilter} onChange={(e) => setSelectedHotelFilter(e.target.value)}>
                <option value="">All hotels</option>
                {hotels.map((hotel) => <option key={hotel.id} value={hotel.id}>{hotel.name || "Unnamed hotel"}</option>)}
              </select>
            </div>
          ) : hotels[0] ? <p className="fd-placeholder">Hotel: {hotels[0].name || hotels[0].location || "Assigned hotel"}</p> : null}

          {activeView === 'dashboard' && (
            <>
              <h2 className="fd-section-title">Today's Overview</h2>
              <div className="fd-kpi-grid">
                <div className="fd-kpi-card">
                  <span className="fd-kpi-icon"><ConciergeBell size={20} /></span>
                  <div>
                    <p className="fd-kpi-value">{checkinsToday}</p>
                    <p className="fd-kpi-label">Today's Check-ins</p>
                  </div>
                </div>
                <div className="fd-kpi-card">
                  <span className="fd-kpi-icon"><DoorOpen size={20} /></span>
                  <div>
                    <p className="fd-kpi-value">{checkoutsToday}</p>
                    <p className="fd-kpi-label">Today's Check-outs</p>
                  </div>
                </div>
                <div className="fd-kpi-card">
                  <span className="fd-kpi-icon"><Hotel size={20} /></span>
                  <div>
                    <p className="fd-kpi-value">{availableRooms}</p>
                    <p className="fd-kpi-label">Available Rooms</p>
                  </div>
                </div>
                <div className="fd-kpi-card">
                  <span className="fd-kpi-icon"><ChartColumn size={20} /></span>
                  <div>
                    <p className="fd-kpi-value">{occupancyRate}%</p>
                    <p className="fd-kpi-label">Occupancy Rate</p>
                  </div>
                </div>
              </div>

              <div className="fd-two-col">
                <section className="fd-panel">
                  <h3 className="fd-panel-title">Recent Reservations</h3>
                  <table className="fd-table">
                    <thead>
                      <tr><th>Guest</th><th>Hotel</th><th>Room</th><th>Status</th></tr>
                    </thead>
                    <tbody>
                      {reservations.slice(0, 5).map((r) => (
                        <tr key={r.id}>
                          <td>{r.guest}</td>
                          <td>{hotelLabel(r)}</td>
                          <td>{r.room}</td>
                          <td>
                            <span className={`fd-badge ${reservationStatusClass[r.status] || 'badge-yellow'}`}>
                              {r.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {reservations.length === 0 && !loading && (
                        <tr><td colSpan={4} className="fd-placeholder">No reservations yet.</td></tr>
                      )}
                    </tbody>
                  </table>
                </section>

                <section className="fd-panel">
                  <h3 className="fd-panel-title">Room Status</h3>
                  <div className="fd-room-grid">
                    {rooms.map((room) => (
                      <div className="fd-room-chip" key={room.id}>
                        <span className={`fd-dot ${statusMeta[room.status]?.dot || 'dot-green'}`} />
                        <span>{room.number || room.id}</span>
                        <span>{statusMeta[room.status]?.label || room.status}</span>
                      </div>
                    ))}
                  </div>
                  <div className="fd-legend">
                    {Object.entries(statusMeta).map(([key, meta]) => (
                      <span className="fd-legend-item" key={key}>
                        <span className={`fd-dot ${meta.dot}`} /> {meta.label}
                      </span>
                    ))}
                  </div>
                </section>
              </div>

              <section className="fd-panel">
                <h3 className="fd-panel-title">Today's Guest Requests</h3>
                <ul className="fd-request-list">
                  {requests.filter((r) => !r.resolved).map((req) => (
                    <li key={req.id}>
                      <span className="fd-request-dot" />
                      {req.text || req.type} <span className="fd-request-room">Room {req.room}</span>
                    </li>
                  ))}
                  {requests.filter((r) => !r.resolved).length === 0 && (
                    <p className="fd-placeholder">No open requests.</p>
                  )}
                </ul>
              </section>
            </>
          )}

          {activeView === 'reservations' && (
            <>
              <h2 className="fd-section-title">Reservations</h2>
              <section className="fd-panel">
                <h3 className="fd-panel-title">Add Reservation</h3>
                <form className="fd-form" onSubmit={addReservation}>
                  <input placeholder="Guest name" value={newReservation.guest}
                    onChange={(e) => setNewReservation({ ...newReservation, guest: e.target.value })} />
                  <input placeholder="Room number" value={newReservation.room}
                    onChange={(e) => setNewReservation({ ...newReservation, room: e.target.value })} />
                  <input type="date" value={newReservation.checkIn}
                    onChange={(e) => setNewReservation({ ...newReservation, checkIn: e.target.value })} />
                  <input type="date" value={newReservation.checkOut}
                    onChange={(e) => setNewReservation({ ...newReservation, checkOut: e.target.value })} />
                  <button type="submit" className="fd-btn">Add</button>
                </form>
              </section>

              <section className="fd-panel">
                <h3 className="fd-panel-title">All Reservations</h3>
                <table className="fd-table">
                  <thead>
                    <tr>
                      <th>Guest</th><th>Hotel</th><th>Room</th><th>Check-in</th><th>Check-out</th>
                      <th>Price</th><th>Booked</th><th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reservations.map((r) => (
                      <tr key={r.id}>
                        <td>{r.guest}</td>
                        <td>{hotelLabel(r)}</td>
                        <td>{r.room}{r.type ? ` (${r.type})` : ''}</td>
                        <td>{r.checkIn || '—'}</td>
                        <td>{r.checkOut || '—'}</td>
                        <td>{r.amount != null ? `Rs. ${Number(r.amount).toLocaleString()}` : '—'}</td>
                        <td>{r.createdAt?.toDate ? r.createdAt.toDate().toLocaleString() : 'just now'}</td>
                        <td>
                          <select
                            className={`fd-badge fd-status-select ${reservationStatusClass[canonicalReservationStatus(r.status)]}`}
                            value={canonicalReservationStatus(r.status)}
                            onChange={(e) => updateReservationStatus(r, e.target.value)}
                            aria-label={`Status for ${r.guest}`}
                          >
                            {reservationStatuses.map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </>
          )}

          {activeView === 'checkin' && (
            <>
              <h2 className="fd-section-title">Check-In</h2>
              <section className="fd-panel">
                <h3 className="fd-panel-title">Check in a guest by room number</h3>
                <form className="fd-form" onSubmit={handleCheckIn}>
                  <input
                    placeholder="Room number (e.g. 201)"
                    value={checkInRoom}
                    onChange={(e) => setCheckInRoom(e.target.value)}
                  />
                  <button type="submit" className="fd-btn">Check In</button>
                </form>
                <p className="fd-placeholder">
                  Marks the matching reservation as "Checked In" and the room as Occupied in Firestore.
                </p>
              </section>
            </>
          )}

          {activeView === 'checkout' && (
            <>
              <h2 className="fd-section-title">Check-Out</h2>
              <section className="fd-panel">
                <h3 className="fd-panel-title">Check out a guest by room number</h3>
                <form className="fd-form" onSubmit={handleCheckOut}>
                  <input
                    placeholder="Room number (e.g. 201)"
                    value={checkOutRoom}
                    onChange={(e) => setCheckOutRoom(e.target.value)}
                  />
                  <button type="submit" className="fd-btn">Check Out</button>
                </form>
                <p className="fd-placeholder">
                  Removes the reservation and marks the room as needing Cleaning in Firestore.
                </p>
              </section>
            </>
          )}

          {activeView === 'rooms' && (
            <>
              <h2 className="fd-section-title">Room Status</h2>
              <section className="fd-panel">
                <h3 className="fd-panel-title">Click a room to cycle its status</h3>
                <div className="fd-room-grid fd-room-grid-lg">
                  {rooms.map((room) => (
                    <button
                      className="fd-room-chip fd-room-chip-btn"
                      key={room.id}
                      onClick={() => cycleRoomStatus(room.number || room.id)}
                    >
                      <span className={`fd-dot ${statusMeta[room.status]?.dot || 'dot-green'}`} />
                      <span>{room.number || room.id}</span>
                      <span>{statusMeta[room.status]?.label || room.status}</span>
                    </button>
                  ))}
                </div>
                <div className="fd-legend">
                  {Object.entries(statusMeta).map(([key, meta]) => (
                    <span className="fd-legend-item" key={key}>
                      <span className={`fd-dot ${meta.dot}`} /> {meta.label}
                    </span>
                  ))}
                </div>
              </section>
            </>
          )}

          {activeView === 'guests' && (
            <>
              <h2 className="fd-section-title">Guests</h2>
              <section className="fd-panel">
                <h3 className="fd-panel-title">Add Guest</h3>
                <form className="fd-form" onSubmit={addGuest}>
                  <input placeholder="Full name" value={newGuest.name}
                    onChange={(e) => setNewGuest({ ...newGuest, name: e.target.value })} />
                  <input placeholder="Email" value={newGuest.email}
                    onChange={(e) => setNewGuest({ ...newGuest, email: e.target.value })} />
                  <input placeholder="Phone" value={newGuest.phone}
                    onChange={(e) => setNewGuest({ ...newGuest, phone: e.target.value })} />
                  <input placeholder="Room" value={newGuest.room}
                    onChange={(e) => setNewGuest({ ...newGuest, room: e.target.value })} />
                  <button type="submit" className="fd-btn">Add Guest</button>
                </form>
              </section>

              <section className="fd-panel">
                <h3 className="fd-panel-title">Guest Directory</h3>
                <table className="fd-table">
                  <thead>
                    <tr><th>Name</th><th>Email</th><th>Phone</th><th>Room</th></tr>
                  </thead>
                  <tbody>
                    {guests.map((g) => (
                      <tr key={g.id}>
                        <td>{g.name}</td>
                        <td>{g.email || '—'}</td>
                        <td>{g.phone || '—'}</td>
                        <td>{g.room || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </>
          )}

          {activeView === 'requests' && (
            <>
              <h2 className="fd-section-title">Guest Requests</h2>
              <section className="fd-panel">
                <h3 className="fd-panel-title">Log a request</h3>
                <form className="fd-form" onSubmit={addRequest}>
                  <input placeholder="Request (e.g. Extra Towels)" value={newRequest.text}
                    onChange={(e) => setNewRequest({ ...newRequest, text: e.target.value })} />
                  <input placeholder="Room" value={newRequest.room}
                    onChange={(e) => setNewRequest({ ...newRequest, room: e.target.value })} />
                  <button type="submit" className="fd-btn">Add Request</button>
                </form>
              </section>

              <section className="fd-panel">
                <h3 className="fd-panel-title">All Requests</h3>
                <ul className="fd-request-list">
                  {requests.map((req) => (
                    <li key={req.id} className={req.resolved ? 'fd-request-resolved' : ''}>
                      <span className="fd-request-dot" />
                      {req.text || req.type} <span className="fd-request-room">Room {req.room}</span>
                      <button className="fd-link-btn" onClick={() => toggleRequest(req.id)}>
                        {req.resolved ? 'Reopen' : 'Mark done'}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}

        </main>
      </div>
    </div>
  );
};

export default Frontdeskdas;