// Test the whole basket before the merchandising filter drops the experience line.
export const experienceShirtSQL = `gift AND REGEXP_CONTAINS(LOWER(product_name), r'canott|jersey|maglia|shirt|divisa') AND
  (EXISTS (SELECT 1 FROM \`ticketing-migration.ticketing_migration.xshop_order_lines\` b
     WHERE b.order_id=l.order_id AND REGEXP_CONTAINS(LOWER(b.product_name),r'birthday|compleanno'))
  OR EXISTS (SELECT 1 FROM \`ticketing-migration.ticketing_migration.xshop_order_notes\` n, UNNEST(n.staff_notes) note
     WHERE n.order_id=l.order_id AND REGEXP_CONTAINS(LOWER(note),r'birthday|compleanno')))`;
