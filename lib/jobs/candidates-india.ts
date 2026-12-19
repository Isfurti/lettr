/**
 * Companies that hire in India, for the board check on /admin/jobs/probe. A name with no provider is
 * a guess from memory: the check tries it at Greenhouse, Lever and Ashby. A name with a provider was
 * found by searching the company's careers page, so only that provider and that exact name are tried.
 * Only boards the owner has seen and approved are ever added to BOARDS, and a company already in
 * BOARDS is not listed here. Uber and Zoho are left out because they run their own career sites.
 * Left out on purpose: Slice, Fi Money and Scaler (those boards belong to other companies), Coursera
 * (no India jobs).
 */
export type Candidate = {
  company: string;
  slug: string;
  /** Set when a search found the company's real board: only that provider and that exact name are tried. */
  provider?: "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "workable";
};

export const INDIA_CANDIDATES: Candidate[] = [
  { company: "ShareChat", slug: "sharechat" },
  { company: "CARS24", slug: "cars24" },
  { company: "Urban Company", slug: "urbancompany" },
  { company: "Zepto", slug: "zepto" },
  { company: "ClearTax", slug: "cleartax" },
  { company: "smallcase", slug: "smallcase" },
  { company: "Jupiter", slug: "jupiter" },
  { company: "Lenskart", slug: "lenskart" },
  { company: "Nykaa", slug: "nykaa" },
  { company: "Dream11", slug: "dream11" },
  { company: "Swiggy", slug: "swiggy" },
  { company: "Zomato", slug: "zomato" },
  { company: "upGrad", slug: "upgrad" },
  { company: "Chargebee", slug: "chargebee" },
  { company: "ThoughtSpot", slug: "thoughtspot" },
  { company: "Sprinklr", slug: "sprinklr" },
  { company: "Whatfix", slug: "whatfix" },
  { company: "CleverTap", slug: "clevertap" },
  { company: "MoEngage", slug: "moengage" },
  { company: "Hasura", slug: "hasura" },
  { company: "Juspay", slug: "juspay" },
  { company: "Rapido", slug: "rapido" },
  { company: "Innovaccer", slug: "innovaccer" },
  { company: "Icertis", slug: "icertis" },
  { company: "Nutanix", slug: "nutanix" },
  { company: "Atlassian", slug: "atlassian" },
  { company: "Gojek", slug: "gojek" },
  { company: "Pine Labs", slug: "pinelabs" },
  { company: "Cashfree Payments", slug: "cashfree" },
  { company: "Setu", slug: "setu" },
  { company: "Khatabook", slug: "khatabook" },
  { company: "OkCredit", slug: "okcredit" },
  { company: "Vedantu", slug: "vedantu" },
  { company: "PhysicsWallah", slug: "physicswallah" },
  // Found by searching for each company's careers page on 16 Dec. A search page can be out of date, so the check decides.
  { company: "Razorpay", slug: "razorpaysoftwareprivatelimited", provider: "greenhouse" },
  { company: "PhonePe", slug: "phonepe", provider: "greenhouse" },
  { company: "Postman", slug: "postman", provider: "greenhouse" },
  { company: "Freshworks", slug: "Freshworks", provider: "smartrecruiters" },
  { company: "Unacademy", slug: "unacademy", provider: "workable" },
  { company: "BrowserStack", slug: "browserstack-2", provider: "workable" },
];
