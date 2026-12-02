import React, { useState, useEffect } from "react";
import { db } from "../firebase/firebase";
import { collection, onSnapshot, updateDoc, doc, deleteDoc, addDoc, serverTimestamp } from "firebase/firestore";
import { ClipboardList, Hourglass, Wrench, CircleCheck, ConciergeBell, Plus, Trash2, X, ListChecks } from "lucide-react";
import { updateDepartmentCopies } from "../services/requestSync";
import ServiceCatalog, { useServiceCatalog } from "./ServiceCatalog";
import "./ServiceRequest.css";

const STATUSES = ["Pending", "In Progress", "Completed", "Cancelled"];

// The mobile app writes serviceName/notes with "Pending"; older admin entries
// used requestType/description with "pending", so read both shapes.
const serviceOf = (req) => req.serviceName || req.requestType || "—";
const detailsOf = (req) => req.notes || req.description || "";
const statusOf = (req) =>
  STATUSES.find((s) => s.toLowerCase() === String(req.status || "pending").toLowerCase()) || "Pending";

const formatDate = (value) => (value?.toDate ? value.toDate().toLocaleString() : "Just now");

const ServiceRequest = () => {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const [newRequest, setNewRequest] = useState({
    guestName: "",
    roomNumber: "",
    requestType: "",
    description: "",
    priority: "Medium"
  });

  // Request types are the services in the Guest Services list (same list as the app)
  const { services: catalog } = useServiceCatalog();
  const requestTypes = [...catalog.map((s) => s.title), "Other"];

  const priorities = ["High", "Medium", "Low"];

  // Live listener so requests sent from the mobile app show up without a refresh
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "serviceRequests"),
      (snapshot) => {
        const requestsList = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        const millis = (value) => value?.toMillis?.() ?? Date.now();
        requestsList.sort((a, b) => millis(b.createdAt) - millis(a.createdAt));
        setRequests(requestsList);
        setLoading(false);
      },
      (err) => {
        console.error("Error fetching requests:", err);
        setError("Failed to load service requests: " + err.message);
        setLoading(false);
      }
    );
    return unsubscribe;
  }, []);

  const handleAddRequest = async () => {
    if (!newRequest.guestName || !newRequest.roomNumber) {
      setError("Please fill in guest name and room number");
      return;
    }

    try {
      const serviceName = newRequest.requestType || requestTypes[0];
      // Same field names as requests created in the mobile app
      await addDoc(collection(db, "serviceRequests"), {
        serviceName,
        category: catalog.find((s) => s.title === serviceName)?.category || "",
        roomNumber: newRequest.roomNumber,
        notes: newRequest.description,
        priority: newRequest.priority,
        guestName: newRequest.guestName,
        status: "Pending",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      setError(null);
      setShowAddModal(false);
      setNewRequest({
        guestName: "",
        roomNumber: "",
        requestType: "",
        description: "",
        priority: "Medium"
      });
    } catch (err) {
      console.error("Error adding request:", err);
      setError("Failed to add service request");
    }
  };

  const handleUpdateStatus = async (id, newStatus) => {
    try {
      const requestRef = doc(db, "serviceRequests", id);
      await updateDoc(requestRef, {
        status: newStatus,
        updatedAt: serverTimestamp()
      });
      // Housekeeping / Maintenance / Front Desk copies follow the same status
      await updateDepartmentCopies(id, newStatus);
    } catch (err) {
      console.error("Error updating status:", err);
      setError("Failed to update request status");
    }
  };

  const handleDeleteRequest = async (id) => {
    if (window.confirm("Are you sure you want to delete this request?")) {
      try {
        await deleteDoc(doc(db, "serviceRequests", id));
      } catch (err) {
        console.error("Error deleting request:", err);
        setError("Failed to delete request");
      }
    }
  };

  const getPriorityBadge = (priority) => {
    // Tone classes are defined in ServiceRequest.css (colours live in tokens.css)
    const priorityTones = {
      Emergency: "danger",
      Urgent: "danger",
      High: "danger",
      Medium: "warning",
      Normal: "warning",
      Low: "success"
    };
    const tone = priorityTones[priority] || priorityTones.Medium;
    return <span className={`priority-badge ${tone}`}>{priority || "Medium"}</span>;
  };

  if (loading) {
    return (
      <div className="sr-loading">
        <div className="spinner" />
        <p>Loading service requests...</p>
      </div>
    );
  }

  const countByStatus = (status) => requests.filter((req) => statusOf(req) === status).length;

  const stats = [
    { label: "Total Requests", value: requests.length, icon: ClipboardList },
    { label: "Pending", value: countByStatus("Pending"), icon: Hourglass },
    { label: "In Progress", value: countByStatus("In Progress"), icon: Wrench },
    { label: "Completed", value: countByStatus("Completed"), icon: CircleCheck }
  ];

  return (
    <div className="sr-container">
      <div className="sr-header">
        <div>
          <h1>Service Requests</h1>
          <p>Live guest requests from the mobile app and front desk</p>
        </div>
        <div className="sr-header-actions">
          <button className="add-request-btn secondary" onClick={() => setShowCatalog(true)}>
            <ListChecks size={16} aria-hidden="true" /> Guest Services List
          </button>
          <button className="add-request-btn" onClick={() => setShowAddModal(true)}>
            <Plus size={16} aria-hidden="true" /> New Request
          </button>
        </div>
      </div>

      {showCatalog && <ServiceCatalog onClose={() => setShowCatalog(false)} />}

      {error && <div className="error-message">{error}</div>}

      <div className="sr-stats">
        {stats.map((stat) => (
          <div className="stat-card" key={stat.label}>
            <span className="stat-icon"><stat.icon size={20} /></span>
            <div className="stat-info">
              <h3>{stat.label}</h3>
              <p className="stat-number">{stat.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="sr-table-container">
        <table className="sr-table">
          <thead>
            <tr>
              <th>Guest</th>
              <th>Room</th>
              <th>Service</th>
              <th>Details</th>
              <th>Priority</th>
              <th>Status</th>
              <th>Requested</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {requests.length === 0 ? (
              <tr>
                <td colSpan={8} className="no-data">
                  <div className="no-data-content">
                    <span className="no-data-icon"><ConciergeBell size={22} /></span>
                    <p>No service requests yet.</p>
                    <button onClick={() => setShowAddModal(true)}>Add a request</button>
                  </div>
                </td>
              </tr>
            ) : (
              requests.map((req) => (
                <tr key={req.id}>
                  <td>{req.guestName || "Guest"}</td>
                  <td>{req.roomNumber || "—"}</td>
                  <td>{serviceOf(req)}</td>
                  <td className="description-cell" title={detailsOf(req)}>
                    {detailsOf(req) || "—"}
                  </td>
                  <td>{getPriorityBadge(req.priority)}</td>
                  <td>
                    <select
                      className="status-select"
                      value={statusOf(req)}
                      onChange={(e) => handleUpdateStatus(req.id, e.target.value)}
                    >
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>{status}</option>
                      ))}
                    </select>
                  </td>
                  <td>{formatDate(req.createdAt)}</td>
                  <td>
                    <button
                      className="delete-btn"
                      title="Delete request"
                      aria-label="Delete request"
                      onClick={() => handleDeleteRequest(req.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>New Service Request</h3>
              <button className="close-modal" onClick={() => setShowAddModal(false)} aria-label="Close"><X size={20} /></button>
            </div>
            <div className="modal-body">
              <input
                placeholder="Guest name"
                value={newRequest.guestName}
                onChange={(e) => setNewRequest({ ...newRequest, guestName: e.target.value })}
              />
              <input
                placeholder="Room number"
                value={newRequest.roomNumber}
                onChange={(e) => setNewRequest({ ...newRequest, roomNumber: e.target.value })}
              />
              <select
                value={newRequest.requestType || requestTypes[0]}
                onChange={(e) => setNewRequest({ ...newRequest, requestType: e.target.value })}
              >
                {requestTypes.map((type) => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
              <select
                value={newRequest.priority}
                onChange={(e) => setNewRequest({ ...newRequest, priority: e.target.value })}
              >
                {priorities.map((priority) => (
                  <option key={priority} value={priority}>{priority}</option>
                ))}
              </select>
              <textarea
                rows={3}
                placeholder="Description"
                value={newRequest.description}
                onChange={(e) => setNewRequest({ ...newRequest, description: e.target.value })}
              />
            </div>
            <div className="modal-footer">
              <button className="cancel-btn" onClick={() => setShowAddModal(false)}>Cancel</button>
              <button className="save-btn" onClick={handleAddRequest}>Save Request</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ServiceRequest;
