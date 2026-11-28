// WhatsApp numbers: digits only, international format, e.g. "2348031234567".
// Shared by the profile form (preview) and the alert server (sending), so they agree.

/** Local numbers like "0803 123 4567" get the default country code. Returns null if not plausible. */
export function normalisePhone(raw, countryCode = "234") {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) digits = countryCode + digits.slice(1);
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

/** "2348031234567" → "+234 803 123 4567" for display. */
export function formatPhone(digits) {
  if (!digits) return "";
  if (digits.startsWith("234") && digits.length === 13) {
    return `+234 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}`;
  }
  return `+${digits}`;
}
