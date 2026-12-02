import React, { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
} from "firebase/firestore";

import { db } from "../firebase/firebase";
import {
  Wallet, ChartColumn, Star, CalendarDays, Banknote, CircleX, Hotel, UtensilsCrossed,
  ConciergeBell, Lightbulb,
} from "lucide-react";
import "./Analytics.css";

const Analytics = () => {
  const [period, setPeriod] = useState("month");
  const [reportType, setReportType] = useState("bookings");
  const [reportMessage, setReportMessage] = useState("");

  const [bookings, setBookings] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [serviceRequests, setServiceRequests] = useState([]);
  const [restaurantOrders, setRestaurantOrders] = useState([]);
  // Room count for occupancy: hotelSettings/general if set, otherwise the rooms
  // listed in Hotel Management, otherwise each hotel's "Total Rooms"
  const [hotelSettings, setHotelSettings] = useState({});
  const [hotelRooms, setHotelRooms] = useState([]);
  const [hotels, setHotels] = useState([]);
  const [reportData, setReportData] = useState({
    bookings: [],
    reservations: [],
    payments: [],
    rooms: [],
    kitchen: [],
    inventory: [],
    housekeeping: [],
    serviceRequests: [],
    guestRequests: [],
    maintenance: [],
    facilityBookings: [],
    lostItems: [],
    hotels: [],
    reviews: [],
  });

  const [loading, setLoading] = useState(true);

  // ---------------------------------------------------------
  // FIRESTORE REAL-TIME LISTENERS
  // ---------------------------------------------------------

  useEffect(() => {
    const unsubBookings = onSnapshot(
      collection(db, "bookings"),
      (snapshot) => {
        const data = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));

        setBookings(data);
        setReportData((current) => ({ ...current, bookings: data }));
        setLoading(false);
      },
      (error) => {
        console.error("Bookings error:", error);
        setLoading(false);
      }
    );

    const unsubReviews = onSnapshot(
      collection(db, "reviews"),
      (snapshot) => {
        const data = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));

        setReviews(data);
        setReportData((current) => ({ ...current, reviews: data }));
      }
    );

    const unsubServices = onSnapshot(
      collection(db, "serviceRequests"),
      (snapshot) => {
        const data = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));

        setServiceRequests(data);
        setReportData((current) => ({ ...current, serviceRequests: data }));
      }
    );

    const unsubRestaurant = onSnapshot(
      collection(db, "restaurantOrders"),
      (snapshot) => {
        const data = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));

        setRestaurantOrders(data);
        setReportData((current) => ({ ...current, kitchen: data }));
      }
    );

    const unsubSettings = onSnapshot(
      doc(db, "hotelSettings", "general"),
      (snapshot) => {
        if (snapshot.exists()) {
          setHotelSettings(snapshot.data());
        }
      }
    );

    const unsubHotelRooms = onSnapshot(
      collection(db, "hotelRooms"),
      (snapshot) => setHotelRooms(snapshot.docs.map((doc) => doc.data()))
    );

    const unsubHotels = onSnapshot(
      collection(db, "hotels"),
      (snapshot) => {
        const data = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
        setHotels(data);
        setReportData((current) => ({ ...current, hotels: data }));
      }
    );

    const reportSources = [
      ["reservations", "reservations"],
      ["payments", "payments"],
      ["rooms", "rooms"],
      ["hotelRooms", "rooms"],
      ["supplies", "inventory"],
      ["inventory", "inventory"],
      ["tasks", "housekeeping"],
      ["laundry", "housekeeping"],
      ["lostItems", "lostItems"],
      ["guestRequests", "guestRequests"],
      ["maintenanceRequests", "maintenance"],
      ["facilityBookings", "facilityBookings"],
    ];
    const sourceRows = {};
    const reportUnsubscribers = reportSources.map(([collectionName, reportKey]) =>
      onSnapshot(
        collection(db, collectionName),
        (snapshot) => {
          sourceRows[collectionName] = snapshot.docs.map((item) => ({
            id: item.id,
            reportSource: collectionName,
            ...item.data(),
          }));
          const combined = reportSources
            .filter(([, key]) => key === reportKey)
            .flatMap(([sourceName]) => sourceRows[sourceName] || []);
          setReportData((current) => ({ ...current, [reportKey]: combined }));
        },
        (error) => console.error(`${collectionName} report listener error:`, error)
      )
    );

    return () => {
      unsubBookings();
      unsubReviews();
      unsubServices();
      unsubRestaurant();
      unsubSettings();
      unsubHotelRooms();
      unsubHotels();
      reportUnsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, []);

  const generateReport = () => {
    const rows = reportData[reportType] || [];
    if (rows.length === 0) {
      setReportMessage("There is no data in this report yet.");
      return;
    }

    const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
    const cell = (value) => {
      let text = value?.toDate
        ? value.toDate().toISOString()
        : value instanceof Date
          ? value.toISOString()
          : Array.isArray(value)
            ? value.join(", ")
            : value && typeof value === "object"
              ? JSON.stringify(value)
              : String(value ?? "");
      if (/^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const csv = [
      columns.map(cell).join(","),
      ...rows.map((row) => columns.map((column) => cell(row[column])).join(",")),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `aurastay-${reportType}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setReportMessage(`${rows.length} ${rows.length === 1 ? "record" : "records"} exported.`);
  };

  // ---------------------------------------------------------
  // DATE HELPERS
  // ---------------------------------------------------------

  const convertDate = (value) => {
    if (!value) return null;

    if (value?.toDate) {
      return value.toDate();
    }

    if (value instanceof Date) {
      return value;
    }

    const date = new Date(value);

    return Number.isNaN(date.getTime()) ? null : date;
  };

  const getPeriodRange = () => {
    const now = new Date();

    let start;
    let end;

    if (period === "week") {
      start = new Date(now);
      start.setDate(now.getDate() - 6);
      start.setHours(0, 0, 0, 0);

      end = new Date(now);
      end.setHours(23, 59, 59, 999);
    }

    if (period === "month") {
      start = new Date(
        now.getFullYear(),
        now.getMonth(),
        1
      );

      end = new Date(
        now.getFullYear(),
        now.getMonth() + 1,
        0,
        23,
        59,
        59,
        999
      );
    }

    if (period === "year") {
      start = new Date(
        now.getFullYear(),
        0,
        1
      );

      end = new Date(
        now.getFullYear(),
        11,
        31,
        23,
        59,
        59,
        999
      );
    }

    return { start, end };
  };

  const isDateInRange = (date, start, end) => {
    const converted = convertDate(date);

    if (!converted) return false;

    return converted >= start && converted <= end;
  };

  // ---------------------------------------------------------
  // FILTER DATA
  // ---------------------------------------------------------

  const analyticsData = useMemo(() => {
    const { start, end } = getPeriodRange();

    // Bookings created during selected period
    const periodBookings = bookings.filter((booking) => {
      const date =
        booking.createdAt ||
        booking.bookingDate ||
        booking.checkIn;

      return isDateInRange(date, start, end);
    });

    // Cancelled bookings
    const cancelledBookings = periodBookings.filter(
      (booking) =>
        String(booking.status || "").toLowerCase() ===
        "cancelled"
    );

    // Valid bookings
    const validBookings = periodBookings.filter(
      (booking) => {
        const status = String(
          booking.status || ""
        ).toLowerCase();

        return (
          status !== "cancelled" &&
          status !== "rejected"
        );
      }
    );

    // -------------------------------------------------------
    // REVENUE
    // -------------------------------------------------------

    const roomRevenue = validBookings.reduce(
      (total, booking) => {
        return (
          total +
          Number(
            booking.totalAmount ||
              booking.amount ||
              booking.price ||
              0
          )
        );
      },
      0
    );

    // Restaurant revenue
    const periodRestaurantOrders =
      restaurantOrders.filter((order) =>
        isDateInRange(
          order.createdAt,
          start,
          end
        )
      );

    const restaurantRevenue =
      periodRestaurantOrders
        .filter(
          (order) =>
            String(order.status || "").toLowerCase() !==
            "cancelled"
        )
        .reduce(
          (total, order) =>
            total +
            Number(
              order.totalAmount ||
                order.total ||
                0
            ),
          0
        );

    // Service revenue
    const periodServices =
      serviceRequests.filter((request) =>
        isDateInRange(
          request.createdAt,
          start,
          end
        )
      );

    const serviceRevenue = periodServices
      .filter(
        (request) =>
          String(request.status || "").toLowerCase() !==
          "cancelled"
      )
      .reduce(
        (total, request) =>
          total +
          Number(request.amount || 0),
        0
      );

    const totalRevenue =
      roomRevenue +
      restaurantRevenue +
      serviceRevenue;

    // -------------------------------------------------------
    // OCCUPANCY / ROOM NIGHTS
    // -------------------------------------------------------

    const listedHotelIds = new Set(
      hotelRooms.map((room) => room.hotelId)
    );

    const totalRooms =
      Number(hotelSettings.totalRooms) ||
      hotelRooms.length +
        hotels
          .filter((hotel) => !listedHotelIds.has(hotel.id))
          .reduce(
            (sum, hotel) =>
              sum + (Number(hotel.totalRooms) || 0),
            0
          );

    let occupiedRoomNights = 0;

    validBookings.forEach((booking) => {
      const checkIn = convertDate(
        booking.checkIn
      );

      const checkOut = convertDate(
        booking.checkOut
      );

      if (!checkIn || !checkOut) return;

      const periodStart =
        checkIn > start ? checkIn : start;

      const periodEnd =
        checkOut < end ? checkOut : end;

      if (periodEnd > periodStart) {
        const millisecondsPerDay =
          1000 * 60 * 60 * 24;

        const nights = Math.ceil(
          (periodEnd - periodStart) /
            millisecondsPerDay
        );

        occupiedRoomNights += Math.max(
          nights,
          0
        );
      }
    });

    const periodDays =
      Math.ceil(
        (end - start) /
          (1000 * 60 * 60 * 24)
      ) + 1;

    const availableRoomNights =
      totalRooms * periodDays;

    const occupancyRate =
      availableRoomNights > 0
        ? Math.min(
            (occupiedRoomNights /
              availableRoomNights) *
              100,
            100
          )
        : 0;

    // -------------------------------------------------------
    // ADR
    // -------------------------------------------------------

    const averageDailyRate =
      occupiedRoomNights > 0
        ? roomRevenue / occupiedRoomNights
        : 0;

    // -------------------------------------------------------
    // CANCELLATION RATE
    // -------------------------------------------------------

    const cancellationRate =
      periodBookings.length > 0
        ? (cancelledBookings.length /
            periodBookings.length) *
          100
        : 0;

    // -------------------------------------------------------
    // REVIEWS
    // -------------------------------------------------------

    const periodReviews = reviews.filter(
      (review) =>
        isDateInRange(
          review.createdAt,
          start,
          end
        )
    );

    const ratings = periodReviews
      .map((review) =>
        Number(review.rating)
      )
      .filter((rating) => rating > 0);

    const customerSatisfaction =
      ratings.length > 0
        ? ratings.reduce(
            (sum, rating) => sum + rating,
            0
          ) / ratings.length
        : 0;

    return {
      periodBookings,
      validBookings,
      cancelledBookings,
      totalRevenue,
      roomRevenue,
      restaurantRevenue,
      serviceRevenue,
      occupancyRate,
      averageDailyRate,
      cancellationRate,
      customerSatisfaction,
      totalBookings: periodBookings.length,
      occupiedRoomNights,
      availableRoomNights,
      periodReviews,
    };
  }, [
    bookings,
    reviews,
    serviceRequests,
    restaurantOrders,
    hotelSettings,
    hotelRooms,
    hotels,
    period,
  ]);

  // ---------------------------------------------------------
  // CHART DATA
  // ---------------------------------------------------------

  const chartData = useMemo(() => {
    const now = new Date();

    if (period === "week") {
      return Array.from({ length: 7 }).map(
        (_, index) => {
          const date = new Date(now);

          date.setDate(
            now.getDate() - (6 - index)
          );

          date.setHours(0, 0, 0, 0);

          const nextDay = new Date(date);

          nextDay.setDate(
            date.getDate() + 1
          );

          const dailyBookings =
            bookings.filter((booking) => {
              const bookingDate =
                convertDate(
                  booking.createdAt ||
                    booking.bookingDate ||
                    booking.checkIn
                );

              return (
                bookingDate &&
                bookingDate >= date &&
                bookingDate < nextDay &&
                String(
                  booking.status || ""
                ).toLowerCase() !== "cancelled"
              );
            });

          const revenue =
            dailyBookings.reduce(
              (sum, booking) =>
                sum +
                Number(
                  booking.totalAmount ||
                    booking.amount ||
                    booking.price ||
                    0
                ),
              0
            );

          return {
            label: date.toLocaleDateString(
              "en-US",
              { weekday: "short" }
            ),
            revenue,
            bookings: dailyBookings.length,
          };
        }
      );
    }

    if (period === "month") {
      const year = now.getFullYear();
      const month = now.getMonth();

      const daysInMonth = new Date(
        year,
        month + 1,
        0
      ).getDate();

      return Array.from({
        length: daysInMonth,
      }).map((_, index) => {
        const date = new Date(
          year,
          month,
          index + 1
        );

        const nextDay = new Date(date);

        nextDay.setDate(
          date.getDate() + 1
        );

        const dailyBookings =
          bookings.filter((booking) => {
            const bookingDate =
              convertDate(
                booking.createdAt ||
                  booking.bookingDate ||
                  booking.checkIn
              );

            return (
              bookingDate &&
              bookingDate >= date &&
              bookingDate < nextDay &&
              String(
                booking.status || ""
              ).toLowerCase() !== "cancelled"
            );
          });

        const revenue =
          dailyBookings.reduce(
            (sum, booking) =>
              sum +
              Number(
                booking.totalAmount ||
                  booking.amount ||
                  booking.price ||
                  0
              ),
            0
          );

        return {
          label: index + 1,
          revenue,
          bookings: dailyBookings.length,
        };
      });
    }

    // YEAR
    return Array.from({ length: 12 }).map(
      (_, index) => {
        const start = new Date(
          now.getFullYear(),
          index,
          1
        );

        const end = new Date(
          now.getFullYear(),
          index + 1,
          1
        );

        const monthlyBookings =
          bookings.filter((booking) => {
            const bookingDate =
              convertDate(
                booking.createdAt ||
                  booking.bookingDate ||
                  booking.checkIn
              );

            return (
              bookingDate &&
              bookingDate >= start &&
              bookingDate < end &&
              String(
                booking.status || ""
              ).toLowerCase() !== "cancelled"
            );
          });

        const revenue =
          monthlyBookings.reduce(
            (sum, booking) =>
              sum +
              Number(
                booking.totalAmount ||
                  booking.amount ||
                  booking.price ||
                  0
              ),
            0
          );

        return {
          label: start.toLocaleDateString(
            "en-US",
            { month: "short" }
          ),
          revenue,
          bookings:
            monthlyBookings.length,
        };
      }
    );
  }, [bookings, period]);

  // ---------------------------------------------------------
  // DYNAMIC INSIGHTS
  // ---------------------------------------------------------

  const insights = useMemo(() => {
    const result = [];

    if (
      analyticsData.occupancyRate >= 80
    ) {
      result.push(
        `Occupancy is strong at ${analyticsData.occupancyRate.toFixed(
          1
        )}%`
      );
    } else {
      result.push(
        `Occupancy is ${analyticsData.occupancyRate.toFixed(
          1
        )}%. Consider promotions to increase bookings.`
      );
    }

    if (
      analyticsData.cancellationRate > 10
    ) {
      result.push(
        `Cancellation rate is ${analyticsData.cancellationRate.toFixed(
          1
        )}%.`
      );
    } else {
      result.push(
        `Cancellation rate is under control at ${analyticsData.cancellationRate.toFixed(
          1
        )}%.`
      );
    }

    if (
      analyticsData.customerSatisfaction >=
      4.5
    ) {
      result.push(
        `Guests are highly satisfied with an average rating of ${analyticsData.customerSatisfaction.toFixed(
          1
        )}/5.`
      );
    } else if (
      analyticsData.customerSatisfaction > 0
    ) {
      result.push(
        `Current guest satisfaction is ${analyticsData.customerSatisfaction.toFixed(
          1
        )}/5.`
      );
    }

    if (
      analyticsData.restaurantRevenue >
      analyticsData.serviceRevenue
    ) {
      result.push(
        `Restaurant revenue is currently higher than service revenue.`
      );
    }

    if (
      analyticsData.totalBookings > 0
    ) {
      result.push(
        `${analyticsData.totalBookings} bookings were recorded during this ${period}.`
      );
    }

    return result;
  }, [analyticsData, period]);

  // ---------------------------------------------------------
  // LOADING
  // ---------------------------------------------------------

  if (loading) {
    return (
      <div className="analytics-loading">
        Loading real-time analytics...
      </div>
    );
  }

  // ---------------------------------------------------------
  // UI
  // ---------------------------------------------------------

  const maxRevenue = Math.max(
    ...chartData.map(
      (item) => item.revenue
    ),
    1
  );

  return (
    <div className="analytics">

      {/* HEADER */}
      <div className="analytics-header">
        <div>
          <h2>Analytics Dashboard</h2>

          <p>
            Real-time hotel performance
            from Firebase
          </p>
        </div>

        <div className="period-selector">
          <button
            className={
              period === "week"
                ? "active"
                : ""
            }
            onClick={() =>
              setPeriod("week")
            }
          >
            Week
          </button>

          <button
            className={
              period === "month"
                ? "active"
                : ""
            }
            onClick={() =>
              setPeriod("month")
            }
          >
            Month
          </button>

          <button
            className={
              period === "year"
                ? "active"
                : ""
            }
            onClick={() =>
              setPeriod("year")
            }
          >
            Year
          </button>
        </div>
      </div>

      <section style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", margin: "16px 0", padding: 16, background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12 }}>
        <label htmlFor="analytics-report-type" style={{ fontWeight: 700 }}>Generate a report</label>
        <select
          id="analytics-report-type"
          value={reportType}
          onChange={(event) => {
            setReportType(event.target.value);
            setReportMessage("");
          }}
          style={{ padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1" }}
        >
          <option value="bookings">Bookings</option>
          <option value="reservations">Front desk reservations</option>
          <option value="payments">Payments</option>
          <option value="rooms">Rooms</option>
          <option value="kitchen">Kitchen / restaurant orders</option>
          <option value="inventory">Inventory and supplies</option>
          <option value="housekeeping">Housekeeping tasks and laundry</option>
          <option value="serviceRequests">Housekeeping and guest requests</option>
          <option value="guestRequests">Guest service requests</option>
          <option value="maintenance">Maintenance requests</option>
          <option value="facilityBookings">Facility bookings</option>
          <option value="lostItems">Lost and found</option>
          <option value="hotels">Hotels</option>
          <option value="reviews">Guest reviews</option>
        </select>
        <button
          type="button"
          onClick={generateReport}
          style={{ padding: "9px 16px", color: "#fff", background: "#0f766e", border: 0, borderRadius: 8, fontWeight: 700, cursor: "pointer" }}
        >
          Generate Report
        </button>
        {reportMessage && <span role="status" style={{ color: "#475569" }}>{reportMessage}</span>}
      </section>

      {/* CARDS */}
      <div className="analytics-grid">

        <div className="analytics-card">
          <div className="analytics-icon">
            <Wallet size={22} />
          </div>

          <div className="analytics-info">
            <h3>Total Revenue</h3>

            <p className="analytics-value">
              Rs. {analyticsData.totalRevenue.toLocaleString(
                undefined,
                {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                }
              )}
            </p>

            <p className="analytics-subtitle">
              Rooms: Rs.{" "}
              {analyticsData.roomRevenue.toLocaleString()}
            </p>
          </div>
        </div>

        <div className="analytics-card">
          <div className="analytics-icon">
            <ChartColumn size={22} />
          </div>

          <div className="analytics-info">
            <h3>Occupancy Rate</h3>

            <p className="analytics-value">
              {analyticsData.occupancyRate.toFixed(
                1
              )}
              %
            </p>

            <p className="analytics-subtitle">
              {analyticsData.occupiedRoomNights} /
              {analyticsData.availableRoomNights} room nights
            </p>
          </div>
        </div>

        <div className="analytics-card">
          <div className="analytics-icon">
            <Star size={22} />
          </div>

          <div className="analytics-info">
            <h3>Guest Satisfaction</h3>

            <p className="analytics-value">
              {analyticsData.customerSatisfaction
                ? analyticsData.customerSatisfaction.toFixed(
                    1
                  )
                : "0.0"}
              /5
            </p>

            <p className="analytics-subtitle">
              {analyticsData.periodReviews.length} reviews
            </p>
          </div>
        </div>

        <div className="analytics-card">
          <div className="analytics-icon">
            <CalendarDays size={22} />
          </div>

          <div className="analytics-info">
            <h3>Total Bookings</h3>

            <p className="analytics-value">
              {analyticsData.totalBookings}
            </p>

            <p className="analytics-subtitle">
              Cancelled:{" "}
              {
                analyticsData.cancelledBookings
                  .length
              }
            </p>
          </div>
        </div>

        <div className="analytics-card">
          <div className="analytics-icon">
            <Banknote size={22} />
          </div>

          <div className="analytics-info">
            <h3>Average Daily Rate</h3>

            <p className="analytics-value">
              Rs.{" "}
              {analyticsData.averageDailyRate.toFixed(
                2
              )}
            </p>

            <p className="analytics-subtitle">
              Revenue / occupied room night
            </p>
          </div>
        </div>

        <div className="analytics-card">
          <div className="analytics-icon">
            <CircleX size={22} />
          </div>

          <div className="analytics-info">
            <h3>Cancellation Rate</h3>

            <p className="analytics-value">
              {analyticsData.cancellationRate.toFixed(
                1
              )}
              %
            </p>

            <p className="analytics-subtitle">
              {
                analyticsData.cancelledBookings
                  .length
              } cancelled bookings
            </p>
          </div>
        </div>

      </div>

      {/* REVENUE CHART */}
      <div className="charts-section">

        <div className="chart-card">
          <div className="chart-header">
            <div>
              <h3>Revenue Trend</h3>

              <p>
                {period === "week"
                  ? "Last 7 days"
                  : period === "month"
                  ? "Current month"
                  : "Current year"}
              </p>
            </div>
          </div>

          <div className="bar-chart">

            {chartData.map(
              (data, index) => {

                const height =
                  (data.revenue /
                    maxRevenue) *
                  200;

                return (
                  <div
                    key={index}
                    className="bar-container"
                  >

                    <div className="bar-wrapper">
                      <div
                        className="bar"
                        style={{
                          height: `${Math.max(
                            height,
                            3
                          )}px`,
                        }}
                        title={`Rs. ${data.revenue.toLocaleString()}`}
                      />
                    </div>

                    <div className="bar-value">
                      {data.revenue >= 1000
                        ? `Rs. ${(
                            data.revenue /
                            1000
                          ).toFixed(1)}k`
                        : `Rs. ${data.revenue.toFixed(
                            0
                          )}`}
                    </div>

                    <div className="bar-label">
                      {data.label}
                    </div>

                  </div>
                );
              }
            )}

          </div>
        </div>

        {/* BOOKING TREND */}
        <div className="chart-card">

          <div className="chart-header">
            <div>
              <h3>Booking Trend</h3>

              <p>
                Number of bookings
              </p>
            </div>
          </div>

          <div className="booking-trend">

            {chartData.map(
              (data, index) => {

                const maxBookings =
                  Math.max(
                    ...chartData.map(
                      (item) =>
                        item.bookings
                    ),
                    1
                  );

                const height =
                  (data.bookings /
                    maxBookings) *
                  200;

                return (
                  <div
                    key={index}
                    className="trend-column"
                  >

                    <div className="trend-value">
                      {data.bookings}
                    </div>

                    <div className="trend-bar-wrapper">
                      <div
                        className="trend-bar"
                        style={{
                          height: `${Math.max(
                            height,
                            3
                          )}px`,
                        }}
                      />
                    </div>

                    <div className="trend-label">
                      {data.label}
                    </div>

                  </div>
                );
              }
            )}

          </div>

        </div>
      </div>

      {/* REVENUE BREAKDOWN */}
      <div className="revenue-breakdown">

        <h3>Revenue Breakdown</h3>

        <div className="revenue-items">

          <div>
            <span><Hotel size={16} aria-hidden="true" /> Room Revenue</span>

            <strong>
              Rs.{" "}
              {analyticsData.roomRevenue.toLocaleString()}
            </strong>
          </div>

          <div>
            <span><UtensilsCrossed size={16} aria-hidden="true" /> Restaurant Revenue</span>

            <strong>
              Rs.{" "}
              {analyticsData.restaurantRevenue.toLocaleString()}
            </strong>
          </div>

          <div>
            <span><ConciergeBell size={16} aria-hidden="true" /> Service Revenue</span>

            <strong>
              Rs.{" "}
              {analyticsData.serviceRevenue.toLocaleString()}
            </strong>
          </div>

        </div>

      </div>

      {/* INSIGHTS */}
      <div className="insights-section">

        <h3>Key Insights</h3>

        <ul className="insights-list">

          {insights.map(
            (insight, index) => (
              <li key={index}>
                <Lightbulb size={16} aria-hidden="true" />
                <span>{insight}</span>
              </li>
            )
          )}

        </ul>

      </div>

    </div>
  );
};

export default Analytics;