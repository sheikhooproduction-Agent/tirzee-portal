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
  const city = document.getElementById("city").value.trim();

  try {
    const { data: existing, error: lookupError } = await client
      .from("patients")
      .select("id, name")
      .eq("phone", phone)
      .maybeSingle();

    if (lookupError) throw lookupError;

    if (existing) {
      window.location.href = `dashboard.html?id=${encodeURIComponent(existing.id)}`;
      return;
    }

    const { error: insertError } = await client
      .from("patients")
      .insert({ name, phone, city });

    if (insertError) {
      // Unique constraint on phone means someone else registered
      // between our lookup and insert (or lookup missed it) — treat as existing patient.
      if (insertError.code === "23505") {
        window.location.href = `dashboard.html`;
        return;
      }
      throw insertError;
    }

    showMessage(`Thank you, ${name}. Aapka registration mukammal ho gaya.`, "success");
    form.reset();
  } catch (err) {
    console.error(err);
    showMessage("Kuch masla ho gaya. Please try again.", "error");
  } finally {
    submitBtn.disabled = false;
  }
});
