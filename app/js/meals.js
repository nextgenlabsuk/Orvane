/* ==========================================================================
   Hivora — meal planner (Household › Meals).
   Pick a day, then breakfast, lunch or dinner. Meals you've had before are one tap ("Your meals").
   Free: planning. Premium: ingredients saved with a meal, and adding what you need to the shopping list
   (when you save a meal, or "Shop for this week" for everything planned from today to Sunday).
   Shared with a partner like the shopping list (sync.js / mapping.js); pure helpers in meals-logic.js.
   ========================================================================== */
import { mealIngredients, SLOTS, slotName, dayPlan, recipesByUse, findRecipe, splitIngredients, missingIngredients, ingredientsFor, weekStart, weekDays, weekLabel, addDays, normalise } from './meals-logic.js';
import { guessCategory } from './shopping-logic.js';

export function initMeals(DM) {
  const { Store, UI, Modal, Account } = DM;
  const { $, esc, icon, todayStr } = DM.helpers;
  const st = { day: '', sheet: null };                 // the day picked on the strip; what the sheet is editing
  const premium = () => !!(DM.Entitlements && DM.Entitlements.has('meal-planning'));
  const meals = () => Store.state.meals || [];
  const dayName = (d, long = false) => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-GB', long ? { weekday: 'long', day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric' }); };
  const shortDay = (d) => { const [y, m, dd] = d.split('-').map(Number); const x = new Date(y, m - 1, dd); return [x.toLocaleDateString('en-GB', { weekday: 'short' }), x.getDate()]; };

  /** 0.50.0: what you need for a meal, under it. Ones already on the shopping list are marked. */
  function rowIngrHtml(m) {
    const list = mealIngredients(meals(), m, Store.state.shopping);
    if (!list.length) return premium() ? '<span class="meal-ingr-line meal-ingr-line--none">No ingredients yet. Tap to add them</span>' : '';
    const onList = list.filter((x) => x.onList).length;
    return `<span class="meal-ingr-line" aria-label="Ingredients: ${esc(list.map((x) => x.name + (x.onList ? ' (on the shopping list)' : '')).join(', '))}">`
      + list.map((x) => `<span class="meal-ingr-pill${x.onList ? ' is-listed' : ''}">${x.onList ? icon('check') : ''}${esc(x.name)}</span>`).join('')
      + `</span>${onList ? `<small class="meal-ingr-note">${onList === list.length ? 'All on the shopping list' : `${onList} on the shopping list`}</small>` : ''}`;
  }

  /* ---------------------------- the section ---------------------------- */
  function sectionHtml() {
    const today = todayStr();
    if (!st.day) st.day = today;
    const start = weekStart(st.day); const days = weekDays(start);
    const plan = dayPlan(meals(), st.day);
    const thisWeek = start === weekStart(today);
    const strip = days.map((d) => {
      const [wd, n] = shortDay(d); const p = dayPlan(meals(), d); const count = SLOTS.filter(([k]) => p[k]).length;
      return `<button type="button" class="meal-day${d === st.day ? ' is-on' : ''}${d === today ? ' is-today' : ''}" data-action="meal-day" data-day="${d}" aria-pressed="${d === st.day}" aria-label="${esc(dayName(d, true))}${count ? `, ${count} planned` : ''}"><small>${esc(wd)}</small><strong>${n}</strong><i aria-hidden="true">${'•'.repeat(count)}</i></button>`;
    }).join('');
    const rows = SLOTS.map(([k, name]) => {
      const m = plan[k];
      return m
        ? `<button type="button" class="meal-row" data-action="meal-edit" data-id="${esc(m.id)}"><span class="meal-row__slot meal-row__slot--${k}">${name}</span><span class="meal-row__t"><strong>${esc(m.title)}</strong>${m.note ? `<small>${esc(m.note)}</small>` : ''}${rowIngrHtml(m)}</span>${icon('chevron', 'meal-row__chev')}</button>`
        : `<button type="button" class="meal-row meal-row--empty" data-action="meal-add" data-slot="${k}"><span class="meal-row__slot meal-row__slot--${k}">${name}</span><span class="meal-row__t meal-row__add">${icon('plus')}Add</span></button>`;
    }).join('');
    const from = st.day > today ? st.day : today; const to = addDays(start, 6);
    const need = missingIngredients(ingredientsFor(meals(), from < start ? start : from, to).map((x) => x.name), Store.state.shopping);
    // Premium only (Free users see it in Household's one Premium card and in the meal sheet, never as a second advert here).
    const shop = to < today || !premium() ? ''
      : `<button type="button" class="meal-shop" data-action="meal-shop">${icon('basket')}<span><strong>Shop for ${thisWeek ? 'this week' : 'that week'}</strong><small>${need.length ? `Adds ${need.length} ${need.length === 1 ? 'ingredient' : 'ingredients'} you haven’t got to the shopping list` : 'Everything for your planned meals is on the list'}</small></span></button>`;
    return `<div class="section__head"><h2 id="hh-h-meals">Meals</h2>
        <div class="meal-nav"><button type="button" class="icon-btn" data-action="meal-week" data-step="-7" aria-label="Last week">${icon('chevron', 'icon meal-nav__back')}</button><span class="meal-nav__label">${thisWeek ? 'This week' : esc(weekLabel(start))}</span><button type="button" class="icon-btn" data-action="meal-week" data-step="7" aria-label="Next week">${icon('chevron')}</button></div></div>
      <div class="card meal-card">
        <div class="meal-strip" role="group" aria-label="Days">${strip}</div>
        <p class="meal-dayname">${st.day === today ? 'Today · ' : ''}${esc(dayName(st.day, true))}${Account.circle && Account.circle.members && Account.circle.members.length > 1 ? ' <span class="meal-shared">· shared</span>' : ''}</p>
        <div class="meal-rows">${rows}</div>
        ${shop}
      </div>`;
  }
  function draw() { const host = $('#hhMeals'); if (!host) return; const html = sectionHtml(); if (host.dataset.html === html) return; host.dataset.html = html; host.innerHTML = html; }

  /* ---------------------------- the sheet ---------------------------- */
  const f = { title: $('#mealTitle'), note: $('#mealNote') };
  function ingrHtml(recipe) {
    if (!premium()) {
      return `<div class="meal-ingr__locked"><p><strong>Ingredients</strong> <span class="badge badge--premium">${icon('lock')}Premium</span></p><p class="fine">Save ingredients with a meal once, then add the ones you need to the shopping list in one tap.</p><button type="button" class="btn btn--ghost btn--sm" data-action="open-premium" data-feature="meal-planning">See Premium</button></div>`;
    }
    const list = recipe ? recipe.ingredients : [];
    return `<div class="field"><p class="field__label" id="mealIngrLabel">Ingredients (optional)</p>
      <div class="meal-ingr__list" id="mealIngr" role="group" aria-labelledby="mealIngrLabel">${ingrRows(list)}</div>
      <button type="button" class="meal-ingr__add" data-action="meal-ingr-add">${icon('plus')}Add another ingredient</button>
      <p class="field__hint">Saved with the meal, so next time they’re already there.</p></div>
      <label class="meal-check"><input type="checkbox" id="mealToList" checked> Add the ones I need to the shopping list</label>`;
  }
  /** One box per ingredient (always at least one empty box to type in), each with a × to take it out. */
  function ingrRows(list) {
    const items = list.length ? list : [''];
    return items.map((v, i) => `<div class="meal-ingr__row"><input class="input meal-ingr__in" type="text" maxlength="60" autocomplete="off" enterkeyhint="next" value="${esc(v)}" placeholder="${i === 0 ? 'e.g. Potatoes' : 'Another ingredient'}" aria-label="Ingredient ${i + 1}"><button type="button" class="icon-btn meal-ingr__x" data-action="meal-ingr-remove" aria-label="Remove ${v ? esc(v) : 'this ingredient'}">${icon('x')}</button></div>`).join('');
  }
  const ingrValues = () => [...document.querySelectorAll('#mealIngr .meal-ingr__in')].map((i) => i.value);
  const setIngr = (list) => { const box = $('#mealIngr'); if (box) box.innerHTML = ingrRows(list); };
  function addIngrBox(after) {
    const box = $('#mealIngr'); if (!box) return;
    const vals = ingrValues(); if (vals.length >= 30) { UI.toast('That’s the most ingredients for one meal (30)'); return; }
    const at = after ? [...box.querySelectorAll('.meal-ingr__in')].indexOf(after) + 1 : vals.length;
    vals.splice(at, 0, ''); box.innerHTML = ingrRows(vals);
    const ins = box.querySelectorAll('.meal-ingr__in'); if (ins[at]) ins[at].focus();
  }
  function recipesHtml(current) {
    const list = recipesByUse(meals()).slice(0, 12);
    $('#mealRecipesField').hidden = !list.length;
    return list.map((r) => `<button type="button" class="meal-chip${current && current.toLowerCase() === r.title.toLowerCase() ? ' is-on' : ''}" data-action="meal-pick" data-id="${esc(r.id)}" aria-pressed="${!!(current && current.toLowerCase() === r.title.toLowerCase())}">${esc(r.title)}</button>`).join('');
  }
  function openSheet({ id = '', slot = 'dinner', date = '' } = {}) {
    const cur = id ? Store.get('meals', id) : null;
    if (id && !cur) return;
    const d = cur ? cur.date : (date || st.day || todayStr()); const s = cur ? cur.slot : slot;
    st.sheet = { id: cur ? cur.id : '', date: d, slot: s };
    $('#mealWhen').textContent = `${dayName(d)} · ${slotName(s)}`;
    $('#mealSheetTitle').textContent = cur ? 'Change meal' : 'Add a meal';
    $('#mealTitleLabel').textContent = s === 'dinner' ? 'What’s for dinner?' : s === 'lunch' ? 'What’s for lunch?' : 'What’s for breakfast?';
    f.title.value = cur ? cur.title : ''; f.note.value = cur ? cur.note : '';
    $('#mealRecipes').innerHTML = recipesHtml(f.title.value);
    $('#mealIngrBox').innerHTML = ingrHtml(cur ? (cur.recipeId && Store.get('meals', cur.recipeId)) || findRecipe(meals(), cur.title) : null);
    $('#mealTitleError').textContent = '';
    $('#mealDelete').hidden = !cur; $('#mealSave').textContent = cur ? 'Save' : `Add ${slotName(s).toLowerCase()}`;
    Modal.open('m-meal', { focus: '#mealTitle' });
  }
  /** Typing a meal you've saved before fills in its ingredients (only if you haven't typed any yet). */
  f.title.addEventListener('input', () => {
    $('#mealTitleError').textContent = '';
    $('#mealRecipes').innerHTML = recipesHtml(f.title.value);
    const r = findRecipe(meals(), f.title.value);
    if (r && $('#mealIngr') && !ingrValues().some((v) => v.trim())) setIngr(r.ingredients);
  });

  function addToShopping(names) {
    const want = missingIngredients(names, Store.state.shopping);
    want.forEach((name) => Store.add('shopping', { name, quantity: '', category: guessCategory(name), checked: false }));
    return want.length;
  }

  $('#mealForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const sh = st.sheet; if (!sh) return;
    const title = String(f.title.value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!title) { $('#mealTitleError').textContent = 'Type a meal, or tap one of yours.'; f.title.focus(); return; }
    const note = String(f.note.value || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    // The saved meal ("Your meals"): made the first time, its ingredients kept up to date (Premium edits them).
    let recipe = findRecipe(meals(), title);
    const box = $('#mealIngr');
    const ingredients = box ? splitIngredients(ingrValues().join('\n')) : (recipe ? recipe.ingredients : []);
    if (!recipe) recipe = Store.add('meals', normalise({ kind: 'recipe', title, note: '', ingredients }));
    else if (box && JSON.stringify(recipe.ingredients) !== JSON.stringify(ingredients)) Store.update('meals', recipe.id, { ingredients });
    // The meal on the day: one per slot (changing it replaces it).
    const rec = normalise({ kind: 'plan', title, note, date: sh.date, slot: sh.slot, recipeId: recipe.id });
    const already = sh.id || (dayPlan(meals(), sh.date)[sh.slot] || {}).id;
    if (already) Store.update('meals', already, rec); else Store.add('meals', rec);
    let added = 0;
    const toList = $('#mealToList');
    if (premium() && toList && toList.checked && ingredients.length) added = addToShopping(ingredients);
    Modal.close('m-meal'); st.sheet = null; st.day = sh.date;
    UI.toast(added ? `${slotName(sh.slot)} saved · ${added} ${added === 1 ? 'ingredient' : 'ingredients'} added to the shopping list` : `${slotName(sh.slot)} saved`);
  });

  DM.registerActions({
    'meal-day': (el) => { st.day = el.dataset.day; draw(); },
    'meal-week': (el) => { st.day = addDays(weekStart(st.day || todayStr()), Number(el.dataset.step) || 0); if (weekStart(todayStr()) === st.day) st.day = todayStr(); draw(); },
    'meal-add': (el) => openSheet({ slot: el.dataset.slot, date: st.day }),
    'meal-edit': (el) => openSheet({ id: el.dataset.id }),
    'meal-pick': (el) => {
      const r = Store.get('meals', el.dataset.id); if (!r) return;
      f.title.value = r.title; $('#mealRecipes').innerHTML = recipesHtml(r.title);
      setIngr(r.ingredients);
    },
    'meal-ingr-add': () => addIngrBox(null),
    'meal-ingr-remove': (el) => {
      const row = el.closest('.meal-ingr__row'); const box = $('#mealIngr'); if (!row || !box) return;
      const i = [...box.querySelectorAll('.meal-ingr__row')].indexOf(row);
      const vals = ingrValues(); vals.splice(i, 1); setIngr(vals);
      const ins = box.querySelectorAll('.meal-ingr__in'); const next = ins[Math.min(i, ins.length - 1)]; if (next) next.focus();
    },
    'meal-delete': () => {
      const sh = st.sheet; if (!sh || !sh.id) return;
      const r = Store.remove('meals', sh.id);
      Modal.close('m-meal'); st.sheet = null;
      if (r) UI.toast(`Removed “${r.item.title}”`, { action: { label: 'Undo', fn: () => Store.restore('meals', r.item, r.index) } });
    },
    'meal-shop': () => {
      if (!premium()) return;
      const today = todayStr(); const start = weekStart(st.day || today); const from = start < today ? today : start;
      const n = addToShopping(ingredientsFor(meals(), from, addDays(start, 6)).map((x) => x.name));
      UI.toast(n ? `${n} ${n === 1 ? 'ingredient' : 'ingredients'} added to the shopping list` : 'You’ve got everything on the list already');
    },
  });
  // Enter in an ingredient box adds the next box (instead of saving the meal half-typed).
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('meal-ingr__in')) { e.preventDefault(); if (e.target.value.trim()) addIngrBox(e.target); }
  });
  DM.onRender(() => { if ($('#hhMeals')) draw(); });
}
