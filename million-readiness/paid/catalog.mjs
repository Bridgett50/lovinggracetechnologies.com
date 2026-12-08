export const events = Object.freeze({
  fireside: { name: 'Fireside Chat', date: 'Thursday, October 21, 2027' },
  ball: { name: 'The Ball', date: 'Saturday, October 23, 2027' },
  brunch: { name: 'Prayer Brunch', date: 'Sunday, October 24, 2027' }
});

export function catalog(input) {
  const source = typeof input === 'string' ? JSON.parse(input) : input;
  if (!source || Object.keys(source).length !== 3) throw new Error('Exactly three event settings are required.');
  const seen = new Set();
  return Object.fromEntries(Object.entries(events).map(([id, event]) => {
    const item = source[id];
    if (!item || !Number.isSafeInteger(item.cents) || item.cents < 50 || item.cents > 1000000 ||
        !Number.isSafeInteger(item.capacity) || item.capacity < 1 || item.capacity > 50000 ||
        typeof item.venue !== 'string' || !item.venue.trim() || !/^price_[A-Za-z0-9]+$/.test(item.priceId || '') ||
        seen.has(item.priceId)) throw new Error('Missing or invalid event settings for ' + id);
    seen.add(item.priceId);
    return [id, { ...event, cents: item.cents, capacity: item.capacity, venue: item.venue.trim(), priceId: item.priceId }];
  }));
}
