import React, { useEffect, useMemo, useState } from "react";
import { db } from "../firebase/firebase";
import {
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TriangleAlert, X } from "lucide-react";
import { cssVar } from "../styles/cssVar";
import "./Facilities.css";

/*
  facilities/{id}         { name, icon, openHour, closeHour, capacity, unit, maxHours, active, order }
  facilityBookings/{id}   { facilityId, facilityName, guestName, roomNumber, date, startHour, endHour,
                            start, end, partySize, status, createdAt }   (written by the guest app)
  facilitySlots/{id_date_HH} { booked, capacity }  per-hour totals, kept in step by transactions
*/

// The configuration this screen used to hard-code; written only when staff click "Set up".
const STANDARD_FACILITIES = [
  { id: "pool", name: "Swimming Pool", icon: "🏊", openHour: 6, closeHour: 22, capacity: 50, unit: "guests", maxHours: 3 },
  { id: "gym", name: "Gym", icon: "💪", openHour: 0, closeHour: 24, capacity: 30, unit: "guests", maxHours: 2 },
  { id: "spa", name: "Spa", icon: "💆", openHour: 9, closeHour: 21, capacity: 20, unit: "guests", maxHours: 3 },
  { id: "business-center", name: "Business Center", icon: "💼", openHour: 8, closeHour: 20, capacity: 15, unit: "guests", maxHours: 4 },
  { id: "restaurant", name: "Restaurant", icon: "🍽️", openHour: 7, closeHour: 23, capacity: 100, unit: "guests", maxHours: 3 },
  { id: "parking", name: "Parking", icon: "🅿️", openHour: 0, closeHour: 24, capacity: 200, unit: "vehicles", maxHours: 12 },
];

const RANGES = [
  { key: "today", label: "Today", days: 1 },
  { key: "7d", label: "7 days", days: 7 },
  { key: "30d", label: "30 days", days: 30 },
];

const DAY_MS = 24 * 60 * 60 * 1000;

const hourLabel = (hour) => {
  const h = hour % 24;
  if (h === 0) return "12 AM";
  if (h === 12) return "12 PM";
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
};

const hoursLabel = (f) =>
  f.openHour === 0 && f.closeHour === 24 ? "Open 24/7" : `${hourLabel(f.openHour)} – ${hourLabel(f.closeHour)}`;

const startOfDay = (date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
};

const toDate = (value) => (value?.toDate ? value.toDate() : value ? new Date(value) : null);

const isLive = (b) => b.status !== "Cancelled";

const slotId = (facilityId, date, hour) => `${facilityId}_${date}_${String(hour).padStart(2, "0")}`;

const formatWhen = (date, now) => {
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (startOfDay(date).getTime() === startOfDay(now).getTime()) return `Today ${time}`;
  if (startOfDay(date).getTime() === startOfDay(now).getTime() + DAY_MS) return `Tomorrow ${time}`;
  return `${date.toLocaleDateString([], { day: "numeric", month: "short" })} ${time}`;
};

// Person-hours a booking contributes inside [from, to)
const personHours = (b, from, to) => {
  const start = Math.max(b.startAt.getTime(), from.getTime());
  const end = Math.min(b.endAt.getTime(), to.getTime());
  return end > start ? ((end - start) / 3600000) * (Number(b.partySize) || 0) : 0;
};

const Facilities = () => {
  const [facilities, setFacilities] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState({ facilities: true, bookings: true });
  const [error, setError] = useState("");
  const [range, setRange] = useState("today");
  const [chartFacilityId, setChartFacilityId] = useState("");
  const [detailId, setDetailId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [seeding, setSeeding] = useState(false);
  const [now, setNow] = useState(() => new Date());

  // Occupancy "right now" moves with the clock
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const unsubFacilities = onSnapshot(
      collection(db, "facilities"),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        setFacilities(list);
        setLoading((prev) => ({ ...prev, facilities: false }));
      },
      (err) => {
        console.error("Facilities listener error:", err);
        setError(`Could not load facilities: ${err.message}`);
        setLoading((prev) => ({ ...prev, facilities: false }));
      }
    );

    // Last 30 days plus everything upcoming (single-field range, no composite index)
    const cutoff = new Date(startOfDay(new Date()).getTime() - 29 * DAY_MS);
    const unsubBookings = onSnapshot(
      query(collection(db, "facilityBookings"), where("start", ">=", Timestamp.fromDate(cutoff))),
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const data = d.data();
            return { id: d.id, ...data, startAt: toDate(data.start), endAt: toDate(data.end) };
          })
          .filter((b) => b.startAt && b.endAt);
        setBookings(list);
        setLoading((prev) => ({ ...prev, bookings: false }));
      },
      (err) => {
        console.error("Facility bookings listener error:", err);
        setError(`Could not load facility bookings: ${err.message}`);
        setLoading((prev) => ({ ...prev, bookings: false }));
      }
    );

    return () => {
      unsubFacilities();
      unsubBookings();
    };
  }, []);

  const todayStart = startOfDay(now);
  const todayEnd = new Date(todayStart.getTime() + DAY_MS);
  const rangeDays = RANGES.find((r) => r.key === range).days;
  const rangeStart = new Date(todayStart.getTime() - (rangeDays - 1) * DAY_MS);

  const stats = useMemo(() => {
    const byFacility = {};
    facilities.forEach((f) => {
      const mine = bookings.filter((b) => b.facilityId === f.id && isLive(b));
      const openHours = Math.max(0, (f.closeHour ?? 24) - (f.openHour ?? 0));
      const today = mine.filter((b) => b.startAt >= todayStart && b.startAt < todayEnd);
      const active = mine.filter((b) => b.startAt <= now && now < b.endAt);
      const upcoming = mine.filter((b) => b.startAt > now).sort((a, b) => a.startAt - b.startAt);
      const usedToday = mine.reduce((sum, b) => sum + personHours(b, todayStart, todayEnd), 0);
      const availableToday = f.capacity * openHours;
      byFacility[f.id] = {
        occupancy: active.reduce((sum, b) => sum + (Number(b.partySize) || 0), 0),
        todayCount: today.length,
        next: upcoming[0] || null,
        usedToday,
        availableToday,
        utilisation: availableToday > 0 ? Math.round((usedToday / availableToday) * 100) : 0,
        inRange: mine.filter((b) => b.startAt >= rangeStart && b.startAt < todayEnd),
        hasAny: bookings.some((b) => b.facilityId === f.id),
      };
    });

    const totalUsed = Object.values(byFacility).reduce((s, x) => s + x.usedToday, 0);
    const totalAvailable = Object.values(byFacility).reduce((s, x) => s + x.availableToday, 0);
    const totalToday = Object.values(byFacility).reduce((s, x) => s + x.todayCount, 0);
    const busiest = facilities
      .map((f) => ({ f, count: byFacility[f.id].todayCount }))
      .sort((a, b) => b.count - a.count)[0];

    return {
      byFacility,
      totalToday,
      busiest: busiest && busiest.count > 0 ? busiest : null,
      overallUtilisation: totalAvailable > 0 ? Math.round((totalUsed / totalAvailable) * 100) : 0,
    };
  }, [facilities, bookings, now, range]); // eslint-disable-line react-hooks/exhaustive-deps

  const perFacilityChart = facilities.map((f) => ({
    name: f.name,
    bookings: stats.byFacility[f.id]?.inRange.length || 0,
  }));

  const chartFacility = facilities.find((f) => f.id === chartFacilityId) || facilities[0];

  // People booked in each hour of the day over the selected period (peak hours)
  const hourlyFor = (facility, from, to) => {
    if (!facility) return [];
    const totals = Array.from({ length: 24 }, () => 0);
    bookings
      .filter((b) => b.facilityId === facility.id && isLive(b) && b.startAt >= from && b.startAt < to)
      .forEach((b) => {
        for (let h = b.startHour; h < b.endHour; h++) totals[h % 24] += Number(b.partySize) || 0;
      });
    const first = facility.openHour ?? 0;
    const last = facility.closeHour ?? 24;
    return totals.slice(first, last).map((people, i) => ({ hour: hourLabel(first + i), people }));
  };

  const hourlyChart = hourlyFor(chartFacility, rangeStart, todayEnd);
  const hourlyHasData = hourlyChart.some((h) => h.people > 0);
  const anyInRange = perFacilityChart.some((r) => r.bookings > 0);

  const detail = facilities.find((f) => f.id === detailId) || null;
  const detailBookings = detail
    ? bookings
        .filter((b) => b.facilityId === detail.id && (b.startAt >= rangeStart || b.startAt >= now))
        .sort((a, b) => a.startAt - b.startAt)
    : [];

  const setUpFacilities = async () => {
    if (!window.confirm(`Create ${STANDARD_FACILITIES.length} facilities (hours and capacity as shown on this screen before)?`)) return;
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      STANDARD_FACILITIES.forEach(({ id, ...f }, order) =>
        batch.set(doc(db, "facilities", id), { ...f, active: true, order, createdAt: serverTimestamp() })
      );
      await batch.commit();
    } catch (err) {
      console.error("Facility setup failed:", err);
      window.alert(`Could not create facilities: ${err.message}`);
    } finally {
      setSeeding(false);
    }
  };

  const toggleActive = async (facility) => {
    try {
      await setDoc(doc(db, "facilities", facility.id), { active: facility.active === false }, { merge: true });
    } catch (err) {
      window.alert(`Could not update ${facility.name}: ${err.message}`);
    }
  };

  // Cancelling frees the places in every hour the booking covered
  const cancelBooking = async (booking) => {
    if (!window.confirm(`Cancel ${booking.guestName || "this guest"}'s ${booking.facilityName} booking?`)) return;
    setBusyId(booking.id);
    try {
      await runTransaction(db, async (tx) => {
        const ref = doc(db, "facilityBookings", booking.id);
        const snap = await tx.get(ref);
        if (!snap.exists() || snap.data().status === "Cancelled") return;
        const b = snap.data();
        const slotRefs = [];
        for (let h = b.startHour; h < b.endHour; h++) slotRefs.push(doc(db, "facilitySlots", slotId(b.facilityId, b.date, h)));
        const slotSnaps = await Promise.all(slotRefs.map((r) => tx.get(r)));
        slotSnaps.forEach((s, i) => {
          if (s.exists()) tx.update(slotRefs[i], { booked: Math.max(0, Number(s.data().booked || 0) - Number(b.partySize || 0)) });
        });
        tx.update(ref, { status: "Cancelled", updatedAt: serverTimestamp() });
      });
    } catch (err) {
      console.error("Cancel failed:", err);
      window.alert(`Could not cancel the booking: ${err.message}`);
    } finally {
      setBusyId(null);
    }
  };

  const completeBooking = async (booking) => {
    setBusyId(booking.id);
    try {
      await updateDoc(doc(db, "facilityBookings", booking.id), { status: "Completed", updatedAt: serverTimestamp() });
    } catch (err) {
      window.alert(`Could not update the booking: ${err.message}`);
    } finally {
      setBusyId(null);
    }
  };

  // Chart colours come from tokens.css
  const chart = {
    grid: cssVar("--chart-grid"),
    axis: { fill: cssVar("--chart-axis"), fontSize: 11 },
    axisSmall: { fill: cssVar("--chart-axis"), fontSize: 10 },
    tooltip: {
      background: cssVar("--color-surface"),
      border: `1px solid ${cssVar("--color-border")}`,
      borderRadius: 8,
      color: cssVar("--color-text"),
    },
  };

  if (loading.facilities || loading.bookings) {
    return (
      <div className="fac-page">
        <h2 className="fac-title">Hotel Facilities</h2>
        <p className="fac-muted">Loading live facility data…</p>
      </div>
    );
  }

  return (
    <div className="fac-page">
      <div className="fac-header">
        <div>
          <h2 className="fac-title">Hotel Facilities</h2>
          <p className="fac-muted">Live usage from guest bookings</p>
        </div>
        {facilities.length > 0 && (
          <div className="fac-range" role="group" aria-label="Date range">
            {RANGES.map((r) => (
              <button
                key={r.key}
                type="button"
                className={range === r.key ? "active" : ""}
                onClick={() => setRange(r.key)}
              >
                {r.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <div className="fac-error"><TriangleAlert size={16} aria-hidden="true" /> {error}</div>}

      {facilities.length === 0 ? (
        <div className="fac-empty-panel">
          <h3>No facilities set up yet</h3>
          <p className="fac-muted">
            Guests can't book facilities until they exist in the database. This creates the six facilities this screen
            used to show: {STANDARD_FACILITIES.map((f) => `${f.name} (${hoursLabel(f)}, ${f.capacity})`).join(", ")}.
          </p>
          <button type="button" className="fac-primary" onClick={setUpFacilities} disabled={seeding}>
            {seeding ? "Creating…" : "Set up facilities"}
          </button>
        </div>
      ) : (
        <>
          {/* Summary tiles (today) */}
          <div className="fac-tiles">
            <div className="fac-tile">
              <span className="fac-tile-label">Bookings today</span>
              <strong>{stats.totalToday}</strong>
            </div>
            <div className="fac-tile">
              <span className="fac-tile-label">Busiest facility today</span>
              <strong>{stats.busiest ? `${stats.busiest.f.icon} ${stats.busiest.f.name}` : "—"}</strong>
              {stats.busiest && <span className="fac-muted">{stats.busiest.count} bookings</span>}
            </div>
            <div className="fac-tile">
              <span className="fac-tile-label">Overall utilisation today</span>
              <strong>{stats.overallUtilisation}%</strong>
            </div>
          </div>

          {/* Facility cards */}
          <div className="fac-grid">
            {facilities.map((f) => {
              const s = stats.byFacility[f.id];
              const pct = f.capacity > 0 ? Math.min(100, Math.round((s.occupancy / f.capacity) * 100)) : 0;
              return (
                <button key={f.id} type="button" className="fac-card" onClick={() => setDetailId(f.id)}>
                  <div className="fac-card-top">
                    <span className="fac-icon">{f.icon}</span>
                    <div>
                      <h3>{f.name}</h3>
                      <span className="fac-muted">{hoursLabel(f)}</span>
                    </div>
                    <span className={`fac-badge ${f.active === false ? "closed" : "open"}`}>
                      {f.active === false ? "Closed" : "Open"}
                    </span>
                  </div>

                  <div className="fac-occupancy">
                    <div className="fac-occupancy-row">
                      <span>Occupancy now</span>
                      <strong>
                        {s.occupancy} / {f.capacity}
                      </strong>
                    </div>
                    <div className="fac-bar" aria-label={`${pct}% occupied`}>
                      <span style={{ width: `${pct}%` }} />
                    </div>
                  </div>

                  {s.hasAny ? (
                    <dl className="fac-figures">
                      <div>
                        <dt>Today</dt>
                        <dd>{s.todayCount} bookings</dd>
                      </div>
                      <div>
                        <dt>Next</dt>
                        <dd>{s.next ? formatWhen(s.next.startAt, now) : "None"}</dd>
                      </div>
                      <div>
                        <dt>Utilisation</dt>
                        <dd>{s.utilisation}%</dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="fac-empty">No bookings yet</p>
                  )}
                </button>
              );
            })}
          </div>

          {/* Charts */}
          <div className="fac-charts">
            <section className="fac-panel">
              <h3>Bookings per facility · {RANGES.find((r) => r.key === range).label}</h3>
              {anyInRange ? (
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={perFacilityChart} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                    <XAxis dataKey="name" tick={chart.axis} interval={0} />
                    <YAxis allowDecimals={false} tick={chart.axis} />
                    <Tooltip contentStyle={chart.tooltip} />
                    <Bar dataKey="bookings" fill={cssVar("--chart-1")} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <p className="fac-empty">No bookings in this period</p>
              )}
            </section>

            <section className="fac-panel">
              <div className="fac-panel-head">
                <h3>Peak hours</h3>
                <select
                  value={chartFacility?.id || ""}
                  onChange={(e) => setChartFacilityId(e.target.value)}
                  aria-label="Facility for peak hours"
                >
                  {facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              {hourlyHasData ? (
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={hourlyChart} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                    <XAxis dataKey="hour" tick={chart.axisSmall} />
                    <YAxis allowDecimals={false} tick={chart.axis} />
                    <Tooltip contentStyle={chart.tooltip} />
                    <Bar dataKey="people" name={chartFacility?.unit || "guests"} fill={cssVar("--chart-5")} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <p className="fac-empty">No bookings for {chartFacility?.name} in this period</p>
              )}
            </section>
          </div>
        </>
      )}

      {/* Detail panel */}
      {detail && (
        <div className="fac-drawer-overlay" onClick={() => setDetailId(null)}>
          <aside className="fac-drawer" onClick={(e) => e.stopPropagation()} aria-label={`${detail.name} details`}>
            <div className="fac-drawer-head">
              <div>
                <h3>
                  {detail.icon} {detail.name}
                </h3>
                <span className="fac-muted">
                  {hoursLabel(detail)} · capacity {detail.capacity} {detail.unit}
                </span>
              </div>
              <button type="button" className="fac-close" onClick={() => setDetailId(null)} aria-label="Close">
                <X size={20} />
              </button>
            </div>

            <button type="button" className="fac-secondary" onClick={() => toggleActive(detail)}>
              {detail.active === false ? "Open for bookings" : "Close for bookings"}
            </button>

            <h4>Occupancy by hour · today</h4>
            {hourlyFor(detail, todayStart, todayEnd).some((h) => h.people > 0) ? (
              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={hourlyFor(detail, todayStart, todayEnd)} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <XAxis dataKey="hour" tick={chart.axisSmall} />
                  <YAxis allowDecimals={false} domain={[0, detail.capacity]} tick={chart.axisSmall} />
                  <Tooltip contentStyle={chart.tooltip} />
                  <Bar dataKey="people" name={detail.unit} fill={cssVar("--chart-2")} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="fac-empty">No bookings today</p>
            )}

            <h4>Bookings · {RANGES.find((r) => r.key === range).label} and upcoming</h4>
            {detailBookings.length === 0 ? (
              <p className="fac-empty">No bookings yet</p>
            ) : (
              <div className="fac-table-wrap">
                <table className="fac-table">
                  <thead>
                    <tr>
                      <th>Guest</th>
                      <th>Time slot</th>
                      <th>Party</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {detailBookings.map((b) => (
                      <tr key={b.id}>
                        <td>
                          {b.guestName || "Guest"}
                          {b.roomNumber ? <span className="fac-muted"> · Room {b.roomNumber}</span> : null}
                        </td>
                        <td>
                          {formatWhen(b.startAt, now)} – {b.endAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                        </td>
                        <td>{b.partySize}</td>
                        <td>
                          <span className={`fac-status ${String(b.status).toLowerCase()}`}>{b.status}</span>
                        </td>
                        <td className="fac-actions">
                          {b.status === "Confirmed" && (
                            <>
                              <button type="button" disabled={busyId === b.id} onClick={() => completeBooking(b)}>
                                Complete
                              </button>
                              <button type="button" className="danger" disabled={busyId === b.id} onClick={() => cancelBooking(b)}>
                                Cancel
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};

export default Facilities;
