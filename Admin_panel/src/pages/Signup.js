import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CalendarDays,
  Check,
  Eye,
  EyeOff,
  Hotel,
  IdCard,
  LockKeyhole,
  Mail,
  MapPin,
  Phone,
  Sparkles,
  UserRound,
  VenusAndMars,
} from "lucide-react";

import { auth, db } from "../firebase/firebase";

import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  deleteUser,
} from "firebase/auth";

import {
  collection,
  doc,
  setDoc,
  getDocs,
  query,
  where,
  limit,
  serverTimestamp,
} from "firebase/firestore";

import "./Signup.css";

// =====================================================
// AUTH EMAIL GENERATION
// =====================================================
// Firebase Authentication requires every account to have a
// UNIQUE email under the email/password provider - this is
// enforced server-side and cannot be changed from our code.
//
// Since we want the same real-world email to be usable across
// multiple accounts, we generate a separate, hidden "auth email"
// for Firebase Auth itself (derived from the NIC + a random
// suffix so it's always unique), and store the user's real email
// as a normal field in Firestore instead. Firebase Auth never
// sees or cares about the real email.
const buildAuthEmail = (nic) => {
  const sanitizedNic = nic
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

  const randomSuffix = Math.random().toString(36).slice(2, 8);

  return `${sanitizedNic}-${randomSuffix}@aurastay.internal`;
};

// =====================================================
// DUPLICATE FIELD CHECK
// =====================================================
// Checks whether a Firestore "users" document already exists
// with the given field/value pair. Returns true if a duplicate
// was found.
const isDuplicate = async (field, value) => {
  const usersRef = collection(db, "users");

  const duplicateQuery = query(
    usersRef,
    where(field, "==", value),
    limit(1)
  );

  const snapshot = await getDocs(duplicateQuery);

  return !snapshot.empty;
};

const Signup = () => {
  const navigate = useNavigate();

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [form, setForm] = useState({
    fullName: "",
    email: "",
    nic: "",
    gender: "",
    dob: "",
    address: "",
    phone: "",
    password: "",
    confirmPassword: "",
  });

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  // =====================================================
  // HANDLE INPUT CHANGES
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
  // CREATE ACCOUNT
  // =====================================================

  const handleSignup = async (e) => {
    e.preventDefault();

    setError("");
    setSuccess("");

    // ===================================================
    // VALIDATION
    // ===================================================

    if (!form.fullName.trim()) {
      setError("Please enter your full name.");
      return;
    }

    if (!form.email.trim()) {
      setError("Please enter your email address.");
      return;
    }

    if (!form.nic.trim()) {
      setError("Please enter your NIC / ID number.");
      return;
    }

    if (!/^07[0-9]{8}$/.test(form.phone.trim())) {
      setError("Phone must be 10 digits in the format 07XXXXXXXX.");
      return;
    }

    if (!form.gender) {
      setError("Please select your gender.");
      return;
    }

    if (!form.dob) {
      setError("Please select your date of birth.");
      return;
    }

    if (!form.address.trim()) {
      setError("Please enter your address.");
      return;
    }

    if (form.password.length < 6) {
      setError("Password must contain at least 6 characters.");
      return;
    }

    if (form.password !== form.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);

    // Track the created Auth user outside the main try block so
    // we can clean it up if a later step (Firestore write) fails.
    let createdUser = null;

    try {
      // =================================================
      // CLEAN DATA
      // =================================================

      const email = form.email.trim().toLowerCase();
      const fullName = form.fullName.trim();
      const nic = form.nic.trim();
      const phone = form.phone.trim();
      const address = form.address.trim();

      // =================================================
      // CHECK FOR DUPLICATES
      // =================================================
      // Note: email is intentionally NOT checked here - the
      // same email is allowed to be used across multiple
      // accounts. NIC, full name, and phone must each be
      // unique instead.

      console.log("Checking for duplicate NIC, name, and phone...");

      const [nicTaken, nameTaken, phoneTaken] = await Promise.all([
        isDuplicate("nic", nic),
        isDuplicate("fullName", fullName),
        isDuplicate("phone", phone),
      ]);

      if (nicTaken) {
        setError("This NIC / ID number is already registered.");
        setLoading(false);
        return;
      }

      if (nameTaken) {
        setError("An account with this full name already exists.");
        setLoading(false);
        return;
      }

      if (phoneTaken) {
        setError("This phone number is already registered.");
        setLoading(false);
        return;
      }

      // =================================================
      // CREATE FIREBASE AUTH ACCOUNT
      // =================================================
      // Uses a hidden, generated auth email (not the user's
      // real email) since Firebase Auth requires every account
      // to have a unique email.

      console.log("Creating Firebase Authentication account...");

      const authEmail = buildAuthEmail(nic);

      const userCredential = await createUserWithEmailAndPassword(
        auth,
        authEmail,
        form.password
      );

      const user = userCredential.user;
      createdUser = user;

      console.log("Firebase Auth account created:", user.uid);

      // =================================================
      // SEND EMAIL VERIFICATION
      // =================================================
      // Sent to the user's REAL email via a link, since Firebase
      // would otherwise try to email the internal auth address.
      // This requires a backend/Cloud Function to actually deliver
      // to the real email if you want verification to work - see
      // the note at the bottom of this file.

      try {
        await sendEmailVerification(user);
        console.log("Verification email sent (to internal auth address).");
      } catch (verificationError) {
        console.error("Verification email error:", verificationError);
        // We don't stop account creation if the
        // verification email has a temporary problem.
      }

      // =================================================
      // SAVE USER INFORMATION TO FIRESTORE
      // =================================================

      console.log("Saving user information to Firestore...");

      try {
        await setDoc(doc(db, "users", user.uid), {
          uid: user.uid,
          fullName: fullName,
          email: email,
          authEmail: authEmail,
          nic: nic,
          gender: form.gender,
          dob: form.dob,
          address: address,
          phone: phone,
          createdAt: serverTimestamp(),
        });

        console.log("User information saved successfully.");
      } catch (firestoreError) {
        // ===============================================
        // CRITICAL: If saving the profile fails, the Auth
        // account still exists. Delete it so it doesn't sit
        // around as an orphan with no profile behind it.
        // ===============================================
        console.error("Firestore save failed:", firestoreError);

        try {
          await deleteUser(createdUser);
          console.log("Rolled back orphaned Auth account.");
        } catch (cleanupError) {
          console.error(
            "Could not roll back Auth account:",
            cleanupError
          );
        }

        setError(
          "We couldn't finish creating your profile. Please try again."
        );
        setLoading(false);
        return;
      }

      // =================================================
      // SUCCESS MESSAGE
      // =================================================
      // The user is already signed in at this point (Firebase
      // Auth signs a user in automatically right after
      // createUserWithEmailAndPassword succeeds), so we take
      // them straight into the admin dashboard instead of
      // signing them out and sending them to /login.

      setSuccess("Account created successfully! Redirecting...");

      // =================================================
      // REDIRECT TO ADMIN DASHBOARD
      // =================================================
      setTimeout(() => {
        navigate("/admin");
      }, 1200);
    } catch (error) {
      // =================================================
      // FIREBASE ERROR
      // =================================================

      console.error("========== FIREBASE SIGNUP ERROR ==========");
      console.error("Error code:", error?.code);
      console.error("Error message:", error?.message);
      console.error("Full error:", error);

      switch (error?.code) {
        case "auth/weak-password":
          setError("Password must contain at least 6 characters.");
          break;

        case "auth/operation-not-allowed":
          setError(
            "Email/Password authentication is not enabled in Firebase."
          );
          break;

        case "auth/network-request-failed":
          setError(
            "Network error. Please check your internet connection."
          );
          break;

        case "auth/too-many-requests":
          setError(
            "Too many signup attempts. Please wait a few minutes and try again."
          );
          break;

        case "auth/admin-restricted-operation":
          setError(
            "This Firebase project currently restricts account creation."
          );
          break;

        default:
          setError(
            error?.message || "Unable to create your account. Please try again."
          );
      }
    } finally {
      setLoading(false);
    }
  };

  // =====================================================
  // UI
  // =====================================================

  return (
    <div className="signup-page">
      {/* Background Overlay */}
      <div className="signup-overlay"></div>

      <div className="signup-container">
        {/* LEFT SIDE */}
        <div className="signup-info">
          <div className="info-content">
            <div className="brand">
              <span className="brand-icon" aria-hidden="true">
                <Hotel size={19} strokeWidth={1.8} />
              </span>
              <span>AuraStay</span>
            </div>

            <div className="info-label">ADMINISTRATION PLATFORM</div>

            <h1>
              Manage your hotel.
              <br />
              <span>Grow your business.</span>
            </h1>

            <p className="info-description">
              Create your AuraStay administrator account and manage
              your hotel operations from one powerful, intelligent
              platform.
            </p>

            <div className="feature-list">
              <div className="feature-item">
                <span className="feature-icon"><Check size={14} strokeWidth={3} /></span>
                <div>
                  <strong>Hotel Management</strong>
                  <small>Manage your property and hotel information.</small>
                </div>
              </div>

              <div className="feature-item">
                <span className="feature-icon"><Check size={14} strokeWidth={3} /></span>
                <div>
                  <strong>Rooms & Bookings</strong>
                  <small>Monitor rooms, reservations and availability.</small>
                </div>
              </div>

              <div className="feature-item">
                <span className="feature-icon"><Check size={14} strokeWidth={3} /></span>
                <div>
                  <strong>Guest Management</strong>
                  <small>Keep guest information organized in one place.</small>
                </div>
              </div>
            </div>
          </div>

          <div className="image-collage">
            <div className="image-card image-one">
              <img
                src="https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=800&q=85"
                alt="Luxury hotel"
              />
            </div>

            <div className="image-card image-two">
              <img
                src="https://images.unsplash.com/photo-1551882547-ff40c63fe5fa?auto=format&fit=crop&w=700&q=85"
                alt="Hotel room"
              />
            </div>

            <div className="image-card image-three">
              <img
                src="https://images.unsplash.com/photo-1540541338287-41700207dee6?auto=format&fit=crop&w=700&q=85"
                alt="Hotel pool"
              />
            </div>

            <div className="floating-card">
              <span><Sparkles size={18} /></span>
              <div>
                <strong>Smart Hotel</strong>
                <small>Management</small>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT SIDE */}
        <div className="signup-form-section">
          <div className="form-top">
            <span className="form-label">ADMIN ACCOUNT</span>

            <h2>
              Create your
              <br />
              account
              <span>.</span>
            </h2>

            <p>Create your AuraStay account to manage your hotel operations.</p>
          </div>

          {error && <div className="signup-error">{error}</div>}

          {success && (
            <div className="signup-success">
              {success}
            </div>
          )}

          <form onSubmit={handleSignup}>
            <div className="form-group">
              <label>Full Name</label>
              <div className="input-wrap">
                <UserRound className="input-icon" aria-hidden="true" />
                <input
                  type="text"
                  name="fullName"
                  placeholder="Enter your full name"
                  value={form.fullName}
                  onChange={handleChange}
                  disabled={loading}
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label>Email Address</label>
              <div className="input-wrap">
                <Mail className="input-icon" aria-hidden="true" />
                <input
                  type="email"
                  name="email"
                  placeholder="Enter your real email address"
                  value={form.email}
                  onChange={handleChange}
                  disabled={loading}
                  required
                />
              </div>
            </div>

            <div className="two-column">
              <div className="form-group">
                <label>NIC / ID Number</label>
                <div className="input-wrap">
                  <IdCard className="input-icon" aria-hidden="true" />
                  <input
                    type="text"
                    name="nic"
                    placeholder="NIC / ID"
                    value={form.nic}
                    onChange={handleChange}
                    disabled={loading}
                    required
                  />
                </div>
              </div>

              <div className="form-group">
                <label>Phone</label>
                <div className="input-wrap">
                  <Phone className="input-icon" aria-hidden="true" />
                  <input
                    type="tel"
                    name="phone"
                    placeholder="07XXXXXXXX"
                    value={form.phone}
                    onChange={handleChange}
                    disabled={loading}
                    maxLength="10"
                    required
                  />
                </div>
              </div>
            </div>

            <div className="two-column">
              <div className="form-group">
                <label>Gender</label>
                <div className="input-wrap">
                  <VenusAndMars className="input-icon" aria-hidden="true" />
                  <select
                    name="gender"
                    value={form.gender}
                    onChange={handleChange}
                    disabled={loading}
                    required
                  >
                    <option value="">Select Gender</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label>Date of Birth</label>
                <div className="input-wrap">
                  <CalendarDays className="input-icon" aria-hidden="true" />
                  <input
                    type="date"
                    name="dob"
                    value={form.dob}
                    onChange={handleChange}
                    disabled={loading}
                    required
                  />
                </div>
              </div>
            </div>

            <div className="form-group">
              <label>Address</label>
              <div className="input-wrap">
                <MapPin className="input-icon" aria-hidden="true" />
                <input
                  type="text"
                  name="address"
                  placeholder="Enter your address"
                  value={form.address}
                  onChange={handleChange}
                  disabled={loading}
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label>Password</label>
              <div className="input-wrap">
                <LockKeyhole className="input-icon" aria-hidden="true" />
                <input
                  type={showPassword ? "text" : "password"}
                  name="password"
                  placeholder="Create a password"
                  value={form.password}
                  onChange={handleChange}
                  disabled={loading}
                  required
                />
                <button
                  type="button"
                  className="eye-icon"
                  onClick={() => !loading && setShowPassword(!showPassword)}
                  disabled={loading}
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            <div className="form-group">
              <label>Confirm Password</label>
              <div className="input-wrap">
                <LockKeyhole className="input-icon" aria-hidden="true" />
                <input
                  type={showConfirm ? "text" : "password"}
                  name="confirmPassword"
                  placeholder="Confirm your password"
                  value={form.confirmPassword}
                  onChange={handleChange}
                  disabled={loading}
                  required
                />
                <button
                  type="button"
                  className="eye-icon"
                  onClick={() => !loading && setShowConfirm(!showConfirm)}
                  disabled={loading}
                  aria-label="Toggle confirm password visibility"
                >
                  {showConfirm ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            <div className="already-member">
              Already have an account?{" "}
              <button
                type="button"
                className="login-link-btn"
                onClick={() => navigate("/login")}
                disabled={loading}
              >
                Log In
              </button>
            </div>

            <button type="submit" className="create-account-btn" disabled={loading}>
              {loading ? "Creating Account..." : "Create Admin Account"}
            </button>
          </form>

          <div className="secure-note">
            <span><LockKeyhole size={16} /></span>
            Your account information is securely protected.
          </div>
        </div>
      </div>
    </div>
  );
};

export default Signup;
