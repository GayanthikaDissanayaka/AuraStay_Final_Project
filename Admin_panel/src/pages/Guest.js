import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from "react-router-dom";
import { db } from "../firebase/firebase";
import { collection, onSnapshot, addDoc, serverTimestamp, query, where, doc } from "firebase/firestore";
import {
  Users, Printer, Plus, Search, TriangleAlert, Star, Eye, X, User, Hotel, CreditCard,
} from 'lucide-react';
import './Guest.css';

// Local calendar day as "YYYY-MM-DD" for <input type="date" min>
const localDay = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const toDate = (value) => {
  if (!value) return null;
  const date = new Date(value.toDate ? value.toDate() : value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const Guest = () => {
  const navigate = useNavigate();
  const [guestDocs, setGuestDocs] = useState(null);
  const [bookingDocs, setBookingDocs] = useState(null);
  const [hotelDocs, setHotelDocs] = useState(null);
  const [roomDocs, setRoomDocs] = useState([]);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedGuest, setSelectedGuest] = useState(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [showAddBookingModal, setShowAddBookingModal] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [selectedDateFilter, setSelectedDateFilter] = useState('all');

  // New Booking Form State
  const [bookingFormData, setBookingFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    nicOrPassport: '',
    hotelId: '',
    roomNumber: '',
    roomType: '',
    checkInDate: '',
    checkOutDate: '',
    adults: 1,
    children: 0,
    totalAmount: '',
    specialRequests: ''
  });

  const [submittingBooking, setSubmittingBooking] = useState(false);

  // Live listeners: new guests and bookings appear without a refresh
  const sessionAccount = (() => { try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; } })();
  const sessionRole = String(sessionAccount.role || localStorage.getItem("userRole") || "").toLowerCase();
  const sessionHotelId = sessionAccount.hotelId || localStorage.getItem("hotelId") || "";
  const isGlobalAdmin = ["admin", "super_admin"].includes(sessionRole);
  const hotelConstraint = useMemo(() => (!isGlobalAdmin && sessionHotelId ? where("hotelId", "==", sessionHotelId) : null), [isGlobalAdmin, sessionHotelId]);

  useEffect(() => {
    const onError = (label) => (err) => {
      console.error(`Error listening to ${label}:`, err);
      setError(`Failed to load ${label}: ${err.message}`);
    };
    const unsubGuests = onSnapshot(
      hotelConstraint ? query(collection(db, "guests"), hotelConstraint) : collection(db, "guests"),
      (snap) => setGuestDocs(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      onError("guest profiles")
    );
    const unsubBookings = onSnapshot(
      hotelConstraint ? query(collection(db, "bookings"), hotelConstraint) : collection(db, "bookings"),
      (snap) => setBookingDocs(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      onError("bookings")
    );
    const unsubHotels = isGlobalAdmin
      ? onSnapshot(collection(db, "hotels"), (snap) => setHotelDocs(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onError("hotels"))
      : sessionHotelId
        ? onSnapshot(doc(db, "hotels", sessionHotelId), (snap) => setHotelDocs(snap.exists() ? [{ id: snap.id, ...snap.data() }] : []), onError("hotel"))
        : (() => { setHotelDocs([]); return () => {}; })();
    return () => { unsubGuests(); unsubBookings(); unsubHotels(); };
  }, [hotelConstraint, isGlobalAdmin, sessionHotelId]);

  useEffect(() => {
    const hotelId = bookingFormData.hotelId;
    if (!hotelId) { setRoomDocs([]); return undefined; }
    return onSnapshot(
      query(collection(db, "hotelRooms"), where("hotelId", "==", hotelId)),
      (snap) => setRoomDocs(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => { console.error("Error listening to hotel rooms:", err); setError(`Failed to load rooms: ${err.message}`); }
    );
  }, [bookingFormData.hotelId]);

  useEffect(() => {
    if (!bookingFormData.hotelId && hotelDocs?.length === 1) {
      setBookingFormData((prev) => ({ ...prev, hotelId: hotelDocs[0].id }));
    }
  }, [hotelDocs, bookingFormData.hotelId]);

  const loading = !error && (guestDocs === null || bookingDocs === null || hotelDocs === null);

  const guests = useMemo(() => {
    if (!guestDocs || !bookingDocs) return [];

    const bookingsMap = new Map();
    bookingDocs.forEach((booking) => {
      const guestId = booking.guestId || booking.userId;
      if (guestId) {
        if (!bookingsMap.has(guestId)) {
          bookingsMap.set(guestId, []);
        }
        bookingsMap.get(guestId).push(booking);
      }
    });

      const guestsList = [];
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      guestDocs.forEach((guestData) => {
        const guestBookings = bookingsMap.get(guestData.id) || [];

        // The guest app writes "Confirmed", the admin form "confirmed"
        const activeBooking = guestBookings.find(b =>
          ['confirmed', 'checked_in'].includes(String(b.status || '').toLowerCase())
        ) || guestBookings[0] || {};

        const checkInDate = toDate(activeBooking.checkInDate || activeBooking.checkIn);
        const checkOutDate = toDate(activeBooking.checkOutDate || activeBooking.checkOut);

        const isArrivingToday = checkInDate && checkInDate.toDateString() === today.toDateString();
        const isDepartingToday = checkOutDate && checkOutDate.toDateString() === today.toDateString();
        const isActiveToday = checkInDate && checkOutDate && checkInDate <= today && checkOutDate >= today;

        let numberOfNights = 1;
        if (checkInDate && checkOutDate) {
          const diffTime = Math.abs(checkOutDate - checkInDate);
          numberOfNights = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) || 1;
        }

        guestsList.push({
          id: guestData.id,
          name: guestData.fullName || guestData.name || "Guest",
          email: guestData.email || "N/A",
          phone: guestData.phone || "N/A",
          idNumber: guestData.nicOrPassport || "Pending",
          room: activeBooking.roomNumber || activeBooking.roomName || "Unassigned",
          hotelId: activeBooking.hotelId || "",
          hotelName: activeBooking.hotelName || hotelDocs?.find((hotel) => hotel.id === activeBooking.hotelId)?.name || "Not specified",
          roomType: activeBooking.roomType || "—",
          checkin: checkInDate ? checkInDate.toLocaleDateString() : "N/A",
          checkout: checkOutDate ? checkOutDate.toLocaleDateString() : "N/A",
          numberOfNights,
          // The guest app saves a single `guests` count instead of adults/children
          adults: activeBooking.adults ?? activeBooking.guests ?? 0,
          children: activeBooking.children ?? 0,
          totalAmount: activeBooking.totalAmount || 0,
          // Amounts are rupees; older guest-app bookings were labelled "$"/USD by mistake (display always shows Rs.)
          isArrivingToday,
          isDepartingToday,
          specialRequests: activeBooking.specialRequests || "None",
          hasSpecialRequest: Boolean(activeBooking.specialRequests && activeBooking.specialRequests !== "None"),
          status: isActiveToday ? "Active" : (checkInDate > today ? "Upcoming" : "Inactive"),
          loyaltyPoints: Number(guestData.loyaltyPoints) || 0,
          avatar: guestData.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(guestData.fullName || 'Guest')}&background=2563eb&color=fff`
        });
      });

      return guestsList;
  }, [guestDocs, bookingDocs, hotelDocs]);

  // Handle Form Input Changes
  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setBookingFormData(prev => ({ ...prev, [name]: value }));
  };

  // Submit New Booking to Firestore
  const handleCreateBooking = async (e) => {
    e.preventDefault();
    if (bookingFormData.checkInDate < localDay(0)) {
      alert("Check-in date cannot be in the past.");
      return;
    }
    if (bookingFormData.checkOutDate <= bookingFormData.checkInDate) {
      alert("Check-out must be after check-in.");
      return;
    }
    setSubmittingBooking(true);

    try {
      const selectedHotel = hotelDocs.find((hotel) => hotel.id === bookingFormData.hotelId);
      if (!selectedHotel) throw new Error("Choose a hotel before saving this booking.");
      const selectedRoom = roomDocs.find((room) => String(room.number) === bookingFormData.roomNumber);
      if (!selectedRoom || !availableRoomDocs.some((room) => room.id === selectedRoom.id)) throw new Error("Choose an available room for these dates.");

      // 1. Create Guest Record
      const guestRef = await addDoc(collection(db, "guests"), {
        hotelId: selectedHotel.id,
        hotelName: selectedHotel.name || "",
        fullName: bookingFormData.fullName,
        email: bookingFormData.email,
        phone: bookingFormData.phone,
        nicOrPassport: bookingFormData.nicOrPassport,
        room: bookingFormData.roomNumber,
        createdAt: serverTimestamp()
      });

      // 2. Create Booking Record linked with Guest ID
      await addDoc(collection(db, "bookings"), {
        guestId: guestRef.id,
        hotelId: selectedHotel.id,
        hotelName: selectedHotel.name || "",
        roomId: selectedRoom.id,
        guestName: bookingFormData.fullName,
        roomNumber: bookingFormData.roomNumber,
        roomType: selectedRoom.type || bookingFormData.roomType,
        checkInDate: new Date(bookingFormData.checkInDate),
        checkOutDate: new Date(bookingFormData.checkOutDate),
        // Same "YYYY-MM-DD" strings the guest app writes, for Front Desk and Analytics
        checkIn: bookingFormData.checkInDate,
        checkOut: bookingFormData.checkOutDate,
        adults: parseInt(bookingFormData.adults, 10),
        children: parseInt(bookingFormData.children, 10),
        totalAmount: parseFloat(bookingFormData.totalAmount || 0),
        currency: "LKR",
        specialRequests: bookingFormData.specialRequests || "None",
        status: "confirmed",
        createdAt: serverTimestamp()
      });

      // Close modal, reset form & refresh list
      setShowAddBookingModal(false);
      setBookingFormData({
        fullName: '', email: '', phone: '', nicOrPassport: '',
        hotelId: '', roomNumber: '', roomType: '', checkInDate: '', checkOutDate: '',
        adults: 1, children: 0, totalAmount: '', specialRequests: ''
      });

      alert("New booking created successfully!");
    } catch (err) {
      console.error("Error creating booking:", err);
      alert("Failed to create booking: " + err.message);
    } finally {
      setSubmittingBooking(false);
    }
  };

  const availableRoomDocs = roomDocs.filter((room) => !bookingDocs?.some((booking) => {
    if (booking.hotelId !== bookingFormData.hotelId || String(booking.roomNumber || booking.room || "") !== String(room.number)) return false;
    if (["cancelled", "canceled", "rejected", "checked_out", "completed"].includes(String(booking.status || "").toLowerCase())) return false;
    const bookedIn = String(booking.checkIn || booking.checkInDate?.toDate?.().toISOString().slice(0, 10) || "").slice(0, 10);
    const bookedOut = String(booking.checkOut || booking.checkOutDate?.toDate?.().toISOString().slice(0, 10) || "").slice(0, 10);
    return bookingFormData.checkInDate && bookingFormData.checkOutDate && bookedIn && bookedOut && bookingFormData.checkInDate < bookedOut && bookingFormData.checkOutDate > bookedIn;
  }));

  const filteredGuests = guests.filter(guest => {
    const matchesSearch = guest.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      guest.room.toLowerCase().includes(searchTerm.toLowerCase()) ||
      guest.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      guest.phone.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus = selectedStatus === 'all' || guest.status === selectedStatus;

    let matchesDate = true;
    if (selectedDateFilter === 'arrivals') matchesDate = guest.isArrivingToday;
    if (selectedDateFilter === 'departures') matchesDate = guest.isDepartingToday;
    if (selectedDateFilter === 'requests') matchesDate = guest.hasSpecialRequest;

    return matchesSearch && matchesStatus && matchesDate;
  });

  const stats = {
    total: guests.length,
    active: guests.filter(g => g.status === 'Active').length,
    upcoming: guests.filter(g => g.status === 'Upcoming').length,
    arrivalsToday: guests.filter(g => g.isArrivingToday).length,
    departuresToday: guests.filter(g => g.isDepartingToday).length,
  };

  if (loading) {
    return (
      <div className="guest-loading">
        <div className="loading-spinner"></div>
        <p>Loading guest profiles...</p>
      </div>
    );
  }

  return (
    <div className="guest-container">
      {/* Header Bar */}
      <div className="guest-header">
        <div>
          <h1 className="page-title">
            <span className="title-icon"><Users size={22} /></span> Guest Directory & Reservations
          </h1>
          <p className="page-subtitle">AuraStay Management Console • Live Guest Profiles</p>
        </div>
        <div className="header-actions">
          <button className="secondary-button" onClick={() => navigate("/admin/payments")}>
            <CreditCard size={16} aria-hidden="true" /> Payments &amp; Billing
          </button>
          <button className="secondary-button" onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" /> Export List
          </button>
          <button className="primary-button" onClick={() => setShowAddBookingModal(true)}>
            <Plus size={16} aria-hidden="true" /> Add Booking
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="stats-grid">
        <div className="stat-card">
          <h3 className="stat-value">{stats.total}</h3>
          <p className="stat-label">Total Guest Profiles</p>
        </div>
        <div className="stat-card">
          <h3 className="stat-value active-color">{stats.active}</h3>
          <p className="stat-label">In-House Active Stays</p>
        </div>
        <div className="stat-card">
          <h3 className="stat-value upcoming-color">{stats.upcoming}</h3>
          <p className="stat-label">Upcoming Arrivals</p>
        </div>
        <div className="stat-card">
          <h3 className="stat-value arrival-color">{stats.arrivalsToday}</h3>
          <p className="stat-label">Today's Check-ins</p>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="search-filter-bar">
        <div className="search-wrapper">
          <span className="search-icon"><Search size={16} /></span>
          <input
            type="text"
            className="search-input"
            placeholder="Search by guest name, room number, phone, email, or NIC..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <div className="filter-tabs">
          <button 
            className={`filter-tab ${selectedStatus === 'all' ? 'active' : ''}`}
            onClick={() => setSelectedStatus('all')}
          >
            All ({stats.total})
          </button>
          <button 
            className={`filter-tab ${selectedStatus === 'Active' ? 'active' : ''}`}
            onClick={() => setSelectedStatus('Active')}
          >
            <span className="tab-dot active" aria-hidden="true" /> Active ({stats.active})
          </button>
          <button 
            className={`filter-tab ${selectedStatus === 'Upcoming' ? 'active' : ''}`}
            onClick={() => setSelectedStatus('Upcoming')}
          >
            <span className="tab-dot upcoming" aria-hidden="true" /> Upcoming ({stats.upcoming})
          </button>
        </div>

        <div className="filter-dropdown-wrapper">
          <select 
            className="filter-select"
            value={selectedDateFilter} 
            onChange={(e) => setSelectedDateFilter(e.target.value)}
          >
            <option value="all">All Dates Filter</option>
            <option value="arrivals">Arriving Today ({stats.arrivalsToday})</option>
            <option value="departures">Departing Today ({stats.departuresToday})</option>
            <option value="requests">Special Requests Flagged</option>
          </select>
        </div>
      </div>

      {error && <div className="error-alert"><TriangleAlert size={16} aria-hidden="true" /> {error}</div>}

      {/* Guest Grid View */}
      {filteredGuests.length === 0 ? (
        <div className="empty-state">
          <h3>No matching guest records found</h3>
          <p>Try modifying your search query or check back when new reservations arrive.</p>
        </div>
      ) : (
        <div className="guests-grid">
          {filteredGuests.map(guest => (
            <div key={guest.id} className="guest-card">
              <div className="guest-card-header">
                <div className="guest-avatar">
                  <img src={guest.avatar} alt={guest.name} />
                  <span className={`status-indicator ${guest.status.toLowerCase()}`}></span>
                </div>
                <div className="guest-info">
                  <h3 className="guest-name">{guest.name}</h3>
                  <p className="guest-email">{guest.email}</p>
                </div>
                {guest.loyaltyPoints > 0 && (
                  <span className="loyalty-badge"><Star size={12} fill="currentColor" aria-hidden="true" /> {guest.loyaltyPoints} pts</span>
                )}
              </div>

              <div className="guest-card-body">
                <div className="info-row">
                  <span className="info-label">Hotel:</span>
                  <span className="info-value">{guest.hotelName}</span>
                </div>
                <div className="info-row">
                  <span className="info-label">Room & Type:</span>
                  <span className="info-value room-number">{guest.room} <small>({guest.roomType})</small></span>
                </div>
                <div className="info-row">
                  <span className="info-label">Occupancy:</span>
                  <span className="info-value">{guest.adults} Adults, {guest.children} Kids ({guest.numberOfNights} N)</span>
                </div>
                <div className="info-row">
                  <span className="info-label">Dates:</span>
                  <span className="info-value">{guest.checkin} → {guest.checkout}</span>
                </div>
              </div>

              <div className="guest-card-footer">
                <button 
                  className="action-btn view-btn"
                  onClick={() => {
                    setSelectedGuest(guest);
                    setShowDetailsModal(true);
                  }}
                >
                  <Eye size={15} aria-hidden="true" /> Details
                </button>
              </div>
            </div>
          ))}
        </div>
      )}


      {showDetailsModal && selectedGuest && (
        <div className="modal-overlay" onClick={() => setShowDetailsModal(false)}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="guest-details-title" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title" id="guest-details-title">Booking Details</h2>
              <button className="modal-close" onClick={() => setShowDetailsModal(false)} aria-label="Close"><X size={20} /></button>
            </div>
            <div className="modal-body">
              <div className="info-row"><span className="info-label">Guest:</span><span className="info-value">{selectedGuest.name} | {selectedGuest.email} | {selectedGuest.phone}</span></div>
              <div className="info-row"><span className="info-label">Hotel:</span><span className="info-value">{selectedGuest.hotelName}</span></div>
              <div className="info-row"><span className="info-label">Room:</span><span className="info-value">{selectedGuest.room} ({selectedGuest.roomType})</span></div>
              <div className="info-row"><span className="info-label">Check-in / Check-out:</span><span className="info-value">{selectedGuest.checkin} | {selectedGuest.checkout}</span></div>
              <div className="info-row"><span className="info-label">Status:</span><span className="info-value">{selectedGuest.status}</span></div>
              <button className="secondary-button" onClick={() => navigate("/admin/payments")}>
                <CreditCard size={16} aria-hidden="true" /> View Payments &amp; Billing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add New Booking Modal */}
      {showAddBookingModal && (
        <div className="modal-overlay" onClick={() => setShowAddBookingModal(false)}>
          <div className="modal-container form-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title"><Plus size={20} aria-hidden="true" /> Create Manual Reservation</h2>
              <button className="modal-close" onClick={() => setShowAddBookingModal(false)} aria-label="Close"><X size={20} /></button>
            </div>

            <form onSubmit={handleCreateBooking} className="booking-form">
              <div className="modal-body">
                
                {/* Guest Details */}
                <div className="form-section">
                  <h4 className="form-section-title"><User size={16} aria-hidden="true" /> Guest Information</h4>
                  <div className="form-grid">
                    <div className="form-group">
                      <label>Full Name *</label>
                      <input type="text" name="fullName" required value={bookingFormData.fullName} onChange={handleInputChange} placeholder="e.g. Kasun Perera" />
                    </div>
                    <div className="form-group">
                      <label>Email Address</label>
                      <input type="email" name="email" value={bookingFormData.email} onChange={handleInputChange} placeholder="kasun@example.com" />
                    </div>
                    <div className="form-group">
                      <label>Phone Number *</label>
                      <input type="tel" name="phone" required value={bookingFormData.phone} onChange={handleInputChange} placeholder="+94 77 123 4567" />
                    </div>
                    <div className="form-group">
                      <label>NIC / Passport No.</label>
                      <input type="text" name="nicOrPassport" value={bookingFormData.nicOrPassport} onChange={handleInputChange} placeholder="199512345678" />
                    </div>
                  </div>
                </div>

                {/* Reservation Details */}
                <div className="form-section">
                  <h4 className="form-section-title"><Hotel size={16} aria-hidden="true" /> Room & Stay Details</h4>
                  <div className="form-grid">
                    <div className="form-group">
                      <label>Hotel *</label>
                      <select name="hotelId" required value={bookingFormData.hotelId} onChange={(e) => setBookingFormData((prev) => ({ ...prev, hotelId: e.target.value, roomNumber: '', roomType: '' }))}>
                        <option value="">Select a hotel</option>
                        {(hotelDocs || []).map((hotel) => <option key={hotel.id} value={hotel.id}>{hotel.name || "Unnamed hotel"}</option>)}
                      </select>
                    </div>
                    <div className="form-group">
                      <label>Room Number *</label>
                      <select name="roomNumber" required value={bookingFormData.roomNumber} onChange={(e) => { const room = roomDocs.find((item) => String(item.number) === e.target.value); setBookingFormData((prev) => ({ ...prev, roomNumber: e.target.value, roomType: room?.type || '' })); }} disabled={!bookingFormData.hotelId || roomDocs.length === 0}>
                        <option value="">{bookingFormData.hotelId ? (roomDocs.length ? (availableRoomDocs.length ? "Select an available room" : "No rooms available for these dates") : "No rooms configured") : "Select a hotel first"}</option>
                        {roomDocs.map((room) => <option key={room.id} value={room.number}>Room {room.number} | {room.type || "Room"}</option>)}
                      </select>
                    </div>
                    <div className="form-group">
                      <label>Room Category</label>
                      <input value={bookingFormData.roomType || "Select a room"} readOnly />
                    </div>
                    <div className="form-group">
                      <label>Check-in Date *</label>
                      <input type="date" name="checkInDate" required min={localDay(0)} value={bookingFormData.checkInDate} onChange={handleInputChange} />
                    </div>
                    <div className="form-group">
                      <label>Check-out Date *</label>
                      <input type="date" name="checkOutDate" required min={bookingFormData.checkInDate || localDay(1)} value={bookingFormData.checkOutDate} onChange={handleInputChange} />
                    </div>
                    <div className="form-group">
                      <label>Adults</label>
                      <input type="number" min="1" name="adults" value={bookingFormData.adults} onChange={handleInputChange} />
                    </div>
                    <div className="form-group">
                      <label>Children</label>
                      <input type="number" min="0" name="children" value={bookingFormData.children} onChange={handleInputChange} />
                    </div>
                  </div>
                </div>

                {/* Payment & Requests */}
                <div className="form-section">
                  <h4 className="form-section-title"><CreditCard size={16} aria-hidden="true" /> Booking Charge & Special Requests</h4>
                  <div className="form-grid">
                    <div className="form-group">
                      <label>Booking Amount (LKR) *</label>
                      <input type="number" name="totalAmount" required value={bookingFormData.totalAmount} onChange={handleInputChange} placeholder="e.g. 25000" />
                    </div>
                    <div className="form-group full-width">
                      <label>Special Requests</label>
                      <textarea name="specialRequests" rows="2" value={bookingFormData.specialRequests} onChange={handleInputChange} placeholder="e.g. Late check-in, honeymoon setup, non-smoking floor"></textarea>
                    </div>
                  </div>
                </div>

              </div>

              <div className="modal-footer">
                <button type="button" className="close-modal-btn" onClick={() => setShowAddBookingModal(false)}>Cancel</button>
                <button type="submit" className="primary-button" disabled={submittingBooking}>
                  {submittingBooking ? "Saving..." : "Confirm & Save Booking"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};

export default Guest;