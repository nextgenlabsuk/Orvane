/* Hivora — the little green dot that marks an item you share with your partner (shopping, chores, key dates, notes). */
export function makeSharedDot(DM) {
  const { Account } = DM; const { esc } = DM.helpers;
  /** HTML for the dot, or '' when the item is not shared (or the person is no longer in a circle). */
  return function sharedDot(item) {
    const c = Account && Account.circle;
    if (!c || !item || !item.circleId || item.circleId !== c.id) return '';
    const others = (c.members || []).filter((m) => !m.me);
    const name = (others[0] && others[0].name) || 'your partner';
    const mine = !item.ownerId || (c.members || []).some((m) => m.me && m.id === item.ownerId);
    const label = mine ? `Shared with ${name}` : `Added by ${name}`;
    return `<span class="shared-dot${mine ? '' : ' shared-dot--theirs'}" role="img" aria-label="${esc(label)}" title="${esc(label)}"></span>`;
  };
}
