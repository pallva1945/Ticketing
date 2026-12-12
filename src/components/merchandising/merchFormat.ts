/** Formatting shared by the Merchandising page and the Merchandising tabs of the CRM. */
export const MERCH_COLORS = ['#dc2626', '#ea580c', '#d97706', '#ca8a04', '#65a30d', '#16a34a', '#0d9488', '#0891b2', '#0284c7', '#2563eb', '#7c3aed', '#c026d3'];

export const formatMerchCurrency = (value: number) => {
  const formatted = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  return `${formatted} €`;
};
