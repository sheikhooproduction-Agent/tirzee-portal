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

const totalPatientsEl = document.getElementById("totalPatients");
const checkedInWeekEl = document.getElementById("checkedInWeek");
const reportingSideEffectsEl = document.getElementById("reportingSideEffects");
const citiesCoveredEl = document.getElementById("citiesCovered");
const doseBreakdownEl = document.getElementById("doseBreakdown");
const patientTableBody = document.getElementById("patientTableBody");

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

function renderPatientTable(patients, doseMap, lastCheckinMap) {
  patientTableBody.innerHTML = "";

  patients.forEach((patient) => {
    const tr = document.createElement("tr");

    const doseStage = doseMap[patient.id];
    const lastCheckin = lastCheckinMap[patient.id];

    tr.innerHTML = `
      <td>${escapeHtml(patient.name)}</td>
      <td>${escapeHtml(patient.city)}</td>
      <td>${escapeHtml(patient.phone)}</td>
      <td>${doseStage ? `<span class="badge badge-coral">${escapeHtml(doseStage)}</span>` : "—"}</td>
      <td>${lastCheckin ? relativeTime(lastCheckin) : "Not yet"}</td>
      <td>${relativeTime(patient.created_at)}</td>
    `;

    patientTableBody.appendChild(tr);
  });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str == null ? "" : str;
  return div.innerHTML;
}

async function loadDashboard() {
  loadingTag.textContent = "Loading...";

  try {
    const [patientsRes, dosesRes, symptomsRes] = await Promise.all([
      client
        .from("patients")
        .select("id, name, city, phone, created_at")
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

    renderDoseBreakdown(doseCounts);
    renderPatientTable(patients, doseMap, lastCheckinMap);

    loadingTag.textContent = "";
  } catch (err) {
    console.error(err);
    loadingTag.textContent = "Failed to load data. Check console for details.";
  }
}
