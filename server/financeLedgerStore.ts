import { fetchFinanceSiteLines } from '../src/services/bigQueryService';
import { createFinanceLedgerCache } from './financeLedger';

// Share one authoritative publication cut-off with all finance routes and cost accruals.
export const loadFinanceLedger = createFinanceLedgerCache(fetchFinanceSiteLines);
