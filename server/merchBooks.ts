import { getBigQueryClient } from '../src/services/bigQueryService';
import type { MerchBookLine } from '../src/utils/merchBooks';

// Use the two branches of ledger_preview_full: the combined view drops detail and rule_source.
// Store products and shipping both have rule_source 'X Shop store'. Keep reversal signs.
export const otherMerchSql = `
WITH entries AS (
  SELECT period, detail, amount, TRUE AS estimate, NULL AS rule_source
  FROM \`ticketing-migration.finance.ledger_estimates\` WHERE report_line = 'Merchandising Rev'
  UNION ALL
  SELECT period, detail, amount, FALSE, rule_source
  FROM \`ticketing-migration.finance.management_ledger_effective\` WHERE report_line = 'Merchandising Rev'
)
SELECT CAST(period AS STRING) AS period, TRIM(detail) AS detail, CAST(-amount AS FLOAT64) AS amount, estimate
FROM entries
WHERE CAST(period AS STRING) IN UNNEST(@closed) AND NULLIF(TRIM(detail), '') IS NOT NULL AND amount != 0
  AND NOT REGEXP_CONTAINS(LOWER(COALESCE(rule_source, '')), r'\\bx[ _-]*shop\\b')
  AND NOT REGEXP_CONTAINS(LOWER(TRIM(detail)), r'^x[ _-]*shop\\b')
ORDER BY period, detail, amount`;

export async function readOtherMerch(closed: string[]): Promise<MerchBookLine[]> {
  if (!closed.length) return [];
  const [rows] = await getBigQueryClient().query({query: otherMerchSql, location: 'EU', params: {closed}});
  return rows.map(({period,detail,amount,estimate}) => {
    if (!closed.includes(period) || !detail || !Number.isFinite(amount) || typeof estimate !== 'boolean') {
      throw new Error('Invalid merchandising books row');
    }
    return {period, detail, amount, estimate};
  });
}
