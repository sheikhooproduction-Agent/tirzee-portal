const { createClient } = supabase;
const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const DOSE_STAGES = ["2.5mg", "5mg", "7.5mg", "10mg"];
const SITES = ["Abdomen", "Thigh", "Arm"];

const loadingEl = document.getElementById("loading");
const notFoundEl = document.getElementById("notFound");
const dashboardEl = document.getElementById("dashboard");
const avatarEl = document.getElementById("avatar");
const patientNameEl = document.getElementById("patientName");
const doseProgressEl = document.getElementById("doseProgress");

const chartWrapEl = document.getElementById("chartWrap");
const weightCanvas = document.getElementById("weightChart");
const weightEmptyHint = document.getElementById("weightEmptyHint");
const weightInput = document.getElementById("weightInput");
const logWeightBtn = document.getElementById("logWeightBtn");
const weightMessage = document.getElementById("weightMessage");

const checkinBadge = document.getElementById("checkinBadge");
const lastCheckinSummary = document.getElementById("lastCheckinSummary");
const logWeekBtn = document.getElementById("logWeekBtn");
const weekForm = document.getElementById("weekForm");
const weekLabel = document.getElementById("weekLabel");
const weekMessage = document.getElementById("weekMessage");

const lastSiteBadge = document.getElementById("lastSiteBadge");
const siteButtonsEl = document.getElementById("siteButtons");
const siteMessage = document.getElementById("siteMessage");

const confirmDoseBtn = document.getElementById("confirmDoseBtn");
const doseMessage = document.getElementById("doseMessage");

let currentPatientId = null;
let currentWeekNumber = 1;
let currentDoseStage = DOSE_STAGES[0];
let currentDoseStartDate = null;
let doseRowCount = 0;
let selectedDoseStage = null;
let weightChart = null;
let weightAlreadyLoggedThisWeek = false;
let checkinAlreadyLoggedThisWeek = false;

function getPhone() {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get("phone");
  if (fromUrl) return fromUrl;
  return localStorage.getItem("tirzee_phone");
}

function showMessage(el, text, type) {
  el.textContent = text;
  el.className = "message " + type;
}

function getInitials(name) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

function renderDoseProgress(currentStage) {
  const currentIndex = DOSE_STAGES.indexOf(currentStage);
  doseProgressEl.innerHTML = "";
  selectedDoseStage = null;
  confirmDoseBtn.style.display = "none";

  DOSE_STAGES.forEach((stage, i) => {
    const step = document.createElement("div");
    step.className = "dose-step";

    const dot = document.createElement("div");
    dot.className = "dose-dot";

    if (i === currentIndex) {
      step.classList.add("current");
      dot.innerHTML = '<i class="ti ti-check"></i>';
    } else {
      step.classList.add("clickable");
      dot.addEventListener("click", () => selectDoseStage(stage, step));
    }

    const label = document.createElement("div");
    label.className = "dose-label";
    label.textContent = stage;

    step.appendChild(dot);
    step.appendChild(label);
    doseProgressEl.appendChild(step);
  });
}

function clearDoseSelection() {
  selectedDoseStage = null;
  document.querySelectorAll(".dose-step.selected").forEach((el) => el.classList.remove("selected"));
  confirmDoseBtn.style.display = "none";
}

function selectDoseStage(stage, stepEl) {
  // Clicking the already-selected stage again deselects it.
  if (stage === selectedDoseStage) {
    clearDoseSelection();
    return;
  }

  document.querySelectorAll(".dose-step.selected").forEach((el) => el.classList.remove("selected"));
  stepEl.classList.add("selected");
  selectedDoseStage = stage;

  confirmDoseBtn.textContent = `Confirm dose: ${stage}`;
  confirmDoseBtn.style.display = "block";
  showMessage(doseMessage, "", "");
}

async function confirmDoseChange(newStage) {
  // Same dose as current — nothing to do. (Not reachable via the UI today,
  // since the current stage's dot has no click listener, but kept as a
  // guard in case selectDoseStage is ever wired up differently.)
  if (newStage === currentDoseStage) {
    clearDoseSelection();
    return;
  }

  // Real dose titration doesn't happen faster than weekly — block accidental
  // re-confirms within 7 days of the last change. Doesn't apply to a
  // patient's first-ever change: with only the initial registration row
  // (dose_stage 2.5mg from signup), there's no real "last change" yet.
  if (doseRowCount > 1 && currentDoseStartDate) {
    const daysSinceChange = Math.floor(
      (Date.now() - new Date(currentDoseStartDate).getTime()) / (24 * 60 * 60 * 1000)
    );
    if (daysSinceChange < 7) {
      clearDoseSelection();
      showMessage(
        doseMessage,
        "Aapki dose recently update hui hai. Agar galti se hui ho to apne doctor se contact karein.",
        "error"
      );
      return;
    }
  }

  confirmDoseBtn.disabled = true;
  showMessage(doseMessage, "", "");

  try {
    const { error: clearError } = await client
      .from("patient_doses")
      .update({ is_current: false })
      .eq("patient_id", currentPatientId)
      .eq("is_current", true);

    if (clearError) throw clearError;

    const newStartDate = new Date().toISOString().slice(0, 10);
    const { error: insertError } = await client.from("patient_doses").insert({
      patient_id: currentPatientId,
      dose_stage: newStage,
      is_current: true,
      start_date: newStartDate,
    });

    if (insertError) throw insertError;

    currentDoseStage = newStage;
    currentDoseStartDate = newStartDate;
    doseRowCount += 1;
    renderDoseProgress(currentDoseStage);
    showMessage(doseMessage, `Dose updated to ${newStage}.`, "success");
  } catch (err) {
    console.error(err);
    showMessage(doseMessage, "Kuch masla ho gaya. Please try again.", "error");
  } finally {
    confirmDoseBtn.disabled = false;
  }
}

confirmDoseBtn.addEventListener("click", () => {
  if (selectedDoseStage) confirmDoseChange(selectedDoseStage);
});

function renderSiteButtons(lastSite) {
  siteButtonsEl.innerHTML = "";
  const options = lastSite ? SITES.filter((s) => s !== lastSite) : SITES;

  options.forEach((site) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "site-btn";
    btn.dataset.site = site;
    btn.textContent = site;
    btn.addEventListener("click", () => logInjectionSite(site));
    siteButtonsEl.appendChild(btn);
  });
}

function renderWeightChart(weightLogs) {
  if (!weightLogs.length) {
    chartWrapEl.style.display = "none";
    weightEmptyHint.style.display = "block";
    return;
  }

  chartWrapEl.style.display = "block";
  weightEmptyHint.style.display = "none";

  const labels = weightLogs.map((w) => `Wk ${w.week_number}`);
  const data = weightLogs.map((w) => w.weight);

  if (weightChart) weightChart.destroy();
  weightChart = new Chart(weightCanvas.getContext("2d"), {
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
          pointRadius: 4,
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
}

function lockWeightLog() {
  weightAlreadyLoggedThisWeek = true;
  weightInput.disabled = true;
  logWeightBtn.disabled = true;
  showMessage(weightMessage, "Aap is hafte already apna weight log kar chuke hain.", "success");
}

function lockCheckin() {
  checkinAlreadyLoggedThisWeek = true;
  document.querySelectorAll(".symptom-btn").forEach((b) => (b.disabled = true));
  showMessage(weekMessage, "Aap is hafte already apna check-in kar chuke hain.", "success");
}

async function loadDashboard() {
  const phone = getPhone();

  if (!phone) {
    loadingEl.style.display = "none";
    notFoundEl.style.display = "block";
    return;
  }

  try {
    const { data: patient, error: patientError } = await client
      .from("patients")
      .select("id, name, phone, created_at")
      .eq("phone", phone)
      .maybeSingle();

    if (patientError) throw patientError;

    if (!patient) {
      loadingEl.style.display = "none";
      notFoundEl.style.display = "block";
      return;
    }

    localStorage.setItem("tirzee_phone", patient.phone);
    currentPatientId = patient.id;

    const msPerWeek = 7 * 24 * 60 * 60 * 1000;
    const weeksSinceRegistration = Math.floor(
      (Date.now() - new Date(patient.created_at).getTime()) / msPerWeek
    );
    currentWeekNumber = Math.max(1, weeksSinceRegistration + 1);
    weekLabel.textContent = `Week ${currentWeekNumber} check-in — how are you feeling?`;

    avatarEl.textContent = getInitials(patient.name);
    patientNameEl.textContent = patient.name;

    const [doseRes, doseCountRes, siteRes, checkinRes, weightRes] = await Promise.all([
      client
        .from("patient_doses")
        .select("dose_stage, start_date")
        .eq("patient_id", patient.id)
        .eq("is_current", true)
        .maybeSingle(),
      client
        .from("patient_doses")
        .select("id", { count: "exact", head: true })
        .eq("patient_id", patient.id),
      client
        .from("injection_sites")
        .select("site_used, logged_at")
        .eq("patient_id", patient.id)
        .order("logged_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      client
        .from("symptom_logs")
        .select("week_number, symptoms, logged_at")
        .eq("patient_id", patient.id)
        .order("logged_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      client
        .from("weight_logs")
        .select("weight, week_number, logged_at")
        .eq("patient_id", patient.id)
        .order("week_number", { ascending: true }),
    ]);

    if (doseRes.error) throw doseRes.error;
    if (doseCountRes.error) throw doseCountRes.error;
    if (siteRes.error) throw siteRes.error;
    if (checkinRes.error) throw checkinRes.error;
    if (weightRes.error) throw weightRes.error;

    currentDoseStage = doseRes.data ? doseRes.data.dose_stage : DOSE_STAGES[0];
    currentDoseStartDate = doseRes.data ? doseRes.data.start_date : null;
    doseRowCount = doseCountRes.count || 0;
    renderDoseProgress(currentDoseStage);

    const lastSite = siteRes.data ? siteRes.data.site_used : null;
    lastSiteBadge.textContent = lastSite || "None yet";
    renderSiteButtons(lastSite);

    const lastCheckin = checkinRes.data;
    if (lastCheckin && lastCheckin.week_number === currentWeekNumber) {
      checkinBadge.textContent = "Logged";
      checkinBadge.className = "badge badge-logged";
    } else {
      checkinBadge.textContent = "Pending";
      checkinBadge.className = "badge badge-pending";
    }
    lastCheckinSummary.textContent = lastCheckin
      ? `Last check-in: Week ${lastCheckin.week_number} — ${lastCheckin.symptoms}`
      : "No check-ins yet.";

    if (lastCheckin && lastCheckin.week_number === currentWeekNumber) {
      lockCheckin();
    }

    const weightLogs = weightRes.data || [];
    renderWeightChart(weightLogs);
    if (weightLogs.some((w) => w.week_number === currentWeekNumber)) {
      lockWeightLog();
    }

    loadingEl.style.display = "none";
    dashboardEl.style.display = "block";
  } catch (err) {
    console.error(err);
    loadingEl.style.display = "none";
    notFoundEl.style.display = "block";
  }
}

logWeekBtn.addEventListener("click", () => {
  weekForm.style.display = weekForm.style.display === "none" ? "block" : "none";
});

document.querySelectorAll(".symptom-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    if (checkinAlreadyLoggedThisWeek) return;

    const symptoms = btn.dataset.symptom;

    const allSymptomBtns = document.querySelectorAll(".symptom-btn");
    allSymptomBtns.forEach((b) => (b.disabled = true));
    showMessage(weekMessage, "", "");

    try {
      // Re-check right before insert in case the tab was left open across a week boundary.
      const { data: existing, error: checkError } = await client
        .from("symptom_logs")
        .select("id")
        .eq("patient_id", currentPatientId)
        .eq("week_number", currentWeekNumber)
        .maybeSingle();

      if (checkError) throw checkError;

      if (existing) {
        lockCheckin();
        return;
      }

      const { error: insertError } = await client.from("symptom_logs").insert({
        patient_id: currentPatientId,
        week_number: currentWeekNumber,
        symptoms,
        logged_at: new Date().toISOString(),
      });

      if (insertError) throw insertError;

      showMessage(weekMessage, "Log saved. Shukriya!", "success");
      checkinBadge.textContent = "Logged";
      checkinBadge.className = "badge badge-logged";
      lastCheckinSummary.textContent = `Last check-in: Week ${currentWeekNumber} — ${symptoms}`;

      setTimeout(() => {
        weekForm.style.display = "none";
        lockCheckin();
      }, 1500);
    } catch (err) {
      console.error(err);
      showMessage(weekMessage, "Kuch masla ho gaya. Please try again.", "error");
      allSymptomBtns.forEach((b) => (b.disabled = false));
    }
  });
});

async function logInjectionSite(siteUsed) {
  const allSiteBtns = document.querySelectorAll(".site-btn");
  allSiteBtns.forEach((b) => (b.disabled = true));
  showMessage(siteMessage, "", "");

  try {
    const { error } = await client.from("injection_sites").insert({
      patient_id: currentPatientId,
      site_used: siteUsed,
      logged_at: new Date().toISOString(),
    });

    if (error) throw error;

    lastSiteBadge.textContent = siteUsed;
    renderSiteButtons(siteUsed);
    showMessage(siteMessage, "Site logged.", "success");
  } catch (err) {
    console.error(err);
    showMessage(siteMessage, "Kuch masla ho gaya. Please try again.", "error");
    allSiteBtns.forEach((b) => (b.disabled = false));
  }
}

logWeightBtn.addEventListener("click", async () => {
  if (weightAlreadyLoggedThisWeek) return;

  const raw = weightInput.value.trim();
  const weight = raw ? parseFloat(raw) : NaN;
  if (!raw || Number.isNaN(weight)) {
    showMessage(weightMessage, "Please enter a valid weight.", "error");
    return;
  }

  logWeightBtn.disabled = true;
  showMessage(weightMessage, "", "");

  try {
    // Re-check right before insert in case the tab was left open across a week boundary.
    const { data: existing, error: checkError } = await client
      .from("weight_logs")
      .select("id")
      .eq("patient_id", currentPatientId)
      .eq("week_number", currentWeekNumber)
      .maybeSingle();

    if (checkError) throw checkError;

    if (existing) {
      lockWeightLog();
      return;
    }

    const { error: insertError } = await client.from("weight_logs").insert({
      patient_id: currentPatientId,
      weight,
      week_number: currentWeekNumber,
      logged_at: new Date().toISOString(),
    });

    if (insertError) throw insertError;

    showMessage(weightMessage, "Weight logged. Shukriya!", "success");
    weightInput.value = "";

    const { data: weightLogs, error: refetchError } = await client
      .from("weight_logs")
      .select("weight, week_number, logged_at")
      .eq("patient_id", currentPatientId)
      .order("week_number", { ascending: true });

    if (!refetchError) renderWeightChart(weightLogs || []);

    lockWeightLog();
  } catch (err) {
    console.error(err);
    showMessage(weightMessage, "Kuch masla ho gaya. Please try again.", "error");
    logWeightBtn.disabled = false;
  }
});

loadDashboard();
