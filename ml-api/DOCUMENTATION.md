# AuraStay AI — System Architecture & Database Documentation

## 1. System Architecture Overview

AuraStay AI is an end-to-end contactless hospitality and tourism platform for Sri Lanka.

```mermaid
graph TB
    subgraph "Clients"
        A["📱 Guest Mobile App<br/>(Expo React Native + TypeScript)"]
        B["💻 Hotel Admin & Staff Panel<br/>(React.js + Cloudinary)"]
    end
    subgraph "Backend Services"
        C["⚙️ Node.js Express API<br/>(HotelBackend:5001)"]
        D["🤖 Python Flask ML API<br/>(ml-api:5000 / Random Forest)"]
    end
    subgraph "Cloud Data & Media"
        E["🔥 Firebase Firestore & Auth"]
        F["☁️ Cloudinary CDN (q1boc21b)"]
    end

    A <-->|"Bookings, Services, Orders, Realtime Sync"| E
    B <-->|"Live Rails: Frontdesk, Housekeeping, Kitchen"| E
    A -->|"AI Tour Guide Chat & Recommendations"| D
    B -->|"Media Upload"| F
    A -->|"Media Retrieval"| F
    A <-->|"REST APIs"| C
    B <-->|"Admin Stats & Reports"| C
```

---

## 2. Firebase Firestore Database Schema

### `users`
User profiles with explicit role-based access control.
- `uid` *(string, docId)*: Firebase Auth UID
- `email` *(string)*: User's registered email
- `fullName` *(string)*: Guest or staff name
- `phoneNumber` *(string)*: Contact number
- `role` *(string)*: `"guest"` | `"hotel_owner"` | `"admin"`
- `identificationNumber` *(string, optional)*: National ID / Passport Number
- `travelStyle` *(string, optional)*: e.g. `"Adventure"`, `"Relaxation"`
- `preferredActivity` *(string, optional)*: e.g. `"Beach"`, `"Hiking"`, `"Nature"`
- `budget` *(string, optional)*: `"Budget"` | `"Mid-range"` | `"Luxury"`
- `createdAt` *(timestamp)*: Registration timestamp

---

### `hotels`
Hotel and resort listings.
- `hotelId` *(string, docId)*: Unique hotel ID (e.g. `"h-ella-1"`)
- `ownerId` *(string)*: UID of managing hotel owner
- `name` *(string)*: Hotel name
- `location` *(string)*: Specific area and district (e.g. `"Ella Rock View, Ella"`)
- `city` *(string)*: Destination grouping key (e.g. `"Ella"`, `"Galle"`, `"Kandy"`)
- `rating` *(number)*: Aggregate star rating (e.g. `4.9`)
- `minPrice` *(number)*: Starting price per night
- `maxPrice` *(number)*: Upper price per night
- `currency` *(string)*: `"$"` or `"Rs."`
- `image` *(string)*: Cloudinary secure CDN image URL
- `images` *(array of strings)*: Multiple Cloudinary image URLs
- `amenities` *(array of strings)*: `["Free WiFi", "Swimming Pool", "Spa", "AC"]`
- `facilities` *(array of strings)*: `["Infinity Pool", "Ayurvedic Spa"]`
- `roomTypes` *(array of strings)*: `["Standard", "Deluxe", "Suite"]`
- `availableRooms` *(number)*: Current available rooms count
- `totalRooms` *(number)*: Total inventory count
- `checkInTime` *(string)*: e.g. `"14:00"`
- `checkOutTime` *(string)*: e.g. `"11:00"`

---

### `hotelRooms`
Bookable rooms per hotel, added in Admin > Hotel Management > Rooms. The guest app's booking screen lists only these.
- `id` *(string, docId)*: `"{hotelId}_{number}"`
- `hotelId` *(string)*, `hotelName` *(string)*
- `number` *(string)*: Room number (e.g. `"103"`)
- `type` *(string)*: e.g. `"Deluxe"`
- `pricePerNight` *(number)*: LKR
- `capacity` *(number, optional)*: Max guests
- `features` *(array of strings)*: e.g. `["Sea View", "King Bed"]`

---

### `serviceCatalog`
Guest Services list shown on the app's Services screen, managed in Admin > Service Requests > Guest Services List.
- `title`, `description`, `icon`, `eta` *(strings)*
- `category` *(string)*: `"housekeeping"` | `"maintenance"` | `"frontdesk"` | `"transport"` (decides the receiving dashboard)
- `badge` *(string)*: `""` | `"Priority"` | `"Urgent"`
- `active` *(boolean)*: `false` hides it in the app
- `order` *(number)*: Display order

Department copies of a request (`guestRequests`, `maintenanceRequests`, `requests`) store `serviceRequestId`,
so status changes on any dashboard update the guest's `serviceRequests` doc and the reverse.

---

### `bookings`
Guest reservations with double-booking prevention.
- `bookingId` *(string, docId)*: Reference code (e.g. `"BK-9X4A12"`)
- `hotelId` *(string)*: Reference to hotel
- `hotelName` *(string)*: Name of hotel
- `hotelLocation` *(string)*: Hotel location
- `guestName` *(string)*: Primary guest name
- `guestEmail` *(string)*: Contact email
- `guestPhone` *(string)*: Contact phone number
- `identificationNumber` *(string)*: NIC or Passport Number
- `isAnonymous` *(boolean)*: `true` if booked without prior user account registration
- `checkIn` *(string)*: `"YYYY-MM-DD"`
- `checkOut` *(string)*: `"YYYY-MM-DD"`
- `nights` *(number)*: Stay duration in days
- `guests` *(number)*: Guest party count
- `roomType` *(string)*: `"Standard"` | `"Deluxe"` | `"Suite"`
- `roomNumber` *(string)*: Assigned room number (e.g. `"103"`)
- `totalPrice` *(string / number)*: Total billing amount
- `status` *(string)*: `"Confirmed"` | `"checked_in"` | `"checked_out"` | `"cancelled"`
- `qrCode` *(string)*: Unique room access string (`"AURA-ROOM-h-ella-1-103"`)
- `qrPayload` *(string)*: JSON stringified pass data for hardware scanners
- `userId` *(string)*: Auth UID or `"guest_anonymous"`
- `createdAt` *(timestamp)*: Booking creation timestamp

---

### `serviceRequests`
Guest in-stay requests dispatched to Hotel Admin Dashboards.
- `requestId` *(string, docId)*: Auto-generated document ID
- `serviceName` *(string)*: e.g. `"Room Cleaning"`, `"Fresh Towels"`, `"AC Repair"`
- `category` *(string)*: `"housekeeping"` | `"maintenance"` | `"frontdesk"` | `"transport"`
- `roomNumber` *(string)*: Room number of guest
- `notes` *(string)*: Custom instructions or issue description
- `priority` *(string)*: `"Normal"` | `"Urgent"` | `"Emergency"`
- `status` *(string)*: `"Pending"` | `"In Progress"` | `"Completed"` | `"Cancelled"`
- `guestName` *(string)*: Guest name
- `guestId` *(string)*: Guest UID or anonymous reference
- `createdAt` *(timestamp)*: Request timestamp

---

### `restaurantOrders`
Real-time Kitchen & Restaurant ordering tickets.
- `orderId` *(string, docId)*: Auto-generated document ID
- `orderNumber` *(string)*: Order reference (e.g. `"BK-1024"`)
- `foodName` *(string)*: Primary item name
- `foodId` *(string)*: Reference to menu item
- `quantity` *(number)*: Order count
- `unitPrice` *(number)*: Price per item
- `totalAmount` *(number)*: Total billing
- `spiceLevel` *(string)*: `"Mild"` | `"Normal"` | `"Spicy"` | `"Extra Hot"`
- `deliveryType` *(string)*: `"room"` (Room Delivery) | `"table"` (Restaurant Dining)
- `roomNumber` *(string)*: Room number or Table number
- `specialNotes` *(string)*: Allergies / special dietary notes
- `status` *(string)*: `"Pending"` | `"Preparing"` | `"Ready"` | `"Delivered"` | `"Cancelled"`
- `guestName` *(string)*: Guest name
- `createdAt` *(timestamp)*: Order timestamp

---

### `menuItems`
Restaurant food & beverage catalog.
- `foodId` *(string, docId)*: Unique item ID
- `name` *(string)*: Food item name
- `category` *(string)*: `"Breakfast"` | `"Main Course"` | `"Beverages"` | `"Desserts"`
- `description` *(string)*: Ingredients & dish description
- `price` *(number)*: Price in local currency (e.g. `1600`)
- `spice` *(string)*: Spice rating
- `allergens` *(array of strings)*: Known allergens
- `prepTime` *(string)*: Estimated cooking time
- `image` *(string)*: Cloudinary secure CDN URL
- `status` *(string)*: `"Available"` | `"Out of Stock"`

---

## 3. Key Feature Mechanisms

### 🏨 Same-Location Hotel Comparison
- Comparison candidates are strictly filtered by matching `city` / destination (e.g. Ella vs Ella).
- Displays side-by-side matrices for price ranges, room types, available inventory, check-in/out times, and 10-point amenity checklist.
- Generates smart AI Value Insights highlighting pricing advantages and amenities.

### 🚪 Room Availability & Double-Booking Prevention
- Booking queries Firestore `bookings` where `hotelId == selectedHotel` and status is active.
- Overlap algorithm: `!(newCheckOut <= bookedCheckIn || newCheckIn >= bookedCheckOut)`.
- Visually tags rooms as `🟢 Available` or `🔴 Booked` and blocks overlapping reservations.

### 🔑 Automatic Room QR Codes
- Each room is assigned an automated QR code pass formatted as `AURA-ROOM-${hotelId}-${roomNumber}`.
- Scanning or opening the pass in the mobile app automatically binds guest services and food ordering to that exact room.

### 🍽️ Real-Time Kitchen Order Rail
- Mobile app order submissions write to `restaurantOrders`.
- Admin `OrderManagement.js` uses `onSnapshot` to display tickets across kanban lanes (*New Orders* ➔ *In Kitchen* ➔ *Ready* ➔ *Delivered*) with audio alerts and elapsed urgency timers.

### 🤖 AI Tourism Recommender (Random Forest)
- Python Flask API (`ml-api/app.py`) loads the trained Random Forest model and Sri Lanka tourism datasets.
- Extracted guest preferences (Age, Travel Style, Preferred Activity, Budget, Destination) are normalized and scored to produce top 5 ranked place recommendations.

---

## 4. Run Guide

```powershell
# 1. Start ML Recommendation API (Port 5000)
cd d:\AuraStay\ml-api
.\venv\Scripts\python.exe app.py

# 2. Start Mobile App (Metro Bundler)
cd d:\AuraStay\AuraStay
npx expo start

# 3. Start Node.js Express Backend (Port 5001)
cd d:\AuraStay\HotelBackend
npm run dev

# 4. Start Admin Panel (Port 3000)
cd d:\AuraStay\Admin_panel
npm start
```
