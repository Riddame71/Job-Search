/**
 * Job-title dictionary, related titles (synonyms) and autocomplete.
 * OWNER: search-engine agent (L2).
 *
 * TITLE_FAMILIES groups near-synonymous titles at a similar level (e.g.
 * "Product Manager" ~ "Product Owner" ~ "Product Lead"). Families are kept
 * deliberately tight so related-title expansion broadens a search without
 * flooding it with irrelevant roles (PRD §4). Seniority variants that already
 * match by phrase ("Senior Product Manager") are not listed as related titles.
 *
 * Client-safe.
 */
import { foldText, normalizeTitleKey } from './normalize-title';

export interface TitleSuggestion {
  title: string;
  kind: 'history' | 'dictionary' | 'related' | 'custom';
  /** For 'related': the title it relates to. */
  relatedTo?: string;
}

/** Families of related titles (display case). A title may appear in several families. */
export const TITLE_FAMILIES: string[][] = [
  /* ---------------- Product ---------------- */
  ['Product Manager', 'Product Owner', 'Product Lead', 'Produktmanager', 'Chef de Produit', 'Gerente de Producto', 'Gerente de Produto', 'Productmanager'],
  ['Technical Product Manager', 'Technical Product Owner', 'Platform Product Manager', 'Product Manager Technical'],
  ['Associate Product Manager', 'Junior Product Manager', 'Product Management Associate', 'Rotational Product Manager'],
  ['Group Product Manager', 'Principal Product Manager', 'Lead Product Manager', 'Senior Product Lead'],
  ['Head of Product', 'Director of Product', 'Product Director', 'Director of Product Management', 'Vice President of Product', 'Chief Product Officer'],
  ['Product Analyst', 'Product Data Analyst', 'Product Insights Analyst', 'Product Analytics Analyst'],
  ['Product Operations Manager', 'Product Operations Lead', 'Product Operations Specialist'],
  ['Product Specialist', 'Product Expert', 'Product Consultant', 'Solutions Specialist'],
  ['Digital Product Manager', 'Digital Product Owner', 'eCommerce Product Manager'],
  ['Growth Product Manager', 'Product Manager Growth', 'Growth Lead'],
  ['AI Product Manager', 'Machine Learning Product Manager', 'Data Product Manager'],

  /* ---------------- Project / program / delivery ---------------- */
  ['Project Manager', 'Project Lead', 'Project Leader', 'Projektmanager', 'Projektleiter', 'Chef de Projet', 'Jefe de Proyecto', 'Gerente de Proyecto', 'Gerente de Projetos', 'IT Project Manager'],
  ['Program Manager', 'Program Lead', 'Programme Lead', 'Program Director'],
  ['Technical Program Manager', 'Technical Project Manager', 'Engineering Program Manager'],
  ['Project Coordinator', 'Project Administrator', 'Project Assistant', 'PMO Analyst', 'Project Support Officer', 'Project Analyst'],
  ['Scrum Master', 'Agile Coach', 'Agile Delivery Manager', 'Delivery Lead', 'Agile Project Manager'],
  ['Delivery Manager', 'Service Delivery Manager', 'Delivery Lead', 'Engagement Manager'],
  ['PMO Manager', 'Head of PMO', 'Portfolio Manager IT', 'PMO Lead'],

  /* ---------------- Business analysis ---------------- */
  ['Business Analyst', 'Business Systems Analyst', 'Systems Analyst', 'Functional Analyst', 'Requirements Analyst', 'Business Process Analyst', 'IT Business Analyst', 'Process Analyst'],
  ['Data Analyst', 'Reporting Analyst', 'Business Intelligence Analyst', 'BI Analyst', 'Insights Analyst', 'Analytics Analyst', 'Data Analytics Specialist'],
  ['Analytics Manager', 'Data Analytics Manager', 'Business Intelligence Manager', 'BI Manager', 'Insights Manager', 'Reporting Manager', 'Analytics Lead'],
  ['Operations Research Analyst', 'Decision Analyst', 'Optimization Analyst'],

  /* ---------------- Software engineering ---------------- */
  ['Software Engineer', 'Software Developer', 'Software Development Engineer', 'Computer Programmer', 'Application Developer', 'Software Programmer', 'Softwareentwickler', 'Développeur Logiciel', 'Desarrollador de Software', 'Ingeniero de Software', 'Software Ingenieur'],
  ['Backend Engineer', 'Backend Developer', 'Server Side Engineer', 'API Engineer', 'Backend Software Engineer'],
  ['Frontend Engineer', 'Frontend Developer', 'UI Engineer', 'UI Developer', 'JavaScript Developer', 'React Developer', 'React Engineer'],
  ['Full Stack Engineer', 'Full Stack Developer', 'Fullstack Software Engineer', 'Web Developer'],
  ['Web Developer', 'Web Engineer', 'Website Developer', 'Webentwickler'],
  ['Mobile Engineer', 'Mobile Developer', 'Mobile Application Developer', 'App Developer'],
  ['iOS Engineer', 'iOS Developer', 'Swift Developer', 'iOS Software Engineer'],
  ['Android Engineer', 'Android Developer', 'Kotlin Developer', 'Android Software Engineer'],
  ['React Native Developer', 'Flutter Developer', 'Cross Platform Mobile Developer'],
  ['Embedded Software Engineer', 'Embedded Engineer', 'Firmware Engineer', 'Embedded Systems Engineer', 'Embedded Developer'],
  ['Engineering Manager', 'Software Engineering Manager', 'Software Development Manager', 'Development Manager', 'Engineering Team Lead'],
  ['Tech Lead', 'Technical Lead', 'Lead Engineer', 'Lead Software Engineer', 'Lead Developer', 'Team Lead Software'],
  ['Staff Software Engineer', 'Staff Engineer', 'Principal Software Engineer', 'Principal Engineer', 'Distinguished Engineer'],
  ['Head of Engineering', 'Director of Engineering', 'Engineering Director', 'Vice President of Engineering', 'Chief Technology Officer'],
  ['Solutions Architect', 'Software Architect', 'Enterprise Architect', 'Technical Architect', 'Application Architect', 'Systems Architect'],
  ['Game Developer', 'Game Programmer', 'Gameplay Engineer', 'Unity Developer', 'Unreal Engine Developer', 'Game Engineer'],
  ['Python Developer', 'Python Engineer', 'Django Developer', 'Python Software Engineer'],
  ['Java Developer', 'Java Engineer', 'Java Software Engineer', 'Spring Boot Developer'],
  ['JavaScript Developer', 'TypeScript Developer', 'Node.js Developer', 'Node.js Engineer'],
  ['Golang Developer', 'Go Developer', 'Go Engineer', 'Golang Engineer'],
  ['Ruby Developer', 'Ruby on Rails Developer', 'Rails Developer', 'Ruby Engineer'],
  ['PHP Developer', 'Laravel Developer', 'Symfony Developer', 'PHP Engineer'],
  ['.NET Developer', 'C# Developer', '.NET Engineer', 'ASP.NET Developer'],
  ['C++ Developer', 'C++ Engineer', 'C++ Software Engineer'],
  ['Rust Engineer', 'Rust Developer'],
  ['Scala Engineer', 'Scala Developer', 'Kotlin Engineer'],
  ['Salesforce Developer', 'Salesforce Engineer', 'Apex Developer'],
  ['Shopify Developer', 'eCommerce Developer', 'Magento Developer', 'WooCommerce Developer'],
  ['WordPress Developer', 'WordPress Designer', 'WordPress Engineer'],
  ['Low Code Developer', 'Power Platform Developer', 'Power Apps Developer', 'OutSystems Developer', 'No Code Developer'],
  ['RPA Developer', 'Automation Developer', 'UiPath Developer', 'Blue Prism Developer', 'RPA Engineer'],
  ['Mainframe Developer', 'COBOL Developer', 'Mainframe Programmer', 'COBOL Programmer'],
  ['ABAP Developer', 'SAP ABAP Developer', 'SAP Developer'],
  ['Blockchain Developer', 'Blockchain Engineer', 'Smart Contract Developer', 'Solidity Developer', 'Web3 Developer', 'Web3 Engineer'],
  ['Founding Engineer', 'Founding Software Engineer', 'First Engineer'],
  ['Developer Advocate', 'Developer Relations Engineer', 'Developer Evangelist', 'Technical Evangelist', 'Developer Relations Manager'],
  ['Research Engineer', 'Machine Learning Research Engineer', 'AI Research Engineer', 'Research Software Engineer'],
  ['Graphics Engineer', 'Rendering Engineer', 'Graphics Programmer'],
  ['Compiler Engineer', 'Language Engineer', 'Programming Languages Engineer'],

  /* ---------------- Data / ML / AI ---------------- */
  ['Data Scientist', 'Machine Learning Scientist', 'Applied Scientist', 'Decision Scientist', 'Data Science Specialist'],
  ['Data Engineer', 'Big Data Engineer', 'Analytics Engineer', 'ETL Developer', 'Data Pipeline Engineer', 'Data Platform Engineer', 'Data Warehouse Engineer'],
  ['Machine Learning Engineer', 'AI Engineer', 'Deep Learning Engineer', 'Applied Machine Learning Engineer', 'NLP Engineer', 'LLM Engineer', 'Generative AI Engineer'],
  ['MLOps Engineer', 'Machine Learning Platform Engineer', 'ML Infrastructure Engineer'],
  ['Computer Vision Engineer', 'Perception Engineer', 'Image Processing Engineer'],
  ['AI Researcher', 'Machine Learning Researcher', 'AI Research Scientist', 'Research Scientist Machine Learning'],
  ['Prompt Engineer', 'AI Prompt Engineer', 'Conversation Designer', 'Conversational AI Designer'],
  ['Data Architect', 'Database Architect', 'Data Modeler'],
  ['Database Administrator', 'Database Engineer', 'Database Specialist', 'SQL Developer'],
  ['Business Intelligence Developer', 'BI Developer', 'Power BI Developer', 'Tableau Developer', 'BI Engineer'],
  ['Statistician', 'Biostatistician', 'Statistical Analyst', 'Statistical Programmer'],
  ['Quantitative Researcher', 'Quantitative Analyst', 'Quantitative Developer', 'Quant Developer', 'Quant Researcher', 'Quant Trader'],
  ['Data Science Manager', 'Data Science Lead', 'Lead Data Scientist', 'Head of Data Science'],
  ['Chief Data Officer', 'Head of Data', 'Director of Data', 'Vice President of Data', 'Head of Analytics', 'Director of Analytics'],
  ['Data Annotator', 'Data Labeler', 'Annotation Specialist', 'AI Trainer', 'Data Labeling Specialist', 'AI Data Trainer'],
  ['Data Governance Analyst', 'Data Quality Analyst', 'Data Steward', 'Master Data Analyst', 'Data Governance Manager'],
  ['GIS Analyst', 'GIS Specialist', 'GIS Technician', 'Geospatial Analyst', 'GIS Developer', 'Cartographer', 'Remote Sensing Analyst'],

  /* ---------------- DevOps / cloud / infrastructure ---------------- */
  ['DevOps Engineer', 'Site Reliability Engineer', 'Platform Engineer', 'Infrastructure Engineer', 'Release Engineer', 'DevSecOps Engineer', 'Build Engineer'],
  ['Cloud Engineer', 'AWS Engineer', 'Azure Engineer', 'GCP Engineer', 'Cloud Infrastructure Engineer', 'Cloud Operations Engineer'],
  ['Cloud Architect', 'AWS Solutions Architect', 'Azure Architect', 'Cloud Solutions Architect', 'Infrastructure Architect'],
  ['Network Engineer', 'Network Administrator', 'Network Architect', 'Network Specialist', 'Network Operations Engineer'],
  ['Systems Administrator', 'Sysadmin', 'Linux Administrator', 'Windows Administrator', 'IT Administrator', 'Linux Engineer'],
  ['Systems Engineer', 'Systems Integration Engineer', 'IT Systems Engineer'],
  ['Kubernetes Engineer', 'Container Platform Engineer', 'OpenShift Engineer'],
  ['Storage Engineer', 'Backup Engineer', 'Storage Administrator'],
  ['Observability Engineer', 'Monitoring Engineer', 'Performance Engineer'],

  /* ---------------- Security ---------------- */
  ['Security Engineer', 'Cybersecurity Engineer', 'Information Security Engineer', 'Application Security Engineer', 'Cloud Security Engineer', 'Product Security Engineer', 'Network Security Engineer'],
  ['Security Analyst', 'Cybersecurity Analyst', 'Information Security Analyst', 'SOC Analyst', 'Security Operations Analyst', 'Threat Intelligence Analyst', 'Incident Response Analyst'],
  ['Penetration Tester', 'Ethical Hacker', 'Offensive Security Engineer', 'Red Team Engineer', 'Security Consultant'],
  ['Security Architect', 'Cybersecurity Architect', 'Information Security Architect'],
  ['Information Security Manager', 'Security Manager', 'Cybersecurity Manager', 'IT Security Manager'],
  ['Chief Information Security Officer', 'Head of Security', 'Director of Security', 'Head of Information Security'],
  ['GRC Analyst', 'Governance Risk and Compliance Analyst', 'IT Risk Analyst', 'Security Compliance Analyst', 'IT Auditor'],
  ['Identity and Access Management Engineer', 'IAM Engineer', 'IAM Analyst', 'Identity Engineer'],

  /* ---------------- QA / testing ---------------- */
  ['QA Engineer', 'Test Engineer', 'Software Tester', 'QA Analyst', 'SDET', 'Test Automation Engineer', 'QA Automation Engineer', 'Software Test Engineer', 'Quality Assurance Tester'],
  ['QA Manager', 'Test Manager', 'QA Lead', 'Test Lead', 'Head of QA'],

  /* ---------------- IT support ---------------- */
  ['IT Support Specialist', 'IT Support Technician', 'Help Desk Technician', 'Service Desk Analyst', 'Desktop Support Technician', 'IT Technician', 'IT Support Engineer', 'IT Specialist', 'Help Desk Analyst'],
  ['IT Manager', 'IT Operations Manager', 'IT Service Manager', 'Infrastructure Manager'],
  ['Chief Information Officer', 'IT Director', 'Head of IT', 'Director of IT', 'Director of Information Technology'],
  ['ERP Consultant', 'ERP Analyst', 'ERP Specialist', 'NetSuite Consultant', 'Oracle Consultant', 'Dynamics 365 Consultant'],
  ['SAP Consultant', 'SAP Functional Consultant', 'SAP Technical Consultant', 'SAP Analyst', 'SAP FICO Consultant', 'SAP MM Consultant', 'SAP SD Consultant'],
  ['Salesforce Consultant', 'Salesforce Administrator', 'Salesforce Business Analyst', 'Salesforce Functional Consultant', 'CRM Administrator'],
  ['IT Consultant', 'Technology Consultant', 'Digital Consultant', 'Technical Consultant', 'IT Advisor'],

  /* ---------------- Design / UX ---------------- */
  ['Product Designer', 'UX Designer', 'UI Designer', 'UX/UI Designer', 'Interaction Designer', 'User Experience Designer', 'Digital Product Designer', 'Experience Designer', 'UI/UX Designer'],
  ['UX Researcher', 'User Researcher', 'Design Researcher', 'User Experience Researcher'],
  ['Graphic Designer', 'Visual Designer', 'Brand Designer', 'Communication Designer', 'Digital Designer', 'Creative Designer', 'Grafikdesigner'],
  ['Motion Designer', 'Motion Graphics Designer', 'Motion Graphics Artist', 'Animator'],
  ['Design Lead', 'Lead Designer', 'UX Lead', 'Lead Product Designer'],
  ['Design Manager', 'UX Manager', 'Product Design Manager'],
  ['Head of Design', 'Design Director', 'Director of Design', 'Vice President of Design', 'Chief Design Officer'],
  ['Creative Director', 'Associate Creative Director', 'Art Director'],
  ['UX Writer', 'Content Designer', 'UX Copywriter', 'Content Strategist'],
  ['Web Designer', 'Webdesigner', 'Website Designer'],
  ['Service Designer', 'Customer Experience Designer', 'CX Designer'],
  ['Industrial Designer', 'Product Design Engineer', 'Industrial Design Engineer'],
  ['Fashion Designer', 'Apparel Designer', 'Textile Designer', 'Footwear Designer'],

  /* ---------------- Marketing ---------------- */
  ['Marketing Manager', 'Marketing Lead', 'Marketing Programs Manager', 'Integrated Marketing Manager', 'Campaign Manager'],
  ['Digital Marketing Manager', 'Digital Marketing Specialist', 'Performance Marketing Manager', 'Online Marketing Manager', 'Paid Media Manager', 'Paid Acquisition Manager', 'Acquisition Marketing Manager'],
  ['Growth Manager', 'Growth Marketer', 'Growth Marketing Manager', 'Growth Lead', 'Head of Growth'],
  ['Product Marketing Manager', 'Product Marketing Lead', 'Product Marketing Specialist', 'Go to Market Manager'],
  ['Content Marketing Manager', 'Content Manager', 'Content Strategist', 'Content Lead', 'Editorial Manager'],
  ['SEO Specialist', 'SEO Manager', 'SEO Analyst', 'Search Engine Optimization Specialist', 'SEM Specialist', 'PPC Specialist', 'PPC Manager', 'Paid Search Specialist'],
  ['Social Media Manager', 'Social Media Specialist', 'Social Media Coordinator', 'Social Media Marketing Manager', 'Social Media Strategist'],
  ['Community Manager', 'Online Community Manager', 'Community Lead', 'Community Specialist', 'Community Coordinator'],
  ['Brand Manager', 'Brand Marketing Manager', 'Brand Lead', 'Brand Strategist'],
  ['Marketing Coordinator', 'Marketing Assistant', 'Marketing Associate', 'Marketing Executive', 'Marketing Specialist', 'Marketing Officer'],
  ['Email Marketing Manager', 'CRM Manager', 'Lifecycle Marketing Manager', 'Retention Marketing Manager', 'Marketing Automation Manager', 'CRM Marketing Manager'],
  ['Event Manager', 'Event Coordinator', 'Event Marketing Manager', 'Event Planner', 'Events Specialist'],
  ['Marketing Director', 'Head of Marketing', 'Director of Marketing', 'Vice President of Marketing', 'Chief Marketing Officer'],
  ['PR Manager', 'Communications Manager', 'Corporate Communications Manager', 'Media Relations Manager', 'Press Officer', 'Public Relations Specialist'],
  ['Communications Specialist', 'Communications Officer', 'Communications Coordinator', 'Internal Communications Specialist'],
  ['Copywriter', 'Content Writer', 'Senior Copywriter', 'Creative Copywriter', 'Marketing Copywriter'],
  ['Technical Writer', 'Documentation Specialist', 'Technical Author', 'Documentation Engineer', 'API Technical Writer'],
  ['Marketing Analyst', 'Marketing Data Analyst', 'Marketing Insights Analyst', 'Marketing Science Analyst'],
  ['Market Research Analyst', 'Market Researcher', 'Consumer Insights Analyst', 'Market Analyst'],
  ['Consumer Insights Manager', 'Market Research Manager', 'Customer Insights Manager'],
  ['Partnerships Manager', 'Partner Manager', 'Alliance Manager', 'Channel Partner Manager', 'Strategic Partnerships Manager'],
  ['Influencer Marketing Manager', 'Creator Partnerships Manager', 'Influencer Manager'],
  ['Marketing Operations Manager', 'Marketing Ops Manager', 'Marketing Technology Manager'],
  ['Trade Marketing Manager', 'Shopper Marketing Manager', 'Channel Marketing Manager'],

  /* ---------------- Sales ---------------- */
  ['Account Executive', 'Sales Executive', 'Enterprise Account Executive', 'Mid Market Account Executive', 'SMB Account Executive', 'Commercial Account Executive'],
  ['Sales Development Representative', 'SDR', 'Business Development Representative', 'BDR', 'Inside Sales Representative', 'Lead Generation Specialist'],
  ['Account Manager', 'Key Account Manager', 'Client Manager', 'Customer Account Manager', 'Strategic Account Manager', 'Global Account Manager', 'Client Partner'],
  ['Business Development Manager', 'Business Development Executive', 'Business Development Lead', 'New Business Manager', 'Business Development Associate'],
  ['Sales Manager', 'Regional Sales Manager', 'Area Sales Manager', 'Sales Team Lead', 'Inside Sales Manager', 'Territory Manager', 'District Sales Manager'],
  ['Sales Director', 'Head of Sales', 'Director of Sales', 'Vice President of Sales', 'Chief Revenue Officer'],
  ['Sales Engineer', 'Solutions Engineer', 'Pre Sales Consultant', 'Presales Engineer', 'Technical Sales Engineer', 'Solutions Consultant'],
  ['Sales Operations Manager', 'Revenue Operations Manager', 'Sales Operations Analyst', 'Revenue Operations Analyst', 'GTM Operations Manager'],
  ['Sales Representative', 'Sales Consultant', 'Sales Agent', 'Field Sales Representative', 'Outside Sales Representative', 'Sales Advisor'],
  ['Retail Sales Associate', 'Sales Associate', 'Store Associate', 'Retail Associate', 'Sales Assistant', 'Shop Assistant'],
  ['Real Estate Agent', 'Realtor', 'Real Estate Broker', 'Property Consultant', 'Estate Agent'],
  ['Insurance Agent', 'Insurance Broker', 'Insurance Sales Agent', 'Insurance Advisor'],
  ['Medical Sales Representative', 'Pharmaceutical Sales Representative', 'Medical Device Sales Representative', 'Medical Representative'],
  ['Technical Account Manager', 'Customer Engineer', 'Technical Customer Success Manager'],

  /* ---------------- Customer success / support ---------------- */
  ['Customer Success Manager', 'Client Success Manager', 'Customer Success Specialist', 'Customer Success Lead', 'Customer Success Associate'],
  ['Customer Support Specialist', 'Customer Support Representative', 'Customer Service Representative', 'Customer Service Agent', 'Support Agent', 'Customer Support Agent', 'Customer Care Representative', 'Call Center Agent', 'Customer Service Advisor', 'Customer Support Associate'],
  ['Technical Support Engineer', 'Support Engineer', 'Technical Support Specialist', 'Application Support Engineer', 'Production Support Engineer', 'Customer Support Engineer', 'Technical Support Analyst'],
  ['Customer Support Manager', 'Customer Service Manager', 'Support Manager', 'Customer Care Manager', 'Head of Customer Support', 'Customer Experience Manager'],
  ['Implementation Manager', 'Implementation Consultant', 'Implementation Specialist', 'Onboarding Manager', 'Onboarding Specialist', 'Customer Onboarding Manager'],
  ['Customer Experience Specialist', 'CX Specialist', 'Customer Experience Analyst'],

  /* ---------------- Operations / admin / leadership ---------------- */
  ['Operations Manager', 'Operations Lead', 'Business Operations Manager', 'Operations Supervisor'],
  ['Operations Analyst', 'Business Operations Analyst', 'BizOps Analyst', 'Strategy and Operations Analyst', 'Business Operations Associate', 'Operations Associate'],
  ['Strategy and Operations Manager', 'BizOps Manager', 'Business Operations Manager', 'Strategy and Operations Lead'],
  ['Chief Operating Officer', 'Head of Operations', 'Director of Operations', 'Operations Director', 'Vice President of Operations'],
  ['Office Manager', 'Office Administrator', 'Administrative Manager', 'Office Coordinator', 'Workplace Manager'],
  ['Executive Assistant', 'Personal Assistant', 'Executive Personal Assistant', 'Executive Administrative Assistant', 'Executive Business Partner'],
  ['Administrative Assistant', 'Admin Assistant', 'Administrative Coordinator', 'Administrative Officer', 'Secretary', 'Office Assistant'],
  ['Receptionist', 'Front Desk Agent', 'Front Desk Receptionist', 'Front Office Agent', 'Front Desk Coordinator'],
  ['Chief of Staff', 'Deputy Chief of Staff', 'Strategy and Operations Lead'],
  ['General Manager', 'Managing Director', 'Country Manager', 'Country Director', 'Business Unit Manager'],
  ['Chief Executive Officer', 'Managing Director', 'Geschäftsführer'],
  ['Founder', 'Co-Founder', 'Founder in Residence', 'Entrepreneur in Residence'],
  ['Facilities Manager', 'Facility Manager', 'Facilities Coordinator', 'Building Manager'],
  ['Data Entry Clerk', 'Data Entry Operator', 'Data Entry Specialist', 'Data Entry Assistant', 'Typist', 'Data Processor'],
  ['Virtual Assistant', 'Online Assistant', 'Remote Assistant', 'Remote Executive Assistant'],
  ['Transcriptionist', 'Medical Transcriptionist', 'Transcriber', 'Captioner'],
  ['Content Moderator', 'Moderator', 'Community Moderator', 'Social Media Moderator'],
  ['Trust and Safety Analyst', 'Trust and Safety Specialist', 'Trust and Safety Manager', 'Policy Enforcement Analyst', 'Integrity Analyst'],
  ['Fraud Analyst', 'Fraud Investigator', 'Fraud Prevention Specialist', 'Fraud Specialist', 'Anti Fraud Analyst'],
  ['Quality Manager', 'Quality Assurance Manager', 'Quality Lead', 'Head of Quality'],
  ['Health and Safety Manager', 'EHS Manager', 'HSE Manager', 'Safety Manager', 'Health and Safety Advisor', 'EHS Specialist', 'HSE Officer'],

  /* ---------------- Finance / accounting ---------------- */
  ['Accountant', 'Staff Accountant', 'General Ledger Accountant', 'Financial Accountant', 'Chartered Accountant', 'Certified Public Accountant', 'Accounting Specialist', 'Accounting Associate', 'Buchhalter', 'Comptable', 'Contador'],
  ['Bookkeeper', 'Accounting Clerk', 'Accounts Assistant', 'Bookkeeping Specialist'],
  ['Accounts Payable Specialist', 'Accounts Payable Clerk', 'Accounts Payable Accountant', 'Accounts Receivable Specialist', 'Accounts Receivable Clerk', 'Billing Specialist', 'Credit Controller', 'Collections Specialist'],
  ['Financial Analyst', 'Finance Analyst', 'FP&A Analyst', 'Corporate Finance Analyst', 'Commercial Finance Analyst', 'Financial Planning Analyst', 'Budget Analyst'],
  ['Accounting Manager', 'Financial Controller', 'Controller', 'Assistant Controller', 'Chief Accountant', 'Head of Accounting', 'Finance Controller'],
  ['Finance Manager', 'Finance Business Partner', 'FP&A Manager', 'Commercial Finance Manager', 'Finance Lead'],
  ['Chief Financial Officer', 'Finance Director', 'Head of Finance', 'Vice President of Finance', 'Director of Finance'],
  ['Auditor', 'Internal Auditor', 'External Auditor', 'Audit Associate', 'Audit Senior', 'Audit Analyst'],
  ['Audit Manager', 'Internal Audit Manager', 'Head of Internal Audit'],
  ['Tax Accountant', 'Tax Specialist', 'Tax Analyst', 'Tax Consultant', 'Tax Associate', 'Tax Advisor'],
  ['Tax Manager', 'Head of Tax', 'Tax Director'],
  ['Payroll Specialist', 'Payroll Administrator', 'Payroll Officer', 'Payroll Analyst', 'Payroll Coordinator', 'Payroll Accountant'],
  ['Treasury Analyst', 'Treasury Specialist', 'Cash Management Analyst', 'Treasury Associate'],
  ['Treasury Manager', 'Head of Treasury', 'Treasurer'],
  ['Investment Banking Analyst', 'Investment Banking Associate', 'M&A Analyst', 'Corporate Finance Associate'],
  ['Investment Analyst', 'Equity Research Analyst', 'Investment Research Analyst', 'Portfolio Analyst', 'Asset Management Analyst'],
  ['Private Equity Associate', 'Venture Capital Associate', 'Investment Associate', 'Venture Capital Analyst', 'Private Equity Analyst'],
  ['Portfolio Manager', 'Fund Manager', 'Investment Manager', 'Asset Manager'],
  ['Risk Analyst', 'Credit Risk Analyst', 'Market Risk Analyst', 'Operational Risk Analyst', 'Risk Management Analyst', 'Credit Analyst'],
  ['Risk Manager', 'Credit Risk Manager', 'Head of Risk', 'Chief Risk Officer'],
  ['Actuary', 'Actuarial Analyst', 'Actuarial Associate', 'Actuarial Consultant'],
  ['Compliance Officer', 'Compliance Analyst', 'Compliance Specialist', 'Compliance Manager', 'Regulatory Compliance Specialist'],
  ['AML Analyst', 'KYC Analyst', 'Financial Crime Analyst', 'Anti Money Laundering Analyst', 'Sanctions Analyst', 'Transaction Monitoring Analyst'],
  ['Loan Officer', 'Mortgage Advisor', 'Mortgage Loan Officer', 'Lending Officer', 'Loan Processor', 'Mortgage Broker'],
  ['Financial Advisor', 'Financial Planner', 'Wealth Manager', 'Wealth Advisor', 'Investment Advisor'],
  ['Relationship Manager', 'Client Relationship Manager', 'Corporate Relationship Manager', 'Private Banker'],
  ['Bank Teller', 'Teller', 'Personal Banker', 'Banking Associate', 'Bank Clerk'],
  ['Underwriter', 'Insurance Underwriter', 'Commercial Underwriter', 'Underwriting Analyst', 'Mortgage Underwriter'],
  ['Claims Adjuster', 'Claims Handler', 'Claims Specialist', 'Insurance Adjuster', 'Claims Examiner', 'Loss Adjuster', 'Claims Analyst'],
  ['Economist', 'Economic Analyst', 'Research Economist', 'Policy Economist'],

  /* ---------------- HR / people / recruiting ---------------- */
  ['Recruiter', 'Talent Acquisition Specialist', 'Talent Acquisition Partner', 'Technical Recruiter', 'IT Recruiter', 'Talent Partner', 'Recruitment Specialist', 'Corporate Recruiter', 'Recruitment Consultant', 'Headhunter', 'Executive Recruiter'],
  ['Sourcer', 'Talent Sourcer', 'Sourcing Specialist', 'Recruitment Researcher'],
  ['Recruiting Coordinator', 'Recruitment Coordinator', 'Talent Acquisition Coordinator', 'Interview Coordinator', 'Recruiting Assistant'],
  ['Talent Acquisition Manager', 'Recruiting Manager', 'Head of Talent Acquisition', 'Head of Recruiting', 'Recruitment Manager', 'Director of Talent Acquisition'],
  ['HR Manager', 'People Operations Manager', 'HR Lead', 'Personnel Manager'],
  ['HR Business Partner', 'HRBP', 'People Partner', 'People Business Partner'],
  ['HR Generalist', 'HR Specialist', 'HR Officer', 'People Operations Specialist', 'HR Advisor', 'Personnel Officer', 'HR Coordinator', 'People Operations Associate'],
  ['HR Assistant', 'HR Administrator', 'People Operations Coordinator', 'HR Associate'],
  ['Head of People', 'Chief People Officer', 'Vice President of People', 'HR Director', 'Director of Human Resources', 'Chief Human Resources Officer', 'Head of HR'],
  ['Learning and Development Manager', 'L&D Manager', 'Training Manager', 'Learning Manager', 'Talent Development Manager'],
  ['Learning and Development Specialist', 'Training Specialist', 'Corporate Trainer', 'Training Coordinator'],
  ['Instructional Designer', 'Learning Designer', 'Learning Experience Designer', 'eLearning Developer', 'Curriculum Designer', 'Curriculum Developer'],
  ['Compensation Analyst', 'Compensation and Benefits Analyst', 'Total Rewards Analyst', 'Benefits Analyst', 'Compensation Specialist', 'Rewards Analyst'],
  ['HR Analyst', 'People Analyst', 'People Analytics Analyst', 'Workforce Analyst'],
  ['HRIS Analyst', 'HRIS Specialist', 'HR Systems Analyst', 'Workday Analyst', 'HR Technology Specialist'],
  ['Employee Relations Specialist', 'Employee Relations Manager', 'Labor Relations Specialist', 'Industrial Relations Advisor'],
  ['Diversity and Inclusion Manager', 'DEI Manager', 'Diversity Equity and Inclusion Specialist', 'Head of Diversity'],

  /* ---------------- Consulting / strategy / policy ---------------- */
  ['Management Consultant', 'Strategy Consultant', 'Business Consultant', 'Consulting Associate', 'Consultant'],
  ['Strategy Manager', 'Corporate Strategy Manager', 'Business Strategy Manager', 'Strategic Planning Manager'],
  ['Strategy Analyst', 'Corporate Strategy Analyst', 'Business Strategy Analyst', 'Strategic Analyst', 'Strategy Associate'],
  ['Corporate Development Manager', 'Corporate Development Associate', 'Corporate Development Analyst', 'M&A Manager'],
  ['Policy Analyst', 'Public Policy Analyst', 'Policy Advisor', 'Policy Officer', 'Policy Researcher'],
  ['Government Affairs Manager', 'Public Affairs Manager', 'Government Relations Manager', 'Public Policy Manager', 'Policy Manager', 'Lobbyist'],
  ['Sustainability Manager', 'ESG Manager', 'Sustainability Consultant', 'ESG Analyst', 'Sustainability Analyst', 'Climate Analyst', 'Sustainability Specialist'],

  /* ---------------- Legal ---------------- */
  ['Lawyer', 'Attorney', 'Solicitor', 'Barrister', 'Associate Attorney', 'Corporate Lawyer', 'Rechtsanwalt', 'Avocat', 'Abogado'],
  ['Legal Counsel', 'In House Counsel', 'Corporate Counsel', 'Counsel', 'Commercial Counsel', 'Product Counsel', 'Privacy Counsel', 'Employment Counsel'],
  ['General Counsel', 'Chief Legal Officer', 'Head of Legal', 'Legal Director', 'Deputy General Counsel'],
  ['Paralegal', 'Legal Assistant', 'Legal Secretary', 'Legal Executive', 'Litigation Paralegal', 'Legal Administrator', 'Legal Specialist'],
  ['Contract Manager', 'Contracts Manager', 'Contract Administrator', 'Contracts Specialist', 'Commercial Contracts Manager', 'Legal Operations Manager'],
  ['Privacy Analyst', 'Data Protection Officer', 'Privacy Manager', 'Privacy Specialist', 'Privacy Program Manager'],
  ['Intellectual Property Specialist', 'Patent Attorney', 'Patent Agent', 'Trademark Attorney', 'IP Counsel'],

  /* ---------------- Healthcare ---------------- */
  ['Registered Nurse', 'Staff Nurse', 'Clinical Nurse', 'Nurse', 'Travel Nurse', 'ICU Nurse', 'Emergency Room Nurse', 'Operating Room Nurse', 'Charge Nurse', 'Pediatric Nurse', 'Pflegefachkraft', 'Infirmier', 'Enfermero'],
  ['Nurse Practitioner', 'Advanced Practice Registered Nurse', 'Family Nurse Practitioner', 'Physician Assistant'],
  ['Licensed Practical Nurse', 'Licensed Vocational Nurse', 'Enrolled Nurse'],
  ['Certified Nursing Assistant', 'Nursing Assistant', 'Healthcare Assistant', 'Care Assistant', 'Patient Care Technician', 'Patient Care Assistant', 'Nurse Aide'],
  ['Caregiver', 'Care Worker', 'Support Worker', 'Home Health Aide', 'Personal Care Assistant', 'Home Care Aide', 'Disability Support Worker'],
  ['Nurse Manager', 'Nursing Manager', 'Director of Nursing', 'Head Nurse', 'Ward Manager', 'Clinical Nurse Manager'],
  ['Physician', 'Doctor', 'Medical Doctor', 'General Practitioner', 'Family Physician', 'Hospitalist', 'Primary Care Physician', 'Medical Officer', 'Arzt', 'Médecin', 'Médico'],
  ['Resident Physician', 'Junior Doctor', 'Medical Resident', 'House Officer'],
  ['Psychiatrist', 'Consultant Psychiatrist', 'Psychiatric Nurse Practitioner'],
  ['Anesthesiologist', 'Anesthetist', 'Nurse Anesthetist', 'CRNA'],
  ['Surgeon', 'General Surgeon', 'Orthopedic Surgeon', 'Consultant Surgeon'],
  ['Pharmacist', 'Clinical Pharmacist', 'Retail Pharmacist', 'Hospital Pharmacist', 'Community Pharmacist'],
  ['Pharmacy Technician', 'Pharmacy Assistant', 'Dispensing Technician'],
  ['Physical Therapist', 'Physiotherapist', 'Physical Therapy Assistant', 'Physiotherapy Assistant'],
  ['Occupational Therapist', 'Occupational Therapy Assistant', 'Certified Occupational Therapy Assistant'],
  ['Speech Language Pathologist', 'Speech Therapist', 'Speech and Language Therapist', 'Speech Pathologist'],
  ['Medical Assistant', 'Clinical Assistant', 'Medical Office Assistant'],
  ['Medical Receptionist', 'Patient Coordinator', 'Medical Secretary', 'Patient Services Representative', 'Medical Administrative Assistant'],
  ['Dentist', 'General Dentist', 'Dental Surgeon', 'Orthodontist'],
  ['Dental Hygienist', 'Dental Assistant', 'Dental Nurse', 'Dental Therapist'],
  ['Clinical Research Associate', 'Clinical Trial Associate', 'Clinical Monitor', 'Clinical Research Monitor'],
  ['Clinical Research Coordinator', 'Study Coordinator', 'Research Coordinator', 'Clinical Trial Coordinator'],
  ['Clinical Trial Manager', 'Clinical Project Manager', 'Clinical Study Manager', 'Clinical Operations Manager'],
  ['Medical Science Liaison', 'Medical Affairs Manager', 'Medical Advisor', 'Medical Affairs Specialist'],
  ['Regulatory Affairs Specialist', 'Regulatory Affairs Manager', 'Regulatory Affairs Associate', 'Regulatory Specialist', 'Regulatory Affairs Officer'],
  ['Pharmacovigilance Specialist', 'Drug Safety Associate', 'Pharmacovigilance Associate', 'Drug Safety Specialist', 'Pharmacovigilance Scientist'],
  ['Psychologist', 'Clinical Psychologist', 'Counselling Psychologist', 'Psychotherapist', 'Educational Psychologist'],
  ['Mental Health Therapist', 'Mental Health Counselor', 'Licensed Professional Counselor', 'Behavioral Health Therapist', 'Mental Health Clinician'],
  ['Social Worker', 'Licensed Clinical Social Worker', 'Case Manager', 'Case Worker', 'Family Support Worker', 'Child Protection Worker'],
  ['Behavior Technician', 'Registered Behavior Technician', 'ABA Therapist', 'Behavior Analyst', 'Board Certified Behavior Analyst'],
  ['Radiologic Technologist', 'Radiographer', 'Radiology Technician', 'X-Ray Technician', 'MRI Technologist', 'CT Technologist'],
  ['Sonographer', 'Ultrasound Technician', 'Diagnostic Medical Sonographer'],
  ['Medical Laboratory Scientist', 'Clinical Laboratory Scientist', 'Medical Technologist', 'Biomedical Scientist', 'Medical Laboratory Technician'],
  ['Phlebotomist', 'Phlebotomy Technician'],
  ['Paramedic', 'Emergency Medical Technician', 'Ambulance Technician', 'Emergency Care Assistant'],
  ['Healthcare Administrator', 'Hospital Administrator', 'Practice Manager', 'Clinic Manager', 'Health Services Manager', 'Medical Practice Manager'],
  ['Medical Coder', 'Medical Billing Specialist', 'Medical Biller', 'Coding Specialist', 'Health Information Technician', 'Clinical Coder', 'Revenue Cycle Specialist'],
  ['Dietitian', 'Nutritionist', 'Clinical Dietitian', 'Registered Dietitian'],
  ['Veterinarian', 'Veterinary Surgeon', 'Veterinary Doctor'],
  ['Veterinary Technician', 'Veterinary Nurse', 'Veterinary Assistant'],
  ['Optometrist', 'Optician', 'Dispensing Optician', 'Ophthalmic Technician'],
  ['Respiratory Therapist', 'Respiratory Care Practitioner'],
  ['Surgical Technologist', 'Surgical Technician', 'Operating Department Practitioner', 'Scrub Nurse'],
  ['Health Informatics Specialist', 'Clinical Informatics Specialist', 'Nursing Informatics Specialist', 'EHR Analyst', 'Epic Analyst'],

  /* ---------------- Education / academia ---------------- */
  ['Teacher', 'Classroom Teacher', 'School Teacher', 'Educator', 'Lehrer', 'Enseignant', 'Profesor'],
  ['Primary School Teacher', 'Elementary School Teacher', 'Primary Teacher', 'Elementary Teacher', 'Kindergarten Teacher'],
  ['Secondary School Teacher', 'High School Teacher', 'Secondary Teacher', 'Middle School Teacher'],
  ['Math Teacher', 'Mathematics Teacher', 'Maths Teacher'],
  ['English Teacher', 'ESL Teacher', 'TEFL Teacher', 'EFL Teacher', 'English Language Teacher', 'ESOL Teacher'],
  ['Science Teacher', 'Biology Teacher', 'Chemistry Teacher', 'Physics Teacher'],
  ['Special Education Teacher', 'Special Needs Teacher', 'SEN Teacher', 'Learning Support Teacher'],
  ['Teaching Assistant', 'Teacher Assistant', 'Teacher Aide', 'Learning Support Assistant', 'Classroom Assistant', 'Paraprofessional', 'Paraeducator'],
  ['Tutor', 'Private Tutor', 'Online Tutor', 'Academic Tutor', 'Math Tutor'],
  ['Professor', 'Assistant Professor', 'Associate Professor', 'Adjunct Professor', 'Faculty Member'],
  ['Lecturer', 'Senior Lecturer', 'University Lecturer', 'Teaching Fellow'],
  ['Postdoctoral Researcher', 'Postdoctoral Fellow', 'Postdoc', 'Research Fellow'],
  ['PhD Student', 'PhD Candidate', 'Doctoral Researcher', 'Doctoral Candidate', 'Graduate Research Assistant'],
  ['Research Assistant', 'Research Associate', 'Research Technician'],
  ['School Principal', 'Head Teacher', 'Headteacher', 'Vice Principal', 'Assistant Principal', 'Deputy Head Teacher', 'Head of School'],
  ['School Counselor', 'Guidance Counselor', 'School Counsellor'],
  ['Academic Advisor', 'Student Advisor', 'Student Success Advisor', 'Academic Adviser'],
  ['Admissions Counselor', 'Admissions Officer', 'Admissions Advisor', 'Enrollment Counselor', 'Admissions Coordinator'],
  ['Early Childhood Educator', 'Preschool Teacher', 'Nursery Teacher', 'Childcare Worker', 'Daycare Teacher', 'Early Years Practitioner', 'Nursery Nurse', 'Early Years Educator'],
  ['Nanny', 'Au Pair', 'Babysitter', 'Childminder'],
  ['Librarian', 'Library Assistant', 'Archivist', 'Information Specialist'],

  /* ---------------- Science / research ---------------- */
  ['Research Scientist', 'Staff Scientist', 'Principal Scientist', 'Research and Development Scientist'],
  ['Biologist', 'Molecular Biologist', 'Cell Biologist', 'Microbiologist', 'Research Biologist'],
  ['Chemist', 'Analytical Chemist', 'Organic Chemist', 'Research Chemist', 'Formulation Chemist', 'Synthetic Chemist', 'QC Chemist'],
  ['Bioinformatician', 'Bioinformatics Scientist', 'Computational Biologist', 'Bioinformatics Analyst', 'Bioinformatics Engineer'],
  ['Laboratory Technician', 'Lab Technician', 'Laboratory Assistant', 'Lab Assistant', 'Laboratory Analyst', 'Lab Analyst', 'QC Analyst', 'Quality Control Analyst'],
  ['Physicist', 'Research Physicist', 'Applied Physicist'],
  ['Optical Engineer', 'Photonics Engineer', 'Laser Engineer'],
  ['Geologist', 'Exploration Geologist', 'Geoscientist', 'Hydrogeologist', 'Mining Geologist'],
  ['Environmental Scientist', 'Environmental Consultant', 'Environmental Specialist', 'Ecologist'],

  /* ---------------- Engineering (non-software) ---------------- */
  ['Mechanical Engineer', 'Mechanical Design Engineer', 'Design Engineer', 'Product Design Engineer', 'Maschinenbauingenieur'],
  ['Electrical Engineer', 'Electrical Design Engineer', 'Power Engineer', 'Electrical Systems Engineer', 'Elektroingenieur'],
  ['Electronics Engineer', 'Hardware Engineer', 'Electronic Engineer', 'PCB Design Engineer', 'Circuit Design Engineer', 'Analog Design Engineer', 'RF Engineer'],
  ['Civil Engineer', 'Site Engineer', 'Civil Site Engineer', 'Highway Engineer', 'Transportation Engineer', 'Geotechnical Engineer'],
  ['Structural Engineer', 'Structural Design Engineer', 'Bridge Engineer'],
  ['Chemical Engineer', 'Process Engineer', 'Process Development Engineer'],
  ['Manufacturing Engineer', 'Industrial Engineer', 'Lean Manufacturing Engineer', 'Continuous Improvement Engineer', 'Production Engineer'],
  ['Quality Engineer', 'Supplier Quality Engineer', 'Quality Control Engineer', 'Quality Assurance Engineer'],
  ['Aerospace Engineer', 'Aeronautical Engineer', 'Avionics Engineer', 'Flight Test Engineer'],
  ['Automotive Engineer', 'Vehicle Engineer', 'Powertrain Engineer', 'Calibration Engineer'],
  ['Biomedical Engineer', 'Medical Device Engineer', 'Clinical Engineer'],
  ['Environmental Engineer', 'Water Engineer', 'Wastewater Engineer'],
  ['Petroleum Engineer', 'Reservoir Engineer', 'Drilling Engineer'],
  ['Mining Engineer', 'Mine Engineer', 'Mine Planning Engineer'],
  ['Robotics Engineer', 'Automation Engineer', 'Controls Engineer', 'PLC Engineer', 'Mechatronics Engineer', 'Control Systems Engineer'],
  ['Robotics Software Engineer', 'Autonomy Engineer', 'Motion Planning Engineer'],
  ['HVAC Engineer', 'Building Services Engineer', 'MEP Engineer', 'Mechanical Building Services Engineer'],
  ['Field Engineer', 'Field Service Engineer', 'Service Engineer', 'Field Service Technician'],
  ['Maintenance Engineer', 'Reliability Engineer', 'Asset Integrity Engineer'],
  ['Validation Engineer', 'Verification Engineer', 'Design Verification Engineer', 'ASIC Verification Engineer'],
  ['ASIC Design Engineer', 'FPGA Engineer', 'Chip Design Engineer', 'VLSI Engineer', 'Silicon Design Engineer', 'Digital Design Engineer'],
  ['Energy Engineer', 'Renewable Energy Engineer', 'Solar Engineer', 'Wind Turbine Engineer', 'Energy Analyst'],
  ['Estimator', 'Cost Estimator', 'Quantity Surveyor', 'Cost Engineer', 'Cost Consultant'],
  ['Project Engineer', 'Engineering Project Manager', 'Engineering Manager Hardware'],

  /* ---------------- Construction / architecture / property ---------------- */
  ['Construction Manager', 'Construction Project Manager', 'Site Manager', 'Building Project Manager'],
  ['Site Supervisor', 'Construction Supervisor', 'Foreman', 'Site Foreman', 'Superintendent', 'Construction Superintendent', 'General Foreman'],
  ['Project Architect', 'Design Architect', 'Architectural Designer', 'Licensed Architect', 'Registered Architect'],
  ['Architectural Technologist', 'Architectural Technician', 'CAD Technician', 'Draughtsman', 'Drafter', 'CAD Drafter', 'Revit Technician', 'BIM Technician', 'BIM Coordinator'],
  ['Interior Designer', 'Interior Architect', 'Space Planner'],
  ['Urban Planner', 'Town Planner', 'City Planner', 'Planning Officer'],
  ['Land Surveyor', 'Surveyor', 'Geomatics Surveyor', 'Chartered Surveyor', 'Building Surveyor'],
  ['Property Manager', 'Property Management Specialist', 'Leasing Manager', 'Estate Manager'],
  ['Leasing Consultant', 'Leasing Agent', 'Letting Agent', 'Lettings Negotiator', 'Rental Agent', 'Leasing Specialist'],
  ['Real Estate Analyst', 'Real Estate Associate', 'Acquisitions Analyst', 'Commercial Real Estate Analyst', 'Real Estate Investment Analyst'],
  ['Appraiser', 'Valuer', 'Real Estate Appraiser', 'Property Valuer'],

  /* ---------------- Skilled trades / manual ---------------- */
  ['Electrician', 'Electrical Technician', 'Journeyman Electrician', 'Industrial Electrician', 'Maintenance Electrician'],
  ['Plumber', 'Pipefitter', 'Plumbing Technician', 'Gas Engineer'],
  ['Carpenter', 'Joiner', 'Cabinet Maker', 'Woodworker', 'Finish Carpenter'],
  ['Welder', 'Fabricator', 'Welder Fabricator', 'Pipe Welder', 'MIG Welder', 'TIG Welder'],
  ['HVAC Technician', 'Refrigeration Technician', 'Air Conditioning Technician', 'HVAC Installer'],
  ['Mechanic', 'Auto Mechanic', 'Automotive Technician', 'Diesel Mechanic', 'Vehicle Technician', 'Car Mechanic', 'Motor Mechanic', 'Heavy Equipment Mechanic'],
  ['Machinist', 'CNC Machinist', 'CNC Operator', 'Machine Operator', 'CNC Programmer', 'Toolmaker'],
  ['Maintenance Technician', 'Maintenance Mechanic', 'Industrial Maintenance Technician', 'Facilities Technician', 'Building Maintenance Technician', 'Handyman', 'Maintenance Worker'],
  ['Production Operator', 'Production Worker', 'Manufacturing Associate', 'Assembler', 'Assembly Technician', 'Production Associate', 'Factory Worker', 'Line Operator'],
  ['Painter', 'Decorator', 'Painter and Decorator'],
  ['Laborer', 'Labourer', 'General Laborer', 'Construction Worker', 'Construction Laborer', 'Groundworker'],
  ['Roofer', 'Roofing Technician'],
  ['Landscaper', 'Gardener', 'Groundskeeper', 'Landscape Technician', 'Arborist'],
  ['Cleaner', 'Janitor', 'Custodian', 'Housekeeper', 'Cleaning Operative', 'Housekeeping Attendant', 'Room Attendant'],
  ['Security Guard', 'Security Officer', 'Door Supervisor', 'Loss Prevention Officer', 'Security Agent'],

  /* ---------------- Supply chain / logistics / procurement ---------------- */
  ['Supply Chain Manager', 'Supply Chain Lead', 'Head of Supply Chain', 'Supply Chain Director'],
  ['Supply Chain Analyst', 'Supply Chain Planner', 'Supply Planner', 'Demand Planner', 'Inventory Analyst', 'Materials Planner', 'Supply Chain Specialist', 'Inventory Planner', 'Production Planner'],
  ['Logistics Manager', 'Distribution Manager', 'Transport Manager', 'Transportation Manager', 'Fleet Manager', 'Logistics Lead'],
  ['Logistics Coordinator', 'Logistics Specialist', 'Shipping Coordinator', 'Logistics Analyst', 'Transport Coordinator', 'Freight Coordinator', 'Import Export Coordinator', 'Customs Specialist'],
  ['Warehouse Manager', 'Distribution Center Manager', 'Warehouse Supervisor', 'Warehouse Operations Manager', 'Fulfillment Center Manager'],
  ['Warehouse Associate', 'Warehouse Worker', 'Warehouse Operative', 'Picker Packer', 'Order Picker', 'Forklift Operator', 'Material Handler', 'Stock Associate', 'Fulfillment Associate'],
  ['Procurement Manager', 'Purchasing Manager', 'Sourcing Manager', 'Strategic Sourcing Manager', 'Head of Procurement', 'Procurement Lead'],
  ['Buyer', 'Purchaser', 'Purchasing Agent', 'Procurement Specialist', 'Procurement Officer', 'Procurement Analyst', 'Purchasing Specialist', 'Strategic Buyer', 'Einkäufer'],
  ['Category Manager', 'Category Buyer', 'Category Lead', 'Category Specialist'],
  ['Vendor Manager', 'Supplier Manager', 'Supplier Relationship Manager', 'Vendor Management Specialist'],
  ['Truck Driver', 'HGV Driver', 'Lorry Driver', 'CDL Driver', 'Class A Driver', 'Long Haul Truck Driver', 'Commercial Driver'],
  ['Delivery Driver', 'Courier', 'Van Driver', 'Delivery Associate', 'Multi Drop Driver', 'Driver'],
  ['Dispatcher', 'Logistics Dispatcher', 'Fleet Dispatcher', 'Transport Planner', 'Load Planner'],

  /* ---------------- Hospitality / food / retail / travel ---------------- */
  ['Chef', 'Head Chef', 'Executive Chef', 'Chef de Cuisine', 'Kitchen Manager'],
  ['Sous Chef', 'Junior Sous Chef', 'Chef de Partie'],
  ['Line Cook', 'Cook', 'Prep Cook', 'Short Order Cook', 'Commis Chef'],
  ['Kitchen Porter', 'Dishwasher', 'Kitchen Assistant', 'Kitchen Helper'],
  ['Pastry Chef', 'Baker', 'Pastry Cook', 'Cake Decorator'],
  ['Waiter', 'Waitress', 'Food Server', 'Restaurant Server', 'Food and Beverage Attendant'],
  ['Bartender', 'Mixologist', 'Bar Staff'],
  ['Barista', 'Coffee Barista', 'Cafe Assistant'],
  ['Restaurant Manager', 'Restaurant General Manager', 'Assistant Restaurant Manager', 'Food and Beverage Manager', 'Bar Manager', 'Cafe Manager'],
  ['Hotel Manager', 'Hotel General Manager', 'Front Office Manager', 'Hospitality Manager', 'Guest Services Manager', 'Rooms Division Manager', 'Duty Manager'],
  ['Front Desk Agent', 'Guest Service Agent', 'Hotel Receptionist', 'Concierge'],
  ['Store Manager', 'Retail Store Manager', 'Shop Manager', 'Retail Manager', 'Boutique Manager'],
  ['Assistant Store Manager', 'Deputy Store Manager', 'Store Supervisor', 'Shift Supervisor', 'Shift Manager'],
  ['Cashier', 'Checkout Operator', 'Cashier Associate', 'Customer Assistant'],
  ['Merchandiser', 'Visual Merchandiser', 'Retail Merchandiser', 'Merchandising Specialist', 'Merchandise Planner'],
  ['eCommerce Manager', 'eCommerce Specialist', 'Online Store Manager', 'Marketplace Manager', 'Digital Commerce Manager', 'eCommerce Coordinator'],
  ['Flight Attendant', 'Cabin Crew', 'Cabin Crew Member', 'Air Hostess'],
  ['Pilot', 'Airline Pilot', 'First Officer', 'Commercial Pilot', 'Co-Pilot'],
  ['Aircraft Mechanic', 'Aircraft Maintenance Engineer', 'Aircraft Technician', 'Aviation Maintenance Technician', 'Licensed Aircraft Engineer', 'Avionics Technician'],
  ['Air Traffic Controller', 'Flight Dispatcher', 'Airport Operations Officer'],
  ['Travel Agent', 'Travel Consultant', 'Travel Advisor', 'Travel Coordinator'],
  ['Tour Guide', 'Tour Leader', 'Tour Manager'],
  ['Event Planner', 'Wedding Planner', 'Conference Coordinator', 'Meeting Planner'],
  ['Fitness Instructor', 'Personal Trainer', 'Gym Instructor', 'Yoga Instructor', 'Strength and Conditioning Coach'],
  ['Hairdresser', 'Hair Stylist', 'Barber', 'Beautician', 'Beauty Therapist', 'Esthetician', 'Nail Technician', 'Makeup Artist'],

  /* ---------------- Media / creative / language ---------------- */
  ['Video Editor', 'Film Editor', 'Post Production Editor', 'Assistant Editor'],
  ['Videographer', 'Camera Operator', 'Cinematographer', 'Video Producer', 'Video Creator'],
  ['Photographer', 'Photo Editor', 'Retoucher', 'Product Photographer'],
  ['Journalist', 'Reporter', 'Correspondent', 'News Reporter', 'Staff Writer', 'News Writer'],
  ['Content Editor', 'Copy Editor', 'Sub Editor', 'Proofreader', 'Editorial Assistant'],
  ['Managing Editor', 'Editor in Chief', 'Executive Editor', 'News Editor', 'Deputy Editor'],
  ['Producer', 'TV Producer', 'Content Producer', 'Podcast Producer', 'Radio Producer', 'Associate Producer'],
  ['Illustrator', 'Concept Artist', 'Digital Artist', '2D Artist'],
  ['3D Artist', '3D Modeler', '3D Generalist', 'Environment Artist', 'Character Artist', '3D Animator'],
  ['Animator', '2D Animator', '3D Animator', 'Motion Designer'],
  ['Sound Engineer', 'Audio Engineer', 'Sound Designer', 'Audio Technician', 'Recording Engineer'],
  ['Content Creator', 'Digital Content Creator', 'Video Content Creator', 'UGC Creator'],
  ['Translator', 'Linguist', 'Localization Specialist', 'Language Specialist', 'Translation Specialist', 'Localization Translator'],
  ['Interpreter', 'Sign Language Interpreter', 'Medical Interpreter', 'Court Interpreter', 'Conference Interpreter'],
  ['Localization Manager', 'Localization Project Manager', 'Translation Project Manager'],

  /* ---------------- Public sector / non-profit ---------------- */
  ['Program Officer', 'Program Associate', 'Project Officer', 'Program Specialist'],
  ['Grants Manager', 'Grant Writer', 'Grants Officer', 'Grant Coordinator'],
  ['Fundraiser', 'Fundraising Manager', 'Fundraising Officer', 'Development Officer', 'Major Gifts Officer', 'Donor Relations Manager', 'Philanthropy Manager'],
  ['Volunteer Coordinator', 'Volunteer Manager', 'Community Outreach Coordinator', 'Outreach Coordinator', 'Community Engagement Coordinator'],
  ['Police Officer', 'Police Constable', 'Law Enforcement Officer', 'Deputy Sheriff', 'Patrol Officer'],
  ['Firefighter', 'Fire Fighter', 'Fire Officer'],
  ['Correctional Officer', 'Prison Officer', 'Detention Officer'],
  ['Civil Servant', 'Government Officer', 'Public Servant', 'Administrative Officer Government'],
  ['Humanitarian Officer', 'Humanitarian Program Manager', 'Field Officer', 'Protection Officer'],
];

/** Common titles that do not need related-title families. */
const EXTRA_TITLES: string[] = [
  'Architect',
  'Scientist',
  'Editor',
  'Therapist',
  'Counselor',
  'Administrator',
  'President',
  'Senior Product Manager',
  'Senior Software Engineer',
  'Senior Data Scientist',
  'Senior Business Analyst',
  'Senior Project Manager',
  'Senior Program Manager',
  'Senior Data Analyst',
  'Senior Data Engineer',
  'Senior Product Designer',
  'Senior Accountant',
  'Senior Financial Analyst',
  'Senior Recruiter',
  'Junior Software Developer',
  'Graduate Software Engineer',
  'Software Engineering Intern',
  'Product Management Intern',
  'Data Science Intern',
  'Marketing Intern',
  'Finance Intern',
  'Business Analyst Intern',
  'Design Intern',
  'Graduate Trainee',
  'Management Trainee',
  'Summer Intern',
  'Apprentice',
  'Software Engineer in Test',
  'Customer Service Team Lead',
  'Call Center Supervisor',
  'Operations Coordinator',
  'Program Coordinator',
  'Office Assistant',
  'Mail Clerk',
  'File Clerk',
  'Records Manager',
  'Document Controller',
  'Translator German English',
  'Bilingual Customer Service Representative',
  'German Speaking Customer Service',
  'Store Clerk',
  'Stocker',
  'Shelf Stacker',
  'Packer',
  'Postal Worker',
  'Bus Driver',
  'Taxi Driver',
  'Chauffeur',
  'Train Driver',
  'Ship Captain',
  'Deckhand',
  'Marine Engineer',
  'Naval Architect',
  'Agronomist',
  'Farm Manager',
  'Farm Worker',
  'Agricultural Engineer',
  'Food Scientist',
  'Food Technologist',
  'Quality Control Inspector',
  'Inspector',
  'Building Inspector',
  'Safety Inspector',
  'Model',
  'Actor',
  'Musician',
  'Music Teacher',
  'Music Producer',
  'Composer',
  'Dancer',
  'Chaplain',
  'Pastor',
  'Funeral Director',
  'Locksmith',
  'Upholsterer',
  'Tailor',
  'Jeweler',
  'Florist',
  'Butcher',
  'Fishmonger',
  'Pet Groomer',
  'Dog Walker',
  'Zookeeper',
  'Park Ranger',
  'Lifeguard',
  'Swimming Instructor',
  'Sports Coach',
  'Athletic Trainer',
  'Referee',
  'Event Staff',
  'Usher',
  'Ticketing Agent',
  'Reservation Agent',
  'Call Center Representative',
  'Telemarketer',
  'Market Research Interviewer',
  'Survey Researcher',
  'Demographer',
  'Historian',
  'Anthropologist',
  'Sociologist',
  'Archaeologist',
  'Curator',
  'Museum Educator',
  'Conservator',
  'Art Teacher',
  'Drama Teacher',
  'Physical Education Teacher',
  'Driving Instructor',
  'Flight Instructor',
  'Software Support Analyst',
  'Application Analyst',
  'Clinical Analyst',
  'Reporting Specialist',
  'Pricing Analyst',
  'Revenue Analyst',
  'Revenue Manager',
  'Yield Manager',
  'Credit Manager',
  'Collections Manager',
  'Billing Manager',
  'Procurement Coordinator',
  'Purchasing Assistant',
  'Import Specialist',
  'Export Manager',
  'Trade Compliance Specialist',
  'Customs Broker',
  'Freight Forwarder',
  'Shipping Manager',
  'Port Operations Manager',
  'Rail Operations Manager',
  'Airport Manager',
  'Hotel Night Auditor',
  'Housekeeping Manager',
  'Spa Manager',
  'Casino Dealer',
  'Game Designer',
  'Level Designer',
  'Narrative Designer',
  'Game Producer',
  'Game Tester',
  'Esports Manager',
  'Streaming Engineer',
  'Broadcast Engineer',
  'Video Engineer',
  'Audio Software Engineer',
  'Search Engineer',
  'Recommendation Systems Engineer',
  'Payments Engineer',
  'Identity Engineer',
  'Privacy Engineer',
  'Accessibility Specialist',
  'Accessibility Engineer',
  'Localization Engineer',
  'Technical Program Lead',
  'Solutions Engineering Manager',
  'Customer Success Director',
  'Head of Customer Success',
  'Vice President of Customer Success',
  'Head of Partnerships',
  'Director of Business Development',
  'Head of Business Development',
  'Head of Content',
  'Head of Communications',
  'Head of Brand',
  'Head of People Operations',
  'Head of Talent',
  'Head of Finance Operations',
  'Head of Legal Operations',
  'Head of Compliance',
  'Head of Risk Management',
  'Head of Customer Experience',
  'Head of Operations Engineering',
  'Head of Infrastructure',
  'Head of Platform',
  'Head of Mobile',
  'Head of Analytics Engineering',
  'Head of Machine Learning',
  'Head of AI',
  'Director of Machine Learning',
  'Vice President of Product Management',
];

const norm = (s: string) => normalizeTitleKey(s);

/** Common international job titles (several hundred), deduplicated, display case. */
export const JOB_TITLES: string[] = (() => {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of [...TITLE_FAMILIES.flat(), ...EXTRA_TITLES]) {
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
})();

/** Canonical title (lowercase) → related titles (e.g. 'product manager' → ['Product Owner', 'Product Lead', ...]). */
export const RELATED_TITLES: Record<string, string[]> = (() => {
  const map: Record<string, string[]> = {};
  for (const family of TITLE_FAMILIES) {
    for (const member of family) {
      const key = member.toLowerCase();
      const list = (map[key] ??= []);
      for (const other of family) {
        if (other === member || list.some((x) => x.toLowerCase() === other.toLowerCase())) continue;
        list.push(other);
      }
    }
  }
  return map;
})();

/** Normalized key → related titles (so "Sr. Product Mgr" finds the "Senior Product Manager" entry). */
let relatedByNormKey: Map<string, string[]> | null = null;

function relatedIndex(): Map<string, string[]> {
  if (relatedByNormKey) return relatedByNormKey;
  const m = new Map<string, string[]>();
  for (const [key, list] of Object.entries(RELATED_TITLES)) {
    const nk = norm(key);
    if (!nk) continue;
    const existing = m.get(nk);
    if (!existing) {
      m.set(nk, [...list]);
    } else {
      for (const r of list) if (!existing.some((x) => x.toLowerCase() === r.toLowerCase())) existing.push(r);
    }
  }
  // Never relate a title to itself (spelling variants) or to its own generalization
  // ("ICU Nurse" → "Nurse", "Copy Editor" → "Editor"): that would match every nurse/editor.
  for (const [nk, list] of m) {
    const keyTokens = nk.split(' ');
    m.set(
      nk,
      list.filter((r) => {
        const rk = norm(r);
        return rk !== '' && rk !== nk && !containsPhrase(keyTokens, rk.split(' '));
      }),
    );
  }
  relatedByNormKey = m;
  return m;
}

function containsPhrase(hay: string[], needle: string[]): boolean {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let k = 0; k < needle.length; k++) if (hay[i + k] !== needle[k]) continue outer;
    return true;
  }
  return false;
}

/** Related titles for one title (normalized lookup); [] when the title is not in the dictionary. */
export function relatedTitlesFor(title: string): string[] {
  const key = norm(title);
  if (!key) return [];
  return relatedIndex().get(key) ?? [];
}

/** Expand user titles with related titles (only when related=true). Deduplicated, original first. */
export function expandTitles(titles: string[], related: boolean): string[] {
  const out: string[] = [];
  const keys = new Set<string>();
  const push = (t: string) => {
    const clean = t.trim();
    if (!clean) return;
    const k = norm(clean) || clean.toLowerCase();
    if (keys.has(k)) return;
    keys.add(k);
    out.push(clean);
  };
  for (const t of titles) push(t);
  if (related) for (const t of titles) for (const r of relatedTitlesFor(t)) push(r);
  return out;
}

/* ------------------------------------------------------------------ */
/* Autocomplete                                                        */
/* ------------------------------------------------------------------ */

interface DictEntry {
  title: string;
  lower: string;
  words: string[];
  normWords: string[];
}

let dict: DictEntry[] | null = null;

function dictionary(): DictEntry[] {
  if (dict) return dict;
  dict = JOB_TITLES.map((title) => {
    const lower = foldText(title);
    return {
      title,
      lower,
      words: lower.split(/[^\p{L}\p{N}+#.]+/u).filter(Boolean),
      normWords: norm(title).split(' ').filter(Boolean),
    };
  });
  return dict;
}

/** Every query word is a prefix of a distinct title word, in order. */
function wordsPrefixInOrder(words: string[], qWords: string[]): boolean {
  let wi = 0;
  for (const q of qWords) {
    while (wi < words.length && !words[wi].startsWith(q)) wi++;
    if (wi >= words.length) return false;
    wi++;
  }
  return true;
}

/**
 * Rank of a dictionary entry for a query (lower = better), or -1 when it does not match:
 * 0 title starts with q · 1 a word starts with q · 2 all words prefix-match in order ·
 * 3 abbreviation-normalized match ("sr pm") · 4 infix.
 */
function rankEntry(e: DictEntry, qLower: string, qWords: string[], qNormWords: string[]): number {
  if (e.lower.startsWith(qLower)) return 0;
  if (qWords.length === 1 && e.words.some((w) => w.startsWith(qLower))) return 1;
  if (qWords.length > 1 && wordsPrefixInOrder(e.words, qWords)) return 2;
  if (qNormWords.length && wordsPrefixInOrder(e.normWords, qNormWords)) return 3;
  if (qLower.length >= 3 && e.lower.includes(qLower)) return 4;
  return -1;
}

export interface SuggestTitlesOptions {
  /** Titles to leave out (e.g. already selected), case-insensitive. */
  exclude?: string[];
  /** Append `{ kind: 'custom', title: q }` when q is not an exact suggestion. Default false. */
  includeCustom?: boolean;
}

/** Autocomplete: history first, then dictionary prefix/infix matches, then related titles. */
export function suggestTitles(q: string, history: string[], limit = 8, opts: SuggestTitlesOptions = {}): TitleSuggestion[] {
  const max = Math.max(1, Math.floor(limit));
  const query = (q ?? '').trim();
  const qLower = foldText(query);
  const excluded = new Set((opts.exclude ?? []).map((t) => t.trim().toLowerCase()));
  const used = new Set<string>(excluded);
  const out: TitleSuggestion[] = [];
  const add = (s: TitleSuggestion): boolean => {
    const k = s.title.trim().toLowerCase();
    if (!k || used.has(k) || out.length >= max) return false;
    used.add(k);
    out.push(s);
    return true;
  };

  const cleanHistory = (history ?? []).filter((h) => typeof h === 'string' && h.trim());

  if (!qLower) {
    for (const h of cleanHistory) add({ title: h, kind: 'history' });
    return out;
  }

  const qWords = qLower.split(/[^\p{L}\p{N}+#.]+/u).filter(Boolean);
  const qNormWords = norm(query).split(' ').filter(Boolean);

  // 1) History (prefix matches before infix), at most half the list.
  const historyCap = Math.max(1, Math.ceil(max / 2));
  const hist = cleanHistory
    .map((h, i) => {
      const lower = foldText(h);
      const rank = lower.startsWith(qLower) ? 0 : wordsPrefixInOrder(lower.split(/[^\p{L}\p{N}+#.]+/u), qWords) ? 1 : lower.includes(qLower) ? 2 : -1;
      return { h, i, rank };
    })
    .filter((x) => x.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.i - b.i);
  let histCount = 0;
  for (const x of hist) {
    if (histCount >= historyCap) break;
    if (add({ title: x.h, kind: 'history' })) histCount++;
  }

  // 2) Dictionary.
  const ranked: { e: DictEntry; rank: number }[] = [];
  for (const e of dictionary()) {
    const rank = rankEntry(e, qLower, qWords, qNormWords);
    if (rank >= 0) ranked.push({ e, rank });
  }
  ranked.sort((a, b) => a.rank - b.rank || a.e.title.length - b.e.title.length || a.e.title.localeCompare(b.e.title));
  const relatedSlots = 2;
  const dictCap = Math.max(1, max - out.length - (ranked.length ? relatedSlots : 0));
  let dictCount = 0;
  for (const { e } of ranked) {
    if (dictCount >= dictCap) break;
    if (add({ title: e.title, kind: 'dictionary' })) dictCount++;
  }

  // 3) Related titles of the best (exact or first) match.
  const anchor =
    ranked.find((r) => r.e.lower === qLower)?.e.title ??
    cleanHistory.find((h) => foldText(h) === qLower) ??
    ranked[0]?.e.title ??
    query;
  for (const r of relatedTitlesFor(anchor)) add({ title: r, kind: 'related', relatedTo: anchor });

  // Fill any remaining room with further dictionary matches.
  for (const { e } of ranked) add({ title: e.title, kind: 'dictionary' });

  if (opts.includeCustom && !out.some((s) => s.title.toLowerCase() === query.toLowerCase())) {
    if (out.length >= max) out.pop();
    if (!excluded.has(query.toLowerCase())) out.push({ title: query, kind: 'custom' });
  }
  return out;
}
