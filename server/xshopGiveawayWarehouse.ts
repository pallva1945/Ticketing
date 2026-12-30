import { experienceShirtSQL } from './xshopBirthday';
import { resolvedFamily } from '../src/utils/merchandisingFamilies';
import type { GiftLine } from '../src/utils/giveaways';

import { getBigQueryClient } from '../src/services/bigQueryService';
import { approval } from './xshopGiveawayApproval';
import type { XShopStore } from './xshopStore';

const table = '`ticketing-migration.ticketing_migration.xshop_order_notes`';
const dataset = 'ticketing-migration.ticketing_migration';
// Parameterized batches: never interpolate note content into query text or logs.
export async function uploadGiveawayNotes(store: XShopStore) {
  const bq = getBigQueryClient();
  const rows = await store.noteSnapshots();
  await bq.query({
    location: 'EU',
    query: `CREATE TABLE IF NOT EXISTS ${table} (
    order_id STRING NOT NULL, staff_notes ARRAY<STRING>, reason STRING, authorized_by_raw STRING,
    authorized_by_name STRING, authorized_by_is_elt BOOL, status STRING, fetched_at TIMESTAMP NOT NULL
  ) CLUSTER BY order_id`,
  });
  const [existing] = await bq.query({
    location: 'EU',
    query: `SELECT order_id, fetched_at, authorized_by_name, authorized_by_is_elt, status,reason,authorized_by_raw FROM ${table}`,
  });
  const previous = new Map(existing.map((r) => [r.order_id, r]));
  // A map change can resolve previously unknown initials without another API request.
  const pending = rows.filter((r) => {
    const prev = previous.get(r.order_id);
    if (!prev) return true;
    const delta = r.fetched_at.getTime() - Date.parse(prev.fetched_at.value);
    return delta > 0 || (delta === 0 && Object.entries(approval(r.notes)).some(([k, v]) => prev[k] !== v));
  });
  for (let i = 0; i < pending.length; i += 100) {
    const batch = pending
      .slice(i, i + 100)
      .map((r) => ({
        order_id: r.order_id,
        staff_notes: r.notes.map((n) => n.text),
        ...approval(r.notes),
        fetched_at: r.fetched_at,
      }));
    await bq.query({
      location: 'EU',
      params: { batch: JSON.stringify(batch) },
      query: `MERGE ${table} t USING (
      SELECT JSON_VALUE(j,'$.order_id') order_id,JSON_VALUE_ARRAY(j,'$.staff_notes') staff_notes,
        JSON_VALUE(j,'$.reason') reason, JSON_VALUE(j,'$.authorized_by_raw') authorized_by_raw,
        JSON_VALUE(j,'$.authorized_by_name') authorized_by_name, SAFE.BOOL(j.authorized_by_is_elt) authorized_by_is_elt,
        JSON_VALUE(j,'$.status') status,TIMESTAMP(JSON_VALUE(j,'$.fetched_at')) fetched_at
      FROM UNNEST(JSON_QUERY_ARRAY(PARSE_JSON(@batch))) j) s ON t.order_id=s.order_id
      WHEN MATCHED AND s.fetched_at>=t.fetched_at THEN UPDATE SET staff_notes=s.staff_notes,reason=s.reason,
        authorized_by_raw=s.authorized_by_raw,authorized_by_name=s.authorized_by_name,
        authorized_by_is_elt=s.authorized_by_is_elt,status=s.status,fetched_at=s.fetched_at
      WHEN NOT MATCHED THEN INSERT ROW`,
    });
  }
  return pending.length;
}

// Only the approval projection reaches the protected tab, never staff notes or buyer details.
export async function readGiveaways(): Promise<GiftLine[]> {
  const [rows] = await getBigQueryClient().query({
    location: 'EU',
    query: `
    WITH eligible AS (
      SELECT l.*, (${experienceShirtSQL}) AS bundled
      FROM \`${dataset}.xshop_line_costs_v1\` l WHERE units>0 AND NOT unsplit
    )
    SELECT l.order_id AS id, COALESCE(o.order_number,l.order_id) AS number,
      CAST(DATE(COALESCE(o.paid_rome,o.created_rome)) AS STRING) AS day,
      SPLIT(COALESCE(l.catalogue_name,l.product_name),':')[SAFE_OFFSET(0)] AS product,
      l.product_family AS family, l.units, CAST(l.cost AS FLOAT64) AS cost, l.source,
      REGEXP_REPLACE(REGEXP_REPLACE(n.reason, r'(?i)https?://[^ ]+|[^ ]+@[^ ]+|[+0-9][0-9 .-]{6,}', '[…]'),
        CONCAT(r'(?i)\\b(',REGEXP_REPLACE(CONCAT(COALESCE(NULLIF(o.customer_first_name,''),'NOFIRSTNAMEMATCH'),'|',COALESCE(NULLIF(o.customer_last_name,''),'NOLASTNAMEMATCH')),r"[^\\p{L} '|-]",''),r')\\b'), '[…]') AS reason,
      CASE WHEN REGEXP_CONTAINS(n.authorized_by_raw,r"^[\\p{L} .'-]{1,80}$") THEN COALESCE(n.authorized_by_name,n.authorized_by_raw) END AS approver,
      COALESCE(n.status,'missing') AS status, n.fetched_at IS NOT NULL AS fetched
    FROM eligible l JOIN \`${dataset}.xshop_orders\` o USING(order_id) LEFT JOIN ${table} n USING(order_id)
    WHERE NOT bundled AND (gift OR o.total=0 OR EXISTS (
      SELECT 1 FROM UNNEST(JSON_QUERY_ARRAY(o.coupon_lines)) c WHERE JSON_VALUE(c,'$.discount_type')='percent'
        AND SAFE_CAST(JSON_VALUE(c,'$.nominal_amount') AS NUMERIC)=100 AND l.net_revenue=0))
    ORDER BY day DESC,l.order_id DESC,seq`,
  });
  return (rows as GiftLine[]).map((r) => ({ ...r, family: resolvedFamily(r.family, r.product) }));
}
