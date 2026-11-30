import type { CategoryOption, CountryOption, IndiaStateOption } from "@/types/youtube";

export const COUNTRIES: CountryOption[] = [
  { code: "IN", name: "India", defaultLanguage: "hi" },
  { code: "US", name: "United States", defaultLanguage: "en" },
  { code: "JP", name: "Japan", defaultLanguage: "ja" },
  { code: "GB", name: "United Kingdom", defaultLanguage: "en" },
  { code: "KR", name: "South Korea", defaultLanguage: "ko" },
  { code: "DE", name: "Germany", defaultLanguage: "de" },
  { code: "FR", name: "France", defaultLanguage: "fr" },
  { code: "CA", name: "Canada", defaultLanguage: "en" },
  { code: "AU", name: "Australia", defaultLanguage: "en" },
  { code: "BR", name: "Brazil", defaultLanguage: "pt" },
  { code: "SG", name: "Singapore", defaultLanguage: "en" },
  { code: "AE", name: "United Arab Emirates", defaultLanguage: "ar" }
];

/**
 * State sub-regions are intentionally available ONLY when Country === "IN".
 */
export const INDIA_STATES: IndiaStateOption[] = [
  { code: "ALL", name: "All India", language: "", keyword: "" },
  { code: "MH", name: "Maharashtra", language: "mr", keyword: "Maharashtra Marathi" },
  { code: "TN", name: "Tamil Nadu", language: "ta", keyword: "Tamil Nadu Tamil" },
  { code: "KA", name: "Karnataka", language: "kn", keyword: "Karnataka Kannada" },
  { code: "KL", name: "Kerala", language: "ml", keyword: "Kerala Malayalam" },
  { code: "TG", name: "Telangana", language: "te", keyword: "Telangana Telugu" },
  { code: "AP", name: "Andhra Pradesh", language: "te", keyword: "Andhra Pradesh Telugu" },
  { code: "WB", name: "West Bengal", language: "bn", keyword: "West Bengal Bengali" },
  { code: "GJ", name: "Gujarat", language: "gu", keyword: "Gujarat Gujarati" },
  { code: "PB", name: "Punjab", language: "pa", keyword: "Punjab Punjabi" },
  { code: "RJ", name: "Rajasthan", language: "hi", keyword: "Rajasthan Rajasthani" },
  { code: "UP", name: "Uttar Pradesh", language: "hi", keyword: "Uttar Pradesh" },
  { code: "BR", name: "Bihar", language: "hi", keyword: "Bihar Bhojpuri" },
  { code: "DL", name: "Delhi NCR", language: "hi", keyword: "Delhi NCR" },
  { code: "OR", name: "Odisha", language: "or", keyword: "Odisha Odia" },
  { code: "AS", name: "Assam", language: "as", keyword: "Assam Assamese" }
];

export const CATEGORIES: CategoryOption[] = [
  { id: "0", label: "Trending", searchKeyword: "" },
  { id: "10", label: "Music", searchKeyword: "music" },
  { id: "25", label: "News", searchKeyword: "news" },
  { id: "1", label: "Film & Movies", searchKeyword: "movies film" },
  { id: "24", label: "Entertainment", searchKeyword: "entertainment" },
  { id: "28", label: "Science & Tech", searchKeyword: "technology science" },
  { id: "20", label: "Gaming", searchKeyword: "gaming" },
  { id: "17", label: "Sports", searchKeyword: "sports" },
  { id: "27", label: "Education", searchKeyword: "education documentary" }
];

export function isIndiaRegion(countryCode: string): boolean {
  return countryCode.toUpperCase() === "IN";
}

export function getCountryOption(countryCode: string): CountryOption {
  const upper = countryCode.toUpperCase();
  return COUNTRIES.find((c) => c.code === upper) ?? COUNTRIES[0];
}

export function getIndiaStateOption(stateCode: string): IndiaStateOption {
  const upper = stateCode.toUpperCase();
  return INDIA_STATES.find((s) => s.code === upper) ?? INDIA_STATES[0];
}

export function getCategoryOption(categoryId: string): CategoryOption {
  return CATEGORIES.find((c) => c.id === categoryId) ?? CATEGORIES[0];
}
