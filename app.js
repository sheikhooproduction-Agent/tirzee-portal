const { createClient } = supabase;
const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const form = document.getElementById("registerForm");
const submitBtn = document.getElementById("submitBtn");
const messageEl = document.getElementById("message");

function showMessage(text, type) {
  messageEl.textContent = text;
  messageEl.className = "message " + type;
}

function normalizePhone(raw) {
  return raw.replace(/[^\d+]/g, "");
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  submitBtn.disabled = true;
  showMessage("", "");
  messageEl.className = "message";

  const name = document.getElementById("name").value.trim();
  const phone = normalizePhone(document.getElementById("phone").value.trim());
  const doctorName = document.getElementById("doctorName").value.trim();
  const city = document.getElementById("city").value.trim();

  try {
    const { data: existing, error: lookupError } = await client
      .from("patients")
      .select("id, name")
      .eq("phone", phone)
      .maybeSingle();

    if (lookupError) throw lookupError;

    if (existing) {
      goToDashboard(phone);
      return;
    }

    const { data: inserted, error: insertError } = await client
      .from("patients")
      .insert({ name, phone, city, doctor_name: doctorName })
      .select("id")
      .single();

    if (insertError) {
      // Unique constraint on phone means someone else registered
      // between our lookup and insert (or lookup missed it) — treat as existing patient.
      if (insertError.code === "23505") {
        goToDashboard(phone);
        return;
      }
      throw insertError;
    }

    const { error: doseError } = await client
      .from("patient_doses")
      .insert({
        patient_id: inserted.id,
        dose_stage: "2.5mg",
        is_current: true,
        start_date: new Date().toISOString().slice(0, 10),
      });

    if (doseError) {
      // Patient row is already created; don't block the user over the dose record.
      console.error("Failed to create initial dose record:", doseError);
    }

    goToDashboard(phone);
  } catch (err) {
    console.error(err);
    showMessage("Kuch masla ho gaya. Please try again.", "error");
  } finally {
    submitBtn.disabled = false;
  }
});

function goToDashboard(phone) {
  localStorage.setItem("tirzee_phone", phone);
  window.location.href = `dashboard.html?phone=${encodeURIComponent(phone)}`;
}
