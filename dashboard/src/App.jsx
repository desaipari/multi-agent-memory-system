import { useEffect, useMemo, useState } from "react"
import "./App.css"
import { memoryApi } from "./api"

import ConflictLog from "./components/ConflictLog"
import AgentTrustPanel from "./components/AgentTrustPanel"
import ActionGateLog from "./components/ActionGateLog"
import AuditLog from "./components/AuditLog"
import SystemHealth from "./components/SystemHealth"

import InputPanel from "./components/InputPanel"
import ConfidenceTimeline from "./components/ConfidenceTimeline"

const fallbackFacts = [
  {
    id: 1,
    incident: "INC0000001",
    type: "priority",
    value: "2-High",
    agent: "Intake Agent",
    confidence: 88,
    status: "Active",
    updated: "10:24 AM",
  },
  {
    id: 2,
    incident: "INC0000001",
    type: "state",
    value: "New",
    agent: "Intake Agent",
    confidence: 90,
    status: "Active",
    updated: "10:20 AM",
  },
  {
    id: 3,
    incident: "INC0000045",
    type: "state",
    value: "Resolved",
    agent: "Delivery Agent",
    confidence: 78,
    status: "Active",
    updated: "10:18 AM",
  },
  {
    id: 4,
    incident: "INC0000001",
    type: "priority",
    value: "3-Medium",
    agent: "Billing/Ops Agent",
    confidence: 61,
    status: "Contested",
    updated: "10:15 AM",
  },
  {
    id: 5,
    incident: "INC0000072",
    type: "assignment_group",
    value: "Network Team",
    agent: "Coordinator Agent",
    confidence: 85,
    status: "Active",
    updated: "10:10 AM",
  },
  {
    id: 6,
    incident: "INC0000045",
    type: "state",
    value: "Reopened",
    agent: "Billing/Ops Agent",
    confidence: 72,
    status: "Contested",
    updated: "10:05 AM",
  },
]

const fallbackActivities = [
  "Intake Agent added a priority fact for INC0000001",
  "Billing/Ops Agent submitted a conflicting value",
  "Delivery Agent confirmed the state of INC0000045",
  "Coordinator Agent updated an assignment group",
]

function formatAgentName(agentId) {
  if (!agentId) return "Unknown Agent"

  const names = {
    intake: "Intake Agent",
    intake_agent: "Intake Agent",
    delivery_agent: "Delivery Agent",
    billing_agent: "Billing Agent",
    billing_ops_agent: "Billing/Ops Agent",
    coordinator_agent: "Coordinator Agent",
    agent_1: "Agent 1",
  }

  return (
    names[agentId] ||
    agentId
      .split("_")
      .map(
        (word) =>
          word.charAt(0).toUpperCase() + word.slice(1)
      )
      .join(" ")
  )
}

function formatTime(timestamp) {
  if (!timestamp) return "-"

  const date = new Date(timestamp)

  if (Number.isNaN(date.getTime())) {
    return timestamp
  }

  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })
}

function App() {
  const [activeView, setActiveView] = useState("overview")
  const [refreshTrigger, setRefreshTrigger] = useState(0)

  const [incidentFilter, setIncidentFilter] = useState("All")
  const [agentFilter, setAgentFilter] = useState("All")
  const [factTypeFilter, setFactTypeFilter] = useState("All")
  const [statusFilter, setStatusFilter] = useState("All")
  const [searchText, setSearchText] = useState("")
  const [factsPage, setFactsPage] = useState(1)

  const [showInput, setShowInput] = useState(false)
  const [message, setMessage] = useState("")
  const [history, setHistory] = useState([])

  const [liveFacts, setLiveFacts] = useState([])
  const [recentActivities, setRecentActivities] = useState([])
  const [backendOnline, setBackendOnline] = useState(false)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] =
    useState("Not connected")

  const loadBackendData = async () => {
    try {
      setLoading(true)

      const health = await memoryApi.checkHealth()

      setBackendOnline(
        health.status === "running" ||
          health.status === "ok" ||
          health.status === "healthy"
      )

      const data = await memoryApi.getAllFacts()
      setLiveFacts(data.facts || [])

      try {
        const auditData = await memoryApi.getAuditLog({ limit: 6 })
        setRecentActivities(
          auditData.audit_logs || auditData.logs || auditData.audit || []
        )
      } catch (auditError) {
        console.error("Recent activity fetch failed:", auditError)
        setRecentActivities([])
      }

      setLastUpdated(
        new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })
      )
    } catch (error) {
      console.error("Backend connection failed:", error)

      setBackendOnline(false)
    } finally {
      setLoading(false)
    }
  }

  const refreshAll = async () => {
    await loadBackendData()

    setRefreshTrigger(
      (previous) => previous + 1
    )
  }

  useEffect(() => {
    loadBackendData()
  }, [])

  const transformedLiveFacts = useMemo(() => liveFacts.map(
    (fact, index) => ({
      id: fact.fact_id || index,
      incident: fact.entity || "Unknown",
      type: fact.fact_type || "Unknown",
      value: fact.value || "-",
      agent: formatAgentName(fact.agent_id),

      confidence: Math.round(
        Number(fact.confidence || 0) * 100
      ),

      status:
        fact.status?.toLowerCase() === "contested"
          ? "Contested"
          : fact.status
            ? fact.status.charAt(0).toUpperCase() +
              fact.status.slice(1)
            : "Active",

      updated: formatTime(fact.timestamp),
    })
  ), [liveFacts])

 const facts =
  backendOnline
    ? transformedLiveFacts
    : fallbackFacts

  const filteredFacts = useMemo(() => facts.filter((fact) => {
    const incidentMatches =
      incidentFilter === "All" ||
      fact.incident === incidentFilter

    const agentMatches =
      agentFilter === "All" ||
      fact.agent === agentFilter

    const factTypeMatches =
      factTypeFilter === "All" ||
      fact.type === factTypeFilter

    const statusMatches =
      statusFilter === "All" ||
      fact.status === statusFilter

    const searchMatches =
      !searchText.trim() ||
      fact.incident
        .toLowerCase()
        .includes(
          searchText.toLowerCase()
        )

    return (
      incidentMatches &&
      agentMatches &&
      factTypeMatches &&
      statusMatches &&
      searchMatches
    )
  }), [facts, incidentFilter, agentFilter, factTypeFilter, statusFilter, searchText])

  const FACTS_PER_PAGE = 10
  const totalFactsPages = Math.max(1, Math.ceil(filteredFacts.length / FACTS_PER_PAGE))
  const currentFactsPage = Math.min(factsPage, totalFactsPages)
  const paginatedFacts = filteredFacts.slice(
    (currentFactsPage - 1) * FACTS_PER_PAGE,
    currentFactsPage * FACTS_PER_PAGE
  )

  useEffect(() => {
    setFactsPage(1)
  }, [incidentFilter, agentFilter, factTypeFilter, statusFilter, searchText])

  const summary = useMemo(() => {
  const totalFacts = facts.length

  const activeFacts = facts.filter(
    (fact) =>
      fact.status.toLowerCase() === "active"
  ).length

  const contestedFacts = facts.filter(
    (fact) =>
      fact.status.toLowerCase() === "contested"
  ).length

  const averageConfidence =
    totalFacts > 0
      ? Math.round(
          facts.reduce(
            (sum, fact) =>
              sum + fact.confidence,
            0
          ) / totalFacts
        )
      : 0

  const incidentOptions = [
    ...new Set(
      facts.map(
        (fact) => fact.incident
      )
    ),
  ]

  const agentOptions = [
    ...new Set(
      facts.map(
        (fact) => fact.agent
      )
    ),
  ]

  const factTypeOptions = [
    ...new Set(
      facts.map(
        (fact) => fact.type
      )
    ),
  ]

  const statusOptions = [...new Set(facts.map((fact) => fact.status))]
  return { totalFacts, activeFacts, contestedFacts, averageConfidence, incidentOptions, agentOptions, factTypeOptions, statusOptions }
  }, [facts])
  const { totalFacts, activeFacts, contestedFacts, averageConfidence, incidentOptions, agentOptions, factTypeOptions, statusOptions } = summary

  const contributionColors = {
    "Intake Agent": "#2f6fed",
    "Delivery Agent": "#2bb3a3",
    "Billing/Ops Agent": "#ef8a0c",
    "Coordinator Agent": "#7b4ce2",
  }

  const agentContribution = useMemo(() => facts.reduce((result, fact) => {
    const agent =
      fact.agent === "Billing Agent" ? "Billing/Ops Agent" : fact.agent
    result[agent] = (result[agent] || 0) + 1
    return result
  }, {}), [facts])

  const agentContributionItems = Object.entries(agentContribution)
    .map(([agent, count]) => ({
      agent,
      count,
      percentage:
        totalFacts > 0 ? Math.round((count / totalFacts) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count)

  const donutGradient = (() => {
    if (totalFacts === 0) {
      return "conic-gradient(#e5e7eb 0deg 360deg)"
    }

    let currentAngle = 0
    const segments = agentContributionItems.map((item) => {
      const startAngle = currentAngle
      currentAngle += (item.count / totalFacts) * 360
      return `${
        contributionColors[item.agent] || "#94a3b8"
      } ${startAngle}deg ${currentAngle}deg`
    })

    return `conic-gradient(${segments.join(", ")})`
  })()

  const formatActivity = (activity) => {
    const agent = formatAgentName(
      activity.agent_id || activity.agent || activity.source_agent
    )
    const eventType =
      activity.event_type || activity.action || activity.event || "activity"
    const entity =
      activity.entity || activity.incident_id || activity.incident || ""
    const factType = activity.fact_type || activity.field || ""

    const readableEvent = String(eventType)
      .replaceAll("_", " ")
      .replace(/\b\w/g, (character) => character.toUpperCase())

    return {
      text: [
        agent,
        readableEvent,
        factType ? `(${factType})` : "",
        entity ? `for ${entity}` : "",
      ]
        .filter(Boolean)
        .join(" "),
      time: formatTime(
        activity.timestamp || activity.created_at || activity.event_time
      ),
    }
  }

  const activityItems =
    backendOnline && recentActivities.length > 0
      ? recentActivities.slice(0, 6).map(formatActivity)
      : fallbackActivities.map((activity, index) => ({
          text: activity,
          time: `${10 + index}:2${index} AM`,
        }))

  const sendMessage = () => {
    if (!message.trim()) return

    setHistory((previous) => [
      ...previous,
      {
        id: Date.now(),
        text: message,
      },
    ])

    setMessage("")
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            M
          </div>

          <div>
            <h2>MemSync</h2>
            <span>
              IT Incident System
            </span>
          </div>
        </div>

        <nav className="navigation">
          <button
            className={`nav-item ${
              activeView === "overview"
                ? "active"
                : ""
            }`}
            onClick={() =>
              setActiveView("overview")
            }
          >
            ▦ Memory State
          </button>

          <button
            className={`nav-item ${
              activeView === "timeline"
                ? "active"
                : ""
            }`}
            onClick={() =>
              setActiveView("timeline")
            }
          >
            ↗ Confidence Timeline
          </button>



          <button
            className={`nav-item ${
              activeView === "conflicts"
                ? "active"
                : ""
            }`}
            onClick={() =>
              setActiveView("conflicts")
            }
          >
            ⚠ Conflicts
          </button>

          <button
            className={`nav-item ${
              activeView === "agents"
                ? "active"
                : ""
            }`}
            onClick={() =>
              setActiveView("agents")
            }
          >
            ♙ Agent Trust
          </button>

          <button
            className={`nav-item ${
              activeView === "gates"
                ? "active"
                : ""
            }`}
            onClick={() =>
              setActiveView("gates")
            }
          >
            ▣ Action Gates
          </button>

          <button
            className={`nav-item ${
              activeView === "audit"
                ? "active"
                : ""
            }`}
            onClick={() =>
              setActiveView("audit")
            }
          >
            ⌁ Audit Trail
          </button>

          <button
            className={`nav-item ${
              activeView === "health"
                ? "active"
                : ""
            }`}
            onClick={() =>
              setActiveView("health")
            }
          >
            ◇ System Health
          </button>


        </nav>

        <div className="profile">
          <div className="avatar">
            S
          </div>

          <div>
            <strong>Sneha</strong>
            <span>Frontend</span>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <h1>
              MemSync
            </h1>

            <p>
              Confidence-aware memory,
              contradiction detection and
              conflict resolution
            </p>
          </div>

          <div className="topbar-actions">
            <span
              className={
                backendOnline
                  ? "online-status"
                  : "health-pending"
              }
            >
              ●{" "}
              {backendOnline
                ? "System Online"
                : "Backend Offline"}
            </span>

            <span className="updated-time">
              Last updated:{" "}
              {lastUpdated}
            </span>

            <button
              className="input-button"
              onClick={() =>
                setShowInput(true)
              }
            >
              + Upload / Input
            </button>

            <button
              className="refresh-button"
              onClick={refreshAll}
              title="Refresh dashboard"
            >
              ↻
            </button>
          </div>
        </header>

        <section className="dashboard-content">

          {activeView === "conflicts" && (
            <ConflictLog
              refreshTrigger={
                refreshTrigger
              }
              onResolved={
                refreshAll
              }
            />
          )}

          {activeView === "agents" && (
            <AgentTrustPanel
              refreshTrigger={
                refreshTrigger
              }
            />
          )}

          {activeView === "gates" && (
            <ActionGateLog
              refreshTrigger={
                refreshTrigger
              }
            />
          )}

          {activeView === "audit" && (
            <AuditLog
              refreshTrigger={
                refreshTrigger
              }
            />
          )}

          {activeView === "health" && (
            <SystemHealth />
          )}

          {activeView === "timeline" && (
            <ConfidenceTimeline refreshTrigger={refreshTrigger} />
          )}

          {activeView === "overview" && (
            <>
              <div className="stats-grid">

                <article className="stat-card blue">
                  <span>
                    Total Facts
                  </span>

                  <strong>
                    {totalFacts}
                  </strong>

                  <small>
                    {backendOnline
                      ? "Live backend data"
                      : "Static Week 1 demo"}
                  </small>
                </article>

                <article className="stat-card green">
                  <span>
                    Active Facts
                  </span>

                  <strong>
                    {activeFacts}
                  </strong>

                  <small>
                    {totalFacts > 0
                      ? `${Math.round(
                          (activeFacts /
                            totalFacts) *
                            100
                        )}% of stored facts`
                      : "No stored facts"}
                  </small>
                </article>

                <article className="stat-card orange">
                  <span>
                    Contested Facts
                  </span>

                  <strong>
                    {contestedFacts}
                  </strong>

                  <small>
                    Require conflict
                    handling
                  </small>
                </article>

                <article className="stat-card purple">
                  <span>
                    Average Confidence
                  </span>

                  <strong>
                    {averageConfidence}%
                  </strong>

                  <small>
                    Across all source
                    agents
                  </small>
                </article>
              </div>

              <div className="dashboard-grid">

                <div className="left-column">

                  <section className="panel filter-panel">

                    <label>
                      Search incident

                      <input
                        placeholder="Search by incident ID..."
                        value={
                          searchText
                        }
                        onChange={(
                          event
                        ) =>
                          setSearchText(
                            event.target
                              .value
                          )
                        }
                      />
                    </label>

                    <label>
                      Incident

                      <select
                        value={
                          incidentFilter
                        }
                        onChange={(
                          event
                        ) =>
                          setIncidentFilter(
                            event.target
                              .value
                          )
                        }
                      >
                        <option value="All">
                          All Incidents
                        </option>

                        {incidentOptions.map(
                          (
                            incident
                          ) => (
                            <option
                              key={
                                incident
                              }
                              value={
                                incident
                              }
                            >
                              {
                                incident
                              }
                            </option>
                          )
                        )}
                      </select>
                    </label>

                    <label>
                      Fact type

                      <select
                        value={
                          factTypeFilter
                        }
                        onChange={(
                          event
                        ) =>
                          setFactTypeFilter(
                            event.target
                              .value
                          )
                        }
                      >
                        <option value="All">
                          All Types
                        </option>

                        {factTypeOptions.map(
                          (type) => (
                            <option
                              key={
                                type
                              }
                              value={
                                type
                              }
                            >
                              {type}
                            </option>
                          )
                        )}
                      </select>
                    </label>

                    <label>
                      Source agent

                      <select
                        value={
                          agentFilter
                        }
                        onChange={(
                          event
                        ) =>
                          setAgentFilter(
                            event.target
                              .value
                          )
                        }
                      >
                        <option value="All">
                          All Agents
                        </option>

                        {agentOptions.map(
                          (agent) => (
                            <option
                              key={
                                agent
                              }
                              value={
                                agent
                              }
                            >
                              {agent}
                            </option>
                          )
                        )}
                      </select>
                    </label>

                    <label>
                      Status

                      <select
                        value={statusFilter}
                        onChange={(event) =>
                          setStatusFilter(event.target.value)
                        }
                      >
                        <option value="All">
                          All Statuses
                        </option>

                        {statusOptions.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                    </label>

                  </section>

                  <section className="panel">

                    <div className="panel-heading">
                      <div>
                        <h2>
                          Memory State
                        </h2>

                        <p>
                          {loading
                            ? "Loading memory data..."
                            : backendOnline
                              ? "Live facts stored by the memory service"
                              : "Showing fallback Week 1 data"}
                        </p>
                      </div>

                      <span className="conflict-alert">
                        ⚠{" "}
                        {contestedFacts}{" "}
                        conflicts
                        detected
                      </span>
                    </div>

                    <div className="table-wrapper">
                      <table>
                        <thead>
                          <tr>
                            <th>
                              Incident ID
                            </th>

                            <th>
                              Fact Type
                            </th>

                            <th>
                              Value
                            </th>

                            <th>
                              Source Agent
                            </th>

                            <th>
                              Confidence
                            </th>

                            <th>
                              Status
                            </th>

                            <th>
                              Updated
                            </th>
                          </tr>
                        </thead>

                        <tbody>
                          {filteredFacts.length ===
                          0 ? (
                            <tr>
                              <td colSpan="7">
                                No facts
                                found.
                              </td>
                            </tr>
                          ) : (
                            paginatedFacts.map(
                              (
                                fact
                              ) => (
                                <tr
                                  key={
                                    fact.id
                                  }
                                  className={
                                    fact.status ===
                                    "Contested"
                                      ? "contested-row"
                                      : ""
                                  }
                                >
                                  <td className="incident-id">
                                    {
                                      fact.incident
                                    }
                                  </td>

                                  <td>
                                    {
                                      fact.type
                                    }
                                  </td>

                                  <td>
                                    {
                                      fact.value
                                    }
                                  </td>

                                  <td>
                                    <span className="agent-badge">
                                      {
                                        fact.agent
                                      }
                                    </span>
                                  </td>

                                  <td>
                                    <div className="confidence">

                                      <span>
                                        {
                                          fact.confidence
                                        }
                                        %
                                      </span>

                                      <div className="confidence-track">

                                        <div
                                          className={`confidence-fill ${
                                            fact.confidence >=
                                            80
                                              ? "high"
                                              : fact.confidence >=
                                                  60
                                                ? "medium"
                                                : "low"
                                          }`}
                                          style={{
                                            width: `${fact.confidence}%`,
                                          }}
                                        />

                                      </div>
                                    </div>
                                  </td>

                                  <td>
                                    <span
                                      className={`status-badge ${fact.status.toLowerCase()}`}
                                    >
                                      {
                                        fact.status
                                      }
                                    </span>
                                  </td>

                                  <td>
                                    {
                                      fact.updated
                                    }
                                  </td>
                                </tr>
                              )
                            )
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", padding: "14px 20px", borderTop: "1px solid #e5e7eb" }}>
                      <span style={{ fontSize: "12px", color: "#6b7280" }}>
                        Showing {filteredFacts.length === 0 ? 0 : (currentFactsPage - 1) * FACTS_PER_PAGE + 1}–{Math.min(currentFactsPage * FACTS_PER_PAGE, filteredFacts.length)} of {filteredFacts.length} facts · 10 rows per page
                      </span>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <button type="button" disabled={currentFactsPage === 1} onClick={() => setFactsPage(currentFactsPage - 1)}>Previous</button>
                        <span style={{ fontSize: "12px", color: "#6b7280" }}>Page {currentFactsPage} of {totalFactsPages}</span>
                        <button type="button" disabled={currentFactsPage >= totalFactsPages} onClick={() => setFactsPage(currentFactsPage + 1)}>Next</button>
                      </div>
                    </div>

                  </section>

                  {activeView ===
                    "overview" && (
                    <section className="panel">

                      <div className="panel-heading">

                        <div>
                          <h2>
                            Review Queue
                          </h2>

                          <p>
                            Conflicts that
                            require human
                            attention
                          </p>
                        </div>

                        <span className="queue-count">
                          {
                            contestedFacts
                          }{" "}
                          pending
                        </span>

                      </div>

                      <div className="review-list">

                        {contestedFacts ===
                        0 ? (
                          <p>
                            No conflicts
                            currently require
                            review.
                          </p>
                        ) : (
                          <div className="review-item">

                            <div>
                              <strong>
                                Conflict
                                Review
                              </strong>

                              <p>
                                Review
                                contested
                                memory facts
                                from connected
                                agents
                              </p>
                            </div>

                            <span className="confidence-gap">
                              {
                                contestedFacts
                              }{" "}
                              pending
                            </span>

                            <button
                              onClick={() =>
                                setActiveView(
                                  "conflicts"
                                )
                              }
                            >
                              Review
                            </button>

                          </div>
                        )}

                      </div>

                    </section>
                  )}

                </div>

                <aside className="right-column">

                  <section className="panel side-panel">

                    <h2>
                      Recent Activity
                    </h2>

                    <div className="activity-list">

                      {activityItems.map((activity, index) => (
                        <div
                          className="activity-item"
                          key={`${activity.text}-${index}`}
                        >
                          <span
                            className={`activity-dot dot-${index % 4}`}
                          />

                          <div>
                            <p>{activity.text}</p>
                            <small>{activity.time}</small>
                          </div>
                        </div>
                      ))}

                    </div>

                  </section>

                  <section className="panel side-panel">

                    <h2>
                      Fact Contribution by Agent
                    </h2>

                    <p style={{
                      margin: "4px 0 16px",
                      fontSize: "12px",
                      color: "#7c8799"
                    }}>
                      Share of stored facts written by each agent
                    </p>

                    <div className="agent-overview">

                      <div
                        className="donut"
                        style={{ background: donutGradient }}
                        title={agentContributionItems
                          .map(
                            (item) =>
                              `${item.agent}: ${item.count} facts (${item.percentage}%)`
                          )
                          .join("\n")}
                      >
                        <div>
                          <strong>{totalFacts}</strong>
                          <span>Total Facts</span>
                        </div>
                      </div>

                      <ul style={{ flex: 1 }}>
                        {agentContributionItems.map((item) => (
                          <li
                            key={item.agent}
                            title={`${item.agent}: ${item.count} facts (${item.percentage}% of total)`}
                            style={{
                              display: "grid",
                              gridTemplateColumns: "12px 1fr auto",
                              alignItems: "center",
                              columnGap: "7px"
                            }}
                          >
                            <span
                              style={{
                                width: "9px",
                                height: "9px",
                                borderRadius: "50%",
                                backgroundColor:
                                  contributionColors[item.agent] || "#94a3b8"
                              }}
                            />
                            <span>{item.agent}</span>
                            <strong style={{ fontSize: "11px", whiteSpace: "nowrap" }}>
                              {item.count} · {item.percentage}%
                            </strong>
                          </li>
                        ))}
                      </ul>

                    </div>

                  </section>

                  <section className="panel side-panel">

                    <h2>
                      System Health
                    </h2>

                    <div className="health-list">

                      <p>
                        Dashboard{" "}
                        <span className="health-online">
                          ● Online
                        </span>
                      </p>

                      <p>
                        Memory Service{" "}
                        <span
                          className={
                            backendOnline
                              ? "health-online"
                              : "health-pending"
                          }
                        >
                          ●{" "}
                          {backendOnline
                            ? "Online"
                            : "Offline"}
                        </span>
                      </p>

                      <p>
                        Qdrant{" "}
                        <span
                          className={
                            backendOnline
                              ? "health-online"
                              : "health-pending"
                          }
                        >
                          ●{" "}
                          {backendOnline
                            ? "Running"
                            : "Unknown"}
                        </span>
                      </p>

                      <p>
                        Database{" "}
                        <span
                          className={
                            backendOnline
                              ? "health-online"
                              : "health-pending"
                          }
                        >
                          ●{" "}
                          {backendOnline
                            ? "Connected"
                            : "Unknown"}
                        </span>
                      </p>

                    </div>

                  </section>

                </aside>

              </div>
            </>
          )}
        </section>
      </main>

      {showInput && (
        <div className="drawer-overlay">

          <aside className="input-drawer">

            <div className="drawer-header">

              <div>
                <h2>
                  Upload or Add Incident
                </h2>

                <p>
                  Manual incident input
                </p>
              </div>

              <button
                className="close-button"
                onClick={() =>
                  setShowInput(false)
                }
              >
                ×
              </button>

            </div>
            <InputPanel onInputSent={refreshAll} />


          </aside>

        </div>
      )}
    </div>
  )
}

export default App