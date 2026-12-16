/**
 * Country and remote detection from the free-text place a source gives ("Pune, India",
 * "San Francisco, CA", "Remote - EMEA"). Used only when a feed has no country field.
 * Returns null when unsure: a job with no country still shows in search, it just does not
 * match a country filter.
 */

const COUNTRY_NAMES: Record<string, string> = {
  india: "IN", "united states": "US", "united states of america": "US", usa: "US", "u.s.": "US", "u.s.a.": "US",
  "united kingdom": "GB", uk: "GB", "u.k.": "GB", england: "GB", scotland: "GB", wales: "GB", "great britain": "GB",
  canada: "CA", australia: "AU", "new zealand": "NZ", ireland: "IE", germany: "DE", france: "FR", spain: "ES",
  italy: "IT", netherlands: "NL", "the netherlands": "NL", belgium: "BE", portugal: "PT", poland: "PL",
  sweden: "SE", norway: "NO", denmark: "DK", finland: "FI", switzerland: "CH", austria: "AT", singapore: "SG",
  "united arab emirates": "AE", uae: "AE", "saudi arabia": "SA", qatar: "QA", "hong kong": "HK", japan: "JP",
  "south korea": "KR", china: "CN", brazil: "BR", mexico: "MX", argentina: "AR", colombia: "CO",
  "south africa": "ZA", nigeria: "NG", kenya: "KE", egypt: "EG", israel: "IL", turkey: "TR", philippines: "PH",
  indonesia: "ID", malaysia: "MY", vietnam: "VN", thailand: "TH", pakistan: "PK", bangladesh: "BD", "sri lanka": "LK",
  romania: "RO", ukraine: "UA", czechia: "CZ", "czech republic": "CZ", hungary: "HU", greece: "GR", bulgaria: "BG",
};

const INDIA_CITIES = [
  "bengaluru", "bangalore", "mumbai", "delhi", "new delhi", "gurgaon", "gurugram", "noida", "hyderabad", "chennai",
  "pune", "kolkata", "ahmedabad", "jaipur", "kochi", "chandigarh", "indore", "coimbatore", "thiruvananthapuram",
  "lucknow", "nagpur", "visakhapatnam", "bhubaneswar", "mysuru", "meerut",
  "thane", "mohali", "surat", "vadodara", "bhopal", "goa", "trivandrum", "gandhinagar", "faridabad", "ghaziabad",
  "mangalore", "mangaluru", "hubli", "madurai", "patna", "guwahati", "ncr", "vijayawada", "ranchi", "raipur",
  "dehradun", "udaipur", "jodhpur", "kozhikode", "kanpur", "varanasi", "amritsar", "ludhiana", "nashik", "rajkot",
];
const US_CITIES = [
  "new york", "san francisco", "los angeles", "seattle", "boston", "chicago", "austin", "denver", "atlanta", "dallas",
  "houston", "washington, dc", "san jose", "san diego", "portland", "miami", "philadelphia", "palo alto",
  "mountain view", "menlo park", "sunnyvale", "redwood city", "brooklyn", "phoenix", "minneapolis", "pittsburgh",
];
const UK_CITIES = ["london", "manchester", "edinburgh", "birmingham", "bristol", "glasgow", "leeds", "cambridge", "oxford"];
const US_STATES = new Set(
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" ")
);

const has = (text: string, word: string) => new RegExp(`(^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z])`).test(text);

export function inferCountry(place: string | null | undefined): string | null {
  if (!place) return null;
  // "New Mexico" is not Mexico and "New South Wales" is not Wales.
  const t = place.toLowerCase().replace(/\bnew mexico\b/g, " nm ").replace(/\bnew south wales\b/g, " nsw ");
  const hits = new Set<string>();
  for (const [name, code] of Object.entries(COUNTRY_NAMES)) if (has(t, name)) hits.add(code);
  if (hits.size === 1) {
    const only = [...hits][0];
    // "Bengaluru or Singapore": an Indian city next to another country name is not one country.
    if (only !== "IN" && INDIA_CITIES.some((c) => has(t, c))) return null;
    return only;
  }
  if (hits.size > 1) return null; // "India or United States": no single country
  if (INDIA_CITIES.some((c) => has(t, c))) return "IN";
  // "Cambridge, MA": a comma and a US state code beats a city name that exists in several countries.
  const m = place.match(/,\s*([A-Z]{2})\b/);
  if (m && US_STATES.has(m[1])) return "US";
  if (UK_CITIES.some((c) => has(t, c))) return "GB";
  if (US_CITIES.some((c) => has(t, c))) return "US";
  return null;
}

export function inferRemote(place: string | null | undefined, extra?: string | null): boolean {
  return /\bremote\b|\bwork from home\b|\banywhere\b/i.test(`${place ?? ""} ${extra ?? ""}`);
}
