// GET /api/admin/analytics?range=7|30|90
//
// Returns the Google Analytics 4 roll-up used by the admin dashboard:
//   { range, totals: { totalUsers, sessions, centerViews, topChannel },
//     usersByChannel: [{ channel, users, pct }],
//     sessionsOverTime: [{ date, sessions }],
//     centerViewsOverTime: [{ date, views }],
//     topCenters: [{ slug, name, views }] }
//
// Reads GA4_PROPERTY_ID and GA4_SERVICE_ACCOUNT_JSON from env. When either is
// missing, or when GA4 denies the service account, the endpoint returns
// { configured: false, reason } with HTTP 200 so the dashboard can render an
// empty state rather than an error toast.

const { requireAdmin, json } = require('../../api/_session.js');
const { db } = require('../../api/_db.js');

let _client = null;
let _clientErr = null;
function getClient() {
  if (_client || _clientErr) return { client: _client, err: _clientErr };
  const raw = process.env.GA4_SERVICE_ACCOUNT_JSON;
  if (!raw) { _clientErr = 'missing_env_GA4_SERVICE_ACCOUNT_JSON'; return { err: _clientErr }; }
  if (!process.env.GA4_PROPERTY_ID) { _clientErr = 'missing_env_GA4_PROPERTY_ID'; return { err: _clientErr }; }
  let creds;
  try { creds = JSON.parse(raw); }
  catch (e) { _clientErr = 'invalid_GA4_SERVICE_ACCOUNT_JSON'; return { err: _clientErr }; }
  try {
    const { BetaAnalyticsDataClient } = require('@google-analytics/data');
    _client = new BetaAnalyticsDataClient({
      credentials: { client_email: creds.client_email, private_key: creds.private_key },
    });
    return { client: _client };
  } catch (e) {
    _clientErr = 'ga4_client_init_failed: ' + (e && e.message ? e.message : String(e));
    return { err: _clientErr };
  }
}

function pad(n) { return n < 10 ? '0' + n : '' + n; }
function ymd(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  if (req.method !== 'GET') { res.statusCode = 405; return res.end(); }

  const url = new URL(req.url, 'http://x');
  const range = Math.max(1, Math.min(365, Number(url.searchParams.get('range')) || 30));

  const { client, err } = getClient();
  if (err) return json(res, 200, { configured: false, reason: err, range });

  const propertyPath = 'properties/' + String(process.env.GA4_PROPERTY_ID).replace(/^properties\//, '');
  const centerPathFilter = {
    filter: {
      fieldName: 'pagePath',
      stringFilter: { matchType: 'BEGINS_WITH', value: '/dispensary/' },
    },
  };
  const dateRange = { startDate: `${range}daysAgo`, endDate: 'today' };

  try {
    const [totalsR, channelR, sessionsR, viewsR, topPagesR] = await Promise.all([
      // Totals: users + sessions over the range, plus center views (filtered)
      client.runReport({
        property: propertyPath,
        dateRanges: [dateRange],
        metrics: [{ name: 'totalUsers' }, { name: 'sessions' }],
      }),
      // Users by channel (donut)
      client.runReport({
        property: propertyPath,
        dateRanges: [dateRange],
        dimensions: [{ name: 'sessionDefaultChannelGroup' }],
        metrics: [{ name: 'totalUsers' }],
        orderBys: [{ metric: { metricName: 'totalUsers' }, desc: true }],
        limit: 8,
      }),
      // Sessions over time
      client.runReport({
        property: propertyPath,
        dateRanges: [dateRange],
        dimensions: [{ name: 'date' }],
        metrics: [{ name: 'sessions' }],
        orderBys: [{ dimension: { dimensionName: 'date' } }],
      }),
      // Center page views over time (pagePath filter)
      client.runReport({
        property: propertyPath,
        dateRanges: [dateRange],
        dimensions: [{ name: 'date' }],
        metrics: [{ name: 'screenPageViews' }],
        orderBys: [{ dimension: { dimensionName: 'date' } }],
        dimensionFilter: centerPathFilter,
      }),
      // Top dispensary pages by views
      client.runReport({
        property: propertyPath,
        dateRanges: [dateRange],
        dimensions: [{ name: 'pagePath' }],
        metrics: [{ name: 'screenPageViews' }],
        orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
        dimensionFilter: centerPathFilter,
        limit: 12,
      }),
    ]);

    const [totals] = totalsR;
    const t0 = (totals.rows && totals.rows[0]) || null;
    const totalUsers = t0 ? Number(t0.metricValues[0].value) : 0;
    const sessions = t0 ? Number(t0.metricValues[1].value) : 0;

    const [channel] = channelR;
    const chRows = (channel.rows || []).map(r => ({
      channel: r.dimensionValues[0].value || 'Unassigned',
      users: Number(r.metricValues[0].value),
    }));
    const chSum = chRows.reduce((a, b) => a + b.users, 0) || 1;
    const usersByChannel = chRows.map(r => ({ ...r, pct: Math.round((r.users / chSum) * 100) }));

    const [sessionsOver] = sessionsR;
    const sessionsOverTime = (sessionsOver.rows || []).map(r => ({
      date: r.dimensionValues[0].value, // YYYYMMDD
      sessions: Number(r.metricValues[0].value),
    }));

    const [viewsOver] = viewsR;
    const centerViewsOverTime = (viewsOver.rows || []).map(r => ({
      date: r.dimensionValues[0].value,
      views: Number(r.metricValues[0].value),
    }));
    const centerViews = centerViewsOverTime.reduce((a, b) => a + b.views, 0);

    const [topPages] = topPagesR;
    const rawTop = (topPages.rows || []).map(r => {
      const path = r.dimensionValues[0].value || '';
      const m = path.match(/^\/dispensary\/([^/?#]+)/);
      return { slug: m ? m[1] : path, views: Number(r.metricValues[0].value) };
    });

    // Resolve slug -> name from Mongo listings
    let topCenters = rawTop;
    try {
      const slugs = rawTop.map(x => x.slug).filter(Boolean);
      if (slugs.length) {
        const d = await db();
        const rows = await d.collection('listings').find({ slug: { $in: slugs } })
          .project({ slug: 1, name: 1 }).toArray();
        const nameBySlug = new Map(rows.map(r => [r.slug, r.name]));
        topCenters = rawTop.map(x => ({ ...x, name: nameBySlug.get(x.slug) || x.slug }));
      }
    } catch (_) { /* Mongo optional for name resolution */ }

    return json(res, 200, {
      configured: true,
      range,
      totals: {
        totalUsers,
        sessions,
        centerViews,
        topChannel: usersByChannel[0] || null,
      },
      usersByChannel,
      sessionsOverTime,
      centerViewsOverTime,
      topCenters,
    });
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    const code = e && e.code;
    return json(res, 200, {
      configured: false,
      reason: 'ga4_api_error',
      detail: msg,
      grpcCode: code || null,
      range,
    });
  }
};
