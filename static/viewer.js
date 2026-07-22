(() => {
  const tbody = document.querySelector("#dashboard-table tbody");
  const toggle = document.querySelector("#toggle-last-edl");
  const edlInfo = document.querySelector("#edl-info");

  function localDateStr(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function cell(v) {
    const td = document.createElement("td");
    if (v) {
      td.textContent = v;
    } else {
      td.textContent = "non renseigné";
      td.className = "empty-val";
    }
    return td;
  }

  function render(items, lastOnly) {
    tbody.innerHTML = "";

    if (!items.length) {
      tbody.innerHTML = "<tr><td colspan='8'>Aucun enregistrement.</td></tr>";
      edlInfo.hidden = true;
      return;
    }

    if (lastOnly) {
      const times = items.map((it) => new Date(it.horodatage));
      const min = new Date(Math.min(...times));
      const max = new Date(Math.max(...times));
      edlInfo.hidden = false;
      edlInfo.textContent =
        `Dernier état des lieux : ${min.toLocaleDateString("fr-FR")} ` +
        `${min.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} → ` +
        `${max.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} ` +
        `— ${items.length} saisie(s)`;
    } else {
      edlInfo.hidden = true;
    }

    const today = localDateStr(0);
    const tomorrow = localDateStr(1);

    items.forEach((it) => {
      const tr = document.createElement("tr");
      if (it.dlc === today) tr.classList.add("row-dlc-today");
      else if (it.dlc === tomorrow) tr.classList.add("row-dlc-tomorrow");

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
  }

  async function load() {
    const lastOnly = toggle.checked;
    try {
      const res = await fetch("/api/items?last_only=" + (lastOnly ? "true" : "false"));
      const items = await res.json();
      render(items, lastOnly);
    } catch (e) {
      tbody.innerHTML = "<tr><td colspan='8'>Erreur de chargement.</td></tr>";
    }
  }

  toggle.addEventListener("change", load);
  load();
  setInterval(load, 30000); // rafraîchissement automatique toutes les 30s
})();
