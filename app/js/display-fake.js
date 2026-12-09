/* ==========================================================================
   Hivora — Kitchen Display: made-up sample data (Stage 2 only).
   Stage 3 replaces this with the household's real chores, shopping and reminders.
   0.60.0: sample Little Helpers star charts (the demo PIN is 1234).
   ========================================================================== */
export function fakeData(now = new Date()) {
  const evening = now.getHours() >= 16;
  return {
    place: 'Our kitchen',
    weather: evening ? { temp: 4, text: 'Clear tonight', icon: 'moon' } : { temp: 6, text: 'Cloudy', icon: 'cloud' },
    bin: { day: 'tomorrow', label: 'Recycling (blue bin)' },
    meals: { breakfast: { title: 'Porridge & berries', note: '' }, lunch: { title: 'Ham sandwiches', note: 'Packed for school' }, dinner: { title: 'Spag bol', note: 'Sam’s at Nana’s' } },
    tomorrow: { title: 'Fish pie', note: 'Defrost the fish tonight' },
    helpers: { pin: true, kids: [
      { id: 'k1', name: 'Sam', emoji: '🚀', colour: 'blue', goal: 10, prize: 'Toy car', jobs: ['Make my bed', 'Brush teeth', 'Put toys away'], stars: 6, today: 1, jobsDone: ['Make my bed'] },
      { id: 'k2', name: 'Ella', emoji: '🦄', colour: 'pink', goal: 7, prize: 'Chocolate bar', jobs: ['Brush teeth'], stars: 7, today: 2, jobsDone: [] },
    ] },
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
