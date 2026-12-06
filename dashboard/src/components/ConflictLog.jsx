
import { useCallback, useEffect, useMemo, useState } from "react"
import { memoryApi } from "../api"

const AGENT_COLORS = {
  intake_agent: "#7c3aed",
  intake: "#7c3aed",
  delivery_agent: "#2563eb",
  delivery: "#2563eb",
  billing_agent: "#dc2626",
  billing_ops_agent: "#dc2626",
  billing: "#dc2626",
  coordinator_agent: "#059669",
  coordinator: "#059669",
}

const AGENT_NAMES = {
  intake_agent: "Intake Agent",
  intake: "Intake Agent",
  delivery_agent: "Delivery Agent",
  delivery: "Delivery Agent",
  billing_agent: "Billing Agent",
  billing_ops_agent: "Billing/Ops Agent",
  billing: "Billing Agent",
  coordinator_agent: "Coordinator Agent",
  coordinator: "Coordinator Agent",
}

const RESOLVED_STATUSES = ["auto_resolved", "human_resolved"]

function formatAgent(agentId) {
  return AGENT_NAMES[agentId] || agentId || "Unknown Agent"
}

function formatConfidence(value) {
  if (value === null || value === undefined) {
    return "N/A"
  }

  const numericValue = Number(value)

  if (!Number.isFinite(numericValue)) {
    return "N/A"
  }

  return `${Math.round(numericValue * 100)}%`
}

function formatConfidenceGap(value) {
  if (value === null || value === undefined) {
    return "Gap unavailable"
  }

  const numericValue = Number(value)

  if (!Number.isFinite(numericValue)) {
    return "Gap unavailable"
  }

  return `${Math.round(Math.abs(numericValue) * 100)} pp gap`
}

function getWinningValue(conflict) {
  if (!conflict.resolved_winner) {
    return "-"
  }

  if (
    String(conflict.resolved_winner) ===
    String(conflict.fact_id_a)
  ) {
    return conflict.value_a ?? "-"
  }

  if (
    String(conflict.resolved_winner) ===
    String(conflict.fact_id_b)
  ) {
    return conflict.value_b ?? "-"
  }

  return "-"
}

function getResolutionLabel(status) {
  if (status === "auto_resolved") {
    return "Auto-resolved"
  }

  if (status === "human_resolved") {
    return "Human-resolved"
  }

  return status || "Unknown"
}

const cellStyle = {
  padding: "12px 10px",
  whiteSpace: "normal",
  overflowWrap: "anywhere",
  wordBreak: "normal",
  verticalAlign: "top",
  lineHeight: "1.5",
}

const headerStyle = {
  ...cellStyle,
  fontWeight: 600,
}

export default function ConflictLog({
  refreshTrigger = 0,
  onResolved,
}) {
  const [conflicts, setConflicts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [resolvingId, setResolvingId] = useState(null)
  const [pendingPage, setPendingPage] = useState(1)
  const [resolvedPage, setResolvedPage] = useState(1)

  const fetchConflicts = useCallback(async () => {
    try {
      const data = await memoryApi.getConflicts()

      setConflicts(data.conflicts || [])
      setError(null)
    } catch (err) {
      console.error("Cannot fetch conflicts:", err)
      setError("Unable to load conflict data.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchConflicts()
  }, [fetchConflicts, refreshTrigger])

  const resolveConflict = async (
    conflict,
    winningFactId,
    winningValue
  ) => {
    const reason = window.prompt(
      `Why should "${winningValue}" be selected as the correct value?`,
      "Selected after human review"
    )

    if (reason === null) return

    try {
      setResolvingId(conflict.conflict_id)

      await memoryApi.resolveConflict(
        conflict.conflict_id,
        winningFactId,
        "Sneha",
        reason
      )

      await fetchConflicts()

      if (onResolved) {
        onResolved()
      }
    } catch (err) {
      console.error("Conflict resolution failed:", err)

      window.alert(
        "Unable to resolve the conflict. Check the backend."
      )
    } finally {
      setResolvingId(null)
    }
  }

  const flagged = useMemo(() => conflicts.filter(
    conflict => conflict.status === "flagged"
  ), [conflicts])

  const resolved = useMemo(() => conflicts.filter(
    conflict => RESOLVED_STATUSES.includes(conflict.status)
  ), [conflicts])

  const PENDING_PER_PAGE = 5
  const RESOLVED_PER_PAGE = 10
  const pendingPages = Math.max(1, Math.ceil(flagged.length / PENDING_PER_PAGE))
  const resolvedPages = Math.max(1, Math.ceil(resolved.length / RESOLVED_PER_PAGE))
  const currentPendingPage = Math.min(pendingPage, pendingPages)
  const currentResolvedPage = Math.min(resolvedPage, resolvedPages)
  const paginatedFlagged = flagged.slice(
    (currentPendingPage - 1) * PENDING_PER_PAGE,
    currentPendingPage * PENDING_PER_PAGE
  )
  const paginatedResolved = resolved.slice(
    (currentResolvedPage - 1) * RESOLVED_PER_PAGE,
    currentResolvedPage * RESOLVED_PER_PAGE
  )

  if (loading) {
    return (
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Conflict Log</h2>
            <p>Loading detected conflicts...</p>
          </div>
        </div>
      </section>
    )
  }

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "16px",
      }}
    >
      {/* Pending conflicts */}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Conflict Log</h2>

            <p>
              Contradictory facts detected by the shared memory
              service
            </p>
          </div>

          <div
            style={{
              display: "flex",
              gap: "10px",
              alignItems: "center",
            }}
          >
            <span className="queue-count">
              {flagged.length} pending
            </span>

            <button
              className="refresh-button"
              onClick={fetchConflicts}
              title="Refresh conflicts"
            >
              ↻
            </button>
          </div>
        </div>

        {error && (
          <p
            style={{
              color: "#dc2626",
              padding: "0 20px",
            }}
          >
            {error}
          </p>
        )}

        {flagged.length === 0 ? (
          <div
            style={{
              padding: "35px",
              textAlign: "center",
              color: "#6b7280",
            }}
          >
            {error
              ? "Conflict data is currently unavailable."
              : "No conflicts currently require human review."}
          </div>
        ) : (
          <div
            style={{
              padding: "16px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            {paginatedFlagged.map(conflict => (
              <div
                key={conflict.conflict_id}
                className="review-item"
                style={{
                  display: "block",
                  background: "#fff7ed",
                  padding: "16px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: "12px",
                    marginBottom: "12px",
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <strong>
                      {conflict.entity} · {conflict.fact_type}
                    </strong>

                    <p style={{ margin: "4px 0 0" }}>
                      Human review required
                    </p>
                  </div>

                  <span className="confidence-gap">
                    {formatConfidenceGap(conflict.confidence_gap)}
                  </span>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: "12px",
                  }}
                >
                  {/* Candidate A */}
                  <div
                    style={{
                      background: "white",
                      border: "1px solid #e5e7eb",
                      borderRadius: "8px",
                      padding: "12px",
                      minWidth: 0,
                      overflowWrap: "anywhere",
                    }}
                  >
                    <strong>
                      {conflict.value_a ?? "-"}
                    </strong>

                    <p
                      style={{
                        color:
                          AGENT_COLORS[conflict.agent_a] ||
                          "#6b7280",
                        margin: "5px 0",
                      }}
                    >
                      {formatAgent(conflict.agent_a)}
                    </p>

                    <small>
                      Confidence:{" "}
                      {formatConfidence(conflict.confidence_a)}
                    </small>

                    <button
                      onClick={() =>
                        resolveConflict(
                          conflict,
                          conflict.fact_id_a,
                          conflict.value_a
                        )
                      }
                      disabled={
                        resolvingId === conflict.conflict_id
                      }
                      style={{
                        display: "block",
                        marginTop: "10px",
                      }}
                    >
                      {resolvingId === conflict.conflict_id
                        ? "Resolving..."
                        : "Select as Correct"}
                    </button>
                  </div>

                  {/* Candidate B */}
                  <div
                    style={{
                      background: "white",
                      border: "1px solid #e5e7eb",
                      borderRadius: "8px",
                      padding: "12px",
                      minWidth: 0,
                      overflowWrap: "anywhere",
                    }}
                  >
                    <strong>
                      {conflict.value_b ?? "-"}
                    </strong>

                    <p
                      style={{
                        color:
                          AGENT_COLORS[conflict.agent_b] ||
                          "#6b7280",
                        margin: "5px 0",
                      }}
                    >
                      {formatAgent(conflict.agent_b)}
                    </p>

                    <small>
                      Confidence:{" "}
                      {formatConfidence(conflict.confidence_b)}
                    </small>

                    <button
                      onClick={() =>
                        resolveConflict(
                          conflict,
                          conflict.fact_id_b,
                          conflict.value_b
                        )
                      }
                      disabled={
                        resolvingId === conflict.conflict_id
                      }
                      style={{
                        display: "block",
                        marginTop: "10px",
                      }}
                    >
                      {resolvingId === conflict.conflict_id
                        ? "Resolving..."
                        : "Select as Correct"}
                    </button>
                  </div>
                </div>
              </div>
            ))}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", padding: "12px 0 0", borderTop: "1px solid #e5e7eb" }}>
              <span style={{ fontSize: "12px", color: "#6b7280" }}>
                Showing {(currentPendingPage - 1) * PENDING_PER_PAGE + 1}–{Math.min(currentPendingPage * PENDING_PER_PAGE, flagged.length)} of {flagged.length} pending conflicts · 5 per page
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <button type="button" disabled={currentPendingPage === 1} onClick={() => setPendingPage(currentPendingPage - 1)}>Previous</button>
                <span style={{ fontSize: "12px", color: "#6b7280" }}>Page {currentPendingPage} of {pendingPages}</span>
                <button type="button" disabled={currentPendingPage >= pendingPages} onClick={() => setPendingPage(currentPendingPage + 1)}>Next</button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Resolved conflicts */}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Resolved Conflicts</h2>

            <p>
              Automatically or manually resolved contradictions
            </p>
          </div>

          <span className="queue-count">
            {resolved.length} resolved
          </span>
        </div>

        {resolved.length === 0 ? (
          <div
            style={{
              padding: "30px",
              textAlign: "center",
              color: "#6b7280",
            }}
          >
            {error
              ? "Resolved conflict data is currently unavailable."
              : "No resolved conflicts yet."}
          </div>
        ) : (
          <div
            className="table-wrapper"
            style={{
              width: "100%",
              maxWidth: "100%",
              overflowX: "auto",
            }}
          >
            <table
              style={{
                width: "100%",
                minWidth: "700px",
                tableLayout: "fixed",
                borderCollapse: "collapse",
              }}
            >
              <colgroup>
                <col style={{ width: "13%" }} />
                <col style={{ width: "10%" }} />
                <col style={{ width: "17%" }} />
                <col style={{ width: "17%" }} />
                <col style={{ width: "17%" }} />
                <col style={{ width: "12%" }} />
                <col style={{ width: "14%" }} />
              </colgroup>

              <thead>
                <tr>
                  <th style={headerStyle}>Incident</th>
                  <th style={headerStyle}>Fact Type</th>
                  <th style={headerStyle}>Value A</th>
                  <th style={headerStyle}>Value B</th>
                  <th style={headerStyle}>Winning Value</th>
                  <th style={headerStyle}>Resolution</th>
                  <th style={headerStyle}>Reason</th>
                </tr>
              </thead>

              <tbody>
                {paginatedResolved.map(conflict => (
                  <tr key={conflict.conflict_id}>
                    <td
                      className="incident-id"
                      style={cellStyle}
                    >
                      {conflict.entity}
                    </td>

                    <td style={cellStyle}>
                      {conflict.fact_type}
                    </td>

                    <td style={cellStyle}>
                      {conflict.value_a ?? "-"}
                    </td>

                    <td style={cellStyle}>
                      {conflict.value_b ?? "-"}
                    </td>

                    <td style={cellStyle}>
                      <strong>
                        {getWinningValue(conflict)}
                      </strong>
                    </td>

                    <td style={cellStyle}>
                      <span
                        className="status-badge active"
                        style={{
                          whiteSpace: "normal",
                          display: "inline-block",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {getResolutionLabel(conflict.status)}
                      </span>
                    </td>

                    <td style={cellStyle}>
                      {conflict.resolution_reason || "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", padding: "14px 20px", borderTop: "1px solid #e5e7eb" }}>
              <span style={{ fontSize: "12px", color: "#6b7280" }}>
                Showing {(currentResolvedPage - 1) * RESOLVED_PER_PAGE + 1}–{Math.min(currentResolvedPage * RESOLVED_PER_PAGE, resolved.length)} of {resolved.length} resolved conflicts · 10 per page
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <button type="button" disabled={currentResolvedPage === 1} onClick={() => setResolvedPage(currentResolvedPage - 1)}>Previous</button>
                <span style={{ fontSize: "12px", color: "#6b7280" }}>Page {currentResolvedPage} of {resolvedPages}</span>
                <button type="button" disabled={currentResolvedPage >= resolvedPages} onClick={() => setResolvedPage(currentResolvedPage + 1)}>Next</button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
