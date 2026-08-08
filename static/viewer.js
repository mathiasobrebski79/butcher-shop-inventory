(() => {
  const tbody = document.querySelector("#dashboard-table tbody");
  const toggle = document.querySelector("#toggle-last-inventaire");
  const inventaireInfo = document.querySelector("#inventaire-info");
  const botTabs = document.querySelector("#bot-tabs");

  // Libellés lisibles pour les bots connus — si un nouveau bot apparaît en
  // base sans être listé ici, son id brut s'affiche tel quel (dégradation
  // sans casser : pas besoin de modifier le viewer à chaque nouveau bot
  // pour qu'il reste utilisable, juste pour qu'il soit joliment nommé).
  const LIBELLES_BOTS = {
    chambre_froide: "Grande chambre froide",
    petite_chambre_froide: "Petite chambre froide",
    consommables: "Consommables labo",
  };

  let botSelectionne = null; // null = "Tous"

  async function renderBotTabs() {
    let bots = [];
    try {
      bots = await (await fetch("/api/bots")).json();
    } catch (e) {
      return; // pas bloquant : le tableau s'affiche quand même, juste sans onglets
    }

    botTabs.innerHTML = "";

    const tousBtn = document.createElement("button");
    tousBtn.type = "button";
    tousBtn.className = "bot-tab" + (botSelectionne === null ? " active" : "");
    tousBtn.textContent = "Tous";
    tousBtn.addEventListener("click", () => { botSelectionne = null; renderBotTabs(); load(); });
    botTabs.appendChild(tousBtn);

    bots.forEach((botId) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "bot-tab" + (botSelectionne === botId ? " active" : "");
      btn.textContent = LIBELLES_BOTS[botId] || botId;
      btn.addEventListener("click", () => { botSelectionne = botId; renderBotTabs(); load(); });
      botTabs.appendChild(btn);
    });
  }

  function localDateStr(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function cellInventaireId(id) {
    const td = document.createElement("td");
    if (!id) {
      td.textContent = "non renseigné";
      td.className = "empty-val";
      return td;
    }
    td.textContent = id.slice(0, 8); // UUID complet trop long pour une colonne de tableau
    td.title = id; // id complet visible au survol
    td.className = "mono-cell";
    return td;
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

  function cellPhotos(it) {
    const td = document.createElement("td");
    const chemins = [
      { path: it.photo_item_path, titre: "Photo de la pièce" },
      { path: it.photo_etiquette_path, titre: "Photo de l'étiquette" },
    ].filter((p) => p.path);

    if (!chemins.length) {
      td.textContent = "—";
      td.className = "empty-val";
      return td;
    }

    chemins.forEach(({ path, titre }) => {
      const a = document.createElement("a");
      a.href = "/photos/" + path; // servi par CE viewer (voir viewer.py), même origine
      a.target = "_blank";
      a.rel = "noopener";
      a.title = titre;
      const img = document.createElement("img");
      img.className = "thumb";
      img.width = 36;
      img.height = 36;
      img.src = "/photos/" + path;
      img.alt = titre;
      a.appendChild(img);
      td.appendChild(a);
    });
    return td;
  }

  function render(items, lastOnly) {
    tbody.innerHTML = "";

    if (!items.length) {
      tbody.innerHTML = "<tr><td colspan='12'>Aucun enregistrement.</td></tr>";
      inventaireInfo.hidden = true;
      return;
    }

    if (lastOnly) {
      const times = items.map((it) => new Date(it.saisi_le));
      const min = new Date(Math.min(...times));
      const max = new Date(Math.max(...times));
      inventaireInfo.hidden = false;
      inventaireInfo.textContent =
        `Dernier inventaire : ${min.toLocaleDateString("fr-FR")} ` +
        `${min.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} → ` +
        `${max.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} ` +
        `— ${items.length} saisie(s)`;
    } else {
      inventaireInfo.hidden = true;
    }

    const today = localDateStr(0);
    const tomorrow = localDateStr(1);

    items.forEach((it) => {
      const tr = document.createElement("tr");
      if (it.dlc === today) tr.classList.add("row-dlc-today");
      else if (it.dlc === tomorrow) tr.classList.add("row-dlc-tomorrow");

      tr.appendChild(cellInventaireId(it.inventaire_id));
      tr.appendChild(cell(new Date(it.saisi_le).toLocaleString("fr-FR")));
      tr.appendChild(cell(it.recu_le ? new Date(it.recu_le).toLocaleString("fr-FR") : null));
      tr.appendChild(cell(it.type_produit));
      tr.appendChild(cell(it.denomination));
      tr.appendChild(cell(it.numero_lot));
      tr.appendChild(cell(it.date_entree));
      tr.appendChild(cell(it.dlc));
      tr.appendChild(cell(it.localisation));
      tr.appendChild(cell(it.quantite));
      tr.appendChild(cell(it.commentaire));
      tr.appendChild(cellPhotos(it));
      tbody.appendChild(tr);
    });
  }

  async function load() {
    const lastOnly = toggle.checked;
    try {
      const params = new URLSearchParams({ last_only: lastOnly ? "true" : "false" });
      if (botSelectionne) params.set("bot_id", botSelectionne);
      const res = await fetch("/api/items?" + params.toString());
      const items = await res.json();
      render(items, lastOnly);
    } catch (e) {
      tbody.innerHTML = "<tr><td colspan='12'>Erreur de chargement.</td></tr>";
    }
  }

  toggle.addEventListener("change", load);
  renderBotTabs();
  load();
  setInterval(() => { renderBotTabs(); load(); }, 30000); // rafraîchissement automatique toutes les 30s
})();
