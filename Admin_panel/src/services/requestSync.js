// Keeps a guest's service request in step with the department copies of it.
//
// The guest app writes one `serviceRequests` doc (what the guest sees under
// "My Requests") plus a copy for the department that handles it: `guestRequests`
// (Housekeeping), `maintenanceRequests` (Maintenance) and `requests` (Front Desk).
// Each copy carries `serviceRequestId`. Requests made before that link existed
// have no id, so they are skipped.
import { collection, doc, getDocs, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { db } from "../firebase/firebase";

// Maintenance uses a longer status list than the guest sees
const MAINTENANCE_TO_GUEST = {
  Pending: "Pending",
  Acknowledged: "In Progress",
  Assigned: "In Progress",
  "In Progress": "In Progress",
  "Awaiting Parts": "In Progress",
  Resolved: "Completed",
  Cancelled: "Cancelled",
};

const GUEST_TO_MAINTENANCE = {
  Pending: "Pending",
  "In Progress": "In Progress",
  Completed: "Resolved",
  Cancelled: "Cancelled",
};

// Department -> guest copy
export const updateGuestRequestStatus = async (serviceRequestId, status) => {
  if (!serviceRequestId || !status) return;
  try {
    await updateDoc(doc(db, "serviceRequests", serviceRequestId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // The guest copy may have been deleted from Service Requests
    if (err.code !== "not-found") console.error("Could not sync guest request status:", err);
  }
};

export const updateGuestRequestFromMaintenance = (serviceRequestId, maintenanceStatus) =>
  updateGuestRequestStatus(serviceRequestId, MAINTENANCE_TO_GUEST[maintenanceStatus]);

// Guest copy -> department copies (used by the Service Requests page)
export const updateDepartmentCopies = async (serviceRequestId, status) => {
  const done = status === "Completed" || status === "Cancelled";
  const linked = (name) => getDocs(query(collection(db, name), where("serviceRequestId", "==", serviceRequestId)));

  try {
    const [housekeeping, frontDesk, maintenance] = await Promise.all([
      linked("guestRequests"),
      linked("requests"),
      linked("maintenanceRequests"),
    ]);
    await Promise.all([
      ...housekeeping.docs.map((d) =>
        updateDoc(d.ref, { resolved: done, status, updatedAt: serverTimestamp() })
      ),
      ...frontDesk.docs.map((d) => updateDoc(d.ref, { resolved: done, status: status.toLowerCase() })),
      ...maintenance.docs.map((d) =>
        updateDoc(d.ref, { status: GUEST_TO_MAINTENANCE[status] || status, updatedAt: serverTimestamp() })
      ),
    ]);
  } catch (err) {
    console.error("Could not sync department copies:", err);
  }
};
