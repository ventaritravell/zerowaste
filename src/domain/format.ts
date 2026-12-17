const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", minimumFractionDigits: 2 });

export const fmtEur = (n: number) => eur.format(Number.isFinite(n) ? n : 0);
export const fmtKg = (n: number) => `${(Number.isFinite(n) ? n : 0).toFixed(1)} kg`;
export const fmtPct = (n: number | null) => (n === null || !Number.isFinite(n) ? "—" : `${(n * 100).toFixed(1)}%`);
