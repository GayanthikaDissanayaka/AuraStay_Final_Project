import React, { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { updatePassword } from "firebase/auth";
import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { auth, db } from "../firebase/firebase";
import "./ChangePassword.css";

export default function ChangePassword() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const account = (() => { try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; } })();

  if (!auth.currentUser) return <Navigate to="/login" replace />;
  if (!account.mustChangePassword) return <Navigate to="/admin" replace />;

  const submit = async (event) => {
    event.preventDefault(); setError("");
    if (password.length < 8) { setError("Use at least 8 characters."); return; }
    if (password !== confirmation) { setError("The passwords do not match."); return; }
    setSaving(true);
    try {
      await updatePassword(auth.currentUser, password);
      await updateDoc(doc(db, "staff", auth.currentUser.uid), { mustChangePassword: false, passwordChangedAt: serverTimestamp() });
      localStorage.setItem("user", JSON.stringify({ ...account, mustChangePassword: false }));
      const path = { front_desk: "/admin/frontdesk", frontdesk: "/admin/frontdesk", housekeeping: "/admin/housekeeping", maintenance: "/admin/maintenance", restaurant: "/admin/restaurant" }[account.role] || "/admin";
      navigate(path, { replace: true });
    } catch (err) {
      setError(err.code === "auth/requires-recent-login" ? "Sign out and sign in again before changing your password." : `Could not change password: ${err.message}`);
    } finally { setSaving(false); }
  };

  return <main className="change-password-page"><form onSubmit={submit}>
    <h1>Set your password</h1><p>Your administrator created a temporary password. Choose a new password to continue.</p>
    {error && <div className="change-password-error">{error}</div>}
    <label>New password<input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
    <label>Confirm new password<input type="password" autoComplete="new-password" minLength={8} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
    <button type="submit" disabled={saving}>{saving ? "Updating?" : "Save new password"}</button>
  </form></main>;
}
