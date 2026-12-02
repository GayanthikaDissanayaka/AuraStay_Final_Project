# Admin Panel – Feature Checklist (pre-redesign baseline)

Recorded on 2026-10-24, before any visual change, from the source in `src/`.
Purpose: after the redesign, every line below is re-checked. Anything that no longer exists,
moved out of reach, or behaves differently is a bug.

Conventions
- `[ ]` = to verify after the redesign.
- **Label text is quoted exactly** (wording must not change). Emoji shown here are today's
  decoration; the redesign may swap a *decorative* emoji for an icon but must keep the words.
- "Quirk" = existing behaviour that looks odd but is **kept as is** (fixing it would be a feature change).
- Native `window.alert` / `window.confirm` dialogs are browser UI; they stay native.

---

## 0. Routes (from `App.js`)

- [x] `/` and `/login` → Login
- [x] `/register` → Register (hotel registration)
- [x] `/signup` → Signup (admin account)
- [x] `/admin` → Admin layout; at exactly `/admin` it shows the **hero carousel + quick stats** (see 1.4)
- [x] `/admin/hotel` → Hotel Management
- [x] `/admin/guest` → Guest Management
- [x] `/admin/frontdesk` → Front Desk dashboard
- [x] `/admin/housekeeping` → Housekeeping dashboard
- [x] `/admin/maintenance` → Maintenance dashboard
- [x] `/admin/restaurant` → Restaurant dashboard
- [x] `/admin/foodmenu` → Food Menu (no menu link points here; reachable by URL only)
- [x] `/admin/menumanagement` → Menu Management (also embedded in Restaurant → "Menu Management")
- [x] `/admin/ordermanagement` → Order Management (also embedded in Restaurant → "Orders"; bell items link here)
- [x] `/admin/facilities` → Facilities
- [x] `/admin/analytics` → Analytics
- [x] `/admin/chatbot` → AI Chatbot
- [x] `/admin/servicerequest` → Service Requests
- Quirk: the index route element `Dashboard.js` is never displayed, because the layout renders the hero instead of `<Outlet/>` at `/admin`.
- Quirk: `ProtectedRoute` exists but is not used by any route.

---

## 1. Admin layout (`Admin.js`) – shown on every `/admin/*` page

### 1.1 Sidebar
- [x] Brand mark "A" (no action)
- [x] Group 1 links, in this order, each with tooltip = label:
  - [x] "Dashboard" → `/admin`
  - [x] "Hotel Management" → `/admin/hotel`
  - [x] "Guest Management" → `/admin/guest`
- [x] Divider line between groups
- [x] Group 2 links, in this order:
  - [x] "Front Desk" → `/admin/frontdesk`
  - [x] "Housekeeping" → `/admin/housekeeping`
  - [x] "Maintenance" → `/admin/maintenance`
  - [x] "Restaurant" → `/admin/restaurant`
  - [x] "Service Requests" → `/admin/servicerequest`
  - [x] "Facilities" → `/admin/facilities`
  - [x] "Analytics" → `/admin/analytics`
  - [x] "AI Chatbot" → `/admin/chatbot`
- [x] Clicking any link also closes the mobile menu and all header popovers
- [x] Active highlight when the current path equals the link path exactly (`/admin` only on `/admin`)
- [x] ≤768px: sidebar is off-canvas. Quirk: `showMobileMenu` state exists but **no control opens it** today

### 1.2 Header
- [x] Title "Welcome back, {first name} 👋" (name falls back to "Admin")
- [x] Subtitle "Property Command & Operations Center"
- [x] Search box, placeholder "Search guests, rooms, requests..." – Quirk: not wired to anything (typing has no effect). Hidden ≤768px today
- [x] Help button (tooltip "Help & Support") – toggles Help popover, closes the other two
- [x] Bell button (tooltip "System Alerts") – toggles Notifications popover, closes the other two
  - [x] Unread count badge on the bell when > 0; shows "9+" above 9
- [x] Avatar circle with first letter of name (tooltip "View Profile") – toggles Profile popover, closes the other two
- [x] Logout button "Logout 🚪" → "Signing out..." while busy (disabled) → Firebase signOut, clears localStorage + sessionStorage, goes to `/login`

### 1.3 Header popovers
Help popover
- [x] Heading "Help & Support", close "✕"
- [x] "Operations Manual" / "System documentation v2.4" (text only)
- [x] "Support Email" / "support@aurastay.com" (text only)
- [x] "Emergency Hotline" / "Front Desk Ext. 0" (text only)

Notifications popover
- [x] Heading "Bookings & Orders", close "✕"
- [x] Empty text "No bookings or food orders yet."
- [x] Up to 15 items, newest first, merged from live `bookings` + `restaurantOrders`
  - [x] Type icon (booking vs food order), **guest name** bold, detail ("booked Room …" / "ordered …")
  - [x] Meta line: price ("Rs." for bookings and orders) · time ago · status
  - [x] Unread items highlighted (created after last-seen time)
  - [x] Click → booking goes to `/admin/frontdesk`, order goes to `/admin/ordermanagement`; popovers close
- [x] Footer "Mark all as read" → stores now as last-seen (localStorage `adminNotifLastSeen`), badge clears

Profile popover
- [x] Large avatar initial, name, email (fallback "admin@aurastay.com"), badge "Admin / Owner"
- [x] Button "🛎️ Front Desk Management" → `/admin/frontdesk`, closes popovers
- [x] Button "🚪 Sign Out" ("Signing out..." while busy, disabled) → same logout as header button

### 1.4 Home content at `/admin`
- [x] Hero carousel, 5 slides (tag, title, subtitle, background photo):
  OVERVIEW "AuraStay Operations Hub", OPERATIONS "Tropical Luxury & Waterfront Comfort",
  RETREAT "Forest Lodge & Waterfall Retreat", LUXURY "Sunset Villa & Beachfront Estates",
  FACILITIES "Island Resort & Sunset Lounge"
- [x] Auto-advances every 5 s; 5 dots, clicking a dot jumps to that slide; active dot is wider
- [x] Quick stats (static text): "84%" Occupancy · "$128,450" Monthly Revenue · "32 Staff" On Duty · "99.8%" System Uptime

---

## 2. Login (`/`, `/login`)
- [x] Brand panel: logo "AURA STAY" / "HOTEL MANAGEMENT", eyebrow "SMARTER HOTEL MANAGEMENT",
      headline "Manage your hotel. / Elevate every stay.", description, 3 ticks
      ("Personalized guest experiences", "Streamlined hotel operations", "Real-time management"),
      footer "© 2026 Aura Stay · Hotel Management Platform"
- [x] Heading: "ADMIN PORTAL", "Welcome back", "Sign in to manage your hotel operations."
- [x] Error banner (shows the current error text)
- [x] Field "Email address" (type email, required, autocomplete email, disabled while loading)
- [x] Field "Password" (required, disabled while loading) + "Show"/"Hide" toggle button
- [x] "Forgot Password?" → error if email empty; else sends reset email + alert "Password reset email sent! …"; error mapping
- [x] Submit "Sign in" (→ spinner + "Signing in...", disabled) → Firebase sign-in; blocks unverified email; saves localStorage keys; goes to `/admin`
- [x] Error messages for user-not-found / wrong-password / invalid-credential / invalid-email / too-many-requests / other
- [x] "Don't have an AuraStay account?" + button "Create a new account" → `/signup`
- [x] "Managing a new property?" + button "Register your hotel" → `/register`
- [x] Security note "Secure admin access" / "Authorized personnel only. All activities are logged."

## 3. Signup (`/signup`)
- [x] Info panel: brand "AuraStay", label "ADMINISTRATION PLATFORM", headline "Manage your hotel. / Grow your business.",
      description, 3 features (Hotel Management, Rooms & Bookings, Guest Management with sub-text),
      3-photo collage + floating card "Smart Hotel / Management"
- [x] Heading "ADMIN ACCOUNT", "Create your account.", sub-text
- [x] Error box; success box ("Account created successfully! Redirecting...")
- [x] Fields (all disabled while loading): "Full Name", "Email Address", "NIC / ID Number", "Phone" (max 10),
      "Gender" select ("Select Gender", Male, Female, Other), "Date of Birth" (date), "Address",
      "Password" + eye toggle, "Confirm Password" + eye toggle
- [x] Validation messages: full name, email, NIC, phone format 07XXXXXXXX, gender, DOB, address, password ≥ 6, passwords match
- [x] Duplicate checks: NIC, full name, phone
- [x] "Already have an account?" + "Log In" → `/login`
- [x] Submit "Create Admin Account" ("Creating Account...") → creates account, verification email, Firestore `users` doc, redirect `/admin` after 1.2 s
- [x] Firebase error mapping (weak-password, operation-not-allowed, network, too-many-requests, admin-restricted)
- [x] Note "Your account information is securely protected."

## 4. Register hotel (`/register`)
- [x] "← Back to Login" → `/`
- [x] Heading "🏨 Register Your Hotel", "Join Aura Stay - Perfect for medium-range hotels in Sri Lanka"
- [x] Error box (email-in-use variant contains a "Login here" button → `/`); success box; "🔍 Debug Information:" box with log
- [x] Section "📋 Hotel Information": "Hotel Name *", "Hotel Email *", "Phone Number *", "City *", "Country *",
      "Hotel Type *" select (10 options: Mid-Scale, Comfort, Business Lodge, Family Inn, City Hotel, Express,
      Garden Hotel, Lake View Hotel, Mountain Inn, Eco Lodge), "Total Rooms * (10-80 rooms)", "Min Price (LKR)",
      "Max Price (LKR)", "Hotel Description"
- [x] Section "📸 Hotel Photos": helper text, file input (multiple, image/*, disabled at 6), previews each with "×" remove, "{n} / 6 photos selected"
- [x] Section "✨ Amenities & Services": sub-text; search box "Search amenities..."; amenities grouped by category
      (24 options) as toggle cards with tick when selected; "➕ Add Custom Amenity" input (Enter adds) + "+ Add";
      "✅ Selected Amenities ({n})" tags each with "×" remove; stats "Amenities Selected" / "Available Options"
- [x] Section "👤 Administrator Details": "Admin Name *", "Admin Email"
- [x] Section "🔒 Security": "Password * (min 6 chars)" + show/hide toggle, "Confirm Password *" + show/hide toggle,
      checkbox "I agree to the Terms & Conditions"
- [x] Submit "🏨 Register Hotel" / "⏳ Registering..." / "📸 Uploading photos..." (disabled while loading)
- [x] Validation: terms, match, length, hotel name, email, rooms ≥ 1; < 3 photos warning
- [x] "Already have an account?" + "Sign In" → `/`

---

## 5. Hotel Management (`/admin/hotel`)
- [x] Loading state "Loading hotels from database..." + debug line
- [x] "➕ Add Hotel" → opens Add modal (pre-creates the new doc id)
- [x] Refresh button "🔄" (tooltip "Refresh Hotels") → reloads list
- [x] Stat cards: "Total Hotels", "Total Rooms", "Avg Rating"
- [x] Error banner
- [x] Section heading "🏨 Hotel Management" + "Manage hotel listings from registered hotels"
- [x] Empty state: "No Hotels Registered Yet", helper text, "🔄 Check Again" (reloads)
- [x] Badge "✓ Showing {n} registered hotels"
- [x] Hotel card: first image (or placeholder icon), name ("No Name"), star rating + number, location
      (fallback "{city}, {country}"), description, details "Total Rooms:", "Available:", "Price Range:" (LKR), "Hotel Type:",
      up to 6 amenity tags + "+{n} more"
- [x] "✏️ Edit" → Edit modal; "🗑️ Delete" → confirm "Are you sure you want to delete this hotel?" → delete + reload

Edit Hotel modal
- [x] Title "Edit Hotel", close "×" (overlay click does **not** close)
- [x] Fields: "Hotel Name", "Location", "Description" (3 rows), "Total Rooms", "Min Price (LKR)", "Max Price (LKR)",
      "Amenities (comma-separated)"
- [x] "Images": thumbnails each with "×" remove (tooltip "Remove image"); "📤 Upload Images" (multiple) → "Uploading..."
- [x] "Cancel"; "Save Changes" → "Saving..." (disabled while saving or uploading)

Add New Hotel modal
- [x] Title "Add New Hotel", close "×"
- [x] Same fields and image upload as Edit
- [x] Validation "Hotel name and location are required."
- [x] "Cancel"; "Add Hotel" → "Adding..." (disabled while saving or uploading)

## 6. Guest Management (`/admin/guest`)
- [x] Loading "Loading guest profiles..."
- [x] Title "👥 Guest Directory & Reservations", subtitle "AuraStay Management Console • Live Guest Profiles"
- [x] "🖨️ Export List" → browser print
- [x] "➕ Add Booking" → opens booking modal
- [x] "🟢 Live" indicator (tooltip "Updates automatically")
- [x] KPI cards: "Total Guest Profiles", "In-House Active Stays", "Upcoming Arrivals", "Today's Check-ins", "Total Booking Revenue" (LKR)
- [x] Search box (placeholder "Search by guest name, room number, phone, email, or NIC...") filters by name/room/email/phone
- [x] Status tabs: "All ({n})", "🟢 Active ({n})", "🟡 Upcoming ({n})"
- [x] Date select: "📅 All Dates Filter", "🛬 Arriving Today ({n})", "🛫 Departing Today ({n})", "🎂 Special Requests Flagged"
- [x] Error alert
- [x] Empty state "No matching guest records found" + helper text
- [x] Guest card: avatar + status dot, name, email, "⭐ {n} pts", rows "Room & Type:", "Occupancy:", "Dates:", "Payment:" (badge)
- [x] "👁️ Details" button – Quirk: sets the selected guest, but **no details modal is rendered**, so nothing visible happens

Create Manual Reservation modal
- [x] Title "➕ Create Manual Reservation", close "×", overlay click closes
- [x] "👤 Guest Information": "Full Name *", "Email Address", "Phone Number *", "NIC / Passport No."
- [x] "🏨 Room & Stay Details": "Room Number *", "Room Category" (Standard Room, Deluxe Ocean View, Executive Suite, Family Villa),
      "Check-in Date *" (min today), "Check-out Date *" (min check-in), "Adults" (min 1), "Children" (min 0)
- [x] "💳 Billing & Special Requests": "Total Amount (LKR) *", "Payment Method" (Cash at Front Desk, Credit/Debit Card, Bank Transfer),
      "Payment Status" (Paid, Pending / Pay at Desk), "Special Requests" (textarea)
- [x] Validation alerts (past check-in, check-out not after check-in)
- [x] "Cancel"; "Confirm & Save Booking" → "Saving..." → creates guest + booking, alert "New booking created successfully!"

## 7. Front Desk (`/admin/frontdesk`)
- [x] Own top bar: logo "H", title "Front Desk Dashboard"
- [x] Avatar "FD" click toggles menu with "Log out" (clears localStorage keys, goes to `/`; does not call Firebase signOut)
- [x] Error banner
- [x] Own section nav (10, in order): "Dashboard", "Reservations", "Check-In", "Check-Out", "Room Status", "Guests",
      "Guest Requests", "Payments", "Notifications", "Reports"; active item highlighted
- [x] Loading text "Loading live data from Firestore…"

Dashboard view
- [x] Heading "Today's Overview"; KPI cards "Today's Check-ins", "Today's Check-outs", "Available Rooms", "Occupancy Rate"
- [x] Panel "Recent Reservations": table columns **Guest | Room | Status** (status badge); empty row "No reservations yet."
- [x] Panel "Room Status": room chips with status dot; legend Available / Occupied / Cleaning / Maintenance
- [x] Panel "Today's Guest Requests": open requests with room; empty "No open requests."

Reservations view
- [x] "Add Reservation" form: "Guest name", "Room number", check-in date, check-out date, button "Add"
- [x] "All Reservations" table columns **Guest | Room | Check-in | Check-out | Price | Booked | Status**
- [x] Status is a select (Pending, Confirmed, Checked In, Cancelled) → updates reservation and linked booking/bookedRooms

Check-In view
- [x] Heading "Check in a guest by room number"; input "Room number (e.g. 201)"; button "Check In"; helper text

Check-Out view
- [x] Heading "Check out a guest by room number"; input; button "Check Out"; helper text

Room Status view
- [x] Heading "Click a room to cycle its status"; each room chip is a button that cycles available → occupied → cleaning → maintenance; legend

Guests view
- [x] "Add Guest" form: "Full name", "Email", "Phone", "Room", button "Add Guest"
- [x] "Guest Directory" table columns **Name | Email | Phone | Room**

Guest Requests view
- [x] "Log a request" form: "Request (e.g. Extra Towels)", "Room", button "Add Request"
- [x] "All Requests" list; each has "Mark done" / "Reopen"; resolved ones styled as done

Payments view
- [x] Table columns **Guest | Room | Amount | Status** (badge); empty row "No payments recorded."

Notifications view
- [x] "Clear all" (only when there are notifications) → deletes them; list text + time; empty "You're all caught up."

Reports view
- [x] KPI cards "Total Reservations", "Total Guests", "Total Revenue Logged", "Open Requests"; note "Live data pulled directly from Firestore — no hardcoded values."

## 8. Housekeeping (`/admin/housekeeping`)
- [x] Own top bar: back button "⬅️" (tooltip "Go back", navigates back), logo, title "Housekeeping Dashboard",
      greeting "{Good Morning|Good Afternoon|Good Evening}, Staff", logout button "🚪" (tooltip "Log out")
- [x] Error banner
- [x] Section nav (7, in order): "📊 Overview", "🏨 Room Status", "✅ Tasks", "📱 Guest Requests" (+ open count badge),
      "🧺 Laundry", "📦 Inventory", "🔍 Lost & Found"
- [x] Loading text
- [x] Overview: "Overview ({date})"; KPI "Clean Rooms", "Dirty Rooms", "In Cleaning", "Open Guest Requests"
- [x] Room Status: "Room Management", helper text; room card buttons (Room no., type, status) cycle clean → dirty → cleaning → out; empty "No rooms found in Firestore."
- [x] Tasks: "Daily Operations & Tasks"; each task: checkbox (toggles done), title, " · Guest App" tag, priority badge, due; empty "No tasks yet."
- [x] Guest Requests: helper text; each: text, room, "Convert to task" (unresolved) or "Resolved" badge; empty "No guest requests yet."
- [x] Laundry: "Laundry Services"; cards with icon (from data), name, status; empty "No laundry items tracked."
- [x] Inventory: "Supplies & Inventory" table **Item | Stock Level | Status** ("Low Stock"/"In Stock"); empty row
- [x] Lost & Found: "Lost & Found Log" table **Item | Description | Date Found | Status**; empty row

## 9. Maintenance (`/admin/maintenance`)
- [x] Own sidebar: brand "A" / "AuraStay" / "Maintenance Admin"; label "OPERATIONS"
- [x] Tabs with counts: "Overview", "Requests" (open), "Equipment" (n), "Preventive" (n), "Emergency" (n), "Team" (n)
- [x] Sidebar footer: "Firebase Live", user initials, name ("Administrator"), email ("Admin")
- [x] Header: per-tab title + subtitle; "Live" indicator
- [x] Error box; loading "Loading maintenance data..."

Overview tab
- [x] Stat cards: "Open Requests" ({n} pending), "In Progress" (Currently assigned), "Emergency" (Requires attention), "Equipment Offline" (of {n} assets)
- [x] "Recent Maintenance Requests" + "Latest requests from guests and staff" + "● Real time"; 5 items (category icon, title, Room · guest, priority badge, date); empty state
- [x] "Emergency Alerts" summary: count; up to 3 alerts or "✓ No active emergencies"
- [x] "Preventive Maintenance": "{n} overdue tasks", "{n} remaining tasks"
- [x] "Maintenance Operations" health items: Open Requests, Technician Response, Equipment, Preventive (Normal / Attention / Active)

Requests tab
- [x] Search "Search guest, room or request..."; select "All Statuses" + 7 statuses; select "All Priorities" + Low/Medium/High/Emergency
- [x] Card "Maintenance Requests" + "{n} requests"; empty state
- [x] Table columns **Request | Guest / Room | Priority | Assigned To | Status | Created**
- [x] "Assigned To" select ("Unassigned" + team) → assigns technician (status Assigned/Pending)
- [x] "Status" select (Pending, Acknowledged, Assigned, In Progress, Awaiting Parts, Resolved, Cancelled) → updates

Equipment tab
- [x] Summary "Total Equipment", "Operational", "Offline"
- [x] Cards: category icon, name, category · location, status badge, "Condition", "Last Maintenance", "Next Maintenance",
      status select (Operational, Maintenance, Offline, Critical) → updates; empty state

Preventive tab
- [x] "Preventive Maintenance Schedule": items sorted by due date (day/month block, title, location · equipment, "Assigned to: …", status badge); empty state

Emergency tab
- [x] Banner "{n} active emergency alerts" with pulse; empty state
- [x] Cards: warning icon, priority badge, title, description, Room, time, button "Acknowledge Emergency" → updates

Team tab
- [x] Summary "Total Team", "Available", "Assigned Requests"
- [x] Cards: initials, name, role, email, status badge, "Active requests" count; empty state

## 10. Restaurant (`/admin/restaurant`)
- [x] Own sidebar: brand "FoodHub" (hidden when collapsed); toggle "❮"/"❯" (tooltip "Collapse Sidebar"/"Expand Sidebar")
- [x] Nav (8, in order): "Dashboard", "Menu Management", "Orders", "Table Management", "Kitchen Dashboard", "Inventory", "Billing", "Reports"
      (labels hidden when collapsed, label shown as tooltip)
- [x] Profile card: initial, name (fallback "Chef"), role ("Restaurant Admin")
- [x] Dashboard: banner "{greeting}, {name} 👨‍🍳" + "Manage restaurant operations efficiently"; warning line on error
- [x] Stat cards: "TODAY'S ORDERS" ("Live"), "TODAY'S SALES" ("Excl. cancelled"), "READY TO SERVE" ("Awaiting delivery"), "KITCHEN" ("New + preparing")
- [x] Panel "🔥 Kitchen Orders" + "View All" (→ Orders tab): up to 5 orders (id, item, table, status pill); "Loading orders…"; "No orders this month yet."
- [x] Panel "📦 Inventory Alerts" + "Manage" (→ Inventory tab): "No inventory data is connected yet."
- [x] Menu Management tab → embeds section 11
- [x] Orders tab → embeds section 12
- [x] Table Management / Inventory tabs → title + "No data source is connected for this yet, so nothing is shown here rather than sample figures."
- [x] Kitchen Dashboard: "New Orders : n", "Preparing Orders : n", "Ready Orders : n"
- [x] Billing: "Today's Sales : …", "Delivered today : n (…)"
- [x] Reports: "This month's sales : …", "This month's orders : n"

## 11. Menu Management (embedded + `/admin/menumanagement`)
- [x] Success popup (tick + message, disappears after 3 s)
- [x] Heading "🍽️ Hotel Menu Management", "Manage hotel restaurant foods"
- [x] "+ Add Food" → opens empty form
- [x] Inline form (not a modal): title "➕ Add New Food" / "✏️ Edit Food"; "Food Name"; Category select ("Select Category" + Breakfast, Starter,
      Main Course, Fast Food, Dessert, Drinks); "Food Description"; Food Type select ("Select Food Type" + Veg, Non-Veg, Vegan, Seafood, Beverage);
      "Allergens" checkboxes (Milk, Egg, Peanuts, Nuts, Gluten, Shellfish, Soy); Spice select ("Spice Level", Mild, Medium, Hot);
      "Preparation Time"; "Price"; "Food Image" file input (uploads to Cloudinary, "Uploading image...", preview)
- [x] "Add Food" / "Update Food" (validation "Food name and price required"); "Cancel"
- [x] Table columns **Image | Food | Type | Allergy | Price | Status | Action**
- [x] "✏️ Edit" → fills form, scrolls to top; "🗑 Delete" → confirm "Delete this food item?" → delete
- Quirk: no empty-state row when there are no items

## 12. Order Management (embedded + `/admin/ordermanagement`)
- [x] Chime audio on new orders (when sound on); toast stack (auto-hide 4 s)
- [x] Header "Kitchen & Restaurant Order Rail"; status pill "Realtime Cloud Live" / "Connecting..."
- [x] Search (placeholder "Search by room, ticket #, or item...") + "✕" clear (when text present, aria "Clear search")
- [x] Sound toggle "🔔 Audio On" / "🔕 Muted"
- [x] 4 lanes with counts: "New Orders", "In Kitchen (Preparing)", "Ready for Delivery", "Completed Orders"; empty "No orders in this state"
- [x] Ticket: "#{number}", location, "({guest})", time + time-ago, "URGENT · " after 15 min; items "qty×" name + "Note: …"; "Guest Note:"; "Total Rs. …"
- [x] "Void" → inline "Void order?" "Yes" (cancels) / "No"
- [x] Advance button: "Start Cooking →" / "Mark Ready →" / "Delivered / Served →" (none in Completed)
- [x] New ticket flashes briefly

## 13. Food Menu (`/admin/foodmenu`, URL only)
- [x] Heading "Food Menu"; "+ Add Menu Item" → popup with "Item Name", Category (Appetizer, Main Course, Dessert, Beverage), "Price", "Add Item", "Cancel"
- [x] Sections Appetizer / Main Course / Dessert / Beverage; each item: name, "Rs. price", "Available"/"Unavailable", "Toggle"
- Quirk: local sample data only (not saved)

## 14. Service Requests (`/admin/servicerequest`)
- [x] Loading "Loading service requests..."
- [x] Heading "Service Requests", "Live guest requests from the mobile app and front desk"; "+ New Request" → modal
- [x] Error banner
- [x] Stat cards: "Total Requests", "Pending", "In Progress", "Completed"
- [x] Table columns **Guest | Room | Service | Details | Priority | Status | Requested | (delete)**
- [x] Details cell shows full text as tooltip; Priority badge coloured by level
- [x] Status select (Pending, In Progress, Completed, Cancelled) → updates
- [x] Delete "🗑️" (tooltip "Delete request") → confirm → delete
- [x] Empty row: "No service requests yet." + "Add a request" (opens modal)

New Service Request modal
- [x] Title "New Service Request", close "×", overlay click closes
- [x] "Guest name", "Room number", Request type (Housekeeping, Room Service, Maintenance, Laundry, Technical Support, Extra Bed, Wake-up Call, Other),
      Priority (High, Medium, Low), "Description"
- [x] Validation "Please fill in guest name and room number"
- [x] "Cancel"; "Save Request"

## 15. Facilities (`/admin/facilities`)
- [x] Loading: "Hotel Facilities" + "Loading live facility data…"
- [x] Heading "Hotel Facilities" + "Live usage from guest bookings"
- [x] Range buttons "Today" / "7 days" / "30 days" (only when facilities exist)
- [x] Error banner
- [x] Empty: "No facilities set up yet", explanation listing the six standard facilities, "Set up facilities" ("Creating…") with confirm
- [x] Tiles: "Bookings today", "Busiest facility today" (icon + name, "{n} bookings"), "Overall utilisation today"
- [x] Facility cards (whole card is a button → opens drawer): icon (stored in DB), name, hours, "Open"/"Closed" badge,
      "Occupancy now" n / capacity + bar, figures "Today" / "Next" / "Utilisation" or "No bookings yet"
- [x] Chart "Bookings per facility · {range}" or "No bookings in this period"
- [x] "Peak hours" + facility select → chart or "No bookings for {facility} in this period"

Facility drawer
- [x] Overlay click closes; close "✕" (aria "Close")
- [x] Title icon + name; "{hours} · capacity {n} {unit}"
- [x] "Open for bookings" / "Close for bookings" toggle
- [x] "Occupancy by hour · today" chart or "No bookings today"
- [x] "Bookings · {range} and upcoming" table **Guest | Time slot | Party | Status | (actions)**; empty "No bookings yet"
- [x] For Confirmed rows: "Complete" and "Cancel" (confirm; frees slots), disabled while busy

## 16. Analytics (`/admin/analytics`)
- [x] Loading "Loading real-time analytics..."
- [x] Heading "Analytics Dashboard", "Real-time hotel performance from Firebase"
- [x] Period buttons "Week" / "Month" / "Year"
- [x] Cards: "Total Revenue" (Rooms: Rs. …), "Occupancy Rate" (room nights), "Guest Satisfaction" (/5, reviews), "Total Bookings" (Cancelled: n),
      "Average Daily Rate", "Cancellation Rate"
- [x] "Revenue Trend" bar chart with value + label per bar, tooltip on bar, sub-label per period
- [x] "Booking Trend" bar chart with counts
- [x] "Revenue Breakdown": "🏨 Room Revenue", "🍽️ Restaurant Revenue", "🛎️ Service Revenue"
- [x] "Key Insights" list (generated sentences)

## 17. AI Chatbot (`/admin/chatbot`)
- [x] Header: avatar, "AuraStay AI", "Maintenance Intelligence Assistant", "AI" badge
- [x] Data bar: "Open Requests", "Emergency", "Offline Equipment", "Overdue"
- [x] Message list: bot and user bubbles with time; bot messages render headings, bold, bullets; typing dots; auto-scroll
- [x] "Suggested questions": 6 buttons, each sends its question
- [x] Textarea "Ask about maintenance operations..." – Enter sends, Shift+Enter new line
- [x] Send button "➤" (disabled when empty or typing)
- [x] Footer "AI assistant uses live Firestore maintenance data"

---

## 18. Not part of the visible UI (kept, not redesigned)
- `Dashboard.js` (index route, never shown – see Quirk in 0), `DashboardHome.js`
- `Housekeeping.js` / `Housekeeping.css` (never imported – `Housekeepingdash.js` is the live page)
- `Profile/profile.js` / `profile.css` (never imported)
- `components/Navbar.jsx`, `components/Sidebar.jsx` (empty files)
- `Dashboard.css` *was* restyled: it is bundled with the app, and its global `html/body/.main-content` rules leaked into every page.

---

## 19. Post-redesign check (2026-10-24)

How it was checked
- Every quoted label in this file was searched for in `src/`. Every one is present with the same words.
  The only differences are symbol glyphs now drawn as icons (`+`, `←`, `✓`, `●`, `✕`, `×`, `➤`, `❮/❯`).
- Every changed line in the page `.js` files was reviewed against a pre-redesign snapshot. The changes are
  limited to icons, class names, `aria-label`s, removing inline colour styles and removing decorative emoji
  from display strings. No handler, route, Firestore call, validation, option `value`, state or data
  shape changed.
- Build passes. ESLint shows the same 41 warnings as before the redesign, with 0 errors. The project has no test files.

Deliberate visual differences (all items are still present and work the same)
- 1.1 Sidebar: link labels are now shown next to the icons on laptops (≥1100px) and in the phone drawer.
  Tablets keep the icon rail with tooltips.
- 1.1 Phone (≤768px): **one new control.** A menu button in the header opens the drawer, which the brief
  asked for. It sets the existing `showMobileMenu` state. Tapping the backdrop or any link closes the drawer.
- 1.2 Header: the 👋 after the name is gone. "Logout 🚪" is now an icon plus "Logout".
- 1.2 Search box: it used to be hidden at ≤768px and is now visible on phones, on a second header row. It is still not wired to anything (quirk kept).
- 7, 8, 9, 10 Front Desk, Housekeeping, Maintenance and Restaurant section navs: they are a left column at ≥1200px and
  a scrollable tab strip above the content on smaller screens. Items and order are the same.
- 3 Signup: the field icons were already in the markup but hidden by CSS. They are now visible.
- 4 Register: the "Hotel Type" option labels lost their emoji prefixes. Option values are unchanged.
- 11, 12, 16 The success, toast and insight messages lost their emoji prefixes. The words are unchanged.

Emoji intentionally left in place (data or content, not decoration)
- Facility icons (`facilities.icon` in Firestore and the `STANDARD_FACILITIES` seed) and laundry `item.icon`.
- AI Chatbot reply text, plus the Register debug-log lines and console messages.
- `Admin.js` `primaryModules` / `otherModules` arrays (defined but never rendered).

## 20. Currency change (2026-10-24, requested)
- All money in the admin panel and the guest app now shows as "Rs." (amounts were already rupees; only the label changed).
- New guest-app bookings save `totalPrice: "Rs. …"` and `currency: "LKR"` (previously `"$…"` / `"USD"`).

## 21. No hard-coded data (2026-10-25, requested – feature change)
Everything shown now comes from Firestore. Where nothing is stored, the screen says so ("—", "No ratings yet", empty state).

Admin panel
- 1.4 Quick stats are live: "Occupancy Today", "Monthly Revenue" (bookings + food orders this month, excl. cancelled),
  "Open Service Requests", "Active Food Orders". "32 Staff On Duty" and "99.8% System Uptime" were removed (no data source).
  The unused `primaryModules` / `otherModules` arrays (fake numbers) were deleted.
- 5 Hotel Management: new **"Rooms"** button per hotel → room list (number, type, price per night, max guests, features),
  saved in `hotelRooms`. The guest app books only these rooms. Rating shows "No ratings yet" instead of a fake 4.0;
  Avg Rating counts rated hotels only; deleting a hotel also deletes its rooms.
  When fewer rooms are listed than the hotel's Total Rooms, the Rooms modal offers **"Generate {n} rooms"**: it adds the
  missing rooms (101-110, 201-210, …) with the hotel's Hotel Type (or "Standard") and Min Price; each can then be edited or removed.
- 4 Register: no invented values are saved any more (rating 0, all rooms available, no default prices/description/amenities).
  New validation: "Please enter the minimum room price (LKR)"; max price must be ≥ min price.
- 6 Guest Management: no fake 100 loyalty points (badge hidden at 0), payment falls back to "Pending" not "Paid",
  occupancy reads the app's `guests` count. Manual bookings also save `checkIn`/`checkOut` strings.
- 7 Front Desk: "Today's Check-ins" now counts today's arrivals only; dates use local time. Check-in / check-out also
  update the linked `bookings` + `bookedRooms` (check-out frees the room in the app). Reads Housekeeping room statuses.
- 8 Housekeeping: reads Front Desk room statuses; converting a guest request sets the guest's request to "In Progress",
  ticking that task sets it to "Completed".
- 9 Maintenance: status / technician changes update the guest's request status.
- 13 Food Menu now reads/writes `menuItems` (same as Menu Management); "Toggle" sets `status` Available / Out of Stock.
  Categories match Menu Management.
- 14 Service Requests: new **"Guest Services List"** button → add / edit / hide / remove the services shown in the app
  (`serviceCatalog`), with "Add standard services" on an empty list. "New Request" types come from that list.
  Status changes also update the Housekeeping / Maintenance / Front Desk copies.
- 16 Analytics occupancy uses the real room count (hotelSettings → listed rooms → hotels' Total Rooms), not 20.
- Deleted (never imported, fake data): `Housekeeping.js`, `Housekeeping.css`, `services/ordersServer.js`.

Guest app
- Booking lists the hotel's real rooms and prices from `hotelRooms` (no more fixed rooms 101–301 or price multipliers).
- Room pass, guest home, compare, menu, order, services and profile show only stored data; sample hotels, dishes,
  destinations, the sample pass and "Room 101" defaults were removed. Services list comes from `serviceCatalog`.
- Service request copies carry `serviceRequestId` so staff updates reach the guest's "My Requests".
- Deleted: the static `admin-panel.html` pages.
