// Contact page: sends the message to the server (POST /api/contact), which e-mails it to the shop owner.
// Load validation.js and message.js first.
const form = document.getElementById("contact-form");
const submitButton = form.querySelector('button[type="submit"]');

// Same input checks as the other forms (js/shared/validation.js).
setupNameCheck(form.elements.name);
setupEmailCheck(form.elements.email);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  submitButton.disabled = true;   // no double sending while waiting
  showMessage("Šaljem poruku…", "info");
  try {
    let response;
    try {
      response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.elements.name.value,
          email: form.elements.email.value,
          message: form.elements.message.value,
        }),
      });
    } catch {
      throw new Error("Server nije dostupan. Pokušajte ponovo kasnije.");
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "Došlo je do greške. Pokušajte ponovo.");
    }
    showMessage("Hvala! Javićemo vam se uskoro.", "ok");
    form.reset();
  } catch (error) {
    showMessage(error.message, "error");   // the typed text stays in the form
  }
  submitButton.disabled = false;
});
