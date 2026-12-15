import { db } from './db.js';
import { closeSummary, sdrSummary } from '../stats.js';
import { dayKey, addDays } from '../time.js';
import './offerDelete.js'; // makes offer_stats_archive

/**
 * The numbers behind the platform report (the site's admins: everyone, plus the anonymous totals of
 * deleted offers) and the team report (a team's owner and admins: its members, counting only the offers
 * each member chose for the team, the same as its leaderboard). Numbers only: never a lead or a call.
 *
 * scope: { kind: 'platform' }, { kind: 'team', teamId } or { kind: 'offer', offerId } (a shared offer:
 * its owner and everyone using a copy, each counting only that offer)
 * period: 'month' (this month), '30d', '90d' or 'all'
 */
export const PERIODS = ['month', '30d', '90d', 'all'];

function range(period, tz) {
  const today = dayKey(Date.now(), tz);
  if (period === 'all') return { from: '0000-01-01', to: '9999-12-31' };
  if (period === 'month') return { from: today.slice(0, 8) + '01', to: today };
  return { from: addDays(today, -(period === '90d' ? 89 : 29)), to: today };
}
const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const prices = (services) => {
  try {
    return (JSON.parse(services || '[]') || []).map((s) => (s?.price == null ? null : Number(s.price))).filter((p) => p != null && Number.isFinite(p));
  } catch {
    return [];
  }
};
const archivedPrices = (g) => {
  try {
    return (JSON.parse(g.package_prices || '[]') || []).map(Number).filter(Number.isFinite);
  } catch {
    return [];
  }
};
const svcCount = (services) => {
  try {
    return (JSON.parse(services || '[]') || []).length;
  } catch {
    return 0;
  }
};

export function report(scope, period = 'month', tz = 'Australia/Brisbane') {
  const { from, to } = range(PERIODS.includes(period) ? period : 'month', tz);
  const fromIso = `${from}T00:00:00Z`;
  // (all time ends in 9999: comparing as text, a year 10000 would sort first)
  const toIso = to.startsWith('9999') ? '9999-12-31T23:59:59Z' : `${addDays(to, 1)}T00:00:00Z`;
  const team = scope.kind === 'team' || scope.kind === 'offer';
  const shared = scope.kind === 'offer';
  // who's in it, and which of their offers count
  const people = shared
    ? db
        .prepare(
          "SELECT u.id, u.username, COALESCE(NULLIF(u.name, ''), u.username) AS name, u.created_at FROM offers o JOIN users u ON u.id = o.user_id WHERE (o.id = ? OR o.shared_from = ?) AND u.disabled = 0"
        )
        .all(Number(scope.offerId), Number(scope.offerId))
    : team
    ? db
        .prepare("SELECT u.id, u.username, COALESCE(NULLIF(u.name, ''), u.username) AS name, u.created_at FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ? AND u.disabled = 0")
        .all(Number(scope.teamId))
    : db.prepare("SELECT id, username, COALESCE(NULLIF(name, ''), username) AS name, created_at FROM users WHERE disabled = 0").all();
  const offersOf = (uid) =>
    shared
      ? db.prepare('SELECT * FROM offers WHERE (id = ? OR shared_from = ?) AND user_id = ?').all(Number(scope.offerId), Number(scope.offerId), uid)
      : team
      ? db.prepare('SELECT o.* FROM team_offers x JOIN offers o ON o.id = x.offer_id WHERE x.team_id = ? AND o.user_id = ?').all(Number(scope.teamId), uid)
      : db.prepare('SELECT * FROM offers WHERE user_id = ?').all(uid);
  const inList = (ids) => (ids.length ? `(${ids.join(',')})` : '(NULL)');

  const rows = people.map((p) => {
    const offers = offersOf(p.id);
    const ids = inList(offers.map((o) => Number(o.id)));
    const close = closeSummary(db.prepare(`SELECT * FROM close_days WHERE offer_id IN ${ids} AND date >= ? AND date <= ?`).all(from, to));
    const sdr = sdrSummary(db.prepare(`SELECT * FROM sdr_days WHERE offer_id IN ${ids} AND date >= ? AND date <= ?`).all(from, to));
    const leadsAdded = db.prepare(`SELECT count(*) n FROM leads WHERE offer_id IN ${ids} AND created_at >= ? AND created_at < ?`).get(fromIso, toIso).n;
    const leadsTotal = db.prepare(`SELECT count(*) n FROM leads WHERE offer_id IN ${ids}`).get().n;
    // how long calls ran: from recordings where there are some, and the booked length of calls that happened
    const recorded = db
      .prepare(`SELECT f.tr_seconds s FROM call_files f JOIN calls c ON c.id = f.call_id WHERE c.offer_id IN ${ids} AND f.tr_seconds > 0 AND c.start >= ? AND c.start < ?`)
      .all(fromIso, toIso)
      .map((r) => r.s);
    const booked = db
      .prepare(`SELECT (julianday(c.end) - julianday(c.start)) * 1440 m FROM calls c WHERE c.offer_id IN ${ids} AND c.status != 'cancelled' AND c.outcome NOT IN ('pending', 'no_show') AND c.start >= ? AND c.start < ? AND c.end > c.start`)
      .all(fromIso, toIso)
      .map((r) => r.m)
      .filter((m) => m > 0 && m < 600);
    return {
      id: p.id,
      name: p.name,
      username: p.username,
      joined: p.created_at,
      offers: offers.length,
      activeOffers: offers.filter((o) => !o.archived).length,
      leadsAdded,
      leadsTotal,
      dials: sdr.total,
      booked: sdr.booked || 0,
      calls: close.calls,
      showed: close.showed,
      closed: close.closed,
      cash: close.cash,
      closeRate: close.closeRateOnShows,
      recorded,
      bookedMins: booked,
      packages: offers.map((o) => ({ count: svcCount(o.services), prices: prices(o.services) }))
    };
  });

  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const allRecorded = rows.flatMap((r) => r.recorded);
  const allBooked = rows.flatMap((r) => r.bookedMins);
  const allPrices = rows.flatMap((r) => r.packages.flatMap((p) => p.prices));
  const offerPkgs = rows.flatMap((r) => r.packages.map((p) => p.count));
  // the site's own report also counts deleted offers (their anonymous totals)
  const gone = team ? [] : db.prepare('SELECT * FROM offer_stats_archive').all();
  const active = rows.filter((r) => r.dials || r.calls || r.leadsAdded).length;
  const showed = sum('showed');
  const calls = sum('calls');

  return {
    period,
    from,
    to,
    people: rows.length,
    activePeople: active,
    offers: {
      now: sum('offers'),
      active: sum('activeOffers'),
      deleted: gone.length,
      everCreated: sum('offers') + gone.length,
      avgPackages: avg([...offerPkgs, ...gone.map((g) => g.packages)]),
      avgPackagePrice: avg([...allPrices, ...gone.flatMap((g) => archivedPrices(g))]),
      packagePrices: allPrices.length
    },
    leads: { total: sum('leadsTotal'), added: sum('leadsAdded'), perPerson: rows.length ? sum('leadsAdded') / rows.length : null, perActive: active ? sum('leadsAdded') / active : null },
    dials: sum('dials'),
    booked: sum('booked'),
    calls,
    showed,
    closed: sum('closed'),
    cash: sum('cash'),
    showRate: calls ? showed / calls : null,
    closeRate: showed ? sum('closed') / showed : null,
    avgRecordedMins: allRecorded.length ? avg(allRecorded) / 60 : null,
    recordedCalls: allRecorded.length,
    avgBookedMins: avg(allBooked),
    deletedAllTime: team ? null : { offers: gone.length, cash: gone.reduce((a, g) => a + g.cash, 0), closed: gone.reduce((a, g) => a + g.closed, 0), calls: gone.reduce((a, g) => a + g.calls, 0), dials: gone.reduce((a, g) => a + g.dials, 0), leads: gone.reduce((a, g) => a + g.leads, 0) },
    // cash collected by everyone, ever (including deleted offers): the marketing number
    cashAllTime: team ? null : (db.prepare('SELECT sum(cash) c FROM close_days').get().c || 0) + gone.reduce((a, g) => a + g.cash, 0),
    perPerson: rows
      .map(({ recorded, bookedMins, packages, ...r }) => ({ ...r, avgRecordedMins: recorded.length ? avg(recorded) / 60 : null, avgBookedMins: avg(bookedMins) }))
      .sort((a, b) => b.cash - a.cash || b.calls - a.calls || b.dials - a.dials || a.name.localeCompare(b.name))
  };
}
