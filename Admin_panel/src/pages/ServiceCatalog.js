import React, { useEffect, useState } from "react";
import { db } from "../firebase/firebase";
import {
  collection, addDoc, deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc, writeBatch,
} from "firebase/firestore";
import { Pencil, Plus, Trash2, X } from "lucide-react";

// The Guest Services list shown in the mobile app (Services screen) comes from
// this collection. The category decides which dashboard receives the request.
export const CATALOG_COLLECTION = "serviceCatalog";

export const CATEGORIES = [
  { value: "housekeeping", label: "Housekeeping" },
  { value: "maintenance", label: "Maintenance" },
  { value: "frontdesk", label: "Front Desk" },
  { value: "transport", label: "Transport" },
];

// Written only when staff click "Add standard services" on an empty list
// (the services the app used to have built in), then editable like any other.
const STANDARD_SERVICES = [
  { category: "housekeeping", icon: "🧹", title: "Room Cleaning", description: "Full room cleaning, fresh bed linens and trash clearance.", eta: "20-30 min" },
  { category: "housekeeping", icon: "🧺", title: "Fresh Towels & Linens", description: "Set of clean bath towels, hand towels, and bath mat.", eta: "10-15 min" },
  { category: "housekeeping", icon: "🧴", title: "Toiletries Restock", description: "Shampoo, body wash, dental kit, and soap refills.", eta: "10-15 min" },
  { category: "housekeeping", icon: "🛏️", title: "Extra Pillows & Blanket", description: "Soft or firm pillows and an extra cozy blanket.", eta: "15 min" },
  { category: "maintenance", icon: "❄️", title: "AC / Climate Control", description: "Air conditioning repair, temperature adjustment, or filter check.", eta: "15-20 min", badge: "Priority" },
  { category: "maintenance", icon: "📺", title: "TV & Wi-Fi Help", description: "Assistance with TV channels, streaming, or Wi-Fi connection.", eta: "15 min" },
  { category: "maintenance", icon: "🚿", title: "Plumbing & Hot Water", description: "Shower, faucet, water pressure, or drainage support.", eta: "15-25 min", badge: "Urgent" },
  { category: "maintenance", icon: "💡", title: "Lighting & Electrical", description: "Bulb replacement, power outlet inspection, or master switch check.", eta: "15 min" },
  { category: "frontdesk", icon: "⏰", title: "Wake-Up Call", description: "Scheduled phone wake-up call at your desired time.", eta: "Scheduled" },
  { category: "frontdesk", icon: "🧳", title: "Luggage Assistance", description: "Bellboy assistance for luggage collection or check-in delivery.", eta: "10 min" },
  { category: "frontdesk", icon: "🔑", title: "Key Card Replacement", description: "Replacement or extra room key card brought to your door.", eta: "10 min" },
  { category: "frontdesk", icon: "⏱️", title: "Late Check-out Request", description: "Request a late checkout extension.", eta: "Front Desk Review" },
  { category: "transport", icon: "✈️", title: "Airport Transfer", description: "Private vehicle transfer to Bandaranaike International Airport (CMB).", eta: "Book in advance" },
  { category: "transport", icon: "🚕", title: "City Taxi / Tuk-Tuk", description: "Local taxi or tuk-tuk arranged at the hotel entrance.", eta: "10-15 min" },
];

const emptyService = { title: "", category: "housekeeping", icon: "", description: "", eta: "", badge: "" };

// Live catalog, sorted the way the app shows it
export const useServiceCatalog = () => {
  const [services, setServices] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    return onSnapshot(
      collection(db, CATALOG_COLLECTION),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.title).localeCompare(String(b.title)));
        setServices(list);
      },
      (err) => {
        console.error("Service catalog listener error:", err);
        setError("Could not load the services list: " + err.message);
      }
    );
  }, []);

  return { services, error };
};

const ServiceCatalog = ({ onClose }) => {
  const { services, error: loadError } = useServiceCatalog();
  const [form, setForm] = useState(emptyService);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const resetForm = () => {
    setForm(emptyService);
    setEditingId(null);
  };

  const saveService = async () => {
    if (!form.title.trim()) {
      setMessage("A service name is required.");
      return;
    }
    setBusy(true);
    setMessage("");
    const data = {
      title: form.title.trim(),
      category: form.category,
      icon: form.icon.trim(),
      description: form.description.trim(),
      eta: form.eta.trim(),
      badge: form.badge,
      updatedAt: serverTimestamp(),
    };
    try {
      if (editingId) {
        await updateDoc(doc(db, CATALOG_COLLECTION, editingId), data);
      } else {
        await addDoc(collection(db, CATALOG_COLLECTION), {
          ...data,
          active: true,
          order: services.length,
          createdAt: serverTimestamp(),
        });
      }
      resetForm();
    } catch (err) {
      console.error("Error saving service:", err);
      setMessage("Could not save the service: " + err.message);
    } finally {
      setBusy(false);
    }
  };

  const editService = (service) => {
    setEditingId(service.id);
    setForm({
      title: service.title || "",
      category: service.category || "housekeeping",
      icon: service.icon || "",
      description: service.description || "",
      eta: service.eta || "",
      badge: service.badge || "",
    });
  };

  const toggleActive = async (service) => {
    try {
      await updateDoc(doc(db, CATALOG_COLLECTION, service.id), { active: service.active === false });
    } catch (err) {
      setMessage("Could not update the service: " + err.message);
    }
  };

  const removeService = async (service) => {
    if (!window.confirm(`Remove "${service.title}" from the guest app?`)) return;
    try {
      await deleteDoc(doc(db, CATALOG_COLLECTION, service.id));
      if (editingId === service.id) resetForm();
    } catch (err) {
      setMessage("Could not remove the service: " + err.message);
    }
  };

  const addStandardServices = async () => {
    if (!window.confirm(`Add the ${STANDARD_SERVICES.length} standard guest services? You can edit or remove them afterwards.`)) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      STANDARD_SERVICES.forEach((service, index) => {
        batch.set(doc(collection(db, CATALOG_COLLECTION)), {
          badge: "",
          ...service,
          active: true,
          order: index,
          createdAt: serverTimestamp(),
        });
      });
      await batch.commit();
    } catch (err) {
      setMessage("Could not add the standard services: " + err.message);
    } finally {
      setBusy(false);
    }
  };

  const categoryLabel = (value) => CATEGORIES.find((c) => c.value === value)?.label || value;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal service-catalog-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Guest Services</h3>
          <button className="close-modal" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <div className="modal-body">
          <p className="ui-muted">
            These are the services guests can request in the mobile app. Hidden services stay saved but are not shown.
          </p>
          {(message || loadError) && <p className="ui-alert ui-alert--danger">{message || loadError}</p>}

          <input placeholder="Service name (e.g. Room Cleaning)" value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label} (goes to {c.label} dashboard)</option>
            ))}
          </select>
          <input placeholder="Icon (one emoji, optional)" value={form.icon}
            onChange={(e) => setForm({ ...form, icon: e.target.value })} />
          <textarea rows={2} placeholder="Short description" value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <input placeholder="Expected time (e.g. 15 min)" value={form.eta}
            onChange={(e) => setForm({ ...form, eta: e.target.value })} />
          <select value={form.badge} onChange={(e) => setForm({ ...form, badge: e.target.value })}>
            <option value="">No badge</option>
            <option value="Priority">Priority badge</option>
            <option value="Urgent">Urgent badge (request starts as Urgent)</option>
          </select>
          <div className="modal-footer-inline">
            {editingId && <button className="cancel-btn" onClick={resetForm}>Cancel edit</button>}
            <button className="save-btn" onClick={saveService} disabled={busy}>
              {editingId ? "Update Service" : <><Plus size={15} aria-hidden="true" /> Add Service</>}
            </button>
          </div>

          {services.length === 0 ? (
            <div className="ui-empty">
              <p className="ui-empty__title">No services yet</p>
              <p>Guests see an empty Services screen until you add services.</p>
              <button className="save-btn" onClick={addStandardServices} disabled={busy}>Add standard services</button>
            </div>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table">
                <thead>
                  <tr><th>Service</th><th>Dashboard</th><th>Time</th><th>Shown</th><th></th></tr>
                </thead>
                <tbody>
                  {services.map((service) => (
                    <tr key={service.id}>
                      <td>{service.icon} {service.title}</td>
                      <td>{categoryLabel(service.category)}</td>
                      <td>{service.eta || "—"}</td>
                      <td>
                        <button className="status-toggle" onClick={() => toggleActive(service)}>
                          {service.active === false ? "Hidden" : "Shown"}
                        </button>
                      </td>
                      <td>
                        <button className="delete-btn" onClick={() => editService(service)} aria-label={`Edit ${service.title}`}><Pencil size={15} /></button>
                        <button className="delete-btn" onClick={() => removeService(service)} aria-label={`Remove ${service.title}`}><Trash2 size={15} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ServiceCatalog;
