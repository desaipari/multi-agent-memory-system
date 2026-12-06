
import { useState, useEffect, useCallback } from "react"
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer
} from "recharts"
import { memoryApi } from "../api"

const AGENT_COLORS = {
  intake_agent: "#7c3aed",
  delivery_agent: "#2563eb",
  billing_agent: "#dc2626",
  coordinator_agent: "#059669"
}

const AGENT_NAMES = {
  intake_agent: "Intake Agent",
  delivery_agent: "Delivery Agent",
  billing_agent: "Billing/Ops Agent",
  coordinator_agent: "Coordinator Agent"
}

// VeriMem V2 thresholds
// Conflict-resolution thresholds are defined in verimem_core/config.py.
// The action-gating default is defined in memory_service/main.py.
const MIN_WINNER_SCORE = 35
const MIN_WINNER_MARGIN = 15
const DEFAULT_ACTION_THRESHOLD = 60

function formatAgent(agentId) {
  return AGENT_NAMES[agentId] || agentId || "Unknown"
}

function formatStatus(status) {
  const labels = {
    active: "Active",
    contested: "Contested",
    superseded: "Superseded"
  }

  return labels[status] || status || "Unknown"
}

function formatTimestamp(timestamp) {
  if (!timestamp) return "Not available"

  const normalized = String(timestamp).trim()

  // PostgreSQL timestamps without timezone information are treated as UTC.
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized)
  const date = new Date(
    hasTimezone ? normalized : `${normalized.replace(" ", "T")}Z`
  )

  if (Number.isNaN(date.getTime())) return "Not available"

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  })
}

function getTimestampValue(timestamp) {
  if (!timestamp) return 0

  const normalized = String(timestamp).trim()
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized)
  const date = new Date(
    hasTimezone ? normalized : `${normalized.replace(" ", "T")}Z`
  )

  return Number.isNaN(date.getTime()) ? 0 : date.getTime()
}

function CustomTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null

  const data = payload[0].payload

  return (
    <div
      style={{
        backgroundColor: "white",
        border: "1px solid #e5e7eb",
        borderRadius: "6px",
        padding: "10px 14px",
        fontSize: "12px",
        boxShadow: "0 2px 8px rgba(0,0,0,0.1)",
        lineHeight: "1.8"
      }}
    >
      <div
        style={{
          fontWeight: "600",
          marginBottom: "4px",
          color: "#111827"
        }}
      >
        Write #{data.index}
      </div>

      <div>
        Agent:{" "}
        <span
          style={{
            color: AGENT_COLORS[data.agent] || "#6b7280",
            fontWeight: "500"
          }}
        >
          {formatAgent(data.agent)}
        </span>
      </div>

      <div>Value: {data.value}</div>

      <div>
        Confidence: <strong>{data.confidence}%</strong>
      </div>

      <div>Status: {formatStatus(data.status)}</div>

      <div>Recorded: {data.time}</div>
    </div>
  )
}

export default function ConfidenceTimeline({ refreshTrigger }) {
  const [facts, setFacts] = useState([])
  const [selectedEntity, setSelectedEntity] = useState("")
  const [selectedFactType, setSelectedFactType] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const fetchFacts = useCallback(async () => {
    try {
      const data = await memoryApi.getAllFacts()

      setFacts(data.facts || [])
      setError("")
    } catch (err) {
      console.error("Cannot fetch facts:", err)
      setError("Unable to load confidence data from the memory service.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchFacts()
  }, [fetchFacts, refreshTrigger])

  useEffect(() => {
    const interval = setInterval(fetchFacts, 5000)

    return () => clearInterval(interval)
  }, [fetchFacts])

  // Available incidents
  const entities = [...new Set(
    facts.map(f => f.entity).filter(Boolean)
  )].sort()

  // Only show fact types belonging to the selected incident.
  const factTypes = [...new Set(
    facts
      .filter(f => f.entity === selectedEntity)
      .map(f => f.fact_type)
      .filter(Boolean)
  )].sort()

  // Automatically select a valid incident.
  useEffect(() => {
    if (entities.length === 0) {
      if (selectedEntity !== "") setSelectedEntity("")
      return
    }

    if (!entities.includes(selectedEntity)) {
      setSelectedEntity(entities[0])
    }
  }, [entities, selectedEntity])

  // Automatically select a valid fact type for the selected incident.
  useEffect(() => {
    if (factTypes.length === 0) {
      if (selectedFactType !== "") setSelectedFactType("")
      return
    }

    if (!factTypes.includes(selectedFactType)) {
      setSelectedFactType(factTypes[0])
    }
  }, [factTypes, selectedFactType])

  // The API returns current stored confidence scores.
  // These are arranged chronologically by the original write timestamp.
  // They are NOT historical confidence snapshots.
  const filteredFacts = facts
    .filter(
      f =>
        f.entity === selectedEntity &&
        f.fact_type === selectedFactType
    )
    .sort((a, b) => {
      const timeDifference =
        getTimestampValue(a.timestamp) -
        getTimestampValue(b.timestamp)

      if (timeDifference !== 0) return timeDifference

      return String(a.fact_id || "").localeCompare(
        String(b.fact_id || "")
      )
    })

  const chartData = filteredFacts.map((fact, index) => ({
    index: index + 1,
    confidence: Number.isFinite(Number(fact.confidence))
      ? Math.round(Number(fact.confidence) * 1000) / 10
      : 0,
    agent: fact.agent_id,
    value: fact.value,
    status: fact.status,
    time: formatTimestamp(fact.timestamp)
  }))

  if (loading) {
    return (
      <div
        style={{
          backgroundColor: "white",
          borderRadius: "8px",
          padding: "40px",
          textAlign: "center"
        }}
      >
        Loading confidence data...
      </div>
    )
  }

  return (
    <div
      style={{
        backgroundColor: "white",
        borderRadius: "8px",
        boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
        overflow: "hidden"
      }}
    >
      <div
        style={{
          padding: "14px 20px",
          borderBottom: "1px solid #e5e7eb"
        }}
      >
        <h3
          style={{
            margin: "0 0 10px 0",
            fontSize: "15px"
          }}
        >
          Confidence Timeline
        </h3>

        <p
          style={{
            margin: "0 0 10px 0",
            fontSize: "12px",
            color: "#6b7280",
            lineHeight: "1.6"
          }}
        >
          Current stored confidence scores for observations,
          displayed in their original write sequence.
          Scores may be recalculated as new evidence is received.
        </p>

        <div
          style={{
            display: "flex",
            gap: "10px",
            flexWrap: "wrap"
          }}
        >
          <select
            value={selectedEntity}
            onChange={e => {
              setSelectedEntity(e.target.value)
              setSelectedFactType("")
            }}
            disabled={entities.length === 0}
            style={{
              padding: "5px 8px",
              borderRadius: "4px",
              border: "1px solid #d1d5db",
              fontSize: "12px",
              maxWidth: "100%"
            }}
          >
            {entities.length === 0 && (
              <option value="">No incidents available</option>
            )}

            {entities.map(entity => (
              <option key={entity} value={entity}>
                {entity}
              </option>
            ))}
          </select>

          <select
            value={selectedFactType}
            onChange={e => setSelectedFactType(e.target.value)}
            disabled={factTypes.length === 0}
            style={{
              padding: "5px 8px",
              borderRadius: "4px",
              border: "1px solid #d1d5db",
              fontSize: "12px",
              maxWidth: "100%"
            }}
          >
            {factTypes.length === 0 && (
              <option value="">No fact types available</option>
            )}

            {factTypes.map(factType => (
              <option key={factType} value={factType}>
                {factType}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div style={{ padding: "20px" }}>
        {error && (
          <div
            style={{
              color: "#b91c1c",
              backgroundColor: "#fef2f2",
              border: "1px solid #fecaca",
              borderRadius: "6px",
              padding: "10px",
              marginBottom: "16px",
              fontSize: "12px"
            }}
          >
            {error}
          </div>
        )}

        {chartData.length === 0 ? (
          <div
            style={{
              textAlign: "center",
              color: "#9ca3af",
              fontSize: "13px",
              padding: "40px 10px"
            }}
          >
            {facts.length === 0
              ? "No observations available. Write some facts using the input panel."
              : "No observations available for the selected incident and fact type."}
          </div>
        ) : (
          <div style={{ width: "100%", height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={chartData}
                margin={{
                  top: 15,
                  right: 95,
                  left: 0,
                  bottom: 15
                }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="#f0f0f0"
                />

                <XAxis
                  dataKey="index"
                  allowDecimals={false}
                  label={{
                    value: "Write sequence",
                    position: "insideBottom",
                    offset: -5,
                    fontSize: 11
                  }}
                />

                <YAxis
                  domain={[0, 100]}
                  tickFormatter={value => `${value}%`}
                  label={{
                    value: "Confidence",
                    angle: -90,
                    position: "insideLeft",
                    fontSize: 11
                  }}
                />

                <Tooltip content={<CustomTooltip />} />

                {/* Default action-gating threshold */}
                <ReferenceLine
                  y={DEFAULT_ACTION_THRESHOLD}
                  stroke="#22c55e"
                  strokeDasharray="5 5"
                  label={{
                    value: "Action gate (60%)",
                    position: "right",
                    fontSize: 10,
                    fill: "#16a34a"
                  }}
                />

                {/* V2 minimum winner score for auto-resolution */}
                <ReferenceLine
                  y={MIN_WINNER_SCORE}
                  stroke="#f59e0b"
                  strokeDasharray="5 5"
                  label={{
                    value: "Min winner (35%)",
                    position: "right",
                    fontSize: 10,
                    fill: "#d97706"
                  }}
                />

                <Line
                  type="monotone"
                  dataKey="confidence"
                  stroke="#7c3aed"
                  strokeWidth={2}
                  dot={props => {
                    const { cx, cy, payload } = props

                    if (cx == null || cy == null || !payload) {
                      return null
                    }

                    const agentColor =
                      AGENT_COLORS[payload.agent] || "#6b7280"

                    const dotColor =
                      payload.status === "contested"
                        ? "#f59e0b"
                        : payload.status === "superseded"
                          ? "#9ca3af"
                          : agentColor

                    return (
                      <circle
                        key={`dot-${props.index}`}
                        cx={cx}
                        cy={cy}
                        r={5}
                        fill={dotColor}
                        stroke="white"
                        strokeWidth={2}
                      />
                    )
                  }}
                  activeDot={{ r: 7 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {chartData.length > 0 && (
          <>
            {/* Agent and status legend */}
            <div
              style={{
                marginTop: "16px",
                display: "flex",
                gap: "16px",
                flexWrap: "wrap",
                fontSize: "11px"
              }}
            >
              {Object.entries(AGENT_COLORS).map(
                ([agent, color]) => (
                  <div
                    key={agent}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "5px"
                    }}
                  >
                    <div
                      style={{
                        width: "10px",
                        height: "10px",
                        borderRadius: "50%",
                        backgroundColor: color
                      }}
                    />

                    <span style={{ color: "#6b7280" }}>
                      {formatAgent(agent)}
                    </span>
                  </div>
                )
              )}

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "5px"
                }}
              >
                <div
                  style={{
                    width: "10px",
                    height: "10px",
                    borderRadius: "50%",
                    backgroundColor: "#f59e0b"
                  }}
                />

                <span style={{ color: "#6b7280" }}>
                  Contested
                </span>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "5px"
                }}
              >
                <div
                  style={{
                    width: "10px",
                    height: "10px",
                    borderRadius: "50%",
                    backgroundColor: "#9ca3af"
                  }}
                />

                <span style={{ color: "#6b7280" }}>
                  Superseded
                </span>
              </div>
            </div>

            {/* Explain the two distinct V2 decision rules */}
            <div
              style={{
                marginTop: "16px",
                padding: "10px 12px",
                backgroundColor: "#f9fafb",
                border: "1px solid #e5e7eb",
                borderRadius: "6px",
                fontSize: "11px",
                color: "#6b7280",
                lineHeight: "1.7"
              }}
            >
              <strong style={{ color: "#374151" }}>
                VeriMem V2 decision rules:
              </strong>

              <div>
                Automatic conflict resolution requires a winner
                confidence of at least {MIN_WINNER_SCORE}%
                {" "}and a lead of at least{" "}
                {MIN_WINNER_MARGIN} percentage points
                over the runner-up.
              </div>

              <div>
                The default action gate requires {DEFAULT_ACTION_THRESHOLD}%
                {" "}confidence and an active, uncontested fact.
                An action may use a different threshold when specified.
              </div>

              <div style={{ marginTop: "5px" }}>
                Note: The chart shows current stored scores
                arranged by write time, not historical confidence
                changes recorded at each write.
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
