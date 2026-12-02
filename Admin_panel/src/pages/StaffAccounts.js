import React, { useEffect, useMemo, useState } from "react";
import { createUserWithEmailAndPassword, deleteUser, getAuth, sendPasswordResetEmail, signOut, updateProfile, connectAuthEmulator } from "firebase/auth";
import { deleteApp, initializeApp } from "firebase/app";
import { collection, deleteDoc, doc, onSnapshot, query, runTransaction, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";
import { KeyRound, Pencil, RefreshCw, ShieldCheck, Trash2, UserRoundPlus, X } from "lucide-react";
import { auth, db } from "../firebase/firebase";
import "./StaffAccounts.css";

const DEPARTMENTS = [
  { role: "front_desk", label: "Front Desk" },
  { role: "housekeeping", label: "Housekeeping" },
  { role: "maintenance", label: "Maintenance" },
  { role: "restaurant", label: "Restaurant" },
];

const readSession = () => {
  try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; }
};
const formatLastLogin = (value) => {
  if (!value) return "Never";
  const date = value.toDate?.() || new Date(value);
  return Number.isNaN(date.getTime()) ? "Never" : date.toLocaleString();
};
const lockId = (hotelId, role) => `${hotelId}_${role}`;

export default function StaffAccounts() {
  const session = readSession();
  const role = String(session.role || localStorage.getItem("userRole") || "").toLowerCase();
  const isGlobalAdmin = ["admin", "super_admin"].includes(role);
  const assignedHotelId = session.hotelId || localStorage.getItem("hotelId") || (role === "hotel_admin" ? session.uid : "");
  const [hotels, setHotels] = useState([]);
  const [staff, setStaff] = useState([]);
  const [hotelId, setHotelId] = useState(isGlobalAdmin ? "" : assignedHotelId);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ role: "", name: "", email: "", phone: "", password: "" });

  useEffect(() => {
    if (isGlobalAdmin) {
      return onSnapshot(collection(db, "hotels"), (snap) => {
        const rows = snap.docs.map((item) => ({ id: item.id, ...item.data() }));
        setHotels(rows);
        setHotelId((current) => current || rows[0]?.id || "");
      }, (err) => setError(`Could not load hotels: ${err.message}`));
    }
    if (!assignedHotelId) {
      setError("This admin account has no hotel assigned. Sign in with the hotel administrator account.");
      setLoading(false);
      return undefined;
    }
    return onSnapshot(doc(db, "hotels", assignedHotelId), (snap) => {
      setHotels(snap.exists() ? [{ id: snap.id, ...snap.data() }] : []);
    }, (err) => setError(`Could not load the assigned hotel: ${err.message}`));
  }, [isGlobalAdmin, assignedHotelId]);

  useEffect(() => {
    if (!hotelId) { setStaff([]); setLoading(false); return undefined; }
    setLoading(true);
    const staffQuery = query(collection(db, "staff"), where("hotelId", "==", hotelId));
    return onSnapshot(staffQuery, (snap) => {
      setStaff(snap.docs.map((item) => ({ id: item.id, ...item.data() })));
      setLoading(false);
    }, (err) => {
      console.error("Staff accounts listener error:", err);
      setError(`Could not load staff accounts: ${err.message}`);
      setLoading(false);
    });
  }, [hotelId]);

  const usedRoles = useMemo(() => new Set(
    staff.filter((person) => person.status !== "deleted").map((person) => person.role)
  ), [staff]);
  const hotelName = hotels.find((hotel) => hotel.id === hotelId)?.name || "Selected hotel";

  const resetForm = () => setForm({ role: "", name: "", email: "", phone: "", password: "" });
  const beginCreate = (departmentRole = "") => {
    if (!hotelId) { setError("Select a hotel first."); return; }
    setError(""); setNotice(""); setEditing(null);
    setForm({ role: departmentRole, name: "", email: "", phone: "", password: "" });
    setShowCreate(true);
  };

  const createAccount = async (event) => {
    event.preventDefault();
    setError(""); setNotice("");
    const department = DEPARTMENTS.find((item) => item.role === form.role);
    const cleanEmail = form.email.trim().toLowerCase();
    if (!hotelId || !department || !form.name.trim() || !cleanEmail || form.password.length < 8) {
      setError("Choose an available department and enter staff name, email, and a password of at least 8 characters.");
      return;
    }
    if (usedRoles.has(department.role)) {
      setError(`${department.label} already has an account at this hotel.`);
      return;
    }

    setSaving(true);
    const roleLockRef = doc(db, "hotelDepartmentRoles", lockId(hotelId, department.role));
    let authUser = null;
    let createdUid = "";
    let secondaryApp = null;
    try {
      await runTransaction(db, async (transaction) => {
        const lock = await transaction.get(roleLockRef);
        if (lock.exists()) throw new Error(`${department.label} already has an account at this hotel.`);
        transaction.set(roleLockRef, {
          hotelId,
          role: department.role,
          status: "creating",
          createdBy: auth.currentUser?.uid || "",
          createdAt: serverTimestamp(),
        });
      });

      secondaryApp = initializeApp(auth.app.options, `staff-create-${Date.now()}`);
      const secondaryAuth = getAuth(secondaryApp);
      if (process.env.REACT_APP_USE_EMULATORS === "true") {
        connectAuthEmulator(secondaryAuth, "http://localhost:9099", { disableWarnings: true });
      }
      const credential = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, form.password);
      authUser = credential.user;
      createdUid = authUser.uid;
      await updateProfile(authUser, { displayName: form.name.trim() });

      await setDoc(doc(db, "staff", authUser.uid), {
        uid: authUser.uid,
        name: form.name.trim(),
        email: cleanEmail,
        phone: form.phone.trim(),
        role: department.role,
        department: department.label,
        hotelId,
        hotelName,
        status: "active",
        mustChangePassword: true,
        createdBy: auth.currentUser?.uid || "",
        createdAt: serverTimestamp(),
        lastLoginAt: null,
      });
      await updateDoc(roleLockRef, { uid: authUser.uid, status: "active" });
      await signOut(secondaryAuth);
      setShowCreate(false);
      resetForm();
      setNotice(`${department.label} account created. Give the staff member the email and initial password you entered; they will be asked to change it after signing in.`);
    } catch (err) {
      console.error("Staff account creation failed:", err);
      if (authUser) {
        try { await deleteUser(authUser); } catch (cleanupError) { console.error("Could not remove the partially created Auth account:", cleanupError); }
      }
      if (createdUid) {
        try { await deleteDoc(doc(db, "staff", createdUid)); } catch {}
      }
      try { await deleteDoc(roleLockRef); } catch {}
      setError(err.code === "auth/email-already-in-use"
        ? "That email already has a login. Use another email address."
        : err.message || "Could not create this staff account.");
    } finally {
      if (secondaryApp) { try { await deleteApp(secondaryApp); } catch {} }
      setSaving(false);
    }
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    if (!editing) return;
    setSaving(true); setError(""); setNotice("");
    try {
      await updateDoc(doc(db, "staff", editing.id), { name: form.name.trim(), phone: form.phone.trim(), updatedAt: serverTimestamp() });
      setEditing(null); resetForm(); setNotice("Staff profile updated.");
    } catch (err) { setError(`Could not update staff profile: ${err.message}`); }
    finally { setSaving(false); }
  };

  const startEdit = (person) => {
    setEditing(person); setShowCreate(false);
    setForm({ role: person.role, name: person.name || "", email: person.email || "", phone: person.phone || "", password: "" });
    setError(""); setNotice("");
  };

  const resetPassword = async (person) => {
    setError(""); setNotice("");
    try {
      await sendPasswordResetEmail(auth, person.email);
      setNotice(`Password reset link sent to ${person.email}.`);
    } catch (err) { setError(`Could not send password reset: ${err.message}`); }
  };

  const setAccountStatus = async (person, status) => {
    setError(""); setNotice("");
    try {
      await updateDoc(doc(db, "staff", person.id), { status, updatedAt: serverTimestamp() });
      setNotice(`${person.name}'s account is now ${status}.`);
    } catch (err) { setError(`Could not update account status: ${err.message}`); }
  };

  const deleteAccount = async (person) => {
    if (!window.confirm(`Delete ${person.name}'s ${person.department} account? They will lose access to the admin panel.`)) return;
    setError(""); setNotice("");
    try {
      await runTransaction(db, async (transaction) => {
        transaction.update(doc(db, "staff", person.id), { status: "deleted", deletedAt: serverTimestamp(), deletedBy: auth.currentUser?.uid || "" });
        transaction.delete(doc(db, "hotelDepartmentRoles", lockId(person.hotelId, person.role)));
      });
      setNotice(`${person.name}'s account was removed from staff access.`);
    } catch (err) { setError(`Could not delete staff account: ${err.message}`); }
  };

  return (
    <div className="staff-accounts-page">
      <header className="staff-page-header">
        <div className="staff-heading-icon"><ShieldCheck size={22} /></div>
        <div><h1>Staff Accounts</h1><p>Manage department logins for {hotelName}.</p></div>
        <button className="staff-primary-button" onClick={beginCreate} disabled={!hotelId || usedRoles.size >= DEPARTMENTS.length}>
          <UserRoundPlus size={17} /> Add Staff Account
        </button>
      </header>

      {isGlobalAdmin && <label className="staff-hotel-select">Hotel
        <select value={hotelId} onChange={(event) => setHotelId(event.target.value)}>
          <option value="">Choose a hotel</option>
          {hotels.map((hotel) => <option key={hotel.id} value={hotel.id}>{hotel.name || hotel.id}</option>)}
        </select>
      </label>}
      {error && <div className="staff-alert staff-alert-error">{error}</div>}
      {notice && <div className="staff-alert staff-alert-success">{notice}</div>}

      <section className="staff-department-grid">
        {DEPARTMENTS.map((department) => {
          const person = staff.find((item) => item.role === department.role && item.status !== "deleted");
          return <article className="staff-department-card" key={department.role}>
            <div className="staff-card-top"><span>{department.label}</span><span className={`staff-status ${person?.status === "active" ? "is-active" : person ? "is-inactive" : "is-empty"}`}>{person?.status === "active" ? "Active" : person ? "Inactive" : "No account"}</span></div>
            {person ? <><h3>{person.name}</h3><p>{person.email}</p><p>{person.phone || "No phone number"}</p><small>Last login: {formatLastLogin(person.lastLoginAt)}</small>
              <div className="staff-actions">
                <button onClick={() => startEdit(person)} title="Edit name and phone"><Pencil size={15} /> Edit</button>
                <button onClick={() => resetPassword(person)} title="Send password reset email"><KeyRound size={15} /> Reset password</button>
                {person.status === "active"
                  ? <button onClick={() => setAccountStatus(person, "inactive")}><X size={15} /> Deactivate</button>
                  : <button onClick={() => setAccountStatus(person, "active")}><RefreshCw size={15} /> Reactivate</button>}
                <button className="staff-delete" onClick={() => deleteAccount(person)}><Trash2 size={15} /> Delete</button>
              </div>
            </> : <><p>This department login is available.</p><button className="staff-secondary-button" onClick={() => beginCreate(department.role)}>Create {department.label} account</button></>}
          </article>;
        })}
      </section>

      {(showCreate || editing) && <div className="staff-modal-backdrop" onClick={() => { setShowCreate(false); setEditing(null); }}>
        <form className="staff-modal" onSubmit={editing ? saveEdit : createAccount} onClick={(event) => event.stopPropagation()}>
          <div className="staff-modal-header"><div><h2>{editing ? "Edit staff profile" : "Create staff account"}</h2><p>{hotelName}</p></div><button type="button" onClick={() => { setShowCreate(false); setEditing(null); }} aria-label="Close"><X size={19} /></button></div>
          {!editing && <label>Department
            <select required value={form.role} onChange={(event) => setForm((current) => ({ ...current, role: event.target.value }))}>
              <option value="">Choose department</option>
              {DEPARTMENTS.map((item) => <option key={item.role} value={item.role} disabled={usedRoles.has(item.role)}>{item.label}{usedRoles.has(item.role) ? " ? already assigned" : ""}</option>)}
            </select>
          </label>}
          <label>Staff name<input required value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></label>
          {!editing && <label>Email<input required type="email" autoComplete="off" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} /></label>}
          <label>Phone<input type="tel" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} /></label>
          {!editing && <label>Initial password<input required type="password" minLength={8} autoComplete="new-password" value={form.password} onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))} /><small>Use at least 8 characters. It is sent to Firebase Authentication and is never saved in the staff profile.</small></label>}
          <div className="staff-modal-actions"><button type="button" onClick={() => { setShowCreate(false); setEditing(null); }}>Cancel</button><button className="staff-primary-button" type="submit" disabled={saving}>{saving ? "Saving?" : editing ? "Save changes" : "Create account"}</button></div>
        </form>
      </div>}
      {loading && <p className="staff-loading">Loading staff accounts?</p>}
    </div>
  );
}
