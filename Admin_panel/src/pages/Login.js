import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Hotel, Check } from "lucide-react";
import { auth, db } from "../firebase/firebase";
import { collection, doc, getDoc, getDocs, limit, query, where, updateDoc, serverTimestamp } from "firebase/firestore";
import { signInWithEmailAndPassword, sendPasswordResetEmail, signOut } from "firebase/auth";
import "./Login.css";

const Login = () => {
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // =====================================================
  // LOGIN
  // =====================================================

  const handleSubmit = async (e) => {
    e.preventDefault();

    setError("");
    setLoading(true);

    try {
      const cleanEmail = email.trim().toLowerCase();

      // Firebase Authentication
      const userCredential = await signInWithEmailAndPassword(
        auth,
        cleanEmail,
        password
      );

      const user = userCredential.user;

      // Prefer an explicit staff profile, including legacy documents located by
      // email. This preserves older account assignments without guessing a role.
      let profileSnapshot = await getDoc(doc(db, "staff", user.uid));
      if (!profileSnapshot.exists() && user.email) {
        const staffByEmail = await getDocs(query(
          collection(db, "staff"), where("email", "==", user.email.toLowerCase()), limit(1)
        ));
        profileSnapshot = staffByEmail.docs[0] || null;
      }
      if (!profileSnapshot) {
        const legacyProfiles = await Promise.all([
          getDoc(doc(db, "hotels", user.uid)),
          getDoc(doc(db, "users", user.uid)),
        ]);
        profileSnapshot = legacyProfiles.find((snapshot) => snapshot.exists()) || null;
      }
      const profileRef = profileSnapshot?.ref || null;
      const profile = profileSnapshot?.data() || {};
      const accountStatus = String(profile.status || "").toLowerCase();
      if (["inactive", "deleted", "disabled"].includes(accountStatus)) {
        await signOut(auth);
        setError("This account is inactive. Contact your hotel administrator.");
        return;
      }
      const role = String(profile.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      const isStaffProfile = profileSnapshot?.ref?.parent?.id === "staff";
      if (!user.emailVerified && !isStaffProfile) {
        setError("Please verify your email address before logging in.");
        await signOut(auth);
        return;
      }
      const hotelId = profile.hotelId || (role === "hotel_admin" ? user.uid : "");
      if (!role) {
        await signOut(auth);
        setError("This account has no assigned role. Contact your administrator.");
        return;
      }
      if (["front_desk", "frontdesk", "housekeeping", "maintenance", "restaurant"].includes(role) && !hotelId) {
        await signOut(auth);
        setError("This staff account is missing its hotel assignment. Contact your hotel administrator.");
        return;
      }

      const account = {
        uid: user.uid,
        email: user.email,
        name: profile.name || user.displayName || "Admin",
        role,
        hotelId,
        mustChangePassword: Boolean(profile.mustChangePassword),
      };
      if (profileRef && role && (isStaffProfile || profile.lastLoginAt !== undefined)) {
        updateDoc(profileRef, { lastLoginAt: serverTimestamp() }).catch((error) => console.warn("Could not record last login:", error));
      }
      localStorage.setItem("isAuthenticated", "true");
      localStorage.setItem("userEmail", user.email);
      localStorage.setItem("userUid", user.uid);
      localStorage.setItem("userRole", role);
      localStorage.setItem("hotelId", hotelId);
      localStorage.setItem("user", JSON.stringify(account));

      const roleDashboard = {
        front_desk: "/admin/frontdesk",
        frontdesk: "/admin/frontdesk",
        housekeeping: "/admin/housekeeping",
        maintenance: "/admin/maintenance",
        restaurant: "/admin/restaurant",
      };
      navigate(account.mustChangePassword ? "/change-password" : (roleDashboard[role] || "/admin"), { replace: true });

    } catch (err) {
      console.error("Login error:", err);

      if (err.code === "auth/user-not-found") {
        setError("No account exists with this email address.");
      } else if (err.code === "auth/wrong-password") {
        setError("Incorrect password. Please try again.");
      } else if (err.code === "auth/invalid-credential") {
        setError("Incorrect email or password.");
      } else if (err.code === "auth/invalid-email") {
        setError("Please enter a valid email address.");
      } else if (err.code === "auth/too-many-requests") {
        setError("Too many login attempts. Please try again later.");
      } else {
        setError("Unable to sign in. Please check your email and password.");
      }

    } finally {
      setLoading(false);
    }
  };

  // =====================================================
  // FORGOT PASSWORD
  // =====================================================

  const handleForgotPassword = async () => {
    if (!email) {
      setError("Please enter your email address in the field above first.");
      return;
    }

    try {
      const cleanEmail = email.trim().toLowerCase();
      await sendPasswordResetEmail(auth, cleanEmail);
      alert("Password reset email sent! Please check your inbox or spam folder.");
    } catch (err) {
      console.error("Password reset error:", err);
      if (err.code === "auth/user-not-found") {
        setError("No account found with this email address.");
      } else if (err.code === "auth/invalid-email") {
        setError("Please enter a valid email address.");
      } else {
        setError("Failed to send password reset email. Please try again.");
      }
    }
  };

  // =====================================================
  // ROUTING HELPERS
  // =====================================================

  const handleRegister = () => {
    navigate("/register");
  };

  const handleSignUp = () => {
    navigate("/signup");
  };

  // =====================================================
  // UI
  // =====================================================

  return (
    <div className="login-page">

      {/* LEFT SIDE BRANDING */}
      <section className="login-brand">
        <div className="brand-overlay"></div>
        <div className="brand-content">

          <div className="brand-logo">
            <div className="logo-mark" aria-hidden="true">
              <Hotel size={21} strokeWidth={1.8} />
            </div>
            <div className="logo-text">
              <h2>AURA STAY</h2>
              <span>HOTEL MANAGEMENT</span>
            </div>
          </div>

          <div className="brand-message">
            <p className="eyebrow">SMARTER HOTEL MANAGEMENT</p>
            <h1>
              Manage your hotel.
              <br />
              <span>Elevate every stay.</span>
            </h1>
            <p className="brand-description">
              One intelligent platform for managing hotel operations, staff,
              guests and personalized experiences.
            </p>
          </div>

          <div className="feature-list">
            <div className="feature-item">
              <div className="feature-icon"><Check size={14} strokeWidth={3} /></div>
              <span>Personalized guest experiences</span>
            </div>
            <div className="feature-item">
              <div className="feature-icon"><Check size={14} strokeWidth={3} /></div>
              <span>Streamlined hotel operations</span>
            </div>
            <div className="feature-item">
              <div className="feature-icon"><Check size={14} strokeWidth={3} /></div>
              <span>Real-time management</span>
            </div>
          </div>

          <div className="brand-footer">
            © 2026 Aura Stay · Hotel Management Platform
          </div>

        </div>
      </section>


      {/* RIGHT SIDE FORM */}
      <section className="login-section">
        <div className="login-panel">

          <div className="login-heading">
            <div className="welcome-icon">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            </div>
            <p className="small-heading">ADMIN PORTAL</p>
            <h2>Welcome back</h2>
            <p>Sign in to manage your hotel operations.</p>
          </div>


          {/* ERROR ALERT */}
          {error && (
            <div className="error-message">
              <div className="error-symbol">!</div>
              <span>{error}</span>
            </div>
          )}


          {/* LOGIN FORM */}
          <form className="login-form" onSubmit={handleSubmit}>

            {/* EMAIL */}
            <div className="form-group">
              <label htmlFor="email">Email address</label>
              <div className="input-wrapper">
                <svg
                  className="field-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="m3 7 9 6 9-6" />
                </svg>
                <input
                  id="email"
                  type="email"
                  placeholder="Enter your email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={loading}
                  autoComplete="email"
                  required
                />
              </div>
            </div>


            {/* PASSWORD */}
            <div className="form-group">
              <label htmlFor="password">Password</label>
              <div className="input-wrapper">
                <svg
                  className="field-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <rect x="4" y="10" width="16" height="11" rx="2" />
                  <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                </svg>
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword(!showPassword)}
                  disabled={loading}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>


            {/* FORGOT PASSWORD */}
            <div className="forgot-password-container">
              <button
                type="button"
                className="forgot-password-button"
                onClick={handleForgotPassword}
              >
                Forgot Password?
              </button>
            </div>


            {/* SIGN IN */}
            <button
              type="submit"
              className="signin-button"
              disabled={loading}
            >
              {loading ? (
                <>
                  <span className="spinner"></span>
                  Signing in...
                </>
              ) : (
                <>
                  Sign in
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M5 12h14" />
                    <path d="m13 6 6 6-6 6" />
                  </svg>
                </>
              )}
            </button>

          </form>


          {/* ACCOUNT OPTIONS */}
          <div className="account-options">
            <p>Don't have an AuraStay account?</p>
            <button
              type="button"
              className="new-user-button"
              onClick={handleSignUp}
            >
              Create a new account
            </button>

            <p>Managing a new property?</p>
            <button
              type="button"
              className="register-hotel-button"
              onClick={handleRegister}
            >
              Register your hotel
            </button>
          </div>


          {/* SECURITY */}
          <div className="security-note">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
            <div>
              <strong>Secure admin access</strong>
              <span>Authorized personnel only. All activities are logged.</span>
            </div>
          </div>

        </div>
      </section>

    </div>
  );
};

export default Login;