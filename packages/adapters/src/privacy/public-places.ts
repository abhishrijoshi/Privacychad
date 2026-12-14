/**
 * Places too large to point at anyone, which the detection model leaves visible so tasks like
 * "weather in Raipur" still work: continents, countries, Indian states and territories, and
 * large cities. A neighbourhood, street or landmark is hidden.
 */
const PUBLIC_PLACES = `
Africa|Asia|Europe|North America|South America|Oceania|Antarctica|Middle East|South Asia|Southeast Asia|East Asia|Central Asia|Latin America|Caribbean|Scandinavia|Balkans|Gulf

Afghanistan|Albania|Algeria|Andorra|Angola|Argentina|Armenia|Australia|Austria|Azerbaijan|Bahamas|Bahrain|Bangladesh|Barbados|Belarus|Belgium|Belize|Benin|Bhutan|Bolivia|Bosnia|Botswana|Brazil|Brunei|Bulgaria|Burkina Faso|Burundi|Cambodia|Cameroon|Canada|Chad|Chile|China|Colombia|Congo|Costa Rica|Croatia|Cuba|Cyprus|Czechia|Czech Republic|Denmark|Djibouti|Dominican Republic|Ecuador|Egypt|El Salvador|England|Eritrea|Estonia|Eswatini|Ethiopia|Fiji|Finland|France|Gabon|Gambia|Georgia|Germany|Ghana|Greece|Guatemala|Guinea|Guyana|Haiti|Honduras|Hong Kong|Hungary|Iceland|India|Indonesia|Iran|Iraq|Ireland|Israel|Italy|Ivory Coast|Jamaica|Japan|Jordan|Kazakhstan|Kenya|Kosovo|Kuwait|Kyrgyzstan|Laos|Latvia|Lebanon|Lesotho|Liberia|Libya|Liechtenstein|Lithuania|Luxembourg|Madagascar|Malawi|Malaysia|Maldives|Mali|Malta|Mauritania|Mauritius|Mexico|Moldova|Monaco|Mongolia|Montenegro|Morocco|Mozambique|Myanmar|Namibia|Nepal|Netherlands|New Zealand|Nicaragua|Niger|Nigeria|North Korea|North Macedonia|Northern Ireland|Norway|Oman|Pakistan|Palestine|Panama|Papua New Guinea|Paraguay|Peru|Philippines|Poland|Portugal|Qatar|Romania|Russia|Rwanda|Saudi Arabia|Scotland|Senegal|Serbia|Seychelles|Sierra Leone|Singapore|Slovakia|Slovenia|Somalia|South Africa|South Korea|Korea|South Sudan|Spain|Sri Lanka|Sudan|Suriname|Sweden|Switzerland|Syria|Taiwan|Tajikistan|Tanzania|Thailand|Tibet|Togo|Trinidad|Tunisia|Turkey|Turkiye|Turkmenistan|Uganda|Ukraine|United Arab Emirates|UAE|United Kingdom|UK|Britain|Great Britain|United States|USA|US|America|Uruguay|Uzbekistan|Vatican|Venezuela|Vietnam|Wales|Yemen|Zambia|Zimbabwe

Andhra Pradesh|Arunachal Pradesh|Assam|Bihar|Chhattisgarh|Goa|Gujarat|Haryana|Himachal Pradesh|Jharkhand|Karnataka|Kerala|Madhya Pradesh|Maharashtra|Manipur|Meghalaya|Mizoram|Nagaland|Odisha|Orissa|Punjab|Rajasthan|Sikkim|Tamil Nadu|Telangana|Tripura|Uttar Pradesh|Uttarakhand|West Bengal|Andaman and Nicobar|Chandigarh|Dadra and Nagar Haveli|Daman and Diu|Delhi|New Delhi|Jammu and Kashmir|Jammu|Kashmir|Ladakh|Lakshadweep|Puducherry|Pondicherry

Mumbai|Bombay|Bengaluru|Bangalore|Hyderabad|Ahmedabad|Chennai|Madras|Kolkata|Calcutta|Pune|Surat|Jaipur|Lucknow|Kanpur|Nagpur|Indore|Thane|Bhopal|Visakhapatnam|Vizag|Patna|Vadodara|Ghaziabad|Ludhiana|Agra|Nashik|Faridabad|Meerut|Rajkot|Varanasi|Srinagar|Aurangabad|Dhanbad|Amritsar|Navi Mumbai|Allahabad|Prayagraj|Ranchi|Howrah|Coimbatore|Jabalpur|Gwalior|Vijayawada|Jodhpur|Madurai|Raipur|Kota|Guwahati|Solapur|Hubli|Bareilly|Moradabad|Mysuru|Mysore|Gurugram|Gurgaon|Aligarh|Jalandhar|Tiruchirappalli|Bhubaneswar|Salem|Warangal|Thiruvananthapuram|Trivandrum|Bhiwandi|Saharanpur|Gorakhpur|Guntur|Bikaner|Amravati|Noida|Jamshedpur|Bhilai|Cuttack|Kochi|Cochin|Udaipur|Bhavnagar|Dehradun|Asansol|Nanded|Ajmer|Jamnagar|Ujjain|Siliguri|Jhansi|Jammu|Mangaluru|Mangalore|Belagavi|Belgaum|Tirunelveli|Gaya|Tirupati|Kozhikode|Calicut|Bilaspur|Durg|Korba|Shimla|Manali|Rishikesh|Haridwar|Panaji|Shillong|Gangtok|Imphal|Aizawl|Kohima|Agartala|Itanagar|Puri|Darjeeling|Ooty|Mount Abu|Leh

London|Paris|Berlin|Madrid|Rome|Milan|Amsterdam|Brussels|Vienna|Zurich|Geneva|Stockholm|Oslo|Copenhagen|Helsinki|Dublin|Lisbon|Prague|Warsaw|Budapest|Athens|Istanbul|Moscow|Kyiv|Kiev|Dubai|Abu Dhabi|Doha|Riyadh|Jeddah|Muscat|Kuwait City|Tehran|Karachi|Lahore|Islamabad|Dhaka|Kathmandu|Colombo|Male|Bangkok|Kuala Lumpur|Jakarta|Manila|Hanoi|Ho Chi Minh City|Beijing|Shanghai|Shenzhen|Tokyo|Osaka|Seoul|Sydney|Melbourne|Perth|Brisbane|Auckland|New York|New York City|NYC|Los Angeles|San Francisco|Seattle|Chicago|Boston|Washington|Austin|Houston|Dallas|Miami|Atlanta|Toronto|Vancouver|Montreal|Mexico City|Sao Paulo|Rio de Janeiro|Buenos Aires|Lima|Bogota|Cairo|Lagos|Nairobi|Johannesburg|Cape Town|Silicon Valley

Taj Mahal|India Gate|Gateway of India|Red Fort|Qutub Minar|Qutb Minar|Golden Temple|Charminar|Hawa Mahal|Marine Drive|Eiffel Tower|Statue of Liberty|Big Ben|Times Square|Central Park|Burj Khalifa
`;

const PUBLIC = new Set(
  PUBLIC_PLACES.split(/[|\n]/)
    .map((place) => place.trim().toLowerCase())
    .filter(Boolean),
);

/** Whether `place` is a whole region, country, state or large city, which stays visible. */
export function isPublicPlace(place: string): boolean {
  return PUBLIC.has(place.trim().replace(/\s+/g, " ").toLowerCase());
}
