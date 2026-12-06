
import { useCallback, useEffect, useState } from "react"
import { memoryApi } from "../api"

const AGENT_COLORS = {
  intake_agent: "#7c3aed",
  billing_agent: "#dc2626",
  delivery_agent: "#2563eb",
  coordinator_agent: "#059669",
}

const AGENT_NAMES = {
  intake_agent: "Intake Agent",
  billing_agent: "Billing Agent",
  delivery_agent: "Delivery Agent",
  coordinator_agent: "Coordinator Agent",
}

const AGENT_ALIASES = {
  intake: "intake_agent",
  intake_agent: "intake_agent",
  billing: "billing_agent",
  billing_agent: "billing_agent",
  delivery: "delivery_agent",
  delivery_agent: "delivery_agent",
  coordinator: "coordinator_agent",
  coordinator_agent: "coordinator_agent",
}

const DISPLAY_AGENTS = [
  "intake_agent",
  "billing_agent",
  "delivery_agent",
]

function canonicalAgentId(id) {
  return AGENT_ALIASES[id] || id
}

function formatAgentName(id) {
  return (
    AGENT_NAMES[id] ||
    String(id || "Unknown Agent")
      .split("_")
      .map(word =>
        word.charAt(0).toUpperCase() + word.slice(1)
      )
      .join(" ")
  )
}

function formatTrust(score) {
  if (score === null || score === undefined) {
    return null
  }

  const value = Number(score)

  if (!Number.isFinite(value)) {
    return null
  }

  const percent = value <= 1 ? value * 100 : value

  return Math.max(0, Math.min(100, Math.round(percent)))
}

function safeCount(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

function prepareAgents(receivedAgents) {
  const groups = new Map()

  receivedAgents.forEach(agent => {
    const id = canonicalAgentId(agent.agent_id)

    if (!groups.has(id)) {
      groups.set(id, [])
    }

    groups.get(id).push(agent)
  })

  return DISPLAY_AGENTS.map(id => {
    const records = groups.get(id) || []

    // Prefer the canonical ID if it exists.
    // Never add or average trust scores across aliases.
    const primary =
      records.find(record => record.agent_id === id) ||
      records[0]

    if (!primary) {
      return {
        agent_id: id,
        trust_score: null,
        total_writes: 0,
        correct_writes: 0,
        overturned_writes: 0,
        aliases: [],
      }
    }

    return {
      ...primary,
      agent_id: id,
      aliases: records.map(record => record.agent_id),
    }
  })
}

function Stat({ value, label, description }) {
  return (
    <div
      style={{
        padding: "13px",
        background: "#ffffff",
        border: "1px solid #e5e7eb",
        borderRadius: "8px",
      }}
    >
      <strong
        style={{
          display: "block",
          fontSize: "22px",
          color: "#111827",
          marginBottom: "5px",
        }}
      >
        {value}
      </strong>

      <span
        style={{
          display: "block",
          fontSize: "12px",
          fontWeight: 600,
          color: "#374151",
        }}
      >
        {label}
      </span>

      {description && (
        <small
          style={{
            display: "block",
            marginTop: "5px",
            lineHeight: "1.5",
            color: "#6b7280",
          }}
        >
          {description}
        </small>
      )}
    </div>
  )
}

export default function AgentTrustPanel({
  refreshTrigger = 0,
}) {
  const [agents, setAgents] = useState([])
  const [conflicts, setConflicts] = useState([])
  const [actionLogs, setActionLogs] = useState([])

  const [loading, setLoading] = useState(true)
  const [agentError, setAgentError] = useState(false)
  const [conflictError, setConflictError] = useState(false)
  const [actionError, setActionError] = useState(false)

  const fetchData = useCallback(async () => {
    const [agentResult, conflictResult, actionResult] =
      await Promise.allSettled([
        memoryApi.getAgents(),
        memoryApi.getConflicts(),
        memoryApi.getActionGateLog(),
      ])

    if (agentResult.status === "fulfilled") {
      const records = agentResult.value?.agents

      if (Array.isArray(records)) {
        setAgents(prepareAgents(records))
        setAgentError(false)
      } else {
        setAgentError(true)
      }
    } else {
      console.error(
        "Unable to load agent data:",
        agentResult.reason
      )
      setAgentError(true)
    }

    if (conflictResult.status === "fulfilled") {
      const records = conflictResult.value?.conflicts

      if (Array.isArray(records)) {
        setConflicts(records)
        setConflictError(false)
      } else {
        setConflictError(true)
      }
    } else {
      console.error(
        "Unable to load conflicts:",
        conflictResult.reason
      )
      setConflictError(true)
    }

    if (actionResult.status === "fulfilled") {
      const records = actionResult.value?.logs

      if (Array.isArray(records)) {
        setActionLogs(records)
        setActionError(false)
      } else {
        setActionError(true)
      }
    } else {
      console.error(
        "Unable to load action-gate logs:",
        actionResult.reason
      )
      setActionError(true)
    }

    setLoading(false)
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData, refreshTrigger])

  useEffect(() => {
    const interval = setInterval(fetchData, 5000)

    return () => clearInterval(interval)
  }, [fetchData])

  // These are system-wide conflict statistics.
  // They are NOT attributed to the Coordinator personally.
  const pendingReviews = conflicts.filter(
    conflict => conflict.status === "flagged"
  ).length

  const humanResolved = conflicts.filter(
    conflict => conflict.status === "human_resolved"
  ).length

  const autoResolved = conflicts.filter(
    conflict => conflict.status === "auto_resolved"
  ).length

  const resolvedConflicts = humanResolved + autoResolved

  // The existing ActionGateLog component displays
  // every record in data.logs as a blocked action.
  const blockedActions = actionLogs.length

  if (loading) {
    return (
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Agent Trust Scoreboard</h2>
            <p>Loading agent and governance data...</p>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Agent Trust Scoreboard</h2>
          <p>
            Contextual trust and agent write statistics,
            alongside system-wide governance activity.
          </p>
        </div>

        <button
          className="refresh-button"
          onClick={fetchData}
          title="Refresh agent trust data"
        >
          ↻
        </button>
      </div>

      {agentError && (
        <p style={{ color: "#dc2626", padding: "0 20px" }}>
          Unable to load agent trust data.
        </p>
      )}

      <div style={{ padding: "16px 20px" }}>
        {agents.map(agent => {
          const color =
            AGENT_COLORS[agent.agent_id] || "#6b7280"

          const trust = formatTrust(agent.trust_score)
          const total = safeCount(agent.total_writes)
          const correct = safeCount(agent.correct_writes)
          const overturned = safeCount(
            agent.overturned_writes
          )

          const correctPercentage =
            total > 0
              ? Math.round((correct / total) * 100)
              : null

          return (
            <div
              key={agent.agent_id}
              style={{
                padding: "15px",
                marginBottom: "16px",
                background: "#f8fafc",
                borderRadius: "8px",
                borderLeft: `4px solid ${color}`,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "12px",
                  marginBottom: "10px",
                }}
              >
                <strong style={{ color }}>
                  {formatAgentName(agent.agent_id)}
                </strong>

                <strong
                  style={{
                    fontSize: "20px",
                    color: trust === null ? "#9ca3af" : color,
                  }}
                >
                  {trust === null ? "N/A" : `${trust}%`}
                </strong>
              </div>

              <div
                style={{
                  height: "8px",
                  background: "#e5e7eb",
                  borderRadius: "6px",
                  overflow: "hidden",
                  marginBottom: "12px",
                }}
              >
                <div
                  style={{
                    width: `${trust ?? 0}%`,
                    height: "100%",
                    background: color,
                  }}
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(4, minmax(0, 1fr))",
                  gap: "8px",
                }}
              >
                <div>
                  <strong>{total}</strong>
                  <small
                    style={{
                      display: "block",
                      color: "#6b7280",
                    }}
                  >
                    Total Writes
                  </small>
                </div>

                <div>
                  <strong>{correct}</strong>
                  <small
                    style={{
                      display: "block",
                      color: "#6b7280",
                    }}
                  >
                    Correct
                  </small>
                </div>

                <div>
                  <strong>{overturned}</strong>
                  <small
                    style={{
                      display: "block",
                      color: "#6b7280",
                    }}
                  >
                    Overturned
                  </small>
                </div>

                <div>
                  <strong>
                    {correctPercentage === null
                      ? "N/A"
                      : `${correctPercentage}%`}
                  </strong>
                  <small
                    style={{
                      display: "block",
                      color: "#6b7280",
                    }}
                  >
                    Correct / Total Writes
                  </small>
                </div>
              </div>

              {agent.aliases.length > 1 && (
                <p
                  style={{
                    margin: "10px 0 0",
                    color: "#6b7280",
                    fontSize: "11px",
                  }}
                >
                  Backend aliases:{" "}
                  {agent.aliases.join(", ")}.
                  Statistics shown are from the primary
                  record, not combined totals.
                </p>
              )}

              {trust === null && (
                <p
                  style={{
                    margin: "10px 0 0",
                    color: "#6b7280",
                    fontSize: "12px",
                  }}
                >
                  No trust score reported for this agent.
                </p>
              )}
            </div>
          )
        })}

        <div
          style={{
            padding: "16px",
            background: "#f0fdf4",
            borderRadius: "8px",
            borderLeft: "4px solid #059669",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "12px",
              marginBottom: "10px",
            }}
          >
            <strong
              style={{
                color: "#059669",
                fontSize: "16px",
              }}
            >
              Coordinator Agent
            </strong>

            <span
              style={{
                background: "#d1fae5",
                color: "#047857",
                padding: "5px 9px",
                borderRadius: "20px",
                fontSize: "11px",
              }}
            >
              Governance Overview
            </span>
          </div>

          <p
            style={{
              margin: "0 0 14px",
              color: "#6b7280",
              fontSize: "12px",
              lineHeight: "1.6",
            }}
          >
            System-wide conflict resolution and action-gate
            statistics. These values are not necessarily
            actions performed directly by the Coordinator.
          </p>

          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit, minmax(160px, 1fr))",
              gap: "12px",
            }}
          >
            <Stat
              label="Resolved Conflicts"
              value={
                conflictError ? "N/A" : resolvedConflicts
              }
              description="Human-resolved and automatically resolved conflicts."
            />

            <Stat
              label="Pending Human Reviews"
              value={
                conflictError ? "N/A" : pendingReviews
              }
              description="Conflicts currently flagged for review."
            />

            <Stat
              label="Auto-resolved Conflicts"
              value={
                conflictError ? "N/A" : autoResolved
              }
              description="Conflicts marked auto-resolved."
            />

            <Stat
              label="Recorded Blocked Actions"
              value={
                actionError ? "N/A" : blockedActions
              }
              description="Records returned by the action-gate log."
            />
          </div>

          <p
            style={{
              margin: "12px 0 0",
              color: "#6b7280",
              fontSize: "11px",
              lineHeight: "1.6",
            }}
          >
            Coordinator-specific decision accuracy is not
            calculated because verified coordinator outcomes
            are not available from these statistics.
          </p>
        </div>

        <p
          style={{
            margin: "14px 0 0",
            color: "#6b7280",
            fontSize: "12px",
            lineHeight: "1.6",
          }}
        >
          Trust percentages are aggregate scores returned
          by the memory service. Contextual trust may differ
          by fact type. Write statistics are separate from
          the contextual trust calculation.
        </p>
      </div>
    </section>
  )
}
