const { createClient } = supabase;
const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const DOSE_STAGES = ["2.5mg", "5mg", "7.5mg", "10mg"];

const loadingEl = document.getElementById("loading");
const notFoundEl = document.getElementById("notFound");
const dashboardEl = document.getElementById("dashboard");
const welcomeMsg = document.getElementById("welcomeMsg");
const doseProgressEl = document.getElementById("doseProgress");
const logWeekBtn = document.getElementById("logWeekBtn");
const weekForm = document.getElementById("weekForm");
const weekLabel = document.getElementById("weekLabel");
const weekMessage = document.getElementById("weekMessage");
const lastSiteEl = document.getElementById("lastSite");
const siteMessage = document.getElementById("siteMessage");

let currentPatientId = null;
let currentWeekNumber = 1;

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

function renderDoseProgress(currentStage) {
  const currentIndex = DOSE_STAGES.indexOf(currentStage);
  doseProgressEl.innerHTML = "";

  DOSE_STAGES.forEach((stage, i) => {
    const step = document.createElement("div");
    step.className = "dose-step";
    if (i < currentIndex) step.classList.add("completed");
    if (i === currentIndex) step.classList.add("current");

    const dot = document.createElement("div");
    dot.className = "dose-dot";

    const label = document.createElement("div");
    label.className = "dose-label";
    label.textContent = stage;

    step.appendChild(dot);
    step.appendChild(label);
    doseProgressEl.appendChild(step);
  });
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

    const { data: doseRow, error: doseError } = await client
      .from("patient_doses")
      .select("dose_stage")
      .eq("patient_id", patient.id)
      .eq("is_current", true)
      .maybeSingle();

    if (doseError) throw doseError;

    const { data: siteRow, error: siteError } = await client
      .from("injection_sites")
      .select("site_used, logged_at")
      .eq("patient_id", patient.id)
      .order("logged_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (siteError) throw siteError;

    welcomeMsg.textContent = `Welcome back, ${patient.name}`;
    renderDoseProgress(doseRow ? doseRow.dose_stage : DOSE_STAGES[0]);
    lastSiteEl.textContent = siteRow
      ? `Last used site: ${siteRow.site_used}`
      : "No injections logged yet.";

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
    const symptoms = btn.dataset.symptom;

    const allSymptomBtns = document.querySelectorAll(".symptom-btn");
    allSymptomBtns.forEach((b) => (b.disabled = true));
    showMessage(weekMessage, "", "");

    try {
      const { error } = await client.from("symptom_logs").insert({
        patient_id: currentPatientId,
        week_number: currentWeekNumber,
        symptoms,
        logged_at: new Date().toISOString(),
      });

      if (error) throw error;

      showMessage(weekMessage, "Log saved. Shukriya!", "success");
      setTimeout(() => {
        weekForm.style.display = "none";
        weekMessage.className = "message";
      }, 1500);
    } catch (err) {
      console.error(err);
      showMessage(weekMessage, "Kuch masla ho gaya. Please try again.", "error");
    } finally {
      allSymptomBtns.forEach((b) => (b.disabled = false));
    }
  });
});

document.querySelectorAll(".site-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const siteUsed = btn.dataset.site;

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

      lastSiteEl.textContent = `Last used site: ${siteUsed}`;
      showMessage(siteMessage, "Site logged.", "success");
    } catch (err) {
      console.error(err);
      showMessage(siteMessage, "Kuch masla ho gaya. Please try again.", "error");
    } finally {
      allSiteBtns.forEach((b) => (b.disabled = false));
    }
  });
});

loadDashboard();
