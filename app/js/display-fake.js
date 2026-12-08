/* ==========================================================================
   Hivora — Kitchen Display: made-up sample data (Stage 2 only).
   Stage 3 replaces this with the household's real chores, shopping and reminders.
   Meals and Little Helpers stay null until those features exist, so the display shows its placeholder tiles.
   ========================================================================== */
export function fakeData(now = new Date()) {
  const evening = now.getHours() >= 16;
  return {
    place: 'Our kitchen',
    weather: evening ? { temp: 4, text: 'Clear tonight', icon: 'moon' } : { temp: 6, text: 'Cloudy', icon: 'cloud' },
    bin: { day: 'tomorrow', label: 'Recycling (blue bin)' },
    meals: null,          // no meal planner yet → placeholder tiles
    helpers: null,        // no Little Helpers yet → placeholder card
    chores: [
      { id: 'c1', title: 'Empty the dishwasher', who: 'Sam', done: true },
      { id: 'c2', title: 'Feed the cat', who: 'Sam', done: evening },
      { id: 'c3', title: 'Hoover downstairs', who: 'Luke', done: false },
      { id: 'c4', title: 'Put a wash on', who: 'Sonya', done: false },
    ],
    upcoming: evening
      ? [{ time: '18:30', label: 'Swimming · Sam' }, { time: '19:00', label: 'Put the bins out' }, { day: 'Wed', time: '09:00', label: 'Parents’ evening' }]
      : [{ time: '09:15', label: 'School drop-off' }, { time: '14:00', label: 'Dentist · Sam' }, { time: '15:15', label: 'School pick-up' }],
    shopping: [
      { id: 's1', name: 'Milk', got: false }, { id: 's2', name: 'Bread', got: false }, { id: 's3', name: 'Bananas', got: true },
      { id: 's4', name: 'Chicken thighs', got: false }, { id: 's5', name: 'Tortilla wraps', got: false }, { id: 's6', name: 'Washing-up liquid', got: false },
    ],
  };
}
