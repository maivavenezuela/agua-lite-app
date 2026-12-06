export const CHILE_REGION = Object.freeze({
  country: "Chile",
  countryCode: "CL",
  city: "Santiago",
  locale: "es-CL",
  currency: "CLP",
  timeZone: "America/Santiago",
  phonePrefix: "+56",
});

export function formatCLP(value: number): string {
  return new Intl.NumberFormat(CHILE_REGION.locale, {
    style: "currency",
    currency: CHILE_REGION.currency,
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

export function formatChileDateTime(value?: string | null): string {
  if (!value) return "Sin programar";
  return new Intl.DateTimeFormat(CHILE_REGION.locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: CHILE_REGION.timeZone,
  }).format(new Date(value));
}

export function formatChileDate(value?: string | null): string {
  if (!value) return "Sin fecha";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00Z`)
    : new Date(value);
  return new Intl.DateTimeFormat(CHILE_REGION.locale, {
    dateStyle: "medium",
    timeZone: CHILE_REGION.timeZone,
  }).format(date);
}

export function getChileDateISO(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: CHILE_REGION.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
