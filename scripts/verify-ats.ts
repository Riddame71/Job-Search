/**
 * Verify ATS company boards live and write src/data/ats/<ats>.json with ONLY
 * the boards that answered HTTP 200 with at least one open job.
 *
 *   npx tsx scripts/verify-ats.ts                 # all ATS kinds
 *   npx tsx scripts/verify-ats.ts greenhouse lever  # selected kinds
 *   npx tsx scripts/verify-ats.ts --dry            # verify, print, do not write
 *   npx tsx scripts/verify-ats.ts --existing lever # re-verify only the boards already in the JSON
 *   npx tsx scripts/verify-ats.ts lever --only=malt,paytm  # (re)check just these slugs; others are kept as-is
 *
 * Candidates = the lists below ∪ entries already in the JSON files (re-verified).
 * Display names: the curated CANDIDATES names are kept; every other board gets
 * the company name the ATS itself reports (API payload, or the hosted board page
 * for Lever/Ashby), falling back to a name derived from the slug.
 * Polite: small per-ATS concurrency, one light request per board, 15s timeout.
 */
import fs from 'node:fs';
import path from 'node:path';
import { decode as decodeHtml } from 'he';

type Ats = 'greenhouse' | 'lever' | 'ashby' | 'workable' | 'smartrecruiters' | 'recruitee' | 'personio' | 'breezy' | 'teamtailor' | 'workday';

interface Entry {
  slug: string;
  name: string;
  hq?: string;
  verifiedAt: string;
  region?: string;
  /** Greenhouse: > 1000 open jobs → fetched as a light listing by the adapter. */
  large?: boolean;
  /** Staffing / recruitment agency board (see AGENCIES) → jobs are postedBy 'agency'. */
  agency?: boolean;
}

const UA = 'Mozilla/5.0 (compatible; GlobalJobSearch/1.0; personal job aggregator)';
const DATA_DIR = path.resolve(__dirname, '..', 'src', 'data', 'ats');
const TODAY = new Date().toISOString().slice(0, 10);

/* ------------------------------------------------------------------ */
/* Candidates: "slug|Display name|HQ ISO2"                             */
/* ------------------------------------------------------------------ */

const CANDIDATES: Record<Ats, string[]> = {
  greenhouse: [
    // US tech / product
    'airbnb|Airbnb|US', 'stripe|Stripe|US', 'figma|Figma|US', 'discord|Discord|US', 'dropbox|Dropbox|US', 'pinterest|Pinterest|US',
    'reddit|Reddit|US', 'robinhood|Robinhood|US', 'lyft|Lyft|US', 'instacart|Instacart|US', 'gitlab|GitLab|US', 'datadog|Datadog|US',
    'mongodb|MongoDB|US', 'elastic|Elastic|US', 'cloudflare|Cloudflare|US', 'twilio|Twilio|US', 'okta|Okta|US', 'asana|Asana|US',
    'airtable|Airtable|US', 'brex|Brex|US', 'chime|Chime|US', 'affirm|Affirm|US', 'marqeta|Marqeta|US', 'sofi|SoFi|US',
    'nerdwallet|NerdWallet|US', 'carta|Carta|US', 'gusto|Gusto|US', 'coinbase|Coinbase|US', 'squarespace|Squarespace|US',
    'peloton|Peloton|US', 'etsy|Etsy|US', 'duolingo|Duolingo|US', 'toast|Toast|US', 'intercom|Intercom|IE', 'databricks|Databricks|US',
    'samsara|Samsara|US', 'verkada|Verkada|US', 'andurilindustries|Anduril Industries|US', 'scaleai|Scale AI|US', 'anthropic|Anthropic|US',
    'rubrik|Rubrik|US', 'purestorage|Pure Storage|US', 'dbtlabsinc|dbt Labs|US', 'fivetran|Fivetran|US', 'hightouch|Hightouch|US',
    'amplitude|Amplitude|US', 'mixpanel|Mixpanel|US', 'braze|Braze|US', 'iterable|Iterable|US', 'klaviyo|Klaviyo|US',
    'attentive|Attentive|US', 'gongio|Gong|US', 'outreach|Outreach|US', 'salesloft|Salesloft|US', 'lattice|Lattice|US',
    'cultureamp|Culture Amp|AU', 'justworks|Justworks|US', 'checkr|Checkr|US', 'alloy|Alloy|US', 'moderntreasury|Modern Treasury|US',
    'mercury|Mercury|US', 'adyen|Adyen|NL', 'checkoutcom|Checkout.com|GB', 'wise|Wise|GB', 'monzo|Monzo|GB', 'gocardless|GoCardless|GB',
    'truelayer|TrueLayer|GB', 'n26|N26|DE', 'hellofresh|HelloFresh|DE', 'getyourguide|GetYourGuide|DE', 'contentful|Contentful|DE',
    'celonis|Celonis|DE', 'riotgames|Riot Games|US', 'roblox|Roblox|US', 'scopely|Scopely|US', 'epicgames|Epic Games|US',
    'thoughtworks|Thoughtworks|US', 'oscar|Oscar Health|US', 'lyrahealth|Lyra Health|US', 'headspace|Headspace|US',
    'carbonhealth|Carbon Health|US', 'flatironhealth|Flatiron Health|US', 'tempus|Tempus|US', 'komodohealth|Komodo Health|US',
    'zocdoc|Zocdoc|US', 'omadahealth|Omada Health|US', 'noom|Noom|US', 'benchling|Benchling|US', 'grail|GRAIL|US',
    'insitro|insitro|US', 'servicetitan|ServiceTitan|US', 'procore|Procore|US', 'webflow|Webflow|US', 'netlify|Netlify|US',
    'retool|Retool|US', 'postman|Postman|US', 'newrelic|New Relic|US', 'pagerduty|PagerDuty|US', 'launchdarkly|LaunchDarkly|US',
    'circleci|CircleCI|US', 'grafanalabs|Grafana Labs|US', 'cockroachlabs|Cockroach Labs|US', 'starburst|Starburst|US',
    'calendly|Calendly|US', 'typeform|Typeform|ES', 'surveymonkey|SurveyMonkey|US', 'qualtrics|Qualtrics|US', 'boxinc|Box|US',
    'dialpad|Dialpad|US', 'sproutsocial|Sprout Social|US', 'contentsquare|Contentsquare|FR', 'fullstory|FullStory|US',
    'pendo|Pendo|US', 'gainsight|Gainsight|US', 'clari|Clari|US', 'highspot|Highspot|US', 'seismic|Seismic|US', 'fastly|Fastly|US',
    'netskope|Netskope|US', 'tanium|Tanium|US', 'abnormalsecurity|Abnormal Security|US', 'arcticwolf|Arctic Wolf|US',
    'coalition|Coalition|US', 'onetrust|OneTrust|US', 'bigid|BigID|US', 'gopuff|Gopuff|US', 'faire|Faire|US', 'stockx|StockX|US',
    'depop|Depop|GB', 'vinted|Vinted|LT', 'warbyparker|Warby Parker|US', 'glossier|Glossier|US', 'strava|Strava|US', 'whoop|WHOOP|US',
    'oura|Oura|FI', 'coursera|Coursera|US', 'udemy|Udemy|US', 'masterclass|MasterClass|US', 'quizlet|Quizlet|US', 'scribd|Scribd|US',
    'medium|Medium|US', 'patreon|Patreon|US', 'twitch|Twitch|US', 'nextdoor|Nextdoor|US', 'tripadvisor|Tripadvisor|US',
    'hopper|Hopper|CA', 'turo|Turo|US', 'niantic|Niantic|US', 'jamcity|Jam City|US', 'bungie|Bungie|US', 'deepmind|Google DeepMind|GB',
    'synthesia|Synthesia|GB', 'wayve|Wayve|GB', 'ripple|Ripple|US', 'chainalysis|Chainalysis|US', 'fireblocks|Fireblocks|US',
    'consensys|Consensys|US', 'betterment|Betterment|US', 'wealthfront|Wealthfront|US', 'acorns|Acorns|US', 'varo|Varo Bank|US',
    'upstart|Upstart|US', 'lendingclub|LendingClub|US', 'blend|Blend|US', 'opendoor|Opendoor|US', 'compass|Compass|US',
    'bilt|Bilt Rewards|US', 'nubank|Nubank|BR', 'rappi|Rappi|CO', 'kavak|Kavak|MX', 'bitso|Bitso|MX', 'creditas|Creditas|BR',
    'quintoandar|QuintoAndar|BR', 'ebanx|EBANX|BR', 'vtex|VTEX|BR', 'wildlifestudios|Wildlife Studios|BR', 'gympass|Wellhub (Gympass)|BR',
    'loggi|Loggi|BR', 'browserstack|BrowserStack|IN', 'druva|Druva|US', 'innovaccer|Innovaccer|US', 'sprinklr|Sprinklr|US',
    'chargebee|Chargebee|US', 'phonepe|PhonePe|IN', 'inmobi|InMobi|IN', 'moengage|MoEngage|IN', 'whatfix|Whatfix|US',
    'carousell|Carousell|SG', 'ninjavan|Ninja Van|SG', 'propertyguru|PropertyGuru|SG', 'shopback|ShopBack|SG', 'airwallex|Airwallex|AU',
    'safetyculture|SafetyCulture|AU', 'employmenthero|Employment Hero|AU', 'linktree|Linktree|AU', 'envato|Envato|AU', 'deputy|Deputy|AU',
    'go1|Go1|AU', 'rokt|Rokt|AU', 'immutable|Immutable|AU', 'careem|Careem|AE', 'tabby|Tabby|AE', 'kitopi|Kitopi|AE',
    'propertyfinder|Property Finder|AE', 'bayzat|Bayzat|AE', 'foodics|Foodics|SA', 'leantechnologies|Lean Technologies|AE', 'sarwa|Sarwa|AE',
    'fiverr|Fiverr|IL', 'payoneer|Payoneer|US', 'riskified|Riskified|IL', 'lemonade|Lemonade|US', 'similarweb|Similarweb|IL',
    'taboola|Taboola|US', 'outbrain|Outbrain|US', 'catonetworks|Cato Networks|IL', 'snyk|Snyk|GB', 'wizinc|Wiz|US',
    'armissecurity|Armis|US', 'axonius|Axonius|US', 'papayaglobal|Papaya Global|IL', 'hibob|HiBob|IL', 'appsflyer|AppsFlyer|IL',
    'yotpo|Yotpo|US', 'melio|Melio|US', 'tipalti|Tipalti|US', 'pagaya|Pagaya|US', 'via|Via|US', 'jfrog|JFrog|US', 'zscaler|Zscaler|US',
    'hashicorp|HashiCorp|US', 'unity3d|Unity|US', 'vimeo|Vimeo|US', 'yext|Yext|US', 'zuora|Zuora|US', 'sonos|Sonos|US', 'gopro|GoPro|US',
    'roku|Roku|US', 'soundcloud|SoundCloud|DE', 'buzzfeed|BuzzFeed|US', 'voxmedia|Vox Media|US', 'axios|Axios|US', 'fubotv|Fubo|US',
    'philo|Philo|US', 'doximity|Doximity|US', 'hingehealth|Hinge Health|US', 'swordhealth|Sword Health|US', 'mavenclinic|Maven Clinic|US',
    'virtahealth|Virta Health|US', 'includedhealth|Included Health|US', 'cedar|Cedar|US', 'devotedhealth|Devoted Health|US',
    'cityblockhealth|Cityblock Health|US', 'springhealth|Spring Health|US', 'talkspace|Talkspace|US', 'remitly|Remitly|US',
    'navan|Navan|US', 'expensify|Expensify|US', 'billcom|BILL|US', 'spacex|SpaceX|US', 'waymo|Waymo|US', 'nuro|Nuro|US',
    'appliedintuition|Applied Intuition|US', 'relativityspace|Relativity Space|US', 'flyzipline|Zipline|US', 'jobyaviation|Joby Aviation|US',
    'mozilla|Mozilla|US', 'wikimedia|Wikimedia Foundation|US', 'canonical|Canonical|GB', 'docker|Docker|US', 'proton|Proton|CH',
    'bitwarden|Bitwarden|US', 'sentry|Sentry|US', 'vercel|Vercel|US', 'planetscale|PlanetScale|US', 'temporaltechnologies|Temporal|US',
    'redis|Redis|US', 'couchbase|Couchbase|US', 'yugabyte|Yugabyte|US', 'clickhouse|ClickHouse|US', 'smartsheet|Smartsheet|US',
    'coda|Coda|US', 'mural|Mural|US', 'lucidsoftware|Lucid Software|US', 'wrike|Wrike|US', 'lokalise|Lokalise|EE', 'phrase|Phrase|DE',
    'hotjar|Hotjar|MT', 'heap|Heap|US', 'cloudinary|Cloudinary|US', 'lacework|Lacework|US', 'orcasecurity|Orca Security|US',
    'vanta|Vanta|US', 'drata|Drata|US', 'transcend|Transcend|US', 'thredup|thredUP|US', 'poshmark|Poshmark|US', 'chewy|Chewy|US',
    'allbirds|Allbirds|US', 'everlane|Everlane|US', 'away|Away|US', 'tonal|Tonal|US', 'calm|Calm|US', 'brainly|Brainly|PL',
    'outschool|Outschool|US', 'guild|Guild|US', 'substack|Substack|US', 'bumble|Bumble|US', 'matchgroup|Match Group|US',
    'getaround|Getaround|US', 'sonder|Sonder|US', 'vacasa|Vacasa|US', 'kraken|Kraken|US', 'gemini|Gemini|US', 'circle|Circle|US',
    'anchorage|Anchorage Digital|US', 'blockchain|Blockchain.com|GB', 'ledger|Ledger|FR', 'moonpay|MoonPay|US', 'dave|Dave|US',
    'current|Current|US', 'oportun|Oportun|US', 'avant|Avant|US', 'better|Better|US', 'roofstock|Roofstock|US', 'block|Block|US',
    'deliveroo|Deliveroo|GB', 'skyscanner|Skyscanner|GB', 'trainline|Trainline|GB', 'cleo|Cleo|GB', 'zopa|Zopa|GB',
    'octopusenergy|Octopus Energy|GB', 'starlingbank|Starling Bank|GB', 'thoughtmachine|Thought Machine|GB', 'paddle|Paddle|GB',
    'tide|Tide|GB', 'multiverse|Multiverse|GB', 'cera|Cera|GB', 'huma|Huma|GB', 'freetrade|Freetrade|GB', 'moneybox|Moneybox|GB',
    'curve|Curve|GB', 'primer|Primer|GB', 'improbable|Improbable|GB', 'darktrace|Darktrace|GB', 'onfido|Onfido|GB', 'sumup|SumUp|GB',
    'marshmallow|Marshmallow|GB', 'babylon|Babylon|GB', 'gousto|Gousto|GB', 'cazoo|Cazoo|GB', 'ovo|OVO|GB', 'bulb|Bulb|GB',
    'traderepublic|Trade Republic|DE', 'scalablecapital|Scalable Capital|DE', 'solarisbank|Solaris|DE', 'raisin|Raisin|DE',
    'mambu|Mambu|DE', 'taxfix|Taxfix|DE', 'wefox|wefox|DE', 'sennder|sennder|DE', 'forto|Forto|DE', 'omio|Omio|DE',
    'deliveryhero|Delivery Hero|DE', 'zalando|Zalando|DE', 'flixbus|Flix|DE', 'tier|TIER|DE', 'miro|Miro|NL', 'realtimeboardglobal|Miro|NL',
    'mollie|Mollie|NL', 'messagebird|Bird|NL', 'picnic|Picnic|NL', 'backbase|Backbase|NL', 'booking|Booking.com|NL',
    'klarna|Klarna|SE', 'spotify|Spotify|SE', 'king|King|SE', 'epidemicsound|Epidemic Sound|SE', 'tink|Tink|SE', 'northvolt|Northvolt|SE',
    'pleo|Pleo|DK', 'unity|Unity|US', 'too-good-to-go|Too Good To Go|DK', 'trustpilot|Trustpilot|DK', 'wolt|Wolt|FI', 'supercell|Supercell|FI',
    'blablacar|BlaBlaCar|FR', 'doctolib|Doctolib|FR', 'qonto|Qonto|FR', 'alan|Alan|FR', 'backmarket|Back Market|FR', 'dataiku|Dataiku|US',
    'algolia|Algolia|US', 'criteo|Criteo|FR', 'mirakl|Mirakl|FR', 'payfit|PayFit|FR', 'spendesk|Spendesk|FR', 'swile|Swile|FR',
    'glovo|Glovo|ES', 'cabify|Cabify|ES', 'wallapop|Wallapop|ES', 'factorial|Factorial|ES', 'travelperk|TravelPerk|ES', 'jobandtalent|Jobandtalent|ES',
    'satispay|Satispay|IT', 'bending-spoons|Bending Spoons|IT', 'scandit|Scandit|CH', 'on|On|CH', 'getir|Getir|TR', 'trendyol|Trendyol|TR',
    'insider|Insider|SG', 'peak|Peak Games|TR', 'dreamgames|Dream Games|TR', 'bolt|Bolt|EE', 'pipedrive|Pipedrive|US', 'veriff|Veriff|EE',
    'grammarly|Grammarly|US', 'preply|Preply|US', 'gitguardian|GitGuardian|FR', 'docplanner|Docplanner|PL', 'booksy|Booksy|PL',
    'revolut|Revolut|GB', 'uipath|UiPath|US', 'elastic-co|Elastic|US', 'zendesk|Zendesk|US', 'hubspot|HubSpot|US', 'freshworks|Freshworks|US',
    'razorpay|Razorpay|IN', 'swiggy|Swiggy|IN', 'cred|CRED|IN', 'groww|Groww|IN', 'meesho|Meesho|IN', 'zeta|Zeta|IN', 'hasura|Hasura|US',
    'clevertap|CleverTap|US', 'uniphore|Uniphore|US', 'observeai|Observe.AI|US', 'mindtickle|Mindtickle|US', 'icertis|Icertis|US',
    'grab|Grab|SG', 'xendit|Xendit|ID', 'nium|Nium|SG', 'fundingsocieties|Funding Societies|SG', 'aspire|Aspire|SG', 'codapayments|Coda|SG',
    'canva|Canva|AU', 'atlassian|Atlassian|AU', 'xero|Xero|NZ', 'tyro|Tyro|AU', 'zipco|Zip|AU', 'afterpay|Afterpay|AU', 'buildkite|Buildkite|AU',
    'anghami|Anghami|AE', 'talabat|talabat|AE', 'tamara|Tamara|SA', 'swvl|Swvl|AE', 'yalla|Yalla|AE', 'salla|Salla|SA',
    'mercadolibre|Mercado Libre|AR', 'clip|Clip|MX', 'konfio|Konfío|MX', 'stone|Stone|BR', 'hotmart|Hotmart|BR', 'olist|Olist|BR',
    'dlocal|dLocal|UY', 'platzi|Platzi|CO', 'cornershop|Cornershop|CL', 'notco|NotCo|CL', 'flutterwave|Flutterwave|NG', 'paystack|Paystack|NG',
    'andela|Andela|US', 'chippercash|Chipper Cash|US', 'moniepoint|Moniepoint|NG', 'mkopa|M-KOPA|KE', 'yoco|Yoco|ZA', 'luno|Luno|GB',
    'watershed|Watershed|US', 'arcadia|Arcadia|US', 'palmetto|Palmetto|US', 'span|SPAN|US', 'formenergy|Form Energy|US', 'cfsenergy|Commonwealth Fusion Systems|US',
    'redwoodmaterials|Redwood Materials|US', 'climeworks|Climeworks|CH', 'enpal|Enpal|DE', 'pachama|Pachama|US', 'sylvera|Sylvera|GB',
    'patch|Patch|US', 'aurorasolar|Aurora Solar|US', 'electricai|Electric|US', 'rivian|Rivian|US', 'lucidmotors|Lucid Motors|US',
    'slalom|Slalom|US', 'publicissapient|Publicis Sapient|US', 'oliverwyman|Oliver Wyman|US', 'zs|ZS Associates|US', 'guidehouse|Guidehouse|US',
    'twosigma|Two Sigma|US', 'janestreet|Jane Street|US', 'citadel|Citadel|US', 'hudsonrivertrading|Hudson River Trading|US',
    'jumptrading|Jump Trading|US', 'drweng|DRW|US', 'imc|IMC Trading|NL', 'optiver|Optiver|NL', 'flowtraders|Flow Traders|NL',
    'sig|Susquehanna|US', 'virtu|Virtu Financial|US', 'point72|Point72|US', 'bridgewater89|Bridgewater Associates|US',
  ],
  lever: [
    'palantir|Palantir|US', 'spotify|Spotify|SE', 'plaid|Plaid|US', 'mistral|Mistral AI|FR', 'eventbrite|Eventbrite|US', 'zoox|Zoox|US',
    'wealthsimple|Wealthsimple|CA', 'highspot|Highspot|US', 'binance|Binance|AE', 'crypto|Crypto.com|SG', 'razorpay|Razorpay|IN',
    'meesho|Meesho|IN', 'cred|CRED|IN', 'sharechat|ShareChat|IN', 'zeta|Zeta|IN', 'cars24|CARS24|IN', 'toptal|Toptal|US', 'xendit|Xendit|ID',
    'ninjavan|Ninja Van|SG', 'airwallex|Airwallex|AU', '1password|1Password|CA', 'atlassian|Atlassian|AU', 'canva|Canva|AU', 'quora|Quora|US',
    'outreach|Outreach|US', 'aircall|Aircall|FR', 'algolia|Algolia|US', 'contentsquare|Contentsquare|FR', 'dataiku|Dataiku|US',
    'mirakl|Mirakl|FR', 'ledger|Ledger|FR', 'sorare|Sorare|FR', 'deezer|Deezer|FR', 'doctolib|Doctolib|FR', 'spendesk|Spendesk|FR',
    'pennylane|Pennylane|FR', 'agicap|Agicap|FR', 'malt|Malt|FR', 'mangopay|Mangopay|LU', 'lydia|Lydia|FR', 'vestiairecollective|Vestiaire Collective|FR',
    'manomano|ManoMano|FR', 'getaround|Getaround|FR', 'ankorstore|Ankorstore|FR', 'shift-technology|Shift Technology|FR', 'criteo|Criteo|FR',
    'backmarket|Back Market|FR', 'qonto|Qonto|FR', 'alan|Alan|FR', 'swile|Swile|FR', 'payfit|PayFit|FR', 'blablacar|BlaBlaCar|FR',
    'cabify|Cabify|ES', 'glovo|Glovo|ES', 'wolt|Wolt|FI', 'bolt|Bolt|EE', 'voi|Voi|SE', 'tier|TIER|DE', 'lime|Lime|US', 'deliveroo|Deliveroo|GB',
    'monzo|Monzo|GB', 'starlingbank|Starling Bank|GB', 'cleo|Cleo|GB', 'zopa|Zopa|GB', 'octopusenergy|Octopus Energy|GB', 'gousto|Gousto|GB',
    'paddle|Paddle|GB', 'tide|Tide|GB', 'thoughtmachine|Thought Machine|GB', 'improbable|Improbable|GB', 'darktrace|Darktrace|GB',
    'onfido|Onfido|GB', 'yoti|Yoti|GB', 'sumup|SumUp|GB', 'marshmallow|Marshmallow|GB', 'multiverse|Multiverse|GB', 'cera|Cera|GB',
    'huma|Huma|GB', 'freetrade|Freetrade|GB', 'moneybox|Moneybox|GB', 'curve|Curve|GB', 'primer|Primer|GB', 'tessian|Tessian|GB',
    'snyk|Snyk|GB', 'hopin|Hopin|GB', 'sennder|sennder|DE', 'forto|Forto|DE', 'raisin|Raisin|DE', 'mambu|Mambu|DE', 'taxfix|Taxfix|DE',
    'wefox|wefox|DE', 'gorillas|Gorillas|DE', 'flink|Flink|DE', 'omio|Omio|DE', 'n26|N26|DE', 'kraken|Kraken|US', 'gemini|Gemini|US',
    'anchorage|Anchorage Digital|US', 'figure|Figure|US', 'ro|Ro|US', 'hims|Hims & Hers|US', 'zocdoc|Zocdoc|US', 'brightwheel|brightwheel|US',
    'thumbtack|Thumbtack|US', 'upwork|Upwork|US', 'fiverr|Fiverr|IL', 'matchgroup|Match Group|US', 'tinder|Tinder|US', 'hinge|Hinge|US',
    'kickstarter|Kickstarter|US', 'shopmonkey|Shopmonkey|US', 'sezzle|Sezzle|US', 'tala|Tala|US', 'chipper|Chipper Cash|US',
    'paystack|Paystack|NG', 'flutterwave|Flutterwave|NG', 'andela|Andela|US', 'jumia|Jumia|NG', 'kuda|Kuda|NG', 'gojek|Gojek|ID',
    'traveloka|Traveloka|ID', 'tokopedia|Tokopedia|ID', 'coda|Coda Payments|SG', 'aspire|Aspire|SG', 'atome|Atome|SG', 'advance|ADVANCE.AI|SG',
    'fundingsocieties|Funding Societies|SG', 'kredivo|Kredivo|ID', 'akulaku|Akulaku|ID', 'carousell|Carousell|SG', 'lever|Lever|US',
    'shieldai|Shield AI|US', 'astranis|Astranis|US', 'rocketlab|Rocket Lab|US', 'aurora|Aurora|US', 'kodiak|Kodiak Robotics|US',
    'netlify|Netlify|US', 'whoop|WHOOP|US', 'strava|Strava|US', 'vimeo|Vimeo|US', 'genius|Genius|US', 'soundcloud|SoundCloud|DE',
    'kayak|KAYAK|US', 'skyscanner|Skyscanner|GB', 'trivago|trivago|DE', 'hostelworld|Hostelworld|IE', 'figma|Figma|US', 'netflix|Netflix|US',
    'udemy|Udemy|US', 'coursera|Coursera|US', 'twitch|Twitch|US', 'peloton|Peloton|US', 'attentive|Attentive|US', 'brightcove|Brightcove|US',
    'labelbox|Labelbox|US', 'wandb|Weights & Biases|US', 'anyscale|Anyscale|US', 'sourcegraph|Sourcegraph|US', 'gitpod|Gitpod|DE',
    'jetbrains|JetBrains|CZ', 'redhat|Red Hat|US', 'suse|SUSE|DE', 'mozilla|Mozilla|US', 'duckduckgo|DuckDuckGo|US', 'protonmail|Proton|CH',
    'swiggy|Swiggy|IN', 'zomato|Zomato|IN', 'dream11|Dream11|IN', 'unacademy|Unacademy|IN', 'upgrad|upGrad|IN', 'paytm|Paytm|IN',
    'slice|slice|IN', 'jupiter|Jupiter|IN', 'khatabook|Khatabook|IN', 'dunzo|Dunzo|IN', 'rapido|Rapido|IN', 'porter|Porter|IN',
    'urbancompany|Urban Company|IN', 'nykaa|Nykaa|IN', 'lenskart|Lenskart|IN', 'pharmeasy|PharmEasy|IN', 'spinny|Spinny|IN',
    'freshworks|Freshworks|US', 'postman|Postman|US', 'innovaccer|Innovaccer|US', 'browserstack|BrowserStack|IN', 'gupshup|Gupshup|US',
    'zepto|Zepto|IN', 'groww|Groww|IN', 'phonepe|PhonePe|IN', 'cleartax|ClearTax|IN', 'licious|Licious|IN', 'mpl|Mobile Premier League|IN',
    'tabby|Tabby|AE', 'tamara|Tamara|SA', 'careem|Careem|AE', 'kitopi|Kitopi|AE', 'noon|noon|AE', 'talabat|talabat|AE', 'anghami|Anghami|AE',
    'nubank|Nubank|BR', 'rappi|Rappi|CO', 'kavak|Kavak|MX', 'bitso|Bitso|MX', 'clip|Clip|MX', 'konfio|Konfío|MX', 'dlocal|dLocal|UY',
    'creditas|Creditas|BR', 'ebanx|EBANX|BR', 'loft|Loft|BR', 'quintoandar|QuintoAndar|BR', 'cloudwalk|CloudWalk|BR', 'buser|Buser|BR',
    'pismo|Pismo|BR', 'neon|Neon|BR', 'inter|Inter|BR', 'wildlife|Wildlife Studios|BR', 'globant|Globant|AR', 'ualá|Ualá|AR', 'uala|Ualá|AR',
    'brubank|Brubank|AR', 'mural|Mural|US', 'hackerone|HackerOne|US', 'bugcrowd|Bugcrowd|US', 'lookout|Lookout|US', 'zimperium|Zimperium|US',
    'veeva|Veeva Systems|US', 'iqvia|IQVIA|US', 'tempus|Tempus|US', 'color|Color Health|US', 'nomihealth|Nomi Health|US', 'cerebral|Cerebral|US',
    'headway|Headway|US', 'alma|Alma|US', 'twentyfourhourfitness|24 Hour Fitness|US', 'classpass|ClassPass|US', 'mindbody|Mindbody|US',
    'zwift|Zwift|US', 'calm|Calm|US', 'patreon|Patreon|US', 'cameo|Cameo|US', 'gopuff|Gopuff|US', 'getir|Getir|TR', 'jokr|JOKR|US',
    'weee|Weee!|US', 'misfitsmarket|Misfits Market|US', 'imperfectfoods|Imperfect Foods|US', 'farmersdog|The Farmer’s Dog|US',
  ],
  ashby: [
    'ramp|Ramp|US', 'notion|Notion|US', 'openai|OpenAI|US', 'linear|Linear|US', 'deel|Deel|US', 'vanta|Vanta|US', 'vercel|Vercel|US',
    'retool|Retool|US', 'perplexity|Perplexity|US', 'perplexity-ai|Perplexity|US', 'elevenlabs|ElevenLabs|US', 'cohere|Cohere|CA',
    'mercury|Mercury|US', 'replit|Replit|US', 'supabase|Supabase|US', 'posthog|PostHog|US', 'airbyte|Airbyte|US', 'clickhouse|ClickHouse|US',
    'modal|Modal|US', 'pinecone|Pinecone|US', 'cursor|Cursor|US', 'anysphere|Anysphere (Cursor)|US', 'harvey|Harvey|US', 'hebbia|Hebbia|US',
    'glean|Glean|US', 'writer|Writer|US', 'runway|Runway|US', 'suno|Suno|US', 'character|Character.AI|US', 'langchain|LangChain|US',
    'llamaindex|LlamaIndex|US', 'together|Together AI|US', 'together-ai|Together AI|US', 'fireworks-ai|Fireworks AI|US', 'baseten|Baseten|US',
    'cerebras|Cerebras|US', 'groq|Groq|US', 'lambda|Lambda|US', 'snorkelai|Snorkel AI|US', 'hex|Hex|US', 'deepnote|Deepnote|US',
    'sigmacomputing|Sigma Computing|US', 'census|Census|US', 'rudderstack|RudderStack|US', 'statsig|Statsig|US', 'temporal|Temporal|US',
    'inngest|Inngest|US', 'render|Render|US', 'railway|Railway|US', 'fly|Fly.io|US', 'neon|Neon|US', 'convex|Convex|US', 'clerk|Clerk|US',
    'stytch|Stytch|US', 'workos|WorkOS|US', 'tailscale|Tailscale|CA', 'ngrok|ngrok|US', 'sourcegraph|Sourcegraph|US', 'zed|Zed|US',
    'warp|Warp|US', 'raycast|Raycast|GB', 'framer|Framer|NL', 'descript|Descript|US', 'gamma|Gamma|US', 'persona|Persona|US',
    'sardine|Sardine|US', 'kalshi|Kalshi|US', 'polymarket|Polymarket|US', 'pleo|Pleo|DK', 'pennylane|Pennylane|FR', 'photoroom|Photoroom|FR',
    'dust|Dust|FR', 'synthesia|Synthesia|GB', 'wayve|Wayve|GB', 'cleo|Cleo|GB', 'lovable|Lovable|SE', 'n8n|n8n|DE', 'deepl|DeepL|DE',
    'helsing|Helsing|DE', 'multiverse|Multiverse|GB', 'attio|Attio|GB', 'incident|incident.io|GB', 'incident-io|incident.io|GB',
    'juro|Juro|GB', 'trainline|Trainline|GB', 'zego|Zego|GB', 'primer|Primer|GB', 'beamery|Beamery|GB', 'ravelin|Ravelin|GB',
    'quora|Quora|US', 'zapier|Zapier|US', 'airtable|Airtable|US', 'rippling|Rippling|US', 'lattice|Lattice|US', 'watershed|Watershed|US',
    'browserbase|Browserbase|US', 'e2b|E2B|US', 'mintlify|Mintlify|US', 'resend|Resend|US', 'cal|Cal.com|US', 'dub|Dub|US',
    'trigger|Trigger.dev|GB', 'infisical|Infisical|US', 'pylon|Pylon|US', 'plain|Plain|GB', 'clay|Clay|US', 'apollo|Apollo.io|US',
    'commonroom|Common Room|US', 'mutiny|Mutiny|US', 'remote|Remote|US', 'oyster|Oyster HR|US', 'multiplier|Multiplier|SG',
    'pilot|Pilot|US', 'puzzle|Puzzle|US', 'rho|Rho|US', 'column|Column|US', 'increase|Increase|US', 'lithic|Lithic|US', 'highnote|Highnote|US',
    'unit|Unit|US', 'treasuryprime|Treasury Prime|US', 'synctera|Synctera|US', 'method|Method Financial|US', 'moov|Moov|US', 'finix|Finix|US',
    'socure|Socure|US', 'middesk|Middesk|US', 'checkhq|Check|US', 'justworks|Justworks|US', 'pulley|Pulley|US', 'angellist|AngelList|US',
    'replicate|Replicate|US', 'huggingface|Hugging Face|US', 'adept|Adept|US', 'imbue|Imbue|US', 'magic|Magic|US', 'poolside|Poolside|FR',
    'cognition|Cognition|US', 'codeium|Codeium|US', 'windsurf|Windsurf|US', 'tabnine|Tabnine|IL', 'factory|Factory|US', 'sierra|Sierra|US',
    'decagon|Decagon|US', 'tome|Tome|US', 'pika|Pika|US', 'ideogram|Ideogram|CA', 'luma|Luma AI|US', 'heygen|HeyGen|US', 'captions|Captions|US',
    'speak|Speak|US', 'duolingo|Duolingo|US', 'benchling|Benchling|US', 'brex|Brex|US', 'plaid|Plaid|US', 'discord|Discord|US',
    'figma|Figma|US', 'loom|Loom|US', 'coda|Coda|US', 'asana|Asana|US', 'gusto|Gusto|US', 'carta|Carta|US', 'scale|Scale AI|US',
    'anduril|Anduril|US', 'shield-ai|Shield AI|US', 'saronic|Saronic|US', 'hadrian|Hadrian|US', 'varda|Varda Space|US', 'astranis|Astranis|US',
    'skydio|Skydio|US', 'zipline|Zipline|US', 'flock-safety|Flock Safety|US', 'flocksafety|Flock Safety|US', 'samsara|Samsara|US',
    'whatnot|Whatnot|US', 'faire|Faire|US', 'flexport|Flexport|US', 'chime|Chime|US', 'robinhood|Robinhood|US', 'wealthsimple|Wealthsimple|CA',
    'koho|KOHO|CA', 'clio|Clio|CA', 'faire-wholesale|Faire|US', 'ada|Ada|CA', 'cohere-ai|Cohere|CA', 'shopify|Shopify|CA',
    'jasper|Jasper|US', 'copy-ai|Copy.ai|US', 'notable|Notable|US', 'abridge|Abridge|US', 'ambience|Ambience Healthcare|US', 'nabla|Nabla|FR',
    'alan|Alan|FR', 'qonto|Qonto|FR', 'mistral|Mistral AI|FR', 'huggingface-inc|Hugging Face|US', 'aleph-alpha|Aleph Alpha|DE',
    'black-forest-labs|Black Forest Labs|DE', 'parloa|Parloa|DE', 'langdock|Langdock|DE', 'trade-republic|Trade Republic|DE',
    'scalable-capital|Scalable Capital|DE', 'enpal|Enpal|DE', '1komma5|1KOMMA5°|DE', 'sumup|SumUp|GB', 'gocardless|GoCardless|GB',
    'monzo|Monzo|GB', 'revolut|Revolut|GB', 'wise|Wise|GB', 'tide|Tide|GB', 'onfido|Onfido|GB', 'tractable|Tractable|GB',
    'quantexa|Quantexa|GB', 'faculty|Faculty|GB', 'paddle|Paddle|GB', 'cleo-ai|Cleo|GB', 'zilch|Zilch|GB', 'kraken|Kraken|US',
    'kraken.com|Kraken|US', 'alchemy|Alchemy|US', 'phantom|Phantom|US', 'uniswap|Uniswap Labs|US', 'eigenlabs|Eigen Labs|US',
    'paradigm|Paradigm|US', 'flashbots|Flashbots|US', 'chainlink-labs|Chainlink Labs|US', 'aptos|Aptos Labs|US', 'sui|Mysten Labs|US',
    'tempo|Tempo|US', 'stripe|Stripe|US', 'bitso|Bitso|MX', 'clip|Clip|MX', 'kavak|Kavak|MX', 'nubank|Nubank|BR', 'rappi|Rappi|CO',
    'tabby|Tabby|AE', 'tamara|Tamara|SA', 'careem|Careem|AE', 'property-finder|Property Finder|AE', 'sarwa|Sarwa|AE', 'lean|Lean Technologies|AE',
    'razorpay|Razorpay|IN', 'cred|CRED|IN', 'zepto|Zepto|IN', 'atlan|Atlan|IN', 'sarvam|Sarvam AI|IN', 'airwallex|Airwallex|AU',
    'canva|Canva|AU', 'linktree|Linktree|AU', 'eucalyptus|Eucalyptus|AU', 'leonardo-ai|Leonardo.Ai|AU', 'harrison-ai|harrison.ai|AU',
  ],
  // Only boards that verified before: Workable temporarily throttles clients that request many unknown accounts.
  workable: [
    'blueground|Blueground|US',
    'epignosis|Epignosis|GR',
    'huggingface|Hugging Face|US',
    'kahoot|Kahoot!|NO',
    'novibet|Novibet|GR',
    'orfium|ORFIUM|US',
    'persado|Persado|US',
    'skroutz|Skroutz|GR',
    'spotawheel|Spotawheel|GR',
    'stoiximan|Stoiximan|GR',
    'tamatem|Tamatem Games|JO',
    'upstream|Upstream|GR',
    'zyte|Zyte|IE',
  ],
  smartrecruiters: [
    'BoschGroup|Bosch|DE', 'Ubisoft2|Ubisoft|FR', 'ServiceNow|ServiceNow|US', 'Visa|Visa|US', 'WesternDigital|Western Digital|US',
    'Experian|Experian|IE', 'Freshworks|Freshworks|US', 'DeliveryHero|Delivery Hero|DE', 'Colliers|Colliers|CA', 'Colliers1|Colliers|CA',
    'Avanade|Avanade|US', 'Atos|Atos|FR', 'AstraZeneca|AstraZeneca|GB', 'Sanofi|Sanofi|FR', 'AbbVie|AbbVie|US', 'Wipro|Wipro|IN',
    'McDonaldsCorporation|McDonald’s|US', 'Equinox|Equinox|US', 'SkechersUSA|Skechers|US', 'SkechersUSAInc|Skechers|US', 'Square|Square|US',
    'LinkedIn3|LinkedIn|US', 'MajidAlFuttaim|Majid Al Futtaim|AE', 'ChalhoubGroup|Chalhoub Group|AE', 'AlFuttaim|Al-Futtaim|AE',
    'Aramex|Aramex|AE', 'Emaar|Emaar|AE', 'Talabat|talabat|AE', 'Careem|Careem|AE', 'Noon|noon|AE', 'Accor|Accor|FR', 'Hilton|Hilton|US',
    'Sodexo|Sodexo|FR', 'CompassGroup|Compass Group|GB', 'Adidas|adidas|DE', 'Puma|PUMA|DE', 'HugoBoss|HUGO BOSS|DE', 'Zalando|Zalando|DE',
    'Bolt|Bolt|EE', 'Wolt|Wolt|FI', 'FreeNow|FREENOW|DE', 'Bitpanda|Bitpanda|AT', 'Celonis|Celonis|DE', 'TeamViewer|TeamViewer|DE',
    'Infineon|Infineon|DE', 'Continental|Continental|DE', 'Allianz|Allianz|DE', 'Lufthansa|Lufthansa|DE', 'DHL|DHL|DE', 'Capgemini|Capgemini|FR',
    'SopraSteria|Sopra Steria|FR', 'PublicisGroupe|Publicis Groupe|FR', 'Havas|Havas|FR', 'WPP|WPP|GB', 'Dentsu|dentsu|JP', 'Mediamonks|Media.Monks|NL',
    'Ogilvy|Ogilvy|US', 'Edelman|Edelman|US', 'Foodpanda|foodpanda|SG', 'Grab|Grab|SG', 'Gojek|Gojek|ID', 'Lazada|Lazada|SG', 'Swiggy|Swiggy|IN',
    'Zomato|Zomato|IN', 'Infosys|Infosys|IN', 'HCLTech|HCLTech|IN', 'TechMahindra|Tech Mahindra|IN', 'Mphasis|Mphasis|IN', 'Cognizant|Cognizant|US',
    'Genpact|Genpact|US', 'Concentrix|Concentrix|US', 'Teleperformance|Teleperformance|FR', 'TaskUs|TaskUs|US', 'Sutherland|Sutherland|US',
    'TTEC|TTEC|US', 'Alorica|Alorica|US', 'Webhelp|Webhelp|FR', 'Sitel|Sitel|US', 'Canva|Canva|AU', 'Atlassian|Atlassian|AU', 'Spotify|Spotify|SE',
    'IKEA|IKEA|SE', 'Ingka|Ingka Group|NL', 'HM|H&M|SE', 'Electrolux|Electrolux|SE', 'Ericsson|Ericsson|SE', 'Volvo|Volvo|SE', 'Nokia|Nokia|FI',
    'Philips|Philips|NL', 'Heineken|HEINEKEN|NL', 'Unilever|Unilever|GB', 'Danone|Danone|FR', 'LOreal|L’Oréal|FR', 'Henkel|Henkel|DE',
    'Bayer|Bayer|DE', 'Novartis|Novartis|CH', 'Roche|Roche|CH', 'Nestle|Nestlé|CH', 'NestleSA|Nestlé|CH', 'ABB|ABB|CH', 'Swisscom|Swisscom|CH',
    'Lidl|Lidl|DE', 'Aldi|ALDI|DE', 'Decathlon|Decathlon|FR', 'Carrefour|Carrefour|FR', 'Auchan|Auchan|FR', 'Primark|Primark|IE',
    'Inditex|Inditex|ES', 'Mango|Mango|ES', 'Telefonica|Telefónica|ES', 'Santander|Santander|ES', 'BBVA|BBVA|ES', 'Iberdrola|Iberdrola|ES',
    'Vodafone|Vodafone|GB', 'BT|BT Group|GB', 'Sky|Sky|GB', 'Tesco|Tesco|GB', 'Sainsburys|Sainsbury’s|GB', 'Ocado|Ocado|GB', 'ASOS|ASOS|GB',
    'Deliveroo|Deliveroo|GB', 'JustEatTakeaway|Just Eat Takeaway.com|NL', 'Takeaway|Just Eat Takeaway.com|NL', 'Booking|Booking.com|NL',
    'Expedia|Expedia|US', 'Uber|Uber|US', 'Lyft|Lyft|US', 'Airbnb|Airbnb|US', 'Netflix|Netflix|US', 'Twitter|Twitter|US', 'Pinterest|Pinterest|US',
    'Eventbrite|Eventbrite|US', 'Yelp|Yelp|US', 'Groupon|Groupon|US', 'Zillow|Zillow|US', 'Redfin|Redfin|US', 'Wayfair|Wayfair|US',
    'Chewy|Chewy|US', 'Peloton|Peloton|US', 'Sephora|Sephora|FR', 'Ulta|Ulta Beauty|US', 'Gap|Gap Inc.|US', 'Starbucks|Starbucks|US',
    'Marriott|Marriott|US', 'Hyatt|Hyatt|US', 'IHG|IHG|GB', 'Radisson|Radisson Hotel Group|BE', 'Kempinski|Kempinski|CH', 'Rotana|Rotana|AE',
    'Jumeirah|Jumeirah|AE', 'Emirates|Emirates Group|AE', 'EtihadAirways|Etihad Airways|AE', 'QatarAirways|Qatar Airways|QA', 'Ooredoo|Ooredoo|QA',
    'STC|stc|SA', 'Aramco|Saudi Aramco|SA', 'SABIC|SABIC|SA', 'NEOM|NEOM|SA', 'RedSeaGlobal|Red Sea Global|SA', 'Almarai|Almarai|SA',
    'Americana|Americana|AE', 'Landmark|Landmark Group|AE', 'Apparel|Apparel Group|AE', 'Azadea|Azadea|LB', 'GMG|GMG|AE', 'Alshaya|Alshaya|KW',
    'Agthia|Agthia|AE', 'ADNOC|ADNOC|AE', 'Mubadala|Mubadala|AE', 'G42|G42|AE', 'e&|e&|AE', 'du|du|AE', 'Careem1|Careem|AE',
    'Wiley|Wiley|US', 'Elsevier|Elsevier|NL', 'RELX|RELX|GB', 'Pearson|Pearson|GB', 'McGrawHill|McGraw Hill|US', 'Coursera|Coursera|US',
    'Nagarro|Nagarro|DE', 'EPAMSystems|EPAM Systems|US', 'Endava|Endava|GB', 'Globant|Globant|AR', 'Luxoft|Luxoft|CH', 'SoftServe|SoftServe|UA',
    'GlobalLogic|GlobalLogic|US', 'Ciklum|Ciklum|GB', 'N-iX|N-iX|UA', 'Intellias|Intellias|UA', 'DataArt|DataArt|US', 'Grid Dynamics|Grid Dynamics|US',
    'GridDynamics|Grid Dynamics|US', 'ThoughtWorks|Thoughtworks|US', 'Valtech|Valtech|FR', 'Netcompany|Netcompany|DK', 'Sii|Sii|PL',
    'Allegro|Allegro|PL', 'CDPROJEKTRED|CD PROJEKT RED|PL', 'Techland|Techland|PL', 'Wargaming|Wargaming|CY', 'Playtika|Playtika|IL',
    'Wix|Wix|IL', 'Wix2|Wix|IL', 'Fiverr|Fiverr|IL', 'monday|monday.com|IL', 'Payoneer|Payoneer|US', 'NICE|NICE|IL', 'Amdocs|Amdocs|US',
    'CheckPoint|Check Point|IL', 'CyberArk|CyberArk|US', 'Teva|Teva|IL', 'Elbit|Elbit Systems|IL', 'Mobileye|Mobileye|IL',
  ],
  recruitee: [
    'bunq|bunq|NL', 'mollie|Mollie|NL', 'messagebird|Bird|NL', 'lightyear|Lightyear|GB', 'tiqets|Tiqets|NL', 'fastned|Fastned|NL',
    'bitvavo|Bitvavo|NL', 'backbase|Backbase|NL', 'mobiquity|Mobiquity|NL', 'vandebron|Vandebron|NL', 'swapfiets|Swapfiets|NL',
    'tomtom|TomTom|NL', 'wetransfer|WeTransfer|NL', 'studocu|Studocu|NL', 'eneco|Eneco|NL', 'greenchoice|Greenchoice|NL', 'lepaya|Lepaya|NL',
    'otrium|Otrium|NL', 'sendcloud|Sendcloud|NL', 'channable|Channable|NL', 'payvision|Payvision|NL', 'picnic|Picnic|NL', 'catawiki|Catawiki|NL',
    'coolblue|Coolblue|NL', 'bol|bol|NL', 'takeaway|Just Eat Takeaway.com|NL', 'mews|Mews|CZ', 'productboard|Productboard|CZ',
    'appical|Appical|NL', 'recruitee|Recruitee|NL', 'tellent|Tellent|NL', 'docplanner|Docplanner|PL', 'booksy|Booksy|PL', 'packhelp|Packhelp|PL',
    'livechat|LiveChat|PL', 'brand24|Brand24|PL', 'netguru|Netguru|PL', '10clouds|10Clouds|PL', 'stxnext|STX Next|PL', 'spyrosoft|Spyrosoft|PL',
    'deviniti|Deviniti|PL', 'nordsecurity|Nord Security|LT', 'omnisend|Omnisend|LT', 'hostinger|Hostinger|LT', 'tesonet|Tesonet|LT',
    'surfshark|Surfshark|LT', 'paysera|Paysera|LT', 'teltonika|Teltonika|LT', 'kilohealth|Kilo Health|LT', 'eneba|Eneba|LT', 'trafi|Trafi|LT',
    'oxylabs|Oxylabs|LT', 'storyblok|Storyblok|AT', 'gostudent|GoStudent|AT', 'taxdoo|Taxdoo|DE', 'zageno|ZAGENO|DE', 'amboss|AMBOSS|DE',
    'billie|Billie|DE', 'mondu|Mondu|DE', 'finom|Finom|NL', 'penta|Penta|DE', 'kontist|Kontist|DE', 'vivid|Vivid Money|DE', 'nuri|Nuri|DE',
    'tomorrow|Tomorrow Bank|DE', 'ruuky|Ruuky|DE', 'zolar|Zolar|DE', 'sunfire|Sunfire|DE', 'lilium|Lilium|DE', 'volocopter|Volocopter|DE',
    'isaraerospace|Isar Aerospace|DE', 'planetafoods|Planet A Foods|DE', 'formo|Formo|DE', 'infarm|Infarm|DE', 'knuspr|Knuspr|DE',
    'ecosia|Ecosia|DE', 'blinkist|Blinkist|DE', 'babbel|Babbel|DE', 'komoot|komoot|DE', 'adjust|Adjust|DE', 'freeletics|Freeletics|DE',
    'egym|EGYM|DE', 'tado|tado°|DE', 'clark|CLARK|DE', 'friday|FRIDAY|DE', 'finanzguru|Finanzguru|DE', 'smava|smava|DE', 'getsafe|Getsafe|DE',
    'ottonova|ottonova|DE', 'avimedical|Avi Medical|DE', 'kry|Kry|SE', 'vivy|Vivy|DE', 'adahealth|Ada Health|DE', 'caracare|Cara Care|DE',
    'selfapy|Selfapy|DE', 'hellobetter|HelloBetter|DE', 'mindable|mindable|DE', 'thermondo|Thermondo|DE', 'ecoligo|ecoligo|DE', 'cleanhub|CleanHub|DE',
    'plana|Plan A|DE', 'bettermarks|bettermarks|DE', 'simplesurance|simplesurance|DE', 'wundertax|Wundertax|DE', 'grover|Grover|DE',
    'airup|air up|DE', 'yfood|yfood|DE', 'holy|HOLY|DE', 'nu-company|nu company|DE', 'mymuesli|mymuesli|DE', 'flaschenpost|flaschenpost|DE',
    'everphone|everphone|DE', 'rebuy|reBuy|DE', 'shopware|Shopware|DE', 'plentymarkets|plentymarkets|DE', 'billomat|Billomat|DE',
    'sevdesk|sevDesk|DE', 'lexoffice|lexoffice|DE', 'candis|Candis|DE', 'pliant|Pliant|DE', 'qonto|Qonto|FR', 'alan|Alan|FR', 'swile|Swile|FR',
    'lydia|Lydia|FR', 'malt|Malt|FR', 'side|Side|FR', 'welcometothejungle|Welcome to the Jungle|FR', 'jobteaser|JobTeaser|FR',
    'openclassrooms|OpenClassrooms|FR', 'lunchr|Lunchr|FR', 'frichti|Frichti|FR', 'cajoo|Cajoo|FR', 'luko|Luko|FR', 'lemlist|lemlist|FR',
    'pricemoov|Pricemoov|FR', 'hivebrite|Hivebrite|FR', 'yousign|Yousign|FR', 'libeo|Libeo|FR', 'factorial|Factorial|ES', 'holded|Holded|ES',
    'cobee|Cobee|ES', 'bipi|Bipi|ES', 'flexidao|FlexiDAO|ES', 'clicars|Clicars|ES', 'housfy|Housfy|ES', 'badi|Badi|ES', 'lingokids|Lingokids|ES',
    'civitatis|Civitatis|ES', 'scalapay|Scalapay|IT', 'casavo|Casavo|IT', 'yoox|YOOX|IT', 'satispay|Satispay|IT', 'aircall|Aircall|FR',
    'pipedrive|Pipedrive|US', 'veriff|Veriff|EE', 'glia|Glia|US', 'starship|Starship Technologies|US', 'skeleton|Skeleton Technologies|EE',
    'cleveron|Cleveron|EE', 'monese|Monese|GB', 'kevin|kevin.|LT', 'printful|Printful|LV', 'printify|Printify|LV', 'airbaltic|airBaltic|LV',
  ],
  personio: [
    'personio|Personio|DE', 'egym|EGYM|DE', 'tado|tado°|DE', 'freeletics|Freeletics|DE', 'komoot|komoot|DE', 'blinkist|Blinkist|DE',
    'adjust|Adjust|DE', 'ecosia|Ecosia|DE', 'planetly|Planetly|DE', 'plana|Plan A|DE', 'cleanhub|CleanHub|DE', 'mytheresa|Mytheresa|DE',
    'aboutyou|ABOUT YOU|DE', 'westwing|Westwing|DE', 'statista|Statista|DE', 'raisin|Raisin|DE', 'solaris|Solaris|DE', 'wefox|wefox|DE',
    'clark|CLARK|DE', 'friday|FRIDAY|DE', 'finanzguru|Finanzguru|DE', 'smava|smava|DE', 'idealo|idealo|DE', 'kununu|kununu|AT', 'jimdo|Jimdo|DE',
    'ionos|IONOS|DE', 'hetzner|Hetzner|DE', 'ottonova|ottonova|DE', 'avimedical|Avi Medical|DE', 'lilium|Lilium|DE', 'volocopter|Volocopter|DE',
    'isaraerospace|Isar Aerospace|DE', 'marvelfusion|Marvel Fusion|DE', 'proximafusion|Proxima Fusion|DE', 'enpal|Enpal|DE', '1komma5grad|1KOMMA5°|DE',
    'zolar|Zolar|DE', 'sunfire|Sunfire|DE', 'thermondo|Thermondo|DE', 'ecoligo|ecoligo|DE', 'tomorrow|Tomorrow Bank|DE', 'toogoodtogo|Too Good To Go|DK',
    'gostudent|GoStudent|AT', 'bitpanda|Bitpanda|AT', 'tier|TIER|DE', 'taxdoo|Taxdoo|DE', 'zageno|ZAGENO|DE', 'moss|Moss|DE', 'pitch|Pitch|DE',
    'amboss|AMBOSS|DE', 'billie|Billie|DE', 'mondu|Mondu|DE', 'finom|Finom|NL', 'penta|Penta|DE', 'kontist|Kontist|DE', 'vivid|Vivid Money|DE',
    'nuri|Nuri|DE', 'flix|Flix|DE', 'omio|Omio|DE', 'hometogo|HomeToGo|DE', 'holidu|Holidu|DE', 'tourlane|Tourlane|DE', 'travelperk|TravelPerk|ES',
    'factorial|Factorial|ES', 'glovo|Glovo|ES', 'wallapop|Wallapop|ES', 'idealista|idealista|ES', 'fever|Fever|ES', 'redpoints|Red Points|ES',
    'seedtag|Seedtag|ES', 'kantox|Kantox|GB', 'holaluz|Holaluz|ES', 'lingokids|Lingokids|ES', 'housfy|Housfy|ES', 'civitatis|Civitatis|ES',
    'celonis|Celonis|DE', 'n26|N26|DE', 'traderepublic|Trade Republic|DE', 'scalablecapital|Scalable Capital|DE', 'taxfix|Taxfix|DE',
    'babbel|Babbel|DE', 'contentful|Contentful|DE', 'getyourguide|GetYourGuide|DE', 'springernature|Springer Nature|DE', 'check24|CHECK24|DE',
    'mobilede|mobile.de|DE', 'autoscout24|AutoScout24|DE', 'immowelt|immowelt|DE', 'stepstone|StepStone|DE', 'newwork|New Work SE|DE',
    'teamviewer|TeamViewer|DE', 'doctolib|Doctolib|FR', 'kry|Kry|SE', 'adahealth|Ada Health|DE', 'caracare|Cara Care|DE', 'selfapy|Selfapy|DE',
    'hellobetter|HelloBetter|DE', 'mindable|mindable|DE', 'grover|Grover|DE', 'airup|air up|DE', 'yfood|yfood|DE', 'holy|HOLY|DE',
    'nucompany|nu company|DE', 'flaschenpost|flaschenpost|DE', 'everphone|everphone|DE', 'rebuy|reBuy|DE', 'shopware|Shopware|DE',
    'plentymarkets|plentymarkets|DE', 'sevdesk|sevDesk|DE', 'candis|Candis|DE', 'pliant|Pliant|DE', 'getsafe|Getsafe|DE', 'simplesurance|simplesurance|DE',
    'wundertax|Wundertax|DE', 'bettermarks|bettermarks|DE', 'sumup|SumUp|GB', 'payone|PAYONE|DE', 'unzer|Unzer|DE', 'mambu|Mambu|DE',
    'sennder|sennder|DE', 'forto|Forto|DE', 'parloa|Parloa|DE', 'langdock|Langdock|DE', 'deepl|DeepL|DE', 'alephalpha|Aleph Alpha|DE',
    'helsing|Helsing|DE', 'quantumsystems|Quantum Systems|DE', 'arxrobotics|ARX Robotics|DE', 'agile-robots|Agile Robots|DE', 'franka|Franka Robotics|DE',
    'neura|NEURA Robotics|DE', 'magazino|Magazino|DE', 'konux|KONUX|DE', 'celus|CELUS|DE', 'nect|Nect|DE', 'idnow|IDnow|DE', 'fernride|FERNRIDE|DE',
    'vay|Vay|DE', 'motorq|Motorq|US', 'carjump|Carjump|DE', 'miles|MILES|DE', 'sharenow|SHARE NOW|DE', 'freenow|FREENOW|DE', 'bolt|Bolt|EE',
    'emma|Emma – The Sleep Company|DE', 'urbansportsclub|Urban Sports Club|DE', 'gymondo|Gymondo|DE', 'lemonaid|Lemonaid|DE', 'einhorn|einhorn|DE',
    'ankerkraut|Ankerkraut|DE', 'koro|KoRo|DE', 'foodspring|foodspring|DE', 'hellofresh|HelloFresh|DE', 'marley-spoon|Marley Spoon|DE',
    'wolt|Wolt|FI', 'pleo|Pleo|DK', 'templafy|Templafy|DK', 'lunar|Lunar|DK', 'dixa|Dixa|DK', 'planday|Planday|DK', 'queueit|Queue-it|DK',
    'storyblok|Storyblok|AT', 'runtastic|Runtastic|AT', 'dynatrace|Dynatrace|AT', 'tractive|Tractive|AT', 'refurbed|refurbed|AT', 'durchblicker|durchblicker|AT',
    'byrd|byrd|AT', 'hokify|hokify|AT', 'prewave|Prewave|AT', 'getid|GetID|AT', 'swisscom|Swisscom|CH', 'scandit|Scandit|CH', 'climeworks|Climeworks|CH',
    'nothing|Nothing|GB', 'yokoy|Yokoy|CH', 'beekeeper|Beekeeper|CH', 'frontify|Frontify|CH', 'nexthink|Nexthink|CH', 'sophia-genetics|SOPHiA GENETICS|CH',
  ],
  breezy: [
    'awesomemotive|Awesome Motive|US', 'clevertech|Clevertech|US', '10up|10up|US', 'humanmade|Human Made|GB',
    'webdevstudios|WebDevStudios|US', 'xwp|XWP|AU', 'rtcamp|rtCamp|IN', 'kinsta|Kinsta|US', 'pantheon|Pantheon|US', 'liquidweb|Liquid Web|US',
    'nexcess|Nexcess|US', 'siteground|SiteGround|BG', 'cloudways|Cloudways|MT', 'turing|Turing|US', 'lemon-io|Lemon.io|US', 'arc|Arc|US',
    'skillcrush|Skillcrush|US', 'codeable|Codeable|US', 'superside|Superside|US', 'designjoy|Designjoy|US', 'penji|Penji|US', 'manypixels|ManyPixels|US',
    'kimp|Kimp|CA', 'flocksy|Flocksy|US', 'proofhub|ProofHub|IN', 'nozbe|Nozbe|PL', 'teamwork|Teamwork.com|IE', 'helpscout|Help Scout|US',
    'groove|Groove|US', 'baremetrics|Baremetrics|US', 'chartmogul|ChartMogul|DE', 'convertkit|Kit|US', 'podia|Podia|US', 'teachable|Teachable|US',
    'thinkific|Thinkific|CA', 'kajabi|Kajabi|US', 'circle|Circle|US', 'mightynetworks|Mighty Networks|US', 'discourse|Discourse|US',
    'transistor|Transistor|US', 'castos|Castos|US', 'simplecast|Simplecast|US', 'buzzsprout|Buzzsprout|US', 'fueled|Fueled|US',
    'freshbooks|FreshBooks|CA', 'theodo|Theodo|FR', 'smartbrief|SmartBrief|US', 'stickermule|Sticker Mule|US', 'x-team|X-Team|AU',
    'aha|Aha!|US', 'doist|Doist|US', 'zapier|Zapier|US', 'buffer|Buffer|US', 'articulate|Articulate|US', 'invision|InVision|US',
    'gunio|Gun.io|US', 'toptal|Toptal|US', 'andela|Andela|US', 'scalablepath|Scalable Path|US', 'bairesdev|BairesDev|US', 'wizeline|Wizeline|US',
    'nearshore|Nearshore Technology|US', 'koombea|Koombea|US', 'trio|Trio|US', 'distillery|Distillery|US', 'gorilla-logic|Gorilla Logic|US',
    'gorillalogic|Gorilla Logic|US', 'encora|Encora|US', 'ensolvers|Ensolvers|AR', 'redbee|redbee|AR', 'leniolabs|Leniolabs|US', 'nimble|Nimble|TH',
    'ptw|PTW|US', 'apex-systems|Apex Systems|US', 'remotebase|RemoteBase|US', 'remotemore|RemoteMore|US', 'hirequotient|HireQuotient|SG',
    'deazy|Deazy|GB', 'hatchworks|HatchWorks|US', 'blue-coding|Blue Coding|US', 'bluecoding|Blue Coding|US', 'azumo|Azumo|US', 'devsu|Devsu|US',
    'sophilabs|sophilabs|UY', 'moove-it|Moove It|US', 'qubika|Qubika|US', 'tryolabs|Tryolabs|UY', 'abstracta|Abstracta|US', 'globant|Globant|AR',
  ],
  // Teamtailor career-site subdomains ({slug}.teamtailor.com; custom domains redirect).
  teamtailor: [
    'career|Teamtailor|SE', 'mentimeter|Mentimeter|SE', 'epidemicsound|Epidemic Sound|SE', 'voi|Voi Technology|SE', 'kry|Kry|SE',
    'einride|Einride|SE', 'budbee|Budbee|SE', 'instabee|Instabee|SE', 'truecaller|Truecaller|SE', 'trustly|Trustly|SE',
    'storytel|Storytel|SE', 'readly|Readly|SE', 'kivra|Kivra|SE', 'hemnet|Hemnet|SE', 'anyfin|Anyfin|SE', 'detectify|Detectify|SE',
    'sanalabs|Sana Labs|SE', 'legora|Legora|SE', 'polestar|Polestar|SE', 'stegra|Stegra|SE', 'h2greensteel|Stegra|SE',
    'apotea|Apotea|SE', 'lyko|Lyko|SE', 'nelly|Nelly|SE', 'bokio|Bokio|SE', 'fortnox|Fortnox|SE', 'sinch|Sinch|SE', 'tobii|Tobii|SE',
    'paradoxinteractive|Paradox Interactive|SE', 'paradox|Paradox Interactive|SE', 'embracer|Embracer Group|SE', 'thunderful|Thunderful|SE',
    'avanza|Avanza|SE', 'nordnet|Nordnet|SE', 'froda|Froda|SE', 'juni|Juni|SE', 'mynt|Mynt|SE', 'karma|Karma|SE', 'oatly|Oatly|SE',
    'babyshop|Babyshop|SE', 'yubico|Yubico|SE', 'bambuser|Bambuser|SE', 'zimpler|Zimpler|SE', 'quinyx|Quinyx|SE', 'tink|Tink|SE',
    'qliro|Qliro|SE', 'northvolt|Northvolt|SE', 'ica|ICA|SE', 'clas-ohlson|Clas Ohlson|SE', 'sats|SATS|NO', 'telness|Telness|SE',
    'depict|Depict|SE', 'tibber|Tibber|NO', 'oda|Oda|NO', 'vipps|Vipps MobilePay|NO', 'airthings|Airthings|NO', 'cognite|Cognite|NO',
    'remarkable|Remarkable Retail', 'gelato|Gelato|NO', 'kahoot|Kahoot!|NO', 'finn|FINN.no|NO', 'schibsted|Schibsted|NO', 'ruter|Ruter|NO',
    'unacast|Unacast|NO', 'boost|Boost.ai|NO', 'kolonial|Oda|NO', 'nordicsemi|Nordic Semiconductor|NO', 'dnb|DNB|NO',
    'framery|Framery|FI', 'smartly|Smartly.io|FI', 'supermetrics|Supermetrics|FI', 'aiven|Aiven|FI', 'oura|Oura|FI', 'swappie|Swappie|FI',
    'yousician|Yousician|FI', 'relex|RELEX Solutions|FI', 'sympa|Sympa|FI', 'wolt|Wolt|FI', 'rovio|Rovio|FI', 'metacore|Metacore|FI',
    'toogoodtogo|Too Good To Go|DK', 'too-good-to-go|Too Good To Go|DK', 'vivino|Vivino|DK', 'templafy|Templafy|DK', 'dixa|Dixa|DK',
    'planday|Planday|DK', 'lunar|Lunar|DK', 'queue-it|Queue-it|DK', 'pandora|Pandora|DK', 'pleo|Pleo|DK', 'trustpilot|Trustpilot|DK',
    'bloomandwild|Bloom & Wild|GB', 'gousto|Gousto|GB', 'huel|Huel|GB', 'moneybox|Moneybox|GB', 'marshmallow|Marshmallow|GB',
    'onfido|Onfido|GB', 'cleo|Cleo|GB', 'tide|Tide|GB', 'bulb|Bulb|GB', 'octopusenergy|Octopus Energy|GB', 'cazoo|Cazoo|GB',
    'mews|Mews|CZ', 'productboard|Productboard|CZ', 'kiwi|Kiwi.com|CZ', 'rohlik|Rohlik|CZ', 'glovo|Glovo|ES', 'cabify|Cabify|ES',
    'factorial|Factorial|ES', 'travelperk|TravelPerk|ES', 'typeform|Typeform|ES', 'wallapop|Wallapop|ES', 'holded|Holded|ES',
    'bitpanda|Bitpanda|AT', 'gostudent|GoStudent|AT', 'raisin|Raisin|DE', 'sennder|sennder|DE', 'flix|Flix|DE', 'tado|tado|DE',
    'getyourguide|GetYourGuide|DE', 'idealo|idealo|DE', 'ecosia|Ecosia|DE', 'doctolib|Doctolib|FR', 'backmarket|Back Market|FR',
    'deezer|Deezer|FR', 'ledger|Ledger|FR', 'payfit|PayFit|FR', 'malt|Malt|FR', 'mirakl|Mirakl|FR', 'swile|Swile|FR',
    'messagebird|Bird|NL', 'bunq|bunq|NL', 'mollie|Mollie|NL', 'picnic|Picnic|NL', 'bol|bol|NL', 'mambu|Mambu|NL',
    'showpad|Showpad|BE', 'collibra|Collibra|BE', 'odoo|Odoo|BE', 'deliverect|Deliverect|BE', 'satispay|Satispay|IT',
    'talkdesk|Talkdesk|PT', 'feedzai|Feedzai|PT', 'sword|Sword Health|PT', 'unbabel|Unbabel|PT', 'remote|Remote|US',
    'linkfire|Linkfire|DK', 'ageras|Ageras|DK', 'heartcore|Heartcore|DK', 'zendesk|Zendesk|US', 'canva|Canva|AU', 'culture-amp|Culture Amp|AU',
  ],
  workday: [
    'nvidia|wd5|NVIDIAExternalCareerSite|NVIDIA|US', 'workday|wd5|Workday|Workday|US', 'salesforce|wd12|External_Career_Site|Salesforce|US',
    'adobe|wd5|external_experienced|Adobe|US', 'intel|wd1|External|Intel|US', 'mastercard|wd1|CorporateCareers|Mastercard|US',
    'paypal|wd1|jobs|PayPal|US', 'accenture|wd103|AccentureCareers|Accenture|IE', 'capitalone|wd12|Capital_One|Capital One|US',
    'pfizer|wd1|PfizerCareers|Pfizer|US', 'walmart|wd5|WalmartExternal|Walmart|US', 'dell|wd1|External|Dell Technologies|US',
    'hp|wd5|ExternalCareerSite|HP|US', 'boeing|wd1|EXTERNAL_CAREERS|Boeing|US', 'target|wd5|targetcareers|Target|US',
    'comcast|wd5|Comcast_Careers|Comcast|US', 'disney|wd5|disneycareer|Disney|US', '3m|wd1|Search|3M|US',
    'blackrock|wd1|BlackRock_Professional|BlackRock|US', 'statestreet|wd1|Global|State Street|US', 'citi|wd5|2|Citi|US',
    'usbank|wd1|US_Bank_Careers|U.S. Bank|US', 'pnc|wd5|External|PNC|US', 'autodesk|wd1|Ext|Autodesk|US', 'broadcom|wd1|External_Career|Broadcom|US',
    'qualcomm|wd5|External|Qualcomm|US', 'amd|wd1|External|AMD|US', 'micron|wd1|External|Micron|US', 'amat|wd1|External|Applied Materials|US',
    'kla|wd1|Search|KLA|US', 'lamresearch|wd1|LAM|Lam Research|US', 'analogdevices|wd1|External|Analog Devices|US',
    'motorolasolutions|wd5|Careers|Motorola Solutions|US', 'rockwellautomation|wd1|External_Rockwell_Automation|Rockwell Automation|US',
    'gevernova|wd5|Vernova_ExternalSite|GE Vernova|US', 'philips|wd3|jobs-and-careers|Philips|NL', 'jnj|wd5|JnJ|Johnson & Johnson|US',
    'msd|wd5|SearchJobs|MSD|US', 'novartis|wd3|Novartis_Careers|Novartis|CH', 'astrazeneca|wd3|Careers|AstraZeneca|GB', 'gsk|wd5|GSKCareers|GSK|GB',
    'sanofi|wd3|SanofiCareers|Sanofi|FR', 'amgen|wd1|Careers|Amgen|US', 'gilead|wd1|gileadcareers|Gilead Sciences|US', 'bms|wd5|BMS|Bristol Myers Squibb|US',
    'medtronic|wd1|MedtronicCareers|Medtronic|IE', 'bostonscientific|wd1|BSCI|Boston Scientific|US', 'stryker|wd1|StrykerCareers|Stryker|US',
    'baxter|wd1|baxter|Baxter|US', 'thermofisher|wd5|ThermoFisherCareers|Thermo Fisher Scientific|US', 'cvshealth|wd1|cvs_health_careers|CVS Health|US',
    'humana|wd5|Humana_External_Career_Site|Humana|US', 'elevancehealth|wd1|ANT|Elevance Health|US', 'pwc|wd3|Global_Experienced_Careers|PwC|GB',
    'nielsen|wd1|nielsen|Nielsen|US', 'spglobal|wd5|SPGI_Careers|S&P Global|US', 'expedia|wd5|search|Expedia Group|US', 'nike|wd1|nke|Nike|US',
    'gap|wd1|GAPINC|Gap Inc.|US', 'cardinalhealth|wd1|EXT|Cardinal Health|US', 'gm|wd5|Careers_GM|General Motors|US',
    'northropgrumman|wd1|Northrop_Grumman_External_Site|Northrop Grumman|US', 'rtx|wd5|REC_RTX_Ext_Gateway|RTX|US', 'equinix|wd1|External|Equinix|US',
    'crowdstrike|wd5|crowdstrikecareers|CrowdStrike|US', 'yahoo|wd5|careers|Yahoo|US', 'sonyglobal|wd1|SonyGlobalCareers|Sony|JP',
    'warnerbros|wd5|global|Warner Bros. Discovery|US', 'netapp|wd1|NetAppCareers|NetApp|US', 'zebra|wd5|Zebra_Careers|Zebra Technologies|US',
    'caterpillar|wd5|CaterpillarCareers|Caterpillar|US', 'chevron|wd5|jobs|Chevron|US', 'shell|wd3|ShellCareers|Shell|GB', 'bp|wd3|bpCareers|bp|GB',
    'unilever|wd3|Unilever_Experienced_Professionals|Unilever|GB', 'kraftheinz|wd1|KraftHeinz_Careers|Kraft Heinz|US', 'mondelez|wd3|External|Mondelēz|US',
    'pepsico|wd1|PepsiCoCareers|PepsiCo|US', 'cocacola|wd1|coca-cola-careers|Coca-Cola|US', 'generalmills|wd5|General_Mills_Careers|General Mills|US',
    'kellanova|wd5|Kellanova_Careers|Kellanova|US', 'hilton|wd1|Hilton|Hilton|US', 'marriott|wd5|Marriott_Careers|Marriott|US',
    'fedex|wd1|FXE-LAC_External_Career_Site|FedEx|US', 'ups|wd5|UPS_Careers|UPS|US', 'delta|wd5|DeltaCareers|Delta Air Lines|US',
    'thomsonreuters|wd5|External_Career_Site|Thomson Reuters|CA', 'rbc|wd3|RBCGLOBAL1|RBC|CA', 'td|wd3|TD_Bank_Careers|TD Bank|CA',
    'scotiabank|wd3|Scotiabank|Scotiabank|CA', 'bmo|wd3|External|BMO|CA', 'manulife|wd3|MFCJH_Jobs|Manulife|CA', 'sunlife|wd3|Experienced-Jobs|Sun Life|CA',
    'standardchartered|wd3|Experienced_Professionals|Standard Chartered|GB', 'hsbc|wd3|external|HSBC|GB', 'barclays|wd3|External_Career_Site_Barclays|Barclays|GB',
    'db|wd3|DBWebsite|Deutsche Bank|DE', 'ubs|wd3|UBS_Experienced_Professionals|UBS|CH', 'zurich|wd3|zurich|Zurich Insurance|CH',
    'swissre|wd3|SwissReCareers|Swiss Re|CH', 'aon|wd5|aon_careers|Aon|GB', 'marshmclennan|wd1|MMC|Marsh McLennan|US', 'wtw|wd1|WTWInsuranceCareers|WTW|GB',
    'grab|wd3|Grab_Careers|Grab|SG', 'dbs|wd3|DBS_Careers|DBS Bank|SG', 'ocbc|wd3|ocbc|OCBC|SG', 'singtel|wd3|Singtel_Careers|Singtel|SG',
    'telstra|wd3|Telstra_Careers|Telstra|AU', 'nab|wd3|NAB_Careers|NAB|AU', 'anz|wd3|ANZ_Careers|ANZ|AU', 'westpac|wd3|Westpac|Westpac|AU',
    'woolworths|wd3|Woolworths_Group|Woolworths Group|AU', 'bhp|wd3|BHP|BHP|AU', 'riotinto|wd3|RioTinto_Careers|Rio Tinto|GB',
    'emiratesnbd|wd3|ENBD|Emirates NBD|AE', 'fab|wd3|FAB_Careers|First Abu Dhabi Bank|AE', 'mashreq|wd3|Mashreq|Mashreq|AE',
    'tamkeen|wd3|External|Tamkeen|BH', 'infosys|wd3|InfosysCareers|Infosys|IN', 'wipro|wd3|Wipro|Wipro|IN', 'hcl|wd3|HCL|HCLTech|IN',
  ],
};

/**
 * Real boards discovered from public job lists (GitHub new-grad/internship lists)
 * and Workable's public job search (numeric account ids). The names here are only
 * hints: they are replaced by the name the ATS reports (see `atsName`).
 */
const DISCOVERED: Partial<Record<Ats, string[]>> = {
  recruitee: ['institutminestelecom|IMT (Institut Mines-Télécom)|FR', 'tether|Tether|SV'],
  lever: [
    'thinkahead|AHEAD|US',
    'provectus|Provectus|US',
    'postera|PostEra|US',
    'esrtreit|Empire State Realty Trust',
    'sonatype|Sonatype',
    'veeva|Veeva Systems',
    'epwealth|EP Wealth Advisors',
    'questanalytics|Quest Analytics',
    'matchgroup|Tinder',
    'zoox|Zoox',
    'futo-org|FUTO',
    'parallelwireless|Parallel Wireless',
    'duetti|Duetti',
    'tahoebio-ai|Tahoe Therapeutics',
    'humble-robotics|Humble Robotics',
    'evr|Elk Valley Resources',
    'emersoncollective|Emerson Collective',
    'virginiagreen|Virginia Green',
    'ekimetrics|Ekimetrics',
    'tri|Toyota Research Institute',
    'pivotal|Pivotal Software',
    'stradaeducation|Strada Education Foundation',
    'cfsenergy|Commonwealth Fusion Systems',
    'saviynt|Saviynt',
    'SimbeRobotics|Simbe Robotics',
    'bosonai|Boson Ai',
    'syntax|Syntax',
    'diamondfoundry|Diamond Foundry',
    'CesiumAstro|CesiumAstro',
    'upscale-ai|Upscale AI',
    'until|UntilLabs',
    'exowatt|Exowatt',
    'gauntlet|Gauntlet Networks',
    'crosscountry-consulting|CrossCountry Consulting',
    'palantir|Palantir',
    'mytos|Mytos',
    'datalabusa|Datalab USA',
    'bis|BIS Safety Software',
    'dodmg|Rambus',
    'solopulseco|Rambus',
    'shopback-2|Rambus',
    'hermeus|Rambus',
    'acronaviation|Rambus',
    'xcimer|Rambus',
    'crestoperations|Rambus',
    'dynamiccatholic|Rambus',
    'multiplylabs|Inversion Space',
    'world-view-enterprises-inc.|Inversion Space',
    'ion|Inversion Space',
    'redhorsecorp|Inversion Space',
    'biointellisense|Inversion Space',
    'anavationllc|Inversion Space',
    'genovatech|Inversion Space',
    'steerbridge|Inversion Space',
    'galatea-associates|Inversion Space',
    'hive|Inversion Space',
    'significanceinc|Inversion Space',
    'runlaminar|Inversion Space',
    'ModernIntelligence|Inversion Space',
    'persona|persona',
    'fluence|fluence',
    'immuta|immuta',
    'goforward|goforward',
    'kensho|kensho',
    'wolve|wolve',
    'voleon|voleon',
    'webfx|webfx',
    'verkada|verkada',
    'kikoff|kikoff',
    'StubHubHoldings|StubHubHoldings',
    'x1creditcard|x1creditcard',
  ],
  smartrecruiters: [
    'Intuitive|Intuitive Surgical',
    'Veolia|Veolia',
    'WesternDigital|Western Digital',
    'WellmarkInc|Wellmark',
    'BoschGroup|Robert Bosch Venture Capital',
    'RedBull|Red Bull',
    'TheWonderfulCompany|The Wonderful Company',
    'AbbVie|AbbVie',
    'SOCOTECUKIreland|SOCOTEC UK & Ireland',
    'Klick1|Klick',
    'WabashValleyPowerAlliance|Wabash Valley Power Alliance',
    'Resultant|Resultant',
    'LinkedIn3|LinkedIn',
    'RenesasElectronics|Renesas Electronics',
    'LLNL|Lawrence Livermore National Laboratory (LLNL)',
    'Acumatica|Acumatica',
    'AJBell1|AJ Bell',
    'PAConsulting|PA Consulting',
    'Wabtec|Wabtec',
    'CityofPhiladelphia|City of Philadelphia',
    'Mirantis|Mirantis',
    'NextCenturyCorporation|CACI',
    'MarlabsInc1|Marlabs',
    '9to9SoftwareSolutionsLLC|9to9 Software Solutions',
    'SmarterAgent|Smarter Agent',
    'SopraSteria1|Sopra Steria',
    'InfiniteQuant|Rambus',
    'SBTGlobalInc|Inversion Space',
    'SibyllineLtd|Inversion Space',
    'Interco|Inversion Space',
    'AristaNetworks|Inversion Space',
    'NemetschekSE2|Inversion Space',
    'Cricut|Inversion Space',
    'M3USA|Inversion Space',
    'CRB|Inversion Space',
  ],
  breezy: [
    'ninjaholdings|NinjaHoldings',
    'forge-nano|Forge Nano',
    'nationsbenefits|NationsBenefits',
    'otto-engineering-inc|Rambus',
    'beli|Rambus',
    'bitdeer|Inversion Space',
    'vagaro|Inversion Space',
    'logan-a-c-heat-services-b29ac6f9712d|Inversion Space',
    'nexxis-solutions|Inversion Space',
    'percival-engineering|Inversion Space',
    'nucleusteq|Inversion Space',
  ],
  ashby: [
    'handshake|Handshake',
    'cobot|Collaborative Robotics',
    'silnahealth.com|Silna Health',
    'shield|Shield AI',
    'airspace-intelligence.com|Air Space Intelligence',
    'skydio|Skydio',
    'winklevosscapital|Winklevoss Capital',
    'goaly|Goaly',
    'american-housing|The American Housing Corporation',
    'parspec|Parspec',
    'starfish-space-inc|Starfish Space',
    'rivianvw.tech|Rivian and Volkswagen Group Technologies',
    'standinsurance|Stand Insurance',
    'netic|Netic',
    'apex-technology-inc|Apex',
    'illumio|Illumio',
    'first-resonance|First Resonance',
    'benchling|Benchling',
    'trainline|Trainline',
    'reliable-robotics|Reliable Robotics',
    'vital-lyfe|Vital Lyfe',
    'regent|REGENT',
    'notion|Notion',
    'telus-digital|TELUS Digital',
    'steel|Steel',
    'integrate|Integrate',
    'snowflake|Snowflake',
    'niantic-spatial|Niantic Spatial',
    'hud|HUD',
    'terranova|Terranova',
    'basecamp-research|Basecamp Research',
    'bayesianhealth|Bayesian Health',
    'philolabs|Philo Labs',
    'Preference-Model|Preference Model',
    'wayve|Wayve',
    'georgian|Georgian Partners Growth',
    'crusoe|Crusoe',
    'basis-research|Basis Research Institute',
    'nexus-cognitive|Nexus Cognitive Technologies',
    'horizon3ai|Horizon3.ai',
    'scout-ai|Scout AI',
    'metamorphic|Metamorphic',
    'teza-technologies|Teza Technologies',
    'etched|Etched',
    'cerebras|Cerebras',
    'austinsensing|Austin Sensing Company',
    'sygaldry-technologies|Sygaldry Technologies',
    'rivet|Rivet Industries',
    'metalenz|Metalenz',
    'astro-mechanica|Astro Mechanica',
    'rescale|Rescale',
    'kira|Kira Learning',
    'angi|Angi',
    'graymatter-robotics|GrayMatter Robotics',
    'mossrobotics|Moss',
    'keyrock|Keyrock',
    'sunday|Sunday Robotics',
    'designrulesco|The Design Rules Company',
    'amplitude|Amplitude',
    'kaluza|Kaluza',
    'agentdynamics|AgentDynamics',
    'parallel|Parallel Web Systems',
    'webai|WebAI',
    'secureframe|Secureframe',
    'ande|Ande',
    'sierra|Sierra',
    'quora|Quora',
    'aurelian|Aurelian',
    'chalk|Chalk',
    'spruceid|SpruceID',
    'parasail|Parasail',
    'fellowai|Fellow',
    'swarmaero|Swarm Aero',
    'qumulo|Qumulo',
    'meow|Meow',
    'jampack-ai|Jampack AI',
    'hyphenate|Hyphenate',
    'koahlabs|Koah',
    'bagsfm|Bags',
    'nooks|Nooks',
    'bridger|Bridger',
    'stradahq|Strada',
    'faros-ai|Faros AI',
    'pylon-labs|Pylon',
    'cylake-inc|Cylake',
    'julius|Julius AI',
    'remarcable-inc|Remarcable',
    'netholabs|Netholabs',
    'relling|Relling',
    'backbone|Backbone Systems',
    'xterra ai|Xterra AI',
    'old-mission-capital|Old Mission',
    'icon|Icon',
    'ramp|Rambus',
    'atalanta|Rambus',
    'hypercubic|Rambus',
    'base-power|Rambus',
    'cowboyspace|Rambus',
    'coderabbit|Rambus',
    'Blacksmith|Rambus',
    'contoro|Rambus',
    'Talos-Trading|Rambus',
    'subtotal|Rambus',
    'resurgent-industries|Rambus',
    'tracelabs|Rambus',
    'rhoda-ai|Rambus',
    'heron-power|Rambus',
    'semgrep|Rambus',
    'range|Rambus',
    'reflect-orbital|Rambus',
    'conductorai|Rambus',
    'bedrock-robotics|Rambus',
    'gecko-robotics|Rambus',
    'rilla|Rambus',
    'cyvl|Rambus',
    'saronic|Rambus',
    'the-exploration-company|Rambus',
    'hadrian-automation|Rambus',
    'exa|Rambus',
    'Kognitos|Rambus',
    'n1|Rambus',
    'phoebe-work|Rambus',
    'anrok|Inversion Space',
    'machinacognita|Inversion Space',
    'cognition|Inversion Space',
    'cocodelivery|Inversion Space',
    'finni-health|Inversion Space',
    'inductive-automation-llc|Inversion Space',
    'starbridge|Inversion Space',
    'applied|Inversion Space',
    'humanoid|Inversion Space',
    'northwoodspace|Inversion Space',
    'madhive|Inversion Space',
    'aurora-operations-inc|Inversion Space',
    'anysignal|Inversion Space',
    'valinor|Inversion Space',
    'build-ai|Inversion Space',
    'Solace|Inversion Space',
  ],
  workable: [
    'stride-health-1|Stride Health',
    'polaron|Polaron',
    'getellipsis|Ellipsis',
    'infleqtion|Infleqtion',
    'coldquanta|Infleqtion',
    'frazer-nash-15|Frazer-Nash Consultancy',
    'javelin-global-commodities|Javelin Global Commodities',
    'thorlabs|Thorlabs',
    'scout-clean-energy|Scout Clean Energy',
    'datavisor-jobs|DataVisor',
    'rokt|Rokt',
    'raveaerospace|RAVE Aerospace',
    'falcomm|Falcomm',
    'validus-risk-management|Validus Risk Management',
    'serko-ltd|Serko',
    'bask-health-1|Bask Health',
    'multimediallc|Multi Media',
    'prosync|Prosync',
    'eqltech|EQL Tech',
    'arondite|Arondite',
    'node|Node.Digital',
    'prolucid-technologies|Prolucid Technologies',
    'persimmons-ai|Persimmons.ai',
    'geoprobe|Rambus',
    'pacific-defense|Rambus',
    'sophinea|Rambus',
    'ace-it-careers-1|Inversion Space',
    'j-mack|Inversion Space',
    'stitch-consulting-services-inc|Inversion Space',
    'hirehawk|Inversion Space',
    'unitedplacementgroup|Inversion Space',
    'monarch-quantum|Inversion Space',
    'raydar|Inversion Space',
    'xm-start|Inversion Space',
    'credence|Inversion Space',
    'rockstar-3|Inversion Space',
    'flexcompute|Inversion Space',
    'trexquant|Inversion Space',
    'ajaia|Inversion Space',
    'sigmadefense|Inversion Space',
    'fssi|Inversion Space',
    'avalore|Inversion Space',
    'anatomage|Inversion Space',
    'oceancomm|Inversion Space',
    '662457|Intertek',
    '641826|payabl.',
    '548089|Hilo By Aktiia',
    '706966|Simply TV',
    '749012|Vaes Consultancy',
    '724125|Nixtla',
    '707426|Carazo Enterprise SL',
    '676304|FP Markets',
    '564195|Pepperstone',
    '575943|Aegeo Spas',
    '611715|Utopia',
    '702099|Crystalia Glass',
    '703329|GoMining',
    '554738|Intetics',
    '527387|Quandela',
    '699680|Excelya',
    '335117|Searoutes',
    '495749|Winthrop Technologies',
    '640274|Valsoft Corporation',
    '732194|Risco Group',
    '655051|Runware',
    '454850|CoverGo',
    '690311|Tatu City',
    '734918|AJAIA',
    '622549|Pavago',
    '583340|RateHawk',
    '652241|Stranger Soccer',
    '22066|Optasia',
    '746890|Poet Technologies',
    '732683|Cyber Security Agency of Singapore (CSA)',
    '92373|EMW, Inc.',
    '742981|Rotana Hotels',
    '712036|HanmiGlobal Saudi',
    '626603|Teleport',
    '733253|Botsync',
    '732685|Ministry of Digital Development and Information (MDDI)',
    '528264|Sleek',
    '147352|Xtremax Pte. Ltd.',
    '239938|Keywords Studios',
    '10035|LawnStarter',
    '105485|SupportYourApp',
    '187015|Costa Navarino',
    '636934|ALUMIL',
    '600102|NIKI Digital Engineering',
    '515079|MarBella Collection',
    '492828|Uni Systems',
    '590633|Interpath Advisory',
    '631338|3E',
    '726981|Orascom Development Egypt',
    '591144|ZainTECH',
    '445265|Dubizzle MENA',
    '621229|The Investigo Group',
    '698548|CEL - Critical Power',
    '731805|Designer Group',
    '729216|Kinisla',
    '496284|Creative Chaos',
    '717129|Matar Al Baqmi Holding Company',
    '461309|JazzWorld',
    '686088|Bush & Bush Law Group',
    '724525|Thrive',
    '573718|Blew & Associates, P.A.',
    '701296|Clearsite Industrial Services',
    '634560|Envirogen',
    '8664|Cresilon, Inc.',
    '663803|Qiddiya Investment Company',
    '596464|CCDS',
    '726809|Atheer ACT',
    '366889|Alexander Dennis',
    '253105|DOF',
    '617860|Minerva Defence',
    '652604|Mythwright',
    '575973|Tomax Think Academy',
    '378737|Nuvei',
    '656406|REAL DEV INC',
    '593015|Rayzone Group',
    '724483|Matific',
    '135873|ProgressSoft',
    '363118|Unit8 SA',
    '706128|Durham Community Health Centre',
    '631048|AltaLink',
    '389465|Prime',
    '308212|Journey Beyond',
    '727303|EatClub',
    '609026|TMGM',
    '655460|CreditorWatch',
    '76493|Mathspace',
    '649095|Kaizen Asset Management Services',
    '620528|Emirates Investment Authority',
    '612443|BlackStone eIT',
    '720524|PMK International Consult LLC',
    '625309|EnerMech',
    '683633|Gruppo Orsero',
    '634779|Titanom Group',
    '272926|Activate Interactive Pte Ltd',
    '696540|YouTrip',
    '577862|Storyteq',
    '538378|Regatta',
    '680779|MSL Engineering',
    '667787|HERO Software GmbH',
    '592252|Sécheron Hasler Group',
    '706978|Anglo-Eastern Ship Management',
    '627067|Hyde Park Developments',
    '647128|AI Acquisition',
    '667805|Destinus',
    '610263|Deployteq',
    '620198|Colibrix One',
    '427937|Omilia',
    '353318|Hadley Designs',
    '742531|BETBY',
    '240465|Arpu Telecommunication Services',
    '193690|Stack Builders',
    '621396|Prosci',
    '519133|Client Accelerators',
    '584933|Kiewit Mexico',
    '661829|moomoo',
    '624619|Assurity Trusted Solutions',
    '730043|Jolera',
    '618578|Libertex Europe',
    '599313|Solplanet',
    '578377|Deblock',
    '595347|Oversee',
    '5048|EUROPEAN DYNAMICS',
    '465527|GXA',
    '733236|Genesis Analytics',
    '562664|SAP Fioneer',
    '723140|iSupport Worldwide',
    '723200|Intrepid Asia',
    '723481|GoTyme PH (Philippines)',
    '510488|Intuition Machines, Inc.',
    '586656|Angkas',
    '587841|Logifuture',
    '376407|Garmin Cluj',
    '99507|REEDS Jewelers',
    '464233|Milani Cosmetics',
    '484039|Liberty Mutual Canada',
    '711564|AppGate Cybersecurity, Inc.',
    '604648|LaBella Associates',
    '684923|HelloGov AI',
    '623984|Aretum',
    '737980|Lanes Group',
  ],
};

/* ------------------------------------------------------------------ */
/* Checks: HTTP 200 + >= 1 job                                         */
/* ------------------------------------------------------------------ */

interface CheckResult {
  ok: boolean;
  jobs: number;
  name?: string | null;
  region?: string;
  large?: boolean;
  error?: string;
}

async function get(url: string, init: RequestInit = {}): Promise<{ status: number; text: string }> {
  const res = await fetch(url, {
    ...init,
    headers: { 'user-agent': UA, accept: 'application/json, text/xml, */*', ...(init.headers ?? {}) },
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
  });
  return { status: res.status, text: res.status === 200 ? await res.text() : '' };
}

async function checkBoard(ats: Ats, slug: string): Promise<CheckResult> {
  const enc = encodeURIComponent(slug);
  switch (ats) {
    case 'greenhouse': {
      const r = await get(`https://boards-api.greenhouse.io/v1/boards/${enc}/jobs`);
      if (r.status !== 200) return { ok: false, jobs: 0, error: `HTTP ${r.status}` };
      const d = JSON.parse(r.text) as { jobs?: { company_name?: string }[] };
      const n = d.jobs?.length ?? 0;
      return { ok: n > 0, jobs: n, name: d.jobs?.[0]?.company_name ?? null, large: n > 1000 };
    }
    case 'lever': {
      for (const [host, region] of [['api.lever.co', undefined], ['api.eu.lever.co', 'eu']] as const) {
        const r = await get(`https://${host}/v0/postings/${enc}?mode=json&limit=1`);
        if (r.status === 404) continue;
        if (r.status !== 200) return { ok: false, jobs: 0, error: `HTTP ${r.status}` };
        const n = (JSON.parse(r.text) as unknown[]).length;
        return { ok: n > 0, jobs: n, region };
      }
      return { ok: false, jobs: 0, error: 'HTTP 404' };
    }
    case 'ashby': {
      const r = await get(`https://api.ashbyhq.com/posting-api/job-board/${enc}`);
      if (r.status !== 200) return { ok: false, jobs: 0, error: `HTTP ${r.status}` };
      const d = JSON.parse(r.text) as { jobs?: { isListed?: boolean }[] };
      const n = (d.jobs ?? []).filter((j) => j.isListed !== false).length;
      return { ok: n > 0, jobs: n };
    }
    case 'workable': {
      const r = await get(`https://apply.workable.com/api/v1/widget/accounts/${enc}`);
      if (r.status !== 200) return { ok: false, jobs: 0, error: `HTTP ${r.status}` };
      const d = JSON.parse(r.text) as { name?: string; jobs?: unknown[] };
      const n = d.jobs?.length ?? 0;
      return { ok: n > 0, jobs: n, name: d.name ?? null };
    }
    case 'smartrecruiters': {
      const r = await get(`https://api.smartrecruiters.com/v1/companies/${enc}/postings?limit=1`);
      if (r.status !== 200) return { ok: false, jobs: 0, error: `HTTP ${r.status}` };
      const d = JSON.parse(r.text) as { totalFound?: number; content?: { company?: { name?: string } }[] };
      const n = d.totalFound ?? 0;
      return { ok: n > 0, jobs: n, name: d.content?.[0]?.company?.name ?? null };
    }
    case 'recruitee': {
      const r = await get(`https://${enc}.recruitee.com/api/offers/`);
      if (r.status !== 200) return { ok: false, jobs: 0, error: `HTTP ${r.status}` };
      const d = JSON.parse(r.text) as { offers?: { company_name?: string; status?: string }[] };
      const n = (d.offers ?? []).filter((o) => !o.status || o.status === 'published').length;
      return { ok: n > 0, jobs: n, name: d.offers?.[0]?.company_name ?? null };
    }
    case 'personio': {
      const r = await get(`https://${enc}.jobs.personio.de/xml?language=en`);
      if (r.status !== 200) return { ok: false, jobs: 0, error: `HTTP ${r.status}` };
      const n = (r.text.match(/<position>/g) ?? []).length;
      return { ok: n > 0, jobs: n };
    }
    case 'breezy': {
      const r = await get(`https://${enc}.breezy.hr/json`);
      if (r.status !== 200) return { ok: false, jobs: 0, error: `HTTP ${r.status}` };
      let d: { company?: { name?: string } }[];
      try {
        d = JSON.parse(r.text);
      } catch {
        return { ok: false, jobs: 0, error: 'not JSON' };
      }
      const n = Array.isArray(d) ? d.length : 0;
      return { ok: n > 0, jobs: n, name: Array.isArray(d) ? (d[0]?.company?.name ?? null) : null };
    }
    case 'teamtailor': {
      const r = await get(`https://${enc}.teamtailor.com/jobs.json`);
      if (r.status !== 200) return { ok: false, jobs: 0, error: `HTTP ${r.status}` };
      let d: { title?: string; items?: unknown[] };
      try {
        d = JSON.parse(r.text);
      } catch {
        return { ok: false, jobs: 0, error: 'not JSON' };
      }
      const n = Array.isArray(d.items) ? d.items.length : 0;
      return { ok: n > 0, jobs: n, name: d.title ?? null };
    }
    case 'workday': {
      const [tenant, wd, site] = slug.split('|');
      const r = await get(`https://${tenant}.${wd}.myworkdayjobs.com/wday/cxs/${tenant}/${site}/jobs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ appliedFacets: {}, limit: 1, offset: 0, searchText: '' }),
      });
      if (r.status !== 200) return { ok: false, jobs: 0, error: `HTTP ${r.status}` };
      const d = JSON.parse(r.text) as { total?: number; jobPostings?: unknown[] };
      const n = d.total ?? d.jobPostings?.length ?? 0;
      return { ok: n > 0 || (d.jobPostings?.length ?? 0) > 0, jobs: n };
    }
  }
}

/**
 * Company name as shown by the ATS on the hosted board page (Lever and Ashby
 * have no name in their posting APIs). Null when it cannot be read.
 */
async function atsName(ats: Ats, slug: string, region?: string): Promise<string | null> {
  const enc = encodeURIComponent(slug);
  if (ats === 'lever') {
    const r = await get(`https://jobs.${region === 'eu' ? 'eu.' : ''}lever.co/${enc}`, { headers: { accept: 'text/html' } });
    const m = r.text.match(/<title>([^<]{1,160})<\/title>/i);
    return m ? decodeHtml(m[1]).trim() || null : null;
  }
  if (ats === 'ashby') {
    const r = await get(`https://jobs.ashbyhq.com/${enc}`, { headers: { accept: 'text/html' } });
    const m = r.text.match(/"organization":\{"organizationId":"[^"]*","name":"((?:[^"\\]|\\.){1,160})"/);
    if (!m) return null;
    try {
      return (JSON.parse(`"${m[1]}"`) as string).trim() || null;
    } catch {
      return null;
    }
  }
  return null;
}

/** "world-view-enterprises-inc." → "World View Enterprises Inc." (last-resort display name). */
function prettySlug(slug: string): string {
  return slug
    .split('|')[0]
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Boards that must never be listed:
 *  - breezy "breezy": Breezy's own trial board with fake postings ("MS Breezy Trial", "Employee #12" in "Chaos, FL");
 *  - workable "734918": numeric id of the same account as "ajaia" (would list every job twice).
 */
const EXCLUDE: Partial<Record<Ats, string[]>> = {
  breezy: ['breezy'],
  workable: ['734918'],
};

/**
 * Boards run by staffing / recruitment agencies, identified from the company's own
 * board description (they post vacancies on behalf of clients).
 */
const AGENCIES: Partial<Record<Ats, string[]>> = {
  workable: [
    'ace-it-careers-1', // "a dedicated recruitment and training firm"
    'hirehawk', // "we connect exceptional talent with leading companies"
    'unitedplacementgroup', // "connects employees with employers to meet staffing needs"
    '622549', // Pavago: "a distinguished international recruitment agency"
    '749012', // Vaes Consultancy: "international recruitment, marketing and business consultancy"
  ],
};

/* ------------------------------------------------------------------ */
/* Runner                                                              */
/* ------------------------------------------------------------------ */

const CONCURRENCY: Record<Ats, number> = {
  greenhouse: 4, lever: 4, ashby: 4, workable: 3, smartrecruiters: 4, recruitee: 6, personio: 6, breezy: 6, teamtailor: 6, workday: 6,
};

interface Candidate {
  slug: string;
  name: string | null;
  hq?: string;
  /** Curated name (CANDIDATES) — kept as the display name. */
  trusted: boolean;
}

function parseCandidate(ats: Ats, line: string, trusted: boolean): Candidate {
  const parts = line.split('|');
  if (ats === 'workday') return { slug: parts.slice(0, 3).join('|'), name: parts[3] || null, hq: parts[4], trusted };
  return { slug: parts[0], name: parts[1] || null, hq: parts[2], trusted };
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

interface RunOptions {
  dry: boolean;
  /** Re-verify only the boards already in the JSON file. */
  onlyExisting: boolean;
  /** Lower-cased slugs to (re)check; empty = all. Boards not checked are kept unchanged. */
  only: Set<string>;
}

async function checkWithRetry(ats: Ats, slug: string): Promise<CheckResult> {
  try {
    return await checkBoard(ats, slug);
  } catch {
    // One retry after a short pause for timeouts / network blips (never for HTTP errors).
    await new Promise((r) => setTimeout(r, 1500));
    return checkBoard(ats, slug);
  }
}

async function verifyAts(ats: Ats, opts: RunOptions) {
  const { dry, onlyExisting, only } = opts;
  const file = path.join(DATA_DIR, `${ats}.json`);
  const existing: Entry[] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  const bySlug = new Map<string, Candidate>();
  const add = (c: Candidate) => {
    const key = c.slug.toLowerCase();
    const prev = bySlug.get(key);
    if (!prev) bySlug.set(key, c);
    else if (!prev.hq && c.hq) prev.hq = c.hq;
  };
  // Curated first (trusted names), then the current list and discoveries (names re-resolved).
  for (const l of CANDIDATES[ats]) add(parseCandidate(ats, l, true));
  for (const e of existing) add({ slug: e.slug, name: null, hq: e.hq, trusted: false });
  for (const l of DISCOVERED[ats] ?? []) add(parseCandidate(ats, l, false));
  const existingSlugs = new Set(existing.map((e) => e.slug.toLowerCase()));
  const excluded = new Set((EXCLUDE[ats] ?? []).map((x) => x.toLowerCase()));
  const agencies = new Set((AGENCIES[ats] ?? []).map((x) => x.toLowerCase()));
  const candidates = [...bySlug.values()].filter((c) => {
    const key = c.slug.toLowerCase();
    return !excluded.has(key) && (!onlyExisting || existingSlugs.has(key)) && (only.size === 0 || only.has(key));
  });
  const checked = new Set(candidates.map((c) => c.slug.toLowerCase()));
  const started = Date.now();
  const results = await pool(candidates, CONCURRENCY[ats], async (c) => {
    try {
      const r = await checkWithRetry(ats, c.slug);
      if (r.ok && !(c.trusted && c.name) && !r.name) r.name = await atsName(ats, c.slug, r.region).catch(() => null);
      return { c, r };
    } catch (e) {
      return { c, r: { ok: false, jobs: 0, error: e instanceof Error ? e.message : String(e) } as CheckResult };
    }
  });
  // Boards outside this run's selection (--only) are carried over unchanged.
  const verified: Entry[] = existing.filter((e) => !checked.has(e.slug.toLowerCase()) && !excluded.has(e.slug.toLowerCase()));
  const carried = verified.length;
  const seenNames = new Set<string>(verified.map((e) => `${e.name.toLowerCase()}|${e.slug.toLowerCase()}`));
  for (const { c, r } of results) {
    if (!r.ok) continue;
    // Curated brand name, else the name the ATS reports, else one derived from the slug.
    const name = (c.trusted && c.name ? c.name : r.name?.trim()) || prettySlug(c.slug);
    const key = `${name.toLowerCase()}|${c.slug.toLowerCase()}`;
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    verified.push({
      slug: c.slug,
      name,
      ...(c.hq ? { hq: c.hq } : {}),
      verifiedAt: TODAY,
      ...(r.region ? { region: r.region } : {}),
      ...(r.large ? { large: true } : {}),
      ...(agencies.has(c.slug.toLowerCase()) ? { agency: true } : {}),
    });
  }
  verified.sort((a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug));
  const failed = results.filter((x) => !x.r.ok);
  console.log(
    `${ats}: ${verified.length - carried} verified / ${candidates.length} checked in ${((Date.now() - started) / 1000).toFixed(1)}s` +
      (carried ? ` (+${carried} kept unchecked = ${verified.length} in list)` : '') +
      (failed.length ? ` — failed: ${failed.slice(0, 40).map((x) => `${x.c.slug}(${x.r.error ?? '0 jobs'})`).join(' ')}${failed.length > 40 ? ' …' : ''}` : ''),
  );
  if (!dry) fs.writeFileSync(file, `${JSON.stringify(verified, null, 2)}\n`);
  return verified.length;
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const onlyExisting = args.includes('--existing');
  const only = new Set(
    args
      .filter((a) => a.startsWith('--only='))
      .flatMap((a) => a.slice('--only='.length).split(','))
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean),
  );
  const kinds = (args.filter((a) => !a.startsWith('--')) as Ats[]).filter((a) => a in CANDIDATES);
  const selected = kinds.length ? kinds : (Object.keys(CANDIDATES) as Ats[]);
  const counts = await Promise.all(selected.map((a) => verifyAts(a, { dry, onlyExisting, only })));
  console.log(JSON.stringify(Object.fromEntries(selected.map((a, i) => [a, counts[i]]))));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
