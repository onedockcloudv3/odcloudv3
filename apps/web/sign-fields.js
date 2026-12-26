/**
 * Interactive field placement for OneDock Sign.
 * Opens a dialog with a relative page canvas. Click to place fields;
 * normalized coordinates are saved to /api/sign/envelopes/:id/fields.
 */
const fieldTypes = ["signature", "initials", "date", "text", "checkbox"];

export function openFieldPlacer(envelopeId, existing = []) {
  let fields = existing.map(f => ({...f, id: f.id || crypto.randomUUID()}));
  const dialog = document.createElement("dialog");
  dialog.className = "sign-review-dialog";
  dialog.innerHTML = `
    <div class="sign-dialog-head"><div><p class="sign-eyebrow">FIELD PLACEMENT</p><h2>Place signature fields</h2></div>
      <button class="sign-close" type="button" aria-label="Close">×</button></div>
    <p class="sign-muted">Click on the page to place a field. Drag the handles to resize. Coordinates are normalized 0–1.</p>
    <div style="display:flex;gap:12px;margin:12px 0;flex-wrap:wrap">
      <label>Type <select id="sf-type">${fieldTypes.map(t => `<option value="${t}">${t}</option>`).join("")}</select></label>
      <label>Page <input id="sf-page" type="number" min="1" value="1" style="width:60px"></label>
      <button class="sign-secondary" id="sf-clear" type="button">Clear page</button>
    </div>
    <div id="sf-canvas" style="position:relative;width:100%;max-width:520px;aspect-ratio:1/1.4;border:1px solid #c5d4e8;border-radius:8px;background:#fff;overflow:hidden;cursor:crosshair"></div>
    <div id="sf-list" style="margin-top:12px;font-size:13px"></div>
    <div class="sign-dialog-actions"><button class="sign-secondary" id="sf-cancel" type="button">Cancel</button><button class="sign-primary" id="sf-save" type="button">Save fields</button></div>
  `;
  document.body.append(dialog);
  dialog.showModal();

  const canvas = dialog.querySelector("#sf-canvas");
  const list = dialog.querySelector("#sf-list");
  const typeSel = dialog.querySelector("#sf-type");
  const pageInp = dialog.querySelector("#sf-page");

  function render() {
    const page = Number(pageInp.value) || 1;
    canvas.innerHTML = "";
    fields.filter(f => f.page === page).forEach(f => {
      const el = document.createElement("div");
      el.style.cssText = `position:absolute;left:${f.x*100}%;top:${f.y*100}%;width:${f.width*100}%;height:${f.height*100}%;border:2px solid #2a6fdb;background:#2a6fdb22;border-radius:3px;font-size:11px;display:flex;align-items:center;justify-content:center;color:#1a3a6b;pointer-events:none`;
      el.textContent = f.field_type;
      canvas.append(el);
    });
    list.innerHTML = fields.length
      ? fields.map((f, i) => `<div>Page ${f.page} · ${f.field_type} · x:${f.x.toFixed(2)} y:${f.y.toFixed(2)} <button type="button" data-rm="${i}">remove</button></div>`).join("")
      : "<em>No fields yet. Click the page to add one.</em>";
    list.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { fields.splice(Number(b.dataset.rm), 1); render(); });
  }

  canvas.addEventListener("click", e => {
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(0.85, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(0.9, (e.clientY - rect.top) / rect.height));
    fields.push({id: crypto.randomUUID(), page: Number(pageInp.value) || 1, field_type: typeSel.value, x, y, width: 0.18, height: 0.06, required: true});
    render();
  });
  pageInp.onchange = render;
  dialog.querySelector("#sf-clear").onclick = () => { const p = Number(pageInp.value) || 1; fields = fields.filter(f => f.page !== p); render(); };
  dialog.querySelector(".sign-close").onclick = dialog.querySelector("#sf-cancel").onclick = () => { dialog.close(); dialog.remove(); };
  dialog.querySelector("#sf-save").onclick = async () => {
    const btn = dialog.querySelector("#sf-save");
    btn.disabled = true;
    try {
      const res = await fetch(`/api/sign/envelopes/${encodeURIComponent(envelopeId)}/fields`, {
        method: "PUT", credentials: "same-origin", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({fields})
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "Could not save fields");
      dialog.close(); dialog.remove();
      const notice = document.getElementById("sign-notice-live");
      if (notice) { notice.hidden = false; notice.textContent = `Saved ${data.count ?? fields.length} field(s).`; }
    } catch (err) {
      btn.disabled = false;
      alert(err.message);
    }
  };
  render();
}

// Auto-attach if a "Place fields" button exists
document.addEventListener("click", e => {
  const btn = e.target.closest("[data-place-fields]");
  if (!btn) return;
  const id = btn.dataset.placeFields;
  if (id) openFieldPlacer(id);
});
