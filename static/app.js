(() => {
  const state = {
    types_produit: [],
    current: 0,
    data: {
      type_produit: "",
      denomination: "",
      numero_lot: "",
      date_entree: "",
      dlc: "",
      quantite: "",
      commentaire: "",
    },
  };

  const STEPS = [
    { key: "type_produit", chip: "Type", label: "1 / 7 — Type de produit", question: "Quel est le type de produit ?", type: "choice", required: true },
    { key: "denomination", chip: "Dénom.", label: "2 / 7 — Dénomination", question: "Quelle est la dénomination ?", type: "text", required: true, placeholder: "ex : Semelle VBF EPL SV XV" },
    { key: "numero_lot", chip: "Lot", label: "3 / 7 — Numéro de lot", question: "Numéro de lot ?", type: "text", required: false, mono: true, placeholder: "Laisser vide si inconnu" },
    { key: "date_entree", chip: "Entrée", label: "4 / 7 — Date d'entrée", question: "Date d'entrée dans le frigo ?", type: "date", required: false },
    { key: "dlc", chip: "DLC", label: "5 / 7 — DLC", question: "Date limite de consommation ?", type: "date", required: false },
    { key: "quantite", chip: "Qté", label: "6 / 7 — Quantité", question: "Quelle quantité ?", type: "text", required: true, mono: true, placeholder: "ex : 6.46 kg ou 3 pièces" },
    { key: "commentaire", chip: "Comm.", label: "7 / 7 — Commentaire", question: "Un commentaire à ajouter ?", type: "textarea", required: false, placeholder: "Laisser vide si rien à signaler" },
  ];

  const $ = (sel) => document.querySelector(sel);
  const views = {
    wizard: $("#view-wizard"),
    review: $("#view-review"),
    confirm: $("#view-confirm"),
    history: $("#view-history"),
  };

  function showView(name) {
    Object.values(views).forEach((v) => (v.hidden = true));
    views[name].hidden = false;
  }

  /* ---------------- Tracker ---------------- */
  function renderTracker() {
    const ul = $("#steps-tracker");
    ul.innerHTML = "";
    STEPS.forEach((s, i) => {
      const li = document.createElement("li");
      li.textContent = s.chip;
      if (i < state.current) li.classList.add("done");
      if (i === state.current) li.classList.add("current");
      ul.appendChild(li);
    });
  }

  /* ---------------- Step rendering ---------------- */
  function currentValue() {
    return state.data[STEPS[state.current].key];
  }

  function isStepValid() {
    const step = STEPS[state.current];
    if (!step.required) return true;
    return !!(currentValue() && currentValue().toString().trim());
  }

  function renderStep() {
    renderTracker();
    const step = STEPS[state.current];
    const card = $("#step-card");
    card.innerHTML = "";

    const label = document.createElement("p");
    label.className = "step-label";
    label.textContent = step.label;
    card.appendChild(label);

    const q = document.createElement("h2");
    q.className = "step-question";
    q.textContent = step.question;
    if (!step.required) {
      const tag = document.createElement("span");
      tag.className = "optional-tag";
      tag.textContent = "facultatif";
      q.appendChild(tag);
    }
    card.appendChild(q);

    if (step.type === "choice") {
      const grid = document.createElement("div");
      grid.className = "choice-grid";
      state.types_produit.forEach((opt) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "choice-btn" + (state.data.type_produit === opt ? " selected" : "");
        b.textContent = opt;
        b.addEventListener("click", () => {
          state.data.type_produit = opt;
          renderStep();
        });
        grid.appendChild(b);
      });
      card.appendChild(grid);
    } else if (step.type === "textarea") {
      const ta = document.createElement("textarea");
      ta.rows = 4;
      ta.placeholder = step.placeholder || "";
      ta.value = state.data[step.key] || "";
      ta.addEventListener("input", () => {
        state.data[step.key] = ta.value;
        updateNextState();
      });
      card.appendChild(ta);
      setTimeout(() => ta.focus(), 0);
    } else {
      const input = document.createElement("input");
      input.type = step.type; // "text" ou "date"
      if (step.mono) input.classList.add("mono");
      input.placeholder = step.placeholder || "";
      input.value = state.data[step.key] || "";
      input.addEventListener("input", () => {
        state.data[step.key] = input.value;
        updateNextState();
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") goNext();
      });
      card.appendChild(input);
      setTimeout(() => input.focus(), 0);
    }

    $("#btn-back").disabled = state.current === 0;
    $("#btn-back").style.visibility = state.current === 0 ? "hidden" : "visible";
    $("#btn-next").textContent = state.current === STEPS.length - 1 ? "Voir le récapitulatif" : "Suivant";
    updateNextState();
  }

  function updateNextState() {
    $("#btn-next").disabled = !isStepValid();
  }

  function goNext() {
    if (!isStepValid()) return;
    if (state.current === STEPS.length - 1) {
      openReview();
      return;
    }
    state.current += 1;
    renderStep();
  }

  function goBack() {
    if (state.current === 0) return;
    state.current -= 1;
    renderStep();
  }

  /* ---------------- Review ---------------- */
  function openReview() {
    const sel = $("#r-type");
    sel.innerHTML = "";
    state.types_produit.forEach((opt) => {
      const o = document.createElement("option");
      o.value = opt;
      o.textContent = opt;
      if (opt === state.data.type_produit) o.selected = true;
      sel.appendChild(o);
    });
    $("#r-denom").value = state.data.denomination || "";
    $("#r-lot").value = state.data.numero_lot || "";
    $("#r-date-entree").value = state.data.date_entree || "";
    $("#r-dlc").value = state.data.dlc || "";
    $("#r-qte").value = state.data.quantite || "";
    $("#r-comment").value = state.data.commentaire || "";
    $("#review-error").hidden = true;
    showView("review");
  }

  function collectReview() {
    return {
      type_produit: $("#r-type").value,
      denomination: $("#r-denom").value.trim(),
      numero_lot: $("#r-lot").value.trim(),
      date_entree: $("#r-date-entree").value,
      dlc: $("#r-dlc").value,
      quantite: $("#r-qte").value.trim(),
      commentaire: $("#r-comment").value.trim(),
    };
  }

  async function validateAndSave() {
    const payload = collectReview();
    const errEl = $("#review-error");
    errEl.hidden = true;

    if (!payload.denomination || !payload.quantite || !payload.type_produit) {
      errEl.textContent = "Type de produit, dénomination et quantité sont obligatoires.";
      errEl.hidden = false;
      return;
    }

    $("#btn-validate").disabled = true;
    $("#btn-validate").textContent = "Enregistrement…";
    try {
      const res = await fetch("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Erreur serveur");
      }
      const saved = await res.json();
      $("#confirm-detail").textContent =
        `${saved.denomination} — enregistré le ${new Date(saved.horodatage).toLocaleString("fr-FR")} (id #${saved.id})`;
      showView("confirm");
    } catch (e) {
      errEl.textContent = "Échec de l'enregistrement : " + e.message;
      errEl.hidden = false;
    } finally {
      $("#btn-validate").disabled = false;
      $("#btn-validate").textContent = "Valider et enregistrer";
    }
  }

  function resetWizard() {
    state.current = 0;
    state.data = {
      type_produit: "", denomination: "", numero_lot: "",
      date_entree: "", dlc: "", quantite: "", commentaire: "",
    };
    showView("wizard");
    renderStep();
  }

  /* ---------------- Historique ---------------- */
  async function openHistory() {
    showView("history");
    const tbody = document.querySelector("#history-table tbody");
    tbody.innerHTML = "<tr><td colspan='8'>Chargement…</td></tr>";
    try {
      const res = await fetch("/api/items?limit=200");
      const items = await res.json();
      if (!items.length) {
        tbody.innerHTML = "<tr><td colspan='8'>Aucun enregistrement pour l'instant.</td></tr>";
        return;
      }
      tbody.innerHTML = "";
      items.forEach((it) => {
        const tr = document.createElement("tr");
        const cell = (v) => {
          const td = document.createElement("td");
          if (v) { td.textContent = v; } else { td.textContent = "non renseigné"; td.className = "empty-val"; }
          return td;
        };
        tr.appendChild(cell(new Date(it.horodatage).toLocaleString("fr-FR")));
        tr.appendChild(cell(it.type_produit));
        tr.appendChild(cell(it.denomination));
        tr.appendChild(cell(it.numero_lot));
        tr.appendChild(cell(it.date_entree));
        tr.appendChild(cell(it.dlc));
        tr.appendChild(cell(it.quantite));
        tr.appendChild(cell(it.commentaire));
        tbody.appendChild(tr);
      });
    } catch (e) {
      tbody.innerHTML = "<tr><td colspan='8'>Erreur de chargement.</td></tr>";
    }
  }

  /* ---------------- Init ---------------- */
  async function init() {
    const cfg = await fetch("/api/config").then((r) => r.json());
    state.types_produit = cfg.types_produit;

    $("#btn-next").addEventListener("click", goNext);
    $("#btn-back").addEventListener("click", goBack);
    $("#btn-review-back").addEventListener("click", () => showView("wizard"));
    $("#btn-validate").addEventListener("click", validateAndSave);
    $("#btn-next-item").addEventListener("click", resetWizard);
    $("#btn-history").addEventListener("click", openHistory);
    $("#btn-history-back").addEventListener("click", () => showView("wizard"));

    renderStep();
    showView("wizard");
  }

  init();
})();
