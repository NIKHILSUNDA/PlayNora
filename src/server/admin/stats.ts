import { one, rows } from "../db";
import { ApiError } from "../http";
import { addDays, daysBetween, isValidDate, todayIST } from "../time";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MAX_REPORT_DAYS = 366;
const count = async (sql: string, args: unknown[] = []) => (await one<{ n: number }>(sql, args))!.n;
const dayLabel = (d: string) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`;
const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Dashboard statistics, computed with aggregate SQL (never by loading rows into memory). */
export async function stats() {
  const today = todayIST();

  const byStatus = new Map<string, number>();
  for (const r of await rows<{ status: string; n: number }>("select status, count(*) as n from admin_booking_view group by status")) byStatus.set(r.status, r.n);
  const bookings = [...byStatus.values()].reduce((a, b) => a + b, 0);
  const todayBookings = await count("select count(*) as n from admin_booking_view where booking_date = $1::date and status <> 'CANCELLED'", [today]);
  const revenue = (await one<{ v: number }>("select coalesce(sum(amount), 0) as v from payments where status = 'CAPTURED'"))!.v;
  const totals = {
    users: await count("select count(*) as n from users where role = 'USER'"),
    venues: await count("select count(*) as n from venues where status in ('ACTIVE', 'INACTIVE')"),
    bookings, todayBookings, revenue, pending: byStatus.get("PENDING") ?? 0, completed: byStatus.get("COMPLETED") ?? 0, cancelled: byStatus.get("CANCELLED") ?? 0,
  };

  // last 6 calendar months (India time)
  const [ty, tm] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const months: { key: string; label: string }[] = [];
  for (let i = 5; i >= 0; i--) {
    const idx = ty * 12 + (tm - 1) - i;
    const y = Math.floor(idx / 12); const m = idx % 12;
    months.push({ key: `${y}-${String(m + 1).padStart(2, "0")}`, label: MON[m] });
  }
  const since = `${months[0].key}-01T00:00:00+05:30`;
  const monthly = async (sql: string) => {
    const m = new Map<string, number>();
    for (const r of await rows<{ ym: string; v: number }>(sql, [since])) m.set(r.ym, r.v);
    return m;
  };
  const revByMonth = await monthly("select to_char(captured_at at time zone 'Asia/Kolkata', 'YYYY-MM') as ym, sum(amount) as v from payments where status = 'CAPTURED' and captured_at >= $1::timestamptz group by 1");
  const usersByMonth = await monthly("select to_char(created_at at time zone 'Asia/Kolkata', 'YYYY-MM') as ym, count(*) as v from users where role = 'USER' and created_at >= $1::timestamptz group by 1");
  const venuesByMonth = await monthly("select to_char(created_at at time zone 'Asia/Kolkata', 'YYYY-MM') as ym, count(*) as v from venues where status <> 'REJECTED' and created_at >= $1::timestamptz group by 1");
  const revenueSeries = months.map((m) => ({ label: m.label, value: revByMonth.get(m.key) ?? 0 }));
  const growth = months.map((m) => ({ label: m.label, users: usersByMonth.get(m.key) ?? 0, venues: venuesByMonth.get(m.key) ?? 0 }));

  // last 14 days of play dates
  const from14 = addDays(today, -13);
  const perDay = new Map<string, number>();
  for (const r of await rows<{ d: string; n: number }>(
    "select booking_date as d, count(*) as n from admin_booking_view where booking_date between $1::date and $2::date and status <> 'CANCELLED' group by 1", [from14, today])) perDay.set(r.d, r.n);
  const bookingTrend = Array.from({ length: 14 }, (_, i) => { const d = addDays(from14, i); return { label: dayLabel(d), value: perDay.get(d) ?? 0 }; });

  const popularSports = (await rows<{ name: string; n: number }>(
    `select s.name, count(*) as n from bookings b
       join venue_sports vs on vs.venue_id = b.venue_id join sports s on s.id = vs.sport_id and (b.sport_name is null or b.sport_name = s.name)
      where b.status = 'CONFIRMED' group by s.name order by n desc, s.name`)).map((r) => ({ label: r.name, value: r.n }));

  return { totals, revenueSeries, bookingTrend, popularSports, growth };
}

export async function report(from: string | null, to: string | null) {
  if (!from || !to || !isValidDate(from) || !isValidDate(to) || to < from) throw new ApiError("BAD_REQUEST", "Provide from and to dates (from must not be after to)");
  const days = daysBetween(from, to) + 1;
  if (days > MAX_REPORT_DAYS) throw new ApiError("BAD_REQUEST", `Reports cover at most ${MAX_REPORT_DAYS} days`);
  const byDay = days <= 62;

  const bookingAgg = new Map<string, [number, number]>(); // [bookings, active]
  const revenueAgg = new Map<string, number>();
  for (const r of await rows<{ d: string; n: number; active: number; rev: number }>(
    `select booking_date as d, count(*) as n, count(*) filter (where status <> 'CANCELLED') as active,
            coalesce(sum(amount) filter (where payment_status = 'PAID'), 0) as rev
       from admin_booking_view where booking_date between $1::date and $2::date group by 1`, [from, to])) {
    bookingAgg.set(r.d, [r.n, r.active]); revenueAgg.set(r.d, r.rev);
  }
  const usersAgg = new Map<string, number>();
  for (const r of await rows<{ d: string; n: number }>(
    `select (created_at at time zone 'Asia/Kolkata')::date as d, count(*) as n from users
      where role = 'USER' and (created_at at time zone 'Asia/Kolkata')::date between $1::date and $2::date group by 1`, [from, to])) usersAgg.set(r.d, r.n);

  const buckets = new Map<string, { bookings: number; newUsers: number; revenue: number }>();
  let totalBookings = 0, cancelled = 0, totalRevenue = 0, newUsers = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const label = byDay ? dayLabel(d) : `${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}`;
    const b = buckets.get(label) ?? buckets.set(label, { bookings: 0, newUsers: 0, revenue: 0 }).get(label)!;
    const agg = bookingAgg.get(d) ?? [0, 0];
    const rev = revenueAgg.get(d) ?? 0;
    const nu = usersAgg.get(d) ?? 0;
    b.bookings += agg[0]; b.newUsers += nu; b.revenue += rev;
    totalBookings += agg[0]; totalRevenue += rev; newUsers += nu; cancelled += agg[0] - agg[1];
  }
  const paidCount = await count("select count(*) as n from admin_booking_view where booking_date between $1::date and $2::date and payment_status = 'PAID'", [from, to]);
  const timeline = [...buckets.entries()].map(([label, b]) => ({ label, revenue: round2(b.revenue), bookings: b.bookings, newUsers: b.newUsers }));

  const popularSports = (await rows<{ name: string; n: number }>(
    `select s.name, count(*) as n from admin_booking_view v
       join venue_sports vs on vs.venue_id = v.venue_id
       join sports s on s.id = vs.sport_id and (v.sport = s.name or (v.sport like '%,%' and position(s.name in v.sport) > 0))
      where v.booking_date between $1::date and $2::date and v.status <> 'CANCELLED' group by s.name order by n desc, s.name`, [from, to])).map((r) => ({ label: r.name, value: r.n }));

  const venuePerformance = (await rows<{ id: number; name: string; bookings: number; active_bookings: number; revenue: number; slots: number }>(
    `select ve.id, ve.name, count(v.id) as bookings, count(v.id) filter (where v.status <> 'CANCELLED') as active_bookings,
            coalesce(sum(v.amount) filter (where v.payment_status = 'PAID'), 0) as revenue,
            (select count(*) from venue_slots sl where sl.venue_id = ve.id and sl.active) as slots
       from venues ve left join admin_booking_view v on v.venue_id = ve.id and v.booking_date between $1::date and $2::date
      where ve.status in ('ACTIVE', 'INACTIVE') group by ve.id, ve.name order by revenue desc, ve.name`, [from, to])).map((r) => {
    const capacity = Math.max(r.slots, 1) * days;
    return { venueId: String(r.id), name: r.name, bookings: r.bookings, revenue: r.revenue, occupancy: round1(Math.min((r.active_bookings * 100) / capacity, 100)) };
  });

  return {
    totals: {
      revenue: round2(totalRevenue), bookings: totalBookings, newUsers,
      avgBookingValue: paidCount === 0 ? 0 : round2(totalRevenue / paidCount),
      cancellationRate: totalBookings === 0 ? 0 : round1((cancelled * 100) / totalBookings),
    },
    timeline, popularSports, venuePerformance,
  };
}
