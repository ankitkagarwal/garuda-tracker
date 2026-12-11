import { useState, useEffect, useRef } from "react";
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { initGapi, signIn, signOut, readRows, appendRow, updateRow, readTrips, appendTrip } from "./api/sheets.js";

// ── Design Tokens ──────────────────────────────────────────────────────────
const T = {
  bg: "#0a0a0a", surface: "#111111", card: "#161616", border: "#222222",
  red: "#E31937", redDim: "#8B0F22", redGlow: "rgba(227,25,55,0.15)",
  text: "#F5F5F5", muted: "#888888", dim: "#444444", success: "#2ECC71",
  font: "'Inter','SF Pro Display',system-ui,sans-serif",
  mono: "'JetBrains Mono','SF Mono',monospace",
  // Warm Neon palette
  coral:  "#FF6B6B",
  amber:  "#FFD93D",
  orange: "#FF9F43",
  cyan:   "#48DBFB",
};

// ── Helpers ────────────────────────────────────────────────────────────────
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const fmt    = (n, dec = 1) => (n != null && n !== '') ? Number(n).toFixed(dec) : "—";
const toN    = (v) => (v != null && v !== '') ? Number(v) : null;

const nowDubai = () => {
  const utc   = Date.now() + new Date().getTimezoneOffset() * 60000;
  const dubai = new Date(utc + 4 * 3600000);
  return { day: dubai.getDate(), month: dubai.getMonth(), year: dubai.getFullYear(), hour: dubai.getHours(), minute: dubai.getMinutes() };
};

const dubaiISO = () => {
  const d = nowDubai();
  const p = n => String(n).padStart(2,"0");
  return `${d.year}-${p(d.month+1)}-${p(d.day)}T${p(d.hour)}:${p(d.minute)}:00+04:00`;
};

const formatDisplay = (day, month, year, hour, minute) =>
  `${String(day).padStart(2,"0")}-${MONTHS[month]}-${year} ${String(hour).padStart(2,"0")}:${String(minute).padStart(2,"0")}`;

const monthLabel = (dt) => {
  if (!dt) return "";
  // Handle both ISO and display formats
  const d = new Date(dt.includes("T") ? dt : dt.replace(" ", "T"));
  if (isNaN(d)) return dt.slice(3, 11); // fallback: parse DD-MMM-YYYY
  return `${MONTHS[d.getMonth()]} '${String(d.getFullYear()).slice(2)}`;
};

// Compute derived fields for a session given the next session
const computeDerived = (session, nextSession) => {
  const range_used = (session.range_unplug != null && nextSession?.range_plugin != null)
    ? session.range_unplug - nextSession.range_plugin
    : null;
  const kwh_used = (session.kwh_added != null && range_used != null && session.range_added != null && session.range_added !== 0)
    ? parseFloat((session.kwh_added * range_used / session.range_added).toFixed(3))
    : null;
  return { ...session, range_used, kwh_used };
};

// Recompute all derived fields across full session array
const recomputeAll = (sessions) =>
  sessions.map((s, i) => computeDerived(s, sessions[i + 1] || null));

// ── Sub-components ─────────────────────────────────────────────────────────
const TeslaLogo = () => (
  <svg width="26" height="26" viewBox="0 0 342 512" fill={T.red}>
    <path d="M0 68.3C57 .1 171 0 171 0s114 .1 171 68.3c-47.7 4.5-81 8.8-171 8.8S47.7 72.8 0 68.3zM171 512L64.5 202c34.5 2.7 68.2 4 106.5 4s72-.7 106.5-4L171 512zm0-334.7c-52.2 0-98.7-2-140.2-5.8L65.4 284c29.7 2.2 68.7 3.5 105.6 3.5s75.9-1.3 105.6-3.5l34.6-111.5c-41.5 3.8-88 5.8-140.2 5.8z"/>
  </svg>
);

const Pill = ({ label, active, onClick, disabled }) => (
  <button onClick={disabled ? undefined : onClick} style={{
    padding: "8px 24px", borderRadius: 999,
    border: `1.5px solid ${active ? T.red : T.border}`,
    background: active ? T.red : "transparent",
    color: active ? "#fff" : disabled ? T.dim : T.muted,
    fontFamily: T.font, fontSize: 13, fontWeight: 600,
    letterSpacing: "0.05em", cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.45 : 1, transition: "all 0.2s",
  }}>{label}</button>
);

const Field = ({ label, value, onChange, type = "text", placeholder }) => (
  <div style={{ marginBottom: 18 }}>
    {label && <label style={{ display: "block", color: T.muted, fontSize: 11, fontFamily: T.font, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 6 }}>{label}</label>}
    <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
      style={{ width: "100%", background: T.surface, border: `1px solid ${T.border}`, borderRadius: 8, padding: "12px 14px", color: T.text, fontFamily: T.mono, fontSize: 15, outline: "none", boxSizing: "border-box", transition: "border-color 0.2s" }}
      onFocus={e => e.target.style.borderColor = T.red}
      onBlur={e => e.target.style.borderColor = T.border}
    />
  </div>
);

const StatCard = ({ label, value, unit, color }) => (
  <div style={{ background: T.card, border: `1px solid ${color ? color + "44" : T.border}`, borderRadius: 12, padding: "14px 16px", flex: 1, minWidth: 130, boxShadow: color ? `0 0 16px ${color}22` : "none" }}>
    <div style={{ color: T.muted, fontSize: 10, fontFamily: T.font, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 6 }}>{label}</div>
    <div style={{ color: color || T.text, fontSize: 20, fontFamily: T.mono, fontWeight: 700, lineHeight: 1 }}>
      {value}<span style={{ fontSize: 11, color: T.muted, marginLeft: 3, fontFamily: T.font }}>{unit}</span>
    </div>
  </div>
);

const Toast = ({ msg, type }) => (
  <div style={{
    position: "fixed", bottom: 80, left: "50%", transform: "translateX(-50%)",
    background: type === "success" ? T.success : T.red, color: "#fff",
    padding: "12px 24px", borderRadius: 999, fontFamily: T.font, fontSize: 13, fontWeight: 600,
    boxShadow: "0 4px 24px rgba(0,0,0,0.5)", zIndex: 999, pointerEvents: "none",
    whiteSpace: "nowrap", animation: "fadeIn 0.2s ease",
  }}>{msg}</div>
);

// ── Roller ─────────────────────────────────────────────────────────────────
const RollerCol = ({ items, selected, onSelect, width = 52 }) => {
  const ITEM_H = 40;
  const ref    = useRef(null);
  const idx    = items.indexOf(selected);
  useEffect(() => { if (ref.current) ref.current.scrollTop = idx * ITEM_H; }, []);
  const handleScroll = () => {
    if (!ref.current) return;
    const nearest = Math.round(ref.current.scrollTop / ITEM_H);
    if (items[nearest] !== undefined) onSelect(items[nearest]);
  };
  return (
    <div style={{ position: "relative", width, height: ITEM_H * 5, overflow: "hidden" }}>
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: ITEM_H * 2, background: `linear-gradient(to bottom, ${T.card}, transparent)`, zIndex: 2, pointerEvents: "none" }} />
      <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: ITEM_H * 2, background: `linear-gradient(to top, ${T.card}, transparent)`, zIndex: 2, pointerEvents: "none" }} />
      <div style={{ position: "absolute", top: ITEM_H * 2, left: 0, right: 0, height: ITEM_H, background: T.redGlow, borderTop: `1px solid ${T.redDim}`, borderBottom: `1px solid ${T.redDim}`, zIndex: 1, pointerEvents: "none" }} />
      <div ref={ref} onScroll={handleScroll} style={{ height: "100%", overflowY: "scroll", scrollSnapType: "y mandatory", scrollbarWidth: "none", paddingTop: ITEM_H * 2, paddingBottom: ITEM_H * 2 }}>
        <style>{`div::-webkit-scrollbar{display:none}`}</style>
        {items.map((item, i) => (
          <div key={i} onClick={() => { onSelect(item); if (ref.current) ref.current.scrollTop = i * ITEM_H; }}
            style={{ height: ITEM_H, display: "flex", alignItems: "center", justifyContent: "center", scrollSnapAlign: "start", fontFamily: T.mono, fontSize: 15, fontWeight: item === selected ? 700 : 400, color: item === selected ? T.text : T.dim, cursor: "pointer", userSelect: "none" }}>
            {typeof item === "number" ? String(item).padStart(2,"0") : item}
          </div>
        ))}
      </div>
    </div>
  );
};

// ── Date Time Picker ───────────────────────────────────────────────────────
const DateTimePicker = ({ value, onChange, onClose }) => {
  const years = Array.from({ length: 5 }, (_, i) => 2024 + i);
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const mins  = Array.from({ length: 60 }, (_, i) => i);
  const [sel, setSel] = useState(value);
  const s = k => v => setSel(p => ({ ...p, [k]: v }));
  const daysInMonth = new Date(sel.year, sel.month + 1, 0).getDate();
  const validDays   = Array.from({ length: daysInMonth }, (_, i) => i + 1);
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", zIndex: 100, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: "20px 20px 0 0", width: "100%", maxWidth: 480, padding: "20px 16px 36px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div style={{ color: T.muted, fontSize: 11, fontFamily: T.font, letterSpacing: "0.08em", textTransform: "uppercase" }}>Set Date & Time</div>
          <div style={{ fontFamily: T.mono, fontSize: 12, color: T.red }}>{formatDisplay(sel.day, sel.month, sel.year, sel.hour, sel.minute)}</div>
        </div>
        <div style={{ display: "flex", gap: 2, justifyContent: "center", alignItems: "center", marginBottom: 20 }}>
          <RollerCol items={validDays} selected={Math.min(sel.day, daysInMonth)} onSelect={s("day")} width={44} />
          <span style={{ color: T.dim, fontFamily: T.mono, fontSize: 16 }}>-</span>
          <RollerCol items={MONTHS} selected={MONTHS[sel.month]} onSelect={v => s("month")(MONTHS.indexOf(v))} width={50} />
          <span style={{ color: T.dim, fontFamily: T.mono, fontSize: 16 }}>-</span>
          <RollerCol items={years} selected={sel.year} onSelect={s("year")} width={60} />
          <span style={{ color: T.dim, fontFamily: T.mono, fontSize: 18, margin: "0 6px" }}>·</span>
          <RollerCol items={hours} selected={sel.hour} onSelect={s("hour")} width={42} />
          <span style={{ color: T.dim, fontFamily: T.mono, fontSize: 18 }}>:</span>
          <RollerCol items={mins} selected={sel.minute} onSelect={s("minute")} width={42} />
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={onClose} style={{ flex: 1, padding: 14, borderRadius: 10, background: "transparent", border: `1px solid ${T.border}`, color: T.muted, fontFamily: T.font, fontSize: 14, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
          <button onClick={() => { onChange(sel); onClose(); }} style={{ flex: 2, padding: 14, borderRadius: 10, background: T.red, border: "none", color: "#fff", fontFamily: T.font, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>Confirm</button>
        </div>
      </div>
    </div>
  );
};

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 8, padding: "10px 14px" }}>
      <div style={{ color: T.muted, fontSize: 11, marginBottom: 4 }}>{label}</div>
      {payload.map((p, i) => <div key={i} style={{ color: p.color, fontFamily: T.mono, fontSize: 12 }}>{p.name}: <strong>{p.value}</strong></div>)}
    </div>
  );
};

// ── Log Screen ─────────────────────────────────────────────────────────────
const LogScreen = ({ sessions, setSessions, trips, setTrips, setToast }) => {
  const lastOpen   = sessions.find(s => !s.unplug_ts);
  const hasOpen    = !!lastOpen;
  const [mode, setMode]             = useState(hasOpen ? "end" : "start");
  const [showPicker, setShowPicker] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dateVal, setDateVal]       = useState(nowDubai());
  const [form, setForm]             = useState({ odometer: "", range_plugin: "", range_unplug: "", kwh_added: "", cost: "" });
  const [costMode, setCostMode]     = useState("auto");
  const f = k => v => setForm(p => ({ ...p, [k]: v }));
  const displayDate = formatDisplay(dateVal.day, dateVal.month, dateVal.year, dateVal.hour, dateVal.minute);

  // Anchor for plug-in placeholder text + auto-trip detection
  // Priority: last trip end values > last session odometer/range_unplug
  // Start point: if a trip was logged for the last charging session, use that trip's end values;
  // otherwise use that session's unplug values (odometer + range at unplug).
  const allTrips      = trips || [];
  const lastUnplugSes = [...sessions].reverse().find(s => s.unplug_ts) || null;
  const sesTrips      = lastUnplugSes ? allTrips.filter(t => t.charging_session_ref === lastUnplugSes.plugin_ts) : [];
  const lastTrip      = sesTrips.length > 0 ? sesTrips[sesTrips.length - 1] : null;
  const anchorOdo     = lastTrip ? lastTrip.end_odometer : (lastUnplugSes?.odometer     ?? null);
  const anchorRange   = lastTrip ? lastTrip.end_range    : (lastUnplugSes?.range_unplug ?? null);

  useEffect(() => { setMode(hasOpen ? "end" : "start"); }, [hasOpen]);

  const showToast = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const ts = dubaiISO();

      if (mode === "start") {
        if (!form.odometer || !form.range_plugin) { showToast("Odometer and range required", "error"); setSubmitting(false); return; }

        const newOdo   = Number(form.odometer);
        const newRange = Number(form.range_plugin);
        let updated    = [...sessions];

        // Update kms_driven on previous session's charge row
        if (updated.length > 0) {
          const lastIdx  = updated.length - 1;
          const last     = updated[lastIdx];
          if (last.kms_driven == null) {
            const kms_driven = newOdo - Number(last.odometer);
            const range_used = (last.range_unplug != null) ? last.range_unplug - newRange : null;
            const kwh_used   = (last.kwh_added != null && range_used != null && last.range_added != null && last.range_added !== 0)
              ? parseFloat((last.kwh_added * range_used / last.range_added).toFixed(3)) : null;
            updated[lastIdx] = { ...last, kms_driven, range_used, kwh_used };
            await updateRow(lastIdx, updated[lastIdx]);
          }
        }

        // Auto-log trip if odometer moved since anchor
        if (anchorOdo != null && newOdo > anchorOdo) {
          const prevSession = updated.length > 0 ? updated[updated.length - 1] : null;
          const kmDriven    = newOdo - anchorOdo;
          const rangeUsed   = anchorRange != null ? anchorRange - newRange : null;
          const rangeLostPct = (rangeUsed != null && rangeUsed > 0)
            ? parseFloat(((rangeUsed - kmDriven) / rangeUsed * 100).toFixed(1))
            : null;
          const autoTrip = {
            trip_datetime:        ts,
            charging_session_ref: prevSession?.plugin_ts ?? ts,
            start_odometer:       anchorOdo,
            end_odometer:         newOdo,
            km_driven:            kmDriven,
            start_range:          anchorRange,
            end_range:            newRange,
            range_used:           rangeUsed,
            range_lost_pct:       rangeLostPct,
          };
          await appendTrip(autoTrip);
          setTrips(prev => [...prev, autoTrip]);
        }

        const newRow = {
          id: Date.now(), datetime: displayDate,
          odometer: newOdo, range_plugin: newRange,
          range_unplug: null, kwh_added: null, range_added: null,
          range_used: null, kms_driven: null, cost_aed: null, kwh_used: null,
          plugin_ts: ts, unplug_ts: null,
        };
        await appendRow(newRow);
        setSessions([...updated, newRow]);
        showToast("Plug-in logged ✓");
        setForm({ odometer: "", range_plugin: "", range_unplug: "", kwh_added: "", cost: "" });
        setDateVal(nowDubai());

      } else {
        if (!lastOpen) { showToast("No open session found", "error"); return; }
        if (!form.range_unplug || !form.kwh_added) { showToast("Range and kWh required", "error"); return; }

        const kwh       = Number(form.kwh_added);
        const range_add = Number(form.range_unplug) - lastOpen.range_plugin;
        const costVal   = costMode === "manual" && form.cost ? Number(form.cost) : parseFloat((kwh * 0.23).toFixed(2));
        const openIdx   = sessions.findIndex(s => s.id === lastOpen.id);
        const updated   = sessions.map((s, i) => i === openIdx ? {
          ...s,
          range_unplug: Number(form.range_unplug),
          kwh_added:    kwh,
          range_added:  range_add,
          cost_aed:     costVal,
          unplug_ts:    ts,
          // range_used and kwh_used remain null until next plug-in
          range_used:   null,
          kwh_used:     null,
        } : s);
        await updateRow(openIdx, updated[openIdx]);
        setSessions(updated);
        showToast(`Charge complete — AED ${costVal} ✓`);
        setForm({ odometer: "", range_plugin: "", range_unplug: "", kwh_added: "", cost: "" });
        setDateVal(nowDubai());
        setMode("start");
      }
    } catch (e) {
      showToast("Sync failed — check connection", "error");
      console.error(e);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div style={{ display: "flex", gap: 10, marginBottom: 24, justifyContent: "center" }}>
        <Pill label="PLUG IN" active={mode === "start"} onClick={() => setMode("start")} disabled={hasOpen} />
        <Pill label="UNPLUG"  active={mode === "end"}   onClick={() => setMode("end")}   disabled={!hasOpen} />
      </div>

      {hasOpen && (
        <div style={{ background: T.redGlow, border: `1px solid ${T.redDim}`, borderRadius: 10, padding: "12px 16px", marginBottom: 20, display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 8, height: 8, borderRadius: "50%", background: T.red, boxShadow: `0 0 8px ${T.red}`, flexShrink: 0 }} />
          <span style={{ color: T.text, fontFamily: T.font, fontSize: 13 }}>
            Charging since <strong>{lastOpen.datetime}</strong> · {lastOpen.range_plugin} km at plug-in
          </span>
        </div>
      )}

      <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 14, padding: "24px 20px" }}>
        {mode === "start" && (
          <>
            <div style={{ marginBottom: 18 }}>
              <label style={{ display: "block", color: T.muted, fontSize: 11, fontFamily: T.font, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 6 }}>Date & Time (Dubai)</label>
              <div onClick={() => setShowPicker(true)} style={{ width: "100%", background: T.surface, border: `1px solid ${T.border}`, borderRadius: 8, padding: "12px 14px", color: T.text, fontFamily: T.mono, fontSize: 15, cursor: "pointer", display: "flex", justifyContent: "space-between", boxSizing: "border-box" }}>
                <span>{displayDate}</span><span style={{ color: T.muted }}>✎</span>
              </div>
            </div>
            <Field label="Odometer (km)"        value={form.odometer}     onChange={f("odometer")}     type="number" placeholder={anchorOdo   ? `> ${anchorOdo}`   : "e.g. 4545"} />
            <Field label="Range at Plug-in (km)" value={form.range_plugin} onChange={f("range_plugin")} type="number" placeholder={anchorRange ? `< ${anchorRange}` : "e.g. 85"} />
          </>
        )}
        {mode === "end" && (
          <>
            <Field label="Range at Unplug (km)" value={form.range_unplug} onChange={f("range_unplug")} type="number" placeholder="e.g. 352" />
            <Field label="kWh Added"             value={form.kwh_added}   onChange={f("kwh_added")}   type="number" placeholder="e.g. 36" />
            <div style={{ marginBottom: 18 }}>
              <label style={{ color: T.muted, fontSize: 11, fontFamily: T.font, letterSpacing: "0.08em", textTransform: "uppercase", display: "block", marginBottom: 8 }}>Cost (AED)</label>
              <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                <Pill label="Auto (0.23/kWh)" active={costMode === "auto"}   onClick={() => setCostMode("auto")} />
                <Pill label="Manual"          active={costMode === "manual"} onClick={() => setCostMode("manual")} />
              </div>
              {costMode === "auto" && form.kwh_added && (
                <div style={{ color: T.muted, fontFamily: T.mono, fontSize: 13 }}>= AED <strong style={{ color: T.text }}>{(Number(form.kwh_added) * 0.23).toFixed(2)}</strong></div>
              )}
              {costMode === "manual" && <Field value={form.cost} onChange={f("cost")} type="number" placeholder="Enter total cost" />}
            </div>
          </>
        )}
        <button onClick={handleSubmit} disabled={submitting} style={{
          width: "100%", padding: 14, borderRadius: 10, background: submitting ? T.redDim : T.red,
          border: "none", color: "#fff", fontFamily: T.font, fontSize: 14, fontWeight: 700,
          letterSpacing: "0.08em", textTransform: "uppercase", cursor: submitting ? "not-allowed" : "pointer",
          boxShadow: `0 0 24px ${T.redGlow}`, marginTop: 4,
        }}>
          {submitting ? "Saving…" : mode === "start" ? "Log Plug-in" : "Log Charge Complete"}
        </button>
      </div>
      {showPicker && <DateTimePicker value={dateVal} onChange={setDateVal} onClose={() => setShowPicker(false)} />}
    </div>
  );
};

// ── History Screen ─────────────────────────────────────────────────────────
const HistoryScreen = ({ sessions }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
    {[...sessions].reverse().map(s => {
      const isOpen = !s.unplug_ts;
      return (
        <div key={s.id} style={{ background: T.card, border: `1px solid ${isOpen ? T.redDim : T.border}`, borderRadius: 12, padding: "16px 18px", boxShadow: isOpen ? `0 0 16px ${T.redGlow}` : "none" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ color: T.muted, fontFamily: T.font, fontSize: 12 }}>{s.datetime}</div>
            {isOpen
              ? <span style={{ background: T.redGlow, border: `1px solid ${T.red}`, color: T.red, borderRadius: 999, padding: "2px 10px", fontSize: 11, fontFamily: T.font, fontWeight: 600 }}>CHARGING</span>
              : <span style={{ color: T.success, fontSize: 11, fontFamily: T.font, fontWeight: 600 }}>COMPLETE</span>
            }
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10 }}>
            {[
              ["ODO",        s.odometer     ? `${s.odometer} km`                                    : "—"],
              ["PLUG-IN",    s.range_plugin ? `${s.range_plugin} km`                                : "—"],
              ["UNPLUG",     s.range_unplug ? `${s.range_unplug} km`                                : "—"],
              ["kWh ADDED",  s.kwh_added    ?? "—"],
              ["RANGE ADDED",s.range_added  ? `${s.range_added} km`                                 : "—"],
              ["RANGE USED", s.range_used   ? `${s.range_used} km`                                  : "—"],
              ["KM DRIVEN",  s.kms_driven   != null ? `${s.kms_driven} km`                          : "—"],
              ["COST",       s.cost_aed     ? `AED ${s.cost_aed}`                                   : "—"],
              ["kWh USED",   s.kwh_used     != null ? `${Number(s.kwh_used).toFixed(1)}`            : "—"],
              ["EFF",        s.kms_driven && s.range_used ? `${(s.kms_driven/s.range_used).toFixed(2)} km/km` : "—"],
            ].map(([l, v]) => (
              <div key={l}>
                <div style={{ color: T.dim, fontSize: 10, fontFamily: T.font, letterSpacing: "0.06em" }}>{l}</div>
                <div style={{ color: T.text, fontSize: 12, fontFamily: T.mono, fontWeight: 600, marginTop: 2 }}>{v}</div>
              </div>
            ))}
          </div>
        </div>
      );
    })}
  </div>
);

// ── Analytics Screen ───────────────────────────────────────────────────────
const AnalyticsScreen = ({ sessions, trips }) => {
  // Sessions with unplug recorded (charge complete) — for cost, range added
  const unplugged  = sessions.filter(s => s.range_unplug != null);
  // Sessions with kms_driven filled (next plug-in logged) — for driven/efficiency stats
  const withDriven = sessions.filter(s => s.range_unplug != null && s.kms_driven != null);

  // Totals
  const totalRangeAdded = unplugged.reduce ((a, s) => a + (toN(s.range_added) || 0), 0);
  const totalCost       = unplugged.reduce ((a, s) => a + (toN(s.cost_aed)    || 0), 0);
  const totalKmDriven   = withDriven.reduce((a, s) => a + (toN(s.kms_driven)  || 0), 0);
  const totalKwhUsed    = withDriven.reduce((a, s) => a + (toN(s.kwh_used)    || 0), 0);
  const totalRangeUsed  = withDriven.reduce((a, s) => a + (toN(s.range_used)  || 0), 0);
  const avgEffKwh       = totalKmDriven && totalKwhUsed   ? (totalKwhUsed / totalKmDriven * 100).toFixed(2) : "—";
  const rangeLostPct    = totalRangeUsed ? ((totalRangeUsed - totalKmDriven) / totalRangeUsed * 100).toFixed(1) : "—";

  // Last 5 — only sessions with kms_driven
  const last5 = withDriven.slice(-5).map(s => ({
    name:          s.datetime ? s.datetime.slice(0,6) : "",
    "Range Used":  toN(s.range_used)  || 0,
    "km Driven":   toN(s.kms_driven)  || 0,
  }));

  // Monthly cost — use unplugged sessions (cost is known after unplug)
  const costMap = {};
  unplugged.forEach(s => {
    const m = monthLabel(s.plugin_ts || s.datetime);
    if (!m) return;
    costMap[m] = (costMap[m] || 0) + (toN(s.cost_aed) || 0);
  });
  const monthlyData = Object.entries(costMap).map(([month, cost]) => ({ month, cost: parseFloat(cost.toFixed(2)) }));

  // Monthly efficiency — only sessions with kms_driven and range_used
  const effMap = {}, effRangeMap = {}, effCount = {}; //const effMap = {}, effCount = {};
  withDriven.forEach(s => {
    if (s.kms_driven && s.range_used) {
      const m = monthLabel(s.plugin_ts || s.datetime);
      if (!m) return;
      // effMap[m]   = (effMap[m]   || 0) + (toN(s.kms_driven) / toN(s.range_used));
      effMap[m]      = (effMap[m]      || 0) + toN(s.kms_driven);
      effRangeMap[m] = (effRangeMap[m] || 0) + toN(s.range_used);
      // effCount[m] = (effCount[m] || 0) + 1;
    }
  });
  const effData = Object.entries(effMap).map(([month, sumKm]) => ({ month, efficiency: parseFloat((sumKm / effRangeMap[month]).toFixed(3)) })); //const effData = Object.entries(effMap).map(([month, total]) => ({ month, efficiency: parseFloat((total / effCount[month]).toFixed(3)) }));

  // Monthly kWh/100km — actual (kWh_Used/kms_Driven) vs rated (kWh_Added/Range_Added)
  const kwhMapActualKwh = {}, kwhMapActualKm = {}, kwhMapRatedKwh = {}, kwhMapRatedRange = {};
  sessions.forEach(s => {
    const m = monthLabel(s.plugin_ts || s.datetime);
    if (!m) return;
    if (toN(s.kwh_added) && toN(s.range_added)) {
      kwhMapRatedKwh[m]   = (kwhMapRatedKwh[m]   || 0) + toN(s.kwh_added);
      kwhMapRatedRange[m] = (kwhMapRatedRange[m]  || 0) + toN(s.range_added);
    }
    if (toN(s.kwh_used) && toN(s.kms_driven)) {
      kwhMapActualKwh[m] = (kwhMapActualKwh[m] || 0) + toN(s.kwh_used);
      kwhMapActualKm[m]  = (kwhMapActualKm[m]  || 0) + toN(s.kms_driven);
    }
  });
  const allKwhMonths = Array.from(new Set([...Object.keys(kwhMapRatedKwh), ...Object.keys(kwhMapActualKwh)]));
  const kwhData = allKwhMonths.map(month => ({
    month,
    actual: kwhMapActualKm[month]    ? parseFloat((kwhMapActualKwh[month] / kwhMapActualKm[month] * 100).toFixed(2))  : null,
    rated:  kwhMapRatedRange[month]  ? parseFloat((kwhMapRatedKwh[month]  / kwhMapRatedRange[month] * 100).toFixed(2)) : null,
  }));
  
  const STATS = [
    { label: "Total Range Added/Used", value: `${fmt(totalRangeAdded, 0)}/${fmt(totalRangeUsed, 0)}`, unit: "km", color: T.coral  },
    { label: "Total Spent",       value: fmt(totalCost, 2),       unit: "AED",   color: T.amber  },
    { label: "Total km Driven",   value: fmt(totalKmDriven, 0),   unit: "km",    color: T.orange },
    { label: "Total kWh Used",    value: fmt(totalKwhUsed, 1),    unit: "kWh",   color: T.cyan   },
    { label: "Avg Eff kWh/100km", value: avgEffKwh,               unit: "kWh",   color: T.coral  },
    { label: "Range Lost",        value: rangeLostPct,            unit: "%",     color: T.cyan   },
  ];

  return (
    <div>
      {/* Summary Stats — 2 per row */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 20 }}>
        {STATS.map(s => <StatCard key={s.label} label={s.label} value={s.value} unit={s.unit} color={s.color} />)}
      </div>

      {/* Last 5: Range Used vs km Driven */}
      <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 12, padding: "18px 14px", marginBottom: 14 }}>
        <div style={{ color: T.muted, fontSize: 11, fontFamily: T.font, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 14 }}>Last 5 — Range Used vs km Driven</div>
        <ResponsiveContainer width="100%" height={190}>
          <BarChart data={last5} barGap={4}>
            <CartesianGrid strokeDasharray="3 3" stroke={T.border} />
            <XAxis dataKey="name" tick={{ fill: T.muted, fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: T.muted, fontSize: 11, fontFamily: T.mono }} axisLine={false} tickLine={false} />
            <Tooltip content={<CustomTooltip />} />
            <Legend wrapperStyle={{ color: T.muted, fontSize: 11 }} />
            <Bar dataKey="Range Used" fill={T.coral}  radius={[4,4,0,0]} />
            <Bar dataKey="km Driven"  fill={T.amber}  radius={[4,4,0,0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Monthly Cost */}
      <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 12, padding: "18px 14px", marginBottom: 14 }}>
        <div style={{ color: T.muted, fontSize: 11, fontFamily: T.font, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 14 }}>Monthly Charging Cost (AED)</div>
        <ResponsiveContainer width="100%" height={170}>
          <BarChart data={monthlyData}>
            <CartesianGrid strokeDasharray="3 3" stroke={T.border} />
            <XAxis dataKey="month" tick={{ fill: T.muted, fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: T.muted, fontSize: 11, fontFamily: T.mono }} axisLine={false} tickLine={false} />
            <Tooltip content={<CustomTooltip />} />
            <Bar dataKey="cost" fill={T.orange} radius={[4,4,0,0]} name="Cost AED" />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Monthly Efficiency */}
      <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 12, padding: "18px 14px", marginBottom: 14 }}>
        <div style={{ color: T.muted, fontSize: 11, fontFamily: T.font, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 14 }}>Monthly Avg Efficiency (km/Range)</div>
        <ResponsiveContainer width="100%" height={170}>
          <LineChart data={effData}>
            <CartesianGrid strokeDasharray="3 3" stroke={T.border} />
            <XAxis dataKey="month" tick={{ fill: T.muted, fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: T.muted, fontSize: 11, fontFamily: T.mono }} axisLine={false} tickLine={false} domain={["auto","auto"]} />
            <Tooltip content={<CustomTooltip />} />
            <Line type="monotone" dataKey="efficiency" stroke={T.cyan} strokeWidth={2} dot={{ fill: T.cyan, r: 4 }} name="km/Range" />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* NEW: Monthly kWh/100km — Actual vs Rated */}
      <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 12, padding: "18px 14px", marginBottom: 14 }}>
        <div style={{ color: T.muted, fontSize: 11, fontFamily: T.font, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 14 }}>Monthly kWh / 100km — Actual vs Rated</div>
        <ResponsiveContainer width="100%" height={190}>
          <BarChart data={kwhData} barGap={4}>
            <CartesianGrid strokeDasharray="3 3" stroke={T.border} />
            <XAxis dataKey="month" tick={{ fill: T.muted, fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: T.muted, fontSize: 11, fontFamily: T.mono }} axisLine={false} tickLine={false} />
            <Tooltip content={<CustomTooltip />} />
            <Legend wrapperStyle={{ color: T.muted, fontSize: 11 }} />
            <Bar dataKey="actual" fill={T.orange} radius={[4,4,0,0]} name="Actual kWh/100km" />
            <Bar dataKey="rated"  fill={T.cyan}   radius={[4,4,0,0]} name="Rated kWh/100km" />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* NEW: Per-trip Range Lost % line chart */}
      <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 12, padding: "18px 14px" }}>
        <div style={{ color: T.muted, fontSize: 11, fontFamily: T.font, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 14 }}>Per-Trip Range Lost %</div>
        {trips && trips.length > 0 ? (
          <ResponsiveContainer width="100%" height={170}>
            <LineChart data={trips.slice(-10).map(t => {
              const d = t.trip_datetime ? new Date(t.trip_datetime) : null;
              const name = d && !isNaN(d) ? `${String(d.getDate()).padStart(2,"0")}-${MONTHS[d.getMonth()]}` : (t.trip_datetime ? t.trip_datetime.slice(0,6) : "");
              return { name, "Range Lost %": t.range_lost_pct != null ? parseFloat(Number(t.range_lost_pct).toFixed(1)) : null };
            })}>
              <CartesianGrid strokeDasharray="3 3" stroke={T.border} />
              <XAxis dataKey="name" tick={{ fill: T.muted, fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: T.muted, fontSize: 11, fontFamily: T.mono }} axisLine={false} tickLine={false} domain={["auto","auto"]} />
              <Tooltip content={<CustomTooltip />} />
              <Line type="monotone" dataKey="Range Lost %" stroke={T.coral} strokeWidth={2} dot={{ fill: T.coral, r: 4 }} name="Range Lost %" />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div style={{ height: 100, display: "flex", alignItems: "center", justifyContent: "center", color: T.dim, fontSize: 13, fontFamily: T.font }}>
            No trip data yet — log trips to see Range Lost % trend
          </div>
        )}
      </div>
    </div>
  );
};

// ── Trips Screen ───────────────────────────────────────────────────────────
const TripsScreen = ({ sessions, trips, setTrips, setToast }) => {
  const [tripMode, setTripMode] = useState("log");
  const [form, setForm]         = useState({ odometer: "", range: "" });
  const [submitting, setSubmitting] = useState(false);
  const f = k => v => setForm(p => ({ ...p, [k]: v }));

  // Auto-detect most recent unplugged session (has unplug_ts, newest first)
  const lastUnplugged = [...sessions].reverse().find(s => s.unplug_ts);

  // Base for next trip: last trip in this session, or the session unplug values
  const sessionTrips = lastUnplugged
    ? trips.filter(t => t.charging_session_ref === lastUnplugged.plugin_ts)
    : [];
  const lastTrip        = sessionTrips.length > 0 ? sessionTrips[sessionTrips.length - 1] : null;
  const baseOdo         = lastTrip ? lastTrip.end_odometer  : lastUnplugged?.odometer    ?? null;
  const baseRange       = lastTrip ? lastTrip.end_range      : lastUnplugged?.range_unplug ?? null;
  const sessionRangeUsed = sessionTrips.reduce((a, t) => a + (t.range_used || 0), 0);
  const sessionKmDriven  = sessionTrips.reduce((a, t) => a + (t.km_driven  || 0), 0);
  const sessionLostPct   = sessionRangeUsed > 0
    ? ((sessionRangeUsed - sessionKmDriven) / sessionRangeUsed * 100).toFixed(1)
    : null;

  const showToast = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const handleSave = async () => {
    if (submitting) return;
    if (!form.odometer || !form.range) { showToast("Odometer and range required", "error"); return; }
    if (!lastUnplugged)               { showToast("No unplugged session found", "error"); return; }
    if (baseOdo == null || baseRange == null) { showToast("Session base values missing", "error"); return; }

    const endOdo   = Number(form.odometer);
    const endRange = Number(form.range);
    const kmDriven   = endOdo   - baseOdo;
    const rangeUsed  = baseRange - endRange;

    if (kmDriven <= 0)  { showToast("End odometer must be greater than start", "error"); return; }
    if (rangeUsed <= 0) { showToast("End range must be less than start range", "error"); return; }

    const rangeLostPct = parseFloat(((rangeUsed - kmDriven) / rangeUsed * 100).toFixed(1));

    const trip = {
      trip_datetime:        dubaiISO(),
      charging_session_ref: lastUnplugged.plugin_ts,
      start_odometer:       baseOdo,
      end_odometer:         endOdo,
      km_driven:            kmDriven,
      start_range:          baseRange,
      end_range:            endRange,
      range_used:           rangeUsed,
      range_lost_pct:       rangeLostPct,
    };

    setSubmitting(true);
    try {
      await appendTrip(trip);
      setTrips(prev => [...prev, trip]);
      showToast("Trip logged ✓");
      setForm({ odometer: "", range: "" });
    } catch (e) {
      showToast("Sync failed — check connection", "error");
      console.error(e);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      {/* LOG / VIEW toggle */}
      <div style={{ display: "flex", gap: 10, marginBottom: 20, justifyContent: "center" }}>
        <Pill label="LOG"  active={tripMode === "log"}  onClick={() => setTripMode("log")}  />
        <Pill label="VIEW" active={tripMode === "view"} onClick={() => setTripMode("view")} />
      </div>

      {tripMode === "log" && (
        <>
          {/* Session context banner */}
          {lastUnplugged ? (
            <div style={{ background: T.redGlow, border: `1px solid ${T.redDim}`, borderLeft: `3px solid ${T.red}`, borderRadius: 10, padding: "12px 16px", marginBottom: 20 }}>
              <div style={{ color: T.muted, fontSize: 10, fontFamily: T.font, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 4 }}>Current Session</div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ color: T.text, fontFamily: T.font, fontSize: 13 }}>Unplugged {lastUnplugged.datetime}</div>
                  <div style={{ color: T.muted, fontSize: 12, fontFamily: T.mono, marginTop: 2 }}>
                    Base odo: {baseOdo} km · Start range: {baseRange} km
                    {sessionTrips.length > 0 && <span> · Trip {sessionTrips.length + 1}</span>}
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ color: T.red, fontFamily: T.mono, fontSize: 20, fontWeight: 700 }}>{baseRange}</div>
                  <div style={{ color: T.muted, fontSize: 10, textTransform: "uppercase", letterSpacing: "0.06em" }}>km range left</div>
                </div>
              </div>
              {sessionTrips.length > 0 && (
                <>
                  <div style={{ borderTop: `1px solid ${T.redDim}`, margin: "10px 0 12px" }} />
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
                    {[
                      { label: "Trips done",  value: sessionTrips.length,                          color: T.coral  },
                      { label: "Range used",  value: `${sessionRangeUsed} km`,                     color: T.amber  },
                      { label: "km driven",   value: `${sessionKmDriven} km`,                      color: T.orange },
                      { label: "Lost %",      value: sessionLostPct != null ? `${sessionLostPct}%` : "—", color: T.cyan },
                    ].map(({ label, value, color }) => (
                      <div key={label}>
                        <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: T.dim, marginBottom: 3 }}>{label}</div>
                        <div style={{ fontSize: 15, fontWeight: 700, fontFamily: T.mono, color }}>{value}</div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 10, padding: "12px 16px", marginBottom: 20, color: T.dim, fontSize: 13, fontFamily: T.font }}>
              No unplugged session found. Log a charge first.
            </div>
          )}

          {/* Form */}
          <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 14, padding: "24px 20px" }}>
            <Field label="End Odometer (km)"  value={form.odometer} onChange={f("odometer")} type="number" placeholder={baseOdo ? `> ${baseOdo}` : "e.g. 4885"} />
            <Field label="Range Now (km)"      value={form.range}    onChange={f("range")}    type="number" placeholder={baseRange ? `< ${baseRange}` : "e.g. 411"} />
            <button onClick={handleSave} disabled={submitting} style={{
              width: "100%", padding: 14, borderRadius: 10,
              background: submitting ? T.redDim : T.red,
              border: "none", color: "#fff", fontFamily: T.font, fontSize: 14, fontWeight: 700,
              letterSpacing: "0.08em", textTransform: "uppercase",
              cursor: submitting ? "not-allowed" : "pointer",
              boxShadow: `0 0 24px ${T.redGlow}`, marginTop: 4,
            }}>
              {submitting ? "Saving…" : "Save Trip"}
            </button>
          </div>
        </>
      )}

      {tripMode === "view" && (
        <>
          {trips.length === 0 ? (
            <div style={{ color: T.dim, fontSize: 13, fontFamily: T.font, textAlign: "center", padding: 40 }}>
              No trips logged yet
            </div>
          ) : (
            <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 12, overflow: "hidden" }}>
              {/* Table header */}
              <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr 1fr", padding: "9px 14px", background: T.surface, borderBottom: `1px solid ${T.border}` }}>
                {["Date", "Range Used", "km Driven", "Lost %"].map(h => (
                  <div key={h} style={{ fontSize: 9, letterSpacing: "0.1em", textTransform: "uppercase", color: T.dim, textAlign: h === "Date" ? "left" : "right" }}>{h}</div>
                ))}
              </div>
              {/* Rows — newest first */}
              {[...trips].reverse().map((t, i) => {
                const isGood = t.range_lost_pct != null && t.range_lost_pct <= 20;
                return (
                  <div key={i} style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr 1fr", padding: "11px 14px", borderBottom: `1px solid ${T.border}`, alignItems: "center" }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: T.text, fontFamily: T.mono }}>
                        {t.trip_datetime ? t.trip_datetime.slice(0, 10) : "—"}
                      </div>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: T.amber, fontFamily: T.mono, textAlign: "right" }}>{t.range_used ?? "—"} km</div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: T.text,  fontFamily: T.mono, textAlign: "right" }}>{t.km_driven  ?? "—"} km</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: isGood ? T.cyan : T.coral, fontFamily: T.mono, textAlign: "right" }}>
                      {t.range_lost_pct != null ? `${t.range_lost_pct}%` : "—"}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};

// ── Auth Screen ────────────────────────────────────────────────────────────
const AuthScreen = ({ onSignIn, error }) => (
  <div style={{ minHeight: "100vh", background: T.bg, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24 }}>
    <TeslaLogo />
    <div style={{ marginTop: 20, marginBottom: 8, fontSize: 22, fontWeight: 700, fontFamily: T.font, letterSpacing: "0.04em" }}>Garuda Tracker</div>
    <div style={{ color: T.muted, fontSize: 13, fontFamily: T.font, marginBottom: 40, textAlign: "center" }}>Sign in with Google to load your charging data from Google Sheets.</div>
    <button onClick={onSignIn} style={{ background: T.red, border: "none", color: "#fff", padding: "14px 32px", borderRadius: 10, fontSize: 15, fontWeight: 700, fontFamily: T.font, cursor: "pointer", boxShadow: `0 0 24px ${T.redGlow}` }}>
      Sign in with Google
    </button>
    {error && <div style={{ color: T.red, fontSize: 12, fontFamily: T.font, marginTop: 16 }}>{error}</div>}
  </div>
);

// ── App Shell ──────────────────────────────────────────────────────────────
export default function App() {
  const [authed,   setAuthed]   = useState(false);
  const [loading,  setLoading]  = useState(true);
  const [authErr,  setAuthErr]  = useState("");
  const [sessions, setSessions] = useState([]);
  const [trips,    setTrips]    = useState([]);
  const [tab,      setTab]      = useState("log");
  const [toast,    setToast]    = useState(null);
  const isCharging = sessions.some(s => !s.unplug_ts);

  useEffect(() => {
    initGapi().then(() => setLoading(false)).catch(() => setLoading(false));
  }, []);

  const handleSignIn = async () => {
    try {
      setAuthErr("");
      await signIn();
      const [rows, tripRows] = await Promise.all([readRows(), readTrips()]);
      setSessions(rows);
      setTrips(tripRows);
      setAuthed(true);
    } catch (e) {
      setAuthErr("Something went wrong. Please try again.");
      console.error(e);
    }
  };

  const handleSignOut = () => { signOut(); setAuthed(false); setSessions([]); };

  if (loading) return (
    <div style={{ minHeight: "100vh", background: T.bg, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ color: T.muted, fontFamily: T.font, fontSize: 13 }}>Loading…</div>
    </div>
  );

  if (!authed) return <AuthScreen onSignIn={handleSignIn} error={authErr} />;

  const NAV = [
    { id: "log",       label: "Log",       icon: "⚡" },
    { id: "history",   label: "History",   icon: "📋" },
    { id: "trips",     label: "Trips",     icon: "🛣️" },
    { id: "analytics", label: "Analytics", icon: "📊" },
  ];

  return (
    <div style={{ background: T.bg, minHeight: "100vh", color: T.text, fontFamily: T.font, maxWidth: 480, margin: "0 auto", position: "relative" }}>
      <style>{`*{box-sizing:border-box}input[type=number]::-webkit-inner-spin-button{opacity:.3}@keyframes fadeIn{from{opacity:0;transform:translateX(-50%) translateY(10px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}`}</style>

      {/* Header */}
      <div style={{ padding: "18px 20px 14px", display: "flex", alignItems: "center", gap: 12, borderBottom: `1px solid ${T.border}` }}>
        <TeslaLogo />
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: "0.04em" }}>Garuda</div>
          <div style={{ fontSize: 10, color: T.muted, letterSpacing: "0.06em" }}>MODEL 3 · TRIP TRACKER</div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          {isCharging && <span style={{ color: T.red, fontFamily: T.font, fontSize: 10, fontWeight: 600, letterSpacing: "0.06em" }}>CHARGING</span>}
          <div style={{ width: 8, height: 8, borderRadius: "50%", background: isCharging ? T.red : T.dim, boxShadow: isCharging ? `0 0 8px ${T.red}` : "none" }} />
          <button onClick={handleSignOut} style={{ background: "none", border: `1px solid ${T.border}`, color: T.dim, borderRadius: 6, padding: "4px 8px", fontSize: 10, fontFamily: T.font, cursor: "pointer" }}>Sign out</button>
        </div>
      </div>

      {/* Content */}
      <div style={{ padding: "20px 16px 90px" }}>
        {tab === "log"       && <LogScreen sessions={sessions} setSessions={setSessions} trips={trips} setTrips={setTrips} setToast={setToast} />}
        {tab === "history"   && <HistoryScreen sessions={sessions} />}
        {tab === "trips"     && <TripsScreen sessions={sessions} trips={trips} setTrips={setTrips} setToast={setToast} />}
        {tab === "analytics" && <AnalyticsScreen sessions={sessions} trips={trips} />}
      </div>

      {/* Bottom Nav */}
      <div style={{ position: "fixed", bottom: 0, left: "50%", transform: "translateX(-50%)", width: "100%", maxWidth: 480, background: T.surface, borderTop: `1px solid ${T.border}`, display: "flex", justifyContent: "space-around", padding: "10px 0 16px" }}>
        {NAV.map(n => (
          <button key={n.id} onClick={() => setTab(n.id)} style={{ background: "none", border: "none", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 4, color: tab === n.id ? T.red : T.dim, fontFamily: T.font, fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", transition: "color 0.2s" }}>
            <span style={{ fontSize: 20 }}>{n.icon}</span>
            {n.label}
          </button>
        ))}
      </div>

      {toast && <Toast msg={toast.msg} type={toast.type} />}
    </div>
  );
}
