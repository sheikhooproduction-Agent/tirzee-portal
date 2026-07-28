const { createClient } = supabase;
const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const DOSE_STAGES = ["2.5mg", "5mg", "7.5mg", "10mg"];
const SIDE_EFFECT_SYMPTOMS = ["Mild side effects", "Need to talk to doctor"];
const SESSION_KEY = "tirzee_admin_authed";

const loginScreen = document.getElementById("loginScreen");
const passwordInput = document.getElementById("passwordInput");
const loginBtn = document.getElementById("loginBtn");
const loginMessage = document.getElementById("loginMessage");
const adminApp = document.getElementById("adminApp");
const loadingTag = document.getElementById("loadingTag");

const listView = document.getElementById("listView");
const detailView = document.getElementById("detailView");

const totalPatientsEl = document.getElementById("totalPatients");
const checkedInWeekEl = document.getElementById("checkedInWeek");
const reportingSideEffectsEl = document.getElementById("reportingSideEffects");
const citiesCoveredEl = document.getElementById("citiesCovered");
const doseBreakdownEl = document.getElementById("doseBreakdown");
const patientTableBody = document.getElementById("patientTableBody");

const sideEffectsCard = document.getElementById("sideEffectsCard");
const clearFilterBtn = document.getElementById("clearFilterBtn");
const searchInput = document.getElementById("searchInput");

const backToListBtn = document.getElementById("backToListBtn");
const detailAvatar = document.getElementById("detailAvatar");
const detailName = document.getElementById("detailName");
const detailDoctor = document.getElementById("detailDoctor");
const detailDoseHistory = document.getElementById("detailDoseHistory");
const detailChartWrap = document.getElementById("detailChartWrap");
const detailWeightCanvas = document.getElementById("detailWeightChart");
const detailWeightEmpty = document.getElementById("detailWeightEmpty");
const detailWeightList = document.getElementById("detailWeightList");
const detailSymptomList = document.getElementById("detailSymptomList");
const detailSiteList = document.getElementById("detailSiteList");

let allPatients = [];
let doseMapGlobal = {};
let lastCheckinMapGlobal = {};
let sideEffectsSetGlobal = new Set();
let sideEffectsFilterActive = false;
let searchQuery = "";
let detailWeightChart = null;

function relativeTime(dateStr) {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));

  if (diffDays < 7) {
    if (diffDays <= 0) return "Today";
    if (diffDays === 1) return "1 day ago";
    return `${diffDays} days ago`;
  }

  const months = Math.max(1, Math.round(diffDays / 30));
  return months === 1 ? "1 month ago" : `${months} months ago`;
}

function formatDate(dateStr) {
  return new Date(dateStr).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function getInitials(name) {
  return (name || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str == null ? "" : str;
  return div.innerHTML;
}

function showApp() {
  loginScreen.style.display = "none";
  adminApp.style.display = "block";
  loadDashboard();
}

function attemptLogin() {
  const entered = passwordInput.value;
  if (entered && ADMIN_PASSWORD && entered === ADMIN_PASSWORD) {
    sessionStorage.setItem(SESSION_KEY, "1");
    loginMessage.className = "message";
    showApp();
  } else {
    loginMessage.textContent = "Galat password. Please try again.";
    loginMessage.className = "message error";
  }
}

loginBtn.addEventListener("click", attemptLogin);
passwordInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") attemptLogin();
});

if (sessionStorage.getItem(SESSION_KEY) === "1") {
  showApp();
}

function renderDoseBreakdown(doseCounts) {
  const maxCount = Math.max(1, ...DOSE_STAGES.map((stage) => doseCounts[stage] || 0));
  doseBreakdownEl.innerHTML = "";

  DOSE_STAGES.forEach((stage) => {
    const count = doseCounts[stage] || 0;
    const pct = Math.round((count / maxCount) * 100);

    const row = document.createElement("div");
    row.className = "dose-breakdown-row";

    const label = document.createElement("div");
    label.className = "dose-breakdown-label";
    label.textContent = stage;

    const track = document.createElement("div");
    track.className = "dose-breakdown-track";
    const fill = document.createElement("div");
    fill.className = "dose-breakdown-fill";
    fill.style.width = `${pct}%`;
    track.appendChild(fill);

    const countEl = document.createElement("div");
    countEl.className = "dose-breakdown-count";
    countEl.textContent = count;

    row.appendChild(label);
    row.appendChild(track);
    row.appendChild(countEl);
    doseBreakdownEl.appendChild(row);
  });
}

function renderPatientTable(patients) {
  patientTableBody.innerHTML = "";

  if (!patients.length) {
    const tr = document.createElement("tr");
    tr.innerHTML = '<td colspan="7" class="hint" style="text-align:center;padding:20px 0;">No patients found</td>';
    patientTableBody.appendChild(tr);
    return;
  }

  patients.forEach((patient) => {
    const tr = document.createElement("tr");

    const doseStage = doseMapGlobal[patient.id];
    const lastCheckin = lastCheckinMapGlobal[patient.id];

    tr.innerHTML = `
      <td>${escapeHtml(patient.name)}</td>
      <td>${patient.doctor_name ? escapeHtml(patient.doctor_name) : "—"}</td>
      <td>${escapeHtml(patient.city)}</td>
      <td>${escapeHtml(patient.phone)}</td>
      <td>${doseStage ? `<span class="badge badge-coral">${escapeHtml(doseStage)}</span>` : "—"}</td>
      <td>${lastCheckin ? relativeTime(lastCheckin) : "Not yet"}</td>
      <td>${relativeTime(patient.created_at)}</td>
    `;

    tr.addEventListener("click", () => openPatientDetail(patient.id));
    patientTableBody.appendChild(tr);
  });
}

function applyFilterAndRender() {
  let list = allPatients;

  if (sideEffectsFilterActive) {
    list = list.filter((p) => sideEffectsSetGlobal.has(p.id));
  }

  if (searchQuery) {
    list = list.filter(
      (p) =>
        (p.name || "").toLowerCase().includes(searchQuery) ||
        (p.phone || "").toLowerCase().includes(searchQuery)
    );
  }

  renderPatientTable(list);
}

sideEffectsCard.addEventListener("click", () => {
  sideEffectsFilterActive = true;
  sideEffectsCard.classList.add("active-filter");
  clearFilterBtn.style.display = "inline-block";
  applyFilterAndRender();
});

clearFilterBtn.addEventListener("click", () => {
  sideEffectsFilterActive = false;
  sideEffectsCard.classList.remove("active-filter");
  clearFilterBtn.style.display = "none";
  applyFilterAndRender();
});

searchInput.addEventListener("input", () => {
  searchQuery = searchInput.value.trim().toLowerCase();
  applyFilterAndRender();
});

async function loadDashboard() {
  loadingTag.textContent = "Loading...";

  try {
    const [patientsRes, dosesRes, symptomsRes] = await Promise.all([
      client
        .from("patients")
        .select("id, name, city, phone, doctor_name, created_at")
        .order("created_at", { ascending: false }),
      client
        .from("patient_doses")
        .select("patient_id, dose_stage")
        .eq("is_current", true),
      client.from("symptom_logs").select("patient_id, symptoms, logged_at"),
    ]);

    if (patientsRes.error) throw patientsRes.error;
    if (dosesRes.error) throw dosesRes.error;
    if (symptomsRes.error) throw symptomsRes.error;

    const patients = patientsRes.data || [];
    const doses = dosesRes.data || [];
    const symptoms = symptomsRes.data || [];

    const doseMap = {};
    const doseCounts = {};
    doses.forEach((d) => {
      doseMap[d.patient_id] = d.dose_stage;
      doseCounts[d.dose_stage] = (doseCounts[d.dose_stage] || 0) + 1;
    });

    const lastCheckinMap = {};
    const checkedInWeekSet = new Set();
    const sideEffectsSet = new Set();
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

    symptoms.forEach((s) => {
      const loggedAtMs = new Date(s.logged_at).getTime();

      if (!lastCheckinMap[s.patient_id] || loggedAtMs > new Date(lastCheckinMap[s.patient_id]).getTime()) {
        lastCheckinMap[s.patient_id] = s.logged_at;
      }

      if (loggedAtMs >= sevenDaysAgo) {
        checkedInWeekSet.add(s.patient_id);
      }

      if (SIDE_EFFECT_SYMPTOMS.includes(s.symptoms)) {
        sideEffectsSet.add(s.patient_id);
      }
    });

    const citiesCovered = new Set(
      patients.map((p) => (p.city || "").trim().toLowerCase()).filter(Boolean)
    ).size;

    totalPatientsEl.textContent = patients.length;
    checkedInWeekEl.textContent = checkedInWeekSet.size;
    reportingSideEffectsEl.textContent = sideEffectsSet.size;
    citiesCoveredEl.textContent = citiesCovered;

    allPatients = patients;
    doseMapGlobal = doseMap;
    lastCheckinMapGlobal = lastCheckinMap;
    sideEffectsSetGlobal = sideEffectsSet;

    renderDoseBreakdown(doseCounts);
    applyFilterAndRender();

    loadingTag.textContent = "";
  } catch (err) {
    console.error(err);
    loadingTag.textContent = "Failed to load data. Check console for details.";
  }
}

function renderDoseHistory(doseRows) {
  detailDoseHistory.innerHTML = "";

  if (!doseRows.length) {
    detailDoseHistory.innerHTML = '<p class="hint">No dose history yet.</p>';
    return;
  }

  doseRows.forEach((d) => {
    const item = document.createElement("div");
    item.className = "timeline-item" + (d.is_current ? " is-current" : "");

    item.innerHTML = `
      <div class="timeline-item-title">
        ${escapeHtml(d.dose_stage)}
        ${d.is_current ? '<span class="badge badge-coral">Current</span>' : ""}
      </div>
      <div class="timeline-item-date">Started ${formatDate(d.start_date)}</div>
    `;

    detailDoseHistory.appendChild(item);
  });
}

function renderWeightHistory(weightRows) {
  if (!weightRows.length) {
    detailChartWrap.style.display = "none";
    detailWeightEmpty.style.display = "block";
    detailWeightList.innerHTML = "";
    return;
  }

  detailChartWrap.style.display = "block";
  detailWeightEmpty.style.display = "none";

  const labels = weightRows.map((w) => `Wk ${w.week_number}`);
  const data = weightRows.map((w) => w.weight);

  if (detailWeightChart) detailWeightChart.destroy();
  detailWeightChart = new Chart(detailWeightCanvas.getContext("2d"), {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          data,
          borderColor: "#D85A30",
          backgroundColor: "rgba(216, 90, 48, 0.1)",
          tension: 0.3,
          fill: true,
          pointBackgroundColor: "#D85A30",
          pointRadius: 3,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false } },
        y: { grid: { color: "#e6e0dc" } },
      },
    },
  });

  detailWeightList.innerHTML = "";
  weightRows
    .slice()
    .reverse()
    .forEach((w) => {
      const item = document.createElement("div");
      item.className = "detail-list-item";
      item.innerHTML = `
        <span>Week ${w.week_number} — ${w.weight}kg</span>
        <span class="detail-list-item-date">${formatDate(w.logged_at)}</span>
      `;
      detailWeightList.appendChild(item);
    });
}

function renderSymptomHistory(symptomRows) {
  detailSymptomList.innerHTML = "";

  if (!symptomRows.length) {
    detailSymptomList.innerHTML = '<p class="hint">No check-ins yet.</p>';
    return;
  }

  symptomRows.forEach((s) => {
    const item = document.createElement("div");
    item.className = "detail-list-item";
    item.innerHTML = `
      <span>Week ${s.week_number} — ${escapeHtml(s.symptoms)}</span>
      <span class="detail-list-item-date">${formatDate(s.logged_at)}</span>
    `;
    detailSymptomList.appendChild(item);
  });
}

function renderSiteHistory(siteRows) {
  detailSiteList.innerHTML = "";

  if (!siteRows.length) {
    detailSiteList.innerHTML = '<p class="hint">No injection sites logged yet.</p>';
    return;
  }

  siteRows.forEach((s) => {
    const item = document.createElement("div");
    item.className = "detail-list-item";
    item.innerHTML = `
      <span>${escapeHtml(s.site_used)}</span>
      <span class="detail-list-item-date">${formatDate(s.logged_at)}</span>
    `;
    detailSiteList.appendChild(item);
  });
}

async function openPatientDetail(patientId) {
  const patient = allPatients.find((p) => p.id === patientId);
  if (!patient) return;

  detailAvatar.textContent = getInitials(patient.name);
  detailName.textContent = patient.name;
  detailDoctor.textContent = patient.doctor_name ? `Doctor: ${patient.doctor_name}` : "";

  listView.style.display = "none";
  detailView.style.display = "block";
  window.scrollTo(0, 0);

  detailDoseHistory.innerHTML = '<p class="hint">Loading...</p>';
  detailWeightList.innerHTML = "";
  detailSymptomList.innerHTML = '<p class="hint">Loading...</p>';
  detailSiteList.innerHTML = '<p class="hint">Loading...</p>';

  try {
    const [doseRes, weightRes, symptomRes, siteRes] = await Promise.all([
      client
        .from("patient_doses")
        .select("dose_stage, start_date, is_current")
        .eq("patient_id", patientId)
        .order("start_date", { ascending: true }),
      client
        .from("weight_logs")
        .select("weight, week_number, logged_at")
        .eq("patient_id", patientId)
        .order("week_number", { ascending: true }),
      client
        .from("symptom_logs")
        .select("week_number, symptoms, logged_at")
        .eq("patient_id", patientId)
        .order("logged_at", { ascending: false }),
      client
        .from("injection_sites")
        .select("site_used, logged_at")
        .eq("patient_id", patientId)
        .order("logged_at", { ascending: false }),
    ]);

    if (doseRes.error) throw doseRes.error;
    if (weightRes.error) throw weightRes.error;
    if (symptomRes.error) throw symptomRes.error;
    if (siteRes.error) throw siteRes.error;

    renderDoseHistory(doseRes.data || []);
    renderWeightHistory(weightRes.data || []);
    renderSymptomHistory(symptomRes.data || []);
    renderSiteHistory(siteRes.data || []);
  } catch (err) {
    console.error(err);
    detailDoseHistory.innerHTML = '<p class="hint">Failed to load history.</p>';
  }
}

backToListBtn.addEventListener("click", () => {
  detailView.style.display = "none";
  listView.style.display = "block";
});
