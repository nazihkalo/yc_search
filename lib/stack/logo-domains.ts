// Where to find the logo of a well-known tool that has no domain on record. For display only:
// a domain saved on the vendor itself also decides which names are merged, so it is not guessed here.
// Names are matched whole, ignoring case. A tool's own domain always comes first.
const LOGO_DOMAINS = new Map(Object.entries({
  "amazon bedrock": "aws.amazon.com", "amazon s3": "aws.amazon.com", "amazon ses": "aws.amazon.com", "aws bedrock": "aws.amazon.com",
  backblaze: "backblaze.com", bill: "bill.com", bitbucket: "bitbucket.org", bugsnag: "bugsnag.com", byteplus: "byteplus.com",
  chameleon: "chameleon.io", cloudamqp: "cloudamqp.com", elastic: "elastic.co", "elastic cloud": "elastic.co", elasticsearch: "elastic.co",
  equinix: "equinix.com", fastly: "fastly.com", fingerprintjs: "fingerprint.com", fusionauth: "fusionauth.io",
  "g suite": "workspace.google.com", gemini: "gemini.google.com", gooddata: "gooddata.com", google: "google.com", "google drive": "drive.google.com",
  "google firebase": "firebase.google.com", "google gemini": "gemini.google.com", "google gemini api": "gemini.google.com",
  "google tag manager": "tagmanager.google.com", "google vertex ai": "cloud.google.com", "google workspace": "workspace.google.com",
  hetzner: "hetzner.com", hevo: "hevodata.com", ipinfo: "ipinfo.io", jira: "jira.atlassian.com", kickbox: "kickbox.com",
  "latitude.sh": "latitude.sh", leaseweb: "leaseweb.com", linkedin: "linkedin.com", "linkedin sales navigator": "linkedin.com",
  mandrill: "mandrillapp.com", maxmind: "maxmind.com", messagebird: "messagebird.com", meta: "meta.com",
  "microsoft 365": "microsoft365.com", "microsoft azure openai": "azure.microsoft.com", "azure openai": "azure.microsoft.com", "microsoft clarity": "clarity.microsoft.com",
  netsuite: "netsuite.com", "office 365": "microsoft365.com", opsgenie: "opsgenie.com", "oracle cloud infrastructure": "oracle.com",
  ovh: "ovhcloud.com", ovhcloud: "ovhcloud.com", papertrail: "papertrail.com", postmark: "postmarkapp.com", propelauth: "propelauth.com",
  qualtrics: "qualtrics.com", quickbooks: "quickbooks.intuit.com", raygun: "raygun.com", rb2b: "rb2b.com", sendsafely: "sendsafely.com",
  smartlook: "smartlook.com", soniox: "soniox.com", sparkpost: "sparkpost.com", splunk: "splunk.com", tigris: "tigrisdata.com",
  userflow: "userflow.com", "vercel ai gateway": "vercel.com", vultr: "vultr.com", zerobounce: "zerobounce.net",
}));

export const logoDomain = (name: string, domain: string | null) => domain || (LOGO_DOMAINS.get(name.trim().toLowerCase()) ?? null);
export const LOGO_DOMAIN_ENTRIES = [...LOGO_DOMAINS];
