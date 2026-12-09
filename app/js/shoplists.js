/* ==========================================================================
   Hivora — Saved shopping lists (reusable templates)
   A "Saved lists" section inside the Shopping sheet, plus an editor sheet. Everything goes through the normal Store
   (local-first, synced as the `shoplists` collection) and adds to the active list with the normal `shopping` records, so
   nothing about the existing shopping list changes. Adding a saved list NEVER removes, clears or overwrites what's there.
   ========================================================================== */
import { SHOP_CATEGORIES, parseItem, catLabel } from './shopping-logic.js';
import { LIMITS, planAdd, itemsFromShopping, uniqueName, cleanItems, nameKey } from './shoplists-logic.js';

export function initShoplists(DM) {
  const { Store, UI, Modal, confirmDialog } = DM;
  const { $, esc, icon, cleanText, plural } = DM.helpers;
  const shopSheet = $('#m-shopping'), form = $('#shoppingForm');
  const editor = $('#m-shoplist'), body = $('#slBody');
  if (!shopSheet || !form || !editor || !body) return;

  const ui = { prompt: '', openId: '', editItem: '', editorPrompt: false, fresh: false };
  const lists = () => Store.state.shoplists.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const get = (id) => Store.get('shoplists', id);
  const count = (n) => plural(n, 'item', 'items');

  /* ---------------- adding to the active shopping list ---------------- */
  function apply(items, mode, label) {
    const plan = planAdd(items, Store.state.shopping, mode);
    const addedIds = [], restoredIds = [];
    plan.add.forEach((it) => { const r = Store.add('shopping', { name: it.name, quantity: it.quantity || '', category: it.category || 'other', checked: false }); addedIds.push(r.id); });
    plan.restore.forEach((r) => { Store.update('shopping', r.id, { checked: false }); restoredIds.push(r.id); });
    const n = addedIds.length + restoredIds.length;
    if (!n) { UI.toast(plan.skip.length ? 'Everything is already on your list' : 'Nothing to add'); return n; }
    const parts = [`Added ${count(addedIds.length + restoredIds.length)}`];
    if (restoredIds.length) parts.push(`${restoredIds.length} bought earlier put back`);
    if (plan.skip.length) parts.push(`${plan.skip.length} already there`);
    UI.toast(`${label ? `${label}: ` : ''}${parts.join(' · ')}`, { action: { label: 'Undo', fn: () => {
      addedIds.forEach((id) => Store.remove('shopping', id));
      restoredIds.forEach((id) => Store.update('shopping', id, { checked: true }));
    } } });
    return n;
  }
  /** One tap: add everything; only ask when some of it is already waiting on the list. */
  function addList(id) {
    const l = get(id); if (!l) return;
    if (!l.items.length) { UI.toast('This list is empty. Open it to add items.'); return; }
    const plan = planAdd(l.items, Store.state.shopping, 'new');
    if (plan.dupes === 0) { apply(l.items, 'new', l.name); ui.prompt = ''; ui.editorPrompt = false; draw(); return; }
    if (editor.hidden === false) ui.editorPrompt = true; else ui.prompt = id;
    draw();
  }
  function addOne(listId, itemId, force) {
    const l = get(listId); const it = l && l.items.find((x) => x.id === itemId); if (!it) return;
    const waiting = Store.state.shopping.some((s) => !s.checked && nameKey(s.name) === nameKey(it.name));
    if (waiting && !force) { UI.toast(`“${it.name}” is already on your list`, { action: { label: 'Add again', fn: () => addOne(listId, itemId, true) } }); return; }
    apply([it], force ? 'all' : 'new', '');
  }

  /* ---------------- list management ---------------- */
  function create(name, items) {
    if (Store.state.shoplists.length >= LIMITS.lists) { UI.toast(`You can keep up to ${LIMITS.lists} saved lists. Delete one first.`); return null; }
    return Store.add('shoplists', { name: uniqueName(name, Store.state.shoplists), items });
  }
  function openEditor(id, { rename = false, fresh = false } = {}) {
    ui.openId = id; ui.editItem = ''; ui.editorPrompt = false; ui.fresh = fresh; drawEditor();
    Modal.open('m-shoplist', { focus: rename ? '#slName' : null });
    if (rename) setTimeout(() => { const n = $('#slName'); if (n) { n.focus(); n.select(); } }, 120);
  }
  function saveCurrent() {
    const items = itemsFromShopping(Store.state.shopping);
    if (!items.length) { UI.toast('Add something to your shopping list first, then save it as a list.'); return; }
    const l = create('My shopping list', items); if (!l) return;
    UI.toast(`Saved ${count(items.length)}. Name your list.`);
    openEditor(l.id, { rename: true });
  }
  function newList() {
    const l = create('New list', []); if (!l) return;
    openEditor(l.id, { rename: true, fresh: true });
  }
  const saveItems = (l, items) => Store.update('shoplists', l.id, { items: cleanItems(items) });

  async function removeList(id) {
    const l = get(id); if (!l) return;
    const yes = await confirmDialog({ title: `Delete “${l.name}”?`, message: 'This saved list will be removed. Your current shopping list isn’t affected.', okLabel: 'Delete list' });
    if (!yes) return;
    const r = Store.remove('shoplists', id);
    Modal.close('m-shoplist'); ui.openId = '';
    if (r) UI.toast(`Deleted “${r.item.name}”`, { action: { label: 'Undo', fn: () => Store.restore('shoplists', r.item, r.index) } });
  }

  /* ---------------- the Saved lists section inside Shopping ---------------- */
  const section = document.createElement('section');
  section.className = 'saved'; section.id = 'shopSaved'; section.setAttribute('aria-labelledby', 'savedTitle');
  const anchor = $('.shop__sort', shopSheet) || $('#shoppingHint') || form;
  anchor.after(section);

  function card(l) {
    const chips = l.items.slice(0, 4).map((it) => `<button type="button" class="slchip" data-action="sl-add-item" data-item="${esc(it.id)}" aria-label="Add ${esc(it.name)} to shopping list">${icon('plus')}<span>${esc(it.name)}</span></button>`).join('');
    const more = l.items.length > 4 ? `<button type="button" class="slchip slchip--more" data-action="sl-open" aria-label="See all ${l.items.length} items">+${l.items.length - 4} more</button>` : '';
    let actions = `<button type="button" class="btn btn--primary btn--sm" data-action="sl-add">${icon('plus')}Add to shopping list</button><button type="button" class="btn btn--ghost btn--sm" data-action="sl-open">View / edit</button>`;
    if (ui.prompt === l.id) {
      const dupes = planAdd(l.items, Store.state.shopping, 'new').dupes;
      actions = `<p class="slcard__ask" role="status">${plural(dupes, 'item is', 'items are')} already on your list.</p>
        <div class="slcard__row"><button type="button" class="btn btn--primary btn--sm" data-action="sl-add-new">Add only new</button><button type="button" class="btn btn--ghost btn--sm" data-action="sl-add-dupes">Add all anyway</button><button type="button" class="icon-btn" data-action="sl-cancel" aria-label="Cancel">${icon('x')}</button></div>`;
    }
    return `<li class="slcard" data-id="${esc(l.id)}"><div class="slcard__top"><strong>${esc(l.name)}</strong><small>${count(l.items.length)}</small></div>
      ${l.items.length ? `<div class="slcard__chips">${chips}${more}</div>` : '<p class="slcard__empty">No items yet</p>'}
      <div class="slcard__actions">${actions}</div></li>`;
  }
  function drawSection() {
    const ls = lists();
    section.innerHTML = `<div class="saved__head"><h3 id="savedTitle">Saved lists</h3>
        <div class="saved__tools"><button type="button" class="btn btn--ghost btn--sm" data-action="sl-save-current">Save this list</button><button type="button" class="btn btn--ghost btn--sm" data-action="sl-new">${icon('plus')}New</button></div></div>
      ${ls.length ? `<ul class="saved__cards">${ls.map(card).join('')}</ul>`
        : `<div class="saved__empty"><span class="saved__icon">${icon('list')}</span><p><strong>Reusable lists for the things you always buy.</strong><br>Tap <b>Save this list</b> to keep what’s on your list now, or <b>New</b> to build one from scratch (weekly shop, pet supplies, packed lunches…). Then add it again in one tap.</p></div>`}`;
  }

  /* ---------------- the editor sheet ---------------- */
  const catSelect = (sel) => `<select class="input shop__sel" data-f="category" aria-label="Aisle">${SHOP_CATEGORIES.map((c) => `<option value="${c.key}"${c.key === sel ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select>`;
  function itemRow(it) {
    if (it.id === ui.editItem) {
      return `<li class="slitem is-editing" data-item="${esc(it.id)}"><div class="shop__edit"><input class="input" data-f="name" type="text" maxlength="80" value="${esc(it.name)}" aria-label="Item name">
        <div class="shop__edit2"><input class="input" data-f="quantity" type="text" maxlength="30" value="${esc(it.quantity)}" placeholder="Qty (e.g. 2)" aria-label="Quantity">${catSelect(it.category)}</div>
        <div class="shop__edit3"><button type="button" class="btn btn--ghost" data-action="sl-item-cancel">Cancel</button><button type="button" class="btn btn--primary" data-action="sl-item-save">Save</button></div></div></li>`;
    }
    return `<li class="slitem" data-item="${esc(it.id)}">
      <button type="button" class="slitem__add" data-action="sl-add-item" aria-label="Add ${esc(it.name)} to shopping list">${icon('plus')}</button>
      <button type="button" class="slitem__main" data-action="sl-item-edit" aria-label="Edit ${esc(it.name)}"><span class="shop__name">${esc(it.name)}</span>${it.quantity ? `<span class="shop__qty">${esc(it.quantity)}</span>` : ''}<small>${esc(catLabel(it.category))}</small></button>
      <button type="button" class="icon-btn icon-btn--danger" data-action="sl-item-remove" aria-label="Remove ${esc(it.name)} from this list">${icon('trash')}</button></li>`;
  }
  function drawEditor() {
    const l = get(ui.openId);
    if (!l) { if (!editor.hidden) Modal.close('m-shoplist'); return; }
    $('#slSub').textContent = count(l.items.length);
    const keepName = document.activeElement && document.activeElement.id === 'slName' ? document.activeElement.value : null;
    let addBlock = `<button type="button" class="btn btn--primary slbig" data-action="sl-add">${icon('plus')}Add entire list to shopping list</button>`;
    if (ui.editorPrompt) {
      const dupes = planAdd(l.items, Store.state.shopping, 'new').dupes;
      addBlock = `<div class="slcard__ask" role="status">${plural(dupes, 'item is', 'items are')} already on your list.</div>
        <div class="slcard__row"><button type="button" class="btn btn--primary" data-action="sl-add-new">Add only new</button><button type="button" class="btn btn--ghost" data-action="sl-add-dupes">Add all anyway</button><button type="button" class="btn btn--ghost" data-action="sl-cancel">Cancel</button></div>`;
    }
    body.innerHTML = `
      <div class="field"><label class="field__label" for="slName">List name</label><input class="input" id="slName" type="text" maxlength="${LIMITS.name}" value="${esc(keepName ?? l.name)}" autocomplete="off"></div>
      ${l.items.length ? addBlock : ''}
      <h3 class="group-title">Items</h3>
      ${l.items.length ? `<ul class="slitems">${l.items.map(itemRow).join('')}</ul>` : '<p class="fine">No items yet. Add some below, like “2 litres of milk”.</p>'}
      <form class="quickadd" id="slAddForm" autocomplete="off" novalidate><input id="slAddInput" class="quickadd__input" type="text" maxlength="80" placeholder="Add an item to this list…" enterkeyhint="done" aria-label="Add an item to this saved list"><button type="submit" class="quickadd__btn" aria-label="Add item to saved list">${icon('plus')}</button></form>
      <p class="field__hint" id="slHint">Quantities and aisles are worked out for you.</p>
      <div class="sheet__actions"><button type="button" class="btn btn--danger" data-action="sl-delete">Delete list</button><button type="button" class="btn btn--primary" data-action="close-modal">Done</button></div>`;
  }
  function renameCurrent(value) {
    const l = get(ui.openId); if (!l) return;
    const name = cleanText(value, LIMITS.name);
    if (!name) { $('#slName').value = l.name; UI.toast('A list needs a name'); return; }
    const unique = uniqueName(name, Store.state.shoplists, l.id);
    if (unique !== l.name) Store.update('shoplists', l.id, { name: unique });
    if (unique !== name) UI.toast(`Named “${unique}” (that name was taken)`);
    ui.fresh = false;
  }
  editor.addEventListener('change', (e) => { if (e.target.id === 'slName') renameCurrent(e.target.value); });
  editor.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'slName') { e.preventDefault(); renameCurrent(e.target.value); const a = $('#slAddInput'); if (a) a.focus(); }
    if (e.key === 'Enter' && e.target.closest('.slitem.is-editing') && e.target.matches('input')) { e.preventDefault(); saveItemEdit(); }
  });
  editor.addEventListener('input', (e) => {
    if (e.target.id !== 'slAddInput') return;
    const t = cleanText(e.target.value, 80); const h = $('#slHint'); if (!h) return;
    if (!t) { h.textContent = 'Quantities and aisles are worked out for you.'; return; }
    const p = parseItem(t); h.textContent = `Adding ${p.quantity ? `${p.quantity} × ` : ''}${p.name} · ${catLabel(p.category)}`;
  });
  editor.addEventListener('submit', (e) => {
    if (e.target.id !== 'slAddForm') return;
    e.preventDefault();
    const l = get(ui.openId); const input = $('#slAddInput'); if (!l || !input) return;
    const text = cleanText(input.value, 80); if (!text) return;
    const p = parseItem(text); if (!p.name) return;
    if (l.items.some((x) => nameKey(x.name) === nameKey(p.name))) { UI.toast(`“${p.name}” is already in this list`); input.select(); return; }
    if (l.items.length >= LIMITS.items) { UI.toast(`A saved list can hold up to ${LIMITS.items} items.`); return; }
    saveItems(l, [...l.items, { name: p.name, quantity: p.quantity, category: p.category }]);
    const again = $('#slAddInput'); if (again) again.focus();
  });
  function saveItemEdit() {
    const l = get(ui.openId); const row = $('.slitem.is-editing', editor); if (!l || !row) return;
    const name = cleanText(row.querySelector('[data-f=name]').value, 80);
    if (!name) { const n = row.querySelector('[data-f=name]'); n.classList.add('is-invalid'); n.focus(); return; }
    const quantity = cleanText(row.querySelector('[data-f=quantity]').value, 30), category = row.querySelector('[data-f=category]').value;
    if (l.items.some((x) => x.id !== ui.editItem && nameKey(x.name) === nameKey(name))) { UI.toast(`“${name}” is already in this list`); return; }
    const id = ui.editItem; ui.editItem = '';
    saveItems(l, l.items.map((x) => (x.id === id ? { ...x, name, quantity, category } : x)));
  }
  const itemId = (el) => { const li = el.closest('[data-item]'); return li ? li.dataset.item : el.dataset.item || ''; };
  const cardId = (el) => { const li = el.closest('[data-id]'); return li ? li.dataset.id : ''; };
  const curList = (el) => (editor.contains(el) ? ui.openId : cardId(el));

  /* ---------------- close-up: tidy an untouched "New list" ---------------- */
  new MutationObserver(() => {
    if (!editor.hidden) return;
    const l = get(ui.openId);
    if (l && ui.fresh && !l.items.length && /^New list( \d+)?$/.test(l.name)) Store.remove('shoplists', l.id);
    ui.openId = ''; ui.editItem = ''; ui.editorPrompt = false; ui.fresh = false; draw();
  }).observe(editor, { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(() => { if (shopSheet.hidden) { ui.prompt = ''; } else draw(); }).observe(shopSheet, { attributes: true, attributeFilter: ['hidden'] });

  function draw() { drawSection(); if (!editor.hidden) drawEditor(); }
  DM.onRender(() => { if (!shopSheet.hidden || !editor.hidden || (DM.shopOnPage && DM.shopOnPage())) draw(); });
  drawSection();

  DM.registerActions({
    'sl-save-current': () => saveCurrent(),
    'sl-new': () => newList(),
    'sl-add': (el) => addList(curList(el)),
    'sl-add-new': (el) => { const id = curList(el); const l = get(id); if (l) { apply(l.items, 'new', l.name); ui.prompt = ''; ui.editorPrompt = false; draw(); } },
    'sl-add-dupes': (el) => { const id = curList(el); const l = get(id); if (l) { apply(l.items, 'all', l.name); ui.prompt = ''; ui.editorPrompt = false; draw(); } },
    'sl-cancel': () => { ui.prompt = ''; ui.editorPrompt = false; draw(); },
    'sl-open': (el) => openEditor(cardId(el)),
    'sl-add-item': (el) => addOne(curList(el), itemId(el), false),
    'sl-item-edit': (el) => { ui.editItem = itemId(el); drawEditor(); const n = $('.slitem.is-editing [data-f=name]', editor); if (n) n.focus(); },
    'sl-item-cancel': () => { ui.editItem = ''; drawEditor(); },
    'sl-item-save': () => saveItemEdit(),
    'sl-item-remove': (el) => { const l = get(ui.openId); if (!l) return; const id = itemId(el); const gone = l.items.find((x) => x.id === id); const before = l.items.slice(); saveItems(l, l.items.filter((x) => x.id !== id)); if (gone) UI.toast(`Removed “${gone.name}”`, { action: { label: 'Undo', fn: () => { const cur = get(ui.openId); if (cur) Store.update('shoplists', cur.id, { items: before }); } } }); },
    'sl-delete': () => removeList(ui.openId),
  });
}
