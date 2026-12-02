import React from "react";
import { Routes, Route, Navigate } from "react-router-dom";

import Login from "./pages/Login";
import Register from "./pages/Register";
import Admin from "./pages/Admin";
import Signup from "./pages/Signup";
import Dashboard from "./pages/Dashboard";
import Hotel from "./pages/Hotel";
import Guest from "./pages/Guest";
import ServiceRequest from "./pages/ServiceRequest";
import FoodMenu from "./pages/FoodMenu";
import Chatbot from "./pages/Chatbot";
import Facilities from "./pages/Facilities";
import Analytics from "./pages/Analytics";
import Frontdeskdas from "./pages/Frontdeskdas";
import Housekeepingdash from "./pages/Housekeepingdash";
import Maintaindash from "./pages/Maintaindash";
import Restaurantdash from "./pages/Restaurantdash";
import MenuManagement from "./pages/MenuManagement";
import OrderManagement from "./pages/OrderManagement";
import StaffAccounts from "./pages/StaffAccounts";
import ChangePassword from "./pages/ChangePassword";
import Bookings from "./pages/Bookings";
import PaymentsBilling from "./pages/PaymentsBilling";

const roleHome = {
  front_desk: "/admin/frontdesk", frontdesk: "/admin/frontdesk",
  housekeeping: "/admin/housekeeping", maintenance: "/admin/maintenance",
  restaurant: "/admin/restaurant",
};
const RoleRoute = ({ children, roles }) => {
  const role = String(localStorage.getItem("userRole") || "").toLowerCase();
  const allowed = roles.includes(role);
  return allowed ? children : <Navigate to={roleHome[role] || "/admin"} replace />;
};
const AdminRoles = ["super_admin", "admin", "hotel_admin"];

function App() {
  return (
    <Routes>
      {/* Public Routes */}
      <Route path="/" element={<Login />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/change-password" element={<ChangePassword />} />

      {/* Admin Panel Container */}
      <Route path="/admin" element={<Admin />}>
        <Route index element={<RoleRoute roles={AdminRoles}><Dashboard /></RoleRoute>} />
        
        {/* Core Modules */}
        <Route path="hotel" element={<RoleRoute roles={AdminRoles}><Hotel /></RoleRoute>} />
        <Route path="staffaccounts" element={<RoleRoute roles={AdminRoles}><StaffAccounts /></RoleRoute>} />
        <Route path="guest" element={<RoleRoute roles={AdminRoles}><Guest /></RoleRoute>} />
        <Route path="bookings" element={<RoleRoute roles={AdminRoles}><Bookings /></RoleRoute>} />
        <Route path="payments" element={<RoleRoute roles={AdminRoles}><PaymentsBilling /></RoleRoute>} />
        
        {/* Dashboards */}
        <Route path="frontdesk" element={<RoleRoute roles={["super_admin", "admin", "hotel_admin", "front_desk", "frontdesk"]}><Frontdeskdas /></RoleRoute>} />
        <Route path="housekeeping" element={<RoleRoute roles={["super_admin", "admin", "hotel_admin", "housekeeping"]}><Housekeepingdash /></RoleRoute>} />
        <Route path="maintenance" element={<RoleRoute roles={["super_admin", "admin", "hotel_admin", "maintenance"]}><Maintaindash /></RoleRoute>} />
        <Route path="restaurant" element={<RoleRoute roles={["super_admin", "admin", "hotel_admin", "restaurant"]}><Restaurantdash /></RoleRoute>} />
        
        {/* Menu & Food Management Routes */}
        <Route path="foodmenu" element={<RoleRoute roles={["super_admin", "admin", "hotel_admin", "restaurant"]}><FoodMenu /></RoleRoute>} />
        <Route path="menumanagement" element={<RoleRoute roles={["super_admin", "admin", "hotel_admin", "restaurant"]}><MenuManagement /></RoleRoute>} />
        <Route path="ordermanagement" element={<RoleRoute roles={["super_admin", "admin", "hotel_admin", "restaurant"]}><OrderManagement /></RoleRoute>} />
        
        {/* Other Tools */}
        <Route path="facilities" element={<RoleRoute roles={AdminRoles}><Facilities /></RoleRoute>} />
        <Route path="analytics" element={<RoleRoute roles={AdminRoles}><Analytics /></RoleRoute>} />
        <Route path="chatbot" element={<RoleRoute roles={AdminRoles}><Chatbot /></RoleRoute>} />
        <Route path="servicerequest" element={<RoleRoute roles={["super_admin", "admin", "hotel_admin", "front_desk", "frontdesk", "housekeeping", "maintenance", "restaurant"]}><ServiceRequest /></RoleRoute>} />
      </Route>
    </Routes>
  );
}

export default App;