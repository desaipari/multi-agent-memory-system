
import { useState, useRef } from "react"
import axios from "axios"

const BASE_URL = "http://localhost:8000"

const AGENTS = [
  { id: "intake_agent",      label: "Intake Agent",      color: "#7c3aed" },
  { id: "delivery_agent",    label: "Delivery Agent",    color: "#2563eb" },
  { id: "billing_agent",     label: "Billing/Ops Agent", color: "#dc2626" },
  { id: "coordinator_agent", label: "Coordinator Agent", color: "#059669" }
]

const SOURCE_FILES = [
  "ticket_intake.csv",
  "monitoring_logs.csv",
  "field_reports.csv",
  "manual_input"
]

const COLUMN_TO_FACT_TYPE = {
  priority: "priority",
  incident_state: "state",
  assignment_group: "assignment_group",
  category: "category",
  urgency: "urgency",
  impact: "impact",
  opened_at: "opened_date",
  resolved_by: "resolved_by",
  assigned_to: "resolved_by"
}

const AGENT_EXTRACTION_TYPE = {
  intake_agent: "direct",
  delivery_agent: "direct",
  billing_agent: "inferred",
  coordinator_agent: "direct"
}

const parseCsvLine = (line) => {
  const values = []
  let current = ""
  let inQuotes = false

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]

    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (char === "," && !inQuotes) {
      values.push(current)
      current = ""
    } else {
      current += char
    }
  }

  values.push(current)
  return values
}

const parseCsv = (csvText) => {
  const lines = csvText
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter(line => line.trim() !== "")

  if (lines.length < 2) return []

  const headers = parseCsvLine(lines[0]).map(header => header.trim())

  return lines.slice(1).map(line => {
    const values = parseCsvLine(line)
    return headers.reduce((row, header, index) => {
      row[header] = (values[index] ?? "").trim()
      return row
    }, {})
  })
}

export default function InputPanel({ onInputSent }) {
  const [text, setText] = useState("")
  const [selectedAgent, setSelectedAgent] = useState("intake_agent")
  const [selectedSource, setSelectedSource] = useState("manual_input")
  const [chatHistory, setChatHistory] = useState([])
  const [isLoading, setIsLoading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(null)
  const fileInputRef = useRef(null)

  const currentAgent = AGENTS.find(a => a.id === selectedAgent)

  const addMessage = (type, text, agent = null) => {
    setChatHistory(prev => [...prev, {
      id: Date.now() + Math.random(),
      type,
      text,
      agent,
      timestamp: new Date().toLocaleTimeString()
    }])
  }

  const handleSendText = async () => {
    if (!text.trim() || isLoading) return

    const messageText = text.trim()
    // Manual input accepts one structured incident fact per message.
    // Examples: INC0099001 priority is 1-Critical
    //           INC0099001 has priority 2-High
    const match = messageText.match(
      /^(INC\d+)\s+(?:has\s+)?([a-zA-Z][a-zA-Z0-9_]*)\s+(?:is|as|=)\s+(.+)$/i
    )

    if (!match) {
      addMessage(
        "system",
        "Use: INCIDENT_ID fact_type is value (e.g. INC0099001 priority is 1-Critical)."
      )
      return
    }

    const [, incidentId, rawFactType, rawValue] = match
    const factType = rawFactType.toLowerCase()
    const value = rawValue.trim()
    if (!value) {
      addMessage("system", "Please provide a value for the incident fact.")
      return
    }

    setIsLoading(true)
    try {
      const response = await axios.post(`${BASE_URL}/memory/write`, {
        entity: incidentId.toUpperCase(),
        fact_type: factType,
        value,
        agent_id: selectedAgent,
        extraction_type: AGENT_EXTRACTION_TYPE[selectedAgent] || "direct",
        source_file: selectedSource
      }, { timeout: 30000 })

      setText("")
      addMessage("user", messageText, selectedAgent)
      let responseText = (
        `[${currentAgent?.label || selectedAgent}] Saved: ` +
        `${incidentId.toUpperCase()} ${factType}=${value}`
      )
      if (response.data?.contradiction_detected) {
        responseText += " | ⚠ CONTRADICTION detected"
      }
      addMessage("agent", responseText, selectedAgent)
      if (onInputSent) await onInputSent()
    } catch (err) {
      const errorMsg = err.response?.data?.detail || err.message
      addMessage("system", `Error: ${typeof errorMsg === "string" ? errorMsg : JSON.stringify(errorMsg)}`)
    } finally {
      setIsLoading(false)
    }
  }

  const handleFileUpload = async (e) => {
    const file = e.target.files[0]
    if (!file) return

    if (fileInputRef.current) fileInputRef.current.value = ""

    if (!file.name.toLowerCase().endsWith(".csv")) {
      addMessage("system", "Upload failed: Please select a CSV file.")
      return
    }

    addMessage("system", `Uploading: ${file.name}...`)
    setUploadProgress(0)
    setIsLoading(true)

    try {
      const csvText = await file.text()
      const rows = parseCsv(csvText)

      if (rows.length === 0) {
        throw new Error("CSV contains no data rows.")
      }

      const headers = Object.keys(rows[0])
      const idColumn = ["number", "incident_id", "id"].find(column =>
        headers.includes(column)
      )

      if (!idColumn) {
        throw new Error(
          `No incident ID column found. Expected one of: number, incident_id, id.`
        )
      }

      const supportedColumns = Object.keys(COLUMN_TO_FACT_TYPE).filter(column =>
        headers.includes(column)
      )

      if (supportedColumns.length === 0) {
        throw new Error(
          "No supported fact columns found in the CSV."
        )
      }

      const extractionType =
        AGENT_EXTRACTION_TYPE[selectedAgent] || "direct"

      let written = 0
      let contradictions = 0
      let errors = 0
      let attempted = 0

      const totalFacts = rows.reduce((total, row) => {
        const incidentId = String(row[idColumn] || "").trim()
        if (!incidentId) return total

        return total + supportedColumns.filter(column => {
          const value = String(row[column] || "").trim()
          return value && !["nan", "NaN", "None"].includes(value)
        }).length
      }, 0)

      if (totalFacts === 0) {
        throw new Error("No valid facts found in the CSV.")
      }

      for (const row of rows) {
        const incidentId = String(row[idColumn] || "").trim()
        if (!incidentId || incidentId === "nan") continue

        for (const column of supportedColumns) {
          const value = String(row[column] || "").trim()

          if (!value || ["nan", "NaN", "None"].includes(value)) {
            continue
          }

          attempted += 1

          try {
            const response = await axios.post(
              `${BASE_URL}/memory/write`,
              {
                entity: incidentId,
                fact_type: COLUMN_TO_FACT_TYPE[column],
                value,
                agent_id: selectedAgent,
                extraction_type: extractionType,
                source_file: file.name
              },
              { timeout: 30000 }
            )

            written += 1

            if (response.data?.contradiction_detected) {
              contradictions += 1
            }
          } catch (writeError) {
            errors += 1
            console.error(
              `Failed to write ${incidentId}/${COLUMN_TO_FACT_TYPE[column]}:`,
              writeError
            )
          }

          setUploadProgress(
            Math.round((attempted / totalFacts) * 100)
          )
        }
      }

      addMessage(
        "agent",
        `[${currentAgent?.label || selectedAgent}] Processed ${file.name}: ` +
        `${written} facts written, ${contradictions} contradictions found` +
        (errors > 0 ? `, ${errors} errors` : ""),
        selectedAgent
      )

      if (onInputSent) await onInputSent()
    } catch (err) {
      const errorMsg = err.response?.data?.detail || err.message
      addMessage("system", `Upload failed: ${errorMsg}`)
    } finally {
      setUploadProgress(null)
      setIsLoading(false)
    }
  }

  const handleKeyPress = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      handleSendText()
    }
  }

  return (
    <div style={{
      backgroundColor: "white",
      borderRadius: "8px",
      boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
      display: "flex",
      flexDirection: "column",
      height: "auto"
    }}>
      {/* Header */}
      <div style={{ padding: "14px 16px", borderBottom: "1px solid #e5e7eb" }}>
        <h2 style={{ margin: "0 0 10px 0", fontSize: "15px" }}>
          Input Panel
        </h2>

        {/* Agent selector */}
        <div style={{ marginBottom: "8px" }}>
          <label style={{ fontSize: "11px", color: "#6b7280", display: "block", marginBottom: "4px" }}>
            Active Agent
          </label>
          <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
            {AGENTS.map(agent => (
              <button
                key={agent.id}
                onClick={() => setSelectedAgent(agent.id)}
                style={{
                  padding: "4px 10px",
                  borderRadius: "12px",
                  border: "2px solid",
                  borderColor: selectedAgent === agent.id ? agent.color : "#e5e7eb",
                  backgroundColor: selectedAgent === agent.id ? agent.color : "white",
                  color: selectedAgent === agent.id ? "white" : "#6b7280",
                  fontSize: "11px",
                  cursor: "pointer",
                  fontWeight: selectedAgent === agent.id ? "600" : "400"
                }}
              >
                {agent.label}
              </button>
            ))}
          </div>
        </div>

        {/* Source selector */}
        <div>
          <label style={{ fontSize: "11px", color: "#6b7280", display: "block", marginBottom: "4px" }}>
            Source
          </label>
          <select
            value={selectedSource}
            onChange={e => setSelectedSource(e.target.value)}
            style={{
              width: "100%",
              padding: "5px 8px",
              borderRadius: "4px",
              border: "1px solid #d1d5db",
              fontSize: "12px"
            }}
          >
            {SOURCE_FILES.map(f => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Chat History */}
<div style={{
  flex: "0 1 auto",
  minHeight: "100px",
  maxHeight: "250px",
  overflowY: "auto",
  padding: "10px",
  display: "flex",
  flexDirection: "column",
  gap: "6px"
}}>
        {chatHistory.length === 0 && (
          <div style={{
            textAlign: "center",
            color: "#9ca3af",
            fontSize: "12px",
            marginTop: "30px",
            lineHeight: "1.6"
          }}>
            Type an incident update or upload a CSV file
            <br />
            e.g. "INC0000001 has priority 2-High"
          </div>
        )}
        {chatHistory.map(msg => (
          <div key={msg.id} style={{
            padding: "7px 10px",
            borderRadius: "6px",
            backgroundColor:
              msg.type === "user" ? "#eff6ff"
              : msg.type === "agent" ? "#f0fdf4"
              : "#fafafa",
            borderLeft: "3px solid",
            borderLeftColor:
              msg.type === "user" ? "#3b82f6"
              : msg.type === "agent" ? "#22c55e"
              : "#d1d5db",
            fontSize: "12px"
          }}>
            <div style={{ fontSize: "10px", color: "#9ca3af", marginBottom: "2px" }}>
              {msg.timestamp} {msg.agent ? `— ${msg.agent}` : ""}
            </div>
            {msg.text}
          </div>
        ))}

        {isLoading && (
          <div style={{
            padding: "7px 10px",
            backgroundColor: "#f9fafb",
            borderRadius: "6px",
            fontSize: "12px",
            color: "#9ca3af",
            animation: "pulse 1s infinite"
          }}>
            Processing...
          </div>
        )}
      </div>

      {/* Upload Progress */}
      {uploadProgress !== null && (
        <div style={{ padding: "8px 12px", borderTop: "1px solid #e5e7eb" }}>
          <div style={{
            height: "4px",
            backgroundColor: "#e5e7eb",
            borderRadius: "2px"
          }}>
            <div style={{
              width: `${uploadProgress}%`,
              height: "100%",
              backgroundColor: "#7c3aed",
              borderRadius: "2px",
              transition: "width 0.3s"
            }} />
          </div>
          <div style={{ fontSize: "11px", color: "#6b7280", marginTop: "4px" }}>
            Uploading... {uploadProgress}%
          </div>
        </div>
      )}

      {/* Input Area */}
      <div style={{ padding: "10px", borderTop: "1px solid #e5e7eb" }}>
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyPress={handleKeyPress}
          placeholder={`Type incident update for ${currentAgent?.label}...\ne.g. INC0000001 priority is 2-High`}
          rows={3}
          disabled={isLoading}
          style={{
            width: "100%",
            padding: "7px",
            borderRadius: "4px",
            border: "1px solid #d1d5db",
            fontSize: "12px",
            resize: "none",
            boxSizing: "border-box",
            fontFamily: "inherit",
            opacity: isLoading ? 0.6 : 1
          }}
        />

        {/* Buttons - equal width and height */}
        <div style={{
          display: "flex",
          gap: "8px",
          marginTop: "6px",
          alignItems: "stretch"
        }}>
          <label style={{
            flex: 1,
            minWidth: 0,
            height: "38px",
            boxSizing: "border-box",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "0 8px",
            backgroundColor: "#f3f4f6",
            border: "1px solid #d1d5db",
            borderRadius: "4px",
            cursor: isLoading ? "not-allowed" : "pointer",
            fontSize: "12px",
            color: "#374151",
            opacity: isLoading ? 0.6 : 1
          }}>
            📁 Upload CSV
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              onChange={handleFileUpload}
              disabled={isLoading}
              style={{ display: "none" }}
            />
          </label>

          <button
            onClick={handleSendText}
            disabled={!text.trim() || isLoading}
            style={{
              flex: 1,
              minWidth: 0,
              height: "38px",
              boxSizing: "border-box",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "0 8px",
              backgroundColor:
                text.trim() && !isLoading
                  ? currentAgent?.color
                  : "#e5e7eb",
              color:
                text.trim() && !isLoading
                  ? "white"
                  : "#9ca3af",
              border: "none",
              borderRadius: "4px",
              cursor:
                text.trim() && !isLoading
                  ? "pointer"
                  : "not-allowed",
              fontSize: "12px",
              fontWeight: "600"
            }}
          >
            {isLoading ? "Processing..." : "Send →"}
          </button>
        </div>
      </div>
    </div>
  )
}
