"use client";

import {
  Activity, ArrowDownRight, ArrowUpRight, BarChart3, CalendarDays, Check,
  ChevronDown, CircleHelp, Database, Download, FlaskConical, Gauge,
  History, LayoutDashboard, RotateCcw, Sparkles, TrendingUp, Zap,
} from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import ThemeToggle from "./theme-toggle";

const datasetUrl = "https://www.kaggle.com/datasets/husniahmed/sl-monthly-household-electricity-forecasting";
const storageKey = "voltcast-forecast-history-v1";
const maxUsage = 3.4028234663852886e38;
const fields = [
  { key: "usage_lag_1", label: "Most recent month", detail: "Last completed month" },
  { key: "usage_lag_2", label: "Previous month", detail: "Two months ago" },
  { key: "usage_lag_3", label: "Third month", detail: "Three months ago" },
] as const;
type ReadingKey = (typeof fields)[number]["key"];
type Readings = Record<ReadingKey, number>;
type ReadingFields = Record<ReadingKey, string>;
type Forecast = { forecast: number; last_month: number };
type Entry = { id: string; timestamp: string; readings: Readings; prediction: Forecast };
type Metrics = { mae: number; rmse: number; r2: number | null };
type Comparison = { baseline: Metrics; catboost: Metrics };
type ModelInfo = {
  name: string;
  test_window: { start_month: string; end_month: string; rows: number };
  scores: Comparison;
  monthly_scores: Record<string, Comparison & { rows: number }>;
  dataset_url: string;
};
type Tab = "forecast" | "history" | "model";

const presets: { label: string; readings: Readings }[] = [
  { label: "Typical household", readings: { usage_lag_1: 128, usage_lag_2: 142, usage_lag_3: 116 } },
  { label: "Lower electricity use", readings: { usage_lag_1: 58, usage_lag_2: 64, usage_lag_3: 51 } },
  { label: "Higher electricity use", readings: { usage_lag_1: 285, usage_lag_2: 242, usage_lag_3: 219 } },
];
const nav = [
  { key: "forecast", label: "Forecast workspace", shortLabel: "Forecast", icon: LayoutDashboard },
  { key: "history", label: "Scenario history", shortLabel: "History", icon: History },
  { key: "model", label: "Model performance", shortLabel: "Performance", icon: BarChart3 },
] as const;
const oneDecimal = new Intl.NumberFormat("en", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const compact = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat("en");
const monthFormat = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });

function toFields(values: Readings): ReadingFields {
  return {
    usage_lag_1: String(values.usage_lag_1),
    usage_lag_2: String(values.usage_lag_2),
    usage_lag_3: String(values.usage_lag_3),
  };
}

async function waitForService(onStarting: () => void, signal?: AbortSignal) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const response = await fetch("/api/health", { cache: "no-store", signal });
    if (response.ok) return;
    if (response.status !== 503) throw new Error("The forecast service is unavailable.");
    onStarting();
    await new Promise((resolve) => window.setTimeout(resolve, 2_500));
  }
  throw new Error("The forecast service is still unavailable. Try again in a moment.");
}

async function requestForecast(readings: Readings, onStarting?: () => void, signal?: AbortSignal): Promise<Forecast> {
  const send = () => fetch("/api/predict", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(readings),
    signal,
  });
  let response = await send();
  if (response.status === 503 && onStarting) {
    onStarting();
    await waitForService(onStarting, signal);
    response = await send();
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(typeof payload.detail === "string" ? payload.detail : "Check your readings and try again.");
  }
  return response.json();
}

async function requestModel(signal?: AbortSignal): Promise<ModelInfo> {
  const response = await fetch("/api/model", { signal });
  if (!response.ok) throw new Error("Model unavailable");
  return response.json();
}

function isStoredEntry(value: unknown): value is Entry {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Entry>;
  const readings = item.readings;
  return typeof item.id === "string" &&
    typeof item.timestamp === "string" &&
    Boolean(readings && fields.every(({ key }) => Number.isFinite(readings[key]))) &&
    Number.isFinite(item.prediction?.forecast) &&
    Number.isFinite(item.prediction?.last_month);
}

function monthLabel(value: string) {
  return monthFormat.format(new Date(`${value}-01T00:00:00Z`));
}

function TrendChart({ entry }: { entry: Entry }) {
  const [selected, setSelected] = useState(3);
  const points = [
    { label: "3 months ago", value: entry.readings.usage_lag_3 },
    { label: "2 months ago", value: entry.readings.usage_lag_2 },
    { label: "Last month", value: entry.readings.usage_lag_1 },
    { label: "Forecast", value: entry.prediction.forecast },
  ];
  const ceiling = Math.max(...points.map(({ value }) => value), 1);
  return (
    <div className="trend">
      <div className="trend-heading"><span>USAGE TREND</span><span className="trend-value">{points[selected].label} <strong>{compact.format(points[selected].value)} units</strong></span></div>
      <div className="bars">
        {points.map((point, index) => (
          <button
            type="button"
            className={`bar-button ${index === 3 ? "is-forecast" : ""}`}
            key={point.label}
            onClick={() => setSelected(index)}
            onFocus={() => setSelected(index)}
            onMouseEnter={() => setSelected(index)}
            aria-label={`${point.label}, ${compact.format(point.value)} units`}
            aria-pressed={selected === index}
          >
            <span className="bar-track"><span className="bar-fill" style={{ height: `${Math.max(2, (point.value / ceiling) * 100)}%` }} /></span>
            <span>{point.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ForecastPanel({ entry, loading }: { entry: Entry | null; loading: boolean }) {
  const change = entry ? entry.prediction.forecast - entry.prediction.last_month : 0;
  const Direction = change < 0 ? ArrowDownRight : ArrowUpRight;
  return (
    <section className="forecast-card" aria-labelledby="forecast-heading" aria-busy={loading}>
      <div className="result-content" aria-live="polite">
        <div className="result-header">
          <span className="result-icon"><TrendingUp size={21} /></span>
          <h2 id="forecast-heading">Next month’s forecast</h2>
        </div>
        {entry ? (
          <>
            <div className="estimate"><strong>{oneDecimal.format(entry.prediction.forecast)}</strong><span>units</span></div>
            <div className="result-meta">
              <span className="delta"><Direction size={15} />{change > 0 ? "+" : ""}{oneDecimal.format(change)} units</span>
              <span>vs. last month ({compact.format(entry.prediction.last_month)} units)</span>
            </div>
          </>
        ) : (
          <div className="waiting-result">
            <div className="estimate"><strong>—</strong><span>units</span></div>
            <p>{loading ? "Getting your forecast…" : "Generate a forecast to see your estimated usage."}</p>
          </div>
        )}
      </div>
      {entry ? <TrendChart key={entry.id} entry={entry} /> : <div className="empty-trend"><Activity size={24} /><span>Your usage trend will appear here.</span></div>}
    </section>
  );
}

function ModelSummary({ model, showDetails }: { model: ModelInfo | null; showDetails?: () => void }) {
  const improvement = model ? 100 * (1 - model.scores.catboost.mae / model.scores.baseline.mae) : null;
  return (
    <section className="panel model-summary" aria-labelledby="validation-heading">
      <div className="section-heading">
        <span className="icon-tile muted"><BarChart3 size={20} /></span>
        <div><h2 id="validation-heading">Model validation</h2><p>{model ? `${monthLabel(model.test_window.start_month)} – ${monthLabel(model.test_window.end_month)} holdout` : "Held-out performance"}</p></div>
        {showDetails && <button className="text-button" type="button" onClick={showDetails}>View evaluation</button>}
      </div>
      <div className="metrics">
        <div><span>Average absolute error</span><strong>{model?.scores.catboost.mae.toFixed(2) ?? "—"}</strong><small>electricity units · MAE</small></div>
        <div><span>MAE reduction</span><strong>{improvement === null ? "—" : `${improvement.toFixed(2)}%`}</strong><small>vs. last-month baseline</small></div>
        <div><span>Held-out forecasts</span><strong>{model ? integer.format(model.test_window.rows) : "—"}</strong><small>{model ? `${Object.keys(model.monthly_scores).length} unseen target months` : "test records"}</small></div>
      </div>
    </section>
  );
}

function ModelDetail({ model }: { model: ModelInfo | null }) {
  if (!model) return <div className="panel empty-state"><Gauge size={26} /><h2>Model metrics unavailable</h2><p>Check the forecast service and reload this page.</p></div>;
  return (
    <div className="detail-stack">
      <ModelSummary model={model} />
      <section className="panel detail-panel">
        <div className="section-heading"><span className="icon-tile"><Activity size={20} /></span><div><h2>Held-out comparison</h2><p>Both methods use the same test rows. Lower MAE and RMSE are better.</p></div></div>
        <div className="table-scroll"><table><thead><tr><th>Method</th><th>MAE</th><th>RMSE</th><th>R²</th></tr></thead>
          <tbody>{(["baseline", "catboost"] as const).map((method) => (
            <tr key={method}><th scope="row">{method === "baseline" ? "Last-month baseline" : "CatBoost"}</th>
              <td>{model.scores[method].mae.toFixed(2)}</td><td>{model.scores[method].rmse.toFixed(2)}</td><td>{model.scores[method].r2?.toFixed(3) ?? "—"}</td></tr>
          ))}</tbody></table></div>
      </section>
      <section className="panel detail-panel">
        <div className="section-heading"><span className="icon-tile"><CalendarDays size={20} /></span><div><h2>Performance by month</h2><p>Absolute errors are measured in electricity units.</p></div></div>
        <div className="table-scroll"><table><thead><tr><th>Target month</th><th>Records</th><th>Baseline MAE</th><th>CatBoost MAE</th></tr></thead>
          <tbody>{Object.entries(model.monthly_scores).map(([month, result]) => (
            <tr key={month}><th scope="row">{monthLabel(month)}</th><td>{integer.format(result.rows)}</td><td>{result.baseline.mae.toFixed(2)}</td><td>{result.catboost.mae.toFixed(2)}</td></tr>
          ))}</tbody></table></div>
      </section>
      <section className="panel detail-panel methodology">
        <div className="section-heading"><span className="icon-tile"><Database size={20} /></span><div><h2>Dataset and scope</h2><p>Residential electricity usage from LIRNEasia’s RECON-SL dataset.</p></div></div>
        <p>The model uses three consecutive readings. It was evaluated on three later months from participating Sri Lankan households. Your result is a point estimate. Seasonal changes or unusual usage can reduce accuracy.</p>
        <a href={model.dataset_url} target="_blank" rel="noreferrer" className="text-button">View Kaggle dataset</a>
      </section>
    </div>
  );
}

function HistoryPanel({ items, onRestore, onClear }: { items: Entry[]; onRestore: (item: Entry) => void; onClear: () => void }) {
  function exportHistory() {
    const csv = [
      "timestamp,three_months_ago,two_months_ago,last_month,forecast",
      ...items.map(({ timestamp, readings, prediction }) =>
        [timestamp, readings.usage_lag_3, readings.usage_lag_2, readings.usage_lag_1, prediction.forecast].join(",")),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "voltcast-forecasts.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  if (!items.length) return <div className="panel empty-state"><History size={28} /><h2>No saved scenarios yet</h2><p>Generate a forecast to add it to this browser’s history.</p></div>;
  return (
    <section className="panel detail-panel">
      <div className="section-heading history-heading">
        <span className="icon-tile"><History size={20} /></span><div><h2>Saved scenarios</h2><p>Stored in this browser.</p></div>
        <button type="button" className="outline-button" onClick={exportHistory}><Download size={16} /> Export CSV</button>
        <button type="button" className="quiet-button" onClick={onClear}>Clear history</button>
      </div>
      <div className="table-scroll"><table>
        <thead><tr><th>Created</th><th>3 months ago</th><th>2 months ago</th><th>Last month</th><th>Forecast</th><th>Action</th></tr></thead>
        <tbody>{items.map((item) => (
          <tr key={item.id}>
            <th scope="row">{new Date(item.timestamp).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</th>
            <td>{compact.format(item.readings.usage_lag_3)}</td><td>{compact.format(item.readings.usage_lag_2)}</td>
            <td>{compact.format(item.readings.usage_lag_1)}</td><td>{oneDecimal.format(item.prediction.forecast)}</td>
            <td><button type="button" className="text-button" onClick={() => onRestore(item)}>Open</button></td>
          </tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}

export default function Dashboard() {
  const [tab, setTab] = useState<Tab>("forecast");
  const [values, setValues] = useState<ReadingFields>(() => toFields(presets[0].readings));
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [starting, setStarting] = useState(false);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<ReadingKey[]>([]);
  const [history, setHistory] = useState<Entry[]>([]);
  const historyRef = useRef<Entry[]>([]);
  const menu = useRef<HTMLDetailsElement>(null);
  const pending = useRef(0);

  useEffect(() => {
    const startup = new AbortController();
    const { signal } = startup;
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(stored)) {
        historyRef.current = stored.filter(isStoredEntry).slice(0, 30);
        setHistory(historyRef.current);
      }
    } catch { /* Browser storage may be unavailable. */ }

    waitForService(() => setStarting(true), signal).then(async () => {
      const [info, prediction] = await Promise.all([
        requestModel(signal),
        requestForecast(presets[0].readings, undefined, signal),
      ]);
      if (!signal.aborted && pending.current === 0) {
        setModel(info);
        setConnected(true);
        setEntry({ id: "example", timestamp: "", readings: presets[0].readings, prediction });
      }
    }).catch(() => { if (!signal.aborted && pending.current === 0) setConnected(false); })
      .finally(() => {
        if (!signal.aborted && pending.current === 0) {
          setStarting(false);
          setLoading(false);
        }
      });
    return () => startup.abort();
  }, []);

  function switchTab(next: Tab) {
    setTab(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function persist(items: Entry[]) {
    historyRef.current = items;
    setHistory(items);
    try { localStorage.setItem(storageKey, JSON.stringify(items)); } catch { /* Keep this session usable. */ }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalidKeys = fields.filter(({ key }) => {
      const number = Number(values[key]);
      return !values[key].trim() || !Number.isFinite(number) || number < 0 || number > maxUsage;
    }).map(({ key }) => key);
    setInvalid(invalidKeys);
    if (invalidKeys.length) {
      setError("Enter a valid reading of zero or more for each month.");
      document.getElementById(invalidKeys[0])?.focus();
      return;
    }
    const readings: Readings = {
      usage_lag_1: Number(values.usage_lag_1),
      usage_lag_2: Number(values.usage_lag_2),
      usage_lag_3: Number(values.usage_lag_3),
    };
    const requestId = ++pending.current;
    setLoading(true);
    setError("");
    try {
      const prediction = await requestForecast(readings, () => setStarting(true));
      if (requestId !== pending.current) return;
      const timestamp = new Date().toISOString();
      const result = { id: globalThis.crypto?.randomUUID?.() ?? timestamp, timestamp, readings, prediction };
      setEntry(result);
      setConnected(true);
      persist([result, ...historyRef.current].slice(0, 30));
      if (!model) requestModel().then(setModel).catch(() => {});
    } catch (failure) {
      if (requestId !== pending.current) return;
      setError(failure instanceof Error ? failure.message : "The forecast failed. Try again.");
      setConnected(false);
    } finally {
      if (requestId === pending.current) {
        setStarting(false);
        setLoading(false);
      }
    }
  }

  function fill(values: ReadingFields) {
    setValues(values);
    setError("");
    setInvalid([]);
    if (menu.current) menu.current.open = false;
  }

  const dirty = entry !== null && fields.some(({ key }) => values[key] === "" || Number(values[key]) !== entry.readings[key]);
  const title = tab === "forecast" ? "Electricity forecast" : tab === "history" ? "Scenario history" : "Model performance";
  const description = tab === "forecast" ? "Estimate next month’s electricity use from your last three monthly readings." :
    tab === "history" ? "Review, reopen, or export your recent forecasts." : "See how the forecast performed on later months held out from training.";

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Workspace navigation">
        <button type="button" className="brand" onClick={() => switchTab("forecast")}><span className="brand-icon"><Zap size={22} fill="currentColor" /></span><span>VoltCast<small>ENERGY FORECAST</small></span></button>
        <div className="nav-group">
          <span className="nav-caption">WORKSPACE</span>
          <nav>{nav.map(({ key, label, shortLabel, icon: Icon }) => (
            <button key={key} type="button" className={tab === key ? "nav-button active" : "nav-button"} aria-label={label} aria-current={tab === key ? "page" : undefined} onClick={() => switchTab(key)}>
              <Icon size={18} /><span className="nav-full-label">{label}</span><span className="nav-short-label">{shortLabel}</span>
            </button>
          ))}</nav>
          <span className="nav-caption source-caption">RESOURCES</span>
          <a className="nav-button source-link" href={model?.dataset_url ?? datasetUrl} target="_blank" rel="noreferrer"><Database size={18} /><span>Kaggle dataset</span></a>
        </div>
        <div className="sidebar-foot"><span className="sidebar-foot-icon"><Zap size={16} /></span><div><strong>Sri Lanka</strong><small>Residential electricity</small></div></div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb"><Gauge size={17} /><span>Workspace</span><span className="crumb-divider">/</span><strong>{tab === "forecast" ? "Forecast" : tab === "history" ? "History" : "Model"}</strong></div>
          <div className="topbar-actions">
            <span className={`service-status ${!starting && connected === true ? "online" : !starting && connected === false ? "offline" : ""}`} role="status"><i aria-hidden="true" />{starting ? "Starting model" : connected === null ? "Connecting" : connected ? "Model online" : "Service offline"}</span>
            <ThemeToggle />
          </div>
        </header>
        <main className="main-content">
          <div className="page-intro">
            <div><h1>{title}</h1><p>{description}</p></div>
            {tab === "forecast" && <span className="horizon"><CalendarDays size={16} /> 1-month outlook</span>}
          </div>

          {tab === "forecast" && (
            <>
              <div className="workbench">
                <section className="panel input-card" aria-labelledby="readings-heading">
                  <div className="section-heading input-heading">
                    <span className="icon-tile"><Zap size={20} /></span>
                    <div><h2 id="readings-heading">Monthly readings</h2><p>Enter your billed electricity units.</p></div>
                  </div>
                  <form onSubmit={submit} noValidate aria-label="Electricity readings">
                    <div className="reading-fields">
                      {fields.map(({ key, label, detail }) => (
                        <div className="reading-row" key={key}>
                          <label htmlFor={key}>{label}<small id={`${key}-detail`}>{detail}</small></label>
                          <div className={invalid.includes(key) ? "reading-input invalid" : "reading-input"}>
                            <input id={key} type="number" min="0" step="any" inputMode="decimal" value={values[key]} onChange={(event) => {
                              setValues({ ...values, [key]: event.target.value });
                              if (invalid.includes(key)) setInvalid(invalid.filter((field) => field !== key));
                              if (error) setError("");
                            }} aria-invalid={invalid.includes(key)} aria-describedby={`${key}-detail${invalid.includes(key) ? " form-error" : ""}`} />
                            <span aria-hidden="true">units</span>
                          </div>
                        </div>
                      ))}
                    </div>
                    {error && <p id="form-error" className="form-error" role="alert">{error}</p>}
                    <div className="primary-actions">
                      <button className="primary-button" type="submit" disabled={loading}><Sparkles size={17} />{starting ? "Waiting for model…" : loading ? "Calculating…" : "Generate forecast"}</button>
                      <button type="button" className="outline-button reset-button" onClick={() => fill({ usage_lag_1: "", usage_lag_2: "", usage_lag_3: "" })} aria-label="Clear readings" title="Clear readings"><RotateCcw size={17} /></button>
                    </div>
                    <div className="input-footer">
                      <details ref={menu} className="example-menu">
                        <summary><FlaskConical size={15} /> Load example <ChevronDown size={14} /></summary>
                        <div className="example-options">{presets.map((preset) => <button type="button" key={preset.label} onClick={() => fill(toFields(preset.readings))}>{preset.label}</button>)}</div>
                      </details>
                      {dirty ? <span className="input-note"><CircleHelp size={15} /> Readings changed</span> :
                        entry?.id === "example" && <span className="input-note"><Check size={15} /> Example readings</span>}
                    </div>
                  </form>
                </section>
                <ForecastPanel entry={entry} loading={loading} />
              </div>
              <ModelSummary model={model} showDetails={() => switchTab("model")} />
            </>
          )}

          {tab === "model" && <ModelDetail model={model} />}
          {tab === "history" && <HistoryPanel items={history} onRestore={(item) => {
            setEntry(item);
            fill(toFields(item.readings));
            switchTab("forecast");
          }} onClear={() => { if (window.confirm("Clear all saved scenarios from this browser?")) persist([]); }} />}
          <footer className="main-footer"><span>RECON-SL <span className="footer-dot">·</span> CatBoost</span></footer>
        </main>
      </div>
    </div>
  );
}
