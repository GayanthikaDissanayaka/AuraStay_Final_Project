import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { auth, db } from "../firebase/firebase";
import { onAuthStateChanged } from "firebase/auth";
import { doc, getDoc, updateDoc } from "firebase/firestore";

import "./Profile.css";

const Profile = () => {
  const navigate = useNavigate();

  const [uid, setUid] = useState(null);
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState(null);

  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // =====================================================
  // LOAD THE LOGGED-IN USER'S PROFILE
  // =====================================================

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        // No one is logged in - send them to the login page.
        navigate("/login");
        return;
      }

      setUid(user.uid);

      try {
        const snapshot = await getDoc(doc(db, "users", user.uid));

        if (snapshot.exists()) {
          const data = snapshot.data();
          setProfile(data);
          setForm(data);
        } else {
          setError(
            "We couldn't find a profile for this account. Please contact support."
          );
        }
      } catch (fetchError) {
        console.error("Error loading profile:", fetchError);
        setError("Unable to load your profile right now.");
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [navigate]);

  // =====================================================
  // HANDLE INPUT CHANGES WHILE EDITING
  // =====================================================

  const handleChange = (e) => {
    const { name, value } = e.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));

    setError("");
    setSuccess("");
  };

  // =====================================================
  // START / CANCEL EDITING
  // =====================================================

  const startEditing = () => {
    setForm(profile);
    setError("");
    setSuccess("");
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setForm(profile);
    setError("");
    setIsEditing(false);
  };

  // =====================================================
  // SAVE CHANGES
  // =====================================================

  const handleSave = async (e) => {
    e.preventDefault();

    setError("");
    setSuccess("");

    if (!form.fullName?.trim()) {
      setError("Full name cannot be empty.");
      return;
    }

    if (!/^07[0-9]{8}$/.test((form.phone || "").trim())) {
      setError("Phone must be 10 digits in the format 07XXXXXXXX.");
      return;
    }

    if (!form.address?.trim()) {
      setError("Address cannot be empty.");
      return;
    }

    setSaving(true);

    try {
      // Note: email is intentionally not editable here since it's
      // tied to the Firebase Auth account. Changing it would require
      // a separate call to update the Auth account's email as well.
      const updates = {
        fullName: form.fullName.trim(),
        nic: form.nic.trim(),
        gender: form.gender,
        dob: form.dob,
        address: form.address.trim(),
        phone: form.phone.trim(),
      };

      await updateDoc(doc(db, "users", uid), updates);

      setProfile((previous) => ({ ...previous, ...updates }));
      setIsEditing(false);
      setSuccess("Profile updated successfully.");
    } catch (updateError) {
      console.error("Error updating profile:", updateError);
      setError("Unable to save your changes. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  // =====================================================
  // UI
  // =====================================================

  if (loading) {
    return (
      <div className="profile-page">
        <div className="profile-card">
          <p>Loading your profile...</p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="profile-page">
        <div className="profile-card">
          <div className="profile-error">{error}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="profile-page">
      <div className="profile-card">
        <div className="profile-header">
          <div className="profile-avatar">
            {profile.fullName?.charAt(0)?.toUpperCase() || "?"}
          </div>

          <div>
            <h2>{profile.fullName}</h2>
            <p className="profile-email">{profile.email}</p>
          </div>
        </div>

        {error && <div className="profile-error">{error}</div>}
        {success && <div className="profile-success">{success}</div>}

        {!isEditing ? (
          <>
            <div className="profile-details">
              <div className="profile-field">
                <span className="field-label">NIC / ID Number</span>
                <span className="field-value">{profile.nic}</span>
              </div>

              <div className="profile-field">
                <span className="field-label">Gender</span>
                <span className="field-value">{profile.gender}</span>
              </div>

              <div className="profile-field">
                <span className="field-label">Date of Birth</span>
                <span className="field-value">{profile.dob}</span>
              </div>

              <div className="profile-field">
                <span className="field-label">Phone</span>
                <span className="field-value">{profile.phone}</span>
              </div>

              <div className="profile-field full-width">
                <span className="field-label">Address</span>
                <span className="field-value">{profile.address}</span>
              </div>
            </div>

            <button className="edit-btn" onClick={startEditing}>
              Edit Profile
            </button>
          </>
        ) : (
          <form onSubmit={handleSave} className="profile-form">
            <div className="form-group">
              <label>Full Name</label>
              <input
                type="text"
                name="fullName"
                value={form.fullName}
                onChange={handleChange}
                disabled={saving}
                required
              />
            </div>

            <div className="two-column">
              <div className="form-group">
                <label>NIC / ID Number</label>
                <input
                  type="text"
                  name="nic"
                  value={form.nic}
                  onChange={handleChange}
                  disabled={saving}
                  required
                />
              </div>

              <div className="form-group">
                <label>Phone</label>
                <input
                  type="tel"
                  name="phone"
                  value={form.phone}
                  onChange={handleChange}
                  disabled={saving}
                  maxLength="10"
                  required
                />
              </div>
            </div>

            <div className="two-column">
              <div className="form-group">
                <label>Gender</label>
                <select
                  name="gender"
                  value={form.gender}
                  onChange={handleChange}
                  disabled={saving}
                  required
                >
                  <option value="">Select Gender</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div className="form-group">
                <label>Date of Birth</label>
                <input
                  type="date"
                  name="dob"
                  value={form.dob}
                  onChange={handleChange}
                  disabled={saving}
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label>Address</label>
              <input
                type="text"
                name="address"
                value={form.address}
                onChange={handleChange}
                disabled={saving}
                required
              />
            </div>

            <div className="profile-actions">
              <button type="submit" className="save-btn" disabled={saving}>
                {saving ? "Saving..." : "Save Changes"}
              </button>

              <button
                type="button"
                className="cancel-btn"
                onClick={cancelEditing}
                disabled={saving}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default Profile;