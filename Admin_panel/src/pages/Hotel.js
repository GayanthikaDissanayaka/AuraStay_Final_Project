// Hotel.jsx
import React, { useState, useEffect } from "react";
import { db } from "../firebase/firebase"; // remove `storage` import
import {
  collection, getDocs, deleteDoc, doc, updateDoc, setDoc, onSnapshot, query, where, serverTimestamp, writeBatch,
} from "firebase/firestore";
import { uploadImage } from "../cloudinary/uploadImage";
import {
  Hotel as HotelIcon, BedDouble, Star, Plus, RefreshCw, TriangleAlert, Check,
  MapPin, Pencil, Trash2, Upload, X, DoorOpen,
} from "lucide-react";
import "./Hotel.css";

// Bookable rooms per hotel. The guest app's booking screen lists exactly these rooms.
// Doc id `${hotelId}_${number}` keeps room numbers unique within a hotel.
const ROOMS_COLLECTION = "hotelRooms";
const emptyRoom = { number: "", type: "", pricePerNight: "", capacity: "", features: "" };

// Hotel types available in the Add / Edit hotel forms
const HOTEL_TYPES = [
  "Hotel",
  "Resort",
  "Beach Hotel",
  "Boutique Hotel",
  "Villa",
  "Guest House",
  "Bungalow",
  "Hostel",
  "Surf Camp",
];

// Room numbers by floor, 10 rooms a floor: 101-110, 201-210, ...
const generatedRoomNumber = (index) => String((Math.floor(index / 10) + 1) * 100 + (index % 10) + 1);

const RoomsModal = ({ hotel, onClose }) => {
  const [rooms, setRooms] = useState([]);
  const [form, setForm] = useState(emptyRoom);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    return onSnapshot(
      query(collection(db, ROOMS_COLLECTION), where("hotelId", "==", hotel.id)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true }));
        setRooms(list);
      },
      (err) => {
        console.error("Rooms listener error:", err);
        setMessage("Could not load rooms: " + err.message);
      }
    );
  }, [hotel.id]);

  const saveRoom = async () => {
    const number = form.number.trim();
    const price = parseFloat(form.pricePerNight);
    if (!number || !form.type.trim() || !(price > 0)) {
      setMessage("Room number, type and a price per night are required.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await setDoc(doc(db, ROOMS_COLLECTION, `${hotel.id}_${number}`), {
        hotelId: hotel.id,
        hotelName: hotel.name || "",
        number,
        type: form.type.trim(),
        pricePerNight: price,
        capacity: parseInt(form.capacity) || null,
        features: form.features.split(",").map((f) => f.trim()).filter(Boolean),
        status: "available",
        updatedAt: serverTimestamp(),
      }, { merge: true });
      setForm(emptyRoom);
    } catch (err) {
      console.error("Error saving room:", err);
      setMessage("Could not save room: " + err.message);
    } finally {
      setBusy(false);
    }
  };

  // Rooms built from the hotel's own Total Rooms, Hotel Type and Min Price
  const totalRooms = parseInt(hotel.totalRooms) || 0;
  const generatedPrice = Number(hotel.minPrice) || Number(hotel.maxPrice) || 0;
  const missingCount = Math.max(totalRooms - rooms.length, 0);

  const generateRooms = async () => {
    if (!(generatedPrice > 0)) {
      setMessage("Set a Min Price for this hotel (Edit) before generating rooms.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      // Existing room numbers are kept as they are; only missing numbers are added
      const taken = new Set(rooms.map((r) => String(r.number)));
      const batch = writeBatch(db);
      let added = 0;
      for (let i = 0; added < missingCount; i++) {
        const number = generatedRoomNumber(i);
        if (taken.has(number)) continue;
        batch.set(doc(db, ROOMS_COLLECTION, `${hotel.id}_${number}`), {
          hotelId: hotel.id,
          hotelName: hotel.name || "",
          number,
          type: hotel.hotelType || "Standard",
          pricePerNight: generatedPrice,
          capacity: null,
          features: [],
          status: "available",
          updatedAt: serverTimestamp(),
        });
        added++;
      }
      await batch.commit();
    } catch (err) {
      console.error("Error generating rooms:", err);
      setMessage("Could not generate rooms: " + err.message);
    } finally {
      setBusy(false);
    }
  };

  const editRoom = (room) =>
    setForm({
      number: String(room.number),
      type: room.type || "",
      pricePerNight: String(room.pricePerNight || ""),
      capacity: room.capacity ? String(room.capacity) : "",
      features: (room.features || []).join(", "),
    });

  const removeRoom = async (room) => {
    if (!window.confirm(`Remove Room ${room.number}?`)) return;
    try {
      await deleteDoc(doc(db, ROOMS_COLLECTION, room.id));
    } catch (err) {
      console.error("Error removing room:", err);
      setMessage("Could not remove room: " + err.message);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal rooms-modal">
        <div className="modal-header">
          <h3>Rooms · {hotel.name || "Hotel"}</h3>
          <button className="close-modal" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <div className="modal-body">
          <p className="ui-muted">Guests can book only the rooms listed here. Saving an existing room number updates it.</p>
          {message && <p className="ui-alert ui-alert--danger">{message}</p>}

          {missingCount > 0 && (
            <div className="rooms-generate">
              <p className="ui-muted">
                This hotel has {totalRooms} rooms but {rooms.length} listed. Generate the other {missingCount} as
                "{hotel.hotelType || "Standard"}" rooms at {generatedPrice > 0 ? `Rs. ${generatedPrice.toLocaleString()}` : "its Min Price"} a night?
                You can edit or remove any of them afterwards.
              </p>
              <button className="save-btn" onClick={generateRooms} disabled={busy}>
                {busy ? "Generating..." : <><Plus size={15} aria-hidden="true" /> Generate {missingCount} rooms</>}
              </button>
            </div>
          )}

          <div className="modal-row">
            <input type="text" placeholder="Room number" value={form.number}
              onChange={(e) => setForm({ ...form, number: e.target.value })} />
            <input type="text" placeholder="Type (e.g. Deluxe)" value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value })} />
          </div>
          <div className="modal-row">
            <input type="number" placeholder="Price per night (LKR)" value={form.pricePerNight}
              onChange={(e) => setForm({ ...form, pricePerNight: e.target.value })} />
            <input type="number" placeholder="Max guests" value={form.capacity}
              onChange={(e) => setForm({ ...form, capacity: e.target.value })} />
          </div>
          <input type="text" placeholder="Features, comma-separated (e.g. Sea View, King Bed, AC)" value={form.features}
            onChange={(e) => setForm({ ...form, features: e.target.value })} />
          <button className="save-btn" onClick={saveRoom} disabled={busy}>
            {busy ? "Saving..." : <><Plus size={15} aria-hidden="true" /> Save Room</>}
          </button>

          <div className="ui-table-wrap">
            <table className="ui-table">
              <thead>
                <tr><th>Room</th><th>Type</th><th>Price / night</th><th>Guests</th><th>Features</th><th></th></tr>
              </thead>
              <tbody>
                {rooms.length === 0 ? (
                  <tr><td colSpan={6}>No rooms listed yet. Guests cannot book this hotel until rooms are added.</td></tr>
                ) : rooms.map((room) => (
                  <tr key={room.id}>
                    <td>{room.number}</td>
                    <td>{room.type}</td>
                    <td>Rs. {Number(room.pricePerNight || 0).toLocaleString()}</td>
                    <td>{room.capacity || "—"}</td>
                    <td>{(room.features || []).join(", ") || "—"}</td>
                    <td>
                      <button className="edit-btn" onClick={() => editRoom(room)} aria-label={`Edit room ${room.number}`}><Pencil size={14} /></button>
                      <button className="delete-btn" onClick={() => removeRoom(room)} aria-label={`Remove room ${room.number}`}><Trash2 size={14} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="modal-footer">
          <button className="cancel-btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

const Hotel = () => {
  const [hotels, setHotels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedHotel, setSelectedHotel] = useState(null);
  const [amenitiesInput, setAmenitiesInput] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [debug, setDebug] = useState("");
  const [roomsHotel, setRoomsHotel] = useState(null);

  const emptyHotel = {
    name: "",
    location: "",
    address: "",
    city: "",
    country: "",
    phone: "",
    email: "",
    adminName: "",
    adminEmail: "",
    hotelType: "",
    description: "",
    totalRooms: "",
    minPrice: "",
    maxPrice: "",
    images: []
  };
  const [showAddModal, setShowAddModal] = useState(false);
  const [newHotel, setNewHotel] = useState(emptyHotel);
  const [newAmenitiesInput, setNewAmenitiesInput] = useState("");
  const [newHotelId, setNewHotelId] = useState(null);
  const [addUploading, setAddUploading] = useState(false);
  const [addSaving, setAddSaving] = useState(false);

  useEffect(() => {
    fetchHotels();
  }, []);

  const fetchHotels = async () => {
    try {
      setLoading(true);
      setError(null);
      setDebug("Fetching hotels from Firebase...");

      console.log("Fetching hotels collection...");
      const hotelsCollection = collection(db, "hotels");
      const hotelsSnapshot = await getDocs(hotelsCollection);

      console.log("Hotels found:", hotelsSnapshot.size);
      setDebug(`Found ${hotelsSnapshot.size} hotels in database`);

      const hotelsList = [];
      hotelsSnapshot.forEach((doc) => {
        hotelsList.push({ id: doc.id, ...doc.data() });
      });

      setHotels(hotelsList);
      setDebug(`Successfully loaded ${hotelsList.length} hotels`);

    } catch (err) {
      console.error("Error fetching hotels:", err);
      setError("Failed to load hotels: " + err.message);
      setDebug("Error: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteHotel = async (id) => {
    if (window.confirm("Are you sure you want to delete this hotel?")) {
      try {
        await deleteDoc(doc(db, "hotels", id));
        // The hotel's rooms are not bookable any more either
        const roomsSnap = await getDocs(query(collection(db, ROOMS_COLLECTION), where("hotelId", "==", id)));
        await Promise.all(roomsSnap.docs.map((d) => deleteDoc(d.ref)));
        fetchHotels();
      } catch (err) {
        console.error("Error deleting hotel:", err);
        setError("Failed to delete hotel: " + err.message);
      }
    }
  };

  const openEditModal = (hotel) => {
    setSelectedHotel({ ...hotel, images: hotel.images || [] });
    setAmenitiesInput((hotel.amenities || []).join(", "));
  };

  const closeEditModal = () => {
    setSelectedHotel(null);
    setAmenitiesInput("");
  };

  const handleImageUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || !selectedHotel) return;

    setUploading(true);
    setError(null);
    try {
      const uploadedUrls = [];
      for (const file of files) {
        const url = await uploadImage(file);
        uploadedUrls.push(url);
      }
      setSelectedHotel((prev) => ({
        ...prev,
        images: [...(prev.images || []), ...uploadedUrls]
      }));
    } catch (err) {
      console.error("Error uploading images:", err);
      setError("Failed to upload image(s): " + err.message);
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleRemoveImage = (imageUrl) => {
    setSelectedHotel((prev) => ({
      ...prev,
      images: (prev.images || []).filter((img) => img !== imageUrl)
    }));
  };

  const handleEditHotel = async () => {
    if (!selectedHotel) return;

    setSaving(true);
    try {
      const hotelRef = doc(db, "hotels", selectedHotel.id);
      await updateDoc(hotelRef, {
        name: selectedHotel.name,
        location: selectedHotel.location,
        address: selectedHotel.address || "",
        city: selectedHotel.city || "",
        country: selectedHotel.country || "",
        phone: selectedHotel.phone || "",
        email: selectedHotel.email || "",
        adminName: selectedHotel.adminName || "",
        adminEmail: selectedHotel.adminEmail || "",
        hotelType: selectedHotel.hotelType || "",
        description: selectedHotel.description,
        totalRooms: selectedHotel.totalRooms,
        minPrice: selectedHotel.minPrice,
        maxPrice: selectedHotel.maxPrice,
        amenities: amenitiesInput
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean),
        images: selectedHotel.images || []
      });
      closeEditModal();
      fetchHotels();
    } catch (err) {
      console.error("Error updating hotel:", err);
      setError("Failed to update hotel: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  const openAddModal = () => {
    // Pre-generate the doc ID so images can be uploaded to a matching storage path
    // before the Firestore document actually exists.
    const newRef = doc(collection(db, "hotels"));
    setNewHotelId(newRef.id);
    setNewHotel(emptyHotel);
    setNewAmenitiesInput("");
    setShowAddModal(true);
  };

  const closeAddModal = () => {
    setShowAddModal(false);
    setNewHotel(emptyHotel);
    setNewAmenitiesInput("");
    setNewHotelId(null);
  };

  const handleNewImageUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || !newHotelId) return;

    setAddUploading(true);
    setError(null);
    try {
      const uploadedUrls = [];
      for (const file of files) {
        const url = await uploadImage(file);
        uploadedUrls.push(url);
      }
      setNewHotel((prev) => ({
        ...prev,
        images: [...(prev.images || []), ...uploadedUrls]
      }));
    } catch (err) {
      console.error("Error uploading images:", err);
      setError("Failed to upload image(s): " + err.message);
    } finally {
      setAddUploading(false);
      e.target.value = "";
    }
  };

  const handleRemoveNewImage = (imageUrl) => {
    setNewHotel((prev) => ({
      ...prev,
      images: (prev.images || []).filter((img) => img !== imageUrl)
    }));
  };

  const handleAddHotel = async () => {
    if (!newHotelId) return;

    if (!newHotel.name || !newHotel.location) {
      setError("Hotel name and location are required.");
      return;
    }

    setAddSaving(true);
    try {
      const hotelRef = doc(db, "hotels", newHotelId);
      await setDoc(hotelRef, {
        name: newHotel.name,
        location: newHotel.location,
        address: newHotel.address || "",
        city: newHotel.city || "",
        country: newHotel.country || "",
        phone: newHotel.phone || "",
        email: newHotel.email || "",
        adminName: newHotel.adminName || "",
        adminEmail: newHotel.adminEmail || "",
        hotelType: newHotel.hotelType || "",
        description: newHotel.description,
        totalRooms: parseInt(newHotel.totalRooms) || 0,
        minPrice: parseInt(newHotel.minPrice) || 0,
        maxPrice: parseInt(newHotel.maxPrice) || 0,
        availableRooms: parseInt(newHotel.totalRooms) || 0,
        amenities: newAmenitiesInput
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean),
        images: newHotel.images || [],
        createdAt: new Date().toISOString()
      });
      closeAddModal();
      fetchHotels();
    } catch (err) {
      console.error("Error adding hotel:", err);
      setError("Failed to add hotel: " + err.message);
    } finally {
      setAddSaving(false);
    }
  };

  const formatCurrency = (amount) => {
    return `Rs. ${new Intl.NumberFormat('en-LK', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(amount)}`;
  };

  const renderStars = (rating) => {
    const fullStars = Math.floor(rating);
    const stars = [];
    for (let i = 0; i < fullStars; i++) {
      stars.push(<Star key={i} size={14} fill="currentColor" aria-hidden="true" />);
    }
    return <span className="stars">{stars} {rating}</span>;
  };

  if (loading) {
    return (
      <div className="hotel-loading">
        <div className="spinner"></div>
        <p>Loading hotels from database...</p>
        <p className="hotel-debug">{debug}</p>
      </div>
    );
  }

  return (
    <div className="hotel-page">
      <div className="hotel-page-actions">
        <button className="add-hotel-btn" onClick={openAddModal}>
          <Plus size={16} aria-hidden="true" /> Add Hotel
        </button>
        <button
          className="refresh-btn"
          onClick={fetchHotels}
          title="Refresh Hotels"
          aria-label="Refresh Hotels"
        >
          <RefreshCw size={18} />
        </button>
      </div>

      {/* Stats Section */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon"><HotelIcon size={22} /></div>
          <div className="stat-info">
            <h3>Total Hotels</h3>
            <p className="stat-number">{hotels.length}</p>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon"><BedDouble size={22} /></div>
          <div className="stat-info">
            <h3>Total Rooms</h3>
            <p className="stat-number">{hotels.reduce((sum, h) => sum + (h.totalRooms || 0), 0)}</p>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon"><Star size={22} /></div>
          <div className="stat-info">
            <h3>Avg Rating</h3>
            <p className="stat-number">
              {(() => {
                // Only hotels that actually have a rating count towards the average
                const rated = hotels.filter((h) => Number(h.rating) > 0);
                return rated.length > 0
                  ? (rated.reduce((sum, h) => sum + Number(h.rating), 0) / rated.length).toFixed(1)
                  : "—";
              })()}
            </p>
          </div>
        </div>
      </div>

      {error && <div className="error-message"><TriangleAlert size={16} aria-hidden="true" /> {error}</div>}

      {/* Hotels List */}
      <div className="hotels-list">
        <div className="hotel-header">
          <h2><HotelIcon size={22} aria-hidden="true" /> Hotel Management</h2>
          <p>Manage hotel listings from registered hotels</p>
        </div>

        {hotels.length === 0 ? (
          <div className="no-hotels">
            <div className="no-hotels-icon"><HotelIcon size={26} /></div>
            <h3>No Hotels Registered Yet</h3>
            <p>Hotels registered through the registration page will appear here.</p>
            <div className="no-hotels-actions">
              <button className="refresh-btn" onClick={fetchHotels}>
                <RefreshCw size={16} aria-hidden="true" /> Check Again
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="registered-hotels-info">
              <span className="info-badge"><Check size={14} aria-hidden="true" /> Showing {hotels.length} registered hotels</span>
            </div>
            {hotels.map(hotel => (
              <div key={hotel.id} className="hotel-card">
                <div className="hotel-card-header">
                  {hotel.images && hotel.images.length > 0 ? (
                    <img
                      src={hotel.images[0]}
                      alt={hotel.name || "Hotel"}
                      className="hotel-card-thumbnail"
                    />
                  ) : (
                    <div className="hotel-icon"><HotelIcon size={40} /></div>
                  )}
                  <div className="hotel-basic-info">
                    <h3>{hotel.name || "No Name"}</h3>
                    <div className="hotel-rating">
                      {Number(hotel.rating) > 0 ? renderStars(Number(hotel.rating)) : <span className="ui-muted">No ratings yet</span>}
                    </div>
                    <p className="hotel-location"><MapPin size={14} aria-hidden="true" /> {hotel.address ? `${hotel.address}, ` : ""}{hotel.location || `${hotel.city || "Unknown"}, ${hotel.country || "Unknown"}`}</p>
                    {(hotel.phone || hotel.email) && <p className="hotel-location">{hotel.phone || ""}{hotel.phone && hotel.email ? ", " : ""}{hotel.email || ""}</p>}
                    {(hotel.adminName || hotel.adminEmail) && <p className="hotel-location">Owner: {hotel.adminName || "Not specified"}{hotel.adminEmail ? ` (${hotel.adminEmail})` : ""}</p>}
                  </div>
                </div>

                <p className="hotel-description">{hotel.description || "No description provided"}</p>

                <div className="hotel-details">
                  <div className="detail-item">
                    <span className="detail-label">Total Rooms:</span>
                    <span className="detail-value">{hotel.totalRooms || 0}</span>
                  </div>
                  <div className="detail-item">
                    <span className="detail-label">Available:</span>
                    <span className="detail-value available">{hotel.availableRooms || hotel.totalRooms || 0}</span>
                  </div>
                  <div className="detail-item">
                    <span className="detail-label">Price Range:</span>
                    <span className="detail-value">
                      {formatCurrency(hotel.minPrice || 0)} - {formatCurrency(hotel.maxPrice || 0)}
                    </span>
                  </div>
                  <div className="detail-item">
                    <span className="detail-label">Hotel Type:</span>
                    <span className="detail-value">{hotel.hotelType || "—"}</span>
                  </div>
                </div>

                <div className="hotel-amenities">
                  {hotel.amenities && hotel.amenities.slice(0, 6).map((amenity, index) => (
                    <span key={index} className="amenity-tag">{amenity}</span>
                  ))}
                  {hotel.amenities && hotel.amenities.length > 6 && (
                    <span className="amenity-tag">+{hotel.amenities.length - 6} more</span>
                  )}
                </div>

                <div className="hotel-actions">
                  <button className="edit-btn" onClick={() => setRoomsHotel(hotel)}><DoorOpen size={15} aria-hidden="true" /> Rooms</button>
                  <button className="edit-btn" onClick={() => openEditModal(hotel)}><Pencil size={15} aria-hidden="true" /> Edit</button>
                  <button className="delete-btn" onClick={() => handleDeleteHotel(hotel.id)}><Trash2 size={15} aria-hidden="true" /> Delete</button>
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      {roomsHotel && <RoomsModal hotel={roomsHotel} onClose={() => setRoomsHotel(null)} />}

      {/* Edit Modal */}
      {selectedHotel && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h3>Edit Hotel</h3>
              <button className="close-modal" onClick={closeEditModal} aria-label="Close"><X size={20} /></button>
            </div>
            <div className="modal-body">
              <input
                type="text"
                placeholder="Hotel Name"
                value={selectedHotel.name || ""}
                onChange={(e) => setSelectedHotel({ ...selectedHotel, name: e.target.value })}
              />
              <input
                type="text"
                placeholder="Location"
                value={selectedHotel.location || ""}
                onChange={(e) => setSelectedHotel({ ...selectedHotel, location: e.target.value })}
              />
              <input type="text" placeholder="Street address" value={selectedHotel.address || ""} onChange={(e) => setSelectedHotel({ ...selectedHotel, address: e.target.value })} />
              <div className="modal-row">
                <input type="text" placeholder="City" value={selectedHotel.city || ""} onChange={(e) => setSelectedHotel({ ...selectedHotel, city: e.target.value })} />
                <input type="text" placeholder="Country" value={selectedHotel.country || ""} onChange={(e) => setSelectedHotel({ ...selectedHotel, country: e.target.value })} />
              </div>
              <div className="modal-row">
                <input type="tel" placeholder="Hotel phone" value={selectedHotel.phone || ""} onChange={(e) => setSelectedHotel({ ...selectedHotel, phone: e.target.value })} />
                <input type="email" placeholder="Hotel email" value={selectedHotel.email || ""} onChange={(e) => setSelectedHotel({ ...selectedHotel, email: e.target.value })} />
              </div>
              <div className="modal-row">
                <input type="text" placeholder="Owner / admin name" value={selectedHotel.adminName || ""} onChange={(e) => setSelectedHotel({ ...selectedHotel, adminName: e.target.value })} />
                <input type="email" placeholder="Owner / admin email" value={selectedHotel.adminEmail || ""} onChange={(e) => setSelectedHotel({ ...selectedHotel, adminEmail: e.target.value })} />
              </div>
              <select
                value={selectedHotel.hotelType || ""}
                onChange={(e) => setSelectedHotel({ ...selectedHotel, hotelType: e.target.value })}
              >
                <option value="">Select Hotel Type</option>
                {[
                  ...HOTEL_TYPES,
                  // Keep a previously saved custom type selectable
                  ...(selectedHotel.hotelType && !HOTEL_TYPES.includes(selectedHotel.hotelType)
                    ? [selectedHotel.hotelType]
                    : []),
                ].map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <textarea
                placeholder="Description"
                value={selectedHotel.description || ""}
                onChange={(e) => setSelectedHotel({ ...selectedHotel, description: e.target.value })}
                rows="3"
              />
              <div className="modal-row">
                <input
                  type="number"
                  placeholder="Total Rooms"
                  value={selectedHotel.totalRooms || ""}
                  onChange={(e) => setSelectedHotel({ ...selectedHotel, totalRooms: parseInt(e.target.value) })}
                />
                <input
                  type="number"
                  placeholder="Min Price (LKR)"
                  value={selectedHotel.minPrice || ""}
                  onChange={(e) => setSelectedHotel({ ...selectedHotel, minPrice: parseInt(e.target.value) })}
                />
                <input
                  type="number"
                  placeholder="Max Price (LKR)"
                  value={selectedHotel.maxPrice || ""}
                  onChange={(e) => setSelectedHotel({ ...selectedHotel, maxPrice: parseInt(e.target.value) })}
                />
              </div>

              {/* Amenities */}
              <div className="edit-field-group">
                <label className="edit-field-label">Amenities (comma-separated)</label>
                <input
                  type="text"
                  placeholder="Free WiFi, Pool, Parking, Breakfast"
                  value={amenitiesInput}
                  onChange={(e) => setAmenitiesInput(e.target.value)}
                />
              </div>

              {/* Images */}
              <div className="edit-field-group">
                <label className="edit-field-label">Images</label>

                {selectedHotel.images && selectedHotel.images.length > 0 && (
                  <div className="image-thumb-grid">
                    {selectedHotel.images.map((url, idx) => (
                      <div key={idx} className="image-thumb-wrapper">
                        <img src={url} alt={`Hotel ${idx + 1}`} className="image-thumb" />
                        <button
                          type="button"
                          className="image-remove-btn"
                          onClick={() => handleRemoveImage(url)}
                          title="Remove image"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <label className="upload-btn">
                  {uploading ? "Uploading..." : <><Upload size={16} aria-hidden="true" /> Upload Images</>}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleImageUpload}
                    disabled={uploading}
                    style={{ display: "none" }}
                  />
                </label>
              </div>
            </div>
            <div className="modal-footer">
              <button className="cancel-btn" onClick={closeEditModal}>Cancel</button>
              <button className="save-btn" onClick={handleEditHotel} disabled={saving || uploading}>
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Hotel Modal */}
      {showAddModal && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h3>Add New Hotel</h3>
              <button className="close-modal" onClick={closeAddModal} aria-label="Close"><X size={20} /></button>
            </div>
            <div className="modal-body">
              <input
                type="text"
                placeholder="Hotel Name"
                value={newHotel.name}
                onChange={(e) => setNewHotel({ ...newHotel, name: e.target.value })}
              />
              <input
                type="text"
                placeholder="Location"
                value={newHotel.location}
                onChange={(e) => setNewHotel({ ...newHotel, location: e.target.value })}
              />
              <input type="text" placeholder="Street address" value={newHotel.address} onChange={(e) => setNewHotel({ ...newHotel, address: e.target.value })} />
              <div className="modal-row">
                <input type="text" placeholder="City" value={newHotel.city} onChange={(e) => setNewHotel({ ...newHotel, city: e.target.value })} />
                <input type="text" placeholder="Country" value={newHotel.country} onChange={(e) => setNewHotel({ ...newHotel, country: e.target.value })} />
              </div>
              <div className="modal-row">
                <input type="tel" placeholder="Hotel phone" value={newHotel.phone} onChange={(e) => setNewHotel({ ...newHotel, phone: e.target.value })} />
                <input type="email" placeholder="Hotel email" value={newHotel.email} onChange={(e) => setNewHotel({ ...newHotel, email: e.target.value })} />
              </div>
              <div className="modal-row">
                <input type="text" placeholder="Owner / admin name" value={newHotel.adminName} onChange={(e) => setNewHotel({ ...newHotel, adminName: e.target.value })} />
                <input type="email" placeholder="Owner / admin email" value={newHotel.adminEmail} onChange={(e) => setNewHotel({ ...newHotel, adminEmail: e.target.value })} />
              </div>
              <select
                value={newHotel.hotelType}
                onChange={(e) => setNewHotel({ ...newHotel, hotelType: e.target.value })}
              >
                <option value="">Select Hotel Type</option>
                {HOTEL_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <textarea
                placeholder="Description"
                value={newHotel.description}
                onChange={(e) => setNewHotel({ ...newHotel, description: e.target.value })}
                rows="3"
              />
              <div className="modal-row">
                <input
                  type="number"
                  placeholder="Total Rooms"
                  value={newHotel.totalRooms}
                  onChange={(e) => setNewHotel({ ...newHotel, totalRooms: e.target.value })}
                />
                <input
                  type="number"
                  placeholder="Min Price (LKR)"
                  value={newHotel.minPrice}
                  onChange={(e) => setNewHotel({ ...newHotel, minPrice: e.target.value })}
                />
                <input
                  type="number"
                  placeholder="Max Price (LKR)"
                  value={newHotel.maxPrice}
                  onChange={(e) => setNewHotel({ ...newHotel, maxPrice: e.target.value })}
                />
              </div>

              {/* Amenities */}
              <div className="edit-field-group">
                <label className="edit-field-label">Amenities (comma-separated)</label>
                <input
                  type="text"
                  placeholder="Free WiFi, Pool, Parking, Breakfast"
                  value={newAmenitiesInput}
                  onChange={(e) => setNewAmenitiesInput(e.target.value)}
                />
              </div>

              {/* Images */}
              <div className="edit-field-group">
                <label className="edit-field-label">Images</label>

                {newHotel.images && newHotel.images.length > 0 && (
                  <div className="image-thumb-grid">
                    {newHotel.images.map((url, idx) => (
                      <div key={idx} className="image-thumb-wrapper">
                        <img src={url} alt={`Hotel ${idx + 1}`} className="image-thumb" />
                        <button
                          type="button"
                          className="image-remove-btn"
                          onClick={() => handleRemoveNewImage(url)}
                          title="Remove image"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <label className="upload-btn">
                  {addUploading ? "Uploading..." : <><Upload size={16} aria-hidden="true" /> Upload Images</>}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleNewImageUpload}
                    disabled={addUploading}
                    style={{ display: "none" }}
                  />
                </label>
              </div>
            </div>
            <div className="modal-footer">
              <button className="cancel-btn" onClick={closeAddModal}>Cancel</button>
              <button className="save-btn" onClick={handleAddHotel} disabled={addSaving || addUploading}>
                {addSaving ? "Adding..." : "Add Hotel"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Hotel;