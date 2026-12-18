/**
 * Skill extraction with a ~300-term dictionary (technical + business + soft
 * skills). Word-boundary matching via tokenization (O(n), no giant regex):
 * unigrams, bigrams and trigrams are looked up in maps. Ambiguous words are
 * matched case-sensitively ("Excel" not "excel at", "Swift" not "swift
 * response"), and one-letter languages (Go, R, C) only next to other languages.
 * OWNER: normalization agent (L1b).
 */

/**
 * Entry format: "Canonical|alias|alias|=CaseSensitiveAlias".
 * Without aliases the canonical name (lowercased) is the alias.
 * An alias starting with "=" is matched case-sensitively.
 */
/** Programming languages (also the "neighbour" set that validates Go / R / C). */
const LANGUAGE_ENTRIES: string[] = [
  'JavaScript|javascript|js|es6|ecmascript', 'TypeScript|typescript', 'Python|python|python3', 'Java|=Java', 'Kotlin|kotlin',
  'Scala|=Scala', 'C++|c++|cpp', 'C#|c#|csharp', '.NET|.net|dotnet|.net core', 'ASP.NET|asp.net', 'Ruby|=Ruby', 'PHP|php', 'Rust|=Rust',
  'Swift|=Swift', 'Objective-C|objective-c|objc', 'Elixir|elixir', 'Erlang|erlang', 'Haskell|haskell', 'Clojure|clojure', 'Perl|=Perl',
  'Lua|=Lua', 'Dart|=Dart', 'Julia|=Julia', 'MATLAB|matlab', 'SAS|=SAS', 'SPSS|spss', 'Stata|stata', 'VBA|vba', 'COBOL|cobol',
  'Fortran|fortran', 'Verilog|verilog', 'VHDL|vhdl', 'Solidity|solidity', 'Bash|=Bash|bash scripting|shell scripting', 'PowerShell|powershell',
  'Groovy|=Groovy', 'F#|f#', 'Visual Basic|visual basic|vb.net', 'ABAP|abap', 'Apex|=Apex', 'Assembly language|assembly language',
  'SQL|sql', 'T-SQL|t-sql|tsql', 'PL/SQL|pl/sql', 'NoSQL|nosql', 'GraphQL|graphql', 'HTML|html|html5', 'CSS|css|css3',
  'Sass|sass|scss', 'Go|golang',
];

const DICTIONARY: string[] = [
  ...LANGUAGE_ENTRIES,
  'Tailwind CSS|tailwind|tailwindcss|tailwind css', 'Bootstrap|=Bootstrap',
  // Frontend / mobile
  'React|react|react.js|reactjs', 'React Native|react native', 'Next.js|next.js|nextjs', 'Vue.js|vue|vue.js|vuejs', 'Nuxt|nuxt|nuxt.js',
  'Angular|angular|angularjs', 'Svelte|svelte|sveltekit', 'Redux|redux', 'jQuery|jquery', 'Webpack|webpack', 'Vite|=Vite',
  'Storybook|storybook', 'Three.js|three.js', 'D3.js|d3|d3.js', 'WebAssembly|webassembly|wasm', 'WebRTC|webrtc', 'WebSockets|websockets|websocket',
  'iOS|ios', 'Android|android', 'SwiftUI|swiftui', 'Jetpack Compose|jetpack compose', 'Flutter|flutter', 'Xamarin|xamarin',
  'Ionic|=Ionic', 'Electron|=Electron', 'Xcode|xcode', 'Android Studio|android studio',
  // Backend frameworks
  'Node.js|=Node|node.js|nodejs', 'Express.js|express.js|expressjs', 'NestJS|nestjs', 'Django|django', 'Flask|=Flask', 'FastAPI|fastapi',
  'Spring Boot|spring boot', 'Spring|spring framework|spring mvc', 'Hibernate|=Hibernate', 'Ruby on Rails|ruby on rails|=Rails|=RoR',
  'Laravel|laravel', 'Symfony|symfony', 'gRPC|grpc', 'REST APIs|restful|rest api|rest apis|=REST', 'SOAP|=SOAP', 'OpenAPI|openapi|swagger',
  'Microservices|microservices|microservice', 'Serverless|serverless', 'Kafka|kafka|apache kafka', 'RabbitMQ|rabbitmq', 'Celery|=Celery',
  // Data stores
  'PostgreSQL|postgresql|postgres', 'MySQL|mysql', 'SQL Server|sql server|mssql', 'Oracle Database|oracle database|oracle db',
  'MongoDB|mongodb|mongo', 'Redis|redis', 'Elasticsearch|elasticsearch|elastic search|opensearch', 'Cassandra|cassandra', 'DynamoDB|dynamodb',
  'SQLite|sqlite', 'MariaDB|mariadb', 'Neo4j|neo4j', 'Couchbase|couchbase', 'Supabase|supabase', 'Firebase|firebase', 'Prisma|prisma',
  'Snowflake|=Snowflake', 'BigQuery|bigquery', 'Redshift|redshift', 'Databricks|databricks', 'ClickHouse|clickhouse',
  // Data / ML
  'Apache Spark|=Spark|apache spark|pyspark', 'Hadoop|hadoop', 'Hive|=Hive', 'Flink|flink', 'Airflow|=Airflow|apache airflow', 'dbt|=dbt',
  'ETL|etl|elt', 'Data Modeling|data modeling|data modelling', 'Data Warehousing|data warehousing|data warehouse', 'Data Analysis|data analysis|data analytics',
  'Data Visualization|data visualization|data visualisation', 'Statistics|statistics|statistical analysis', 'A/B Testing|a/b testing|ab testing|a/b tests|experimentation',
  'Machine Learning|machine learning|=ML', 'Deep Learning|deep learning', 'NLP|nlp|natural language processing', 'Computer Vision|computer vision',
  'LLMs|llm|llms|large language models', 'Generative AI|generative ai|genai|gen ai', 'MLOps|mlops', 'PyTorch|pytorch', 'TensorFlow|tensorflow',
  'Keras|keras', 'scikit-learn|scikit-learn|sklearn|scikit learn', 'Pandas|pandas', 'NumPy|numpy', 'SciPy|scipy', 'Hugging Face|hugging face|huggingface',
  'LangChain|langchain', 'OpenAI API|openai', 'Retrieval-Augmented Generation|retrieval augmented generation|retrieval-augmented generation', 'Jupyter|jupyter',
  'Tableau|tableau', 'Power BI|power bi|powerbi', 'Looker|=Looker', 'Qlik|qlik|qlikview|qlik sense', 'Metabase|metabase',
  'Google Analytics|google analytics|ga4', 'Adobe Analytics|adobe analytics', 'Mixpanel|mixpanel', 'Amplitude|=Amplitude', 'Hotjar|hotjar', 'Optimizely|optimizely',
  'Excel|=Excel|microsoft excel|ms excel|advanced excel', 'Google Sheets|google sheets', 'VLOOKUP|vlookup', 'Pivot Tables|pivot tables|pivot table',
  // Cloud / DevOps
  'AWS|aws|amazon web services', 'Azure|=Azure|microsoft azure', 'GCP|gcp|google cloud|google cloud platform', 'Docker|docker', 'Kubernetes|kubernetes|k8s',
  'Terraform|terraform', 'Ansible|ansible', 'Helm|=Helm', 'ArgoCD|argocd|argo cd', 'Jenkins|=Jenkins', 'GitHub Actions|github actions',
  'GitLab CI|gitlab ci|gitlab', 'CircleCI|circleci', 'CI/CD|ci/cd|cicd|continuous integration', 'Git|git', 'GitHub|github', 'Linux|linux', 'Unix|unix',
  'Nginx|nginx', 'CloudFormation|cloudformation', 'Pulumi|pulumi', 'Lambda|aws lambda', 'EC2|ec2', 'S3|=S3', 'ECS|=ECS', 'EKS|=EKS',
  'Heroku|heroku', 'Vercel|vercel', 'Netlify|netlify', 'Cloudflare|cloudflare', 'DevOps|devops', 'SRE|=SRE|site reliability engineering',
  'Datadog|datadog', 'Grafana|grafana', 'Prometheus|prometheus', 'Splunk|splunk', 'New Relic|new relic', 'Sentry|=Sentry', 'PagerDuty|pagerduty',
  'Istio|istio', 'OpenStack|openstack', 'VMware|vmware', 'Hyper-V|hyper-v', 'Windows Server|windows server', 'Active Directory|active directory',
  'Infrastructure as Code|infrastructure as code|iac',
  // Security / networking
  'Cybersecurity|cybersecurity|cyber security|information security|infosec', 'Penetration Testing|penetration testing|pen testing|pentesting',
  'SIEM|siem', 'SOC 2|soc 2|soc2', 'ISO 27001|iso 27001|iso27001', 'GDPR|gdpr', 'HIPAA|hipaa', 'PCI DSS|pci dss|pci-dss', 'IAM|=IAM',
  'OAuth|oauth|oauth2', 'Zero Trust|zero trust', 'Networking|networking', 'TCP/IP|tcp/ip', 'Cisco|cisco', 'Wireshark|wireshark', 'Firewalls|firewalls|firewall',
  'Vulnerability Management|vulnerability management', 'Incident Response|incident response', 'Threat Modeling|threat modeling|threat modelling',
  // Testing
  'Jest|=Jest', 'Cypress|cypress', 'Playwright|playwright', 'Selenium|selenium', 'JUnit|junit', 'pytest|pytest', 'TDD|tdd|test-driven development',
  'BDD|=BDD', 'Unit Testing|unit testing|unit tests', 'Test Automation|test automation|automated testing', 'Postman|postman',
  // Product / design
  'Figma|figma', 'Sketch|=Sketch', 'Adobe XD|adobe xd', 'Photoshop|photoshop', 'Illustrator|=Illustrator|adobe illustrator', 'InDesign|indesign',
  'After Effects|after effects', 'Premiere Pro|premiere pro|adobe premiere', 'Adobe Creative Suite|adobe creative suite|creative cloud', 'Canva|canva',
  'Blender|blender', 'Unity|=Unity', 'Unreal Engine|unreal engine|unreal', 'AutoCAD|autocad', 'Revit|revit', 'SolidWorks|solidworks', 'CATIA|catia',
  'Miro|=Miro', 'Framer|=Framer', 'Webflow|webflow', 'Wireframing|wireframing|wireframes', 'Prototyping|prototyping', 'User Research|user research|ux research',
  'Usability Testing|usability testing', 'Design Systems|design systems|design system', 'UX Design|ux design|user experience', 'UI Design|ui design|user interface design',
  'Interaction Design|interaction design', 'Accessibility|accessibility|wcag|a11y', 'Product Management|product management', 'Product Strategy|product strategy',
  'Roadmapping|roadmapping|product roadmap|roadmaps', 'Product Discovery|product discovery', 'User Stories|user stories', 'OKRs|okrs|okr',
  'KPIs|kpis', 'Go-to-Market|go-to-market|gtm strategy', 'Market Research|market research', 'Competitive Analysis|competitive analysis',
  // Project / process
  'Agile|agile', 'Scrum|scrum', 'Kanban|kanban', 'SAFe|=SAFe', 'Lean Six Sigma|lean six sigma', 'Six Sigma|six sigma', 'PMP|pmp', 'PRINCE2|prince2',
  'ITIL|itil', 'Jira|jira', 'Confluence|=Confluence', 'Asana|asana', 'Trello|trello', 'Notion|=Notion', 'Monday.com|monday.com', 'Smartsheet|smartsheet',
  'MS Project|ms project|microsoft project', 'Project Management|project management', 'Program Management|program management|programme management',
  'Stakeholder Management|stakeholder management', 'Change Management|change management', 'Risk Management|risk management', 'Budgeting|budgeting',
  'Business Analysis|business analysis', 'Requirements Gathering|requirements gathering|requirements elicitation', 'Process Improvement|process improvement',
  'BPMN|bpmn', 'UML|uml', 'Visio|visio', 'SharePoint|sharepoint', 'Microsoft Office|microsoft office|ms office|office 365|microsoft 365', 'PowerPoint|powerpoint',
  'Google Workspace|google workspace|g suite',
  // Business systems
  'Salesforce|salesforce', 'HubSpot|hubspot', 'Marketo|marketo', 'Pardot|pardot', 'Zendesk|zendesk', 'Intercom|=Intercom', 'ServiceNow|servicenow',
  'SAP|=SAP', 'SAP S/4HANA|s/4hana|sap s/4hana', 'Oracle|=Oracle', 'NetSuite|netsuite', 'Workday|=Workday', 'QuickBooks|quickbooks', 'Xero|=Xero',
  'Dynamics 365|dynamics 365|microsoft dynamics', 'Shopify|shopify', 'Magento|magento', 'WooCommerce|woocommerce', 'WordPress|wordpress', 'Drupal|drupal',
  'Contentful|contentful', 'Stripe|=Stripe', 'Twilio|twilio', 'Zapier|zapier', 'Airtable|airtable', 'CRM|crm', 'ERP|erp', 'SaaS|saas', 'B2B|b2b', 'B2C|b2c',
  'Bloomberg Terminal|bloomberg terminal', 'BambooHR|bamboohr',
  // Marketing / sales
  'SEO|seo|search engine optimization|search engine optimisation', 'SEM|sem', 'PPC|ppc', 'Google Ads|google ads|adwords', 'Meta Ads|meta ads|facebook ads',
  'Content Marketing|content marketing', 'Copywriting|copywriting', 'Email Marketing|email marketing', 'Social Media Marketing|social media marketing|social media management',
  'Marketing Automation|marketing automation', 'Growth Marketing|growth marketing|growth hacking', 'Performance Marketing|performance marketing',
  'Brand Management|brand management', 'Public Relations|public relations', 'Lead Generation|lead generation', 'Account Management|account management',
  'Business Development|business development', 'Cold Calling|cold calling', 'Negotiation|negotiation|negotiating', 'Customer Success|customer success',
  'Customer Service|customer service', 'Sales Strategy|sales strategy', 'Pipeline Management|pipeline management', 'Forecasting|forecasting',
  // Finance / legal / HR
  'Financial Modeling|financial modeling|financial modelling', 'FP&A|fp&a', 'Financial Analysis|financial analysis', 'Accounting|accounting', 'Bookkeeping|bookkeeping',
  'GAAP|gaap|us gaap', 'IFRS|ifrs', 'Auditing|auditing', 'Tax|=Tax|taxation', 'Payroll|payroll', 'Valuation|valuation', 'Due Diligence|due diligence',
  'CPA|=CPA', 'ACCA|acca', 'CFA|=CFA', 'Compliance|compliance', 'AML|=AML|anti-money laundering', 'KYC|kyc', 'Contract Negotiation|contract negotiation',
  'Recruiting|full-cycle recruiting|full cycle recruiting|technical recruiting', 'Talent Acquisition|talent acquisition', 'Employee Relations|employee relations',
  // Engineering / other
  'Blockchain|blockchain', 'Web3|web3', 'Ethereum|ethereum', 'Embedded Systems|embedded systems', 'RTOS|rtos', 'PLC Programming|plc programming', 'SCADA|scada', 'IoT|iot',
  'Robotics|robotics', 'ROS|=ROS', 'GIS|=GIS', 'ArcGIS|arcgis', 'Simulink|simulink', 'LabVIEW|labview', 'Lean Manufacturing|lean manufacturing',
  'Supply Chain Management|supply chain management', 'Logistics|logistics', 'Procurement|procurement', 'Inventory Management|inventory management',
  // Soft skills
  'Communication|communication skills|excellent communication|strong communication|communicator', 'Leadership|leadership|people management',
  'Teamwork|teamwork|team player', 'Problem Solving|problem solving|problem-solving', 'Critical Thinking|critical thinking', 'Time Management|time management',
  'Mentoring|mentoring|mentorship', 'Cross-functional Collaboration|cross-functional collaboration|cross functional collaboration', 'Attention to Detail|attention to detail|detail-oriented|detail oriented',
  'Analytical Skills|analytical skills|analytical thinking', 'Presentation Skills|presentation skills|public speaking', 'Adaptability|adaptability',
  'Strategic Thinking|strategic thinking', 'Decision Making|decision making|decision-making', 'Prioritization|prioritization|prioritisation',
];

/** One-letter / ambiguous languages that only count next to another programming language. */
const NEIGHBOR_ONLY: Record<string, string> = { Go: 'Go', R: 'R', C: 'C' };

const ciMap = new Map<string, string>();
const csMap = new Map<string, string>();
const LANGUAGE_SKILLS = new Set<string>(['R', 'C']);

for (const entry of DICTIONARY) {
  const [canonical, ...aliases] = entry.split('|');
  const list = aliases.length ? aliases : [canonical.toLowerCase()];
  for (const a of list) {
    if (a.startsWith('=')) csMap.set(a.slice(1), canonical);
    else ciMap.set(a.toLowerCase(), canonical);
  }
}
for (const entry of LANGUAGE_ENTRIES) LANGUAGE_SKILLS.add(entry.split('|')[0]);

/** First words of multi-word aliases, and first-two-word prefixes of three-word aliases (cheap n-gram gating). */
const NGRAM_FIRST = new Set<string>();
const TRIGRAM_PREFIX = new Set<string>();
for (const alias of ciMap.keys()) {
  const words = alias.split(' ');
  if (words.length < 2) continue;
  NGRAM_FIRST.add(words[0]);
  if (words.length === 3) TRIGRAM_PREFIX.add(`${words[0]} ${words[1]}`);
}

/** Characters stripped from the end of a token: . / & - */
function isTrailingPunct(code: number): boolean {
  return code === 46 || code === 47 || code === 38 || code === 45;
}

/** True when text[from, to) is a non-empty run of spaces/tabs (n-grams never span punctuation). */
function isSpaceGap(text: string, from: number, to: number): boolean {
  if (to <= from) return false;
  for (let i = from; i < to; i++) {
    const c = text.charCodeAt(i);
    if (c !== 32 && c !== 9) return false;
  }
  return true;
}

/** Tokens keep + # . / - inside words ("c++", "node.js", "ci/cd", "scikit-learn"). */
const TOKEN_RE = /[A-Za-z0-9][A-Za-z0-9+#./&-]*|\.[A-Za-z][A-Za-z0-9]*/g;
const MAX_SCAN = 15_000;
const MAX_SKILLS = 40;

function lookup(token: string, lower = token.toLowerCase()): string | undefined {
  return csMap.get(token) ?? ciMap.get(lower);
}

/** All-caps aliases that are also ordinary English words when text is shouted ("THE REST OF THE WORLD"). */
const SHOUT_AMBIGUOUS = new Set(['REST', 'SOAP']);
const SHOUT_WORD_RE = /^[A-Z]{2,}$/;

/** True when a neighbouring word on the same line is an all-caps word that is not itself a skill. */
function inShoutedText(body: string, start: number, end: number): boolean {
  const prev = /([A-Za-z]+)[^A-Za-z\n]{1,3}$/.exec(body.slice(Math.max(0, start - 30), start));
  const next = /^[^A-Za-z\n]{1,3}([A-Za-z]+)/.exec(body.slice(end, end + 30));
  return [prev?.[1], next?.[1]].some((w) => !!w && SHOUT_WORD_RE.test(w) && !lookup(w));
}

/** Extract canonical skill names from title + description (+ source tags), ordered by first mention. */
export function extractSkills(title: string, text: string, tags: string[] = []): string[] {
  const found = new Map<string, number>();
  const add = (skill: string, pos: number) => {
    if (!found.has(skill)) found.set(skill, pos);
  };
  const scanText = (input: string, offset: number) => {
    const body = input.length > MAX_SCAN ? input.slice(0, MAX_SCAN) : input;
    TOKEN_RE.lastIndex = 0;
    /** The previous two tokens (for bigrams/trigrams), reset at punctuation. */
    let p0: { lower: string; end: number; first: boolean } | null = null;
    let p1: { lower: string; start: number; end: number; first: boolean } | null = null;
    const ambiguous: { name: string; idx: number; pos: number }[] = [];
    const canonAt: (string | undefined)[] = [];
    let m: RegExpExecArray | null;
    while ((m = TOKEN_RE.exec(body))) {
      let token = m[0];
      // Sentence punctuation glued to the token ("Python.", "AWS/"); ".NET" is matched whole.
      while (token.length > 1 && isTrailingPunct(token.charCodeAt(token.length - 1))) token = token.slice(0, -1);
      const start = m.index;
      const end = start + token.length;
      const pos = offset + start;
      const lower = token.toLowerCase();
      let canon = lookup(token, lower);
      if (canon && SHOUT_AMBIGUOUS.has(token) && inShoutedText(body, start, end)) canon = undefined;
      let partCanon: string | undefined;
      if (!canon && (token.includes('/') || token.includes('&'))) {
        // "React/Redux", "AWS/GCP", "C/C++" → parts ("CI/CD", "TCP/IP", "FP&A" were found whole above).
        for (const part of token.split(/[/&]/)) {
          const c = part ? lookup(part) : undefined;
          if (c) {
            add(c, pos);
            partCanon ??= c;
          } else if (part && NEIGHBOR_ONLY[part]) ambiguous.push({ name: NEIGHBOR_ONLY[part], idx: canonAt.length, pos });
        }
      }
      if (!canon && token.includes('-')) canon = lookup(token.replace(/-/g, '')) ?? lookup(token.replace(/-/g, ' '));
      if (!canon && token.length > 3 && lower.endsWith('.js')) canon = lookup(token.slice(0, -3));
      if (canon) add(canon, pos);
      else if (!partCanon && NEIGHBOR_ONLY[token]) ambiguous.push({ name: NEIGHBOR_ONLY[token], idx: canonAt.length, pos });
      canonAt.push(canon ?? partCanon);

      // n-grams: only across plain whitespace, and only after a token that starts a known phrase.
      if (p1 && isSpaceGap(body, p1.end, start)) {
        if (p1.first) {
          const bi = ciMap.get(`${p1.lower} ${lower}`);
          if (bi) add(bi, pos);
        }
        if (p0 && p0.first && isSpaceGap(body, p0.end, p1.start)) {
          const prefix = `${p0.lower} ${p1.lower}`;
          if (TRIGRAM_PREFIX.has(prefix)) {
            const tri = ciMap.get(`${prefix} ${lower}`);
            if (tri) add(tri, pos);
          }
        }
        p0 = p1;
      } else {
        p0 = null;
      }
      p1 = { lower, start, end, first: NGRAM_FIRST.has(lower) };
    }
    // Go / R / C only when a neighbouring token is a programming language ("Python, Go, Java", "C/C++").
    for (const a of ambiguous) {
      const neighbors = [canonAt[a.idx - 2], canonAt[a.idx - 1], canonAt[a.idx], canonAt[a.idx + 1], canonAt[a.idx + 2]];
      if (neighbors.some((n) => n && LANGUAGE_SKILLS.has(n) && n !== a.name)) add(a.name, a.pos);
    }
  };
  // Title skills rank first, then source tags, then the description.
  if (title) scanText(title, 0);
  for (const t of tags) if (typeof t === 'string' && t) scanText(t, 1_000_000);
  if (text) scanText(text, 2_000_000);
  return [...found.entries()]
    .sort((a, b) => a[1] - b[1])
    .slice(0, MAX_SKILLS)
    .map(([k]) => k);
}

/** Number of dictionary entries (for tests / diagnostics). */
export const SKILL_DICTIONARY_SIZE = DICTIONARY.length;
