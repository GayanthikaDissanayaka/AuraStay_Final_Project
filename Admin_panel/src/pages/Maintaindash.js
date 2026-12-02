import React, { useEffect, useMemo, useState } from "react";
import { db, auth } from "../firebase/firebase";
import {
  addDoc,
  collection,
  onSnapshot,
  doc,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";
import {
  LayoutDashboard, ClipboardList, Cog, CalendarClock, TriangleAlert, Users, Wrench,
  Zap, Droplets, Snowflake, ArrowUpDown, CircleCheck, Search,
} from "lucide-react";
import { updateGuestRequestFromMaintenance } from "../services/requestSync";
import "./Maintaindash.css";

/* =========================================================
   FIRESTORE COLLECTIONS
========================================================= */

const COLLECTIONS = {
  requests: "maintenanceRequests",
  equipment: "equipment",
  preventive: "preventiveMaintenance",
  team: "maintenanceTeam",
  emergencies: "emergencyAlerts",
};

const REQUEST_STATUSES = [
  "Pending",
  "Acknowledged",
  "Assigned",
  "In Progress",
  "Awaiting Parts",
  "Resolved",
  "Cancelled",
];

const PRIORITIES = ["Low", "Medium", "High", "Emergency"];

/* =========================================================
   MAIN DASHBOARD
========================================================= */

const Maintaindash = () => {
  const [activeTab, setActiveTab] = useState("overview");

  const [requests, setRequests] = useState([]);
  const [equipment, setEquipment] = useState([]);
  const [preventive, setPreventive] = useState([]);
  const [team, setTeam] = useState([]);
  const [emergencies, setEmergencies] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [priorityFilter, setPriorityFilter] = useState("All");

  /* =========================================================
     FIRESTORE REAL-TIME LISTENERS
  ========================================================= */

  useEffect(() => {
    setLoading(true);
    setError("");

    const unsubscribers = [];

    let pendingInitialSnapshots = Object.keys(COLLECTIONS).length;
    const markInitialSnapshot = () => {
      pendingInitialSnapshots -= 1;
      if (pendingInitialSnapshots <= 0) setLoading(false);
    };

    const createListener = (collectionName, setter, sortField = "createdAt") => {
      let receivedInitialSnapshot = false;
      const unsubscribe = onSnapshot(
        collection(db, collectionName),
        (snapshot) => {
          const data = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
          data.sort((a, b) => {
            if (sortField === "name") {
              return String(a.name || "").localeCompare(String(b.name || ""));
            }
            const toMillis = (value) => value?.toMillis?.() ?? value?.toDate?.().getTime() ?? (new Date(value || 0).getTime() || 0);
            return toMillis(b[sortField]) - toMillis(a[sortField]);
          });
          setter(data);
          if (!receivedInitialSnapshot) {
            receivedInitialSnapshot = true;
            markInitialSnapshot();
          }
        },
        (err) => {
          console.error(`Error loading ${collectionName}:`, err);
          setError((current) => current ? `${current}\n${collectionName}: ${err.message}` : `${collectionName}: ${err.message}`);
          if (!receivedInitialSnapshot) {
            receivedInitialSnapshot = true;
            markInitialSnapshot();
          }
        }
      );
      unsubscribers.push(unsubscribe);
    };

    createListener(COLLECTIONS.requests, setRequests);
    createListener(COLLECTIONS.equipment, setEquipment, "name");
    createListener(COLLECTIONS.preventive, setPreventive, "dueDate");
    createListener(COLLECTIONS.team, setTeam, "name");
    createListener(COLLECTIONS.emergencies, setEmergencies);

    return () => {
      unsubscribers.forEach((unsubscribe) => {
        if (typeof unsubscribe === "function") {
          unsubscribe();
        }
      });
    };
  }, []);

  /* =========================================================
     HELPERS
  ========================================================= */

  const getDate = (value) => {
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

  const formatDate = (value) => {
    const date = getDate(value);

    if (!date) return "—";

    return date.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const formatDateTime = (value) => {
    const date = getDate(value);

    if (!date) return "—";

    return date.toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const getInitials = (name = "") => {
    return name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join("")
      .toUpperCase();
  };

  const normalizeStatus = (status = "") => {
    return String(status)
      .toLowerCase()
      .replace(/\s+/g, "");
  };

  /* =========================================================
     FILTER REQUESTS
  ========================================================= */

  const filteredRequests = useMemo(() => {
    return requests.filter((request) => {
      const text = `
        ${request.guestName || ""}
        ${request.roomNumber || ""}
        ${request.title || ""}
        ${request.requestType || ""}
        ${request.description || ""}
        ${request.category || ""}
        ${request.assignedTo || ""}
      `.toLowerCase();

      const matchesSearch = text.includes(
        searchTerm.toLowerCase()
      );

      const matchesStatus =
        statusFilter === "All" ||
        normalizeStatus(request.status) ===
          normalizeStatus(statusFilter);

      const matchesPriority =
        priorityFilter === "All" ||
        normalizeStatus(request.priority) ===
          normalizeStatus(priorityFilter);

      return (
        matchesSearch &&
        matchesStatus &&
        matchesPriority
      );
    });
  }, [
    requests,
    searchTerm,
    statusFilter,
    priorityFilter,
  ]);

  /* =========================================================
     DASHBOARD STATISTICS
  ========================================================= */

  const statistics = useMemo(() => {
    const open = requests.filter(
      (item) =>
        !["Resolved", "Cancelled"].includes(
          item.status
        )
    ).length;

    const pending = requests.filter((item) =>
      ["Pending", "Acknowledged"].includes(
        item.status
      )
    ).length;

    const inProgress = requests.filter((item) =>
      [
        "Assigned",
        "In Progress",
        "Awaiting Parts",
      ].includes(item.status)
    ).length;

    const resolved = requests.filter(
      (item) => item.status === "Resolved"
    ).length;

    const emergency = requests.filter(
      (item) =>
        ["emergency", "critical"].includes(
          normalizeStatus(item.priority)
        )
    ).length;

    const equipmentOffline = equipment.filter(
      (item) =>
        ["offline", "down", "critical"].includes(
          normalizeStatus(item.status)
        )
    ).length;

    const availableTechnicians = team.filter(
      (member) =>
        ["online", "available", "active"].includes(
          normalizeStatus(member.status)
        )
    ).length;

    const overduePreventive = preventive.filter(
      (item) => {
        const due = getDate(item.dueDate);

        if (!due) return false;

        return (
          due < new Date() &&
          normalizeStatus(item.status) !==
            "completed"
        );
      }
    ).length;

    return {
      total: requests.length,
      open,
      pending,
      inProgress,
      resolved,
      emergency,
      equipmentOffline,
      availableTechnicians,
      overduePreventive,
    };
  }, [
    requests,
    equipment,
    team,
    preventive,
  ]);

  /* =========================================================
     UPDATE REQUEST STATUS
  ========================================================= */

  const updateRequestStatus = async (
    requestId,
    status
  ) => {
    try {
      await updateDoc(
        doc(db, COLLECTIONS.requests, requestId),
        {
          status,
          updatedAt: serverTimestamp(),
          updatedBy: auth.currentUser?.uid || null,
        }
      );

      // Let the guest see the new status in the app
      const request = requests.find((item) => item.id === requestId);
      await updateGuestRequestFromMaintenance(request?.serviceRequestId, status);
    } catch (error) {
      console.error(
        "Unable to update request:",
        error
      );

      alert("Unable to update the request.");
    }
  };

  /* =========================================================
     ASSIGN TECHNICIAN
  ========================================================= */

  const assignTechnician = async (
    requestId,
    technician
  ) => {
    try {
      await updateDoc(
        doc(db, COLLECTIONS.requests, requestId),
        {
          assignedTo: technician,
          status: technician
            ? "Assigned"
            : "Pending",
          updatedAt: serverTimestamp(),
          updatedBy: auth.currentUser?.uid || null,
        }
      );

      const request = requests.find((item) => item.id === requestId);
      await updateGuestRequestFromMaintenance(
        request?.serviceRequestId,
        technician ? "Assigned" : "Pending"
      );
    } catch (error) {
      console.error(
        "Unable to assign technician:",
        error
      );

      alert("Unable to assign technician.");
    }
  };

  /* =========================================================
     UPDATE EQUIPMENT
  ========================================================= */

  const updateEquipmentStatus = async (
    equipmentId,
    status
  ) => {
    try {
      await updateDoc(
        doc(db, COLLECTIONS.equipment, equipmentId),
        {
          status,
          updatedAt: serverTimestamp(),
          updatedBy: auth.currentUser?.uid || null,
        }
      );
    } catch (error) {
      console.error(
        "Unable to update equipment:",
        error
      );

      alert("Unable to update equipment.");
    }
  };

  const addEquipment = async (item) => {
    try {
      await addDoc(collection(db, COLLECTIONS.equipment), {
        ...item,
        status: item.status || "Operational",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: auth.currentUser?.uid || null,
      });
      return true;
    } catch (error) {
      console.error("Unable to add equipment:", error);
      setError(`Unable to add equipment: ${error.message}`);
      return false;
    }
  };

  const addPreventiveTask = async (task) => {
    try {
      await addDoc(collection(db, COLLECTIONS.preventive), {
        ...task,
        status: "Scheduled",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: auth.currentUser?.uid || null,
      });
      return true;
    } catch (error) {
      console.error("Unable to add preventive task:", error);
      setError(`Unable to add preventive task: ${error.message}`);
      return false;
    }
  };

  const addTeamMember = async (member) => {
    try {
      await addDoc(collection(db, COLLECTIONS.team), {
        ...member,
        status: member.status || "Available",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: auth.currentUser?.uid || null,
      });
      return true;
    } catch (error) {
      console.error("Unable to add maintenance team member:", error);
      setError(`Unable to add team member: ${error.message}`);
      return false;
    }
  };

  const updatePreventiveStatus = async (taskId, status) => {
    try {
      await updateDoc(doc(db, COLLECTIONS.preventive, taskId), { status, updatedAt: serverTimestamp() });
    } catch (error) {
      console.error("Unable to update preventive task:", error);
      setError(`Unable to update preventive task: ${error.message}`);
    }
  };

  const updateTeamStatus = async (memberId, status) => {
    try {
      await updateDoc(doc(db, COLLECTIONS.team, memberId), { status, updatedAt: serverTimestamp() });
    } catch (error) {
      console.error("Unable to update team availability:", error);
      setError(`Unable to update team availability: ${error.message}`);
    }
  };

  /* =========================================================
     ACKNOWLEDGE EMERGENCY
  ========================================================= */

  const acknowledgeEmergency = async (
    emergencyId
  ) => {
    try {
      await updateDoc(
        doc(
          db,
          COLLECTIONS.emergencies,
          emergencyId
        ),
        {
          status: "Acknowledged",
          acknowledgedAt: serverTimestamp(),
          acknowledgedBy:
            auth.currentUser?.uid || null,
        }
      );
    } catch (error) {
      console.error(
        "Unable to acknowledge emergency:",
        error
      );

      alert("Unable to acknowledge emergency.");
    }
  };

  /* =========================================================
     NAVIGATION
  ========================================================= */

  const navigation = [
    {
      id: "overview",
      label: "Overview",
      icon: LayoutDashboard,
    },
    {
      id: "requests",
      label: "Requests",
      icon: ClipboardList,
      count: statistics.open,
    },
    {
      id: "equipment",
      label: "Equipment",
      icon: Cog,
      count: equipment.length,
    },
    {
      id: "preventive",
      label: "Preventive",
      icon: CalendarClock,
      count: preventive.length,
    },
    {
      id: "emergency",
      label: "Emergency",
      icon: TriangleAlert,
      count: statistics.emergency,
    },
    {
      id: "team",
      label: "Team",
      icon: Users,
      count: team.length,
    },
  ];

  const pageTitles = {
    overview: "Maintenance Overview",
    requests: "Service Requests",
    equipment: "Equipment",
    preventive: "Preventive Maintenance",
    emergency: "Emergency Alerts",
    team: "Maintenance Team",
  };

  const pageSubtitles = {
    overview:
      "Live hotel maintenance operations",
    requests: `${statistics.open} active maintenance requests`,
    equipment: `${equipment.length} registered assets`,
    preventive: `${preventive.length} scheduled maintenance tasks`,
    emergency: `${statistics.emergency} emergency requests`,
    team: `${team.length} maintenance team members`,
  };

  /* =========================================================
     RENDER
  ========================================================= */

  return (
    <div className="mnt-app">
      <div className="mnt-layout">

        {/* SIDEBAR */}

        <aside className="mnt-sidebar">

          <div className="mnt-brand">
            <div className="mnt-brand-icon">
              A
            </div>

            <div>
              <h1>AuraStay</h1>
              <span>Maintenance Admin</span>
            </div>
          </div>

          <div className="mnt-section-title">
            OPERATIONS
          </div>

          <nav className="mnt-nav">
            {navigation.map((item) => (
              <button
                key={item.id}
                className={`mnt-nav-item ${
                  activeTab === item.id
                    ? "active"
                    : ""
                }`}
                onClick={() =>
                  setActiveTab(item.id)
                }
              >
                <span className="mnt-nav-icon">
                  <item.icon size={18} aria-hidden="true" />
                </span>

                <span className="mnt-nav-label">
                  {item.label}
                </span>

                {item.count !== undefined && (
                  <span className="mnt-nav-count">
                    {item.count}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="mnt-sidebar-bottom">

            <div className="mnt-online">
              <span></span>
            </div>

            <div className="mnt-user">
              <div className="mnt-user-avatar">
                {getInitials(
                  auth.currentUser?.displayName ||
                    auth.currentUser?.email ||
                    "AD"
                )}
              </div>

              <div>
                <strong>
                  {auth.currentUser?.displayName ||
                    "Administrator"}
                </strong>

                <small>
                  {auth.currentUser?.email ||
                    "Admin"}
                </small>
              </div>
            </div>

          </div>
        </aside>

        {/* MAIN */}

        <main className="mnt-main">

          {/* HEADER */}

          <header className="mnt-header">

            <div>
              <h2>
                {pageTitles[activeTab]}
              </h2>

              <p>
                {pageSubtitles[activeTab]}
              </p>
            </div>


          </header>

          {error && (
            <div className="mnt-error">
              {error}
            </div>
          )}

          {loading ? (
            <div className="mnt-loading">
              <div className="mnt-spinner"></div>
              <p>
                Loading maintenance data...
              </p>
            </div>
          ) : (
            <div className="mnt-content">

              {activeTab === "overview" && (
                <OverviewPanel
                  statistics={statistics}
                  requests={requests}
                  equipment={equipment}
                  preventive={preventive}
                  emergencies={emergencies}
                  formatDateTime={formatDateTime}
                />
              )}

              {activeTab === "requests" && (
                <RequestsPanel
                  requests={filteredRequests}
                  team={team}
                  searchTerm={searchTerm}
                  setSearchTerm={setSearchTerm}
                  statusFilter={statusFilter}
                  setStatusFilter={
                    setStatusFilter
                  }
                  priorityFilter={
                    priorityFilter
                  }
                  setPriorityFilter={
                    setPriorityFilter
                  }
                  formatDate={formatDate}
                  updateRequestStatus={
                    updateRequestStatus
                  }
                  assignTechnician={
                    assignTechnician
                  }
                />
              )}

              {activeTab === "equipment" && (
                <EquipmentPanel
                  equipment={equipment}
                  addEquipment={addEquipment}
                  updateEquipmentStatus={
                    updateEquipmentStatus
                  }
                  formatDate={formatDate}
                />
              )}

              {activeTab === "preventive" && (
                <PreventivePanel
                  preventive={preventive}
                  equipment={equipment}
                  team={team}
                  addPreventiveTask={addPreventiveTask}
                  updatePreventiveStatus={updatePreventiveStatus}
                  formatDate={formatDate}
                />
              )}

              {activeTab === "emergency" && (
                <EmergencyPanel
                  emergencies={emergencies}
                  acknowledgeEmergency={
                    acknowledgeEmergency
                  }
                  formatDateTime={
                    formatDateTime
                  }
                />
              )}

              {activeTab === "team" && (
                <TeamPanel
                  team={team}
                  requests={requests}
                  getInitials={getInitials}
                  addTeamMember={addTeamMember}
                  updateTeamStatus={updateTeamStatus}
                />
              )}

            </div>
          )}

        </main>
      </div>
    </div>
  );
};

/* =========================================================
   OVERVIEW PANEL
========================================================= */

const OverviewPanel = ({
  statistics,
  requests,
  equipment,
  preventive,
  emergencies,
  formatDateTime,
}) => {

  const recentRequests = [...requests]
    .sort((a, b) => {
      const aDate = a.createdAt?.toDate
        ? a.createdAt.toDate()
        : new Date(a.createdAt || 0);

      const bDate = b.createdAt?.toDate
        ? b.createdAt.toDate()
        : new Date(b.createdAt || 0);

      return bDate - aDate;
    })
    .slice(0, 5);

  const activeEmergencies =
    emergencies.filter(
      (item) =>
        !["Resolved", "Closed"].includes(
          item.status
        )
    );

  return (
    <div className="mnt-overview">

      {/* STATISTICS */}

      <div className="mnt-stat-grid">

        <StatCard
          title="Open Requests"
          value={statistics.open}
          subtitle={`${statistics.pending} pending`}
          type="blue"
          icon={ClipboardList}
        />

        <StatCard
          title="In Progress"
          value={statistics.inProgress}
          subtitle="Currently assigned"
          type="orange"
          icon={Wrench}
        />

        <StatCard
          title="Emergency"
          value={statistics.emergency}
          subtitle="Requires attention"
          type="red"
          icon={TriangleAlert}
        />

        <StatCard
          title="Equipment Offline"
          value={statistics.equipmentOffline}
          subtitle={`of ${equipment.length} assets`}
          type="purple"
          icon={Cog}
        />

      </div>

      {/* MAIN OVERVIEW GRID */}

      <div className="mnt-overview-grid">

        {/* RECENT REQUESTS */}

        <div className="mnt-card">

          <div className="mnt-card-header">

            <div>
              <h3>
                Recent Maintenance Requests
              </h3>

              <p>
                Latest requests from guests
                and staff
              </p>
            </div>


          </div>

          {recentRequests.length === 0 ? (
            <EmptyState
              title="No maintenance requests"
              text="New requests from the hotel app will appear here."
            />
          ) : (
            <div className="mnt-recent-list">

              {recentRequests.map(
                (request) => (
                  <div
                    className="mnt-recent-item"
                    key={request.id}
                  >

                    <div className="mnt-request-icon">
                      {request.category ===
                      "Electrical"
                        ? <Zap size={18} />
                        : request.category ===
                          "Plumbing"
                        ? <Droplets size={18} />
                        : request.category ===
                          "HVAC"
                        ? <Snowflake size={18} />
                        : <Wrench size={18} />}
                    </div>

                    <div className="mnt-recent-main">

                      <strong>
                        {request.title ||
                          request.requestType ||
                          "Maintenance Request"}
                      </strong>

                      <span>
                        Room{" "}
                        {request.roomNumber ||
                          "—"}{" "}
                        ·{" "}
                        {request.guestName ||
                          "Guest"}
                      </span>

                    </div>

                    <div className="mnt-recent-right">

                      <PriorityBadge
                        priority={
                          request.priority
                        }
                      />

                      <span className="mnt-small-date">
                        {formatDateTime(
                          request.createdAt
                        )}
                      </span>

                    </div>

                  </div>
                )
              )}

            </div>
          )}

        </div>

        {/* RIGHT SIDE */}

        <div className="mnt-side-stack">

          {/* EMERGENCY */}

          <div className="mnt-card mnt-emergency-summary">

            <div className="mnt-card-header">

              <div>
                <h3>
                  Emergency Alerts
                </h3>

                <p>
                  Immediate attention
                  required
                </p>
              </div>

              <span className="mnt-alert-number">
                {activeEmergencies.length}
              </span>

            </div>

            {activeEmergencies.length ===
            0 ? (
              <div className="mnt-safe">
                <CircleCheck size={16} aria-hidden="true" /> No active emergencies
              </div>
            ) : (
              activeEmergencies
                .slice(0, 3)
                .map((alert) => (
                  <div
                    className="mnt-emergency-item"
                    key={alert.id}
                  >

                    <span><TriangleAlert size={16} /></span>

                    <div>
                      <strong>
                        {alert.title ||
                          "Emergency Alert"}
                      </strong>

                      <small>
                        Room{" "}
                        {alert.roomNumber ||
                          "—"}
                      </small>
                    </div>

                  </div>
                ))
            )}

          </div>

          {/* PREVENTIVE */}

          <div className="mnt-card">

            <div className="mnt-card-header">
              <div>
                <h3>
                  Preventive Maintenance
                </h3>

                <p>
                  Scheduled work
                </p>
              </div>
            </div>

            <div className="mnt-mini-stat">
              <strong>
                {statistics.overduePreventive}
              </strong>

              <span>
                overdue tasks
              </span>
            </div>

            <div className="mnt-mini-stat">
              <strong>
                {preventive.filter(
                  (item) =>
                    item.status !==
                    "Completed"
                ).length}
              </strong>

              <span>
                remaining tasks
              </span>
            </div>

          </div>

        </div>

      </div>

      {/* SYSTEM HEALTH */}

      <div className="mnt-card">

        <div className="mnt-card-header">
          <div>
            <h3>
              Maintenance Operations
            </h3>

            <p>
              Current operational health
            </p>
          </div>
        </div>

        <div className="mnt-health-grid">

          <HealthItem
            label="Open Requests"
            value={statistics.open}
            status={
              statistics.open > 10
                ? "Attention"
                : "Normal"
            }
          />

          <HealthItem
            label="Technician Response"
            value={
              statistics.inProgress
            }
            status="Active"
          />

          <HealthItem
            label="Equipment"
            value={
              statistics.equipmentOffline ===
              0
                ? "All online"
                : `${statistics.equipmentOffline} offline`
            }
            status={
              statistics.equipmentOffline ===
              0
                ? "Normal"
                : "Attention"
            }
          />

          <HealthItem
            label="Preventive"
            value={
              statistics.overduePreventive ===
              0
                ? "On schedule"
                : `${statistics.overduePreventive} overdue`
            }
            status={
              statistics.overduePreventive ===
              0
                ? "Normal"
                : "Attention"
            }
          />

        </div>

      </div>

    </div>
  );
};

/* =========================================================
   STAT CARD
========================================================= */

const StatCard = ({
  title,
  value,
  subtitle,
  type,
  icon: Icon,
}) => (
  <div className={`mnt-stat-card ${type}`}>

    <div className="mnt-stat-top">

      <span>{title}</span>

      <div className="mnt-stat-icon">
        <Icon size={20} />
      </div>

    </div>

    <strong>{value}</strong>

    <small>{subtitle}</small>

  </div>
);

/* =========================================================
   REQUESTS PANEL
========================================================= */

const RequestsPanel = ({
  requests,
  team,
  searchTerm,
  setSearchTerm,
  statusFilter,
  setStatusFilter,
  priorityFilter,
  setPriorityFilter,
  formatDate,
  updateRequestStatus,
  assignTechnician,
}) => {

  return (
    <div>

      {/* TOOLBAR */}

      <div className="mnt-toolbar">

        <div className="mnt-search">
          <span><Search size={16} /></span>

          <input
            type="text"
            placeholder="Search guest, room or request..."
            value={searchTerm}
            onChange={(e) =>
              setSearchTerm(e.target.value)
            }
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value)
          }
        >
          <option value="All">
            All Statuses
          </option>

          {REQUEST_STATUSES.map(
            (status) => (
              <option
                key={status}
                value={status}
              >
                {status}
              </option>
            )
          )}
        </select>

        <select
          value={priorityFilter}
          onChange={(e) =>
            setPriorityFilter(
              e.target.value
            )
          }
        >
          <option value="All">
            All Priorities
          </option>

          {PRIORITIES.map(
            (priority) => (
              <option
                key={priority}
                value={priority}
              >
                {priority}
              </option>
            )
          )}
        </select>

      </div>

      {/* TABLE */}

      <div className="mnt-card">

        <div className="mnt-card-header">

          <div>
            <h3>
              Maintenance Requests
            </h3>

            <p>
              Requests received from
              the AuraStay application
            </p>
          </div>

          <span className="mnt-result-count">
            {requests.length} requests
          </span>

        </div>

        {requests.length === 0 ? (
          <EmptyState
            title="No maintenance requests"
            text="When a guest submits a maintenance request, it will appear here automatically."
          />
        ) : (
          <div className="mnt-request-table-wrapper">

            <table className="mnt-table">

              <thead>
                <tr>
                  <th>Request</th>
                  <th>Guest / Room</th>
                  <th>Priority</th>
                  <th>Assigned To</th>
                  <th>Status</th>
                  <th>Created</th>
                </tr>
              </thead>

              <tbody>

                {requests.map(
                  (request) => (
                    <tr
                      key={request.id}
                    >

                      <td>
                        <div className="mnt-request-title">

                          <strong>
                            {request.title ||
                              request.requestType ||
                              "Maintenance Request"}
                          </strong>

                          <small>
                            {request.description ||
                              request.category ||
                              "No description"}
                          </small>

                        </div>
                      </td>

                      <td>
                        <div className="mnt-guest">

                          <strong>
                            {request.guestName ||
                              "Guest"}
                          </strong>

                          <span>
                            Room{" "}
                            {request.roomNumber ||
                              "—"}
                          </span>

                        </div>
                      </td>

                      <td>
                        <PriorityBadge
                          priority={
                            request.priority
                          }
                        />
                      </td>

                      <td>

                        <select
                          className="mnt-inline-select"
                          value={
                            request.assignedTo ||
                            ""
                          }
                          onChange={(e) =>
                            assignTechnician(
                              request.id,
                              e.target.value
                            )
                          }
                        >

                          <option value="">
                            Unassigned
                          </option>

                          {team.map(
                            (member) => (
                              <option
                                key={member.id}
                                value={
                                  member.name
                                }
                              >
                                {member.name}
                              </option>
                            )
                          )}

                        </select>

                      </td>

                      <td>

                        <select
                          className="mnt-inline-select"
                          value={
                            request.status ||
                            "Pending"
                          }
                          onChange={(e) =>
                            updateRequestStatus(
                              request.id,
                              e.target.value
                            )
                          }
                        >

                          {REQUEST_STATUSES.map(
                            (status) => (
                              <option
                                key={status}
                                value={status}
                              >
                                {status}
                              </option>
                            )
                          )}

                        </select>

                      </td>

                      <td>
                        <span className="mnt-date">
                          {formatDate(
                            request.createdAt
                          )}
                        </span>
                      </td>

                    </tr>
                  )
                )}

              </tbody>

            </table>

          </div>
        )}

      </div>

    </div>
  );
};

/* =========================================================
   EQUIPMENT PANEL
========================================================= */

const EquipmentPanel = ({
  equipment,
  addEquipment,
  updateEquipmentStatus,
  formatDate,
}) => {
  const [draft, setDraft] = useState({
    name: "",
    category: "",
    location: "",
    condition: "Good",
    status: "Operational",
    lastMaintenance: "",
    nextMaintenance: "",
  });
  const submitEquipment = async (event) => {
    event.preventDefault();
    if (!draft.name.trim()) return;
    const saved = await addEquipment({ ...draft, name: draft.name.trim() });
    if (saved) setDraft({ name: "", category: "", location: "", condition: "Good", status: "Operational", lastMaintenance: "", nextMaintenance: "" });
  };

  const operational = equipment.filter(
    (item) =>
      normalizeValue(item.status) ===
      "operational"
  ).length;

  const offline = equipment.filter(
    (item) =>
      [
        "offline",
        "down",
        "critical",
      ].includes(
        normalizeValue(item.status)
      )
  ).length;

  return (
    <div>
      <form className="mnt-form" onSubmit={submitEquipment}>
        <input aria-label="Equipment name" placeholder="Equipment / asset name" value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} required />
        <input aria-label="Equipment category" placeholder="Category (HVAC, plumbing, electrical…)" value={draft.category} onChange={(event) => setDraft((current) => ({ ...current, category: event.target.value }))} />
        <input aria-label="Equipment location" placeholder="Location / room" value={draft.location} onChange={(event) => setDraft((current) => ({ ...current, location: event.target.value }))} />
        <input aria-label="Equipment condition" placeholder="Condition" value={draft.condition} onChange={(event) => setDraft((current) => ({ ...current, condition: event.target.value }))} />
        <select aria-label="Equipment status" value={draft.status} onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value }))}>
          {["Operational", "Maintenance", "Offline", "Critical"].map((status) => <option key={status}>{status}</option>)}
        </select>
        <label>Last serviced <input aria-label="Last serviced date" type="date" value={draft.lastMaintenance} onChange={(event) => setDraft((current) => ({ ...current, lastMaintenance: event.target.value }))} /></label>
        <label>Next service <input aria-label="Next service date" type="date" value={draft.nextMaintenance} onChange={(event) => setDraft((current) => ({ ...current, nextMaintenance: event.target.value }))} /></label>
        <button type="submit">Add Equipment</button>
      </form>

      <div className="mnt-equipment-summary">

        <div>
          <span>Total Equipment</span>
          <strong>
            {equipment.length}
          </strong>
        </div>

        <div>
          <span>Operational</span>
          <strong>
            {operational}
          </strong>
        </div>

        <div>
          <span>Offline</span>
          <strong>
            {offline}
          </strong>
        </div>

      </div>

      <div className="mnt-equipment-grid">

        {equipment.length === 0 ? (
          <EmptyState
            title="No equipment registered"
            text="Add hotel equipment to Firestore to display it here."
          />
        ) : (
          equipment.map((item) => (

            <div
              className="mnt-equipment-card"
              key={item.id}
            >

              <div className="mnt-equipment-icon">
                {getEquipmentIcon(
                  item.category
                )}
              </div>

              <div className="mnt-equipment-content">

                <div className="mnt-equipment-head">

                  <div>
                    <h3>
                      {item.name ||
                        "Equipment"}
                    </h3>

                    <span>
                      {item.category ||
                        "General"}{" "}
                      ·{" "}
                      {item.location ||
                        "Hotel"}
                    </span>
                  </div>

                  <StatusBadge
                    status={
                      item.status ||
                      "Operational"
                    }
                  />

                </div>

                <div className="mnt-equipment-info">

                  <div>
                    <small>
                      Condition
                    </small>

                    <strong>
                      {item.condition ||
                        "—"}
                    </strong>
                  </div>

                  <div>
                    <small>
                      Last Maintenance
                    </small>

                    <strong>
                      {formatDate(
                        item.lastMaintenance
                      )}
                    </strong>
                  </div>

                  <div>
                    <small>
                      Next Maintenance
                    </small>

                    <strong>
                      {formatDate(
                        item.nextMaintenance
                      )}
                    </strong>
                  </div>

                </div>

                <div className="mnt-equipment-footer">

                  <select
                    value={
                        ["Operational", "Maintenance", "Offline", "Critical"].find(
                          (status) => status.toLowerCase() === String(item.status || "Operational").toLowerCase()
                        ) || "Operational"
                    }
                    onChange={(e) =>
                      updateEquipmentStatus(
                        item.id,
                        e.target.value
                      )
                    }
                  >
                    <option>
                      Operational
                    </option>

                    <option>
                      Maintenance
                    </option>

                    <option>
                      Offline
                    </option>

                    <option>
                      Critical
                    </option>
                  </select>

                </div>

              </div>

            </div>

          ))
        )}

      </div>

    </div>
  );
};

/* =========================================================
   PREVENTIVE PANEL
========================================================= */

const PreventivePanel = ({
  preventive,
  equipment,
  team,
  addPreventiveTask,
  updatePreventiveStatus,
  formatDate,
}) => {
  const [draft, setDraft] = useState({
    title: "",
    equipmentId: "",
    location: "",
    dueDate: "",
    frequency: "Monthly",
    assignedTo: "",
  });
  const submitTask = async (event) => {
    event.preventDefault();
    if (!draft.title.trim() || !draft.dueDate) return;
    const selectedEquipment = equipment.find((item) => item.id === draft.equipmentId);
    const saved = await addPreventiveTask({
      ...draft,
      title: draft.title.trim(),
      equipmentName: selectedEquipment?.name || "General Equipment",
    });
    if (saved) setDraft({ title: "", equipmentId: "", location: "", dueDate: "", frequency: "Monthly", assignedTo: "" });
  };

  const sorted = [...preventive].sort(
    (a, b) => {
      const aDate = a.dueDate?.toDate
        ? a.dueDate.toDate()
        : new Date(
            a.dueDate || 0
          );

      const bDate = b.dueDate?.toDate
        ? b.dueDate.toDate()
        : new Date(
            b.dueDate || 0
          );

      return aDate - bDate;
    }
  );

  return (
    <div className="mnt-card">

      <div className="mnt-card-header">

        <div>
          <h3>
            Preventive Maintenance
            Schedule
          </h3>

          <p>
            Scheduled maintenance tasks
            for hotel assets
          </p>
        </div>
      </div>

      <form className="mnt-form" onSubmit={submitTask}>
        <input aria-label="Maintenance task" placeholder="Inspection / service task" value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} required />
        <select aria-label="Equipment for preventive task" value={draft.equipmentId} onChange={(event) => setDraft((current) => ({ ...current, equipmentId: event.target.value }))}>
          <option value="">General equipment</option>
          {equipment.map((item) => <option key={item.id} value={item.id}>{item.name || item.id}</option>)}
        </select>
        <input aria-label="Maintenance location" placeholder="Location / room" value={draft.location} onChange={(event) => setDraft((current) => ({ ...current, location: event.target.value }))} />
        <label>Due date <input aria-label="Due date" type="date" value={draft.dueDate} onChange={(event) => setDraft((current) => ({ ...current, dueDate: event.target.value }))} required /></label>
        <select aria-label="Maintenance frequency" value={draft.frequency} onChange={(event) => setDraft((current) => ({ ...current, frequency: event.target.value }))}>
          {["Weekly", "Monthly", "Quarterly", "Twice yearly", "Yearly"].map((frequency) => <option key={frequency}>{frequency}</option>)}
        </select>
        <select aria-label="Assigned technician" value={draft.assignedTo} onChange={(event) => setDraft((current) => ({ ...current, assignedTo: event.target.value }))}>
          <option value="">Unassigned</option>
          {team.map((member) => <option key={member.id} value={member.name}>{member.name || member.email || member.id}</option>)}
        </select>
        <button type="submit">Schedule Service</button>
      </form>

      {sorted.length === 0 ? (
        <EmptyState
          title="No preventive maintenance tasks"
          text="Add a due date and service task above to start a preventive schedule."
        />
      ) : (
        <div className="mnt-schedule-list">

          {sorted.map((task) => {

            const taskDate =
              getSafeDate(
                task.dueDate
              );

            return (
              <div
                className="mnt-schedule-item"
                key={task.id}
              >

                <div className="mnt-schedule-date">

                  <strong>
                    {taskDate
                      ? taskDate.getDate()
                      : "—"}
                  </strong>

                  <span>
                    {taskDate
                      ? taskDate.toLocaleDateString(
                          "en-US",
                          {
                            month:
                              "short",
                          }
                        )
                      : ""}
                  </span>

                </div>

                <div className="mnt-schedule-content">

                  <h4>
                    {task.title ||
                      "Preventive Maintenance"}
                  </h4>

                  <p>
                    {task.location ||
                      "Hotel"}{" "}
                    ·{" "}
                    {task.equipmentName ||
                      equipment.find((item) => item.id === task.equipmentId)?.name ||
                      task.equipmentId ||
                      "General Equipment"}
                  </p>

                  <span>
                    Assigned to:{" "}
                    {task.assignedTo ||
                      "Unassigned"}{" "}
                    · {task.frequency || "Unspecified frequency"}
                  </span>

                </div>

                <select
                  aria-label={`Maintenance task status for ${task.title || "task"}`}
                  value={task.status || "Scheduled"}
                  onChange={(event) => updatePreventiveStatus(task.id, event.target.value)}
                >
                  {task.status && !["Scheduled", "In Progress", "Completed", "Overdue"].includes(task.status) && <option value={task.status}>{task.status}</option>}
                  {["Scheduled", "In Progress", "Completed", "Overdue"].map((status) => <option key={status}>{status}</option>)}
                </select>

              </div>
            );
          })}

        </div>
      )}

    </div>
  );
};

/* =========================================================
   EMERGENCY PANEL
========================================================= */

const EmergencyPanel = ({
  emergencies,
  acknowledgeEmergency,
  formatDateTime,
}) => {

  const active =
    emergencies.filter(
      (item) =>
        ![
          "Resolved",
          "Closed",
        ].includes(item.status)
    );

  return (
    <div>

      <div className="mnt-emergency-banner">

        <div className="mnt-pulse"></div>

        <div>
          <strong>
            {active.length} active
            emergency alerts
          </strong>

          <span>
            Immediate maintenance
            attention may be required
          </span>
        </div>

      </div>

      {active.length === 0 ? (
        <div className="mnt-card">

          <EmptyState
            title="No active emergencies"
            text="The hotel maintenance system currently has no active emergency alerts."
          />

        </div>
      ) : (
        <div className="mnt-emergency-grid">

          {active.map((alert) => (

            <div
              className="mnt-emergency-card"
              key={alert.id}
            >

              <div className="mnt-emergency-card-top">

                <span className="mnt-warning-icon">
                  <TriangleAlert size={20} />
                </span>

                <PriorityBadge
                  priority={
                    alert.priority ||
                    "Emergency"
                  }
                />

              </div>

              <h3>
                {alert.title ||
                  "Emergency Maintenance"}
              </h3>

              <p>
                {alert.description ||
                  "Immediate attention required."}
              </p>

              <div className="mnt-emergency-meta">

                <span>
                  Room{" "}
                  {alert.roomNumber ||
                    "—"}
                </span>

                <span>
                  {formatDateTime(
                    alert.createdAt
                  )}
                </span>

              </div>

              <button
                className="mnt-danger-btn"
                onClick={() =>
                  acknowledgeEmergency(
                    alert.id
                  )
                }
              >
                Acknowledge Emergency
              </button>

            </div>

          ))}

        </div>
      )}

    </div>
  );
};

/* =========================================================
   TEAM PANEL
========================================================= */

const TeamPanel = ({
  team,
  requests,
  getInitials,
  addTeamMember,
  updateTeamStatus,
}) => {
  const [draft, setDraft] = useState({ name: "", role: "Maintenance Technician", email: "", phone: "", status: "Available" });
  const submitMember = async (event) => {
    event.preventDefault();
    if (!draft.name.trim()) return;
    const saved = await addTeamMember({ ...draft, name: draft.name.trim() });
    if (saved) setDraft({ name: "", role: "Maintenance Technician", email: "", phone: "", status: "Available" });
  };

  const available = team.filter(
    (member) =>
      [
        "online",
        "available",
        "active",
      ].includes(
        normalizeValue(member.status)
      )
  ).length;

  const assignedRequests =
    requests.filter(
      (request) => request.assignedTo
    ).length;

  return (
    <div>
      <form className="mnt-form" onSubmit={submitMember}>
        <input aria-label="Team member name" placeholder="Team member name" value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} required />
        <input aria-label="Team member role" placeholder="Role / trade" value={draft.role} onChange={(event) => setDraft((current) => ({ ...current, role: event.target.value }))} />
        <input aria-label="Team member email" type="email" placeholder="Email" value={draft.email} onChange={(event) => setDraft((current) => ({ ...current, email: event.target.value }))} />
        <input aria-label="Team member phone" type="tel" placeholder="Phone" value={draft.phone} onChange={(event) => setDraft((current) => ({ ...current, phone: event.target.value }))} />
        <select aria-label="Team member availability" value={draft.status} onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value }))}>
          {["Available", "Busy", "Off duty"].map((status) => <option key={status}>{status}</option>)}
        </select>
        <button type="submit">Add Team Member</button>
      </form>

      <div className="mnt-team-summary">

        <div>
          <strong>
            {team.length}
          </strong>

          <span>
            Total Team
          </span>
        </div>

        <div>
          <strong>
            {available}
          </strong>

          <span>
            Available
          </span>
        </div>

        <div>
          <strong>
            {assignedRequests}
          </strong>

          <span>
            Assigned Requests
          </span>
        </div>

      </div>

      <div className="mnt-team-grid">

        {team.length === 0 ? (
          <EmptyState
            title="No team members"
            text="Maintenance team members will appear here when added to Firestore."
          />
        ) : (
          team.map((member) => {
            const currentStatus = member.status || "Available";

            const memberRequests =
              requests.filter(
                (request) =>
                  request.assignedTo ===
                    member.name &&
                  ![
                    "Resolved",
                    "Cancelled",
                  ].includes(
                    request.status
                  )
              ).length;

            return (
              <div
                className="mnt-team-card"
                key={member.id}
              >

                <div className="mnt-team-avatar">
                  {getInitials(
                    member.name ||
                      "Team Member"
                  )}
                </div>

                <div className="mnt-team-info">

                  <h3>
                    {member.name ||
                      "Team Member"}
                  </h3>

                  <span>
                    {member.role ||
                      "Maintenance Technician"}
                  </span>

                  <small>
                    {[member.email, member.phone].filter(Boolean).join(" · ") || "No contact details"}
                  </small>

                </div>

                <select
                  aria-label={`Availability for ${member.name || "team member"}`}
                  value={currentStatus}
                  onChange={(event) => updateTeamStatus(member.id, event.target.value)}
                >
                  {!["Available", "Busy", "Off duty", "Online", "Active", "Offline"].includes(currentStatus) && <option value={currentStatus}>{currentStatus}</option>}
                  {["Available", "Busy", "Off duty", "Online", "Active", "Offline"].map((status) => <option key={status}>{status}</option>)}
                </select>

                <div className="mnt-team-workload">

                  <span>
                    Active requests
                  </span>

                  <strong>
                    {memberRequests}
                  </strong>

                </div>

              </div>
            );
          })
        )}

      </div>

    </div>
  );
};

/* =========================================================
   PRIORITY BADGE
========================================================= */

const PriorityBadge = ({
  priority,
}) => {

  const value =
    priority || "Normal";

  return (
    <span
      className={`mnt-priority ${normalizeValue(
        value
      )}`}
    >
      {value}
    </span>
  );
};

/* =========================================================
   STATUS BADGE
========================================================= */

const StatusBadge = ({
  status,
}) => {

  const value =
    status || "Unknown";

  return (
    <span
      className={`mnt-status ${normalizeValue(
        value
      )}`}
    >
      {value}
    </span>
  );
};

/* =========================================================
   HEALTH ITEM
========================================================= */

const HealthItem = ({
  label,
  value,
  status,
}) => (
  <div className="mnt-health-item">

    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>

    <small
      className={
        status === "Attention"
          ? "attention"
          : "normal"
      }
    >
      {status}
    </small>

  </div>
);

/* =========================================================
   EMPTY STATE
========================================================= */

const EmptyState = ({
  title,
  text,
}) => (
  <div className="mnt-empty">

    <div className="mnt-empty-icon">
      <CircleCheck size={22} />
    </div>

    <h3>{title}</h3>

    <p>{text}</p>

  </div>
);

/* =========================================================
   UTILITY FUNCTIONS
========================================================= */

const normalizeValue = (
  value = ""
) =>
  String(value)
    .toLowerCase()
    .replace(/\s+/g, "");

const getSafeDate = (value) => {
  if (!value) return null;

  if (value?.toDate) {
    return value.toDate();
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? null
    : date;
};

const getEquipmentIcon = (
  category = ""
) => {

  const value =
    String(category).toLowerCase();

  if (value.includes("hvac"))
    return <Snowflake size={20} />;

  if (value.includes("electrical"))
    return <Zap size={20} />;

  if (value.includes("plumbing"))
    return <Droplets size={20} />;

  if (value.includes("elevator"))
    return <ArrowUpDown size={20} />;

  if (value.includes("generator"))
    return <Cog size={20} />;

  return <Wrench size={20} />;
};

export default Maintaindash;