import React, { useEffect, useMemo, useRef, useState } from "react";
import { db } from "../firebase/firebase";
import {
  collection,
  onSnapshot,
  query,
  orderBy,
} from "firebase/firestore";
import { Bot, Send } from "lucide-react";
import "./Chatbot.css";

/*
|--------------------------------------------------------------------------
| FIRESTORE COLLECTIONS
|--------------------------------------------------------------------------
*/

const COLLECTIONS = {
  requests: "maintenanceRequests",
  equipment: "equipment",
  preventive: "preventiveMaintenance",
  team: "maintenanceTeam",
  emergencies: "emergencyAlerts",
};

/*
|--------------------------------------------------------------------------
| HELPER FUNCTIONS
|--------------------------------------------------------------------------
*/

const normalize = (value = "") =>
  String(value).toLowerCase().replace(/\s+/g, "");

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

  if (!date) return "Unknown date";

  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

/*
|--------------------------------------------------------------------------
| COMPONENT
|--------------------------------------------------------------------------
*/

const Chatbot = () => {
  const [messages, setMessages] = useState([
    {
      id: 1,
      sender: "bot",
      text:
        "Hello! I'm AuraStay Maintenance AI. I can analyze your maintenance requests, equipment, preventive maintenance, emergencies, and team workload.",
      timestamp: new Date(),
    },
  ]);

  const [inputMessage, setInputMessage] = useState("");
  const [isTyping, setIsTyping] = useState(false);

  const [requests, setRequests] = useState([]);
  const [equipment, setEquipment] = useState([]);
  const [preventive, setPreventive] = useState([]);
  const [team, setTeam] = useState([]);
  const [emergencies, setEmergencies] = useState([]);

  const messagesEndRef = useRef(null);

  /*
  |--------------------------------------------------------------------------
  | FIRESTORE REAL-TIME DATA
  |--------------------------------------------------------------------------
  */

  useEffect(() => {
    const unsubscribers = [];

    const listenToCollection = (
      collectionName,
      setter,
      orderField = "createdAt"
    ) => {
      try {
        const q = query(
          collection(db, collectionName),
          orderBy(orderField, "desc")
        );

        const unsubscribe = onSnapshot(
          q,
          (snapshot) => {
            const data = snapshot.docs.map((docItem) => ({
              id: docItem.id,
              ...docItem.data(),
            }));

            setter(data);
          },
          (error) => {
            console.log(
              `Ordered query failed for ${collectionName}`,
              error
            );

            /*
            |--------------------------------------------------------------------------
            | FALLBACK
            |--------------------------------------------------------------------------
            */

            const fallback = onSnapshot(
              collection(db, collectionName),
              (snapshot) => {
                const data = snapshot.docs.map((docItem) => ({
                  id: docItem.id,
                  ...docItem.data(),
                }));

                setter(data);
              }
            );

            unsubscribers.push(fallback);
          }
        );

        unsubscribers.push(unsubscribe);
      } catch (error) {
        console.error(error);
      }
    };

    listenToCollection(
      COLLECTIONS.requests,
      setRequests,
      "createdAt"
    );

    listenToCollection(
      COLLECTIONS.equipment,
      setEquipment,
      "name"
    );

    listenToCollection(
      COLLECTIONS.preventive,
      setPreventive,
      "dueDate"
    );

    listenToCollection(
      COLLECTIONS.team,
      setTeam,
      "name"
    );

    listenToCollection(
      COLLECTIONS.emergencies,
      setEmergencies,
      "createdAt"
    );

    return () => {
      unsubscribers.forEach((unsubscribe) => {
        if (typeof unsubscribe === "function") {
          unsubscribe();
        }
      });
    };
  }, []);

  /*
  |--------------------------------------------------------------------------
  | ANALYTICS
  |--------------------------------------------------------------------------
  */

  const analytics = useMemo(() => {
    const openRequests = requests.filter(
      (item) =>
        !["Resolved", "Cancelled"].includes(item.status)
    );

    const pendingRequests = requests.filter((item) =>
      ["Pending", "Acknowledged"].includes(item.status)
    );

    const inProgressRequests = requests.filter((item) =>
      ["Assigned", "In Progress", "Awaiting Parts"].includes(
        item.status
      )
    );

    const emergencyRequests = requests.filter(
      (item) =>
        normalize(item.priority) === "emergency" ||
        normalize(item.priority) === "critical"
    );

    const highPriorityRequests = requests.filter(
      (item) =>
        normalize(item.priority) === "high" ||
        normalize(item.priority) === "emergency" ||
        normalize(item.priority) === "critical"
    );

    const offlineEquipment = equipment.filter((item) =>
      ["offline", "down", "critical"].includes(
        normalize(item.status)
      )
    );

    const availableTechnicians = team.filter((member) =>
      ["online", "available", "active"].includes(
        normalize(member.status)
      )
    );

    const overduePreventive = preventive.filter((item) => {
      const dueDate = getDate(item.dueDate);

      if (!dueDate) return false;

      return (
        dueDate < new Date() &&
        normalize(item.status) !== "completed"
      );
    });

    const activeEmergencies = emergencies.filter(
      (item) =>
        !["Resolved", "Closed"].includes(item.status)
    );

    /*
    |--------------------------------------------------------------------------
    | TECHNICIAN WORKLOAD
    |--------------------------------------------------------------------------
    */

    const technicianWorkload = team.map((member) => {
      const assigned = requests.filter(
        (request) =>
          request.assignedTo === member.name &&
          !["Resolved", "Cancelled"].includes(
            request.status
          )
      );

      return {
        name: member.name || "Unknown",
        role: member.role || "Technician",
        status: member.status || "Unknown",
        activeRequests: assigned.length,
      };
    });

    return {
      totalRequests: requests.length,
      openRequests,
      pendingRequests,
      inProgressRequests,
      emergencyRequests,
      highPriorityRequests,
      offlineEquipment,
      availableTechnicians,
      overduePreventive,
      activeEmergencies,
      technicianWorkload,
    };
  }, [
    requests,
    equipment,
    preventive,
    team,
    emergencies,
  ]);

  /*
  |--------------------------------------------------------------------------
  | BUILD SYSTEM DATA FOR AI
  |--------------------------------------------------------------------------
  */

  const generateDataContext = () => {
    return `
AURASTAY HOTEL MAINTENANCE DATA

REQUEST SUMMARY
---------------
Total requests: ${analytics.totalRequests}
Open requests: ${analytics.openRequests.length}
Pending requests: ${analytics.pendingRequests.length}
In progress: ${analytics.inProgressRequests.length}
Emergency priority: ${analytics.emergencyRequests.length}
High priority: ${analytics.highPriorityRequests.length}

OPEN REQUESTS
-------------
${analytics.openRequests
  .slice(0, 30)
  .map(
    (request) => `
ID: ${request.id}
Title: ${request.title || request.requestType || "Maintenance Request"}
Guest: ${request.guestName || "Unknown"}
Room: ${request.roomNumber || "Unknown"}
Category: ${request.category || "General"}
Priority: ${request.priority || "Normal"}
Status: ${request.status || "Pending"}
Assigned: ${request.assignedTo || "Unassigned"}
Description: ${request.description || "No description"}
Created: ${formatDate(request.createdAt)}
`
  )
  .join("\n")}

EQUIPMENT
---------
Total equipment: ${equipment.length}
Offline equipment: ${analytics.offlineEquipment.length}

${equipment
  .slice(0, 30)
  .map(
    (item) => `
Name: ${item.name || "Unknown"}
Category: ${item.category || "General"}
Location: ${item.location || "Unknown"}
Status: ${item.status || "Unknown"}
Condition: ${item.condition || "Unknown"}
Last maintenance: ${formatDate(item.lastMaintenance)}
Next maintenance: ${formatDate(item.nextMaintenance)}
`
  )
  .join("\n")}

PREVENTIVE MAINTENANCE
----------------------
Total scheduled tasks: ${preventive.length}
Overdue tasks: ${analytics.overduePreventive.length}

${analytics.overduePreventive
  .slice(0, 30)
  .map(
    (item) => `
Task: ${item.title || "Maintenance Task"}
Location: ${item.location || "Hotel"}
Equipment: ${item.equipmentId || "General"}
Assigned: ${item.assignedTo || "Unassigned"}
Due date: ${formatDate(item.dueDate)}
Status: ${item.status || "Scheduled"}
`
  )
  .join("\n")}

MAINTENANCE TEAM
----------------
Total team members: ${team.length}
Available technicians: ${analytics.availableTechnicians.length}

${analytics.technicianWorkload
  .map(
    (member) => `
Name: ${member.name}
Role: ${member.role}
Status: ${member.status}
Active requests: ${member.activeRequests}
`
  )
  .join("\n")}

EMERGENCY ALERTS
----------------
Active emergencies: ${analytics.activeEmergencies.length}

${analytics.activeEmergencies
  .slice(0, 20)
  .map(
    (item) => `
Title: ${item.title || "Emergency"}
Room: ${item.roomNumber || "Unknown"}
Priority: ${item.priority || "Emergency"}
Status: ${item.status || "Active"}
Description: ${item.description || "No description"}
Created: ${formatDate(item.createdAt)}
`
  )
  .join("\n")}
`;
  };

  /*
  |--------------------------------------------------------------------------
  | LOCAL AI-STYLE RESPONSE ENGINE
  |--------------------------------------------------------------------------
  |
  | This works without an AI API.
  | Later you can connect Gemini/OpenAI to make it truly generative.
  |--------------------------------------------------------------------------
  */

  const generateLocalResponse = (question) => {
    const q = question.toLowerCase();

    /*
    |--------------------------------------------------------------------------
    | GENERAL SUMMARY
    |--------------------------------------------------------------------------
    */

    if (
      q.includes("summary") ||
      q.includes("overview") ||
      q.includes("situation") ||
      q.includes("status")
    ) {
      return `
### Maintenance Situation

**Requests**
- Total: ${analytics.totalRequests}
- Open: ${analytics.openRequests.length}
- Pending: ${analytics.pendingRequests.length}
- In progress: ${analytics.inProgressRequests.length}
- Emergency: ${analytics.emergencyRequests.length}

**Equipment**
- Total assets: ${equipment.length}
- Offline / critical: ${analytics.offlineEquipment.length}

**Preventive Maintenance**
- Scheduled tasks: ${preventive.length}
- Overdue: ${analytics.overduePreventive.length}

**Team**
- Team members: ${team.length}
- Available: ${analytics.availableTechnicians.length}

**Emergency Alerts**
- Active emergencies: ${analytics.activeEmergencies.length}

${
  analytics.emergencyRequests.length > 0
    ? "⚠️ Emergency requests require immediate attention."
    : "✓ No emergency-priority maintenance requests."
}
`;
    }

    /*
    |--------------------------------------------------------------------------
    | EMERGENCY
    |--------------------------------------------------------------------------
    */

    if (
      q.includes("emergency") ||
      q.includes("urgent") ||
      q.includes("critical")
    ) {
      if (analytics.activeEmergencies.length === 0) {
        return "✓ There are currently no active emergency alerts.";
      }

      return `
### 🚨 Active Emergencies

There are **${analytics.activeEmergencies.length} active emergency alerts**.

${analytics.activeEmergencies
  .slice(0, 10)
  .map(
    (item, index) => `
**${index + 1}. ${
      item.title || "Emergency Maintenance"
    }**
- Room: ${item.roomNumber || "Unknown"}
- Priority: ${item.priority || "Emergency"}
- Status: ${item.status || "Active"}
- Description: ${item.description || "No description"}
`
  )
  .join("\n")}

**Recommended action:** Acknowledge the emergency and assign an available technician immediately.
`;
    }

    /*
    |--------------------------------------------------------------------------
    | EQUIPMENT
    |--------------------------------------------------------------------------
    */

    if (
      q.includes("equipment") ||
      q.includes("machine") ||
      q.includes("offline")
    ) {
      if (analytics.offlineEquipment.length === 0) {
        return "✓ All registered equipment appears to be operational.";
      }

      return `
### Equipment Requiring Attention

There are **${analytics.offlineEquipment.length} equipment assets** that are offline, down, or critical.

${analytics.offlineEquipment
  .map(
    (item) => `
- **${item.name || "Equipment"}**
  - Category: ${item.category || "General"}
  - Location: ${item.location || "Unknown"}
  - Status: ${item.status || "Unknown"}
  - Condition: ${item.condition || "Unknown"}
`
  )
  .join("\n")}
`;
    }

    /*
    |--------------------------------------------------------------------------
    | PREVENTIVE
    |--------------------------------------------------------------------------
    */

    if (
      q.includes("preventive") ||
      q.includes("overdue") ||
      q.includes("maintenance schedule")
    ) {
      if (analytics.overduePreventive.length === 0) {
        return "✓ There are no overdue preventive maintenance tasks.";
      }

      return `
### Preventive Maintenance

There are **${analytics.overduePreventive.length} overdue tasks**.

${analytics.overduePreventive
  .map(
    (item) => `
- **${item.title || "Maintenance Task"}**
  - Location: ${item.location || "Hotel"}
  - Equipment: ${item.equipmentId || "General"}
  - Due: ${formatDate(item.dueDate)}
  - Assigned: ${item.assignedTo || "Unassigned"}
`
  )
  .join("\n")}

**Recommendation:** Prioritize overdue tasks for equipment that is critical to guest safety or hotel operations.
`;
    }

    /*
    |--------------------------------------------------------------------------
    | TECHNICIANS / TEAM
    |--------------------------------------------------------------------------
    */

    if (
      q.includes("technician") ||
      q.includes("team") ||
      q.includes("staff") ||
      q.includes("workload")
    ) {
      return `
### Maintenance Team

**Total team:** ${team.length}

**Available:** ${analytics.availableTechnicians.length}

${analytics.technicianWorkload
  .sort(
    (a, b) =>
      b.activeRequests - a.activeRequests
  )
  .map(
    (member) =>
      `- **${member.name}** — ${member.activeRequests} active requests — ${member.status}`
  )
  .join("\n")}

**Recommendation:** Avoid assigning additional requests to technicians who already have a high active workload.
`;
    }

    /*
    |--------------------------------------------------------------------------
    | HIGH PRIORITY
    |--------------------------------------------------------------------------
    */

    if (
      q.includes("high priority") ||
      q.includes("priority requests") ||
      q.includes("important requests")
    ) {
      if (analytics.highPriorityRequests.length === 0) {
        return "✓ There are currently no high-priority maintenance requests.";
      }

      return `
### High-Priority Requests

${analytics.highPriorityRequests
  .slice(0, 15)
  .map(
    (request, index) => `
**${index + 1}. ${
      request.title ||
      request.requestType ||
      "Maintenance Request"
    }**
- Room: ${request.roomNumber || "Unknown"}
- Guest: ${request.guestName || "Unknown"}
- Priority: ${request.priority || "High"}
- Status: ${request.status || "Pending"}
- Assigned: ${request.assignedTo || "Unassigned"}
`
  )
  .join("\n")}
`;
    }

    /*
    |--------------------------------------------------------------------------
    | UNASSIGNED
    |--------------------------------------------------------------------------
    */

    if (
      q.includes("unassigned") ||
      q.includes("not assigned") ||
      q.includes("without technician")
    ) {
      const unassigned = analytics.openRequests.filter(
        (item) => !item.assignedTo
      );

      if (unassigned.length === 0) {
        return "✓ All open maintenance requests currently have a technician assigned.";
      }

      return `
### Unassigned Requests

There are **${unassigned.length} open requests without a technician**.

${unassigned
  .slice(0, 15)
  .map(
    (item) =>
      `- ${item.title || "Maintenance Request"} — Room ${
        item.roomNumber || "Unknown"
      } — ${item.priority || "Normal"}`
  )
  .join("\n")}

**Recommendation:** Assign these requests to available technicians.
`;
    }

    /*
    |--------------------------------------------------------------------------
    | ROOM SEARCH
    |--------------------------------------------------------------------------
    */

    const roomMatch = q.match(
      /room\s*(\d+[a-z]?)/i
    );

    if (roomMatch) {
      const room = roomMatch[1];

      const roomRequests = requests.filter(
        (item) =>
          String(item.roomNumber || "").toLowerCase() ===
          room.toLowerCase()
      );

      if (roomRequests.length === 0) {
        return `I couldn't find maintenance requests for Room ${room}.`;
      }

      return `
### Room ${room}

Found **${roomRequests.length} maintenance request(s)**.

${roomRequests
  .map(
    (item) => `
- **${item.title || "Maintenance Request"}**
- Status: ${item.status || "Pending"}
- Priority: ${item.priority || "Normal"}
- Assigned: ${item.assignedTo || "Unassigned"}
- Created: ${formatDate(item.createdAt)}
`
  )
  .join("\n")}
`;
    }

    /*
    |--------------------------------------------------------------------------
    | REQUESTS
    |--------------------------------------------------------------------------
    */

    if (
      q.includes("request") ||
      q.includes("complaint")
    ) {
      return `
### Maintenance Requests

There are currently **${analytics.openRequests.length} open requests**.

- Pending: ${analytics.pendingRequests.length}
- In progress: ${analytics.inProgressRequests.length}
- High priority: ${analytics.highPriorityRequests.length}
- Emergency: ${analytics.emergencyRequests.length}
- Unassigned: ${
        analytics.openRequests.filter(
          (item) => !item.assignedTo
        ).length
      }

You can ask me:
- "Show emergency requests"
- "Which requests are unassigned?"
- "Show high priority requests"
- "What is happening in room 205?"
`;
    }

    /*
    |--------------------------------------------------------------------------
    | RECOMMENDATION
    |--------------------------------------------------------------------------
    */

    if (
      q.includes("what should") ||
      q.includes("recommend") ||
      q.includes("what do i") ||
      q.includes("what to do") ||
      q.includes("priority")
    ) {
      const recommendations = [];

      if (analytics.activeEmergencies.length > 0) {
        recommendations.push(
          "1. Handle active emergency alerts immediately."
        );
      }

      if (analytics.emergencyRequests.length > 0) {
        recommendations.push(
          "2. Assign emergency-priority requests to available technicians."
        );
      }

      if (analytics.overduePreventive.length > 0) {
        recommendations.push(
          "3. Review overdue preventive maintenance tasks."
        );
      }

      if (analytics.offlineEquipment.length > 0) {
        recommendations.push(
          "4. Inspect offline or critical equipment."
        );
      }

      const unassigned = analytics.openRequests.filter(
        (item) => !item.assignedTo
      );

      if (unassigned.length > 0) {
        recommendations.push(
          "5. Assign unassigned maintenance requests."
        );
      }

      if (recommendations.length === 0) {
        return `
### ✓ Operations Look Healthy

There are no major maintenance issues requiring immediate escalation.

Continue monitoring:
- Incoming requests
- Equipment status
- Preventive maintenance
- Technician workload
`;
      }

      return `
### Recommended Actions

${recommendations.join("\n")}

These recommendations are based on the current Firestore maintenance data.
`;
    }

    /*
    |--------------------------------------------------------------------------
    | HELP
    |--------------------------------------------------------------------------
    */

    if (
      q.includes("help") ||
      q.includes("what can you do") ||
      q.includes("commands")
    ) {
      return `
### What I Can Analyze

You can ask me questions like:

**Requests**
- "How many open requests?"
- "Show high priority requests"
- "Which requests are unassigned?"

**Rooms**
- "What is happening in room 205?"

**Equipment**
- "Which equipment is offline?"
- "Show critical equipment"

**Preventive Maintenance**
- "What maintenance is overdue?"
- "Show preventive maintenance"

**Team**
- "Which technician has the most work?"
- "Who is available?"

**Emergencies**
- "Are there any emergencies?"
- "Show emergency alerts"

**Management**
- "Give me a maintenance summary"
- "What should I handle first?"
`;
    }

    return `
I can analyze your current hotel maintenance data, but I need a little more detail.

Try asking:

• "Give me a maintenance summary"
• "Show emergency requests"
• "Which equipment is offline?"
• "What preventive maintenance is overdue?"
• "Which technician has the most work?"
• "Which requests are unassigned?"
• "What is happening in room 205?"
• "What should I handle first?"
`;
  };

  /*
  |--------------------------------------------------------------------------
  | SEND MESSAGE
  |--------------------------------------------------------------------------
  */

  const handleSendMessage = async (messageOverride = null) => {
    const messageText =
      messageOverride || inputMessage;

    if (!messageText.trim() || isTyping) return;

    const userMessage = {
      id: Date.now(),
      sender: "user",
      text: messageText,
      timestamp: new Date(),
    };

    setMessages((previous) => [
      ...previous,
      userMessage,
    ]);

    setInputMessage("");
    setIsTyping(true);

    /*
    |--------------------------------------------------------------------------
    | SIMULATE AI PROCESSING
    |--------------------------------------------------------------------------
    */

    setTimeout(() => {
      const response = generateLocalResponse(
        messageText
      );

      const botMessage = {
        id: Date.now() + 1,
        sender: "bot",
        text: response,
        timestamp: new Date(),
      };

      setMessages((previous) => [
        ...previous,
        botMessage,
      ]);

      setIsTyping(false);
    }, 500);
  };

  /*
  |--------------------------------------------------------------------------
  | ENTER KEY
  |--------------------------------------------------------------------------
  */

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSendMessage();
    }
  };

  /*
  |--------------------------------------------------------------------------
  | SCROLL
  |--------------------------------------------------------------------------
  */

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
    });
  }, [messages, isTyping]);

  /*
  |--------------------------------------------------------------------------
  | QUICK QUESTIONS
  |--------------------------------------------------------------------------
  */

  const quickQuestions = [
    "Give me a maintenance summary",
    "Show emergency requests",
    "Which equipment is offline?",
    "What maintenance is overdue?",
    "Which technician has the most work?",
    "Which requests are unassigned?",
  ];

  /*
  |--------------------------------------------------------------------------
  | FORMAT BOT MESSAGE
  |--------------------------------------------------------------------------
  */

  const formatMessage = (text) => {
    const lines = text.split("\n");

    return lines.map((line, index) => {
      let formatted = line;

      formatted = formatted.replace(
        /\*\*(.*?)\*\*/g,
        "<strong>$1</strong>"
      );

      if (formatted.startsWith("###")) {
        return (
          <h4
            key={index}
            dangerouslySetInnerHTML={{
              __html: formatted.replace(
                /^###\s*/,
                ""
              ),
            }}
          />
        );
      }

      if (formatted.startsWith("- ")) {
        return (
          <div
            key={index}
            className="chat-list-item"
            dangerouslySetInnerHTML={{
              __html: `• ${formatted.substring(2)}`,
            }}
          />
        );
      }

      if (/^\d+\./.test(formatted)) {
        return (
          <div
            key={index}
            className="chat-list-item"
            dangerouslySetInnerHTML={{
              __html: formatted,
            }}
          />
        );
      }

      if (!formatted.trim()) {
        return <div key={index} className="chat-space" />;
      }

      return (
        <div
          key={index}
          dangerouslySetInnerHTML={{
            __html: formatted,
          }}
        />
      );
    });
  };

  /*
  |--------------------------------------------------------------------------
  | RENDER
  |--------------------------------------------------------------------------
  */

  return (
    <div className="admin-chatbot">

      <div className="admin-chatbot-container">

        {/* HEADER */}

        <div className="admin-chatbot-header">

          <div className="admin-bot-avatar">
            <Bot size={24} />
          </div>

          <div className="admin-bot-info">
            <h2>AuraStay AI</h2>

            <div className="admin-bot-status">
              <span></span>
              Maintenance Intelligence Assistant
            </div>
          </div>

          <div className="admin-ai-badge">
            AI
          </div>

        </div>

        {/* DATA STATUS */}

        <div className="ai-data-bar">

          <div>
            <strong>
              {analytics.openRequests.length}
            </strong>
            <span>Open Requests</span>
          </div>

          <div>
            <strong>
              {analytics.emergencyRequests.length}
            </strong>
            <span>Emergency</span>
          </div>

          <div>
            <strong>
              {analytics.offlineEquipment.length}
            </strong>
            <span>Offline Equipment</span>
          </div>

          <div>
            <strong>
              {analytics.overduePreventive.length}
            </strong>
            <span>Overdue</span>
          </div>

        </div>

        {/* MESSAGES */}

        <div className="admin-chat-messages">

          {messages.map((message) => (

            <div
              key={message.id}
              className={`admin-message-row ${message.sender}`}
            >

              {message.sender === "bot" && (
                <div className="small-bot-avatar">
                  <Bot size={16} />
                </div>
              )}

              <div className="admin-message-content">

                <div className="admin-message-bubble">

                  {message.sender === "bot"
                    ? formatMessage(message.text)
                    : <p>{message.text}</p>
                  }

                </div>

                <span className="admin-message-time">
                  {message.timestamp.toLocaleTimeString(
                    [],
                    {
                      hour: "2-digit",
                      minute: "2-digit",
                    }
                  )}
                </span>

              </div>

            </div>

          ))}

          {isTyping && (
            <div className="admin-message-row bot">

              <div className="small-bot-avatar">
                <Bot size={16} />
              </div>

              <div className="admin-message-bubble typing">

                <span></span>
                <span></span>
                <span></span>

              </div>

            </div>
          )}

          <div ref={messagesEndRef} />

        </div>

        {/* QUICK QUESTIONS */}

        <div className="admin-quick-section">

          <span>Suggested questions</span>

          <div className="admin-quick-buttons">

            {quickQuestions.map(
              (question) => (

                <button
                  key={question}
                  onClick={() =>
                    handleSendMessage(question)
                  }
                >
                  {question}
                </button>

              )
            )}

          </div>

        </div>

        {/* INPUT */}

        <div className="admin-chat-input-area">

          <textarea
            value={inputMessage}
            onChange={(event) =>
              setInputMessage(
                event.target.value
              )
            }
            onKeyDown={handleKeyDown}
            placeholder="Ask about maintenance operations..."
            rows="1"
          />

          <button
            className="admin-send-button"
            onClick={() =>
              handleSendMessage()
            }
            disabled={
              !inputMessage.trim() ||
              isTyping
            }
            aria-label="Send"
          >
            <Send size={18} />
          </button>

        </div>

        <div className="admin-ai-footer">
          AI assistant uses live Firestore maintenance data
        </div>

      </div>

    </div>
  );
};

export default Chatbot;